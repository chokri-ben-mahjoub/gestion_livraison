import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { authRequest } from '../api';
import ConfirmButton from '../components/ConfirmButton';
import { Avatar, buttonClass, ErrorMessage } from '../components/ui';
import { useMoney } from '../orders';
import { locale, t } from '../i18n';

interface Due {
  id: string;
  fullName: string;
  total: string;
  orders: { id: string; trackingNumber: string; recipientName: string; amount: string; deliveredAt: string }[];
}
interface Remittance {
  id: string;
  driverName: string;
  amount: string;
  orderCount: number;
  receivedBy: string | null;
  createdAt: string;
}

const dateTime = (value: string) => new Date(value).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });
const count = (n: number) => t('{n} colis', { n });

function Carte({ due }: { due: Due }) {
  const queryClient = useQueryClient();
  const money = useMoney();
  const settle = useMutation({
    mutationFn: () => authRequest('/cash/remittances', { driverId: due.id, orderIds: due.orders.map((o) => o.id) }),
    // Après une erreur aussi : la caisse a pu changer entre-temps.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['cash'] }),
  });

  return (
    <li className="card space-y-4">
      <div className="flex items-center gap-3">
        <Avatar name={due.fullName} />
        <div className="min-w-0 flex-1">
          <h2 className="font-bold break-words">{due.fullName}</h2>
          <p className="text-sm text-slate-500">{count(due.orders.length)}</p>
        </div>
        <p className="text-2xl font-extrabold tracking-tight whitespace-nowrap">{money(due.total)}</p>
      </div>
      <details>
        <summary className="cursor-pointer text-sm font-semibold text-brand-700">{t('Voir le détail')}</summary>
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {due.orders.map((o) => (
            <li key={o.id} className="flex items-start justify-between gap-3 py-2">
              <div className="min-w-0">
                <Link to={`/commandes/${o.id}`} className="link font-mono">{o.trackingNumber}</Link>
                <p className="break-words text-slate-500">{o.recipientName} · {dateTime(o.deliveredAt)}</p>
              </div>
              <span className="font-semibold whitespace-nowrap">{money(o.amount)}</span>
            </li>
          ))}
        </ul>
      </details>
      <ErrorMessage>{settle.error?.message}</ErrorMessage>
      {/* La clé referme la question si le montant change pendant qu'elle est affichée. */}
      <ConfirmButton key={due.total} className={buttonClass} disabled={settle.isPending}
        question={t('Avez-vous reçu {montant} de {nom} ?', { montant: money(due.total), nom: due.fullName })}
        onConfirm={() => settle.mutate()}>{t('Valider la remise')}</ConfirmButton>
    </li>
  );
}

export default function Caisse() {
  const money = useMoney();
  const { data, error } = useQuery({
    queryKey: ['cash'],
    queryFn: () => authRequest<{ drivers: Due[]; history: Remittance[] }>('/cash'),
    refetchInterval: 60_000,
  });
  const total = data?.drivers.reduce((sum, d) => sum + Number(d.total), 0) ?? 0;

  return (
    <section className="space-y-5">
      <div>
        <h1 className="page-title">{t('Caisse')}</h1>
        {data && <p className="text-slate-600">{t('À recevoir des livreurs :')}{' '}<strong>{money(String(total))}</strong></p>}
      </div>
      <ErrorMessage>{error?.message}</ErrorMessage>
      {!data ? (!error && <p>{t('Chargement…')}</p>) : (
        <>
          {data.drivers.length === 0 ? (
            <p className="card text-slate-600">{t('Rien à encaisser pour le moment.')}</p>
          ) : (
            <ul className="grid items-start gap-4 lg:grid-cols-2">
              {data.drivers.map((due) => <Carte key={due.id} due={due} />)}
            </ul>
          )}

          <div className="card">
            <h2 className="mb-3 font-bold">{t('Dernières remises')}</h2>
            {data.history.length === 0 ? <p className="text-sm text-slate-600">{t('Aucune remise enregistrée.')}</p> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {data.history.map((r) => (
                  <li key={r.id} className="flex items-start justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="font-semibold break-words">{r.driverName}</p>
                      <p className="break-words text-slate-500">
                        {dateTime(r.createdAt)} · {count(r.orderCount)}{r.receivedBy && t(' · reçu par {nom}', { nom: r.receivedBy })}
                      </p>
                    </div>
                    <span className="font-bold whitespace-nowrap">{money(r.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
