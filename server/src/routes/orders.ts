import { Router, type Request } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { withContext } from '../db/pool.js';
import { HttpError } from '../errors.js';
import { contextOf, requireAuth } from '../middleware/auth.js';
import { notifyDriver, type PushSender } from '../push.js';

const STATUSES = [
  'en_attente', 'assignee', 'recuperee', 'en_livraison', 'livree', 'echec', 'retournee', 'annulee',
] as const;
const PAGE_SIZE = 20;
const BOARD_SIZE = 200;

const id = z.uuid('Identifiant invalide.');
const required = (label: string, max = 200) =>
  z.string().trim().min(1, `${label} : champ obligatoire.`).max(max);
const optional = z.string().trim().max(1000).transform((v) => v || null);
const amount = z.coerce.number('Montant invalide.').min(0, 'Montant invalide.').max(9_999_999);
const date = z.union([z.iso.date('Date invalide.'), z.literal('')]).transform((v) => v || null);

const shape = {
  recipientName: required('Destinataire'),
  recipientPhone: required('Téléphone', 30),
  pickupAddress: required('Adresse de retrait', 300),
  deliveryAddress: required('Adresse de livraison', 300),
  deliveryCity: required('Ville', 100),
  packageDetails: optional,
  amountToCollect: amount,
  deliveryFee: amount,
  scheduledDate: date,
  notes: optional,
};
const createSchema = z.object({
  ...shape,
  packageDetails: optional.default(null),
  amountToCollect: amount.default(0),
  deliveryFee: amount.default(0),
  scheduledDate: date.default(null),
  notes: optional.default(null),
  driverId: z.union([id, z.literal('')]).optional(),
});
const updateSchema = z.object(shape).partial();
// Import : mêmes règles qu'à la saisie, sans livreur ; « line » sert à désigner la ligne fautive.
const importSchema = z.object({
  rows: z.array(z.record(z.string(), z.unknown())).min(1, 'Aucune commande à importer.')
    .max(500, '500 commandes au maximum par fichier.'),
});
const rowSchema = createSchema.omit({ driverId: true });
const assignSchema = z.object({
  driverId: id.nullable(),
  // Tableau d'affectation : ne pas déplacer un colis récupéré depuis l'affichage.
  onlyIfNotStarted: z.boolean().default(false),
});
const statusSchema = z.object({
  // « en_attente » et « assignee » résultent de l'affectation, pas de cette route.
  status: z.enum(['recuperee', 'en_livraison', 'livree', 'echec', 'retournee', 'annulee']),
  note: z.string().trim().max(500).default(''),
});
const listSchema = z.object({
  status: z.enum(STATUSES).optional(),
  driverId: id.optional(),
  city: z.string().trim().max(100).optional(),
  q: z.string().trim().max(100).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

const COLUMNS: Record<keyof typeof shape, string> = {
  recipientName: 'recipient_name',
  recipientPhone: 'recipient_phone',
  pickupAddress: 'pickup_address',
  deliveryAddress: 'delivery_address',
  deliveryCity: 'delivery_city',
  packageDetails: 'package_details',
  amountToCollect: 'amount_to_collect',
  deliveryFee: 'delivery_fee',
  scheduledDate: 'scheduled_date',
  notes: 'notes',
};

const SELECT = `
  SELECT o.id, o.tracking_number AS "trackingNumber", o.status,
         o.driver_id AS "driverId", u.full_name AS "driverName",
         o.recipient_name AS "recipientName", o.recipient_phone AS "recipientPhone",
         o.pickup_address AS "pickupAddress", o.delivery_address AS "deliveryAddress",
         o.delivery_city AS "deliveryCity", o.package_details AS "packageDetails",
         o.amount_to_collect AS "amountToCollect", o.delivery_fee AS "deliveryFee",
         o.scheduled_date::text AS "scheduledDate", o.notes, o.created_at AS "createdAt"
    FROM orders o LEFT JOIN users u ON u.id = o.driver_id`;

const likePattern = (value: string) => `%${value.replace(/[\\%_]/g, '\\$&')}%`;

async function findOrder(c: pg.PoolClient, orderId: string) {
  const { rows } = await c.query(`${SELECT} WHERE o.id = $1`, [orderId]);
  if (!rows[0]) throw new HttpError(404, 'Commande introuvable.');
  const history = await c.query(
    `SELECT h.status, h.note, h.changed_at AS "changedAt", u.full_name AS "changedBy"
       FROM order_status_history h LEFT JOIN users u ON u.id = h.changed_by
      WHERE h.order_id = $1 ORDER BY h.changed_at, h.id`,
    [orderId],
  );
  return { ...rows[0], history: history.rows };
}

/** Verrouille la commande pour que deux actions simultanées ne se contredisent pas. */
async function lockOrder(c: pg.PoolClient, orderId: string) {
  const { rows } = await c.query('SELECT status FROM orders WHERE id = $1 FOR UPDATE', [orderId]);
  if (!rows[0]) throw new HttpError(404, 'Commande introuvable.');
  return rows[0].status as (typeof STATUSES)[number];
}

/** Le livreur doit appartenir à l'entreprise (RLS) et être actif. */
async function assertActiveDriver(c: pg.PoolClient, driverId: string) {
  const { rows } = await c.query(
    `SELECT u.is_active FROM users u JOIN drivers d ON d.user_id = u.id
      WHERE u.id = $1 FOR SHARE OF u`,
    [driverId],
  );
  if (!rows[0]) throw new HttpError(404, 'Livreur introuvable.');
  if (!rows[0].is_active) throw new HttpError(409, 'Ce livreur est désactivé.');
}

export function ordersRouter(pool: pg.Pool, send: PushSender): Router {
  const router = Router();
  router.use(requireAuth(pool, 'company_admin'));

  type Assigned = { id: string; trackingNumber: string; deliveryCity: string };
  // Sans attendre : l'administrateur n'a pas à patienter pendant l'envoi.
  const announce = (req: Request, driverId: string, order: Assigned) => void notifyDriver(
    pool, contextOf(req.account!), driverId,
    (lang) => ({
      title: lang === 'ar' ? 'مهمة جديدة' : 'Nouvelle course',
      body: `${order.deliveryCity} · ${order.trackingNumber}`, url: '/courses', tag: order.id,
    }),
    send,
  );

  // Carnet d'adresses : les derniers destinataires à ce numéro, comparé sur ses 8 derniers chiffres.
  router.post('/contacts', async (req, res) => {
    const phone = z.string().max(40).transform((v) => v.replace(/\D/g, ''))
      .pipe(z.string().min(8, 'Numéro trop court.')).parse(req.body?.phone);
    const { rows } = await withContext(pool, contextOf(req.account!), (c) => c.query(
      `SELECT "recipientName", "deliveryAddress", "deliveryCity" FROM (
         SELECT DISTINCT ON (lower(recipient_name), lower(delivery_address), lower(delivery_city))
                recipient_name AS "recipientName", delivery_address AS "deliveryAddress",
                delivery_city AS "deliveryCity", created_at
           FROM orders
          WHERE right(regexp_replace(recipient_phone, '\\D', '', 'g'), 8) = right($1, 8)
          ORDER BY lower(recipient_name), lower(delivery_address), lower(delivery_city), created_at DESC
       ) recent ORDER BY created_at DESC LIMIT 3`,
      [phone],
    ));
    res.json(rows);
  });

  router.get('/', async (req, res) => {
    const filters = listSchema.parse(req.query);
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (sql: (p: string) => string, value: unknown) => {
      params.push(value);
      where.push(sql(`$${params.length}`));
    };
    if (filters.status) add((p) => `o.status = ${p}`, filters.status);
    if (filters.driverId) add((p) => `o.driver_id = ${p}`, filters.driverId);
    if (filters.city) add((p) => `o.delivery_city ILIKE ${p}`, likePattern(filters.city));
    if (filters.from) add((p) => `o.created_at >= ${p}`, filters.from);
    if (filters.to) add((p) => `o.created_at < ${p}`, filters.to);
    if (filters.q) {
      add((p) => `(o.tracking_number ILIKE ${p} OR o.recipient_name ILIKE ${p} OR o.recipient_phone ILIKE ${p})`,
        likePattern(filters.q));
    }
    const condition = where.length ? `WHERE ${where.join(' AND ')}` : '';

    res.json(await withContext(pool, contextOf(req.account!), async (c) => {
      const count = await c.query(`SELECT count(*)::int AS total FROM orders o ${condition}`, params);
      const rows = await c.query(
        `${SELECT} ${condition} ORDER BY o.created_at DESC, o.id
          LIMIT ${PAGE_SIZE} OFFSET ${(filters.page - 1) * PAGE_SIZE}`,
        params,
      );
      return { orders: rows.rows, total: count.rows[0].total, page: filters.page, pageSize: PAGE_SIZE };
    }));
  });

  router.post('/', async (req, res) => {
    const data = createSchema.parse(req.body);
    const driverId = data.driverId || null;
    const columns = Object.keys(COLUMNS) as (keyof typeof COLUMNS)[];
    const names = ['company_id', 'driver_id', 'status', ...columns.map((k) => COLUMNS[k])];
    const values = [
      req.account!.company_id, driverId, driverId ? 'assignee' : 'en_attente',
      ...columns.map((k) => data[k]),
    ];
    const order = await withContext(pool, contextOf(req.account!), async (c) => {
      if (driverId) await assertActiveDriver(c, driverId);
      const { rows } = await c.query(
        `INSERT INTO orders (${names.join(', ')})
         VALUES (${values.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
        values,
      );
      return findOrder(c, rows[0].id);
    });
    if (driverId) announce(req, driverId, order);
    res.status(201).json(order);
  });

  // Commandes encore déplaçables d'un livreur à l'autre, les plus anciennes d'abord.
  router.get('/board', async (req, res) => {
    res.json(await withContext(pool, contextOf(req.account!), async (c) => {
      const { rows } = await c.query(
        `${SELECT} WHERE o.status IN ('en_attente', 'assignee') ORDER BY o.created_at, o.id LIMIT ${BOARD_SIZE + 1}`,
      );
      return { orders: rows.slice(0, BOARD_SIZE), truncated: rows.length > BOARD_SIZE };
    }));
  });

  // Tout ou rien : une seule ligne invalide, ou la limite du plan atteinte, et rien n'est créé.
  router.post('/import', async (req, res) => {
    const { rows } = importSchema.parse(req.body);
    const errors: string[] = [];
    const valid = rows.flatMap((row, index) => {
      const parsed = rowSchema.safeParse(row);
      if (parsed.success) return [parsed.data];
      const line = Number.isInteger(row.line) ? row.line : index + 2;
      errors.push(`Ligne ${line} : ${parsed.error.issues[0]!.message}`);
      return [];
    });
    if (errors.length) {
      const more = errors.length > 5 ? ` (et ${errors.length - 5} autres)` : '';
      throw new HttpError(400, errors.slice(0, 5).join(' ') + more);
    }
    const columns = Object.keys(COLUMNS) as (keyof typeof COLUMNS)[];
    const names = ['company_id', 'status', ...columns.map((k) => COLUMNS[k])];
    const insert = `INSERT INTO orders (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')})`;
    await withContext(pool, contextOf(req.account!), async (c) => {
      for (const data of valid) {
        await c.query(insert, [req.account!.company_id, 'en_attente', ...columns.map((k) => data[k])]);
      }
    });
    res.status(201).json({ created: valid.length });
  });

  router.get('/:id', async (req, res) => {
    const orderId = id.parse(req.params.id);
    res.json(await withContext(pool, contextOf(req.account!), (c) => findOrder(c, orderId)));
  });

  router.get('/:id/photo', async (req, res) => {
    const orderId = id.parse(req.params.id);
    const { rows } = await withContext(pool, contextOf(req.account!), (c) => c.query(
      `SELECT p.image, p.created_at AS "takenAt", u.full_name AS "takenBy"
         FROM delivery_photos p JOIN users u ON u.id = p.driver_id WHERE p.order_id = $1`,
      [orderId],
    ));
    const photo = rows[0];
    res.json(photo ? { ...photo, image: `data:image/jpeg;base64,${photo.image.toString('base64')}` } : null);
  });

  router.patch('/:id', async (req, res) => {
    const orderId = id.parse(req.params.id);
    const data = updateSchema.parse(req.body);
    const entries = (Object.keys(data) as (keyof typeof COLUMNS)[]).filter((k) => data[k] !== undefined);
    res.json(await withContext(pool, contextOf(req.account!), async (c) => {
      const status = await lockOrder(c, orderId);
      if (status !== 'en_attente' && status !== 'assignee') {
        throw new HttpError(409, 'Le colis est déjà récupéré : la commande n’est plus modifiable.');
      }
      if (entries.length) {
        await c.query(
          `UPDATE orders SET ${entries.map((k, i) => `${COLUMNS[k]} = $${i + 2}`).join(', ')} WHERE id = $1`,
          [orderId, ...entries.map((k) => data[k])],
        );
      }
      return findOrder(c, orderId);
    }));
  });

  router.post('/:id/assign', async (req, res) => {
    const orderId = id.parse(req.params.id);
    const { driverId, onlyIfNotStarted } = assignSchema.parse(req.body);
    let changed = false;
    const order = await withContext(pool, contextOf(req.account!), async (c) => {
      const status = await lockOrder(c, orderId);
      const previous = (await c.query('SELECT driver_id FROM orders WHERE id = $1', [orderId])).rows[0].driver_id;
      changed = driverId !== previous;
      if (onlyIfNotStarted && status !== 'en_attente' && status !== 'assignee') {
        throw new HttpError(409, 'Ce colis vient d’être pris en charge : le tableau a été actualisé.');
      }
      if (['livree', 'retournee', 'annulee'].includes(status)) {
        throw new HttpError(409, 'Cette commande est terminée.');
      }
      if (driverId) {
        await assertActiveDriver(c, driverId);
        await c.query(
          `UPDATE orders SET driver_id = $2,
                  status = CASE WHEN status = 'en_attente' THEN 'assignee'::order_status ELSE status END
            WHERE id = $1`,
          [orderId, driverId],
        );
      } else {
        if (status !== 'assignee' && status !== 'en_attente') {
          throw new HttpError(409, 'Le colis est déjà récupéré : choisissez un autre livreur.');
        }
        await c.query(`UPDATE orders SET driver_id = NULL, status = 'en_attente' WHERE id = $1`, [orderId]);
      }
      return findOrder(c, orderId);
    });
    if (driverId && changed) announce(req, driverId, order);
    res.json(order);
  });

  router.post('/:id/status', async (req, res) => {
    const orderId = id.parse(req.params.id);
    const { status, note } = statusSchema.parse(req.body);
    res.json(await withContext(pool, contextOf(req.account!), async (c) => {
      const current = await lockOrder(c, orderId);
      if (current === status) throw new HttpError(409, 'La commande a déjà ce statut.');
      await c.query(`SELECT set_config('app.status_note', $1, true)`, [note]);
      await c.query('UPDATE orders SET status = $2 WHERE id = $1', [orderId, status]);
      return findOrder(c, orderId);
    }));
  });

  return router;
}
