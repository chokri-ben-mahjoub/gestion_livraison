import { useAuth } from '../auth';
import { whatsappNumber } from '../whatsapp';
import { trackingUrl } from './QrCode';
import { secondaryButtonClass } from './ui';
import { t } from '../i18n';

interface Props {
  phone: string;
  recipientName: string;
  trackingNumber: string;
  className?: string;
}

/** Ouvre WhatsApp avec le message prêt ; c'est l'utilisateur qui l'envoie. */
export default function WhatsAppButton({ phone, recipientName, trackingNumber, className = '' }: Props) {
  const company = useAuth().session!.company;
  const message = t('Bonjour {nom}, votre colis {numero} de {societe} : suivez-le ici {lien}', {
    nom: recipientName, numero: trackingNumber, societe: company?.name ?? t('notre société'), lien: trackingUrl(trackingNumber),
  });
  // Numéro inconnu au format international : WhatsApp demande alors de choisir le contact.
  const number = whatsappNumber(phone, company?.dialCode ?? null);

  return (
    <a className={`${secondaryButtonClass} text-emerald-700 ${className}`} target="_blank" rel="noreferrer"
      href={`https://wa.me/${number}?text=${encodeURIComponent(message)}`}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"
        aria-hidden="true" className="size-4 shrink-0">
        <path d="M3 21l1.6-4.6A9 9 0 1 1 8 19.6L3 21ZM9 8c0 4 3 7 7 7l1-1.8-2.3-1.1-.9 1c-1.3-.5-2.4-1.6-2.9-2.9l1-.9L10.8 7 9 8Z" />
      </svg>{t('Envoyer le suivi')}</a>
  );
}
