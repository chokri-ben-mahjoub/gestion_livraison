import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { authRequest } from '../api';
import ConfirmButton from '../components/ConfirmButton';
import Icon from '../components/Icon';
import QrCode, { trackingUrl } from '../components/QrCode';
import OrderForm from '../components/OrderForm';
import StatusBadge from '../components/StatusBadge';
import WhatsAppButton from '../components/WhatsAppButton';
import { ErrorMessage, Field, secondaryButtonClass, Select } from '../components/ui';
import { actions, statusInfo, useDrivers, useMoney, type OrderDetail } from '../orders';
import { locale, t } from '../i18n';

const dateTime = (value: string) => new Date(value).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });

export default function CommandeDetail() {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const drivers = useDrivers();
  const money = useMoney();
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState('');
  const { data: order, error } = useQuery({
    queryKey: ['order', id],
    queryFn: () => authRequest<OrderDetail>(`/orders/${id}`),
  });

  const photo = useQuery({
    queryKey: ['photo', id],
    queryFn: () => authRequest<{ image: string; takenAt: string; takenBy: string } | null>(`/orders/${id}/photo`),
  });

  const change = useMutation({
    mutationFn: ({ path, body }: { path: 'assign' | 'status'; body: object }) =>
      authRequest<OrderDetail>(`/orders/${id}/${path}`, body),
    onSuccess: (saved) => {
      setNote('');
      queryClient.setQueryData(['order', id], saved);
      // Un échec supprime la photo de la tentative.
      void queryClient.invalidateQueries({ queryKey: ['photo', id] });
      return queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
  });

  if (error) return <ErrorMessage>{error.message}</ErrorMessage>;
  if (!order) return <p>{t('Chargement…')}</p>;

  const open = !['livree', 'retournee', 'annulee'].includes(order.status);
  const editable = order.status === 'en_attente' || order.status === 'assignee';
  const details: [string, string | null][] = [
    [t('Destinataire'), order.recipientName],
    [t('Téléphone'), order.recipientPhone],
    [t('Adresse de retrait'), order.pickupAddress],
    [t('Adresse de livraison'), `${order.deliveryAddress}, ${order.deliveryCity}`],
    [t('Date prévue'), order.scheduledDate && new Date(`${order.scheduledDate}T00:00:00`).toLocaleDateString(locale)],
    [t('À encaisser'), money(order.amountToCollect)],
    [t('Frais de livraison'), money(order.deliveryFee)],
    [t('Contenu'), order.packageDetails],
    [t('Notes internes'), order.notes],
  ];

  return (
    <section className="space-y-5">
      <Link to="/commandes" className="text-sm link">{t('← Toutes les commandes')}</Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-mono text-xl font-bold sm:text-2xl">{order.trackingNumber}</h1>
        <StatusBadge status={order.status} />
        <Link to={`/suivi/${order.trackingNumber}`} target="_blank" className="text-sm link">{t('Page de suivi client')}</Link>
      </div>

      <div className="card flex flex-wrap items-center gap-5">
        <QrCode value={trackingUrl(order.trackingNumber)} className="size-28 rounded-xl border border-slate-200" />
        <div className="min-w-0 flex-1 space-y-3">
          <p className="text-sm text-slate-600">{t('Le QR code ouvre la page de suivi du client.')}</p>
          <div className="flex flex-wrap gap-2">
            <WhatsAppButton phone={order.recipientPhone} recipientName={order.recipientName}
              trackingNumber={order.trackingNumber} />
            <Link to={`/commandes/${order.id}/imprimer`} className={secondaryButtonClass}>
              <Icon name="printer" className="size-4" />{' '}{t('Bon de livraison')}</Link>
            <Link to={`/commandes/${order.id}/imprimer?format=etiquette`} className={secondaryButtonClass}>
              <Icon name="qr" className="size-4" />{' '}{t('Étiquette colis')}</Link>
          </div>
        </div>
      </div>

      {editing ? (
        <OrderForm order={order} onClose={() => setEditing(false)} />
      ) : (
        <div className="card">
          <dl className="grid gap-3 sm:grid-cols-2">
            {details.filter(([, value]) => value).map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs font-medium text-slate-500 uppercase">{label}</dt>
                <dd className="break-words">{value}</dd>
              </div>
            ))}
          </dl>
          {editable && (
            <button className={`${secondaryButtonClass} mt-4`} onClick={() => setEditing(true)}>{t('Modifier')}</button>
          )}
        </div>
      )}

      {open && (
        <div className="space-y-4 card">
          <ErrorMessage>{change.error?.message}</ErrorMessage>
          <Select label={t('Livreur')} value={order.driverId ?? ''} disabled={change.isPending}
            onChange={(e) => change.mutate({ path: 'assign', body: { driverId: e.target.value || null } })}>
            {editable && <option value="">{t('Sans livreur')}</option>}
            {drivers.data?.drivers
              .filter((d) => d.isActive || d.id === order.driverId)
              .map((d) => <option key={d.id} value={d.id}>{d.fullName}</option>)}
          </Select>
          <Field label={t('Commentaire sur le changement de statut (facultatif)')} value={note}
            maxLength={500} onChange={(e) => setNote(e.target.value)} />
          <div className="flex flex-wrap gap-3">
            {actions[order.status]?.map((action) => (
              <ConfirmButton key={action.status} className={secondaryButtonClass} disabled={change.isPending}
                question={action.status === 'annulee' ? t('Annuler définitivement cette commande ?') : undefined}
                onConfirm={() => change.mutate({ path: 'status', body: { status: action.status, note } })}>
                {action.label}
              </ConfirmButton>
            ))}
          </div>
        </div>
      )}

      {photo.data && (
        <figure className="card space-y-3">
          <h2 className="font-semibold">{order.status === 'livree' ? t('Preuve de livraison') : t('Photo du livreur')}</h2>
          <img src={photo.data.image} alt={t('Colis {numero} photographié par le livreur', { numero: order.trackingNumber })}
            className="max-h-96 max-w-full rounded-xl border border-slate-200" />
          <figcaption className="text-sm text-slate-600">
            {dateTime(photo.data.takenAt)} · {photo.data.takenBy}
          </figcaption>
        </figure>
      )}

      <div className="card">
        <h2 className="mb-3 font-semibold">{t('Historique')}</h2>
        <ol className="space-y-3">
          {order.history.map((event, index) => (
            <li key={index} className="border-s-2 border-brand-300 ps-3 text-sm">
              <p className="font-medium">{statusInfo[event.status].label}</p>
              <p className="text-slate-600">
                {dateTime(event.changedAt)}{event.changedBy && ` · ${event.changedBy}`}
              </p>
              {event.note && <p className="break-words">{event.note}</p>}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
