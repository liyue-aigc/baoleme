import {
  isPaid, isSocialPaid, labels, platformOf,
  type Job, type Creator, type OutlierItem, type RequestSpec, type PaidJob,
} from './model';

export type Unfinished = { request: RequestSpec; row?: OutlierItem; creator?: Creator };
export type Alternative = { request: RequestSpec & { job: PaidJob }; row?: OutlierItem; creator?: Creator };

// Only translate an unfinished free action. Never attach consent or submit a run here.
export function alternative({ request, row, creator }: Unfinished): Alternative | undefined {
  if (isPaid(request.job) || (row && row.platform !== platformOf(request.job))) return;
  const thresholds = request.criteria ? { criteria: request.criteria } : {};
  if (request.job === 'x.index')
    return { request: { ...thresholds, job: 'x.search', target: request.target, take: 20 } };
  if (request.job === 'x.publicprofile')
    return { request: { job: 'x.profile', target: request.target }, row };
  if (request.job === 'x.replies') {
    const target = row?.url || request.target;
    if (!/^https:\/\/(?:(?:www|mobile)\.)?(?:x\.com|twitter\.com)\/(?:[A-Za-z0-9_]+|i\/web)\/status\/[0-9]+\/?(?:[?#].*)?$/.test(target)) return;
    return { request: { job: 'x.comments', target }, row };
  }
  const job = request.job.replace('.', '.paid.') as Job;
  if (!Object.hasOwn(labels, job) || !isSocialPaid(job)) return;
  let target = request.target;
  if (job === 'tiktok.paid.comments' || job === 'tiktok.paid.transcript') {
    const url = row?.url.split(/[?#]/)[0] || '';
    const handle = row?.handle.replace(/^@/, '') || '';
    if (/^https:\/\/(?:www\.)?tiktok\.com\/@[\w.-]+\/video\/\d{5,24}\/?$/.test(url)) target = url;
    else if (/^[\w.-]+$/.test(handle) && /^\d{5,24}$/.test(target))
      target = 'https://www.tiktok.com/@' + handle + '/video/' + target;
    else return;
  }
  if (job === 'reddit.paid.post' || job === 'reddit.paid.comments')
    target = (row?.id || target).replace(/^t3_/, '');
  return { request: { ...thresholds, job, target, ...(request.newest ? { newest: true as const } : {}) }, row, ...(creator ? {creator} : {}) };
}
