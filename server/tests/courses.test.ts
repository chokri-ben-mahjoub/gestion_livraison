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

const DB = 'livraison_test_courses';
const password = randomBytes(12).toString('hex');
let pool: pg.Pool;
let app: express.Express;
let admin: string;
let first: { id: string; token: string };
let second: { id: string; token: string };
let order: string;

async function owner(database: string, sql: string) {
  const client = new pg.Client({
    host: config.dbHost, port: config.dbPort, database,
    user: 'postgres', password: config.ownerPassword(),
  });
  await client.connect();
  try { return await client.query(sql); } finally { await client.end(); }
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const post = (token: string, url: string, body: object) =>
  request(app).post(`/api${url}`).set(bearer(token)).send(body);
const courses = (token: string, query = '') =>
  request(app).get(`/api/courses${query}`).set(bearer(token));
const setStatus = (token: string, status: string, note = '') =>
  post(token, `/courses/${order}/status`, { status, note });

async function addDriver(email: string) {
  const { body } = await post(admin, '/drivers', { fullName: 'Livreur', email, password });
  const login = await request(app).post('/api/auth/login').send({ email, password });
  return { id: body.id as string, token: login.body.accessToken as string };
}

beforeAll(async () => {
  await owner('postgres', `DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  await owner('postgres', `CREATE DATABASE ${DB}`);
  await migrate(DB);
  pool = createPool(DB);
  app = createApp(pool);
  admin = (await registerVerified(app, DB, {
    companyName: 'Société', fullName: 'Admin', email: 'admin@c.test', password, planCode: 'starter',
  })).body.accessToken;
  first = await addDriver('un@c.test');
  second = await addDriver('deux@c.test');
  order = (await post(admin, '/orders', {
    recipientName: 'Jeanne', recipientPhone: '0000', pickupAddress: 'Dépôt', deliveryAddress: '1 rue',
    deliveryCity: 'Lyon', notes: 'interne', deliveryFee: 5, driverId: first.id,
  })).body.id;
});
afterAll(async () => { await pool?.end(); });

describe('espace livreur', () => {
  it('liste ses courses sans les informations internes', async () => {
    const res = await courses(first.token);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).not.toHaveProperty('notes');
    expect(res.body[0]).not.toHaveProperty('deliveryFee');
    expect((await courses(second.token)).body).toHaveLength(0);
  });

  it('est réservé aux livreurs, chacun sur ses courses', async () => {
    expect((await courses(admin)).status).toBe(403);
    expect((await setStatus(second.token, 'recuperee')).status).toBe(404);
    expect((await setStatus(first.token, 'annulee')).status).toBe(400);
  });

  it('avance jusqu’à la livraison, avec une raison en cas d’échec', async () => {
    expect((await setStatus(first.token, 'livree')).status).toBe(409);
    expect((await setStatus(first.token, 'recuperee')).status).toBe(200);
    await setStatus(first.token, 'en_livraison');
    expect((await setStatus(first.token, 'echec')).status).toBe(400);
    expect((await setStatus(first.token, 'echec', 'Absent')).status).toBe(200);
    expect((await courses(first.token)).body[0].status).toBe('echec');
    await setStatus(first.token, 'en_livraison');
    expect((await setStatus(first.token, 'livree')).body.status).toBe('livree');
    expect((await courses(first.token)).body).toHaveLength(0);
    expect((await courses(first.token, '?done=true')).body).toHaveLength(1);
  });
});
