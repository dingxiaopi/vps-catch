// 鸡窝全景：一块立体的小院子，每台机器一格，顶上蹲一只小鸡。只在“我的 VPS”和存图时加载
import { machineBody, layers } from './machine.js';

/** 一只小鸡，原点在脚下 */
export const chick = (x, y, flip = false, awake = true) =>
  `<g class="chick" transform="translate(${x} ${y})${flip ? ' scale(-1 1)' : ''}"><path class="ck-leg" d="M-3 0v-4M3 0v-4"/><path class="ck-body" d="M-13-13c-3-1-5-4-5-7 4 1 6 1 8-1 1-7 6-12 12-12 7 0 11 5 11 11 0 11-5 18-14 18-7 0-11-3-12-9z"/><path class="ck-wing" d="M-8-14c1 5 8 6 11 1-3-2-6-3-11-1z"/><path class="ck-beak" d="M12-24l7 2-7 3z"/>`
  + (awake ? '<circle class="ck-eye" cx="7" cy="-24" r="1.7"/>' : '<path class="ck-lid" d="M5-24c1 1.5 3 1.5 4 0"/>') + '<path class="ck-comb" d="M-1-32c0-3 2-4 3-2 1-3 4-2 3 1z"/></g>';

const X = 70, Y = 35, clip = (t, max) => { const c = [...String(t)]; return c.length > max ? c.slice(0, max - 1).join('') + '…' : c.join(''); };
const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** 每台机器：{ label, ram(GB), region, days }。names 为 false 时不写机器名称，存图用 */
export function nestScene(list, { names = true, ghosts = 1 } = {}) {
  const shown = list.slice(0, 35), total = shown.length + ghosts, cols = Math.max(2, Math.ceil(Math.sqrt(total * 1.6))), rows = Math.max(2, Math.ceil(total / cols));
  const at = (c, r) => [(c - r) * X, (c + r) * Y], corner = (c, r) => at(c, r).join(' ');
  let ground = `<path class="ns-side" d="M${corner(0, rows)}L${corner(cols, rows)}L${corner(cols, 0)}v12L${at(cols, rows)[0]} ${at(cols, rows)[1] + 12}L${at(0, rows)[0]} ${at(0, rows)[1] + 12}z"/><path class="ns-top" d="M${corner(0, 0)}L${corner(cols, 0)}L${corner(cols, rows)}L${corner(0, rows)}z"/>`, lines = '';
  for (let c = 1; c < cols; c++) lines += `M${corner(c, 0)}L${corner(c, rows)}`;
  for (let r = 1; r < rows; r++) lines += `M${corner(0, r)}L${corner(cols, r)}`;
  ground += `<path class="ns-line" d="${lines}"/>`;
  let body = '', high = list.length ? 0 : -10;
  // 从后往前画，前面的才能挡住后面的
  const cells = Array.from({ length: cols * rows }, (_, i) => ({ i, c: i % cols, r: Math.floor(i / cols) })).sort((a, b) => a.c + a.r - b.c - b.r);
  for (const { i, c, r } of cells) {
    const [x, y] = at(c + 0.5, r + 0.5), m = shown[i];
    if (!m) { if (i < total) body += `<path class="ns-slot" d="M${x} ${y + 24}l48-24-48-24-48 24z"/>` + (!list.length && i === 0 ? chick(x, y + 6) : `<path class="ns-plus" d="M${x - 8} ${y}h16m-8-8v16"/>`); continue; }
    const top = y + 25 - 17 - Math.max(1, layers(m.ram * 1024)) * 11.5 - 21, soon = m.days <= 7;
    high = Math.min(high, top - 62);
    body += `<g class="ns-unit${soon ? ' soon' : ''}" data-unit="${i}"><g transform="translate(${x} ${y + 25})">${machineBody({ ram: m.ram ? m.ram * 1024 : null, regions: m.region ? [m.region] : [] })}</g>${chick(x, top + 5, i % 2 === 1, soon || i % 3 !== 2)}`
      + (soon ? `<g transform="translate(${x} ${top - 48})"><rect class="ns-tag" x="-34" y="-13" width="68" height="22" rx="11"/><text class="ns-due" y="3">${m.days < 0 ? '过期了' : m.days === 0 ? '今天到期' : `剩 ${m.days} 天`}</text></g>` : '')
      + (names ? `<text class="ns-name" x="${x}" y="${y + 46}">${esc(clip(m.label, 9))}</text>` : '') + '</g>';
  }
  const left = -rows * X - 16, width = (cols + rows) * X + 32, bottom = (cols + rows) * Y + 26;
  return { svg: `<svg class="nest-scene" viewBox="${left} ${high - 6} ${width} ${bottom - high + 6}" aria-hidden="true">${ground}${body}</svg>`, width, height: bottom - high + 6 };
}

/** 把页面里的 svg 变成能画到画布上的图：样式表里和机器、小鸡有关的规则一起放进去，颜色只维护一份。固定用浅色 */
export async function raster(svg, width, height) {
  const rules = [...document.styleSheets].flatMap((sheet) => { try { return [...sheet.cssRules]; } catch { return []; } }).filter((r) => /^\.(mc|ns-|ck-)/.test(r.selectorText ?? '')).map((r) => r.cssText).join('');
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" `).replace('>', `><style>:root{color-scheme:light;--sans:sans-serif;--text:#18181b}${rules}</style>`));
  await img.decode();
  return img;
}
export async function nestImage(list) {
  const { svg, width, height } = nestScene(list, { names: false, ghosts: 0 });
  return { img: await raster(svg, width * 2, height * 2), ratio: height / width };
}
