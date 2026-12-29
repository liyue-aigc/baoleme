import { catalog, connect, identify, parseSpec, Problem, quote, run } from '@/lib/monid/client';
import { object } from '@/lib/monid/normalizers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;
type Context = { params: Promise<{ action: string }> };
const respond = (body: unknown, status = 200, retry?: number) =>
  Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store, private',
      Pragma: 'no-cache',
      ...(retry ? { 'Retry-After': String(retry) } : {}),
    },
  });
function fail(e: unknown) {
  if (e instanceof Problem)
    return respond({ error: e.message, quota: e.quota }, e.http, e.quota?.retryAfter);
  return respond({ error: '无法连接 Monid，请检查网络或稍后再试。' }, 502);
}
export async function GET(_: Request, ctx: Context) {
  if ((await ctx.params).action !== 'catalog') return respond({ error: '没有此接口' }, 404);
  try {
    return respond({ catalog: await catalog() });
  } catch (e) {
    return fail(e);
  }
}
export async function POST(request: Request, ctx: Context) {
  try {
    const origin = request.headers.get('origin');
    if (
      (origin && new URL(origin).host !== (request.headers.get('host') || new URL(request.url).host)) ||
      request.headers.get('sec-fetch-site') === 'cross-site'
    )
      throw new Problem('仅接受同源请求。', 403);
    const key = request.headers.get('x-monid-key')?.trim();
    if (!key || !/^[\x21-\x7e]{8,512}$/.test(key)) throw new Problem('请输入有效的 Monid Key。', 401);
    if (!request.headers.get('content-type')?.includes('application/json'))
      throw new Problem('需要 JSON 请求。');
    const raw = await request.text();
    if (raw.length > 6000) throw new Problem('请求体过大。', 413);
    let data: Record<string, unknown>;
    try {
      data = object(JSON.parse(raw));
    } catch {
      throw new Problem('请求正文不是有效的 JSON。');
    }
    switch ((await ctx.params).action) {
      case 'connect':
        return respond(await connect(key));
      case 'quote':
        return respond({ quote: await quote(identify(data.job), key) });
      case 'run':
        return respond(await run(parseSpec(data), key, data.id, data.consent));
      case 'status':
        return respond(await run(parseSpec(data), key, data.runId, null, true));
      default:
        throw new Problem('没有此接口。', 404);
    }
  } catch (e) {
    return fail(e);
  }
}
