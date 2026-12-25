import { raw } from 'hono/html';
import { machineBody } from '../../public/machine.js';
import type { Deal } from '../db';
import { REGIONS, REGION_CODES, RENEWALS, isKey, type Region } from '../lib/dict';
import { applyFilters, parseFilters } from '../lib/filter';
import { money, type Rates } from '../lib/format';
import { renewalCents } from '../lib/cost';
import { CAPS, NETS, USES, choose, spread, type Found } from '../lib/picker';
import { Logo, Machine, Pick, paid, spec } from './parts';

const renew = ({ deal, plan }: Found) => { const c = renewalCents(deal, plan); return c == null ? RENEWALS[deal.renewal] : c === plan.price_cents ? RENEWALS.same : `续费 ${money(c, plan.currency)}`; };

const Choice = ({ legend, name, value, options }: { legend: string; name: string; value: string; options: [string, string, string?][] }) => (
  <fieldset class="pills"><legend>{legend}</legend>
    {options.map(([v, t, tip]) => <label title={tip}><input type="radio" name={name} value={v} checked={v === value} data-go /><span>{t}</span></label>)}
  </fieldset>
);

/** 机器本体。爪子和扭蛋的位置由 play.js 控制，没有脚本时是一张静态图。第一批的位置和 play.js 的 fill 一致，接手时不跳 */
const Booth = ({ first }: { first: { m: any; code: string }[] }) => (
  <svg id="machine-stage" viewBox="0 0 720 400" role="application" tabindex={0} aria-label="抓娃娃机。左右方向键移动爪子，空格键下爪">
    <rect class="glass" id="glass" x="8" y="8" width="704" height="384" rx="22" />
    <path class="rail" id="rail" d="M30 40H690" />
    <path class="ground" id="ground" d="M8 356H712V370a22 22 0 0 1-22 22H30a22 22 0 0 1-22-22z" />
    <g id="balls">{first.map(({ m, code }, i) => {
      const gap = Math.min(104, 560 / first.length), x = +(360 + gap * (i - (first.length - 1) / 2)).toFixed(1);
      return <><text x={x} y="380">{code}</text><g class="prize" transform={`translate(${x} 358) scale(.78)`}>{raw(machineBody(m))}</g></>;
    })}</g>
    <g id="claw"><rect id="rope" class="ink" x="-1.5" y="40" width="3" height="50" /><rect class="ink" x="-22" y="33" width="44" height="14" rx="5" />
      <g id="grab"><rect class="head" x="-17" y="86" width="34" height="18" rx="4" /><path id="arm-l" class="arm" d="M-10 104l-22 22 10 22" /><path id="arm-r" class="arm" d="M10 104l22 22-10 22" /></g></g>
  </svg>
);

export function Catch({ deals, rates, q }: { deals: Deal[]; rates: Rates; q: Record<string, string | undefined> }) {
  const use = q.use && Object.hasOwn(USES, q.use) ? q.use : 'site', net = q.net && Object.hasOwn(NETS, q.net) ? q.net : '';
  const region = isKey(REGIONS, q.region) ? q.region : '', cap = CAPS.includes(Number(q.cap)) ? Number(q.cap) : 200;
  const { pool, picks, relaxed, raised } = choose(deals, { use, net, region, cap }, rates);
  const none = parseFilters({ stock: '1' });
  const areas = (Object.keys(REGIONS) as Region[]).filter((r) => r !== 'other').map((r) => [r, applyFilters(deals, { ...none, region: r }, rates).length] as const).filter(([r, n]) => n > 0 || r === region).sort((a, b) => b[1] - a[1]);
  // 头 7 台先摆出来，尽量各种大小都有；其余的给“换一批”
  const opening = spread(pool, 7), prizes = [...opening, ...spread(pool, 40).filter((x) => !opening.includes(x))].map((x) => ({
    id: x.plan.id, m: { cpu: x.plan.cpu, ram: x.plan.ram_mb, disk: x.plan.disk_gb, port: x.plan.port_mbps, regions: x.deal.regions }, url: `/deals/${x.deal.slug}?plan=${x.plan.id}`, code: x.deal.regions[0] && x.deal.regions[0] !== 'other' ? REGION_CODES[x.deal.regions[0]] : '?',
    name: x.deal.provider_name, title: x.deal.title, spec: spec(x.plan), year: `¥${Math.round(x.year)}`, pay: `实付 ${paid(x.plan)}，${renew(x)}`,
  }));
  return (
    <main class="page catch" id="main">
      <div><h1>帮我选一台</h1><p class="lead">说说拿来做什么、一年想花多少，马上给你三台，并说明为什么是它们。</p></div>
      <div class={picks.length ? 'arcade' : 'arcade none'}><form class="panel catch-form" action="/catch">
        <Choice legend="拿来做什么" name="use" value={use} options={Object.entries(USES).map(([k, v]) => [k, v.label, v.tip])} />
        <Choice legend="一年最多花多少" name="cap" value={String(cap)} options={CAPS.map((n) => [String(n), `¥${n}`])} />
        <Choice legend="你家的宽带（决定从国内连快不快）" name="net" value={net} options={[['', '不清楚、不在意'], ...Object.entries(NETS).map(([k, v]): [string, string] => [k, v.label])]} />
        <label class="field">机房在哪<select name="region" data-go><option value="">哪里都行，挑最划算的</option>{areas.map(([r, n]) => <option value={r} selected={r === region}>{REGIONS[r]}（{n} 款）</option>)}</select></label>
        <noscript><button class="btn">找一找</button></noscript>
        {picks.length > 0 && <a class="btn see" href="#picks">{pool.length} 款符合，看挑好的{['', '一', '两', '三'][picks.length]}台 ↓</a>}
      </form>
      {raised && picks.length > 0 && <p class="notice warn">一年 ¥{cap} 买不到够用的，下面是{Number.isFinite(raised) ? ` ¥${raised} 以内` : '不限预算'}的。</p>}
      {relaxed && <p class="notice warn">预算内没有标注适合{NETS[net]!.label}线路的机器，下面是不挑线路的结果，访问速度要自己测。</p>}
      {picks.length ? <>
        <section class="trio" aria-labelledby="picks"><h2 id="picks">先看这{['', '一', '两', '三'][picks.length]}台 <small class="muted">{USES[use]!.tip}，符合的有 {pool.length} 款</small></h2>
          <ul class="picks">{picks.map((x) => <li class="panel">
            <span class="event best">{x.label}</span>
            <Machine deal={x.deal} plan={x.plan} cls="rig" /><div class="who"><Logo name={x.deal.provider_name} slug={x.deal.provider_slug} /><div><h3><a class="primary-link" href={`/deals/${x.deal.slug}?plan=${x.plan.id}`}>{x.deal.provider_name}</a></h3><p>{x.deal.title}</p></div></div>
            <p>{spec(x.plan)}</p>
            <p class="cost"><b>¥{Math.round(x.year)}</b>/年 <small class="muted">实付 {paid(x.plan)}，{renew(x)}</small></p>
            <p class="why">{x.why}</p><Pick plan={x.plan} />
          </li>)}</ul>
        </section>
        <section class="panel booth" id="booth" data-prizes={JSON.stringify(prizes)}>
          <div class="row"><h2>还拿不定主意？抓一台试试</h2><span class="muted">娃娃机里都是符合上面条件的真机器，抓到哪台就去看看哪台</span></div>
          <Booth first={prizes.slice(0, 7)} />
          <div class="row controls"><button class="btn ghost" type="button" data-move="-1" aria-label="爪子左移">←</button><button class="btn drop" type="button" id="drop">下爪</button><button class="btn ghost" type="button" data-move="1" aria-label="爪子右移">→</button><button class="btn ghost small" type="button" id="refill">换一批</button></div>
          <div id="prize" aria-live="polite"><p class="muted">移动爪子，对准机器正中再下爪。底下写着机房所在地，? 表示商家没写明</p></div>
        </section>
        <section class="panel trophies" id="trophies" aria-labelledby="won" hidden><h2 id="won">战利品 <small class="muted" /></h2><ul /></section>
      </> : <div class="empty"><h2>现在没有合适的</h2><p>{USES[use]!.label}：需要{USES[use]!.tip}，眼下没有有货的。换个机房试试。</p>
        {cap < 1000 && <a class="btn" href={`/catch?${new URLSearchParams({ use, cap: String(CAPS[CAPS.indexOf(cap) + 1]), net, region })}`}>加到 ¥{CAPS[CAPS.indexOf(cap) + 1]}</a>}</div>}</div>
      <p class="muted">只从近 7 天核验有货的套餐里选，不含共享 IP 和仅 IPv6。返佣不影响结果。线路以商家标注为准。</p>
    </main>
  );
}
