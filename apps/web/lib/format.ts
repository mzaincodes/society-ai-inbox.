export function pkr(n: number | null | undefined) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return `PKR ${Number(n).toLocaleString('en-PK')}`;
}

export function lac(n: number | null | undefined) {
  if (n === null || n === undefined) return '—';
  if (n >= 10_000_000) return `${+(n / 10_000_000).toFixed(2)} crore`;
  if (n >= 100_000) return `${+(n / 100_000).toFixed(2)} lac`;
  return n.toLocaleString('en-PK');
}

export function timeAgo(iso: string | Date) {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.round(s / 86400)}d ago`;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function dateTime(iso: string | Date | null | undefined) {
  if (!iso) return '—';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function date(iso: string | null | undefined) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export const humanize = (s: string) => s.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());

export const STATUS_META: Record<string, { label: string; tone: 'ok' | 'warn' | 'danger' | 'info' | 'neutral' | 'primary' }> = {
  processing: { label: 'AI processing', tone: 'info' },
  needs_review: { label: 'Needs review', tone: 'primary' },
  needs_info: { label: 'Awaiting info', tone: 'warn' },
  completed: { label: 'Completed', tone: 'ok' },
  rejected: { label: 'Rejected', tone: 'neutral' },
  failed: { label: 'Failed', tone: 'danger' },
  draft: { label: 'Draft', tone: 'primary' },
  approved: { label: 'Approved', tone: 'ok' },
  superseded: { label: 'Superseded', tone: 'neutral' },
};

export const DEPT_TONE: Record<string, string> = {
  sales: 'bg-blue-50 text-blue-800 ring-blue-200',
  finance: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  recovery: 'bg-amber-50 text-amber-800 ring-amber-200',
  customer_service: 'bg-rose-50 text-rose-800 ring-rose-200',
  marketing: 'bg-violet-50 text-violet-800 ring-violet-200',
  transfer_possession: 'bg-cyan-50 text-cyan-800 ring-cyan-200',
};

export const DEPT_LABEL: Record<string, string> = {
  sales: 'Sales',
  finance: 'Finance',
  recovery: 'Recovery',
  customer_service: 'Customer Service',
  marketing: 'Marketing & Leads',
  transfer_possession: 'Transfer & Possession',
};
