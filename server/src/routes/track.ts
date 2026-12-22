import { Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { HttpError } from '../errors.js';
import { limit } from '../rateLimit.js';

const number = z.string().trim().toUpperCase().regex(/^LV[0-9A-F]{12}$/);
const notFound = () => new HttpError(404, 'Aucune livraison ne correspond à ce numéro.');

/** Suivi sans compte. Le débit est limité pour empêcher d'essayer des numéros en série. */
export function trackRouter(pool: pg.Pool): Router {
  const router = Router();
  router.use(limit(200, 'Trop de recherches. Réessayez dans quelques minutes.'));

  router.get('/:number', async (req, res) => {
    const parsed = number.safeParse(req.params.number);
    if (!parsed.success) throw notFound();
    const { rows } = await pool.query('SELECT * FROM track_order($1)', [parsed.data]);
    const last = rows.at(-1);
    if (!last) throw notFound();
    const position = await pool.query(
      'SELECT latitude, longitude, updated_at AS "updatedAt" FROM track_position($1)', [parsed.data]);
    res.json({
      position: position.rows[0] ?? null,
      trackingNumber: last.tracking_number,
      companyName: last.company_name,
      deliveryCity: last.delivery_city,
      status: last.status,
      history: rows.map((r) => ({ status: r.status, changedAt: r.changed_at })),
    });
  });

  return router;
}
