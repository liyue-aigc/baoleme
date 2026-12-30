import { estimate, fanLabel, isCreatorSearch } from '@/lib/creators';
import { tr } from '@/lib/i18n';
import { appPath } from '@/lib/path';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronRight, Eye, EyeOff, LoaderCircle, RefreshCw, Trash2, X } from 'lucide-react';
import { errorOf, keySlot, post, startSession, endSession, type Identity } from '@/lib/browser';
import {
  labels,
  platformOf,
  platforms,
  stamp,
  usd,
  totalMicros,
  localDay,
  type Catalog,
  type Entry,
  type Quote,
  type RequestSpec,
  type Scan,
  type PaidJob,
} from '@/lib/model';
import type { Budget } from '@/lib/quota';
import type { Alternative } from '@/lib/continuation';

export function Spinner() {
  return <LoaderCircle size={16} className="animate-spin" />;
}
export function Modal({
  title,
  close,
  children,
  actions,
  side = false,
  extra,
  busy = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  actions?: ReactNode;
  extra?: ReactNode;
  side?: boolean;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current!,
      origin = document.activeElement as HTMLElement | null;
    node.showModal();
    return () => {
      node.close();
      origin?.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      id={side ? 'sheet' : undefined}
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      onClick={(e) => {
        if (e.target === ref.current && !busy) {
          const b = ref.current!.getBoundingClientRect();
          if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
            close();
        }
      }}
    >
      <div className="panel-head">
        <h2>{title}</h2>
        <div className="step">
          {extra}
          <button
            className="icon-btn"
            aria-label={side ? tr("关闭详情") : tr("关闭")}
            disabled={busy}
            onClick={close}
          >
            <X size={21} />
          </button>
        </div>
      </div>
      <div className={side ? 'detail-body' : 'dialog-content'}>{children}</div>
      {actions && <div className="actions">{actions}</div>}
    </dialog>
  );
}

export function KeyPanel({
  masked,
  save,
  close,
}: {
  masked: string;
  save: (scope: string) => void;
  close: () => void;
}) {
  const [input, set] = useState(''),
    [shown, show] = useState(false),
    [pending, wait] = useState(false),
    [hint, say] = useState('');
  const lock = useRef(false);
  async function connect(test: boolean) {
    const key = input.trim() || sessionStorage.getItem(keySlot);
    if (!key || lock.current) return;
    lock.current = true;
    wait(true);
    say('');
    try {
      const data = await post<Identity>('connect', {}, key);
      if (test) say(tr("验证通过。") + (input ? tr("点击保存后生效。") : ''));
      else {
        save(startSession(key, data));
        set('');
      }
    } catch (err) {
      say(errorOf(err));
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  return (
    <Modal
      title={masked ? tr("管理 Monid Key") : tr("连接 Monid Key")}
      close={close}
      busy={pending}
      actions={
        <>
          <button className="btn" disabled={pending || (!input && !masked)} onClick={() => connect(true)}>
            {tr("测试连通性")}
          </button>
          <button className="btn primary" disabled={pending || !input.trim()} form="connect">
            {pending && <Spinner />}
            {masked ? tr("保存更换") : tr("保存并接入")}
          </button>
        </>
      }
    >
      {masked && (
        <div className="line">
          <span>{tr("当前 Key · ••••")} {masked}</span>
          <button
            className="plain"
            disabled={pending}
            onClick={() => {
              endSession();
              save('');
            }}
          >
            <Trash2 size={15} />
            {tr("断开并清除")}
          </button>
        </div>
      )}
      <form
        id="connect"
        onSubmit={(e) => {
          e.preventDefault();
          void connect(false);
        }}
        className="field"
      >
        <b>Monid API Key</b>
        <div className="key-input">
          <input
            aria-label="Monid API Key"
            autoComplete="off"
            spellCheck={false}
            type={shown ? 'text' : 'password'}
            placeholder={masked ? tr("粘贴新的 Key") : tr("粘贴你的 Monid API Key")}
            value={input}
            onChange={(e) => {
              set(e.target.value);
              say('');
            }}
          />
          <button
            type="button"
            className="icon-btn"
            aria-label={shown ? tr("隐藏密钥") : tr("显示密钥")}
            onClick={() => show(!shown)}
          >
            {shown ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
      </form>
      <div className="keylinks">
        <a href="https://app.monid.ai" target="_blank" rel="noreferrer">
          {tr("注册 Monid")}
        </a>
        <a href="https://app.monid.ai/access/api-keys" target="_blank" rel="noreferrer">
          {tr("创建 API Key")}
        </a>
      </div>
      <p className="fine">
        <a href="https://freeapi.so" target="_blank" rel="noreferrer">
          {tr("免绑卡领取 Key")}
        </a>
        　
        <a href="https://monid.ai/tools/sft" target="_blank" rel="noreferrer">
          {tr("免费接口清单")}
        </a>
      </p>
      <p className="fine">
        {tr("仅在当前标签页会话保留 Key，刷新可用。请求经同源代理转至 Monid，代理不记录密钥。切换 Key 会切换本地记录。")}
      </p>
      {hint && (
        <p className="info-box" role="status">
          {hint}
        </p>
      )}
    </Modal>
  );
}

export function Usage({
  usage,
  entries,
  auto,
  toggle,
  close,
  tab,
  busy,
  resume,
  connected,
}: {
  usage: Budget;
  entries: Entry[];
  auto: boolean;
  toggle: (v: boolean) => void;
  close: () => void;
  tab: string;
  busy: boolean;
  resume: (e: Entry) => void;
  connected: boolean;
}) {
  const [catalog, show] = useState<Catalog | null>(null),
    [error, say] = useState('');
  useEffect(() => {
    fetch(appPath('/api/monid/catalog'), { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (!Array.isArray(d.catalog)) throw Error();
        show(d.catalog);
      })
      .catch(() => say(tr("暂时无法核价。")));
  }, []);
  const states = {
    pending: tr("进行中"),
    uncertain: tr("待核对"),
    failed: tr("未成功"),
    rejected: tr("已拦截"),
    quoted: tr("查价"),
    quoting: tr("查价中"),
    done: tr("已完成"),
  };
  return (
    <Modal title={tr("用量与账单")} close={close}>
      {(
        [
          [tr("本小时社交接口"), usage.hour, 50, usage.hourSynced],
          [tr("今日社交接口"), usage.day, 200, usage.daySynced],
          [tr("今日全部免费工具"), usage.overall, 300, usage.overallSynced],
        ] as const
      ).map(([label, n, limit, sync]) => (
        <div className="meter" key={label}>
          <div>
            <span>
              {label} · {sync ? tr("已校正") : tr("本机估算")}
            </span>
            <b>
              {connected ? n : '—'} / {limit}
            </b>
          </div>
          <progress value={n} max={limit} />
        </div>
      ))}
      <p className="fine">
        {tr("额度在 UTC 整点、午夜重置，每日重置为北京时间 08:00。Monid 只返回最紧的窗口，其余为本机估算。内容日期按设备本地时间显示。")}
      </p>
      <label className="auto-info">
        <div>
          <strong>{tr("页面打开时自动更新")}</strong>
          <span>{tr("每小时检查当前平台和关注词。全部平台会更新 TikTok、YouTube 和 Reddit，自动更新不会付费。")}</span>
        </div>
        <input
          type="checkbox"
          disabled={!connected}
          checked={auto}
          onChange={(e) => toggle(e.target.checked)}
        />
      </label>
      <details className="ledger">
        <summary>
          {tr("免费接口目录 ·")} {catalog ? catalog.filter((c) => c.free).length + tr(" 项零报价") : error || tr("核价中")}
        </summary>
        {catalog?.map((c) => (
          <p key={c.job}>
            {c.endpoint}
            <span>{c.free ? '$0.00' : tr("未核实")}</span>
          </p>
        ))}
      </details>
      <div className="line bill-head">
        <b>{tr("本次付费")}</b>
        <strong>
          {usd(entries.filter((e) => e.session === tab).reduce((s, e) => s + (e.cost ?? 0), 0))}
        </strong>
      </div>
      <p className="fine">{tr("仅合计已确认的费用。下方列出当前 Key 的历史明细。")}</p>
      {!entries.length && <div className="info-box">{tr("还没有调用记录")}</div>}
      {entries.map((e) => (
        <div className="bill" key={e.id}>
          <div className="line">
            <strong>
              {platforms[platformOf(e.job)]} · {labels[e.job]}
            </strong>
            <b>{usd(e.cost)}</b>
          </div>
          <p>
            {e.endpoint} · {e.target}
            {isCreatorSearch(e.job) && (e.band || e.maxFans != null) && <> · {fanLabel(e)}</>}
            {e.criteria && <> · {tr("粉丝 ≤")} {e.criteria.maxFollowers.toLocaleString('en-US')}
              {e.criteria.minMultiple !== null && <> · {tr("倍数 ≥")} {e.criteria.minMultiple}×</>}
            </>}
            {e.selection && <> · {tr("返回时达标 {0} 条，数据不足 {1} 条", e.selection.matched, e.selection.unknown)}</>}
          </p>
          <small>
            {stamp(e.at)}　{(e.duration / 1000).toFixed(1)} {tr("秒")}　{states[e.state]}{' '}
            {e.received != null ? ' · ' + tr('{0} 条', e.received) : ''}
          </small>
          {e.runId && <p>Run ID · {e.runId}</p>}
          {e.error && <p>{tr(e.error)} {e.retryAt && e.retryAt > Date.now() ? tr("请在 {0} 后重试此接口。", stamp(e.retryAt)) : ''}</p>}
          {['pending', 'uncertain'].includes(e.state) && (
            <button disabled={busy} className="plain" onClick={() => resume(e)}>
              <RefreshCw size={14} />
              {e.runId ? tr("查询原任务") : tr("用原请求编号核对")}
            </button>
          )}
        </div>
      ))}
    </Modal>
  );
}

export function Archive({
  scans,
  close,
  pick,
}: {
  scans: Scan[];
  close: () => void;
  pick: (date: string, id?: string) => void;
}) {
  const days = [...new Set([localDay(), ...scans.map((s) => localDay(s.at))])].sort().reverse();
  return (
    <Modal title={tr("本地扫描归档")} close={close}>
      <button className="option" onClick={() => pick('')}>
        {tr("最近有效结果")}
        <ChevronRight size={16} />
      </button>
      {days.map((d) => (
        <div className="archive-day" key={d}>
          <button className="option" onClick={() => pick(d)}>
            <strong>
              {d}
              {d === localDay() ? tr(" · 今天") : ''}
            </strong>
            {tr("全天汇总")}
          </button>
          {scans
            .filter((s) => localDay(s.at) === d)
            .map((s) => (
              <button key={s.id} className="option" onClick={() => pick(d, s.id)}>
                <span>
                  {stamp(s.at).slice(-5)}　{s.kind === 'free' ? '' : s.kind === 'filtered' ? 'TikTok / YouTube · ' : platforms[s.kind] + ' · '}
                  {s.keywords.join(' / ')}
                </span>
                <small>{tr('{0} 条', s.items.length)}</small>
              </button>
            ))}
        </div>
      ))}
    </Modal>
  );
}

export type SearchJob =
  'x.search' | 'x.tweet' | 'x.article' | 'douyin.search' | 'douyin.keyword.search' | 'douyin.video' | 'xhs.search' | 'xhs.note';
const searchLabels: Record<SearchJob, string> = {
  get 'x.search'() { return tr("X · 扩展关键词检索"); },
  get 'x.tweet'() { return tr("X · 单条帖子"); },
  get 'x.article'() { return tr("X · 长文"); },
  get 'douyin.search'() { return tr("抖音 · 低粉爆款榜"); },
  get 'douyin.keyword.search'() { return tr("抖音 · 视频关键词搜索"); },
  get 'douyin.video'() { return tr("抖音 · 单条视频"); },
  get 'xhs.search'() { return tr("小红书 · 笔记搜索"); },
  get 'xhs.note'() { return tr("小红书 · 单篇笔记"); },
};
export function SearchPanel({
  retryAt,
  init,
  topic,
  close,
  send,
  quote,
  limited,
  free,
}: {
  retryAt: (job: SearchJob) => number;
  init: SearchJob;
  topic: string;
  close: () => void;
  send: (specs: RequestSpec[], q: Quote) => void;
  quote: (job: PaidJob) => Promise<Quote>;
  limited: boolean;
  free: (word: string) => void;
}) {
  const [job, pick] = useState<SearchJob>(init),
    [value, set] = useState(init.endsWith('.search') ? topic : ''),
    [price, show] = useState<Quote | null>(null),
    [issue, say] = useState(''),
    [retry, again] = useState(0);
  const [take, limit] = useState(20);
  const multi = job.endsWith('.search');
  const pause = retryAt(job);
  useEffect(() => {
    let stale = false;
    show(null);
    say('');
    const timer = setTimeout(() => {
      quote(job)
        .then((q) => {
          if (!stale) show(q);
        })
        .catch((e) => {
          if (!stale) say(errorOf(e));
        });
    }, 150);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [quote, job, retry]);
  const words = [
    ...new Set(
      value
        .split(/\n/)
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ];
  const valid =
    words.length > 0 &&
    words.length <= (multi ? 3 : 1) &&
    words.every((t) => t.length <= (multi ? 200 : 500));
  return (
    <Modal
      title={tr("扩展搜索")}
      close={close}
      actions={
        <>
          <button className="btn" onClick={close}>
            {tr("取消")}
          </button>
          <button
            className="btn primary"
            disabled={!price || price.job !== job || !valid}
            onClick={() =>
              price &&
              send(
                words.map((target) => ({ job, target, take: job === 'x.search' ? take : undefined })),
                price,
              )
            }
          >
            {tr("核对费用")}
          </button>
        </>
      }
    >
      <label className="field">
        <b>{tr("平台与接口")}</b>
        <select
          aria-label={tr("平台与接口")}
          value={job}
          onChange={(e) => {
            const j = e.target.value as SearchJob;
            pick(j);
            show(null);
            if (!multi || !j.endsWith('.search')) set(j.endsWith('.search') ? topic : '');
          }}
        >
          {(Object.keys(searchLabels) as SearchJob[]).map((j) => (
            <option key={j} value={j}>
              {searchLabels[j]}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <b>{multi ? tr("关键词 · 每行一个，最多 3 个") : tr("公开原文链接")}</b>
        {multi ? (
          <textarea rows={3} placeholder={tr("输入关键词")} value={value} onChange={(e) => set(e.target.value)} />
        ) : (
          <input
            type="url"
            value={value}
            onChange={(e) => set(e.target.value)}
            placeholder={job.startsWith('x.') ? tr("粘贴含 /status/ 的帖子链接") : tr("请使用完整的原始链接")}
          />
        )}
      </label>
      {job === 'x.search' && (
        <>
          <label className="field">
            <b>{tr("每个关键词的本地展示上限")}</b>
            <select value={take} onChange={(e) => limit(+e.target.value)}>
              {[5, 10, 20].map((v) => (
                <option value={v} key={v}>
                  {tr('{0} 条', v)}
                </option>
              ))}
            </select>
          </label>
          <button className="plain alternative" disabled={!words.length} onClick={() => free(words[0])}>
            {limited ? tr("X 公开索引额度已用完，是否付费继续？") : tr("先查询首个关键词的 X 公开索引，限零报价")}
          </button>
        </>
      )}
      <p className="fine">
        {job === 'douyin.search'
          ? tr("查近 24 小时低粉榜，每个词只取第一页，最多 50 条。")
          : job === 'douyin.keyword.search'
            ? tr("搜全站相关视频，每词 1 页。不限粉丝数，此接口未提供粉丝数，倍数显示 N/A。")
          : job === 'xhs.search'
            ? tr("每个词只取第 1 页，最多 20 条。搜索只提供笔记摘要和互动数据，未提供浏览量。")
            : job === 'x.article'
              ? tr("需要承载长文的外层帖子链接。可能只返回预览摘要。")
              : multi
                ? tr("每个词只取 1 页，不自动翻页。")
                : tr("仅查询一条公开内容。")}
      </p>
      {pause > 0 && <p className="fine" role="status">{tr("请在 {0} 后重试此接口。", stamp(pause))}</p>}
      <div className="charge">
        {issue ? (
          <div>
            {issue}
            <button className="plain" onClick={() => again(retry + 1)}>
              {tr("重试")}
            </button>
          </div>
        ) : !price ? (
          <div>
            <Spinner />
            {tr("正在免费查询报价")}
          </div>
        ) : (
          <>
            <div>
              {price.provider} {price.endpoint}
            </div>
            <div>
              {tr("单价")}{' '}
              <b>
                {usd(price.micros)} / {price.per === 'page' ? tr("页") : tr("次")}
              </b>
            </div>
            {valid && (
              <div>
                {tr('最多 {0} 次', words.length)} <strong>{usd(totalMicros(price.micros, words.length))}</strong>
              </div>
            )}
          </>
        )}
      </div>
      <p className="fine">{tr("查价不收费。下一步去掉已缓存的请求，再确认执行。")}</p>
    </Modal>
  );
}
export function ContinuePanel({
  options, reason, close, offer,
}: {
  options: Alternative[];
  reason: string;
  close: () => void;
  offer: (option: Alternative) => void;
}) {
  const [selected, select] = useState(0);
  const label = ({ request, row }: Alternative) =>
    [platforms[platformOf(request.job)], labels[request.job], row?.title || request.target].join(' · ');
  return (
    <Modal
      title={tr("免费额度暂不可用，是否付费继续？")}
      close={close}
      actions={
        <>
          <button className="btn" onClick={close}>{tr("等待免费恢复")}</button>
          <button className="btn primary" onClick={() => offer(options[selected])}>
            {tr("查看付费报价")}
          </button>
        </>
      }
    >
      <p className="dim">{reason || tr("免费更新已暂停。")}</p>
      {options.length > 1 ? (
        <label className="field">
          <b>{tr("选择要继续的操作")}</b>
          <select value={selected} onChange={(e) => select(Number(e.target.value))}>
            {options.map((item, i) => <option key={i} value={i}>{label(item)}</option>)}
          </select>
        </label>
      ) : <p className="target"><strong>{label(options[0])}</strong></p>}
      <p className="fine">
        {tr("已保留现有结果。查价免费，确认后只执行所选的一次操作，其他任务不会自动付费。")}
      </p>
    </Modal>
  );
}
export function Confirm({
  requests,
  q,
  busy,
  close,
  accept,
}: {
  requests: RequestSpec[];
  q: Quote;
  busy: boolean;
  close: () => void;
  accept: () => void;
}) {
  const [now, tick] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <Modal
      title={tr("付费执行确认")}
      close={close}
      busy={busy}
      actions={
        <>
          <button className="btn" disabled={busy} onClick={close}>
            {tr("取消")}
          </button>
          <button disabled={busy || now >= q.expires} className="btn primary" onClick={accept}>
            {busy && <Spinner />}{tr("确认付费并执行")}
          </button>
        </>
      }
    >
      <strong>
        {platforms[platformOf(q.job)]} · {labels[q.job]}
      </strong>
      {requests.map((r) => (
        <p className="target" key={r.target + (r.band || "")}>
          {r.target}{r.newest && tr(' · 最新发布')}
          {isCreatorSearch(r.job) && <> · {tr("粉丝数")} {fanLabel(r)}</>}
          {r.criteria && <> · {tr("粉丝 ≤")} {r.criteria.maxFollowers.toLocaleString('en-US')}
            {r.criteria.minMultiple !== null && <> · {tr("倍数 ≥")} {r.criteria.minMultiple}×</>}
          </>}
        </p>
      ))}
      <div className="billing">
        <b>{tr("接口")}</b>
        <span>
          {q.provider} {q.endpoint}
        </span>
        <b>{tr("线路")}</b>
        <span>{q.route}</span>
        <b>{tr("单次范围")}</b>
        <span>
          {q.unit === 'creator' ? tr('最多 {0} 位作者', requests[0].take!) : q.per === 'page'
            ? tr("1 页") +
              (q.approx ? tr(q.provider === 'everyinfra' ? '，最多 {0} 条' : '，约 {0} 条', q.approx) : '')
            : tr("1 条")}
        </span>
        {q.job === 'x.search' && requests[0].take && (
          <>
            <b>{tr("本地展示")}</b>
            <span>{tr('每页最多 {0} 条', requests[0].take)}</span>
          </>
        )}
        <b>{q.unit === 'creator' ? tr("单价 × 作者上限") : q.unit === 'block20' ? tr("每 20 条一组") : tr("单价 × 次数")}</b>
        <span>
          {usd(q.micros)} × {q.unit === 'creator' ? requests[0].take : requests.length}
        </span>
        <b>{q.unit ? tr("预估最高花费") : tr("最高花费")}</b>
        <strong>{usd(totalMicros(estimate(q, requests[0]), requests.length))} USD</strong>
      </div>
      <p className="fine">
        {now >= q.expires
          ? tr("报价已过期，请重新查价。")
          : q.unit ? tr("按当前报价和请求上限预估，执行前复核，以账单实际扣费为准。")
          : tr("执行前将复核报价，价格变化立即停止。每条输入只调用一次，空结果也可能计费。")}
      </p>
    </Modal>
  );
}
export function AddTopic({
  tags,
  add,
  close,
}: {
  tags: string[];
  add: (t: string) => void;
  close: () => void;
}) {
  const [value, set] = useState('');
  return (
    <Modal
      title={tr("关注关键词")}
      close={close}
      actions={
        <button className="btn primary" form="addTopic" disabled={!value.trim()}>
          <Check size={16} />
          {tr("添加关注")}
        </button>
      }
    >
      <form
        id="addTopic"
        className="field"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) add(value.trim());
        }}
      >
        <input
          autoFocus
          maxLength={80}
          placeholder={tr("输入一个关键词")}
          value={value}
          onChange={(e) => set(e.target.value)}
        />
        <p className="fine">
          {tags.includes(value.trim())
            ? tr("已经关注。确认后切换到这个关键词。")
            : tr("添加后可筛选已有内容，下一次免费更新会包含这个关键词。")}
        </p>
      </form>
    </Modal>
  );
}
