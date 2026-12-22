/**
 * Numéro au format attendu par wa.me (indicatif sans « + »), ou chaîne vide si on ne peut pas
 * le savoir : mieux vaut laisser choisir le contact que d'écrire à la mauvaise personne.
 */
export function whatsappNumber(phone: string, dialCode: string | null): string {
  const cleaned = phone.replace(/[^\d+]/g, '');
  let number = '';
  if (cleaned.startsWith('+')) number = cleaned.slice(1);
  else if (cleaned.startsWith('00')) number = cleaned.slice(2);
  else if (dialCode) {
    // Déjà précédé de l'indicatif, sans « + » : on ne l'ajoute pas deux fois.
    number = cleaned.startsWith(dialCode) && cleaned.length >= dialCode.length + 8
      ? cleaned : dialCode + cleaned.replace(/^0/, '');
  }
  return /^[1-9]\d{7,14}$/.test(number) ? number : '';
}
