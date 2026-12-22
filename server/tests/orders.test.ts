import { randomBytes } from 'node:crypto';
import express from 'express';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { migrate } from '../src/db/migrate.js';
import { createPool } from '../src/db/pool.js';
import { registerVerified } from './helpers.js';

const DB = 'livraison_test_orders';
const password = randomBytes(12).toString('hex');
let pool: pg.Pool;
let app: express.Express;
let adminA: string;
let adminB: string;
let driver1: string;
let driver2: string;
let driverToken: string;

async function owner(database: string, sql: string) {
  const client = new pg.Client({
    host: config.dbHost, port: config.dbPort, database,
    user: 'postgres', password: config.ownerPassword(),
  });
  await client.connect();
  try { return await client.query(sql); } finally { await client.end(); }
}

const call = (token: string) => {
  const auth = { Authorization: `Bearer ${token}` };
  return {
    get: (url: string) => request(app).get(`/api${url}`).set(auth),
    post: (url: string, body: object) => request(app).post(`/api${url}`).set(auth).send(body),
    patch: (url: string, body: object) => request(app).patch(`/api${url}`).set(auth).send(body),
  };
};
const register = async (key: string) => (await registerVerified(app, DB, {
  companyName: `Société ${key}`, fullName: `Admin ${key}`, email: `admin@${key}.test`,
  password, planCode: 'starter',
})).body.accessToken as string;
const addDriver = async (email: string) =>
  (await call(adminA).post('/drivers', { fullName: 'Livreur', email, password })).body.id as string;

const base = {
  recipientName: 'Jeanne Martin', recipientPhone: '0611223344', pickupAddress: 'Dépôt',
  deliveryAddress: '1 rue Test', deliveryCity: 'Lyon',
};
const createOrder = (extra: object = {}, token = adminA) =>
  call(token).post('/orders', { ...base, ...extra });
const assign = (order: string, driverId: string | null, token = adminA) =>
  call(token).post(`/orders/${order}/assign`, { driverId });
const setStatus = (order: string, status: string, note = '') =>
  call(adminA).post(`/orders/${order}/status`, { status, note });
const total = async (query: string) => (await call(adminA).get(`/orders?${query}`)).body.total;

beforeAll(async () => {
  await owner('postgres', `DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  await owner('postgres', `CREATE DATABASE ${DB}`);
  await migrate(DB);
  pool = createPool(DB);
  app = createApp(pool);
  adminA = await register('a');
  adminB = await register('b');
  driver1 = await addDriver('un@a.test');
  driver2 = await addDriver('deux@a.test');
  driverToken = (await request(app).post('/api/auth/login')
    .send({ email: 'un@a.test', password })).body.accessToken;
});
afterAll(async () => { await pool?.end(); });

describe('commandes', () => {
  let order: string;

  it('crée une commande avec un numéro de suivi', async () => {
    const res = await createOrder({ amountToCollect: '25.5', scheduledDate: '2030-01-15' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: 'en_attente', driverId: null, amountToCollect: '25.500', scheduledDate: '2030-01-15',
    });
    expect(res.body.trackingNumber).toMatch(/^LV[0-9A-F]{12}$/);
    expect(res.body.history).toHaveLength(1);
    order = res.body.id;
  });

  it('valide les champs obligatoires et les montants', async () => {
    expect((await createOrder({ recipientName: ' ' })).status).toBe(400);
    expect((await createOrder({ amountToCollect: -1 })).status).toBe(400);
  });

  it('reste invisible et intouchable pour une autre entreprise et pour un livreur', async () => {
    expect((await call(adminB).get('/orders')).body.total).toBe(0);
    expect((await call(adminB).get(`/orders/${order}`)).status).toBe(404);
    expect((await call(adminB).patch(`/orders/${order}`, { notes: 'x' })).status).toBe(404);
    expect((await assign(order, null, adminB)).status).toBe(404);
    expect((await createOrder({ driverId: driver1 }, adminB)).status).toBe(404);
    expect((await call(driverToken).get('/orders')).status).toBe(403);
  });

  it('affecte, désaffecte et suit les statuts avec leur historique', async () => {
    expect((await setStatus(order, 'livree')).status).toBe(409);
    expect((await assign(order, driver1)).body.status).toBe('assignee');
    expect((await assign(order, null)).body.status).toBe('en_attente');
    await assign(order, driver1);
    await setStatus(order, 'recuperee');
    expect((await assign(order, null)).status).toBe(409);
    expect((await assign(order, driver2)).body).toMatchObject({ status: 'recuperee', driverId: driver2 });
    expect((await call(adminA).patch(`/orders/${order}`, { notes: 'x' })).status).toBe(409);
    await setStatus(order, 'en_livraison');
    await setStatus(order, 'echec', 'Client absent');
    await setStatus(order, 'en_livraison');
    const done = await setStatus(order, 'livree');
    expect(done.body.status).toBe('livree');
    expect(done.body.history.find((h: { status: string }) => h.status === 'echec'))
      .toMatchObject({ note: 'Client absent', changedBy: 'Admin a' });
    expect((await assign(order, driver1)).status).toBe(409);
  });

  it('filtre par statut, livreur, ville, recherche et période', async () => {
    await createOrder({ recipientName: 'Paul %_', deliveryCity: 'Paris', recipientPhone: '0700000000' });
    expect(await total('status=livree')).toBe(1);
    expect(await total(`driverId=${driver2}`)).toBe(1);
    expect(await total('city=par')).toBe(1);
    expect(await total('q=jeanne')).toBe(1);
    expect(await total('q=070000')).toBe(1);
    expect(await total(`q=${encodeURIComponent('%_')}`)).toBe(1);
    expect(await total('from=2999-01-01T00:00:00Z')).toBe(0);
    expect(await total('to=2999-01-01T00:00:00Z')).toBe(2);
    expect((await call(adminA).get('/orders?status=inconnu')).status).toBe(400);
  });

  it('gère les commandes d’un livreur qu’on désactive', async () => {
    const waiting = (await createOrder({ driverId: driver1 })).body.id;
    const carried = (await createOrder({ driverId: driver1 })).body.id;
    await setStatus(carried, 'recuperee');
    const deactivate = () => call(adminA).patch(`/drivers/${driver1}`, { isActive: false });
    expect((await deactivate()).status).toBe(409);
    await assign(carried, driver2);
    expect((await deactivate()).status).toBe(200);
    expect((await call(adminA).get(`/orders/${waiting}`)).body)
      .toMatchObject({ status: 'en_attente', driverId: null });
    expect((await assign(waiting, driver1)).status).toBe(409);
  });

  it('applique la limite mensuelle du plan', async () => {
    await owner(DB, `UPDATE plans SET max_orders_per_month = 1 WHERE code = 'starter'`);
    const res = await createOrder();
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/Limite mensuelle/);
  });
});
