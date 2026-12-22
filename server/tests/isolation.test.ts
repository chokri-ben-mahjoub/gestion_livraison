import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../src/config.js';
import { migrate } from '../src/db/migrate.js';
import { createPool, withContext, type Context } from '../src/db/pool.js';

const DB = 'livraison_test';
let pool: pg.Pool;

interface Company { admin: Context; driver: Context; orderId: string; tracking: string }
let a: Company;
let b: Company;

const run = (ctx: Context, sql: string, params: unknown[] = []) =>
  withContext(pool, ctx, (c) => c.query(sql, params));

async function asOwner(sql: string): Promise<void> {
  const client = new pg.Client({
    host: config.dbHost, port: config.dbPort, database: 'postgres',
    user: 'postgres', password: config.ownerPassword(),
  });
  await client.connect();
  try { await client.query(sql); } finally { await client.end(); }
}

async function addDriver(admin: Context, email: string): Promise<string> {
  return withContext(pool, admin, async (c) => {
    const user = await c.query(
      `INSERT INTO users (company_id, role, full_name, email, password_hash)
       VALUES ($1, 'driver', 'Livreur', $2, 'x') RETURNING id`,
      [admin.companyId, email],
    );
    await c.query('INSERT INTO drivers (user_id, company_id) VALUES ($1, $2)',
      [user.rows[0].id, admin.companyId]);
    return user.rows[0].id as string;
  });
}

const insertOrder = `INSERT INTO orders
  (company_id, recipient_name, recipient_phone, pickup_address, delivery_address, delivery_city)
  VALUES ($1, 'Client secret', '0600000000', 'Dépôt', '1 rue Test', 'Lyon')
  RETURNING id, tracking_number`;

async function createCompany(key: string): Promise<Company> {
  const reg = await pool.query('SELECT * FROM register_company($1, $2, $3, $4, $5)',
    [`Société ${key}`, `Admin ${key}`, `admin@${key}.test`, 'x', 'starter']);
  const admin: Context = {
    companyId: reg.rows[0].company_id, userId: reg.rows[0].user_id, role: 'company_admin',
  };
  const driverId = await addDriver(admin, `livreur@${key}.test`);
  const order = (await run(admin, insertOrder, [admin.companyId])).rows[0];
  return {
    admin,
    driver: { companyId: admin.companyId, userId: driverId, role: 'driver' },
    orderId: order.id,
    tracking: order.tracking_number,
  };
}

beforeAll(async () => {
  await asOwner(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  await asOwner(`CREATE DATABASE ${DB}`);
  await migrate(DB);
  pool = createPool(DB);
  a = await createCompany('a');
  b = await createCompany('b');
});

afterAll(async () => { await pool?.end(); });

describe('isolation entre entreprises', () => {
  it('sans contexte, aucune ligne n’est visible', async () => {
    for (const table of ['companies', 'users', 'drivers', 'orders', 'order_status_history']) {
      const { rows } = await pool.query(`SELECT * FROM ${table}`);
      expect(rows, table).toHaveLength(0);
    }
  });

  it('un administrateur ne voit que son entreprise', async () => {
    for (const table of ['orders', 'users', 'drivers', 'order_status_history', 'subscriptions']) {
      const { rows } = await run(a.admin, `SELECT company_id FROM ${table}`);
      expect(rows.length, table).toBeGreaterThan(0);
      expect(rows.every((r) => r.company_id === a.admin.companyId), table).toBe(true);
    }
  });

  it('il ne peut ni modifier ni créer chez une autre', async () => {
    const update = await run(a.admin, `UPDATE orders SET notes = 'x' WHERE id = $1`, [b.orderId]);
    expect(update.rowCount).toBe(0);
    await expect(run(a.admin, insertOrder, [b.admin.companyId])).rejects.toThrow(/row-level security/);
  });

  it('il ne peut pas affecter le livreur d’une autre entreprise', async () => {
    await expect(run(a.admin,
      `UPDATE orders SET status = 'assignee', driver_id = $1 WHERE id = $2`,
      [b.driver.userId, a.orderId])).rejects.toThrow(/foreign key/);
  });

  it('il ne peut pas changer le statut de son entreprise', async () => {
    await expect(run(a.admin, `UPDATE companies SET status = 'suspendue'`))
      .rejects.toThrow(/super administrateur/);
  });

  it('le super administrateur a les compteurs, pas les commandes', async () => {
    const root: Context = { companyId: null, userId: a.admin.userId, role: 'super_admin' };
    expect((await run(root, 'SELECT * FROM orders')).rows).toHaveLength(0);
    const usage = await run(root, 'SELECT * FROM platform_usage()');
    expect(usage.rows).toHaveLength(2);
    expect((await run(a.admin, 'SELECT * FROM platform_usage()')).rows).toHaveLength(0);
  });
});

describe('livreur et statuts', () => {
  it('le livreur ne voit que les commandes qui lui sont affectées', async () => {
    expect((await run(a.driver, 'SELECT id FROM orders')).rows).toHaveLength(0);
    await run(a.admin, `UPDATE orders SET status = 'assignee', driver_id = $1 WHERE id = $2`,
      [a.driver.userId, a.orderId]);
    expect((await run(a.driver, 'SELECT id FROM orders')).rows).toEqual([{ id: a.orderId }]);
    expect((await run(b.driver, 'SELECT id FROM orders')).rows).toHaveLength(0);
  });

  it('refuse une transition interdite et journalise les autres', async () => {
    await expect(run(a.driver, `UPDATE orders SET status = 'livree' WHERE id = $1`, [a.orderId]))
      .rejects.toThrow(/Transition interdite/);
    await run(a.driver, `UPDATE orders SET status = 'recuperee' WHERE id = $1`, [a.orderId]);
    const { rows } = await run(a.admin,
      'SELECT status FROM order_status_history WHERE order_id = $1 ORDER BY id', [a.orderId]);
    expect(rows.map((r) => r.status)).toEqual(['en_attente', 'assignee', 'recuperee']);
  });

  it('le suivi public ne renvoie aucune donnée personnelle', async () => {
    const { rows } = await pool.query('SELECT * FROM track_order($1)', [b.tracking.toLowerCase()]);
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]).sort()).toEqual(
      ['changed_at', 'company_name', 'delivery_city', 'status', 'tracking_number']);
  });
});

describe('limites du plan', () => {
  it('bloque le 4e livreur du plan Starter, même en parallèle', async () => {
    const results = await Promise.allSettled(
      [1, 2, 3].map((n) => addDriver(b.admin, `extra${n}@b.test`)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
    const failed = results.find((r) => r.status === 'rejected');
    expect(String((failed as PromiseRejectedResult).reason)).toMatch(/Limite de livreurs/);
  });
});
