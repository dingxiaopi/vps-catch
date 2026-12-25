import { expect, test } from 'vitest';
import { digitalocean, interserver, linode, toBatch, vultr } from '../collector/clouds';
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
