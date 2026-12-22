import { createECDH, randomBytes } from 'node:crypto';
import express from 'express';
import pg from 'pg';
import request from 'supertest';
import * as webpush from 'web-push';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { migrate } from '../src/db/migrate.js';
import { createPool, withContext } from '../src/db/pool.js';
import { vapidDetails, vapidKeys } from '../src/push.js';
import { registerVerified } from './helpers.js';

const DB = 'livraison_test_cash';
const password = randomBytes(12).toString('hex');
let pool: pg.Pool;
let app: express.Express;
let admin: string;
let other: string;
let driver: { id: string; token: string };
let companyId: string;

async function owner(database: string, sql: string) {
  const client = new pg.Client({
    host: config.dbHost, port: config.dbPort, database,
    user: 'postgres', password: config.ownerPassword(),
  });
  await client.connect();
  try { return await client.query(sql); } finally { await client.end(); }
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const get = (token: string, url: string) => request(app).get(`/api${url}`).set(bearer(token));
const post = (token: string, url: string, body: object) =>
  request(app).post(`/api${url}`).set(bearer(token)).send(body);
const register = async (email: string) => (await registerVerified(app, DB, {
  companyName: email, fullName: 'Admin', email, password, planCode: 'starter',
})).body.accessToken as string;

async function order(amountToCollect: number, deliver = true): Promise<string> {
  const { body } = await post(admin, '/orders', {
    recipientName: 'Jeanne', recipientPhone: '0000', pickupAddress: 'Dépôt', deliveryAddress: '1 rue',
    deliveryCity: 'Lyon', amountToCollect, driverId: driver.id,
  });
  for (const status of deliver ? ['recuperee', 'en_livraison', 'livree'] : []) {
    await post(driver.token, `/courses/${body.id}/status`, { status });
  }
  return body.id;
}

beforeAll(async () => {
  await owner('postgres', `DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  await owner('postgres', `CREATE DATABASE ${DB}`);
  await migrate(DB);
  pool = createPool(DB);
  app = createApp(pool);
  admin = await register('admin@caisse.test');
  other = await register('admin@autre.test');
  const { body } = await post(admin, '/drivers', { fullName: 'Livreur', email: 'l@caisse.test', password });
  const login = await request(app).post('/api/auth/login').send({ email: 'l@caisse.test', password });
  driver = { id: body.id, token: login.body.accessToken };
  companyId = (await owner(DB, `SELECT company_id FROM users WHERE email = 'l@caisse.test'`)).rows[0].company_id;
});
afterAll(async () => { await pool?.end(); });

describe('caisse par livreur', () => {
  let delivered: string[];
  let pending: string;

  it('ne compte que les colis livrés avec un montant', async () => {
    delivered = [await order(10.5), await order(20)];
    await order(0);
    pending = await order(99, false);
    const { body } = await get(admin, '/cash');
    expect(body.drivers).toHaveLength(1);
    expect(body.drivers[0].total).toBe('30.500');
    expect(body.drivers[0].orders.map((o: { id: string }) => o.id).sort()).toEqual([...delivered].sort());
    expect((await get(driver.token, '/courses/cash')).body).toEqual({ total: '30.500', count: 2 });
  });

  it('reste réservée à l’administrateur de la bonne entreprise', async () => {
    const body = { driverId: driver.id, orderIds: delivered };
    expect((await get(driver.token, '/cash')).status).toBe(403);
    expect((await post(driver.token, '/cash/remittances', body)).status).toBe(403);
    expect((await get(other, '/cash')).body.drivers).toHaveLength(0);
    expect((await post(other, '/cash/remittances', body)).status).toBe(409);
  });

  it('empêche le livreur de se déclarer quitte, même dans la base', async () => {
    await expect(withContext(pool, { companyId, userId: driver.id, role: 'driver' }, (c) =>
      c.query('UPDATE orders SET remittance_id = gen_random_uuid() WHERE id = $1', [delivered[0]])))
      .rejects.toThrow(/administrateur/);
  });

  it('refuse une commande non livrée, puis encaisse une seule fois', async () => {
    const send = (orderIds: string[]) => post(admin, '/cash/remittances', { driverId: driver.id, orderIds });
    expect((await send([...delivered, pending])).status).toBe(409);
    const done = await send(delivered);
    expect(done.status).toBe(201);
    expect(done.body).toMatchObject({ amount: '30.500', orderCount: 2 });
    expect((await send(delivered)).status).toBe(409);
    const { body } = await get(admin, '/cash');
    expect(body.drivers).toHaveLength(0);
    expect(body.history).toHaveLength(1);
    expect((await get(driver.token, '/courses/cash')).body).toEqual({ total: '0', count: 0 });
  });
});

describe('indicatif WhatsApp', () => {
  const save = (token: string, dialCode: string) =>
    request(app).patch('/api/company').set(bearer(token)).send({ dialCode });

  it('est enregistré par l’administrateur et renvoyé à la connexion', async () => {
    expect((await save(admin, '+216')).body).toEqual({ dialCode: '216' });
    const login = await request(app).post('/api/auth/login').send({ email: 'l@caisse.test', password });
    expect(login.body.company.dialCode).toBe('216');
    expect((await save(admin, 'abc')).status).toBe(400);
    expect((await save(driver.token, '33')).status).toBe(403);
  });
});

describe('tableau d’affectation', () => {
  const board = async () => (await get(admin, '/orders/board')).body;
  const assign = (id: string, driverId: string | null) =>
    post(admin, `/orders/${id}/assign`, { driverId, onlyIfNotStarted: true });

  it('liste les commandes déplaçables et refuse un colis déjà récupéré', async () => {
    const id = await order(5, false);
    const before = await board();
    expect(before.orders.map((o: { id: string }) => o.id)).toContain(id);
    expect(before.truncated).toBe(false);
    expect((await assign(id, null)).body.status).toBe('en_attente');
    expect((await assign(id, driver.id)).body.status).toBe('assignee');
    await post(driver.token, `/courses/${id}/status`, { status: 'recuperee' });
    expect((await assign(id, driver.id)).status).toBe(409);
    expect((await board()).orders.map((o: { id: string }) => o.id)).not.toContain(id);
    expect((await get(other, '/orders/board')).body.orders).toHaveLength(0);
  });
});

describe('preuve de livraison', () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(200_000)]);
  const send = (token: string, id: string, body = jpeg) =>
    request(app).post(`/api/courses/${id}/photo`).set(bearer(token)).set('Content-Type', 'image/jpeg').send(body);
  const photo = async (token: string, id: string) => (await get(token, `/orders/${id}/photo`)).body;
  const move = async (id: string, ...statuses: string[]) => {
    for (const status of statuses) await post(driver.token, `/courses/${id}/status`, { status, note: 'essai' });
  };

  it('se prend pendant la livraison et devient définitive une fois livré', async () => {
    const id = await order(5, false);
    expect((await send(driver.token, id)).status).toBe(409);
    await move(id, 'recuperee', 'en_livraison');
    expect((await send(driver.token, id, Buffer.from('pas une image'))).status).toBe(400);
    expect((await send(driver.token, id)).status).toBe(204);
    expect((await send(driver.token, id)).status).toBe(204);
    await move(id, 'livree');
    expect((await send(driver.token, id)).status).toBe(409);
    expect((await photo(admin, id)).image).toBe(`data:image/jpeg;base64,${jpeg.toString('base64')}`);
    expect(await photo(other, id)).toBeNull();
    expect((await send(admin, id)).status).toBe(403);
    await expect(withContext(pool, { companyId, userId: driver.id, role: 'driver' }, (c) =>
      c.query('UPDATE delivery_photos SET image = $2 WHERE order_id = $1', [id, jpeg])))
      .rejects.toThrow(/Photo impossible/);
  });

  it('est retirée après un échec', async () => {
    const id = await order(5, false);
    await move(id, 'recuperee', 'en_livraison');
    await send(driver.token, id);
    await move(id, 'echec');
    expect(await photo(admin, id)).toBeNull();
  });
});

describe('position du livreur sur la carte', () => {
  const share = (token: string, latitude = 36.8, longitude = 10.18) =>
    request(app).put('/api/courses/position').set(bearer(token)).send({ latitude, longitude });
  const track = async (id: string) => {
    const { body } = await get(admin, `/orders/${id}`);
    return (await request(app).get(`/api/track/${body.trackingNumber}`)).body;
  };
  const move = (id: string, status: string) => post(driver.token, `/courses/${id}/status`, { status, note: 'essai' });

  it('n’est visible que pendant la livraison du colis', async () => {
    await owner(DB, `UPDATE orders SET status = 'annulee' WHERE status = 'en_livraison'`);
    const id = await order(5, false);
    expect((await share(driver.token)).status).toBe(409);
    await move(id, 'recuperee');
    await move(id, 'en_livraison');
    expect((await share(driver.token, 100)).status).toBe(400);
    expect((await share(admin)).status).toBe(403);
    expect((await share(driver.token)).status).toBe(204);
    expect((await track(id)).position).toMatchObject({ latitude: 36.8, longitude: 10.18 });
    const autre = await order(5, false);
    expect((await track(autre)).position).toBeNull();

    await owner(DB, `UPDATE driver_positions SET updated_at = now() - interval '6 minutes'`);
    expect((await track(id)).position).toBeNull();
    await share(driver.token);
    await request(app).delete('/api/courses/position').set(bearer(driver.token));
    expect((await track(id)).position).toBeNull();
    await share(driver.token);
    await move(id, 'livree');
    expect((await track(id)).position).toBeNull();
  });
});

describe('import et rapports', () => {
  const row = (line: number, extra: object = {}) => ({
    line, recipientName: `Import ${line}`, recipientPhone: '0600000000', pickupAddress: 'Dépôt',
    deliveryAddress: '1 rue', deliveryCity: 'Lyon', amountToCollect: '12.5', ...extra,
  });
  const count = async (token: string) => (await get(token, '/orders?q=Import')).body.total;

  it('crée toutes les lignes, ou aucune si une ligne est fausse', async () => {
    const bad = await post(admin, '/orders/import', { rows: [row(2), row(3, { amountToCollect: 'abc' })] });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toContain('Ligne 3');
    expect(await count(admin)).toBe(0);
    expect((await post(admin, '/orders/import', { rows: [row(2), row(3)] })).body).toEqual({ created: 2 });
    expect(await count(admin)).toBe(2);
    expect(await count(other)).toBe(0);
    expect((await post(driver.token, '/orders/import', { rows: [row(2)] })).status).toBe(403);
  });

  it('accepte un gros fichier', async () => {
    const rows = Array.from({ length: 400 }, (_, i) => row(i + 2, { notes: 'x'.repeat(400) }));
    const res = await post(other, '/orders/import', { rows });
    // Le plan peut limiter le nombre de commandes, mais la taille de l'envoi est acceptée.
    expect([201, 409]).toContain(res.status);
  });

  it('résume une période, entreprise par entreprise', async () => {
    const query = new URLSearchParams({ from: '2000-01-01T00:00:00Z', to: '2100-01-01T00:00:00Z' });
    const { body } = await get(admin, `/reports?${query}`);
    const expected = (await owner(DB, `SELECT count(*)::int AS n, sum(amount_to_collect)::text AS s FROM orders
      WHERE company_id = '${companyId}' AND status = 'livree'`)).rows[0];
    expect(body.totals.delivered).toBe(expected.n);
    expect(body.totals.collected).toBe(expected.s);
    expect(body.drivers[0]).toMatchObject({ fullName: 'Livreur', delivered: expected.n });
    expect(body.drivers[0].failures).toBeGreaterThan(0);
    expect((await get(admin, '/reports?from=2100-01-01T00:00:00Z&to=2000-01-01T00:00:00Z')).status).toBe(400);
    expect((await get(driver.token, `/reports?${query}`)).status).toBe(403);
    expect((await get(other, `/reports?${query}`)).body.drivers).toHaveLength(0);
  });
});

describe('carnet d’adresses', () => {
  const find = async (token: string, phone: string) => (await post(token, '/orders/contacts', { phone })).body;

  it('retrouve un client par son numéro, dans sa seule entreprise', async () => {
    const data = {
      recipientName: 'Carnet', recipientPhone: '+33 6 98 76 54 32', pickupAddress: 'Dépôt',
      deliveryAddress: '9 rue du Carnet', deliveryCity: 'Lyon',
    };
    await post(admin, '/orders', data);
    await post(admin, '/orders', data);
    expect(await find(admin, '06 98 76 54 32')).toEqual([
      { recipientName: 'Carnet', deliveryAddress: '9 rue du Carnet', deliveryCity: 'Lyon' },
    ]);
    expect(await find(other, '06 98 76 54 32')).toEqual([]);
    expect((await post(admin, '/orders/contacts', { phone: '123' })).status).toBe(400);
  });
});

describe('notifications au livreur', () => {
  const keys = createECDH('prime256v1');
  const subscription = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/appareil-de-test',
    keys: { p256dh: keys.generateKeys('base64url'), auth: randomBytes(16).toString('base64url') },
  };
  const sent: { endpoint: string; title: string; body: string }[] = [];
  let gone = false;
  let notified: express.Express;
  const call = (token: string, url: string, body: object) =>
    request(notified).post(`/api${url}`).set(bearer(token)).send(body);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

  beforeAll(() => {
    notified = createApp(pool, undefined, async (to, message) => {
      if (gone) throw Object.assign(new Error('parti'), { statusCode: 410 });
      sent.push({ endpoint: to.endpoint, title: message.title, body: message.body });
    });
  });

  it('n’accepte que les services des navigateurs', async () => {
    for (const endpoint of ['https://exemple.com/x', 'http://fcm.googleapis.com/x', 'https://localhost/x',
      'https://fcm.googleapis.com.exemple.com/x', 'https://fcm.googleapis.com:8443/x']) {
      expect((await call(driver.token, '/push/subscribe', { ...subscription, endpoint })).status, endpoint).toBe(400);
    }
    expect((await call(admin, '/push/subscribe', subscription)).status).toBe(403);
    expect((await call(driver.token, '/push/subscribe', subscription)).status).toBe(204);
  });

  it('prévient à l’affectation, une seule fois, et oublie un appareil disparu', async () => {
    const id = await order(5, false);
    await call(admin, `/orders/${id}/assign`, { driverId: null });
    await call(admin, `/orders/${id}/assign`, { driverId: driver.id });
    await call(admin, `/orders/${id}/assign`, { driverId: driver.id });
    await settle();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ endpoint: subscription.endpoint, title: 'Nouvelle course' });
    expect(sent[0]!.body).toContain('Lyon');

    gone = true;
    await call(admin, `/orders/${id}/assign`, { driverId: null });
    await call(admin, `/orders/${id}/assign`, { driverId: driver.id });
    await settle();
    expect((await owner(DB, 'SELECT 1 FROM push_subscriptions')).rowCount).toBe(0);
  });

  it('écrit dans la langue de l’appareil', async () => {
    gone = false;
    sent.length = 0;
    await call(driver.token, '/push/subscribe', { ...subscription, lang: 'ar' });
    const id = await order(5, false);
    await call(admin, `/orders/${id}/assign`, { driverId: null });
    await call(admin, `/orders/${id}/assign`, { driverId: driver.id });
    await settle();
    expect(sent.at(-1)!.title).toBe('مهمة جديدة');
  });

  it('signe et chiffre avec les clés dérivées du serveur', () => {
    const details = webpush.generateRequestDetails(subscription, '{"title":"x"}', { vapidDetails: vapidDetails() });
    expect(details.headers.Authorization).toContain(vapidKeys().publicKey);
  });
});
