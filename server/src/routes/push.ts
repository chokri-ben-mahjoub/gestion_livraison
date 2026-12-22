import { Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { withContext } from '../db/pool.js';
import { contextOf, requireAuth } from '../middleware/auth.js';
import { vapidKeys, type PushSender } from '../push.js';

// Le serveur envoie des requêtes à cette adresse : seuls les services des navigateurs sont acceptés.
const SERVICES = /^(fcm\.googleapis\.com|([\w-]+\.)*push\.services\.mozilla\.com|([\w-]+\.)*notify\.windows\.com|([\w-]+\.)*push\.apple\.com)$/;
const endpoint = z.url('Abonnement invalide.').max(1000).refine((value) => {
  const url = new URL(value);
  return url.protocol === 'https:' && !url.port && SERVICES.test(url.hostname);
}, 'Service de notification non reconnu.');
const key = z.string().regex(/^[\w-]{10,200}={0,2}$/, 'Abonnement invalide.');
const subscriptionSchema = z.object({
  endpoint,
  keys: z.object({ p256dh: key, auth: key }),
  // Faux lors des reprises silencieuses à l'ouverture de la page.
  confirm: z.boolean().default(false),
  lang: z.enum(['fr', 'ar']).default('fr'),
});

const welcome = {
  fr: { title: 'Notifications activées', body: 'Vos nouvelles courses s’afficheront ici.' },
  ar: { title: 'تم تفعيل الإشعارات', body: 'ستظهر مهامك الجديدة هنا.' },
};

export function pushRouter(pool: pg.Pool, send: PushSender): Router {
  const router = Router();
  router.use(requireAuth(pool, 'driver'));

  router.get('/key', (_req, res) => {
    res.json({ publicKey: vapidKeys().publicKey });
  });

  router.post('/subscribe', async (req, res) => {
    const data = subscriptionSchema.parse(req.body);
    await withContext(pool, contextOf(req.account!), (c) => c.query(
      'SELECT save_push_subscription($1, $2, $3, $4)', [data.endpoint, data.keys.p256dh, data.keys.auth, data.lang]));
    if (data.confirm) {
      await send(data, { ...welcome[data.lang], url: '/courses' })
        .catch((error) => console.error('Notification non envoyée', error.statusCode ?? error));
    }
    res.status(204).end();
  });

  router.post('/unsubscribe', async (req, res) => {
    const data = z.object({ endpoint: z.string().max(1000) }).parse(req.body);
    await withContext(pool, contextOf(req.account!), (c) =>
      c.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [data.endpoint]));
    res.status(204).end();
  });

  return router;
}
