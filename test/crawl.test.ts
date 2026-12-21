import { describe, expect, it } from 'vitest';
import { convert, specs, type Raw } from '../collector/convert';
import { parseBatch } from '../src/import';
import { affLink } from '../src/lib/format';

// 以下几条取自 2026-12-20 的真实抓取结果
const base = { observedAt: '2026-12-20T15:14:06.639Z', fetchedAt: '2026-12-20T15:14:05.394Z', status: 'available' };
const bwh: Raw = { ...base, id: 'catalog-bwh:plan:110', sourceId: 'catalog-bwh', providerId: 'bwh', provider: '搬瓦工(BWH)', sourceUrl: 'https://bwh81.net/cart.php', region: '日本', route: 'CN2 GIA',
  name: 'SPECIAL 160G KVM PROMO V5 - TOKYO CN2 GIA VPS', hardware: 'CPU: 6x Intel Xeon / RAM: 8192 MB / SSD: 160 GB RAID-10', bandwidth: 'Link speed: 1.2 Gigabit / Transfer: 2000 GB/mo / IPv4: 1 dedicated address',
  price: 'USD 299.99 Monthly', priceValue: 299.99, currency: 'USD', orderUrl: 'https://bwh81.net/cart.php?a=add&pid=110' };
const lisa: Raw = { ...base, id: 'lisahost-pid-27', sourceId: 'lisahost-us', providerId: 'lisahost', provider: 'LisaHost', sourceUrl: 'https://lisahost.com/cart.php?gid=31', region: '美国', route: '9929 二期原生 IP',
  name: '美国精品网络 - 进阶版', note: '美国洛杉矶机房，国际精品网络 限时特价', hardware: '2核 / 2G / 40G SSD', bandwidth: '80Mbps / 1 IPv4', price: '223.00元/每季', priceValue: 223, orderUrl: 'https://lisahost.com/cart.php?a=add&pid=27' };
const clouds: Raw = { ...base, id: 'catalog-666clouds:sku:187:91', sourceId: 'catalog-666clouds', providerId: '666clouds', provider: '六六云', sourceUrl: 'https://www.666clouds.com/shop', region: '美国', route: '原生IP / 双ISP / 9929 / 优化线路',
  name: '美西原生IP双ISP - 9929优化线路 · 8核8G · 4TB', hardware: '8 vCPU / 8192 MB RAM / 120 GB Disk', bandwidth: '500 Mbps / 4096 GB Traffic', price: 'CNY 440.00/月', priceValue: 440, currency: 'CNY', orderUrl: 'https://www.666clouds.com/shop/187?planSubId=91' };

describe('抓取结果转换', () => {
  it('读出三家不同写法的配置、价格和周期', () => {
    const { batches, skipped } = convert([bwh, lisa, clouds]);
    expect(skipped).toEqual([]);
    const [a, b, c] = batches;
    expect(a!.plans[0]).toMatchObject({ cpu: 6, ram_mb: 8192, disk_gb: 160, disk_type: 'SSD', traffic_gb: 2000, port_mbps: 1200, price_cents: 29999, currency: 'USD', cycle: 'monthly', stock: 'in_stock' });
    expect(a!.deals[0]).toMatchObject({ title: '日本 CN2 GIA VPS', regions: ['japan'], routes: ['cn2gia'] });
    expect(b!.plans[0]).toMatchObject({ cpu: 2, ram_mb: 2048, disk_gb: 40, traffic_gb: null, port_mbps: 80, price_cents: 22300, currency: 'CNY', cycle: 'quarterly' });
    expect(b!.deals[0]).toMatchObject({ regions: ['us_west'], routes: ['as9929'] });
    expect(c!.plans[0]).toMatchObject({ name: '8核8G · 4TB', cpu: 8, ram_mb: 8192, disk_gb: 120, disk_type: null, traffic_gb: 4096, port_mbps: 500 });
    expect(c!.deals[0]).toMatchObject({ title: '美西原生 IP 双 ISP - 9929 优化线路', regions: ['us_west'], routes: ['as9929', 'isp'] });
  });
  it('标题不重复 VPS，也不堆 AS 编号', () => {
    const title = (region: string, route: string) => convert([{ ...bwh, region, route }]).batches[0]!.deals[0]!.title;
    expect(title('台湾', '原生 IP 大带宽 VPS')).toBe('台湾 原生 IP 大带宽 VPS');
    expect(title('美国', 'CN2 GIA / AS4809 / AS23764 / CMIN2')).toBe('美国 CN2 GIA / CMIN2 VPS');
    expect(title('阿联酋', '')).toBe('阿联酋 VPS');
  });
  it('美国套餐从名称里认出城市，认不出就归到美国', () => {
    const us = (...names: string[]) => convert(names.map((name, i) => ({ ...bwh, id: String(i), region: '美国', name }))).batches[0]!.deals[0]!.regions;
    expect(us('80G KVM - LOS ANGELES VPS')).toEqual(['us_west']);
    expect(us('80G KVM ECOMMERCE')).toEqual(['us']);
    expect(us('80G KVM - LOS ANGELES VPS', '80G KVM ECOMMERCE')).toEqual(['us_west', 'us']);
  });
  it('英文和缩写标题转成中文', () => {
    const t = (region: string, route: string, name: string, bandwidth = '1 IPv4') => convert([{ ...bwh, region, route, name, bandwidth }]).batches[0]!.deals[0]!.title;
    expect(t('美国', 'LA China Optimized', 'Los Angeles · LA 1C')).toBe('美国 洛杉矶 大陆优化 VPS');
    expect(t('新加坡', 'Singapore', 'Singapore · Singapore 2C')).toBe('新加坡 VPS');
    expect(t('香港', 'HK Standard IPv6 · AMD Ryzen', 'HK Lite', '500 Mbps / IPv6 /120')).toBe('香港 标准版 VPS（仅 IPv6）');
    expect(t('香港', 'HK Premium · China mobile optimized route', 'HK Lite')).toBe('香港 高级版 移动优化 VPS');
    expect(t('台湾', 'nat ipv4 / LXC', '[HINET家宽|2区] 苗栗-NAT · HINET-L-MINI')).toBe('台湾 苗栗 NAT HiNet 家宽（2 区）');
    expect(t('美国', '4837', '美西原生IP双ISP /CU4837/G口 · 1核')).toBe('美西原生 IP 双 ISP / CU4837 / G 口');
  });
  it('备注里的年付价单独算一种付法', () => {
    const plans = convert([{ ...bwh, note: '搬瓦工官方 cart.php 公开目录；年付 USD 2999.99' }]).batches[0]!.plans;
    expect(plans.map((p) => [p.ext_id, p.price_cents, p.cycle])).toEqual([['catalog-bwh:plan:110', 29999, 'monthly'], ['catalog-bwh:plan:110|yearly', 299999, 'yearly']]);
  });
  it('各家不同的配置写法', () => {
    const f = (h: string, b = '') => { const x = specs(h, b); return [x.cpu, x.ram_mb, x.disk_gb, x.disk_type, x.traffic_gb, x.port_mbps]; };
    expect(f('512MB DDR4 RAM / 1 CPU Core @ 3.9Ghz+ / 10GB NVME Storage')).toEqual([1, 512, 10, 'NVMe', null, null]);
    expect(f('40 GB SSD Storage / 3 GB RAM Memory / 2 vCPU Core / 1 IpV4 Address', '3 TB Bandwidth / 1 IpV4 Address')).toEqual([2, 3072, 40, 'SSD', 3000, null]);
    expect(f('vCPU：1 / 内存：1536 MB / 空间：20 GB SSD', '流量：双向1500 GB / 月（1000Mbps带宽）')).toEqual([1, 1536, 20, 'SSD', 1500, 1000]);
    expect(f('1核 | 1G 內存 | 12G SSD', 'HKT 300Mbps VPS / 300Mbps 頻寬 / 無限制流量')).toEqual([1, 1024, 12, 'SSD', -1, 300]);
    expect(f('CPU | 1 vCore / RAM | 1.5 GB', 'Network | 750 GB (In+Out) @ 1Gbps')).toEqual([1, 1536, null, null, 750, 1000]);
    expect(f('1*E5v4 / 1G DDR4 / 20G SSD', '100M / 1TB / 默认1个')).toEqual([1, 1024, 20, 'SSD', 1000, 100]);
    expect(f('1H / 1GB DDR4', '200Mbps')).toEqual([1, 1024, null, null, null, 200]);
    expect(f('0.5 vCPU | KVM / 256 MB RAM | DDR4 / 2-3 GB SSD | Local Storage', '200 GB Bandwidth | OUT+IN / 1 Gbps Port Speed')).toEqual([0.5, 256, null, 'SSD', 200, 1000]);
    expect(f('1v CPU / 512M RAM / 10G 硬盘', '300Mbps 带宽 / 200G 单向 流量')).toEqual([1, 512, 10, null, 200, 300]);
  });
  it('“$”没登记是哪种货币就跳过，登记过的照用；分类页归成一款', () => {
    const r = { ...bwh, id: 'x:0123456789abcdef', region: '美国', route: null, currency: null, price: '$2.99 Monthly', priceValue: 2.99, note: null };
    expect(convert([{ ...r, providerId: 'nobody' }]).batches).toEqual([]);
    const list = ['TINY', 'LARGE'].map((n) => ({ ...r, providerId: 'bage', name: `Los Angeles - ${n}`, sourceUrl: 'https://www.bagevm.com/store/los-angeles-servers', priceValue: n === 'TINY' ? 2.99 : 9 }));
    const b = convert([...list, { ...list[0]!, name: 'Los Angeles - SMALL', status: 'unavailable', orderUrl: null }]).batches[0]!;
    expect(b.deals.map((d) => [d.title, d.regions])).toEqual([['美国 洛杉矶 VPS', ['us_west']]]);
    expect(b.plans.map((p) => [p.name, p.currency, p.stock]).sort()).toEqual([['Los Angeles - LARGE', 'USD', 'in_stock'], ['Los Angeles - SMALL', 'USD', 'out_of_stock'], ['Los Angeles - TINY', 'USD', 'in_stock']]);
  });
  it('认出只写在带宽栏里的 NAT，英文系列名补上地区', () => {
    const nat: Raw = { ...bwh, providerId: 'hhost', region: '香港', route: 'HK Global BGP', name: 'New Territories 2 · HK Global BGP 1C', hardware: '1 vCPU / 1 GB RAM / 10 GB disk', bandwidth: '300 Mbps / 500 GB/月 / NAT 50 端口', price: 'USD 3.00/月', priceValue: 3 };
    const d = convert([nat]).batches[0]!;
    expect(d.deals[0]).toMatchObject({ title: '香港 新界 2 区 国际 BGP VPS', routes: ['nat'], regions: ['hongkong'] });
    expect(d.plans[0]).toMatchObject({ ram_mb: 1024, traffic_gb: 500, port_mbps: 300 });
  });
  it('没有线路时用核对过的商家设置补，已有的不动', () => {
    const routes = (o: Partial<Raw>) => convert([{ ...bwh, route: null, ...o }]).batches[0]!.deals[0]!.routes;
    const lam = (page: string) => routes({ providerId: 'lamhosting', sourceUrl: `https://lamhosting.com/index.php/store/${page}` });
    expect([lam('united-states-chinaroute'), lam('germany-chinaroute'), lam('hongkong-chinaroute')]).toEqual([['cmin2', 'as9929'], ['as9929'], []]);
    expect(routes({ providerId: 'akko', route: 'CN2', sourceUrl: 'https://www.akkocloud.com/cart.php?gid=27' })).toEqual(['cn2gia']);
    expect(routes({ providerId: 'hhost', region: '香港', route: 'HK Global BGP', name: 'New Territories 1 · 2C' })).toEqual(['bgp']);
    expect(routes({ providerId: 'boil', route: 'IIJ' })).toEqual(['softbank']);
  });
  it('各种带宽写法，分不清的留空', () => {
    const port = (bandwidth: string) => specs('', bandwidth).port_mbps;
    expect([port('200M / 2000 GB/月'), port('1G / 8000 GB/月'), port('2Gbps / 10000 GB/月'), port('1000/100 Mbps / 1000 GB/月'), port('1000 GB/月')]).toEqual([200, 1000, 2000, null, null]);
  });
  it('同一款重复列出时只保留一次', () => {
    expect(convert([bwh, { ...bwh, id: 'again' }]).batches[0]!.plans).toHaveLength(1);
  });
  it('编号是网址哈希时，换个页面读到仍是同一款', () => {
    const a: Raw = { ...bwh, id: 'catalog-attvps:plan:74560b6de4a0079c', providerId: 'attvps', region: '美国', route: '住宅 IP / 住宅IP', name: '基础版' };
    const [x, y] = [a, { ...a, id: 'catalog-attvps:plan:0000000000000001', route: '住宅IP' }].map((r) => convert([r]).batches[0]!);
    expect(x!.plans[0]!.ext_id).toBe(y!.plans[0]!.ext_id);
    expect(x!.deals[0]!.slug).toBe(y!.deals[0]!.slug);
  });
  it('价格看不懂就跳过；来源没读全时标记为不完整', () => {
    const { batches, skipped } = convert([bwh, { ...bwh, id: 'x', price: '2.00元', priceValue: 2, currency: null }, { ...bwh, id: 'y', diagnostic: true, status: 'error', orderUrl: null }]);
    expect(skipped).toHaveLength(2);
    expect(batches[0]!.plans).toHaveLength(1);
    expect(batches[0]!.complete).toBe(false);
  });
});

describe('导入校验', () => {
  const batch = () => structuredClone(convert([bwh]).batches[0]!);
  it('接受正常数据，拒绝危险链接和错误价格', () => {
    expect(parseBatch(batch()).plans).toHaveLength(1);
    const link = batch(); link.plans[0]!.url = 'javascript:alert(1)';
    expect(() => parseBatch(link)).toThrow('购买链接');
    const price = batch(); price.plans[0]!.price_cents = 0;
    expect(() => parseBatch(price)).toThrow('价格');
    expect(() => parseBatch(null)).toThrow('格式');
  });
});

it('返佣模板', () => {
  const url = 'https://bwh81.net/cart.php?a=add&pid=110';
  expect(affLink('https://bwh81.net/aff.php?aff=1&pid={pid}', url)).toBe('https://bwh81.net/aff.php?aff=1&pid=110');
  expect(affLink('{url}&aff=1', url)).toBe(`${url}&aff=1`);
  expect(affLink('https://t.example/?to={url}', url)).toBe(`https://t.example/?to=${encodeURIComponent(url)}`);
  expect(affLink('https://bwh81.net/aff.php?aff=1&pid={pid}', 'https://a.com/shop/1')).toBeNull();
  expect(affLink(null, url)).toBeNull();
});
