import { useQuery } from '@tanstack/react-query';
import { authRequest } from './api';
import { useAuth } from './auth';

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
  en_attente: { label: 'En attente', badge: 'bg-amber-100 text-amber-900' },
  assignee: { label: 'Assignée', badge: 'bg-sky-100 text-sky-900' },
  recuperee: { label: 'Récupérée', badge: 'bg-violet-100 text-violet-900' },
  en_livraison: { label: 'En livraison', badge: 'bg-indigo-100 text-indigo-900' },
  livree: { label: 'Livrée', badge: 'bg-green-100 text-green-900' },
  echec: { label: 'Échec de livraison', badge: 'bg-red-100 text-red-900' },
  retournee: { label: 'Retournée', badge: 'bg-orange-100 text-orange-900' },
  annulee: { label: 'Annulée', badge: 'bg-slate-200 text-slate-700' },
};

/** Boutons proposés ; la base reste seule juge des transitions autorisées. */
export const actions: Partial<Record<Status, { status: Status; label: string }[]>> = {
  en_attente: [{ status: 'annulee', label: 'Annuler la commande' }],
  assignee: [
    { status: 'recuperee', label: 'Colis récupéré' },
    { status: 'annulee', label: 'Annuler la commande' },
  ],
  recuperee: [
    { status: 'en_livraison', label: 'Partir en livraison' },
    { status: 'retournee', label: 'Retourner' },
  ],
  en_livraison: [
    { status: 'livree', label: 'Livrée' },
    { status: 'echec', label: 'Échec de livraison' },
  ],
  echec: [
    { status: 'en_livraison', label: 'Nouvelle tentative' },
    { status: 'retournee', label: 'Retourner' },
  ],
};

export function useMoney() {
  const currency = useAuth().session?.company?.currency ?? 'EUR';
  const format = new Intl.NumberFormat('fr-FR', { style: 'currency', currency });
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
