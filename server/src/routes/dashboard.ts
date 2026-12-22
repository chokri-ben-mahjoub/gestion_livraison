import { Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { withContext } from '../db/pool.js';
import { contextOf, requireAuth } from '../middleware/auth.js';

const querySchema = z.object({
  days: z.enum(['7', '30']).default('7').transform(Number),
  tz: z.string().max(64).default('UTC'),
});

// $1 = nombre de jours, $2 = fuseau du navigateur. La période inclut aujourd'hui.
const PERIOD = `period AS (
  SELECT (((now() AT TIME ZONE $2)::date - ($1::int - 1))::timestamp AT TIME ZONE $2) AS start
)`;

export function dashboardRouter(pool: pg.Pool): Router {
  const router = Router();
  router.use(requireAuth(pool, 'company_admin'));

  router.get('/', async (req, res) => {
    const { days, tz } = querySchema.parse(req.query);
    res.json(await withContext(pool, contextOf(req.account!), async (c) => {
      const known = await c.query('SELECT 1 FROM pg_timezone_names WHERE name = $1', [tz]);
      const params = [days, known.rowCount ? tz : 'UTC'];

      const totals = await c.query(
        `WITH ${PERIOD}
         SELECT
           count(*) FILTER (WHERE o.status = 'en_attente')::int AS waiting,
           count(*) FILTER (WHERE o.status IN ('assignee','recuperee','en_livraison','echec'))::int AS "inProgress",
           count(*) FILTER (WHERE o.created_at >= p.start)::int AS created,
           count(*) FILTER (WHERE o.status = 'livree' AND o.delivered_at >= p.start)::int AS delivered,
           count(*) FILTER (WHERE o.status = 'retournee' AND o.updated_at >= p.start)::int AS returned,
           COALESCE(sum(o.amount_to_collect) FILTER (WHERE o.status = 'livree' AND o.delivered_at >= p.start), 0)::text AS collected,
           COALESCE(sum(o.delivery_fee) FILTER (WHERE o.status = 'livree' AND o.delivered_at >= p.start), 0)::text AS fees
         FROM period p LEFT JOIN orders o ON true`,
        params,
      );
      const daily = await c.query(
        `WITH ${PERIOD},
         days AS (
           SELECT generate_series((now() AT TIME ZONE $2)::date - ($1::int - 1),
                                  (now() AT TIME ZONE $2)::date, interval '1 day')::date AS day
         ),
         created AS (
           SELECT (created_at AT TIME ZONE $2)::date AS day, count(*)::int AS n
             FROM orders, period WHERE created_at >= start GROUP BY 1
         ),
         delivered AS (
           SELECT (delivered_at AT TIME ZONE $2)::date AS day, count(*)::int AS n
             FROM orders, period WHERE delivered_at >= start GROUP BY 1
         )
         SELECT days.day::text, COALESCE(created.n, 0) AS created, COALESCE(delivered.n, 0) AS delivered
           FROM days LEFT JOIN created USING (day) LEFT JOIN delivered USING (day)
          ORDER BY days.day`,
        params,
      );
      const byStatus = await c.query(
        `WITH ${PERIOD}
         SELECT status, count(*)::int AS count FROM orders, period
          WHERE created_at >= start GROUP BY status ORDER BY status`,
        params,
      );
      const drivers = await c.query(
        `WITH ${PERIOD}
         SELECT u.id, u.full_name AS "fullName",
                count(o.id) FILTER (WHERE o.status = 'livree' AND o.delivered_at >= p.start)::int AS delivered,
                count(o.id) FILTER (WHERE o.status IN ('assignee','recuperee','en_livraison','echec'))::int AS "inProgress",
                COALESCE(sum(o.amount_to_collect) FILTER (WHERE o.status = 'livree' AND o.delivered_at >= p.start), 0)::text AS collected
           FROM period p
           CROSS JOIN drivers d
           JOIN users u ON u.id = d.user_id
           LEFT JOIN orders o ON o.driver_id = d.user_id
          GROUP BY u.id, u.full_name, u.is_active, p.start
         HAVING u.is_active OR count(o.id) FILTER (WHERE o.status = 'livree' AND o.delivered_at >= p.start) > 0
          ORDER BY delivered DESC, lower(u.full_name)`,
        params,
      );
      const activity = await c.query(
        `SELECT o.id AS "orderId", o.tracking_number AS "trackingNumber", h.status,
                h.changed_at AS "changedAt", u.full_name AS "changedBy"
           FROM order_status_history h
           JOIN orders o ON o.id = h.order_id
           LEFT JOIN users u ON u.id = h.changed_by
          ORDER BY h.changed_at DESC, h.id DESC LIMIT 8`,
      );
      // Mêmes règles de comptage que la limite appliquée par la base.
      const quota = await c.query(
        `SELECT p.max_drivers AS "maxDrivers", p.max_orders_per_month AS "maxOrders",
                (SELECT count(*)::int FROM users WHERE role = 'driver' AND is_active) AS drivers,
                (SELECT count(*)::int FROM orders WHERE created_at >= date_trunc('month', now())) AS orders
           FROM subscriptions s JOIN plans p ON p.id = s.plan_id
          WHERE s.status IN ('essai', 'active') AND (s.ends_at IS NULL OR s.ends_at > now())`,
      );

      return {
        totals: totals.rows[0],
        daily: daily.rows,
        byStatus: byStatus.rows,
        drivers: drivers.rows,
        activity: activity.rows,
        quota: quota.rows[0] ?? null,
      };
    }));
  });

  return router;
}
