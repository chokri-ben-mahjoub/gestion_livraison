import { useQueries } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { authRequest } from '../api';
import { useAuth } from '../auth';
import Icon from '../components/Icon';
import { buttonClass, ErrorMessage } from '../components/ui';
import type { OrderDetail } from '../orders';
import { Etiquette } from './Impression';
import { t } from '../i18n';

export const MAX_LABELS = 100;

export default function Etiquettes() {
  const [params] = useSearchParams();
  const ids = [...new Set((params.get('ids') ?? '').split(',').filter((id) => /^[0-9a-f-]{36}$/.test(id)))]
    .slice(0, MAX_LABELS);
  const company = useAuth().session!.company?.name ?? '';
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: ['order', id],
      queryFn: () => authRequest<OrderDetail>(`/orders/${id}`),
    })),
  });

  const orders = results.flatMap((r) => (r.data ? [r.data] : []));
  const loading = results.some((r) => r.isPending);
  const error = results.find((r) => r.error)?.error;

  return (
    <div className="space-y-4">
      <style>{'@page { size: 100mm 150mm; margin: 0 }'}</style>
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Link to="/commandes" className="link text-sm">{t('← Retour aux commandes')}</Link>
        <p className="text-sm text-slate-600" role="status">
          {ids.length === 0 ? t('Aucune commande sélectionnée.')
            : loading ? t('Préparation : {n} sur {total}…', { n: orders.length, total: ids.length })
              : t('Étiquettes : {n}', { n: orders.length })}
        </p>
        {/* Bloqué tant qu'il en manque : on n'imprime pas un lot incomplet sans le savoir. */}
        <button className={`${buttonClass} ms-auto`} disabled={ids.length === 0 || orders.length !== ids.length}
          onClick={() => window.print()}>
          <Icon name="printer" />{' '}{t('Imprimer')}</button>
      </div>
      <div className="print:hidden"><ErrorMessage>{error?.message}</ErrorMessage></div>
      <div className="flex flex-wrap justify-center gap-6 print:block">
        {orders.map((order) => (
          <div key={order.id}
            className="shadow-xl ring-1 ring-slate-200 not-last:print:break-after-page print:shadow-none print:ring-0">
            <Etiquette order={order} company={company} />
          </div>
        ))}
      </div>
    </div>
  );
}
