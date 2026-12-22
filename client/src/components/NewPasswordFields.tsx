import { Field } from './ui';

/** Nouveau mot de passe saisi deux fois ; la confirmation n'est pas envoyée à l'API. */
export default function NewPasswordFields() {
  return (
    <>
      <Field label="Nouveau mot de passe (10 caractères minimum)" name="password" type="password"
        autoComplete="new-password" minLength={10} required />
      <Field label="Confirmer le nouveau mot de passe" name="confirmation" type="password"
        autoComplete="new-password" required />
    </>
  );
}

/** Lit le formulaire et vérifie que les deux saisies concordent. */
export function readPasswordForm(form: HTMLFormElement): Record<string, FormDataEntryValue> {
  const { confirmation, ...values } = Object.fromEntries(new FormData(form));
  if (values.password !== confirmation) throw new Error('Les deux mots de passe ne correspondent pas.');
  return values;
}
