import { useQuery } from '@tanstack/react-query';
import { authRequest } from '../api';
import { secondaryButtonClass } from './ui';
import { t } from '../i18n';

export interface Contact { recipientName: string; deliveryAddress: string; deliveryCity: string }

/** Propose les destinataires déjà livrés à ce numéro. */
export default function CarnetAdresses({ phone, onPick }: { phone: string; onPick: (contact: Contact) => void }) {
  const digits = phone.replace(/\D/g, '');
  const { data } = useQuery({
    // Le numéro voyage dans le corps de la requête, pas dans l'adresse (qui finit dans les journaux).
    queryKey: ['orders', 'contacts', digits],
    queryFn: () => authRequest<Contact[]>('/orders/contacts', { phone: digits }),
    enabled: digits.length >= 8,
  });
  if (!data?.length) return null;

  return (
    <div role="status" className="space-y-2 rounded-xl border border-brand-300 bg-brand-50 p-3 sm:col-span-2">
      <p className="text-sm font-semibold">{t('Client déjà connu')}</p>
      {data.map((contact) => (
        <div key={Object.values(contact).join('|')} className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="min-w-0 break-words">
            {contact.recipientName} · {contact.deliveryAddress}, {contact.deliveryCity}
          </span>
          <button type="button" className={secondaryButtonClass} onClick={() => onPick(contact)}>{t('Utiliser')}</button>
        </div>
      ))}
    </div>
  );
}
