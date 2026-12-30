import { useEffect, useMemo, useRef, useState } from 'react';
import { tr } from '@/lib/i18n';
import { errorOf, RequestError, saveScan, type Engine } from '@/lib/browser';
import { attachCreator, authorsPerPlatform, creatorPlan, displayCreator, estimate, fanLabel,
  isCreatorSearch, selectionStats, workPlan, type WorkTask } from '@/lib/creators';
import { fmt, isPaid, localDay, platforms, platformOf, uid, usd, type Creator, type CreatorPlatform,
  type Quote, type RequestSpec, type Scan } from '@/lib/model';
import { Modal, Spinner } from './panels';

type Step = { request: RequestSpec; creator?: Creator };
type Plan = { steps: Step[]; included: Step[]; prices: Map<RequestSpec, Quote>; total: number };

async function priceBatch(engine: Engine, steps: Step[]): Promise<Plan> {
  const prices = new Map<RequestSpec, Quote>();
  const offers = new Map<string, Quote>();
  const known: Creator[] = [];
  const included: Step[] = [];
  let total = 0;
  for (const step of steps) {
    const s = step.request;
    included.push(step);
    if (!isPaid(s.job)) continue;
    const cached = await engine.cached(s);
    if (cached) {
      if (s.band && s.criteria && cached.creators) {
        known.push(...cached.creators.filter(c => c.platform === platformOf(s.job)));
        if (workPlan(known, s.criteria).length >= authorsPerPlatform) break;
      }
      continue;
    }
    const q = offers.get(s.job) ?? await engine.offer(s.job);
    if (q.job !== s.job || !Number.isSafeInteger(q.micros) || q.micros <= 0 || !Number.isFinite(q.expires) || (q.unit === 'creator') !== !!s.take)
      throw new Error(tr("无法确认本次消费上限。"));
    offers.set(s.job, q);
    prices.set(s, q);
    total += estimate(q, s);
    if (!Number.isSafeInteger(total)) throw new Error(tr("无法确认本次消费上限。"));
  }
  return { steps, included, prices, total };
}

// The toolbar is the only place to edit the thresholds. This panel confirms
// a frozen batch, never a standing permission to run more paid requests.
export function FilteredSearch({ site, topic, tags, cap, multiple, engine, remaining, close, regular,
  finish }: {
  site: CreatorPlatform | 'all';
  topic: string;
  tags: string[];
  cap: number;
  multiple: number;
  engine: Engine;
  remaining: number;
  close: () => void;
  regular: (word: string) => void;
  finish: (record: Scan | undefined, notice: string, skipped: WorkTask[]) => void;
}) {
  const [word, edit] = useState(topic);
  const target = word.trim();
  const [works, next] = useState<WorkTask[] | null>(null);
  const [plan, quote] = useState<Plan | null>(null);
  const [revision, retry] = useState(0);
  const [status, report] = useState('');
  const [error, fail] = useState('');
  const [busy, wait] = useState(false);
  const lock = useRef(false);
  const usage = useRef({ calls: 0, reused: 0 });
  const domestic = site === 'douyin' || site === 'xhs';
  const steps = useMemo<Step[]>(() => works ?? (!target || target.length > 200 ? [] :
    creatorPlan(site, target, cap, multiple).map(request => ({ request }))),
    [works, target, cap, multiple, site]);
  const criteria = { maxFollowers: cap, minMultiple: site === 'xhs' ? null : multiple };
  useEffect(() => {
    let live = true;
    quote(null);
    fail('');
    if (!steps.length) return;
    const timer = window.setTimeout(() => {
      void priceBatch(engine, steps).then(p => { if (live) quote(p); })
        .catch(e => { if (live) fail(errorOf(e)); });
    }, topic || works ? 0 : 300);
    return () => { live = false; clearTimeout(timer); };
  }, [engine, steps, revision, topic, works]);

  const ready = plan?.steps === steps ? plan : null;
  async function runBatch(batch: Plan) {
    if (lock.current || batch.steps !== steps) return;
    lock.current = true;
    wait(true);
    fail('');
    const tally = usage.current;
    const skipped: WorkTask[] = [];
    const notices: string[] = [];
    const record: Scan = {
      id: crypto.randomUUID(), scope: engine.scope, at: Date.now(), day: localDay(),
      kind: site === 'all' ? 'filtered' : site, keywords: [target], criteria,
      items: [], calls: 0, reused: 0, complete: false,
    };
    async function call(s: RequestSpec) {
      const q = batch.prices.get(s);
      if (q && q.expires <= Date.now()) throw new Error(tr("报价已过期，请重新查价。"));
      // If a cache expires after quoting, Engine refuses the unapproved spend.
      const hit = await engine.execute(s, q ? { ...s, quote: q, confirmed: true } : undefined);
      if (hit.cached) tally.reused++;
      else tally.calls++;
      if (hit.notice && !hit.result.creators && !hit.result.items?.length) notices.push(hit.notice);
      return hit.result;
    }
    try {
      let tasks = works;
      if (!tasks) {
        const creators: Creator[] = [];
        for (const [i, { request }] of batch.included.entries()) {
          report(tr("正在检索账号 {0}/{1}", i + 1, batch.included.length));
          const result = await call(request);
          creators.push(...(result.creators || []).filter(c => c.platform === platformOf(request.job)));
          // Smaller native bands are queried first. Do not buy the next band
          // if no account from it could be read within this search's limit.
          if (domestic && workPlan(creators, criteria).length >= authorsPerPlatform) break;
        }
        tasks = workPlan(creators, criteria);
        if (!tasks.length) {
          finish(undefined, tr("返回 {0} 个账号，没有粉丝数已知且符合上限的可读账号。未读取作品。", creators.length), []);
          return;
        }
        if (domestic) {
          // New targets and a new maximum charge require a fresh confirmation.
          report('');
          next(tasks);
          return;
        }
      }
      const items = new Map<string, Scan['items'][number]>();
      let exhausted = false;
      for (const [i, task] of tasks.entries()) {
        const { creator, request } = task;
        report(tr("正在读取近期作品 {0}/{1}", i + 1, tasks.length));
        if (exhausted && !await engine.cached(request)) {
          skipped.push(task);
          continue;
        }
        try {
          const data = await call(request);
          for (const item of data.items || []) {
            if (item.platform !== creator.platform) continue;
            items.set(uid(item), { ...attachCreator(item, creator), keyword: target });
          }
          if (items.size) {
            Object.assign(record, tally, { items: [...items.values()] });
            await saveScan(record);
          }
        } catch (e) {
          if (e instanceof RequestError && e.switchable && !isPaid(request.job)) {
            skipped.push(task);
            exhausted = true;
          } else throw e;
        }
      }
      record.complete = !skipped.length;
      if (record.items.length) {
        Object.assign(record, tally);
        await saveScan(record);
      }
      const counts = selectionStats(record.items, criteria);
      finish(record.items.length ? record : undefined,
        tr("读取 {0} 条，达标 {1} 条，未达标 {2} 条，数据不足 {3} 条。", record.items.length,
          counts.matched, counts.excluded, counts.unknown) + notices.join(' '), skipped);
    } catch (e) {
      if (record.items.length) {
        finish(record, tr("已保留 {0} 条。", record.items.length) + errorOf(e), skipped);
      } else {
        report('');
        fail(errorOf(e));
        quote(null);
      }
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  const regularText = domestic ? site === 'douyin' ? tr("查抖音榜") : tr("按关键词搜笔记") :
    remaining ? tr("免费更新") : tr("是否付费继续？");
  return (
    <Modal title={works ? tr("确认读取近期作品") : tr("搜索条件与费用")} close={close} busy={busy}
      actions={<>
        {!works && <button className="btn" disabled={busy} onClick={() => regular(target)}>{regularText}</button>}
        {error ? <button className="btn primary" onClick={() => retry(n => n + 1)}>{tr("重新查价")}</button>
          : <button className="btn primary" disabled={!ready || busy} onClick={() => ready && void runBatch(ready)}>
              {busy && <Spinner />}{busy ? status : ready?.total ? tr("确认付费并执行") :
                site === 'xhs' ? tr("搜索笔记") : tr("搜索爆款")}
            </button>}
      </>}>
      <div className="search-review">
        {!topic && !works ? <label className="field"><b>{tr("关键词")}</b>
          <input value={word} maxLength={200} disabled={busy} onChange={e => edit(e.target.value)}
            placeholder={tr("输入一个关键词")} />
          {tags.length > 0 && <span className="review-terms">{tags.map(t =>
            <button key={t} disabled={busy} className="tag" onClick={() => edit(t)}>{t}</button>)}</span>}
        </label> : <strong>{target}</strong>}
        <div className="review-limits">
          <b>{tr("粉丝 ≤")} {fmt(cap)}</b>
          {site !== 'xhs' && <b>{tr("倍数 ≥")} {multiple}×</b>}
        </div>
        <p className="fine">{site === 'xhs' ? tr("笔记按点赞、收藏、评论查看。接口未提供浏览量，不计算爆款倍数。") :
          tr("按粉丝范围检索账号，再用每条作品的播放量 ÷ 作者实际粉丝数核对倍数。未达标的作品也可能产生读取费用。")}</p>
        {domestic && !works && <p className="fine">{site === 'xhs'
          ? tr("小红书返回的粉丝数为近似值。") : tr("抖音仅在关键词候选账号中筛选。")}</p>}
        {!works && <p className="fine">{tr("每个平台最多读取 {0} 位相关作者的近作，单条作品可能不含关键词。", authorsPerPlatform)}
          {domestic ? tr("账号够用即停止查询后续档位。读取作品前会再次报价。") :
            tr("读取近作优先用免费额度，剩余 {0} 次。免费关键词搜索仅在返回后筛选。", remaining)}</p>}
        {target.length > 200 && <p role="alert" className="fine">{tr("关键词不能超过 200 个字符。")}</p>}
        {!ready && !error && steps.length > 0 && <p className="fine"><Spinner /> {tr("正在核实报价和缓存…")}</p>}
        {ready && <div className="review-lines">
          {ready.included.map(({ request: s, creator }) => {
            const q = ready.prices.get(s);
            return <div key={s.job + (s.band || s.target)}>
              <div><b>{platforms[platformOf(s.job)]}</b> · {creator ? displayCreator(creator) :
                isCreatorSearch(s.job) && fanLabel(s)}
                {creator && <> · {fmt(creator.followers)} {tr("粉丝数")}</>}
                {q && <small>{q.provider} {q.endpoint} · {q.route}<br />
                  {q.unit === 'creator' ? tr("最多 {0} 位作者", s.take!) :
                    q.unit === 'block20' ? tr("每 20 条一组") : tr("1 页")}
                  {' · '}{usd(q.micros)} × {s.take || 1}</small>}
              </div>
              <b>{q ? usd(estimate(q, s)) : tr("复用缓存")}</b>
            </div>;
          })}
          <div className="review-total"><b>{tr("预估最高花费")}</b><strong>{usd(ready.total)} USD</strong></div>
        </div>}
        {ready && ready.total > 0 && <p className="fine">{tr("执行前将复核报价，价格变化立即停止。每条输入只调用一次，空结果也可能计费。")}</p>}
        {error && <p role="alert" className="fine">{error}</p>}
      </div>
    </Modal>
  );
}
