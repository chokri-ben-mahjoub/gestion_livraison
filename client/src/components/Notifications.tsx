import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useAuth } from '../auth';
import { disablePush, enablePush, pushSupported } from '../push';
import { ErrorMessage, secondaryButtonClass } from './ui';

export default function Notifications() {
  const key = `notifications:${useAuth().session!.user.id}`;
  const [enabled, setEnabled] = useState(() => localStorage.getItem(key) === 'oui');
  const toggle = useMutation({
    mutationFn: async (value: boolean) => {
      await (value ? enablePush(true) : disablePush());
      localStorage.setItem(key, value ? 'oui' : 'non');
      setEnabled(value);
    },
  });

  // Reprise silencieuse : l'abonnement du navigateur peut avoir changé depuis la dernière visite.
  useEffect(() => {
    if (enabled && pushSupported() && Notification.permission === 'granted') void enablePush(false).catch(() => {});
  }, [enabled]);

  if (!pushSupported()) {
    // Sur iPhone, les notifications n'existent que dans l'application installée.
    return /iPad|iPhone|iPod/.test(navigator.userAgent)
      ? <p className="text-sm text-slate-600">Installez l’application pour recevoir les notifications.</p>
      : null;
  }

  return (
    <div className="space-y-2">
      <ErrorMessage>{toggle.error?.message}</ErrorMessage>
      {enabled && <p role="status" className="text-sm font-semibold text-green-700">✓ Notifications activées</p>}
      <button type="button" className={`${secondaryButtonClass} w-full`} disabled={toggle.isPending}
        onClick={() => toggle.mutate(!enabled)}>
        {enabled ? 'Désactiver les notifications' : 'Me prévenir des nouvelles courses'}
      </button>
    </div>
  );
}
