import { ratio } from './metrics';
import { tr } from './i18n';
import { fmt, type Creator, type CreatorPlatform, type FanFilter, type Job,
  type OutlierItem, type Quote, type RequestSpec, type SearchCriteria, type SearchCounts } from './model';

export const creatorJobs = {
  youtube: 'youtube.creators', tiktok: 'tiktok.creators',
  douyin: 'douyin.creators', xhs: 'xhs.creators',
} as const;
export type CreatorJob = (typeof creatorJobs)[CreatorPlatform];
export const isCreatorSearch = (job: Job): job is CreatorJob => job.endsWith('.creators');
export const isCreatorSource = (job: Job) => isCreatorSearch(job) || job.endsWith('.creatorPosts');

export const ranges = {
  douyin: ['under_1k', '1k_to_10k', '10k_to_100k', '100k_to_1m', 'over_1m'],
  xhs: ['under_100', '100_to_1k', '1k_to_10k', '10k_to_100k', 'over_100k'],
};
const bandLabels: Record<string, string> = {
  under_100: '< 100', '100_to_1k': '100 – 1,000', under_1k: '< 1,000',
  '1k_to_10k': '1,000 – 10,000', '10k_to_100k': '10,000 – 100,000',
  '100k_to_1m': '100,000 – 1,000,000', over_1m: '> 1,000,000', over_100k: '> 100,000',
};
export function fanLabel(s: FanFilter) {
  return s.band ? (bandLabels[s.band] || '') : fmt(s.minFans) + ' – ' + fmt(s.maxFans);
}
export const validBound = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n % (n < 5000 ? 1000 : 5000) === 0;
export const creatorLimit = (job: Job) => job === 'youtube.creators' || job === 'tiktok.creators';
export function validFanFilter(job: Job, fields: Record<string, unknown>) {
  const { minFans, maxFans, band, take } = fields;
  if (creatorLimit(job)) return band === undefined &&
    validBound(minFans) && validBound(maxFans) && maxFans > minFans &&
    typeof take === 'number' && Number.isInteger(take) && take >= 1 && take <= 10;
  if (minFans !== undefined || maxFans !== undefined) return false;
  if (job === 'douyin.creators' || job === 'xhs.creators')
    return take === undefined && typeof band === 'string' &&
      ranges[job === 'xhs.creators' ? 'xhs' : 'douyin'].includes(band);
  return band === undefined;
}
export function estimate(q: Quote, s: RequestSpec) {
  if (q.unit !== 'creator') return q.micros;
  const total = q.micros * (s.take ?? 0);
  if (!Number.isSafeInteger(total) || total < 1) throw new Error(tr("无法确认本次消费上限。"));
  return total;
}
export function creatorWorks(c: Creator): RequestSpec | undefined {
  const handle = c.handle.replace(/^@/, '');
  if (c.platform === 'tiktok') return handle ? {job:'tiktok.history', target:handle} : undefined;
  if (c.platform === 'youtube') return c.id || handle
    ? {job:'youtube.history', target: c.id || '@' + handle} : undefined;
  if (!c.id) return;
  return { job: c.platform === 'douyin' ? 'douyin.creatorPosts' : 'xhs.creatorPosts', target: c.id };
}
export const displayCreator = (c: Creator) => c.name || (c.handle && '@' + c.handle) || c.id;
export function attachCreator(r: OutlierItem, c?: Creator): OutlierItem {
  if (!c || c.platform !== r.platform) return r;
  const handle = (x: string) => x.replace(/^@/, '').toLowerCase();
  // Some channel feeds omit the owner. Never transfer followers to another
  // account when the post identifies a different creator.
  if (r.authorId && c.id && r.authorId !== r.handle && r.authorId !== c.id) return r;
  if (r.handle && c.handle && handle(r.handle) !== handle(c.handle)) return r;
  return {
    ...r, name: r.name || c.name, handle: r.handle || c.handle,
    authorId: !r.authorId || r.authorId === r.handle ? c.id || r.authorId : r.authorId,
    followers: r.followers ?? c.followers,
  };
}

// Fetch only the native ranges that intersect [0, cap]. Recheck exact counts
// before spending a second request on a creator in a rounded-up range.
export const authorsPerPlatform = 5;
export function creatorPlan(site: CreatorPlatform | 'all', target: string, cap: number, multiple: number): RequestSpec[] {
  const criteria = { maxFollowers: cap, minMultiple: site === 'xhs' ? null : multiple };
  if (site === 'all') return (['tiktok', 'youtube'] as const)
    .flatMap(p => creatorPlan(p, target, cap, multiple));
  const job = creatorJobs[site];
  if (site === 'douyin' || site === 'xhs') {
    const ceilings = site === 'douyin' ? [1000, 10000, 100000, 1000000, Infinity]
      : [100, 1000, 10000, 100000, Infinity];
    const end = ceilings.findIndex(n => cap <= n);
    return ranges[site].slice(0, end + 1).map(band => ({ job, target, criteria, band }));
  }
  const step = cap <= 5000 ? 1000 : 5000;
  return [{ job, target, criteria, minFans: 0, maxFans: Math.ceil(cap / step) * step, take: authorsPerPlatform }];
}

export type WorkTask = { request: RequestSpec; creator: Creator };
export function workPlan(creators: Creator[], criteria: SearchCriteria) {
  const tasks: WorkTask[] = [], seen = new Set<string>();
  const count = new Map<string, number>();
  for (const c of creators) {
    const spec = creatorWorks(c);
    if (!spec || c.followers == null || c.followers > criteria.maxFollowers) continue;
    const key = spec.job + ':' + spec.target;
    const n = count.get(c.platform) || 0;
    if (seen.has(key) || n >= authorsPerPlatform) continue;
    count.set(c.platform, n + 1);
    seen.add(key);
    const author = { id: c.id, handle: c.handle, followers: c.followers };
    tasks.push({ creator: c, request: { ...spec, criteria: { ...criteria, author } } });
  }
  return tasks;
}

export function sameCriteria(a?: SearchCriteria, b?: SearchCriteria) {
  return a === b || (!!a && !!b && a.maxFollowers === b.maxFollowers && a.minMultiple === b.minMultiple &&
    a.author?.id === b.author?.id && a.author?.handle === b.author?.handle &&
    a.author?.followers === b.author?.followers);
}

// Count on unrounded views / actual followers. Never multiply by the cap,
// substitute account-average views, or discard the raw page from the cache.
export function selectionStats(items: OutlierItem[], criteria: SearchCriteria): SearchCounts {
  const counts = { matched: 0, excluded: 0, unknown: 0 };
  for (const item of items) {
    const r = criteria.author && item.platform !== 'reddit' && item.platform !== 'x'
      ? attachCreator(item, { ...criteria.author, platform: item.platform, name: '', url: '' }) : item;
    const value = ratio(r);
    if ((r.followers != null && r.followers > criteria.maxFollowers) ||
        (value !== null && criteria.minMultiple !== null && value < criteria.minMultiple)) counts.excluded++;
    else if (r.followers == null || (criteria.minMultiple !== null && value === null)) counts.unknown++;
    else counts.matched++;
  }
  return counts;
}
