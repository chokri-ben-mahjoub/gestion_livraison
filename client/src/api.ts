
import { t } from './i18n';export interface User {
  id: string;
  fullName: string;
  email: string;
  role: 'super_admin' | 'company_admin' | 'driver';
}
export interface Company {
  name: string;
  currency: string;
    dialCode: string | null;
  plan: string | null;
  status: 'essai' | 'active' | null;
  endsAt: string | null;
}
export interface Profile { user: User; company: Company | null }
export interface Session extends Profile { accessToken: string }
export interface Plan {
  code: string;
  name: string;
  priceMonthly: string;
  maxDrivers: number | null;
  maxOrdersPerMonth: number | null;
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) {
    super(message);
  }
}

// Le jeton d'accès reste en mémoire ; le jeton de rafraîchissement est un cookie httpOnly.
let accessToken: string | null = null;
let refreshing: Promise<Session | null> | null = null;

export async function request<T>(path: string, body?: unknown, method?: string): Promise<T> {
  const headers: Record<string, string> = {};
  // Un fichier (photo) part tel quel, avec son propre type ; le reste part en JSON.
  if (body !== undefined) headers['Content-Type'] = body instanceof Blob ? body.type : 'application/json';
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  const res = await fetch(`/api${path}`, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers,
    body: body === undefined || body instanceof Blob ? body : JSON.stringify(body),
  }).catch(() => {
    throw new ApiError(0, t('Serveur injoignable.'));
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.message ?? t('Une erreur est survenue.'), data.code);
  return data as T;
}

let onSessionLost: () => void = () => {};
/** Prévient l'interface quand la session ne peut plus être renouvelée. */
export function watchSessionLost(listener: () => void): void {
  onSessionLost = listener;
}

export function keepSession(session: Session | null): Session | null {
  accessToken = session?.accessToken ?? null;
  return session;
}

/** Un seul rafraîchissement à la fois, y compris entre onglets : le jeton est à usage unique. */
export function refreshSession(): Promise<Session | null> {
  refreshing ??= navigator.locks
    .request('refresh-session', () => request<Session>('/auth/refresh', undefined, 'POST'))
    .then(keepSession, () => keepSession(null))
    .finally(() => { refreshing = null; });
  return refreshing;
}

/** Requête authentifiée : rejoue une fois après rafraîchissement si le jeton a expiré. */
export async function authRequest<T>(path: string, body?: unknown, method?: string): Promise<T> {
  try {
    return await request<T>(path, body, method);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      if (await refreshSession()) return request<T>(path, body, method);
      onSessionLost();
    }
    throw error;
  }
}
