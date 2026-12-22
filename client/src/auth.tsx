import { useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { disablePush } from './push';
import { authRequest, keepSession, refreshSession, request, watchSessionLost, type Session } from './api';

interface Auth {
  session: Session | null;
  loading: boolean;
  signIn: (body: unknown) => Promise<void>;
  signOut: () => Promise<void>;
  changePassword: (body: unknown) => Promise<void>;
  saveDialCode: (dialCode: string) => Promise<void>;
}

const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  const queryClient = useQueryClient();

  useEffect(() => {
    // Le cache est vidé à chaque changement de compte : il peut contenir les données d’une autre entreprise.
    watchSessionLost(() => { queryClient.clear(); setSession(null); });
    refreshSession().then((s) => { setSession(s); setLoading(false); });
  }, [queryClient]);

  const auth: Auth = {
    session,
    loading,
    async signIn(body) {
      const next = await request<Session>('/auth/login', body);
      queryClient.clear();
      setSession(keepSession(next));
    },
    async changePassword(body) {
      // Le serveur ouvre une nouvelle session : les précédentes ne sont plus valables.
      setSession(keepSession(await authRequest<Session>("/auth/password/change", body)));
    },
    async saveDialCode(value) {
      const { dialCode } = await authRequest<{ dialCode: string | null }>('/company', { dialCode: value }, 'PATCH');
      setSession((current) => current?.company ? { ...current, company: { ...current.company, dialCode } } : current);
    },
    async signOut() {
      // Le livreur qui se déconnecte ne doit plus apparaître sur la carte.
      if (session?.user.role === 'driver') {
        await authRequest('/courses/position', undefined, 'DELETE').catch(() => {});
        // Un téléphone déconnecté ne reçoit plus les courses de ce compte.
        await disablePush().catch(() => {});
        localStorage.removeItem(`notifications:${session.user.id}`);
      }
      await request('/auth/logout', undefined, 'POST');
      queryClient.clear();
      setSession(keepSession(null));
    },
  };
  return <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>;
}

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('AuthProvider manquant');
  return auth;
}
