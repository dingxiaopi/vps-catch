import type { Change, Deal, Fact, Provider } from '../db';
import { CYCLES, FACTS, REGIONS, ROUTES, type FactKind } from '../lib/dict';
import { href, parseFilters, type Match } from '../lib/filter';
import { ago, annualCny, beijingDay, money, type Rates } from '../lib/format';
import { areaOf, layers, machineHeight } from '../../public/machine.js';
import { DealCards, Logo, Machine, cpuRam } from './parts';
import { ChangeRows } from './public';
import { Levels } from './chart';
import type { Level } from '../lib/market';

const tally = <T extends string>(list: T[]) => [...Map.groupBy(list, (x) => x)].map(([key, all]) => [key, all.length] as const).sort((a, b) => b[1] - a[1]);
/** 一家商家的概况，全部由在售套餐算出来 */
export function summarize(deals: Deal[], rates: Rates) {
  const plans = deals.flatMap((d) => d.plans);
  const open = plans.filter((p) => p.stock === 'in_stock'), unsure = plans.filter((p) => p.stock === 'unknown');
  const low = (list: typeof plans) => (list.length ? list.reduce((a, b) => (annualCny(b, rates) < annualCny(a, rates) ? b : a)) : null);
  return {
    deals: deals.length, plans: plans.length, open: open.length,
    regions: tally(deals.flatMap((d) => d.regions.filter((r) => r !== 'other'))), routes: tally(deals.flatMap((d) => d.routes)),
    from: deals.filter((d) => d.plans.some((p) => p.stock === 'in_stock')).flatMap((deal) => deal.plans.filter((p) => p.stock === 'in_stock').map((plan) => ({ deal, plan }))).sort((a, b) => annualCny(a.plan, rates) - annualCny(b.plan, rates)),
    cheapest: low(open),
    /** 没有确定有货的，但有官网没标库存的。不能说成缺货 */
    unsure: open.length ? null : low(unsure), many: deals.some((d) => d.location?.includes('下单时选择')),
    cycles: tally(plans.map((p) => p.cycle)).map(([c]) => c),
    checked: Math.max(0, ...plans.map((p) => p.checked_at ?? 0)), since: Math.min(Infinity, ...plans.map((p) => p.first_seen ?? Infinity)),
  };
}
type Summary = ReturnType<typeof summarize>;

export const Providers = ({ list }: { list: { provider: Provider; info: Summary }[] }) => (
  <main id="main" class="page">
    <div><h1>商家 <i>{list.length} 家</i></h1><p class="lead">按名称排序，不受推广关系影响。价格是目前可下单的最低实付价。</p></div>
    <div class="grid">{list.map(({ provider: p, info }) => (
      <a class="provider-card" href={`/providers/${p.slug}`}><Logo name={p.name} slug={p.slug} />
        <div><b>{p.name}</b>
          <span class="muted">{info.cheapest ? `${money(info.cheapest.price_cents, info.cheapest.currency)}/${CYCLES[info.cheapest.cycle].label}起，${info.open} 档可下单` : info.unsure ? `${money(info.unsure.price_cents, info.unsure.currency)}/${CYCLES[info.unsure.cycle].label}起，官网未标库存` : `${info.plans} 档，目前都缺货`}</span>
          <span class="muted">{info.regions.slice(0, 4).map(([r]) => REGIONS[r]).join('、') || (info.many ? '多机房可选' : '地区未注明')}{info.regions.length > 4 && ` 等 ${info.regions.length} 个地区`}</span></div>{info.from[0] && <Machine {...info.from[0]} tall={machineHeight(info.from[0].plan.ram_mb) + 6} />}</a>))}
    </div>
    {list.length === 0 && <div class="empty"><p>还没有收录商家。</p></div>}
  </main>
);

/** 商家资料一行：内容、出处和核对日期 */
export const FactLine = ({ fact }: { fact: Fact }) => (
  <>{fact.kind === 'test' && fact.source ? <a href={fact.source} rel="nofollow noopener" target="_blank">{fact.body} ↗</a> : fact.body}
    <small>{fact.source && fact.kind !== 'test' && <a href={fact.source} rel="nofollow noopener" target="_blank">官网原文 ↗</a>} {fact.checked_on} 核对</small></>
);

/** 有货的机器从便宜到贵排开。同样长相的只留最便宜的一台 */
function Lineup({ info, rates }: { info: Summary; rates: Rates }) {
  const seen = new Set<string>();
  const list = info.from.filter(({ deal, plan: p }) => { const k = [areaOf(deal.regions), layers(p.ram_mb), p.cpu, p.disk_gb].join(); return !seen.has(k) && seen.add(k); });
  // 太多时均匀抽 12 台，首尾都留下
  const shown = list.length <= 12 ? list : Array.from({ length: 12 }, (_, i) => list[Math.round((i * (list.length - 1)) / 11)]!);
  if (shown.length < 3) return null;
  const tall = Math.max(...shown.map((x) => machineHeight(x.plan.ram_mb))) + 6;
  return (
    <section class="panel"><div><h2>从便宜到贵</h2><p class="muted">机器越高内存越大，下面是折合年价。{list.length > 12 && `${list.length} 种配置里均匀挑了 12 种。`}</p></div>
      <ul class="lineup">{shown.map(({ deal, plan }) => <li><a href={`/deals/${deal.slug}?plan=${plan.id}`} title={`${deal.title} ${plan.name ?? ''}`}><Machine deal={deal} plan={plan} tall={tall} /><b>¥{Math.round(annualCny(plan, rates)).toLocaleString('en-US')}</b><span>{cpuRam(plan) ?? '配置未写明'}</span></a></li>)}</ul>
    </section>
  );
}

export function ProviderPage({ provider: p, matches, info, facts, changes, deals, rates, level }: { deals: Deal[]; level: Level[]; provider: Provider; matches: Match[]; info: Summary; facts: Fact[]; changes: Change[]; rates: Rates }) {
  const link = (set: Record<string, string>) => href(parseFilters({ provider: p.slug, ...set }));
  const known = (Object.keys(FACTS) as FactKind[]).flatMap((k) => facts.find((f) => f.kind === k) ?? []);
  const missing = (Object.keys(FACTS) as FactKind[]).filter((k) => !known.some((f) => f.kind === k)).map((k) => FACTS[k]);
  const ips = [...new Set(matches.flatMap((m) => m.deal.test_ip ?? []))];
  return (
    <main id="main" class="page vendor">
      <nav class="crumb" aria-label="面包屑"><a href="/providers">全部商家</a> / {p.name}</nav>
      <section class="masthead">
        <header><Logo name={p.name} slug={p.slug} /><div><h1>{p.name}</h1>{p.website && <a class="site" href={p.website} rel="nofollow noopener" target="_blank">{new URL(p.website).hostname} ↗</a>}</div></header>
        {p.summary && <p class="note">{p.summary}</p>}
        {info.plans > 0 && <dl class="figures">
          <div><dt>在售</dt><dd>{info.deals} 款</dd><dd class="muted">{info.plans} 档配置，{info.open} 档可下单</dd></div>
          <div><dt>最低实付</dt><dd>{info.cheapest ? `${money(info.cheapest.price_cents, info.cheapest.currency)} / ${CYCLES[info.cheapest.cycle].label}` : info.unsure ? '官网未标库存' : '都缺货'}</dd>{info.cheapest && <dd class="muted">折合 ¥{annualCny(info.cheapest, rates).toFixed(0)} / 年</dd>}</div>
          <div><dt>付款周期</dt><dd>{info.cycles.map((c) => `${CYCLES[c].label}付`).join('、')}</dd><dd class="muted">已收录报价里出现过的</dd></div>
          <div><dt>上次核验</dt><dd>{info.checked ? ago(info.checked) : '尚未核验'}</dd>{info.since < Infinity && <dd class="muted">{beijingDay(info.since)} 开始收录</dd>}</div>
        </dl>}
        {info.regions.length > 0 && <div class="spread"><h2>机房</h2><ul class="chips">{info.regions.map(([r, n]) => <li><a class="chip" rel="nofollow" href={link({ region: r })}>{REGIONS[r]} <i>{n}</i></a></li>)}</ul></div>}
        {info.routes.length > 0 && <div class="spread"><h2>线路</h2><ul class="chips">{info.routes.map(([r, n]) => <li><a class="chip" rel="nofollow" href={link({ route: r })}>{ROUTES[r]} <i>{n}</i></a></li>)}</ul></div>}
      </section>
      <Lineup info={info} rates={rates} />
      <Levels list={level} />
      <section class="panel" id="rules">
        <div><h2>付款、退款和续费</h2><p class="muted">从商家官网摘要，不是原文。规则随时会变，下单前以官网为准。</p></div>
        {known.length > 0 && <dl class="facts">{known.map((f) => <><dt>{FACTS[f.kind]}</dt><dd><FactLine fact={f} /></dd></>)}{ips.length > 0 && <><dt>测试 IP</dt><dd>{ips.map((ip) => <button class="code" type="button" data-copy={ip} title="点击复制">{ip}</button>)}</dd></>}</dl>}
        {missing.length > 0 && <p class="muted">还没有核对到：{missing.join('、')}。</p>}
      </section>
      <section class="panel list-wrap"><h2>价格和库存变动</h2>
        {changes.length ? <ChangeRows list={changes} deals={deals} limit={10} /> : <p class="muted">{info.since < Infinity ? `从 ${beijingDay(info.since)} 收录至今，` : ''}没有发现降价、涨价或补货。</p>}
      </section>
      <section><h2>在售套餐</h2>{matches.length ? <DealCards items={matches} rates={rates} /> : <div class="empty"><p>目前没有收录套餐。</p></div>}</section>
    </main>
  );
}
