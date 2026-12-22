import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { authRequest } from '../api';
import ConfirmButton from '../components/ConfirmButton';
import InstallerApp from '../components/InstallerApp';
import Notifications from '../components/Notifications';
import PartagePosition from '../components/PartagePosition';
import PhotoLivraison from '../components/PhotoLivraison';
import StatusBadge from '../components/StatusBadge';
import WhatsAppButton from '../components/WhatsAppButton';
import { buttonClass, ErrorMessage, Field, secondaryButtonClass } from '../components/ui';
import { useMoney, type Order, type Status } from '../orders';
import { locale, t } from '../i18n';

type Course = Pick<Order, 'id' | 'trackingNumber' | 'status' | 'recipientName' | 'recipientPhone'
  | 'pickupAddress' | 'deliveryAddress' | 'deliveryCity' | 'packageDetails' | 'amountToCollect' | 'scheduledDate'> & { hasPhoto: boolean };

const next: Partial<Record<Status, { status: Status; label: string }>> = {
  assignee: { status: 'recuperee', label: t('J’ai récupéré le colis') },
  recuperee: { status: 'en_livraison', label: t('Je pars en livraison') },
  en_livraison: { status: 'livree', label: t('Colis livré') },
  echec: { status: 'en_livraison', label: t('Nouvelle tentative') },
};

function Carte({ course }: { course: Course }) {
  const queryClient = useQueryClient();
  const money = useMoney();
  const [failing, setFailing] = useState(false);
  const [reason, setReason] = useState('');
  const change = useMutation({
    mutationFn: (body: { status: Status; note?: string }) =>
      authRequest(`/courses/${course.id}/status`, body),
    onSuccess: () => setFailing(false),
    // Après une erreur aussi : la course a pu être réaffectée ou modifiée.
    onSettled: () => Promise.all(['courses', 'cash'].map((key) => queryClient.invalidateQueries({ queryKey: [key] }))),
  });

  const action = next[course.status];
  const address = `${course.deliveryAddress}, ${course.deliveryCity}`;

  return (
    <li className="space-y-3 card">
      <div className="flex items-start justify-between gap-2">
        <span className="font-mono text-sm font-semibold">{course.trackingNumber}</span>
        <StatusBadge status={course.status} />
      </div>
      <div>
        <p className="font-semibold break-words">{course.recipientName}</p>
        <p className="break-words">{address}</p>
        <p className="text-sm break-words text-slate-600">{t('Retrait :')}{' '}{course.pickupAddress}</p>
        {course.packageDetails && <p className="text-sm break-words text-slate-600">{t('Colis :')}{' '}{course.packageDetails}</p>}
        {course.scheduledDate && (
          <p className="text-sm text-slate-600">{t('Prévue le')}{' '}{new Date(`${course.scheduledDate}T00:00:00`).toLocaleDateString(locale)}
          </p>
        )}
      </div>
      <p className="text-lg font-bold">{t('À encaisser :')}{' '}{money(course.amountToCollect)}</p>
      <div className="grid grid-cols-2 gap-3">
        <a className={`${secondaryButtonClass} text-center`} href={`tel:${course.recipientPhone}`}>{t('Appeler')}</a>
        <a className={`${secondaryButtonClass} text-center`} target="_blank" rel="noreferrer"
          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}>{t('Itinéraire')}</a>
      </div>

      {course.status !== 'livree' && course.status !== 'annulee' && course.status !== 'retournee' && (
        <WhatsAppButton phone={course.recipientPhone} recipientName={course.recipientName}
          trackingNumber={course.trackingNumber} className="w-full" />
      )}

      {(course.status === 'en_livraison' || course.status === 'livree') && (
        <PhotoLivraison orderId={course.id} hasPhoto={course.hasPhoto} delivered={course.status === 'livree'} />
      )}

      <ErrorMessage>{change.error?.message}</ErrorMessage>
      {failing ? (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); change.mutate({ status: 'echec', note: reason }); }}>
          <Field label={t('Raison de l’échec')} value={reason} onChange={(e) => setReason(e.target.value)}
            maxLength={500} required autoFocus />
          <div className="grid grid-cols-2 gap-3">
            <button className={buttonClass} disabled={change.isPending}>{t('Confirmer')}</button>
            <button type="button" className={secondaryButtonClass} onClick={() => setFailing(false)}>{t('Annuler')}</button>
          </div>
        </form>
      ) : (
        <div className="space-y-2">
          {action && (
            <ConfirmButton key={action.status} className={`${buttonClass} w-full`} disabled={change.isPending}
              question={action.status === 'livree' ? t('Confirmer la livraison ?') : undefined}
              onConfirm={() => change.mutate({ status: action.status })}>
              {action.label}
            </ConfirmButton>
          )}
          {course.status === 'en_livraison' && (
            <button className={`${secondaryButtonClass} w-full text-red-700`} onClick={() => setFailing(true)}>{t('Signaler un échec')}</button>
          )}
        </div>
      )}
    </li>
  );
}

export default function MesCourses() {
  const [done, setDone] = useState(false);
  const money = useMoney();
  const cash = useQuery({
    queryKey: ['cash', 'mine'],
    queryFn: () => authRequest<{ total: string; count: number }>('/courses/cash'),
    refetchInterval: 30_000,
  });
  // Indépendant de l'onglet affiché : le partage continue pendant qu'on consulte les courses terminées.
  const current = useQuery({
    queryKey: ['courses', false],
    queryFn: () => authRequest<Course[]>('/courses?done=false'),
    refetchInterval: 30_000,
  });
  const { data, error } = useQuery({
    queryKey: ['courses', done],
    queryFn: () => authRequest<Course[]>(`/courses?done=${done}`),
    refetchInterval: 30_000,
  });

  return (
    <section className="mx-auto max-w-xl space-y-4">
      <h1 className="page-title">{t('Mes courses')}</h1>
      {cash.data && cash.data.count > 0 && (
        <p className="card flex items-center justify-between gap-3">
          <span className="font-semibold text-slate-600">{t('Espèces à remettre (')}{cash.data.count}{' '}{t('colis)')}</span>
          <span className="text-2xl font-extrabold whitespace-nowrap">{money(cash.data.total)}</span>
        </p>
      )}
      <InstallerApp />
      <Notifications />
      <PartagePosition delivering={current.data?.some((c) => c.status === 'en_livraison') ?? false} />
      <div className="grid grid-cols-2 gap-2">
        {[false, true].map((value) => (
          <button key={String(value)} aria-pressed={done === value} onClick={() => setDone(value)}
            className={done === value ? buttonClass : secondaryButtonClass}>
            {value ? t('Terminées') : t('En cours')}
          </button>
        ))}
      </div>
      <ErrorMessage>{error?.message}</ErrorMessage>
      {!data ? (!error && <p>{t('Chargement…')}</p>) : data.length === 0 ? (
        <p className="text-slate-600">{done ? t('Aucune course terminée.') : t('Aucune course pour le moment.')}</p>
      ) : (
        <ul className="space-y-4">
          {data.map((course) => <Carte key={course.id} course={course} />)}
        </ul>
      )}
    </section>
  );
}
