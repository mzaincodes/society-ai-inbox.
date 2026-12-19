/**
 * Runtime proxy: browser → Next.js (/api/*) → NestJS API (API_URL).
 * Keeps the API URL a runtime setting (works in Docker / any host) and avoids CORS.
 */
const API_URL = (process.env.API_URL ?? 'http://localhost:4000').replace(/\/$/, '');

export const dynamic = 'force-dynamic';

async function proxy(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const url = new URL(req.url);
  const target = `${API_URL}/api/${path.map(encodeURIComponent).join('/')}${url.search}`;
  const headers = new Headers();
  for (const h of ['authorization', 'content-type', 'accept', 'range', 'mcp-session-id']) {
    const v = req.headers.get(h);
    if (v) headers.set(h, v);
  }
  const hasBody = !['GET', 'HEAD'].includes(req.method);
  const res = await fetch(target, {
    method: req.method,
    headers,
    body: hasBody ? req.body : undefined,
    // @ts-expect-error — required by Node fetch when streaming a request body
    duplex: hasBody ? 'half' : undefined,
    cache: 'no-store',
    redirect: 'manual',
  }).catch((e) => new Response(JSON.stringify({ message: `API unreachable at ${API_URL}: ${e.message}` }), { status: 502, headers: { 'content-type': 'application/json' } }));
  const out = new Headers();
  for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control']) {
    const v = res.headers.get(h);
    if (v) out.set(h, v);
  }
  return new Response(res.body, { status: res.status, headers: out });
}

export { proxy as GET, proxy as POST, proxy as PATCH, proxy as PUT, proxy as DELETE };
