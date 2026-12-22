import { useQuery } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { request } from '../api';
import { buttonClass, ErrorMessage, Field } from '../components/ui';
import type { Status } from '../orders';

interface Tracking {
  trackingNumber: string;
  companyName: string;
  deliveryCity: string;
  status: Status;
  history: { status: Status; changedAt: string }[];
}

// Libellés destinés au client, différents de ceux de l'équipe.
const labels: Record<Status, string> = {
  en_attente: 'Commande enregistrée',
  assignee: 'Confiée à un livreur',
  recuperee: 'Colis récupéré',
  en_livraison: 'En cours de livraison',
  livree: 'Livrée',
  echec: 'Livraison non aboutie',
  retournee: 'Retournée à l’expéditeur',
  annulee: 'Annulée',
};

export default function Suivi() {
  const { numero } = useParams();
  const navigate = useNavigate();
  const { data, error, isFetching } = useQuery({
    queryKey: ['track', numero],
    queryFn: () => request<Tracking>(`/track/${encodeURIComponent(numero!)}`),
    enabled: Boolean(numero),
    refetchInterval: (query) => (query.state.data ? 60_000 : false),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get('numero')).trim().toUpperCase();
    if (value) navigate(`/suivi/${encodeURIComponent(value)}`);
  }

  return (
    <section className="mx-auto max-w-md space-y-5">
      <h1 className="text-2xl font-bold">Suivre ma livraison</h1>
      <form key={numero ?? ''} onSubmit={submit} className="space-y-3">
        <Field label="Numéro de suivi" name="numero" defaultValue={numero} placeholder="LV…"
          autoComplete="off" autoCapitalize="characters" required />
        <button className={`${buttonClass} w-full`}>Rechercher</button>
      </form>

      <ErrorMessage>{error?.message}</ErrorMessage>
      {isFetching && !data && <p>Recherche…</p>}
      {data && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
          <div>
            <p className="font-mono text-sm break-all text-slate-600">{data.trackingNumber}</p>
            <p className="text-xl font-bold">{labels[data.status]}</p>
            <p className="text-sm break-words text-slate-600">
              {data.companyName} · livraison à {data.deliveryCity}
            </p>
          </div>
          <ol className="space-y-3">
            {[...data.history].reverse().map((event, index) => (
              <li key={index}
                className={`border-l-2 pl-3 text-sm ${index === 0 ? 'border-indigo-600 font-medium' : 'border-slate-300 text-slate-600'}`}>
                <p>{labels[event.status]}</p>
                <p className="text-xs">
                  {new Date(event.changedAt).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' })}
                </p>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
