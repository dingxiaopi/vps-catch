import type { Deal, Plan } from '../db';
import { REGIONS, inRegion, type Region } from './dict';
import { annualCny, money, now, type Rates } from './format';

const DAY = 86400;
export type HighlightKind = 'cut' | 'restock' | 'new' | 'best';
/** why 是给人看的理由，全部由库里的数字算出来 */
export type Highlight = { kind: HighlightKind; deal: Deal; plan: Plan; why: string; at?: number };

/** 每家商家第一次被收录的时间。同一天收录进来的都是首批数据，不能叫“新上架” */
function baselines(deals: Deal[]): Map<number, number> {
  const first = new Map<number, number>();
  for (const d of deals) for (const p of d.plans) if (p.first_seen) first.set(d.provider_id, Math.min(first.get(d.provider_id) ?? Infinity, p.first_seen));
  return first;
}
/** 在 since 之后新上架的档位 */
export function arrivals(deals: Deal[], since: number): { deal: Deal; plan: Plan; at: number }[] {
  const first = baselines(deals);
  return deals.flatMap((deal) => deal.plans.flatMap((plan) => {
    const at = plan.ext_id ? plan.first_seen : deal.created_at;
    return at && at >= since && (!plan.ext_id || at > first.get(deal.provider_id)! + DAY) ? [{ deal, plan, at }] : [];
  }));
}

const buyable = (p: Plan, at: number) => p.stock === 'in_stock' && (p.checked_at ?? 0) > at - DAY;
/** 共享 IP 和仅 IPv6 的机器用途受限，不和普通机器比价格 */
export const ordinary = (d: Deal) => !catchOf(d);
/** 便宜的原因是少了东西的，说清楚少了什么。先后顺序：没有 IPv4 比共用 IPv4 更要紧 */
export function catchOf(d: Deal): { name: string; text: string } | null {
  if (/仅 IPv6/.test(d.title)) return { name: '没有 IPv4', text: '这台只有 IPv6 地址。你的宽带或手机网络不支持 IPv6 就连不上，访客也一样。第一次买，建议选带独立 IPv4 的。' };
  if (d.routes.includes('nat')) return { name: '共用 IP', text: '这台和别人共用一个 IPv4，只分给你几个端口，不能直接用 80、443 端口建站。跑脚本、练手够用。' };
  return null;
}

const AREAS: Region[] = ['hongkong', 'japan', 'singapore', 'us', 'taiwan', 'korea', 'germany', 'uk'];
/** 优化线路、住宅 IP 和普通线路价格差好几倍，只在同类里比 */
export const lineOf = (d: Deal) => (d.routes.some((r) => r === 'cn2gia' || r === 'as9929' || r === 'cmin2') ? '优化线路' : d.routes.includes('isp') ? '住宅 IP' : '');
/** 同地区、同类线路、同内存门槛里，最低价比第二家低 15% 以上，并且至少有 4 家可比 */
export function bargains(deals: Deal[], rates: Rates, at: number) {
  const found: (Highlight & { score: number; area: Region })[] = [];
  for (const area of AREAS) for (const line of ['', '优化线路', '住宅 IP']) for (const gb of [1, 2, 4]) {
    const best = new Map<number, { deal: Deal; plan: Plan; year: number }>();
    for (const deal of deals) {
      if (!inRegion(deal.regions, area) || !ordinary(deal) || lineOf(deal) !== line) continue;
      for (const plan of deal.plans) {
        if ((plan.ram_mb ?? 0) < gb * 1024 || !buyable(plan, at)) continue;
        const year = annualCny(plan, rates);
        if (year < (best.get(deal.provider_id)?.year ?? Infinity)) best.set(deal.provider_id, { deal, plan, year });
      }
    }
    const [one, two] = [...best.values()].sort((a, b) => a.year - b.year);
    if (!one || !two || best.size < 4) continue;
    const off = 1 - one.year / two.year;
    if (off < 0.15) continue;
    found.push({ kind: 'best', area, deal: one.deal, plan: one.plan, score: off, why: `${REGIONS[area]}${line && ` ${line}`} ${gb}G 起 ${best.size} 家最低，比第二家低 ${Math.round(off * 100)}%` });
  }
  found.sort((a, b) => b.score - a.score);
  const areas = new Set<Region>(), used = new Set<number>();
  return found.filter((x) => !areas.has(x.area) && !used.has(x.deal.id) && areas.add(x.area) && used.add(x.deal.id));
}

/** 首页“今日值得看”。只用近 24 小时内的真实变动和当前报价，凑不出来就返回空数组 */
export function highlights(deals: Deal[], rates: Rates, limit = 4, at = now()): Highlight[] {
  const since = at - DAY;
  const cheapest = (plans: Plan[]) => plans.reduce((a, b) => (annualCny(b, rates) < annualCny(a, rates) ? b : a));
  const events: Record<'cut' | 'restock' | 'new', Highlight[]> = { cut: [], restock: [], new: [] };
  const fresh = Map.groupBy(arrivals(deals, since), (x) => x.deal.id);
  for (const deal of deals) {
    const plans = deal.plans.filter((p) => buyable(p, at));
    const cuts = plans.filter((p) => (p.cut_at ?? 0) > since && p.was_cents);
    if (cuts.length) {
      const off = (p: Plan) => 1 - p.price_cents / p.was_cents!;
      const plan = cuts.reduce((a, b) => (off(b) > off(a) ? b : a));
      events.cut.push({ kind: 'cut', deal, plan, at: plan.cut_at, why: `${money(plan.was_cents!, plan.currency)} 降到 ${money(plan.price_cents, plan.currency)}，低 ${Math.max(1, Math.round(off(plan) * 100))}%` });
      continue;
    }
    const back = plans.filter((p) => (p.restock_at ?? 0) > since);
    if (back.length) {
      const left = back.every((p) => p.stock_count) ? back.reduce((n, p) => n + p.stock_count!, 0) : 0;
      const plan = cheapest(back);
      events.restock.push({ kind: 'restock', deal, plan, at: plan.restock_at, why: `缺货后重新开卖${back.length > 1 ? ` ${back.length} 档` : ''}${left ? `，共余 ${left} 台` : ''}` });
      continue;
    }
    const added = (fresh.get(deal.id) ?? []).filter((x) => buyable(x.plan, at));
    if (added.length) events.new.push({ kind: 'new', deal, plan: cheapest(added.map((x) => x.plan)), at: added[0]!.at, why: `官网新增 ${added.length} 档` });
  }
  const recent = (list: Highlight[]) => list.sort((a, b) => b.at! - a.at!).slice(0, 2);
  const out = [...recent(events.cut), ...recent(events.restock), ...recent(events.new)].slice(0, limit);
  const shown = new Set(out.map((x) => x.deal.id));
  for (const x of bargains(deals, rates, at)) if (out.length < limit && !shown.has(x.deal.id)) out.push(x);
  return out;
}

/** 全站最近一次核验的时间。超过一天说明采集停了，要提醒用户 */
export const lastUpdate = (deals: Deal[]) => deals.reduce((n, d) => d.plans.reduce((m, p) => Math.max(m, p.checked_at ?? 0), n), 0);
