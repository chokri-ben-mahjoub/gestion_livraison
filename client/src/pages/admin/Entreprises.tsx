import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { authRequest } from '../../api';
import ConfirmButton from '../../components/ConfirmButton';
import { buttonClass, ErrorMessage, Field, secondaryButtonClass, Select } from '../../components/ui';
import type { AdminPlan } from './Plans';
import { locale, t } from '../../i18n';

interface AdminCompany {
  id: string;
  name: string;
  status: 'active' | 'suspendue';
  currency: string;
  createdAt: string;
  adminEmail: string | null;
  planId: number | null;
  planName: string | null;
  subscriptionStatus: 'essai' | 'active' | null;
  endsAt: string | null;
  expired: boolean;
  activeDrivers: number;
  ordersThisMonth: number;
}

/** L'échéance enregistrée est le lendemain à minuit UTC : on réaffiche le dernier jour inclus. */
const lastDay = (endsAt: string) => new Date(new Date(endsAt).getTime() - 1).toISOString().slice(0, 10);
const french = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString(locale);

function subscriptionText(c: AdminCompany): string {
  if (!c.planName) return t('Aucun abonnement');
  const kind = c.subscriptionStatus === 'essai' ? t('essai') : t('abonnement');
  if (!c.endsAt) return t('{plan} · {type} sans échéance', { plan: c.planName, type: kind });
  return t(c.expired ? '{plan} · {type} expiré le {date}' : '{plan} · {type} jusqu’au {date}', { plan: c.planName, type: kind, date: french(lastDay(c.endsAt)) });
}

function Carte({ company, plans }: { company: AdminCompany; plans: AdminPlan[] }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const change = useMutation({
    mutationFn: ({ path, body, method }: { path: string; body?: object; method: string }) =>
      authRequest(`/admin/companies/${company.id}${path}`, body, method),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin', 'companies'] });
      setEditing(false);
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { currency, ...subscription } = Object.fromEntries(new FormData(event.currentTarget));
    if (currency !== company.currency) change.mutate({ path: '', body: { currency }, method: 'PATCH' });
    change.mutate({ path: '/subscription', body: subscription, method: 'PUT' });
  }

  const suspended = company.status === 'suspendue';
  return (
    <li className="space-y-3 card">
      <div className="flex items-start justify-between gap-2">
        <h2 className="font-semibold break-words">{company.name}</h2>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${suspended ? 'bg-red-100 text-red-900' : 'bg-green-100 text-green-900'}`}>
          {suspended ? t('Suspendue') : t('Active')}
        </span>
      </div>
      <div className="text-sm text-slate-600">
        <p className="break-words">{company.adminEmail}</p>
        <p>{subscriptionText(company)}</p>
        <p>{t('Livreurs actifs :')}{' '}{company.activeDrivers}{' '}{t('· Commandes ce mois-ci :')}{' '}{company.ordersThisMonth} · {company.currency}
        </p>
        <p>{t('Inscrite le')}{' '}{new Date(company.createdAt).toLocaleDateString(locale)}</p>
      </div>
      <ErrorMessage>{change.error?.message}</ErrorMessage>

      {editing ? (
        <form onSubmit={submit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Select label={t('Plan')} name="planId" defaultValue={company.planId ?? ''} required>
              <option value="" disabled>{t('Choisir')}</option>
              {plans.filter((p) => p.isActive || p.id === company.planId).map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </Select>
            <Select label={t('Type')} name="status" defaultValue="active">
              <option value="active">{t('Abonnement')}</option>
              <option value="essai">{t('Essai')}</option>
            </Select>
            <Field label={t('Valable jusqu’au (vide : sans échéance)')} name="endsOn" type="date"
              defaultValue={company.endsAt && !company.expired ? lastDay(company.endsAt) : ''} />
            <Field label={t('Devise')} name="currency" defaultValue={company.currency} maxLength={3} required />
          </div>
          <div className="flex flex-wrap gap-3">
            <button className={buttonClass} disabled={change.isPending}>{t('Enregistrer')}</button>
            <button type="button" className={secondaryButtonClass} onClick={() => setEditing(false)}>{t('Annuler')}</button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-3">
          <button className={secondaryButtonClass} onClick={() => setEditing(true)}>{t('Abonnement')}</button>
          {company.planName && (
            <ConfirmButton className={secondaryButtonClass} disabled={change.isPending}
              question={t('Résilier l’abonnement de {nom} ?', { nom: company.name })}
              onConfirm={() => change.mutate({ path: '/subscription', method: 'DELETE' })}>{t('Résilier')}</ConfirmButton>
          )}
          <ConfirmButton key={company.status} className={secondaryButtonClass} disabled={change.isPending}
            question={suspended ? undefined : t('Suspendre {nom} ? Ses utilisateurs n’auront plus accès.', { nom: company.name })}
            onConfirm={() => change.mutate({ path: '', body: { status: suspended ? 'active' : 'suspendue' }, method: 'PATCH' })}>
            {suspended ? t('Réactiver') : t('Suspendre')}
          </ConfirmButton>
        </div>
      )}
    </li>
  );
}

export default function Entreprises() {
  const [search, setSearch] = useState('');
  const companies = useQuery({
    queryKey: ['admin', 'companies'],
    queryFn: () => authRequest<AdminCompany[]>('/admin/companies'),
  });
  const plans = useQuery({
    queryKey: ['admin', 'plans'],
    queryFn: () => authRequest<AdminPlan[]>('/admin/plans'),
  });

  const error = companies.error ?? plans.error;
  if (error) return <ErrorMessage>{error.message}</ErrorMessage>;
  if (!companies.data || !plans.data) return <p>{t('Chargement…')}</p>;

  const all = companies.data;
  const term = search.trim().toLowerCase();
  const shown = all.filter((c) => `${c.name} ${c.adminEmail ?? ''}`.toLowerCase().includes(term));
  const current = all.filter((c) => c.planName && !c.expired);
  const tiles = [
    [t('Entreprises'), all.length],
    [t('Abonnées'), current.filter((c) => c.subscriptionStatus === 'active').length],
    [t('En essai'), current.filter((c) => c.subscriptionStatus === 'essai').length],
    [t('Suspendues'), all.filter((c) => c.status === 'suspendue').length],
  ] as const;

  return (
    <section className="space-y-5">
      <h1 className="page-title">{t('Entreprises')}</h1>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map(([label, value]) => (
          <div key={label} className="card">
            <p className="text-sm text-slate-600">{label}</p>
            <p className="text-2xl font-bold">{value}</p>
          </div>
        ))}
      </div>
      <Field label={t('Rechercher')} type="search" placeholder={t('Nom ou e-mail')} value={search}
        onChange={(e) => setSearch(e.target.value)} />
      {shown.length === 0 ? <p className="text-slate-600">{t('Aucune entreprise.')}</p> : (
        <ul className="grid gap-3 md:grid-cols-2">
          {shown.map((company) => <Carte key={company.id} company={company} plans={plans.data} />)}
        </ul>
      )}
    </section>
  );
}
