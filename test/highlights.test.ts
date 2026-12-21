import { describe, expect, it } from 'vitest';
import type { Deal, Plan } from '../src/db';
import { activeFilters, parseFilters } from '../src/lib/filter';
import { arrivals, highlights } from '../src/lib/highlights';
import { inRegion } from '../src/lib/dict';

const AT = 1_800_000_000, HOUR = 3600, DAY = 86400;
const rates = { USD: 1, CNY: 7 } as never;
let id = 0;
const plan = (o: Partial<Plan> = {}) => ({
  id: ++id, ext_id: `p${id}`, name: 'x', cpu: 1, ram_mb: 1024, disk_gb: 10, price_cents: 1000, currency: 'USD', cycle: 'monthly', stock: 'in_stock', stock_count: null,
  checked_at: AT - HOUR, first_seen: AT - 30 * DAY, pending_cents: null, missed: 0, ...o,
}) as unknown as Plan;
const deal = (provider: number, plans: Plan[], o: Partial<Deal> = {}) => ({
  id: ++id, provider_id: provider, provider_name: `S${provider}`, title: '日本 VPS', slug: `d${id}`, regions: ['japan'], routes: [], created_at: AT - 30 * DAY, plans, ...o,
}) as unknown as Deal;
const kinds = (deals: Deal[]) => highlights(deals, rates, 4, AT).map((h) => h.kind);

describe('今日值得看', () => {
  it('没有真实变动、也没有明显更便宜的，返回空', () => expect(kinds([deal(1, [plan()]), deal(2, [plan()])])).toEqual([]));
  it('降价、补货、上新各归各类，超过 24 小时的不算', () => {
    const cut = deal(1, [plan({ was_cents: 2000, cut_at: AT - HOUR } as Partial<Plan>)]);
    const back = deal(2, [plan({ restock_at: AT - HOUR, stock_count: 3 } as Partial<Plan>)]);
    const added = deal(3, [plan(), plan({ first_seen: AT - HOUR })]);
    const stale = deal(4, [plan({ was_cents: 2000, cut_at: AT - 2 * DAY } as Partial<Plan>)]);
    const list = highlights([cut, back, added, stale], rates, 4, AT);
    expect(list.map((h) => [h.kind, h.deal.id])).toEqual([['cut', cut.id], ['restock', back.id], ['new', added.id]]);
    expect(list[0]!.why).toContain('低 50%');
    expect(list[1]!.why).toContain('共余 3 台');
  });
  it('缺货或太久没核验的不推荐', () => {
    const cut = { was_cents: 2000, cut_at: AT - HOUR };
    expect(kinds([deal(1, [plan({ ...cut, stock: 'out_of_stock' } as Partial<Plan>)]), deal(2, [plan({ ...cut, checked_at: AT - 2 * DAY } as Partial<Plan>)])])).toEqual([]);
  });
  it('商家第一次收录时的全部套餐不算上新', () => expect(arrivals([deal(1, [plan({ first_seen: AT - HOUR }), plan({ first_seen: AT - HOUR })])], AT - DAY)).toEqual([]));
  it('同档最低至少要四家可比，NAT 和不同线路不参与', () => {
    const cheap = deal(1, [plan({ price_cents: 500 })]);
    const three = [cheap, deal(2, [plan()]), deal(3, [plan()])];
    expect(kinds(three)).toEqual([]);
    expect(kinds([...three, deal(4, [plan()], { routes: ['nat'] } as Partial<Deal>)])).toEqual([]);
    expect(kinds([...three, deal(4, [plan()], { routes: ['cn2gia'] } as Partial<Deal>)])).toEqual([]);
    const list = highlights([...three, deal(4, [plan()])], rates, 4, AT);
    expect(list.map((h) => [h.kind, h.deal.id])).toEqual([['best', cheap.id]]);
    expect(list[0]!.why).toBe('日本 1G 起 4 家最低，比第二家低 50%');
  });
});

it('选“美国”包含美西和美东，反过来不包含', () => {
  expect(inRegion(['us_west'], 'us')).toBe(true);
  expect(inRegion(['us'], 'us_west')).toBe(false);
  expect(inRegion(['uk'], 'us')).toBe(false);
});
it('已选条件逐个可撤，默认状态没有', () => {
  expect(activeFilters(parseFilters({}), new Map())).toEqual([]);
  const list = activeFilters(parseFilters({ region: 'hongkong', ram: '2', stock: '1', provider: 'shop' }), new Map([['shop', 'Shop']]));
  expect(list.map((x) => x.label)).toEqual(expect.arrayContaining(['香港', '内存 2G 起', '只看有货', 'Shop']));
  expect(list).toHaveLength(4);
});
