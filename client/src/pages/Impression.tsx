import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router';
import { authRequest } from '../api';
import { useAuth } from '../auth';
import Icon from '../components/Icon';
import QrCode, { trackingUrl } from '../components/QrCode';
import { buttonClass, ErrorMessage, secondaryButtonClass } from '../components/ui';
import { useMoney, type OrderDetail } from '../orders';
import { locale, t } from '../i18n';

const date = (value: string) => new Date(value).toLocaleDateString(locale, { dateStyle: 'long' });
const heading = 'text-[10px] font-bold tracking-[0.18em] text-slate-500 uppercase';

function Bon({ order, company }: { order: OrderDetail; company: string }) {
  const money = useMoney();
  return (
    <article className="papier flex min-h-[296mm] w-[210mm] flex-col bg-white p-[14mm] text-slate-900">
      <header className="flex items-start justify-between gap-6 border-b-4 border-brand-600 pb-6">
        <div>
          <p className="text-2xl font-extrabold tracking-tight break-words">{company}</p>
          <p className="mt-1 text-4xl font-extrabold tracking-tight text-brand-700">{t('Bon de livraison')}</p>
          <p className="mt-4 font-mono text-lg font-bold">{order.trackingNumber}</p>
          <p className="text-sm text-slate-600">{t('Créé le')}{' '}{date(order.createdAt)}
            {order.scheduledDate && t(' · prévu le {date}', { date: date(`${order.scheduledDate}T00:00:00`) })}</p>
        </div>
        <figure className="shrink-0 text-center">
          <QrCode value={trackingUrl(order.trackingNumber)} className="size-[36mm]" />
          <figcaption className="mt-1 text-xs text-slate-600">{t('Scannez pour suivre')}</figcaption>
        </figure>
      </header>

      <div className="mt-8 grid grid-cols-2 gap-6">
        <section className="rounded-2xl border border-slate-300 p-5">
          <h2 className={heading}>{t('Retrait')}</h2>
          <p className="mt-2 break-words">{order.pickupAddress}</p>
        </section>
        <section className="rounded-2xl border-2 border-slate-900 p-5">
          <h2 className={heading}>{t('Destinataire')}</h2>
          <p className="mt-2 text-lg font-bold break-words">{order.recipientName}</p>
          <p className="break-words">{order.deliveryAddress}</p>
          <p className="font-bold break-words">{order.deliveryCity}</p>
          <p className="mt-2">{t('Tél.')}{' '}{order.recipientPhone}</p>
        </section>
      </div>

      <table className="mt-8 w-full text-start">
        <thead><tr className="border-b-2 border-slate-900"><th className={`${heading} pb-2`}>{t('Désignation')}</th>
          <th className={`${heading} pb-2 text-end`}>{t('Montant')}</th></tr></thead>
        <tbody>
          <tr className="border-b border-slate-200"><td className="py-3 break-words">{order.packageDetails || t('Colis')}</td>
            <td className="py-3 text-end">—</td></tr>
          <tr className="border-b border-slate-200"><td className="py-3">{t('Frais de livraison')}</td>
            <td className="py-3 text-end">{money(order.deliveryFee)}</td></tr>
        </tbody>
      </table>
      <p className="mt-4 ms-auto flex w-fit items-baseline gap-6 rounded-2xl bg-slate-900 px-6 py-4 text-white">
        <span className="text-sm font-semibold">{t('À encaisser')}</span>
        <span className="text-3xl font-extrabold">{money(order.amountToCollect)}</span>
      </p>

      <div className="mt-auto grid grid-cols-2 gap-6 pt-10">
        {[t('Signature du livreur'), t('Signature du destinataire')].map((label) => (
          <div key={label} className="h-[34mm] rounded-2xl border border-dashed border-slate-400 p-4">
            <p className={heading}>{label}</p>
          </div>
        ))}
      </div>
      <footer className="mt-6 text-center text-xs text-slate-500">{t('Suivi en ligne :')}{' '}{trackingUrl(order.trackingNumber)}
      </footer>
    </article>
  );
}

export function Etiquette({ order, company }: { order: OrderDetail; company: string }) {
  const money = useMoney();
  return (
    <article className="papier flex h-[149mm] w-[100mm] flex-col overflow-hidden bg-white p-[5mm] text-black">
      <header className="flex items-center justify-between gap-2 border-b-2 border-black pb-2">
        <span className="truncate text-lg font-extrabold">{company}</span>
        {order.scheduledDate && <span className="shrink-0 text-sm font-bold">{date(`${order.scheduledDate}T00:00:00`)}</span>}
      </header>
      <div className="flex items-center gap-3 border-b-2 border-black py-3">
        <QrCode value={trackingUrl(order.trackingNumber)} className="size-[40mm] shrink-0" />
        <div className="min-w-0">
          <p className="text-[10px] font-bold tracking-widest uppercase">{t('N° de suivi')}</p>
          <p className="font-mono text-base font-extrabold break-all">{order.trackingNumber}</p>
          <p className="mt-2 text-[10px]">{t('Scannez pour suivre le colis')}</p>
        </div>
      </div>
      <div className="min-h-0 flex-1 py-3">
        <p className="text-[10px] font-bold tracking-widest uppercase">{t('Destinataire')}</p>
        <p className="line-clamp-2 text-xl font-extrabold break-words">{order.recipientName}</p>
        <p className="line-clamp-3 break-words">{order.deliveryAddress}</p>
        <p className="line-clamp-2 text-3xl font-extrabold break-words uppercase">{order.deliveryCity}</p>
        <p className="text-base font-bold">{order.recipientPhone}</p>
      </div>
      {Number(order.amountToCollect) > 0 && (
        <p className="flex items-center justify-between bg-black px-3 py-2 text-white">
          <span className="text-sm font-bold">{t('À ENCAISSER')}</span>
          <span className="text-2xl font-extrabold">{money(order.amountToCollect)}</span>
        </p>
      )}
      <p className="mt-2 line-clamp-2 text-[10px] break-words">{t('Retrait :')}{' '}{order.pickupAddress}</p>
    </article>
  );
}

export default function Impression() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const label = params.get('format') === 'etiquette';
  const company = useAuth().session!.company?.name ?? '';
  const { data: order, error } = useQuery({
    queryKey: ['order', id],
    queryFn: () => authRequest<OrderDetail>(`/orders/${id}`),
  });

  if (error) return <ErrorMessage>{error.message}</ErrorMessage>;
  if (!order) return <p>{t('Chargement…')}</p>;

  return (
    <div className="space-y-4">
      <style>{`@page { size: ${label ? '100mm 150mm' : 'A4'}; margin: 0 }`}</style>
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Link to={`/commandes/${order.id}`} className="link text-sm">{t('← Retour à la commande')}</Link>
        <div className="ms-auto flex flex-wrap gap-2">
          <button className={secondaryButtonClass} onClick={() => setParams(label ? {} : { format: 'etiquette' }, { replace: true })}>
            {label ? t('Voir le bon A4') : t('Voir l’étiquette 10 × 15')}
          </button>
          <button className={buttonClass} onClick={() => window.print()}>
            <Icon name="printer" />{' '}{t('Imprimer')}</button>
        </div>
      </div>
      <div className="overflow-x-auto print:overflow-visible">
        <div className="mx-auto w-fit shadow-2xl ring-1 ring-slate-200 print:m-0 print:shadow-none print:ring-0">
          {label ? <Etiquette order={order} company={company} /> : <Bon order={order} company={company} />}
        </div>
      </div>
    </div>
  );
}
