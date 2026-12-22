import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import type pg from 'pg';
import { config } from '../config.js';
import type { Context } from '../db/pool.js';
import { HttpError } from '../errors.js';

export interface Account {
  id: string;
  company_id: string | null;
  role: Context['role'];
  full_name: string;
  email: string;
  is_active: boolean;
  company_status: 'active' | 'suspendue' | null;
  password_version: number;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      account?: Account;
    }
  }
}

export function assertAllowed(account: Pick<Account, 'is_active' | 'company_status'>): void {
  if (!account.is_active) throw new HttpError(403, 'Ce compte est désactivé.');
  if (account.company_status === 'suspendue') {
    throw new HttpError(403, 'L’accès de votre entreprise est suspendu.');
  }
}

export async function findAccount(pool: pg.Pool, id: string): Promise<Account | undefined> {
  const { rows } = await pool.query<Account>('SELECT * FROM auth_get_user($1)', [id]);
  return rows[0];
}

/** Vérifie le jeton puis l'état actuel du compte et, au besoin, son rôle. */
export function requireAuth(pool: pg.Pool, ...roles: Context['role'][]): RequestHandler {
  return async (req, _res, next) => {
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    let payload: jwt.JwtPayload | undefined;
    try {
      const decoded = jwt.verify(token ?? '', config.jwtSecret(), { algorithms: ['HS256'] });
      payload = typeof decoded === 'string' ? undefined : decoded;
    } catch {
      payload = undefined;
    }
    const account = payload?.sub ? await findAccount(pool, payload.sub) : undefined;
    // Un jeton émis avant un changement de mot de passe n'est plus accepté.
    if (!account || payload?.pv !== account.password_version) {
      throw new HttpError(401, 'Veuillez vous connecter.');
    }
    assertAllowed(account);
    if (roles.length && !roles.includes(account.role)) {
      throw new HttpError(403, 'Accès non autorisé.');
    }
    req.account = account;
    next();
  };
}

export const contextOf = (account: Account): Context => ({
  companyId: account.company_id,
  userId: account.id,
  role: account.role,
});
