import { suits } from '../src/lib/learn';
import { describe, expect, it } from 'vitest';
import type { Deal, Plan } from '../src/db';
import { now } from '../src/lib/format';
import { floors, levels, locate, offers, standing, strength, unitPrices } from '../src/lib/market';
import { choose, spread } from '../src/lib/picker';

const rates = { USD: 1, CNY: 7 };
let id = 0;
const plan = (year: number, o: Partial<Plan> = {}) => ({ id: ++id, name: 'x', cpu: 1, ram_mb: 1024, disk_gb: 20, disk_type: null, traffic_gb: 1000, port_mbps: 100, price_cents: year * 100, currency: 'CNY', cycle: 'yearly', stock: 'in_stock', checked_at: now(), ...o }) as unknown as Plan;
const deal = (plans: Plan[], o: Partial<Deal> = {}) => { const n = ++id; return { id: n, provider_id: n, title: '日本 VPS', slug: `d${n}`, regions: ['japan'], routes: [], renewal: 'unknown', plans: plans.map((p) => ({ ...p, deal_id: n })), ...o } as unknown as Deal; };

describe('捡漏线', () => {
  it('大内存更便宜时，小内存的底价也用它；没有报价的档不列', () => {
    const small = deal([plan(100)]), big = deal([plan(80, { ram_mb: 4096 })]);
    const low = floors(offers([small, big], rates));
    expect(low.map((f) => [f.band, f.best.deal.id, f.next?.deal.id])).toEqual([[1024, big.id, small.id], [4096, big.id, undefined]]);
  });
  it('缺货、过期、没写内存、共享 IP 和仅 IPv6 的不算', () => {
    const list = [deal([plan(1, { stock: 'out_of_stock' })]), deal([plan(1, { checked_at: now() - 8 * 86400 })]), deal([plan(1, { ram_mb: null })]), deal([plan(1)], { routes: ['nat'] }), deal([plan(1)], { title: '仅 IPv6 小鸡' })];
    expect(offers(list, rates)).toEqual([]);
    expect(floors([])).toEqual([]);
  });
  it('同配置只取最划算的付法，按线路分开', () => {
    const d = deal([plan(100), plan(10, { cycle: 'monthly' })]), gia = deal([plan(300)], { routes: ['cn2gia'] });
    expect(offers([d, gia], rates, '', 'plain').map((x) => x.year)).toEqual([100]);
    expect(offers([d, gia], rates, 'japan', 'premium').map((x) => x.year)).toEqual([300]);
  });
  it('从别的付法进来，也能找到图上同配置的点', () => {
    const d = deal([plan(100), plan(10, { cycle: 'monthly' }), plan(150, { ram_mb: 2048 })]), list = offers([d], rates);
    expect(locate(list, d.plans[1]!.id)?.plan.id).toBe(d.plans[0]!.id);
    expect(locate(list, 0)).toBeUndefined();
    expect(locate(list, 999999)).toBeUndefined();
  });
  it('按流量看：不限流量是最高一档，也能满足所有低档', () => {
    const some = deal([plan(100, { traffic_gb: 1000 })]), all = deal([plan(90, { traffic_gb: -1 })]), none = deal([plan(10, { traffic_gb: null })]);
    const low = floors(offers([some, all, none], rates, '', '', 'traffic'), 'traffic');
    expect(low.map((f) => [f.band, f.best.deal.id])).toEqual([[1000, all.id], [Infinity, all.id]]);
  });
  it('价格位置不算自己，不足 4 款不下结论', () => {
    const me = deal([plan(100)]), rivals = [50, 90, 120, 200].map((y) => deal([plan(y)]));
    expect(standing([me, ...rivals], me, me.plans[0]!, rates)).toMatchObject({ cheaper: 2, years: [50, 90, 120, 200] });
    expect(standing([me, ...rivals.slice(1)], me, me.plans[0]!, rates)).toBeNull();
  });
});

describe('帮我选', () => {
  const wish = { use: 'site', net: '', region: '' as const, cap: 200 };
  it('三台各有理由，都在预算内', () => {
    const cheap = deal([plan(60)]), big = deal([plan(180, { ram_mb: 8192 })]), monthly = deal([plan(10, { cycle: 'monthly' })]), over = deal([plan(300, { ram_mb: 16384 })]);
    const { picks, pool } = choose([cheap, big, monthly, over], wish, rates);
    expect(picks.map((p) => [p.label, p.deal.id])).toEqual([['最省钱', cheap.id], ['内存最大', big.id], ['今天付得最少', monthly.id]]);
    expect(pool.map((p) => p.deal.id)).toEqual([cheap.id, monthly.id, big.id]);
  });
  it('内存最大的和最省钱的是同一款时，也要给出那一档', () => {
    const both = deal([plan(60), plan(190, { ram_mb: 16384 })]), other = deal([plan(150, { ram_mb: 4096 })]);
    expect(choose([both, other], wish, rates).picks[1]).toMatchObject({ label: '内存最大', plan: { ram_mb: 16384 } });
  });
  it('没有更大或付得更少的，就不硬凑三台', () => {
    expect(choose([deal([plan(60)]), deal([plan(70)])], wish, rates).picks.map((p) => p.label)).toEqual(['最省钱']);
  });
  it('都不限流量时按价格排，不会因为无穷大出错', () => {
    const a = deal([plan(90, { traffic_gb: -1, disk_gb: 100 })]), b = deal([plan(80, { traffic_gb: -1, disk_gb: 100 })]), c = deal([plan(50, { traffic_gb: 12000, disk_gb: 100 })]);
    const { picks } = choose([a, b, c], { ...wish, use: 'flow' }, rates);
    expect(picks.map((p) => [p.label, p.deal.id])).toEqual([['最省钱', c.id], ['月流量最大', b.id]]);
  });
  it('预算内没有对应线路时放宽，并说明', () => {
    const plain = deal([plan(60)]), gia = deal([plan(150)], { routes: ['cn2gia'] });
    expect(choose([plain, gia], { ...wish, net: 'ct' }, rates)).toMatchObject({ relaxed: false, pool: [{ year: 150 }] });
    expect(choose([plain, gia], { ...wish, net: 'ct', cap: 100 }, rates)).toMatchObject({ relaxed: true, pool: [{ year: 60 }] });
  });
  it('预算不够就往上加到有为止，并说多花多少', () => {
    const list = [deal([plan(450)]), deal([plan(900)])];
    expect(choose(list, { ...wish, cap: 100 }, rates)).toMatchObject({ raised: 500, picks: [{ deal: { id: list[0]!.id }, why: '符合条件的 1 款里年价最低，比你的预算多 ¥350' }] });
    expect(choose([deal([plan(3000)])], wish, rates)).toMatchObject({ raised: Infinity });
    expect(choose(list, { ...wish, cap: 500 }, rates).raised).toBeUndefined();
    expect(choose([], wish, rates).picks).toEqual([]);
  });
  it('推荐的每一台，详情页都说够做这件事', () => {
    const list = [5, 10, 20, 40, 80, 500].flatMap((disk_gb) => [512, 1024, 4096].map((ram_mb) => deal([plan(60, { disk_gb, ram_mb, cpu: 2, traffic_gb: -1 })])));
    for (const [use, job] of [['site', '个人博客、作品集'], ['docker', 'Docker 自建服务'], ['store', '异地备份、网盘']] as const) {
      const { pool } = choose(list, { ...wish, use }, rates);
      expect(pool.length).toBeGreaterThan(0);
      for (const x of pool) expect(suits(x.plan)!.ok.map((j) => j.name)).toContain(job);
    }
  });
  it('均匀取样保留最便宜和最贵的', () => {
    expect(spread([1, 2, 3, 4, 5, 6, 7], 3)).toEqual([1, 4, 7]);
    expect(spread([1], 3)).toEqual([1]);
  });
});

describe('商家价格水平', () => {
  const cheap = (n: number) => deal([plan(n)], { provider_id: 9 });
  it('只和别家比，按地区和线路分组', () => {
    const mine = deal([plan(50), plan(150, { cpu: 2 }), plan(500, { cpu: 4 })], { provider_id: 1 }), rivals = [100, 200, 300, 400].map((y) => deal([plan(y)]));
    const [g, ...rest] = levels([mine, cheap(1), ...rivals], 1, rates);
    expect(rest).toEqual([]);
    expect(g).toMatchObject({ region: 'japan', line: 'plain', middle: 2 / 5 });
    expect(g!.items.map((x) => [x.cheaper, x.of])).toEqual([[1, 5], [2, 5], [5, 5]]);
  });
  it('自己的其他套餐不算同行，可比的太少就不列', () => {
    const own = [1, 2, 3, 4, 5].map((y) => deal([plan(y)], { provider_id: 1 }));
    expect(levels([...own, deal([plan(9)]), deal([plan(9)]), deal([plan(9)])], 1, rates)).toEqual([]);
    expect(levels(own.slice(0, 2), 1, rates)).toEqual([]);
  });
});

it('单价榜：每款取单价最低的一档，流量按月摊，不限流量的不列', () => {
  const a = deal([plan(100), plan(240, { ram_mb: 4096, traffic_gb: 2000 })]), b = deal([plan(90, { traffic_gb: -1 })]);
  expect(unitPrices([a, b], 'perram', rates).map((x) => [x.deal.id, x.cost])).toEqual([[a.id, 60], [b.id, 90]]);
  expect(unitPrices([a, b], 'pertraffic', rates).map((x) => [x.deal.id, x.cost])).toEqual([[a.id, 100 / 12]]);
  expect(unitPrices([a], 'perdisk', rates)[0]!.cost).toBe(500);
});
