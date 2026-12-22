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

const DB = 'livraison_test_track';
let pool: pg.Pool;
let app: express.Express;
let tracking: string;

async function owner(sql: string) {
  const client = new pg.Client({
    host: config.dbHost, port: config.dbPort, database: 'postgres',
    user: 'postgres', password: config.ownerPassword(),
  });
  await client.connect();
  try { await client.query(sql); } finally { await client.end(); }
}

beforeAll(async () => {
  await owner(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  await owner(`CREATE DATABASE ${DB}`);
  await migrate(DB);
  pool = createPool(DB);
  app = createApp(pool);
  const { body } = await registerVerified(app, DB, {
    companyName: 'Société', fullName: 'Admin', email: 'admin@t.test',
    password: randomBytes(12).toString('hex'), planCode: 'starter',
  });
  tracking = (await request(app).post('/api/orders')
    .set('Authorization', `Bearer ${body.accessToken}`)
    .send({
      recipientName: 'Jeanne Secrète', recipientPhone: '0611223344', pickupAddress: 'Dépôt',
      deliveryAddress: '1 rue Cachée', deliveryCity: 'Lyon', notes: 'interne',
    })).body.trackingNumber;
});
afterAll(async () => { await pool?.end(); });

describe('suivi public', () => {
  it('répond sans compte, sans donnée personnelle', async () => {
    const res = await request(app).get(`/api/track/${tracking.toLowerCase()}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ companyName: 'Société', deliveryCity: 'Lyon', status: 'en_attente' });
    expect(res.body.history).toHaveLength(1);
    expect(JSON.stringify(res.body)).not.toMatch(/Jeanne|0611|Cachée|interne/);
  });

  it('répond 404 à un numéro inconnu ou mal formé', async () => {
    for (const value of ['LV000000000000', 'abc', "LV'%20OR%201=1"]) {
      expect((await request(app).get(`/api/track/${value}`)).status, value).toBe(404);
    }
  });

  it('limite le nombre de recherches', async () => {
    let status = 0;
    for (let i = 0; i < 201 && status !== 429; i += 1) {
      status = (await request(app).get('/api/track/abc')).status;
    }
    expect(status).toBe(429);
  });
});
