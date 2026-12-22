import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import express from 'express';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { migrate } from '../src/db/migrate.js';
import { createPool } from '../src/db/pool.js';
import { registerVerified } from './helpers.js';

const DB = 'livraison_test_admin';
const password = randomBytes(12).toString('hex');
let pool: pg.Pool;
let app: express.Express;
let root: string;
let admin: string;
let companyId: string;

async function owner(database: string, sql: string, params: unknown[] = []) {
  const client = new pg.Client({
    host: config.dbHost, port: config.dbPort, database,
    user: 'postgres', password: config.ownerPassword(),
  });
  await client.connect();
  try { return await client.query(sql, params); } finally { await client.end(); }
}

const call = (token: string, method: 'get' | 'post' | 'patch' | 'put' | 'delete', url: string, body?: object) =>
  request(app)[method](`/api${url}`).set('Authorization', `Bearer ${token}`).send(body);
const login = async (email: string) =>
  (await request(app).post('/api/auth/login').send({ email, password })).body.accessToken as string;
const addDriver = (n: number) =>
  call(admin, 'post', '/drivers', { fullName: 'Livreur', email: `l${n}@s.test`, password });
const companies = async () => (await call(root, 'get', '/admin/companies')).body;
const planId = async (code: string) =>
  (await call(root, 'get', '/admin/plans')).body.find((p: { code: string }) => p.code === code).id as number;
const subscribe = (body: object) => call(root, 'put', `/admin/companies/${companyId}/subscription`, body);

beforeAll(async () => {
  await owner('postgres', `DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  await owner('postgres', `CREATE DATABASE ${DB}`);
  await migrate(DB);
  pool = createPool(DB);
  app = createApp(pool);
  await owner(DB, `INSERT INTO users (role, full_name, email, password_hash)
    VALUES ('super_admin', 'Root', 'root@s.test', $1)`, [await bcrypt.hash(password, 12)]);
  root = await login('root@s.test');
  await registerVerified(app, DB, {
    companyName: 'Société', fullName: 'Admin', email: 'admin@s.test', password, planCode: 'starter',
  });
  admin = await login('admin@s.test');
});
afterAll(async () => { await pool?.end(); });

describe('super administrateur', () => {
  it('liste les entreprises avec leur consommation', async () => {
    await addDriver(1);
    const list = await companies();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      name: 'Société', adminEmail: 'admin@s.test', planName: 'Starter',
      subscriptionStatus: 'essai', activeDrivers: 1, ordersThisMonth: 0, expired: false,
    });
    companyId = list[0].id;
  });

  it('est interdit aux autres rôles', async () => {
    for (const token of [admin, await login('l1@s.test')]) {
      expect((await call(token, 'get', '/admin/companies')).status).toBe(403);
      expect((await call(token, 'post', '/admin/plans', {})).status).toBe(403);
    }
  });

  it('suspend et réactive, et change la devise', async () => {
    const patch = (body: object) => call(root, 'patch', `/admin/companies/${companyId}`, body);
    expect((await patch({ status: 'suspendue' })).status).toBe(204);
    expect((await call(admin, 'get', '/auth/me')).status).toBe(403);
    expect((await patch({ status: 'active', currency: 'tnd' })).status).toBe(204);
    expect((await call(admin, 'get', '/auth/me')).body.company.currency).toBe('TND');
    expect((await patch({ currency: 'ZZ1' })).status).toBe(400);
  });

  it('crée et modifie des plans ; un plan retiré n’est plus proposé', async () => {
    const plan = { code: 'solo', name: 'Solo', priceMonthly: '9', maxDrivers: '1', maxOrdersPerMonth: '' };
    const created = await call(root, 'post', '/admin/plans', plan);
    expect(created.body).toMatchObject({ maxDrivers: 1, maxOrdersPerMonth: null, isActive: true });
    expect((await call(root, 'post', '/admin/plans', plan)).status).toBe(409);
    await call(root, 'patch', `/admin/plans/${created.body.id}`, { isActive: false });
    const offered = (await request(app).get('/api/plans')).body.map((p: { code: string }) => p.code);
    expect(offered).not.toContain('solo');
  });

  it('change d’abonnement en gardant l’historique, et la limite suit', async () => {
    for (const n of [2, 3]) expect((await addDriver(n)).status).toBe(201);
    expect((await addDriver(4)).status).toBe(409);
    const res = await subscribe({ planId: await planId('pro'), status: 'active', endsOn: '' });
    expect(res.status).toBe(204);
    expect((await addDriver(4)).status).toBe(201);
    const history = await owner(DB, 'SELECT status FROM subscriptions ORDER BY created_at');
    expect(history.rows.map((r) => r.status)).toEqual(['annulee', 'active']);
  });

  it('refuse une échéance passée, et bloque les créations sans abonnement', async () => {
    const pro = await planId('pro');
    expect((await subscribe({ planId: pro, status: 'active', endsOn: '2000-01-01' })).status).toBe(400);
    expect((await subscribe({ planId: pro, status: 'essai', endsOn: '' })).status).toBe(400);
    expect((await call(root, 'delete', `/admin/companies/${companyId}/subscription`)).status).toBe(204);
    expect((await addDriver(5)).body.message).toMatch(/Aucun abonnement/);
    expect((await companies())[0].planName).toBeNull();
  });
});
