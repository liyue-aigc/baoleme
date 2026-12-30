import { test } from 'node:test';
import { isCreatorSource } from '../lib/creators';
import assert from 'node:assert/strict';
import { checkedFree, quoteFromInspect, paidInput, approve, parseSpec, run } from '../lib/monid/client';
import { cover, normalize } from '../lib/monid/normalizers';
import { combine, compact, times, exclusion, filterFeed, homeDefaults, type Selection } from '../lib/feed';
import { budget } from '../lib/quota';
import { ratio, missing, relax } from '../lib/metrics';
import { breakdown } from '../lib/hooks/analyzer';
import { localDay, totalMicros, usd, type Scan, type OutlierItem, type Entry } from '../lib/model';

const settings: Selection = {
  ...homeDefaults,
  page: 'home',
  site: 'all',
  order: 'ratio',
  dir: -1,
  topic: '',
  query: '',
};
function sample(followers: number | null, views: number | null, id = '1'): OutlierItem {
  return {
    platform: 'youtube',
    kind: 'video',
    id,
    followers,
    views,
    postedAt: null,
    likes: 450000,
    shares: null,
    comments: null,
    url: '',
    text: '',
    title: '',
    name: '',
    authorId: '',
    handle: '',
    fetchedAt: Date.now(),
  };
}
test('默认榜单按真实粉播比和粉丝上限分别判断，四舍五入只用于显示', () => {
  const data = [
    sample(1860, 238080, 'a'),
    sample(10000, 100000, 'b'),
    sample(10000, 99999, 'c'),
    sample(132900, 1228676, 'd'),
  ];
  assert.equal(ratio(data[0]), 128);
  assert.equal(ratio(data[2])!.toFixed(1), '10.0');
  const result = filterFeed(data, settings);
  assert.deepEqual(
    result.list.map((r) => r.id),
    ['a', 'b'],
  );
  assert.equal(filterFeed(data, { ...settings, multiple: 1 }).list.length, 3);
});
test('粉丝未知、为零或缺播放直接展示，倍数为 N/A，不借用点赞或忽略已知的粉丝上限', () => {
  const data = [sample(null, 1000), sample(0, 1000), sample(20, null), sample(500, 19800)];
  const result = filterFeed(data, { ...settings, multiple: 50, cap: 1000 });
  assert.equal(result.incomplete.length, 3);
  assert.deepEqual(result.list, data.slice(0, 3));
  assert.ok(result.list.every((r) => times(r) === 'N/A'));
  assert.equal(compact(null), 'N/A');
  assert.equal(compact(0), '0');
  for (const dir of [1, -1] as const) {
    const mixed = filterFeed([...data, sample(10001, null)], { ...settings, dir });
    assert.equal(mixed.list.length, 4);
    assert.equal(mixed.list[0].followers, 500);
    assert.equal(mixed.incomplete.length, 3);
  }
  assert.equal(relax(result.pool, 1000, 50), 39);
  assert.ok(result.incomplete.every((r) => ratio(r) === null && missing(r).length));
});
test('筛选说明统计互斥，同一条只计一次，未知数据不判为倍数不足', () => {
  const data = [
    sample(10000, 100000, 'hit'), sample(10001, 200020, 'fans'),
    sample(10000, 99999, 'ratio'), sample(10700, 80828, 'both'),
    sample(null, 0, 'pending'), sample(15000, null, 'over-no-views'),
  ];
  const result = filterFeed(data, settings);
  assert.deepEqual(result.counts, { fans: 2, ratio: 1, both: 1, known: 5 });
  assert.deepEqual(result.excluded.map(r => r.id), ['fans', 'ratio', 'both', 'over-no-views']);
  assert.deepEqual(result.list.map(r => r.id), ['hit', 'pending']);
  assert.equal(result.incomplete.length, 1);
  assert.equal(result.list.length + result.excluded.length, data.length);
  assert.equal(exclusion(data[3], settings), 'both');
  assert.equal(exclusion(data[5], settings), 'fans');
  assert.equal(times(data[2], 10), '<10×');
  assert.equal(times(data[3], 10), '7.6×');
  const wide = filterFeed(data, { ...settings, cap: 50000, multiple: 3 });
  assert.equal(wide.excluded.length, 0);
  assert.equal(wide.list.length, data.length);
});
test('未达标列表仅限当前平台、关键词和关注词，收藏、社区及小红书不应用粉播比', () => {
  const data = [
    { ...sample(20000, 500, 'a'), title: 'demo one', keyword: 'photo' },
    { ...sample(40000, 700, 'b'), title: 'demo one', keyword: 'photo' },
    { ...sample(30000, 100, 'c'), title: 'demo two', keyword: 'photo' },
    { ...sample(30000, 100, 'd'), title: 'demo one', keyword: 'game' },
    { ...sample(30000, 100, 'e'), platform: 'tiktok' as const, title: 'demo one', keyword: 'photo' },
  ];
  const filtered = filterFeed(data, { ...settings, site:'youtube', topic:'photo', query:'one', order:'fans' });
  assert.deepEqual(filtered.excluded.map(r => r.id), ['b', 'a']);
  assert.equal(filtered.pool.length, 2);
  assert.equal(filtered.list.length, 0);
  assert.equal(filterFeed(data, { ...settings, page:'stars' }).excluded.length, 0);
  for (const platform of ['reddit', 'xhs'] as const) {
    const other = filterFeed([{ ...data[0], platform }], { ...settings,
      page:platform === 'reddit' ? 'reddit' : 'home', site:platform });
    assert.equal(other.excluded.length, platform === 'xhs' ? 1 : 0);
    assert.equal(other.list.length, platform === 'xhs' ? 0 : 1);
    if (platform === 'xhs') {
      assert.equal(other.counts.fans, 1);
      assert.equal(other.counts.ratio, 0);
      assert.equal(filterFeed([{ ...data[0], platform, followers: 200 }], { ...settings, site: platform }).list.length, 1);
    }
  }
});
test('平台加内容 ID 唯一，合并命中关键词，不丢已缓存字幕', () => {
  const s: Scan = {
    id: '1',
    at: 100,
    day: localDay(),
    kind: 'free',
    calls: 1,
    reused: 0,
    complete: true,
    scope: 'm',
    keywords: [],
    items: [{ ...sample(5, 20), keyword: 'a', fullText: '保留' }],
  };
  const data = combine([
    s,
    {
      ...s,
      at: 200,
      items: [
        { ...sample(5, 40), keyword: 'b' },
        { ...sample(1, 80), platform: 'tiktok' },
      ],
    },
  ]);
  assert.equal(data.length, 2);
  assert.equal(data[0].fullText, '保留');
  assert.equal(data[0].views, 40);
  assert.deepEqual(data[0].keywords, ['a', 'b']);
});
test('无时间轴只呈现真实文本，跨界原段不按字数切分，长文预览显式标识', () => {
  const excerpt = breakdown({ ...sample(1, 1), fullText: '原始话语。' });
  assert.equal(excerpt.opening, '原始话语。');
  assert.deepEqual(excerpt.cues, []);
  const crossing = breakdown({
    ...sample(1, 1),
    transcript: [{ startMs: 1510, durationMs: 3200, text: '原句不可断' }],
  });
  assert.deepEqual(crossing.cues, [{ startMs: 1510, durationMs: 3200, text: '原句不可断' }]);
  assert.ok(crossing.crossing);
  const r = normalize(
    { job: 'x.article', target: 'https://x.com/a/status/12345' },
    { data: { previewText: '第一段\n第二段' } },
  ).items![0];
  assert.ok(r.preview);
  assert.equal(breakdown(r).opening, '第一段');
});
test('Reddit 独立列表，X 公开索引按浏览量计算', () => {
  const r: OutlierItem = { ...sample(1, 500), platform: 'reddit', kind: 'post' };
  const x = normalize(
    { job: 'x.index', target: 'q' },
    { posts: [{ id: '99', text: 'Q?', author: { handle: 'u', followers: 25 }, views: 1000, likes: 9 }] },
  ).items![0];
  assert.equal(ratio(r), null);
  assert.equal(ratio(x), 40);
  assert.deepEqual(filterFeed([r, x], settings).list, [x]);
  assert.deepEqual(filterFeed([r, x], { ...settings, page: 'reddit' }).list, [r]);
});
test('抖音取榜单原始粉丝和播放，小红书不把赞藏算成浏览', () => {
  const dy = normalize(
    { job: 'douyin.search', target: 'q' },
    {
      results: [
        {
          id: '123',
          author_name: '作者',
          media_type: 'video',
          url: 'https://www.douyin.com/video/123',
          cover_image_url: 'https://a.douyinpic.com/img',
          author_follower_count: 1860,
          play_count: 238080,
          like_count: 800,
          posted_at: '2026-12-24T12:34:00+00:00',
        },
      ],
    },
  ).items![0];
  assert.equal(ratio(dy), 128);
  assert.equal(dy.kind, 'video');
  assert.ok(dy.thumbnail);
  assert.equal(dy.name, '作者');
  const xhs = normalize(
    { job: 'xhs.search', target: 'q' },
    {
      results: [
        {
          id: 'abc',
          title: '标题',
          like_count: 230,
          collect_count: 808,
          comment_count: 15,
          author_id: 'author',
          url: 'https://www.xiaohongshu.com/explore/abc?xsec_token=sample',
        },
      ],
    },
  ).items![0];
  assert.equal(xhs.views, null);
  assert.equal(xhs.saves, 808);
  assert.ok(xhs.preview);
  assert.equal(filterFeed([xhs], settings).list.length, 1);
  assert.equal(times(xhs), 'N/A');
  assert.equal(filterFeed([xhs], { ...settings, site: 'xhs' }).list.length, 1);
  const sub = normalize(
    { job: 'douyin.transcript', target: 'q' },
    { results: { text: '原文', segments: [{ start: 1.25, end: 4.2, text: '原文' }] } },
  );
  assert.deepEqual(sub.transcript, [{ startMs: 1250, durationMs: 2950, text: '原文' }]);
  assert.equal(cover('https://xhscdn.com.evil.test/a'), undefined);
  assert.equal(cover('data:image/png,xxx'), undefined);
  assert.throws(() =>
    parseSpec({ job: 'xhs.note', target: 'https://xiaohongshu.com.evil.test/explore/abc' }),
  );
});
test('零报价缺失、供应商不匹配、接口不可用或有附加费用时拦截', () => {
  const s = { job: 'x.index' as const, target: 'word' };
  const info = {
    provider: 'sft',
    endpoint: '/free/x/search',
    tags: ['free'],
    metrics: { status: 'healthy' },
    input: {
      body: {
        required: ['query'],
        properties: { query: { type: 'string' }, limit: { type: 'integer', maximum: 10 } },
      },
    },
    price: { type: 'PER_CALL', amount: { currency: 'USD', value: 0 } },
  };
  assert.deepEqual(checkedFree(s.job, info, s), { query: 'word', limit: 10 });
  for (const overrides of [
    { price: undefined },
    { provider: 'other' },
    { metrics: { status: 'outage' } },
    { price: { ...info.price, flatFee: 1 } },
    { input: {} },
  ])
    assert.throws(() => checkedFree(s.job, { ...info, ...overrides }, s));
});
test('精确加总三次并验证取消和变价不执行 run', async (t) => {
  assert.equal(usd(totalMicros(1880, 3)), '$0.00564');
  assert.throws(() => totalMicros(1880, 4));
  const spec = { job: 'douyin.search' as const, target: '测试' };
  const info = {
    provider: 'everyinfra',
    endpoint: '/douyin/billboard_low_fan_explosion',
    metrics: { status: 'stable' },
    input: { body: { properties: { keyword: { type: 'string' }, time_window: { enum: ['1d'] } } } },
    price: { type: 'PER_CALL', amount: { value: 0.00188, currency: 'USD' } },
  };
  const q = quoteFromInspect(spec.job, info);
  assert.deepEqual(paidInput(spec, q), { keyword: '测试', time_window: '1d' });
  assert.throws(() => quoteFromInspect(spec.job, { ...info, price: { ...info.price, baseFee: 1 } }));
  assert.throws(() =>
    approve(spec, { quote: q, target: spec.target, confirmed: true }, { ...q, micros: 1 }),
  );
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('不应联网');
  });
  for (let i = 0; i < 3; i++)
    await assert.rejects(run(spec, '', 'blm-' + crypto.randomUUID(), { confirmed: false }), /确认付费/);
  assert.equal(fetch.mock.callCount(), 0);
});
test('全部免费工具共用日限，按 UTC 午夜重置', () => {
  const at = Date.parse('2026-12-19T23:55:00Z');
  const e: Entry = {
    id: 'q',
    at,
    state: 'done',
    scope: 's',
    session: 'z',
    job: 'x.index',
    target: 'a',
    duration: 0,
    cost: 0,
    quota: { limit: 300, remaining: 0 },
  };
  assert.equal(budget([e], at).remaining, 0);
  assert.equal(budget([e], at + 300000).remaining, 50);
});

import verified from '../docs/monid-v2-schemas.json';
import { labels, isPaid, type Job, type RequestSpec } from '../lib/model';
test('用 29 个真实 inspect 快照离线核对请求结构、输入和费用上限', async (t) => {
  const all = (Object.keys(labels) as Job[]).filter((job) => !isCreatorSource(job) && (!isPaid(job) || job.startsWith('douyin.') || job.startsWith('xhs.')));
  assert.equal(all.length, 29);
  // Preserve the status at capture. Exercise refusal on unknown status before simulating recovery.
  const fixtures = verified.map((v) => ({
    ...v,
    metrics: { status: v.metrics.status === 'unknown' ? 'stable' : v.metrics.status },
  }));
  const bodies: Record<string, unknown>[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const info = fixtures.find((v) => v.endpoint === body.endpoint && v.provider === body.provider);
    if (url.endsWith('/inspect')) return Response.json(info);
    assert.ok(url.endsWith('/run'));
    bodies.push(body);
    return Response.json({
      provider: body.provider,
      endpoint: body.endpoint,
      runId: 'example-id',
      status: 'COMPLETED',
      outcome: 'SUCCEEDED',
      cost: info?.price.amount,
      providerResponse: { httpStatus: 200 },
      output: {},
    });
  });
  for (const job of all) {
    const platform = job.split('.')[0];
    const info = fixtures.find(
      (v) =>
        v.endpoint ===
        (
          {
            'xhs.search': '/xiaohongshu/search',
            'xhs.profile': '/xiaohongshu/profile',
            'xhs.note': '/xiaohongshu/note',
            'xhs.comments': '/xiaohongshu/comments',
            'xhs.transcript': '/xiaohongshu/transcript',
            'douyin.keyword.search': '/douyin.search_videos',
            'douyin.search': '/douyin/billboard_low_fan_explosion',
            'douyin.transcript': '/douyin/transcript',
            'douyin.video': '/douyin/video',
          } as Record<string, string>
        )[job],
    );
    const target =
      job.endsWith('.search') || job === 'x.index'
        ? 'AI Agent'
        : platform === 'xhs' && job !== 'xhs.profile'
          ? 'https://www.xiaohongshu.com/explore/123456789012345678901234'
          : platform === 'douyin'
            ? 'https://www.douyin.com/video/7500000000000000000'
            : platform === 'tiktok'
              ? '7500000000000000000'
              : platform === 'xhs'
                ? '123456789012345678901234'
                : 'test_handle1';
    const req: RequestSpec = { job, target };
    const original = verified.find((v) => v.endpoint === info?.endpoint);
    if (isPaid(job) && original?.metrics.status === 'unknown')
      assert.throws(() => quoteFromInspect(job, original), /无法确认可用/);
    const quote = isPaid(job) ? quoteFromInspect(job, info!) : undefined;
    const result = await run(
      req,
      'testing',
      'blm-' + crypto.randomUUID(),
      quote ? { quote, confirmed: true, target } : undefined,
    );
    assert.equal(result.state, 'done', job);
    assert.equal(bodies.at(-1)?.maxCost, quote ? quote.micros / 1e6 : 0, job);
    assert.equal(result.cost, quote?.micros || 0);
  }
  assert.equal(bodies.length, all.length);
});

test('调低倍数不会放宽粉丝上限，低粉视图保留倍数不足的内容并排除未知粉丝', () => {
  const big = [sample(60000, 6000000, 'a'), sample(144000, 100000, 'b')];
  const largeOnly = filterFeed(big, { ...settings, multiple: 1 });
  assert.equal(largeOnly.list.length, 0);
  assert.equal(largeOnly.withinCap.length, 0);
  assert.equal(largeOnly.minimum, 60000);
  const mixed = [...big, sample(null, 50000, 'unknown'), sample(8000, 16000, 'small')];
  const strict = filterFeed(mixed, settings);
  assert.deepEqual(strict.withinCap.map(r => r.id), ['small']);
  assert.equal(strict.minimum, 8000);
  assert.equal(strict.incomplete.length, 1);
  assert.deepEqual(filterFeed(mixed, { ...settings, multiple: 2 }).list.map(r => r.id), ['small', 'unknown']);
});

test('抖音关键词视频保留 N/A，独立锁价，低粉榜授权不能复用', () => {
  const req = parseSpec({job: 'douyin.keyword.search', target: 'test'});
  const meta = verified.find(v => v.endpoint === '/douyin.search_videos')!;
  const q = quoteFromInspect('douyin.keyword.search', meta);
  assert.deepEqual(paidInput(req, q), { query: 'test', pages: 1, route: q.route, max_cost_usd: q.micros/1e6 });
  assert.throws(() => approve(req, {confirmed: true, quote: {...q, job:'douyin.search'}, target:'test'}, q));
  const data = normalize(req, {data: {videos: [{id:'123456', caption:'abc', authorNickname:'creator',
    authorUserId:'101', authorUniqueId:'handle', comments:8, views:50000, likes:33, createdUtc:1800000000, durationMs:8000}]}});
  const video = data.items![0];
  assert.equal(video.url, 'https://www.douyin.com/video/123456');
  assert.equal(video.views, 50000);
  assert.equal(video.duration, 8);
  assert.equal(video.followers, null);
  assert.equal(video.text, 'abc');
  assert.equal(video.name, 'creator');
  assert.equal(filterFeed([video], settings).incomplete.length, 1);
});

test('抖音容量不足按供应商 retry_after 提示，费用只采信 Monid 账单', async t => {
  const endpoint = '/douyin/billboard_low_fan_explosion';
  const meta = verified.find(v => v.endpoint === endpoint)!;
  const req = {job:'douyin.search' as const, target:'q'};
  const q = quoteFromInspect(req.job, meta);
  const failed = { provider: 'everyinfra', endpoint, outcome: 'FAILED', status: 'COMPLETED',
    runId:'test-run-douyin', cost:{currency:'USD', value:0}, resultCount:0,
    providerResponse: {httpStatus:503, error:{error:{reason:'capacity_exhausted', retry_after:3600}}} };
  t.mock.method(globalThis, 'fetch', async (url: string) => Response.json(url.endsWith('/inspect') ? meta : failed));
  const res = await run(req, 'testing', 'blm-'+crypto.randomUUID(), {confirmed:true,quote:q,target:req.target});
  assert.equal(res.state,'failed');
  assert.equal(res.retryAfter,3600);
  assert.equal(res.cost,0);
  assert.match(res.error!, /容量不足/);
  assert.equal(res.rateLimited,false);
});
