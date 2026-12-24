import type { Deal, Plan } from '../db';
import { REGIONS, inRegion, type Region } from './dict';
import { variants } from './filter';
import { annualCny, freshness, type Rates } from './format';
import { lineOf, ordinary } from './highlights';

/** 线路分三类比价，差几倍的不混在一起 */
export const LINES = { plain: '普通线路', premium: '优化线路', isp: '住宅 IP' } as const;
export type Line = keyof typeof LINES;
const lineKey = (d: Deal): Line => ({ 优化线路: 'premium', '住宅 IP': 'isp' } as Record<string, Line>)[lineOf(d)] ?? 'plain';

/** 内存分档的下限，单位 MB。最后一档含更大的 */
export const BANDS = [0, 512, 1024, 2048, 4096, 8192, 16384, 32768] as const;
export const bandLabel = (mb: number) => (mb === 0 ? '不到 512M' : mb < 1024 ? `${mb}M` : `${mb / 1024}G`);
const bandOf = (ram: number) => BANDS.findLast((b) => ram >= b)!;

export type Offer = { deal: Deal; plan: Plan; year: number; band: number };
/** 近 7 天核验有货、写明内存、有独立 IP 的报价。同配置几种付法只取最划算的 */
export function offers(deals: Deal[], rates: Rates, region: '' | Region = '', line: '' | Line = ''): Offer[] {
  return deals.filter((d) => ordinary(d) && (!region || inRegion(d.regions, region)) && (!line || lineKey(d) === line)).flatMap((deal) =>
    variants(deal.plans.filter((p) => p.ram_mb && p.stock === 'in_stock' && freshness(p.checked_at) === 'fresh'), rates)
      .map(([plan]) => ({ deal, plan: plan!, year: annualCny(plan!, rates), band: bandOf(plan!.ram_mb!) })));
}

/** 图上只画每种配置最划算的付法。找的是别的付法时，对应到同一配置的那个点 */
export function locate(list: Offer[], id: number): Offer | undefined {
  const direct = list.find((x) => x.plan.id === id);
  if (direct || !id) return direct;
  const deal = list.find((x) => x.deal.plans.some((p) => p.id === id))?.deal, want = deal?.plans.find((p) => p.id === id);
  return want && list.find((x) => x.deal === deal && (['name', 'cpu', 'ram_mb', 'disk_gb', 'disk_type', 'traffic_gb', 'port_mbps'] as const).every((k) => x.plan[k] === want[k]));
}

export type Floor = { band: number; best: Offer; /** 另一家商家的最低价，用来看这个底价是不是孤例 */ next: Offer | null; shops: number };
/** 捡漏线：想要至少这么多内存，最低要花多少钱。没有报价的档不列 */
export function floors(list: Offer[]): Floor[] {
  const sorted = [...list].sort((a, b) => a.year - b.year || b.plan.ram_mb! - a.plan.ram_mb!);
  return BANDS.flatMap((band) => {
    if (!list.some((x) => x.band === band)) return [];
    const fit = sorted.filter((x) => x.plan.ram_mb! >= band);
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
