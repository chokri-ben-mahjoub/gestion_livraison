import { useState } from 'react';
import { secondaryButtonClass } from './ui';
import { t } from '../i18n';

interface Props {
  className: string;
  disabled?: boolean;
  /** Sans question, l'action est immédiate. */
  question?: string;
  onConfirm: () => void;
  children: string;
}

// Confirmation dans la page : `window.confirm` peut être bloqué par le navigateur sans aucun message.
export default function ConfirmButton({ className, disabled, question, onConfirm, children }: Props) {
  const [asking, setAsking] = useState(false);

  if (!asking) {
    return (
      <button type="button" className={className} disabled={disabled}
        onClick={() => (question ? setAsking(true) : onConfirm())}>
        {children}
      </button>
    );
  }
  return (
    <div role="group" aria-label={question} className="w-full space-y-2 rounded-lg border border-slate-300 p-3">
      <p className="text-sm font-medium">{question}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" autoFocus className={className} disabled={disabled}
          onClick={() => { setAsking(false); onConfirm(); }}>{t('Oui, confirmer')}</button>
        <button type="button" className={secondaryButtonClass} onClick={() => setAsking(false)}>{t('Non')}</button>
      </div>
    </div>
  );
}
