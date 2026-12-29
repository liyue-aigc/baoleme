import { tr } from './i18n';
import { isPaid, type Entry } from './model';

export const HOUR = 3600000,
  DAY = 24 * HOUR;
export type Budget = {
  hour: number;
  day: number;
  overall: number;
  overallSynced: boolean;
  remaining: number;
  until: number;
  siteLimited: boolean;
  reason: string;
  hourSynced: boolean;
  daySynced: boolean;
};
export function budget(entries: Entry[], now = Date.now()): Budget {
  const hourStart = Math.floor(now / HOUR) * HOUR,
    dayStart = Math.floor(now / DAY) * DAY;
  let siteLimited = false;
  let until = 0,
    reason = '';
  const counter = () => ({ local: 0, observed: 0, pending: 0, synced: false });
  const all = counter();
  const daily = counter(),
    hours = new Map<number, ReturnType<typeof counter>>();
  function account(c: ReturnType<typeof counter>, e: Entry, limit: number) {
    const q = e.quota;
    if (e.chargedSlot) c.local++;
    if (q?.limit === limit && q.remaining !== undefined) {
      c.observed = Math.max(c.observed, limit - q.remaining);
      c.synced = true;
    } else if (e.chargedSlot && e.state === 'pending' && !e.runId) c.pending++;
  }
  // The upstream total already includes this client's calls. Responses can arrive out of order.
  const used = (c: ReturnType<typeof counter>) => Math.max(c.local, c.observed + c.pending);
  const pause = (time: number, why: string) => {
    if (time > until && time > now) {
      until = time;
      reason = why;
    }
  };
  for (const e of entries) {
    if (isPaid(e.job)) continue;
    const q = e.quota;
    if (e.at >= dayStart) {
      const bucket = Math.floor(e.at / HOUR) * HOUR;
      const c = hours.get(bucket) ?? counter();
      account(c, e, 50);
      hours.set(bucket, c);
      account(daily, e, 200);
      account(all, e, 300);
    }
    if (!q) continue;
    const at = e.at + e.duration;
    if (q.siteLimited && at + (q.retryAfter || 0) * 1000 > now) siteLimited = true;
    if (q.retryAfter) pause(at + q.retryAfter * 1000, tr("请求已限流"));
    if (q.remaining === undefined) continue;
    const reset = q.reset === undefined ? null : e.at + q.reset * 1000;
    if (q.remaining === 0 && reset && ![50, 200].includes(q.limit ?? 0)) pause(reset, tr("共享额度已用完"));
  }
  const current = hours.get(hourStart) ?? counter();
  const hour = used(current);
  const day = Math.max(
    used(daily),
    [...hours.values()].reduce((total, c) => total + used(c), 0),
  );
  const overall = Math.max(day, used(all));
  if (overall >= 300) pause(dayStart + DAY, tr("今日所有免费工具共用的 300 次额度已用完"));
  const hourSynced = current.synced,
    daySynced = daily.synced;
  if (hour >= 50) pause(hourStart + HOUR, tr("本小时 50 次免费额度已用完"));
  if (day >= 200) pause(dayStart + DAY, tr("今日 200 次免费额度已用完"));
  return {
    overall: Math.min(300, overall),
    overallSynced: all.synced,
    hour: Math.min(50, hour),
    day: Math.min(200, Math.max(day, hour)),
    remaining: until ? 0 : Math.max(0, Math.min(50 - hour, 200 - Math.max(day, hour), 300 - overall)),
    until,
    siteLimited,
    reason,
    hourSynced,
    daySynced,
  };
}
