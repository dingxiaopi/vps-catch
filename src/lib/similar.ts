import type { Deal, Plan } from '../db';
import { renewalCents } from './cost';
import { inRegion } from './dict';
import { annualCny, freshness, port, ram, size, traffic, type Rates } from './format';
import { lineOf, ordinary } from './highlights';

/** save 是每年便宜多少元，负数表示更贵；more 是比原来高的配置 */
export type Alternative = { deal: Deal; plan: Plan; year: number; save: number; more: string[] };

const SPECS = [
  ['cpu', 'CPU', (n: number) => `${n} 核`], ['ram_mb', '内存', ram], ['disk_gb', '硬盘', size], ['traffic_gb', '流量', traffic], ['port_mbps', '带宽', port],
] as const;
const amount = (v: number | null) => (v === -1 ? Infinity : v);
/** 原来写明的每一项都不能更低；对方没写明的不能当作达标 */
const covers = (base: Plan, p: Plan) => SPECS.every(([k]) => base[k] == null || (p[k] != null && amount(p[k])! >= amount(base[k])!));
const gains = (base: Plan, p: Plan) => SPECS.filter(([k]) => base[k] != null && p[k] != null && amount(p[k])! > amount(base[k])!).map(([k, name, show]) => `${name} ${show(base[k]!)} → ${show(p[k]!)}`);
const ratio = (a: number | null, b: number | null) => (a && b && a > 0 && b > 0 ? b / a : 1);

/** 同地区、同类线路，共享 IP 和仅 IPv6 的不和普通机器混在一起 */
const comparable = (a: Deal, b: Deal) => a.id !== b.id && a.regions.some((r) => r !== 'other' && inRegion(b.regions, r)) && lineOf(a) === lineOf(b) && ordinary(a) === ordinary(b);
const buyable = (p: Plan) => p.stock === 'in_stock' && freshness(p.checked_at) === 'fresh';

/**
 * 续费价不知道时反过来算：续费涨到多少，换成别家就更便宜。
 * 拿配置不低于它的最便宜一款比，现在就有更便宜的不算（页面上另有推荐）。cents 是每期金额，和这一档同币种同周期。
 */
export function breakeven(deals: Deal[], deal: Deal, base: Plan, rates: Rates) {
  if (renewalCents(deal, base) != null || (base.cpu == null && base.ram_mb == null)) return null;
  const pay = annualCny(base, rates);
  let best: { deal: Deal; plan: Plan; year: number } | null = null;
  for (const d of deals) if (comparable(deal, d)) for (const plan of d.plans) {
    if (!buyable(plan) || !covers(base, plan)) continue;
    const year = annualCny(plan, rates);
    if (!best || year < best.year) best = { deal: d, plan, year };
  }
  // 贵到三倍以上，说明同类里没有接近的替代，算出来的底线没有参考意义
  if (!best || best.year <= pay * 1.01 || best.year > pay * 3) return null;
  return { ...best, cents: Math.floor((base.price_cents * best.year) / pay), rise: Math.floor((best.year / pay - 1) * 100) };
}

/** 价格和内存的差距各按倍数算，加起来不超过约 2.8 倍才叫相近 */
const NEAR = 1.5;

/**
 * 和当前档位相关的在售套餐，每款只出现一次：
 * cheaper 配置不低于它、至少便宜 5%；better 价格不高于它 5%、内存或核心至少多一半；near 同地区内存和价格最接近的。
 * 只在同地区、同类线路里比，共享 IP 和仅 IPv6 的不和普通机器混在一起。
 */
export function alternatives(deals: Deal[], deal: Deal, base: Plan, rates: Rates, limit = 3) {
  const pay = annualCny(base, rates);
  const cheaper: Alternative[] = [], better: Alternative[] = [], near: (Alternative & { gap: number })[] = [];
  for (const d of deals) {
    if (!comparable(deal, d)) continue;
    const list = d.plans.filter(buyable)
      .map((plan) => { const year = annualCny(plan, rates); return { deal: d, plan, year, save: pay - year, more: gains(base, plan) }; })
      .sort((a, b) => a.year - b.year);
    // 核心和内存都不知道时，说不出谁配置高
    const fits = base.cpu == null && base.ram_mb == null ? [] : list.filter((x) => covers(base, x.plan));
    const low = fits.find((x) => x.year <= pay * 0.95);
    const rich = fits.filter((x) => x.year <= pay * 1.05 && Math.max(ratio(base.ram_mb, x.plan.ram_mb), ratio(base.cpu, x.plan.cpu)) >= 1.5)
      .sort((a, b) => (b.plan.ram_mb ?? 0) - (a.plan.ram_mb ?? 0) || a.year - b.year)[0];
    if (rich) better.push(rich);
    if (low) cheaper.push(low);
    const close = list.map((x) => ({ ...x, gap: Math.abs(Math.log2(x.year / pay)) + Math.abs(Math.log2(ratio(base.ram_mb, x.plan.ram_mb))) })).sort((a, b) => a.gap - b.gap)[0];
    if (close && close.gap <= NEAR) near.push(close);
  }
  const used = new Set<number>();
  const take = <T extends Alternative>(items: T[], n: number) => items.filter((x) => !used.has(x.deal.id)).slice(0, n).map((x) => (used.add(x.deal.id), x));
  return {
    cheaper: take(cheaper.sort((a, b) => a.year - b.year), limit),
    better: take(better.sort((a, b) => (b.plan.ram_mb ?? 0) - (a.plan.ram_mb ?? 0) || a.year - b.year), limit),
    near: take(near.sort((a, b) => a.gap - b.gap), 4),
  };
}
