import { useMutation } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { useAuth } from '../auth';
import NewPasswordFields, { readPasswordForm } from '../components/NewPasswordFields';
import { buttonClass, ErrorMessage, Field } from '../components/ui';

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
    <section className="mx-auto max-w-sm space-y-4">
      <h1 className="text-2xl font-bold">Mon compte</h1>
      <p className="break-words text-slate-600">{session!.user.fullName} · {session!.user.email}</p>
      <form onSubmit={submit} className="space-y-4">
        <h2 className="font-semibold">Changer de mot de passe</h2>
        <ErrorMessage>{save.error?.message}</ErrorMessage>
        {save.isSuccess && (
          <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">
            Mot de passe modifié. Vos autres appareils ont été déconnectés.
          </p>
        )}
        <Field label="Mot de passe actuel" name="currentPassword" type="password" autoComplete="current-password" required />
        <NewPasswordFields />
        <button className={`${buttonClass} w-full`} disabled={save.isPending}>Enregistrer</button>
      </form>
    </section>
  );
}
