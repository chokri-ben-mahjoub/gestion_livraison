import { statusInfo, type Status } from '../orders';

export default function StatusBadge({ status }: { status: Status }) {
  const { label, badge } = statusInfo[status];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${badge}`}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}
