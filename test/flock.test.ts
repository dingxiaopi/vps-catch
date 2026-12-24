import { describe, expect, it } from 'vitest';
import type { Deal, Plan } from '../src/db';
import { flock } from '../src/lib/flock';
import { now } from '../src/lib/format';

const rates = { USD: 1, CNY: 7 };
let id = 0;
const deal = (shop: number, region: string, ...plans: [year: number, ram: number][]) => {
  const n = ++id;
  return { id: n, provider_id: shop, title: 'VPS', slug: `d${n}`, regions: [region], routes: [], renewal: 'unknown', plans: plans.map(([y, g]) => ({ id: ++id, deal_id: n, name: 'x', cpu: 1, ram_mb: g * 1024, disk_gb: 20, disk_type: null, traffic_gb: 1000, port_mbps: 100, price_cents: y * 100, currency: 'CNY', cycle: 'yearly', stock: 'in_stock', checked_at: now() }) as unknown as Plan) } as unknown as Deal;
};
describe('拼一窝', () => {
  it('商家不重复，并算出不分散能省多少', () => {
    // 1 号店两地都最便宜，但只能用一次；让日本去别家更省
    const list = [deal(1, 'japan', [100, 1]), deal(1, 'hongkong', [50, 1]), deal(2, 'japan', [120, 1]), deal(3, 'hongkong', [200, 1])];
    const [r, ...rest] = flock(list, ['japan', 'hongkong'], '', rates);
    expect(rest).toEqual([]);
    expect(r).toMatchObject({ ram: 1024, year: 170, loose: 150 });
    expect(r!.picks.map((x) => x.deal.provider_id)).toEqual([2, 1]);
  });
  it('加内存不加钱的合成一级，按实际内存写', () => {
    const list = [deal(1, 'japan', [100, 2]), deal(2, 'hongkong', [100, 2], [300, 4]), deal(3, 'japan', [500, 4])];
    expect(flock(list, ['japan', 'hongkong'], '', rates).map((r) => [r.ram, r.year])).toEqual([[2048, 200], [4096, 800]]);
  });
  it('只有一家在卖，或有地区没货时拼不出来', () => {
    expect(flock([deal(1, 'japan', [1, 1]), deal(1, 'hongkong', [1, 1])], ['japan', 'hongkong'], '', rates)).toEqual([]);
    expect(flock([deal(1, 'japan', [1, 1])], ['japan', 'hongkong'], '', rates)).toEqual([]);
  });
  it('和逐个穷举的结果一致', () => {
    let seed = 7;
    const rand = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let t = 0; t < 60; t++) {
      const areas = ['japan', 'hongkong', 'germany', 'uk'] as const;
      const list = Array.from({ length: 16 }, () => deal(rand(6), areas[rand(4)]!, [20 + rand(300), 1]));
      const at = areas.map((a) => list.filter((d) => d.regions[0] === a));
      let best = Infinity;
      for (const a of at[0]!) for (const b of at[1]!) for (const c of at[2]!) for (const d of at[3]!) if (new Set([a, b, c, d].map((x) => x.provider_id)).size === 4) best = Math.min(best, [a, b, c, d].reduce((n, x) => n + x.plans[0]!.price_cents / 100, 0));
      expect(flock(list, [...areas], '', rates)[0]?.year ?? Infinity).toBeCloseTo(best);
    }
  });
});
