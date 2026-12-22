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

const DB = 'livraison_test_dashboard';
const password = randomBytes(12).toString('hex');
let pool: pg.Pool;
let app: express.Express;
let adminA: string;
let adminB: string;
let driverId: string;

async function owner(sql: string) {
  const client = new pg.Client({
    host: config.dbHost, port: config.dbPort, database: 'postgres',
    user: 'postgres', password: config.ownerPassword(),
  });
  await client.connect();
  try { await client.query(sql); } finally { await client.end(); }
}

const post = (token: string, url: string, body: object) =>
  request(app).post(`/api${url}`).set('Authorization', `Bearer ${token}`).send(body);
const dashboard = (token: string, query = '') =>
  request(app).get(`/api/dashboard${query}`).set('Authorization', `Bearer ${token}`);
const register = async (key: string) => (await registerVerified(app, DB, {
  companyName: key, fullName: `Admin ${key}`, email: `admin@${key}.test`, password, planCode: 'starter',
})).body.accessToken as string;

beforeAll(async () => {
  await owner(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  await owner(`CREATE DATABASE ${DB}`);
  await migrate(DB);
  pool = createPool(DB);
  app = createApp(pool);
  adminA = await register('da');
  adminB = await register('db');
  driverId = (await post(adminA, '/drivers', { fullName: 'Livreur', email: 'l@da.test', password })).body.id;
  const base = {
    recipientName: 'X', recipientPhone: '0', pickupAddress: 'A', deliveryAddress: 'B',
    deliveryCity: 'Lyon', amountToCollect: 20, deliveryFee: 3,
  };
  const delivered = (await post(adminA, '/orders', { ...base, driverId })).body.id;
  for (const status of ['recuperee', 'en_livraison', 'livree']) {
    await post(adminA, `/orders/${delivered}/status`, { status });
  }
  await post(adminA, '/orders', base);
});
afterAll(async () => { await pool?.end(); });

describe('tableau de bord', () => {
  it('calcule les chiffres de la période', async () => {
    const { body } = await dashboard(adminA, '?tz=Europe/Paris');
    expect(body.totals).toEqual({
      waiting: 1, inProgress: 0, created: 2, delivered: 1, returned: 0,
      collected: '20.000', fees: '3.000',
    });
    expect(body.daily).toHaveLength(7);
    expect(body.daily.at(-1)).toMatchObject({ created: 2, delivered: 1 });
    expect(body.drivers).toEqual([
      { id: driverId, fullName: 'Livreur', delivered: 1, inProgress: 0, collected: '20.000' },
    ]);
    expect(body.quota).toEqual({ maxDrivers: 3, maxOrders: 200, drivers: 1, orders: 2 });
    expect((await dashboard(adminA, '?days=30&tz=inconnu')).body.daily).toHaveLength(30);
  });

  it('ne montre rien d’une autre entreprise', async () => {
    const { body } = await dashboard(adminB);
    expect(body.totals).toMatchObject({ waiting: 0, created: 0, delivered: 0, collected: '0' });
    expect(body.drivers).toEqual([]);
    expect(body.activity).toEqual([]);
    expect(body.quota).toMatchObject({ drivers: 0, orders: 0 });
  });

  it('est réservé à l’administrateur', async () => {
    const login = await request(app).post('/api/auth/login').send({ email: 'l@da.test', password });
    expect((await dashboard(login.body.accessToken)).status).toBe(403);
  });
});
