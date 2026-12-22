import { randomBytes } from 'node:crypto';
import express from 'express';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { migrate } from '../src/db/migrate.js';
import { createPool } from '../src/db/pool.js';
import type { Mail } from '../src/mailer.js';
import { requireAuth } from '../src/middleware/auth.js';

const DB = 'livraison_test_auth';
const password = randomBytes(12).toString('hex');
const signup = {
  companyName: 'Société Test', fullName: 'Admin Test', email: 'Admin@Societe.test',
  password, planCode: 'starter',
};
let pool: pg.Pool;
let app: express.Express;
const sent: Mail[] = [];
const tokenOf = (mail: Mail) => mail.text.match(/\/verification#([0-9a-f]{64})/)![1]!;
const verify = (token: string) => request(app).post('/api/auth/verify').send({ token });
const resend = (email: string) => request(app).post('/api/auth/verify/resend').send({ email });

async function owner(database: string, sql: string) {
  const client = new pg.Client({
    host: config.dbHost, port: config.dbPort, database,
    user: 'postgres', password: config.ownerPassword(),
  });
  await client.connect();
  try { return await client.query(sql); } finally { await client.end(); }
}

beforeAll(async () => {
  await owner('postgres', `DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  await owner('postgres', `CREATE DATABASE ${DB}`);
  await migrate(DB);
  pool = createPool(DB);
  app = createApp(pool, async (mail) => { sent.push(mail); });
});
afterAll(async () => { await pool?.end(); });

const cookieOf = (res: request.Response) => res.headers['set-cookie']![0]!.split(';')[0]!;
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const login = (pwd = password) =>
  request(app).post('/api/auth/login').send({ email: 'admin@societe.test', password: pwd });

describe('authentification', () => {
  it('inscrit une entreprise sans ouvrir de session, et envoie un lien', async () => {
    const res = await request(app).post('/api/auth/register').send(signup);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ email: 'admin@societe.test' });
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe('admin@societe.test');
  });

  it('refuse la connexion tant que l’adresse n’est pas confirmée', async () => {
    const res = await login();
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('email_non_verifie');
    expect((await login('mauvais-mot-de-passe')).status).toBe(401);
  });

  it('renvoie un lien sans doublon et sans révéler les comptes', async () => {
    expect((await resend('admin@societe.test')).status).toBe(204);
    expect((await resend('personne@societe.test')).status).toBe(204);
    expect(sent).toHaveLength(1);
    await owner(DB, `UPDATE email_verification_tokens SET created_at = now() - interval '3 minutes'`);
    await resend('admin@societe.test');
    expect(sent).toHaveLength(2);
  });

  it('refuse un lien expiré, puis confirme avec un lien valable à usage unique', async () => {
    await owner(DB, `UPDATE email_verification_tokens SET expires_at = now() - interval '1 second'`);
    expect((await verify(tokenOf(sent[1]!))).status).toBe(400);
    await owner(DB, `UPDATE email_verification_tokens SET expires_at = now() + interval '1 hour'`);
    expect((await verify(tokenOf(sent[1]!))).status).toBe(204);
    expect((await verify(tokenOf(sent[0]!))).status).toBe(400);
    const res = await login();
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ role: 'company_admin', email: 'admin@societe.test' });
    expect(res.body.company).toMatchObject({ name: 'Société Test', plan: 'Starter', status: 'essai' });
    expect(res.headers['set-cookie']![0]).toMatch(/HttpOnly.*SameSite=Strict/);
    expect(JSON.stringify(res.body)).not.toContain('password');
  });

  it('refuse un e-mail déjà pris, sans créer d’entreprise orpheline', async () => {
    const res = await request(app).post('/api/auth/register').send(signup);
    expect(res.status).toBe(409);
    expect((await owner(DB, 'SELECT * FROM companies')).rowCount).toBe(1);
  });

  it('valide les champs', async () => {
    const res = await request(app).post('/api/auth/register')
      .send({ ...signup, email: 'x@y.test', password: 'court' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/10 caractères/);
  });

  it('connecte avec le bon mot de passe seulement', async () => {
    expect((await login('mauvais-mot-de-passe')).status).toBe(401);
    const ok = await login();
    expect(ok.status).toBe(200);
    const me = await request(app).get('/api/auth/me').set(bearer(ok.body.accessToken));
    expect(me.body.user.email).toBe('admin@societe.test');
  });

  it('refuse l’absence de jeton et un jeton falsifié', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/auth/me').set(bearer('faux'))).status).toBe(401);
  });

  it('n’accepte un jeton de rafraîchissement qu’une fois, et plus après déconnexion', async () => {
    const first = cookieOf(await login());
    const next = await request(app).post('/api/auth/refresh').set('Cookie', first);
    expect(next.status).toBe(200);
    expect((await request(app).post('/api/auth/refresh').set('Cookie', first)).status).toBe(401);
    const second = cookieOf(next);
    expect((await request(app).post('/api/auth/logout').set('Cookie', second)).status).toBe(204);
    expect((await request(app).post('/api/auth/refresh').set('Cookie', second)).status).toBe(401);
  });

  it('refuse un rôle non autorisé', async () => {
    const guarded = express();
    guarded.get('/x', requireAuth(pool, 'super_admin'), (_req, res) => { res.sendStatus(200); });
    const { body } = await login();
    expect((await request(guarded).get('/x').set(bearer(body.accessToken))).status).toBe(403);
  });

  it('coupe l’accès dès que l’entreprise est suspendue', async () => {
    const { body } = await login();
    await owner(DB, `UPDATE companies SET status = 'suspendue'`);
    const me = await request(app).get('/api/auth/me').set(bearer(body.accessToken));
    expect(me.status).toBe(403);
    expect((await login()).status).toBe(403);
  });
});
