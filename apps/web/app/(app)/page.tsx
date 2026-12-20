'use client';
import Link from 'next/link';
import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, HelpCircle, Image as ImageIcon, Inbox as InboxIcon, Loader2, Mail, MessageCircle, Mic, Search, ShieldAlert, Smartphone, StickyNote, Plug, KeyRound } from 'lucide-react';
import { useApi } from '@/lib/api';
import { DEPT_LABEL, DEPT_TONE, STATUS_META, timeAgo } from '@/lib/format';
import { Badge, Card, EmptyState, Input, Select, Skeleton, Stat, Tabs, cx } from '@/components/ui';
import { PageHeader } from '@/components/shell';

const CHANNEL_ICON: Record<string, any> = { chat: MessageCircle, sms: Smartphone, email: Mail, manual: StickyNote, mcp: Plug };
const CHANNEL_LABEL: Record<string, string> = { chat: 'Chat', sms: 'Bank SMS', email: 'Email', manual: 'Manual', mcp: 'MCP' };

type StatusTab = 'open' | 'needs_review' | 'needs_info' | 'completed' | 'all';

export default function InboxPage() {
  const [tab, setTab] = useState<StatusTab>('open');
  const [dept, setDept] = useState('');
  const [channel, setChannel] = useState('');
  const [q, setQ] = useState('');
  const params = new URLSearchParams();
  if (tab !== 'all') params.set('status', tab);
  if (dept) params.set('department', dept);
  if (channel) params.set('channel', channel);
  if (q.trim()) params.set('q', q.trim());
  const { data: rows, isLoading } = useApi<any[]>(`/inbox?${params}`, { refreshInterval: 3000, keepPreviousData: true });
  const { data: stats } = useApi<any>('/inbox/stats', { refreshInterval: 4000 });
  const s = stats?.status ?? {};

  return (
    <>
      <PageHeader title="Inbox" subtitle="Every incoming message, read by the AI and turned into draft records for your review." />

      {stats && !stats.aiConfigured && (
        <div className="mb-4 flex items-start gap-3 rounded-[var(--radius-card)] border border-amber-200 bg-warn-soft p-4 text-sm text-amber-900" role="alert">
          <KeyRound className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div>
            <p className="font-medium">Gemini API key is not configured</p>
            <p className="mt-0.5 text-amber-800">Messages are stored but not processed. Add a free key from aistudio.google.com/apikey as <span className="num">GOOGLE_GENERATIVE_AI_API_KEY</span> in the API environment, restart it, then click “Re-run AI” on any message.</p>
          </div>
        </div>
      )}

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Needs review" value={s.needs_review ?? 0} icon={<InboxIcon className="size-4" />} tone="primary" active={tab === 'needs_review'} onClick={() => setTab('needs_review')} />
        <Stat label="Awaiting info" value={s.needs_info ?? 0} icon={<HelpCircle className="size-4" />} tone="warn" active={tab === 'needs_info'} onClick={() => setTab('needs_info')} />
        <Stat label="AI processing" value={s.processing ?? 0} icon={<Loader2 className={cx('size-4', s.processing && 'animate-spin')} />} tone="info" />
        <Stat label="Completed" value={s.completed ?? 0} icon={<CheckCircle2 className="size-4" />} tone="ok" active={tab === 'completed'} onClick={() => setTab('completed')} />
        <Stat label="Approved today" value={stats?.approvedToday ?? 0} icon={<Clock className="size-4" />} tone="neutral" />
        <Stat label="Injection attempts flagged" value={stats?.injections ?? 0} icon={<ShieldAlert className="size-4" />} tone="danger" />
      </div>

      <div className="mb-3 flex flex-wrap gap-2" aria-label="Filter by department">
        <button onClick={() => setDept('')} className={cx('cursor-pointer rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset transition-colors', !dept ? 'bg-ink text-white ring-ink' : 'bg-surface text-ink-2 ring-line-strong hover:bg-surface-2')}>
          All departments
        </button>
        {(stats?.departments ?? []).map((d: any) => (
          <button
            key={d.key}
            onClick={() => setDept(dept === d.key ? '' : d.key)}
            className={cx('flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset transition-colors', dept === d.key ? 'bg-ink text-white ring-ink' : cx(DEPT_TONE[d.key], 'hover:brightness-95'))}
          >
            {d.label}
            {d.pending > 0 && <span className="num rounded bg-white/70 px-1 text-[10px] text-ink">{d.pending}</span>}
          </button>
        ))}
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
          <Tabs<StatusTab>
            value={tab}
            onChange={setTab}
            items={[
              { value: 'open', label: 'Open' },
              { value: 'needs_review', label: 'Needs review' },
              { value: 'needs_info', label: 'Awaiting info' },
              { value: 'completed', label: 'Completed' },
              { value: 'all', label: 'All' },
            ]}
          />
          <div className="ml-auto flex flex-1 flex-wrap items-center justify-end gap-2">
            <Select value={channel} onChange={(e) => setChannel(e.target.value)} className="max-w-40 shrink-0" aria-label="Channel">
              <option value="">All channels</option>
              {Object.entries(CHANNEL_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </Select>
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search sender, plot, text…" className="pl-9" aria-label="Search messages" />
            </div>
          </div>
        </div>

        {isLoading && !rows ? (
          <div className="space-y-3 p-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14" />)}</div>
        ) : !rows?.length ? (
          <EmptyState icon={<InboxIcon className="size-5" />} title="Nothing here">
            Send a message from the chatbox (voice note, photo or text).
            {/* , or add a bank SMS / email from <Link className="text-primary underline" href="/intake">New intake</Link>. */}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((m) => {
              const Icon = CHANNEL_ICON[m.channel] ?? StickyNote;
              const st = STATUS_META[m.status] ?? { label: m.status, tone: 'neutral' };
              const depts = [...new Set((m.proposals ?? []).map((p: any) => p.department))] as string[];
              const hasAudio = m.attachments?.some((a: any) => a.kind === 'audio');
              const hasImage = m.attachments?.some((a: any) => a.kind === 'image');
              return (
                <li key={m.id}>
                  <Link href={`/messages/${m.id}`} className="group flex items-start gap-3 px-4 py-3 transition-colors hover:bg-surface-2">
                    <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-ink-2" title={CHANNEL_LABEL[m.channel]}>
                      <Icon className="size-4" aria-hidden />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-sm font-semibold text-ink">{m.senderName || m.senderContact || 'Unknown sender'}</span>
                        {m.senderContact && m.senderName && <span className="num text-xs text-muted">{m.senderContact}</span>}
                        {hasAudio && <Badge tone="info"><Mic className="size-3" aria-hidden />Voice</Badge>}
                        {hasImage && <Badge tone="info"><ImageIcon className="size-3" aria-hidden />Image</Badge>}
                        {m.injectionDetected && <Badge tone="danger"><ShieldAlert className="size-3" aria-hidden />Injection flagged</Badge>}
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-sm text-ink-2">{m.summary || m.body || m.transcript || (hasAudio ? 'Voice note' : hasImage ? 'Image' : '—')}</p>
                      {m.summary && m.body && <p className="mt-0.5 line-clamp-1 text-xs text-muted">“{m.body}”</p>}
                      {depts.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {depts.map((d) => (
                            <span key={d} className={cx('rounded px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset', DEPT_TONE[d])}>{DEPT_LABEL[d] ?? d}</span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <Badge tone={st.tone as any} dot>
                        {m.status === 'processing' && <Loader2 className="size-3 animate-spin" aria-hidden />}
                        {st.label}
                      </Badge>
                      <span className="text-xs text-muted">{timeAgo(m.receivedAt)}</span>
                      {m.status === 'failed' && <AlertTriangle className="size-3.5 text-danger" aria-label="Failed" />}
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
