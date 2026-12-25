import type { Region } from '../src/lib/dict.ts';
import type { Batch, CrawledDeal, CrawledPlan } from './convert.ts';

/**
 * 国际大厂。Vultr、Linode 有不用登录的官方接口，其余读官网价格页。都是美元月付。
 * 只收内存不超过 64 GB 的通用机型，显卡、独享核心和大内存机型不收。
 */
type Row = Pick<CrawledPlan, 'name' | 'cpu' | 'ram_mb' | 'disk_gb' | 'disk_type' | 'traffic_gb' | 'port_mbps'> & { key: string; usd: number };
type Group = { key: string; title: string; regions: Region[]; places: number; rows: Row[]; url: string; location?: string; stock?: 'unknown' };
export type Cloud = { slug: string; name: string; website: string; read: (get: Get) => Promise<Group[]> };
export type Get = (url: string) => Promise<string>;
const MAX_MB = 65536;

const COUNTRY: Record<string, Region> = { JP: 'japan', SG: 'singapore', KR: 'korea', HK: 'hongkong', TW: 'taiwan', DE: 'germany', NL: 'netherlands', GB: 'uk', CA: 'canada',
  FR: 'europe', ES: 'europe', IT: 'europe', SE: 'europe', PL: 'europe', IN: 'asia', AU: 'asia', ID: 'asia' };
const US: [Region, RegExp][] = [['us_west', /Los Angeles|Seattle|Silicon Valley|Fremont/], ['us_central', /Dallas|Chicago/], ['us_east', /New Jersey|Newark|Miami|Atlanta|Washington/]];
const areaOf = (country: string, city: string) => (country === 'US' ? US.find(([, re]) => re.test(city))?.[0] : COUNTRY[country]);
/** 离国内近的排前面，页面上放不下时只写前两个 */
const NEAR: Region[] = ['hongkong', 'japan', 'singapore', 'taiwan', 'korea', 'us_west', 'us_central', 'us_east', 'canada', 'germany', 'netherlands', 'uk', 'europe', 'asia'];
const areas = (list: (Region | undefined)[]) => NEAR.filter((r) => list.includes(r));

type VultrPlan = { id: string; vcpu_count: number; ram: number; disk: number; bandwidth: number; monthly_cost: number; type: string; locations: string[]; location_cost: Record<string, unknown> };
const VULTR: [string, string, RegExp, string][] = [
  ['vc2', '常规云服务器', /^vc2-\dc-\d+gb$/, 'SSD'], ['vc2-small', '常规云服务器 512M', /^vc2-1c-0\.5gb$/, 'SSD'], ['vc2-v6', '常规云服务器（仅 IPv6）', /^vc2-.*-v6$/, 'SSD'],
  ['vhf', '高频云服务器', /^vhf-/, 'NVMe'], ['vhp-amd', '高性能云服务器 AMD', /^vhp-.*-amd$/, 'NVMe'], ['vhp-intel', '高性能云服务器 Intel', /^vhp-.*-intel$/, 'NVMe'],
];
export function vultr(plans: VultrPlan[], sites: { id: string; city: string; country: string }[]): Group[] {
  return VULTR.map(([key, title, re, disk]) => {
    const mine = plans.filter((p) => re.test(p.id) && p.monthly_cost > 0 && p.ram <= MAX_MB && p.locations.length > 0);
    // 只写每一档都能开、又不另外加价的机房，宁可少写
    const open = sites.filter((s) => mine.every((p) => p.locations.includes(s.id) && !p.location_cost[s.id]));
    return { key, title, places: open.length, regions: areas(open.map((s) => areaOf(s.country, s.city))), url: 'https://www.vultr.com/pricing/',
      rows: mine.map((p) => ({ key: p.id, name: p.id, cpu: p.vcpu_count, ram_mb: p.ram, disk_gb: p.disk, disk_type: disk, traffic_gb: Math.round(p.bandwidth / 1024 * 1000), port_mbps: null, usd: p.monthly_cost })) };
  });
}
type LinodeType = { id: string; label: string; class: string; price: { monthly: number }; region_prices: { id: string }[]; memory: number; disk: number; transfer: number; vcpus: number; network_out: number };
export function linode(types: LinodeType[], sites: { id: string; label: string; country: string; status: string }[]): Group[] {
  const mine = types.filter((t) => (t.class === 'nanode' || t.class === 'standard') && t.memory <= MAX_MB && t.price.monthly > 0);
  const dear = new Set(mine.flatMap((t) => t.region_prices.map((r) => r.id)));
  const open = sites.filter((s) => s.status === 'ok' && !dear.has(s.id));
  return [{ key: 'shared', title: '共享核心云服务器', places: open.length, regions: areas(open.map((s) => areaOf(s.country.toUpperCase(), s.label))), url: 'https://www.linode.com/pricing/',
    rows: mine.map((t) => ({ key: t.id, name: t.label, cpu: t.vcpus, ram_mb: t.memory, disk_gb: Math.round(t.disk / 1024), disk_type: 'SSD', traffic_gb: t.transfer, port_mbps: t.network_out, usd: t.price.monthly })) }];
}
/** 1 到 32 片每片一档，规格成比例，只留常用的几档 */
const SLICES = new Set(['1', '2', '4', '8', '12', '16', '24', '32']);
const plain = (html: string) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>|&nbsp;/g, ' ').replace(/\s+/g, ' ');
export function interserver(html: string): Group[] {
  const rows = [...plain(html).matchAll(/Linux VPS: (\d+) slices? \$(\d+) per month (\d+) CPU cores? (\d+) GB RAM (\d+) GB SSD (\d+) TB transfer (\d+) Gbps/g)].filter((m) => SLICES.has(m[1]!))
    .map((m): Row => ({ key: `linux-${m[1]}`, name: `Linux ${m[1]} Slice`, usd: Number(m[2]), cpu: Number(m[3]), ram_mb: Number(m[4]) * 1024, disk_gb: Number(m[5]), disk_type: 'SSD', traffic_gb: Number(m[6]) * 1000, port_mbps: Number(m[7]) * 1000 }));
  return [{ key: 'linux', title: 'Linux VPS', places: 0, regions: [], url: 'https://www.interserver.net/vps/', rows: rows.filter((r, i) => rows.findIndex((x) => x.key === r.key) === i) }];
}
export function digitalocean(html: string): Group[] {
  // 只读第一张表（Basic），到下一个系列的标题为止
  const text = plain(html), from = text.search(/512 MiB 1 vCPU/), table = from < 0 ? '' : text.slice(from).split('CPU-Optimized')[0]!;
  const rows = [...table.matchAll(/(\d+) (MiB|GiB) (\d+) vCPUs? ([\d,]+) GiB (\d+) GiB \$[\d.]+ \$ ?([\d.]+)/g)].map((m): Row => {
    const ram = Number(m[1]) * (m[2] === 'GiB' ? 1024 : 1);
    return { key: `basic-${ram}-${m[3]}`, name: `Basic ${m[1]} ${m[2] === 'GiB' ? 'GB' : 'MB'} / ${m[3]} vCPU`, cpu: Number(m[3]), ram_mb: ram, disk_gb: Number(m[5]), disk_type: 'SSD', traffic_gb: Number(m[4]!.replaceAll(',', '')), port_mbps: null, usd: Number(m[6]) };
  });
  return [{ key: 'basic', title: 'Basic 云服务器', places: 0, regions: [], url: 'https://www.digitalocean.com/pricing/droplets', rows }];
}

const tb = (n: string, unit: string) => Number(n.replaceAll(',', '')) * (unit === 'TB' ? 1000 : 1);
/** 独享核心的 VDS 不收。Lite 只在写明的三个机房开放 */
const RAMNODE: [string, string, string, Region[]][] = [['standard', '标准 VPS', 'Standard VPS', []], ['premium', '高性能 VPS', 'Premium VPS', []], ['storage', '大硬盘存储 VPS', 'Storage VPS', []], ['lite', 'Lite VPS（仅 IPv6）', 'Lite VPS', ['us_west', 'us_east', 'netherlands']]];
export function ramnode(html: string): Group[] {
  const parts = plain(html).split(/(?=(?:Standard|Premium|Storage|Lite) VPS (?:–|\(IPv6)|VDS Hosting \(|Block Storage Volumes)/);
  return RAMNODE.map(([key, title, name, regions]) => {
    const text = parts.find((x) => x.startsWith(name)) ?? '', disk = /CPU (SSD|NVMe|HDD) Bandwidth/.exec(text)?.[1] ?? null;
    const known = !regions.length || /New Jersey, Los Angeles, and Netherlands/.test(text);
    return { key, title, places: known ? regions.length : 0, regions: known ? regions : [], url: 'https://ramnode.com/pricing/',
      rows: [...text.matchAll(/(\d+)(MB|GB) (\d+) Cores? (\d+)GB (\d+)(GB|TB) \$([\d.]+)\/mo/g)].map((m): Row => {
        const ram = Number(m[1]) * (m[2] === 'GB' ? 1024 : 1);
        return { key: `${key}-${ram}`, name: `${name} ${m[1]} ${m[2]}`, cpu: Number(m[3]), ram_mb: ram, disk_gb: Number(m[4]), disk_type: disk as Row['disk_type'], traffic_gb: tb(m[5]!, m[6]!), port_mbps: null, usd: Number(m[7]) };
      }) };
  });
}
/** 只读第一张表：带公网 IPv4 的 Linux 通用型 */
export function lightsail(html: string): Group[] {
  const text = /public IPv4 address Linux\/Unix Windows Linux\/Unix General Purpose (.*?) Memory optimized/i.exec(plain(html))?.[1] ?? '';
  const rows = [...text.matchAll(/\$([\d,.]+) USD\/mo ([\d.]+) GB Memory (\d+) vCPUs?\** (\d+) GB SSD Disk (\d+) (TB|GB) Transfer/g)].filter((m) => Number(m[2]) * 1024 <= MAX_MB)
    .map((m): Row => ({ key: `linux-${m[2]}`, name: `Linux ${m[2]} GB`, usd: Number(m[1]!.replace(',', '')), ram_mb: Number(m[2]) * 1024, cpu: Number(m[3]), disk_gb: Number(m[4]), disk_type: 'SSD', traffic_gb: tb(m[5]!, m[6]!), port_mbps: null }));
  return [{ key: 'linux', title: 'Lightsail 云服务器', places: 0, regions: [], url: 'https://aws.amazon.com/lightsail/pricing/', rows }];
}
type HetznerData = { Matrix: Record<string, Record<string, { cores: number; locations: Record<string, { USD?: { price: string; traffic: Record<string, unknown> } }> }>>; IP: { USD: { price: number } } };
const HETZNER: [string, string, string, Region[]][] = [['germany', '德国云服务器', 'NBG1', ['germany']], ['finland', '芬兰云服务器', 'HEL1', ['europe']], ['us', '美国云服务器', 'ASH', ['us_east']], ['singapore', '新加坡云服务器', 'SIN', ['singapore']]];
/** 内存和硬盘在商品页上，各机房的价格在官网计算器用的数据文件里，两边都有的才收。价格加上公网 IPv4 的钱 */
export function hetzner(html: string, data: HetznerData): Group[] {
  const specs = new Map([...plain(html).matchAll(/\b(CPX\d+) (?:New )?(\d+) (?:AMD|Intel) (\d+) GB (\d+) GB (NVMe|SSD)/g)].map((m) => [m[1]!, m]));
  return HETZNER.map(([key, title, site, regions]) => ({ key, title, places: 0, location: site === 'ASH' ? '阿什本' : site === 'HEL1' ? '赫尔辛基' : site === 'NBG1' ? '纽伦堡' : '新加坡', regions, stock: 'unknown', url: 'https://www.hetzner.com/cloud/regular-performance',
    rows: Object.entries(data.Matrix['Shared - Regular Performance'] ?? {}).flatMap(([name, x]): Row[] => {
      const m = specs.get(name), at = x.locations[site]?.USD, free = Math.max(...Object.keys(at?.traffic ?? {}).map(Number));
      if (!m || !at || Number(m[2]) !== x.cores || !(free > 0)) return [];
      return [{ key: name.toLowerCase(), name, cpu: x.cores, ram_mb: Number(m[3]) * 1024, disk_gb: Number(m[4]), disk_type: m[5] as Row['disk_type'], traffic_gb: free * 1000, port_mbps: null, usd: Number(at.price) + data.IP.USD.price }];
    }) }));
}

export const CLOUDS: Cloud[] = [
  { slug: 'vultr', name: 'Vultr', website: 'https://www.vultr.com', read: async (get) => {
    const [a, b] = [JSON.parse(await get('https://api.vultr.com/v2/plans?per_page=500')), JSON.parse(await get('https://api.vultr.com/v2/regions?per_page=500'))];
    return vultr(a.plans, b.regions);
  } },
  { slug: 'linode', name: 'Linode (Akamai)', website: 'https://www.linode.com', read: async (get) => {
    const [a, b] = [JSON.parse(await get('https://api.linode.com/v4/linode/types')), JSON.parse(await get('https://api.linode.com/v4/regions'))];
    return linode(a.data, b.data);
  } },
  { slug: 'interserver', name: 'InterServer', website: 'https://www.interserver.net', read: async (get) => interserver(await get('https://www.interserver.net/vps/')) },
  { slug: 'digitalocean', name: 'DigitalOcean', website: 'https://www.digitalocean.com', read: async (get) => digitalocean(await get('https://www.digitalocean.com/pricing/droplets')) },
  { slug: 'ramnode', name: 'RamNode', website: 'https://ramnode.com', read: async (get) => ramnode(await get('https://ramnode.com/pricing/')) },
  { slug: 'lightsail', name: 'AWS Lightsail', website: 'https://aws.amazon.com/lightsail/', read: async (get) => lightsail(await get('https://aws.amazon.com/lightsail/pricing/')) },
  { slug: 'hetzner', name: 'Hetzner', website: 'https://www.hetzner.com', read: async (get) => hetzner(await get('https://www.hetzner.com/cloud/regular-performance'), JSON.parse(await get('https://www.hetzner.com/_resources/app/data/bench/cloud_data.json'))) },
];

/** 整理成和其他商家一样的导入格式。一档都没读到就报错，不会把官网改版当成下架 */
export function toBatch(cloud: Pick<Cloud, 'slug' | 'name' | 'website'>, groups: Group[], at: number): Batch {
  const deals: CrawledDeal[] = [], plans: CrawledPlan[] = [];
  for (const g of groups) {
    if (!g.rows.length) continue;
    const deal = `${cloud.slug}|${g.key}`;
    deals.push({ ext_id: deal, slug: `${cloud.slug}-${g.key}`, title: g.title, regions: g.regions, location: g.location ?? (g.places ? `${g.places} 个机房，下单时选择` : '多机房，下单时选择'), routes: [], source_url: g.url });
    for (const { key, usd, ...spec } of g.rows) plans.push({ ...spec, ext_id: `${deal}|${key}`, deal, sort: 0, price_cents: Math.round(usd * 100), currency: 'USD', cycle: 'monthly', stock: g.stock ?? 'in_stock', stock_count: null, checked_at: at, url: g.url, setup_cents: null, renewal: null });
  }
  if (!plans.length) throw new Error('没有读到可用的套餐，官网可能改版了');
  plans.sort((a, b) => a.price_cents - b.price_cents).forEach((p, i) => { p.sort = i; });
  return { provider: { slug: cloud.slug, name: cloud.name, website: cloud.website }, complete: groups.every((g) => g.rows.length > 0), deals, plans };
}
export async function readClouds(slugs: string[], agent: string) {
  const get: Get = async (url) => {
    const res = await fetch(url, { headers: { 'user-agent': agent }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
    return res.text();
  };
  return Promise.all(CLOUDS.filter((c) => slugs.includes(c.slug)).map(async (c) => {
    const start = Date.now();
    try { return { cloud: c, ms: Date.now() - start, batch: toBatch(c, await c.read(get), Math.floor(Date.now() / 1000)), error: null }; }
    catch (e) { return { cloud: c, ms: Date.now() - start, batch: null, error: e instanceof Error ? e.message : String(e) }; }
  }));
}
