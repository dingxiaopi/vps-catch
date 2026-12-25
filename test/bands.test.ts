import { expect, it } from 'vitest';
import type { Deal, Plan } from '../src/db';
import type { Match } from '../src/lib/filter';
import { priceBands } from '../src/views/market';

const rates = { USD: 1, CNY: 7 };
let id = 0;
const m = (usd: number, stock = 'in_stock') => ({ deal: {} as Deal, plan: { id: ++id, price_cents: usd * 100, currency: 'USD', cycle: 'yearly', stock } as Plan, annual: usd }) as Match;

it('价位按人民币分，不是按排序用的美元年价', () => {
  const more = Array.from({ length: 20 }, () => m(100, 'out_of_stock')), list = [m(10), m(14), m(20), m(100, 'out_of_stock'), ...more], [a, b, c, d] = list as [Match, Match, Match, Match];
  expect([...priceBands(list, list, rates)!]).toEqual([[a.plan.id, '每年 ¥100 以内 · 2 款'], [c.plan.id, '每年 ¥100 – 200 · 1 款'], [d.plan.id, '缺货 · 21 款']]);
  const quiet = m(10, 'unknown'), all = [a, ...more, quiet, ...more];
  expect(priceBands(all, [quiet], rates)?.get(quiet.plan.id)).toBe('库存不明，点进官网看 · 1 款');
  // 第二页从中间开始，也要先说明现在是哪一段
  expect([...priceBands(list, [b, c], rates)!].map(([k]) => k)).toEqual([b.plan.id, c.plan.id]);
  expect(priceBands(more, more, rates)).toBeUndefined();
  expect(priceBands([a, c], [a, c], rates)).toBeUndefined();
});
