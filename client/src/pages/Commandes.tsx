import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, lazy, Suspense } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { authRequest } from '../api';
import Icon from '../components/Icon';
import OrderForm from '../components/OrderForm';
import StatusBadge from '../components/StatusBadge';
import { buttonClass, ErrorMessage, Field, secondaryButtonClass, Select } from '../components/ui';
import { statusInfo, useDrivers, useMoney, type OrderList } from '../orders';
import { MAX_LABELS } from './Etiquettes';
import { t } from '../i18n';

const ImportCommandes = lazy(() => import('../components/ImportCommandes'));

/** Les dates saisies sont locales ; l'API attend des instants. La date de fin est incluse. */
function instant(day: string, offset = 0): string {
  const date = new Date(`${day}T00:00:00`);
  date.setDate(date.getDate() + offset);
  return date.toISOString();
}

export default function Commandes() {
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  // La bibliothèque Excel n'est téléchargée qu'à l'ouverture de l'import.
  const [showFilters, setShowFilters] = useState(false);
  const activeFilters = [...params.keys()].filter((key) => key !== 'page').length;
  const navigate = useNavigate();
  // Conservée d’une page à l’autre et d’un filtre à l’autre.
  const [selected, setSelected] = useState<string[]>([]);
  const drivers = useDrivers();
  const money = useMoney();

  const query = new URLSearchParams(params);
  const from = query.get('from');
  const to = query.get('to');
  if (from) query.set('from', instant(from));
  if (to) query.set('to', instant(to, 1));

  const { data, error } = useQuery({
    queryKey: ['orders', query.toString()],
    queryFn: () => authRequest<OrderList>(`/orders?${query}`),
    placeholderData: keepPreviousData,
  });

  function setFilter(name: string, value: string) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set(name, value);
      else next.delete(name);
      if (name !== 'page') next.delete('page');
      return next;
    }, { replace: true });
  }
  const filter = (name: string) => ({
    value: params.get(name) ?? '',
    onChange: (e: { target: { value: string } }) => setFilter(name, e.target.value),
  });

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const page = data?.page ?? 1;

  const pageIds = data?.orders.map((o) => o.id) ?? [];
  const pageSelected = pageIds.length > 0 && pageIds.every((id) => selected.includes(id));
  const select = (ids: string[], checked: boolean) => setSelected((previous) => {
    const others = previous.filter((id) => !ids.includes(id));
    return checked ? [...others, ...ids].slice(0, MAX_LABELS) : others;
  });

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">{t('Commandes')}</h1>
          {data && <p className="text-sm text-slate-600">{t('Résultats : {n}', { n: data.total })}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/commandes/affectation" className={secondaryButtonClass}>
            <Icon name="truck" className="size-4" />{' '}{t('Affecter par glisser-déposer')}</Link>
          <button className={secondaryButtonClass} onClick={() => setImporting(true)}>{t('Importer Excel')}</button>
          <button className={buttonClass} onClick={() => setCreating(true)}>{t('Nouvelle commande')}</button>
        </div>
      </div>

      {importing && (
        <Suspense fallback={<p>{t('Chargement…')}</p>}>
          <ImportCommandes onClose={() => setImporting(false)} />
        </Suspense>
      )}
      {creating && (
        <OrderForm onClose={(saved) => {
          setCreating(false);
          if (saved) navigate(`/commandes/${saved.id}`);
        }} />
      )}

      <button className={`${secondaryButtonClass} w-full sm:hidden`} aria-expanded={showFilters}
        aria-controls="filtres" onClick={() => setShowFilters(!showFilters)}>
        {showFilters ? t('Masquer les filtres') : `${t('Filtrer')}${activeFilters ? ` (${activeFilters})` : ''}`}
      </button>
      <div id="filtres"
        className={`${showFilters ? 'grid' : 'hidden'} gap-3 card sm:grid sm:grid-cols-3`}>
        <Field label={t('Recherche')} placeholder={t('N° de suivi, nom, téléphone')} type="search" {...filter('q')} />
        <Select label={t('Statut')} {...filter('status')}>
          <option value="">{t('Tous')}</option>
          {Object.entries(statusInfo).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
        </Select>
        <Select label={t('Livreur')} {...filter('driverId')}>
          <option value="">{t('Tous')}</option>
          {drivers.data?.drivers.map((d) => <option key={d.id} value={d.id}>{d.fullName}</option>)}
        </Select>
        <Field label={t('Ville')} {...filter('city')} />
        <Field label={t('Créées à partir du')} type="date" {...filter('from')} />
        <Field label={t('Jusqu’au')} type="date" {...filter('to')} />
        {activeFilters > 0 && (
          <button className={`${secondaryButtonClass} justify-self-start`} onClick={() => setParams({}, { replace: true })}>{t('Effacer les filtres')}</button>
        )}
      </div>

      <ErrorMessage>{error?.message}</ErrorMessage>
      {!data ? (!error && <p>{t('Chargement…')}</p>) : data.orders.length === 0 ? (
        <p className="text-slate-600">{t('Aucune commande.')}</p>
      ) : (
        <>
        <div className="flex min-h-11 flex-wrap items-center gap-3">
          <label className="flex cursor-pointer items-center gap-2 py-2 ps-1 text-sm font-semibold">
            <input type="checkbox" className="size-5 accent-brand-600" checked={pageSelected}
              onChange={(e) => select(pageIds, e.target.checked)} />{t('Toute la page')}</label>
          {selected.length > 0 && (
            <>
              <span className="text-sm text-slate-600" role="status">
                {t('Sélection : {n}', { n: selected.length })}
                {selected.length >= MAX_LABELS && t(' (maximum {n})', { n: MAX_LABELS })}
              </span>
              <button className={secondaryButtonClass} onClick={() => setSelected([])}>{t('Effacer')}</button>
              <Link to={`/commandes/etiquettes?ids=${selected.join(',')}`} className={`${buttonClass} ms-auto`}>
                <Icon name="printer" />{' '}{t('Étiquettes (')}{selected.length})
              </Link>
            </>
          )}
        </div>
        <ul className="space-y-3">
          {data.orders.map((order) => (
            <li key={order.id} className="flex items-center gap-3">
              <label className="cursor-pointer self-stretch content-center px-1">
                <input type="checkbox" className="size-5 accent-brand-600" checked={selected.includes(order.id)}
                  aria-label={t('Sélectionner la commande {numero}', { numero: order.trackingNumber })}
                  onChange={(e) => select([order.id], e.target.checked)} />
              </label>
              <Link to={`/commandes/${order.id}`}
                className="block min-w-0 flex-1 card card-hover">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-mono text-sm font-semibold">{order.trackingNumber}</span>
                  <StatusBadge status={order.status} />
                </div>
                <div className="mt-2 grid gap-1 text-sm sm:grid-cols-3">
                  <span className="break-words">{order.recipientName} · {order.deliveryCity}</span>
                  <span className="text-slate-600">{order.driverName ?? t('Sans livreur')}</span>
                  <span className="text-slate-600 sm:text-end">{t('À encaisser :')}{' '}{money(order.amountToCollect)}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
        </>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-center gap-3 text-sm">
          <button className={secondaryButtonClass} disabled={page <= 1}
            onClick={() => setFilter('page', String(page - 1))}>{t('Précédent')}</button>
          <span>{t('Page')}{' '}{page}{' '}{t('sur')}{' '}{pages}</span>
          <button className={secondaryButtonClass} disabled={page >= pages}
            onClick={() => setFilter('page', String(page + 1))}>{t('Suivant')}</button>
        </div>
      )}
    </section>
  );
}
