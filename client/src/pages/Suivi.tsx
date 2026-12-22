import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { request } from '../api';
import type { Position } from '../components/CarteSuivi';
import Icon, { type IconName } from '../components/Icon';
import { buttonClass, ErrorMessage, Field } from '../components/ui';
import type { Status } from '../orders';
import { locale, t } from '../i18n';

// La carte n'est téléchargée que lorsqu'il y a une position à montrer.
const CarteSuivi = lazy(() => import('../components/CarteSuivi'));

interface Tracking {
  position: Position | null;
  trackingNumber: string;
  companyName: string;
  deliveryCity: string;
  status: Status;
  history: { status: Status; changedAt: string }[];
}

// Libellés destinés au client, différents de ceux de l'équipe.
const labels: Record<Status, string> = {
  en_attente: t('Commande enregistrée'),
  assignee: t('Confiée à un livreur'),
  recuperee: t('Colis récupéré'),
  en_livraison: t('En cours de livraison'),
  livree: t('Livrée'),
  echec: t('Livraison non aboutie'),
  retournee: t('Retournée à l’expéditeur'),
  annulee: t('Annulée'),
};

const steps: [IconName, string][] = [['box', t('Enregistrée')], ['user', t('Confiée')], ['truck', t('En route')], ['check', t('Livrée')]];
// Étape atteinte pour chaque statut ; les fins anormales n'affichent pas la progression.
const reached: Partial<Record<Status, number>> = {
  en_attente: 0, assignee: 1, recuperee: 2, en_livraison: 2, livree: 3,
};

function Progress({ step }: { step: number }) {
  return (
    <ol className="flex" aria-label={t('Progression de la livraison')}>
      {steps.map(([icon, label], index) => (
        <li key={label} aria-current={index === step ? 'step' : undefined}
          className="relative flex flex-1 flex-col items-center gap-1.5">
          {index > 0 && (
            <span aria-hidden="true" className={`absolute top-5 end-1/2 h-1 w-full ${index <= step ? 'bg-brand-600' : 'bg-slate-200'}`} />
          )}
          <span className={`relative z-[1] grid size-11 place-items-center rounded-full border-4 border-surface ${index <= step ? 'bg-brand-600 text-white' : 'bg-slate-200 text-slate-500'}`}>
            <Icon name={icon} />
          </span>
          <span className={`text-center text-[11px] font-semibold ${index <= step ? 'text-slate-900' : 'text-slate-500'}`}>{label}</span>
        </li>
      ))}
    </ol>
  );
}

export default function Suivi() {
  const { numero } = useParams();
  const navigate = useNavigate();
  const { data, error, isFetching } = useQuery({
    queryKey: ['track', numero],
    queryFn: () => request<Tracking>(`/track/${encodeURIComponent(numero!)}`),
    enabled: Boolean(numero),
    refetchInterval: (query) => (query.state.data
      ? (query.state.data.status === 'en_livraison' ? 20_000 : 60_000) : false),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get('numero')).trim().toUpperCase();
    if (value) navigate(`/suivi/${encodeURIComponent(value)}`);
  }

  return (
    <section className="mx-auto max-w-md space-y-5">
      <h1 className="page-title">{t('Suivre ma livraison')}</h1>
      <form key={numero ?? ''} onSubmit={submit} className="space-y-3">
        <Field label={t('Numéro de suivi')} name="numero" defaultValue={numero} placeholder="LV…"
          autoComplete="off" autoCapitalize="characters" required />
        <button className={`${buttonClass} w-full`}>{t('Rechercher')}</button>
      </form>

      <ErrorMessage>{error?.message}</ErrorMessage>
      {isFetching && !data && <p>{t('Recherche…')}</p>}
      {data && (
        <div className="space-y-4 card">
          <div>
            <p className="font-mono text-sm break-all text-slate-600">{data.trackingNumber}</p>
            <p className="text-2xl font-extrabold tracking-tight">{labels[data.status]}</p>
            <p className="text-sm break-words text-slate-600">
              {data.companyName}{' '}{t('· livraison à')}{' '}{data.deliveryCity}
            </p>
          </div>
          {reached[data.status] !== undefined && <Progress step={reached[data.status]!} />}
          {data.position && (
            <Suspense fallback={<p className="text-sm">{t('Chargement de la carte…')}</p>}>
              <CarteSuivi position={data.position} />
            </Suspense>
          )}
          <ol className="space-y-3">
            {[...data.history].reverse().map((event, index) => (
              <li key={index}
                className={`border-s-2 ps-3 text-sm ${index === 0 ? 'border-brand-600 font-medium' : 'border-slate-300 text-slate-600'}`}>
                <p>{labels[event.status]}</p>
                <p className="text-xs">
                  {new Date(event.changedAt).toLocaleString(locale, { dateStyle: 'long', timeStyle: 'short' })}
                </p>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
