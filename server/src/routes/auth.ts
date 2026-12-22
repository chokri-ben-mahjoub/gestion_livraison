import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import type pg from 'pg';
import { z } from 'zod';
import { config } from '../config.js';
import { withContext } from '../db/pool.js';
import { HttpError } from '../errors.js';
import type { Mailer } from '../mailer.js';
import { passwordRouter } from './password.js';
import { sendVerification, verificationRouter } from './verification.js';
import { assertAllowed, contextOf, findAccount, requireAuth, type Account } from '../middleware/auth.js';
import { email, fullName, newPassword } from '../validation.js';

const COOKIE = 'refresh_token';
const REFRESH_DAYS = 30;
const cookieOptions = {
  httpOnly: true, sameSite: 'strict' as const, secure: config.production, path: '/api/auth',
};
// Comparé quand l'e-mail est inconnu, pour ne pas révéler son existence par le temps de réponse.
const DUMMY_HASH = bcrypt.hashSync(randomBytes(16).toString('hex'), 12);

const registerSchema = z.object({
  companyName: z.string().trim().min(2, 'Nom d’entreprise trop court.').max(100),
  fullName,
  email,
  password: newPassword,
  planCode: z.string().min(1, 'Choisissez un plan.'),
});
const loginSchema = z.object({ email, password: z.string().min(1, 'Mot de passe requis.').max(200) });

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export function authRouter(pool: pg.Pool, mailer: Mailer): Router {
  const router = Router();
  const limiter = rateLimit({
    windowMs: 15 * 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { message: 'Trop de tentatives. Réessayez dans quelques minutes.' },
  });

  async function openSession(res: Response, userId: string) {
    const account = await findAccount(pool, userId);
    if (!account) throw new HttpError(401, 'Veuillez vous connecter.');
    assertAllowed(account);
    const refresh = randomBytes(32).toString('hex');
    await pool.query('DELETE FROM refresh_tokens WHERE user_id = $1 AND expires_at <= now()', [userId]);
    await pool.query(
      `INSERT INTO refresh_tokens (token_hash, user_id, expires_at)
       VALUES ($1, $2, now() + make_interval(days => $3))`,
      [sha256(refresh), userId, REFRESH_DAYS],
    );
    res.cookie(COOKIE, refresh, { ...cookieOptions, maxAge: REFRESH_DAYS * 86_400_000 });
    const accessToken = jwt.sign({ sub: userId, pv: account.password_version }, config.jwtSecret(),
      { expiresIn: '15m' });
    return { accessToken, ...(await profile(account)) };
  }

  async function profile(account: Account) {
    const company = account.company_id
      ? await withContext(pool, contextOf(account), async (c) => {
          const { rows } = await c.query(
            `SELECT c.name, c.currency, p.name AS plan, s.status, s.ends_at AS "endsAt"
               FROM companies c
               LEFT JOIN subscriptions s ON s.company_id = c.id AND s.status IN ('essai', 'active')
                    AND (s.ends_at IS NULL OR s.ends_at > now())
               LEFT JOIN plans p ON p.id = s.plan_id
              WHERE c.id = $1`,
            [account.company_id],
          );
          return rows[0] ?? null;
        })
      : null;
    return {
      user: { id: account.id, fullName: account.full_name, email: account.email, role: account.role },
      company,
    };
  }

  router.post('/register', limiter, async (req, res) => {
    const data = registerSchema.parse(req.body);
    const hash = await bcrypt.hash(data.password, 12);
    try {
      await pool.query('SELECT user_id FROM register_company($1, $2, $3, $4, $5)',
        [data.companyName, data.fullName, data.email.toLowerCase(), hash, data.planCode]);
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new HttpError(409, 'Un compte existe déjà avec cette adresse e-mail.');
      }
      throw error;
    }
    // Pas de session avant la confirmation de l'adresse.
    await sendVerification(pool, mailer, data.email);
    res.status(201).json({ email: data.email.toLowerCase() });
  });

  router.post('/login', limiter, async (req, res) => {
    const data = loginSchema.parse(req.body);
    const { rows } = await pool.query('SELECT * FROM auth_find_user($1)', [data.email]);
    const found = rows[0];
    const valid = await bcrypt.compare(data.password, found?.password_hash ?? DUMMY_HASH);
    if (!found || !valid) throw new HttpError(401, 'E-mail ou mot de passe incorrect.');
    // Révélé seulement à qui connaît le mot de passe.
    if (!found.email_verified) {
      throw new HttpError(403, 'Confirmez d’abord votre adresse e-mail avec le lien reçu.', 'email_non_verifie');
    }
    res.json(await openSession(res, found.id));
  });

  // Chaque jeton de rafraîchissement ne sert qu'une fois.
  async function consume(token: unknown): Promise<string | undefined> {
    if (typeof token !== 'string') return undefined;
    const { rows } = await pool.query(
      'DELETE FROM refresh_tokens WHERE token_hash = $1 RETURNING user_id, expires_at > now() AS valid',
      [sha256(token)],
    );
    return rows[0]?.valid ? rows[0].user_id : undefined;
  }

  router.post('/refresh', async (req, res) => {
    const userId = await consume(req.cookies?.[COOKIE]);
    if (!userId) {
      res.clearCookie(COOKIE, cookieOptions);
      throw new HttpError(401, 'Session expirée.');
    }
    res.json(await openSession(res, userId));
  });

  router.post('/logout', async (req, res) => {
    await consume(req.cookies?.[COOKIE]);
    res.clearCookie(COOKIE, cookieOptions).status(204).end();
  });

  router.use('/password', passwordRouter(pool, mailer, openSession));
  router.use('/verify', verificationRouter(pool, mailer));

  router.get('/me', requireAuth(pool), async (req, res) => {
    res.json(await profile(req.account!));
  });

  return router;
}
