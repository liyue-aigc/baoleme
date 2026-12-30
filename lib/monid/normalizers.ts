import { isCreatorSearch } from '../creators';
import {
  type Creator, type CreatorPlatform,
  isPaid,
  isSocialPaid,
  socialOriginal,
  platformOf,
  type Job,
  type OutlierItem,
  type Payload,
  type RequestSpec,
  type Platform,
} from '../model';

type Dict = Record<string, unknown>;
export const object = (x: unknown): Dict =>
  x && typeof x === 'object' && !Array.isArray(x) ? (x as Dict) : {};
export const array = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const str = (x: unknown) => (typeof x === 'string' ? x.trim() : '');
const num = (x: unknown) =>
  typeof x === 'number' && Number.isFinite(x)
    ? x
    : typeof x === 'string' && /^-?\d+(\.\d+)?$/.test(x)
      ? Number(x)
      : null;
const idOf = (x: unknown) => str(x) || (typeof x === 'number' && Number.isSafeInteger(x) ? String(x) : '');
const date = (x: unknown) => {
  const ms = typeof x === 'number' ? x * 1000 : Date.parse(str(x));
  return Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? new Date(ms).toISOString() : null;
};
const domains: Record<Platform, string[]> = {
  x: ['twitter.com', 'x.com'],
  reddit: ['reddit.com', 'redd.it'],
  youtube: ['youtube.com', 'youtu.be'],
  tiktok: ['tiktok.com'],
  douyin: ['douyin.com'],
  xhs: ['xiaohongshu.com', 'xhslink.com'],
};
export function link(site: Platform, x: unknown): string {
  try {
    const url = new URL(str(x));
    if (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      domains[site].some((d) => url.hostname === d || url.hostname.endsWith('.' + d))
    )
      return url.href;
  } catch {}
  return '';
}

// Covers are loaded directly by the browser. Never proxy arbitrary URLs or attach credentials.
export const cdns = [
  'ytimg.com',
  'youtube.com',
  'redd.it',
  'redditmedia.com',
  'twimg.com',
  'tiktokcdn.com',
  'tiktokcdn-us.com',
  'tiktokcdn-eu.com',
  'tiktokcdn-in.com',
  'tiktokcdn-eu.net',
  'tiktokcdn-us.net',
  'tiktokcdn.net',
  'tiktok.com',
  'byteimg.com',
  'douyinpic.com',
  'douyincdn.com',
  'douyinstatic.com',
  'xhscdn.com',
  'xiaohongshu.com',
];
export function cover(raw: unknown) {
  try {
    const u = new URL(str(raw));
    if (
      u.protocol === 'https:' &&
      !u.port &&
      !u.username &&
      !u.password &&
      cdns.some((h) => u.hostname === h || u.hostname.endsWith('.' + h))
    )
      return u.href;
  } catch {}
  return undefined;
}
function socialCn(job: Job, raw: unknown, target: string): OutlierItem | null {
  const r = object(raw),
    id =
      idOf(r.id) ||
      link(platformOf(job), r.url).match(/\/(?:video|note|explore|discovery\/item)\/([a-zA-Z0-9_-]+)/)?.[1];
  if (!id) return null;
  const p = platformOf(job),
    dy = p === 'douyin';
  const url = link(p, r.url) || link(p, target);
  const video = dy
    ? r.media_type === 'video' || !!r.video_url || url.includes('/video/')
    : r.is_video === true;
  return {
    platform: p,
    id,
    kind: video ? 'video' : 'post',
    url,
    authorId: idOf(r.author_id),
    handle: str(r.author_red_id) || str(r.author_douyin_id),
    name: str(r.author_name),
    title: str(r.title),
    text: str(r.text),
    followers: num(r.author_follower_count),
    views: dy ? (num(r.play_count) ?? num(r.view_count)) : null,
    likes: num(r.like_count),
    shares: num(r.share_count),
    comments: num(r.comment_count),
    saves: num(r.collect_count),
    postedAt: date(r.posted_at),
    duration: num(r.duration_seconds) ?? num(r.duration_sec),
    thumbnail: cover(r.cover_image_url ?? r.image_url ?? r.cover_url),
    fetchedAt: Date.now(),
    detail: !job.endsWith('.search') && !job.endsWith('.creatorPosts'),
    preview: job === 'xhs.search' || job === 'xhs.creatorPosts',
  };
}

function one(job: Job, target: string, raw: unknown): OutlierItem | null {
  const r = object(raw),
    platform = platformOf(job);
  if (platform === 'douyin' || platform === 'xhs') return socialCn(job, raw, target);
  const article = job === 'x.article',
    reddit = platform === 'reddit',
    x = platform === 'x';
  const a = object(platform === 'youtube' ? r.channel : r.author);
  const postId = target.match(/\/status\/(\d+)/)?.[1] || '';
  const id = (article ? postId : '') || idOf(r.id) || (x ? postId : '');
  if (!id) return null;
  const handle = str(a.handle) || str(r.authorUsername) || str(r.authorHandle);
  const url =
    (article ? link('x', target) : '') ||
    link(platform, r.url) ||
    (x
      ? postId
        ? link('x', target)
        : 'https://x.com/' +
          (handle ? encodeURIComponent(handle) : 'i/web') +
          '/status/' +
          encodeURIComponent(id)
      : '');
  const text = article
    ? array(r.contentBlocks)
        .map((block) => str(object(block).text))
        .filter(Boolean)
        .join('\n\n') || str(r.previewText)
    : str(r.text);
  const likes = num(r.likes) ?? num(r.likeCount);
  const views = num(r.views) ?? num(r.viewCount);
  const shares = num(r.shares) ?? num(r.retweetCount) ?? num(r.retweets) ?? num(r.reposts);
  return {
    id,
    platform,
    kind: article ? 'article' : x || reddit ? 'post' : 'video',
    url,
    authorId: idOf(a.id) || idOf(r.authorId) || handle,
    handle,
    name: str(a.displayName) || str(a.name) || str(r.authorName) || handle,
    title: str(r.title),
    thumbnail: cover(r.thumbnailUrl),
    preview: article && !array(r.contentBlocks).some((v) => str(object(v).text)),
    text,
    board: str(r.subreddit) || undefined,
    followers: num(a.followers) ?? num(r.authorFollowers),
    views,
    likes,
    shares,
    comments: num(r.comments) ?? num(r.replyCount) ?? num(r.replies),
    postedAt: date(r.postedAt ?? r.createdUtc),
    fetchedAt: Date.now(),
    duration: num(r.durationSeconds),
    detail: job.endsWith('.post') || job.endsWith('.video') || job === 'x.tweet' || article,
  };
}

// The paid AnyAPI schema differs from SFT. Preserve unknown counts and only use
// public platform links. No guessing view counts from likes or subreddit size.
function paidSocial(req: RequestSpec, raw: unknown): Payload {
  const o = object(object(raw).data);
  const job = socialOriginal(req.job);
  const p = platformOf(job);
  if (job.endsWith('profile') || job === 'reddit.user') return {
    profile: { handle: str(o.handle) || str(o.username), name: str(o.displayName) || str(o.title),
      followers: num(p === 'youtube' ? o.subscribers : o.followers) },
  };
  if (job.endsWith('transcript')) {
    const segments = array(o.segments).map(v => {
      const c = object(v), start = num(c.startSeconds), duration = num(c.durationSeconds);
      return { text: str(c.text), startMs: start === null ? null : Math.round(start * 1000),
        durationMs: duration === null ? null : Math.round(duration * 1000) };
    });
    return normalize({ ...req, job }, { segments, text: str(o.transcript) });
  }
  if (job.endsWith('comments')) return normalize({ ...req, job }, {
    comments: array(o.comments).map(v => {
      const c = object(v);
      return { id: c.id, authorHandle: str(c.author) || str(c.authorName),
        text: str(c.text) || str(c.body), likes: num(c.likes) ?? num(c.score) };
    }),
  });
  const rows = job.endsWith('search') || job.endsWith('history') || job === 'reddit.board'
    ? array(p === 'reddit' ? o.posts : o.videos) : [o];
  const items = rows.flatMap(value => {
    const v = object(value);
    const id = idOf(v.id);
    if (!id) return [];
    const channel = str(v.authorUrl).match(/youtube\.com\/@([^/?#]+)/i)?.[1] || '';
    const handle = (str(v.authorHandle) || str(v.author) || channel).replace(/^@/, '');
    const permalink = str(v.permalink);
    let url = link(p, v.url);
    if (p === 'reddit') url = link(p, permalink.startsWith('/') ? 'https://www.reddit.com' + permalink : permalink)
      || (url.includes('/comments/') ? url : '') || 'https://www.reddit.com/comments/' + encodeURIComponent(id.replace(/^t3_/, ''));
    if (!url && p === 'youtube') url = 'https://www.youtube.com/watch?v=' + encodeURIComponent(id);
    if (!url && p === 'tiktok' && handle) url = 'https://www.tiktok.com/@' + encodeURIComponent(handle) + '/video/' + encodeURIComponent(id);
    const row = one(job, req.target, {
      id, url, title: v.title, subreddit: v.subreddit, thumbnailUrl: v.image,
      authorHandle: handle, authorId: idOf(v.authorId) || idOf(v.authorUserId),
      authorName: str(v.authorName) || str(v.channel) || handle,
      text: str(v.caption) || str(v.selftext) || str(v.body) || str(v.description),
      createdUtc: num(v.createdUtc) ?? v.createdUtc, authorFollowers: v.authorFollowers,
      views: v.views, likes: p === 'reddit' ? v.score : v.likes,
      comments: v.numComments ?? v.comments, shares: v.shareCount ?? v.shares,
      durationSeconds: v.durationSeconds ?? (num(v.durationMs) === null ? null : Number(v.durationMs) / 1000),
    });
    return row ? [{ ...row, saves: num(v.saves) }] : [];
  });
  return { items };
}

export function normalize(req: RequestSpec, output: unknown): Payload {
  if (isSocialPaid(req.job)) return paidSocial(req, output);
  if (req.job === 'douyin.keyword.search') {
    const videos = array(object(object(output).data).videos);
    return { items: videos.flatMap((v) => {
      const a = object(v);
      const id = idOf(a.id);
      const row = socialCn(req.job, {
        id, url: link('douyin', a.url) || (/^[0-9]+$/.test(id) ? 'https://www.douyin.com/video/' + id : ''),
        media_type: 'video', text: a.caption, author_id: a.authorUserId,
        author_name: a.authorNickname, author_douyin_id: a.authorUniqueId,
        like_count: a.likes, comment_count: a.comments, play_count: a.views,
        share_count: a.shares, collect_count: a.saves, posted_at: num(a.createdUtc),
        cover_url: a.image, duration_seconds: num(a.durationMs) === null ? null : Number(a.durationMs) / 1000,
      }, req.target);
      return row ? [row] : [];
    }) };
  }
  const { job, target } = req;
  const data = object(output),
    cn = job.startsWith('douyin.') || job.startsWith('xhs.'),
    infra = data.results ?? object(data.data).results ?? data.data ?? output,
    o = cn ? object(Array.isArray(infra) ? infra[0] : infra) : isPaid(job) ? object(data.data) : data;
  if (isCreatorSearch(job)) {
    const platform = platformOf(job) as CreatorPlatform;
    const rows = cn ? infra : data.creators ?? object(data.data).creators;
    const creators = array(rows).flatMap((value): Creator[] => {
      const c = object(value);
      const id = idOf(cn ? c.user_id : c.id);
      const handle = str(cn ? (platform === 'douyin' ? c.douyin_id : c.red_id) : c.username);
      const name = str(cn ? c.nickname : c.full_name);
      if (!id && !handle && !name) return [];
      const fans = num(cn ? c.follower_count : c.followers);
      return [{ platform, id, handle, name, url: link(platform, c.url),
        followers: fans != null && fans >= 0 ? fans : null }];
    });
    return { creators };
  }
  if (job.endsWith('.profile') || job === 'x.publicprofile' || job === 'reddit.user')
    return {
      profile: {
        handle: str(o.handle) || str(o.red_id),
        name: str(o.displayName) || str(o.nickname),
        followers: num(o.followers) ?? num(o.follower_count),
      },
    };
  if (job.endsWith('.transcript')) {
    const transcript = array(o.segments)
      .flatMap((s) => {
        const a = object(s),
          startMs = cn && num(a.start) != null ? Math.round(Number(a.start) * 1000) : num(a.startMs),
          durationMs =
            cn && num(a.end) != null && startMs != null
              ? Math.round(Number(a.end) * 1000) - startMs
              : num(a.durationMs),
          text = str(a.text);
        return startMs !== null && durationMs !== null && durationMs > 0 && startMs >= 0 && text
          ? [{ startMs, durationMs: Math.max(durationMs, 1), text }]
          : [];
      })
      .sort((a, b) => a.startMs - b.startMs);
    return {
      transcript,
      fullText:
        str(o.text) ||
        array(o.segments)
          .map((x) => str(object(x).text))
          .filter(Boolean)
          .join(' '),
    };
  }
  if (job.endsWith('.comments') || job === 'x.replies') {
    const comments = array(
      cn ? infra : job === 'x.replies' ? (o.replies ?? o.posts) : isPaid(job) ? o.items : o.comments,
    )
      .map((v, i) => {
        const c = object(v);
        return {
          id: idOf(c.id) || String(i),
          handle: str(object(c.author).handle) || str(c.authorHandle) || str(c.author_name),
          text: str(c.text),
          likes: num(c.likes) ?? num(c.likeCount) ?? num(c.like_count),
        };
      })
      .filter((c) => c.text)
      .sort((a, b) => (b.likes ?? -Infinity) - (a.likes ?? -Infinity))
      .slice(0, 5);
    return { comments };
  }
  let rows: unknown[] = [o];
  if (cn) rows = Array.isArray(infra) ? infra : [o];
  else if (job === 'x.index') rows = array(o.posts);
  else if (job === 'x.search') rows = array(o.items);
  else if (job === 'x.history') rows = array(o.tweets);
  else if (job === 'reddit.search' || job === 'reddit.board') rows = array(o.posts);
  else if (job.endsWith('.history') || job.endsWith('.search')) rows = array(o.videos);
  const items = rows.map((r) => one(job, target, r)).filter((t): t is OutlierItem => !!t);
  return { items };
}
