import { useMutation } from '@tanstack/react-query';
import { request } from '../api';
import { ErrorMessage, secondaryButtonClass } from './ui';
import { t } from '../i18n';

export default function ResendVerification({ email }: { email: string }) {
  const send = useMutation({ mutationFn: () => request('/auth/verify/resend', { email }) });
  return (
    <div className="space-y-2">
      <ErrorMessage>{send.error?.message}</ErrorMessage>
      {send.isSuccess ? (
        <p role="status" className="text-sm text-slate-600">{t('Si ce compte attend une confirmation, un lien a été envoyé. Patientez deux minutes avant une nouvelle demande.')}</p>
      ) : (
        <button type="button" className={secondaryButtonClass} disabled={send.isPending} onClick={() => send.mutate()}>{t('Renvoyer le lien')}</button>
      )}
    </div>
  );
}
