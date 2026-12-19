'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Sparkles, MessageSquareText, Mic, Receipt, ShieldCheck } from 'lucide-react';
import { api, TOKEN_KEY, USER_KEY } from '@/lib/api';
import { Button, Field, Input } from '@/components/ui';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('admin@etihad.demo');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [demo, setDemo] = useState<{ users: { name: string; email: string; title: string }[]; password: string | null } | null>(null);

  useEffect(() => {
    api<{ users: { name: string; email: string; title: string }[]; password: string | null }>('/auth/demo-users')
      .then((d) => {
        setDemo(d);
        if (d.password) setPassword(d.password);
      })
      .catch(() => undefined);
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await api<{ token: string; user: unknown }>('/auth/login', { method: 'POST', json: { email, password } });
      localStorage.setItem(TOKEN_KEY, res.token);
      localStorage.setItem(USER_KEY, JSON.stringify(res.user));
      router.replace('/');
    } catch (err: any) {
      setError(err.message ?? 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-[#0b3b38] p-10 text-white lg:flex">
        <div className="flex items-center gap-2.5">
          <div className="flex size-10 items-center justify-center rounded-lg bg-teal-400/15 text-teal-200">
            <Sparkles className="size-5" aria-hidden />
          </div>
          <span className="text-lg font-semibold">Society Inbox</span>
        </div>
        <div className="max-w-md">
          <h1 className="text-3xl leading-tight font-semibold">Every WhatsApp, voice note and deposit slip — turned into a proper record.</h1>
          <p className="mt-3 text-teal-100/80">The AI reads English and Roman Urdu, checks plots, owners, dealers and dues, and drafts the record. Your team reviews and approves.</p>
          <ul className="mt-8 space-y-3 text-sm text-teal-50">
            {[
              [MessageSquareText, 'Routes to 6 departments, splits multi-intent messages'],
              [Mic, 'Understands Urdu & Roman Urdu voice notes'],
              [Receipt, 'Reads receipts, deposit slips and bank SMS'],
              [ShieldCheck, 'Nothing is saved until a staff member approves'],
            ].map(([Icon, t]: any) => (
              <li key={t} className="flex items-center gap-3">
                <span className="rounded-md bg-white/10 p-1.5"><Icon className="size-4" aria-hidden /></span>
                {t}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-teal-200/60">Demo / proof of concept</p>
      </div>

      <div className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm">
          <h2 className="text-xl font-semibold">Staff sign in</h2>
          <p className="mt-1 text-sm text-muted">Review and approve records from the AI inbox.</p>
          <div className="mt-6 space-y-4">
            <Field label="Email" htmlFor="email">
              <Input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </Field>
            <Field label="Password" htmlFor="password">
              <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </Field>
            {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>}
            <Button type="submit" loading={loading} className="w-full">Sign in</Button>
          </div>
          {demo && (
            <div className="mt-8 rounded-lg border border-line bg-surface p-3">
              <p className="text-xs font-medium text-ink-2">{demo.password ? <>Demo accounts (password <span className="num">{demo.password}</span>) — any user can approve</> : 'Staff accounts — ask the admin for the password · any user can approve'}</p>
              <div className="mt-2 grid gap-1">
                {demo.users.map((u) => (
                  <button type="button" key={u.email} onClick={() => setEmail(u.email)} className="flex cursor-pointer items-center justify-between rounded-md px-2 py-1.5 text-left text-xs hover:bg-surface-2">
                    <span className="font-medium">{u.name}</span>
                    <span className="text-muted">{u.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
