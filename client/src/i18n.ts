// Traduction : le texte français sert de clé. Pour ajouter une langue, ajouter un dictionnaire ici.
import { ar } from './ar';

export type Lang = 'fr' | 'ar';

const saved = localStorage.getItem('langue');
export const lang: Lang = saved === 'fr' || saved === 'ar' ? saved : navigator.language.startsWith('ar') ? 'ar' : 'fr';
/** Format des dates et des montants. */
export const locale = lang === 'ar' ? 'ar-TN' : 'fr-FR';

document.documentElement.lang = lang;
document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';

/** La page est rechargée : les textes définis au chargement des modules changent aussi. */
export function setLang(value: Lang): void {
  localStorage.setItem('langue', value);
  location.reload();
}

export function t(french: string, values?: Record<string, string | number>): string {
  const text = lang === 'ar' ? ar[french] ?? french : french;
  return values ? text.replace(/\{(\w+)\}/g, (all, name) => String(values[name] ?? all)) : text;
}

/** Messages du serveur, dont ceux qui contiennent un numéro de ligne ou un nom de champ. */
export function translateError(message: string): string {
  if (lang === 'fr' || ar[message]) return t(message);
  const others = / \(et (\d+) autres\)$/.exec(message);
  const lines = message.replace(/ \(et \d+ autres\)$/, '').split(/ (?=Ligne \d+ : )/).map((part) => {
    const line = /^Ligne (\d+) : (.*)$/.exec(part);
    if (line) return t('Ligne {n} : {message}', { n: line[1]!, message: translateError(line[2]!) });
    const required = /^(.*) : champ obligatoire\.$/.exec(part);
    return required ? t('{champ} : champ obligatoire.', { champ: t(required[1]!) }) : t(part);
  });
  return lines.join(' ') + (others ? t(' (et {n} autres)', { n: others[1]! }) : '');
}
