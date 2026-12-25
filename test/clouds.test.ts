import { expect, test } from 'vitest';
import { digitalocean, hetzner, interserver, lightsail, linode, ramnode, toBatch, vultr } from '../collector/clouds';
import { parseBatch } from '../src/import';

const site = (id: string, city: string, country: string) => ({ id, city, country });
const plan = (id: string, locations: string[], over = {}) => ({ id, vcpu_count: 1, ram: 1024, disk: 25, bandwidth: 1024, monthly_cost: 5, type: 'vc2', locations, location_cost: {}, ...over });
const about = { slug: 'x', name: 'X', website: 'https://x.test' };

test('Vultr 只写每一档都能开、又不加价的机房，免费和没有机房的不收', () => {
  const sites = [site('nrt', 'Tokyo', 'JP'), site('lax', 'Los Angeles', 'US'), site('sao', 'São Paulo', 'BR'), site('fra', 'Frankfurt', 'DE')];
  const [normal] = vultr([
    plan('vc2-1c-1gb', ['nrt', 'lax', 'sao', 'fra'], { location_cost: { fra: {} } }), plan('vc2-1c-2gb', ['nrt', 'sao', 'fra'], { ram: 2048 }),
    plan('vc2-2c-4gb', []), plan('vc2-1c-0.5gb-free', ['nrt'], { monthly_cost: 0 }),
  ], sites);
  expect(normal!.rows.map((r) => [r.name, r.traffic_gb])).toEqual([['vc2-1c-1gb', 1000], ['vc2-1c-2gb', 1000]]);
  expect(normal!.regions).toEqual(['japan']);
  expect(normal!.places).toBe(2);
});
test('Linode 去掉另外加价的机房，大内存机型不收', () => {
  const type = (id: string, cls: string, memory: number) => ({ id, label: id, class: cls, price: { monthly: 5 }, region_prices: [{ id: 'id-cgk' }], memory, disk: 25600, transfer: 1000, vcpus: 1, network_out: 1000 });
  const [g] = linode([type('a', 'nanode', 1024), type('b', 'highmem', 24576), type('c', 'standard', 131072)],
    [{ id: 'jp-osa', label: 'Osaka, JP', country: 'jp', status: 'ok' }, { id: 'id-cgk', label: 'Jakarta', country: 'id', status: 'ok' }]);
  expect(g!.rows).toMatchObject([{ key: 'a', disk_gb: 25, port_mbps: 1000 }]);
  expect(g!.regions).toEqual(['japan']);
});
test('InterServer 和 DigitalOcean 的价格页', () => {
  const slice = (n: number) => `<h3>Linux VPS: ${n} slice${n > 1 ? 's' : ''}</h3><b>$${n * 3}</b> per month <li>1 CPU core</li><li>${n * 2} GB RAM</li><li>${n * 40} GB SSD</li><li>${n * 2} TB transfer</li> 10 Gbps Shared port`;
  expect(interserver([1, 2, 3, 1].map(slice).join(''))[0]!.rows).toMatchObject([{ usd: 3, ram_mb: 2048, traffic_gb: 2000, port_mbps: 10000 }, { usd: 6, disk_gb: 80 }]);
  const row = (...x: string[]) => `<tr>${x.map((v) => `<td>${v}</td>`).join('')}</tr>`;
  expect(digitalocean(row('512 MiB', '1 vCPU', '500 GiB', '10 GiB', '$0.00595', '$ 4.00') + row('1 GiB', '1 vCPU', '1,000 GiB', '25 GiB', '$0.00893', '$ 6.00') + '<h2>CPU-Optimized Droplets</h2>' + row('4 GiB', '2 vCPUs', '4,000 GiB', '25 GiB', '$0.0625', '$ 42.00'))[0]!.rows)
    .toMatchObject([{ usd: 4, ram_mb: 512, traffic_gb: 500 }, { usd: 6, ram_mb: 1024, traffic_gb: 1000 }]);
});
test('整理后能通过导入检查；官网改版读不到时报错，不当成下架', () => {
  const groups = vultr([plan('vc2-1c-1gb', ['nrt'])], [site('nrt', 'Tokyo', 'JP')]);
  const batch = parseBatch(toBatch(about, groups, 1));
  expect(batch.plans[0]).toMatchObject({ price_cents: 500, currency: 'USD', cycle: 'monthly', stock: 'in_stock' });
  expect(batch.complete).toBe(false);
  expect(() => toBatch(about, digitalocean('<p>改版了</p>'), 1)).toThrow('没有读到');
});
test('RamNode 按系列分开，独享核心不收，Lite 只写官网列出的机房', () => {
  const g = ramnode('Standard VPS – VPS Hosting Great. Memory CPU SSD Bandwidth Price 512MB 1 Core 20GB 1TB $4/mo ($0.006/hr) Learn more about Standard VPS → Storage VPS – VPS Hosting Memory CPU HDD Bandwidth Price 1GB 2 Cores 325GB 4TB $6/mo ($0.009/hr) VDS Hosting (Virtual Dedicated Servers) Memory CPU NVMe Bandwidth Price 8GB 2 Dedicated Cores 200GB 10TB $50/mo Lite VPS (IPv6 Only) offered in New Jersey, Los Angeles, and Netherlands regions. Memory CPU NVMe Bandwidth Price 1GB 1 Core 15GB 500GB $2/mo ($0.003/hr)');
  expect(g.map((x) => x.rows.length)).toEqual([1, 0, 1, 1]);
  expect(g[2]!.rows[0]).toMatchObject({ disk_gb: 325, disk_type: 'HDD', traffic_gb: 4000, usd: 6 });
  expect(g[3]!.regions).toEqual(['us_west', 'us_east', 'netherlands']);
  expect(parseBatch(toBatch(about, g, 1)).complete).toBe(false);
});
test('Lightsail 只读带公网 IPv4 的 Linux 通用型，超过 64 GB 的不收', () => {
  const row = (usd: string, gb: number) => `$${usd} USD/mo ${gb} GB Memory 2 vCPUs*** 20 GB SSD Disk 1 TB Transfer* `;
  expect(lightsail(`Bundles with public IPv4 address Linux/Unix Windows Linux/Unix General Purpose ${row('5', 0.5)}${row('1,324', 192)}Memory optimized ${row('74', 16)}`)[0]!.rows).toMatchObject([{ usd: 5, ram_mb: 512, traffic_gb: 1000 }]);
});
test('Hetzner 的价格加上 IPv4，商品页没写配置的不收，库存不标有货', () => {
  const at = { USD: { price: '5.99', traffic: { 0: 0, 20: '1.2' } } };
  const g = hetzner('CPX02 New 1 AMD 1 GB 20 GB NVMe from', { Matrix: { 'Shared - Regular Performance': { CPX02: { cores: 1, locations: { HEL1: at } }, CPX99: { cores: 1, locations: { HEL1: at } } } }, IP: { USD: { price: 0.6 } } });
  const batch = toBatch(about, g, 1);
  expect(batch.plans).toMatchObject([{ name: 'CPX02', price_cents: 659, traffic_gb: 20000, stock: 'unknown' }]);
  expect(batch.deals).toMatchObject([{ title: '芬兰云服务器', regions: ['europe'], location: '赫尔辛基' }]);
});
