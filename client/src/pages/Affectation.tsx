import {
  DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, useDraggable, useDroppable,
  useSensor, useSensors, type Announcements, type DragEndEvent,
} from '@dnd-kit/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { authRequest } from '../api';
import { Avatar, ErrorMessage } from '../components/ui';
import { useDrivers, useMoney, type Order } from '../orders';
import { t } from '../i18n';

interface Board { orders: Order[]; truncated: boolean }
interface Move { orderId: string; driverId: string | null }

const WAITING = 'attente';

function Contenu({ order }: { order: Order }) {
  const money = useMoney();
  return (
    <>
      <p className="font-mono text-xs font-semibold text-slate-500">{order.trackingNumber}</p>
      <p className="font-bold break-words">{order.recipientName}</p>
      <p className="text-sm break-words text-slate-600">{order.deliveryAddress}, {order.deliveryCity}</p>
      <p className="mt-1 text-sm font-semibold">{money(order.amountToCollect)}</p>
    </>
  );
}

function Carte({ order, targets, onMove }: {
  order: Order;
  targets: { id: string; name: string }[];
  onMove: (move: Move) => void;
}) {
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({ id: order.id });
  return (
    <li className={`rounded-xl border border-slate-200 bg-surface shadow-xs ${isDragging ? 'opacity-40' : ''}`}>
      <div ref={setNodeRef} {...attributes} {...listeners} aria-label={t('Commande {numero}, {nom}', { numero: order.trackingNumber, nom: order.recipientName })}
        className="cursor-grab touch-manipulation p-3 pb-2 select-none">
        <Contenu order={order} />
      </div>
      <div className="flex items-center gap-2 border-t border-slate-100 px-3 py-2">
        {/* Alternative au glisser, pratique sur téléphone. */}
        <select aria-label={t('Affecter la commande {numero}', { numero: order.trackingNumber })} value={order.driverId ?? WAITING}
          onChange={(e) => onMove({ orderId: order.id, driverId: e.target.value === WAITING ? null : e.target.value })}
          className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-surface px-2 py-1.5 text-sm">
          <option value={WAITING}>{t('En attente')}</option>
          {targets.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <Link to={`/commandes/${order.id}`} className="link text-sm">{t('Détail')}</Link>
      </div>
    </li>
  );
}

function Colonne({ id, title, count, children }: { id: string; title: ReactNode; count: number; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <section ref={setNodeRef}
      className={`flex flex-col gap-3 rounded-2xl border-2 border-dashed p-3 transition md:w-72 md:shrink-0 ${isOver ? 'border-brand-500 bg-brand-50' : 'border-slate-200 bg-slate-100/60'}`}>
      <h2 className="flex items-center gap-2 px-1">
        {title}
        <span className="ms-auto rounded-full bg-surface px-2 py-0.5 text-xs font-bold text-slate-600">{count}</span>
      </h2>
      <ul className="min-h-20 space-y-2">{children}</ul>
    </section>
  );
}

export default function Affectation() {
  const queryClient = useQueryClient();
  const drivers = useDrivers();
  const [dragged, setDragged] = useState<string | null>(null);
  const board = useQuery({
    queryKey: ['orders', 'board'],
    queryFn: () => authRequest<Board>('/orders/board'),
    refetchInterval: 20_000,
  });
  const move = useMutation({
    mutationFn: ({ orderId, driverId }: Move) =>
      authRequest(`/orders/${orderId}/assign`, { driverId, onlyIfNotStarted: true }),
    // La carte change de colonne tout de suite ; en cas de refus, le rechargement la remet.
    onMutate: async ({ orderId, driverId }) => {
      await queryClient.cancelQueries({ queryKey: ['orders', 'board'] });
      queryClient.setQueryData<Board>(['orders', 'board'], (current) => current && {
        ...current,
        orders: current.orders.map((o) => (o.id === orderId
          ? { ...o, driverId, status: driverId ? 'assignee' : 'en_attente' } : o)),
      });
    },
    onSettled: (_data, _error, { orderId }) => Promise.all([
      queryClient.invalidateQueries({ queryKey: ['orders'] }),
      queryClient.invalidateQueries({ queryKey: ['order', orderId] }),
    ]),
  });

  // Un petit délai au doigt laisse la page défiler normalement.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );

  const error = board.error ?? drivers.error;
  const orders = board.data?.orders ?? [];
  const active = drivers.data?.drivers.filter((d) => d.isActive) ?? [];
  const targets = active.map((d) => ({ id: d.id, name: d.fullName }));
  const current = orders.find((o) => o.id === dragged);
  const name = (column: unknown) => targets.find((t) => t.id === column)?.name ?? t('En attente');
  const number = (id: unknown) => orders.find((o) => o.id === id)?.trackingNumber ?? '';
  const announcements: Announcements = {
    onDragStart: ({ active: item }) => t('Commande {numero} saisie.', { numero: number(item.id) }),
    onDragOver: ({ over }) => (over ? t('Au-dessus de {nom}.', { nom: name(over.id) }) : undefined),
    onDragEnd: ({ over }) => (over ? t('Déposée sur {nom}.', { nom: name(over.id) }) : t('Déplacement abandonné.')),
    onDragCancel: () => t('Déplacement abandonné.'),
  };

  function drop({ active: item, over }: DragEndEvent) {
    setDragged(null);
    const order = orders.find((o) => o.id === item.id);
    if (!order || !over) return;
    const driverId = over.id === WAITING ? null : String(over.id);
    if (driverId !== order.driverId) move.mutate({ orderId: order.id, driverId });
  }

  const cards = (driverId: string | null) => orders.filter((o) => o.driverId === driverId)
    .map((o) => <Carte key={o.id} order={o} targets={targets} onMove={move.mutate} />);

  return (
    <section className="space-y-5">
      <div>
        <Link to="/commandes" className="link text-sm">{t('← Toutes les commandes')}</Link>
        <h1 className="page-title">{t('Affectation')}</h1>
        <p className="text-slate-600">{t('Glissez une commande sur un livreur. Sur téléphone, appuyez un instant avant de glisser.')}</p>
      </div>
      <ErrorMessage>{error?.message ?? move.error?.message}</ErrorMessage>
      {board.data?.truncated && <p className="text-sm text-slate-600">{t('Seules les 200 commandes les plus anciennes sont affichées.')}</p>}
      {!board.data || !drivers.data ? (!error && <p>{t('Chargement…')}</p>) : (
        <>
          {targets.length === 0 && (
            <p className="card">{t('Aucun livreur actif.')}{' '}<Link to="/livreurs" className="link">{t('Ajouter un livreur')}</Link></p>
          )}
          <DndContext sensors={sensors} accessibility={{ announcements, screenReaderInstructions: {
            draggable: t('Espace pour saisir la commande, flèches pour la déplacer, Espace pour la déposer, Échap pour abandonner.'),
          } }}
            onDragStart={({ active: item }) => setDragged(String(item.id))}
            onDragCancel={() => setDragged(null)} onDragEnd={drop}>
            <div className="flex flex-col gap-4 md:flex-row md:items-start md:overflow-x-auto md:pb-3">
              <Colonne id={WAITING} count={orders.filter((o) => !o.driverId).length}
                title={<span className="font-bold">{t('En attente')}</span>}>
                {cards(null)}
              </Colonne>
              {active.map((d) => (
                <Colonne key={d.id} id={d.id} count={orders.filter((o) => o.driverId === d.id).length}
                  title={<><Avatar name={d.fullName} /><span className="min-w-0 truncate font-bold">{d.fullName}</span></>}>
                  {cards(d.id)}
                </Colonne>
              ))}
            </div>
            {/* Sans animation de retour : la carte a changé de colonne, la copie resterait affichée. */}
            <DragOverlay dropAnimation={null}>
              {current && (
                <div className="rotate-2 cursor-grabbing rounded-xl border border-brand-400 bg-surface p-3 shadow-2xl">
                  <Contenu order={current} />
                </div>
              )}
            </DragOverlay>
          </DndContext>
        </>
      )}
    </section>
  );
}
