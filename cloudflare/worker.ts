import { GET, POST } from '../app/api/monid/[action]/route';
import { cdns } from '../lib/monid/normalizers';

type Limit = { limit(input: { key: string }): Promise<{ success: boolean }> };
export type Bindings = {
  ASSETS: { fetch(req: Request): Promise<Response> };
  API_LIMIT: Limit;
  META_LIMIT: Limit;
  RUN_LIMIT: Limit;
};

const host = 'tools.liyue.io';
const maxBody = 6000;
const images = cdns.flatMap(domain => ['https://' + domain, 'https://*.' + domain]).join(' ');
const problem = (status: number, error: string, headers?: HeadersInit) =>
  Response.json({ error }, { status, headers });
const missing = () => problem(404, '没有此页面。');
const denied = () => problem(403, '仅接受同源请求。');
const limited = () => Response.json(
  { error: '站点请求过于频繁，请在 60 秒后重试。', quota: { retryAfter: 60, siteLimited: true } },
  { status: 429, headers: { 'Retry-After': '60' } },
);

// Bound streamed bodies too, even if a client omits Content-Length.
async function readSmallBody(request: Request): Promise<ArrayBuffer | null> {
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > maxBody)) return null;
  const reader = request.body?.getReader();
  if (!reader) return new ArrayBuffer(0);
  const buffer = new Uint8Array(maxBody);
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return buffer.buffer.slice(0, offset);
      if (offset + value.byteLength > maxBody) {
        await reader.cancel();
        return null;
      }
      buffer.set(value, offset);
      offset += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
}

async function api(req: Request, env: Bindings, url: URL, action: string) {
  if (url.search) return problem(400, '接口不接受查询参数。');
  const method = action === 'catalog' ? 'GET' : 'POST';
  if (req.method !== method) return problem(405, '请求方法不支持。', { Allow: method });
  const origin = req.headers.get('origin');
  const site = req.headers.get('sec-fetch-site');
  if ((site && site !== 'same-origin') || ((method === 'POST' || origin) && origin !== url.origin))
    return denied();
  const ip = req.headers.get('cf-connecting-ip') || 'local';
  if (!(await env.API_LIMIT.limit({ key: ip })).success) return limited();
  if (['quote', 'connect', 'catalog'].includes(action) &&
      !(await env.META_LIMIT.limit({ key: action + ':' + ip })).success) return limited();
  if (action === 'run' && !(await env.RUN_LIMIT.limit({ key: ip })).success) return limited();

  const ctx = { params: Promise.resolve({ action }) };
  if (method === 'GET') return GET(new Request(req.url), ctx);
  if (req.headers.has('content-encoding') ||
    !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers.get('content-type') || ''))
    return problem(415, '需要 JSON 请求。');
  const key = req.headers.get('x-monid-key')?.trim();
  if (!key || !/^[\x21-\x7e]{8,512}$/.test(key)) return problem(401, '请先填写有效的 Monid Key。');
  const body = await readSmallBody(req);
  if (body === null) return problem(413, '请求体过大。');
  // No cookies, arbitrary request headers or query strings reach the shared route.
  return POST(new Request(req.url, {
    method, headers: { origin: url.origin, 'content-type': 'application/json', 'x-monid-key': key }, body,
  }), ctx);
}

async function handle(req: Request, env: Bindings, prefix: string): Promise<Response> {
  const url = new URL(req.url);
  const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if (!local && url.host !== host) return missing();
  if (!local && url.protocol !== 'https:') {
    if (!['GET', 'HEAD'].includes(req.method)) return denied();
    return Response.redirect('https://' + host + url.pathname, 308);
  }
  if (url.pathname !== prefix && !url.pathname.startsWith(prefix + '/')) return missing();
  const path = url.pathname.slice(prefix.length) || '/';
  const match = /^\/api\/monid\/(catalog|connect|quote|run|status)$/.exec(path);
  if (match) return api(req, env, url, match[1]);
  if (req.method !== 'GET' && req.method !== 'HEAD')
    return problem(405, '仅支持读取。', { Allow: 'GET, HEAD' });
  if (path !== '/' && !/^\/(?:icon\.svg|brand\/[a-z]+\.svg|preview\/(?:items\.json|covers\.png)|_next\/static\/[\w./-]+\.(?:js|css|woff2?))$/.test(path))
    return missing();
  const assetUrl = url.origin + (path === '/' ? '/index.html' : path);
  const asset = await env.ASSETS.fetch(new Request(assetUrl, { method: req.method }));
  if (!asset.ok) return missing();
  const headers = new Headers(asset.headers);
  headers.delete('Set-Cookie');
  headers.set('Cache-Control', path.startsWith('/_next/static/')
    ? 'public, max-age=31536000, immutable'
    : path === '/' ? 'private, no-store' : 'public, max-age=300');
  return new Response(asset.body, { status: asset.status, headers });
}

export function createWorker(hashes: string, prefix = '/topic') {
  const policy = [
    "default-src 'none'", "script-src 'self' " + hashes, "style-src 'self' 'unsafe-inline'",
    "connect-src 'self'", "font-src 'self'", "img-src 'self' data: " + images, "object-src 'none'",
    "frame-ancestors 'none'", "form-action 'self'", "base-uri 'none'",
  ].join('; ');
  return {
    async fetch(request: Request, env: Bindings): Promise<Response> {
      let res: Response;
      try {
        res = await handle(request, env, prefix);
      } catch {
        res = problem(503, '站点暂时无法处理请求，请稍后再试。');
      }
      const headers = new Headers(res.headers);
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('X-Frame-Options', 'DENY');
      headers.set('Referrer-Policy', 'same-origin');
      headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
      headers.set('Cross-Origin-Opener-Policy', 'same-origin');
      headers.set('Cross-Origin-Resource-Policy', 'same-origin');
      headers.set('Content-Security-Policy', policy);
      if (request.url.startsWith('https://'))
        headers.set('Strict-Transport-Security', 'max-age=31536000');
      if (!headers.get('Cache-Control')?.startsWith('public,')) {
        // This page accepts private credentials. Keep its bytes identical to the
        // build and prevent auto-injected analytics or other scripts.
        const page = res.ok && headers.get('content-type')?.startsWith('text/html');
        headers.set('Cache-Control', page ? 'private, no-store, no-transform' : 'private, no-store');
        headers.set('CDN-Cache-Control', page ? 'no-store, no-transform' : 'no-store');
        headers.delete('ETag');
      }
      return new Response(request.method === 'HEAD' ? null : res.body, {
        status: res.status, headers,
      });
    },
  };
}
