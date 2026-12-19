'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import useSWR from 'swr';
import clsx from 'clsx';
import { ArrowLeft, Bot, Camera, Check, CheckCheck, Lightbulb, Loader2, Mic, Paperclip, Plus, Search, Send, Square, Trash2, UserRound, X } from 'lucide-react';
import { WavRecorder } from '@/lib/recorder';
import { SAMPLES } from '@/lib/samples';

const fetcher = (u: string) => fetch(u).then((r) => (r.ok ? r.json() : Promise.reject(r)));

type Conversation = { id: string; senderName: string; senderPhone: string; senderRole: string; updatedAt: string; messages: ChatMsg[] };
type ChatMsg = {
  id: string;
  direction: 'inbound' | 'outbound';
  kind: string;
  text: string | null;
  createdAt: string;
  attachment: { id: string; kind: string; mimeType: string; originalName: string | null; extractedText: string | null } | null;
  inboxMessage: { id: string; status: string; transcript: string | null } | null;
};

const ROLE_LABEL: Record<string, string> = { dealer: 'Dealer', resident: 'Resident', staff: 'Staff', public: 'New contact' };
const ROLE_TONE: Record<string, string> = { dealer: 'bg-blue-100 text-blue-800', resident: 'bg-emerald-100 text-emerald-800', staff: 'bg-amber-100 text-amber-800', public: 'bg-violet-100 text-violet-800' };
const initials = (n: string) => n.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
};

export default function ChatPage() {
  const { data: convs, mutate: refreshConvs } = useSWR<Conversation[]>('/api/chat/conversations', fetcher, { refreshInterval: 4000 });
  const [activeId, setActiveId] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [filter, setFilter] = useState('');

  useEffect(() => {
    const saved = typeof window !== 'undefined' ? localStorage.getItem('chat.active') : null;
    if (saved) setActiveId(saved);
  }, []);
  useEffect(() => {
    if (activeId) localStorage.setItem('chat.active', activeId);
  }, [activeId]);

  const active = convs?.find((c) => c.id === activeId) ?? null;
  const list = (convs ?? []).filter((c) => !filter || c.senderName.toLowerCase().includes(filter.toLowerCase()) || c.senderPhone.includes(filter));

  return (
    <div className="flex h-dvh justify-center lg:p-4">
      <div className="flex h-full w-full max-w-[1400px] overflow-hidden bg-white shadow-xl lg:rounded-xl">
        {/* conversation list */}
        <aside className={clsx('flex w-full flex-col border-r border-line md:w-[340px] md:shrink-0', active && 'hidden md:flex')}>
          <header className="flex items-center gap-3 bg-[var(--color-brand-dark)] px-4 py-3 text-white">
            <div className="flex size-9 items-center justify-center rounded-full bg-teal-400/20"><Bot className="size-5 text-teal-200" aria-hidden /></div>
            <div className="min-w-0 flex-1">
              <h1 className="text-[15px] font-semibold">Society Chat</h1>
              <p className="text-[11px] text-teal-100/70">Message the office — text, voice or photo</p>
            </div>
            <button onClick={() => setNewOpen(true)} className="cursor-pointer rounded-full p-2 hover:bg-white/10" aria-label="New conversation" title="New conversation">
              <Plus className="size-5" />
            </button>
          </header>
          <div className="border-b border-line p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
              <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search or start a new chat" aria-label="Search conversations" className="h-9 w-full rounded-lg bg-slate-100 pr-3 pl-9 text-sm outline-none focus:ring-2 focus:ring-teal-600/30" />
            </div>
          </div>
          <p className="px-4 pt-3 pb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">Chat as…</p>
          <ul className="flex-1 overflow-y-auto scroll-thin">
            {!convs && [0, 1, 2, 3].map((i) => <li key={i} className="mx-3 my-2 h-14 animate-pulse rounded-lg bg-slate-100" />)}
            {list.map((c) => {
              const last = c.messages?.[0];
              return (
                <li key={c.id}>
                  <button onClick={() => setActiveId(c.id)} className={clsx('flex w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-slate-50', activeId === c.id && 'bg-slate-100')}>
                    <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-slate-200 text-sm font-semibold text-slate-700">{initials(c.senderName) || <UserRound className="size-5" />}</div>
                    <div className="min-w-0 flex-1 border-b border-slate-100 pb-2.5">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[14.5px] font-medium">{c.senderName}</span>
                        <span className="ml-auto shrink-0 text-[11px] text-muted">{last ? time(last.createdAt) : ''}</span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <span className={clsx('rounded px-1.5 py-px text-[10px] font-medium', ROLE_TONE[c.senderRole] ?? ROLE_TONE.public)}>{ROLE_LABEL[c.senderRole] ?? c.senderRole}</span>
                        <span className="truncate text-[13px] text-muted">{last ? (last.direction === 'outbound' ? 'Office: ' : 'You: ') + (last.text ?? (last.kind === 'audio' ? 'Voice note' : 'Photo')) : c.senderPhone}</span>
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="border-t border-line px-4 py-2 text-[11px] text-muted">Demo simulator — stands in for WhatsApp. Messages go to the AI inbox for staff review.</p>
        </aside>

        {/* thread */}
        <section className={clsx('flex min-w-0 flex-1 flex-col', !active && 'hidden md:flex')}>
          {active ? <Thread key={active.id} conv={active} onBack={() => setActiveId(null)} onSent={() => refreshConvs()} /> : <Welcome />}
        </section>
      </div>
      {newOpen && <NewConversation onClose={() => setNewOpen(false)} onCreated={(c) => { refreshConvs(); setActiveId(c.id); setNewOpen(false); }} />}
    </div>
  );
}

function Welcome() {
  return (
    <div className="wall flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <div className="flex size-16 items-center justify-center rounded-full bg-white shadow"><Bot className="size-8 text-[var(--color-brand)]" aria-hidden /></div>
      <h2 className="text-xl font-semibold">Pick who you are on the left</h2>
      <p className="max-w-md text-sm text-muted">Chat as a dealer, a resident, a recovery officer or a new contact. Send text in English or Roman Urdu, record a voice note, or snap a deposit slip — the AI assistant replies here if it needs anything.</p>
    </div>
  );
}

function Thread({ conv, onBack, onSent }: { conv: Conversation; onBack: () => void; onSent: () => void }) {
  const { data: msgs, mutate } = useSWR<ChatMsg[]>(`/api/chat/conversations/${conv.id}/messages`, fetcher, { refreshInterval: 1500 });
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [showSamples, setShowSamples] = useState(false);
  const [rec, setRec] = useState<{ r: WavRecorder; started: number } | null>(null);
  const [level, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [pendingFile, setPendingFile] = useState<{ file: File; url: string } | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [msgs?.length]);
  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - rec.started) / 1000)), 250);
    return () => clearInterval(t);
  }, [rec]);

  const processing = useMemo(() => {
    if (!msgs?.length) return false;
    const lastIn = [...msgs].reverse().find((m) => m.direction === 'inbound');
    if (!lastIn?.inboxMessage) return false;
    const lastOut = [...msgs].reverse().find((m) => m.direction === 'outbound');
    return lastIn.inboxMessage.status === 'processing' && (!lastOut || new Date(lastOut.createdAt) < new Date(lastIn.createdAt));
  }, [msgs]);

  async function send(payload: { text?: string; file?: Blob; filename?: string }) {
    setSending(true);
    setError('');
    try {
      const fd = new FormData();
      if (payload.text) fd.set('text', payload.text);
      if (payload.file) fd.set('file', payload.file, payload.filename ?? 'file');
      const res = await fetch(`/api/chat/conversations/${conv.id}/messages`, { method: 'POST', body: fd });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message ?? 'Failed to send');
      setText('');
      setPendingFile(null);
      mutate();
      onSent();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSending(false);
    }
  }

  async function startRec() {
    setError('');
    try {
      const r = new WavRecorder();
      r.onLevel = setLevel;
      await r.start();
      setRec({ r, started: Date.now() });
      setElapsed(0);
    } catch {
      setError('Microphone permission is needed to record a voice note. You can also attach an audio file.');
    }
  }
  async function stopRec(sendIt: boolean) {
    if (!rec) return;
    if (!sendIt) {
      rec.r.cancel();
      setRec(null);
      return;
    }
    const blob = await rec.r.stop();
    setRec(null);
    if (blob.size < 2000) return setError('Recording was too short.');
    await send({ file: blob, filename: `voice-note-${Date.now()}.wav`, text: text.trim() || undefined });
  }

  function pickFile(f: File | undefined) {
    if (!f) return;
    setPendingFile({ file: f, url: URL.createObjectURL(f) });
  }

  const samples = SAMPLES.filter((s) => s.roles.includes(conv.senderRole));
  const otherSamples = SAMPLES.filter((s) => !s.roles.includes(conv.senderRole));

  // group by day
  const groups: { day: string; items: ChatMsg[] }[] = [];
  for (const m of msgs ?? []) {
    const day = dayLabel(m.createdAt);
    if (!groups.length || groups[groups.length - 1].day !== day) groups.push({ day, items: [] });
    groups[groups.length - 1].items.push(m);
  }

  return (
    <>
      <header className="flex items-center gap-3 border-b border-line bg-slate-50 px-3 py-2.5">
        <button onClick={onBack} className="cursor-pointer rounded-full p-1.5 hover:bg-slate-200 md:hidden" aria-label="Back to conversations"><ArrowLeft className="size-5" /></button>
        <div className="flex size-10 items-center justify-center rounded-full bg-slate-200 text-sm font-semibold text-slate-700">{initials(conv.senderName)}</div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-medium">You are: {conv.senderName}</p>
          <p className="num truncate text-xs text-muted">{conv.senderPhone} · chatting with the Society office (AI assistant)</p>
        </div>
        <button onClick={() => setShowSamples((s) => !s)} className={clsx('flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors', showSamples ? 'bg-[var(--color-brand)] text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100')} aria-expanded={showSamples}>
          <Lightbulb className="size-3.5" aria-hidden /> Examples
        </button>
      </header>

      {showSamples && (
        <div className="max-h-56 overflow-y-auto border-b border-line bg-white p-3 scroll-thin">
          <p className="mb-2 text-[11px] font-semibold tracking-wide text-muted uppercase">Tap to put in the message box</p>
          <div className="flex flex-wrap gap-2">
            {[...samples, ...otherSamples].map((s) => (
              <button key={s.label} onClick={() => { setText(s.text); setShowSamples(false); taRef.current?.focus(); }} className={clsx('cursor-pointer rounded-full px-3 py-1.5 text-left text-xs ring-1 transition-colors', samples.includes(s) ? 'bg-teal-50 text-teal-900 ring-teal-200 hover:bg-teal-100' : 'bg-slate-50 text-slate-700 ring-slate-200 hover:bg-slate-100')}>
                {s.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="wall flex-1 overflow-y-auto px-3 py-4 sm:px-10 scroll-thin" aria-live="polite">
        {!msgs && <div className="flex justify-center pt-10"><Loader2 className="size-5 animate-spin text-muted" /></div>}
        {msgs?.length === 0 && (
          <div className="mx-auto mt-6 max-w-sm rounded-lg bg-[#fff5c4] px-4 py-2.5 text-center text-xs text-amber-900 shadow-sm">
            Send a message, voice note or photo. Try “Examples” above for messages from the brief.
          </div>
        )}
        {groups.map((g) => (
          <div key={g.day} className="space-y-1.5">
            <div className="sticky top-0 z-10 flex justify-center py-2"><span className="rounded-md bg-white/90 px-3 py-1 text-[11px] text-slate-600 shadow-sm">{g.day}</span></div>
            {g.items.map((m) => <Bubble key={m.id} m={m} />)}
          </div>
        ))}
        {processing && (
          <div className="mt-2 flex justify-start">
            <div className="flex items-center gap-2 rounded-lg rounded-tl-none bg-white px-3 py-2 text-xs text-muted shadow-sm">
              <span className="typing flex gap-0.5 text-lg leading-none text-slate-400"><span>•</span><span>•</span><span>•</span></span>
              Office assistant is reading your message…
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {error && <div className="flex items-center gap-2 bg-red-50 px-4 py-2 text-xs text-red-700" role="alert">{error}<button className="ml-auto cursor-pointer" onClick={() => setError('')} aria-label="Dismiss"><X className="size-3.5" /></button></div>}

      {pendingFile && (
        <div className="flex items-center gap-3 border-t border-line bg-slate-50 px-4 py-2">
          {pendingFile.file.type.startsWith('image/') ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={pendingFile.url} alt="Selected" className="size-14 rounded-md object-cover" />
          ) : (
            <audio src={pendingFile.url} controls className="h-9" />
          )}
          <p className="min-w-0 flex-1 truncate text-xs text-muted">{pendingFile.file.name} · add a caption below (optional)</p>
          <button onClick={() => setPendingFile(null)} className="cursor-pointer rounded-full p-1.5 text-muted hover:bg-slate-200" aria-label="Remove attachment"><X className="size-4" /></button>
        </div>
      )}

      <footer className="flex items-end gap-2 bg-slate-50 px-3 py-2.5">
        <input ref={imgRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ''; }} />
        <input ref={fileRef} type="file" accept="image/*,audio/*,.ogg,.opus,.m4a,.mp3,.wav" className="hidden" onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ''; }} />
        {rec ? (
          <div className="flex h-11 flex-1 items-center gap-3 rounded-full bg-white px-4 shadow-sm">
            <span className="rec-dot size-2.5 rounded-full bg-red-500" aria-hidden />
            <span className="num text-sm text-slate-700">{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}</span>
            <div className="flex h-6 flex-1 items-center gap-0.5" aria-hidden>
              {Array.from({ length: 28 }).map((_, i) => (
                <span key={i} className="w-1 rounded-full bg-teal-600/70" style={{ height: `${Math.max(12, Math.min(100, level * 100 * (0.5 + Math.abs(Math.sin(i + elapsed)))))}%` }} />
              ))}
            </div>
            <button onClick={() => stopRec(false)} className="cursor-pointer rounded-full p-1.5 text-slate-500 hover:bg-slate-100 hover:text-red-600" aria-label="Discard recording"><Trash2 className="size-4" /></button>
          </div>
        ) : (
          <>
            <button onClick={() => fileRef.current?.click()} className="flex size-11 cursor-pointer items-center justify-center rounded-full text-slate-600 hover:bg-slate-200" aria-label="Attach image or audio file" title="Attach image / audio file"><Paperclip className="size-5" /></button>
            <button onClick={() => imgRef.current?.click()} className="flex size-11 cursor-pointer items-center justify-center rounded-full text-slate-600 hover:bg-slate-200" aria-label="Take or choose a photo" title="Photo (receipt, deposit slip)"><Camera className="size-5" /></button>
            <label htmlFor="composer" className="sr-only">Message</label>
            <textarea
              id="composer"
              ref={taRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (pendingFile) send({ text: text.trim() || undefined, file: pendingFile.file, filename: pendingFile.file.name });
                  else if (text.trim()) send({ text: text.trim() });
                }
              }}
              rows={1}
              placeholder="Type a message (English / Roman Urdu)"
              className="max-h-36 min-h-11 flex-1 resize-none rounded-3xl bg-white px-4 py-2.5 text-[15px] shadow-sm outline-none focus:ring-2 focus:ring-teal-600/30"
            />
          </>
        )}
        {rec ? (
          <button onClick={() => stopRec(true)} className="flex size-11 cursor-pointer items-center justify-center rounded-full bg-[var(--color-brand)] text-white hover:brightness-110" aria-label="Send voice note"><Send className="size-5" /></button>
        ) : text.trim() || pendingFile ? (
          <button
            disabled={sending}
            onClick={() => (pendingFile ? send({ text: text.trim() || undefined, file: pendingFile.file, filename: pendingFile.file.name }) : send({ text: text.trim() }))}
            className="flex size-11 cursor-pointer items-center justify-center rounded-full bg-[var(--color-brand)] text-white hover:brightness-110 disabled:opacity-60"
            aria-label="Send message"
          >
            {sending ? <Loader2 className="size-5 animate-spin" /> : <Send className="size-5" />}
          </button>
        ) : (
          <button onClick={startRec} disabled={sending} className="flex size-11 cursor-pointer items-center justify-center rounded-full bg-[var(--color-brand)] text-white hover:brightness-110 disabled:opacity-60" aria-label="Record voice note" title="Record a voice note">
            {sending ? <Loader2 className="size-5 animate-spin" /> : <Mic className="size-5" />}
          </button>
        )}
      </footer>
    </>
  );
}

function Bubble({ m }: { m: ChatMsg }) {
  const mine = m.direction === 'inbound';
  const auto = m.kind === 'system';
  const delivered = m.inboxMessage && m.inboxMessage.status !== 'processing';
  return (
    <div className={clsx('flex', mine ? 'justify-end' : 'justify-start')}>
      <div className={clsx('relative max-w-[82%] rounded-lg px-2.5 pt-1.5 pb-1 text-[14.5px] shadow-sm sm:max-w-[65%]', mine ? 'rounded-tr-none bg-[var(--color-out)]' : 'rounded-tl-none bg-[var(--color-in)]')}>
        {!mine && <p className="mb-0.5 flex items-center gap-1 text-[11px] font-semibold text-[var(--color-brand)]"><Bot className="size-3" aria-hidden />Society office{auto ? ' · auto-reply' : ''}</p>}
        {m.attachment?.kind === 'image' && (
          <a href={`/api/files/${m.attachment.id}`} target="_blank" rel="noreferrer" className="mb-1 block overflow-hidden rounded-md">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/files/${m.attachment.id}`} alt={m.attachment.originalName ?? 'Photo'} className="max-h-72 w-full object-cover" />
          </a>
        )}
        {m.attachment?.kind === 'audio' && (
          <div className="mb-1 min-w-60">
            <audio controls preload="metadata" src={`/api/files/${m.attachment.id}`} className="h-10 w-full" />
            {(m.attachment.extractedText || m.inboxMessage?.transcript) && <p className="mt-1 rounded bg-black/5 px-2 py-1 text-xs text-slate-600 italic">“{m.attachment.extractedText ?? m.inboxMessage?.transcript}”</p>}
          </div>
        )}
        {m.text && <p className="pr-12 whitespace-pre-wrap break-words">{m.text}</p>}
        <p className={clsx('flex items-center justify-end gap-1 text-[10.5px] text-slate-500', m.text ? '-mt-3' : '')}>
          {time(m.createdAt)}
          {mine && (delivered ? <CheckCheck className="size-3.5 text-sky-500" aria-label="Read by assistant" /> : <Check className="size-3.5" aria-label="Sent" />)}
        </p>
      </div>
    </div>
  );
}

function NewConversation({ onClose, onCreated }: { onClose: () => void; onCreated: (c: Conversation) => void }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState('public');
  const [err, setErr] = useState('');
  async function create(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/chat/conversations', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ senderName: name, senderPhone: phone, senderRole: role }) });
    if (!res.ok) return setErr((await res.json()).message ?? 'Failed');
    onCreated(await res.json());
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label="New conversation" onClick={onClose}>
      <form onSubmit={create} onClick={(e) => e.stopPropagation()} className="w-full max-w-sm space-y-3 rounded-xl bg-white p-5 shadow-2xl">
        <h2 className="text-base font-semibold">New conversation</h2>
        <p className="text-xs text-muted">Chat as a new sender. If the phone matches a registered owner or dealer, the assistant will recognise them.</p>
        <label className="block text-xs font-medium text-slate-700">Name<input required value={name} onChange={(e) => setName(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-teal-600" /></label>
        <label className="block text-xs font-medium text-slate-700">Phone<input required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0300-1234567" className="num mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-teal-600" /></label>
        <label className="block text-xs font-medium text-slate-700">Role
          <select value={role} onChange={(e) => setRole(e.target.value)} className="mt-1 h-10 w-full cursor-pointer rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-teal-600">
            <option value="public">New contact / buyer</option>
            <option value="resident">Resident / owner</option>
            <option value="dealer">Dealer</option>
            <option value="staff">Staff</option>
          </select>
        </label>
        {err && <p className="text-xs text-red-600">{err}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="h-9 cursor-pointer rounded-lg px-3 text-sm hover:bg-slate-100">Cancel</button>
          <button type="submit" className="h-9 cursor-pointer rounded-lg bg-[var(--color-brand)] px-4 text-sm font-medium text-white hover:brightness-110">Start chat</button>
        </div>
      </form>
    </div>
  );
}
