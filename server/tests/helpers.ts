import type express from 'express';
import pg from 'pg';
import request from 'supertest';
import { config } from '../src/config.js';

/** Inscrit une entreprise, marque son adresse comme vérifiée puis se connecte. */
export async function registerVerified(
  app: express.Express,
  database: string,
  data: { email: string; password: string; [key: string]: string },
) {
  const registered = await request(app).post('/api/auth/register').send(data);
  if (registered.status !== 201) throw new Error(`Inscription refusée : ${registered.text}`);
  const client = new pg.Client({
    host: config.dbHost, port: config.dbPort, database,
    user: 'postgres', password: config.ownerPassword(),
  });
  await client.connect();
  try {
    await client.query('UPDATE users SET email_verified_at = now() WHERE lower(email) = lower($1)', [data.email]);
  } finally {
    await client.end();
  }
  return request(app).post('/api/auth/login').send({ email: data.email, password: data.password });
}
