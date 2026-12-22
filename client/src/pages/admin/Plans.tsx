import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { authRequest } from '../../api';
import { buttonClass, ErrorMessage, Field, secondaryButtonClass } from '../../components/ui';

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
    <form onSubmit={submit} className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="text-lg font-semibold">{plan ? `Modifier ${plan.name}` : 'Nouveau plan'}</h2>
      <ErrorMessage>{save.error?.message}</ErrorMessage>
      <div className="grid gap-4 sm:grid-cols-2">
        {!plan && <Field label="Code (ex. : premium)" name="code" pattern="[a-z0-9\-]{2,30}" required />}
        <Field label="Nom" name="name" defaultValue={plan?.name} required />
        <Field label="Prix mensuel (€)" name="priceMonthly" type="number" min="0" step="0.001"
          defaultValue={plan ? Number(plan.priceMonthly) : ''} required />
        <Field label="Livreurs maximum (vide : illimité)" name="maxDrivers" type="number" min="1"
          defaultValue={plan?.maxDrivers ?? ''} />
        <Field label="Commandes par mois (vide : illimité)" name="maxOrdersPerMonth" type="number" min="1"
          defaultValue={plan?.maxOrdersPerMonth ?? ''} />
      </div>
      {plan && <p className="text-sm text-slate-600">Les nouvelles limites s’appliquent aussi aux entreprises déjà abonnées.</p>}
      <div className="flex flex-wrap gap-3">
        <button className={buttonClass} disabled={save.isPending}>Enregistrer</button>
        <button type="button" className={secondaryButtonClass} onClick={onClose}>Annuler</button>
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
  if (!data) return <p>Chargement…</p>;

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Plans</h1>
        <button className={buttonClass} onClick={() => setEditing('nouveau')}>Nouveau plan</button>
      </div>
      {editing && (
        <Formulaire key={editing === 'nouveau' ? editing : editing.id}
          plan={editing === 'nouveau' ? undefined : editing} onClose={() => setEditing(null)} />
      )}
      <ErrorMessage>{toggle.error?.message}</ErrorMessage>
      <ul className="grid gap-3 sm:grid-cols-3">
        {data.map((plan) => (
          <li key={plan.id} className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="font-semibold break-words">{plan.name}{!plan.isActive && ' (retiré)'}</h2>
            <p className="text-xl font-bold">{Number(plan.priceMonthly).toLocaleString('fr-FR')} € / mois</p>
            <p className="text-sm text-slate-600">Livreurs : {plan.maxDrivers ?? 'illimités'}</p>
            <p className="text-sm text-slate-600">Commandes par mois : {plan.maxOrdersPerMonth ?? 'illimitées'}</p>
            <div className="flex flex-wrap gap-3 pt-1">
              <button className={secondaryButtonClass} onClick={() => setEditing(plan)}>Modifier</button>
              <button className={secondaryButtonClass} disabled={toggle.isPending} onClick={() => toggle.mutate(plan)}>
                {plan.isActive ? 'Retirer' : 'Proposer'}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
