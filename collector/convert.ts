import type { Currency, Cycle, Region, Route, Stock } from '../src/lib/dict.ts';
import { KNOWN_ROUTES, SAME_RENEWAL, VENDORS, pageKey } from './vendors.ts';

/** resnode-radar 输出里我们用到的字段 */
export type Raw = {
  id: string; sourceId: string; providerId: string; provider: string; sourceUrl: string; observedAt?: string; fetchedAt: string;
  region?: string | null; route?: string | null; name: string; note?: string | null; hardware?: string | null; bandwidth?: string | null;
  price?: string | null; priceValue?: number | null; currency?: string | null; status: string; stockCount?: number | null; orderUrl?: string | null; diagnostic?: boolean; error?: string | null;
  /** 自己写的来源可以直接给出标题，并说明官网这次有没有承诺续费同价 */
  title?: string; sameRenewal?: boolean;
};
export type CrawledDeal = { ext_id: string; slug: string; title: string; regions: Region[]; location: string | null; routes: Route[]; source_url: string };
/** 续费证据。cents 为空表示这次在 source 上没再看到承诺，要撤掉从那里来的旧证据 */
export type RenewalEvidence = { cents: number | null; source: string; date: string };
export type CrawledPlan = {
  ext_id: string; deal: string; sort: number; name: string; cpu: number | null; ram_mb: number | null; disk_gb: number | null; disk_type: string | null;
  traffic_gb: number | null; port_mbps: number | null; price_cents: number; currency: Currency; cycle: Cycle; stock: Stock; stock_count?: number | null; checked_at: number; url: string; setup_cents?: number | null; renewal?: RenewalEvidence | null;
};
export type Batch = { provider: { slug: string; name: string; website: string }; complete: boolean; deals: CrawledDeal[]; plans: CrawledPlan[] };

const REGION: [Region, RegExp][] = [
  ['us_west', /美西|洛杉矶|圣何塞|西雅图|拉斯维加斯|凤凰城|盐湖城|los angeles|san jose|seattle/i], ['us_east', /美东|纽约|新泽西|迈阿密|new york|new jersey|miami/i],
  ['us_central', /达拉斯|芝加哥|dallas|chicago/i], ['us', /美国/], ['canada', /加拿大/], ['hongkong', /香港|^HK/], ['japan', /日本/], ['singapore', /新加坡/],
  ['taiwan', /台湾/], ['korea', /韩国|kr-icn/], ['germany', /德国/], ['netherlands', /荷兰/], ['uk', /英国/],
  ['europe', /法国|波兰|芬兰|瑞典|西班牙|意大利|瑞士|奥地利|挪威|爱沙尼亚|拉脱维亚|立陶宛|罗马尼亚|保加利亚|捷克|比利时|葡萄牙|爱尔兰|丹麦|匈牙利/], ['asia', /澳大利亚|印度|越南|菲律宾|马来西亚|泰国|印尼/],
];
const ROUTE: [Route, RegExp][] = [
  ['cn2gia', /cn2 ?gia/i], ['as9929', /9929/], ['cmin2', /cmin2/i], ['as4837', /4837/], ['cmi', /\bcmi\b/i],
  ['softbank', /softbank|软银|\biij\b/i], ['isp', /双 ?isp|住宅|家宽/i], ['nat', /\bnat\b/i],
];
const CYCLE: [Cycle, RegExp][] = [
  ['triennial', /三年|triennial/i], ['biennial', /两年|二年|biennial/i], ['semiannual', /半年|semi-?annual/i],
  ['quarterly', /季|quarter/i], ['monthly', /月|month|\/\s*mo\b/i], ['yearly', /年|annual|year|\/\s*yr\b/i],
];
const CURRENCY: Record<string, Currency> = { USD: 'USD', EUR: 'EUR', GBP: 'GBP', CNY: 'CNY', HKD: 'HKD', CAD: 'CAD', JPY: 'JPY' };
/** 价格里写明了货币就用它，只有“$”“¥”时查商家设置，都没有就不猜 */
const CODES: [Currency, RegExp][] = [['CNY', /CNY|RMB|元/], ['HKD', /HKD|HK\$/], ['USD', /USD|US\$/], ['EUR', /EUR|€/], ['GBP', /GBP|£/], ['CAD', /CAD|CA\$/], ['JPY', /JPY/]];
const currencyOf = (r: Raw) => CURRENCY[r.currency ?? ''] ?? (r.currency || /NT\$|TWD|AUD|A\$/.test(r.price ?? '') ? undefined : CODES.find(([, re]) => re.test(r.price ?? ''))?.[0] ?? VENDORS[r.providerId]?.currency);
const STOCK: Record<string, Stock> = { available: 'in_stock', unavailable: 'out_of_stock' };

const beijingDay = (seconds: number) => new Date((seconds + 28800) * 1000).toISOString().slice(0, 10);

/** FNV-1a，只用来给中文分组生成固定的短网址 */
const shortHash = (s: string) => {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(s)) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
};
const quantity = (text: string, re: RegExp, big: RegExp, factor: number) => {
  const m = re.exec(text);
  return m ? Math.round(Number(m[1]) * (big.test(m[2]!) ? factor : 1)) : null;
};
const RAM = /(\d+(?:\.\d+)?)\s*(MiB|MB?|GiB|GB?)(?![a-z])/i, DISK = /(\d+(?:\.\d+)?)\s*(GiB|GB?|TiB|TB?)(?![a-z])/i;
export function specs(hardware: string, bandwidth: string) {
  // 有的写“1核 | 1G 內存”，有的写“CPU | 1 vCore / RAM | 1 GB”，只按最外层分
  const parts = hardware.split(hardware.includes(' / ') ? ' / ' : ' | ');
  const num = (re: RegExp) => { const m = re.exec(hardware); return m ? Number(m[1]) : null; };
  // “1*E5v4”“1H”“单独一个 1”都是核心数
  const cpu = num(/(\d+(?:\.\d+)?)\s*\+?\s*(?:x\s|\*|v?\s?cpu|核|v?cores?\b|h\d|h(?= \/))/i) ?? num(/(\d+)\s*(?:amd|intel)[\s\w]*? cores?\b/i) ?? num(/cpu\s*(?:cores?)?\s*[:：]?\s*(\d+)/i) ?? num(/^(\d{1,2})(?= \/ )/);
  // 写明是内存、硬盘的优先，没写明时按“核心 / 内存 / 硬盘”的顺序取
  const find = (label: RegExp, not: RegExp, i: number, unit: RegExp) => parts.find((p) => label.test(p) && !not.test(p) && unit.test(p)) ?? (parts[i] && !not.test(parts[i]!) ? parts[i]! : '');
  const ram = find(/ram|memory|内存|內存|記憶體|ddr\d/i, /ssd|nvme|hdd|硬盘|磁盤|storage/i, 1, RAM);
  const disk = find(/ssd|nvme|hdd|disk|storage|硬盘|磁盤|系统盘|空间/i, /ddr\d|\bram\b|memory|内存|內存/i, 2, DISK);
  return {
    cpu,
    ram_mb: quantity(ram, RAM, /^g/i, 1024),
    disk_gb: /\d-\d+\s*GB/i.test(disk) ? null : quantity(disk, DISK, /^t/i, 1000),
    disk_type: /nvme/i.test(disk) ? 'NVMe' : /ssd/i.test(disk) ? 'SSD' : /hdd/i.test(disk) ? 'HDD' : null,
    traffic_gb: /不限|无限制|無限制|unmetered|unlimited/i.test(bandwidth) ? -1 : quantity(bandwidth, /(\d+(?:\.\d+)?)\s*(GiB|TiB|GB|TB|T|G(?=\s*(?:单向|双向)))(?![a-z])/i, /^t/i, 1000),
    // “1000/100 Mbps” 分不清上下行，留空；“200M”“1G” 只在开头出现时才当作带宽
    port_mbps: /\d\/\d+\s*Mbps/i.test(bandwidth) ? null
      : quantity(bandwidth, /(\d+(?:\.\d+)?)\s*(Mbps|Gbps|Gb\/s|Gigabit|Megabit)/i, /^g/i, 1000) ?? quantity(bandwidth, /^(?:带宽：)?(\d+(?:\.\d+)?)(m|g)(?= \/ |（)/i, /^g/i, 1000),
  };
}

/** 官网常见的英文写法换成中文，其余原样保留 */
const WORDS: [RegExp, string][] = [
  [/\b(?:HK )?Global Including CNIX\b/i, '国际线路（含 CNIX）'], [/\b(?:HK )?Global BGP\b/i, '国际 BGP'], [/\b(?:LA |HK )?China Optimized\b/i, '大陆优化'],
  [/\bNative IP\b/i, '原生 IP'], [/\bNew Territories (\d)/i, '新界 $1 区'], [/\bLos Angeles\b/i, '洛杉矶'], [/\bTokyo\b/i, '东京'], [/\bSingapore\b/i, '新加坡'],
  [/\bSoftbank\b/i, '软银'], [/\bChina\s*Mainland\s*Optimized\b/i, '大陆优化'], [/\bSeednet\b/i, 'SeedNet'], [/\bHiNet\b/i, 'HiNet'], [/\b(?:SG|JP|HK|DE|USA) Standard\b/, '标准版'], [/\b(?:SG|JP|HK|DE|USA) Premium\b/, '高级版'], [/\b(?:SG|JP|HK|DE|USA) Pro\b/, 'Pro 版'],
  [/^HKBPG-?/, '香港 '], [/^日本JP/, '日本 '], [/HINET/g, 'HiNet '],
];
/** 中英文之间补空格，合并重复的词 */
const tidy = (s: string) => s.replace(/(\p{Script=Han})([A-Za-z0-9])/gu, '$1 $2').replace(/([A-Za-z0-9])(\p{Script=Han})/gu, '$1 $2')
  .replace(/\s*\/\s*/g, ' / ').replace(/\s+/g, ' ').replace(/）\s+/g, '）').replace(/VDS VPS$/, 'VDS').replace(/(^|\s)(\S+)(?: \2)+(?=\s|$)/g, '$1$2').trim();
const zh = (s: string) => tidy(WORDS.reduce((t, [re, to]) => t.replace(re, to), s));
function titleOf(place: string, route: string, series: string | null, ipv6Only: boolean): string {
  // “[HINET家宽|2区] 苗栗-NAT” 这种写法改成 “台湾 苗栗 NAT HiNet 家宽（2 区）”
  const tagged = /^\[([^|\]]+)\|([^\]]+)\]\s*(.+)$/.exec(series ?? '');
  if (tagged) return zh(`${place} ${tagged[3]!.replace(/-/g, ' ')} ${tagged[1]}（${tidy(tagged[2]!)}）`);
  if (series && /\p{Script=Han}/u.test(series)) return zh(series);
  const uniq = (list: string[]) => list.filter((x, i) => list.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
  // 成串的 AS 编号和“ · ”后面的宣传语不进标题，线路标签里已经有了
  const line = uniq(route.split(' · ')[0]!.split(' / ').filter((x) => !/^AS\d+$/.test(x))).join(' / ').replace(/\s*VPS$/i, '').replace(ipv6Only ? /\s*IPv6\b/i : /$^/, '');
  const words = [place, series, line].filter(Boolean).map((x) => zh(x!));
  return tidy([...words, /China mobile optimized/i.test(route) && '移动优化', 'VPS'].filter(Boolean).join(' ')) + (ipv6Only ? '（仅 IPv6）' : '');
}

/** 把抓取结果整理成每家商家一份。看不懂价格或付款周期的套餐直接跳过，不猜。 */
export function convert(records: Raw[]): { batches: Batch[]; skipped: string[] } {
  const skipped: string[] = [];
  const batches = [...Map.groupBy(records, (r) => r.providerId)].map(([slug, rows]): Batch => {
    const deals = new Map<string, CrawledDeal>();
    const plans: CrawledPlan[] = [];
    const seen = new Set<string>(), ids = new Set<string>();
    for (const raw of rows) {
      const r = raw.diagnostic || !VENDORS[slug]?.fix ? raw : VENDORS[slug]!.fix!(raw);
      if (!r) continue;
      // 官网对缺货的套餐常常不给下单链接，这时用所在的分类页
      const url = r.orderUrl ?? (r.status === 'unavailable' ? r.sourceUrl : r.diagnostic ? null : VENDORS[slug]?.link ?? null);
      if (r.diagnostic || !url) { skipped.push(`${r.provider}：${r.error ?? '没有可用数据'}`); continue; }
      const price = r.price ?? '';
      const vendor = VENDORS[slug];
      if (vendor?.skip?.test(r.name)) continue;
      const currency = currencyOf(r);
      const cycle = CYCLE.find(([, re]) => re.test(price))?.[0];
      const cents = Math.round((r.priceValue ?? 0) * 100);
      if (!currency || !cycle || !(cents > 0)) { skipped.push(`${r.provider} ${r.name}：价格看不懂（${price || '空'}）`); continue; }

      // 有的商家卖完后在名称里加“已售罄”。去掉它，才认得出是同一款，不会当成上新
      const name = r.name.replace(/\s+\d+ 可用$/, '').replace(/\s*[-–|（(\[【]?\s*(?:已售罄|已售完|售罄|缺货|补货中|sold\s?out|out of stock)\s*[)）\]】]?$/i, '') || r.name;
      const [series, variant] = name.includes(' · ') ? [name.slice(0, name.indexOf(' · ')), name.slice(name.indexOf(' · ') + 3)] : [null, name];
      // 编号结尾是 16 位哈希时，它由网址算出来，同一款从不同页面读到会变，改用“地区 + 线路 + 名称 + 周期”
      const unstable = /:[0-9a-f]{16}$/.test(r.id);
      const place = r.region ?? '';
      const fold = (x: string) => (vendor ? x.toLowerCase() : x);
      const route = unstable ? [...new Map((r.route ?? '').split(' / ').map((x) => x.replace(/\s+/g, '')).map((x) => [fold(x), x])).values()].join(' / ') : r.route ?? '';
      const page = vendor?.pages ? pageKey(r.sourceUrl) : null;
      const label = page == null ? null : vendor!.pages![page] ?? null;
      const ext = (r.title ? [slug, r.title] : vendor?.title ? [slug, 'all'] : label != null ? [slug, place, page] : [slug, place, fold(route), series]).filter(Boolean).join('|');
      const many = /多地区/.test(place) || !!vendor?.title || (!!vendor && !place);
      // 美国要分东西部，城市常写在套餐名或说明里
      const region = REGION.find(([, re]) => re.test(/美国/.test(place) ? `${place} ${label ?? ''} ${r.name} ${r.note ?? ''}` : place || r.name))?.[0] ?? 'other';
      // “香港 / 日本”这样一款有几个机房的，几个地区都要标上
      const areas = place.includes(' / ') ? [...new Set(place.split(' / ').flatMap((x) => REGION.find(([, re]) => re.test(x))?.[0] ?? []))] : [region];
      // 端口转发的共享 IP 有时只写在带宽一栏
      const routes = ROUTE.filter(([, re]) => re.test(route)).map(([k]) => k);
      if (!routes.includes('nat') && /\bnat\b|\d+\s*端口/i.test(`${r.name} ${r.bandwidth ?? ''}`)) routes.push('nat');
      const deal = deals.get(ext);
      if (deal) {
        for (const k of routes) if (!deal.routes.includes(k)) deal.routes.push(k);
        if (!many) for (const x of areas) if (!deal.regions.includes(x)) deal.regions.push(x);
      } else {
        deals.set(ext, {
          ext_id: ext, slug: `${slug}-${shortHash(ext)}`,
          title: r.title ?? vendor?.title ?? (label != null ? tidy(`${many ? '' : place} ${label} VPS`) : titleOf(many ? '多机房可选' : place, route, series, /ipv6/i.test(r.bandwidth ?? '') && !/ipv4/i.test(r.bandwidth ?? ''))),
          regions: many ? [] : areas, location: many ? '多机房，下单时选择' : region === 'other' ? place || null : null,
          routes, source_url: r.sourceUrl,
        });
      }
      // 有的官网在首页和分类页各列一次同一款
      const same = [ext, variant, cents, currency, cycle, r.hardware].join('|').replace(/[✓\s]/g, '');
      if (seen.has(same)) continue;
      seen.add(same);
      // 同名的几档用购买链接区分
      let id = unstable ? `${ext}|${variant}|${cycle}` : r.id;
      if (ids.has(id)) id += `|${pageKey(url)}`;
      if (ids.has(id)) { skipped.push(`${r.provider} ${r.name}：和另一档重名，分不清`); continue; }
      ids.add(id);
      const known = SAME_RENEWAL[id];
      const checked = Math.floor(Date.parse(r.observedAt ?? r.fetchedAt) / 1000);
      const plan: CrawledPlan = {
        ext_id: id, deal: ext, sort: 0, name: variant, ...specs(r.hardware ?? '', r.bandwidth ?? ''),
        price_cents: cents, currency, cycle, stock: r.stockCount===0?'out_of_stock':STOCK[r.status] ?? (vendor?.orderable && r.orderUrl ? 'in_stock' : 'unknown'),
        stock_count: Number.isSafeInteger(r.stockCount) && r.stockCount!>=0?r.stockCount:null,
        checked_at: checked, url,
        setup_cents: vendor?.setup?.[pageKey(r.sourceUrl)] ?? null,
        renewal: r.sameRenewal != null ? { cents: r.sameRenewal ? cents : null, source: r.sourceUrl, date: beijingDay(checked) }
          : known?.cents === cents ? known : null,
      };
      plans.push(plan);
      // 搬瓦工的年付价写在备注里，比月付便宜，单独算一种付法
      const yearly = cycle === 'yearly' ? null : /年付 USD (\d+(?:\.\d+)?)/.exec(r.note ?? '');
      if (yearly && currency === 'USD') plans.push({ ...plan, ext_id: `${plan.ext_id}|yearly`, price_cents: Math.round(Number(yearly[1]) * 100), cycle: 'yearly', renewal: null });
    }
    for (const d of deals.values()) if (!d.routes.length) d.routes = [...(KNOWN_ROUTES.find(([re]) => re.test(d.ext_id))?.[1] ?? [])];
    plans.sort((a, b) => a.price_cents - b.price_cents).forEach((p, i) => { p.sort = i; });
    return {
      provider: { slug, name: rows[0]!.provider, website: new URL(rows[0]!.sourceUrl).origin },
      // 有任何一个来源没读全，就不能凭“没看到”判断套餐下架
      complete: rows.every((r) => !r.diagnostic && r.status !== 'error' && r.status !== 'blocked'),
      deals: [...deals.values()], plans,
    };
  });
  return { batches: batches.filter((b) => b.plans.length > 0), skipped };
}
