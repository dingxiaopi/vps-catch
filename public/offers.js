// 从一段促销文里认出每一档报价。在浏览器里运行，原文不发给服务器。拿不准的留空，不猜
// 位数设上限，免得一长串数字让正则反复回溯
const N = '(?<!\\d)(\\d{1,6}(?:\\.\\d{1,3})?)(?!\\d)';
// us 和 la 是英文常用词，只认大写。HK$、US$ 是币种，不算地区
const PLACES = [
  ['hongkong', /香港|hong ?kong|\bhkg?\b(?!\$)/i], ['japan', /日本|东京|大阪|\bjapan\b|\btokyo\b|\bosaka\b|\bjp\b/i], ['singapore', /新加坡|狮城|\bsingapore\b|\bsg\b/i],
  ['taiwan', /台湾|台北|\btaiwan\b|\btaipei\b|\btw\b/i], ['korea', /韩国|首尔|\bkorea\b|\bseoul\b|\bkr\b/i],
  ['us_west', /美西|洛杉矶|圣何塞|西雅图|拉斯维加斯|凤凰城|[Ll]os [Aa]ngeles|LOS ANGELES|\bLAX?\b|[Ss]an [Jj]ose|[Ss]eattle|[Ll]as [Vv]egas|[Pp]hoenix/],
  ['us_central', /美国中部|达拉斯|芝加哥|\bdallas\b|\bchicago\b|kansas|texas|houston|denver|\bohio\b|detroit/i], ['us_east', /美东|纽约|迈阿密|new york|\bnyc\b|new jersey|buffalo|miami|ashburn|virginia|atlanta|tampa|florida/i],
  ['canada', /加拿大|\bcanada\b|toronto|montreal|vancouver/i], ['germany', /德国|法兰克福|\bgermany\b|frankfurt|falkenstein|nuremberg/i],
  ['netherlands', /荷兰|阿姆斯特丹|netherlands|amsterdam/i], ['uk', /英国|伦敦|\bunited kingdom\b|\blondon\b|\buk\b/i], ['europe', /欧洲|法国|芬兰|波兰|\b(?:europe|france|paris|poland|warsaw|finland|helsinki|sweden|stockholm|romania|spain|madrid|italy|milan|zurich|vienna)\b/i],
  ['asia', /澳大利亚|悉尼|印度|越南|马来西亚|\b(?:australia|sydney|india|mumbai|vietnam|malaysia|thailand|indonesia)\b/i], ['us', /美国|\bUSA?\b(?!\s*\$)|United States/],
];
/** 美西、美东同时算美国，写了具体的就不再报“美国” */
function placesIn(text) {
  const all = PLACES.filter(([, re]) => re.test(text)).map(([k]) => k);
  return all.some((k) => k.startsWith('us_')) ? all.filter((k) => k !== 'us') : all;
}

const CYCLES = [
  ['triennial', /三年|3\s*年|trienn|(?:3|three)[- ]?years?/i], ['biennial', /两年|二年|2\s*年|bienn|(?:2|two)[- ]?years?/i],
  ['semiannual', /半年|semi-?annual|(?:6|six)[- ]?months?/i], ['quarterly', /季|quarter|\bqtr\b|(?:3|three)[- ]?months?/i],
  ['monthly', /月|month|\bmo\b|\/\s*m\b/i], ['yearly', /年|year|annual|annum|\byr\b|\/\s*y\b/i],
];
const cycleOf = (s) => CYCLES.find(([, re]) => re.test(s))?.[0] ?? null;
const PERIOD = '三年付?|[两二]年付?|半年付?|季度?付?|个?月付?|年付?|[23]\\s*years?|[36]\\s*months?|semi-?annual(?:ly)?|bienn\\w+|trienn\\w+|quarter(?:ly)?|qtr|months?|monthly|mo|m|years?|yearly|annual(?:ly)?|annum|yr|y';
const SIGN = 'US\\$|HK\\$|CA?\\$|USD|EUR|GBP|HKD|CAD|CNY|RMB|[$€£¥]';
const UNIT = '美元|美金|美刀|刀|人民币|元|块|欧元|英镑|港币|港元|USD|EUR|GBP|HKD|CAD|CNY|RMB|[$€£¥]';
const currencyOf = (s) => (/hk|港/i.test(s) ? 'HKD' : /^ca?\$|cad/i.test(s) ? 'CAD' : /[$]|usd|美|刀/i.test(s) ? 'USD' : /€|eur|欧/i.test(s) ? 'EUR' : /£|gbp|镑/i.test(s) ? 'GBP' : 'CNY');
const PRICE = new RegExp(
  `(?:(每个?月|每年|一年|(?:${PERIOD}))\\s*[:：]?\\s*(?:只要|仅需?|only)?\\s*)?(?:(?<![a-z])(${SIGN})\\s*${N}|(?<![\\d.])${N}\\s*(${UNIT})(?![a-z]))(?:\\s*(?:USD|EUR|GBP|CNY|RMB))?(?:\\s*(?:/|per|an?\\b|每|一)?\\s*(${PERIOD})(?![a-z]))?`, 'gi');

function pricesIn(line) {
  return [...line.matchAll(PRICE)].flatMap((m) => {
    const price = Number(m[3] ?? m[4]);
    if (!(price > 0)) return [];
    // “减 5 美元”“送 $100”“原价”“$1000 奖金”不是要付的钱，按周、按天、按小时卖的也不比
    const before = line.slice(Math.max(0, m.index - 12), m.index), after = line.slice(m.index + m[0].length, m.index + m[0].length + 40);
    if (/(?:减|省|送|返|优惠券|原价|奖金|save|off|credit|worth|was|\d\s*x)\s*$/i.test(before)) return [];
    if (/^\+?\s*(?:(?:in|account|christmas|xmas|cash|black friday|worth of)\s+)*(?:off\b|credits?\b|giveaway|prizes?\b|cash\b|gift|bonus|coupon|代金券|余额|优惠券|奖)/i.test(after)) return [];
    if (/^\s*(?:\/|per|an?\b|每)\s*(?:wk|week|day|hr|hour|h\b|周|天|日|小时)/i.test(after)) return [];
    return [{ price, currency: currencyOf(m[2] ?? m[5]), cycle: cycleOf(m[6] ?? '') ?? cycleOf(m[1] ?? '') }];
  });
}

const DISK = '(?:nvme|ssd|hdd|硬盘|磁盘|系统盘|数据盘|存储|storage|disk|raid)', FLOW = '(?:流量|bandwidth|traffic|transfer|bw|data)', PORT = '(?:带宽|端口|口|port|uplink|network|网络)';
/** 没写“内存”两个字时，只认内存常见的大小。5G、10G 多半是网络，100G 多半是硬盘 */
const SIZES = new Set([0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128]);
/** 先去掉价格、流量、硬盘和带宽，剩下的 G 才可能是内存 */
function specsIn(text) {
  let s = text.replace(PRICE, ' ');
  const cut = (re) => (s = s.replace(new RegExp(re, 'gi'), ' '));
  const cpu = new RegExp(`${N}\\s*[x×*]?\\s*(?:核心?|v?cpus?(?![a-z])|v?cores?(?![a-z])|c(?=\\s*\\d|\\b))|(?:cpu|v?cores?|处理器|核心)\\s*[:：]?\\s*${N}(?!\\s*[.\\d]*\\s*ghz)`, 'i').exec(s);
  const labeled = (t) => new RegExp(`(?:内存|ram|memory)\\s*[:：]?\\s*${N}\\s*([gm])i?b?(?![a-z])|${N}\\s*([gm])i?b?\\s*(?:of\\s+)?(?:ddr\\d\\s*)?(?:ecc\\s*)?(?:的)?(?:内存|ram\\b|memory)`, 'i').exec(t);
  const whole = s;
  cut(`${N}\\s*[gm]bps|${N}\\s*[gm]bit(?:/s)?|${PORT}\\s*[:：]?\\s*${N}\\s*[gm]b?(?![a-z])|${N}\\s*[gm]b?\\s*(?:的)?(?:共享|独享)?${PORT}`);
  cut(`${FLOW}\\s*[:：]?\\s*${N}\\s*[tg]i?b?(?![a-z])|${N}\\s*[tg]i?b?\\s*(?:/\\s*(?:月|mo(?:nth)?)|每月|monthly)?\\s*(?:的)?(?:premium\\s+)?(?:月)?${FLOW}|${N}\\s*[tg]i?b?\\s*/\\s*(?:月|mo(?:nth)?)`);
  cut(`${DISK}(?:\\s*(?:空间|space))?\\s*[:：]?\\s*${N}\\s*[tg]i?b?(?![a-z])|${N}\\s*[tg]i?b?\\s*(?:of\\s+)?(?:的)?(?:raid-?\\d+\\s*)?(?:pure\\s+)?(?:enterprise\\s+)?${DISK}`);
  // 先在剩下的文字里找，免得“硬盘 20G 内存 1G”读成 20G 内存；被误删了再回原文找
  const plain = [...s.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*(g|m)i?b?(?![a-z])/gi)].find((m) => /m/i.test(m[2]) || SIZES.has(Number(m[1])));
  const bare = labeled(s) ?? labeled(whole) ?? plain;
  const n = Number(bare?.[1] ?? bare?.[3]), unit = bare?.[2] ?? bare?.[4];
  const ram = !bare ? null : /m/i.test(unit) ? (n >= 128 ? n / 1024 : null) : n;
  return { cpu: cpu ? Number(cpu[1] ?? cpu[2]) : null, ram: ram && ram <= 1024 ? ram : null };
}

/** 一行里写了几档的拆开，各用各的内存。只有一处写内存、后面跟着月付和年付两个价的，算同一档 */
function split(line) {
  const parts = line.split(/\s*(?:[|│·•ϟ;、]|,(?!\d{3}))\s*/).map((t) => ({ text: t, prices: pricesIn(t), ...specsIn(t) })), paid = parts.filter((p) => p.prices.length);
  if (paid.length < 2 || !paid.some((p) => p.ram != null)) return [{ text: line, prices: pricesIn(line), ...specsIn(line) }];
  const out = [];
  for (const p of parts) {
    const last = out.at(-1);
    if (last?.prices.length && p.prices.length && !/[a-z\d\u4e00-\u9fff]/i.test(p.text.replace(PRICE, ''))) last.prices.push(...p.prices);
    else out.push({ ...p, alone: true });
  }
  return out;
}

const HEADS = /^(?:套餐|名称|型号|配置|plan|name|package|v?cpu|v?cores?|核心数?|处理器|内存|ram|memory|硬盘|磁盘|存储|disk|storage|ssd|nvme|hdd|流量|月流量|bw|bandwidth|traffic|transfer|带宽|端口|port|价格|售价|price|月付|季付|半年付|年付|monthly|quarterly|annual(?:ly)?|yearly|地区|机房|location|region)\s*(?:\(([^)]*)\))?$/i;
/** 从网页复制的表格，单位和付款周期写在表头里。把表头并进每一格，后面就能照普通文字认 */
function table(lines) {
  let heads = null;
  return lines.map((line) => {
    const cells = line.split(/\t|\|/).map((c) => c.trim());
    if (cells.length < 3) { heads = null; return line; }
    if (cells.filter((c) => HEADS.test(c)).length >= 3) { heads = cells; return ''; }
    if (!heads || Math.abs(cells.length - heads.length) > 1) return line;
    return cells.map((c, i) => {
      const [, unit] = HEADS.exec(heads[i] ?? '') ?? [], name = (heads[i] ?? '').replace(/\(.*/, '');
      return !c || /^(?:n\/?a|-+|—)$/i.test(c) ? '' : /^(?:套餐|名称|型号|plan|name|package|地区|机房|location|region)$/i.test(name) ? c : `${name} ${c}${unit && /^[\d.]+$/.test(c) ? unit : ''}`;
    }).filter(Boolean).reverse().join(' ; ');
  }).filter(Boolean);
}

/**
 * 一行写全的直接取；分行写的，把两次价格之间的几行算作一档。
 * 先写价格再列配置的帖子，从价格那一行开始算。最多 24 档，没认出内存或周期的在 missing 里注明。
 */
export function parseOffers(raw) {
  const lines = table(raw.slice(0, 20000).normalize('NFKC').split(/\n|\s[|│]{2}\s|<br>/).map((l) => l.trim().slice(0, 1000)).filter(Boolean));
  const rows = lines.flatMap(split);
  const everywhere = placesIn(raw), terms = new Set(raw.match(/年付|月付|季付/g) ?? []), whole = terms.size === 1 ? cycleOf([...terms][0]) : null;
  const firstPrice = rows.findIndex((r) => r.prices.length), firstRam = rows.findIndex((r) => r.ram != null);
  const ahead = firstPrice >= 0 && firstRam > firstPrice;
  const groups = [];
  let open = [];
  for (const row of rows) {
    // 表格那样一行就有内存和价格的，自成一档，前面积累的只当标题
    if (row.prices.length && (row.ram != null || row.alone)) {
      groups.push({ rows: [row], head: open });
      open = [];
    } else if (ahead) {
      if (row.prices.length) groups.push({ rows: (open = [row]), head: [] });
      else if (groups.length) open.push(row);
    } else {
      open.push(row);
      if (row.prices.length) {
        const last = groups.at(-1);
        // 同一档分两行写月付和年付
        if (last && !open.some((r) => r.ram != null)) last.rows.push(...open);
        else groups.push({ rows: open, head: [] });
        open = [];
      }
    }
  }
  const out = [], seen = new Set();
  for (const { rows: list, head } of groups) {
    const ram = list.find((r) => r.ram != null)?.ram ?? null, cpu = list.find((r) => r.cpu != null)?.cpu ?? null;
    const near = placesIn([...head, ...list].map((r) => r.text).join('\n'));
    const region = near.length === 1 ? near[0] : near.length === 0 && everywhere.length === 1 ? everywhere[0] : '';
    for (const p of list.flatMap((r) => r.prices)) {
      const cycle = p.cycle ?? whole, key = [region, cpu, ram, p.price, p.currency, cycle].join();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ region, cpu, ram, price: p.price, currency: p.currency, cycle, missing: [ram == null && '内存', !cycle && '付款周期'].filter(Boolean) });
    }
  }
  // 标题和正文各写一遍的，留写了核心数的那条
  const same = (a, b) => ['region', 'ram', 'price', 'currency', 'cycle'].every((k) => a[k] === b[k]);
  const list = out.filter((o) => o.cpu != null || !out.some((x) => x.cpu != null && same(o, x)));
  // 有写全的，就不提那些缺东西的，多半是赠金、押金之类
  const full = list.filter((o) => !o.missing.length);
  return (full.length ? full : list).slice(0, 24);
}

/** 文字里的日期。没写年份的，取今天之后最近的一次 */
function datesIn(text, today) {
  const make = (y, m, d) => {
    const s = [y, String(m).padStart(2, '0'), String(d).padStart(2, '0')].join('-'), t = Date.parse(s);
    return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s ? s : null;
  };
  return [...text.matchAll(/(?<!\d)(?:(20\d\d)\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})(?!\d)\s*日?|(\d{1,2})\s*月\s*(\d{1,2})\s*[日号])/g)].flatMap((m) => {
    const year = Number(today.slice(0, 4));
    let date = m[1] ? make(m[1], m[2], m[3]) : make(year, m[4], m[5]);
    if (!m[1] && date && date < today) date = make(year + 1, m[4], m[5]);
    return date ? [{ date, at: m.index, end: m.index + m[0].length }] : [];
  });
}
/** 从转让帖里认出续费价、到期日和转让价（只认人民币）。拿不准的留空 */
export function parseTransfer(raw, today) {
  const text = raw.slice(0, 5000).normalize('NFKC'), dates = datesIn(text, today);
  const near = dates.find((d) => /(?:到期|过期|有效期|续费日|expir\w*|due|until)[^\d\n]{0,12}$/i.test(text.slice(Math.max(0, d.at - 24), d.at)) || /^\s*(?:到期|过期|expir)/i.test(text.slice(d.end, d.end + 12)));
  const due = near?.date ?? (dates.length === 1 && dates[0].date > today ? dates[0].date : null);
  // 日期里的数字不能当成价格
  let rest = text;
  for (const d of dates.toReversed()) rest = rest.slice(0, d.at) + ' '.repeat(d.end - d.at) + rest.slice(d.end);
  const renewal = rest.split('\n').flatMap(pricesIn).find((p) => p.cycle) ?? null;
  // 论坛里也常写“明盘1098出”“65出”，金额在前。只认在开头、空格或括号之后的，免得把型号里的数字当成钱
  const first = /(?:明盘\s*[:：]?\s*|(?:^|[\s\]】)）,，。]))(\d{2,6}(?:\.\d{1,2})?)\s*(?:元|块|r|rmb|cny)?\s*(?:包\s*push\s*)?出(?![口站网境向流国]|\s*\d)/gim;
  const then = /(?:转让价格?|出售价?|出价|售价|一口价|打包价?|卖|出|转|asking)\s*[:：]?\s*(?:只要|仅)?\s*(?:¥|rmb|cny)?\s*(\d{1,6}(?:\.\d{1,2})?)(?![\d.])\s*(?:元|块|r(?:mb)?\b|cny|包|$|(?=[\s,，。;；]))(?!\s*(?:[\/每]|[gmt]b?\b|核|台|美|刀|\$))/gim;
  // 年份、线路号和有名的套餐号，不带“元”或“明盘”就不当成钱；前面写着续费或付款周期的，是续费价
  const real = (m) => Number(m[1]) > 0 && (/明盘|元|块|¥|rmb|cny|\dr/i.test(m[0]) || !/^(?:20[23]\d|163|616|4134|4809|4837|9929|10099|58453|58807)$/.test(m[1])) && !/(?:续费|[年月季]付)\s*[:：]?\s*$/.test(rest.slice(Math.max(0, m.index - 6), m.index));
  const found = [...rest.matchAll(first), ...rest.matchAll(then)].find(real), ask = found ? Number(found[1]) : null;
  return { price: renewal?.price ?? null, currency: renewal?.currency ?? null, cycle: renewal?.cycle ?? null, due, ask };
}
