import { useMutation } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { request } from '../api';
import { useAuth } from '../auth';
import NewPasswordFields, { readPasswordForm } from '../components/NewPasswordFields';
import { buttonClass, ErrorMessage } from '../components/ui';
import { t } from '../i18n';

export default function Reinitialisation() {
  const token = useLocation().hash.slice(1);
  const { session, signOut } = useAuth();
  const save = useMutation({
    mutationFn: async (form: HTMLFormElement) => {
      await request('/auth/password/reset', { token, ...readPasswordForm(form) });
      // Les sessions du compte sont fermées côté serveur ; on ferme aussi celle de cet appareil.
      if (session) await signOut();
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate(event.currentTarget);
  }

  return (
    <section className="auth-card space-y-4">
      <h1 className="page-title">{t('Nouveau mot de passe')}</h1>
      {save.isSuccess ? (
        <>
          <p role="status">{t('Votre mot de passe a été modifié.')}</p>
          <Link to="/connexion" className={buttonClass}>{t('Se connecter')}</Link>
        </>
      ) : !token ? (
        <p>{t('Ce lien est incomplet.')}{' '}<Link to="/mot-de-passe-oublie" className="link">{t('Faire une nouvelle demande')}</Link></p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <ErrorMessage>{save.error?.message}</ErrorMessage>
          <NewPasswordFields />
          <button className={`${buttonClass} w-full`} disabled={save.isPending}>{t('Enregistrer')}</button>
          {save.error && (
            <Link to="/mot-de-passe-oublie" className="block text-sm link">{t('Faire une nouvelle demande')}</Link>
          )}
        </form>
      )}
    </section>
  );
}
