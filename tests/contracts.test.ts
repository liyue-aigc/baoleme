import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  approve,
  freeInput,
  identify,
  limits,
  money,
  paidInput,
  parseSpec,
  quoteFromInspect,
  run,
} from '../lib/monid/client';
import { link, normalize } from '../lib/monid/normalizers';
import { analyze, breakdown, makePrompt, sliceCues } from '../lib/hooks/analyzer';
import { metric, baseline, classify, sortRows } from '../lib/metrics';
import { budget, DAY, HOUR } from '../lib/quota';
import { isPaid, labels, usd, type Entry, type Job, type OutlierItem, type PaidJob } from '../lib/model';
import snapshot from '../docs/monid-catalog-snapshot.json';

// 保留在测试目录的边界输入，从不注入工作台。
const item = (id: string, views: number | null): OutlierItem => ({
  id,
  views,
  platform: 'youtube',
  kind: 'video',
  authorId: 'a',
  handle: 'a',
  title: '',
  url: '',
  name: '',
  text: '',
  likes: null,
  comments: null,
  shares: null,
  postedAt: null,
  followers: 5,
  fetchedAt: Date.now(),
});
test('20 个零报价候选具备明确请求体，付费 X 和任意地址不能经由免费操作执行', () => {
  const jobs = (Object.keys(labels) as Job[]).filter((j) => !isPaid(j));
  assert.equal(jobs.length, 20);
  for (const job of jobs) assert.ok(Object.keys(freeInput({ job, target: 'a' })).length);
  assert.throws(() => freeInput({ job: 'x.search', target: 'a' }));
  assert.throws(() => identify('toString'));
  assert.throws(() => identify('/free/x/search'));
  assert.throws(() => parseSpec({ job: 'x.article', target: 'https://x.com.evil.example/a/status/101' }));
  assert.throws(() => parseSpec({ job: 'x.article', target: 'https://x.com/i/article/101' }));
  assert.equal(link('reddit', 'javascript:alert(0)'), '');
  assert.equal(link('tiktok', 'https://nottiktok.com/video/2'), '');
  assert.equal(
    parseSpec({ job: 'x.article', target: 'https://x.com/i/web/status/101' }).target,
    'https://x.com/i/web/status/101',
  );
});
test('费用按微美元精确相加，未知不按免费处理', () => {
  assert.equal(money({ value: 0.000792, currency: 'USD' }), 792);
  assert.equal(money({ value: 0, currency: 'USD' }), 0);
  for (const bad of [undefined, NaN, { value: 0, currency: 'EUR' }, { value: 0.0000001, currency: 'USD' }])
    assert.equal(money(bad), null);
  assert.equal(usd(120), '$0.00012');
  assert.equal(usd(0), '$0.0000');
});
test('未确认付费立即拒绝，未发送任何上游请求', async () => {
  await assert.rejects(
    run({ job: 'x.search', target: 'q' }, '', 'blm-' + crypto.randomUUID(), undefined),
    /先确认付费/,
  );
});
test('目录快照中的六个 X 动作只选择固定线路，过期、改价或改输入均拦截', () => {
  const eps = {
    'x.search': '/twitter.search',
    'x.article': '/twitter.article',
    'x.profile': '/twitter.profile',
    'x.tweet': '/twitter.tweet',
    'x.history': '/twitter.user_tweets',
    'x.comments': '/twitter.replies',
  };
  for (const job of Object.keys(eps) as (keyof typeof eps)[]) {
    const record = snapshot.xCatalogOnly.find((r) => r.provider === 'anyapi' && r.endpoint === eps[job])!;
    // The documentation snapshot flattens each variant. Restore the HTTP shape.
    const variants = record.priceAtInspection.variants?.map(({ when, ...price }) => ({ when, price }));
    const info = {
      ...record,
      price: { ...record.priceAtInspection, variants },
      input: { body: { properties: record.input.body!.fields } },
    };
    const quote = quoteFromInspect(job, info);
    const chosen = info.price.variants?.find((v) => v.when.route === quote.route);
    assert.equal(chosen?.price.type, 'PER_CALL');
    const s = { job, target: 'sample', take: job === 'x.search' ? 10 : undefined };
    const c = { ...s, quote, confirmed: true };
    approve(s, c, quote);
    const body = paidInput(s, quote);
    assert.ok('route' in body);
    assert.equal(body.route, quote.route);
    assert.equal(body.max_cost_usd * 1e6, quote.micros);
    assert.throws(() => approve(s, { ...c, confirmed: false }, quote));
    assert.throws(() => approve(s, { ...c, quote: { ...quote, expires: 0 } }, quote));
    assert.throws(() => approve(s, c, { ...quote, micros: quote.micros + 1 }));
    assert.throws(() => approve({ ...s, target: 'changed' }, c, quote));
    assert.throws(() => approve(s, c, { ...quote, route: 'different' }));
    assert.throws(() => quoteFromInspect(job, { ...info, price: { type: 'PER_RESULT' } }));
    assert.throws(() => quoteFromInspect(job, { ...info, metrics: { status: 'outage' } }));
  }
});
test('平台字段归一化，长 ID 保留，评论最多 5 条且按赞排序', () => {
  const id = '7610810254747534111';
  const v = normalize(
    { job: 'tiktok.search', target: 'a' },
    { videos: [{ id, author: { handle: 'a' }, views: 0 }] },
  ).items![0];
  assert.equal(v.id, id);
  assert.equal(v.views, 0);
  assert.equal(v.followers, null);
  const comments = normalize(
    { job: 'reddit.comments', target: 'a' },
    { comments: [1, 5, 2, 4, 3, 0].map((likes) => ({ likes, text: 'x' })) },
  ).comments!;
  assert.deepEqual(
    comments.map((c) => c.likes),
    [5, 4, 3, 2, 1],
  );
  assert.equal(normalize({ job: 'youtube.profile', target: 'a' }, { followers: 7 }).profile?.followers, 7);
  const article = normalize(
    { job: 'x.article', target: 'https://x.com/a/status/11' },
    {
      data: {
        id,
        author: { followers: 54 },
        contentBlocks: [{ text: '标题' }, { text: '正文' }],
        createdUtc: 1700000000,
      },
    },
  ).items![0];
  assert.equal(article.text, '标题\n\n正文');
  assert.equal(article.followers, 54);
  assert.equal(article.postedAt, '2023-11-14T22:13:20.000Z');
});
test('历史剔除自身、重复项和缺失值，至少 3 条；候选排序不改动输入', () => {
  const current = item('1', 40);
  const base = baseline(current, [
    current,
    item('2', 1),
    item('3', 5),
    item('3', 5),
    item('4', 9),
    item('6', null),
  ]);
  assert.deepEqual(base, { method: 'median', size: 3, value: 5 });
  assert.equal(baseline(current, [item('2', 1)]).value, null);
  const f = { cap: 8, multiple: 3, mode: 'median' as const, sort: 'ratio' as const };
  assert.equal(classify({ ...current, baseline: base }, f), 'hit');
  assert.equal(classify({ ...current, followers: null, baseline: base }, f), 'unknown');
  assert.equal(metric({ ...current, followers: 0 }, 'followers').ratio, null);
  const list = [item('1', 9), item('2', 20)];
  assert.equal(sortRows(list, { ...f, mode: 'followers' })[0].id, '2');
  assert.equal(list[0].id, '1');
});
test('Reddit 独立按 48 小时内与同板块均分判断', () => {
  const r = {
    ...item('a', null),
    platform: 'reddit' as const,
    board: 'a',
    postedAt: new Date().toISOString(),
    likes: 12,
    followers: null,
  };
  r.fetchedAt = Date.now();
  const b = baseline(r, [
    { ...r, id: '1', likes: 1 },
    { ...r, id: '2', likes: 3 },
    { ...r, id: '3', likes: 5 },
    { ...r, id: '4', board: 'b' },
  ]);
  assert.equal(b.value, 3);
  assert.equal(metric({ ...r, baseline: b }, 'followers').ratio, 4);
  assert.equal(metric({ ...r, fetchedAt: r.fetchedAt + 49 * HOUR, baseline: b }, 'median').ratio, null);
});
test('保留跨越切点的完整字幕，不用视频简介代替原文', () => {
  const parts = sliceCues([
    { startMs: 0, durationMs: 6000, text: '一二三四五六' },
    { startMs: 9900, durationMs: 50, text: '末' },
    { startMs: 10000, durationMs: 10, text: '不纳入' },
  ]);
  assert.equal(parts.opening, '一二三四五六');
  assert.equal(parts.bridge, '末');
  assert.ok(parts.crossing);
  assert.equal(parts.estimated, false);
  const r = { ...item('a', 0), text: '不要错过' };
  assert.equal(breakdown(r).opening, '');
  assert.ok(makePrompt(r, 'followers').includes('"开场或首屏": null'));
});
test('中英文规则命中五类且分数封顶 100，提示词可复制原始证据', () => {
  for (const t of ['新手为什么不用3分钟免费解决？', 'Why do creators never save 10 hours?']) {
    const r = analyze(t);
    assert.equal(r.active.length, 5);
    assert.ok(r.score <= 100);
    assert.ok(r.tips.length >= 2 && r.tips.length <= 3);
  }
  assert.ok(
    makePrompt(
      { ...item('a', 12), remarks: [{ handle: '', id: 'a', text: '具体问题', likes: 1 }] },
      'median',
    ).includes('具体问题'),
  );
});
test('限流响应支持秒值、HTTP日期和不同大小写的头', () => {
  const now = Date.parse('2026-12-01T01:00:00Z');
  assert.equal(limits(new Headers({ 'Retry-After': '15' }), now).retryAfter, 15);
  assert.equal(
    limits(new Headers({ 'Retry-After': new Date(now + 60000).toUTCString() }), now).retryAfter,
    60,
  );
  assert.equal(limits(new Headers({ 'X-RateLimit-Remaining': '0' })).remaining, 0);
});
test('倒序账单和跨窗口不会重复计数，UTC 归零，X 不占免费额度', () => {
  const now = Date.parse('2026-12-01T01:00:00Z');
  const e: Entry = {
    id: '1',
    at: now - 1,
    duration: 0,
    scope: 'a',
    session: 'b',
    job: 'reddit.search',
    target: 'q',
    chargedSlot: true,
    cost: 0,
    state: 'done',
  };
  const data: Entry[] = [
    { ...e, id: '3', at: now + 8, quota: { limit: 50, remaining: 20 } },
    { ...e, id: '2', at: now + 5, quota: { limit: 50, remaining: 21 } },
    e,
  ];
  assert.equal(budget(data, now + 10).hour, 30);
  assert.equal(budget([{ ...e, job: 'x.article' }], now).day, 0);
  assert.equal(budget([e], now).hour, 0);
  assert.equal(budget([e], now).day, 1);
  assert.equal(budget(data, now + DAY).day, 0);
  assert.equal(budget([{ ...e, at: now, quota: { limit: 50, remaining: 0 } }], now).remaining, 0);
  assert.equal(budget([{ ...e, quota: { retryAfter: 45 } }], now).until, now + 44999);
});
