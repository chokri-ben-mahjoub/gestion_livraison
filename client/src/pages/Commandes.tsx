import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { authRequest } from '../api';
import OrderForm from '../components/OrderForm';
import StatusBadge from '../components/StatusBadge';
import { buttonClass, ErrorMessage, Field, secondaryButtonClass, Select } from '../components/ui';
import { statusInfo, useDrivers, useMoney, type OrderList } from '../orders';

/** Les dates saisies sont locales ; l'API attend des instants. La date de fin est incluse. */
function instant(day: string, offset = 0): string {
  const date = new Date(`${day}T00:00:00`);
  date.setDate(date.getDate() + offset);
  return date.toISOString();
}

export default function Commandes() {
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const activeFilters = [...params.keys()].filter((key) => key !== 'page').length;
  const navigate = useNavigate();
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

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Commandes</h1>
          {data && <p className="text-sm text-slate-600">{data.total} résultat{data.total > 1 ? 's' : ''}</p>}
        </div>
        <button className={buttonClass} onClick={() => setCreating(true)}>Nouvelle commande</button>
      </div>

      {creating && (
        <OrderForm onClose={(saved) => {
          setCreating(false);
          if (saved) navigate(`/commandes/${saved.id}`);
        }} />
      )}

      <button className={`${secondaryButtonClass} w-full sm:hidden`} aria-expanded={showFilters}
        aria-controls="filtres" onClick={() => setShowFilters(!showFilters)}>
        {showFilters ? 'Masquer les filtres' : `Filtrer${activeFilters ? ` (${activeFilters})` : ''}`}
      </button>
      <div id="filtres"
        className={`${showFilters ? 'grid' : 'hidden'} gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid sm:grid-cols-3`}>
        <Field label="Recherche" placeholder="N° de suivi, nom, téléphone" type="search" {...filter('q')} />
        <Select label="Statut" {...filter('status')}>
          <option value="">Tous</option>
          {Object.entries(statusInfo).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
        </Select>
        <Select label="Livreur" {...filter('driverId')}>
          <option value="">Tous</option>
          {drivers.data?.drivers.map((d) => <option key={d.id} value={d.id}>{d.fullName}</option>)}
        </Select>
        <Field label="Ville" {...filter('city')} />
        <Field label="Créées à partir du" type="date" {...filter('from')} />
        <Field label="Jusqu’au" type="date" {...filter('to')} />
        {activeFilters > 0 && (
          <button className={`${secondaryButtonClass} justify-self-start`} onClick={() => setParams({}, { replace: true })}>
            Effacer les filtres
          </button>
        )}
      </div>

      <ErrorMessage>{error?.message}</ErrorMessage>
      {!data ? (!error && <p>Chargement…</p>) : data.orders.length === 0 ? (
        <p className="text-slate-600">Aucune commande.</p>
      ) : (
        <ul className="space-y-3">
          {data.orders.map((order) => (
            <li key={order.id}>
              <Link to={`/commandes/${order.id}`}
                className="block rounded-xl border border-slate-200 bg-white p-4 hover:border-indigo-400">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-mono text-sm font-semibold">{order.trackingNumber}</span>
                  <StatusBadge status={order.status} />
                </div>
                <div className="mt-2 grid gap-1 text-sm sm:grid-cols-3">
                  <span className="break-words">{order.recipientName} · {order.deliveryCity}</span>
                  <span className="text-slate-600">{order.driverName ?? 'Sans livreur'}</span>
                  <span className="text-slate-600 sm:text-right">
                    À encaisser : {money(order.amountToCollect)}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-center gap-3 text-sm">
          <button className={secondaryButtonClass} disabled={page <= 1}
            onClick={() => setFilter('page', String(page - 1))}>Précédent</button>
          <span>Page {page} sur {pages}</span>
          <button className={secondaryButtonClass} disabled={page >= pages}
            onClick={() => setFilter('page', String(page + 1))}>Suivant</button>
        </div>
      )}
    </section>
  );
}
