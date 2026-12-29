import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorker, type Bindings } from '../cloudflare/worker';

const origin = 'https://tools.liyue.io';
const worker = createWorker("'sha256-test'");
const allow = { async limit() { return { success: true }; } };
const deny = { async limit() { return { success: false }; } };
const env: Bindings = {
  API_LIMIT: allow, META_LIMIT: allow, RUN_LIMIT: allow,
  ASSETS: { async fetch(request) {
    assert.equal(request.headers.has('x-monid-key'), false);
    assert.equal(request.headers.has('cookie'), false);
    assert.equal(new URL(request.url).search, '');
    return new Response(new URL(request.url).pathname, { headers: { 'content-type': 'text/html' } });
  } },
};
const auth = { origin, 'content-type': 'application/json', 'x-monid-key': 'mock-only-nonsecret' };
const call = (path: string, init?: RequestInit, bindings = env) =>
  worker.fetch(new Request(origin + path, init), bindings);
const action = (name: string, body = '{}', headers: HeadersInit = auth, bindings = env) =>
  call('/topic/api/monid/' + name, { method: 'POST', body, headers }, bindings);

test('Cloudflare exposes only /topic and a small set of public assets', async () => {
  for (const path of ['/', '/api/monid/catalog', '/topic2', '/topic/index.html', '/topic/unknown', '/topic/api/monid/unlisted'])
    assert.equal((await call(path)).status, 404);
  const response = await call('/topic?from=bookmark', { headers: { ...auth, cookie: 'ignored' } });
  assert.equal(await response.text(), '/index.html');
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store, no-transform');
  assert.equal(response.headers.get('X-Frame-Options'), 'DENY');
  const policy = response.headers.get('Content-Security-Policy')!;
  assert.match(policy, /script-src 'self' 'sha256-test';/);
  assert.ok(!policy.includes('nonce-'));
  assert.ok(!/script-src[^;]*unsafe-inline/.test(policy));
  assert.match(response.headers.get('Strict-Transport-Security')!, /max-age=/);
  assert.equal((await call('/topic/')).status, 200);
  assert.match((await call('/topic/_next/static/chunks/abc.js')).headers.get('Cache-Control')!, /immutable/);
  assert.equal((await worker.fetch(new Request('https://other.invalid/topic'), env)).status, 404);
  assert.equal((await worker.fetch(new Request('http://tools.liyue.io/topic'), env)).status, 308);
});

test('Edge denies invalid method, origin, type, size, query parameters and missing credentials', async () => {
  assert.equal((await call('/topic/api/monid/run')).status, 405);
  assert.equal((await action('connect', '{}', { ...auth, origin: 'https://other.invalid' })).status, 403);
  assert.equal((await action('connect', '{}', { ...auth, 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await action('connect', '{}', { ...auth, origin: '' })).status, 403);
  assert.equal((await action('connect', '{}', { ...auth, 'content-type': 'text/plain' })).status, 415);
  assert.equal((await action('connect', '{}', { ...auth, 'x-monid-key': '' })).status, 401);
  assert.equal((await action('connect', '中'.repeat(2001))).status, 413);
  assert.equal((await action('run?param=1')).status, 400);
  const blocked = await action('run', JSON.stringify({
    id: 'blm-00000000-0000-0000-0000-000000000000', job: 'douyin.search', target: 'AI',
  }));
  assert.equal(blocked.status, 409);
  assert.equal(blocked.headers.get('CDN-Cache-Control'), 'no-store');
  assert.equal(blocked.headers.has('Access-Control-Allow-Origin'), false);
});

test('Rate limits fail closed, return the countdown and never reach Monid', async () => {
  for (const [actionName, key] of [['connect', 'META_LIMIT'], ['status', 'API_LIMIT'], ['run','RUN_LIMIT']]) {
    const res = await action(actionName, '{}', auth, { ...env, [key]: deny });
    assert.equal(res.status, 429);
    assert.equal(res.headers.get('retry-after'), '60');
    assert.deepEqual((await res.json()).quota, { retryAfter: 60, siteLimited: true });
  }
});

test('Only Monid receives the test token. A redirect is never followed', async t => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(url, 'https://api.monid.ai/v1/auth/whoami');
    assert.equal(options.redirect, 'manual');
    const headers = new Headers(options.headers);
    assert.equal(headers.get('authorization'), 'Bearer mock-only-nonsecret');
    assert.equal(headers.has('cookie'), false);
    return Response.redirect('https://other.invalid', 302);
  });
  const res = await action('connect');
  assert.equal(res.status, 502);
  assert.equal(fetchMock.mock.callCount(), 1);
  const message = await res.text();
  assert.match(message, /停止转发/);
  assert.ok(!message.includes(auth['x-monid-key']));
});
