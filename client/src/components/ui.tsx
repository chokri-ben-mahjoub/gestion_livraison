import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import { translateError } from '../i18n';

export const buttonClass =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-linear-to-r from-brand-600 to-brand-500 px-5 py-2.5 font-semibold text-white shadow-lg shadow-brand-600/25 transition hover:from-brand-700 hover:to-brand-600 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-55';

export const secondaryButtonClass =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-surface px-4 py-2 text-sm font-semibold text-slate-700 shadow-xs transition hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-55';

const inputClass =
  'w-full rounded-xl border border-slate-200 bg-surface px-3.5 py-2.5 shadow-xs transition placeholder:text-slate-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15 focus:outline-none';

export function Field({ label, ...props }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-semibold text-slate-700">{label}</span>
      <input {...props} className={inputClass} />
    </label>
  );
}

export function Select({ label, children, ...props }: { label: string } & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-semibold text-slate-700">{label}</span>
      <select {...props} className={inputClass}>{children}</select>
    </label>
  );
}

export function ErrorMessage({ children }: { children: ReactNode }) {
  return children ? (
    <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
      {typeof children === 'string' ? translateError(children) : children}
    </p>
  ) : null;
}

export function Avatar({ name }: { name: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
  return (
    <span aria-hidden="true"
      className="grid size-10 shrink-0 place-items-center rounded-full bg-linear-to-br from-brand-500 to-sky-500 text-sm font-bold text-white">
      {initials}
    </span>
  );
}
