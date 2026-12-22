// Crée le super administrateur à partir de SUPER_ADMIN_EMAIL et SUPER_ADMIN_PASSWORD.
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { config } from '../config.js';

const email = process.env.SUPER_ADMIN_EMAIL;
const password = process.env.SUPER_ADMIN_PASSWORD;
if (!email || !password || password.length < 12) {
  throw new Error('Définissez SUPER_ADMIN_EMAIL et SUPER_ADMIN_PASSWORD (12 caractères minimum).');
}

const client = new pg.Client({
  host: config.dbHost, port: config.dbPort, database: config.dbName,
  user: config.ownerUser, password: config.ownerPassword(), ssl: config.dbSsl,
});
await client.connect();
try {
  await client.query(
    `INSERT INTO users (role, full_name, email, password_hash)
     VALUES ('super_admin', 'Super administrateur', $1, $2)`,
    [email.toLowerCase(), await bcrypt.hash(password, 12)],
  );
  console.log('Super administrateur créé.');
} finally {
  await client.end();
}
