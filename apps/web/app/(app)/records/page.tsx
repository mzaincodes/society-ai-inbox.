'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Database, ExternalLink } from 'lucide-react';
import { useApi } from '@/lib/api';
import { DEPT_LABEL, DEPT_TONE, date, lac } from '@/lib/format';
import { Badge, Card, EmptyState, Skeleton, Tabs, cx } from '@/components/ui';
import { PageHeader } from '@/components/shell';

type Col = { key: string; label: string; render?: (r: any) => React.ReactNode; num?: boolean };
const money = (k: string) => (r: any) => (r[k] != null ? lac(r[k]) : '—');
const d = (k: string) => (r: any) => date(r[k]);

const COLUMNS: Record<string, Col[]> = {
  Booking: [
    { key: 'plotId', label: 'Plot', num: true },
    { key: 'clientName', label: 'Client' },
    { key: 'clientPhone', label: 'Phone', num: true },
    { key: 'totalPrice', label: 'Price', render: money('totalPrice'), num: true },
    { key: 'tokenAmount', label: 'Token', render: (r) => `${lac(r.tokenAmount)}${r.tokenMethod ? ` · ${r.tokenMethod}` : ''}`, num: true },
    { key: 'planMonths', label: 'Plan', render: (r) => (r.planMonths ? `${r.planMonths} mo · ${lac(r.monthlyInstallment)}/mo` : 'Full payment') },
    { key: 'dealer', label: 'Dealer', render: (r) => [r.dealer?.name, r.dealerAgentName].filter(Boolean).join(' · ') || '—' },
  ],
  PaymentRecord: [
    { key: 'plotId', label: 'Plot', num: true },
    { key: 'payerName', label: 'Payer' },
    { key: 'amount', label: 'Amount', render: money('amount'), num: true },
    { key: 'depositDate', label: 'Deposited', render: d('depositDate') },
    { key: 'method', label: 'Method' },
    { key: 'bank', label: 'Bank' },
    { key: 'reference', label: 'Reference', num: true },
  ],
  FinanceQuery: [
    { key: 'plotId', label: 'Plot', num: true },
    { key: 'queryType', label: 'Type', render: (r) => r.queryType.replace(/_/g, ' ') },
    { key: 'claimedPaymentDate', label: 'Claimed paid', render: d('claimedPaymentDate') },
    { key: 'description', label: 'Description' },
    { key: 'lateFeeWaived', label: 'Late fee', render: (r) => (r.lateFeeWaived ? <Badge tone="ok">Waived</Badge> : <Badge>Unchanged</Badge>) },
  ],
  RecoveryCase: [
    { key: 'plotId', label: 'Plot', num: true },
    { key: 'ownerName', label: 'Owner' },
    { key: 'overdueCount', label: 'Overdue', num: true },
    { key: 'overdueAmount', label: 'Amount', render: money('overdueAmount'), num: true },
    { key: 'promises', label: 'Promises', render: (r) => r.promises?.map((p: any) => `${lac(p.amount)} by ${date(p.dueDate)}${p.isApproximate ? ' (approx.)' : ''}`).join(' · ') || '—' },
  ],
  Complaint: [
    { key: 'category', label: 'Category', render: (r) => <Badge tone="danger">{r.category.replace(/_/g, ' ')}</Badge> },
    { key: 'location', label: 'Location', render: (r) => r.location ?? r.plotId ?? '—' },
    { key: 'description', label: 'Description' },
    { key: 'reportedSince', label: 'Since', render: d('reportedSince') },
    { key: 'priority', label: 'Priority' },
    { key: 'status', label: 'Status', render: (r) => <Badge tone={r.status === 'resolved' ? 'ok' : 'warn'}>{r.status}</Badge> },
  ],
  Lead: [
    { key: 'name', label: 'Name' },
    { key: 'phone', label: 'Phone', num: true },
    { key: 'source', label: 'Source', render: (r) => r.source?.replace(/_/g, ' ') ?? '—' },
    { key: 'want', label: 'Looking for', render: (r) => [r.sizeMarla && `${r.sizeMarla} marla`, r.blockPreference && `Block ${r.blockPreference}`].filter(Boolean).join(', ') || '—' },
    { key: 'budget', label: 'Budget', render: (r) => (r.budgetMax ? (r.budgetMin && r.budgetMin !== r.budgetMax ? `${lac(r.budgetMin)} – ${lac(r.budgetMax)}` : lac(r.budgetMax)) : '—'), num: true },
    { key: 'callbackRequested', label: 'Callback', render: (r) => (r.callbackRequested ? <Badge tone="info">Requested</Badge> : '—') },
    { key: 'status', label: 'Status', render: (r) => <Badge tone="primary">{r.status}</Badge> },
  ],
  TransferRequest: [
    { key: 'plotId', label: 'Plot', num: true },
    { key: 'fromOwnerName', label: 'From' },
    { key: 'toPersonName', label: 'To' },
    { key: 'toPersonCnic', label: 'CNIC', num: true },
    { key: 'status', label: 'Status', render: (r) => <Badge tone="info">{r.status}</Badge> },
  ],
  PossessionRequest: [
    { key: 'plotId', label: 'Plot', num: true },
    { key: 'ownerName', label: 'Owner' },
    { key: 'requestedDate', label: 'Requested', render: d('requestedDate') },
    { key: 'duesCleared', label: 'Dues cleared', render: (r) => (r.duesCleared ? <Badge tone="ok">Yes</Badge> : <Badge tone="warn">No</Badge>) },
    { key: 'status', label: 'Status', render: (r) => <Badge tone="info">{r.status}</Badge> },
  ],
};

export default function RecordsPage() {
  const { data: meta } = useApi<any>('/meta');
  const { data: counts } = useApi<Record<string, number>>('/records/summary', { refreshInterval: 5000 });
  const [type, setType] = useState('Booking');
  const { data: rows, isLoading } = useApi<any[]>(`/records/${type}`, { refreshInterval: 5000 });
  const def = meta?.recordTypes?.[type];

  return (
    <>
      <PageHeader title="Department records" subtitle="Approved records only — written to each department when a staff member approves an AI draft." />
      <div className="mb-4">
        <Tabs
          value={type}
          onChange={setType}
          items={Object.keys(COLUMNS).map((k) => ({ value: k, label: meta?.recordTypes?.[k]?.label ?? k, count: counts?.[k] }))}
        />
      </div>
      <Card className="overflow-hidden">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          {def && <span className={cx('rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset', DEPT_TONE[def.department])}>{DEPT_LABEL[def.department]}</span>}
          <h2 className="text-sm font-semibold">{def?.label ?? type}</h2>
          <span className="num text-xs text-muted">{rows?.length ?? 0} records</span>
        </div>
        {isLoading && !rows ? (
          <div className="space-y-2 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10" />)}</div>
        ) : !rows?.length ? (
          <EmptyState icon={<Database className="size-5" />} title="No approved records yet">Approve a draft from the inbox and it appears here.</EmptyState>
        ) : (
          <div className="overflow-x-auto scroll-thin">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface-2 text-xs text-muted">
                <tr>
                  {COLUMNS[type].map((c) => <th key={c.key} scope="col" className="px-4 py-2.5 font-medium whitespace-nowrap">{c.label}</th>)}
                  <th scope="col" className="px-4 py-2.5 font-medium whitespace-nowrap">Approved</th>
                  <th scope="col" className="px-4 py-2.5"><span className="sr-only">Source</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-surface-2">
                    {COLUMNS[type].map((c) => (
                      <td key={c.key} className={cx('px-4 py-2.5 align-top', c.num && 'num whitespace-nowrap', c.key === 'description' && 'max-w-sm')}>
                        {c.render ? c.render(r) : (r[c.key] ?? '—')}
                      </td>
                    ))}
                    <td className="px-4 py-2.5 text-xs whitespace-nowrap text-muted">{date(r.createdAt)}</td>
                    <td className="px-4 py-2.5 text-right">
                      {r.sourceMessageId && r.sourceMessageId !== 'seed' ? (
                        <Link href={`/messages/${r.sourceMessageId}`} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">Source <ExternalLink className="size-3" aria-hidden /></Link>
                      ) : <span className="text-xs text-muted">seed</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
