'use client';
import { Plug, ShieldCheck, Wrench } from 'lucide-react';
import { useApi } from '@/lib/api';
import { Badge, Card, CardHeader } from '@/components/ui';
import { PageHeader } from '@/components/shell';

export default function McpPage() {
  const { data: meta } = useApi<any>('/meta');
  const { data: mcp } = useApi<{ token: string | null }>(meta?.mcpAuth ? '/auth/mcp-token' : null);
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const stdio = JSON.stringify({ mcpServers: { 'society-inbox': { command: 'node', args: ['<repo>/apps/api/dist/mcp/stdio.js'], env: { DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/inbox' } } } }, null, 2);
  const http = JSON.stringify({ mcpServers: { 'society-inbox': { type: 'http', url: `${origin}/api/mcp`, ...(meta?.mcpAuth ? { headers: { Authorization: `Bearer ${mcp?.token ?? '<MCP_TOKEN>'}` } } : {}) } } }, null, 2);

  return (
    <>
      <PageHeader title="Tools & MCP" subtitle="The agent's tools are a single registry — the same code is exposed as an MCP server for Claude Desktop, Claude Code or any MCP client." />
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader title="Tool registry" subtitle="Read-only lookups the agent calls before drafting a record" icon={<Wrench className="size-4" />} />
          <ul className="divide-y divide-line">
            {(meta?.tools ?? []).map((t: any) => (
              <li key={t.name} className="px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="num text-sm font-medium text-primary">{t.name}</span>
                  <Badge tone={t.readOnly ? 'ok' : 'warn'}>{t.readOnly ? 'read-only' : 'draft only'}</Badge>
                  <span className="num ml-auto text-xs text-muted">{t.params.join(', ') || 'no params'}</span>
                </div>
                <p className="mt-0.5 text-sm text-ink-2">{t.description}</p>
              </li>
            ))}
          </ul>
        </Card>
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader title="Connect over HTTP" subtitle="Streamable HTTP, stateless" icon={<Plug className="size-4" />} />
            <div className="p-4"><pre className="num overflow-auto rounded-lg bg-slate-950 p-3 text-xs text-slate-100">{http}</pre></div>
          </Card>
          <Card>
            <CardHeader title="Connect over stdio" subtitle="Claude Desktop / Claude Code config" icon={<Plug className="size-4" />} />
            <div className="space-y-2 p-4">
              <pre className="num overflow-auto rounded-lg bg-slate-950 p-3 text-xs text-slate-100">{stdio}</pre>
              <p className="text-xs text-muted">Claude Code: <code className="num">claude mcp add society-inbox -- node apps/api/dist/mcp/stdio.js</code></p>
            </div>
          </Card>
          <Card className="p-4">
            <div className="flex items-start gap-2.5 text-sm">
              <ShieldCheck className="mt-0.5 size-4 text-ok" aria-hidden />
              <p className="text-ink-2">There is no approve / commit tool. MCP clients can look things up, submit a message, or create a <b>draft</b> — a staff member still approves it here.</p>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
