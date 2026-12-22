import { lang, setLang } from '../i18n';

/** Propose l'autre langue, écrite dans cette langue. */
export default function Langue({ className = '' }: { className?: string }) {
  const other = lang === 'ar' ? 'fr' : 'ar';
  return (
    <button type="button" lang={other} onClick={() => setLang(other)}
      className={`rounded-xl px-2 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 ${className}`}>
      {other === 'ar' ? 'العربية' : 'Français'}
    </button>
  );
}
