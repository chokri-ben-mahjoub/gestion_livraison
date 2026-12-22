import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import type pg from 'pg';
import { z } from 'zod';
import { config } from '../config.js';
import { withContext } from '../db/pool.js';
import { HttpError } from '../errors.js';
import type { Mailer } from '../mailer.js';
import { contextOf, requireAuth } from '../middleware/auth.js';
import { email, newPassword } from '../validation.js';

const forgotSchema = z.object({ email });
const resetSchema = z.object({ token: z.string().regex(/^[0-9a-f]{64}$/, 'Lien invalide.'), password: newPassword });
const changeSchema = z.object({
  currentPassword: z.string().min(1, 'Mot de passe actuel requis.').max(200),
  password: newPassword,
});

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const limit = (max: number) => rateLimit({
  windowMs: 15 * 60_000, limit: max, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { message: 'Trop de tentatives. Réessayez dans quelques minutes.' },
});

export function passwordRouter(
  pool: pg.Pool,
  mailer: Mailer,
  openSession: (res: Response, userId: string) => Promise<object>,
): Router {
  const router = Router();

  // Réponse identique et immédiate que le compte existe ou non.
  router.post('/forgot', limit(5), async (req, res) => {
    const data = forgotSchema.parse(req.body);
    const token = randomBytes(32).toString('hex');
    const { rows } = await pool.query('SELECT * FROM auth_request_reset($1, $2)', [data.email, sha256(token)]);
    res.status(204).end();
    const account = rows[0];
    if (!account) return;
    // Le jeton est placé après « # » : il n'apparaît pas dans les journaux des serveurs.
    mailer({
      to: account.email,
      subject: 'Réinitialisation de votre mot de passe',
      text: `Bonjour ${account.full_name},\n\nPour choisir un nouveau mot de passe, ouvrez ce lien (valable une heure) :\n${config.appUrl}/reinitialisation#${token}\n\nSi vous n’êtes pas à l’origine de cette demande, ignorez ce message.\n`,
    }).catch((error) => console.error('Envoi de l’e-mail impossible :', error.message));
  });

  router.post('/reset', limit(10), async (req, res) => {
    const data = resetSchema.parse(req.body);
    const hash = await bcrypt.hash(data.password, 12);
    const { rows } = await pool.query('SELECT auth_reset_password($1, $2) AS done', [sha256(data.token), hash]);
    if (!rows[0].done) throw new HttpError(400, 'Ce lien n’est plus valable. Faites une nouvelle demande.');
    res.status(204).end();
  });

  router.post('/change', limit(10), requireAuth(pool), async (req, res) => {
    const data = changeSchema.parse(req.body);
    const context = contextOf(req.account!);
    const current = await withContext(pool, context,
      (c) => c.query('SELECT password_hash FROM users WHERE id = $1', [context.userId]));
    // 400 et non 401 : la session reste valable.
    if (!(await bcrypt.compare(data.currentPassword, current.rows[0].password_hash))) {
      throw new HttpError(400, 'Mot de passe actuel incorrect.');
    }
    const hash = await bcrypt.hash(data.password, 12);
    await withContext(pool, context, (c) => c.query('SELECT auth_change_password($1)', [hash]));
    // Toutes les sessions viennent d'être fermées : on en rouvre une sur cet appareil.
    res.json(await openSession(res, context.userId));
  });

  return router;
}
