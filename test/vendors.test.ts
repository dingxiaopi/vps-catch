import { expect, test } from 'vitest';
import { convert, specs, type Raw } from '../collector/convert';

const raw = (providerId: string, over: Partial<Raw>): Raw => ({
  id: `catalog-${providerId}:${over.name}:${over.region ?? ''}`, sourceId: `catalog-${providerId}`, providerId, provider: providerId, sourceUrl: 'https://x.test/a', fetchedAt: '2026-12-25T00:00:00Z',
  name: 'A', status: 'unknown', priceValue: 5, price: '$5 USD/month', currency: 'USD', orderUrl: 'https://x.test/buy', ...over,
});
const only = (...rows: Raw[]) => convert(rows).batches[0];

test('HostDzire 的流量不会读成硬盘大小', () => {
  const name = 'Plan/CPU/RAM Japan VPS #1 AMD EPYC 7763 1x 2.20 GHz vCPU Cores 2 GB DDR4 RAM', storage = 'Storage/Network 25 GB NVMe Storage 10Gbit Port ( Shared ) - With 1TB Bandwidth';
  expect(only(raw('hostdzire', { region: '日本', name, hardware: `${storage} / ${name}`, bandwidth: storage }))!.plans[0]).toMatchObject({ name: 'Japan VPS #1', disk_gb: 25, ram_mb: 2048, traffic_gb: 1000, port_mbps: 10000 });
  expect(only(raw('hostdzire', { name, hardware: 'x' }))).toBeUndefined();
});
test('LightNode 各国同价的合成一款，香港和台湾分开，用不到的地区不收', () => {
  const at = (region: string, priceValue = 7.71) => raw('lightnode', { region, name: `Start 1C2M50S (${region})`, priceValue });
  const b = only(at('Japan'), at('Germany'), at('Mexico'), at('Hong Kong', 10.41))!;
  expect(b.deals.map((d) => [d.title, d.regions])).toEqual([['云服务器', ['japan', 'korea', 'singapore', 'us', 'germany', 'uk']], ['香港 VPS', ['hongkong']]]);
  expect(b.plans.map((p) => p.price_cents)).toEqual([771, 1041]);
});
test('一款有几个机房时，几个地区都标上', () => {
  expect(only(raw('fxtransit', { region: '香港 / 日本 / 美国' }))!.deals[0]!.regions).toEqual(['hongkong', 'japan', 'us']);
});
test('HostHatch 不给单独的下单链接，用官网选购页；存储型和计算型分开', () => {
  const b = only(raw('hosthatch', { region: '多地区（下单选择）', name: 'NVMe 4 GB · Compute VM', orderUrl: null }), raw('hosthatch', { region: '多地区（下单选择）', name: 'Storage 1TB · Storage VM', orderUrl: null }))!;
  expect(b.deals.map((d) => d.title)).toEqual(['NVMe 计算 VPS', '大硬盘存储 VPS']);
  expect(b.plans[0]!.url).toBe('https://hosthatch.com/products');
});
test('Tamago 的 NAT 和独立 IP 不混成一款，专线中转不收', () => {
  expect(only(raw('tamago', { region: '香港', name: 'HKT.NAT.2500M.VPS.7' }), raw('tamago', { region: '香港', name: 'HKT.FIXED.VPS.LITE.4' }))!.deals.map((d) => [d.title, d.routes])).toEqual([['香港 HKT NAT VPS', ['nat']], ['香港 HKT VPS', []]]);
  expect(only(raw('leikwanhost', { name: '上海德国 CNC - Alpha (DE)' }))).toBeUndefined();
});
test('核心数的几种写法', () => {
  for (const [text, n] of [['CPU Core: 2 AMD EPYC™ 7003 / Memory: 6GB', 2], ['4 AMD EPYC cores / 8 GB memory', 4], ['1+ vCore EPYC 7002 CPU / 1+ GB', 1]] as const) expect(specs(text, '').cpu).toBe(n);
});
