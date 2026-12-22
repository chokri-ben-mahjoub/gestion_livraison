import type { ReactNode } from 'react';
import { Link, Navigate, NavLink, Route, Routes } from 'react-router';
import type { User } from './api';
import { useAuth } from './auth';
import Accueil from './pages/Accueil';
import Entreprises from './pages/admin/Entreprises';
import Plans from './pages/admin/Plans';
import CommandeDetail from './pages/CommandeDetail';
import Commandes from './pages/Commandes';
import Compte from './pages/Compte';
import Connexion from './pages/Connexion';
import Inscription from './pages/Inscription';
import Livreurs from './pages/Livreurs';
import MesCourses from './pages/MesCourses';
import MotDePasseOublie from './pages/MotDePasseOublie';
import Reinitialisation from './pages/Reinitialisation';
import Suivi from './pages/Suivi';
import TableauDeBord from './pages/TableauDeBord';
import Verification from './pages/Verification';

type Role = User['role'];

/** Première page et menu de chaque rôle. */
const home: Record<Role, string> = {
  company_admin: '/espace',
  driver: '/courses',
  super_admin: '/admin/entreprises',
};
const menu: Record<Role, [string, string][]> = {
  company_admin: [['/espace', 'Tableau de bord'], ['/commandes', 'Commandes'], ['/livreurs', 'Livreurs']],
  driver: [],
  super_admin: [['/admin/entreprises', 'Entreprises'], ['/admin/plans', 'Plans']],
};

/** Page réservée aux visiteurs non connectés. */
function Visitor({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  return session ? <Navigate to={home[session.user.role]} replace /> : children;
}

/** Page réservée aux personnes connectées, quel que soit leur rôle. */
function SignedIn({ children }: { children: ReactNode }) {
  return useAuth().session ? children : <Navigate to="/connexion" replace />;
}

/** Page réservée à un rôle. L'API applique le même contrôle. */
function Only({ role, children }: { role: Role; children: ReactNode }) {
  const { session } = useAuth();
  if (!session) return <Navigate to="/connexion" replace />;
  return session.user.role === role ? children : <Navigate to={home[session.user.role]} replace />;
}

const navClass = ({ isActive }: { isActive: boolean }) =>
  `border-b-2 py-2 text-sm font-medium ${isActive ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-600'}`;

export default function App() {
  const { session, loading, signOut } = useAuth();
  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
          <Link to="/" className="text-lg font-semibold text-indigo-700">Livraison</Link>
          {session && (
            <div className="flex gap-4 text-sm font-medium text-slate-600">
              <Link to="/compte" className="hover:text-slate-900">Mon compte</Link>
              <button onClick={signOut} className="hover:text-slate-900">Se déconnecter</button>
            </div>
          )}
        </div>
        {session && menu[session.user.role].length > 0 && (
          <nav className="mx-auto flex max-w-5xl gap-5 px-4">
            {menu[session.user.role].map(([to, label]) => (
              <NavLink key={to} to={to} className={navClass}>{label}</NavLink>
            ))}
          </nav>
        )}
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8">
        {loading ? <p>Chargement…</p> : (
          <Routes>
            <Route path="/" element={<Visitor><Accueil /></Visitor>} />
            <Route path="/connexion" element={<Visitor><Connexion /></Visitor>} />
            <Route path="/inscription" element={<Visitor><Inscription /></Visitor>} />
            <Route path="/espace" element={<Only role="company_admin"><TableauDeBord /></Only>} />
            <Route path="/commandes" element={<Only role="company_admin"><Commandes /></Only>} />
            <Route path="/commandes/:id" element={<Only role="company_admin"><CommandeDetail /></Only>} />
            <Route path="/livreurs" element={<Only role="company_admin"><Livreurs /></Only>} />
            <Route path="/courses" element={<Only role="driver"><MesCourses /></Only>} />
            <Route path="/admin/entreprises" element={<Only role="super_admin"><Entreprises /></Only>} />
            <Route path="/admin/plans" element={<Only role="super_admin"><Plans /></Only>} />
            <Route path="/compte" element={<SignedIn><Compte /></SignedIn>} />
            <Route path="/mot-de-passe-oublie" element={<Visitor><MotDePasseOublie /></Visitor>} />
            <Route path="/reinitialisation" element={<Reinitialisation />} />
            <Route path="/verification" element={<Verification />} />
            <Route path="/suivi/:numero?" element={<Suivi />} />
            <Route path="*" element={<p>Page introuvable.</p>} />
          </Routes>
        )}
      </main>
    </div>
  );
}
