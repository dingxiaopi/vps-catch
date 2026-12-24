import { REGIONS, type Currency, type Region, type Route } from './dict';
import { UNLIMITED_TB, amount, regionGroup, type Filters } from './filter';
import { toCny, type Rates } from './format';

/** 繁体和英文写法统一成站内用词 */
const ALIASES: [RegExp, string][] = [
  [/東京/g, '东京'], [/[臺台]灣/g, '台湾'], [/韓國/g, '韩国'], [/美國/g, '美国'], [/德國/g, '德国'], [/英國/g, '英国'], [/荷蘭/g, '荷兰'], [/洛杉磯/g, '洛杉矶'],
  [/無限/g, '无限'], [/不限量/g, '不限流量'], [/硬碟|磁碟/g, '硬盘'], [/記憶體|內存/g, '内存'], [/續費/g, '续费'], [/狮城/g, '新加坡'], [/美国西部|西海岸/g, '美西'], [/美国东部|东海岸/g, '美东'],
];
const word = (s: string) => new RegExp(`(?<![a-z0-9])(?:${s})(?![a-z0-9$])`, 'gi');
const PLACES: [RegExp, Region][] = [
  [word('hk|hong ?kong'), 'hongkong'], [word('jp|japan'), 'japan'], [word('sg|singapore'), 'singapore'], [word('tw|taiwan'), 'taiwan'], [word('kr|korea'), 'korea'],
  [word('us|usa'), 'us'], [word('de|germany'), 'germany'], [word('uk'), 'uk'], [word('nl|netherlands'), 'netherlands'], [word('canada'), 'canada'],
];
const LABELS = (Object.entries(REGIONS) as [Region, string][]).filter(([k]) => k !== 'other');
const LABEL = LABELS.map(([, v]) => v).join('|');

const DIGITS: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
/** 千以内的中文数字，写得不规范就返回 null */
function chinese(s: string): number | null {
  const m = /^(?:([一二两三四五六七八九])千)?(?:([一二两三四五六七八九])?(百))?(?:([一二两三四五六七八九])?(十))?([一二两三四五六七八九])?$/.exec(s);
  if (!m) return null;
  return (DIGITS[m[1]!] ?? 0) * 1000 + (m[3] ? (DIGITS[m[2]!] ?? 1) * 100 : 0) + (m[5] ? (DIGITS[m[4]!] ?? 1) * 10 : 0) + (DIGITS[m[6]!] ?? 0) || null;
}

const N = '(\\d+(?:\\.\\d+)?)';
const SIGN = 'us\\$|hk\\$|\\$|¥|€|£';
const UNIT = '元|块钱?|人民币|rmb|r|cny|美元|美金|美刀|刀|usd|欧元|eur|英镑|gbp|港币|港元|hkd';
const MAX = '(?:不超过|不高于|低于|小于|最多|预算|≤|<=?)?\\s*';
const WITHIN = '(?:\\s*(?:以内|以下|之内|左右|封顶))?';
const PERIODS: [RegExp, number][] = [[/半年/, 2], [/季|q(?:tr|uarter)/i, 4], [/月|mo/i, 12], [/年|y/i, 1]];
const perYear = (s: string) => PERIODS.find(([re]) => re.test(s))![1];
const currencyOf = (s: string): Currency => (/us|美|刀|^\$/i.test(s) ? 'USD' : /hk|港/i.test(s) ? 'HKD' : /eur|€|欧/i.test(s) ? 'EUR' : /gbp|£|镑/i.test(s) ? 'GBP' : 'CNY');

/** “每月 30 元”“年付 $20”。后面跟着字母或“核”的数字是配置，不是钱 */
const PERIOD_FIRST = new RegExp(`(每个?月|一个月|月付|月租|月均|每年|一年|年付|年均|每季度?|季付|半年付?)\\s*${MAX}(${SIGN})?\\s*${N}\\s*(${UNIT})?${WITHIN}(?![\\d.a-z核])(?!\\s*(?:${UNIT}|以上|起))`, 'gi');
/** “$20/年”“50 元每年”“100 元以内” */
const MONEY_FIRST = new RegExp(`${MAX}(?:(${SIGN})\\s*${N}|${N}\\s*(${UNIT}))(?![\\d.a-z])${WITHIN}(?!\\s*(?:以上|起))(?:\\s*(?:/|每|一)?\\s*(个?月付?|半年付?|年付?|季付?|month|mo|year|yr|y)(?![a-z]))?`, 'gi');
const BARE = new RegExp(`(?<![\\d.$€£¥]\\s*)${N}\\s*(?:以内|以下|之内|内(?!存))|(?:不超过|不高于|低于|小于|最多|预算)\\s*${N}(?![\\d.a-z核])`, 'gi');
/** “20一个月”“200/年”，没写币种的按人民币 */
const NO_UNIT = new RegExp(`(?<![\\d.$€£¥]\\s*)${N}\\s*(?:/|每|一)\\s*(个?月|年)`, 'g');
/** “30-50元”只取上限，下限没有对应的筛选 */
const RANGE = new RegExp(`(?<![\\d.])\\d+(?:\\.\\d+)?\\s*(?:-|~|到|至)\\s*(?=\\d+(?:\\.\\d+)?\\s*(?:${UNIT}|以内|以下|之内|/|每|一))`, 'gi');

const ROUTE_WORDS: [Route, RegExp][] = [
  ['cn2gia', /cn2\s*gia/gi], ['as9929', word('(?:as)?9929')], ['cmin2', word('cmin2')], ['as4837', word('(?:as)?4837')],
  ['softbank', /软银(?:线路)?|(?<![a-z0-9])iij(?![a-z0-9])/gi], ['isp', /住宅\s*ip|双\s*isp|家宽|住宅/gi], ['nat', word('nat')],
];
/** 城市所在的地区。套餐常常只写国家，按城市搜不到时，用它指一条路 */
const CITIES: [RegExp, Region][] = [
  [/东京|大阪|tokyo|osaka/i, 'japan'], [/首尔|春川|seoul/i, 'korea'], [/台北|彰化|taipei/i, 'taiwan'], [/伦敦|london/i, 'uk'], [/法兰克福|杜塞尔多夫|纽伦堡|frankfurt/i, 'germany'], [/阿姆斯特丹|amsterdam/i, 'netherlands'],
  [/洛杉矶|圣何塞|硅谷|西雅图|凤凰城|拉斯维加斯|los angeles|san jose|seattle/i, 'us_west'], [/达拉斯|芝加哥|dallas|chicago/i, 'us_central'], [/纽约|新泽西|迈阿密|阿什本|亚特兰大|new york|miami/i, 'us_east'], [/多伦多|蒙特利尔|温哥华|toronto|montreal/i, 'canada'],
];
export function cityIn(q: string): { city: string; region: Region } | null {
  for (const [re, region] of CITIES) { const m = re.exec(q); if (m) return { city: m[0], region }; }
  return null;
}
const FILLER = /至少|最低|最少|预算|需要|想要|想买|求推荐|推荐|便宜(?:点|一点)?|一台|的机器|机器|小鸡|服务器|左右|以上|[，,。、；;！!？?]|(?<![a-z0-9])vps(?![a-z0-9])/gi;

/**
 * 把搜索框里明确的条件提取成筛选项，其他文字保留为关键词。
 * 金额没写周期时按每年算，识别出的条件都会显示成可以去掉的标签。没给汇率时不处理外币。
 */
export function searchFilters(f: Filters, rates?: Rates): Filters {
  if (!f.q) return { ...f, page: 1 };
  const out = { ...f, page: 1 };
  let q = f.q.normalize('NFKC');
  for (const [re, to] of ALIASES) q = q.replace(re, to);
  for (const [re, key] of PLACES) q = q.replace(re, ` ${REGIONS[key]} `);
  q = q.replace(/\s+or\s+/gi, '或').replace(/单核/g, '1核').replace(/双核/g, '2核')
    .replace(new RegExp(`[一二两三四五六七八九十百千]+(?=\\s*(?:${UNIT}|核|g(?![a-z])))`, 'gi'), (raw) => String(chinese(raw) ?? raw))
    // 只用空格隔开的几个地区，也当作任选其一
    .replace(new RegExp(`(?:${LABEL})(?:\\s+(?:${LABEL}))+`, 'g'), (raw) => [...new Set(raw.split(/\s+/))].join('或'));
  const { term } = regionGroup(q);
  if (term) {
    q = q.replace(term, ' ');
    if (out.region && !term.includes(REGIONS[out.region])) out.region = '';
  }
  const take = (re: RegExp, use: (m: string[]) => boolean) => { q = q.replace(re, (...m) => (use(m as string[]) ? ' ' : m[0])); };
  const tera = (n: string, unit: string) => amount(String(Number(n) * (/^t/i.test(unit) ? 1000 : 1)));

  take(/(?:续费同价|同价续费)/g, () => (out.same = true));
  take(/有货|现货/g, () => (out.stock = true));
  // 流量和硬盘要先于内存和金额，否则“每月 2T 流量”“20G SSD”会认错
  take(/(?:不限|无限)\s*流量|流量\s*(?:不限|无限)/g, () => !!(out.tb = UNLIMITED_TB));
  take(/(?:每月|月)?\s*(\d+(?:\.\d+)?)\s*([tg])b?\s*(?:\/\s*月|每月)?\s*(?:以上)?\s*(?:的)?(?:月)?流量(?!\d)(?:\s*(?:\/\s*月|每月))?/gi, ([, n, u]) => { const v = tera(n!, u!) / 1000; if (v) out.tb = v; return !!v; });
  take(/(?:月)?流量\s*(?:至少|≥|>=?)?\s*(\d+(?:\.\d+)?)\s*([tg])b?(?![a-z])/gi, ([, n, u]) => { const v = tera(n!, u!) / 1000; if (v) out.tb = v; return !!v; });
  take(/大流量/g, () => !!(out.tb ||= 5));
  const disk = '(?:ssd|nvme|hdd)?\\s*(?:系统盘|数据盘|硬盘|磁盘|存储|空间)';
  take(new RegExp(`${N}\\s*([tg])b?\\s*(?:的)?(?:${disk}|ssd|nvme|hdd)(?!\\d)`, 'gi'), ([, n, u]) => { const v = tera(n!, u!); if (v) out.disk = v; return !!v; });
  take(new RegExp(`(?:大硬盘|${disk})\\s*(?:至少|≥|>=?)?\\s*${N}\\s*([tg])b?(?![a-z])(?!\\s*内存)`, 'gi'), ([, n, u]) => { const v = tera(n!, u!); if (v) out.disk = v; return !!v; });
  take(/大硬盘/g, () => !!(out.disk ||= 100));

  take(/(?:带宽|端口)?\s*(\d+(?:\.\d+)?)\s*(?:([mg])bps|([mg])b?\s*(?:的)?(?:大)?(?:带宽|端口|口))/gi, ([, n, a, b]) => { const v = amount(String(Number(n) * (/g/i.test((a ?? b)!) ? 1000 : 1))); if (v) out.port = v; return !!v; });
  take(/(?:带宽|端口)\s*(\d+(?:\.\d+)?)\s*([mg])b?(?![a-z])/gi, ([, n, u]) => { const v = amount(String(Number(n) * (/g/i.test(u!) ? 1000 : 1))); if (v) out.port = v; return !!v; });

  // 金额前后没写周期，但别处写了“月付”，按那个周期算
  const period = /月付|月租|每月/.test(q) ? 12 : 1;
  const cap = (n: string, currency: Currency, times: number) => {
    if (currency !== 'CNY' && !rates) return false;
    const year = toCny(Number(n) * 100, currency, rates ?? {}) * times;
    // 外币折算后向上取整，免得正好这个价的套餐被舍入误差挡在外面
    const v = amount(currency === 'CNY' ? year.toFixed(2) : String(Math.ceil(year - 1e-6)));
    if (v) out.cap = v;
    return !!v;
  };
  const cycle = (s: string) => { if (/月付/.test(s)) out.cycle = 'monthly'; if (/年付/.test(s) && !/半年/.test(s)) out.cycle = 'yearly'; };
  q = q.replace(RANGE, '');
  take(PERIOD_FIRST, ([, p, sign, n, unit]) => { const ok = cap(n!, currencyOf(sign ?? unit ?? ''), perYear(p!)); if (ok) cycle(p!); return ok; });
  take(MONEY_FIRST, ([, sign, a, b, unit, p]) => { const ok = cap((a ?? b)!, currencyOf((sign ?? unit)!), p ? perYear(p) : period); if (ok) cycle(p ?? ''); return ok; });
  take(NO_UNIT, ([, n, p]) => cap(n!, 'CNY', perYear(p!)));
  take(BARE, ([, a, b]) => cap((a ?? b)!, 'CNY', period));
  take(/半年付|季付|月付/g, () => !!(out.cycle = 'monthly'));
  take(/[两二三]?年付/g, () => !!(out.cycle = 'yearly'));

  take(/(\d+(?:\.\d+)?)\s*(?:核心?|vcpu|cores?(?![a-z])|[ch](?=\s*\d+(?:\.\d+)?\s*g)|c(?![a-z0-9]))/gi, ([, n]) => { const v = amount(n); if (v) out.cpu = v; return !!v; });
  const ram = '(?:内存|ram)';
  const memory = (n: string, u: string) => { const v = amount(String(Number(n) / (/^m/i.test(u) ? 1024 : 1))); if (v) out.ram = v; return !!v; };
  take(new RegExp(`${ram}\\s*(?:至少|≥|>=?)?\\s*${N}\\s*([mg])b?(?![a-z])`, 'gi'), ([, n, u]) => memory(n!, u!));
  take(new RegExp(`${N}\\s*([mg])b?(?![a-z])\\s*(?:的)?${ram}(?!\\d)`, 'gi'), ([, n, u]) => memory(n!, u!));
  take(/(\d+(?:\.\d+)?)\s*gb?(?![a-z])/gi, ([, n]) => memory(n!, 'g'));
  // 只写“100M”多半是带宽，常见的内存容量才当作内存，剩下的整数当带宽
  take(/(?<![\d.])(128|192|256|384|512|768)\s*mb?(?![a-z])/gi, ([, n]) => memory(n!, 'm'));
  take(/(?<![\d.])(10|20|30|50|100|150|200|300|500|1000)\s*m(?![a-z])/gi, ([, n]) => !!(out.port = Number(n)));

  for (const [key, re] of ROUTE_WORDS) {
    if (q.search(re) < 0) continue;
    out.route = key;
    q = q.replace(re, ' ');
    break;
  }
  if (!term) for (const [key, label] of LABELS) if (q.includes(label)) {
    out.region = key;
    q = q.replace(label, ' ');
    break;
  }
  out.q = [term, q.replace(FILLER, ' ').replace(/(^|\s)的(?=\s|$)/g, ' ')].filter(Boolean).join(' ').trim().replace(/\s+/g, ' ');
  return out;
}
