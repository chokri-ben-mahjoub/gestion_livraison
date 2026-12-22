import { createHash, randomBytes } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import type pg from 'pg';
import { z } from 'zod';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import type { Mailer } from '../mailer.js';
import { email } from '../validation.js';

const verifySchema = z.object({ token: z.string().regex(/^[0-9a-f]{64}$/, 'Lien invalide.') });
const resendSchema = z.object({ email });

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const limit = (max: number) => rateLimit({
  windowMs: 15 * 60_000, limit: max, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { message: 'Trop de tentatives. Réessayez dans quelques minutes.' },
});

/** Envoie un lien de confirmation si l'adresse attend d'être vérifiée. */
export async function sendVerification(pool: pg.Pool, mailer: Mailer, address: string): Promise<void> {
  const token = randomBytes(32).toString('hex');
  const { rows } = await pool.query('SELECT * FROM auth_request_verification($1, $2)', [address, sha256(token)]);
  const account = rows[0];
  if (!account) return;
  // L'envoi n'est pas attendu : un serveur SMTP lent ne bloque pas la réponse.
  mailer({
    to: account.email,
    subject: 'Confirmez votre adresse e-mail',
    text: `Bonjour ${account.full_name},\n\nPour activer votre compte, ouvrez ce lien (valable 24 heures) :\n${config.appUrl}/verification#${token}\n\nSi vous n’êtes pas à l’origine de cette inscription, ignorez ce message.\n`,
  }).catch((error) => console.error('Envoi de l’e-mail impossible :', error.message));
}

export function verificationRouter(pool: pg.Pool, mailer: Mailer): Router {
  const router = Router();

  router.post('/', limit(20), async (req, res) => {
    const { token } = verifySchema.parse(req.body);
    const { rows } = await pool.query('SELECT auth_verify_email($1) AS done', [sha256(token)]);
    if (!rows[0].done) throw new HttpError(400, 'Ce lien n’est plus valable.');
    res.status(204).end();
  });

  // Réponse identique que le compte existe ou non.
  router.post('/resend', limit(5), async (req, res) => {
    const data = resendSchema.parse(req.body);
    await sendVerification(pool, mailer, data.email);
    res.status(204).end();
  });

  return router;
}
