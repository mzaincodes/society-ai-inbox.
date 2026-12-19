'use client';
import Link from 'next/link';
import { use, useState } from 'react';
import { ArrowLeft, Bot, ChevronDown, ChevronRight, Clock, FileText, HelpCircle, Image as ImageIcon, Languages, Loader2, Mail, MessageCircle, Mic, RefreshCw, Send, ShieldAlert, Smartphone, Sparkles, StickyNote, Wrench, History, Plug } from 'lucide-react';
import { api, fileUrl, useApi } from '@/lib/api';
import { STATUS_META, dateTime, humanize, timeAgo } from '@/lib/format';
import { Badge, Button, Card, CardHeader, EmptyState, JsonBlock, Modal, Skeleton, Textarea, cx } from '@/components/ui';
import { RecordCard } from '@/components/record-card';
import { useToast } from '@/components/toast';

const CHANNEL: Record<string, { label: string; icon: any }> = {
  chat: { label: 'Chatbox (WhatsApp)', icon: MessageCircle },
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
      <div className="grid gap-4 lg:grid-cols-12">
        <Skeleton className="h-96 lg:col-span-5" />
        <Skeleton className="h-96 lg:col-span-7" />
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

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Link href="/" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-muted hover:bg-slate-100 hover:text-ink">
          <ArrowLeft className="size-4" aria-hidden /> Inbox
        </Link>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <h1 className="truncate text-lg font-semibold">{m.senderName || m.senderContact || 'Unknown sender'}</h1>
          {m.senderContact && <span className="num text-sm text-muted">{m.senderContact}</span>}
          <Badge tone="neutral"><ch.icon className="size-3" aria-hidden />{ch.label}</Badge>
          <Badge tone={st.tone as any} dot>{m.status === 'processing' && <Loader2 className="size-3 animate-spin" aria-hidden />}{st.label}</Badge>
          <span className="flex items-center gap-1 text-xs text-muted"><Clock className="size-3.5" aria-hidden />{dateTime(m.receivedAt)}</span>
        </div>
        <Button variant="outline" size="sm" icon={<RefreshCw className="size-3.5" />} loading={rerunning || m.status === 'processing'} onClick={rerun}>
          {m.status === 'processing' ? 'AI working…' : 'Re-run AI'}
        </Button>
      </div>

      {m.injectionDetected && (
        <div className="mb-4 flex items-start gap-3 rounded-[var(--radius-card)] border border-red-200 bg-danger-soft p-3.5 text-sm text-red-900" role="alert">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden />
          <div>
            <p className="font-semibold">Possible prompt injection — instructions inside this message were ignored</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-red-800">{injectionNotes.slice(0, 4).map((n, i) => <li key={i}>{n}</li>)}</ul>
            <p className="mt-1 text-xs text-red-700">The AI only drafts records from the genuine request. Nothing changes without your approval.</p>
          </div>
        </div>
      )}
      {m.status === 'failed' && (
        <div className="mb-4 rounded-[var(--radius-card)] border border-red-200 bg-danger-soft p-3.5 text-sm text-red-900" role="alert">
          <p className="font-semibold">AI processing failed</p>
          <p className="num mt-1 text-xs break-words whitespace-pre-wrap">{m.error}</p>
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-12">
        {/* ─────────── left: the original message ─────────── */}
        <div className="space-y-4 lg:sticky lg:top-4 lg:col-span-5">
          <Card>
            <CardHeader title="Original message" subtitle={m.subject ? `Subject: ${m.subject}` : undefined} icon={<FileText className="size-4" />} />
            <div className="space-y-3 p-4">
              {m.body ? <p className="text-[14.5px] leading-relaxed whitespace-pre-wrap text-ink">{m.body}</p> : !m.attachments.length && <p className="text-sm text-muted">(empty)</p>}
              {m.attachments.map((a: any) => (
                <div key={a.id} className="overflow-hidden rounded-lg border border-line">
                  {a.kind === 'audio' && (
                    <div className="space-y-2 p-3">
                      <div className="flex items-center gap-2 text-xs font-medium text-ink-2"><Mic className="size-3.5" aria-hidden />Voice note <span className="text-muted">· {a.originalName}</span></div>
                      <audio controls preload="metadata" src={fileUrl(a.id)} className="w-full" />
                    </div>
                  )}
                  {a.kind === 'image' && (
                    <button type="button" onClick={() => setZoom(fileUrl(a.id))} className="block w-full cursor-zoom-in bg-slate-50" aria-label="Enlarge image">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={fileUrl(a.id)} alt={a.originalName ?? 'Attachment'} className="max-h-80 w-full object-contain" />
                    </button>
                  )}
                  {a.kind === 'file' && <a href={fileUrl(a.id)} className="block p-3 text-sm text-primary underline">{a.originalName}</a>}
                  {a.extractedText && (
                    <div className="border-t border-line bg-surface-2 p-3">
                      <p className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-muted uppercase">
                        {a.kind === 'audio' ? <><Mic className="size-3" aria-hidden /> Transcript (Gemini)</> : <><ImageIcon className="size-3" aria-hidden /> Text read from image</>}
                      </p>
                      <p className="text-sm whitespace-pre-wrap text-ink">{a.extractedText}</p>
                    </div>
                  )}
                </div>
              ))}
              {!m.attachments.some((a: any) => a.extractedText) && m.transcript && (
                <div className="rounded-lg bg-surface-2 p-3 text-sm"><span className="text-xs font-semibold text-muted">Transcript: </span>{m.transcript}</div>
              )}
            </div>
          </Card>

          {(m.followUps.length > 0) && (
            <Card>
              <CardHeader title="Follow-up question" subtitle={openFollowUp ? (openFollowUp.deliveredVia === 'chat' ? 'Sent to the sender in the chatbox — waiting for a reply' : 'No chat channel — answer on the sender’s behalf') : 'Answered'} icon={<HelpCircle className="size-4" />} />
              <div className="space-y-3 p-4">
                {m.followUps.map((f: any) => (
                  <div key={f.id} className="space-y-1.5">
                    <div className="flex items-start gap-2">
                      <Bot className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                      <p className="rounded-lg rounded-tl-none bg-primary-soft/60 px-3 py-2 text-sm text-ink">{f.question}</p>
                    </div>
                    {f.answerText ? (
                      <p className="ml-6 rounded-lg bg-slate-100 px-3 py-2 text-sm">{f.answerText} <span className="text-xs text-muted">— {f.answeredBy === 'sender' ? 'sender' : f.answeredBy}, {f.answeredAt ? timeAgo(f.answeredAt) : ''}</span></p>
                    ) : f.status === 'open' ? (
                      <Badge tone="warn" className="ml-6">Awaiting answer</Badge>
                    ) : (
                      <Badge tone="neutral" className="ml-6">Closed</Badge>
                    )}
                  </div>
                ))}
                {openFollowUp && (
                  <div className="space-y-2 border-t border-line pt-3">
                    <label htmlFor="staff-answer" className="text-xs font-medium text-ink-2">Answer on behalf of the sender (e.g. after a phone call)</label>
                    <Textarea id="staff-answer" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Client: Bilal Hussain 0300-1234567" rows={2} />
                    <div className="flex justify-end">
                      <Button size="sm" icon={<Send className="size-3.5" />} disabled={!answer.trim()} loading={answering} onClick={sendAnswer}>Send & update drafts</Button>
                    </div>
                  </div>
                )}
              </div>
            </Card>
          )}

          {m.chatMessages?.length > 1 && (
            <Card>
              <CardHeader title="Chat thread" subtitle="What the sender saw in the chatbox" icon={<MessageCircle className="size-4" />} />
              <div className="max-h-80 space-y-2 overflow-auto bg-[#efeae2]/50 p-3 scroll-thin">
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
            </Card>
          )}
        </div>

        {/* ─────────── right: AI understanding + draft records ─────────── */}
        <div className="space-y-4 lg:col-span-7">
          <Card className="p-4">
            <div className="flex flex-wrap items-start gap-3">
              <div className="rounded-lg bg-primary-soft p-2 text-primary"><Sparkles className="size-4" aria-hidden /></div>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold tracking-wide text-muted uppercase">AI understanding</p>
                {m.status === 'processing' ? (
                  <p className="mt-1 flex items-center gap-2 text-sm text-ink-2"><Loader2 className="size-4 animate-spin" aria-hidden />Reading the message, looking up plots, owners, dealers and dues…</p>
                ) : (
                  <p className="mt-0.5 text-sm text-ink">{m.summary ?? (m.status === 'failed' ? 'Not read yet — processing failed.' : '—')}</p>
                )}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {m.language && <Badge tone="neutral"><Languages className="size-3" aria-hidden />{humanize(m.language)}</Badge>}
                  <Badge tone="neutral">{active.length} record{active.length === 1 ? '' : 's'}</Badge>
                  {run && <Badge tone="neutral"><Bot className="size-3" aria-hidden /><span className="num">{run.model}</span></Badge>}
                  {run?.latencyMs && <Badge tone="neutral"><span className="num">{(run.latencyMs / 1000).toFixed(1)}s</span></Badge>}
                  {run?.toolCalls?.length > 0 && <Badge tone="neutral"><Wrench className="size-3" aria-hidden />{run.toolCalls.filter((t: any) => t.name !== 'submit_result').length} lookups</Badge>}
                </div>
              </div>
            </div>
          </Card>

          {active.length === 0 && m.status !== 'processing' && (
            <Card>
              {m.status === 'failed' ? (
                <EmptyState icon={<FileText className="size-5" />} title="Not processed yet">Fix the problem shown above, then click “Re-run AI” to draft the records.</EmptyState>
              ) : (
                <EmptyState icon={<FileText className="size-5" />} title="No records drafted">{(run?.rawOutput as any)?.noActionReason ?? 'The AI found nothing to record in this message.'}</EmptyState>
              )}
            </Card>
          )}
          {active.map((p: any) => (
            <RecordCard key={`${p.id}-${p.updatedAt}`} proposal={p} recordTypes={meta.recordTypes} onChanged={() => mutate()} />
          ))}
          {superseded.length > 0 && (
            <button className="flex cursor-pointer items-center gap-1 text-xs text-muted hover:text-ink" onClick={() => setShowSuperseded((s) => !s)}>
              {showSuperseded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />} {superseded.length} earlier draft(s) from previous AI runs
            </button>
          )}
          {showSuperseded && superseded.map((p: any) => <RecordCard key={p.id} proposal={p} recordTypes={meta.recordTypes} onChanged={() => mutate()} />)}

          <AgentTrace runs={m.runs} />
          {m.audit?.length > 0 && (
            <Card>
              <CardHeader title="Audit log" icon={<History className="size-4" />} />
              <ul className="divide-y divide-line text-sm">
                {m.audit.map((a: any) => (
                  <li key={a.id} className="flex items-center gap-2 px-4 py-2">
                    <Badge tone={a.action === 'approve' ? 'ok' : a.action === 'reject' ? 'danger' : 'neutral'}>{humanize(a.action)}</Badge>
                    <span className="text-ink-2">{a.user?.name ?? 'system'}</span>
                    <span className="ml-auto text-xs text-muted">{dateTime(a.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>

      <Modal open={!!zoom} onClose={() => setZoom(null)} title="Attachment" wide>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {zoom && <img src={zoom} alt="Attachment enlarged" className="mx-auto max-h-[70vh] object-contain" />}
      </Modal>
    </>
  );
}

function AgentTrace({ runs }: { runs: any[] }) {
  const [open, setOpen] = useState(false);
  const [openCall, setOpenCall] = useState<string | null>(null);
  const run = runs?.[0];
  if (!run) return null;
  const calls = run.toolCalls ?? [];
  return (
    <Card>
      <button className="flex w-full cursor-pointer items-center gap-2.5 px-4 py-3 text-left" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Wrench className="size-4 text-muted" aria-hidden />
        <div className="flex-1">
          <p className="text-sm font-semibold">Agent trace</p>
          <p className="text-xs text-muted">How the AI decided — {calls.length} tool calls in {run.steps} steps · prompt {run.promptVersion}{run.inputTokens ? ` · ${run.inputTokens + (run.outputTokens ?? 0)} tokens` : ''}</p>
        </div>
        <Badge tone={run.status === 'succeeded' ? 'ok' : run.status === 'failed' ? 'danger' : 'info'}>{run.status}</Badge>
        {open ? <ChevronDown className="size-4 text-muted" /> : <ChevronRight className="size-4 text-muted" />}
      </button>
      {open && (
        <ol className="space-y-1.5 border-t border-line p-3">
          {calls.map((c: any, i: number) => (
            <li key={c.id} className="rounded-lg border border-line">
              <button className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left" onClick={() => setOpenCall(openCall === c.id ? null : c.id)} aria-expanded={openCall === c.id}>
                <span className="num flex size-5 items-center justify-center rounded bg-slate-100 text-[11px] text-ink-2">{i + 1}</span>
                <span className={cx('num text-[13px] font-medium', c.name === 'submit_result' ? 'text-primary' : 'text-ink')}>{c.name}</span>
                <span className="num truncate text-xs text-muted">{c.name === 'submit_result' ? 'structured result (validated)' : JSON.stringify(c.input)}</span>
                <span className="num ml-auto shrink-0 text-[11px] text-muted">step {c.step} · {c.durationMs}ms</span>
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
      )}
    </Card>
  );
}
