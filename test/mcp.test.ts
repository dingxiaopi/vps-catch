import { expect, it } from 'vitest';
import type { Deal, Snapshot } from '../src/db';
import { now } from '../src/lib/format';
import { serveMcp } from '../src/mcp';

const plan = { id: 7, deal_id: 1, name: 'JP-1', cpu: 1, ram_mb: 2048, disk_gb: 20, disk_type: 'SSD', traffic_gb: -1, port_mbps: null, price_cents: 2000, currency: 'USD', cycle: 'yearly', stock: 'in_stock', checked_at: now(), url: 'https://vendor.example/?aff=1' };
const deal = { id: 1, provider_id: 1, provider_name: '测试商家', provider_slug: 't', slug: 'jp', title: '日本 VPS', regions: ['japan'], routes: [], renewal: 'unknown', aff_template: 'https://vendor.example/?aff=1', plans: [plan] };
const data = { deals: [deal as unknown as Deal], rates: { USD: 1, CNY: 7 }, key: '' } as Snapshot;
const call = async (method: string, params: object = {}) => {
  const res = await serveMcp(new Request('https://site.example/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }), data, '测试站');
  const text = await res.text();
  return JSON.parse(/^data: (.*)$/m.exec(text)?.[1] ?? text).result;
};
const tool = async (name: string, args: object) => call('tools/call', { name, arguments: args });

it('列出三个只读工具', async () => {
  const { tools } = await call('tools/list');
  expect(tools.map((t: { name: string }) => t.name)).toEqual(['search_vps', 'check_price', 'price_floor']);
  expect(tools.every((t: { annotations: { readOnlyHint: boolean } }) => t.annotations.readOnlyHint)).toBe(true);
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
