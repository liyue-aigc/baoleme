'use client';
import { FilteredSearch } from './creators';
import { attachCreator, displayCreator } from '@/lib/creators';
import { ReadingLanguage, TranslationControls } from './translation';
import { tr, type Locale, activateLocale } from '@/lib/i18n';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, RefreshCw, Search, Square, X } from 'lucide-react';
import {
  Engine,
  RequestError,
  errorOf,
  keySlot,
  restoreSession,
  retryTime,
  session,
  snapshot,
  saveScan,
  saveItems,
  savedItems,
} from '@/lib/browser';
import { alternative, type Alternative, type Unfinished } from '@/lib/continuation';
import { budget, HOUR } from '@/lib/quota';
import { applyData, presets, scan, type Progress } from '@/lib/radar';
import {
  isPaid,
  isSocialPaid,
  labels,
  uid,
  localDay,
  platformOf,
  stamp,
  type Creator,
  type Entry,
  type OutlierItem as Item,
  type Scan,
  type Quote,
  type RequestSpec,
  type PaidJob,
} from '@/lib/model';
import { combine, examples, filterFeed, homeDefaults, type Order, type Page, type Site } from '@/lib/feed';
import { relax } from '@/lib/metrics';
import { LocalSearch, Sidebar, Toolbar, pageNames } from './controls';
import {
  Modal,
  Usage,
  KeyPanel,
  Archive,
  SearchPanel,
  Confirm,
  ContinuePanel,
  AddTopic,
  Spinner,
  type SearchJob,
} from './panels';
import { Details, Footer, Results, Incomplete, Empty, FilterSummary } from './results';

type Panel = 'key' | 'usage' | 'archive' | 'add' | 'missing' | 'rules' | 'search' | 'filtered' | null;
type Task = { requests: RequestSpec[]; row?: Item; creator?: Creator; previous?: Entry };
type Payment = Task & { price: Quote; billable: RequestSpec[] };
const updated = <T extends { id: string }>(list: T[], item: T) => [
  item,
  ...list.filter((x) => x.id !== item.id),
];
function read<T>(key: string, defaultValue: T): T {
  try {
    return JSON.parse(localStorage.getItem('blm.' + key) || 'null') ?? defaultValue;
  } catch {
    return defaultValue;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem('blm.' + key, JSON.stringify(value));
  } catch {}
}
const autoKey = (scope: string) => 'daily.' + scope;
const stampKey = (scope: string) => 'lastCheck.' + scope;
export default function Workbench() {
  const [language, setLanguage] = useState<Locale>('zh-CN');
  function changeLanguage(code: Locale) {
    setLanguage(activateLocale(code));
    write('locale', code);
    say('');
  }
  useLayoutEffect(() => {
    setLanguage(activateLocale(read('locale', 'zh-CN')));
  }, []);
  const [loaded, ready] = useState(false),
    [tab, setTab] = useState(''),
    [scope, assign] = useState(''),
    [masked, mask] = useState(''),
    [preview, setPreview] = useState<Item[]>([]);
  const [archive, chooseArchive] = useState(''),
    [day, setDay] = useState(''),
    [now, tick] = useState(0);
  const [entries, setEntries] = useState<Entry[]>([]),
    [scans, setScans] = useState<Scan[]>([]),
    [stars, save] = useState<Item[]>([]);
  const [site, chooseSite] = useState<Site>('all'),
    [page, choosePage] = useState<Page>('home'),
    [query, search] = useState('');
  const [filters, changeFilter] = useState(homeDefaults),
    [cards, view] = useState(false),
    [order, sort] = useState<Order>('ratio'),
    [dir, direction] = useState<1 | -1>(-1);
  const [tags, setTags] = useState(presets),
    [topic, follow] = useState(''),
    [auto, toggle] = useState(false);
  const [panel, open] = useState<Panel>(null),
    [row, inspect] = useState<Item | null>(null),
    [fromMissing, setFromMissing] = useState(false);
  const [choices, setChoices] = useState<Alternative[]>([]);
  const [pay, ask] = useState<Payment | null>(null),
    [init, mode] = useState<SearchJob>('x.search');
  const [busy, pending] = useState(false),
    [progress, show] = useState<Progress | null>(null),
    [stopping, stop] = useState(false);
  const [message, say] = useState(''),
    [detailMessage, tell] = useState('');
  const interrupt = useRef(false),
    lock = useRef(false),
    aliveScope = useRef(''),
    version = useRef(0);
  const today = now ? localDay(now) : '';
  const demo = loaded && !scope;
  const engine = useMemo(
    () =>
      new Engine(scope, tab, (e) => {
        if (e.scope === aliveScope.current) setEntries((old) => updated(old, e));
      }),
    [scope, tab],
  );
  const quote = useCallback((job: PaidJob) => engine.offer(job), [engine]);
  const usage = useMemo(() => budget(entries, now), [entries, now]);
  const restore = useCallback(async (next: string, initial?: { page: Page; site: Site; query: string; topic: string }) => {
    const current = ++version.current;
    aliveScope.current = next;
    ready(false);
    open(null);
    ask(null);
    setChoices([]);
    inspect(null);
    setScans([]);
    setEntries([]);
    save([]);
    setPreview([]);
    assign(next);
    toggle(!!next && read(autoKey(next), false));
    mask(next ? sessionStorage.getItem(keySlot)?.slice(-4) || '' : '');
    setDay('');
    chooseArchive('');
    if (next && initial)
      sessionStorage.setItem('blm.selection.' + next, initial.page === 'home' ? initial.site : initial.page);
    const lastSite = next && sessionStorage.getItem('blm.selection.' + next);
    choosePage(lastSite === 'reddit' ? 'reddit' : lastSite === 'stars' || lastSite === 'paid' ? lastSite : 'home');
    chooseSite(lastSite === 'youtube' || lastSite === 'tiktok' || lastSite === 'x' ||
      lastSite === 'douyin' || lastSite === 'xhs' ? lastSite : 'all');
    follow(initial?.topic || '');
    search(initial?.query || '');
    sort(lastSite === 'reddit' ? 'score' : lastSite === 'xhs' ? 'likes' : lastSite === 'stars' ? 'saved' : 'ratio');
    direction(-1);
    try {
      const [data, fav, example] = await Promise.all([
        next ? snapshot(next) : null,
        savedItems(next || 'preview'),
        next ? [] : examples(),
      ]);
      if (current !== version.current) return;
      setScans(data?.scans ?? []);
      setEntries(data?.entries ?? []);
      save(fav);
      setPreview(example);
    } catch (e) {
      say(errorOf(e));
    } finally {
      if (current === version.current) ready(true);
    }
  }, []);
  useEffect(() => {
    let active = true;
    tick(Date.now());
    const f = read('filters', homeDefaults);
    changeFilter({
      cap: Number.isInteger(f.cap) && f.cap > 0 && f.cap <= 1e9 ? f.cap : 10000,
      multiple: Number.isFinite(f.multiple) && f.multiple >= 0.01 && f.multiple <= 1e9 ? f.multiple : 10,
    });
    setTags(read('tags', presets));
    view(read('cards', false));
    try {
      setTab(session());
      restoreSession()
        .then((id) => {
          if (active) void restore(id);
        })
        .catch((e) => {
          if (active) {
            say(errorOf(e));
            void restore('');
          }
        });
    } catch {
      say(tr("本地存储不可用，请允许站点存储。"));
      ready(true);
    }
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [restore]);
  // Localize only untouched search defaults. Never rewrite the user's saved search terms.
  useEffect(() => {
    if (!loaded) return;
    const topics = read<string[]>('tags', scope ? presets.map(word => tr(word)) : presets);
    setTags(topics);
    follow(previous => topics.includes(previous) ? previous : '');
  }, [language, scope, loaded]);
  const { cap, multiple } = filters;
  function setFilter(v: Partial<typeof filters>) {
    if (archive && last?.criteria) say('');
    const next = { ...filters, ...v };
    changeFilter(next);
    write('filters', { ...read('filters', {}), ...next });
  }
  function setTopics(v: string[]) {
    setTags(v);
    write('tags', v);
  }
  function selectSite(p: Site, next = page) {
    // In-flight calls finish and are recorded. Never issue more calls for a tab the user left.
    if (progress && (p !== site || next !== page)) {
      interrupt.current = true;
      stop(true);
    }
    if (scope) sessionStorage.setItem('blm.selection.' + scope, next === 'home' ? p : next);
    chooseSite(p);
    say('');
    sort(
      next === 'stars'
        ? 'saved'
        : next === 'reddit' || p === 'reddit'
          ? 'score'
          : p === 'xhs'
            ? 'likes'
            : 'ratio',
    );
    direction(-1);
  }
  function nav(p: Page) {
    choosePage(p);
    selectSite('all', p);
    follow('');
    search('');
    setDay('');
    chooseArchive('');
    window.scrollTo(0, 0);
    if (p === 'paid') launch('x.search');
  }
  function launch(job: SearchJob) {
    if (!scope) {
      open('key');
      return;
    }
    if (lock.current) return;
    mode(job);
    open('search');
  }
  function see(d: string, id = '') {
    open(null);
    setDay(d);
    chooseArchive(id);
    say('');
    if (id) {
      const s = scans.find((s) => s.id === id);
      const first = s?.items[0]?.platform;
      const single = first && s?.items.every((r) => r.platform === first) ? first : 'all';
      const forPage = single === 'reddit' ? 'reddit' :
        s && ['douyin', 'xhs', 'x'].includes(s.kind) ? 'paid' : 'home';
      choosePage(forPage);
      selectSite(single === 'reddit' ? 'all' : single, forPage);
      follow('');
      search('');
    }
  }
  const chosen = useMemo(() => {
    const allowed = scans.filter(
      (s) =>
        s.items.length &&
        (!archive || s.id === archive) &&
        (page !== 'paid' || ['x', 'douyin', 'xhs'].includes(s.kind)) &&
        s.items.some((r) =>
          page === 'reddit'
            ? r.platform === 'reddit'
            : site === 'all'
              ? r.platform !== 'reddit'
              : r.platform === site,
        ),
    );
    const latest = day || localDay(allowed[0]?.at ?? now);
    const lastFree = allowed.find((s) => s.kind === 'free');
    const includePreviousFree =
      !day && !archive && site === 'all' && page === 'home' && lastFree ? localDay(lastFree.at) : '';
    return allowed.filter(
      (s) => localDay(s.at) === latest || (s.kind === 'free' && localDay(s.at) === includePreviousFree),
    );
  }, [scans, site, page, archive, day, today]);
  const rows = useMemo(
    () => (page === 'stars' ? stars : demo ? (page === 'paid' ? [] : preview) : combine(chosen)),
    [stars, chosen, page, demo, preview],
  );
  const [reviewExcluded, setReviewExcluded] = useState(false);
  const [onlySmall, setOnlySmall] = useState(false);
  const { pool, incomplete, list, excluded, counts, strict, notes, rd, withinCap, minimum } = useMemo(
    () => filterFeed(rows, { page, site, topic, query, cap, multiple, order, dir }),
    [rows, page, site, topic, query, cap, multiple, order, dir],
  );
  const hasExcluded = excluded.length > 0;
  // Never show an empty table for a successful scan just because every row failed the filters.
  const reviewing = hasExcluded && (reviewExcluded || list.length === 0);
  const showBreakdown = hasExcluded || (strict && counts.known > 0 && counts.known < pool.length);
  const small = onlySmall && withinCap.length > 0 && showBreakdown;
  const displayed = small ? withinCap : reviewing ? excluded : list;
  useLayoutEffect(() => {
    setReviewExcluded(false);
    setOnlySmall(false);
  }, [scope, site, page, day, archive, query, topic, cap, multiple, hasExcluded]);
  const last = chosen.find((s) => s.kind === 'free' && page === 'home' && site === 'all') || chosen[0];
  const at = last
    ? (last.updatedAt ?? (last.calls ? last.at : Math.max(0, ...last.items.map((r) => r.fetchedAt))))
    : 0;
  const historical = !!((day && day !== today) || (!day && at && localDay(at) !== today));
  const stale = !!at && now - at >= 24 * HOUR && !day && page !== 'stars';
  const source =
    page === 'stars'
      ? tr("保存在本机")
      : demo
        ? tr("离线原型示例 · 非真实抓取")
        : at
          ? (historical ? tr("历史 · ") : '') + tr('{0} 更新', stamp(at))
          : day || tr("尚未更新");
  const anchor = useRef<{ id: string; y: number } | null>(null);
  function rememberRow() {
    if (window.scrollY < 100) return;
    for (const node of document.querySelectorAll<HTMLElement>('[data-row]')) {
      const rect = node.getBoundingClientRect();
      if (rect.height && rect.bottom > 12) {
        anchor.current = { id: node.dataset.row!, y: rect.top };
        return;
      }
    }
  }
  useLayoutEffect(() => {
    if (!anchor.current) return;
    const entry = anchor.current;
    anchor.current = null;
    const row = Array.from(document.querySelectorAll<HTMLElement>('[data-row]')).find(
      (n) => n.dataset.row === entry.id && n.offsetHeight,
    );
    if (row) window.scrollBy(0, row.getBoundingClientRect().top - entry.y);
  }, [scans, progress === null]);
  function updateScan(s: Scan) {
    if (aliveScope.current === s.scope) setScans((old) => updated(old, s).sort((a, b) => b.at - a.at));
  }
  function mark(r: Item) {
    const next = stars.some((t) => uid(t) === uid(r))
      ? stars.filter((t) => uid(t) !== uid(r))
      : [r, ...stars];
    save(next);
    void saveItems(scope || 'preview', next).catch((e) => say(errorOf(e)));
  }
  function showRow(r: Item, missing = false) {
    setFromMissing(missing);
    inspect(r);
    open(null);
    tell('');
  }
  const a = {
    saved: (r: Item) => stars.some((t) => uid(t) === uid(r)),
    mark,
    open: (r: Item) => showRow(r),
    now,
  };
  function offerAlternatives(remaining: Unfinished[]) {
    const options = remaining.map(alternative).filter((o): o is Alternative => !!o);
    if (options.length) setChoices(options);
    else (remaining[0]?.row && row ? tell : say)(tr("缺少有效链接，无法查询对应的付费线路。请等待免费额度恢复。"));
  }
  const social = page === 'reddit' ? 'reddit' : page === 'home' &&
    (site === 'youtube' || site === 'tiktok' || site === 'all') ? site : undefined;
  async function startFree(index = false, one?: string, automatic = false, newest = false) {
    if (!scope) {
      open('key');
      return;
    }
    if (lock.current || (!index && !social)) return;
    const typed = automatic ? '' : query.trim();
    const term = one || typed || topic;
    const keywords = term ? [term] : tags;
    if (typed && topic && typed !== topic) follow('');
    if (!keywords.length) {
      if (!automatic) open('add');
      return;
    }
    if (!usage.remaining && (automatic || usage.siteLimited)) {
      say(usage.reason);
      return;
    }
    lock.current = true;
    pending(true);
    interrupt.current = false;
    stop(false);
    say('');
    if (!automatic) {
      setReviewExcluded(false);
      setOnlySmall(false);
      open(null);
      if (index) {
        choosePage('home');
        selectSite('x', 'home');
        if (one) {
          follow('');
          search('');
        }
      }
    } else if (document.hidden) {
      lock.current = false;
      pending(false);
      return;
    }
    if (!index) {
      write(stampKey(scope), Date.now());
      write('tags', tags);
    }
    rememberRow();
    show({ text: tr("正在检查本地缓存"), used: 0, max: usage.remaining, cached: 0, found: 0 });
    let saved: Scan | undefined;
    try {
      const r = await scan({
        engine,
        keywords,
        includeIndex: index,
        newest,
        platform: social,
        cap,
        min: multiple,
        stop: () => interrupt.current,
        progress: show,
        onSave: (s) => {
          saved = s;
          updateScan(s);
        },
      });
      rememberRow();
      if (saved) {
        updateScan(saved);
        if (!automatic && !interrupt.current) {
          chooseArchive('');
          setDay('');
          if (one) search(one);
        }
      }
      if (!automatic || !r.scan.complete) say(r.message);
      if (!automatic && !interrupt.current && r.skipped.length) offerAlternatives(r.skipped);
    } catch (err) {
      if (saved) updateScan(saved);
      say(errorOf(err));
    } finally {
      lock.current = false;
      pending(false);
      stop(false);
      show(null);
    }
  }
  const latestWork = useRef(() => {});
  latestWork.current = () => {
    if (
      !loaded ||
      !scope ||
      !auto ||
      !social ||
      !!query.trim() ||
      choices.length > 0 ||
      !!archive ||
      (!!day && day !== today) ||
      lock.current ||
      panel ||
      row ||
      pay ||
      document.hidden ||
      !tags.length ||
      !usage.remaining
    )
      return;
    const last = read(stampKey(scope), 0);
    if (Math.floor(last / HOUR) !== Math.floor(Date.now() / HOUR)) void startFree(false, undefined, true);
  };
  useEffect(() => {
    if (!auto || !scope || !loaded) return;
    const update = () => latestWork.current();
    const t = setInterval(update, 30000);
    document.addEventListener('visibilitychange', update);
    update();
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', update);
    };
  }, [auto, scope, loaded]);

  async function execute(task: Task, price?: Quote, billable: RequestSpec[] = []) {
    if (lock.current || !scope) return;
    lock.current = true;
    pending(true);
    const item = task.row;
    const hint = item ? tell : say;
    const notices: string[] = [];
    let n = 0,
      used = 0;
    try {
      const record: Scan = {
        id: crypto.randomUUID(),
        scope,
        day: localDay(),
        at: Date.now(),
        keywords: [],
        kind: 'free',
        items: [],
        calls: 0,
        reused: 0,
        complete: false,
      };
      for (const s of task.requests) {
        hint(tr('正在读取{0}…', labels[s.job]));
        const consent =
          price && billable.includes(s)
            ? { ...s, confirmed: true as const, quote: price }
            : undefined;
        const call = await engine.execute(s, consent, task.previous);
        const { result, cached } = call;
        if (cached) record.reused++;
        else {
          record.calls++;
          record.updatedAt = Date.now();
        }
        if (item) {
          const next = applyData(item, s, result);
          const store = (page === 'stars' ? scans : chosen).find((b) =>
            b.items.some((r) => uid(r) === uid(item)),
          );
          if (store) {
            const edit = { ...store, items: store.items.map((r) => (uid(r) === uid(item) ? next : r)) };
            await saveScan(edit);
            updateScan(edit);
          }
          if (stars.some((t) => uid(item) === uid(t))) {
            const updatedList = stars.map((t) => (uid(t) === uid(item) ? next : t));
            save(updatedList);
            await saveItems(scope, updatedList);
          }
          inspect(next);
          hint(
            (cached ? tr("已读取缓存。") : '') +
              (result.transcript?.length === 0 && !result.fullText
                ? tr("没有取得字幕。")
                : result.items?.length === 0
                  ? tr("未返回可用内容。")
                  : tr('{0}已更新。', labels[s.job])),
          );
        } else if (result.creators) {
          say(call.notice || tr("账号已缓存，重新搜索即可继续读取作品。"));
        } else if (result.items) {
          if (task.creator && !result.items.length) {
            say(call.notice || tr("未返回可用内容。"));
            continue;
          }
          if (task.creator) record.creator = displayCreator(task.creator);
          const p = platformOf(s.job);
          record.kind = isPaid(s.job) ? p : 'free';
          record.criteria = s.criteria;
          record.keywords.push(s.target);
          if (call.notice) {
            notices.push((task.requests.length > 1 ? '「' + s.target + '」' : '') + call.notice);
            if (!record.items.length) {
              say(notices.join(' '));
              continue;
            }
          }
          const map = new Map(record.items.map((r) => [uid(r), r]));
          result.items.forEach((r) => map.set(uid(r), { ...attachCreator(r, task.creator), keyword: s.target }));
          record.items = [...map.values()];
          record.complete = record.keywords.length === task.requests.length;
          const copy = { ...record, keywords: [...record.keywords] };
          await saveScan(copy);
          updateScan(copy);
          setReviewExcluded(false);
          setOnlySmall(false);
          const continuation = isSocialPaid(s.job);
          const newPage = p === 'reddit' ? 'reddit' : continuation || record.kind === 'free' ? 'home' : 'paid';
          choosePage(newPage);
          selectSite(p === 'reddit' ? 'all' : p, newPage);
          setDay(record.day);
          chooseArchive(continuation && !task.creator ? '' : record.id);
          if (!continuation || query.trim() !== s.target) search('');
          if (!continuation || topic !== s.target) follow('');
          n = record.items.length;
          used = record.calls;
          say(
            tr('返回 {0} 条内容，执行 {1} 次，复用 {2} 次。', n, used, record.reused) +
              (p === 'xhs' ? tr("浏览量未公开，按互动数据查看。") : '') + notices.join(' '),
          );
        } else say(tr("已核对原任务，结果已缓存。可回到对应内容查看。"));
      }
    } catch (e) {
      hint((used ? tr('已保留 {0} 条。', n) : '') + notices.join(' ') + errorOf(e));
      if (!price && !task.previous && e instanceof RequestError && e.switchable)
        offerAlternatives([{ request: task.requests[0], row: item, creator: task.creator }]);
    } finally {
      ask(null);
      lock.current = false;
      pending(false);
    }
  }
  async function request(task: Task, q?: Quote) {
    if (!scope) {
      open('key');
      return;
    }
    if (lock.current) return;
    if (!task.previous && !task.row) {
      task = { ...task, requests: task.requests.map(r =>
        r.criteria || r.job.startsWith('reddit.') || !r.job.endsWith('.search') ? r :
          { ...r, criteria: { maxFollowers: cap, minMultiple: r.job.startsWith('xhs.') ? null : multiple } }) };
    }
    const s = task.requests[0];
    if (!s) return;
    open(null);
    if (!isPaid(s.job) || task.previous?.runId) {
      return execute(task);
    }
    lock.current = true;
    pending(true);
    const hint = task.row ? tell : say;
    hint(tr("正在核实报价和缓存…"));
    let cached = false;
    try {
      const billable: RequestSpec[] = [];
      for (const t of task.requests) {
        if (!task.previous && await engine.cached(t)) continue;
        const retry = retryTime(entries, t.job);
        if (retry) throw new RequestError(tr("请在 {0} 后重试此接口。", stamp(retry)), 503);
        billable.push(t);
      }
      cached = billable.length === 0;
      if (!cached) {
        const price = q && q.job === s.job && q.expires > Date.now() + 4000 ? q : await engine.offer(s.job);
        ask({ ...task, price, billable });
      }
      hint('');
    } catch (e) {
      hint(errorOf(e));
    } finally {
      pending(false);
      lock.current = false;
    }
    if (cached) await execute(task);
  }
  const close = () => open(null);
  const resume = (e: Entry) =>
    void request({ requests: [{ job: e.job, target: e.target, take: e.take, newest: e.newest, minFans: e.minFans, maxFans: e.maxFans, band: e.band, criteria: e.criteria }], previous: e });
  function doSort(o: Order) {
    direction(order === o && dir === -1 ? 1 : -1);
    sort(o);
  }
  const isDomestic = site === 'douyin' || site === 'xhs';
  const canFind = (page === 'home' && site !== 'x' && site !== 'reddit') || (page === 'paid' && isDomestic);
  const extension = page === 'paid' || (isDomestic && page !== 'stars');
  const nextJob: SearchJob =
    site === 'douyin' ? 'douyin.search' : site === 'xhs' ? 'xhs.search' : 'x.search';
  const action = () => {
    if (canFind) open(scope ? 'filtered' : 'key');
    else if (extension) launch(nextJob);
    else void startFree(site === 'x');
  };
  const hint = page === 'stars' ? tr(" 条收藏") : rd ? tr(" 条社区热帖") : notes ? tr(" 篇笔记") : tr(" 条低粉爆款");
  const heading = page === 'home' ? (historical ? tr("历史爆款") : tr("今日爆款")) : pageNames[page];
  const retryTerm = query.trim() || topic || (last?.keywords.length === 1 ? last.keywords[0] : '');
  const recentIndex = retryTerm && !/\b(?:before|after):/i.test(retryTerm)
    ? retryTerm + ' after:' + new Date(now - 7 * 24 * HOUR).toISOString().slice(0, 10) : '';
  const relaxTo = hasExcluded && list.length === incomplete.length ? relax(pool, cap, multiple) : null;
  const delay = Math.max(0, Math.ceil((usage.until - now) / 1000));
  const mention = notes
    ? tr("笔记按点赞、收藏、评论查看。接口未提供浏览量，不计算爆款倍数。")
    : site === 'douyin'
      ? tr("抖音低粉榜只查近 24 小时。也可单独按关键词搜视频，两种搜索均需确认付费。")
      : site === 'x' && page !== 'paid'
        ? tr("公开索引仅在核实零报价后执行。覆盖有限，扩展搜索和长文需单独付费。")
        : '';
  const searchEmpty = (canFind || extension) && !!(query.trim() || topic);
  const emptyTitle =
    searchEmpty ? tr("当前本地列表没有匹配内容") :
    page === 'stars' && !stars.length
      ? tr("还没有收藏选题")
      : query || topic
        ? tr("没有找到相关内容")
        : archive || day
          ? tr("该归档没有对应内容")
          : extension
            ? notes ? tr("还没有小红书笔记") : site === 'douyin' ? tr("还没有抖音榜单") : tr("还没有扩展搜索结果")
            : tr("还没有抓取结果");
  function reset() {
    search('');
    follow('');
    setFilter(homeDefaults);
    chooseArchive('');
    setDay('');
    selectSite(site);
  }
  return (
    <ReadingLanguage key={scope + language} code={language} active={!!scope}>
      <Sidebar
        language={language}
        changeLanguage={changeLanguage}
        page={page}
        nav={nav}
        topic={topic}
        tags={tags}
        remove={(t) => {
          setTopics(tags.filter((k) => k !== t));
          if (topic === t) follow('');
        }}
        choose={follow}
        add={() => open('add')}
        usage={usage}
        showUsage={() => open('usage')}
        showKey={() => (busy ? say(tr("请在当前请求完成后更换 Key。")) : open('key'))}
        preview={demo}
        masked={masked}
        marks={stars.length}
      />
      <main>
        <div className="workspace">
          <header className="top">
            <div className="page-title">
              <h1>{heading}</h1>
              <div id="subhead">
                {!loaded ? (
                  tr("正在恢复本地记录")
                ) : page === 'stars' ? (
                  <span>
                    {source}
                    {demo ? tr(" · 示例收藏") : ''}
                  </span>
                ) : demo ? (
                  <button className="demo-cta" onClick={() => open('key')}>
                    {source}
                  </button>
                ) : (
                  <button className="archive-btn" onClick={() => open('archive')}>
                    {source}
                    {archive ? tr(" · 快照") : ''}
                    <ChevronDown size={13} />
                  </button>
                )}
                <i />
                <span>
                  {strict && (incomplete.length || hasExcluded)
                    ? tr('{0} 条达标 · {1} 条待核实', list.length - incomplete.length, incomplete.length)
                    : list.length + hint}
                </span>
              </div>
            </div>
            <LocalSearch value={query} onChange={search}
              onSubmit={canFind || extension ? () => { if (loaded && !busy && !usage.siteLimited) action(); } : undefined}>
              {progress ? (
                <button
                  className="btn primary"
                  disabled={stopping}
                  onClick={() => {
                    stop(true);
                    interrupt.current = true;
                  }}
                >
                  <Square size={15} />
                  {stopping ? tr("正在暂停") : tr("暂停更新")}
                </button>
              ) : (
                page !== 'stars' && (
                  <button
                    className="btn primary"
                    disabled={!loaded || busy || usage.siteLimited}
                    onClick={action}
                  >
                    {busy ? <Spinner /> : canFind || extension || delay ? <Search size={16} /> : <RefreshCw size={16} />}
                    {canFind ? notes ? tr("搜索笔记") : tr("搜索爆款")
                      : extension ? tr("新搜索")
                      : delay && !usage.siteLimited
                        ? tr("是否付费继续？")
                        : site === 'x'
                          ? tr("查公开索引")
                          : tr("免费更新")}
                  </button>
                )
              )}
            </LocalSearch>
          </header>
          <Toolbar
            page={page}
            site={site}
            choose={(p) => {
              // A snapshot for a different platform must not hide this tab's history.
              if (p !== site && archive) {
                chooseArchive('');
                setDay('');
              }
              selectSite(p);
            }}
            cap={cap}
            multiple={multiple}
            change={setFilter}
            order={order}
            sort={doSort}
            dir={dir}
            view={(v) => {
              view(v);
              write('cards', v);
            }}
            cards={cards}
            rd={rd}
            notes={notes}
            strict={strict}
          />
          {(topic || mention || archive || (site === 'x' && page !== 'stars')) && (
            <div className="result-note">
              {topic && (
                <button className="tag" onClick={() => follow('')}>
                  # {demo && presets.includes(topic) ? tr(topic) : topic}
                  <X size={14} />
                </button>
              )}
              {archive && (
                <button className="tag" onClick={() => see('')}>
                  {tr("退出快照")}
                  <X size={13} />
                </button>
              )}
              {site === 'x' && page !== 'stars' && <span>{tr("X 的粉丝上限和最低倍数仅在返回后核对。")}</span>}
              {archive && last?.creator && <span>{tr("来自 {0} 的近期作品，未按关键词逐条筛选。", last.creator)}</span>}
              {archive && last?.criteria && !last.creator && <span>
                {tr("搜索时")} · {last.keywords.join(' / ')} · {tr("粉丝 ≤")} {last.criteria.maxFollowers.toLocaleString('en-US')}
                {last.criteria.minMultiple !== null && <> · {tr("倍数 ≥")} {last.criteria.minMultiple}×</>}
              </span>}
              {mention && <span>{mention}</span>}
              {site === 'douyin' && extension && (
                <button className="plain" disabled={busy} onClick={() => launch('douyin.keyword.search')}>
                  {tr("搜抖音视频 · 按次付费")}
                </button>
              )}
              {site === 'x' && page !== 'paid' && (
                <button className="plain" onClick={() => launch('x.article')}>
                  {tr("付费扩展")}
                </button>
              )}
            </div>
          )}
          {progress && (
            <div className="feedback" role="status">
              <Spinner />
              <span>
                {progress.text} · {progress.used}/{progress.max} · {tr('已收集 {0} 条', progress.found)}
              </span>
            </div>
          )}
          {stale && (
            <div className="feedback">
              {tr("最近一次有效结果已超过 24 小时。保留历史内容，更新后再查看最新数据。")}
            </div>
          )}
          {delay > 0 && (
            <div className="feedback">
              {usage.reason}{tr('，约 {0} 分 {1} 秒后恢复，已保留现有内容。', Math.floor(delay / 60), delay % 60)}
            </div>
          )}
          {message && (
            <div className="feedback" role="status">
              <span>{message}</span>
              <button className="icon-btn" aria-label={tr("关闭消息")} onClick={() => say('')}>
                <X size={15} />
              </button>
            </div>
          )}
          {loaded && showBreakdown && (
            <FilterSummary
              total={pool.length}
              count={excluded.length}
              counts={counts}
              cap={cap}
              within={withinCap.length}
              minimum={minimum}
              small={small}
              toggleSmall={() => setOnlySmall(!small)}
              reviewing={reviewing}
              toggle={() => setReviewExcluded(!reviewing)}
              relaxTo={relaxTo}
              loosen={(n) => setFilter({ multiple: n })}
            />
          )}
          {scope && page === 'home' && hasExcluded && list.length === incomplete.length &&
            ((site === 'x' && recentIndex) || (site === 'tiktok' && retryTerm)) && usage.remaining > 0 && (
              <div className="result-note">
                <button type="button" className="plain" disabled={busy}
                  onClick={() => site === 'x' ? startFree(true, recentIndex) : startFree(false, retryTerm, false, true)}>
                  {site === 'x' ? tr("搜 X 近 7 天") : tr("按最新发布搜 TikTok")}
                </button>
                <span>{tr("仅搜「{0}」并补查作者，使用免费额度。", retryTerm)}</span>
              </div>
            )}
          {!!displayed.length && <TranslationControls />}
          <section id="results" aria-label={small ? tr("粉丝上限内的内容") : reviewing ? tr("未达标内容") : tr("内容列表")}>
            {!loaded ? (
              <div className="empty">
                <Spinner /> {tr("正在读取本地内容")}
              </div>
            ) : displayed.length ? (
              <Results
                list={displayed}
                limits={reviewing || small ? filters : undefined}
                a={a}
                rd={rd}
                notes={notes}
                cards={cards}
                order={order}
                dir={dir}
                sort={doSort}
              />
            ) : (
              <Empty
                title={progress ? tr("正在更新榜单") : emptyTitle}
                info={
                  searchEmpty && canFind ? tr("回车按上方条件搜索。付费请求会先展示报价，确认后才执行。") :
                  searchEmpty ? tr("输入框只筛选本地结果。回车查看实时报价，确认付费后才会搜索平台。") :
                  page === 'stars'
                    ? tr("点击内容旁的收藏图标，就能在这里找到。")
                    : query || topic
                      ? tr("试试其他关键词或清除当前筛选。")
                      : archive || day
                        ? tr("切换日期或回到最近一次更新。")
                        : extension
                          ? tr("这里仅展示已保存的结果。先核对实时报价，确认后才会执行。")
                          : demo
                            ? tr("连接 Monid 后即可更新真实内容。")
                            : tr("关注关键词后更新，数据保存在本机。")
                }
                cta={
                  progress
                    ? undefined
                    : searchEmpty
                      ? canFind ? notes ? tr("搜索笔记") : tr("搜索爆款") : tr("查看报价")
                    : query || topic
                      ? tr("恢复默认筛选")
                      : page === 'stars'
                        ? tr("浏览今日爆款")
                        : archive || day
                          ? tr("返回最近结果")
                          : demo
                            ? tr("连接 Monid Key")
                            : canFind ? notes ? tr("搜索笔记") : tr("搜索爆款")
                            : extension
                              ? tr("查看报价")
                              : tags.length
                                ? delay && !usage.siteLimited ? tr("是否付费继续？") : tr("免费更新")
                                : tr("添加关键词")
                }
                act={
                  searchEmpty ? action :
                  query || topic
                    ? reset
                    : page === 'stars'
                      ? () => nav('home')
                      : archive || day
                        ? () => see('')
                        : action
                }
              />
            )}
          </section>
          {strict && (
            <Footer count={reviewing ? 0 : incomplete.length} missing={() => open('missing')} help={() => open('rules')} />
          )}
        </div>
      </main>
      {panel === 'key' && (
        <KeyPanel
          close={close}
          masked={masked}
          save={(next) => {
            say('');
            void restore(next, demo && next ? { page, site, query, topic } : undefined);
          }}
        />
      )}
      {panel === 'usage' && (
        <Usage
          usage={usage}
          entries={entries}
          connected={!!scope}
          auto={auto}
          toggle={(v) => {
            toggle(v);
            write(autoKey(scope), v);
          }}
          busy={busy}
          tab={tab}
          resume={resume}
          close={close}
        />
      )}
      {panel === 'archive' && <Archive scans={scans} close={close} pick={see} />}
      {panel === 'add' && (
        <AddTopic
          tags={tags}
          close={close}
          add={(t) => {
            if (!tags.includes(t)) setTopics([...tags, t]);
            follow(t);
            close();
          }}
        />
      )}
      {panel === 'missing' && (
        <Incomplete list={incomplete} choose={(r) => showRow(r, true)} close={close} />
      )}
      {panel === 'rules' && (
        <Modal title={tr("入选规则")} close={close}>
          <div className="rule">
            <strong>{tr("账号门槛与传播倍数分别判断")}</strong>
            <p>
              {tr("默认 1 至 10,000 粉，播放量或浏览量至少为粉丝数的 10 倍。粉丝为零或缺少关键数据时，倍数显示 N/A，内容保留在列表中，单列为待核实。")}
            </p>
          </div>
          <div className="rule">
            <strong>{tr("查看未达标内容")}</strong>
            <p>{tr("粉丝超过上限或爆款倍数不足时，可在列表上方查看原始数据和原因。全部未达标时直接显示。查看和调整筛选不消耗额度。")}</p>
          </div>
          <div className="rule">
            <strong>{tr("不同平台的统计口径有差异")}</strong>
            <p>
              {tr("Reddit 按社区得分和评论单列。小红书笔记只看已公开的互动数据。历史基线和互动率可在详情查看，均不替代浏览量。")}
            </p>
          </div>
          <div className="rule">
            <strong>{tr("按设备本地时间归档")}</strong>
            <p>
              {tr("榜单日期是采集日期。内容可能更早发布，请看作者旁的时间。免费更新只处理 TikTok、YouTube 和 Reddit。X 公开索引单独核价，抖音、小红书和 X 扩展搜索均先报价再确认。")}
            </p>
          </div>
        </Modal>
      )}
      {panel === 'filtered' && canFind && (
        <FilteredSearch site={site} engine={engine} cap={cap} multiple={multiple}
          remaining={usage.remaining} tags={tags} topic={query.trim() || topic} close={close}
          regular={(word) => {
            close();
            if (extension) {
              if (word) search(word);
              launch(nextJob);
            } else void startFree(false, word || undefined);
          }}
          finish={(record, message, skipped) => {
            close();
            if (record) {
              updateScan(record);
              setDay(record.day);
              chooseArchive(record.id);
              setOnlySmall(false);
              setReviewExcluded(false);
              search(record.keywords[0] || '');
              follow('');
            }
            say(message);
            if (skipped.length) offerAlternatives(skipped);
          }}
        />
      )}
      {panel === 'search' && (
        <SearchPanel
          retryAt={(job) => retryTime(entries, job, now)}
          init={init}
          topic={query.trim() || topic}
          quote={quote}
          close={close}
          send={(requests, q) => void request({ requests }, q)}
          limited={!usage.remaining && !usage.siteLimited}
          free={(word) => void startFree(true, word)}
        />
      )}
      {row && (
        <Details
          r={row}
          items={fromMissing ? incomplete : displayed}
          limits={strict ? filters : undefined}
          a={{ ...a, open: (r) => showRow(r, fromMissing) }}
          close={() => {
            inspect(null);
            if (fromMissing) open('missing');
          }}
          act={(s) => request({ requests: [s], row })}
          limited={!usage.remaining && !usage.siteLimited}
          busy={busy}
          message={detailMessage}
        />
      )}
      {choices.length > 0 && (
        <ContinuePanel
          options={choices}
          reason={usage.reason}
          close={() => setChoices([])}
          offer={({ request: spec, row: item, creator }) => {
            setChoices([]);
            if (item && !row) showRow(item);
            void request({ requests: [spec], row: item, creator });
          }}
        />
      )}
      {pay && (
        <Confirm
          requests={pay.billable}
          q={pay.price}
          close={() => ask(null)}
          busy={busy}
          accept={() => execute(pay, pay.price, pay.billable)}
        />
      )}
    </ReadingLanguage>
  );
}
