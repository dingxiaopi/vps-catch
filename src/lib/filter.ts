import type { Deal, Plan } from '../db';
import { REGIONS, ROUTES, inRegion, isKey, type Region, type Route } from './dict';
import { annualUsd, annualCny, freshness, port, type Rates } from './format';

export const BUDGETS = { b15: [0, 15], b30: [15, 30], b60: [30, 60], b60p: [60, Infinity] } as const;
export type Budget = keyof typeof BUDGETS;
export type Filters = {
  q: string;
  cycle: '' | 'yearly' | 'monthly';
  budget: '' | Budget;
  region: '' | Region;
  route: '' | Route;
  stock: boolean;
  fresh: boolean;
  same: boolean;
  provider: string;
  sort: 'new' | 'price' | 'checked';
  view: '' | 'list' | 'cards' | 'wall';
  ram: number;
  cpu: number;
  disk: number;
  cap: number;
  /** 月流量下限，单位 TB */
  tb: number;
  /** 带宽下限，单位 Mbps */
  port: number;
  monthly: boolean;
  page: number;
};

/** 流量条件选到这个值就只看不限流量的 */
export const UNLIMITED_TB = 1000;
export const amount = (n?: string) => (n && Number(n) > 0 && Number(n) <= 1000000 ? Number(n) : 0);

export function parseFilters(q: Record<string, string | undefined>): Filters {
  return {
    q: (q.q ?? '').trim().slice(0, 60),
    cycle: q.cycle === 'yearly' || q.cycle === 'monthly' ? q.cycle : '',
    budget: isKey(BUDGETS, q.budget) ? q.budget : '',
    region: isKey(REGIONS, q.region) ? q.region : '',
    route: isKey(ROUTES, q.route) ? q.route : '',
    stock: q.stock === '1',
    fresh: q.fresh === '1',
    same: q.same === '1',
    provider: (q.provider ?? '').slice(0, 60),
    sort: q.sort === 'new' || q.sort === 'checked' ? q.sort : 'price',
    view: q.view === 'list' || q.view === 'cards' || q.view === 'wall' ? q.view : '',
    ram: amount(q.ram),
    cpu: amount(q.cpu),
    disk: amount(q.disk),
    cap: amount(q.cap),
    tb: amount(q.tb),
    port: amount(q.port),
    monthly: q.monthly === '1',
    page: Math.min(999, Math.max(1, Math.floor(Number(q.page)) || 1)),
  };
}
/** 生成带筛选条件的网址。条件一变就回到第一页 */
export function href(f: Filters, change: Partial<Filters> = {}, landing = true): string {
  const next = { ...f, page: 1, ...change };
  const p = new URLSearchParams();
  for (const k of ['q', 'cycle', 'budget', 'region', 'route', 'provider'] as const) if (next[k]) p.set(k, next[k]);
  for (const k of ['stock', 'fresh', 'same', 'monthly'] as const) if (next[k]) p.set(k, '1');
  if (next.tb) p.set('tb', String(next.tb));
  if (next.port) p.set('port', String(next.port));
  if (next.cpu) p.set('cpu', String(next.cpu));
  if (next.disk) p.set('disk', String(next.disk));
  if (next.ram) p.set('ram', String(next.ram));
  if (next.cap) p.set('cap', String(next.cap));
  if (next.sort !== 'price') p.set('sort', next.sort);
  if (next.view) p.set('view', next.view);
  if (next.page > 1) p.set('page', String(next.page));
  // 只选了一个地区或一条线路时，用能被搜索引擎收录的独立页面
  if (landing && p.size === 1 && (next.region || next.route)) return `/vps/${next.region || next.route}`;
  const s = p.toString();
  return s ? `/?${s}` : '/';
}

/** 年付类（含多年付）都算“年付”，其余算“月付” */
const isYearly = (p: Plan) => p.cycle === 'yearly' || p.cycle === 'biennial' || p.cycle === 'triennial';
export function planMatches(p: Plan, f: Filters, rates: Rates): boolean {
  if (f.cycle && isYearly(p) !== (f.cycle === 'yearly')) return false;
  if (f.cpu && (p.cpu ?? 0) < f.cpu) return false;
  if (f.disk && (p.disk_gb ?? 0) < f.disk) return false;
  if (f.ram && (p.ram_mb ?? 0) < f.ram * 1024) return false;
  if (f.cap && annualCny(p, rates) > f.cap + 1e-8) return false;
  if (f.tb && p.traffic_gb !== -1 && (f.tb >= UNLIMITED_TB || (p.traffic_gb ?? 0) < f.tb * 1000)) return false;
  if (f.port && (p.port_mbps ?? 0) < f.port) return false;
  if (f.stock && (p.stock !== 'in_stock' || freshness(p.checked_at) !== 'fresh')) return false;
  if (f.fresh && freshness(p.checked_at) !== 'fresh') return false;
  if (f.budget) {
    const usd = annualUsd(p.price_cents, p.currency, p.cycle, rates);
    const [min, max] = BUDGETS[f.budget];
    if (usd <= min || usd > max) return false;
  }
  return true;
}

/** 配置相同、只是付款周期不同的算同一档，最划算的付法排在最前 */
export function variants(plans: Plan[], rates: Rates): Plan[][] {
  const groups = Map.groupBy(plans, (p) =>
    [p.deal_id, p.name, p.cpu, p.ram_mb, p.disk_gb, p.disk_type, p.traffic_gb, p.port_mbps].join('|'),
  );
  const rank = (p: Plan) => stockRank(p) * 1e9 + annualUsd(p.price_cents, p.currency, p.cycle, rates);
  return [...groups.values()].map((g) => g.sort((a, b) => rank(a) - rank(b))).sort((a, b) => rank(a[0]!) - rank(b[0]!));
}

/** annual 是折合年价，单位美元，只用来排序。要显示或和人民币比，用 annualCny */
export type Match = { deal: Deal; plan: Plan; annual: number };
/** 有货的在前，没核验过的其次，缺货的最后 */
const stockRank = (p: Plan) => ({ in_stock: 0, unknown: 1, out_of_stock: 2 })[p.stock];
/** 每个优惠取符合条件的最便宜一档，确认有货的优先。按价格排时没核验过的靠后，缺货的总在最后 */
export function applyFilters(deals: Deal[], f: Filters, rates: Rates): Match[] {
  const { term, regions } = regionGroup(f.q);
  const words = (term ? f.q.replace(term, ' ') : f.q).normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean);
  const out: Match[] = [];
  for (const deal of deals) {
    if (regions.length && !regions.some((r) => inRegion(deal.regions, r))) continue;
    if (f.region && !inRegion(deal.regions, f.region)) continue;
    if (f.route && !deal.routes.includes(f.route)) continue;

    if (f.provider && deal.provider_slug !== f.provider) continue;
    let terms = words;
    if (words.length) {
      const hay = [
        deal.title,
        deal.provider_slug,
        deal.provider_name,
        deal.location,
        deal.promo_code,
        ...deal.regions.map((r) => REGIONS[r]),
        inRegion(deal.regions, 'us') && REGIONS.us,
        ...deal.routes.map((r) => ROUTES[r]),
      ]
        .join(' ')
        .normalize('NFKC')
        .toLowerCase();
      terms = words.filter((w) => !hay.includes(w));
    }
    let best: Match | null = null;
    for (const plan of deal.plans) {
      if (f.same && (plan.renewal_cents != null ? plan.renewal_cents !== plan.price_cents : deal.renewal !== 'same')) continue;
      if (terms.length && !terms.every((w) => plan.name?.normalize('NFKC').toLowerCase().includes(w))) continue;
      if (!planMatches(plan, f, rates)) continue;
      const annual = annualUsd(plan.price_cents, plan.currency, plan.cycle, rates);
      if (!best || stockRank(plan) < stockRank(best.plan) || (stockRank(plan) === stockRank(best.plan) && annual < best.annual))
        best = { deal, plan, annual };
    }
    if (best) out.push(best);
  }
  if (f.sort === 'price') out.sort((a, b) => stockRank(a.plan) - stockRank(b.plan) || a.annual - b.annual);
  if (f.sort === 'checked') out.sort((a, b) => (b.plan.checked_at ?? 0) - (a.plan.checked_at ?? 0));
  return out.sort((a, b) => Number(a.plan.stock === 'out_of_stock') - Number(b.plan.stock === 'out_of_stock'));
}

/** 多地区查询保留在搜索框里，地区选项可以进一步缩小范围。 */
const places = Object.entries(REGIONS) as [Region, string][];
const placeWords = places.map(([, label]) => label).join('|');
const alternatives = new RegExp('(?:' + placeWords + ')(?:[ ]*(?:或者|或|、|/)[ ]*(?:' + placeWords + '))+');
export function regionGroup(q: string) {
  const term = q.match(alternatives)?.[0];
  const regions = term ? term.split(/\s*(?:或者|或|、|\/)\s*/).map((label) => places.find(([, v]) => v === label)![0]) : [];
  return { term, regions };
}

export const ramLabel = (n: number) => (n < 1 ? `${Math.round(n * 1024)}M 起` : `${n}G 起`);
const BUDGET_NAMES: Record<Budget, string> = { b15: '年付 ≤ $15', b30: '年付 $15–30', b60: '年付 $30–60', b60p: '年付 > $60' };
/** 当前生效的每个条件，以及去掉它要改哪些参数 */
export function activeFilters(f: Filters, shops: Map<string, string>): { label: string; off: Partial<Filters> }[] {
  const out: { label: string; off: Partial<Filters> }[] = [];
  const add = (on: unknown, label: string, off: Partial<Filters>) => on && out.push({ label, off });
  add(f.q, `“${f.q}”`, { q: '' });
  add(f.region, f.region && REGIONS[f.region], { region: '' });
  add(f.route, f.route && ROUTES[f.route], { route: '' });
  add(f.provider, shops.get(f.provider) ?? f.provider, { provider: '' });
  add(f.cap, `折合每年 ≤ ¥${f.cap}`, { cap: 0 });
  add(f.budget, f.budget && BUDGET_NAMES[f.budget], { budget: '' });
  add(f.cycle, f.cycle === 'yearly' ? '年付' : '月、季、半年付', { cycle: '' });
  add(f.cpu, `${f.cpu} 核起`, { cpu: 0 });
  add(f.ram, `内存 ${ramLabel(f.ram)}`, { ram: 0 });
  add(f.disk, `硬盘 ${f.disk}G 起`, { disk: 0 });
  add(f.tb, f.tb >= UNLIMITED_TB ? '不限流量' : `月流量 ${f.tb}T 起`, { tb: 0 });
  add(f.port, `带宽 ${port(f.port)} 起`, { port: 0 });
  add(f.stock, '只看有货', { stock: false });
  add(f.same, '续费同价', { same: false });
  add(f.fresh, '7 天内核过价', { fresh: false });
  return out;
}

/** 首页快捷入口。条件写在标题提示里，没有结果的不显示 */
export const PRESETS: { name: string; tip: string; set: Partial<Filters> }[] = [
  { name: '百元年付', tip: '按年付款，折合每年不超过 ¥100', set: { cap: 100, cycle: 'yearly', stock: true } },
  { name: '香港', tip: '机房在香港', set: { region: 'hongkong' } },
  { name: '日本', tip: '机房在日本', set: { region: 'japan' } },
  { name: '美国', tip: '含美西、美东和美国中部', set: { region: 'us' } },
  { name: 'CN2 GIA', tip: '商家标注为 CN2 GIA 线路', set: { route: 'cn2gia' } },
  { name: '大硬盘', tip: '硬盘 100 GB 起，有货', set: { disk: 100, stock: true } },
  { name: '大流量', tip: '月流量 5 TB 起或不限，有货', set: { tb: 5, stock: true } },
  { name: '续费同价', tip: '已核实续费价格不变', set: { same: true } },
];

/**
 * 下单时才选机房的套餐没有地区，按地区筛时会漏掉。不替商家猜有没有这个机房，只列出其他条件都符合的有哪些。
 * 没按地区筛时返回 null。
 */
export function undecided(deals: Deal[], f: Filters, rates: Rates) {
  const { term } = regionGroup(f.q), area = f.region ? REGIONS[f.region] : term;
  if (!area) return null;
  const open: Filters = { ...f, region: '', page: 1, q: `${term ? f.q.replace(term, ' ') : f.q} 多机房`.trim().replace(/\s+/g, ' ') };
  return { area, filters: open, matches: applyFilters(deals, open, rates) };
}
