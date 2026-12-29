import { tr, locale } from './i18n';
import { appPath } from './path';
import { localDay, uid, type OutlierItem as Item, type Platform, type Scan } from './model';
import { missing, ratio } from './metrics';

export type Page = 'home' | 'reddit' | 'stars' | 'paid';
export type Site = Platform | 'all';
export type Order =
  'fans' | 'views' | 'likes' | 'ratio' | 'score' | 'comments' | 'time' | 'saved' | 'saves';
export type Selection = {
  page: Page;
  site: Site;
  query: string;
  topic: string;
  cap: number;
  multiple: number;
  order: Order;
  dir: 1 | -1;
};
export const homeDefaults = { cap: 10000, multiple: 10 };
export const columns = {
  get fans() { return tr("粉丝数"); },
  get views() { return tr("播放 / 浏览"); },
  get likes() { return tr("点赞"); },
  get ratio() { return tr("爆款倍数"); },
  get score() { return tr("帖子得分"); },
  get comments() { return tr("评论"); },
  get time() { return tr("发布时间"); },
  get saved() { return tr("收藏顺序"); },
  get saves() { return tr("收藏数"); },
};
export const title = (r: Item) =>
  r.title || r.text.split(/\n|(?<=[。！？])|(?<=[.!?])\s/)[0] || r.text || tr("查看原始内容");
export const author = (r: Item) =>
  r.board ? 'r/' + r.board : r.handle ? '@' + r.handle.replace(/^@/, '') : r.name || tr("作者未公开");
export function compact(n?: number | null) {
  if (n == null) return 'N/A';
  if (locale() === 'zh-CN') return Math.abs(n) >= 10000
    ? (n / 10000).toFixed(1).replace(/\.0$/, '') + ' 万' : n.toLocaleString('en-US');
  return new Intl.NumberFormat(locale(), {
    notation: Math.abs(n) >= 10000 ? 'compact' : 'standard', maximumFractionDigits: 1,
  }).format(n);
}
export const times = (r: Item) => (ratio(r) === null ? 'N/A' : ratio(r)!.toFixed(1) + '×');
export function relative(r: Item, now: number) {
  const mins = r.example?.age ?? (r.postedAt ? Math.floor((now - Date.parse(r.postedAt)) / 60000) : null);
  if (mins === null || !Number.isFinite(mins)) return tr("时间未知");
  if (mins < 0 || mins > 6 * 1440)
    return r.postedAt ? localDay(Date.parse(r.postedAt)) : Math.floor(mins / 1440) + tr(" 天前");
  if (mins < 1) return tr("刚刚");
  if (mins < 60) return mins + tr(" 分钟前");
  if (mins < 1440) return Math.floor(mins / 60) + tr(" 小时前");
  return Math.floor(mins / 1440) + tr(" 天前");
}
export function combine(scans: Scan[]) {
  const map = new Map<string, Item>();
  for (const s of [...scans].sort((a, b) => b.at - a.at)) {
    for (const row of s.items) {
      const k = uid(row),
        prev = map.get(k);
      if (!prev) {
        map.set(k, row);
        continue;
      }
      const recent = prev.fetchedAt - row.fetchedAt < 86400000;
      const full = row.kind === 'article' && !row.preview && prev.kind !== 'article';
      map.set(k, {
        ...prev,
        ...(full ? { kind: row.kind, title: row.title, text: row.text, preview: false } : {}),
        thumbnail: prev.thumbnail || row.thumbnail,
        views: prev.views ?? (recent ? row.views : null),
        likes: prev.likes ?? (recent ? row.likes : null),
        comments: prev.comments ?? (recent ? row.comments : null),
        followers: prev.followers ?? (recent ? row.followers : null),
        baseline: prev.baseline ?? (recent ? row.baseline : undefined),
        transcript: prev.transcript ?? row.transcript,
        fullText: prev.fullText ?? row.fullText,
        remarks: prev.remarks ?? row.remarks,
        keywords: [
          ...new Set(
            [
              ...(row.keywords || []),
              ...(prev.keywords || []),
              row.keyword || '',
              prev.keyword || '',
            ].filter(Boolean),
          ),
        ],
      });
    }
  }
  return [...map.values()];
}
export function filterFeed(rows: Item[], s: Selection) {
  const rd = s.page === 'reddit' || s.site === 'reddit';
  const notes = s.site === 'xhs';
  const strict = s.page !== 'stars' && !rd && !notes;
  const match = (r: Item, q: string) =>
    [r.title, r.text, author(r), r.name, r.keyword, ...(r.keywords || [])]
      .join(' ')
      .toLowerCase()
      .includes(q.trim().toLowerCase());
  const pool = rows.filter(
    (r) =>
      (s.page === 'reddit'
        ? r.platform === 'reddit'
        : (s.page === 'stars' || r.platform !== 'reddit') && (s.site === 'all' || s.site === r.platform)) &&
      match(r, s.query) &&
      match(r, s.topic),
  );
  // Apply known limits, but keep rows whose eligibility cannot be calculated.
  const list = pool.filter((r) => {
    if (!strict) return true;
    if (r.followers != null && r.followers > s.cap) return false;
    const multiple = ratio(r);
    return multiple === null || multiple >= s.multiple;
  });
  const value = (r: Item) => {
    switch (s.order) {
      case 'time':
        return r.example ? -r.example.age : r.postedAt ? Date.parse(r.postedAt) : null;
      case 'ratio':
        return ratio(r);
      case 'fans':
        return r.followers;
      case 'score':
      case 'likes':
        return r.likes;
      case 'views':
        return r.views;
      case 'comments':
        return r.comments;
      case 'saves':
        return r.saves ?? null;
      case 'saved':
        return null;
    }
  };
  if (s.order === 'saved') {
    if (s.dir === 1) list.reverse();
  } else
    list.sort((a, b) => {
      const x = value(a),
        y = value(b);
      return x === null ? (y === null ? 0 : 1) : y === null ? -1 : s.dir * (x - y);
    });
  const incomplete = strict ? list.filter((r) => missing(r).length > 0) : [];
  return { pool, incomplete, list, strict, rd, notes };
}
// These are the supplied prototype records. They never share storage, timestamps or requests with live data.
type Example = {
  id: number;
  p: 'rd' | 'x' | 'yt' | 'tt';
  type: string;
  title: string;
  user: string;
  age: number;
  fans?: number;
  views?: number;
  score?: number;
  likes?: number;
  comments?: number;
  length?: string;
  opening?: string;
  next?: string;
  tags: string[];
  pic?: number;
};
export async function examples(): Promise<Item[]> {
  const res = await fetch(appPath('/preview/items.json'));
  if (!res.ok) throw new Error(tr("无法读取离线原型。"));
  return ((await res.json()) as Example[]).map((v) => ({
    platform: ({ tt: 'tiktok', yt: 'youtube', rd: 'reddit', x: 'x' } as const)[v.p],
    id: 'preview-' + v.id,
    kind: v.type === '视频' ? 'video' : v.type === '长文' ? 'article' : 'post',
    url: '',
    title: v.title,
    text: v.opening || '',
    name: v.user,
    handle: v.user.replace(/^@/, ''),
    authorId: '',
    board: v.p === 'rd' ? v.user.replace(/^r\//, '') : undefined,
    keywords: v.tags,
    postedAt: null,
    views: v.views ?? null,
    likes: v.likes ?? v.score ?? null,
    followers: v.fans ?? null,
    comments: v.comments ?? null,
    shares: null,
    fetchedAt: 0,
    example: { picture: v.pic, age: v.age, length: v.length, opening: v.opening, next: v.next },
  }));
}
