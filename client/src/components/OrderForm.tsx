import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { authRequest } from '../api';
import CarnetAdresses, { type Contact } from './CarnetAdresses';
import { useDrivers, type Order, type OrderDetail } from '../orders';
import { buttonClass, ErrorMessage, Field, secondaryButtonClass, Select } from './ui';
import { t } from '../i18n';

/** `order` absent : création. */
export default function OrderForm({ order, onClose }: { order?: Order; onClose: (saved?: OrderDetail) => void }) {
  const queryClient = useQueryClient();
  const drivers = useDrivers();
  const save = useMutation({
    mutationFn: (values: object) =>
      order
        ? authRequest<OrderDetail>(`/orders/${order.id}`, values, 'PATCH')
        : authRequest<OrderDetail>('/orders', values),
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.setQueryData(['order', saved.id], saved);
      onClose(saved);
    },
  });

  const form = useRef<HTMLFormElement>(null);
  const [phone, setPhone] = useState('');
  function fill(contact: Contact) {
    for (const [name, value] of Object.entries(contact)) {
      (form.current!.elements.namedItem(name) as HTMLInputElement).value = value;
    }
    setPhone('');
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate(Object.fromEntries(new FormData(event.currentTarget)));
  }

  return (
    <form ref={form} onSubmit={submit} className="space-y-4 card">
      <h2 className="text-lg font-semibold">{order ? t('Modifier la commande') : t('Nouvelle commande')}</h2>
      <ErrorMessage>{save.error?.message}</ErrorMessage>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('Téléphone')} name="recipientPhone" type="tel" defaultValue={order?.recipientPhone} required
          onChange={order ? undefined : (e) => setPhone(e.target.value)} />
        <Field label={t('Destinataire')} name="recipientName" defaultValue={order?.recipientName} required />
        <CarnetAdresses phone={phone} onPick={fill} />
        <Field label={t('Adresse de retrait')} name="pickupAddress" defaultValue={order?.pickupAddress} required />
        <Field label={t('Adresse de livraison')} name="deliveryAddress" defaultValue={order?.deliveryAddress} required />
        <Field label={t('Ville')} name="deliveryCity" defaultValue={order?.deliveryCity} required />
        <Field label={t('Date prévue')} name="scheduledDate" type="date" defaultValue={order?.scheduledDate ?? ''} />
        <Field label={t('Montant à encaisser')} name="amountToCollect" type="number" min="0" step="0.001"
          defaultValue={order ? Number(order.amountToCollect) : ''} />
        <Field label={t('Frais de livraison')} name="deliveryFee" type="number" min="0" step="0.001"
          defaultValue={order ? Number(order.deliveryFee) : ''} />
        <Field label={t('Contenu du colis')} name="packageDetails" defaultValue={order?.packageDetails ?? ''} />
        <Field label={t('Notes internes')} name="notes" defaultValue={order?.notes ?? ''} />
        {!order && (
          <Select label={t('Livreur')} name="driverId" defaultValue="">
            <option value="">{t('Affecter plus tard')}</option>
            {drivers.data?.drivers.filter((d) => d.isActive).map((d) => (
              <option key={d.id} value={d.id}>{d.fullName}</option>
            ))}
          </Select>
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <button className={buttonClass} disabled={save.isPending}>{t('Enregistrer')}</button>
        <button type="button" className={secondaryButtonClass} onClick={() => onClose()}>{t('Annuler')}</button>
      </div>
    </form>
  );
}
