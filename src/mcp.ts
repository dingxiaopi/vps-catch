import { McpServer, createMcpHandler } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { planEvents, quoteHistory, recentChanges, type Snapshot } from './db';
import { CURRENCIES, CYCLES, REGIONS, RENEWALS, ROUTES, type Currency, type Cycle, type Region } from './lib/dict';
import { activeFilters, applyFilters, parseFilters, undecided, type Match } from './lib/filter';
import { annualCny, beijingDay, beijingTime, realDay, toCny, type Rates } from './lib/format';
import { remainingValue } from '../public/renewal.js';
import { renewalCents, totalCny } from './lib/cost';
import { priceStats } from './lib/history';
import { alternatives, breakeven } from './lib/similar';
import { LINES, bandLabel, floors, offers, type Line } from './lib/market';
import { MOST, flock } from './lib/flock';
import { searchFilters } from './lib/search';
import { evaluate } from './lib/valuation';

const keys = <T extends object>(o: T) => Object.keys(o) as [string, ...string[]];
const round = (n: number) => Math.round(n * 100) / 100;
const reply = (data: object) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data) }] });
const region = z.enum(keys(REGIONS)).optional().describe('机房地区，不填表示不限。us 含美西、美东和美国中部');
const NOTE = '价格和库存来自上次核验，付款前请到商家官网确认。未写明的项目是 null，不要猜。';

/** 给 AI 助手看的一档报价。没写明的一律 null，-1 的流量写成 unlimited */
export function describe({ deal: d, plan: p }: Pick<Match, 'deal' | 'plan'>, rates: Rates, origin: string) {
  const renewal = renewalCents(d, p);
  return {
    provider: d.provider_name, title: d.title, plan: p.name, regions: d.regions.map((r) => REGIONS[r]), routes: d.routes.map((r) => ROUTES[r]),
    cpu: p.cpu, ram_gb: p.ram_mb == null ? null : round(p.ram_mb / 1024), disk_gb: p.disk_gb, disk_type: p.disk_type,
    monthly_traffic_gb: p.traffic_gb === -1 ? 'unlimited' : p.traffic_gb, port_mbps: p.port_mbps,
    price: p.price_cents / 100, currency: p.currency, billing_cycle: p.cycle, setup_fee: p.setup_cents ? p.setup_cents / 100 : null, cny_per_year: round(annualCny(p, rates)),
    renewal: renewal == null ? RENEWALS[d.renewal] : `${renewal / 100} ${p.currency}`, stock: p.stock, checked_at: p.checked_at && `${beijingTime(p.checked_at)} 北京时间`,
    url: `${origin}/deals/${d.slug}?plan=${p.id}`,
  };
}

/** 只读接口，和网页用同一份公开数据、同一套规则，不写数据库 */
export function serveMcp(request: Request, { deals, rates }: Snapshot, name: string, db: D1Database) {
  const { origin } = new URL(request.url);
  return createMcpHandler(() => {
    const server = new McpServer({ name: 'vps-catch', title: name, version: '1.0.0' }, { instructions: `查询海外 VPS 的在售报价。回答时附上套餐链接和核验时间。${NOTE}` });
    const annotations = { readOnlyHint: true, openWorldHint: false };
    server.registerTool('search_vps', {
      title: '搜索 VPS 套餐', annotations,
      description: '用一句中文描述找在售 VPS，例如“日本 2G 内存 每年200元以内 有货”“香港 CN2 GIA 月付30元”。能识别地区、线路、核心、内存、硬盘、流量、带宽、付款周期和预算。每款返回满足条件的最低价，默认从便宜到贵。',
      inputSchema: z.object({ query: z.string().max(60).describe('搜索条件，60 字以内'), limit: z.number().int().min(1).max(20).default(8), in_stock_only: z.boolean().default(true) }),
    }, async ({ query, limit, in_stock_only }) => {
      const f = searchFilters(parseFilters({ q: query, stock: in_stock_only ? '1' : undefined }), rates);
      const found = applyFilters(deals, f, rates);
      const later = undecided(deals, f, rates)?.matches ?? [];
      return reply({ understood_as: activeFilters(f, new Map()).map((x) => x.label), total: found.length, results: found.slice(0, limit).map((m) => describe(m, rates, origin)),
        ...(later.length && { location_chosen_at_checkout: { note: '这些套餐下单时才选机房，不确定有没有你要的地区，没有算进 total', total: later.length, results: later.slice(0, 3).map((m) => describe(m, rates, origin)) } }), note: NOTE });
    });
    server.registerTool('check_price', {
      title: '这个价格值吗', annotations,
      description: '拿一条 VPS 报价和同地区、配置不低于它的有货套餐比，返回偏低、正常或偏高，以及更便宜的几款。没有比较线路质量、硬盘和续费。',
      inputSchema: z.object({ price: z.number().positive().max(1e7), currency: z.enum(keys(CURRENCIES)), cycle: z.enum(keys(CYCLES)).describe('付款周期'), ram_gb: z.number().positive().max(100000), cpu: z.number().min(0).max(100000).default(0), region }),
    }, async (o) => {
      const cycle = o.cycle as Cycle, year = toCny(Math.round(o.price * 100), o.currency as Currency, rates) * CYCLES[cycle].perYear;
      const r = evaluate(deals, { region: (o.region ?? '') as Region | '', cpu: o.cpu, ram: o.ram_gb, cycle, year }, rates);
      return reply({ cny_per_year: round(year), verdict: { thin: '可比的套餐太少，不下结论', low: '价格偏低', fair: '价格正常', high: '价格偏高' }[r.verdict], comparable: r.all.length, cheaper: r.below, median_cny_per_year: r.middle && round(r.middle), cheapest: r.all.slice(0, 5).map((m) => describe(m, rates, origin)), note: NOTE });
    });
    server.registerTool('price_floor', {
      title: '各档内存的最低价', annotations,
      description: '返回“至少这么多内存，最低一年要多少钱”，按地区和线路类型查。适合回答预算够不够、加多少钱能升一档。',
      inputSchema: z.object({ region, line: z.enum(keys(LINES)).optional().describe('plain 普通线路，premium 是 CN2 GIA、AS9929 或 CMIN2，isp 是住宅 IP') }),
    }, async (o) => {
      const low = floors(offers(deals, rates, (o.region ?? '') as Region | '', (o.line ?? '') as Line | ''));
      return reply({ floors: low.map((f) => ({ at_least: bandLabel(f.band), providers_compared: f.shops, cheapest: describe(f.best, rates, origin), next_provider_cny_per_year: f.next && round(f.next.year) })), note: NOTE });
    });
    server.registerTool('bundle', {
      title: '几个地区各来一台', annotations,
      description: '几个地区各选一台、商家互不重复，返回从小内存到大内存每一级的最低总价和选中的套餐。适合回答“香港和日本各来一台，一年最少多少钱”。',
      inputSchema: z.object({ regions: z.array(z.enum(keys(REGIONS))).min(2).max(MOST).describe('机房地区，不能重复'), line: z.enum(keys(LINES)).optional() }),
    }, async (o) => {
      const areas = [...new Set(o.regions)] as Region[];
      if (areas.length < 2) return { ...reply({ error: '至少要两个不同的地区。只要一台请用 search_vps。' }), isError: true };
      return reply({ options: flock(deals, areas, (o.line ?? '') as Line | '', rates).map((r) => ({ each_at_least: bandLabel(r.ram), total_cny_per_year: round(r.year), if_same_provider_allowed: round(r.loose), picks: r.picks.map((x, i) => ({ for_region: REGIONS[areas[i]!], ...describe(x, rates, origin) })) })), note: NOTE });
    });
    server.registerTool('remaining_value', {
      title: '二手 VPS 的剩余价值', annotations,
      description: '按剩余天数折算一台 VPS 还值多少人民币，给了转让价就算溢价。适合回答“$39.9/年、明年 3 月 1 日到期，200 元接手划算吗”。只按天折算，不评价机器好坏，也没算过户费。',
      inputSchema: z.object({ price: z.number().positive().max(1e7).describe('续费金额'), currency: z.enum(keys(CURRENCIES)), cycle: z.enum(keys(CYCLES)).describe('付款周期'), due: z.string().max(10).describe('到期日，写成 2027-03-01'), asking_cny: z.number().min(0).max(1e7).optional().describe('转让价，人民币') }),
    }, async (o) => {
      if (!realDay(o.due)) return { ...reply({ error: '到期日要写成 2027-03-01 这样，并且真实存在' }), isError: true };
      const today = beijingDay(), left = remainingValue(toCny(Math.round(o.price * 100), o.currency as Currency, rates), 12 / CYCLES[o.cycle as Cycle].perYear, o.due, today);
      return reply({ today, days_left: left.days, cycle_days: left.cycle, value_cny: round(left.value), premium_cny: o.asking_cny == null ? null : round(o.asking_cny - left.value) });
    });
    server.registerTool('plan_details', {
      title: '一档套餐的详情', annotations,
      description: '查一档套餐的价格记录、两年总价、续费涨到多少就该换，以及配置不低但更便宜的替代。plan_id 是套餐链接里 plan= 后面的数字，先用 search_vps 找到。',
      inputSchema: z.object({ plan_id: z.number().int().positive() }),
    }, async ({ plan_id }) => {
      const deal = deals.find((d) => d.plans.some((p) => p.id === plan_id)), plan = deal?.plans.find((p) => p.id === plan_id);
      if (!deal || !plan) return { ...reply({ error: '没有这一档，可能已经下架。先用 search_vps 重新搜索。' }), isError: true };
      const [history, events] = await Promise.all([quoteHistory(db, deal.id), planEvents(db, plan.id)]);
      const s = priceStats(history.get(plan.id) ?? []), limit = breakeven(deals, deal, plan, rates), two = totalCny(deal, plan, 2, rates);
      return reply({
        plan: describe({ deal, plan }, rates, origin), two_years_total_cny: two && round(two),
        price_history: { since: s.since && beijingDay(s.since), days_with_price: s.samples.length, lowest: s.lowest && { price: s.lowest.cents / 100, on: beijingDay(s.lowest.at) }, average_30d: s.d30 && round(s.d30.avg / 100) },
        events: events.map((e) => ({ kind: e.kind === 'restock' ? '补货' : e.new_cents < e.old_cents ? '降价' : '涨价', from: e.old_cents / 100, to: e.new_cents / 100, at: beijingTime(e.at) })),
        renewal_worth_up_to: limit && { price: limit.cents / 100, currency: plan.currency, per: plan.cycle, then_switch_to: describe(limit, rates, origin) },
        cheaper_with_same_or_better_specs: alternatives(deals, deal, plan, rates).cheaper.map((x) => ({ ...describe(x, rates, origin), saves_cny_per_year: round(x.save) })), note: NOTE,
      });
    });
    server.registerTool('recent_changes', {
      title: '近期降价和补货', annotations,
      description: '近 30 天在商家官网上看到的降价、补货和涨价，从新到旧。只比较同配置、同币种、同周期的原价，汇率波动不算。',
      inputSchema: z.object({ kind: z.enum(['cut', 'restock', 'rise']).optional().describe('cut 降价，restock 补货，rise 涨价，不填返回全部'), limit: z.number().int().min(1).max(50).default(20) }),
    }, async ({ kind, limit }) => {
      const list = (await recentChanges(db)).map((c) => ({ c, type: c.kind === 'restock' ? 'restock' : c.new_cents < c.old_cents ? 'cut' : 'rise' })).filter((x) => !kind || x.type === kind);
      return reply({ total: list.length, changes: list.slice(0, limit).map(({ c, type }) => ({ kind: { cut: '降价', restock: '补货', rise: '涨价' }[type], provider: c.provider_name, title: c.title, plan: c.plan, from: c.old_cents / 100, to: c.new_cents / 100, currency: c.currency, billing_cycle: c.cycle, stock: c.stock, at: `${beijingTime(c.at)} 北京时间`, url: `${origin}/deals/${c.slug}?plan=${c.plan_id}` })), note: NOTE });
    });
    return server;
  // 每次请求都是独立的问答，不需要长连接
  }, { maxRequestBodySize: 65_536, keepAliveMs: 0, maxSubscriptions: 0 }).fetch(request);
}
