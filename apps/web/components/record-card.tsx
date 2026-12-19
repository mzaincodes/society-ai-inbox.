'use client';
import { useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, Check, CheckCircle2, Info, Plus, Quote, Save, ShieldCheck, Trash2, XCircle } from 'lucide-react';
import { api } from '@/lib/api';
import { DEPT_LABEL, DEPT_TONE, STATUS_META, lac } from '@/lib/format';
import { Badge, Button, Card, Field, Input, Modal, Select, Textarea, cx } from './ui';
import { useToast } from './toast';

export interface FieldDef {
  key: string;
  label: string;
  type: string;
  required?: boolean;
  options?: string[];
  derived?: boolean;
  help?: string;
}

const CHECK_ICON = {
  ok: <CheckCircle2 className="size-4 text-ok" aria-hidden />,
  info: <Info className="size-4 text-info" aria-hidden />,
  warn: <AlertTriangle className="size-4 text-warn" aria-hidden />,
  error: <XCircle className="size-4 text-danger" aria-hidden />,
} as const;

function ConfidenceMeter({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  const tone = pct >= 80 ? 'bg-ok' : pct >= 55 ? 'bg-amber-500' : 'bg-danger';
  return (
    <div className="flex items-center gap-2" title="AI confidence after database checks">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-200" role="meter" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Confidence">
        <div className={cx('h-full rounded-full', tone)} style={{ width: `${pct}%` }} />
      </div>
      <span className="num text-xs text-muted">{pct}%</span>
    </div>
  );
}

export function RecordCard({ proposal, recordTypes, onChanged }: { proposal: any; recordTypes: Record<string, { label: string; department: string; fields: FieldDef[] }>; onChanged: () => void }) {
  const toast = useToast();
  const def = recordTypes[proposal.recordType];
  const [data, setData] = useState<Record<string, any>>(proposal.data ?? {});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<'' | 'save' | 'approve' | 'reject' | 'type'>('');
  const [errors, setErrors] = useState<string[]>([]);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState('');
  const locked = ['approved', 'rejected', 'superseded'].includes(proposal.status);
  const missing: string[] = proposal.missingFields ?? [];
  const checks: any[] = proposal.checks ?? [];
  const st = STATUS_META[proposal.status] ?? { label: proposal.status, tone: 'neutral' };

  const originalData = proposal.originalData ?? {};
  const edited = useMemo(() => new Set(Object.keys(data).filter((k) => JSON.stringify(data[k]) !== JSON.stringify(originalData[k]))), [data, originalData]);

  const set = (k: string, v: any) => {
    setData((d) => ({ ...d, [k]: v }));
    setDirty(true);
    setErrors([]);
  };

  async function save() {
    setBusy('save');
    try {
      await api(`/proposals/${proposal.id}`, { method: 'PATCH', json: { data } });
      setDirty(false);
      toast.push({ tone: 'ok', title: 'Changes saved' });
      onChanged();
    } catch (e: any) {
      toast.push({ tone: 'error', title: 'Could not save', detail: e.message });
    } finally {
      setBusy('');
    }
  }

  async function approve() {
    setBusy('approve');
    setErrors([]);
    try {
      await api(`/proposals/${proposal.id}/approve`, { method: 'POST', json: { data } });
      toast.push({ tone: 'ok', title: `${def?.label ?? 'Record'} approved`, detail: `Saved to ${DEPT_LABEL[proposal.department] ?? proposal.department}` });
      onChanged();
    } catch (e: any) {
      const list = e.details?.errors ?? [e.message];
      setErrors(list);
      toast.push({ tone: 'error', title: 'Approval blocked', detail: list.join(' · ') });
    } finally {
      setBusy('');
    }
  }

  async function reject() {
    setBusy('reject');
    try {
      await api(`/proposals/${proposal.id}/reject`, { method: 'POST', json: { reason } });
      setRejectOpen(false);
      toast.push({ tone: 'ok', title: 'Record rejected' });
      onChanged();
    } catch (e: any) {
      toast.push({ tone: 'error', title: 'Could not reject', detail: e.message });
    } finally {
      setBusy('');
    }
  }

  async function changeType(recordType: string) {
    setBusy('type');
    try {
      await api(`/proposals/${proposal.id}`, { method: 'PATCH', json: { data, recordType } });
      toast.push({ tone: 'ok', title: 'Department changed', detail: recordTypes[recordType]?.label });
      onChanged();
    } catch (e: any) {
      toast.push({ tone: 'error', title: 'Could not change department', detail: e.message });
    } finally {
      setBusy('');
    }
  }

  if (!def) return null;

  return (
    <Card className={cx('overflow-hidden', proposal.status === 'superseded' && 'opacity-60')}>
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface-2 px-4 py-2.5">
        <span className={cx('rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset', DEPT_TONE[proposal.department])}>{DEPT_LABEL[proposal.department] ?? proposal.department}</span>
        <h3 className="text-sm font-semibold">{def.label}</h3>
        <Badge tone={st.tone as any} dot>{st.label}</Badge>
        {missing.length > 0 && !locked && <Badge tone="warn">{missing.length} missing</Badge>}
        <div className="ml-auto"><ConfidenceMeter value={proposal.confidence ?? 0.5} /></div>
      </div>

      {checks.length > 0 && (
        <ul className="grid gap-1.5 border-b border-line px-4 py-3 sm:grid-cols-2" aria-label="Database checks">
          {checks.map((c, i) => (
            <li key={i} className="flex items-start gap-2 text-[13px]">
              <span className="mt-0.5 shrink-0">{CHECK_ICON[c.level as keyof typeof CHECK_ICON] ?? CHECK_ICON.info}</span>
              <span className="min-w-0">
                <span className={cx('font-medium', c.level === 'error' ? 'text-danger' : c.level === 'warn' ? 'text-warn' : 'text-ink')}>{c.label}</span>
                {c.detail && <span className="block text-xs text-muted">{c.detail}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-3 px-4 py-4 sm:grid-cols-2">
        {def.fields.map((f) => {
          const isMissing = missing.includes(f.key) && (data[f.key] === undefined || data[f.key] === '' || data[f.key] === null);
          const wide = f.type === 'textarea' || f.type === 'promises';
          return (
            <Field
              key={f.key}
              label={f.label}
              htmlFor={`${proposal.id}-${f.key}`}
              required={f.required}
              className={wide ? 'sm:col-span-2' : undefined}
              error={isMissing && !locked ? 'Missing — ask the sender or fill in' : undefined}
              hint={
                <>
                  {f.type === 'money' && typeof data[f.key] === 'number' ? <span className="num">{lac(data[f.key])}</span> : f.help}
                  {f.derived && <span className="ml-1 rounded bg-slate-100 px-1 text-[10px] text-muted">derived</span>}
                  {edited.has(f.key) && <span className="ml-1 rounded bg-accent-soft px-1 text-[10px] text-accent">edited</span>}
                </>
              }
            >
              <FieldInput id={`${proposal.id}-${f.key}`} def={f} value={data[f.key]} onChange={(v) => set(f.key, v)} disabled={locked} invalid={isMissing && !locked} />
            </Field>
          );
        })}
      </div>

      {(proposal.evidence?.length ?? 0) > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-4 py-2.5">
          <Quote className="size-3.5 text-muted" aria-label="Evidence from the message" />
          {proposal.evidence.map((e: string, i: number) => (
            <span key={i} className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-ink-2">“{e}”</span>
          ))}
        </div>
      )}

      {errors.length > 0 && (
        <div className="mx-4 mb-3 flex items-start gap-2 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div>{errors.map((e) => <p key={e}>{e}</p>)}</div>
        </div>
      )}

      {proposal.status === 'approved' ? (
        <div className="flex items-center gap-2 border-t border-line bg-ok-soft/60 px-4 py-2.5 text-sm text-ok">
          <ShieldCheck className="size-4" aria-hidden /> Approved and saved to {DEPT_LABEL[proposal.department]} <span className="num text-xs text-ok/80">#{proposal.committedId?.slice(-8)}</span>
        </div>
      ) : proposal.status === 'rejected' ? (
        <div className="border-t border-line bg-slate-50 px-4 py-2.5 text-sm text-muted">Rejected — {proposal.rejectReason}</div>
      ) : proposal.status === 'superseded' ? (
        <div className="border-t border-line bg-slate-50 px-4 py-2.5 text-xs text-muted">Superseded by a newer AI run</div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
          <Select aria-label="Change department / record type" value={proposal.recordType} onChange={(e) => changeType(e.target.value)} disabled={!!busy} className="h-8 w-auto text-[13px]">
            {Object.entries(recordTypes).map(([k, v]) => (
              <option key={k} value={k}>{DEPT_LABEL[v.department]} · {v.label}</option>
            ))}
          </Select>
          <div className="ml-auto flex gap-2">
            <Button size="sm" variant="danger" icon={<Trash2 className="size-3.5" />} onClick={() => setRejectOpen(true)} disabled={!!busy}>Reject</Button>
            {dirty && <Button size="sm" variant="outline" icon={<Save className="size-3.5" />} loading={busy === 'save'} onClick={save}>Save</Button>}
            <Button size="sm" icon={<Check className="size-3.5" />} loading={busy === 'approve'} onClick={approve} disabled={!!busy && busy !== 'approve'}>
              Approve & save
            </Button>
          </div>
        </div>
      )}

      <Modal
        open={rejectOpen}
        onClose={() => setRejectOpen(false)}
        title={`Reject ${def.label}?`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRejectOpen(false)}>Cancel</Button>
            <Button variant="danger" loading={busy === 'reject'} onClick={reject}>Reject record</Button>
          </>
        }
      >
        <Field label="Reason" htmlFor="reject-reason" hint="Saved in the audit log.">
          <Textarea id="reject-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Duplicate, wrong plot, not a real request…" autoFocus />
        </Field>
      </Modal>
    </Card>
  );
}

function FieldInput({ id, def, value, onChange, disabled, invalid }: { id: string; def: FieldDef; value: any; onChange: (v: any) => void; disabled?: boolean; invalid?: boolean }) {
  switch (def.type) {
    case 'textarea':
      return <Textarea id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value)} disabled={disabled} invalid={invalid} rows={2} />;
    case 'select':
      return (
        <Select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)} disabled={disabled} invalid={invalid}>
          <option value="">—</option>
          {def.options?.map((o) => <option key={o} value={o}>{o.replace(/_/g, ' ')}</option>)}
        </Select>
      );
    case 'boolean':
      return (
        <label className="flex h-9 cursor-pointer items-center gap-2 text-sm">
          <input id={id} type="checkbox" className="size-4 cursor-pointer accent-[var(--color-primary)]" checked={!!value} onChange={(e) => onChange(e.target.checked)} disabled={disabled} />
          {value ? 'Yes' : 'No'}
        </label>
      );
    case 'money':
    case 'int':
      return (
        <Input id={id} inputMode="numeric" className="num" value={value ?? ''} invalid={invalid} disabled={disabled}
          onChange={(e) => {
            const raw = e.target.value.replace(/[^\d]/g, '');
            onChange(raw === '' ? undefined : Number(raw));
          }}
        />
      );
    case 'date':
      return <Input id={id} type="date" className="num" value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)} disabled={disabled} invalid={invalid} />;
    case 'promises':
      return <PromisesEditor value={Array.isArray(value) ? value : []} onChange={onChange} disabled={disabled} />;
    case 'plot':
    case 'phone':
    case 'cnic':
      return <Input id={id} className="num" value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)} disabled={disabled} invalid={invalid} placeholder={def.type === 'plot' ? 'A-118' : def.type === 'phone' ? '+923001234567' : '35202-1234567-1'} />;
    default:
      return <Input id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)} disabled={disabled} invalid={invalid} />;
  }
}

function PromisesEditor({ value, onChange, disabled }: { value: any[]; onChange: (v: any[]) => void; disabled?: boolean }) {
  const update = (i: number, patch: any) => onChange(value.map((p, j) => (i === j ? { ...p, ...patch } : p)));
  return (
    <div className="space-y-2">
      {value.length === 0 && <p className="text-xs text-muted">No promises recorded.</p>}
      {value.map((p, i) => (
        <div key={i} className="grid grid-cols-12 items-center gap-2 rounded-lg border border-line p-2">
          <Input aria-label="Amount" className="num col-span-4" inputMode="numeric" placeholder="Amount" value={p.amount ?? ''} disabled={disabled} onChange={(e) => update(i, { amount: e.target.value ? Number(e.target.value.replace(/[^\d]/g, '')) : undefined })} />
          <Input aria-label="Due date" type="date" className="num col-span-4" value={p.dueDate ?? ''} disabled={disabled} onChange={(e) => update(i, { dueDate: e.target.value })} />
          <label className="col-span-3 flex items-center gap-1.5 text-xs text-ink-2">
            <input type="checkbox" className="accent-[var(--color-primary)]" checked={!!p.isApproximate} disabled={disabled} onChange={(e) => update(i, { isApproximate: e.target.checked })} /> approx.
          </label>
          {!disabled && (
            <button type="button" className="col-span-1 cursor-pointer text-muted hover:text-danger" aria-label="Remove promise" onClick={() => onChange(value.filter((_, j) => j !== i))}>
              <Trash2 className="size-4" />
            </button>
          )}
          {p.description && <p className="col-span-12 text-xs text-muted">{p.description}{typeof p.amount === 'number' ? ` · ${lac(p.amount)}` : ''}</p>}
        </div>
      ))}
      {!disabled && (
        <Button type="button" size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => onChange([...value, { amount: undefined, dueDate: '', isApproximate: false }])}>Add promise</Button>
      )}
    </div>
  );
}
