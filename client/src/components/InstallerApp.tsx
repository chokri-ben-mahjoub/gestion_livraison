import { useState, useSyncExternalStore } from 'react';
import { secondaryButtonClass } from './ui';
import { t } from '../i18n';

interface InstallEvent extends Event { prompt: () => Promise<unknown> }

// L'événement arrive très tôt, avant l'affichage de la page : on le garde de côté.
let pending: InstallEvent | null = null;
const listeners = new Set<() => void>();
const change = (event: InstallEvent | null) => {
  pending = event;
  listeners.forEach((listener) => listener());
};
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  change(event as InstallEvent);
});
window.addEventListener('appinstalled', () => change(null));

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** Bouton d'installation ; rien si l'application est déjà installée ou le navigateur incompatible. */
export default function InstallerApp() {
  const event = useSyncExternalStore(subscribe, () => pending);
  const [help, setHelp] = useState(false);
  // iPhone et iPad n'annoncent pas l'installation : on explique la manipulation.
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
  if (window.matchMedia('(display-mode: standalone)').matches || (!event && !ios)) return null;

  return (
    <div className="space-y-2">
      <button type="button" className={`${secondaryButtonClass} w-full`}
        onClick={() => {
          if (!event) return setHelp(true);
          // L'invite ne peut servir qu'une fois.
          void event.prompt().finally(() => change(null));
        }}>{t('Installer l’application')}</button>
      {help && (
        <p role="status" className="text-sm text-slate-600">{t('Dans Safari, touchez le bouton Partager, puis « Sur l’écran d’accueil ».')}</p>
      )}
    </div>
  );
}
