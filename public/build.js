// “按配置选”的计算。服务端首屏和浏览器拖动滑块时用的是同一份，不用每动一下就请求
/** @typedef {{ram:number,cpu:number,disk:number,traffic:number,region:string,line:string}} Want */
/** @type {Record<'ram'|'cpu'|'disk'|'traffic', {label:string, steps:number[], start:number}>} */
export const DIALS = {
  ram: { label: '内存', steps: [256, 512, 1024, 2048, 4096, 8192, 16384, 32768], start: 1024 },
  cpu: { label: '核心', steps: [0, 1, 2, 4, 6, 8], start: 1 },
  disk: { label: '硬盘', steps: [0, 10, 20, 40, 80, 160, 500, 1000], start: 20 },
  traffic: { label: '月流量', steps: [0, 500, 1000, 2000, 5000, 10000, Infinity], start: 500 },
};
const trim = (v) => String(Math.round(v * 100) / 100);
const big = (gb) => (gb >= 1000 ? trim(gb / 1000) + ' TB' : gb + ' GB');
export const show = (key, v) =>
  key === 'ram' ? (v < 1024 ? v + ' MB' : trim(v / 1024) + ' GB') : v === Infinity ? '不限' : v === 0 ? '随意' : key === 'cpu' ? v + ' 核' : big(v);

/** 压缩过的报价表还原成一行一档。第一段是套餐，第二段是档位
 * @param {{deals:any[], plans:any[]}} data
 * @returns {any[]} */
export function unpack({ deals, plans }) {
  return plans.map(([d, id, cpu, ram, disk, traffic, port, year, pay]) => {
    const [slug, name, title, regions, line] = deals[d];
    return { deal: d, id, slug, name, title, regions, line, cpu, ram, disk, traffic: traffic === -1 ? Infinity : traffic, port, year, pay };
  });
}
const inRegion = (list, want) => !want || list.some((r) => r === want || (want === 'us' && r.startsWith('us_')));
/** 至少要这么多。来源没写明的，只要对这一项有要求就不算 */
const fits = (x, w) => inRegion(x.regions, w.region) && (!w.line || x.line === w.line) && Object.keys(DIALS).every((k) => !w[k] || (x[k] ?? 0) >= w[k]);
/** 符合的套餐，每款取最便宜的一档，从便宜到贵。价格一样时配置高的在前 */
export function find(rows, want) {
  const best = new Map();
  for (const x of rows) if (fits(x, want)) { const b = best.get(x.deal); if (!b || x.year < b.year) best.set(x.deal, x); }
  return [...best.values()].sort((a, b) => a.year - b.year || b.ram - a.ram);
}
const floor = (rows, want) => rows.reduce((min, x) => (x.year < min && fits(x, want) ? x.year : min), Infinity);

/** 每一项往上加一级要多花多少，往下退一级能省多少。没有这种机器的给 null，加了不涨价的一路加到要涨价为止 */
export function trades(rows, want) {
  const now = floor(rows, want);
  if (now === Infinity) return [];
  return Object.entries(DIALS).map(([key, { steps }]) => {
    const at = steps.indexOf(want[key]), price = (v) => floor(rows, { ...want, [key]: v });
    let free = at;
    while (free + 1 < steps.length && price(steps[free + 1]) <= now + 0.5) free++;
    const next = steps[free + 1], up = next === undefined ? Infinity : price(next);
    const less = at > 0 ? steps[at - 1] : undefined;
    return {
      key,
      free: free > at ? steps[free] : null,
      up: up === Infinity ? null : { to: next, more: up - now },
      down: less === undefined ? null : { to: less, save: now - price(less) },
    };
  });
}
/** 一台都没有时，单独放宽哪一项能找到，最便宜的放前面 */
export function rescues(rows, want) {
  const tries = Object.entries(DIALS).flatMap(([key, { steps }]) => steps.slice(0, steps.indexOf(want[key])).reverse().map((v) => ({ key, to: v })));
  const seen = new Set(), out = [];
  for (const t of tries) { if (seen.has(t.key)) continue; const year = floor(rows, { ...want, [t.key]: t.to }); if (year < Infinity) { seen.add(t.key); out.push({ ...t, year }); } }
  for (const key of ['region', 'line']) if (want[key]) { const year = floor(rows, { ...want, [key]: '' }); if (year < Infinity) out.push({ key, to: '', year }); }
  return out.sort((a, b) => a.year - b.year);
}

const FROM = { ram: (s) => +s * 1024, cpu: Number, disk: Number, traffic: (s) => (s === 'max' ? Infinity : +s) };
/** 网址里的条件。不在刻度上的往上取最近的一格，乱填的用默认值
 * @param {(key:string)=>any} get
 * @returns {Want} */
export function readWant(get, regions, lines) {
  const want = /** @type {any} */ ({ region: regions.includes(get('region')) ? get('region') : '', line: lines.includes(get('line')) ? get('line') : '' });
  for (const [key, { steps, start }] of Object.entries(DIALS)) {
    const raw = get(key), v = raw ? FROM[key](raw) : NaN;
    want[key] = Number.isNaN(v) ? start : (steps.find((s) => s >= v) ?? steps.at(-1));
  }
  return want;
}
export function writeWant(want) {
  const p = new URLSearchParams();
  for (const [key, { start }] of Object.entries(DIALS)) if (want[key] !== start) p.set(key, key === 'ram' ? String(want.ram / 1024) : want[key] === Infinity ? 'max' : String(want[key]));
  for (const key of ['region', 'line']) if (want[key]) p.set(key, want[key]);
  return p.toString();
}

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const yuan = (v) => '¥' + Math.round(v).toLocaleString('en-US');
const spec = (x) => [x.cpu && x.cpu + ' 核', show('ram', x.ram), x.disk && big(x.disk), x.traffic === Infinity ? '不限流量' : x.traffic && big(x.traffic) + ' 流量', x.port && (x.port >= 1000 ? trim(x.port / 1000) + ' Gbps' : x.port + ' Mbps')].filter(Boolean).join(' · ');
const link = (x) => `/deals/${encodeURIComponent(x.slug)}?plan=${x.id}`;
const apply = (key, to, text, cls = '') => `<button type="button" class="${cls}" data-set-key="${key}" data-to="${to === Infinity ? 'max' : to}">${text}</button>`;
/** 结果区的 HTML。names 是地区和线路的中文名 */
export function resultHtml(rows, want, names) {
  const list = find(rows, want);
  if (!list.length) {
    const ways = rescues(rows, want).slice(0, 4);
    return `<h2>没有人卖这样的机器</h2><p class="muted">${ways.length ? '只放宽其中一项就能找到：' : '单独放宽哪一项都找不到，多退几格试试。'}</p><div class="ways">${ways.map((w) => apply(w.key, w.to, `${w.key in DIALS ? `${DIALS[w.key].label}${w.to ? `降到 ${show(w.key, w.to)}` : '不限'}` : `${w.key === 'line' ? '线路' : '地区'}不限`}<b>${yuan(w.year)}/年</b>`)).join('')}</div>`;
  }
  const [best, ...rest] = list, shops = new Set(list.map((x) => x.name)).size;
  // 首页没有“线路大类”这个条件，选了线路就不给这个链接，免得数对不上
  const all = new URLSearchParams({ stock: '1' });
  if (want.region) all.set('region', want.region);
  all.set('ram', String(want.ram / 1024));
  if (want.cpu) all.set('cpu', String(want.cpu));
  if (want.disk) all.set('disk', String(want.disk));
  if (want.traffic) all.set('tb', want.traffic === Infinity ? '1000' : String(want.traffic / 1000));
  const row = (x) => `<li><a href="${link(x)}"><span><b>${esc(x.name)}</b> ${esc(x.title)}<small>${esc(spec(x))}</small></span><b>${yuan(x.year)}</b></a></li>`;
  return `<p class="from">这样一台，收录的里面最低</p><p class="sum"><b>${yuan(best.year)}</b>/年 <span>约 ${yuan(best.year / 12)}/月</span></p>`
    + `<p class="muted">${list.length} 款符合，来自 ${shops} 家${want.region ? '，' + esc(names.region[want.region]) : ''}${want.line ? '，' + esc(names.line[want.line]) : ''}</p>`
    + `<ol>${row(best)}${rest.slice(0, 2).map(row).join('')}</ol><p class="pays muted">最便宜的这台实付 ${esc(best.pay)}，续费价以官网为准</p>`
    + `<div class="row"><a class="btn" href="${link(best)}">看最便宜的这台</a>${list.length > 1 && !want.line ? `<a class="btn ghost" rel="nofollow" href="/?${all}">在首页看符合的</a>` : ''}</div>`;
}
/** 手机上跟着机器一起吸顶的价格 */
export const tagHtml = (rows, want) => { const [best] = find(rows, want); return best ? `<b>${yuan(best.year)}</b>/年起` : '没有这样的机器'; };
/** 滑块下面的两个小按钮：退一级省多少，加一级多花多少 */
export function tradeHtml(t) {
  if (!t) return '';
  const down = t.down && apply(t.key, t.down.to, `${t.down.to ? '降到 ' : ''}${show(t.key, t.down.to)}<b>${t.down.save < 0.5 ? '不省钱' : '省 ' + yuan(t.down.save)}</b>`);
  const free = t.free != null && apply(t.key, t.free, `加到 ${show(t.key, t.free)}<b>不加钱</b>`, 'free');
  const up = t.up && apply(t.key, t.up.to, `加到 ${show(t.key, t.up.to)}<b>＋${yuan(t.up.more)}</b>`);
  return [down, free, up].filter(Boolean).join('') || '<span class="muted">已经到头了</span>';
}
