import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../api';
import { useAuth } from '../auth';
import ResendVerification from '../components/ResendVerification';
import { buttonClass, ErrorMessage, Field } from '../components/ui';
import { t } from '../i18n';

export default function Connexion() {
  const { signIn } = useAuth();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [unverified, setUnverified] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setUnverified('');
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await signIn(values);
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof ApiError && e.code === 'email_non_verifie') setUnverified(String(values.email));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="auth-card space-y-4">
      <h1 className="page-title">{t('Connexion')}</h1>
      <ErrorMessage>{error}</ErrorMessage>
      {unverified && <ResendVerification key={unverified} email={unverified} />}
      <Field label={t('Adresse e-mail')} name="email" type="email" autoComplete="email" required />
      <Field label={t('Mot de passe')} name="password" type="password" autoComplete="current-password" required />
      <button className={`${buttonClass} w-full`} disabled={busy}>{t('Se connecter')}</button>
      <Link to="/mot-de-passe-oublie" className="block text-sm link">{t('Mot de passe oublié ?')}</Link>
      <p className="text-sm text-slate-600">{t('Pas encore de compte ?')}{' '}<Link to="/inscription" className="link">{t('Inscrire mon entreprise')}</Link>
      </p>
    </form>
  );
}
