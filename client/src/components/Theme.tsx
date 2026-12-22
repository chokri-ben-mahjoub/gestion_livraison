import { useState } from 'react';
import { t } from '../i18n';
import { isDark, setDark } from '../theme';

/** Bascule entre clair et sombre. */
export default function Theme({ className = '' }: { className?: string }) {
  const [dark, set] = useState(isDark);
  const label = t(dark ? 'Passer en mode clair' : 'Passer en mode sombre');
  return (
    <button type="button" aria-label={label} title={label}
      onClick={() => { setDark(!dark); set(!dark); }}
      className={`rounded-xl p-2.5 text-slate-600 hover:bg-slate-100 ${className}`}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
        strokeLinejoin="round" aria-hidden="true" className="size-5 shrink-0">
        {dark
          ? <path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
          : <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />}
      </svg>
    </button>
  );
}
