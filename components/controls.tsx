import { presets } from '@/lib/radar';
import { tr, type Locale, locales, languageNames } from '@/lib/i18n';
import { appPath } from '@/lib/path';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  Flame,
  Hash,
  KeyRound,
  LayoutGrid,
  List,
  Menu,
  MessageCircleMore,
  Plus,
  Search,
  X,
  Globe2,
} from 'lucide-react';
import { compact, columns, type Page, type Order, type Site } from '@/lib/feed';
import { fmt, platforms, type Platform } from '@/lib/model';
import type { Budget } from '@/lib/quota';

export function Logo({ p }: { p: Platform }) {
  if (p === 'x')
    return (
      <svg className="platform-logo x" viewBox="0 0 24 24" aria-label="X">
        <path
          fill="currentColor"
          d="M2.2 2.5h5.9l5.25 7.05 6.12-7.05h2.14L14.3 10.85l7.68 10.65h-6.07l-5.62-7.66-6.65 7.66H1.5l7.82-8.97L2.2 2.5Zm3.13 1.6 11.43 15.8h2.06L7.32 4.1Z"
        />
      </svg>
    );
  if (p === 'xhs')
    return (
      <span className="cn-logo rednote" aria-label={tr("小红书")}>
        小红书
      </span>
    );
  const icon = p === 'youtube' ? 'yt' : p === 'reddit' ? 'rd' : p === 'douyin' ? 'dy' : 'tt';
  return (
    <img
      src={appPath('/brand/') + icon + '.svg'}
      className={'platform-logo ' + icon + (p === 'douyin' ? ' douyin' : '')}
      alt={platforms[p]}
    />
  );
}
export const pageNames = { get home() { return tr("今日爆款"); }, get reddit() { return tr("Reddit 热帖"); }, get stars() { return tr("我的收藏"); }, get paid() { return tr("扩展搜索"); } };
const icons = { home: Flame, reddit: MessageCircleMore, stars: Bookmark, paid: Globe2 };
export function Sidebar({
  page,
  nav,
  topic,
  choose,
  tags,
  add,
  remove,
  usage,
  showUsage,
  showKey,
  masked,
  marks,
  preview,
  language,
  changeLanguage,
}: {
  language: Locale;
  changeLanguage: (v: Locale) => void;
  page: Page;
  nav: (v: Page) => void;
  topic: string;
  choose: (t: string) => void;
  tags: string[];
  add: () => void;
  remove: (t: string) => void;
  usage: Budget;
  showUsage: () => void;
  showKey: () => void;
  masked: string;
  marks: number;
  preview: boolean;
}) {
  const [mobile, set] = useState(false);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') set(false);
    };
    const mq = window.matchMedia('(max-width:860px)');
    const hide = () => set(false);
    document.body.classList.toggle('navopen', mobile);
    document.addEventListener('keydown', esc);
    mq.addEventListener('change', hide);
    return () => {
      document.body.classList.remove('navopen');
      document.removeEventListener('keydown', esc);
      mq.removeEventListener('change', hide);
    };
  }, [mobile]);
  const label = masked ? '•••• ' + masked : preview ? tr("示例模式") : tr("连接 Key");
  const brand = (
    <>
      <img src={appPath('/icon.svg')} alt="" />
      爆了么
    </>
  );
  return (
    <>
      <div className="mobile-top">
        <button aria-label={tr("打开菜单")} className="icon-btn" onClick={() => set(true)}>
          <Menu size={22} />
        </button>
        <span className="brand">{brand}</span>
        <button className="demo" onClick={showKey}>
          {label}
        </button>
      </div>
      {mobile && <div id="navveil" onClick={() => set(false)} />}
      <aside
        id="sidebar"
        aria-label={tr("侧边栏")}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('button:not(.keep-nav)')) set(false);
        }}
      >
        <button className="brand" onClick={() => nav('home')}>
          {brand}
        </button>
        <nav id="navigation" aria-label={tr("选题工作台")}>
          {(Object.keys(pageNames) as Page[]).map((n) => {
            const Icon = icons[n];
            return (
              <button
                key={n}
                className={'nav-item ' + (n === page ? 'active' : '')}
                aria-current={n === page ? 'page' : undefined}
                onClick={() => nav(n)}
              >
                <Icon className="ico" size={20} />
                {pageNames[n]}
                {n === 'stars' ? (
                  <span className="end count">{marks}</span>
                ) : n === 'paid' ? (
                  <span className="end paidlabel">{tr("付费")}</span>
                ) : null}
              </button>
            );
          })}
        </nav>
        <div className="divider" />
        <div className="topic-head">
          {tr("关注关键词")}
          <button className="icon-btn" onClick={add} aria-label={tr("添加关键词")}>
            <Plus size={17} />
          </button>
        </div>
        <div id="topics">
          {tags.map((t) => (
            <div key={t} className={'topic-item ' + (topic === t ? 'chosen' : '')}>
              <button aria-pressed={topic === t} title={t} onClick={() => choose(t === topic ? '' : t)}>
                <Hash className="ico" size={17} />
                <span>{preview && presets.includes(t) ? tr(t) : t}</span>
              </button>
              <button aria-label={tr('取消关注 {0}', preview && presets.includes(t) ? tr(t) : t)} className="icon-btn keep-nav" onClick={() => remove(t)}>
                <X size={15} />
              </button>
            </div>
          ))}
          {!tags.length && (
            <button className="muted add-topic" onClick={add}>
              {tr("添加关键词")}
            </button>
          )}
        </div>
        <div className="spacer" />
        <div id="lower">
          <label className="language-switch">
            <Globe2 size={17} aria-hidden="true" />
            <select value={language} aria-label={tr("界面语言")} onChange={(e) => changeLanguage(e.target.value as Locale)}>
              {locales.map(code => <option key={code} value={code}>{languageNames[code]}</option>)}
            </select>
            <ChevronDown size={14} aria-hidden="true" />
          </label>
          <button className="quota" onClick={showUsage}>
            <span>
              {tr("免费用量")} <ChevronRight size={14} />
            </span>
            <b>
              {masked ? usage.day : '—'} <span>/ 200</span>
            </b>
            <i>
              <em style={{ width: (masked ? usage.day / 2 : 0) + '%' }} />
            </i>
            {masked && !usage.daySynced && <small>{tr("本机估算")}</small>}
          </button>
          <button className="key" onClick={showKey}>
            <KeyRound className="ico" size={18} />
            Monid Key<span className="demo">{label}</span>
          </button>
        </div>
      </aside>
    </>
  );
}
export function LocalSearch({
  onSubmit,
  value,
  onChange,
  children,
}: {
  onSubmit?: () => void;
  value: string;
  onChange: (v: string) => void;
  children: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        event.key === '/' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !document.querySelector('dialog[open]') &&
        !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName || '')
      ) {
        event.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  return (
    <div className="tools">
      <label className="query">
        <Search size={17} />
        <input
          ref={input}
          aria-label={tr("在当前列表中搜索标题或作者")}
          id="search"
          autoComplete="off"
          placeholder={onSubmit ? tr("输入关键词，回车查价") : tr("搜索标题或作者")}
          maxLength={100}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onChange('');
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229 && onSubmit) {
              e.preventDefault();
              onSubmit();
            }
          }}
        />
        {value ? (
          <button className="icon-btn" aria-label={tr("清空搜索")} onClick={() => onChange('')}>
            <X size={15} />
          </button>
        ) : (
          <kbd>/</kbd>
        )}
      </label>
      {children}
    </div>
  );
}
type FilterName = 'cap' | 'multiple' | 'sort';
export function Toolbar({
  page,
  site,
  choose,
  cap,
  multiple,
  change,
  order,
  sort,
  dir,
  cards,
  view,
  strict,
  rd,
  notes,
}: {
  page: Page;
  site: Site;
  choose: (v: Site) => void;
  cap: number;
  multiple: number;
  change: (v: { cap?: number; multiple?: number }) => void;
  order: Order;
  sort: (o: Order) => void;
  dir: number;
  cards: boolean;
  view: (v: boolean) => void;
  strict: boolean;
  rd: boolean;
  notes: boolean;
}) {
  const [pop, open] = useState<{ name: FilterName; left: number; top: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const [custom, set] = useState('');
  const name = pop?.name;
  const show = (btn: HTMLElement, n: FilterName) => {
    if (n === name) {
      open(null);
      return;
    }
    const box = btn.getBoundingClientRect();
    open({
      name: n,
      left: Math.max(10, Math.min(window.innerWidth - 242, box.right - 232)),
      top: Math.max(8, Math.min(window.innerHeight - 362, box.bottom + 6)),
    });
    set('');
  };
  useEffect(() => {
    if (!pop) return;
    const click = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) open(null);
    };
    const close = () => open(null);
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('pointerdown', click);
    window.addEventListener('keydown', esc);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close);
    return () => {
      window.removeEventListener('pointerdown', click);
      window.removeEventListener('keydown', esc);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close);
    };
  }, [pop]);
  const options: Order[] = rd
    ? ['score', 'comments', 'time']
    : notes
      ? ['likes', 'saves', 'comments', 'fans', 'time']
      : ['ratio', 'views', 'fans', 'likes', 'time'];
  if (page === 'stars') options.unshift('saved');
  const tabs: Site[] =
    page === 'paid' ? ['all', 'douyin', 'xhs', 'x'] : ['all', 'tiktok', 'youtube', 'x', 'douyin', 'xhs'];
  if (page === 'stars') tabs.push('reddit');
  const pick = (n: number) => {
    if (name === 'cap' || name === 'multiple') {
      change({ [name]: n });
      open(null);
    }
  };
  return (
    <section className="controls" aria-label={tr("榜单筛选")}>
      <div className="tabs">
        {page === 'reddit' ? (
          <span className="rd-info">
            <Logo p="reddit" />
            {tr("按社区得分与评论查看热帖")}
          </span>
        ) : (
          tabs.map((p) => (
            <button
              key={p}
              className={'tab ' + (site === p ? 'active' : '')}
              aria-label={p === 'all' ? tr("全部平台") : p === 'x' ? tr("X 图文") : platforms[p]}
              aria-pressed={site === p}
              onClick={() => choose(p)}
            >
              {p !== 'all' && <Logo p={p} />}
              {p === 'all' ? tr("全部平台") : p === 'x' ? tr("图文") : platforms[p]}
            </button>
          ))
        )}
      </div>
      <div className="filter-group" ref={root}>
        {(strict || (notes && page !== 'stars')) && (
            <button
              className={'btn filter ' + (cap !== 10000 ? 'used' : '')}
              onClick={(e) => show(e.currentTarget, 'cap')}
            >
              {tr("粉丝 ≤")} {cap % 10000 ? fmt(cap) : compact(cap)}
              <ChevronDown className="ico" size={15} />
            </button>
        )}
        {strict && (
            <button
              className={'btn filter ' + (multiple !== 10 ? 'used' : '')}
              onClick={(e) => show(e.currentTarget, 'multiple')}
            >
              {tr("倍数 ≥")} {multiple}×<ChevronDown className="ico" size={15} />
            </button>
        )}
        <button
          aria-label={tr("排序方式")}
          title={tr("排序方式")}
          onClick={(e) => show(e.currentTarget, 'sort')}
          className={'btn filter sort-filter ' + (!strict || cards ? 'always' : '')}
        >
          {columns[order]}
          <ChevronDown className="ico" size={15} />
        </button>
        <div className="view">
          {[false, true].map((v) => (
            <button
              aria-label={v ? tr("卡片视图") : tr("列表视图")}
              title={v ? tr("卡片视图") : tr("列表视图")}
              aria-pressed={cards === v}
              key={String(v)}
              onClick={() => view(v)}
            >
              {v ? <LayoutGrid size={17} /> : <List size={18} />}
            </button>
          ))}
        </div>
        {pop && (
          <div id="pop" style={{ left: pop.left, top: pop.top }}>
            <div className="pop-label">
              {name === 'cap'
                ? tr("粉丝上限")
                : name === 'multiple'
                  ? tr("最低爆款倍数")
                  : tr("排序方式 · 再点可切换顺序")}
            </div>
            {name === 'sort' ? (
              options.map((n) => (
                <button
                  className={'option ' + (order === n ? 'selected' : '')}
                  key={n}
                  onClick={() => {
                    sort(n);
                    open(null);
                  }}
                >
                  {columns[n]}
                  {order === n && (dir === 1 ? tr("升序") : tr("降序"))}
                </button>
              ))
            ) : (
              <>
                {(name === 'cap' ? [1000, 5000, 10000, 50000, 100000] : [1, 3, 5, 10, 20, 50, 100]).map(
                  (n) => {
                    const current = (name === 'cap' ? cap : multiple) === n;
                    return (
                      <button
                        key={n}
                        className={'option ' + (current ? 'selected' : '')}
                        onClick={() => pick(n)}
                      >
                        {name === 'cap' ? tr('{0} 粉以内', compact(n)) : tr('{0} 倍以上', n)}
                        {current && <Check size={17} />}
                      </button>
                    );
                  },
                )}
                <form
                  className="input-line"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (+custom > 0) pick(+custom);
                  }}
                >
                  <input
                    type="number"
                    aria-label={name === 'cap' ? tr("自定义粉丝上限") : tr("自定义最低倍数")}
                    required
                    value={custom}
                    onChange={(e) => set(e.target.value)}
                    placeholder={tr("自定义")}
                    min={name === 'cap' ? 1 : 0.01}
                    step={name === 'cap' ? 1 : 0.01}
                    max={1e9}
                  />
                  <button className="btn">{tr("确定")}</button>
                </form>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
