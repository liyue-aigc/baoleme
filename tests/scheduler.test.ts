import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Engine, keySlot, scopeSlot, snapshot, wait } from '../lib/browser';
import type { Entry, RequestSpec, Payload, OutlierItem } from '../lib/model';
import { scan } from '../lib/radar';
import { budget, HOUR } from '../lib/quota';

const scope = 'only-for-tests';
Object.defineProperty(globalThis, 'sessionStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => (key === keySlot ? 'ephemeral' : key === scopeSlot ? scope : null),
  },
});
if (!globalThis.navigator)
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
const entry: Entry = {
  id: 'a',
  at: Date.parse('2026-01-01T13:05Z'),
  duration: 4000,
  scope,
  session: 'a',
  job: 'tiktok.search',
  target: 'a',
  state: 'done',
  chargedSlot: true,
  cost: 0,
};
test('乱序的三个并发响应只校正一次总量，并保留上小时的日用量', () => {
  const responses: Entry[] = [37, 39, 38].map((remaining, i) => ({
    ...entry,
    id: String(i),
    at: entry.at + i,
    quota: { limit: 50, remaining },
  }));
  const now = entry.at + 6000;
  assert.equal(budget(responses, now).hour, 13);
  assert.equal(budget(responses.reverse(), now).hour, 13);
  assert.equal(budget(responses, now + HOUR).hour, 0);
  assert.equal(budget(responses, now + HOUR).day, 13);
  assert.equal(budget([...responses, { ...entry, state: 'pending' }], now).hour, 14);
  assert.equal(budget([...responses, { ...entry, quota: { limit: 200, remaining: 1 } }], now).remaining, 1);
});
function video(id: string): OutlierItem {
  return {
    platform: 'tiktok',
    kind: 'video',
    id,
    handle: 'author',
    authorId: 'author',
    url: '',
    name: '',
    title: '',
    text: '',
    postedAt: new Date().toISOString(),
    views: 1000,
    likes: 20,
    comments: 3,
    shares: 2,
    followers: null,
    fetchedAt: Date.now(),
  };
}
test('三路调度、作者去重、跨扫描复用、快照隔离、429 暂停及原子额度预留', async (t) => {
  const calls: RequestSpec[] = [];
  let concurrent = 0,
    peak = 0,
    limited = false;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const s = JSON.parse(String(init.body)) as RequestSpec;
    calls.push(s);
    concurrent++;
    peak = Math.max(peak, concurrent);
    await wait(12);
    concurrent--;
    if (limited) return Response.json({ error: 'rate limit', quota: { retryAfter: 55 } }, { status: 429 });
    let payload: Payload = { items: [] };
    if (s.job === 'tiktok.search') payload = { items: ['a', 'b', 'c'].map(video) };
    if (s.job === 'tiktok.profile') payload = { profile: { handle: 'author', name: '', followers: 300 } };
    if (s.job === 'tiktok.history') payload = { items: ['d', 'e', 'f'].map(video) };
    return Response.json({ state: 'done', cost: 0, payload });
  });
  const engine = new Engine(scope, 'tab', () => {});
  const options = {
    engine,
    keywords: ['q'],
    plan: 5,
    progress: () => {},
    stop: () => false,
    onSave: () => {},
  };
  const first = await scan(options);
  assert.equal(first.scan.calls, 5);
  assert.equal(first.scan.reused, 4);
  assert.equal(peak, 3);
  assert.equal(calls.filter((s) => s.job === 'tiktok.profile').length, 1);
  assert.equal(first.scan.items.length, 3);
  assert.ok(first.scan.items.every((r) => r.followers === 300 && r.baseline?.value === 1000));
  const next = await scan(options);
  assert.equal(next.scan.calls, 0);
  assert.equal(next.scan.reused, 9);
  assert.equal(calls.length, 5);
  assert.equal((await snapshot(scope)).scans.length, 2);
  assert.equal((await snapshot('second-scope')).scans.length, 0);
  assert.equal((await engine.available()).hour, 5);
  const more = await scan({ ...options, keywords: ['q2', 'q3'], plan: 2 });
  assert.equal(more.scan.calls, 2);
  assert.equal(calls.length, 7);
  await assert.rejects(engine.execute({ job: 'x.search', target: 'unclicked' }), /确认付费/);
  assert.equal(calls.length, 7);
  limited = true;
  await assert.rejects(engine.execute({ job: 'reddit.search', target: 'limited' }), /rate limit/);
  const quota = await engine.available();
  assert.equal(quota.remaining, 0);
  assert.ok(quota.until > Date.now());
  await assert.rejects(engine.execute({ job: 'youtube.search', target: 'will-not-run' }), /已停止请求/);
  assert.equal(calls.length, 8);
  const cached = await engine.execute({ job: 'tiktok.profile', target: 'author' });
  assert.equal(cached.cached, true);
  assert.equal(calls.length, 8);
});
