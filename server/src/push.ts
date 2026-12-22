import { createECDH, createHmac } from 'node:crypto';
import type pg from 'pg';
import * as webpush from 'web-push';
import { config } from './config.js';
import { withContext, type Context } from './db/pool.js';

export interface Subscription { endpoint: string; keys: { p256dh: string; auth: string } }
export type Lang = 'fr' | 'ar';
export interface Message { title: string; body: string; url: string; tag?: string }
export type PushSender = (subscription: Subscription, message: Message) => Promise<unknown>;

/** Clés d'identification du serveur, dérivées de son secret : rien de plus à configurer. */
export function vapidKeys() {
  const privateKey = createHmac('sha256', config.jwtSecret()).update('vapid').digest();
  const curve = createECDH('prime256v1');
  curve.setPrivateKey(privateKey);
  return { publicKey: curve.getPublicKey('base64url'), privateKey: privateKey.toString('base64url') };
}

export const vapidDetails = () => ({
  subject: config.appUrl.startsWith('https://') ? config.appUrl : 'mailto:admin@example.com',
  ...vapidKeys(),
});

export const sendPush: PushSender = (subscription, message) =>
  webpush.sendNotification(subscription, JSON.stringify(message), {
    vapidDetails: vapidDetails(), TTL: 12 * 3600, urgency: 'high', timeout: 10_000,
  });

/** Prévient tous les appareils d'un livreur. Un échec d'envoi ne doit jamais gêner l'action en cours. */
export async function notifyDriver(
  pool: pg.Pool, context: Context, driverId: string, message: (lang: Lang) => Message, send: PushSender,
): Promise<void> {
  try {
    const { rows } = await withContext(pool, context, (c) => c.query(
      'SELECT endpoint, p256dh, auth, lang FROM push_subscriptions WHERE user_id = $1', [driverId]));
    await Promise.all(rows.map(async ({ endpoint, p256dh, auth, lang }) => {
      try {
        await send({ endpoint, keys: { p256dh, auth } }, message(lang));
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        // 404 et 410 : l'appareil s'est désabonné.
        if (status !== 404 && status !== 410) return console.error('Notification non envoyée', status ?? error);
        await withContext(pool, context, (c) =>
          c.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint]));
      }
    }));
  } catch (error) {
    console.error('Notification non envoyée', error);
  }
}
