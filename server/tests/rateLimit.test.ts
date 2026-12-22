import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../src/config.js';
import { limit } from '../src/rateLimit.js';

const initial = config.onRender;
beforeAll(() => { config.onRender = true; });
afterAll(() => { config.onRender = initial; });

function build(max: number) {
  const app = express();
  app.get('/', ...limit(max, 'trop'), (_req, res) => { res.sendStatus(200); });
  return app;
}
const call = (app: express.Express, headers: Record<string, string>) =>
  request(app).get('/').set(headers);

describe('limite de débit derrière Vercel et Render', () => {
  it('distingue deux visiteurs relayés par la même adresse', async () => {
    const app = build(2);
    const first = { 'cf-connecting-ip': '198.51.100.1', 'x-vercel-forwarded-for': '203.0.113.1' };
    const second = { ...first, 'x-vercel-forwarded-for': '203.0.113.2' };
    expect((await call(app, first)).status).toBe(200);
    expect((await call(app, first)).status).toBe(200);
    expect((await call(app, first)).status).toBe(429);
    expect((await call(app, second)).status).toBe(200);
  });

  it('plafonne une connexion qui invente des visiteurs', async () => {
    const app = build(1);
    const statuses: number[] = [];
    for (let i = 0; i < 25; i += 1) {
      statuses.push((await call(app, {
        'cf-connecting-ip': '198.51.100.9', 'x-vercel-forwarded-for': `203.0.113.${i}`,
      })).status);
    }
    expect(statuses.filter((s) => s === 200)).toHaveLength(20);
  });
});
