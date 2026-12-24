import type { Deal } from '../db';
import type { Region } from './dict';
import { METRICS, offers, type Line, type Offer } from './market';
import type { Rates } from './format';

/** 对比单最多放 4 档，一窝也就最多 4 台 */
export const MOST = 4;
export type Rung = { ram: number; year: number; picks: Offer[]; /** 允许几台放在同一家时的合计 */ loose: number };

/** 每个地区各选一台，商家互不重复，合计最低。lists 按地区分，每家只留最便宜的一档 */
function cheapest(lists: Offer[][]): { year: number; picks: Offer[] } | null {
  let best: { year: number; picks: Offer[] } | null = null;
  const walk = (i: number, picks: Offer[], year: number) => {
    if (best && year >= best.year) return;
    if (i === lists.length) { best = { year, picks }; return; }
    for (const x of lists[i]!) if (!picks.some((p) => p.deal.provider_id === x.deal.provider_id)) walk(i + 1, [...picks, x], year + x.year);
  };
  walk(0, [], 0);
  return best;
}

/**
 * 几个地区各来一台，分散在不同商家，从小内存到大内存，每一级最少要花多少。
 * 每个地区只需要看最便宜的几家：别的地区最多占掉“地区数 - 1”家，再往后的不可能更省。
 */
export function flock(deals: Deal[], regions: Region[], line: Line | '', rates: Rates): Rung[] {
  const pools = regions.map((r) => offers(deals, rates, r, line).sort((a, b) => a.year - b.year));
  const rungs = METRICS.ram.bands.flatMap((ram): Rung[] => {
    const lists = pools.map((pool) => {
      const shops = new Map<number, Offer>();
      for (const x of pool) if (x.plan.ram_mb! >= ram && !shops.has(x.deal.provider_id)) shops.set(x.deal.provider_id, x);
      return [...shops.values()].slice(0, regions.length);
    });
    if (lists.some((l) => !l.length)) return [];
    const best = cheapest(lists);
    return best ? [{ ram: Math.min(...best.picks.map((x) => x.plan.ram_mb!)), ...best, loose: lists.reduce((n, l) => n + l[0]!.year, 0) }] : [];
  });
  // 加内存不加钱的，只留内存大的那一级
  return rungs.filter((r, i) => !rungs[i + 1] || rungs[i + 1]!.year > r.year + 0.005);
}
