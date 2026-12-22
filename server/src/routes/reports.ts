import { Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { withContext } from '../db/pool.js';
import { contextOf, requireAuth } from '../middleware/auth.js';

const MAX_ORDERS = 5000;
const instant = z.iso.datetime({ offset: true, message: 'Période invalide.' });
const periodSchema = z.object({ from: instant, to: instant })
  .refine((p) => new Date(p.from) < new Date(p.to), 'La date de début doit précéder la date de fin.');

/** Rapports d'une période [from, to[, pour l'écran et l'export. */
export function reportsRouter(pool: pg.Pool): Router {
  const router = Router();
  router.use(requireAuth(pool, 'company_admin'));

  router.get('/', async (req, res) => {
    const { from, to } = periodSchema.parse(req.query);
    res.json(await withContext(pool, contextOf(req.account!), async (c) => {
      const totals = await c.query(
        `SELECT count(*) FILTER (WHERE created_at >= $1 AND created_at < $2)::int AS created,
                count(*) FILTER (WHERE status = 'livree' AND delivered_at >= $1 AND delivered_at < $2)::int AS delivered,
                COALESCE(sum(amount_to_collect) FILTER (WHERE status = 'livree' AND delivered_at >= $1 AND delivered_at < $2), 0)::text AS collected,
                COALESCE(sum(delivery_fee) FILTER (WHERE status = 'livree' AND delivered_at >= $1 AND delivered_at < $2), 0)::text AS fees
           FROM orders`,
        [from, to],
      );
      const drivers = await c.query(
        `WITH done AS (
           SELECT driver_id, count(*)::int AS delivered, sum(amount_to_collect) AS collected, sum(delivery_fee) AS fees
             FROM orders WHERE status = 'livree' AND delivered_at >= $1 AND delivered_at < $2
            GROUP BY driver_id
         ), failed AS (
           SELECT o.driver_id, count(*)::int AS failures
             FROM order_status_history h JOIN orders o ON o.id = h.order_id
            WHERE h.status = 'echec' AND h.changed_at >= $1 AND h.changed_at < $2
            GROUP BY o.driver_id
         )
         SELECT u.id, u.full_name AS "fullName", COALESCE(done.delivered, 0) AS delivered,
                COALESCE(failed.failures, 0) AS failures,
                COALESCE(done.collected, 0)::text AS collected, COALESCE(done.fees, 0)::text AS fees
           FROM users u
           LEFT JOIN done ON done.driver_id = u.id
           LEFT JOIN failed ON failed.driver_id = u.id
          WHERE u.role = 'driver' AND (done.driver_id IS NOT NULL OR failed.driver_id IS NOT NULL)
          ORDER BY COALESCE(done.delivered, 0) DESC, u.full_name`,
        [from, to],
      );
      const orders = await c.query(
        `SELECT o.tracking_number AS "trackingNumber", o.created_at AS "createdAt", o.status,
                o.recipient_name AS "recipientName", o.recipient_phone AS "recipientPhone",
                o.delivery_address AS "deliveryAddress", o.delivery_city AS "deliveryCity",
                u.full_name AS "driverName", o.amount_to_collect AS "amountToCollect",
                o.delivery_fee AS "deliveryFee", o.delivered_at AS "deliveredAt",
                o.remittance_id IS NOT NULL AS remitted
           FROM orders o LEFT JOIN users u ON u.id = o.driver_id
          WHERE o.created_at >= $1 AND o.created_at < $2
          ORDER BY o.created_at, o.id LIMIT ${MAX_ORDERS + 1}`,
        [from, to],
      );
      return {
        totals: totals.rows[0],
        drivers: drivers.rows,
        orders: orders.rows.slice(0, MAX_ORDERS),
        truncated: orders.rows.length > MAX_ORDERS,
      };
    }));
  });

  return router;
}
