// 按真实配置画一台小机器。服务端渲染卡片、浏览器里的鸡窝和娃娃机共用这一份。
// 看图规则：机身每多一层内存翻一倍；底座的盘位看硬盘；顶上的格子看核心；右侧的灯看带宽；颜色看大区；缺货只剩线框
const steps = (v, list) => 1 + list.filter((s) => v > s).length;
const AREA = {
  hongkong: 'asia', japan: 'asia', singapore: 'asia', taiwan: 'asia', korea: 'asia', asia: 'asia',
  us: 'america', us_west: 'america', us_central: 'america', us_east: 'america', canada: 'america',
  germany: 'europe', netherlands: 'europe', uk: 'europe', europe: 'europe',
};
export const AREAS = { asia: '亚太', america: '北美', europe: '欧洲', any: '多地或未注明' };
/** 横跨几个大区的机器不归到其中一个 */
export function areaOf(regions = []) {
  const found = [...new Set(regions.map((r) => AREA[r] ?? 'any'))];
  return found.length === 1 ? found[0] : 'any';
}
/** 内存层数。256M 一层，每翻一倍多一层，64G 以上封顶 */
export const layers = (mb) => (mb ? Math.max(1, Math.min(9, Math.round(Math.log2(mb / 256)) + 1)) : 0);

const n = (v) => +v.toFixed(1);
const poly = (...p) => 'M' + p.map(([x, y]) => `${n(x)} ${n(y)}`).join('L') + 'z';
/** 立体块的三个面。原点是贴地的前角，a 是半宽，y 是离地高度 */
const faces = (a, y, h) => {
  const b = a / 2;
  return {
    left: poly([-a, -b - y], [0, -y], [0, -y - h], [-a, -b - y - h]),
    right: poly([0, -y], [a, -b - y], [a, -b - y - h], [0, -y - h]),
    top: poly([0, -y - h], [a, -b - y - h], [0, -2 * b - y - h], [-a, -b - y - h]),
  };
};
/** 贴在左面或右面上的小块，u 从外侧往前角数，0 到 1 */
const patch = (side, a, u0, u1, y0, y1) => {
  const at = (u, y) => (side === 'left' ? [-a + a * u, -a / 2 + (a / 2) * u - y] : [a * u, -(a / 2) * u - y]);
  return poly(at(u0, y0), at(u1, y0), at(u1, y1), at(u0, y1));
};
const BASE = 50, BODY = 42, FOOT = 17, SLAB = 9, GAP = 2.5;

/** 机器的内容，不含 svg 外壳。x、y 是贴地前角的位置 */
export function machineBody({ cpu, ram, disk, port, regions, off }) {
  const count = layers(ram), area = areaOf(regions), base = faces(BASE, 0, FOOT);
  let left = '', right = '', top = '';
  for (let i = 0; i < Math.max(1, count); i++) {
    const f = faces(BODY, FOOT + GAP + i * (SLAB + GAP), SLAB);
    left += f.left; right += f.right; top = f.top; // 下面几层的顶面都被压住，只画最上面一层
  }
  const peak = FOOT + Math.max(1, count) * (SLAB + GAP), core = faces(BODY - 4, FOOT, peak - FOOT - 1);
  // 盘位：最多 6 个，没写明硬盘就不画
  const bays = disk ? steps(disk, [15, 30, 60, 150, 500]) : 0;
  let bay = '';
  for (let i = 0; i < bays; i++) bay += patch('left', BASE, 0.08 + i * 0.145, 0.08 + i * 0.145 + 0.1, 4, 13);
  // 灯：5 个，亮几个看带宽
  const lit = port ? steps(port, [100, 300, 1000, 2500]) : 0;
  let on = '', dim = '';
  for (let i = 0; i < 5; i++) { const d = patch('right', BASE, 0.12 + i * 0.13, 0.12 + i * 0.13 + 0.07, 6.5, 10.5); if (i < lit) on += d; else dim += d; }
  // 顶上的芯片：1、2、4、9 格
  const side = cpu ? (cpu <= 1 ? 1 : cpu <= 4 ? 2 : 3) : 0, cells = cpu ? (cpu <= 1 ? 1 : cpu <= 2 ? 2 : cpu <= 4 ? 4 : 9) : 0;
  const chipAt = (u, v) => [(u - v) * BODY, -peak - (u + v) * (BODY / 2)];
  const quad = (u, v, s, t = s) => poly(chipAt(u, v), chipAt(u + s, v), chipAt(u + s, v + t), chipAt(u, v + t));
  let chip = '';
  if (side) {
    const from = 0.29, room = 0.42, pad = side === 1 ? 0 : 0.05, each = (room - pad * (side - 1)) / side;
    for (let i = 0; i < cells; i++) { const row = cells === 2 ? 0.5 : Math.floor(i / side); chip += quad(from + (i % side) * (each + pad), from + row * (each + pad), each); }
  }
  return `<g class="mc ${area}${off ? ' off' : ''}${count ? '' : ' vague'}"><path class="mc-bl" d="${base.left}"/><path class="mc-br" d="${base.right}"/><path class="mc-bt" d="${base.top}"/>`
    + (bay && `<path class="mc-bay" d="${bay}"/>`) + `<path class="mc-dim" d="${dim}"/>` + (on && `<path class="mc-on" d="${on}"/>`)
    + `<path class="mc-core" d="${core.left}${core.right}"/><path class="mc-l" d="${left}"/><path class="mc-r" d="${right}"/><path class="mc-t" d="${top}"/>`
    + `<path class="mc-pad" d="${quad(0.2, 0.2, 0.6)}"/>` + (chip && `<path class="mc-chip" d="${chip}"/>`) + '</g>';
}
export const machineHeight = (ram) => FOOT + Math.max(1, layers(ram)) * (SLAB + GAP) + BODY;
/** 一张独立的图。所有机器同一比例、底边对齐，摆在一起能直接比高矮 */
export function machine(spec, { tall = 166, cls = '' } = {}) {
  return `<svg class="machine${cls && ' ' + cls}" viewBox="-56 ${4 - tall} 112 ${tall}" aria-hidden="true"><ellipse class="mc-shadow" cx="4" cy="-20" rx="50" ry="21"/>${machineBody(spec)}</svg>`;
}
