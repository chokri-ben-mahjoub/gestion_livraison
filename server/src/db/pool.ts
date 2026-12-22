import pg from 'pg';
import { config } from '../config.js';

export function createPool(database = config.dbName): pg.Pool {
  return new pg.Pool({
    host: config.dbHost, port: config.dbPort, database,
    user: 'app_user', password: config.appPassword(),
  });
}

export interface Context {
  companyId: string | null;
  userId: string;
  role: 'super_admin' | 'company_admin' | 'driver';
}

/** Exécute `work` dans une transaction soumise à la RLS pour ce contexte. */
export async function withContext<T>(
  pool: pg.Pool,
  ctx: Context,
  work: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('app.company_id', $1, true),
              set_config('app.user_id', $2, true),
              set_config('app.role', $3, true)`,
      [ctx.companyId ?? '', ctx.userId, ctx.role],
    );
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
