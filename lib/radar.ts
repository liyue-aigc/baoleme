import { tr } from './i18n';
import type { Unfinished } from './continuation';
import { Engine, RequestError, errorOf, saveScan, type Call } from './browser';
import {
  type FreeJob,
  type SocialPlatform,
  platformOf,
  isPaid,
  type OutlierItem,
  type RequestSpec,
  type Scan,
  uid,
  localDay,
  platforms,
  labels,
} from './model';
import { baseline, withProfile, ratio } from './metrics';
export const presets = ['AI 视频', 'AI 绘画', '独立开发', 'AI Agent'];
export const freeOrder = ['tiktok', 'youtube', 'reddit'] as const;
export function requirements(row: OutlierItem): RequestSpec[] {
  const p = row.platform;
  if (p === 'reddit') return row.board ? [{ job: 'reddit.board', target: row.board }] : [];
  if (p === 'xhs' || p === 'douyin') {
    const result: RequestSpec[] = [];
    if (p === 'xhs' && row.authorId && row.followers == null)
      result.push({ job: 'xhs.profile', target: row.authorId });
    if (row.url && !row.detail && (p === 'xhs' || row.kind === 'video'))
      result.push({ job: p === 'xhs' ? 'xhs.note' : 'douyin.video', target: row.url });
    return result;
  }
  const target = p === 'youtube' ? row.authorId || row.handle : row.handle;
  const tasks: RequestSpec[] = [];
  if (target) {
    if (row.followers == null)
      tasks.push({
        job: p === 'x' ? 'x.publicprofile' : p === 'youtube' ? 'youtube.profile' : 'tiktok.profile',
        target,
      });
    if (!row.baseline)
      tasks.push({
        job: p === 'x' ? 'x.history' : p === 'youtube' ? 'youtube.history' : 'tiktok.history',
        target,
      });
  }
  if (
    p !== 'x' &&
    !row.detail &&
    (!row.postedAt || row.views == null || row.likes == null || row.comments === null)
  )
    tasks.push({ job: p === 'youtube' ? 'youtube.video' : 'tiktok.video', target: row.id });
  return tasks;
}
export function applyData(row: OutlierItem, s: RequestSpec, data: Call['result']): OutlierItem {
  if (data.profile) return withProfile(row, data.profile);
  if (data.transcript) return { ...row, transcript: data.transcript, fullText: data.fullText };
  if (data.comments) return { ...row, remarks: data.comments };
  if (s.job.endsWith('history') || s.job.endsWith('.board'))
    return { ...row, baseline: baseline(row, data.items ?? []) };
  const detail = data.items?.find((r) => r.id === row.id);
  if (detail)
    return {
      ...row,
      ...detail,
      keyword: row.keyword,
      followers: detail.followers ?? row.followers,
      views: detail.views ?? row.views,
      likes: detail.likes ?? row.likes,
      shares: detail.shares ?? row.shares,
      handle: detail.handle || row.handle,
      authorId: detail.authorId || row.authorId,
      comments: detail.comments ?? row.comments,
      thumbnail: detail.thumbnail ?? row.thumbnail,
      title: detail.title || row.title,
      text: detail.text || row.text,
      url: detail.url || row.url,
      keywords: row.keywords,
      baseline: row.baseline,
      remarks: row.remarks,
      transcript: row.transcript,
      fullText: row.fullText,
    };
  return row;
}
export function priority(items: OutlierItem[]) {
  const weight = (r: OutlierItem) => {
    const hours = r.postedAt ? (Date.now() - Date.parse(r.postedAt)) / 3600000 : 24;
    return Math.max(0, r.views ?? r.likes ?? 0) / Math.pow(12 + Math.max(0, hours), 0.7);
  };
  const pools = freeOrder.map((p) =>
    items
      .filter(
        (r) =>
          r.platform === p &&
          (p !== 'reddit' || (r.postedAt && r.fetchedAt - Date.parse(r.postedAt) <= 48 * 3600000)),
      )
      .sort((a, b) => weight(b) - weight(a)),
  );
  // Split scarce profile lookups across the reach distribution. A high view
  // count is useful for ranking a post, but cannot identify a small account.
  for (const rows of pools) {
    if (rows.length < 3 || rows[0].platform === 'reddit') continue;
    const middle = Math.ceil(rows.length / 2);
    const high = rows.slice(0, middle), rest = rows.slice(middle);
    rows.length = 0;
    for (let i = 0; i < high.length; i++) {
      rows.push(high[i]);
      if (rest[i]) rows.push(rest[i]);
    }
  }
  const arranged: OutlierItem[] = [];
  for (let i = 0; i < Math.max(...pools.map((p) => p.length)); i++)
    for (const pool of pools) if (pool[i]) arranged.push(pool[i]);
  return arranged;
}
export type Progress = { text: string; used: number; max: number; cached: number; found: number };
type Settings = {
  engine: Engine;
  keywords: string[];
  plan?: number;
  includeIndex?: boolean;
  newest?: boolean;
  platform?: SocialPlatform | 'all';
  cap?: number;
  min?: number;
  stop: () => boolean;
  progress: (p: Progress) => void;
  onSave: (s: Scan) => void;
};
export async function scan({
  engine,
  keywords,
  plan,
  stop,
  progress,
  onSave,
  cap = 10000,
  min = 10,
  includeIndex = false,
  newest = false,
  platform = 'all',
}: Settings) {
  const { remaining, siteLimited } = await engine.available();
  const selected: readonly SocialPlatform[] = platform === 'all' ? freeOrder : [platform];
  const belongs = (s: RequestSpec) => {
    const source = platformOf(s.job);
    return !isPaid(s.job) && (includeIndex ? source === 'x' : selected.some((p) => source === p));
  };
  const max = Math.min(remaining, plan || 50);
  const skipped: Unfinished[] = [];
  let exhausted = !remaining;
  const offset = keywords.length ? Math.floor(Date.now() / 3600000) % keywords.length : 0;
  const rotating = keywords.slice(offset).concat(keywords.slice(0, offset));
  const scan: Scan = {
    id: crypto.randomUUID(),
    day: localDay(),
    at: Date.now(),
    scope: engine.scope,
    keywords,
    ...(platform !== 'reddit' ? { criteria: { maxFollowers: cap, minMultiple: min } } : {}),
    kind: 'free',
    items: [],
    calls: 0,
    reused: 0,
    complete: false,
  };
  const items = new Map<string, OutlierItem>(),
    failed = new Set<string>();
  const queued = new Map<string, Promise<Call['result'] | undefined>>();
  let warnings = 0,
    latest = '',
    halt = '';
  const sync = async () => {
    if (!items.size) return;
    const copy = { ...scan, items: [...items.values()] };
    await saveScan(copy);
    onSave(copy);
  };
  // Requests within a phase share three workers. Await all active tasks even after a pause.
  async function pool<T>(tasks: T[], process: (t: T) => Promise<void>) {
    let cursor = 0;
    async function worker() {
      while (cursor < tasks.length && !stop() && !halt) {
        const task = tasks[cursor++];
        try {
          await process(task);
        } catch (err) {
          halt = errorOf(err);
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(tasks.length, 3) }, worker));
  }
  async function fetchFree(s: RequestSpec, row?: OutlierItem) {
    if (!belongs(s) || (row && platformOf(s.job) !== row.platform)) return;
    if (scan.criteria && !s.job.startsWith('reddit.') &&
        (s.job.endsWith('.search') || s.job === 'x.index' || s.job.endsWith('.history')))
      s = { ...s, criteria: scan.criteria };
    const defer = () => {
      if (!siteLimited) skipped.push({ request: s, row });
    };
    const job = s.job as FreeJob;
    const key = job + ':' + s.target;
    if (stop() || halt || failed.has(key)) return;
    const current = queued.get(key);
    if (current) {
      const hit = await current;
      if (hit) scan.reused++;
      return hit;
    }
    const request = async () => {
      const cached = await engine.cached(s);
      if (cached) {
        scan.reused++;
        return cached;
      }
      // Reserve synchronously after the final await so no worker can overrun the plan.
      if (halt || stop()) return;
      if (exhausted || scan.calls >= max) {
        // A smaller per-scan plan is not an exhausted free allowance.
        if (exhausted || scan.calls >= remaining) {
          exhausted = true;
          defer();
        }
        return;
      }
      scan.calls++;
      const p = job.split('.')[0] as keyof typeof platforms;
      const purpose = job.endsWith('.search')
        ? tr("正在检索 ") + platforms[p] + ' · ' + s.target
        : tr("正在补全 ") + platforms[p] + ' ' + labels[job] + ' · ' + s.target;
      progress({ text: purpose, max, used: scan.calls, cached: scan.reused, found: items.size });
      try {
        const res = await engine.execute(s);
        if (res.cached) {
          scan.reused++;
          scan.calls--;
        } else scan.updatedAt = Date.now();
        return res.result;
      } catch (err) {
        failed.add(key);
        if (err instanceof RequestError && err.switchable) {
          exhausted = true;
          defer();
          return;
        }
        warnings++;
        latest = errorOf(err);
        if (
          !(err instanceof RequestError) ||
          [0, 401, 402, 403, 409, 429].includes(err.http) ||
          err.http >= 500
        )
          halt = latest;
      }
    };
    const result = request();
    queued.set(key, result);
    return result;
  }
  try {
    const work: RequestSpec[] = includeIndex
      ? rotating.map((target) => ({ job: 'x.index' as const, target }))
      : rotating.flatMap((q) => selected.map((p) => ({
          job: (p + '.search') as FreeJob, target: q,
          ...(p === 'tiktok' && newest ? { newest: true as const } : {}),
        })));
    await pool(work, async (task) => {
      const result = await fetchFree(task);
      if (result?.items?.length) {
        for (const item of result.items) {
          if (item.platform !== platformOf(task.job)) continue;
          const old = items.get(uid(item));
          items.set(uid(item), {
            ...item,
            keyword: task.target,
            keywords: [...new Set([...(old?.keywords || []), task.target])],
          });
        }
        await sync();
      }
    });
    const list = includeIndex
      ? [...items.values()]
      : priority([...items.values()]).filter((r) => r.platform !== 'reddit');
    const runPhase = async (rows: OutlierItem[], tasks: (r: OutlierItem) => RequestSpec[]) => {
      await pool(rows, async (item) => {
        let row = items.get(uid(item))!;
        for (const task of tasks(row)) {
          if (!['youtube', 'tiktok'].includes(row.platform) && task.job !== 'x.publicprofile') continue;
          const data = await fetchFree(task, row);
          if (data) {
            row = applyData(row, task, data);
            items.set(uid(row), row);
            await sync();
          }
        }
      });
    };
    // Use the first pass to compare creators. Reserve some calls for the strongest openings.
    const reserve = max >= 10 ? Math.min(5, Math.floor(max / 6)) : 0;
    await runPhase(list, (r) =>
      requirements(r).filter((t) => t.job.endsWith('profile') && scan.calls < max - reserve),
    );
    const top = [...items.values()]
      .filter((r) => (r.platform === 'tiktok' || r.platform === 'youtube') && r.kind === 'video' && (r.followers ?? Infinity) <= cap && (ratio(r) ?? -1) >= min)
      .sort((a, b) => ratio(b)! - ratio(a)!);
    await runPhase(top, (r) => [
      { job: r.platform === 'youtube' ? 'youtube.transcript' : 'tiktok.transcript', target: r.id },
    ]);
    await runPhase(list, (r) =>
      requirements(r).filter((t) => t.job.endsWith('profile') || t.job.endsWith('.video')),
    );
    await runPhase(list, (r) =>
      requirements(r).filter((t) => t.job === 'youtube.history' || t.job === 'tiktok.history'),
    );
    scan.complete = !stop() && !halt && !skipped.length;
    scan.items = [...items.values()];
    await sync();
    return {
      scan,
      skipped: stop() || halt ? [] : skipped.map(({ request, row }) =>
        ({ request, row: row && items.get(uid(row)) })),
      message:
        (stop() ? tr("已暂停，保留现有结果。") : halt ? halt + ' ' :
          skipped.length ? tr("免费更新已暂停。") : tr("扫描完成。")) +
        tr('共 {0} 条样本，执行 {1} 次，复用 {2} 次。', items.size, scan.calls, scan.reused) +
        (warnings ? ' ' + warnings + tr(" 个接口未返回内容。") + (halt ? '' : latest) : ''),
    };
  } finally {
    progress({ text: '', max, used: scan.calls, cached: scan.reused, found: items.size });
  }
}
