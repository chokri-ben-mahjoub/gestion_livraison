import { authRequest } from './api';
import { lang, t } from './i18n';

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function registration() {
  await navigator.serviceWorker.register('/sw.js');
  return navigator.serviceWorker.ready;
}

const bytes = (base64url: string) =>
  Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Abonne cet appareil ; `confirm` demande une notification de bienvenue. */
export async function enablePush(confirm: boolean): Promise<void> {
  if (await Notification.requestPermission() !== 'granted') {
    throw new Error(t('Autorisez les notifications pour ce site dans les réglages du navigateur.'));
  }
  const { publicKey } = await authRequest<{ publicKey: string }>('/push/key');
  const key = bytes(publicKey);
  const { pushManager } = await registration();
  let subscription = await pushManager.getSubscription();
  // Un abonnement créé avec une ancienne clé ne fonctionnerait plus.
  const current = subscription?.options.applicationServerKey;
  if (subscription && current && String(new Uint8Array(current)) !== String(key)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await authRequest('/push/subscribe', { ...subscription.toJSON(), confirm, lang });
}

export async function disablePush(): Promise<void> {
  if (!pushSupported()) return;
  const subscription = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (!subscription) return;
  await authRequest('/push/unsubscribe', { endpoint: subscription.endpoint });
  await subscription.unsubscribe();
}
