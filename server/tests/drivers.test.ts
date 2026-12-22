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

const DB = 'livraison_test_drivers';
const password = randomBytes(12).toString('hex');
let pool: pg.Pool;
let app: express.Express;
let adminA: string;
let adminB: string;

async function owner(database: string, sql: string) {
  const client = new pg.Client({
    host: config.dbHost, port: config.dbPort, database,
    user: 'postgres', password: config.ownerPassword(),
  });
  await client.connect();
  try { return await client.query(sql); } finally { await client.end(); }
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const register = async (key: string) => (await registerVerified(app, DB, {
  companyName: `Société ${key}`, fullName: `Admin ${key}`, email: `admin@${key}.test`,
  password, planCode: 'starter',
})).body.accessToken as string;
const create = (token: string, email: string, extra: object = {}) =>
  request(app).post('/api/drivers').set(bearer(token))
    .send({ fullName: 'Livreur Test', email, password, ...extra });
const update = (token: string, id: string, body: object) =>
  request(app).patch(`/api/drivers/${id}`).set(bearer(token)).send(body);
const list = (token: string) => request(app).get('/api/drivers').set(bearer(token));
const login = (email: string, pwd = password) =>
  request(app).post('/api/auth/login').send({ email, password: pwd });

beforeAll(async () => {
  await owner('postgres', `DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  await owner('postgres', `CREATE DATABASE ${DB}`);
  await migrate(DB);
  pool = createPool(DB);
  app = createApp(pool);
  adminA = await register('a');
  adminB = await register('b');
});
afterAll(async () => { await pool?.end(); });

describe('livreurs', () => {
  let id: string;

  it('crée un livreur qui peut se connecter', async () => {
    const res = await create(adminA, 'Un@a.test', { zone: 'Centre', phone: '' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ email: 'un@a.test', zone: 'Centre', phone: null, isActive: true });
    expect(JSON.stringify(res.body)).not.toContain('password');
    id = res.body.id;
    expect((await login('un@a.test')).body.user.role).toBe('driver');
  });

  it('reste invisible et intouchable pour une autre entreprise', async () => {
    expect((await list(adminB)).body.drivers).toHaveLength(0);
    expect((await update(adminB, id, { fullName: 'Intrus' })).status).toBe(404);
    expect((await update(adminB, id, { password: `${password}x` })).status).toBe(404);
    expect((await login('un@a.test')).status).toBe(200);
  });

  it('est interdit à un livreur', async () => {
    const { body } = await login('un@a.test');
    expect((await list(body.accessToken)).status).toBe(403);
    expect((await create(body.accessToken, 'autre@a.test')).status).toBe(403);
  });

  it('refuse un e-mail déjà pris', async () => {
    expect((await create(adminA, 'un@a.test')).status).toBe(409);
    expect((await create(adminA, 'admin@b.test')).status).toBe(409);
  });

  it('ne modifie que les champs envoyés', async () => {
    const res = await update(adminA, id, { vehiclePlate: 'AB-123' });
    expect(res.body).toMatchObject({ vehiclePlate: 'AB-123', zone: 'Centre' });
  });

  it('ferme les sessions d’un livreur désactivé', async () => {
    const session = await login('un@a.test');
    const cookie = session.headers['set-cookie']![0]!.split(';')[0]!;
    expect((await update(adminA, id, { isActive: false })).body.isActive).toBe(false);
    expect((await request(app).post('/api/auth/refresh').set('Cookie', cookie)).status).toBe(401);
    expect((await login('un@a.test')).status).toBe(403);
    await update(adminA, id, { isActive: true });
  });

  it('applique la limite à la création et à la réactivation', async () => {
    expect((await create(adminA, 'deux@a.test')).status).toBe(201);
    const third = await create(adminA, 'trois@a.test');
    expect(third.status).toBe(201);
    const fourth = await create(adminA, 'quatre@a.test');
    expect(fourth.status).toBe(409);
    expect(fourth.body.message).toMatch(/Limite de livreurs/);

    await update(adminA, third.body.id, { isActive: false });
    expect((await create(adminA, 'quatre@a.test')).status).toBe(201);
    expect((await update(adminA, third.body.id, { isActive: true })).status).toBe(409);
    expect((await list(adminA)).body).toMatchObject({ maxDrivers: 3, subscribed: true });
  });

  it('reste modifiable après une baisse de la limite', async () => {
    await owner(DB, `UPDATE plans SET max_drivers = 1 WHERE code = 'starter'`);
    expect((await update(adminA, id, { fullName: 'Nouveau Nom', isActive: true })).status).toBe(200);
  });
});
