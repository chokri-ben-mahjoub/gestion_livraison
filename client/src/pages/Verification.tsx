import { useMutation } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router';
import { request } from '../api';
import { buttonClass, ErrorMessage } from '../components/ui';

export default function Verification() {
  const token = useLocation().hash.slice(1);
  // Confirmation par un bouton : un antivirus qui ouvre les liens ne valide rien à votre place.
  const confirm = useMutation({ mutationFn: () => request('/auth/verify', { token }) });

  return (
    <section className="mx-auto max-w-sm space-y-4">
      <h1 className="text-2xl font-bold">Confirmation de l’adresse e-mail</h1>
      {confirm.isSuccess ? (
        <>
          <p role="status">Votre adresse est confirmée.</p>
          <Link to="/connexion" className={buttonClass}>Se connecter</Link>
        </>
      ) : !token ? (
        <p>Ce lien est incomplet. Connectez-vous pour en recevoir un nouveau.</p>
      ) : (
        <>
          <ErrorMessage>{confirm.error?.message}</ErrorMessage>
          {confirm.error ? (
            <p className="text-sm text-slate-600">
              <Link to="/connexion" className="text-indigo-700 underline">Connectez-vous</Link> : si votre adresse
              n’est pas encore confirmée, vous pourrez demander un nouveau lien.
            </p>
          ) : (
            <button className={`${buttonClass} w-full`} disabled={confirm.isPending} onClick={() => confirm.mutate()}>
              Confirmer mon adresse
            </button>
          )}
        </>
      )}
    </section>
  );
}
