import { tr } from './i18n';
import { fmt, type Creator, type CreatorPlatform, type FanFilter, type Job,
  type OutlierItem, type Quote, type RequestSpec } from './model';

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
