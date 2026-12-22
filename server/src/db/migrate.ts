import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';
import { config } from '../config.js';

const dir = new URL('../../../db/migrations/', import.meta.url);

/** Applique les migrations manquantes avec le compte propriétaire. */
export async function migrate(database = config.dbName): Promise<void> {
  const client = new pg.Client({
    host: config.dbHost, port: config.dbPort, database,
    user: config.ownerUser, password: config.ownerPassword(), ssl: config.dbSsl,
  });
  await client.connect();
  try {
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)');
    const files = (await readdir(fileURLToPath(dir))).filter((f) => f.endsWith('.sql')).sort();
    for (const name of files) {
      const done = await client.query('SELECT 1 FROM schema_migrations WHERE name = $1', [name]);
      if (done.rowCount) continue;
      await client.query('BEGIN');
      try {
        await client.query(await readFile(new URL(name, dir), 'utf8'));
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
        await client.query('COMMIT');
        console.log(`Migration appliquée : ${name}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
    await client.query(`ALTER ROLE app_user LOGIN PASSWORD ${client.escapeLiteral(config.appPassword())}`);
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await migrate();
}
