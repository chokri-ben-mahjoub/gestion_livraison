import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { authRequest } from '../api';
import { useAuth } from '../auth';
import DailyChart from '../components/DailyChart';
import Icon, { type IconName } from '../components/Icon';
import StatusBadge from '../components/StatusBadge';
import { buttonClass, ErrorMessage, secondaryButtonClass } from '../components/ui';
import { statusInfo, useMoney, type Status } from '../orders';
import { locale, t } from '../i18n';

interface Dashboard {
  totals: {
    waiting: number; inProgress: number; created: number; delivered: number; returned: number;
    collected: string; fees: string;
  };
  daily: { day: string; created: number; delivered: number }[];
  byStatus: { status: Status; count: number }[];
  drivers: { id: string; fullName: string; delivered: number; inProgress: number; collected: string }[];
  activity: { orderId: string; trackingNumber: string; status: Status; changedAt: string; changedBy: string | null }[];
  quota: { maxDrivers: number | null; maxOrders: number | null; drivers: number; orders: number } | null;
}

const card = 'card';

function Tile({ label, value, hint, to, icon }: {
  label: string; value: string | number; hint?: string; to?: string; icon: IconName;
}) {
  const content = (
    <>
      <span className="mb-3 grid size-10 place-items-center rounded-xl bg-brand-50 text-brand-700"><Icon name={icon} /></span>
      <p className="text-sm font-medium text-slate-500">{label}</p>
      <p className="text-2xl font-extrabold tracking-tight break-words sm:text-3xl">{value}</p>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </>
  );
  return to
    ? <Link to={to} className={`${card} block card-hover`}>{content}</Link>
    : <div className={card}>{content}</div>;
}

function Usage({ label, used, max }: { label: string; used: number; max: number | null }) {
  return (
    <div>
      <div className="flex justify-between gap-2 text-sm">
        <span>{label}</span>
        <span>{used}{max === null ? t(' (illimité)') : t(' sur {max}', { max })}{max !== null && used >= max && t(' · limite atteinte')}</span>
      </div>
      {max !== null && (
        <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-200">
          <div className="h-full bg-brand-600" style={{ width: `${Math.min(100, (used / max) * 100)}%` }} />
        </div>
      )}
    </div>
  );
}

export default function TableauDeBord() {
  const { user, company } = useAuth().session!;
  const money = useMoney();
  const [days, setDays] = useState(7);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { data, error } = useQuery({
    queryKey: ['dashboard', days],
    queryFn: () => authRequest<Dashboard>(`/dashboard?days=${days}&tz=${encodeURIComponent(tz)}`),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });

  const header = (
    <div>
      <h1 className="page-title">{t('Tableau de bord')}</h1>
      <p className="text-slate-600">{user.fullName} · {company?.name}</p>
    </div>
  );
  if (!data) return <section className="space-y-5">{header}<ErrorMessage>{error?.message}</ErrorMessage>{!error && <p>{t('Chargement…')}</p>}</section>;

  const { totals, quota } = data;
  const finished = totals.delivered + totals.returned;
  const dailyMax = Math.max(...data.daily.flatMap((d) => [d.created, d.delivered]));
  const statusMax = Math.max(1, ...data.byStatus.map((s) => s.count));

  return (
    <section className="space-y-5">
      {header}
      <ErrorMessage>{error?.message}</ErrorMessage>

      <h2 className="font-semibold">{t('En ce moment')}</h2>
      <div className="grid grid-cols-2 gap-3">
        <Tile icon="clock" label={t('En attente d’un livreur')} value={totals.waiting} to="/commandes?status=en_attente" />
        <Tile icon="truck" label={t('En cours')} value={totals.inProgress} to="/commandes" />
      </div>

      <div className="flex gap-2" role="group" aria-label={t('Période')}>
        {[7, 30].map((value) => (
          <button key={value} aria-pressed={days === value} onClick={() => setDays(value)}
            className={days === value ? buttonClass : secondaryButtonClass}>
            {t('{n} derniers jours', { n: value })}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile icon="box" label={t('Commandes créées')} value={totals.created} />
        <Tile icon="check" label={t('Livraisons réussies')} value={totals.delivered}
          hint={finished ? t('{n} % des colis livrés ou retournés', { n: Math.round((totals.delivered / finished) * 100) }) : undefined} />
        <Tile icon="cash" label={t('Montant encaissé')} value={money(totals.collected)} hint={t('Sur les commandes livrées')} />
        <Tile icon="route" label={t('Frais de livraison')} value={money(totals.fees)} hint={t('Sur les commandes livrées')} />
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <DailyChart title={t('Commandes créées par jour')} max={dailyMax}
          points={data.daily.map((d) => ({ day: d.day, value: d.created }))} />
        <DailyChart title={t('Livraisons par jour')} max={dailyMax}
          points={data.daily.map((d) => ({ day: d.day, value: d.delivered }))} />
      </div>
      <details className={card}>
        <summary className="cursor-pointer text-sm font-medium">{t('Voir les chiffres par jour')}</summary>
        <table className="mt-3 w-full text-sm">
          <thead><tr className="text-start"><th>{t('Jour')}</th><th className="text-end">{t('Créées')}</th><th className="text-end">{t('Livrées')}</th></tr></thead>
          <tbody>
            {data.daily.map((d) => (
              <tr key={d.day} className="border-t border-slate-100">
                <td>{new Date(`${d.day}T00:00:00`).toLocaleDateString(locale)}</td>
                <td className="text-end">{d.created}</td><td className="text-end">{d.delivered}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>

      <div className="grid gap-3 md:grid-cols-2">
        <div className={card}>
          <h2 className="mb-3 font-semibold">{t('Statut des commandes créées sur la période')}</h2>
          {data.byStatus.length === 0 && <p className="text-sm text-slate-600">{t('Aucune commande.')}</p>}
          <ul className="space-y-2">
            {data.byStatus.map(({ status, count }) => (
              <li key={status} className="text-sm">
                <div className="flex justify-between"><span>{statusInfo[status].label}</span><span className="font-medium">{count}</span></div>
                <div className="h-2 rounded-r" style={{ width: `${(count / statusMax) * 100}%`, backgroundColor: '#6236e8' }} />
              </li>
            ))}
          </ul>
        </div>

        <div className={card}>
          <h2 className="mb-3 font-semibold">{t('Activité récente')}</h2>
          {data.activity.length === 0 && <p className="text-sm text-slate-600">{t('Aucune activité.')}</p>}
          <ul className="space-y-3">
            {data.activity.map((event, index) => (
              <li key={index} className="flex items-start justify-between gap-2 text-sm">
                <div>
                  <Link to={`/commandes/${event.orderId}`} className="font-mono link">{event.trackingNumber}</Link>
                  <p className="text-xs text-slate-500">
                    {new Date(event.changedAt).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })}
                    {event.changedBy && ` · ${event.changedBy}`}
                  </p>
                </div>
                <StatusBadge status={event.status} />
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className={card}>
        <h2 className="mb-3 font-semibold">{t('Livreurs')}</h2>
        {data.drivers.length === 0 ? (
          <p className="text-sm text-slate-600">{t('Aucun livreur.')}{' '}<Link to="/livreurs" className="link">{t('En ajouter un')}</Link></p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-start text-slate-600">
                  <th className="font-medium">{t('Livreur')}</th><th className="text-end font-medium">{t('Livrées')}</th>
                  <th className="text-end font-medium">{t('En cours')}</th><th className="text-end font-medium">{t('Encaissé')}</th>
                </tr>
              </thead>
              <tbody>
                {data.drivers.map((d) => (
                  <tr key={d.id} className="border-t border-slate-100">
                    <td className="py-2 break-words">{d.fullName}</td><td className="text-end">{d.delivered}</td>
                    <td className="text-end">{d.inProgress}</td><td className="text-end whitespace-nowrap">{money(d.collected)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className={`${card} space-y-3`}>
        <h2 className="font-semibold">{t('Abonnement')}{' '}{company?.plan}</h2>
        {company?.status === 'essai' && company.endsAt && (
          <p className="text-sm text-slate-600">{t('Essai jusqu’au')}{' '}{new Date(company.endsAt).toLocaleDateString(locale)}</p>
        )}
        {quota ? (
          <>
            <Usage label={t('Livreurs actifs')} used={quota.drivers} max={quota.maxDrivers} />
            <Usage label={t('Commandes ce mois-ci')} used={quota.orders} max={quota.maxOrders} />
          </>
        ) : <p className="text-sm">{t('Aucun abonnement en cours.')}</p>}
      </div>
    </section>
  );
}
