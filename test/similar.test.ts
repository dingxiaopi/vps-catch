import { describe, expect, it } from 'vitest';
import type { Deal, Plan, Quote } from '../src/db';
import { totalCny } from '../src/lib/cost';
import { now } from '../src/lib/format';
import { priceStats } from '../src/lib/history';
import { alternatives, breakeven } from '../src/lib/similar';
import { shortNames } from '../src/views/deal';

const rates = { USD: 1, CNY: 7 };
let id = 0;
const plan = (o: Partial<Plan> = {}) => ({ id: ++id, name: 'x', cpu: 1, ram_mb: 1024, disk_gb: 20, traffic_gb: 1000, port_mbps: 100, price_cents: 1000, currency: 'USD', cycle: 'monthly', stock: 'in_stock', checked_at: now(), ...o }) as unknown as Plan;
const deal = (plans: Plan[], o: Partial<Deal> = {}) => ({ id: ++id, title: '日本 VPS', slug: `d${id}`, regions: ['japan'], routes: [], renewal: 'unknown', plans, ...o }) as unknown as Deal;

describe('详情页推荐', () => {
  const base = plan(), mine = deal([base]);
  const run = (others: Deal[], b = base, d = mine) => { const r = alternatives([d, ...others], d, b, rates); return [r.cheaper, r.better, r.near].map((x) => x.map((y) => y.deal.id)); };

  it('更便宜的：每一项配置都不能更低', () => {
    const good = deal([plan({ price_cents: 800 })]);
    const lessDisk = deal([plan({ price_cents: 700, disk_gb: 10 })]);
    const unknownDisk = deal([plan({ price_cents: 700, disk_gb: null })]);
    const [cheaper] = run([good, lessDisk, unknownDisk]);
    expect(cheaper).toEqual([good.id]);
  });
  it('配置更高的：内存或核心多一半，价格最多高 5%，说明高在哪里', () => {
    const rich = deal([plan({ price_cents: 1050, ram_mb: 2048, traffic_gb: -1 })]);
    const pricey = deal([plan({ price_cents: 1100, ram_mb: 4096 })]);
    const r = alternatives([mine, rich, pricey], mine, base, rates);
    expect(r.better.map((x) => x.deal.id)).toEqual([rich.id]);
    expect(r.better[0]!.more).toEqual(['内存 1G → 2G', '流量 1 TB → 不限流量']);
    expect(r.cheaper).toEqual([]);
  });
  it('其他地区、其他线路、共享 IP、缺货和过期的都不推荐', () => {
    const cheap = { price_cents: 500 };
    expect(run([
      deal([plan(cheap)], { regions: ['us'] }), deal([plan(cheap)], { routes: ['cn2gia'] }), deal([plan(cheap)], { routes: ['nat'] }),
      deal([plan({ ...cheap, stock: 'out_of_stock' })]), deal([plan({ ...cheap, checked_at: now() - 8 * 86400 })]),
    ])).toEqual([[], [], []]);
  });
  it('贵好几倍的不算相近', () => expect(run([deal([plan({ price_cents: 5000 })])])).toEqual([[], [], []]));
  it('同一款只出现一次；没写核心和内存时不比较高低', () => {
    const both = deal([plan({ price_cents: 500, ram_mb: 4096 })]);
    expect(run([both]).flat()).toEqual([both.id]);
    const blank = plan({ cpu: null, ram_mb: null });
    expect(run([both], blank, deal([blank]))).toEqual([[], [], [both.id]]);
  });
});

describe('价格统计', () => {
  const at = Date.UTC(2027, 0, 31, 4) / 1000, DAY = 86400;
  const q = (daysAgo: number, cents: number, stock = 'in_stock', offset = 0) => ({ plan_id: 1, at: at - daysAgo * DAY + offset, price_cents: cents, stock }) as Quote;
  it('每天只算最后一次有货报价，日内出现过的低价仍算最低', () => {
    const s = priceStats([q(0, 900), q(1, 1000), q(1, 600, 'in_stock', -3600), q(2, 100, 'out_of_stock'), q(40, 1200)], at);
    expect(s.samples.map((x) => x.cents)).toEqual([1200, 1000, 900]);
    expect(s.d30).toEqual({ days: 2, low: 900, avg: 950 });
    expect(s.d90).toMatchObject({ days: 3, low: 900 });
    expect(s.lowest?.cents).toBe(600);
  });
  it('没有记录时什么都不编', () => expect(priceStats([], at)).toEqual({ samples: [], since: null, d30: null, d90: null, lowest: null }));
});

it('多年费用按扣款次数算，续费价未知时不猜', () => {
  const yearly = plan({ cycle: 'yearly', price_cents: 1000 });
  expect(totalCny({ renewal: 'unknown' }, yearly, 1, rates)).toBe(70);
  expect(totalCny({ renewal: 'unknown' }, yearly, 2, rates)).toBeNull();
  expect(totalCny({ renewal: 'same' }, yearly, 2, rates)).toBe(140);
  expect(totalCny({ renewal: 'unknown' }, plan({ cycle: 'yearly', price_cents: 1000, renewal_cents: 3000 }), 2, rates)).toBe(280);
  expect(totalCny({ renewal: 'unknown' }, plan({ cycle: 'triennial', price_cents: 5000 }), 2, rates)).toBe(350);
});

it('型号去掉共同开头，剩不下内容就用全名', () => {
  expect(shortNames(['Japan Standard - SMALL', 'Japan Standard - MINI'])).toEqual(['SMALL', 'MINI']);
  expect(shortNames(['HGCLR-A', 'HGCLR-B'])).toEqual(['A', 'B']);
  expect(shortNames(['BF26-1', 'BF26-12'])).toEqual(['1', '12']);
  expect(shortNames(['Same', 'Same'])).toEqual(['Same', 'Same']);
  expect(shortNames(['只有一档'])).toEqual(['只有一档']);
});

describe('续费底线', () => {
  it('换成最便宜的同配置要多少钱，续费就最多接受多少', () => {
    const mine = deal([plan({ price_cents: 1000 })]), rival = deal([plan({ price_cents: 1500 }), plan({ price_cents: 1200, ram_mb: 512 })]), base = mine.plans[0]!;
    expect(breakeven([mine, rival], mine, base, rates)).toMatchObject({ cents: 1500, rise: 50, deal: { id: rival.id } });
  });
  it('续费价已知、现在就有更便宜的、对方缺货时不说', () => {
    const base = plan({ price_cents: 1000 }), mine = deal([base]);
    expect(breakeven([mine, deal([plan({ price_cents: 1500 })])], { ...mine, renewal: 'same' }, base, rates)).toBeNull();
    expect(breakeven([mine, deal([plan({ price_cents: 900 })])], mine, base, rates)).toBeNull();
    expect(breakeven([mine, deal([plan({ price_cents: 1500, stock: 'out_of_stock' })])], mine, base, rates)).toBeNull();
  });
  it('替代品贵到三倍以上就不拿来当底线', () => {
    const base = plan({ price_cents: 1000 }), mine = deal([base]);
    expect(breakeven([mine, deal([plan({ price_cents: 3100 })])], mine, base, rates)).toBeNull();
  });
});
