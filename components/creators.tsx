import { useRef, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { tr } from '@/lib/i18n';
import { errorOf, retryTime, type Engine } from '@/lib/browser';
import {
  creatorJobs, creatorWorks, displayCreator, fanLabel, ranges, validFanFilter,
} from '@/lib/creators';
import {
  fmt, platforms, stamp, usd, type Creator, type CreatorPlatform, type Entry, type Quote, type RequestSpec,
} from '@/lib/model';
import { Confirm, Modal, Spinner } from './panels';

type Plan = { all: RequestSpec[]; pending: RequestSpec[]; quote: Quote };

export function CreatorFinder({ initial, topic, cap, engine, entries, limited, close, works }: {
  initial?: CreatorPlatform;
  topic: string;
  cap: number;
  engine: Engine;
  entries: Entry[];
  limited: boolean;
  close: () => void;
  works: (creator: Creator, spec: RequestSpec) => void;
}) {
  const [site, select] = useState<CreatorPlatform>(initial || 'tiktok');
  const [keyword, edit] = useState(topic);
  const [low, floor] = useState('0'), [high, ceiling] = useState(String(cap));
  const [take, limit] = useState(5);
  const [band, choose] = useState('small');
  const [results, show] = useState<Creator[]>([]);
  const [report, describe] = useState('');
  const [busy, wait] = useState(false);
  const [plan, ask] = useState<Plan | null>(null);
  const lock = useRef(false);
  const job = creatorJobs[site];
  const target = keyword.trim();
  const bands = site === 'douyin' || site === 'xhs' ? ranges[site] : null;
  const selected = band === 'small' && bands ? bands.slice(0, bands.indexOf('1k_to_10k') + 1) : [band];
  const requests: RequestSpec[] = bands
    ? selected.map(band => ({ job, target, band }))
    : [{job, target, minFans: Number(low), maxFans: Number(high), take}];
  const valid = !!target && target.length <= 200 && (!!bands || (!!low && !!high)) &&
    requests.every(s => validFanFilter(job, s));
  const previous = entries.filter(e => e.job === job && e.state === 'done' && e.received &&
    Date.now() - (e.at + e.duration) < 86400000).slice(0, 6);

  function reset() {
    show([]);
    describe('');
  }
  // A cache lookup never grants permission to make a new paid call.
  async function collect(specs: RequestSpec[], approved?: Plan) {
    const found = new Map<string, Creator>();
    const notices: string[] = [];
    let cached = 0, cost: number | null = 0;
    reset();
    try {
      for (const s of specs) {
        const consent = approved?.pending.includes(s) ? {
          confirmed: true as const, quote: approved.quote, target: s.target, take: s.take,
          minFans: s.minFans, maxFans: s.maxFans, band: s.band,
        } : undefined;
        const call = await engine.execute(s, consent);
        if (call.cached) cached++;
        else cost = cost == null || call.cost == null ? null : cost + call.cost;
        if (call.notice) notices.push(fanLabel(s) + ' · ' + call.notice);
        for (const c of call.result.creators || []) {
          found.set(c.id || c.handle || String(found.size), c);
        }
      }
    } catch (e) {
      notices.push(errorOf(e));
    }
    show([...found.values()]);
    describe([specs[0].target, specs.map(fanLabel).join(' / '),
      tr('返回 {0} 位作者，复用 {1} 次。', found.size, cached),
      cost != null && !notices.length ? tr('本次费用 {0}。', usd(cost)) : '',
      ...notices].filter(Boolean).join(' · '));
  }
  async function begin(approved?: Plan, saved?: Entry) {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    try {
      if (approved) return await collect(approved.all, approved);
      if (saved) {
        if (!await engine.cached(saved)) return describe(tr("缓存已过期，请重新核对费用。"));
        return await collect([saved]);
      }
      if (!valid) return;
      reset();
      const pending: RequestSpec[] = [];
      for (const s of requests) if (!await engine.cached(s)) pending.push(s);
      if (!pending.length) return await collect(requests);
      const retry = retryTime(entries, job);
      if (retry) return describe(tr("请在 {0} 后重试此接口。", stamp(retry)));
      const quote = await engine.offer(job);
      if (quote.job !== job || (site === 'youtube' || site === 'tiktok') && quote.unit !== 'creator')
        return describe(tr("未能锁定固定单价，已拒绝执行。"));
      ask({ all: requests, pending, quote });
    } catch (e) {
      describe(errorOf(e));
    } finally {
      if (approved) ask(null);
      wait(false);
      lock.current = false;
    }
  }
  if (plan) return <Confirm requests={plan.pending} q={plan.quote}
    busy={busy} close={() => ask(null)} accept={() => void begin(plan)} />;
  return (
    <Modal title={tr("按粉丝数找作者")} close={close} busy={busy} actions={
      <>
        <button className="btn" disabled={busy} onClick={close}>{tr("关闭")}</button>
        <button className="btn primary" disabled={busy || !valid} onClick={() => void begin()}>
          {busy && <Spinner />}{tr("核对费用")}
        </button>
      </>
    }>
      <div className="creator-finder">
        <p className="fine">
          {tr("把粉丝条件发给 Monid 搜作者。选定作者后，才读取该账号的近期作品。")}
          {bands ? tr("查作者和查作品分别确认付费。") : tr("查作者需付费，查作品优先使用免费额度。")}
        </p>
        <div className="creator-fields">
          <label className="field">
            <b>{tr("平台")}</b>
            <select aria-label={tr("平台")} value={site} disabled={busy || !!initial} onChange={e => {
              select(e.target.value as CreatorPlatform);
              choose('small');
              reset();
            }}>
              {Object.keys(creatorJobs).map(k => <option key={k} value={k}>{platforms[k as CreatorPlatform]}</option>)}
            </select>
          </label>
          <label className="field">
            <b>{tr("关键词")}</b>
            <input value={keyword} maxLength={200} placeholder={tr("输入关键词")} disabled={busy}
              onChange={e => { edit(e.target.value); reset(); }} />
          </label>
        </div>
        {bands ? (
          <>
            <label className="field">
              <b>{tr("粉丝区间")}</b>
              <select aria-label={tr("粉丝区间")} disabled={busy} value={band} onChange={e => {choose(e.target.value); reset();}}>
                <option value="small">{tr("1 万以内 · 分 {0} 档查询", bands.indexOf('1k_to_10k') + 1)}</option>
                {bands.map(key => <option key={key} value={key}>{fanLabel({band:key})}</option>)}
              </select>
            </label>
            <p className="fine">{tr('按平台区间查询，每档 1 次，最多 {0} 次。', requests.length)}
              {site === 'xhs' ? tr("小红书返回的粉丝数为近似值。") : tr("抖音仅在关键词候选账号中筛选。")}</p>
          </>
        ) : (
          <>
            <div className="creator-fields numeric">
              <label className="field">
                <b>{tr("粉丝下限")}</b>
                <input disabled={busy} type="number" min={0} step="1000" value={low}
                  onChange={e => {floor(e.target.value); reset();}} />
              </label>
              <label className="field">
                <b>{tr("粉丝上限")}</b>
                <input disabled={busy} type="number" min={1000} step="1000" value={high}
                  onChange={e => {ceiling(e.target.value); reset();}} />
              </label>
              <label className="field">
                <b>{tr("最多作者数")}</b>
                <select aria-label={tr("最多作者数")} value={take} disabled={busy} onChange={e => {limit(+e.target.value); reset();}}>
                  {[1, 3, 5, 10].map(n => <option key={n}>{n}</option>)}
                </select>
              </label>
            </div>
            <p className="fine" role="status" data-invalid={!!target && !valid}>
              {tr("上下限均包含在内。5,000 以下按 1,000 递增，之后按 5,000 递增。按返回的作者数计费。")}
            </p>
          </>
        )}
        {previous.length > 0 && (
          <details className="creator-recent">
            <summary>{tr("最近的作者查询 · 读取缓存")}</summary>
            {previous.map(e =>
              <button className="plain" key={e.id} disabled={busy} onClick={() => void begin(undefined, e)}>
                {e.target} · {fanLabel(e)} · {tr('{0} 条', e.received!)} · {stamp(e.at)}
              </button>)}
          </details>
        )}
        {report && <p className="creator-report" role="status">{report}</p>}
        {results.map((c,i) => {
          const spec = creatorWorks(c);
          const social = c.platform === 'tiktok' || c.platform === 'youtube';
          return (
            <div key={c.id || c.handle || i} className="creator-result">
              <div>
                {c.url ? <a href={c.url} rel="noopener noreferrer" target="_blank">
                  {displayCreator(c)} <ArrowUpRight size={13} /></a> : <b>{displayCreator(c)}</b>}
                <small>{tr("粉丝数")} {fmt(c.followers)}</small>
              </div>
              {spec ? <button className="btn" disabled={busy} onClick={() => works(c, spec)}>
                {social ? (limited ? tr("是否付费继续？") : tr("看作品 · 免费 $0.00")) : tr("看作品 · 查价")}
              </button> : <small>{tr("缺少作者标识，无法读取作品。")}</small>}
            </div>
          );
        })}
      </div>
    </Modal>
  );
}
