import { locale, t } from '../i18n';
import { useState } from 'react';

// Une seule série : bleu de référence, sans légende (le titre la nomme).
const BAR = '#6236e8';

const short = (day: string) =>
  new Date(`${day}T00:00:00`).toLocaleDateString(locale, { day: '2-digit', month: '2-digit' });

export default function DailyChart({ title, points, max }: {
  title: string;
  points: { day: string; value: number }[];
  max: number;
}) {
  const [active, setActive] = useState<number | null>(null);
  const top = Math.max(max, 1);
  const total = points.reduce((sum, p) => sum + p.value, 0);
  const current = active === null ? null : points[active];

  return (
    <figure className="card">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold">{title}</span>
        <span className="text-sm text-slate-600" aria-live="polite">
          {current ? `${short(current.day)} : ${current.value}` : t('Total : {n}', { n: total })}
        </span>
      </figcaption>
      <p className="mt-3 text-xs text-slate-500">{top}</p>
      <div className="flex h-32 items-stretch border-t border-b border-t-slate-100 border-b-slate-300"
        onMouseLeave={() => setActive(null)}>
        {points.map((point, index) => (
          // La colonne entière est la zone de survol, plus large que la barre.
          <button key={point.day} type="button" aria-label={`${short(point.day)} : ${point.value}`}
            className={`flex min-w-0 flex-1 items-end justify-center px-px ${active === index ? 'bg-slate-100' : ''}`}
            onMouseEnter={() => setActive(index)} onFocus={() => setActive(index)} onBlur={() => setActive(null)}
            onClick={() => setActive(index)}>
            <span className="block w-full max-w-6 rounded-t"
              style={{ height: `${(point.value / top) * 100}%`, backgroundColor: BAR }} />
          </button>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-slate-500">
        <span>{points[0] && short(points[0].day)}</span>
        <span>{points.at(-1) && short(points.at(-1)!.day)}</span>
      </div>
    </figure>
  );
}
