import { Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { withContext } from '../db/pool.js';
import { HttpError } from '../errors.js';
import { contextOf, requireAuth } from '../middleware/auth.js';

const currencies = new Set(Intl.supportedValuesOf('currency'));
const companySchema = z.object({
  status: z.enum(['active', 'suspendue']),
  currency: z.string().toUpperCase().refine((v) => currencies.has(v), 'Code de devise inconnu.'),
}).partial();

const subscriptionSchema = z.object({
  planId: z.coerce.number().int().positive('Choisissez un plan.'),
  status: z.enum(['essai', 'active']),
  // Dernier jour inclus ; vide = sans échéance.
  endsOn: z.union([z.iso.date('Date invalide.'), z.literal('')]).transform((v) => v || null),
}).refine((v) => !v.endsOn || v.endsOn >= new Date().toISOString().slice(0, 10),
  'La date de fin est déjà passée.')
  .refine((v) => v.status !== 'essai' || v.endsOn, 'Un essai doit avoir une date de fin.');

/** Vide = illimité. */
const limit = z.union([z.literal(''), z.null(), z.coerce.number().int().positive('Limite invalide.').max(1_000_000)])
  .transform((v) => (v === '' ? null : v));
const planShape = {
  name: z.string().trim().min(2, 'Nom trop court.').max(50),
  priceMonthly: z.coerce.number('Prix invalide.').min(0, 'Prix invalide.').max(9_999_999),
  maxDrivers: limit,
  maxOrdersPerMonth: limit,
};
const newPlanSchema = z.object({
  code: z.string().regex(/^[a-z0-9-]{2,30}$/, 'Code : minuscules, chiffres et tirets.'),
  ...planShape,
});
const planSchema = z.object({ ...planShape, isActive: z.boolean() }).partial();

const PLAN_COLUMNS: Record<string, string> = {
  code: 'code', name: 'name', priceMonthly: 'price_monthly', maxDrivers: 'max_drivers',
  maxOrdersPerMonth: 'max_orders_per_month', isActive: 'is_active',
};
const PLAN_FIELDS = `id, code, name, price_monthly AS "priceMonthly", max_drivers AS "maxDrivers",
  max_orders_per_month AS "maxOrdersPerMonth", is_active AS "isActive"`;

export function adminRouter(pool: pg.Pool): Router {
  const router = Router();
  router.use(requireAuth(pool, 'super_admin'));

  router.get('/companies', async (req, res) => {
    const { rows } = await withContext(pool, contextOf(req.account!), (c) => c.query(
      `SELECT c.id, c.name, c.status, c.currency, c.created_at AS "createdAt",
              (SELECT u.email FROM users u WHERE u.company_id = c.id AND u.role = 'company_admin'
                ORDER BY u.created_at LIMIT 1) AS "adminEmail",
              s.plan_id AS "planId", p.name AS "planName", s.status AS "subscriptionStatus",
              s.ends_at AS "endsAt", (s.ends_at <= now()) IS TRUE AS expired,
              COALESCE(g.active_drivers, 0)::int AS "activeDrivers",
              COALESCE(g.orders_this_month, 0)::int AS "ordersThisMonth"
         FROM companies c
         LEFT JOIN subscriptions s ON s.company_id = c.id AND s.status IN ('essai', 'active')
         LEFT JOIN plans p ON p.id = s.plan_id
         LEFT JOIN platform_usage() g ON g.company_id = c.id
        ORDER BY c.created_at DESC`,
    ));
    res.json(rows);
  });

  router.patch('/companies/:id', async (req, res) => {
    const id = z.uuid('Identifiant invalide.').parse(req.params.id);
    const data = companySchema.parse(req.body);
    const result = await withContext(pool, contextOf(req.account!), (c) => c.query(
      `UPDATE companies SET status = COALESCE($2, status), currency = COALESCE($3, currency)
        WHERE id = $1`,
      [id, data.status ?? null, data.currency ?? null],
    ));
    if (!result.rowCount) throw new HttpError(404, 'Entreprise introuvable.');
    res.status(204).end();
  });

  /** Remplace l'abonnement courant ; l'ancien reste en historique. */
  router.put('/companies/:id/subscription', async (req, res) => {
    const id = z.uuid('Identifiant invalide.').parse(req.params.id);
    const data = subscriptionSchema.parse(req.body);
    await withContext(pool, contextOf(req.account!), async (c) => {
      const company = await c.query('SELECT 1 FROM companies WHERE id = $1 FOR UPDATE', [id]);
      if (!company.rowCount) throw new HttpError(404, 'Entreprise introuvable.');
      const plan = await c.query('SELECT 1 FROM plans WHERE id = $1', [data.planId]);
      if (!plan.rowCount) throw new HttpError(404, 'Plan introuvable.');
      await closeCurrent(c, id);
      await c.query(
        `INSERT INTO subscriptions (company_id, plan_id, status, ends_at)
         VALUES ($1, $2, $3, ($4::date + 1)::timestamp AT TIME ZONE 'UTC')`,
        [id, data.planId, data.status, data.endsOn],
      );
    });
    res.status(204).end();
  });

  router.delete('/companies/:id/subscription', async (req, res) => {
    const id = z.uuid('Identifiant invalide.').parse(req.params.id);
    await withContext(pool, contextOf(req.account!), (c) => closeCurrent(c, id));
    res.status(204).end();
  });

  router.get('/plans', async (req, res) => {
    const { rows } = await withContext(pool, contextOf(req.account!),
      (c) => c.query(`SELECT ${PLAN_FIELDS} FROM plans ORDER BY price_monthly, id`));
    res.json(rows);
  });

  router.post('/plans', async (req, res) => {
    const entries = Object.entries(newPlanSchema.parse(req.body));
    const { rows } = await withContext(pool, contextOf(req.account!), (c) => c.query(
      `INSERT INTO plans (${entries.map(([k]) => PLAN_COLUMNS[k]).join(', ')})
       VALUES (${entries.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING ${PLAN_FIELDS}`,
      entries.map(([, v]) => v),
    )).catch((error) => {
      if (error.code === '23505') throw new HttpError(409, 'Ce code de plan existe déjà.');
      throw error;
    });
    res.status(201).json(rows[0]);
  });

  router.patch('/plans/:id', async (req, res) => {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    const entries = Object.entries(planSchema.parse(req.body)).filter(([, v]) => v !== undefined);
    if (!entries.length) throw new HttpError(400, 'Aucune modification.');
    const { rows } = await withContext(pool, contextOf(req.account!), (c) => c.query(
      `UPDATE plans SET ${entries.map(([k], i) => `${PLAN_COLUMNS[k]} = $${i + 2}`).join(', ')}
        WHERE id = $1 RETURNING ${PLAN_FIELDS}`,
      [id, ...entries.map(([, v]) => v)],
    ));
    if (!rows[0]) throw new HttpError(404, 'Plan introuvable.');
    res.json(rows[0]);
  });

  return router;
}

async function closeCurrent(c: pg.PoolClient, companyId: string): Promise<void> {
  await c.query(
    `UPDATE subscriptions
        SET status = CASE WHEN ends_at <= now() THEN 'expiree'::subscription_status
                          ELSE 'annulee'::subscription_status END
      WHERE company_id = $1 AND status IN ('essai', 'active')`,
    [companyId],
  );
}
