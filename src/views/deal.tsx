import type { Deal, Fact, Plan, PlanEvent, Quote } from '../db';
import { catchOf } from '../lib/highlights';
import { totalCny, renewalCents } from '../lib/cost';
import { CYCLES, FACTS, RENEWALS, STOCKS } from '../lib/dict';
import { variants } from '../lib/filter';
import { annualCny, beijingDay, beijingTime, money, port, ram, size, traffic, type Rates } from '../lib/format';
import { needName, suits } from '../lib/learn';
import { TREND_DAYS, priceStats, type Sample } from '../lib/history';
import type { Alternative, alternatives, breakeven } from '../lib/similar';
import type { standing, strength } from '../lib/market';
import { Standing } from './chart';
import { show } from '../../public/build.js';
import { machineHeight } from '../../public/machine.js';
import { FactLine } from './provider';
import { Blueprint, BuyButton, CardSpecs, Checked, DealCards, Fav, Follow, Logo, Machine, Pick, Places, Price, StockBadge, Tags, buyTarget, cpuRam, disk } from './parts';

const yuan = (n: number) => `¥${n.toFixed(n < 1000 ? 2 : 0)}`;
const nameOf = (p: Plan) => p.name ?? cpuRam(p) ?? '基础款';

/** 这一档够做什么，和名词页里的起步配置比。共用 IP 或只有 IPv6 的，不推荐要让别人访问的用途 */
function Suits({ deal, plan }: { deal: Deal; plan: Plan }) {
  const fit = suits(plan, !!catchOf(deal));
  if (!fit) return null;
  return <div class="suits"><p>{fit.ok.length ? <><b>够做</b>{fit.ok.slice(0, 4).map((j) => <a href="/learn#jobs">{j.name}</a>)}</> : <span>配置比常见用途的起步要求小，适合只跑一个小程序</span>}</p>
    {fit.next && <p class="muted">想做“{fit.next.job.name}”，{needName(fit.next.key)}最好有 {show(fit.next.key, fit.next.job.need[fit.next.key])}</p>}</div>;
}

/** 型号去掉共同的开头，例如 “Japan Standard - SMALL” 只留 “SMALL”，窄格子里才看得出区别 */
export function shortNames(names: string[]): string[] {
  let n = 0;
  while (names.length > 1 && names.every((x) => n < x.length && x[n] === names[0]![n])) n++;
  const cut = names[0]?.slice(0, n).search(/[^\s\-–·:：]+$/) ?? 0;
  const at = cut < 0 ? n : cut;
  return names.map((x) => x.slice(at).trim() || x);
}

/** 价格在两次记录之间保持不变，所以画成阶梯线 */
function Trend({ samples, plan }: { samples: Sample[]; plan: Plan }) {
  const W = 640, H = 150, L = 4, T = 14, B = 128;
  const first = samples[0]!, last = samples.at(-1)!;
  const prices = samples.map((s) => s.cents), max = Math.max(...prices), min = Math.min(...prices);
  const points = samples.map((s) => ({ s, x: L + ((W - 2 * L) * (s.at - first.at)) / (last.at - first.at), y: max === min ? (T + B) / 2 : B - ((B - T) * (s.cents - min)) / (max - min) }));
  const line = points.map((p, i) => (i ? `H${p.x.toFixed(1)}V${p.y.toFixed(1)}` : `M${p.x.toFixed(1)} ${p.y.toFixed(1)}`)).join('');
  return (
    <figure class="trend">
      <figcaption>每天最后一次有货报价，{money(min, plan.currency)}{max > min && ` 至 ${money(max, plan.currency)}`}</figcaption>
      <svg role="img" aria-label={`${samples.length} 天的有货报价，最低 ${money(min, plan.currency)}，最高 ${money(max, plan.currency)}`} viewBox={`0 0 ${W} ${H}`}>
        <path class="axis" d={`M0 ${B + 14}H${W}`} />
        <path class="line" d={line} />
        {points.map(({ s, x, y }) => <rect x={x - 3} y={y - 3} width="6" height="6"><title>{s.day} · {money(s.cents, plan.currency)}</title></rect>)}
      </svg>
      <div><span>{first.day}</span><span>{last.day}</span></div>
    </figure>
  );
}

const EVENT = (e: PlanEvent) => (e.kind === 'restock' ? ['补货', 'restock'] : e.new_cents < e.old_cents ? ['降价', 'cut'] : ['涨价', 'rise']);
function History({ deal, plan, quotes, events, live }: { deal: Deal; plan: Plan; quotes: Quote[]; events: PlanEvent[]; live: boolean }) {
  const s = priceStats(quotes), show = (n: number) => money(n, plan.currency);
  const spans = ([['近 30 天', s.d30], ['近 90 天', s.d90]] as const).filter(([, x]) => x && x.days > 1);
  return (
    <section class="panel" id="history">
      <div class="row"><h2>价格记录</h2><span class="muted">{nameOf(plan)}，{CYCLES[plan.cycle].label}付</span>{live && <Follow deal={deal} plan={plan} text />}</div>
      {!s.since ? <p class="muted">还没有核验记录。</p> : (
        <>
          {s.samples.length >= TREND_DAYS ? <Trend samples={s.samples} plan={plan} />
            : <p class="notice plain">从 {beijingDay(s.since)} 开始记录，目前有 {s.samples.length} 天有货报价。满 {TREND_DAYS} 天后显示走势，现在还不能判断这个价格算不算低。</p>}
          {s.samples.length > 1 && (
            <dl class="figures">
              <div><dt>记录以来最低</dt><dd>{show(s.lowest!.cents)}</dd><dd class="muted">{beijingDay(s.lowest!.at)}</dd></div>
              {spans.map(([label, x]) => <div><dt>{label}日均价</dt><dd>{show(x!.avg)}</dd><dd class="muted">最低 {show(x!.low)}，{x!.days} 天有记录</dd></div>)}
            </dl>
          )}
          <h3>降价和补货</h3>
          {events.length ? (
            <ul class="log">{events.map((e) => { const [label, kind] = EVENT(e); return <li><span class={`event ${kind}`}>{label}</span><span>{e.kind === 'price' ? <><s>{show(e.old_cents)}</s> {show(e.new_cents)}</> : show(e.new_cents)}</span><time datetime={new Date(e.at * 1000).toISOString()}>{beijingTime(e.at)}</time></li>; })}</ul>
          ) : <p class="muted">开始记录以来，这一档没有出现过降价或补货。</p>}
          <details class="history"><summary>最近 {Math.min(quotes.length, 10)} 条报价</summary>{quotes.slice(0, 10).map((q) => <div>{beijingTime(q.at)}　{show(q.price_cents)}　{STOCKS[q.stock]}</div>)}</details>
          <p class="muted">只比较同配置、同币种、同付款周期的原价，汇率变化不算涨跌。</p>
        </>
      )}
    </section>
  );
}

function Rows({ title, note, items }: { title: string; note: string; items: Alternative[] }) {
  if (!items.length) return null;
  return (
    <section class="panel swaps">
      <div><h2>{title}</h2><p class="muted">{note}</p></div>
      <ul>{items.map(({ deal, plan, year, save, more }) => (
        <li>
          <Logo name={deal.provider_name} slug={deal.provider_slug} />
          <div>
            <h3><a href={`/deals/${deal.slug}?plan=${plan.id}`}>{deal.provider_name} · {deal.title}</a></h3>
            <p>{[cpuRam(plan), disk(plan), traffic(plan.traffic_gb), port(plan.port_mbps)].filter(Boolean).join(' · ')}</p>
            {more.length > 0 && <p class="gain">{more.slice(0, 3).join('，')}</p>}
          </div>
          <div class="cost"><b>{yuan(year)}</b><small> / 年</small><p class={save >= 1 ? 'less' : undefined}>{Math.abs(save) < 1 ? '价格相同' : save > 0 ? `每年省 ${yuan(save)}` : `每年多 ${yuan(-save)}`}</p></div>
          <Pick plan={plan} />
        </li>
      ))}</ul>
    </section>
  );
}

/** 存图要用的内容。图是在浏览器里画的 */
const poster = (deal: Deal, p: Plan, year: number, renewal: number | null) => ({
  m: { cpu: p.cpu, ram: p.ram_mb, disk: p.disk_gb, port: p.port_mbps, regions: deal.regions, off: p.stock === 'out_of_stock' }, out: p.stock === 'out_of_stock',
  name: deal.provider_name, title: [deal.title, p.name].filter(Boolean).join(' · '), path: `/deals/${deal.slug}?plan=${p.id}`,
  specs: [[p.cpu == null ? '未注明' : `${p.cpu} 核`, 'CPU'], [ram(p.ram_mb) ?? '未注明', '内存'], [size(p.disk_gb) ?? '未注明', p.disk_type ?? '硬盘'], [traffic(p.traffic_gb) ?? '未注明', '每月流量']],
  price: `${p.currency === 'CNY' ? '' : '约 '}¥${Math.round(year)}/年`, checked: p.checked_at ? beijingTime(p.checked_at) : '',
  pay: `实付 ${money(p.price_cents, p.currency)}/${CYCLES[p.cycle].label}${p.setup_cents ? `，另有设置费 ${money(p.setup_cents, p.currency)}` : ''}，${renewal == null ? RENEWALS[deal.renewal] : renewal === p.price_cents ? RENEWALS.same : `续费 ${money(renewal, p.currency)}`}`,
});

type Props = { deal: Deal; live: boolean; rates: Rates; selected: number; quotes: Quote[]; events: PlanEvent[]; facts: Fact[]; chosen: Plan; others: ReturnType<typeof alternatives>; at: ReturnType<typeof standing>; limit: ReturnType<typeof breakeven>; power: ReturnType<typeof strength> };
export function DealPage({ deal, live, rates, selected, quotes, events, facts, chosen, others, at, limit, power }: Props) {
  const groups = variants(deal.plans, rates);
  const mine = groups.find((g) => g.includes(chosen))!;
  // 切换器按配置从低到高排，比按价格更容易找
  const tiers = [...groups].sort(([a], [b]) => (a!.ram_mb ?? 0) - (b!.ram_mb ?? 0) || (a!.cpu ?? 0) - (b!.cpu ?? 0) || annualCny(a!, rates) - annualCny(b!, rates));
  // 核心内存相同的有好几档时，补上型号才分得清
  const same = Map.groupBy(tiers, ([p]) => cpuRam(p!));
  const short = shortNames(tiers.map(([p]) => nameOf(p!)));
  const year = annualCny(chosen, rates), renewal = renewalCents(deal, chosen), two = totalCny(deal, chosen, 2, rates);
  const test = facts.find((f) => f.kind === 'test');
  const rules = (['payment', 'refund', 'renewal'] as const).flatMap((k) => facts.find((f) => f.kind === k) ?? []);
  const missing = catchOf(deal);
  const link = (p: Plan) => `/deals/${deal.slug}?plan=${p.id}`;
  const unit = CYCLES[chosen.cycle].label;
  // 月付几个月就够买一年。付得比 12 个月还多的年付没有意义，不提
  const byMonth = mine.find((p) => p.cycle === 'monthly' && p.currency === chosen.currency), byYear = mine.find((p) => p.cycle === 'yearly' && p.currency === chosen.currency);
  const enough = byMonth && byYear ? Math.ceil((byYear.price_cents + (byYear.setup_cents ?? 0) - (byMonth.setup_cents ?? 0)) / byMonth.price_cents - 0.005) : 0;
  return (
    <main id="main" class="page deal">
      <nav class="crumb" aria-label="面包屑"><a href="/">全部套餐</a> / <a href={`/providers/${deal.provider_slug}`}>{deal.provider_name}</a></nav>
      {!!selected && chosen.id !== selected && <p class="notice warn">原档位已撤下，下方展示同款的其他报价。</p>}
      {!live && <p class="notice bad">这个优惠已经结束，下面是历史记录。</p>}
      <section class={chosen.stock === 'out_of_stock' ? 'overview off' : 'overview'}>
        <div class="about">
          <header>
            <Logo name={deal.provider_name} slug={deal.provider_slug} />
            <div><h1>{deal.provider_name} {deal.title}</h1><div class="sub"><Places deal={deal} />{deal.routes.length ? <Tags deal={deal} /> : <><span class="muted">线路未注明</span><Tags deal={deal} /></>}</div></div>
          </header>
          {missing && <p class="notice warn"><b>{missing.name}。</b>{missing.text}<a href="/learn#terms">名词解释</a></p>}
          {deal.note && <p class="note">{deal.note}</p>}
          <div class="showcase">
            <Blueprint deal={deal} plan={chosen} />
            <div class="sr-only"><CardSpecs plan={chosen} /></div>
            <div class="chosen"><h2>{nameOf(chosen)}</h2>
              {mine.length > 1 && <nav class="seg" aria-label="付款周期">{mine.map((p) => <a href={link(p)} aria-current={p === chosen ? 'true' : undefined}>{CYCLES[p.cycle].label}付 {money(p.price_cents, p.currency)}</a>)}</nav>}
              {enough > 1 && enough < 12 && <p class="muted">要用 {enough} 个月以上，年付才比月付划算。{deal.renewal !== 'same' && '按首期价格算。'}</p>}
              {power.length > 0 && <dl class="power">{power.map((x) => <><dt>{x.label}</dt><dd><svg viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="6" /><rect class="on" width={Math.max(2, x.below * 100).toFixed(1)} height="6" /></svg>
                {x.below < 0.05 ? '在售里最小的一批' : `比 ${Math.min(99, Math.round(x.below * 100))}% 的在售机器大`}</dd></>)}</dl>}
              <Suits deal={deal} plan={chosen} />
              <p class="muted how">机身多一层，内存翻一倍。底座盘位看硬盘，亮灯看带宽。<a href="/learn">参数是什么意思</a></p>
            </div>
          </div>
          {tiers.length > 1 && (
            <nav aria-label="选择档位"><h2>{tiers.length} 档配置</h2>
              <ul class="tiers">{tiers.map((g, i) => { const p = g === mine ? chosen : g[0]!; return (
                <li><a class={p.stock === 'out_of_stock' ? 'off' : undefined} href={link(p)} aria-current={g === mine ? 'true' : undefined} title={nameOf(p)}>
                  <Machine deal={deal} plan={p} tall={Math.max(...tiers.map(([x]) => machineHeight(x!.ram_mb))) + 6} /><b>{cpuRam(p) ?? nameOf(p)}</b>{same.get(cpuRam(p))!.length > 1 && p.name && <span class="model">{short[i]}</span>}<span>{money(p.price_cents, p.currency)}/{CYCLES[p.cycle].label}{p.stock === 'out_of_stock' && ' 缺货'}</span></a></li>); })}
              </ul>
            </nav>
          )}
        </div>
        <aside aria-label="价格和购买">
          <p class="pay"><i>实付</i><b>{money(chosen.price_cents, chosen.currency)}</b><span>/ {unit}</span>{chosen.was_cents && <s>{money(chosen.was_cents, chosen.currency)}</s>}</p>
          <p class={two == null ? 'two-years' : 'two-years known'}><span>用两年共付</span>{two == null ? <span class="muted">续费价未知，算不出</span> : <b>{yuan(two)}{chosen.cycle === 'triennial' && <small>（需付三年）</small>}</b>}</p>
          <dl>
            {!!chosen.setup_cents && <><dt>首次付款</dt><dd>{money(chosen.price_cents + chosen.setup_cents, chosen.currency)}，含一次性设置费 {money(chosen.setup_cents, chosen.currency)}</dd></>}
            <dt>折合每月</dt><dd>{yuan(year / 12)}</dd>
            <dt>折合每年</dt><dd>{yuan(year)}</dd>
            <dt>续费</dt><dd>{renewal != null ? `${money(renewal, chosen.currency)} / ${unit}` : RENEWALS[deal.renewal]}{chosen.renewal_source && <a href={chosen.renewal_source} target="_blank" rel="noopener nofollow">{chosen.renewal_date} 核验 ↗</a>}</dd>
            {deal.ends_on && <><dt>活动截止</dt><dd>{deal.ends_on}</dd></>}
          </dl>
          {live && limit && <p class="limit"><b>续费不超过 {money(limit.cents, chosen.currency)}/{unit}，就不用换</b>
            涨 {limit.rise}% 以上时，配置不低于它的 <a href={`/deals/${limit.deal.slug}?plan=${limit.plan.id}`}>{limit.deal.provider_name}</a> 更便宜，按对方现在的报价算，没算搬家的功夫。</p>}
          {live && at && <Standing at={at} plan={chosen.id} />}
          <div class="row-meta"><StockBadge plan={chosen} /><Checked plan={chosen} /></div>
          {live && <><BuyButton deal={deal} plan={chosen} /><div class="acts"><Fav deal={deal} plan={chosen} /><Follow deal={deal} plan={chosen} /><Pick plan={chosen} /></div>
            <a class="own" rel="nofollow" href={`/nest?${new URLSearchParams({ add: `${deal.provider_name} · ${deal.title}`.slice(0, 80), cost: String((renewal ?? chosen.price_cents) / 100), currency: chosen.currency, months: String(12 / CYCLES[chosen.cycle].perYear), region: deal.regions[0] ?? '', ram: chosen.ram_mb ? String(chosen.ram_mb / 1024) : '', plan: String(chosen.id), slug: deal.slug })}`}>买了这台？记下来，到期前提醒你</a></>}
          <button class="own" type="button" id="poster" data-plan={JSON.stringify(poster(deal, chosen, year, renewal))}>存成图片，发给朋友</button>
        </aside>
        {live && buyTarget(deal, chosen) && <div class="buy-bar" id="buy-bar" role="region" aria-label="快捷购买" hidden><p><b>{money(chosen.price_cents, chosen.currency)}</b>/{unit}<small><StockBadge plan={chosen} /> {renewal == null ? RENEWALS[deal.renewal] : renewal === chosen.price_cents ? RENEWALS.same : `续费 ${money(renewal, chosen.currency)}`}</small></p><BuyButton deal={deal} plan={chosen} /></div>}
        <div class="stack">
          <History deal={deal} plan={chosen} quotes={quotes} events={events} live={live} />
          {rules.length > 0 && <section class="panel">
            <div><h2>{deal.provider_name} 的付款、退款和续费</h2><p class="muted">从官网摘要，下单前以官网为准。<a href={`/providers/${deal.provider_slug}`}>看商家档案</a></p></div>
            <dl class="facts">{rules.map((f) => <><dt>{FACTS[f.kind]}</dt><dd><FactLine fact={f} /></dd></>)}</dl>
          </section>}
        <section class="panel">
          <h2>下单前核对</h2>
          <dl class="facts">
            <dt>数据来源</dt><dd>{deal.source_url ? <a href={chosen.url ?? deal.source_url} rel="nofollow noopener" target="_blank">{deal.ext_id ? '商家官网' : '原帖'} ↗</a> : '商家官网'}</dd>
            <dt>读取方式</dt><dd>{deal.ext_id ? '程序读取官网页面' : '人工整理'}</dd>
            <dt>上次核验</dt><dd>{chosen.checked_at ? beijingTime(chosen.checked_at) : '尚未核验'}</dd>
            {chosen.first_seen && <><dt>首次收录</dt><dd>{beijingDay(chosen.first_seen)}</dd></>}
            {deal.test_ip && <><dt>测试 IP</dt><dd><button class="code" type="button" data-copy={deal.test_ip} title="点击复制">{deal.test_ip}</button></dd></>}
            {test && <><dt>线路测试</dt><dd><FactLine fact={test} /></dd></>}
          </dl>
          <p>{deal.test_ip || test ? '用你自己的宽带测上面的地址，' : '向商家要一个测试 IP，用你自己的宽带去测，'}白天和晚上 8–11 点各测一次。电信、联通、移动的结果可能差很多。</p>
          <p><a href="/guide">线路怎么选，看新手入门</a>，<a href="/learn#terms">看不懂的词，查名词解释</a></p>
        </section>
        </div>
      </section>
      {deal.plans.length > 1 && (
        <section class="panel">
          <h2>全部档位</h2>
          <div class="table-wrap"><table class="plans">
            <thead><tr><th>型号</th><th>CPU / 内存</th><th>硬盘</th><th>月流量</th><th>带宽</th><th>价格</th><th><span class="sr-only">操作</span></th></tr></thead>
            <tbody>{groups.flat().map((p) => (
              <tr class={p === chosen ? 'selected-plan' : undefined}>
                <td><a href={link(p)}><b>{nameOf(p)}</b></a><div class="row-meta"><StockBadge plan={p} /><Checked plan={p} /></div></td>
                <td>{cpuRam(p) ?? '未注明'}</td><td>{disk(p) ?? '未注明'}</td><td>{traffic(p.traffic_gb) ?? '未注明'}</td><td>{port(p.port_mbps) ?? '未注明'}</td>
                <td><Price plan={p} rates={rates} /></td>
                <td>{live && <div class="row"><Pick plan={p} /><Fav deal={deal} plan={p} /><Follow deal={deal} plan={p} /><BuyButton deal={deal} plan={p} small /></div>}</td>
              </tr>))}
            </tbody>
          </table></div>
        </section>
      )}
      {(others.cheaper.length > 0 || others.better.length > 0) && <div class="cols">
        <Rows title="配置不低，价格更便宜" note="同地区、同类线路，已注明的配置都不低于这一档。" items={others.cheaper} />
        <Rows title="差不多的价钱，配置更高" note="年价最多高 5%，内存或核心至少多一半。" items={others.better} />
      </div>}
      {others.near.length > 0 && <section><h2>相近套餐</h2><DealCards items={others.near} rates={rates} mode="cards" /></section>}
    </main>
  );
}
