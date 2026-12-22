import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Variable d'environnement manquante : ${name}`);
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 3001),
  /** Adresse publique de l'interface, utilisée dans les e-mails (jamais déduite de la requête). */
  appUrl: process.env.APP_URL || 'http://localhost:5173',
  smtpUrl: process.env.SMTP_URL || null,
  mailFrom: process.env.MAIL_FROM || 'Livraison <ne-pas-repondre@localhost>',
  host: process.env.HOST ?? '127.0.0.1',
  /** Nombre de proxys inverses devant l'API (pour connaître l'adresse réelle du client). */
  /** Render définit cette variable : ses en-têtes d’adresse sont alors fiables. */
  onRender: process.env.RENDER === 'true',
  trustProxy: Number(process.env.TRUST_PROXY ?? 0),
  dbHost: process.env.DB_HOST ?? '127.0.0.1',
  dbPort: Number(process.env.DB_PORT ?? 5432),
  dbName: process.env.DB_NAME ?? 'livraison',
  /** TLS avec vérification du certificat (base hébergée). */
  dbSsl: process.env.DB_SSL === 'true',
  ownerUser: process.env.DB_OWNER_USER || 'postgres',
  ownerPassword: () => required('DB_OWNER_PASSWORD'),
  appPassword: () => required('APP_DB_PASSWORD'),
  jwtSecret: () => required('JWT_SECRET'),
  production: process.env.NODE_ENV === 'production',
};
