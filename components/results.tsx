import { PostText, TranslationControls } from './translation';
import { tr, locale } from '@/lib/i18n';
import { appPath } from '@/lib/path';
import { useEffect, useState, type CSSProperties } from 'react';
import {
  ArrowDown,
  ArrowUpRight,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileSearch,
  Info,
  ListFilter,
  ArrowLeft,
  ArrowRight,
  Search,
} from 'lucide-react';
import {
  columns, title, author, compact, relative, times, exclusion,
  type Order, type Thresholds, type filterFeed,
} from '@/lib/feed';
import { metric, missing } from '@/lib/metrics';
import {
  fmt,
  isPaid,
  labels,
  platforms,
  stamp,
  uid,
  type OutlierItem as Item,
  type RequestSpec,
} from '@/lib/model';
import { breakdown, makePrompt } from '@/lib/hooks/analyzer';
import { requirements } from '@/lib/radar';
import { Logo } from './controls';
import { Modal } from './panels';
type Actions = {
  saved: (r: Item) => boolean;
  mark: (r: Item) => void;
  open: (r: Item) => void;
  now: number;
};
const seconds = (v: number) =>
  [Math.floor(v / 60), Math.floor(v % 60)].map((t) => String(t).padStart(2, '0')).join(':');
const code = (v: number) =>
  seconds(v / 1000) +
  (v % 1000
    ? '.' +
      String(Math.round(v % 1000))
        .padStart(3, '0')
        .replace(/0+$/, '')
    : '');
function Thumbnail({ r }: { r: Item }) {
  const [failed, fail] = useState(false);
  const pic = r.example?.picture;
  if (pic == null && (!r.thumbnail || failed)) return null;
  const length =
    r.example?.length ||
    (r.duration ? seconds(r.duration) : r.kind === 'article' ? tr("长文") : r.kind === 'post' ? tr("图文") : '');
  return (
    <span aria-hidden="true" className="pic">
      {pic != null ? (
        <i
          className="preview-sprite"
          style={
            {
              backgroundImage: 'url(' + appPath('/preview/covers.png') + ')',
              '--fx': (pic % 3) * 50 + '%',
              '--fy': (Math.floor(pic / 3) * 100) / 3 + '%',
            } as CSSProperties
          }
        />
      ) : (
        <img
          alt=""
          referrerPolicy="no-referrer"
          loading="lazy"
          src={r.thumbnail}
          onError={() => fail(true)}
        />
      )}
      {length && <small>{length}</small>}
    </span>
  );
}
function Meta({ r, now }: { r: Item; now: number }) {
  return (
    <span className="meta">
      <Logo p={r.platform} />
      <span title={author(r)}>{author(r)}</span>
      <i />
      <span title={r.postedAt || ''}>{relative(r, now)}</span>
    </span>
  );
}
function Mark({ item: r, action: a, large = false }: { item: Item; action: Actions; large?: boolean }) {
  const marked = a.saved(r),
    name = marked ? tr("取消收藏") : tr("收藏");
  return (
    <button
      type="button"
      aria-label={name + ' ' + title(r)}
      title={name}
      aria-pressed={marked}
      className={(large ? 'btn' : 'icon-btn') + ' mark ' + (marked ? 'marked' : '')}
      onClick={(e) => {
        e.stopPropagation();
        a.mark(r);
      }}
    >
      <Bookmark className="ico" size={large ? 17 : 20} />
      {large && (marked ? tr("已收藏") : tr("收藏选题"))}
    </button>
  );
}
export function FilterSummary({
  total, count, counts, reviewing, toggle, relaxTo, loosen, within, minimum, cap, small, toggleSmall,
}: {
  total: number;
  count: number;
  counts: ReturnType<typeof filterFeed>['counts'];
  within: number;
  minimum: number | null;
  cap: number;
  small: boolean;
  toggleSmall: () => void;
  reviewing: boolean;
  toggle: () => void;
  relaxTo: number | null;
  loosen: (value: number) => void;
}) {
  const all = total === count;
  const breakdown = [
    counts.fans && tr('仅粉丝超限 {0}', counts.fans),
    counts.ratio && tr('仅倍数不足 {0}', counts.ratio),
    counts.both && tr('两项均不符 {0}', counts.both),
  ].filter(Boolean).join(' · ');
  return (
    <div className="filter-summary" data-review={reviewing}>
      <div className="filter-report">
        <ListFilter size={16} aria-hidden="true" />
        <strong role="status">
          {small ? tr('只看粉丝上限内的 {0} 条，不限制倍数', within)
            : all ? tr('全部 {0} 条未达标，已列出原始结果', total)
            : reviewing ? tr('正在查看 {0} 条未达标内容', count)
            : tr('共 {0} 条，{1} 条未达标', total, count)}
        </strong>
        <span>{tr('粉丝数已知 {0}/{1}', counts.known, total)}</span>
        {breakdown && <span className="filter-breakdown">{breakdown}</span>}
        <span className="filter-insight">
          <b>{tr('已知粉丝数不超过 {0} 的内容有 {1} 条。', fmt(cap), within)}</b>
          {minimum != null && tr('最低 {0} 粉。', fmt(minimum))}
          {within === 0 && tr("调整倍数只会重筛这批内容，不会更换作者。")}
        </span>
      </div>
      <div className="filter-actions">
        {within > 0 && (within < total || !all) && (
          <button type="button" aria-controls="results" className="filter-toggle" onClick={toggleSmall}>
            {small ? tr("退出低粉视图") : tr("只看粉丝上限内")}
          </button>
        )}
        {small || !count ? null : !all ? (
          <button type="button" aria-controls="results" className="filter-toggle" onClick={toggle}>
            {reviewing ? (
              <><ArrowLeft size={14} />{tr("返回筛选结果")}</>
            ) : (
              <>{tr("查看未达标 · 不耗额度")}<ArrowRight size={14} /></>
            )}
          </button>
        ) : relaxTo != null ? (
          <button type="button" className="filter-toggle" onClick={() => loosen(relaxTo)}>
            {tr('放宽到 {0} 倍', relaxTo)}
          </button>
        ) : null}
      </div>
    </div>
  );
}
function FilterReason({ r, limits }: { r: Item; limits?: Thresholds }) {
  if (!limits) return null;
  const reason = exclusion(r, limits);
  if (!reason) return null;
  return (
    <span className="filter-reason">
      {reason !== 'ratio' && <span>{tr('粉丝 {0} 超过上限 {1}', fmt(r.followers), fmt(limits.cap))}</span>}
      {reason !== 'fans' && <span>{tr('爆款倍数低于 {0}×', limits.multiple)}</span>}
    </span>
  );
}
function Entry({ r, a, limits }: { r: Item; a: Actions; limits?: Thresholds }) {
  const snippet =
    !r.thumbnail && r.example?.picture == null && r.title && r.text && r.text !== r.title
      ? r.text.split(/\n|(?<=[。！？])|(?<=[.!?])\s/)[0]
      : '';
  return (
    <button
      className="entry"
      onClick={(e) => {
        e.stopPropagation();
        a.open(r);
      }}
    >
      <Thumbnail r={r} />
      <span className="copy">
        <strong><PostText text={title(r)} /></strong>
        {snippet && <span className="snippet"><PostText text={snippet} /></span>}
        <Meta r={r} now={a.now} />
        <FilterReason r={r} limits={limits} />
      </span>
    </button>
  );
}
function cell(r: Item, c: Order, now: number, limits?: Thresholds) {
  if (c === 'ratio')
    return (
      <span title={ratioHint(r)} className={missing(r).length ? 'ratio na' : 'ratio'}>
        {times(r, limits?.multiple)}
      </span>
    );
  if (c === 'time') return relative(r, now);
  const n = c === 'fans' ? r.followers : c === 'score' ? r.likes : c === 'saved' ? null : r[c];
  return <span title={fmt(n)}>{c === 'score' ? fmt(n) : compact(n)}</span>;
}
function ratioHint(r: Item) {
  return missing(r).length ? missing(r).join('、') : fmt(r.views) + ' ÷ ' + fmt(r.followers);
}
function Stats({ r, limits }: { r: Item; limits?: Thresholds }) {
  if (r.platform === 'reddit')
    return (
      <div className="stats">
        <b>{compact(r.likes)} {tr("分")}</b>
        <span>{compact(r.comments)} {tr("评论")}</span>
      </div>
    );
  if (r.platform === 'xhs')
    return (
      <div className="stats">
        <span>{tr("粉丝")} {compact(r.followers)}</span>
        <span>{tr("赞")} {compact(r.likes)}</span>
        <span>{tr("收藏")} {compact(r.saves)}</span>
        <span>{tr("评论")} {compact(r.comments)}</span>
      </div>
    );
  return (
    <div className="stats">
      <span>{tr("粉丝")} {compact(r.followers)}</span>
      <span>
        {r.kind === 'video' ? tr("播放") : tr("浏览")} {compact(r.views)}
      </span>
      <span className={missing(r).length ? 'ratio na' : 'ratio'}>{times(r, limits?.multiple)}</span>
    </div>
  );
}
export function Results({
  list,
  limits,
  a,
  rd,
  notes,
  cards,
  order,
  dir,
  sort,
}: {
  list: Item[];
  limits?: Thresholds;
  a: Actions;
  rd: boolean;
  notes: boolean;
  cards: boolean;
  order: Order;
  dir: number;
  sort: (o: Order) => void;
}) {
  const cols: Order[] = rd
    ? ['score', 'comments', 'time']
    : notes
      ? ['fans', 'likes', 'saves', 'comments']
      : ['fans', 'views', 'likes', 'ratio'];
  const mixed = !rd && list.some((r) => r.platform === 'reddit' || (r.platform === 'xhs' && !notes));
  return (
    <div className={mixed ? 'mixed' : ''} data-excluded={!!limits}>
      {!cards && !mixed && (
        <div className="table-wrap">
          <table className={rd ? 'community' : ''}>
            <thead>
              <tr>
                <th className="c-title">{tr("内容")}</th>
                {cols.map((c) => (
                  <th
                    className={'c-' + c}
                    aria-sort={c === order ? (dir === -1 ? 'descending' : 'ascending') : undefined}
                    key={c}
                  >
                    <button
                      className={'sortbutton ' + (order === c ? 'selected' : '')}
                      onClick={() => sort(c)}
                    >
                      {columns[c]}
                      {c === order && <ArrowDown size={14} className={dir === 1 ? 'reverse' : ''} />}
                    </button>
                  </th>
                ))}
                <th className="c-mark">
                  <span className="sr">{tr("收藏")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr
                  key={uid(r)}
                  data-row={uid(r)}
                  onClick={(e) => {
                    e.currentTarget.querySelector('button')?.focus({ preventScroll: true });
                    a.open(r);
                  }}
                >
                  <td className="c-title">
                    <Entry r={r} a={a} limits={limits} />
                  </td>
                  {cols.map((c) => (
                    <td key={c} className={'c-' + c}>
                      {cell(r, c, a.now, limits)}
                    </td>
                  ))}
                  <td className="c-mark">
                    <Mark item={r} action={a} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className={cards ? 'cards' : 'mobile-rows'}>
        {list.map((r) => (
          <article
            key={uid(r)}
            data-row={uid(r)}
            className={!r.thumbnail && r.example?.picture == null ? 'text-card' : ''}
            onClick={(e) => {
              e.currentTarget.querySelector('button')?.focus({ preventScroll: true });
              a.open(r);
            }}
          >
            <Entry r={r} a={a} limits={limits} />
            <Stats r={r} limits={limits} />
            <Mark item={r} action={a} />
          </article>
        ))}
      </div>
    </div>
  );
}

export function Empty({
  title,
  info,
  cta,
  act,
}: {
  title: string;
  info: string;
  cta?: string;
  act: () => void;
}) {
  return (
    <div className="empty">
      <Search size={30} className="ico" />
      <h2>{title}</h2>
      <p>{info}</p>
      <div>
        {cta && (
          <button className="btn" onClick={act}>
            {cta}
          </button>
        )}
      </div>
    </div>
  );
}

export function Incomplete({
  list,
  choose,
  close,
}: {
  list: Item[];
  choose: (r: Item) => void;
  close: () => void;
}) {
  return (
    <Modal title={tr("数据不全")} close={close}>
      <p className="dim">{tr("这些内容已在列表显示。点开可查看原文，或补全缺失的数据。")}</p>
      {list.map((r) => (
        <button key={uid(r)} className="missing-row" onClick={() => choose(r)}>
          <b><PostText text={title(r)} /></b>
          <span>
            {platforms[r.platform]} · {missing(r).join('、')}
          </span>
        </button>
      ))}
    </Modal>
  );
}
export function Footer({ count, missing, help }: { count: number; missing: () => void; help: () => void }) {
  return (
    <footer id="foot">
      <button onClick={help}>
        <Info size={16} />
        {tr("入选规则")}
      </button>
      {count > 0 && (
        <button onClick={missing}>
          <FileSearch size={15} />
          {tr('{0} 条待核实，已在列表显示', count)}
        </button>
      )}
    </footer>
  );
}

export function Details({
  r,
  items,
  limits,
  a,
  close,
  act,
  limited,
  busy,
  message,
}: {
  r: Item;
  items: Item[];
  limits?: Thresholds;
  a: Actions;
  close: () => void;
  act: (s: RequestSpec) => void;
  limited: boolean;
  busy: boolean;
  message: string;
}) {
  const [copied, tell] = useState(''),
    [manual, set] = useState('');
  const pos = items.findIndex((x) => uid(x) === uid(r));
  const step = (to: number) => {
    if (items[to] && !busy) a.open(items[to]);
  };
  useEffect(() => {
    tell('');
    set('');
    document.querySelector('.detail-body')?.scrollTo(0, 0);
  }, [r.id, r.platform]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelectorAll('dialog[open]').length > 1) return;
      if (e.key === 'ArrowLeft') step(pos - 1);
      if (e.key === 'ArrowRight') step(pos + 1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      tell(tr("已复制到剪贴板"));
      setTimeout(() => tell(''), 2300);
    } catch {
      set(text);
    }
  }
  const d = breakdown(r),
    video = r.kind === 'video',
    p = r.platform,
    reddit = p === 'reddit',
    xhs = p === 'xhs',
    historical = metric(r, 'median'),
    m = metric(r, 'followers');
  const num: (string | number | null | undefined)[][] = reddit
    ? [
        [tr("帖子得分"), r.likes],
        [tr("评论"), r.comments],
      ]
    : xhs
      ? [
          [tr("粉丝数"), r.followers],
          [tr("点赞"), r.likes],
          [tr("收藏数"), r.saves],
          [tr("评论"), r.comments],
        ]
      : [
          [tr("粉丝数"), r.followers],
          [video ? tr("播放量") : tr("浏览量"), r.views],
          [tr("点赞"), r.likes],
          [tr("评论"), r.comments],
        ];
  const cueText = d.cues
    .map((c) => code(c.startMs) + ' – ' + code(c.startMs + c.durationMs) + ' ' + c.text)
    .join('\n');
  const raw = cueText || [d.opening, d.bridge].filter(Boolean).join('\n');
  const excerpt = video
    ? d.cues.length
      ? d.crossing
        ? tr("开头字幕 · 原始时间段")
        : tr("前 3 秒与衔接")
      : tr("开头字幕")
    : r.preview
      ? tr("预览摘要")
      : r.kind === 'article'
        ? tr("长文首段")
        : xhs
          ? tr("笔记首句")
          : tr("帖子首句");
  const needsQuote = (s: RequestSpec) =>
    isPaid(s.job) || limited;
  const btn = (s: RequestSpec, label = labels[s.job] as string) => (
    <button
      key={s.job}
      className={'btn mini ' + (needsQuote(s) ? 'paid-action' : '')}
      disabled={busy}
      onClick={() => act(s)}
    >
      {label} · {isPaid(s.job) ? tr("查价后确认") : limited ? tr("是否付费继续？") : '$0.00'}
    </button>
  );
  const comment: RequestSpec | undefined =
    p === 'douyin'
      ? undefined
      : p === 'xhs'
        ? { job: 'xhs.comments', target: r.url }
        : reddit
          ? { job: 'reddit.comments', target: r.url || r.id }
          : p === 'x'
            ? { job: 'x.replies', target: r.url || r.id }
            : { job: p === 'tiktok' ? 'tiktok.comments' : 'youtube.comments', target: r.id };
  return (
    <Modal
      side
      title={tr("内容详情")}
      close={close}
      extra={
        pos >= 0 && (
          <>
            <small>
              {pos + 1} / {items.length}
            </small>
            <button
              className="icon-btn"
              aria-label={tr("上一条")}
              disabled={busy || pos === 0}
              onClick={() => step(pos - 1)}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              className="icon-btn"
              aria-label={tr("下一条")}
              disabled={busy || pos === items.length - 1}
              onClick={() => step(pos + 1)}
            >
              <ChevronRight size={18} />
            </button>
          </>
        )
      }
      actions={
        <>
          <button className="btn" onClick={() => copy(title(r))}>
            <Copy size={16} />
            {tr("复制标题")}
          </button>
          <Mark item={r} action={a} large />
        </>
      }
    >
      <TranslationControls />
      <div className="detail-title">
        <Thumbnail key={uid(r)} r={r} />
        <div>
          <h2><PostText text={title(r)} /></h2>
          <Meta r={r} now={a.now} />
        </div>
      </div>
      <FilterReason r={r} limits={limits} />
      {r.example ? (
        <p className="hint">{tr("离线原型示例 · 非真实抓取")}</p>
      ) : (
        r.url && (
          <a href={r.url} target="_blank" rel="noreferrer" className="plain source-link" title={r.url}>
            {video ? tr("打开原视频") : tr("打开原文")} <ArrowUpRight size={15} />
          </a>
        )
      )}
      <div className="section">
        <div className="line">
          <h3>{excerpt}</h3>
          {raw && (
            <button className="plain" onClick={() => copy(raw)}>
              <Copy size={15} />
              {tr("复制原文")}
            </button>
          )}
        </div>
        {raw ? (
          <div className="quote">
            {d.crossing ? (
              d.cues.map((c, i) => (
                <div key={i} className="cue">
                  <small>
                    {code(c.startMs)} – {code(c.startMs + c.durationMs)}
                  </small>
                  <p><PostText text={c.text} /></p>
                </div>
              ))
            ) : (
              <>
                {!!d.cues.length && <small>00:00 – 00:03</small>}
                <strong><PostText text={d.opening || tr("开头没有字幕")} /></strong>
                {d.bridge && (
                  <div className="next">
                    <span>{video && d.cues.length ? '00:03 – 00:10' : tr("下文")}</span>
                    <p><PostText text={d.bridge} /></p>
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
          <p className="dim">
            {video ? tr("暂无可用的开头字幕，可直接查看原视频。") : tr("没有可用的正文，可打开原文查看。")}
          </p>
        )}
        {d.crossing && <p className="hint">{tr("字幕跨越切点，保留原句与起止时间。")}</p>}
        {video && raw && !d.cues.length && !r.example && (
          <p className="hint">{tr("没有可靠时间戳，仅摘录开头。")}</p>
        )}
        {video && p !== 'x' && !reddit && !r.example && r.transcript === undefined && (
          <div className="task-row">
            {btn(
              {
                job:
                  p === 'douyin'
                    ? 'douyin.transcript'
                    : xhs
                      ? 'xhs.transcript'
                      : p === 'youtube'
                        ? 'youtube.transcript'
                        : 'tiktok.transcript',
                target: p === 'douyin' || xhs ? r.url : r.id,
              },
              tr("获取字幕"),
            )}
          </div>
        )}
        {!video && !r.preview && r.text.length > 460 && (
          <details className="more-text">
            <summary>{tr("展开已抓取正文")}</summary>
            <PostText text={r.text} />
          </details>
        )}
      </div>
      <div className="section metrics">
        <div className="line">
          <h3>{reddit ? tr("社区讨论") : tr("传播表现")}</h3>
          {!reddit && !xhs && <b className={missing(r).length ? 'ratio na' : 'ratio'}>{times(r, limits?.multiple)}</b>}
        </div>
        <div className="metrics-list">
          {num.map(([k, n]) => (
            <div key={k}>
              <span>{k}</span>
              <strong>{fmt(n as number | null)}</strong>
            </div>
          ))}
        </div>
        <p className="hint">
          {reddit
            ? tr("按社区得分和评论查看，不计算粉丝倍数。")
            : xhs
              ? tr("笔记接口没有浏览量，点赞和收藏单独统计。")
              : missing(r).length
                ? missing(r).join('、')
                : ratioHint(r) + ' ≈ ' + times(r, limits?.multiple)}
          {m.rate != null && tr(" · 互动率 ") + (m.rate * 100).toFixed(2) + '%'}
        </p>
        {r.baseline && (
          <p className="hint">
            {reddit ? tr("同板块平均分") : tr("近期作品播放中位数")} {fmt(r.baseline.value)} · {r.baseline.size}{' '}
            {tr("条样本")}
            {!reddit && historical.ratio != null ? tr(" · 历史倍数 ") + historical.ratio.toFixed(1) + '×' : ''}
          </p>
        )}
        {r.postedAt && (
          <p className="hint">{tr('发布于 {0}', new Date(r.postedAt).toLocaleString(locale(), { hour12: false }))}</p>
        )}
        {!r.example && (
          <div className="task-row">
            {requirements(r)
              .filter((t) => t.job !== 'reddit.board' || !r.baseline)
              .map((t) => btn(t))}
            {reddit && !r.detail && btn({ job: 'reddit.post', target: r.url || r.id })}
            {p === 'x' && !r.detail && r.url && btn({ job: 'x.tweet', target: r.url })}
            {p === 'x' && !limited &&
              r.handle &&
              r.followers === null &&
              btn({ job: 'x.profile', target: r.handle }, tr("扩展查作者"))}
            {p === 'x' && r.url && r.kind !== 'article' && btn({ job: 'x.article', target: r.url })}
          </div>
        )}
      </div>
      {!r.example && (
        <div className="section">
          <h3>{tr("高赞评论选题池")}</h3>
          {r.remarks === undefined ? (
            <div className="task-row">
              {comment && comment.target ? (
                btn(comment, tr("读取评论"))
              ) : (
                <span className="hint">{tr("该接口按结果分段计费，暂未开放。")}</span>
              )}
            </div>
          ) : r.remarks.length ? (
            r.remarks.map((c, i) => (
              <div className="remark" key={c.id + i}>
                <small>
                  {c.handle || tr("公开评论")} · {fmt(c.likes)} {tr("赞")}
                </small>
                <p><PostText text={c.text} /></p>
              </div>
            ))
          ) : (
            <p className="hint">{tr("未返回可展示的评论。")}</p>
          )}
          {p === 'x' && !limited && r.url && (
            <div className="task-row">{btn({ job: 'x.comments', target: r.url }, tr("扩展回复"))}</div>
          )}
        </div>
      )}
      <div className="section">
        <button className="btn" onClick={() => copy(makePrompt(r, 'followers'))}>
          <Copy size={16} />
          {tr("复制深度拆解提示词")}
        </button>
      </div>
      {manual && (
        <textarea
          aria-label={tr("复制文本")}
          readOnly
          autoFocus
          onFocus={(e) => e.target.select()}
          value={manual}
        />
      )}
      {(copied || message) && (
        <div className="detail-feedback" role="status">
          {copied || message}
        </div>
      )}
    </Modal>
  );
}
