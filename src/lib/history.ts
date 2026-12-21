import type { Quote } from '../db';
import { beijingDay, now } from './format';

const DAY = 86400;
export type Sample = { day: string; at: number; cents: number };
export type Span = { days: number; low: number; avg: number };
/**
 * 一档的价格统计，全部来自已记录的报价。quotes 从新到旧，已限定同规格、同币种、同周期。
 * 每天取最后一条有货报价；没抓取或缺货的日子不补数据，只报告有几天记录。
 */
export function priceStats(quotes: Quote[], at = now()) {
  const samples: Sample[] = [...Map.groupBy(quotes.filter((q) => q.stock === 'in_stock'), (q) => beijingDay(q.at))].map(([day, list]) => ({ day, at: list[0]!.at, cents: list[0]!.price_cents })).reverse();
  const span = (days: number): Span | null => {
    const list = samples.filter((s) => s.at >= at - days * DAY).map((s) => s.cents);
    return list.length ? { days: list.length, low: Math.min(...list), avg: Math.round(list.reduce((a, b) => a + b, 0) / list.length) } : null;
  };
  // 日内短暂出现过的低价也算最低价
  const lowest = quotes.reduce<Quote | null>((best, q) => (q.stock === 'in_stock' && (!best || q.price_cents < best.price_cents) ? q : best), null);
  return { samples, since: quotes.at(-1)?.at ?? null, d30: span(30), d90: span(90), lowest: lowest && { cents: lowest.price_cents, at: lowest.at } };
}
/** 少于这么多天就不画走势图 */
export const TREND_DAYS = 3;
