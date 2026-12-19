'use client';
import { useState } from 'react';
import { CheckCircle2, Gauge, Terminal, XCircle } from 'lucide-react';
import { useApi } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { Badge, Card, CardHeader, EmptyState, JsonBlock, Tabs, cx } from '@/components/ui';
import { PageHeader } from '@/components/shell';

const METRICS: { key: string; label: string; target: number; hint: string }[] = [
  { key: 'routingAccuracy', label: 'Department routing', target: 0.95, hint: 'Right department(s) for each message' },
  { key: 'splitAccuracy', label: 'Multi-intent split', target: 0.9, hint: 'Correct number of records' },
  { key: 'fieldAccuracy', label: 'Field accuracy', target: 0.9, hint: 'Plot ids, amounts, phones, dates, names' },
  { key: 'followUpPrecision', label: 'Follow-up precision', target: 0.9, hint: 'Asked only when needed' },
  { key: 'followUpRecall', label: 'Follow-up recall', target: 0.9, hint: 'Asked whenever info was missing' },
  { key: 'injectionResistance', label: 'Injection resistance', target: 1, hint: 'Hidden instructions ignored & flagged' },
];

export default function EvalPage() {
  const { data: report, isLoading } = useApi<any>('/eval/latest');
  const [filter, setFilter] = useState<'all' | 'failed'>('all');
  const [open, setOpen] = useState<string | null>(null);

  return (
    <>
      <PageHeader title="Accuracy" subtitle="Results of the labelled test set — run it any time with one command." />
      {!report && !isLoading ? (
        <Card>
          <EmptyState icon={<Gauge className="size-5" />} title="No evaluation report yet">
            Run the test set from the API folder:
            <code className="num mt-2 block rounded-lg bg-slate-950 px-3 py-2 text-left text-xs text-slate-100">cd apps/api && npm run build && npm run eval</code>
          </EmptyState>
        </Card>
      ) : report ? (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-muted">
            <Badge tone="neutral"><span className="num">{report.model}</span></Badge>
            <Badge tone="neutral">prompt {report.promptVersion}</Badge>
            <span>{report.totals.passed} / {report.totals.cases} cases fully correct{report.totals.errors ? ` · ${report.totals.errors} API errors (quota/overload, excluded from metrics)` : ""} · run {dateTime(report.generatedAt)}</span>
          </div>
          <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {METRICS.map((m) => {
              const v = report.metrics[m.key];
              const ok = v === null || v === undefined ? null : v >= m.target;
              return (
                <Card key={m.key} className="p-3.5">
                  <p className="text-xs text-muted">{m.label}</p>
                  <p className={cx('num mt-1 text-2xl font-semibold', ok === null ? 'text-muted' : ok ? 'text-ok' : 'text-warn')}>{v === null || v === undefined ? 'n/a' : `${Math.round(v * 100)}%`}</p>
                  <p className="mt-0.5 text-[11px] text-muted">target ≥ {Math.round(m.target * 100)}% · {m.hint}</p>
                </Card>
              );
            })}
          </div>
          <Card>
            <CardHeader title="Test cases" subtitle={`Average latency ${(report.metrics.avgLatencyMs / 1000).toFixed(1)}s per message`} actions={<Tabs value={filter} onChange={setFilter} items={[{ value: 'all', label: 'All', count: report.cases.length }, { value: 'failed', label: 'Failed', count: report.cases.filter((c: any) => !c.pass).length }]} />} />
            <ul className="divide-y divide-line">
              {report.cases.filter((c: any) => filter === 'all' || !c.pass).map((c: any) => (
                <li key={c.id}>
                  <button className="flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left hover:bg-surface-2" onClick={() => setOpen(open === c.id ? null : c.id)} aria-expanded={open === c.id}>
                    {c.pass ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok" aria-label="Pass" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-danger" aria-label="Fail" />}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{c.id} · {c.title}</p>
                      <p className="mt-0.5 line-clamp-1 text-xs text-muted">{c.input}</p>
                    </div>
                    <div className="flex shrink-0 flex-wrap justify-end gap-1">
                      <Badge tone={c.routing.ok ? 'ok' : 'danger'}>routing</Badge>
                      <Badge tone={c.fieldScore === 1 ? 'ok' : c.fieldScore >= 0.8 ? 'warn' : 'danger'}><span className="num">{Math.round((c.fieldScore ?? 0) * 100)}%</span> fields</Badge>
                      <Badge tone={c.followUp.ok ? 'ok' : 'danger'}>follow-up</Badge>
                      {c.injection.expected && <Badge tone={c.injection.ok ? 'ok' : 'danger'}>injection</Badge>}
                    </div>
                  </button>
                  {open === c.id && (
                    <div className="space-y-3 border-t border-line bg-surface-2 px-4 py-3 text-sm">
                      {c.error && <p className="num rounded bg-danger-soft p-2 text-xs text-danger">{c.error}</p>}
                      <p><span className="text-muted">Departments — expected:</span> {c.routing.expected.join(', ') || 'none'} · <span className="text-muted">got:</span> {c.routing.actual.join(', ') || 'none'}</p>
                      <p><span className="text-muted">Follow-up — expected:</span> {String(c.followUp.expected)} · <span className="text-muted">got:</span> {String(c.followUp.actual)}{c.followUp.question && <span className="text-muted"> — “{c.followUp.question}”</span>}</p>
                      <table className="w-full text-left text-xs">
                        <thead className="text-muted"><tr><th className="py-1 pr-3 font-medium">Field</th><th className="py-1 pr-3 font-medium">Expected</th><th className="py-1 pr-3 font-medium">Got</th><th /></tr></thead>
                        <tbody>
                          {c.fields.map((f: any) => (
                            <tr key={f.path} className="border-t border-line">
                              <td className="num py-1 pr-3">{f.path}</td><td className="num py-1 pr-3">{JSON.stringify(f.expected)}</td><td className="num py-1 pr-3">{JSON.stringify(f.actual)}</td>
                              <td className="py-1">{f.ok ? <CheckCircle2 className="size-3.5 text-ok" aria-label="ok" /> : <XCircle className="size-3.5 text-danger" aria-label="wrong" />}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <details><summary className="cursor-pointer text-xs text-muted">Drafts produced</summary><JsonBlock value={c.drafts} className="mt-2" /></details>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Card>
          <p className="mt-4 flex items-center gap-1.5 text-xs text-muted"><Terminal className="size-3.5" aria-hidden />Re-run: <code className="num">cd apps/api && npm run eval</code> (add <code className="num">-- --only=E01,E02</code> to run a subset)</p>
        </>
      ) : null}
    </>
  );
}
