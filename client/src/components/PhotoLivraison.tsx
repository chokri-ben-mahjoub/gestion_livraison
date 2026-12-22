import { useMutation, useQueryClient } from '@tanstack/react-query';
import { authRequest } from '../api';
import { ErrorMessage, secondaryButtonClass } from './ui';
import { t } from '../i18n';

/** Réduit la photo du téléphone (plusieurs Mo) avant l'envoi. */
async function compress(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(t('Format de photo non reconnu.'));
  });
  for (const [side, quality] of [[1280, 0.7], [1024, 0.6], [800, 0.5]]) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality));
    if (blob && blob.size <= 500_000) return blob;
  }
  throw new Error(t('Photo trop lourde.'));
}

export default function PhotoLivraison({ orderId, hasPhoto, delivered }: {
  orderId: string;
  hasPhoto: boolean;
  delivered: boolean;
}) {
  const queryClient = useQueryClient();
  const send = useMutation({
    mutationFn: async (file: File) => authRequest(`/courses/${orderId}/photo`, await compress(file)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['courses'] }),
  });

  return (
    <div className="space-y-2">
      <ErrorMessage>{send.error?.message}</ErrorMessage>
      {hasPhoto && <p role="status" className="text-sm font-semibold text-green-700">{t('✓ Photo enregistrée')}</p>}
      {!(hasPhoto && delivered) && (
        <label className={`${secondaryButtonClass} w-full cursor-pointer focus-within:ring-2 focus-within:ring-brand-500`}>
          {send.isPending ? t('Envoi de la photo…') : hasPhoto ? t('Reprendre la photo') : t('Photo de la livraison')}
          {/* capture : ouvre directement l'appareil photo sur téléphone. */}
          <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={send.isPending}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) send.mutate(file);
            }} />
        </label>
      )}
    </div>
  );
}
