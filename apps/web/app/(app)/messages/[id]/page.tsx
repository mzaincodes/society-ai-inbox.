'use client';
import Link from 'next/link';
import { use, useState, type ReactNode } from 'react';
import { ArrowLeft, ChevronDown, ChevronRight, HelpCircle, Image as ImageIcon, Loader2, Mail, MessageCircle, Mic, Plug, RefreshCw, Send, ShieldAlert, Smartphone, Sparkles, StickyNote } from 'lucide-react';
import { api, fileUrl, useApi } from '@/lib/api';
import { STATUS_META, dateTime, humanize, timeAgo } from '@/lib/format';
import { Badge, Button, Card, JsonBlock, Modal, Skeleton, Textarea, cx } from '@/components/ui';
import { RecordCard } from '@/components/record-card';
import { useToast } from '@/components/toast';

const CHANNEL: Record<string, { label: string; icon: any }> = {
  chat: { label: 'Chatbox', icon: MessageCircle },
  sms: { label: 'Bank SMS', icon: Smartphone },
  email: { label: 'Email', icon: Mail },
  manual: { label: 'Manual entry', icon: StickyNote },
  mcp: { label: 'MCP client', icon: Plug },
};

export default function MessagePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const toast = useToast();
  const { data: m, mutate, isLoading } = useApi<any>(`/inbox/${id}`, { refreshInterval: (d) => (d?.status === 'processing' ? 1500 : 6000) });
  const { data: meta } = useApi<any>('/meta');
  const [rerunning, setRerunning] = useState(false);
  const [answer, setAnswer] = useState('');
  const [answering, setAnswering] = useState(false);
  const [showSuperseded, setShowSuperseded] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);

  if (isLoading || !m || !meta)
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Skeleton className="h-16" />
        <Skeleton className="h-40" />
        <Skeleton className="h-72" />
      </div>
    );

  const ch = CHANNEL[m.channel] ?? CHANNEL.manual;
  const st = STATUS_META[m.status] ?? { label: m.status, tone: 'neutral' };
  const run = m.runs?.[0];
  const active = m.proposals.filter((p: any) => p.status !== 'superseded');
  const superseded = m.proposals.filter((p: any) => p.status === 'superseded');
  const openFollowUp = m.followUps.find((f: any) => f.status === 'open');
  const flags: string[] = Array.isArray(m.flags) ? m.flags : [];
  const injectionNotes = flags.filter((f) => f.startsWith('injection:')).map((f) => f.replace(/^injection:\s*/, ''));

  async function rerun() {
    setRerunning(true);
    try {
      await api(`/inbox/${id}/reprocess`, { method: 'POST' });
      toast.push({ tone: 'ok', title: 'Re-running the AI agent…' });
      mutate();
    } catch (e: any) {
      toast.push({ tone: 'error', title: 'Could not re-run', detail: e.message });
    } finally {
      setRerunning(false);
    }
  }

  async function sendAnswer() {
    setAnswering(true);
    try {
      await api(`/inbox/${id}/follow-up-answer`, { method: 'POST', json: { answer } });
      setAnswer('');
      toast.push({ tone: 'ok', title: 'Answer recorded — AI is updating the drafts' });
      mutate();
    } catch (e: any) {
      toast.push({ tone: 'error', title: 'Could not send answer', detail: e.message });
    } finally {
      setAnswering(false);
    }
  }

  const name = m.senderName || m.senderContact || 'Unknown sender';
  const toolCalls = (run?.toolCalls ?? []).filter((t: any) => t.name !== 'submit_result');
  const pending = active.filter((p: any) => ['draft', 'needs_info'].includes(p.status)).length;

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-10">
      <Link href="/" className="-ml-2 inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-muted hover:bg-slate-100 hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden /> Inbox
      </Link>

      {/* ─── who and when ─── */}
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="truncate text-xl font-semibold text-ink">{name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-sm text-muted">
            <ch.icon className="size-3.5" aria-hidden />
            <span>{ch.label}</span>
            {m.senderContact && m.senderContact !== name && <><span aria-hidden>·</span><span className="num">{m.senderContact}</span></>}
            <span aria-hidden>·</span>
            <span>{dateTime(m.receivedAt)}</span>
          </p>
        </div>
        <Badge tone={st.tone as any} dot className="mt-1.5 shrink-0">
          {m.status === 'processing' && <Loader2 className="size-3 animate-spin" aria-hidden />}
          {st.label}
        </Badge>
      </header>

      {m.injectionDetected && (
        <div className="flex items-start gap-3 rounded-[var(--radius-card)] border border-red-200 bg-danger-soft p-4 text-sm text-red-900" role="alert">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden />
          <div>
            <p className="font-semibold">This message tried to give the AI instructions. They were ignored.</p>
            {injectionNotes.length > 0 && <p className="mt-1 text-red-800">{injectionNotes.slice(0, 2).join(' · ')}</p>}
          </div>
        </div>
      )}
      {m.status === 'failed' && (
        <div className="flex items-start gap-3 rounded-[var(--radius-card)] border border-red-200 bg-danger-soft p-4 text-sm text-red-900" role="alert">
          <div className="min-w-0 flex-1">
            <p className="font-semibold">The AI couldn’t process this message.</p>
            <p className="num mt-1 text-xs break-words whitespace-pre-wrap text-red-800">{m.error}</p>
          </div>
          <Button variant="outline" size="sm" icon={<RefreshCw className="size-3.5" />} loading={rerunning} onClick={rerun}>Try again</Button>
        </div>
      )}

      {/* ─── the message ─── */}
      <Card>
        <div className="space-y-4 p-5">
          {m.subject && <p className="text-sm font-medium text-ink-2">{m.subject}</p>}
          {m.body ? (
            <p className="text-[15px] leading-relaxed whitespace-pre-wrap text-ink">{m.body}</p>
          ) : (
            !m.attachments.length && <p className="text-sm text-muted">(empty message)</p>
          )}
          {m.attachments.map((a: any) => (
            <div key={a.id} className="space-y-2">
              {a.kind === 'audio' && <audio controls preload="metadata" src={fileUrl(a.id)} className="w-full" aria-label="Voice note" />}
              {a.kind === 'image' && (
                <button type="button" onClick={() => setZoom(fileUrl(a.id))} className="block cursor-zoom-in overflow-hidden rounded-lg border border-line bg-slate-50" aria-label="Enlarge image">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={fileUrl(a.id)} alt={a.originalName ?? 'Attachment'} className="max-h-64 w-auto object-contain" />
                </button>
              )}
              {a.kind === 'file' && <a href={fileUrl(a.id)} className="text-sm text-primary underline">{a.originalName}</a>}
              {a.extractedText && a.kind === 'audio' && (
                <p className="rounded-lg bg-surface-2 px-3.5 py-2.5 text-sm whitespace-pre-wrap text-ink">
                  <span className="mb-0.5 block text-xs text-muted">Transcript</span>
                  {a.extractedText}
                </p>
              )}
              {a.extractedText && a.kind !== 'audio' && (
                <details className="group text-sm">
                  <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-xs text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
                    <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" aria-hidden /> Text read from the image
                  </summary>
                  <p className="mt-2 rounded-lg bg-surface-2 px-3.5 py-2.5 whitespace-pre-wrap text-ink">{a.extractedText}</p>
                </details>
              )}
            </div>
          ))}
          {!m.attachments.some((a: any) => a.extractedText) && m.transcript && (
            <p className="rounded-lg bg-surface-2 px-3.5 py-2.5 text-sm text-ink"><span className="mb-0.5 block text-xs text-muted">Transcript</span>{m.transcript}</p>
          )}
        </div>
        {(m.status === 'processing' || m.summary) && (
          <div className="flex items-start gap-2.5 border-t border-line bg-surface-2/60 px-5 py-3 text-sm">
            {m.status === 'processing' ? (
              <p className="flex items-center gap-2 text-ink-2"><Loader2 className="size-4 animate-spin" aria-hidden />The AI is reading this message and checking the records…</p>
            ) : (
              <>
                <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <p className="text-ink-2"><span className="font-medium text-ink">AI summary:</span> {m.summary}</p>
              </>
            )}
          </div>
        )}
      </Card>

      {/* ─── follow-up question ─── */}
      {m.followUps.length > 0 && (
        <Card className="p-5">
          <p className="mb-3 flex items-center gap-2 text-sm font-medium text-ink">
            <HelpCircle className="size-4 text-primary" aria-hidden />
            {openFollowUp ? (openFollowUp.deliveredVia === 'chat' ? 'Waiting for the sender to answer' : 'This question needs an answer') : 'Follow-up answered'}
          </p>
          <div className="space-y-3">
            {m.followUps.map((f: any) => (
              <div key={f.id} className="space-y-1.5 text-sm">
                <p className="rounded-lg bg-primary-soft/60 px-3.5 py-2 text-ink">{f.question}</p>
                {f.answerText && (
                  <p className="ml-6 rounded-lg bg-slate-100 px-3.5 py-2 text-ink">
                    {f.answerText} <span className="text-xs text-muted">· {f.answeredBy === 'sender' ? 'sender' : f.answeredBy}{f.answeredAt ? `, ${timeAgo(f.answeredAt)}` : ''}</span>
                  </p>
                )}
              </div>
            ))}
          </div>
          {openFollowUp && (
            <details className="group mt-3">
              <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-sm text-primary hover:underline [&::-webkit-details-marker]:hidden">
                <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden /> Answer on their behalf
              </summary>
              <div className="mt-2 space-y-2">
                <Textarea aria-label="Answer on behalf of the sender" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="e.g. after a phone call: Bilal Hussain, 0300-1234567" rows={2} />
                <div className="flex justify-end">
                  <Button size="sm" icon={<Send className="size-3.5" />} disabled={!answer.trim()} loading={answering} onClick={sendAnswer}>Send and update</Button>
                </div>
              </div>
            </details>
          )}
        </Card>
      )}

      {/* ─── what the AI prepared ─── */}
      <section className="space-y-3" aria-labelledby="records-heading">
        <h2 id="records-heading" className="text-sm font-semibold text-ink-2">
          {active.length === 0 ? 'Records' : pending > 0 ? `${pending} record${pending === 1 ? '' : 's'} to review` : `Record${active.length === 1 ? '' : 's'}`}
        </h2>
        {active.length === 0 && m.status !== 'processing' && (
          <Card className="px-5 py-4 text-sm text-muted">
            {m.status === 'failed' ? 'Nothing prepared yet. Try again once the problem above is fixed.' : (run?.rawOutput as any)?.noActionReason ?? 'Nothing to record in this message.'}
          </Card>
        )}
        {active.map((p: any) => (
          <RecordCard key={`${p.id}-${p.updatedAt}`} proposal={p} recordTypes={meta.recordTypes} onChanged={() => mutate()} />
        ))}
        {superseded.length > 0 && (
          <button className="flex cursor-pointer items-center gap-1 text-xs text-muted hover:text-ink" onClick={() => setShowSuperseded((s) => !s)} aria-expanded={showSuperseded}>
            {showSuperseded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
            {showSuperseded ? 'Hide' : 'Show'} {superseded.length} older draft{superseded.length === 1 ? '' : 's'}
          </button>
        )}
        {showSuperseded && superseded.map((p: any) => <RecordCard key={p.id} proposal={p} recordTypes={meta.recordTypes} onChanged={() => mutate()} />)}
      </section>

      {/* ─── extra detail, closed by default ─── */}
      <div className="space-y-3">
        {m.chatMessages?.length > 1 && (
          <Disclosure title="Conversation with the sender" hint={`${m.chatMessages.length} messages`}>
            <div className="max-h-96 space-y-2 overflow-auto bg-[#efeae2]/50 p-4 scroll-thin">
              {m.chatMessages.map((c: any) => (
                <div key={c.id} className={cx('flex', c.direction === 'outbound' ? 'justify-start' : 'justify-end')}>
                  <div className={cx('max-w-[85%] rounded-lg px-3 py-1.5 text-[13px] shadow-sm', c.direction === 'outbound' ? 'bg-white' : 'bg-[#d9fdd3]')}>
                    {c.attachment ? <span className="flex items-center gap-1 text-xs text-ink-2">{c.attachment.kind === 'audio' ? <Mic className="size-3" /> : <ImageIcon className="size-3" />}{c.attachment.kind === 'audio' ? 'Voice note' : 'Photo'}</span> : null}
                    {c.text && <p className="whitespace-pre-wrap">{c.text}</p>}
                    <p className="mt-0.5 text-right text-[10px] text-muted">{new Date(c.createdAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</p>
                  </div>
                </div>
              ))}
            </div>
          </Disclosure>
        )}

        <Disclosure title="Technical details" hint={run ? `${run.model} · ${run.latencyMs ? `${(run.latencyMs / 1000).toFixed(1)}s` : run.status}` : undefined}>
          <div className="space-y-4 p-5 text-sm">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
              <Fact label="Language" value={m.language ? humanize(m.language) : '—'} />
              <Fact label="AI model" value={run?.model ?? '—'} mono />
              <Fact label="Time taken" value={run?.latencyMs ? `${(run.latencyMs / 1000).toFixed(1)} s` : '—'} />
              <Fact label="Database lookups" value={String(toolCalls.length)} />
              <Fact label="Tokens" value={run?.inputTokens ? String(run.inputTokens + (run.outputTokens ?? 0)) : '—'} />
              <Fact label="Prompt version" value={run?.promptVersion ?? '—'} mono />
            </dl>
            <AgentTrace runs={m.runs} />
            {m.audit?.length > 0 && (
              <div>
                <p className="mb-1.5 text-xs text-muted">History</p>
                <ul className="divide-y divide-line rounded-lg border border-line">
                  {m.audit.map((a: any) => (
                    <li key={a.id} className="flex items-center gap-2 px-3 py-2">
                      <Badge tone={a.action === 'approve' ? 'ok' : a.action === 'reject' ? 'danger' : 'neutral'}>{humanize(a.action)}</Badge>
                      <span className="text-ink-2">{a.user?.name ?? 'system'}</span>
                      <span className="ml-auto text-xs text-muted">{dateTime(a.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex items-center justify-between gap-3 border-t border-line pt-4">
              <p className="text-xs text-muted">Run the AI again on this message. Drafts that aren’t approved yet are replaced.</p>
              <Button variant="outline" size="sm" icon={<RefreshCw className="size-3.5" />} loading={rerunning || m.status === 'processing'} onClick={rerun}>
                {m.status === 'processing' ? 'AI working…' : 'Re-run AI'}
              </Button>
            </div>
          </div>
        </Disclosure>
      </div>

      <Modal open={!!zoom} onClose={() => setZoom(null)} title="Attachment" wide>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {zoom && <img src={zoom} alt="Attachment enlarged" className="mx-auto max-h-[70vh] object-contain" />}
      </Modal>
    </div>
  );
}

function Disclosure({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <details className="group overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3 text-sm font-medium text-ink hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 text-muted transition-transform group-open:rotate-90" aria-hidden />
        {title}
        {hint && <span className="num ml-auto truncate text-xs font-normal text-muted">{hint}</span>}
      </summary>
      <div className="border-t border-line">{children}</div>
    </details>
  );
}

function Fact({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={cx('mt-0.5 text-ink', mono && 'num text-[13px]')}>{value}</dd>
    </div>
  );
}

function AgentTrace({ runs }: { runs: any[] }) {
  const [openCall, setOpenCall] = useState<string | null>(null);
  const run = runs?.[0];
  if (!run) return null;
  const calls = run.toolCalls ?? [];
  return (
    <div>
      <p className="mb-1.5 text-xs text-muted">Steps the AI took</p>
      <ol className="space-y-1.5">
        {calls.map((c: any, i: number) => (
          <li key={c.id} className="rounded-lg border border-line">
            <button className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left" onClick={() => setOpenCall(openCall === c.id ? null : c.id)} aria-expanded={openCall === c.id}>
              <span className="num flex size-5 shrink-0 items-center justify-center rounded bg-slate-100 text-[11px] text-ink-2">{i + 1}</span>
              <span className={cx('num text-[13px] font-medium', c.name === 'submit_result' ? 'text-primary' : 'text-ink')}>{c.name}</span>
              <span className="num truncate text-xs text-muted">{c.name === 'submit_result' ? 'final answer (validated)' : JSON.stringify(c.input)}</span>
              <span className="num ml-auto shrink-0 text-[11px] text-muted">{c.durationMs}ms</span>
            </button>
            {openCall === c.id && (
              <div className="grid gap-2 border-t border-line p-2 md:grid-cols-2">
                <div><p className="mb-1 text-[11px] font-semibold text-muted uppercase">Input</p><JsonBlock value={c.input} /></div>
                <div><p className="mb-1 text-[11px] font-semibold text-muted uppercase">Output</p><JsonBlock value={c.output} /></div>
              </div>
            )}
          </li>
        ))}
        {run.error && <li className="num rounded-lg bg-danger-soft p-2 text-xs text-danger">{run.error}</li>}
      </ol>
    </div>
  );
}
