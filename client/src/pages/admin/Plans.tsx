import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { authRequest } from '../../api';
import { buttonClass, ErrorMessage, Field, secondaryButtonClass } from '../../components/ui';
import { locale, t } from '../../i18n';

export interface AdminPlan {
  id: number;
  code: string;
  name: string;
  priceMonthly: string;
  maxDrivers: number | null;
  maxOrdersPerMonth: number | null;
  isActive: boolean;
}

/** `plan` absent : création. */
function Formulaire({ plan, onClose }: { plan?: AdminPlan; onClose: () => void }) {
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (values: object) => plan
      ? authRequest(`/admin/plans/${plan.id}`, values, 'PATCH')
      : authRequest('/admin/plans', values),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
      onClose();
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate(Object.fromEntries(new FormData(event.currentTarget)));
  }

  return (
    <form onSubmit={submit} className="space-y-4 card">
      <h2 className="text-lg font-semibold">{plan ? `Modifier ${plan.name}` : t('Nouveau plan')}</h2>
      <ErrorMessage>{save.error?.message}</ErrorMessage>
      <div className="grid gap-4 sm:grid-cols-2">
        {!plan && <Field label={t('Code (ex. : premium)')} name="code" pattern="[a-z0-9\-]{2,30}" required />}
        <Field label={t('Nom')} name="name" defaultValue={plan?.name} required />
        <Field label={t('Prix mensuel (€)')} name="priceMonthly" type="number" min="0" step="0.001"
          defaultValue={plan ? Number(plan.priceMonthly) : ''} required />
        <Field label={t('Livreurs maximum (vide : illimité)')} name="maxDrivers" type="number" min="1"
          defaultValue={plan?.maxDrivers ?? ''} />
        <Field label={t('Commandes par mois (vide : illimité)')} name="maxOrdersPerMonth" type="number" min="1"
          defaultValue={plan?.maxOrdersPerMonth ?? ''} />
      </div>
      {plan && <p className="text-sm text-slate-600">{t('Les nouvelles limites s’appliquent aussi aux entreprises déjà abonnées.')}</p>}
      <div className="flex flex-wrap gap-3">
        <button className={buttonClass} disabled={save.isPending}>{t('Enregistrer')}</button>
        <button type="button" className={secondaryButtonClass} onClick={onClose}>{t('Annuler')}</button>
      </div>
    </form>
  );
}

export default function Plans() {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<AdminPlan | 'nouveau' | null>(null);
  const { data, error } = useQuery({
    queryKey: ['admin', 'plans'],
    queryFn: () => authRequest<AdminPlan[]>('/admin/plans'),
  });
  const toggle = useMutation({
    mutationFn: (plan: AdminPlan) => authRequest(`/admin/plans/${plan.id}`, { isActive: !plan.isActive }, 'PATCH'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin'] }),
  });

  if (error) return <ErrorMessage>{error.message}</ErrorMessage>;
  if (!data) return <p>{t('Chargement…')}</p>;

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">{t('Plans')}</h1>
        <button className={buttonClass} onClick={() => setEditing('nouveau')}>{t('Nouveau plan')}</button>
      </div>
      {editing && (
        <Formulaire key={editing === 'nouveau' ? editing : editing.id}
          plan={editing === 'nouveau' ? undefined : editing} onClose={() => setEditing(null)} />
      )}
      <ErrorMessage>{toggle.error?.message}</ErrorMessage>
      <ul className="grid gap-3 sm:grid-cols-3">
        {data.map((plan) => (
          <li key={plan.id} className="space-y-2 card">
            <h2 className="font-semibold break-words">{plan.name}{!plan.isActive && t(' (retiré)')}</h2>
            <p className="text-xl font-bold">{Number(plan.priceMonthly).toLocaleString(locale)}{' '}{t('€ / mois')}</p>
            <p className="text-sm text-slate-600">{t('Livreurs :')}{' '}{plan.maxDrivers ?? t('illimités')}</p>
            <p className="text-sm text-slate-600">{t('Commandes par mois :')}{' '}{plan.maxOrdersPerMonth ?? t('illimitées')}</p>
            <div className="flex flex-wrap gap-3 pt-1">
              <button className={secondaryButtonClass} onClick={() => setEditing(plan)}>{t('Modifier')}</button>
              <button className={secondaryButtonClass} disabled={toggle.isPending} onClick={() => toggle.mutate(plan)}>
                {plan.isActive ? t('Retirer') : t('Proposer')}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
