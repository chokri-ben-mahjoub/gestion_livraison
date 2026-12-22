import { useQuery } from '@tanstack/react-query';
import { authRequest } from './api';
import { useAuth } from './auth';
import { locale, t } from './i18n';

export type Status =
  | 'en_attente' | 'assignee' | 'recuperee' | 'en_livraison'
  | 'livree' | 'echec' | 'retournee' | 'annulee';

export interface Order {
  id: string;
  trackingNumber: string;
  status: Status;
  driverId: string | null;
  driverName: string | null;
  recipientName: string;
  recipientPhone: string;
  pickupAddress: string;
  deliveryAddress: string;
  deliveryCity: string;
  packageDetails: string | null;
  amountToCollect: string;
  deliveryFee: string;
  scheduledDate: string | null;
  notes: string | null;
  createdAt: string;
}
export interface OrderDetail extends Order {
  history: { status: Status; note: string | null; changedAt: string; changedBy: string | null }[];
}
export interface OrderList { orders: Order[]; total: number; page: number; pageSize: number }

export const statusInfo: Record<Status, { label: string; badge: string }> = {
  en_attente: { label: t('En attente'), badge: 'bg-amber-100 text-amber-900' },
  assignee: { label: t('Assignée'), badge: 'bg-sky-100 text-sky-900' },
  recuperee: { label: t('Récupérée'), badge: 'bg-violet-100 text-violet-900' },
  en_livraison: { label: t('En livraison'), badge: 'bg-brand-100 text-brand-800' },
  livree: { label: t('Livrée'), badge: 'bg-green-100 text-green-900' },
  echec: { label: t('Échec de livraison'), badge: 'bg-red-100 text-red-900' },
  retournee: { label: t('Retournée'), badge: 'bg-orange-100 text-orange-900' },
  annulee: { label: t('Annulée'), badge: 'bg-slate-200 text-slate-700' },
};

/** Boutons proposés ; la base reste seule juge des transitions autorisées. */
export const actions: Partial<Record<Status, { status: Status; label: string }[]>> = {
  en_attente: [{ status: 'annulee', label: t('Annuler la commande') }],
  assignee: [
    { status: 'recuperee', label: t('Colis récupéré') },
    { status: 'annulee', label: t('Annuler la commande') },
  ],
  recuperee: [
    { status: 'en_livraison', label: t('Partir en livraison') },
    { status: 'retournee', label: t('Retourner') },
  ],
  en_livraison: [
    { status: 'livree', label: t('Livrée') },
    { status: 'echec', label: t('Échec de livraison') },
  ],
  echec: [
    { status: 'en_livraison', label: t('Nouvelle tentative') },
    { status: 'retournee', label: t('Retourner') },
  ],
};

export function useMoney() {
  const currency = useAuth().session?.company?.currency ?? 'EUR';
  const format = new Intl.NumberFormat(locale, { style: 'currency', currency });
  return (value: string) => format.format(Number(value));
}

export function useDrivers() {
  return useQuery({
    queryKey: ['drivers'],
    queryFn: () => authRequest<{
      drivers: { id: string; fullName: string; isActive: boolean }[];
      subscribed: boolean;
      maxDrivers: number | null;
    }>('/drivers'),
  });
}
