'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Mail, Paperclip, Smartphone, StickyNote, Upload, X } from 'lucide-react';
import { api } from '@/lib/api';
import { Button, Card, CardHeader, Field, Input, Textarea, cx } from '@/components/ui';
import { PageHeader } from '@/components/shell';
import { useToast } from '@/components/toast';

const SAMPLES = {
  sms: [
    { label: 'PrimeBank credit (IBFT)', sender: 'PrimeBank', body: 'Dear Customer, PKR 85,000.00 has been credited to your A/C **4821 via IBFT from NASREEN AKHTAR on 15-Dec-2026. Ref# PB-990213. Avl Bal PKR 2,341,200.00' },
    { label: 'Crescent Bank cash deposit', sender: 'Crescent Bank', body: 'Crescent Bank: Cash deposit of Rs. 1,00,000 in A/C xxxx7731 on 16/12/2026 by ZUBAIR AHMED. Txn ID CB-7731-55102. Thank you.' },
  ],
  email: [
    { label: 'Transfer request', sender: 'Nasreen Akhtar', contact: 'nasreen.akhtar@example.com', subject: 'Transfer of plot C-14', body: 'Dear Sir,\n\nI want to transfer my plot C-14 to my son Bilal Akhtar (CNIC 35202-5566778-9, phone 0300-7654321). Please let me know the procedure and charges.\n\nRegards,\nNasreen Akhtar' },
    { label: 'Possession', sender: 'Khalid Mehmood', contact: 'khalid.m@example.com', subject: 'Possession letter D-40', body: 'Assalam o Alaikum,\nMujhe plot D-40 ka possession letter chahiye. Main 10 January ko site visit karna chahta hoon.\nKhalid Mehmood' },
  ],
  manual: [{ label: 'Walk-in note', sender: 'Front desk', body: 'Walk-in client Saad Qureshi 0333-2223344 interested in 1 kanal plot in block C, budget 1.5 crore. Wants a callback on Monday.' }],
};

type Channel = keyof typeof SAMPLES;

export default function IntakePage() {
  const router = useRouter();
  const toast = useToast();
  const [channel, setChannel] = useState<Channel>('sms');
  const [senderName, setSenderName] = useState('');
  const [senderContact, setSenderContact] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  function fill(s: any) {
    setSenderName(s.sender ?? '');
    setSenderContact(s.contact ?? '');
    setSubject(s.subject ?? '');
    setBody(s.body ?? '');
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim() && !files.length) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set('channel', channel);
      if (senderName) fd.set('senderName', senderName);
      if (senderContact) fd.set('senderContact', senderContact);
      if (subject) fd.set('subject', subject);
      if (body) fd.set('body', body);
      for (const f of files) fd.append('files', f);
      const msg = await api<any>('/inbox', { method: 'POST', body: fd });
      toast.push({ tone: 'ok', title: 'Message added — AI is processing it' });
      router.push(`/messages/${msg.id}`);
    } catch (err: any) {
      toast.push({ tone: 'error', title: 'Could not submit', detail: err.message });
    } finally {
      setBusy(false);
    }
  }

  const CH = [
    { k: 'sms' as const, label: 'Bank SMS', icon: Smartphone, hint: 'Paste a bank credit / deposit SMS' },
    { k: 'email' as const, label: 'Email', icon: Mail, hint: 'Paste an email or upload a .eml file' },
    { k: 'manual' as const, label: 'Manual note', icon: StickyNote, hint: 'Phone call notes, walk-ins, scanned slips' },
  ];

  return (
    <>
      <PageHeader title="New intake" subtitle="For channels other than the chatbox. WhatsApp-style messages, voice notes and photos come in through the chatbox app." />
      <form onSubmit={submit} className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Message" />
          <div className="space-y-4 p-4">
            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Channel">
              {CH.map((c) => (
                <button type="button" role="radio" aria-checked={channel === c.k} key={c.k} onClick={() => setChannel(c.k)}
                  className={cx('flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-left transition-colors', channel === c.k ? 'border-primary bg-primary-soft/40 ring-2 ring-primary/15' : 'border-line hover:border-line-strong')}>
                  <c.icon className={cx('mt-0.5 size-4', channel === c.k ? 'text-primary' : 'text-muted')} aria-hidden />
                  <span><span className="block text-sm font-medium">{c.label}</span><span className="block text-xs text-muted">{c.hint}</span></span>
                </button>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={channel === 'sms' ? 'Bank / sender' : 'Sender name'} htmlFor="sn"><Input id="sn" value={senderName} onChange={(e) => setSenderName(e.target.value)} /></Field>
              <Field label={channel === 'email' ? 'Email address' : 'Phone (optional)'} htmlFor="sc"><Input id="sc" className="num" value={senderContact} onChange={(e) => setSenderContact(e.target.value)} /></Field>
            </div>
            {channel === 'email' && <Field label="Subject" htmlFor="subj"><Input id="subj" value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>}
            <Field label="Text" htmlFor="body" hint="English, Roman Urdu or Urdu.">
              <Textarea id="body" rows={7} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Paste the SMS / email / note here…" />
            </Field>
            <div>
              <input ref={fileRef} type="file" multiple accept="image/*,audio/*,.eml,.pdf,.ogg,.opus,.m4a" className="hidden" onChange={(e) => setFiles([...files, ...Array.from(e.target.files ?? [])])} />
              <Button type="button" variant="outline" size="sm" icon={<Paperclip className="size-3.5" />} onClick={() => fileRef.current?.click()}>Attach image / audio / .eml</Button>
              {files.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-2">
                  {files.map((f, i) => (
                    <li key={i} className="flex items-center gap-1.5 rounded-md bg-slate-100 px-2 py-1 text-xs">
                      {f.name}
                      <button type="button" className="cursor-pointer text-muted hover:text-danger" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}><X className="size-3" /></button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex justify-end border-t border-line pt-4">
              <Button type="submit" loading={busy} icon={<Upload className="size-4" />} disabled={!body.trim() && !files.length}>Send to AI inbox</Button>
            </div>
          </div>
        </Card>
        <Card>
          <CardHeader title="Sample messages" subtitle="Click to fill the form" />
          <ul className="divide-y divide-line">
            {SAMPLES[channel].map((s: any) => (
              <li key={s.label}>
                <button type="button" onClick={() => fill(s)} className="w-full cursor-pointer px-4 py-3 text-left hover:bg-surface-2">
                  <p className="text-sm font-medium">{s.label}</p>
                  <p className="mt-0.5 line-clamp-3 text-xs text-muted">{s.body}</p>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </form>
    </>
  );
}
