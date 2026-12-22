import express, { Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { withContext } from '../db/pool.js';
import { HttpError } from '../errors.js';
import { contextOf, requireAuth } from '../middleware/auth.js';

const listSchema = z.object({ done: z.enum(['true', 'false']).default('false') });
const statusSchema = z.object({
  // Le retour et l'annulation restent des décisions de l'administrateur.
  status: z.enum(['recuperee', 'en_livraison', 'livree', 'echec']),
  note: z.string().trim().max(500).default(''),
}).refine((v) => v.status !== 'echec' || v.note, 'Indiquez la raison de l’échec.');

// Ni notes internes ni frais : le livreur ne reçoit que le nécessaire à la course.
const SELECT = `
  SELECT id, tracking_number AS "trackingNumber", status,
         recipient_name AS "recipientName", recipient_phone AS "recipientPhone",
         pickup_address AS "pickupAddress", delivery_address AS "deliveryAddress",
         delivery_city AS "deliveryCity", package_details AS "packageDetails",
         amount_to_collect AS "amountToCollect", scheduled_date::text AS "scheduledDate",
         EXISTS (SELECT 1 FROM delivery_photos p WHERE p.order_id = orders.id) AS "hasPhoto"
    FROM orders`;

/** Courses du livreur connecté (la RLS et le filtre limitent aux siennes). */
export function coursesRouter(pool: pg.Pool): Router {
  const router = Router();
  router.use(requireAuth(pool, 'driver'));

  router.get('/', async (req, res) => {
    const done = listSchema.parse(req.query).done === 'true';
    const sql = done
      ? `${SELECT} WHERE driver_id = $1 AND status IN ('livree', 'retournee', 'annulee')
          ORDER BY updated_at DESC LIMIT 30`
      : `${SELECT} WHERE driver_id = $1 AND status IN ('assignee', 'recuperee', 'en_livraison', 'echec')
          ORDER BY scheduled_date NULLS LAST, created_at`;
    const { rows } = await withContext(pool, contextOf(req.account!),
      (c) => c.query(sql, [req.account!.id]));
    res.json(rows);
  });

  // Espèces encaissées et pas encore remises à l’entreprise.
  router.get('/cash', async (req, res) => {
    const { rows } = await withContext(pool, contextOf(req.account!), (c) => c.query(
      `SELECT COALESCE(sum(amount_to_collect), 0)::text AS total, count(*)::int AS count FROM orders
        WHERE driver_id = $1 AND status = 'livree' AND remittance_id IS NULL AND amount_to_collect > 0`,
      [req.account!.id]));
    res.json(rows[0]);
  });

  // Preuve de livraison : une image JPEG, déjà réduite par le téléphone.
  router.post('/:id/photo', express.raw({ type: 'image/jpeg', limit: '600kb' }), async (req, res) => {
    const orderId = z.uuid('Identifiant invalide.').parse(req.params.id);
    const image: unknown = req.body;
    if (!Buffer.isBuffer(image) || image.subarray(0, 3).toString('hex') !== 'ffd8ff') {
      throw new HttpError(400, 'Photo invalide.');
    }
    await withContext(pool, contextOf(req.account!), async (c) => {
      const current = await c.query(
        'SELECT status FROM orders WHERE id = $1 AND driver_id = $2 FOR UPDATE',
        [orderId, req.account!.id],
      );
      if (!current.rows[0]) throw new HttpError(404, 'Course introuvable.');
      const { status } = current.rows[0];
      const existing = await c.query('SELECT 1 FROM delivery_photos WHERE order_id = $1', [orderId]);
      if (status !== 'en_livraison' && !(status === 'livree' && !existing.rowCount)) {
        throw new HttpError(409, status === 'livree'
          ? 'La preuve de livraison est déjà enregistrée.'
          : 'La photo se prend au moment de la livraison.');
      }
      const values = [orderId, req.account!.company_id, req.account!.id, image];
      await c.query(
        existing.rowCount
          ? 'UPDATE delivery_photos SET company_id = $2, driver_id = $3, image = $4, created_at = now() WHERE order_id = $1'
          : 'INSERT INTO delivery_photos (order_id, company_id, driver_id, image) VALUES ($1, $2, $3, $4)',
        values,
      );
    });
    res.status(204).end();
  });

  // Position actuelle, gardée seulement pendant qu'une livraison est en cours.
  router.put('/position', async (req, res) => {
    const { latitude, longitude } = z.object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    }).parse(req.body);
    await withContext(pool, contextOf(req.account!), async (c) => {
      const delivering = await c.query(
        `SELECT 1 FROM orders WHERE driver_id = $1 AND status = 'en_livraison' LIMIT 1`, [req.account!.id]);
      if (!delivering.rowCount) throw new HttpError(409, 'Aucune livraison en cours.');
      await c.query(
        `INSERT INTO driver_positions (driver_id, company_id, latitude, longitude) VALUES ($1, $2, $3, $4)
         ON CONFLICT (driver_id) DO UPDATE SET latitude = $3, longitude = $4, updated_at = now()`,
        [req.account!.id, req.account!.company_id, latitude, longitude]);
    });
    res.status(204).end();
  });

  router.delete('/position', async (req, res) => {
    await withContext(pool, contextOf(req.account!),
      (c) => c.query('DELETE FROM driver_positions WHERE driver_id = $1', [req.account!.id]));
    res.status(204).end();
  });

  router.post('/:id/status', async (req, res) => {
    const orderId = z.uuid('Identifiant invalide.').parse(req.params.id);
    const { status, note } = statusSchema.parse(req.body);
    const order = await withContext(pool, contextOf(req.account!), async (c) => {
      const current = await c.query(
        'SELECT status FROM orders WHERE id = $1 AND driver_id = $2 FOR UPDATE',
        [orderId, req.account!.id],
      );
      if (!current.rows[0]) throw new HttpError(404, 'Course introuvable.');
      if (current.rows[0].status === status) throw new HttpError(409, 'La course a déjà ce statut.');
      await c.query(`SELECT set_config('app.status_note', $1, true)`, [note]);
      await c.query('UPDATE orders SET status = $2 WHERE id = $1', [orderId, status]);
      return (await c.query(`${SELECT} WHERE id = $1`, [orderId])).rows[0];
    });
    res.json(order);
  });

  return router;
}
