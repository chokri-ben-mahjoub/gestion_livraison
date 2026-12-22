import qrcode from 'qrcode-generator';
import { useMemo } from 'react';
import { t } from '../i18n';

/** Adresse publique de suivi encodée dans les QR codes. */
export const trackingUrl = (trackingNumber: string) => `${window.location.origin}/suivi/${trackingNumber}`;

// Dessiné en SVG : net à l'écran comme à l'impression, sans service externe.
export default function QrCode({ value, className }: { value: string; className?: string }) {
  const { size, path } = useMemo(() => {
    const code = qrcode(0, 'M');
    code.addData(value);
    code.make();
    const count = code.getModuleCount();
    let d = '';
    for (let row = 0; row < count; row += 1) {
      for (let col = 0; col < count; col += 1) {
        if (code.isDark(row, col)) d += `M${col} ${row}h1v1h-1z`;
      }
    }
    return { size: count, path: d };
  }, [value]);

  // La marge blanche autour du code est nécessaire à sa lecture.
  return (
    <svg viewBox={`-3 -3 ${size + 6} ${size + 6}`} role="img" aria-label={t('QR code de suivi')}
      shapeRendering="crispEdges" className={className}>
      <rect x="-3" y="-3" width={size + 6} height={size + 6} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
