import { useMutation } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router';
import { request } from '../api';
import { buttonClass, ErrorMessage } from '../components/ui';
import { t } from '../i18n';

export default function Verification() {
  const token = useLocation().hash.slice(1);
  // Confirmation par un bouton : un antivirus qui ouvre les liens ne valide rien à votre place.
  const confirm = useMutation({ mutationFn: () => request('/auth/verify', { token }) });

  return (
    <section className="auth-card space-y-4">
      <h1 className="page-title">{t('Confirmation de l’adresse e-mail')}</h1>
      {confirm.isSuccess ? (
        <>
          <p role="status">{t('Votre adresse est confirmée.')}</p>
          <Link to="/connexion" className={buttonClass}>{t('Se connecter')}</Link>
        </>
      ) : !token ? (
        <p>{t('Ce lien est incomplet. Connectez-vous pour en recevoir un nouveau.')}</p>
      ) : (
        <>
          <ErrorMessage>{confirm.error?.message}</ErrorMessage>
          {confirm.error ? (
            <p className="text-sm text-slate-600">
              <Link to="/connexion" className="link">{t('Connectez-vous')}</Link>{' '}{t(': si votre adresse n’est pas encore confirmée, vous pourrez demander un nouveau lien.')}</p>
          ) : (
            <button className={`${buttonClass} w-full`} disabled={confirm.isPending} onClick={() => confirm.mutate()}>{t('Confirmer mon adresse')}</button>
          )}
        </>
      )}
    </section>
  );
}
