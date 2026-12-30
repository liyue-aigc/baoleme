import { creatorLimit, creatorPlan, creatorWorks, sameCriteria, selectionStats, estimate, isCreatorSearch, isCreatorSource, validFanFilter } from '../creators';
import { array, normalize, object } from './normalizers';
import {
  isPaid,
  isSocialPaid,
  labels,
  type Job,
  type PaidJob,
  type FreeJob,
  type Catalog,
  type Quote,
  type RequestSpec,
  type SearchCriteria,
  type CreatorPlatform,
  type RunResult,
  type QuotaHeaders,
} from '../model';

const ORIGIN = 'https://api.monid.ai';
const free: Record<FreeJob, string> = {
  'x.index': '/free/x/search',
  'x.publicprofile': '/free/x/profile',
  'x.replies': '/free/x/replies',
  'reddit.search': '/free/reddit/search',
  'reddit.board': '/free/reddit/subreddit-posts',
  'reddit.post': '/free/reddit/post',
  'reddit.user': '/free/reddit/user',
  'reddit.comments': '/free/reddit/comments',
  'tiktok.search': '/free/tiktok/search',
  'tiktok.profile': '/free/tiktok/profile',
  'tiktok.video': '/free/tiktok/video',
  'tiktok.history': '/free/tiktok/videos',
  'tiktok.comments': '/free/tiktok/comments',
  'tiktok.transcript': '/free/tiktok/transcript',
  'youtube.search': '/free/youtube/search',
  'youtube.profile': '/free/youtube/channel',
  'youtube.history': '/free/youtube/channel-videos',
  'youtube.video': '/free/youtube/video',
  'youtube.comments': '/free/youtube/comments',
  'youtube.transcript': '/free/youtube/transcript',
};
const paid: Record<PaidJob, [string, string]> = {
  'youtube.paid.search': ['/youtube.search', 'youtube search videos by keyword'],
  'youtube.paid.profile': ['/youtube.channel', 'youtube channel profile info'],
  'youtube.paid.history': ['/youtube.channel_videos', 'youtube channel videos user videos'],
  'youtube.paid.video': ['/youtube.video', 'youtube single video metadata by url view count likes'],
  'youtube.paid.transcript': ['/youtube.video_transcript', 'youtube video details and transcript'],
  'youtube.paid.comments': ['/youtube.video_comments', 'youtube video comments'],
  'tiktok.paid.search': ['/tiktok.search_keyword', 'tiktok search videos by keyword'],
  'tiktok.paid.profile': ['/tiktok.profile', 'tiktok channel profile info'],
  'tiktok.paid.history': ['/tiktok.profile_videos', 'tiktok channel videos user videos'],
  'tiktok.paid.video': ['/tiktok.video', 'tiktok video details by url views likes comments'],
  'tiktok.paid.transcript': ['/tiktok.video_transcript', 'tiktok video details and transcript'],
  'tiktok.paid.comments': ['/tiktok.video_comments', 'tiktok video comments'],
  'reddit.paid.search': ['/reddit.search', 'reddit search posts by keyword'],
  'reddit.paid.post': ['/reddit.post', 'reddit post detail and comments'],
  'reddit.paid.board': ['/reddit.subreddit_posts', 'reddit subreddit posts'],
  'reddit.paid.user': ['/reddit.profile', 'reddit user profile'],
  'reddit.paid.comments': ['/reddit.post_comments', 'reddit post detail and comments'],

  'tiktok.creators': ['/creators/search', 'search creators by niche follower range on YouTube TikTok leewou'],
  'youtube.creators': ['/creators/search', 'search creators by niche follower range on YouTube TikTok leewou'],
  'douyin.creators': ['/douyin/creator_search', 'douyin creator search follower range'],
  'xhs.creators': ['/xiaohongshu/search_users', 'xiaohongshu search users creators filter by followers'],
  'douyin.creatorPosts': ['/douyin/user_posts', 'Douyin user posts videos by user secUid'],
  'xhs.creatorPosts': ['/xiaohongshu/user_posts', 'xiaohongshu user posts notes by user id'],
  'douyin.search': [
    '/douyin/billboard_low_fan_explosion',
    'Douyin low fan explosion billboard small accounts',
  ],
  'douyin.keyword.search': ['/douyin.search_videos', 'Douyin search videos by keyword'],
  'douyin.video': ['/douyin/video', 'douyin video by url'],
  'douyin.transcript': ['/douyin/transcript', 'douyin transcript'],
  'xhs.search': ['/xiaohongshu/search', 'xiaohongshu search notes by keyword'],
  'xhs.note': ['/xiaohongshu/note', 'xiaohongshu note detail'],
  'xhs.profile': ['/xiaohongshu/profile', 'xiaohongshu user profile'],
  'xhs.transcript': ['/xiaohongshu/transcript', 'xiaohongshu video transcript'],
  'xhs.comments': ['/xiaohongshu/comments', 'xiaohongshu note comments'],
  'x.search': [
    '/twitter.search',
    'search X posts by keyword twitter search latest top tweets native advanced search',
  ],
  'x.tweet': ['/twitter.tweet', 'twitter tweet by id details'],
  'x.article': ['/twitter.article', 'x twitter article long form content by tweet ID'],
  'x.profile': ['/twitter.profile', 'twitter user profile by username'],
  'x.history': ['/twitter.user_tweets', 'twitter user timeline tweets'],
  'x.comments': ['/twitter.replies', 'public X twitter tweet by url replies comments list'],
};
export class Problem extends Error {
  constructor(
    message: string,
    public http = 400,
    public quota?: QuotaHeaders,
  ) {
    super(message);
  }
}
type Dict = Record<string, unknown>;
export function identify(job: unknown): Job {
  if (typeof job !== 'string' || !Object.hasOwn(labels, job)) throw new Problem('未开放此接口。');
  return job as Job;
}
function endpoint(job: Job) {
  if (!isPaid(job)) return { provider: 'sft', endpoint: free[job] };
  const provider = creatorLimit(job) ? 'leewou' :
    job.startsWith('x.') || job === 'douyin.keyword.search' || isSocialPaid(job) ? 'anyapi' : 'everyinfra';
  return { provider, endpoint: paid[job][0] };
}
function readCriteria(input: unknown, job: Job, target: string): SearchCriteria | undefined {
  if (input === undefined) return;
  const { maxFollowers, minMultiple, author } = object(input);
  const invalid = () => new Problem('输入不符合当前接口约束，未发起调用。', 409);
  if (typeof maxFollowers !== 'number' || !Number.isSafeInteger(maxFollowers) ||
      maxFollowers < 1 || maxFollowers > 1e9 || job.startsWith('reddit.') ||
      (job.startsWith('xhs.') ? minMultiple !== null :
        typeof minMultiple !== 'number' || !Number.isFinite(minMultiple) || minMultiple < 0.01 || minMultiple > 1e9))
    throw invalid();
  const criteria: SearchCriteria = { maxFollowers, minMultiple: minMultiple as number | null };
  if (author !== undefined) {
    const { id, handle, followers } = object(author);
    if (typeof id !== 'string' || typeof handle !== 'string' || id.length > 500 || handle.length > 500 ||
        typeof followers !== 'number' || !Number.isSafeInteger(followers) || followers < 0 || followers > maxFollowers)
      throw invalid();
    const platform = job.split('.')[0] as CreatorPlatform;
    const work = creatorWorks({ platform, id, handle, followers, name: '', url: '' });
    if (!work || work.job !== job.replace('.paid.', '.') || work.target !== target) throw invalid();
    criteria.author = { id, handle, followers };
  }
  return criteria;
}
export function parseSpec(data: Dict): RequestSpec {
  const job = identify(data.job);
  const target = typeof data.target === 'string' ? data.target.trim() : '';
  if (!target || target.length > (job.endsWith('.search') ? 200 : 500) || /[\u0000-\u001f]/.test(target))
    throw new Problem('请填写有效的检索词、账号或原帖链接。');
  if (
    ['x.article', 'x.tweet', 'x.comments'].includes(job) &&
    !/^https:\/\/(?:(?:www|mobile)\.)?(?:x\.com|twitter\.com)\/(?:[A-Za-z0-9_]+|i\/web)\/status\/[0-9]+\/?(?:[?#].*)?$/.test(
      target,
    )
  ) {
    throw new Problem(
      '需要 https://x.com/用户名/status/数字 形式的公开帖子链接。长文请粘贴发布它的那条帖子的链接。',
    );
  }
  if ((job === 'x.history' || job === 'x.profile') && !/^@?[A-Za-z0-9_]{1,15}$/.test(target))
    throw new Problem('请输入有效的 X 账号名。');
  if (
    (job === 'douyin.video' || job === 'douyin.transcript') &&
    !/^https:\/\/(?:www\.)?douyin\.com\/video\/\d+\/?(?:[?#].*)?$/i.test(target)
  )
    throw new Problem('请使用抖音 /video/数字 格式的完整视频链接。');
  if (
    ['xhs.note', 'xhs.transcript', 'xhs.comments'].includes(job) &&
    !/^https:\/\/(?:www\.)?xiaohongshu\.com\/(?:explore|discovery\/item)\/[a-z0-9]+\/?(?:[?#].*)?$/i.test(
      target,
    )
  )
    throw new Problem('请使用保留原始参数的小红书笔记完整链接。');
  if (job === 'xhs.profile' && !/^[a-zA-Z0-9_-]{1,100}$/.test(target))
    throw new Problem('需要有效的小红书用户 ID。');
  if (isSocialPaid(job)) {
    const valid = job.endsWith('.search') ||
      (/^youtube\.paid\.(profile|history)$/.test(job) && /^@?[\p{L}\p{N}._-]{1,100}$/u.test(target)) ||
      (/^youtube\.paid\.(comments|video|transcript)$/.test(job) && /^[\w-]{6,24}$/.test(target)) ||
      (/^tiktok\.paid\.(profile|history)$/.test(job) && /^@?[\w.-]{1,64}$/.test(target)) ||
      (job === 'tiktok.paid.video' && /^\d{5,24}$/.test(target)) ||
      (/^tiktok\.paid\.(comments|transcript)$/.test(job) &&
        /^https:\/\/(?:www\.)?tiktok\.com\/@[\w.-]+\/video\/\d{5,24}\/?$/.test(target)) ||
      (/^reddit\.paid\.(user|board)$/.test(job) && /^[\w-]{1,64}$/.test(target)) ||
      (/^reddit\.paid\.(post|comments)$/.test(job) && (/^(?:t3_)?[a-zA-Z0-9]+$/.test(target) ||
        /^https:\/\/(?:www\.|old\.)?reddit\.com\/(?:r\/[\w-]+\/)?comments\/[a-zA-Z0-9]+(?:\/[^\s?#]*)?(?:[?#].*)?$/.test(target)));
    if (!valid) throw new Problem('请填写有效的检索词、账号或原帖链接。');
  }
  if (!validFanFilter(job, data) || (isCreatorSearch(job) && target.length > 200) ||
      (job.endsWith('.creatorPosts') && !/^[a-zA-Z0-9_.=-]{1,300}$/.test(target)))
    throw new Problem('输入不符合当前接口约束，未发起调用。', 409);
  const criteria = readCriteria(data.criteria, job, target);
  const filters = criteria ? { criteria } : {};
  if (isCreatorSearch(job)) {
    if (criteria && !creatorPlan(job.split('.')[0] as CreatorPlatform, target,
        criteria.maxFollowers, criteria.minMultiple ?? 1).some(s =>
          s.band === data.band && s.minFans === data.minFans && s.maxFans === data.maxFans && s.take === data.take))
      throw new Problem('输入不符合当前接口约束，未发起调用。', 409);
    if (data.newest !== undefined) throw new Problem('输入不符合当前接口约束，未发起调用。', 409);
    return creatorLimit(job)
      ? { ...filters, job, target, minFans: Number(data.minFans), maxFans: Number(data.maxFans), take: Number(data.take) }
      : { ...filters, job, target, band: String(data.band) };
  }
  const take = job === 'x.search' ? Number(data.take ?? 20) : undefined;
  if (take !== undefined && (!Number.isInteger(take) || take < 1 || take > 20))
    throw new Problem('单页展示上限为 1 到 20 条。');
  if (data.newest !== undefined && (data.newest !== true || !['tiktok.search', 'tiktok.paid.search'].includes(job)))
    throw new Problem('输入不符合当前接口约束，未发起调用。', 409);
  return { ...filters, job, target, take, ...(data.newest === true ? { newest: true as const } : {}) };
}
export function freeInput(req: RequestSpec) {
  const t = req.target;
  switch (req.job) {
    case 'x.index':
      return { query: t, limit: 10 };
    case 'x.publicprofile':
      return { handle: t };
    case 'x.replies':
      return { post: t, limit: 20 };
    case 'reddit.search':
      return { query: t, postedWithin: 'this-week', sort: 'new', limit: 25 };
    case 'reddit.board':
      return { subreddit: t, sort: 'new', limit: 25 };
    case 'reddit.post':
      return { post: t };
    case 'reddit.comments':
      return { post: t, limit: 25 };
    case 'reddit.user':
    case 'tiktok.profile':
      return { handle: t };
    case 'tiktok.search':
      return { query: t, postedWithin: 'this-week', sortBy: req.newest ? 'date-posted' : 'most-liked', limit: 20 };
    case 'tiktok.history':
      return { handle: t, limit: 10 };
    case 'youtube.search':
      return { query: t, limit: 10 };
    case 'youtube.profile':
      return { channel: t };
    case 'youtube.history':
      return { channel: t, limit: 10 };
    case 'youtube.comments':
    case 'tiktok.comments':
      return { video: t, limit: 20 };
    case 'youtube.video':
    case 'tiktok.video':
    case 'youtube.transcript':
    case 'tiktok.transcript':
      return { video: t };
    default:
      throw new Problem('该操作不在免费接口清单内。');
  }
}
export function limits(headers: Headers, now = Date.now()): QuotaHeaders {
  const result: QuotaHeaders = {};
  for (const n of ['limit', 'remaining', 'reset'] as const) {
    const v = headers.get('ratelimit-' + n) ?? headers.get('x-ratelimit-' + n);
    if (v !== null && Number.isFinite(+v) && +v >= 0) result[n] = +v;
  }
  const h = headers.get('retry-after');
  if (h !== null) {
    const sec = /^\d+$/.test(h) ? +h : Math.ceil((Date.parse(h) - now) / 1000);
    if (Number.isFinite(sec)) result.retryAfter = Math.max(1, sec);
  }
  return result;
}
export function money(a: unknown): number | null {
  const p = object(a);
  if (p.currency !== 'USD' || typeof p.value !== 'number' || !Number.isFinite(p.value) || p.value < 0)
    return null;
  const n = p.value * 1e6;
  return Number.isSafeInteger(Math.round(n)) && Math.abs(n - Math.round(n)) < 0.000001
    ? Math.round(n)
    : null;
}
const freePrice = (e: Dict) =>
  object(e.price).type === 'PER_CALL' &&
  money(object(e.price).amount) === 0 &&
  array(e.tags).includes('free') &&
  Object.keys(object(e.price)).every((k) => ['type', 'amount'].includes(k));
function validateInput(info: Dict, body: Dict) {
  if (!['healthy', 'stable', 'degraded'].includes(String(object(info.metrics).status)))
    throw new Problem('接口可用性未确认，已停止请求。', 409);
  validateFields(object(object(info.input).body), body);
}
function validateFields(schema: Dict, body: Dict) {
  const props = object(schema.properties);
  if (array(schema.required).some((k) => typeof k !== 'string' || !Object.hasOwn(body, k)))
    throw new Problem('接口必填参数已变化。', 409);
  for (const [k, v] of Object.entries(body)) {
    const f = object(props[k]);
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      if (f.type !== 'object') throw new Problem('接口参数已变化，未执行。', 409);
      validateFields(f, object(v));
    }
    if (
      !Object.hasOwn(props, k) ||
      (Array.isArray(f.enum) && !f.enum.includes(v)) ||
      (f.type === 'string' && typeof v !== 'string') ||
      (f.type === 'integer' && !Number.isInteger(v)) ||
      (typeof v === 'string' &&
        (v.length < Number(f.minLength ?? 0) || v.length > Number(f.maxLength ?? Infinity))) ||
      (typeof v === 'number' && (v < Number(f.minimum ?? -Infinity) || v > Number(f.maximum ?? Infinity)))
    )
      throw new Problem('输入不符合当前接口约束，未发起调用。', 409);
  }
}
export function checkedFree(job: FreeJob, info: Dict, s: RequestSpec) {
  if (info.provider !== 'sft' || info.endpoint !== free[job] || !freePrice(info) || job !== s.job)
    throw new Problem('无法确认接口免费，已停止更新。', 409);
  const body = freeInput(s);
  validateInput(info, body);
  return body;
}

export function quoteFromInspect(job: PaidJob, info: Dict): Quote {
  const p = object(info.price),
    input = object(object(info.input).body);
  const props = object(input.properties);
  if (isCreatorSource(job)) {
    const e = endpoint(job);
    const perCreator = creatorLimit(job), block = job.startsWith('douyin.');
    const unit = perCreator ? 'creator' as const : block ? 'block20' as const : undefined;
    const micros = money(p.amount);
    // These two EveryInfra endpoints meter one block of up to 20. Leewou
    // meters creators returned. A different billing contract requires review.
    const notes = array(block ? info.notes : p.notes).join(' ');
    if (info.provider !== e.provider || info.endpoint !== e.endpoint || !micros ||
        !Number.isSafeInteger(micros * 10) || array(info.tags).includes('free') ||
        p.type !== (unit ? 'PER_RESULT' : 'PER_CALL') ||
        Object.keys(p).some(k => !['type', 'amount', ...(perCreator ? ['notes'] : [])].includes(k)) ||
        (block && !/per block of 20 rows requested through .limit./i.test(notes)) ||
        (perCreator && !/per creator returned/i.test(notes)))
      throw new Problem('未能锁定固定单价，已拒绝执行。', 409);
    const sample: RequestSpec = perCreator ? {job,target:'test',take:1,minFans:0,maxFans:10000}
      : isCreatorSearch(job) ? {job,target:'test',band:'1k_to_10k'} : {job,target:'test'};
    const q: Quote = { job, ...e, route: perCreator ? 'Leewou' : 'EveryInfra', unit,
      micros, per: 'page', approx: perCreator ? null : 20, expires: Date.now() + 120000 };
    validateInput(info, paidInput(sample, q));
    return q;
  }
  if (endpoint(job).provider === 'everyinfra') {
    const micros = money(p.amount);
    if (
      info.provider !== 'everyinfra' ||
      info.endpoint !== paid[job][0] ||
      p.type !== 'PER_CALL' ||
      !micros ||
      Object.keys(p).some((k) => !['type', 'amount'].includes(k)) ||
      array(info.tags).includes('free')
    )
      throw new Problem('未能锁定固定单价，已拒绝执行。', 409);
    const search = job.endsWith('.search');
    const q: Quote = {
      job,
      ...endpoint(job),
      route: 'EveryInfra',
      micros,
      per: search ? 'page' : 'item',
      approx: job === 'douyin.search' ? 50 : job === 'xhs.search' ? 20 : null,
      expires: Date.now() + 120000,
    };
    if (!['healthy', 'stable', 'degraded'].includes(String(object(info.metrics).status)))
      throw new Problem('该接口暂时无法确认可用，未执行。请稍后重新查价。', 409);
    const keys = search
      ? job === 'douyin.search'
        ? ['keyword', 'time_window']
        : ['keyword']
      : job === 'xhs.profile'
        ? ['user_id']
        : ['url'];
    if (
      keys.some((k) => !Object.hasOwn(props, k)) ||
      array(input.required).some((k) => !keys.includes(String(k)))
    )
      throw new Problem('接口参数已变化，未执行。', 409);
    return q;
  }
  if (
    info.provider !== 'anyapi' ||
    info.endpoint !== paid[job][0] ||
    object(info.metrics).status === 'outage' ||
    (job === 'douyin.keyword.search' && (!['healthy', 'stable', 'degraded'].includes(String(object(info.metrics).status)) || !props.query)) ||
    p.type !== 'PER_UNIT_MATRIX' ||
    Object.keys(p).some((k) => !['type', 'amount', 'selectors', 'variants'].includes(k)) ||
    array(p.selectors).length !== 1 ||
    object(array(p.selectors)[0]).key !== 'route' ||
    object(array(p.selectors)[0]).in !== 'body' ||
    !props.max_cost_usd ||
    !props.route ||
    array(info.tags).includes('free')
  )
    throw new Problem(!job.startsWith('x.') ? '未能锁定固定单价，已拒绝执行。' : '当前没有可锁定单次费用的 X 线路，已停止执行。', 409);
  const routes = array(object(props.route).enum);
  const variants = array(p.variants)
    .flatMap((v) => {
      const row = object(v),
        when = object(row.when),
        route = when.route,
        cost = object(row.price),
        micros = money(cost.amount);
      if (
        typeof route !== 'string' ||
        !routes.includes(route) ||
        Object.keys(when).length !== 1 ||
        cost.type !== 'PER_CALL' ||
        !micros ||
        Object.keys(cost).some((k) => !['type', 'amount'].includes(k))
      )
        return [];
      return [{ route, micros }];
    })
    .sort((a, b) => a.micros - b.micros || a.route.localeCompare(b.route));
  const best = variants[0];
  if (!best) throw new Problem('当前线路均无法保证单次报价，未提交请求。', 409);
  const pages = /\.(search|history|comments|board)$/.test(job);
  if (pages && !props.pages) throw new Problem('接口分页规则已变化，请重新核实。', 409);
  return {
    job,
    ...endpoint(job),
    ...best,
    per: pages ? 'page' : 'item',
    approx: pages && job.startsWith('x.') ? (job === 'x.comments' ? 36 : 20) : null,
    expires: Date.now() + 120_000,
  };
}
export function approve(req: RequestSpec, consent: unknown, current: Quote) {
  const c = object(consent),
    q = object(c.quote);
  if (
    c.confirmed !== true ||
    c.target !== req.target ||
    !sameCriteria(req.criteria, readCriteria(c.criteria, req.job, req.target)) ||
    c.take !== req.take ||
    c.newest !== req.newest ||
    c.minFans !== req.minFans || c.maxFans !== req.maxFans || c.band !== req.band ||
    q.unit !== current.unit ||
    q.job !== req.job ||
    q.provider !== current.provider ||
    q.endpoint !== current.endpoint ||
    q.route !== current.route ||
    q.micros !== current.micros ||
    q.per !== current.per ||
    q.approx !== current.approx ||
    typeof q.expires !== 'number' ||
    q.expires < Date.now() ||
    q.expires > Date.now() + 125000
  )
    throw new Problem('输入或报价已变化，请重新获取报价并确认。未扣费。', 409);
}
export function paidInput(req: RequestSpec, q: Quote) {
  const t = req.target,
    common = { route: q.route, max_cost_usd: q.micros / 1e6 };
  switch (req.job) {
    case 'youtube.paid.search':
      return { ...common, query: t, pages: 1 };
    case 'tiktok.paid.search':
      return { ...common, query: t, pages: 1, sortBy: req.newest ? 'date-posted' : 'most-liked', datePosted: 7 };
    case 'reddit.paid.search':
      return { ...common, query: t, pages: 1, sort: 'new', timeframe: 'week' };
    case 'youtube.paid.profile':
    case 'youtube.paid.history':
      return { ...common, ...(/^UC[\w-]{20,}$/.test(t) ? { channelId: t } : { handle: t.replace(/^@/, '') }),
        ...(req.job.endsWith('history') ? { pages: 1 } : {}) };
    case 'tiktok.paid.profile':
    case 'tiktok.paid.history':
      return { ...common, handle: t.replace(/^@/, ''), ...(req.job.endsWith('history') ? { pages: 1 } : {}) };
    case 'youtube.paid.video':
    case 'youtube.paid.transcript':
    case 'tiktok.paid.video':
      return { ...common, id: t };
    case 'youtube.paid.comments':
      return { ...common, url: 'https://www.youtube.com/watch?v=' + t, pages: 1 };
    case 'tiktok.paid.comments':
      return { ...common, url: t, pages: 1 };
    case 'tiktok.paid.transcript':
      return { ...common, url: t };
    case 'reddit.paid.user':
      return { ...common, username: t };
    case 'reddit.paid.board':
      return { ...common, subreddit: t, sort: 'new', pages: 1 };
    case 'reddit.paid.post':
    case 'reddit.paid.comments':
      return { ...common, ...(t.startsWith('https://') ? { url: t } : { id: t }),
        ...(req.job.endsWith('comments') ? { pages: 1 } : {}) };
    case 'tiktok.creators':
    case 'youtube.creators':
      return {
        platform: req.job === 'youtube.creators' ? 'youtube' : 'tiktok',
        filters: { creator: { followers: { min: req.minFans, max: req.maxFans } }, content: { keywords: t } },
        page_size: req.take,
      };
    case 'douyin.creators':
      return { keyword: t, follower_range: req.band, limit: 20 };
    case 'xhs.creators':
      return { keyword: t, follower_range: req.band };
    case 'douyin.creatorPosts':
      return { user_id: t, limit: 20, page_token: '' };
    case 'xhs.creatorPosts':
      return { user_id: t };
    case 'douyin.keyword.search':
      return { ...common, query: t, pages: 1 };
    case 'douyin.search':
      return { keyword: t, time_window: '1d' };
    case 'xhs.search':
      return { keyword: t };
    case 'xhs.profile':
      return { user_id: t };
    case 'xhs.note':
    case 'xhs.comments':
    case 'xhs.transcript':
    case 'douyin.video':
    case 'douyin.transcript':
      return { url: t };
    case 'x.search':
      return { ...common, query: t, queryType: 'Top', pages: 1 };
    case 'x.article':
    case 'x.tweet':
      return { ...common, url: t };
    case 'x.profile':
      return { ...common, handle: t.replace(/^@/, '') };
    case 'x.history':
      return { ...common, handle: t.replace(/^@/, ''), pages: 1 };
    case 'x.comments':
      return { ...common, url: t, pages: 1 };
    default:
      throw new Problem('无效的付费动作。');
  }
}
function errorText(code: number, body: Dict) {
  switch (code) {
    case 401:
      return 'Key 无效或已失效，请更换后重试。';
    case 402:
      return 'Monid 余额不足，未继续执行。';
    case 403:
      return '当前 Key 缺少接口权限，请检查 Monid 授权范围。';
    case 404:
      return '没有找到公开内容，或该内容暂不可用。';
    case 408:
      return 'Monid 任务超时，请在账单中核对状态。';
    case 429:
      return '已触发 Monid 调用频率限制。';
    case 409:
      return '当前请求状态有变化，请核对账单。';
    case 400:
      return body.errorCode === 'MAX_COST_EXCEEDED'
        ? '报价超出许可金额，已拦截。'
        : 'Monid 拒绝了请求参数，请检查输入。';
    default:
      return 'Monid 暂不可用（HTTP ' + code + '）。';
  }
}

async function api(path: string, key?: string, body?: Dict, requestId?: string) {
  const res = await fetch(ORIGIN + path, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/json',
      ...(key ? { Authorization: 'Bearer ' + key } : {}),
      ...(requestId ? { 'Idempotency-Key': requestId } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(requestId ? 105000 : 22000),
  });
  // Workers only support manual or follow. Never forward the bearer token to a redirect.
  if ((res.status >= 300 && res.status < 400) || res.type === 'opaqueredirect')
    throw new Problem('上游请求发生重定向，已停止转发。', 502);
  const quota = limits(res.headers);
  const b = object(await res.json().catch(() => null));
  if (!res.ok && !b.runId) throw new Problem(errorText(res.status, b), res.status, quota);
  if (!Object.keys(b).length) throw new Error('invalid JSON');
  return { b, quota, http: res.status };
}
export async function catalog(): Promise<Catalog> {
  const { b } = await api('/public/v1/endpoints?provider=sft&limit=50');
  const rows = array(b.items).map(object);
  return (Object.keys(free) as FreeJob[]).map((job) => {
    const endpoint = free[job],
      item = rows.find((x) => x.provider === 'sft' && x.endpoint === endpoint);
    return {
      job,
      endpoint,
      free: item ? freePrice(item) : null,
      health:
        typeof object(item?.metrics).status === 'string' ? String(object(item?.metrics).status) : undefined,
    };
  });
}
export async function connect(key: string) {
  const { b } = await api('/v1/auth/whoami', key);
  const space =
    object(b.workspace).workspaceId || object(b.tenant).workspaceId || object(b.credential).fingerprint;
  if (typeof space !== 'string') throw new Problem('无法识别当前工作区。', 403);
  async function digest(value: string) {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
    return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  const scope = (await digest(space + ':' + String(object(b.tenant).tenantId || 'main'))).slice(0, 24);
  return { workspace: scope, scope: (await digest(scope + ':' + key)).slice(0, 32) };
}
async function inspect(job: Job, key: string) {
  const e = endpoint(job);
  const { b } = await api('/v1/inspect', key, e);
  if (b.provider !== e.provider || b.endpoint !== e.endpoint) throw new Problem('接口标识不匹配。', 409);
  return b;
}
export async function quote(job: Job, key: string) {
  if (!isPaid(job)) throw new Problem('此操作不需要付费报价。');
  const [ep, q] = paid[job];
  const { b } = await api('/v1/discover/endpoints', key, {
    q,
    limit: 50,
    flatten: true,
    excludeTags: ['free'],
  });
  if (
    !array(b.items)
      .map(object)
      .some((r) => r.provider === endpoint(job).provider && r.endpoint === ep)
  )
    throw new Problem('目录中没有可用的对应接口，未执行抓取。', 409);
  return quoteFromInspect(job, await inspect(job, key));
}

export async function run(
  req: RequestSpec,
  key: string,
  id: unknown,
  consent: unknown,
  poll = false,
): Promise<RunResult> {
  if (typeof id !== 'string' || !(poll ? /^[a-zA-Z0-9_-]{10,96}$/ : /^blm-[a-f0-9-]{36}$/).test(id))
    throw new Problem('请求编号不正确。');
  const { job } = req;
  let body: Dict | undefined;
  if (!poll) {
    if (isPaid(job)) {
      if (object(consent).confirmed !== true) throw new Problem('请先确认付费，尚未执行。', 409);
      const info = await inspect(job, key);
      const q = quoteFromInspect(job, info);
      validateInput(info, paidInput(req, q));
      approve(req, consent, q);
      body = {
        ...endpoint(job),
        input: { body: paidInput(req, q) },
        maxCost: estimate(q, req) / 1e6,
        tag: 'baoleme',
      };
    } else {
      const info = await inspect(job, key);
      if (!freePrice(info)) throw new Problem('未核实为零美元接口，已阻止调用。', 409);
      body = { ...endpoint(job), input: { body: checkedFree(job, info, req) }, maxCost: 0, tag: 'baoleme' };
    }
  }
  try {
    const { b, quota, http } = poll
      ? await api('/v1/runs/' + id, key)
      : await api('/v1/run', key, body, id);
    if (
      b.provider !== endpoint(job).provider ||
      b.endpoint !== endpoint(job).endpoint ||
      typeof b.runId !== 'string'
    )
      throw new Error('invalid run');
    const cost = money(b.cost);
    const common = { runId: b.runId, http, cost, quota, endpoint: endpoint(job).endpoint };
    if (
      b.outcome === 'PENDING' ||
      http === 202 ||
      ['READY', 'RUNNING', 'STOPPING'].includes(String(b.status))
    )
      return { ...common, state: 'pending' };
    const status = Number(object(b.providerResponse).httpStatus || http);
    if (
      b.outcome !== 'SUCCEEDED' ||
      b.status !== 'COMPLETED' ||
      status >= 400 ||
      object(b.providerResponse).error
    ) {
      // Monid may complete an envelope with a failed provider request. Keep the
      // provider's retry delay separate from account-wide free quota limits.
      const outer = object(object(b.providerResponse).error);
      const failure = object(outer.error ?? outer);
      const pause = Number(failure.retry_after ?? quota.retryAfter);
      const retryAfter = isPaid(job) && [429, 503].includes(status) && Number.isFinite(pause) && pause > 0
        ? Math.min(86400, Math.ceil(pause)) : undefined;
      const message =
        status === 503 && failure.reason === 'capacity_exhausted'
          ? '供应商容量不足，未取得搜索结果。'
          : status === 404
          ? job.endsWith('.transcript')
            ? '这条视频没有可用的公开字幕。'
            : job.endsWith('.comments')
              ? '暂无可读取的公开评论。'
              : '没有匹配的公开内容。'
          : b.status === 'BLOCKED'
            ? '工作区额度或预算已拦截本次请求。'
            : status === 429
              ? '数据供应商暂时限流，已暂停。'
              : status >= 400
                ? errorText(status, b)
                : '任务未成功（' + String(b.status) + '）。';
      return { ...common, state: 'failed', http: status, error: message, retryAfter, rateLimited: status === 429 };
    }
    const payload = normalize(req, b.output);
    const received = payload.creators?.length ?? payload.items?.length;
    const unmatched = received === 0 && Number(b.resultCount) > 0;
    return {
      ...common, state: 'done', payload, received,
      ...(req.criteria && payload.items ? { selection: selectionStats(payload.items, req.criteria) } : {}),
      ...(unmatched ? { error: '接口有返回，但无法解析内容。请在账单核对原请求。' } : {}),
    };
  } catch (err) {
    if (err instanceof Problem && err.http < 500) throw err;
    return {
      state: 'uncertain',
      cost: null,
      runId: poll ? id : undefined,
      error: '没有收到执行结果。请从账单核对原请求，避免重复提交。',
    };
  }
}
