import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import type pg from 'pg';
import { ZodError } from 'zod';
import { config } from './config.js';
import { HttpError } from './errors.js';
import { createMailer, type Mailer } from './mailer.js';
import { sendPush, type PushSender } from './push.js';
import { adminRouter } from './routes/admin.js';
import { authRouter } from './routes/auth.js';
import { cashRouter } from './routes/cash.js';
import { companyRouter } from './routes/company.js';
import { coursesRouter } from './routes/courses.js';
import { dashboardRouter } from './routes/dashboard.js';
import { driversRouter } from './routes/drivers.js';
import { ordersRouter } from './routes/orders.js';
import { pushRouter } from './routes/push.js';
import { reportsRouter } from './routes/reports.js';
import { trackRouter } from './routes/track.js';

export function createApp(pool: pg.Pool, mailer: Mailer = createMailer(), push: PushSender = sendPush) {
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.use(helmet({
    // Fonds de carte du suivi.
    contentSecurityPolicy: { directives: { imgSrc: ["'self'", 'data:', 'https://tile.openstreetmap.org'] } },
  }));
  // Un import de 500 commandes dépasse la taille autorisée ailleurs.
  app.use('/api/orders/import', express.json({ limit: '1mb' }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/api/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'base indisponible' });
    }
  });

  app.get('/api/plans', async (_req, res) => {
    const { rows } = await pool.query(
      `SELECT code, name, price_monthly AS "priceMonthly", max_drivers AS "maxDrivers",
              max_orders_per_month AS "maxOrdersPerMonth"
         FROM plans WHERE is_active ORDER BY price_monthly`,
    );
    res.json(rows);
  });

  app.use('/api/auth', authRouter(pool, mailer));
  app.use('/api/drivers', driversRouter(pool));
  app.use('/api/orders', ordersRouter(pool, push));
  app.use('/api/courses', coursesRouter(pool));
  app.use('/api/cash', cashRouter(pool));
  app.use('/api/company', companyRouter(pool));
  app.use('/api/reports', reportsRouter(pool));
  app.use('/api/push', pushRouter(pool, push));
  app.use('/api/track', trackRouter(pool));
  app.use('/api/dashboard', dashboardRouter(pool));
  app.use('/api/admin', adminRouter(pool));

  app.use('/api', (_req, res) => {
    res.status(404).json({ message: 'Ressource introuvable' });
  });

  // En production, l'API sert aussi l'interface compilée.
  if (config.production) {
    const dist = fileURLToPath(new URL('../../client/dist/', import.meta.url));
    app.use(express.static(dist, { index: false }));
    app.get('/{*path}', (_req, res) => {
      res.sendFile('index.html', { root: dist });
    });
  }

  const onError: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof ZodError) {
      res.status(400).json({ message: error.issues[0]?.message ?? 'Données invalides.' });
    } else if (error instanceof HttpError) {
      res.status(error.status).json({ message: error.message, code: error.code });
    } else if (error?.code === 'P0001') {
      // Règle métier levée par la base (limite du plan, abonnement).
      res.status(409).json({ message: error.message });
    } else if (error?.code === '23514') {
      res.status(409).json({ message: 'Changement impossible depuis le statut actuel.' });
    } else if (error?.status >= 400 && error?.status < 500) {
      res.status(error.status).json({ message: 'Requête invalide.' });
    } else {
      console.error(error);
      res.status(500).json({ message: 'Une erreur est survenue.' });
    }
  };
  app.use(onError);

  return app;
}
