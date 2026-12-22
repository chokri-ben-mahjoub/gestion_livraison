import { lazy, Suspense, type ReactNode } from 'react';
import { Link, Navigate, NavLink, Route, Routes } from 'react-router';
import type { User } from './api';
import { useAuth } from './auth';
import Icon, { type IconName } from './components/Icon';
import { Avatar, buttonClass } from './components/ui';
import Langue from './components/Langue';
import Theme from './components/Theme';
import Accueil from './pages/Accueil';
import Entreprises from './pages/admin/Entreprises';
import Plans from './pages/admin/Plans';
import Affectation from './pages/Affectation';
import Caisse from './pages/Caisse';
import CommandeDetail from './pages/CommandeDetail';
import Commandes from './pages/Commandes';
import Compte from './pages/Compte';
import Connexion from './pages/Connexion';
import Etiquettes from './pages/Etiquettes';
import Impression from './pages/Impression';
import Inscription from './pages/Inscription';
import Livreurs from './pages/Livreurs';
import MesCourses from './pages/MesCourses';
import MotDePasseOublie from './pages/MotDePasseOublie';
import Reinitialisation from './pages/Reinitialisation';
import Suivi from './pages/Suivi';
import TableauDeBord from './pages/TableauDeBord';
import Verification from './pages/Verification';
import { t } from './i18n';

const Rapports = lazy(() => import('./pages/Rapports'));

type Role = User['role'];

/** Première page et menu de chaque rôle. */
const home: Record<Role, string> = {
  company_admin: '/espace',
  driver: '/courses',
  super_admin: '/admin/entreprises',
};
const menu: Record<Role, [string, string, IconName][]> = {
  company_admin: [['/espace', t('Tableau de bord'), 'home'], ['/commandes', t('Commandes'), 'box'], ['/livreurs', t('Livreurs'), 'truck'], ['/caisse', t('Caisse'), 'cash'], ['/rapports', t('Rapports'), 'route']],
  driver: [],
  super_admin: [['/admin/entreprises', t('Entreprises'), 'building'], ['/admin/plans', t('Plans'), 'tag']],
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

function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2.5 text-lg font-extrabold tracking-tight">
      <span className="grid size-9 place-items-center rounded-xl bg-linear-to-br from-brand-600 to-sky-500 text-white shadow-lg shadow-brand-600/30">
        <Icon name="truck" />
      </span>{t('Livraison')}</Link>
  );
}

const sideClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${isActive
    ? 'bg-brand-600 text-white shadow-lg shadow-brand-600/30' : 'text-slate-600 hover:bg-slate-100'}`;
const tabClass = ({ isActive }: { isActive: boolean }) =>
  `flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1.5 text-[11px] font-semibold ${isActive
    ? 'bg-brand-50 text-brand-700' : 'text-slate-500'}`;

export default function App() {
  const { session, loading, signOut } = useAuth();
  const links = session ? menu[session.user.role] : [];
  const side = links.length > 0;

  return (
    <div className="min-h-screen">
      {side && (
        <aside className="fixed inset-y-0 start-0 z-20 hidden w-64 flex-col border-e border-slate-200/80 bg-surface p-4 lg:flex print:hidden">
          <div className="px-2 py-2"><Logo /></div>
          <nav className="mt-6 space-y-1">
            {links.map(([to, label, icon]) => (
              <NavLink key={to} to={to} className={sideClass}><Icon name={icon} />{label}</NavLink>
            ))}
          </nav>
          <div className="mt-auto space-y-1 border-t border-slate-100 pt-4">
            <div className="flex items-center gap-1">
              <Langue className="flex-1 text-start" />
              <Theme />
            </div>
            <div className="flex items-center gap-3 px-2 pb-2">
              <Avatar name={session!.user.fullName} />
              <div className="min-w-0 text-sm">
                <p className="truncate font-bold">{session!.user.fullName}</p>
                <p className="truncate text-slate-500">{session!.company?.name ?? session!.user.email}</p>
              </div>
            </div>
            <NavLink to="/compte" className={sideClass}><Icon name="user" />{t('Mon compte')}</NavLink>
            <button onClick={signOut} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100">
              <Icon name="logout" />{t('Se déconnecter')}</button>
          </div>
        </aside>
      )}

      <div className={side ? 'lg:ps-64 print:ps-0' : ''}>
        <header className={`sticky top-0 z-10 border-b border-slate-200/70 bg-surface/80 backdrop-blur-lg print:hidden ${side ? 'lg:hidden' : ''}`}>
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
            <Logo />
            {session ? (
              <div className="flex gap-1">
                <Langue />
                <Theme />
                <Link to="/compte" aria-label={t('Mon compte')} className="rounded-xl p-2.5 text-slate-600 hover:bg-slate-100">
                  <Icon name="user" />
                </Link>
                <button onClick={signOut} aria-label={t('Se déconnecter')} className="rounded-xl p-2.5 text-slate-600 hover:bg-slate-100">
                  <Icon name="logout" />
                </button>
              </div>
            ) : !loading && (
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Langue />
                <Theme />
                <Link to="/suivi" className="hidden rounded-xl px-3 py-2 text-slate-600 hover:bg-slate-100 sm:block">{t('Suivre un colis')}</Link>
                <Link to="/connexion" className="rounded-xl px-3 py-2 text-slate-600 hover:bg-slate-100">{t('Connexion')}</Link>
                <Link to="/inscription" className={`${buttonClass} max-sm:hidden`}>{t('Essai gratuit')}</Link>
              </div>
            )}
          </div>
        </header>

        <main className={`mx-auto max-w-6xl px-4 py-8 lg:px-8 print:m-0 print:max-w-none print:p-0 ${side ? 'pb-28 lg:pb-10' : ''}`}>
          {loading ? <p className="text-slate-500">{t('Chargement…')}</p> : (
            <Routes>
              <Route path="/" element={<Visitor><Accueil /></Visitor>} />
              <Route path="/connexion" element={<Visitor><Connexion /></Visitor>} />
              <Route path="/inscription" element={<Visitor><Inscription /></Visitor>} />
              <Route path="/espace" element={<Only role="company_admin"><TableauDeBord /></Only>} />
              <Route path="/commandes" element={<Only role="company_admin"><Commandes /></Only>} />
              <Route path="/commandes/affectation" element={<Only role="company_admin"><Affectation /></Only>} />
              <Route path="/commandes/etiquettes" element={<Only role="company_admin"><Etiquettes /></Only>} />
              <Route path="/commandes/:id" element={<Only role="company_admin"><CommandeDetail /></Only>} />
              <Route path="/commandes/:id/imprimer" element={<Only role="company_admin"><Impression /></Only>} />
              <Route path="/livreurs" element={<Only role="company_admin"><Livreurs /></Only>} />
              <Route path="/caisse" element={<Only role="company_admin"><Caisse /></Only>} />
              <Route path="/rapports" element={<Only role="company_admin"><Suspense fallback={<p>{t('Chargement…')}</p>}><Rapports /></Suspense></Only>} />
              <Route path="/courses" element={<Only role="driver"><MesCourses /></Only>} />
              <Route path="/admin/entreprises" element={<Only role="super_admin"><Entreprises /></Only>} />
              <Route path="/admin/plans" element={<Only role="super_admin"><Plans /></Only>} />
              <Route path="/compte" element={<SignedIn><Compte /></SignedIn>} />
              <Route path="/mot-de-passe-oublie" element={<Visitor><MotDePasseOublie /></Visitor>} />
              <Route path="/reinitialisation" element={<Reinitialisation />} />
              <Route path="/verification" element={<Verification />} />
              <Route path="/suivi/:numero?" element={<Suivi />} />
              <Route path="*" element={<p>{t('Page introuvable.')}</p>} />
            </Routes>
          )}
        </main>
      </div>

      {side && (
        <nav className="fixed inset-x-0 bottom-0 z-20 flex gap-1 border-t border-slate-200 bg-surface/90 px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-lg lg:hidden print:hidden">
          {links.map(([to, label, icon]) => (
            <NavLink key={to} to={to} className={tabClass}><Icon name={icon} />{label}</NavLink>
          ))}
        </nav>
      )}
    </div>
  );
}
