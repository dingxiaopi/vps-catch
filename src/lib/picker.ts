import type { Deal, Plan } from '../db';
import { CYCLES, inRegion, type Region, type Route } from './dict';
import { parseFilters, planMatches } from './filter';
import { annualCny, ram, size, traffic, type Rates } from './format';
import { ordinary } from './highlights';

type Goal = 'ram_mb' | 'disk_gb' | 'traffic_gb';
/** 用途对应的最低配置，和选购指南里的说法一致。goal 是这种用途最看重的一项 */
export const USES: Record<string, { label: string; tip: string; need: Record<string, string>; goal: Goal }> = {
  site: { label: '建站、放小工具', tip: '内存 1G 起', need: { ram: '1' }, goal: 'ram_mb' },
  bot: { label: '跑脚本、机器人', tip: '内存 512M 起', need: { ram: '0.5' }, goal: 'ram_mb' },
  docker: { label: 'Docker、数据库', tip: '2 核、内存 2G 起', need: { cpu: '2', ram: '2' }, goal: 'ram_mb' },
  store: { label: '备份、存文件', tip: '硬盘 200G 起', need: { disk: '200' }, goal: 'disk_gb' },
  flow: { label: '下载、大流量', tip: '月流量 5T 起或不限', need: { tb: '5' }, goal: 'traffic_gb' },
  trial: { label: '先练手，随时能停', tip: '月付、季付或半年付', need: { cycle: 'monthly' }, goal: 'ram_mb' },
};
export const NETS: Record<string, { label: string; routes: Route[] }> = {
  ct: { label: '电信', routes: ['cn2gia'] }, cu: { label: '联通', routes: ['as9929', 'as4837'] }, cm: { label: '移动', routes: ['cmin2', 'cmi'] },
};
export const CAPS = [50, 100, 200, 500, 1000];

export type Wish = { use: string; net: string; region: '' | Region; cap: number };
export type Found = { deal: Deal; plan: Plan; year: number };
const GOALS = { ram_mb: ['内存', ram], disk_gb: ['硬盘', size], traffic_gb: ['月流量', traffic] } as const;
const amount = (p: Plan, goal: Goal) => (p[goal] === -1 ? Infinity : (p[goal] ?? 0));

/** 按用途、宽带、地区和预算找，给出三种取舍各自最好的一档。同一款的不同档位可以都上，否则“内存最大”会漏掉真正最大的 */
export function choose(deals: Deal[], wish: Wish, rates: Rates) {
  const use = USES[wish.use] ?? USES.site!, net = NETS[wish.net];
  const f = parseFilters({ ...use.need, cap: String(wish.cap), stock: '1' });
  const all: Found[] = deals.filter((d) => ordinary(d) && (!wish.region || inRegion(d.regions, wish.region)))
    .flatMap((deal) => deal.plans.filter((p) => planMatches(p, f, rates)).map((plan) => ({ deal, plan, year: annualCny(plan, rates) })))
    .sort((a, b) => a.year - b.year);
  const matched = net ? all.filter((x) => x.deal.routes.some((r) => net.routes.includes(r))) : all;
  // 预算内没有对应线路时照样给结果，由页面说明线路放宽了
  const relaxed = !!net && !matched.length && all.length > 0;
  const list = relaxed ? all : matched;
  const pool = [...new Map([...list].reverse().map((x) => [x.deal.id, x])).values()].sort((a, b) => a.year - b.year);

  const goal = use.goal, [name, show] = GOALS[goal], used = new Set<number>();
  const best = (rank: (a: Found, b: Found) => number) => {
    const hit = list.filter((x) => !used.has(x.plan.id)).sort((a, b) => rank(a, b) || a.year - b.year)[0];
    if (hit) used.add(hit.plan.id);
    return hit;
  };
  // 两边都不限流量时相减得 NaN，当作打平，再按价格排
  const more = (a: number, b: number) => (a === b ? 0 : b - a);
  const picks: (Found & { label: string; why: string })[] = [];
  const cheap = best(() => 0);
  if (cheap) picks.push({ ...cheap, label: '最省钱', why: `符合条件的 ${pool.length} 款里年价最低，离预算还有 ¥${Math.floor(wish.cap - cheap.year)}` });
  const big = best((a, b) => more(amount(a.plan, goal), amount(b.plan, goal)));
  if (big && cheap && amount(big.plan, goal) > amount(cheap.plan, goal)) picks.push({ ...big, label: `${name}最大`, why: `${name} ${show(big.plan[goal])}，每年比最省钱的多 ¥${Math.ceil(big.year - cheap.year)}` });
  else if (big) used.delete(big.plan.id);
  // 一年一付要先掏全年的钱，单独给出今天付得最少的
  const today = (x: Found) => (x.year * (x.plan.price_cents + (x.plan.setup_cents ?? 0))) / x.plan.price_cents / CYCLES[x.plan.cycle].perYear;
  const light = best((a, b) => today(a) - today(b));
  if (light && cheap && today(light) < today(cheap) - 0.5) picks.push({ ...light, label: '今天付得最少', why: `先付约 ¥${Number(today(light).toFixed(today(light) < 10 ? 1 : 0))} 就能用，最省钱的那台要先付约 ¥${Math.round(today(cheap))}` });
  return { pool, picks, relaxed };
}

/** 放进机器里的几台：从便宜到贵均匀取，免得全是同一个价位 */
export const spread = <T,>(list: T[], n: number): T[] => (list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.round((i * (list.length - 1)) / (n - 1))]!));
