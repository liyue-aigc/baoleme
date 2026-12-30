import { sameCriteria } from './creators';
import { isCreatorSearch, isCreatorSource } from './creators';
import { tr } from './i18n';
import { appPath } from './path';
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  isPaid,
  socialOriginal,
  localDay,
  stamp,
  usd,
  type Entry,
  type Scan,
  type Payload,
  type Consent,
  type RequestSpec,
  type Quote,
  type PaidJob,
  type RunResult,
  type QuotaHeaders,
} from './model';
import { budget, DAY, HOUR } from './quota';

export const keySlot = 'blm.key',
  scopeSlot = 'blm.workspace';
type Slot = { key: string; expires: number; data: Payload };
interface Store extends DBSchema {
  cache: { key: string; value: Slot };
  bills: { key: string; value: Entry; indexes: { scope: string } };
  scans: { key: string; value: Scan; indexes: { scope: string } };
}
let handle: Promise<IDBPDatabase<Store>> | undefined;
function db() {
  return (handle ??= openDB<Store>('baoleme-local', 1, {
    upgrade(d) {
      d.createObjectStore('cache', { keyPath: 'key' });
      d.createObjectStore('bills', { keyPath: 'id' }).createIndex('scope', 'scope');
      d.createObjectStore('scans', { keyPath: 'id' }).createIndex('scope', 'scope');
    },
  }));
}
export async function snapshot(scope: string) {
  const store = await db();
  const [entries, scans] = await Promise.all([
    store.getAllFromIndex('bills', 'scope', scope),
    store.getAllFromIndex('scans', 'scope', scope),
  ]);
  return { entries: entries.sort((a, b) => b.at - a.at), scans: scans.sort((a, b) => b.at - a.at) };
}
export async function saveScan(scan: Scan) {
  await (await db()).put('scans', scan);
}
export function session() {
  const id = sessionStorage.getItem('blm.tab') || crypto.randomUUID();
  sessionStorage.setItem('blm.tab', id);
  return id;
}
export class RequestError extends Error {
  constructor(
    msg: string,
    public http = 0,
    public quota?: QuotaHeaders,
    public switchable = false,
  ) {
    super(msg);
  }
}
export async function post<T>(
  action: string,
  body: unknown,
  key = sessionStorage.getItem(keySlot),
): Promise<T> {
  if (!key) throw new RequestError(tr("请先接入 Monid API Key。"), 401);
  let resp: Response;
  try {
    resp = await fetch(appPath('/api/monid/') + action, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'x-monid-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(133000),
    });
  } catch {
    throw new RequestError(tr("网络连接中断，请稍后核对账单。"));
  }
  const r = await resp.json().catch(() => null);
  if (!r || !resp.ok) throw new RequestError(r?.error || tr("暂时无法读取接口响应。"), resp.status, r?.quota);
  return r as T;
}
export const errorOf = (e: unknown) => (e instanceof Error ? tr(e.message) : tr("本地存储或网络操作失败。"));

function cacheKey(scope: string, s: RequestSpec) {
  const kind = socialOriginal(s.job);
  const clearDaily = kind === 'x.index' || kind.endsWith('.search') || kind === 'reddit.board';
  let target =
    (kind.startsWith('tiktok.') && (kind.endsWith('profile') || kind.endsWith('history'))) ||
    kind === 'reddit.board'
      ? s.target.toLowerCase()
      : s.target;
  if (kind === 'tiktok.comments' || kind === 'tiktok.transcript')
    target = target.match(/\/video\/(\d+)/)?.[1] || target;
  if (kind === 'reddit.comments' || kind === 'reddit.post')
    target = target.match(/\/comments\/([a-z0-9]+)/i)?.[1] || target.replace(/^t3_/, '');
  if (isCreatorSearch(s.job)) return JSON.stringify([scope, kind, target, s.minFans, s.maxFans, s.band, s.take]);
  return JSON.stringify([scope, kind, target, clearDaily ? localDay() : '', ...(s.newest ? ['newest'] : [])]);
}
async function getCache(scope: string, s: RequestSpec) {
  const store = await db();
  const key = cacheKey(scope, s);
  const hit = await store.get('cache', key);
  // An empty paid page from an earlier version must not mask a new search all day.
  if (hit && hit.expires > Date.now() && !(isPaid(s.job) && s.job.endsWith('.search') && hit.data.items?.length === 0))
    return hit.data;
  if (hit) await store.delete('cache', key);
}
export function retryTime(entries: Entry[], job: RequestSpec['job'], now = Date.now()) {
  return entries.reduce((time, b) => b.job === job && b.retryAt && b.retryAt > now
    ? Math.max(time, b.retryAt) : time, 0);
}
export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export type Call = { result: Payload; cached: boolean; received?: number; notice?: string; cost?: number | null };
export class Engine {
  constructor(
    public scope: string,
    public tab: string,
    private update: (e: Entry) => void,
  ) {}
  private checkScope() {
    if (sessionStorage.getItem(scopeSlot) !== this.scope || !sessionStorage.getItem(keySlot))
      throw new RequestError(tr("当前 Key 已改变，请重新接入。"), 401);
  }
  private async record(e: Entry) {
    await (await db()).put('bills', e);
    this.update({ ...e });
  }
  async offer(job: PaidJob): Promise<Quote> {
    this.checkScope();
    const e: Entry = {
      scope: this.scope,
      id: crypto.randomUUID(),
      session: this.tab,
      job,
      target: tr("目录检索与查价"),
      at: Date.now(),
      duration: 0,
      state: 'quoted',
      cost: 0,
    };
    try {
      const data = await post<{ quote: Quote }>('quote', { job });
      e.endpoint = data.quote.endpoint;
      return data.quote;
    } catch (err) {
      e.error = errorOf(err);
      e.state = 'rejected';
      throw err;
    } finally {
      e.duration = Date.now() - e.at;
      await this.record(e);
    }
  }
  cached(s: RequestSpec) {
    return getCache(this.scope, s);
  }
  async available() {
    return budget(await (await db()).getAllFromIndex('bills', 'scope', this.scope));
  }
  async execute(s: RequestSpec, consent?: Consent, original?: Entry): Promise<Call> {
    const lock = 'blm:request:' + cacheKey(this.scope, s);
    const clip = (p: Payload) => (s.take && p.items ? { ...p, items: p.items.slice(0, s.take) } : p);
    const go = async () => {
      this.checkScope();
      if (
        original?.scope &&
        (original.scope !== this.scope ||
          original.job !== s.job ||
          original.target !== s.target || !sameCriteria(original.criteria, s.criteria) ||
          original.minFans !== s.minFans || original.maxFans !== s.maxFans || original.band !== s.band ||
          original.take !== s.take || original.newest !== s.newest)
      )
        throw new RequestError(tr("原任务不匹配。"), 409);
      if (!original) {
        const data = await this.cached(s);
        if (data) return { result: clip(data), cached: true, received: data.creators?.length ?? data.items?.length };
      }
      const poll = !!original?.runId;
      if (!poll) {
        if (original && Date.now() - original.at > 6.99 * DAY)
          throw new RequestError(tr("已超过安全重试时间，请在 Monid 控制台核对原任务。"), 409);
        if (isPaid(s.job) && !consent) throw new RequestError(tr("需要单独确认付费。"), 409);
      }
      const id = original?.id ?? 'blm-' + crypto.randomUUID();
      const e: Entry = original
        ? { ...original }
        : {
            ...s,
            id,
            at: Date.now(),
            scope: this.scope,
            session: this.tab,
            duration: 0,
            state: 'pending',
            cost: null,
            endpoint: consent?.quote.endpoint,
            chargedSlot: !isPaid(s.job),
          };
      // A short read/write transaction reserves the slot across tabs before any HTTP call.
      const tx = (await db()).transaction('bills', 'readwrite');
      if (!original) {
        const all = await tx.store.index('scope').getAll(this.scope);
        if (
          all.some(
            (b) =>
              ['pending', 'uncertain'].includes(b.state) &&
              cacheKey(this.scope, b) === cacheKey(this.scope, s) &&
              Date.now() - b.at < 7 * DAY,
          )
        ) {
          throw new RequestError(tr("相同请求尚未核清，请先在费用账单中查看。"), 409);
        }
        const retry = retryTime(all, s.job);
        if (retry) throw new RequestError(tr("请在 {0} 后重试此接口。", stamp(retry)), 503);
        if (!isPaid(s.job)) {
          const usage = budget(all);
          if (!usage.remaining)
            throw new RequestError(tr("可用免费额度不足，已停止请求。"), 429, undefined, !usage.siteLimited);
        }
        if (
          !isPaid(s.job) &&
          all.some(
            (b) =>
              b.job === s.job &&
              b.target === s.target && b.newest === s.newest &&
              b.state === 'failed' &&
              Date.now() - b.at < 15 * 60 * 1000,
          )
        )
          throw new RequestError(tr("该请求最近失败，15 分钟内不重复提交。"), 424);
      }
      await tx.store.put(e);
      await tx.done;
      this.update({ ...e });
      let r: RunResult;
      try {
        r = poll
          ? await post<RunResult>('status', { ...s, runId: original!.runId })
          : await post<RunResult>('run', { ...s, id, consent });
        for (let i = 0; i < 30 && r.state === 'pending' && r.runId; i++) {
          e.runId = r.runId;
          e.quota = r.quota ?? e.quota;
          e.duration = Date.now() - e.at;
          e.endpoint = r.endpoint ?? e.endpoint;
          await this.record(e);
          await wait(Math.min(6000, 1500 + i * 350));
          this.checkScope();
          r = await post<RunResult>('status', { ...s, runId: r.runId });
        }
      } catch (err) {
        const known =
          err instanceof RequestError && err.http >= 400 && err.http < 500 && !e.runId && !original;
        r = {
          state: known ? 'rejected' : 'uncertain',
          cost: known ? 0 : null,
          error: errorOf(err),
          http: err instanceof RequestError ? err.http : 0,
          quota: err instanceof RequestError ? err.quota : undefined,
        };
      }
      e.duration = Date.now() - e.at;
      e.state = r.state;
      e.cost = r.cost;
      const emptySearch = isPaid(s.job) && (s.job.endsWith('.search') || isCreatorSource(s.job) ||
        s.job.endsWith('.paid.history')) && r.state === 'done' &&
        (r.payload?.creators?.length ?? r.payload?.items?.length) === 0;
      e.error = r.error || (emptySearch ? '本次搜索返回 0 条，已保留原列表。' : undefined);
      if (isPaid(s.job) && r.retryAfter) e.retryAt = Date.now() + r.retryAfter * 1000;
      e.runId = r.runId ?? e.runId;
      e.quota = r.quota && Object.keys(r.quota).length ? r.quota : e.quota;
      if (r.http === 429 || r.rateLimited)
        e.quota = {
          ...e.quota,
          retryAfter: e.quota?.retryAfter ?? (r.rateLimited ? 45 : e.quota?.reset || 60),
        };
      if (r.state === 'rejected') e.chargedSlot = false;
      e.received = r.received;
      e.selection = r.selection;
      e.endpoint = r.endpoint ?? e.endpoint;
      await this.record(e);
      if (r.state !== 'done' || !r.payload || emptySearch) {
        const error = tr(e.error || "仍在处理中，请稍后从账单查询原任务。");
        const charge = isPaid(s.job) ? tr(" 本次费用 {0}。", usd(e.cost)) : '';
        const pause = e.retryAt ? tr("请在 {0} 后重试此接口。", stamp(e.retryAt)) : '';
        // Empty pages still count toward the bill. Let a confirmed batch
        // continue with the other keywords without caching this page.
        if (emptySearch && r.payload) {
          // An empty native band is a successful paid lookup, too. Do not
          // re-buy that band when changing only the post threshold.
          if (s.criteria && isCreatorSource(s.job) && !r.error)
            await (await db()).put('cache', { key: cacheKey(this.scope, s), data: r.payload, expires: Date.now() + DAY });
          return { result: r.payload, cached: false, received: 0, notice: error + charge };
        }
        throw new RequestError(
          error + charge + pause, r.http || 0, e.quota,
          !original && !isPaid(s.job) && !e.quota?.siteLimited &&
            (r.state === 'rejected' || r.state === 'failed') && (r.http === 429 || !!r.rateLimited),
        );
      }
      const key = cacheKey(this.scope, s);
      await (
        await db()
      ).put('cache', {
        key,
        data: r.payload,
        expires: Date.now() + (!isPaid(s.job) && (s.job.endsWith('.search') || s.job === 'x.index') ? HOUR : DAY),
      });
      return { result: clip(r.payload), cached: false, received: r.received, cost: r.cost };
    };
    return navigator.locks ? navigator.locks.request(lock, go) : go();
  }
}

export type Identity = { workspace: string; scope: string };
export function startSession(key: string, identity: Identity) {
  // Assign the existing v1 workspace once without rewriting the user's IndexedDB.
  const alias = 'blm.owner.' + identity.workspace;
  if (!localStorage.getItem(alias)) localStorage.setItem(alias, identity.scope);
  const scope = localStorage.getItem(alias) === identity.scope ? identity.workspace : identity.scope;
  sessionStorage.setItem(keySlot, key);
  sessionStorage.setItem(scopeSlot, scope);
  localStorage.removeItem(keySlot);
  return scope;
}
export function endSession() {
  sessionStorage.removeItem(keySlot);
  sessionStorage.removeItem(scopeSlot);
  localStorage.removeItem(keySlot);
}
let restoring: Promise<string> | undefined;
export function restoreSession(): Promise<string> {
  // Hydration and Strict Mode can mount the workbench more than once.
  if (restoring) return restoring;
  const restore = async () => {
    const key = sessionStorage.getItem(keySlot);
    const scope = sessionStorage.getItem(scopeSlot);
    if (key && scope) return scope;
    const old = key || localStorage.getItem(keySlot);
    if (!old) return '';
    sessionStorage.setItem(keySlot, old);
    localStorage.removeItem(keySlot);
    const identity = await post<Identity>('connect', {}, old);
    return startSession(old, identity);
  };
  restoring = restore().finally(() => {
    restoring = undefined;
  });
  return restoring;
}

const favorites = () =>
  openDB('baoleme-favorites', 1, {
    upgrade(db) {
      db.createObjectStore('lists');
    },
  });
export async function savedItems(scope: string): Promise<import('./model').OutlierItem[]> {
  const d = await favorites();
  try {
    return (await d.get('lists', scope)) ?? [];
  } finally {
    d.close();
  }
}
export async function saveItems(scope: string, rows: import('./model').OutlierItem[]) {
  const d = await favorites();
  try {
    await d.put('lists', rows, scope);
  } finally {
    d.close();
  }
}
