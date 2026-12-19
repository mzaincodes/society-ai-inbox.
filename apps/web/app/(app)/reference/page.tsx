'use client';
import { useState } from 'react';
import { Building2, Search } from 'lucide-react';
import { useApi } from '@/lib/api';
import { lac, pkr, date } from '@/lib/format';
import { Badge, Card, EmptyState, Input, JsonBlock, Modal, Select, Skeleton, Tabs, cx } from '@/components/ui';
import { PageHeader } from '@/components/shell';

export default function ReferencePage() {
  const [tab, setTab] = useState<'plots' | 'people' | 'dealers'>('plots');
  const [block, setBlock] = useState('');
  const [status, setStatus] = useState('');
  const [size, setSize] = useState('');
  const [q, setQ] = useState('');
  const [plot, setPlot] = useState<string | null>(null);
  const p = new URLSearchParams({ ...(block && { block }), ...(status && { status }), ...(size && { size }), ...(q && { q }) });
  const { data: plots, isLoading } = useApi<any[]>(tab === 'plots' ? `/reference/plots?${p}` : null);
  const { data: people } = useApi<any[]>(tab === 'people' ? `/reference/people${q ? `?q=${encodeURIComponent(q)}` : ''}` : null);
  const { data: dealers } = useApi<any[]>(tab === 'dealers' ? '/reference/dealers' : null);
  const { data: detail } = useApi<any>(plot ? `/reference/plots/${plot}` : null);

  return (
    <>
      <PageHeader title="Plots & people" subtitle="The reference data the agent's tools look up before drafting a record." />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={tab} onChange={setTab} items={[{ value: 'plots', label: 'Plots' }, { value: 'people', label: 'Owners & clients' }, { value: 'dealers', label: 'Dealers' }]} />
        {tab !== 'dealers' && (
          <div className="relative w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <Input className="pl-9" placeholder={tab === 'plots' ? 'Plot id e.g. A-118' : 'Name or phone'} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
          </div>
        )}
        {tab === 'plots' && (
          <>
            <Select className="w-32" value={block} onChange={(e) => setBlock(e.target.value)} aria-label="Block">
              <option value="">All blocks</option>
              {['A', 'B', 'C', 'D', 'E'].map((b) => <option key={b} value={b}>Block {b}</option>)}
            </Select>
            <Select className="w-36" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
              <option value="">Any status</option>
              <option value="available">Available</option>
              <option value="booked">Booked</option>
              <option value="sold">Sold</option>
            </Select>
            <Select className="w-32" value={size} onChange={(e) => setSize(e.target.value)} aria-label="Size">
              <option value="">Any size</option>
              {[5, 8, 10, 20].map((s) => <option key={s} value={s}>{s === 20 ? '1 kanal' : `${s} marla`}</option>)}
            </Select>
          </>
        )}
      </div>

      <Card className="overflow-hidden">
        {tab === 'plots' &&
          (isLoading && !plots ? (
            <div className="space-y-2 p-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-9" />)}</div>
          ) : !plots?.length ? (
            <EmptyState icon={<Building2 className="size-5" />} title="No plots match" />
          ) : (
            <div className="max-h-[70vh] overflow-auto scroll-thin">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-surface-2 text-xs text-muted">
                  <tr>{['Plot', 'Size', 'Status', 'List price', 'Owner', 'Overdue', 'Late fees'].map((h) => <th key={h} scope="col" className="px-4 py-2.5 font-medium">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {plots.map((r) => (
                    <tr key={r.id} className="cursor-pointer hover:bg-surface-2" onClick={() => setPlot(r.id)}>
                      <td className="num px-4 py-2 font-medium text-primary">{r.id}</td>
                      <td className="px-4 py-2">{r.sizeMarla === 20 ? '1 kanal' : `${r.sizeMarla} marla`}{r.category === 'commercial' && <Badge className="ml-1.5">commercial</Badge>}</td>
                      <td className="px-4 py-2"><Badge tone={r.status === 'available' ? 'ok' : r.status === 'booked' ? 'info' : 'neutral'} dot>{r.status}</Badge></td>
                      <td className="num px-4 py-2">{lac(r.price)}</td>
                      <td className="px-4 py-2">{r.owner?.name ?? <span className="text-muted">—</span>}</td>
                      <td className={cx('num px-4 py-2', r.overdueCount ? 'font-medium text-danger' : 'text-muted')}>{r.overdueCount ? `${r.overdueCount} · ${lac(r.overdueAmount)}` : '—'}</td>
                      <td className="num px-4 py-2 text-muted">{r.lateFeesOutstanding ? pkr(r.lateFeesOutstanding) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        {tab === 'people' && (
          <div className="max-h-[70vh] overflow-auto scroll-thin">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-surface-2 text-xs text-muted"><tr>{['Name', 'Phone', 'CNIC', 'Plots'].map((h) => <th key={h} scope="col" className="px-4 py-2.5 font-medium">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {(people ?? []).map((r) => (
                  <tr key={r.id}><td className="px-4 py-2 font-medium">{r.name}</td><td className="num px-4 py-2">{r.phone}</td><td className="num px-4 py-2 text-muted">{r.cnic ?? '—'}</td><td className="num px-4 py-2">{r.ownerships.map((o: any) => o.plotId).join(', ') || '—'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {tab === 'dealers' && (
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-2 text-xs text-muted"><tr>{['Agency', 'Agents', 'Phone', 'Bookings'].map((h) => <th key={h} scope="col" className="px-4 py-2.5 font-medium">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">
              {(dealers ?? []).map((r) => (
                <tr key={r.id}><td className="px-4 py-2 font-medium">{r.name}</td><td className="px-4 py-2">{r.agents.join(', ')}</td><td className="num px-4 py-2">{r.phone}</td><td className="num px-4 py-2">{r._count.bookings}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Modal open={!!plot} onClose={() => setPlot(null)} title={`Plot ${plot ?? ''}`} wide>
        {!detail ? (
          <Skeleton className="h-40" />
        ) : (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Info label="Size" value={`${detail.sizeMarla} marla`} />
              <Info label="Status" value={detail.status} />
              <Info label="List price" value={lac(detail.listPrice)} />
              <Info label="Owner" value={detail.owner?.name ?? '—'} />
            </div>
            {detail.ledger?.found && (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Info label="Monthly installment" value={pkr(detail.ledger.monthlyInstallment)} />
                  <Info label="Paid" value={`${detail.ledger.paidCount} / ${detail.ledger.totalInstallments}`} />
                  <Info label="Overdue" value={`${detail.ledger.overdueCount} · ${pkr(detail.ledger.overdueAmount)}`} danger={detail.ledger.overdueCount > 0} />
                  <Info label="Late fees outstanding" value={pkr(detail.ledger.lateFeesOutstanding)} />
                </div>
                {detail.ledger.wronglyChargedLateFees?.length > 0 && (
                  <div className="rounded-lg bg-warn-soft p-3 text-amber-900">
                    <p className="font-medium">Late fee charged by mistake</p>
                    {detail.ledger.wronglyChargedLateFees.map((w: any) => <p key={w.installmentId} className="text-xs">{w.reason}</p>)}
                  </div>
                )}
                <div>
                  <p className="mb-1.5 text-xs font-semibold text-muted uppercase">Recent installments</p>
                  <table className="w-full text-left text-xs">
                    <thead className="text-muted"><tr>{['#', 'Due', 'Amount', 'Deposited', 'Posted', 'Late fee'].map((h) => <th key={h} className="py-1 pr-3 font-medium">{h}</th>)}</tr></thead>
                    <tbody>
                      {detail.ledger.recentInstallments.map((i: any) => (
                        <tr key={i.seq} className="border-t border-line">
                          <td className="num py-1 pr-3">{i.seq}</td><td className="py-1 pr-3">{date(i.dueDate)}</td><td className="num py-1 pr-3">{pkr(i.amount)}</td>
                          <td className={cx('py-1 pr-3', !i.paid && 'text-danger')}>{i.paid ? date(i.depositDate) : 'Unpaid'}</td><td className="py-1 pr-3">{date(i.postedDate)}</td>
                          <td className="num py-1 pr-3">{i.lateFee ? `${pkr(i.lateFee)}${i.lateFeeWaived ? ' (waived)' : ''}` : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            <details><summary className="cursor-pointer text-xs text-muted">Raw tool output (get_plot)</summary><JsonBlock value={detail} className="mt-2" /></details>
          </div>
        )}
      </Modal>
    </>
  );
}

function Info({ label, value, danger }: { label: string; value: React.ReactNode; danger?: boolean }) {
  return (
    <div className="rounded-lg border border-line p-2.5">
      <p className="text-[11px] text-muted">{label}</p>
      <p className={cx('num mt-0.5 font-medium', danger && 'text-danger')}>{value}</p>
    </div>
  );
}
