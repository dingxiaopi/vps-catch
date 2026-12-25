import type { Deal, Plan } from '../db';
import { REGIONS, inRegion, type Region } from './dict';
import { variants } from './filter';
import { annualCny, freshness, ram, size, type Rates } from './format';
import { lineOf, ordinary } from './highlights';

/** 线路分三类比价，差几倍的不混在一起 */
export const LINES = { plain: '普通线路', premium: '优化线路', isp: '住宅 IP' } as const;
export type Line = keyof typeof LINES;
export const lineKey = (d: Deal): Line => ({ 优化线路: 'premium', '住宅 IP': 'isp' } as Record<string, Line>)[lineOf(d)] ?? 'plain';

/** 行情图可以按哪几项看。bands 是每一档的下限，第一档从 0 开始，最后一档含更大的 */
export const METRICS = {
  ram: { key: 'ram_mb', label: '内存', bands: [0, 512, 1024, 2048, 4096, 8192, 16384, 32768], show: (n: number) => ram(n)! },
  disk: { key: 'disk_gb', label: '硬盘', bands: [0, 10, 20, 40, 80, 160, 500, 1000], show: (n: number) => size(n)!.replace(' ', '') },
  traffic: { key: 'traffic_gb', label: '月流量', bands: [0, 500, 1000, 2000, 5000, 10000, Infinity], show: (n: number) => (n === Infinity ? '不限' : size(n)!.replace(' ', '')) },
} as const;
export type Metric = keyof typeof METRICS;
export const bandLabel = (band: number, by: Metric = 'ram') => (band === 0 ? `不到 ${METRICS[by].show(METRICS[by].bands[1])}` : METRICS[by].show(band));
/** 不限流量记成 -1，比大小时当作无穷大 */
const valueOf = (p: Plan, by: Metric) => { const v = p[METRICS[by].key]; return v === -1 ? Infinity : v; };

export type Offer = { deal: Deal; plan: Plan; year: number; band: number };
/** 近 7 天核验有货、写明这一项、有独立 IP 的报价。同配置几种付法只取最划算的 */
export function offers(deals: Deal[], rates: Rates, region: '' | Region = '', line: '' | Line = '', by: Metric = 'ram'): Offer[] {
  return deals.filter((d) => ordinary(d) && (!region || inRegion(d.regions, region)) && (!line || lineKey(d) === line)).flatMap((deal) =>
    variants(deal.plans.filter((p) => valueOf(p, by) && p.stock === 'in_stock' && freshness(p.checked_at) === 'fresh'), rates)
      .map(([plan]) => ({ deal, plan: plan!, year: annualCny(plan!, rates), band: METRICS[by].bands.findLast((b) => valueOf(plan!, by)! >= b)! })));
}

/** 图上只画每种配置最划算的付法。找的是别的付法时，对应到同一配置的那个点 */
export function locate(list: Offer[], id: number): Offer | undefined {
  const direct = list.find((x) => x.plan.id === id);
  if (direct || !id) return direct;
  const deal = list.find((x) => x.deal.plans.some((p) => p.id === id))?.deal, want = deal?.plans.find((p) => p.id === id);
  return want && list.find((x) => x.deal === deal && (['name', 'cpu', 'ram_mb', 'disk_gb', 'disk_type', 'traffic_gb', 'port_mbps'] as const).every((k) => x.plan[k] === want[k]));
}

export type Floor = { band: number; best: Offer; /** 另一家商家的最低价，用来看这个底价是不是孤例 */ next: Offer | null; shops: number };
/** 捡漏线：想要至少这么多，最低要花多少钱。没有报价的档不列 */
export function floors(list: Offer[], by: Metric = 'ram'): Floor[] {
  const sorted = [...list].sort((a, b) => a.year - b.year || valueOf(b.plan, by)! - valueOf(a.plan, by)! || 0);
  return METRICS[by].bands.flatMap((band) => {
    if (!list.some((x) => x.band === band)) return [];
    const fit = sorted.filter((x) => x.band >= band);
    return [{ band, best: fit[0]!, next: fit.find((x) => x.deal.provider_id !== fit[0]!.deal.provider_id) ?? null, shops: new Set(fit.map((x) => x.deal.provider_id)).size }];
  });
}

/** 某一档在同类里的价格位置。同地区、同类线路、内存不低于它，每款取最低价；不足 4 款不说 */
export function standing(deals: Deal[], deal: Deal, plan: Plan, rates: Rates) {
  const region = deal.regions.find((r) => r !== 'other');
  if (!region || !plan.ram_mb || !ordinary(deal)) return null;
  const line = lineKey(deal), best = new Map<number, number>();
  for (const x of offers(deals, rates, region, line)) if (x.deal.id !== deal.id && x.plan.ram_mb! >= plan.ram_mb) best.set(x.deal.id, Math.min(best.get(x.deal.id) ?? Infinity, x.year));
  const years = [...best.values()].sort((a, b) => a - b), year = annualCny(plan, rates);
  return years.length < 4 ? null : { region, area: REGIONS[region], line, years, year, cheaper: years.filter((y) => y < year - 0.005).length };
}

/** 这台的各项配置在全部在售档位里算大还是算小。below 是比它小的占几成；没写明的项不列，在售不足 20 档不比 */
export function strength(deals: Deal[], plan: Plan, rates: Rates) {
  return (Object.keys(METRICS) as Metric[]).flatMap((by) => {
    const mine = valueOf(plan, by), all = mine ? offers(deals, rates, '', '', by) : [];
    return all.length < 20 ? [] : [{ by, label: METRICS[by].label, of: all.length, below: all.filter((x) => valueOf(x.plan, by)! < mine!).length / all.length }];
  });
}

export type Level = { region: Region; line: Line; items: { deal: Deal; plan: Plan; cheaper: number; of: number }[]; middle: number };
/**
 * 一家商家的价格水平：每档有货配置，和别家同地区、同类线路、内存不低于它的比，看有几款更便宜。
 * 别家不足 4 款的档不算，一组里不足 3 档的不列。middle 是这组的中间位置，0 最便宜，1 最贵。
 */
export function levels(deals: Deal[], provider: number, rates: Rates): Level[] {
  const rivals = deals.filter((d) => d.provider_id !== provider), mine = deals.filter((d) => d.provider_id === provider);
  const groups = Map.groupBy(mine.filter((d) => d.regions.some((r) => r !== 'other')), (d) => `${d.regions.find((r) => r !== 'other')} ${lineKey(d)}`);
  return [...groups].flatMap(([key, list]) => {
    const [region, line] = key.split(' ') as [Region, Line], others = offers(rivals, rates, region, line);
    const items = offers(list, rates).flatMap(({ deal, plan, year }) => {
      const best = new Map<number, number>();
      for (const x of others) if (x.plan.ram_mb! >= plan.ram_mb!) best.set(x.deal.id, Math.min(best.get(x.deal.id) ?? Infinity, x.year));
      return best.size < 4 ? [] : [{ deal, plan, of: best.size, cheaper: [...best.values()].filter((y) => y < year - 0.005).length }];
    }).sort((a, b) => a.cheaper / a.of - b.cheaper / b.of);
    if (items.length < 3) return [];
    const at = items[Math.floor((items.length - 1) / 2)]!;
    return [{ region, line, items, middle: at.cheaper / at.of }];
  }).sort((a, b) => b.items.length - a.items.length);
}

/** 单价榜比的三样东西。流量按月给，年价要先除以 12 个月 */
export const UNITS = {
  perram: { by: 'ram', label: '每 G 内存', per: '每 G 内存一年', cost: (year: number, n: number) => year / (n / 1024) },
  perdisk: { by: 'disk', label: '每 100G 硬盘', per: '每 100G 硬盘一年', cost: (year: number, n: number) => year / (n / 100) },
  pertraffic: { by: 'traffic', label: '每 T 流量', per: '每 T 流量', cost: (year: number, n: number) => year / 12 / (n / 1000) },
} as const;
export type Unit = keyof typeof UNITS;
/** 单价从低到高，每款只取最划算的一档。不限流量的算不出单价，不列 */
export function unitPrices(deals: Deal[], unit: Unit, rates: Rates): (Offer & { cost: number })[] {
  const { by, cost } = UNITS[unit], best = new Map<number, Offer & { cost: number }>();
  for (const x of offers(deals, rates, '', '', by)) {
    const n = valueOf(x.plan, by)!, c = cost(x.year, n);
    if (Number.isFinite(n) && c < (best.get(x.deal.id)?.cost ?? Infinity)) best.set(x.deal.id, { ...x, cost: c });
  }
  return [...best.values()].sort((a, b) => a.cost - b.cost);
}
