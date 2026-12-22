import { Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { withContext } from '../db/pool.js';
import { contextOf, requireAuth } from '../middleware/auth.js';

const schema = z.object({
  // « +216 », « 216 » ou vide pour l'effacer.
  dialCode: z.string().trim().transform((v) => v.replace(/^(\+|00)/, ''))
    .pipe(z.string().regex(/^([1-9]\d{0,3})?$/, 'Indicatif invalide (exemple : +216).'))
    .transform((v) => v || null),
});

/** Réglages que l'administrateur gère lui-même. */
export function companyRouter(pool: pg.Pool): Router {
  const router = Router();
  router.use(requireAuth(pool, 'company_admin'));

  router.patch('/', async (req, res) => {
    const { dialCode } = schema.parse(req.body);
    await withContext(pool, contextOf(req.account!), (c) =>
      c.query('UPDATE companies SET dial_code = $2 WHERE id = $1', [req.account!.company_id, dialCode]));
    res.json({ dialCode });
  });

  return router;
}
