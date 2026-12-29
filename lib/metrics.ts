import { tr } from './i18n';
import type { OutlierItem, Baseline, Mode, Profile } from './model';

export const present = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
export function baseline(row: OutlierItem, recent: OutlierItem[]): Baseline {
  const board = row.platform === 'reddit';
  const values = [
    ...new Map(
      recent
        .filter(
          (other) =>
            other.id !== row.id &&
            (board
              ? other.board?.toLowerCase() === row.board?.toLowerCase()
              : !other.handle || !row.handle || other.handle.toLowerCase() === row.handle.toLowerCase()),
        )
        .map((x) => [x.id, board ? x.likes : x.views]),
    ).values(),
  ]
    .filter(present)
    .sort((a, b) => a - b);
  const n = values.length;
  const result = board
    ? values.reduce((s, x) => s + x, 0) / n
    : (values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2;
  return { size: n, method: board ? 'mean' : 'median', value: n >= 3 && result > 0 ? result : null };
}
export function withProfile(row: OutlierItem, p: Profile) {
  return {
    ...row,
    followers: p.followers ?? row.followers,
    name: p.name || row.name,
    handle: p.handle || row.handle,
  };
}
export function metric(row: OutlierItem, mode: Mode) {
  const board = row.platform === 'reddit';
  const within48 =
    !!row.postedAt &&
    row.fetchedAt - Date.parse(row.postedAt) >= 0 &&
    row.fetchedAt - Date.parse(row.postedAt) <= 48 * 3600e3;
  const denominator = board || mode === 'median' ? row.baseline?.value : row.followers;
  const numerator = board ? row.likes : row.views;
  const ratio =
    present(denominator) && denominator > 0 && present(numerator) && (!board || within48)
      ? numerator / denominator
      : null;
  const interactions = [row.likes, row.comments, row.shares].filter(present);
  const rate =
    !board && row.views && row.views > 0 && interactions.length
      ? interactions.reduce((s, x) => s + x, 0) / row.views
      : null;
  const label = board
    ? tr("板块均分")
    : mode === 'median'
      ? tr("历史中位数")
      : row.kind === 'video'
        ? tr("播 / 粉")
        : tr("浏览 / 粉");
  return { ratio, rate, label, within48 };
}
export type Filters = {
  mode: Mode;
  cap: number;
  multiple: number;
  sort: 'ratio' | 'recent' | 'volume' | 'rate';
};
export function classify(row: OutlierItem, f: Filters) {
  const m = metric(row, f.mode);
  if (row.platform === 'reddit') {
    if (row.postedAt && !m.within48) return 'miss';
  } else {
    if (missing(row).length) return 'unknown';
    if (row.followers !== null && row.followers > f.cap) return 'miss';
    if (row.followers === null) return 'unknown';
  }
  return m.ratio === null ? 'unknown' : m.ratio >= f.multiple ? 'hit' : 'miss';
}
export function sortRows(rows: OutlierItem[], f: Filters) {
  function score(r: OutlierItem) {
    switch (f.sort) {
      case 'volume':
        return r.views ?? r.likes ?? -Infinity;
      case 'recent':
        return r.postedAt ? Date.parse(r.postedAt) : -Infinity;
      case 'rate':
        return metric(r, f.mode).rate ?? -Infinity;
      default:
        return metric(r, f.mode).ratio ?? -Infinity;
    }
  }
  return rows
    .slice()
    .sort((a, b) => score(b) - score(a) || (b.views ?? b.likes ?? 0) - (a.views ?? a.likes ?? 0));
}

export function missing(r: OutlierItem) {
  if (r.platform === 'reddit') return [];
  const fields: string[] = [];
  if (!present(r.followers) || r.followers < 1) fields.push(r.followers === 0 ? tr("粉丝数为零") : tr("缺粉丝数"));
  if (!present(r.views) || r.views < 0) fields.push(r.kind === 'video' ? tr("缺播放量") : tr("缺浏览量"));
  return fields;
}
export const ratio = (r: OutlierItem) =>
  r.platform === 'reddit' || missing(r).length ? null : r.views! / r.followers!;
export function relax(items: OutlierItem[], cap: number, min: number) {
  const best = items
    .filter((r) => r.followers !== null && r.followers <= cap)
    .reduce((n, r) => Math.max(n, ratio(r) ?? 0), 0);
  return best >= 1 && best < min ? Math.floor(best) : null;
}
