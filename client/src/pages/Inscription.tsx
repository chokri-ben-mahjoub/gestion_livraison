import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { request, type Plan } from '../api';
import ResendVerification from '../components/ResendVerification';
import { buttonClass, ErrorMessage, Field } from '../components/ui';
import { locale, t } from '../i18n';

const euros = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const limit = (value: number | null, noun: string) =>
  value === null ? t(`${noun} illimités`) : `${value.toLocaleString(locale)} ${t(noun)}`;

export default function Inscription() {
  const [sentTo, setSentTo] = useState('');
  const [plans, setPlans] = useState<Plan[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    request<Plan[]>('/plans').then(setPlans, (e: Error) => setError(e.message));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { email } = await request<{ email: string }>('/auth/register',
        Object.fromEntries(new FormData(event.currentTarget)));
      setSentTo(email);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  if (sentTo) {
    return (
      <section className="auth-card space-y-4">
        <h1 className="page-title">{t('Vérifiez votre boîte mail')}</h1>
        <p className="break-words">{t('Un lien de confirmation valable 24 heures a été envoyé à')}{' '}<strong>{sentTo}</strong>{t('. Ouvrez-le pour activer votre compte. Pensez à regarder dans les courriers indésirables.')}</p>
        <ResendVerification email={sentTo} />
        <p className="text-sm text-slate-600">{t('Adresse erronée ?')}{' '}<button type="button" className="link"
            onClick={() => { setSentTo(''); setBusy(false); }}>{t('Recommencer l’inscription')}</button>
        </p>
        <Link to="/connexion" className="block text-sm link">{t('Aller à la connexion')}</Link>
      </section>
    );
  }

  return (
    <form onSubmit={submit} className="auth-card max-w-3xl space-y-5">
      <h1 className="page-title">{t('Inscrire mon entreprise')}</h1>
      <ErrorMessage>{error}</ErrorMessage>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('Nom de l’entreprise')} name="companyName" autoComplete="organization" required />
        <Field label={t('Votre nom complet')} name="fullName" autoComplete="name" required />
        <Field label={t('Adresse e-mail')} name="email" type="email" autoComplete="email" required />
        <Field label={t('Mot de passe (10 caractères minimum)')} name="password" type="password"
          autoComplete="new-password" minLength={10} required />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t('Plan (14 jours d’essai)')}</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {plans.map((plan, index) => (
            <label key={plan.code}
              className="cursor-pointer rounded-xl border border-slate-300 bg-surface p-4 has-checked:border-brand-600 has-checked:ring-2 has-checked:ring-brand-200">
              <input type="radio" name="planCode" value={plan.code} defaultChecked={index === 0} className="me-2" />
              <span className="font-semibold">{plan.name}</span>
              <p className="mt-2 text-xl font-bold">{euros.format(Number(plan.priceMonthly))}<span className="text-sm font-normal">{' '}{t('/ mois')}</span></p>
              <p className="text-sm text-slate-600">{limit(plan.maxDrivers, 'livreurs')}</p>
              <p className="text-sm text-slate-600">
                {plan.maxOrdersPerMonth === null ? t('Commandes illimitées') : t('{n} commandes / mois', { n: plan.maxOrdersPerMonth.toLocaleString(locale) })}
              </p>
            </label>
          ))}
        </div>
      </fieldset>
      <button className={`${buttonClass} w-full sm:w-auto`} disabled={busy || plans.length === 0}>{t('Créer mon compte')}</button>
      <p className="text-sm text-slate-600">{t('Déjà inscrit ?')}{' '}<Link to="/connexion" className="link">{t('Se connecter')}</Link>
      </p>
    </form>
  );
}
