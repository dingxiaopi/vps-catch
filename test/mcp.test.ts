import { expect, it } from 'vitest';
import type { Deal, Snapshot } from '../src/db';
import { changesFeed } from '../src/lib/watch';
import { now } from '../src/lib/format';
import { serveMcp } from '../src/mcp';

const plan = { id: 7, deal_id: 1, name: 'JP-1', cpu: 1, ram_mb: 2048, disk_gb: 20, disk_type: 'SSD', traffic_gb: -1, port_mbps: null, price_cents: 2000, currency: 'USD', cycle: 'yearly', stock: 'in_stock', checked_at: now(), url: 'https://vendor.example/?aff=1' };
const deal = { id: 1, provider_id: 1, provider_name: '测试商家', provider_slug: 't', slug: 'jp', title: '日本 VPS', regions: ['japan'], routes: [], renewal: 'unknown', aff_template: 'https://vendor.example/?aff=1', plans: [plan] };
const data = { deals: [deal as unknown as Deal], rates: { USD: 1, CNY: 7 }, key: '' } as Snapshot;
/** 不管查什么都返回空，只用来确认没有记录时也能答 */
const statement = { bind: () => statement, all: async () => ({ results: [] }) };
const db = { prepare: () => statement } as unknown as D1Database;
const call = async (method: string, params: object = {}) => {
  const res = await serveMcp(new Request('https://site.example/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }), data, '测试站', db);
  const text = await res.text();
  return JSON.parse(/^data: (.*)$/m.exec(text)?.[1] ?? text).result;
};
const tool = async (name: string, args: object) => call('tools/call', { name, arguments: args });

it('列出全部只读工具', async () => {
  const { tools } = await call('tools/list');
  expect(tools.map((t: { name: string }) => t.name)).toEqual(['search_vps', 'check_price', 'price_floor', 'bundle', 'remaining_value', 'plan_details', 'recent_changes']);
  expect(tools.every((t: { annotations: { readOnlyHint: boolean } }) => t.annotations.readOnlyHint)).toBe(true);
});
it('算剩余价值和溢价，日期不对就报错', async () => {
  const due = new Date(Date.now() + 8 * 36e5 + 400 * 864e5).toISOString().slice(0, 10);
  const ask = (extra: object) => tool('remaining_value', { price: 10, currency: 'USD', cycle: 'yearly', due, ...extra });
  const out = JSON.parse((await ask({ asking_cny: 100 })).content[0].text);
  expect(out.days_left).toBe(400);
  expect(out.value_cny).toBeCloseTo((70 * 400) / out.cycle_days, 1);
  expect(out.premium_cny).toBeCloseTo(100 - out.value_cny, 5);
  expect(JSON.parse((await ask({})).content[0].text).premium_cny).toBeNull();
  expect((await ask({ due: '2027-02-30' })).isError).toBe(true);
});
it('搜索返回识别出的条件和站内链接，没写明的是 null，不带返佣链接', async () => {
  const text = (await tool('search_vps', { query: '日本 2G 每年200元以内' })).content[0].text, out = JSON.parse(text);
  expect(out).toMatchObject({ understood_as: ['日本', '折合每年 ≤ ¥200', '内存 2G 起', '只看有货'], total: 1 });
  expect(out.results[0]).toMatchObject({ ram_gb: 2, monthly_traffic_gb: 'unlimited', port_mbps: null, cny_per_year: 140, renewal: '续费待确认', url: 'https://site.example/deals/jp?plan=7' });
  expect(text).not.toContain('vendor.example');
});
it('样本不够不下结论，参数不对报错', async () => {
  expect(JSON.parse((await tool('check_price', { price: 20, currency: 'USD', cycle: 'yearly', ram_gb: 2 })).content[0].text)).toMatchObject({ comparable: 1, verdict: '可比的套餐太少，不下结论' });
  expect((await tool('check_price', { price: -1, currency: 'USD', cycle: 'yearly', ram_gb: 2 })).isError).toBe(true);
});
it('详情没有历史时如实返回，编号不存在时报错', async () => {
  const out = JSON.parse((await tool('plan_details', { plan_id: 7 })).content[0].text);
  expect(out).toMatchObject({ plan: { provider: '测试商家' }, two_years_total_cny: null, events: [], renewal_worth_up_to: null, price_history: { since: null, days_with_price: 0, lowest: null } });
  expect((await tool('plan_details', { plan_id: 99 })).isError).toBe(true);
  expect(JSON.parse((await tool('recent_changes', {})).content[0].text)).toMatchObject({ total: 0, changes: [] });
});
it('全站订阅只含降价和补货，同一次的几档合成一条，特殊字符要转义', () => {
  const base = { deal_id: 1, slug: 'jp', title: 'A & B <x>', provider_name: '商家', provider_slug: 't', currency: 'USD', cycle: 'monthly', stock: 'in_stock', plan: null, at: 1_797_000_000 } as const;
  const feed = changesFeed([{ ...base, plan_id: 1, kind: 'price', old_cents: 900, new_cents: 700 }, { ...base, plan_id: 2, kind: 'price', old_cents: 600, new_cents: 500 }, { ...base, plan_id: 3, kind: 'price', old_cents: 100, new_cents: 200 }], 'https://s.example', '站');
  expect(feed.match(/<item>/g)).toHaveLength(1);
  expect(feed).toContain('降价 · 商家 · A &amp; B &lt;x&gt; · $6 → $5/月 等 2 档');
});
