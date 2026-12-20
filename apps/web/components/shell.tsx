'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Inbox, Database, Building2, PlusCircle, Gauge, Plug, LogOut, MessageCircle, Menu, X, Sparkles } from 'lucide-react';
import { getToken, getUser, logout, useApi } from '@/lib/api';
import { cx } from './ui';

const NAV = [
  { href: '/', label: 'Inbox', icon: Inbox, exact: true },
  { href: '/records', label: 'Department records', icon: Database },
  { href: '/reference', label: 'Plots & people', icon: Building2 },
  // { href: '/intake', label: 'New intake', icon: PlusCircle },
  { href: '/eval', label: 'Accuracy', icon: Gauge },
  { href: '/mcp', label: 'Tools & MCP', icon: Plug },
];

export function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [user, setUser] = useState<ReturnType<typeof getUser>>(null);
  const { data: stats } = useApi<any>(ready ? '/inbox/stats' : null, { refreshInterval: 5000 });
  const { data: meta } = useApi<any>(ready ? '/meta' : null);
  const chatUrl = meta?.chatUrl || process.env.NEXT_PUBLIC_CHAT_URL || (typeof window !== 'undefined' ? `${window.location.protocol}//${window.location.hostname}:3001` : '#');

  useEffect(() => {
    if (!getToken()) router.replace('/login');
    else {
      setUser(getUser());
      setReady(true);
    }
  }, [router]);
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  if (!ready) return <div className="min-h-screen" />;
  const pending = (stats?.status?.needs_review ?? 0) + (stats?.status?.needs_info ?? 0);

  const nav = (
    <nav className="flex flex-col gap-0.5" aria-label="Main">
      {NAV.map((n) => {
        const active = n.exact ? pathname === n.href || pathname.startsWith('/messages') : pathname.startsWith(n.href);
        const Icon = n.icon;
        return (
          <Link
            key={n.href}
            href={n.href}
            className={cx(
              'flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] font-medium transition-colors',
              active ? 'bg-white/10 text-white' : 'text-teal-100/80 hover:bg-white/5 hover:text-white',
            )}
          >
            <Icon className="size-4" aria-hidden />
            <span className="flex-1">{n.label}</span>
            {n.href === '/' && pending > 0 && <span className="num rounded-md bg-amber-400 px-1.5 text-[11px] font-semibold text-amber-950">{pending}</span>}
          </Link>
        );
      })}
    </nav>
  );

  const side = (
    <div className="flex h-full flex-col bg-[#0b3b38] px-3 py-4">
      <div className="mb-6 flex items-center gap-2.5 px-2">
        <div className="flex size-9 items-center justify-center rounded-lg bg-teal-400/15 text-teal-200">
          <Sparkles className="size-5" aria-hidden />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-white">{meta?.orgName ?? 'Society Inbox'}</p>
          <p className="text-[11px] text-teal-200/70">AI intake & review</p>
        </div>
      </div>
      {nav}
      <a href={chatUrl} target="_blank" rel="noreferrer" className="mt-4 flex items-center gap-2.5 rounded-lg border border-white/10 px-3 py-2 text-[13px] font-medium text-teal-100 transition-colors hover:bg-white/5">
        <MessageCircle className="size-4" aria-hidden /> Open chatbox ↗
      </a>
      <div className="mt-auto rounded-lg bg-white/5 p-3">
        <div className="flex items-center gap-2">
          <span className={cx('size-2 rounded-full', meta?.ai?.configured ? 'bg-emerald-400' : 'bg-amber-400')} aria-hidden />
          <p className="text-[12px] text-teal-50">{meta?.ai?.configured ? 'Gemini connected' : 'AI key missing'}</p>
        </div>
        <p className="num mt-1 truncate text-[11px] text-teal-200/60" title={meta?.ai?.models?.join(' → ')}>{meta?.ai?.models?.[0] ?? '—'}</p>
      </div>
      <div className="mt-3 flex items-center gap-2.5 border-t border-white/10 px-2 pt-3">
        <div className="flex size-8 items-center justify-center rounded-full bg-teal-300/20 text-xs font-semibold text-teal-100">{user?.name?.slice(0, 1) ?? '?'}</div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-white">{user?.name}</p>
          <p className="truncate text-[11px] text-teal-200/70">{user?.title}</p>
        </div>
        <button onClick={logout} className="cursor-pointer rounded-md p-1.5 text-teal-200/80 hover:bg-white/10 hover:text-white" aria-label="Log out" title="Log out">
          <LogOut className="size-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:pl-60">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 lg:block">{side}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64">{side}</aside>
        </div>
      )}
      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-surface/90 px-4 backdrop-blur lg:hidden">
        <button onClick={() => setOpen((o) => !o)} className="cursor-pointer rounded-md p-2 hover:bg-slate-100" aria-label="Open menu">
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
        <p className="text-sm font-semibold">{meta?.orgName ?? 'Society Inbox'}</p>
      </header>
      <main className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8">{children}</main>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-ink">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}
