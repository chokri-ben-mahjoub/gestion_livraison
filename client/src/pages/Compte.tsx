import { useMutation } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { useAuth } from '../auth';
import NewPasswordFields, { readPasswordForm } from '../components/NewPasswordFields';
import InstallerApp from '../components/InstallerApp';
import { buttonClass, ErrorMessage, Field, secondaryButtonClass } from '../components/ui';
import { t } from '../i18n';

function Indicatif() {
  const { session, saveDialCode } = useAuth();
  const current = session!.company?.dialCode;
  const save = useMutation({ mutationFn: saveDialCode });
  return (
    <form className="space-y-4 border-t border-slate-100 pt-4" onSubmit={(event) => {
      event.preventDefault();
      save.mutate(String(new FormData(event.currentTarget).get('dialCode')));
    }}>
      <h2 className="font-semibold">WhatsApp</h2>
      <p className="text-sm text-slate-600">{t('L’indicatif du pays de vos clients complète leurs numéros saisis sans « + » (exemple : +216 ou +33).')}</p>
      <ErrorMessage>{save.error?.message}</ErrorMessage>
      {save.isSuccess && <p role="status" className="text-sm text-green-700">{t('Indicatif enregistré.')}</p>}
      <Field label={t('Indicatif')} name="dialCode" inputMode="tel" defaultValue={current ? `+${current}` : ''} placeholder="+216" />
      <button className={`${secondaryButtonClass} w-full`} disabled={save.isPending}>{t('Enregistrer l’indicatif')}</button>
    </form>
  );
}

export default function Compte() {
  const { session, changePassword } = useAuth();
  const save = useMutation({
    mutationFn: async (form: HTMLFormElement) => {
      await changePassword(readPasswordForm(form));
      form.reset();
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate(event.currentTarget);
  }

  return (
    <section className="auth-card space-y-4">
      <h1 className="page-title">{t('Mon compte')}</h1>
      <p className="break-words text-slate-600">{session!.user.fullName} · {session!.user.email}</p>
      <form onSubmit={submit} className="space-y-4">
        <h2 className="font-semibold">{t('Changer de mot de passe')}</h2>
        <ErrorMessage>{save.error?.message}</ErrorMessage>
        {save.isSuccess && (
          <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{t('Mot de passe modifié. Vos autres appareils ont été déconnectés.')}</p>
        )}
        <Field label={t('Mot de passe actuel')} name="currentPassword" type="password" autoComplete="current-password" required />
        <NewPasswordFields />
        <button className={`${buttonClass} w-full`} disabled={save.isPending}>{t('Enregistrer')}</button>
      </form>
      {session!.user.role === 'company_admin' && <Indicatif />}
      <InstallerApp />
    </section>
  );
}
