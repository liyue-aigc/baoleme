import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine, keySlot, scopeSlot } from '../lib/browser';
import { alternative } from '../lib/continuation';
import { attachCreator, creatorWorks, estimate, ranges } from '../lib/creators';
import { isPaid, type Creator, type PaidJob, type RequestSpec } from '../lib/model';
import { approve, parseSpec, quote, quoteFromInspect, run } from '../lib/monid/client';
import { normalize } from '../lib/monid/normalizers';
import fixtures from './fixtures/creator-search.json';

const target = 'unit keyword';
const requests = [
  {job:'youtube.creators', target, minFans:1000, maxFans:10000, take:3},
  {job:'tiktok.creators', target, minFans:0, maxFans:5000, take:5},
  {job:'douyin.creators', target, band:'under_1k'},
  {job:'xhs.creators', target, band:'100_to_1k'},
  {job:'douyin.creatorPosts',target:'MS4w-test'},
  {job:'xhs.creatorPosts',target:'test-id'},
] satisfies RequestSpec[];
const fixturesFor = [0,0,1,2,3,4];
const user = { id:'UC-unit', username:'shorts', full_name:'Editor', followers:4500 };
const author = { user_id:'MS4w-test', nickname:'Writer', douyin_id:'tester', follower_count:500 };

test('真实 inspect 约束下，先向上游发送粉丝条件，逐次确认后才请求作者与作品', async t => {
  let index = 0;
  const sent: {provider:string;endpoint:string;maxCost:number;input:{body:Record<string,unknown>}}[] = [];
  t.mock.method(globalThis,'fetch',async (url:string,init:RequestInit)=>{
    const f = fixtures[fixturesFor[index]];
    const body = JSON.parse(String(init.body));
    if (url.endsWith('/discover/endpoints')) return Response.json({items:[f]});
    assert.equal(body.provider,f.provider);
    assert.equal(body.endpoint,f.endpoint);
    if (url.endsWith('/inspect')) return Response.json(f);
    assert.ok(url.endsWith('/run'));
    sent.push(body);
    const output = index < 2 ? {creators:[user]} : index < 4 ? {results:[author]} :
      {results:[{id:'1234',text:'post',media_type:'video',author_id:'MS4w-test'}]};
    return Response.json({provider:f.provider, endpoint:f.endpoint, runId:'unit-test-run',
      status:'COMPLETED',outcome:'SUCCEEDED',providerResponse:{httpStatus:200},output,cost:f.price.amount});
  });
  for (const spec of requests) {
    const req = parseSpec(spec);
    assert.ok(isPaid(req.job));
    const q = await quote(req.job,'isolated');
    const id = 'blm-'+crypto.randomUUID();
    await assert.rejects(run(req,'isolated',id,undefined),/确认付费/);
    const consent = {...req,confirmed:true,quote:q};
    await assert.rejects(run(req,'isolated',id,{...consent,band:'forged'}),/输入或报价/);
    assert.equal(sent.length,index);
    const result = await run(req,'isolated',id,consent);
    const last = sent.at(-1)!;
    assert.equal(last.maxCost,estimate(q,req)/1e6);
    assert.equal(result.received,1);
    if (index < 2) {
      assert.deepEqual(last.input.body,{platform:spec.job.split('.')[0],page_size:req.take,
        filters:{creator:{followers:{min:req.minFans,max:req.maxFans}},content:{keywords:target}}});
      assert.equal(last.maxCost,fixtures[0].price.amount.value*req.take!);
      assert.equal(result.payload!.creators![0].followers,4500);
      assert.throws(()=>approve({...req,maxFans:20000},consent,q));
      assert.throws(()=>approve({...req,take:10},consent,q));
    } else if (index < 4) {
      assert.deepEqual(last.input.body, {keyword:target, follower_range:req.band,...(index===2 ? {limit:20} : {})});
      assert.equal(result.payload!.creators![0].followers,500);
      assert.equal(result.payload!.items,undefined);
    } else {
      assert.equal(last.input.body.user_id,req.target);
      assert.equal(result.payload!.items![0].detail,false);
    }
    index++;
  }
  assert.equal(sent.length,6);
});

test('粉丝参数拒绝非支持的档位、付费线路变价和附加费，普通作品接口不接受粉丝条件',()=>{
  for (const spec of [
    {...requests[0],minFans:1100}, {...requests[1],maxFans:7500}, {...requests[0],take:11},
    {...requests[1],minFans:10000}, {...requests[2],band:'under_100'},
    {...requests[3],band:'under_1k'}, {job:'x.index',target,maxFans:10000},
    {job:'tiktok.search',target,band:'under_1k'}, {job:'youtube.search',target,minFans:0},
    {job:'xhs.creatorPosts',target:'https://example.test'},
  ]) assert.throws(()=>parseSpec(spec));
  for(const p of ['douyin','xhs'] as const)
    for(const band of ranges[p]) assert.equal(parseSpec({job:p+'.creators',target,band}).band,band);
  const f=fixtures[0];
  assert.throws(()=>quoteFromInspect('youtube.creators',{...f,price:{...f.price,flatFee:1}}));
  const q=quoteFromInspect('youtube.creators',f);
  assert.throws(()=>approve(requests[0],{...requests[0],confirmed:true,quote:q},{...q,micros:q.micros+1}));
  assert.throws(()=>quoteFromInspect('douyin.creators',{...fixtures[1],notes:['per 10 rows']}));
  const changed=JSON.parse(JSON.stringify(f));
  delete changed.input.body.properties.filters.properties.creator.properties.followers.properties.max;
  assert.throws(()=>quoteFromInspect('youtube.creators',changed));
});

test('作者与作品关联只使用对应账号，免费额度不足仍保留人工确认的付费选项',()=>{
  const c:Creator = {platform:'youtube',id:user.id,handle:user.username,name:user.full_name,followers:user.followers,url:''};
  const spec=creatorWorks(c)!;
  assert.deepEqual(spec,{job:'youtube.history',target:user.id});
  const r=normalize(spec,{videos:[{id:'video',views:12000}]}).items![0];
  assert.equal(attachCreator(r,c).followers,4500);
  assert.equal(attachCreator({...r,authorId:'another-id'},c).followers,null);
  assert.equal(attachCreator({...r,followers:77},c).followers,77);
  const next=alternative({creator:c,request:spec})!;
  assert.equal(next.request.job,'youtube.paid.history');
  assert.equal(next.creator,c);
  assert.deepEqual(creatorWorks({...c,platform:'tiktok'}),{job:'tiktok.history',target:'shorts'});
  assert.equal(creatorWorks({...c,platform:'xhs'})!.job,'xhs.creatorPosts');
});

test('同一词不同范围、数量和平台使用独立缓存，重复查看不再扣费',async t=>{
  const scope='local-test';
  Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{
    getItem:(key:string)=>key===scopeSlot?scope:key===keySlot?'test-only':null}});
  const engine=new Engine(scope,'tab',()=>{});
  let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{
    calls++;
    return Response.json({state:'done',cost:1,payload:{creators:[user]},received:1});
  });
  const s=requests[0];
  const q=quoteFromInspect(s.job as PaidJob,fixtures[0]);
  await engine.execute(s,{...s,confirmed:true,quote:q});
  assert.equal((await engine.execute(s)).cached,true);
  for(const other of [{...s,take:1},{...s,maxFans:20000},{...s,minFans:0},{...s,job:'tiktok.creators' as const}])
    assert.equal(await engine.cached(other),undefined);
  assert.equal(calls,1);
});
