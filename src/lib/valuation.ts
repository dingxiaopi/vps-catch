import type { Deal } from '../db';
import { CURRENCIES, CYCLES, REGIONS, isKey, type Currency, type Cycle, type Region } from './dict';
import { applyFilters, parseFilters, type Match } from './filter';
import { annualCny, toCny, type Rates } from './format';
import { ordinary } from './highlights';

export type Offer = { region: '' | Region; cpu: number; ram: number; cycle: Cycle; year: number };
export type Verdict = 'thin' | 'low' | 'fair' | 'high';
/** 少于这么多款就不下结论 */
export const ENOUGH = 4;

/**
 * 拿一条报价和在售套餐比：同地区、配置不低于它、近 7 天核验有货，每款取最低的折合年价。
 * 共用 IP 和仅 IPv6 的便宜是因为少了东西，不拿来比。
 * same 只算同付款周期的，all 不限周期。结论看不限周期的样本，避免同周期只有一两款时说不出话。
 */
export function evaluate(every: Deal[], offer: Offer, rates: Rates) {
  const deals = every.filter(ordinary);
  const filters = parseFilters({ region: offer.region, ram: String(offer.ram), cpu: String(offer.cpu), stock: '1' });
  const all = applyFilters(deals, filters, rates);
  const same = applyFilters(deals.map((d) => ({ ...d, plans: d.plans.filter((p) => p.cycle === offer.cycle) })), filters, rates);
  const cheaper = (list: Match[]) => list.filter((m) => annualCny(m.plan, rates) < offer.year - 0.005).length;
  const below = cheaper(all), share = all.length ? below / all.length : 0;
  const verdict: Verdict = all.length < ENOUGH ? 'thin' : share <= 0.25 ? 'low' : share <= 0.6 ? 'fair' : 'high';
  const middle = all.length ? annualCny(all[Math.floor((all.length - 1) / 2)]!.plan, rates) : null;
  return { all, same, below, belowSame: cheaper(same), verdict, middle };
}

export type Quote = { region: Region | ''; cpu: number; ram: number; price: number; currency: Currency; cycle: Cycle };
/** 从网址参数读一条报价，数字不合理时 valid 为 false */
export function readQuote(q: Record<string, string | undefined>): Quote & { valid: boolean } {
  const cpu = Number(q.cpu) || 0, ram = Number(q.ram) || 0, price = Number(q.price);
  return {
    region: isKey(REGIONS, q.region) ? q.region : '', cpu, ram, price, currency: isKey(CURRENCIES, q.currency) ? q.currency : 'CNY', cycle: isKey(CYCLES, q.cycle) ? q.cycle : 'yearly',
    valid: Number.isFinite(price) && price > 0 && price <= 1e7 && ram > 0 && ram <= 100000 && cpu >= 0 && cpu <= 100000,
  };
}
export const yearOf = (o: Quote, rates: Rates) => toCny(Math.round(o.price * 100), o.currency, rates) * CYCLES[o.cycle].perYear;
