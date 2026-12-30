import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Engine, RequestError, keySlot, scopeSlot, snapshot, wait } from '../lib/browser';
import type { Entry, RequestSpec, Payload, OutlierItem } from '../lib/model';
import { scan, priority } from '../lib/radar';
import { quoteFromInspect, freeInput, approve, parseSpec } from '../lib/monid/client';
import { alternative } from '../lib/continuation';
import fixtures from '../docs/monid-v2-schemas.json';
import paid from './fixtures/social-paid.json';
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

test('单平台选择限制搜索和补全。额度耗尽只返回未执行操作，暂停时不推销付费', async () => {
  for (const platform of ['youtube','tiktok','reddit'] as const) {
    const calls: RequestSpec[] = [];
    let remaining = 50;
    let limited = false;
    let stopped = false;
    const testEngine = {
      scope:'platform-' + platform,
      available: async () => ({ remaining }),
      cached: async () => undefined,
      execute: async (s: RequestSpec) => {
        calls.push(s);
        if (limited) throw new RequestError('limit', 429, {retryAfter:60}, true);
        const row = {...video('item-id'),platform};
        const other = {...video('wrong-platform'), platform:platform === 'tiktok' ? 'youtube' : 'tiktok'};
        const result = s.job.endsWith('.search') ? {items:[row, other]} : {items:[]};
        return {result, cached:false};
      },
    } as unknown as Engine;
    const options = {
      engine:testEngine, platform, keywords:['one'], stop:() => stopped,
      progress:() => {}, onSave:() => {},
    };
    const first = await scan(options);
    assert.equal(first.scan.items.length, 1);
    assert.ok(calls.every(s => s.job.startsWith(platform + '.') && !s.job.includes('paid')));
    assert.equal(calls[0].target, 'one');
    assert.equal(first.skipped.length, 0);
    if (platform !== 'reddit') {
      assert.ok(calls.some(s => s.job.endsWith('.profile')));
      assert.ok(calls.some(s => s.job.endsWith('.history')));
      const partial = await scan({...options, plan:1});
      assert.equal(partial.skipped.length, 0);
      remaining = 1;
      const last = await scan(options);
      assert.equal(last.scan.calls, 1);
      assert.ok(last.skipped.some(s => s.row && s.request.job === platform + '.profile'));
    }
    remaining = 50;
    limited = true;
    const blocked = await scan(options);
    assert.equal(blocked.skipped.length, 1);
    assert.equal(blocked.skipped[0].request.job, platform+'.search');
    const n = calls.length;
    remaining = 0;
    const empty = await scan(options);
    assert.equal(empty.skipped.length, 1);
    assert.equal(calls.length, n);
    stopped = true;
    assert.equal((await scan(options)).skipped.length, 0);
  }
});

test('有限额度也覆盖中等播放量作者，最新发布与热门搜索独立缓存，付费接续保留排序', async t => {
  const input = Array.from({length:6}, (_,i) => ({...video(String(i)), views: 900-i*100, postedAt:null}));
  assert.deepEqual(priority(input).map(x => x.id), ['0','3','1','4','2','5']);
  const hot = {job:'tiktok.search' as const, target:'recent'};
  const fresh = parseSpec({...hot, newest:true});
  assert.equal(freeInput(fresh).sortBy, 'date-posted');
  assert.equal(freeInput(hot).sortBy, 'most-liked');
  assert.throws(() => parseSpec({job:'xhs.search',target:'q',newest:true}));
  const next = alternative({request:fresh})!.request;
  assert.equal(next.newest, true);
  const q = quoteFromInspect('tiktok.paid.search', paid['tiktok.paid.search']);
  assert.throws(() => approve(next,{quote:q,confirmed:true,target:hot.target},q));
  approve(next,{quote:q,confirmed:true,target:hot.target,newest:true},q);
  let count=0;
  const space='test-mode';
  t.mock.method(sessionStorage,'getItem',(k:string)=>k===scopeSlot?space:'test-only');
  const engine = new Engine(space, 'tab', () => {});
  t.mock.method(globalThis, 'fetch', async () => {
    count++;
    return Response.json({state:'done',cost:0,payload:{items:[video(String(count))]}});
  });
  await engine.execute(hot);
  await engine.execute(fresh);
  assert.equal((await engine.execute(hot)).result.items![0].id,'1');
  assert.equal((await engine.execute(fresh)).result.items![0].id,'2');
  assert.equal(count,2);
});

test('供应商暂停只限同一接口，付费空页不占缓存，重查需要单独授权', async t => {
  const space = 'test-charge';
  t.mock.method(sessionStorage,'getItem',(k:string)=>k===scopeSlot?space:'test-only');
  const engine = new Engine(space, 'tab', () => {});
  const dy = {job:'douyin.search' as const,target:'one'};
  const xhs = {job:'xhs.search' as const,target:'two'};
  const confirm = (r: typeof dy | typeof xhs) => ({confirmed:true as const, target:r.target,
    quote:quoteFromInspect(r.job, fixtures.find(v=>v.endpoint===(
      r.job==='douyin.search'?'/douyin/billboard_low_fan_explosion':'/xiaohongshu/search'))!)});
  let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{
    calls++;
    return Response.json(calls===1?{state:'failed',http:503,error:'供应商容量不足，未取得搜索结果。',cost:0,retryAfter:3600}:
      {state:'done',http:200,cost:1200,received:0,payload:{items:[]}});
  });
  await assert.rejects(engine.execute(dy,confirm(dy)),/容量不足.*0.0000.*重试/);
  await assert.rejects(engine.execute(dy,confirm(dy)),/重试此接口/);
  assert.equal((await engine.available()).remaining,50);
  assert.match((await engine.execute(xhs,confirm(xhs))).notice!,/返回 0 条.*0.0012/);
  assert.equal(await engine.cached(xhs),undefined);
  await assert.rejects(engine.execute(xhs),/单独确认付费/);
  assert.equal(calls,2);
  assert.match((await engine.execute(xhs,confirm(xhs))).notice!,/返回 0 条/);
  assert.equal(calls,3);
  const { entries } = await snapshot(space);
  assert.equal(entries.reduce((cost, e)=>cost+(e.cost??0),0),2400);
  assert.equal(entries.filter(e=>e.retryAt).length,1);
});
