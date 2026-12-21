import { expect, it } from 'vitest';
import type { Deal, Plan } from '../src/db';
import { now } from '../src/lib/format';
import { evaluate, type Offer } from '../src/lib/valuation';

const rates = { USD: 1, CNY: 7 };
/** 每款一档，价格是人民币元 */
const deal = (id: number, yuan: number, o: Partial<Plan> = {}): Deal => ({
  id, slug: `d${id}`, provider_id: id, title: 'VPS', regions: ['japan'], location: null, routes: [], renewal: 'unknown', promo_code: null, test_ip: null, note: null, url: null, aff_url: null,
  source_url: null, status: 'published', is_pick: 0, ends_on: null, created_at: 0, updated_at: 0, provider_name: 'P', provider_slug: 'p', aff_template: null, ext_id: null,
  plans: [{ id, deal_id: id, sort: 0, name: null, cpu: 2, ram_mb: 2048, disk_gb: 20, disk_type: 'SSD', traffic_gb: 1000, port_mbps: 1000, price_cents: yuan * 100, currency: 'CNY', cycle: 'yearly',
    stock: 'in_stock', checked_at: now(), check_url: null, check_text: null, tried_at: null, check_error: null, url: null, ext_id: null, ...o }],
});
const offer = (year: number, o: Partial<Offer> = {}): Offer => ({ region: 'japan', cpu: 2, ram: 2, cycle: 'yearly', year, ...o });
const market = [deal(1, 100), deal(2, 200), deal(3, 300), deal(4, 25, { cycle: 'monthly' }), deal(5, 400)];

it('月付按折合年价一起比，按更便宜的占比给结论', () => {
  expect(evaluate(market, offer(90), rates)).toMatchObject({ below: 0, verdict: 'low', middle: 300 });
  expect(evaluate(market, offer(300), rates)).toMatchObject({ below: 2, belowSame: 2, verdict: 'fair' });
  const dear = evaluate(market, offer(350), rates);
  expect([dear.all.length, dear.same.length, dear.below, dear.belowSame, dear.verdict]).toEqual([5, 4, 4, 3, 'high']);
});
it('样本太少不下结论，配置不够、缺货和过期的不算', () => {
  const weak = [deal(1, 10, { ram_mb: 1024 }), deal(2, 10, { stock: 'out_of_stock' }), deal(3, 10, { checked_at: 0 }), deal(4, 10, { cpu: null }), deal(5, 10)];
  expect(evaluate(weak, offer(100), rates)).toMatchObject({ below: 1, verdict: 'thin' });
  expect(evaluate([], offer(100), rates)).toMatchObject({ below: 0, verdict: 'thin', middle: null });
});
