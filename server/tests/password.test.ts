import { randomBytes } from 'node:crypto';
import { createServer, type AddressInfo } from 'node:net';
import express from 'express';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { migrate } from '../src/db/migrate.js';
import { createPool } from '../src/db/pool.js';
import { createMailer, type Mail } from '../src/mailer.js';
import { registerVerified } from './helpers.js';

const DB = 'livraison_test_password';
const first = randomBytes(12).toString('hex');
const second = randomBytes(12).toString('hex');
const third = randomBytes(12).toString('hex');
const sent: Mail[] = [];
// L’inscription envoie aussi un lien de confirmation : on ne garde que les réinitialisations.
const resets = () => sent.filter((m) => m.text.includes('/reinitialisation#'));
let pool: pg.Pool;
let app: express.Express;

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
  const { body } = await registerVerified(app, DB, {
    companyName: 'Société', fullName: 'Admin', email: 'admin@p.test', password: first, planCode: 'starter',
  });
  await request(app).post('/api/drivers').set(bearer(body.accessToken))
    .send({ fullName: 'Livreur', email: 'l@p.test', password: first });
});
afterAll(async () => { await pool?.end(); });

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const login = (email: string, password: string) =>
  request(app).post('/api/auth/login').send({ email, password });
const cookieOf = (res: request.Response) => res.headers['set-cookie']![0]!.split(';')[0]!;
const me = (token: string) => request(app).get('/api/auth/me').set(bearer(token));
const refresh = (cookie: string) => request(app).post('/api/auth/refresh').set('Cookie', cookie);
const change = (token: string, currentPassword: string, password: string) =>
  request(app).post('/api/auth/password/change').set(bearer(token)).send({ currentPassword, password });
const forgot = (email: string) => request(app).post('/api/auth/password/forgot').send({ email });
const reset = (token: string, password: string) =>
  request(app).post('/api/auth/password/reset').send({ token, password });
const tokenOf = (mail: Mail) => mail.text.match(/#([0-9a-f]{64})/)![1]!;

describe('changement de mot de passe', () => {
  it('exige le mot de passe actuel et ferme les autres sessions', async () => {
    const phone = await login('l@p.test', first);
    const laptop = await login('l@p.test', first);
    expect((await change(laptop.body.accessToken, 'faux-mot-de-passe', second)).status).toBe(400);
    expect((await change(laptop.body.accessToken, first, 'court')).status).toBe(400);
    const done = await change(laptop.body.accessToken, first, second);
    expect(done.status).toBe(200);
    expect((await me(done.body.accessToken)).status).toBe(200);
    expect((await refresh(cookieOf(done))).status).toBe(200);
    expect((await me(phone.body.accessToken)).status).toBe(401);
    expect((await refresh(cookieOf(phone))).status).toBe(401);
    expect((await login('l@p.test', first)).status).toBe(401);
    expect((await login('l@p.test', second)).status).toBe(200);
  });
});

describe('réinitialisation', () => {
  it('répond pareil pour un compte inconnu, sans rien envoyer', async () => {
    expect((await forgot('personne@p.test')).status).toBe(204);
    expect(resets()).toHaveLength(0);
  });

  it('envoie un lien à usage unique, sans doublon immédiat', async () => {
    const session = await login('admin@p.test', first);
    expect((await forgot('Admin@p.test')).status).toBe(204);
    await forgot('admin@p.test');
    expect(resets()).toHaveLength(1);
    expect(sent.length).toBeGreaterThan(0);
    expect(resets()[0]!.to).toBe('admin@p.test');
    const token = tokenOf(resets()[0]!);
    const stored = await owner(DB, 'SELECT token_hash FROM password_reset_tokens');
    expect(stored.rows[0].token_hash).not.toBe(token);

    expect((await reset(token, third)).status).toBe(204);
    expect((await reset(token, second)).status).toBe(400);
    expect((await me(session.body.accessToken)).status).toBe(401);
    expect((await refresh(cookieOf(session))).status).toBe(401);
    expect((await login('admin@p.test', third)).status).toBe(200);
  });

  it('confirme aussi l’adresse d’un compte jamais vérifié', async () => {
    await request(app).post('/api/auth/register').send({
      companyName: 'Autre', fullName: 'Admin', email: 'neuf@p.test', password: first, planCode: 'starter',
    });
    await forgot('neuf@p.test');
    const mail = sent.filter((m) => m.to === 'neuf@p.test' && m.text.includes('/reinitialisation#'))[0]!;
    expect((await reset(tokenOf(mail), second)).status).toBe(204);
    expect((await login('neuf@p.test', second)).status).toBe(200);
  });

  it('refuse un lien expiré', async () => {
    await forgot('l@p.test');
    const token = tokenOf(resets().at(-1)!);
    await owner(DB, `UPDATE password_reset_tokens SET expires_at = now() - interval '1 second'`);
    expect((await reset(token, third)).status).toBe(400);
  });
});

describe('envoi SMTP', () => {
  it('remet le message à un serveur SMTP', async () => {
    // Serveur SMTP minimal, local, pour vérifier le transport réel.
    let received = '';
    const server = createServer((socket) => {
      let inData = false;
      socket.write('220 test\r\n');
      socket.on('data', (chunk) => {
        const text = chunk.toString();
        received += text;
        if (inData) {
          if (text.endsWith('\r\n.\r\n')) { inData = false; socket.write('250 OK\r\n'); }
        } else if (text.startsWith('DATA')) {
          inData = true; socket.write('354 go\r\n');
        } else if (text.startsWith('QUIT')) {
          socket.end('221 bye\r\n');
        } else {
          socket.write('250 OK\r\n');
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    try {
      await createMailer(`smtp://127.0.0.1:${port}?ignoreTLS=true`)(
        { to: 'a@p.test', subject: 'Essai', text: 'Bonjour' });
      await vi.waitFor(() => expect(received).toContain('Bonjour'));
      expect(received).toContain('RCPT TO:<a@p.test>');
    } finally {
      server.close();
    }
  });
});
