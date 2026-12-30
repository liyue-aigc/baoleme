import { tr, locale } from './i18n';
export type Platform = 'reddit' | 'tiktok' | 'youtube' | 'x' | 'douyin' | 'xhs';
export type VideoSite = 'youtube' | 'tiktok';
export type Mode = 'followers' | 'median';
export const platforms = {
  reddit: 'Reddit',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  x: 'X',
  get douyin() { return tr("抖音"); },
  get xhs() { return tr("小红书"); },
} as const;
export const labels = {
  get 'youtube.paid.search'() { return labels['youtube.search']; },
  get 'youtube.paid.profile'() { return labels['youtube.profile']; },
  get 'youtube.paid.history'() { return labels['youtube.history']; },
  get 'youtube.paid.video'() { return labels['youtube.video']; },
  get 'youtube.paid.transcript'() { return labels['youtube.transcript']; },
  get 'youtube.paid.comments'() { return labels['youtube.comments']; },
  get 'tiktok.paid.search'() { return labels['tiktok.search']; },
  get 'tiktok.paid.profile'() { return labels['tiktok.profile']; },
  get 'tiktok.paid.history'() { return labels['tiktok.history']; },
  get 'tiktok.paid.video'() { return labels['tiktok.video']; },
  get 'tiktok.paid.transcript'() { return labels['tiktok.transcript']; },
  get 'tiktok.paid.comments'() { return labels['tiktok.comments']; },
  get 'reddit.paid.search'() { return labels['reddit.search']; },
  get 'reddit.paid.post'() { return labels['reddit.post']; },
  get 'reddit.paid.board'() { return labels['reddit.board']; },
  get 'reddit.paid.user'() { return labels['reddit.user']; },
  get 'reddit.paid.comments'() { return labels['reddit.comments']; },

  get 'reddit.search'() { return tr("帖子搜索"); },
  get 'reddit.board'() { return tr("板块帖子"); },
  get 'reddit.post'() { return tr("帖子详情"); },
  get 'reddit.user'() { return tr("用户资料"); },
  get 'reddit.comments'() { return tr("帖子评论"); },
  get 'tiktok.creators'() { return tr("账号检索"); },
  get 'youtube.creators'() { return tr("频道检索"); },
  get 'douyin.creators'() { return tr("账号检索"); },
  get 'xhs.creators'() { return tr("账号检索"); },
  get 'douyin.creatorPosts'() { return tr("作者近期作品"); },
  get 'xhs.creatorPosts'() { return tr("作者近期笔记"); },
  get 'tiktok.search'() { return tr("视频搜索"); },
  get 'tiktok.profile'() { return tr("作者主页"); },
  get 'tiktok.history'() { return tr("近期作品"); },
  get 'tiktok.video'() { return tr("视频详情"); },
  get 'tiktok.comments'() { return tr("视频评论"); },
  get 'tiktok.transcript'() { return tr("视频字幕"); },
  get 'youtube.search'() { return tr("视频搜索"); },
  get 'youtube.profile'() { return tr("频道资料"); },
  get 'youtube.history'() { return tr("近期作品"); },
  get 'youtube.video'() { return tr("视频详情"); },
  get 'youtube.comments'() { return tr("视频评论"); },
  get 'youtube.transcript'() { return tr("视频字幕"); },
  get 'x.index'() { return tr("公开索引搜索"); },
  get 'x.publicprofile'() { return tr("公开账号资料"); },
  get 'x.replies'() { return tr("公开回复"); },
  get 'douyin.search'() { return tr("低粉爆款榜"); },
  get 'douyin.transcript'() { return tr("视频转写"); },
  get 'douyin.keyword.search'() { return tr("抖音视频关键词搜索"); },
  get 'douyin.video'() { return tr("视频详情"); },
  get 'xhs.search'() { return tr("笔记搜索"); },
  get 'xhs.profile'() { return tr("作者主页"); },
  get 'xhs.note'() { return tr("笔记正文"); },
  get 'xhs.transcript'() { return tr("视频转写"); },
  get 'xhs.comments'() { return tr("笔记评论"); },
  get 'x.search'() { return tr("关键词搜索"); },
  get 'x.tweet'() { return tr("帖子详情"); },
  get 'x.article'() { return tr("长文正文"); },
  get 'x.profile'() { return tr("作者主页"); },
  get 'x.history'() { return tr("近期帖子"); },
  get 'x.comments'() { return tr("帖子回复"); },
} as const;
export type Job = keyof typeof labels;
export type SocialPlatform = 'youtube' | 'tiktok' | 'reddit';
export type SocialPaidJob = Extract<Job, `${SocialPlatform}.paid.${string}`>;
export const isSocialPaid = (job: Job): job is SocialPaidJob => job.includes('.paid.');
export const socialOriginal = (job: Job) => job.replace('.paid.', '.') as Job;
export type PaidJob = Extract<
  Job,
  | SocialPaidJob
  | 'tiktok.creators'
  | 'youtube.creators'
  | 'x.search'
  | 'x.tweet'
  | 'x.article'
  | 'x.profile'
  | 'x.comments'
  | 'x.history'
  | `douyin.${string}`
  | `xhs.${string}`
>;
export type FreeJob = Exclude<Job, PaidJob>;
export const platformOf = (job: Job) => job.split('.')[0] as Platform;
export const isPaid = (job: Job): job is PaidJob =>
  isSocialPaid(job) || job.endsWith('.creators') ||
  job.startsWith('douyin.') ||
  job.startsWith('xhs.') ||
  (job.startsWith('x.') && !['x.index', 'x.publicprofile', 'x.replies'].includes(job));
export type Timeslice = { startMs: number; durationMs: number; text: string };
export type Comment = { id: string; handle: string; text: string; likes: number | null };
export type Baseline = { value: number | null; size: number; method: 'mean' | 'median' };
export type Profile = { name: string; handle: string; followers: number | null };
export type OutlierItem = {
  platform: Platform;
  id: string;
  kind: 'post' | 'article' | 'video';
  url: string;
  authorId: string;
  handle: string;
  name: string;
  title: string;
  text: string;
  postedAt: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  followers: number | null;
  board?: string;
  thumbnail?: string;
  saves?: number | null;
  preview?: boolean;
  keywords?: string[];
  example?: { picture?: number; age: number; length?: string; opening?: string; next?: string };

  duration?: number | null;
  baseline?: Baseline;
  remarks?: Comment[];
  transcript?: Timeslice[];
  fullText?: string;
  keyword?: string;
  fetchedAt: number;
  detail?: boolean;
};
export type CreatorPlatform = 'tiktok' | 'youtube' | 'douyin' | 'xhs';
export type Creator = Profile & { platform: CreatorPlatform; id: string; url: string };
export type Payload = {
  creators?: Creator[];
  items?: OutlierItem[];
  comments?: Comment[];
  transcript?: Timeslice[];
  fullText?: string;
  profile?: Profile;
};
export type Catalog = { job: FreeJob; endpoint: string; free: boolean | null; health?: string }[];
export type Quote = {
  job: PaidJob;
  provider: string;
  endpoint: string;
  route: string;
  micros: number;
  expires: number;
  per: 'page' | 'item';
  approx: number | null;
  unit?: 'creator' | 'block20';
};
export type FanFilter = { minFans?: number; maxFans?: number; band?: string };
// Workbench thresholds. Provider payloads must only contain supported native fields.
export type SearchCriteria = {
  maxFollowers: number;
  minMultiple: number | null; // Xiaohongshu does not return views.
  author?: { id: string; handle: string; followers: number };
};
export type SearchCounts = { matched: number; unknown: number; excluded: number };
export type RequestSpec = FanFilter & {
  job: Job; target: string; take?: number; newest?: true; criteria?: SearchCriteria;
};
export type Consent = Omit<RequestSpec, 'job'> & { quote: Quote; confirmed: true };
export type QuotaHeaders = { limit?: number; remaining?: number; reset?: number; retryAfter?: number; siteLimited?: boolean };
export type RunResult = {
  runId?: string;
  endpoint?: string;
  state: 'done' | 'pending' | 'failed' | 'uncertain' | 'rejected';
  cost: number | null;
  payload?: Payload;
  error?: string;
  http?: number;
  duration?: number;
  quota?: QuotaHeaders;
  rateLimited?: boolean;
  retryAfter?: number;
  received?: number;
  selection?: SearchCounts;
};
export type Entry = RequestSpec & {
  id: string;
  session: string;
  at: number;
  duration: number;
  state: RunResult['state'] | 'quoting' | 'quoted';
  cost: number | null;
  error?: string;
  runId?: string;
  quota?: QuotaHeaders;
  endpoint?: string;
  scope: string;
  received?: number;
  selection?: SearchCounts;
  chargedSlot?: boolean;
  retryAt?: number;
};
export type Scan = {
  id: string;
  day: string;
  scope: string;
  at: number;
  keywords: string[];
  kind: 'free' | 'filtered' | Platform;
  creator?: string;
  criteria?: SearchCriteria;
  updatedAt?: number;
  items: OutlierItem[];
  calls: number;
  reused: number;
  complete: boolean;
};
export const uid = (row: OutlierItem) => row.platform + ':' + row.id;
export const utcDay = (time = Date.now()) => new Date(time).toISOString().slice(0, 10);
export function usd(micros: number | null, min = 4) {
  if (micros === null) return tr("待核实");
  return (
    '$' +
    (micros / 1e6).toLocaleString('en-US', {
      minimumFractionDigits: min,
      maximumFractionDigits: 6,
      useGrouping: false,
    })
  );
}
export const fmt = (n?: number | null) =>
  n == null ? 'N/A' : n.toLocaleString('en-US', { maximumFractionDigits: 1 });
export const stamp = (t: number | string) =>
  new Date(t).toLocaleString(locale(), {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

export function localDay(t = Date.now()) {
  const d = new Date(t);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}
export function totalMicros(price: number, count: number) {
  if (
    !Number.isSafeInteger(price) ||
    price <= 0 ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 3 ||
    !Number.isSafeInteger(price * count)
  )
    throw new Error(tr("无法确认本次消费上限。"));
  return price * count;
}
