import { useMutation } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { Link } from 'react-router';
import { request } from '../api';
import { buttonClass, ErrorMessage, Field } from '../components/ui';
import { t } from '../i18n';

export default function MotDePasseOublie() {
  const send = useMutation({ mutationFn: (body: object) => request('/auth/password/forgot', body) });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    send.mutate(Object.fromEntries(new FormData(event.currentTarget)));
  }

  return (
    <section className="auth-card space-y-4">
      <h1 className="page-title">{t('Mot de passe oublié')}</h1>
      {send.isSuccess ? (
        <p role="status">{t('Si un compte existe avec cette adresse, un e-mail contenant un lien valable une heure vient d’être envoyé.')}</p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <ErrorMessage>{send.error?.message}</ErrorMessage>
          <Field label={t('Adresse e-mail')} name="email" type="email" autoComplete="email" required />
          <button className={`${buttonClass} w-full`} disabled={send.isPending}>{t('Recevoir un lien')}</button>
        </form>
      )}
      <Link to="/connexion" className="block text-sm link">{t('Retour à la connexion')}</Link>
    </section>
  );
}
