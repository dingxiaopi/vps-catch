import type { Deal } from '../db';
import type { Cycle, Region } from './dict';
import { applyFilters, parseFilters, type Match } from './filter';
import { annualCny, type Rates } from './format';

export type Offer = { region: '' | Region; cpu: number; ram: number; cycle: Cycle; year: number };
export type Verdict = 'thin' | 'low' | 'fair' | 'high';
/** 少于这么多款就不下结论 */
export const ENOUGH = 4;

/**
 * 拿一条报价和在售套餐比：同地区、配置不低于它、近 7 天核验有货，每款取最低的折合年价。
 * same 只算同付款周期的，all 不限周期。结论看不限周期的样本，避免同周期只有一两款时说不出话。
 */
export function evaluate(deals: Deal[], offer: Offer, rates: Rates) {
  const filters = parseFilters({ region: offer.region, ram: String(offer.ram), cpu: String(offer.cpu), stock: '1' });
  const all = applyFilters(deals, filters, rates);
  const same = applyFilters(deals.map((d) => ({ ...d, plans: d.plans.filter((p) => p.cycle === offer.cycle) })), filters, rates);
  const cheaper = (list: Match[]) => list.filter((m) => annualCny(m.plan, rates) < offer.year - 0.005).length;
  const below = cheaper(all), share = all.length ? below / all.length : 0;
  const verdict: Verdict = all.length < ENOUGH ? 'thin' : share <= 0.25 ? 'low' : share <= 0.6 ? 'fair' : 'high';
  const middle = all.length ? annualCny(all[Math.floor((all.length - 1) / 2)]!.plan, rates) : null;
  return { all, same, below, belowSame: cheaper(same), verdict, middle };
}
