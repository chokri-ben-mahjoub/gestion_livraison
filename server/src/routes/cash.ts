import { Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { withContext } from '../db/pool.js';
import { HttpError } from '../errors.js';
import { contextOf, requireAuth } from '../middleware/auth.js';

const remittanceSchema = z.object({
  driverId: z.uuid('Livreur invalide.'),
  // Les commandes affichées à l'écran : une livraison arrivée entre-temps n'est pas validée à l'aveugle.
  orderIds: z.array(z.uuid('Commande invalide.')).min(1, 'Aucune commande à encaisser.').max(1000),
});

const PENDING = `status = 'livree' AND remittance_id IS NULL AND amount_to_collect > 0`;

/** Caisse : ce que chaque livreur doit remettre, et l'historique des remises. */
export function cashRouter(pool: pg.Pool): Router {
  const router = Router();
  router.use(requireAuth(pool, 'company_admin'));

  router.get('/', async (req, res) => {
    res.json(await withContext(pool, contextOf(req.account!), async (c) => {
      const drivers = await c.query(
        `SELECT u.id, u.full_name AS "fullName", sum(o.amount_to_collect)::text AS total,
                json_agg(json_build_object(
                  'id', o.id, 'trackingNumber', o.tracking_number, 'recipientName', o.recipient_name,
                  'amount', o.amount_to_collect::text, 'deliveredAt', o.delivered_at
                ) ORDER BY o.delivered_at) AS orders
           FROM (SELECT * FROM orders WHERE ${PENDING}) o
           JOIN users u ON u.id = o.driver_id
          GROUP BY u.id, u.full_name
          ORDER BY sum(o.amount_to_collect) DESC`,
      );
      const history = await c.query(
        `SELECT r.id, d.full_name AS "driverName", r.amount::text AS amount, r.order_count AS "orderCount",
                a.full_name AS "receivedBy", r.created_at AS "createdAt"
           FROM cash_remittances r
           JOIN users d ON d.id = r.driver_id
           LEFT JOIN users a ON a.id = r.received_by
          ORDER BY r.created_at DESC LIMIT 30`,
      );
      return { drivers: drivers.rows, history: history.rows };
    }));
  });

  router.post('/remittances', async (req, res) => {
    const data = remittanceSchema.parse(req.body);
    const ids = [...new Set(data.orderIds)];
    const remittance = await withContext(pool, contextOf(req.account!), async (c) => {
      // Verrou : deux validations simultanées ne comptent pas deux fois la même commande.
      const orders = await c.query(
        `SELECT id FROM orders WHERE id = ANY($1::uuid[]) AND driver_id = $2 AND ${PENDING} FOR UPDATE`,
        [ids, data.driverId],
      );
      if (orders.rowCount !== ids.length) {
        throw new HttpError(409, 'La caisse a changé. Vérifiez le montant avant de valider.');
      }
      const created = await c.query(
        `INSERT INTO cash_remittances (company_id, driver_id, amount, order_count, received_by)
         SELECT $1, $2, sum(amount_to_collect), count(*), $3 FROM orders WHERE id = ANY($4::uuid[])
         RETURNING id, amount::text AS amount, order_count AS "orderCount"`,
        [req.account!.company_id, data.driverId, req.account!.id, ids],
      );
      await c.query('UPDATE orders SET remittance_id = $1 WHERE id = ANY($2::uuid[])', [created.rows[0].id, ids]);
      return created.rows[0];
    });
    res.status(201).json(remittance);
  });

  return router;
}
