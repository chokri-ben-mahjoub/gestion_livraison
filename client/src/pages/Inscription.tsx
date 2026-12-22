import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { request, type Plan } from '../api';
import ResendVerification from '../components/ResendVerification';
import { buttonClass, ErrorMessage, Field } from '../components/ui';

const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const limit = (value: number | null, noun: string) =>
  value === null ? `${noun} illimités` : `${value.toLocaleString('fr-FR')} ${noun}`;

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
      <section className="mx-auto max-w-sm space-y-4">
        <h1 className="text-2xl font-bold">Vérifiez votre boîte mail</h1>
        <p className="break-words">
          Un lien de confirmation valable 24 heures a été envoyé à <strong>{sentTo}</strong>.
          Ouvrez-le pour activer votre compte. Pensez à regarder dans les courriers indésirables.
        </p>
        <ResendVerification email={sentTo} />
        <p className="text-sm text-slate-600">
          Adresse erronée ? <button type="button" className="text-indigo-700 underline"
            onClick={() => { setSentTo(''); setBusy(false); }}>Recommencer l’inscription</button>
        </p>
        <Link to="/connexion" className="block text-sm text-indigo-700 underline">Aller à la connexion</Link>
      </section>
    );
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-2xl space-y-5">
      <h1 className="text-2xl font-bold">Inscrire mon entreprise</h1>
      <ErrorMessage>{error}</ErrorMessage>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nom de l’entreprise" name="companyName" autoComplete="organization" required />
        <Field label="Votre nom complet" name="fullName" autoComplete="name" required />
        <Field label="Adresse e-mail" name="email" type="email" autoComplete="email" required />
        <Field label="Mot de passe (10 caractères minimum)" name="password" type="password"
          autoComplete="new-password" minLength={10} required />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Plan (14 jours d’essai)</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {plans.map((plan, index) => (
            <label key={plan.code}
              className="cursor-pointer rounded-xl border border-slate-300 bg-white p-4 has-checked:border-indigo-600 has-checked:ring-2 has-checked:ring-indigo-200">
              <input type="radio" name="planCode" value={plan.code} defaultChecked={index === 0} className="mr-2" />
              <span className="font-semibold">{plan.name}</span>
              <p className="mt-2 text-xl font-bold">{euros.format(Number(plan.priceMonthly))}<span className="text-sm font-normal"> / mois</span></p>
              <p className="text-sm text-slate-600">{limit(plan.maxDrivers, 'livreurs')}</p>
              <p className="text-sm text-slate-600">
                {plan.maxOrdersPerMonth === null ? 'Commandes illimitées' : `${plan.maxOrdersPerMonth.toLocaleString('fr-FR')} commandes / mois`}
              </p>
            </label>
          ))}
        </div>
      </fieldset>
      <button className={`${buttonClass} w-full sm:w-auto`} disabled={busy || plans.length === 0}>Créer mon compte</button>
      <p className="text-sm text-slate-600">
        Déjà inscrit ? <Link to="/connexion" className="text-indigo-700 underline">Se connecter</Link>
      </p>
    </form>
  );
}
