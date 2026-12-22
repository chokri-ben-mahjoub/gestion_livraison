import bcrypt from 'bcryptjs';
import { Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { withContext } from '../db/pool.js';
import { HttpError } from '../errors.js';
import { contextOf, requireAuth } from '../middleware/auth.js';
import { email, fullName, newPassword, optionalText } from '../validation.js';

const createSchema = z.object({
  fullName,
  email,
  phone: optionalText.default(null),
  vehicleType: optionalText.default(null),
  vehiclePlate: optionalText.default(null),
  zone: optionalText.default(null),
  password: newPassword,
});
const updateSchema = z.object({
  fullName,
  email,
  phone: optionalText,
  vehicleType: optionalText,
  vehiclePlate: optionalText,
  zone: optionalText,
  password: newPassword,
  isActive: z.boolean(),
}).partial();

const SELECT = `
  SELECT u.id, u.full_name AS "fullName", u.email, u.phone, u.is_active AS "isActive",
         d.vehicle_type AS "vehicleType", d.vehicle_plate AS "vehiclePlate", d.zone
    FROM drivers d JOIN users u ON u.id = d.user_id`;

/** Construit « colonne = $n » pour les seuls champs envoyés. Les noms de colonnes sont fixes. */
function assignments(values: Record<string, unknown>) {
  const entries = Object.entries(values).filter(([, v]) => v !== undefined);
  return {
    sql: entries.map(([column], i) => `${column} = $${i + 2}`).join(', '),
    params: entries.map(([, v]) => v),
  };
}

const duplicateEmail = (error: unknown): never => {
  if ((error as { code?: string }).code === '23505') {
    throw new HttpError(409, 'Cette adresse e-mail est déjà utilisée.');
  }
  throw error;
};

export function driversRouter(pool: pg.Pool): Router {
  const router = Router();
  router.use(requireAuth(pool, 'company_admin'));

  router.get('/', async (req, res) => {
    res.json(await withContext(pool, contextOf(req.account!), async (c) => {
      const drivers = await c.query(`${SELECT} ORDER BY u.is_active DESC, lower(u.full_name)`);
      const plan = await c.query(
        `SELECT p.max_drivers FROM subscriptions s JOIN plans p ON p.id = s.plan_id
          WHERE s.status IN ('essai', 'active') AND (s.ends_at IS NULL OR s.ends_at > now())`,
      );
      return {
        drivers: drivers.rows,
        subscribed: plan.rows.length > 0,
        maxDrivers: plan.rows[0]?.max_drivers ?? null,
      };
    }));
  });

  router.post('/', async (req, res) => {
    const data = createSchema.parse(req.body);
    const hash = await bcrypt.hash(data.password, 12);
    const driver = await withContext(pool, contextOf(req.account!), async (c) => {
      const user = await c.query(
        `INSERT INTO users (company_id, role, full_name, email, phone, password_hash)
         VALUES ($1, 'driver', $2, $3, $4, $5) RETURNING id`,
        [req.account!.company_id, data.fullName, data.email.toLowerCase(), data.phone, hash],
      );
      const id = user.rows[0].id;
      await c.query(
        `INSERT INTO drivers (user_id, company_id, vehicle_type, vehicle_plate, zone)
         VALUES ($1, $2, $3, $4, $5)`,
        [id, req.account!.company_id, data.vehicleType, data.vehiclePlate, data.zone],
      );
      return (await c.query(`${SELECT} WHERE u.id = $1`, [id])).rows[0];
    }).catch(duplicateEmail);
    res.status(201).json(driver);
  });

  router.patch('/:id', async (req, res) => {
    const id = z.uuid('Identifiant invalide.').parse(req.params.id);
    const data = updateSchema.parse(req.body);
    const user = assignments({
      full_name: data.fullName,
      email: data.email?.toLowerCase(),
      phone: data.phone,
      is_active: data.isActive,
      password_hash: data.password === undefined ? undefined : await bcrypt.hash(data.password, 12),
    });
    const profile = assignments({
      vehicle_type: data.vehicleType, vehicle_plate: data.vehiclePlate, zone: data.zone,
    });

    const driver = await withContext(pool, contextOf(req.account!), async (c) => {
      // La RLS limite cette recherche à l'entreprise : un autre livreur est introuvable.
      const found = await c.query('SELECT 1 FROM drivers WHERE user_id = $1', [id]);
      if (!found.rowCount) throw new HttpError(404, 'Livreur introuvable.');
      if (data.isActive === false) {
        // Le verrou empêche une affectation pendant la désactivation.
        await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [id]);
        // Les courses ouvertes sont verrouillées : le livreur ne peut pas les faire avancer entre-temps.
        const open = await c.query(
          `SELECT status FROM orders
            WHERE driver_id = $1 AND status IN ('assignee', 'recuperee', 'en_livraison', 'echec')
              FOR UPDATE`,
          [id],
        );
        const carried = open.rows.filter((o) => o.status !== 'assignee').length;
        if (carried > 0) {
          throw new HttpError(409, `Ce livreur a ${carried} colis en cours : réaffectez-les d’abord.`);
        }
        // Les commandes pas encore récupérées repassent en attente.
        await c.query(
          `UPDATE orders SET driver_id = NULL, status = 'en_attente'
            WHERE driver_id = $1 AND status = 'assignee'`,
          [id],
        );
      }
      if (user.sql) await c.query(`UPDATE users SET ${user.sql} WHERE id = $1`, [id, ...user.params]);
      if (profile.sql) {
        await c.query(`UPDATE drivers SET ${profile.sql} WHERE user_id = $1`, [id, ...profile.params]);
      }
      // Désactivation : les sessions sont fermées (la base le fait déjà pour un nouveau mot de passe).
      if (data.isActive === false) {
        await c.query('DELETE FROM refresh_tokens WHERE user_id = $1', [id]);
      }
      return (await c.query(`${SELECT} WHERE u.id = $1`, [id])).rows[0];
    }).catch(duplicateEmail);
    res.json(driver);
  });

  return router;
}
