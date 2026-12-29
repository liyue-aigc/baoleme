import { test } from 'node:test';
import assert from 'node:assert/strict';
import fixtures from './fixtures/social-paid.json';
import { isPaid, isSocialPaid, labels, type Job, type OutlierItem } from '../lib/model';
import { alternative } from '../lib/continuation';
import { parseSpec, quoteFromInspect, run } from '../lib/monid/client';
import { normalize } from '../lib/monid/normalizers';

test('20 个免费动作只生成同平台的备选请求，付费动作不会再次升级', () => {
  const free = (Object.keys(labels) as Job[]).filter(j => !isPaid(j));
  assert.equal(free.length, 20);
  const actions = new Set<string>();
  for (const job of free) {
    const [platform, kind] = job.split('.');
    const target = kind === 'search' || job === 'x.index' ? 'video editing' :
      kind === 'replies' ? 'https://x.com/test/status/123456' :
      ['video', 'comments', 'transcript'].includes(kind) ?
        (platform === 'tiktok' ? '1234567890123456789' : 'abcde123456') : 'testing';
    const row = { platform, handle: 'testing', id: target, url: '' } as OutlierItem;
    const choice = alternative({ request: { job, target }, row });
    assert.ok(choice, job);
    const req = parseSpec(choice.request);
    assert.ok(isPaid(req.job));
    assert.equal(req.job.split('.')[0], platform);
    assert.equal(alternative({ request: req }), undefined);
    actions.add(req.job);
  }
  assert.equal(actions.size, 20);
  assert.equal(alternative({ request: { job: 'tiktok.comments', target: '123' } }), undefined);
});

test('17 个真实 inspect 快照均要求逐笔确认，拒绝失效、错配和涨价，提交两层费用上限', async (t) => {
  // Only public schema constraints and quote options are captured. No user results or credentials.
  const jobs = (Object.keys(labels) as Job[]).filter(isSocialPaid);
  assert.deepEqual(jobs.sort(), Object.keys(fixtures).sort());
  assert.equal(jobs.length, 17);
  const calls: { maxCost: number; input: { body: { max_cost_usd: number; pages?: number } } }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const info = Object.values(fixtures).find(f => f.endpoint === body.endpoint)!;
    assert.ok(info);
    if (url.endsWith('/inspect')) return Response.json(info);
    assert.ok(url.endsWith('/run'));
    calls.push(body);
    return Response.json({
      ...info, runId:'local-intercept', status:'COMPLETED', outcome:'SUCCEEDED',
      providerResponse:{ httpStatus:200 }, cost:{ currency:'USD', value:body.maxCost }, output:{data:{}},
    });
  });
  for (const job of jobs) {
    const info = fixtures[job];
    const quote = quoteFromInspect(job, info);
    const target = job.endsWith('search') ? 'video editing' :
      job === 'tiktok.paid.video' ? '1234567890123456789' :
      job === 'tiktok.paid.transcript' || job === 'tiktok.paid.comments' ?
        'https://www.tiktok.com/@testing/video/1234567890123456789' : 'abcde123456';
    const req = parseSpec({job, target});
    const start = (consent: unknown) => run(req, 'test-only', 'blm-' + crypto.randomUUID(), consent);
    const before = calls.length;
    await assert.rejects(start(null), /先确认付费/);
    const consent = { quote, target, confirmed:true };
    await assert.rejects(start({...consent, target:'different'}), /报价已变化/);
    await assert.rejects(start({...consent, quote:{...quote, expires:1}}), /报价已变化/);
    await assert.rejects(start({...consent, quote:{...quote, micros:quote.micros-1}}), /报价已变化/);
    assert.equal(calls.length, before);
    const result = await start(consent);
    assert.equal(result.state, 'done', job);
    assert.equal(result.cost, quote.micros);
    assert.equal(calls.length, before + 1);
    const call = calls.at(-1)!;
    assert.equal(call.maxCost, quote.micros / 1e6);
    assert.equal(call.input.body.max_cost_usd, call.maxCost);
    if (quote.per === 'page') assert.equal(call.input.body.pages, 1);
  }
});

test('付费返回沿用同一模型，缺字段不填零，不用板块规模代替作者粉丝', () => {
  const yt = normalize({job:'youtube.paid.search', target:'q'}, {data:{videos:[
    {id:'example', views:200, channel:'Channel', authorId:'id', createdUtc:1700000000},
  ]}}).items![0];
  assert.equal(yt.name,'Channel');
  assert.equal(yt.followers, null);
  assert.equal(yt.views, 200);
  assert.equal(yt.postedAt, new Date(1700000000000).toISOString());
  const tt = normalize({job:'tiktok.paid.search', target:'q'}, {data:{videos:[
    {id:'1234567890123456789', author:'name', caption:'opening', authorFollowers:0, shares:4},
  ]}}).items![0];
  assert.equal(tt.handle, 'name');
  assert.equal(tt.text, 'opening');
  assert.equal(tt.followers, 0);
  assert.equal(tt.views, null);
  const rd = normalize({job:'reddit.paid.search', target:'q'}, {data:{posts:[
    {id:'abc', score:42, selftext:'text', subredditSubscribers:12345, numComments:9},
  ]}}).items![0];
  assert.equal(rd.followers, null);
  assert.equal(rd.likes, 42);
  assert.equal(rd.comments, 9);
  const cc = normalize({job:'youtube.paid.transcript',target:'a'}, {data:{segments:[
    {text:'start',startSeconds:0.12,durationSeconds:2.5},
  ]}});
  assert.deepEqual(cc.transcript, [{text:'start',startMs:120,durationMs:2500}]);
  const comments = normalize({job:'reddit.paid.comments',target:'x'},
    {data:{comments:[{body:'reply', author:'user', score:1}]}});
  assert.equal(comments.comments![0].text, 'reply');
});
