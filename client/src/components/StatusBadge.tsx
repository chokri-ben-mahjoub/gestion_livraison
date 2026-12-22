import { statusInfo, type Status } from '../orders';

export default function StatusBadge({ status }: { status: Status }) {
  const { label, badge } = statusInfo[status];
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${badge}`}>{label}</span>;
}
