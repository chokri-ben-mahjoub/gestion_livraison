import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import writeExcelFile from 'write-excel-file/browser';
import { authRequest } from '../api';
import { useAuth } from '../auth';
import { buttonClass, ErrorMessage, Field } from '../components/ui';
import { statusInfo, useMoney, type Status } from '../orders';
import { locale, t } from '../i18n';

interface Report {
  totals: { created: number; delivered: number; collected: string; fees: string };
  drivers: { id: string; fullName: string; delivered: number; failures: number; collected: string; fees: string }[];
  orders: {
    trackingNumber: string; createdAt: string; status: Status; recipientName: string; recipientPhone: string;
    deliveryAddress: string; deliveryCity: string; driverName: string | null; amountToCollect: string;
    deliveryFee: string; deliveredAt: string | null; remitted: boolean;
  }[];
  truncated: boolean;
}

/** Date du jour au format des champs « date », dans le fuseau de l'utilisateur. */
const day = (date: Date) => date.toLocaleDateString('sv-SE');
const startOf = (value: string, offset = 0) => {
  const date = new Date(`${value}T00:00:00`);
  date.setDate(date.getDate() + offset);
  return date.toISOString();
};

const header = (titles: string[]) => titles.map((value) => ({ value, fontWeight: 'bold' as const }));
// Excel n'a pas de fuseau : on écrit la date telle que l'utilisateur la voit.
const dateTime = (value: string | null) => value && new Date(value).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });
const amount = (value: string) => ({ value: Number(value), type: Number, format: '#,##0.00' });

function exportExcel(report: Report, currency: string, name: string) {
  const orders = [
    header([t('Numéro'), t('Créée le'), t('Statut'), t('Destinataire'), t('Téléphone'), t('Adresse'), t('Ville'), t('Livreur'),
      t('À encaisser ({devise})', { devise: currency }), t('Frais ({devise})', { devise: currency }), t('Livrée le'), t('Espèces remises')]),
    ...report.orders.map((o) => [
      o.trackingNumber, dateTime(o.createdAt), statusInfo[o.status].label, o.recipientName, o.recipientPhone,
      o.deliveryAddress, o.deliveryCity, o.driverName, amount(o.amountToCollect), amount(o.deliveryFee),
      dateTime(o.deliveredAt), o.remitted ? t('Oui') : t('Non'),
    ]),
  ];
  const drivers = [
    header([t('Livreur'), t('Colis livrés'), t('Échecs'), t('Encaissé ({devise})', { devise: currency }), t('Frais ({devise})', { devise: currency })]),
    ...report.drivers.map((d) => [d.fullName, d.delivered, d.failures, amount(d.collected), amount(d.fees)]),
  ];
  const widths = (count: number) => Array.from({ length: count }, () => ({ width: 20 }));
  return writeExcelFile([
    { sheet: t('Commandes'), data: orders, columns: widths(12) },
    { sheet: t('Livreurs'), data: drivers, columns: widths(5) },
  ]).toFile(name);
}

export default function Rapports() {
  const money = useMoney();
  const currency = useAuth().session!.company!.currency;
  const [from, setFrom] = useState(() => day(new Date(new Date().setDate(1))));
  const [to, setTo] = useState(() => day(new Date()));
  const valid = Boolean(from && to && from <= to);
  const { data, error, isFetching } = useQuery({
    queryKey: ['reports', from, to],
    // La date de fin est incluse : on s'arrête au début du jour suivant.
    queryFn: () => authRequest<Report>(`/reports?${new URLSearchParams({ from: startOf(from), to: startOf(to, 1) })}`),
    enabled: valid,
  });
  const download = useMutation({ mutationFn: () => exportExcel(data!, currency, `rapport-${from}-${to}.xlsx`) });

  return (
    <section className="space-y-5">
      <h1 className="page-title">{t('Rapports')}</h1>
      <div className="card grid items-end gap-3 sm:grid-cols-3">
        <Field label={t('Du')} type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        <Field label={t('Au')} type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        <button className={buttonClass} disabled={!data || download.isPending} onClick={() => download.mutate()}>{t('Exporter vers Excel')}</button>
      </div>
      <ErrorMessage>{!valid ? t('Choisissez une date de début antérieure à la date de fin.') : error?.message ?? download.error?.message}</ErrorMessage>
      {isFetching && !data && <p>{t('Chargement…')}</p>}
      {valid && data && (
        <>
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              [t('Commandes créées'), String(data.totals.created)],
              [t('Colis livrés'), String(data.totals.delivered)],
              [t('Montant encaissé'), money(data.totals.collected)],
              [t('Frais de livraison'), money(data.totals.fees)],
            ].map(([label, value]) => (
              <div key={label} className="card">
                <dt className="text-sm text-slate-600">{label}</dt>
                <dd className="text-2xl font-extrabold tracking-tight">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="card overflow-x-auto">
            <h2 className="mb-3 font-bold">{t('Par livreur')}</h2>
            {data.drivers.length === 0 ? <p className="text-sm text-slate-600">{t('Aucune livraison sur cette période.')}</p> : (
              <table className="w-full text-start text-sm">
                <thead className="text-slate-500">
                  <tr>{[t('Livreur'), t('Livrés'), t('Échecs'), t('Encaissé'), t('Frais')].map((t) => <th key={t} className="py-2 pe-3">{t}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.drivers.map((d) => (
                    <tr key={d.id}>
                      <td className="py-2 pe-3 font-semibold">{d.fullName}</td>
                      <td className="pe-3">{d.delivered}</td>
                      <td className="pe-3">{d.failures}</td>
                      <td className="pe-3 whitespace-nowrap">{money(d.collected)}</td>
                      <td className="whitespace-nowrap">{money(d.fees)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <p className="text-sm text-slate-600">{t('Livraisons et montants sont comptés à la date de livraison. L’export liste les commandes créées sur la période (')}{data.orders.length}{data.truncated && t(', limitées aux 5000 premières')}).
          </p>
        </>
      )}
    </section>
  );
}
