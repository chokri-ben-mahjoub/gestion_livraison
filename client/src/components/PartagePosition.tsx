import { useEffect, useState } from 'react';
import { authRequest } from '../api';
import { useAuth } from '../auth';
import { ErrorMessage } from './ui';
import { t } from '../i18n';

const INTERVAL = 15_000;

/** Partage de la position pendant la livraison, seulement si le livreur l'active. */
export default function PartagePosition({ delivering }: { delivering: boolean }) {
  const key = `partage-position:${useAuth().session!.user.id}`;
  const [enabled, setEnabled] = useState(() => localStorage.getItem(key) === 'oui');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const active = enabled && delivering;

  function toggle(value: boolean) {
    setEnabled(value);
    setError('');
    localStorage.setItem(key, value ? 'oui' : 'non');
    // En cas d'échec, la position cesse de toute façon d'être affichée après 5 minutes.
    if (!value) void authRequest('/courses/position', undefined, 'DELETE').catch(() => {});
  }

  useEffect(() => {
    if (!active) return;
    let last: { latitude: number; longitude: number } | null = null;
    let stopped = false;
    const send = () => {
      if (!last) return;
      authRequest('/courses/position', last, 'PUT')
        .then(() => { if (!stopped) { setSent(true); setError(''); } })
        .catch((e: Error) => { if (!stopped) { setSent(false); setError(e.message); } });
    };
    const watch = navigator.geolocation?.watchPosition(({ coords }) => {
      const first = !last;
      last = { latitude: coords.latitude, longitude: coords.longitude };
      if (first) send();
    }, (e) => {
      setSent(false);
      setError(e.code === e.PERMISSION_DENIED
        ? t('Autorisez la localisation pour ce site dans les réglages du navigateur.')
        : t('Position introuvable pour le moment.'));
    }, { enableHighAccuracy: true, maximumAge: 10_000 });
    if (watch === undefined) setError(t('Ce téléphone ne permet pas la localisation.'));
    const timer = setInterval(send, INTERVAL);

    // Écran allumé : un téléphone en veille n'envoie plus sa position.
    let lock: WakeLockSentinel | undefined;
    const awake = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock?.request('screen').then((l) => {
        if (stopped) void l.release(); else lock = l;
      }).catch(() => {});
    };
    awake();
    document.addEventListener('visibilitychange', awake);

    return () => {
      stopped = true;
      setSent(false);
      clearInterval(timer);
      if (watch !== undefined) navigator.geolocation.clearWatch(watch);
      document.removeEventListener('visibilitychange', awake);
      void lock?.release();
    };
  }, [active]);

  return (
    <div className="card space-y-2">
      <label className="flex items-center justify-between gap-3 font-semibold">{t('Partager ma position avec le client')}<input type="checkbox" role="switch" className="size-5 shrink-0 accent-brand-600" checked={enabled}
          onChange={(e) => toggle(e.target.checked)} />
      </label>
      <p className="text-sm text-slate-600">
        {!enabled ? t('Le client verra où vous êtes pendant la livraison de son colis.')
          : !delivering ? t('Le partage démarrera quand vous partirez en livraison.')
            : sent ? t('● Position partagée. Gardez cette page ouverte.') : t('Recherche de votre position…')}
      </p>
      <ErrorMessage>{error}</ErrorMessage>
    </div>
  );
}
