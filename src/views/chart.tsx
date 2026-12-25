import { raw } from 'hono/html';
import { AREAS, areaOf, machineBody, machineHeight } from '../../public/machine.js';
import type { Deal, FloorDay } from '../db';
import { TREND_DAYS } from '../lib/history';
import { REGIONS, isKey, type Region } from '../lib/dict';
import { applyFilters, parseFilters } from '../lib/filter';
import { type Rates } from '../lib/format';
import { LINES, METRICS, bandLabel, floors, locate, offers, standing, type Floor, type Level, type Line, type Metric, type Offer } from '../lib/market';
import { Pick, cpuRam, paid, spec, yuan } from './parts';

const W = 1080, H = 440, LEFT = 62, TOP = 16, BOTTOM = 398, DOT = 9;
/** 比这更贵的不画，免得把捡漏的价位挤成一团。表格里照样列出 */
const CEILING = 5000;
const link = (x: Offer) => `/deals/${x.deal.slug}?plan=${x.plan.id}`;

/** 同一列里价格接近的点左右错开，挤不下时才重叠 */
function swarm(ys: number[], half: number): number[] {
  const placed: { x: number; y: number }[] = [];
  return ys.map((y) => {
    let x = 0;
    for (let i = 0; i <= (half / DOT) * 2; i++) {
      const at = Math.ceil(i / 2) * DOT * (i % 2 ? 1 : -1);
      if (Math.abs(at) > half) break;
      if (placed.every((p) => (p.x - at) ** 2 + (p.y - y) ** 2 >= DOT * DOT)) { x = at; break; }
      if (i + 1 > (half / DOT) * 2 - 1) x = ((placed.length * 37) % (2 * half)) - half;
    }
    placed.push({ x, y });
    return x;
  });
}

function Plot({ list, line, mark, by }: { list: Offer[]; line: Floor[]; mark: number; by: Metric }) {
  const bands = line.map((f) => f.band), col = (W - LEFT - 12) / bands.length;
  const years = list.map((x) => x.year), lo = Math.log(Math.min(...years) * 0.68), hi = Math.log(Math.max(...years) * 1.15);
  const y = (v: number) => BOTTOM - ((BOTTOM - TOP) * (Math.log(v) - lo)) / (hi - lo);
  const ticks = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000].filter((t) => Math.log(t) >= lo && Math.log(t) <= hi);
  const best = new Set(line.map((f) => f.best.plan.id));
  const points = bands.flatMap((band, i) => {
    // 底价先占中间的位置，免得被挤到旁边
    const mine = list.filter((x) => x.band === band).sort((a, b) => a.year - b.year), xs = swarm(mine.map((x) => y(x.year)), col / 2 - 8);
    return mine.map((x, k) => ({ x, cx: LEFT + col * (i + 0.5) + xs[k]!, cy: y(x.year) }));
  }).sort((a, b) => Number(a.x.plan.id === mark) - Number(b.x.plan.id === mark) || Number(best.has(a.x.plan.id)) - Number(best.has(b.x.plan.id)));
  const step = line.map((f, i) => `${i ? 'V' : `M${LEFT} `}${y(f.best.year).toFixed(1)}H${(LEFT + col * (i + 1)).toFixed(1)}`).join('');
  // 按内存看时，横轴每一档站一台那么高的机器
  const size = 0.52, stand = by === 'ram' ? machineHeight(65536) * size - 26 : 0, tall = H + stand;
  return (
    <div class="plot" data-plot>
      <svg viewBox={`0 0 ${W} ${tall}`} role="group" aria-label={`${list.length} 个有货报价，按${METRICS[by].label}分列，越低越便宜。每一档的最低价见下表`}>
        {ticks.map((t) => <g><path class="grid" d={`M${LEFT} ${y(t).toFixed(1)}H${W - 12}`} /><text class="tick" x={LEFT - 10} y={(y(t) + 4).toFixed(1)} text-anchor="end">{yuan(t)}</text></g>)}
        {by === 'ram' && bands.map((b, i) => <g aria-hidden="true" transform={`translate(${(LEFT + col * (i + 0.5)).toFixed(1)} ${BOTTOM + stand + 6}) scale(${size})`}>{raw(machineBody({ ram: b || 256 } as Parameters<typeof machineBody>[0]))}</g>)}
        {bands.map((b, i) => <text class="tick" x={(LEFT + col * (i + 0.5)).toFixed(1)} y={BOTTOM + stand + 28} text-anchor="middle">{bandLabel(b, by)}{b === METRICS[by].bands.at(-1) && b < Infinity ? ' 以上' : ''}</text>)}
        <path class="floor" d={step} />
        {points.map(({ x, cx, cy }) => {
          const on = best.has(x.plan.id), me = x.plan.id === mark;
          return <a href={link(x)} class={me ? 'me' : on ? 'on' : areaOf(x.deal.regions)} tabindex={on || me ? 0 : -1} aria-label={`${x.deal.provider_name} ${spec(x.plan)}，约 ${yuan(x.year)} 每年`} data-t={`${x.deal.provider_name} · ${x.deal.title}`} data-s={spec(x.plan)} data-p={`${yuan(x.year)}/年`} data-pay={`实付 ${paid(x.plan)}`} data-m={[x.plan.cpu, x.plan.ram_mb, x.plan.disk_gb, x.plan.port_mbps, ...x.deal.regions].join()}>
            <circle cx={cx.toFixed(1)} cy={cy.toFixed(1)} r={me ? 9 : on ? 7 : 4} /></a>;
        })}
        {line.map((f, i) => f.best.band === f.band && <text class="cost" x={(LEFT + col * (i + 0.5)).toFixed(1)} y={(y(f.best.year) + 25).toFixed(1)} text-anchor="middle">{yuan(f.best.year)}</text>)}
      </svg>
      <div class="tip" hidden><b></b><span></span><p></p><small></small><i class="tip-art" /></div>
    </div>
  );
}

/** 每档内存一张小图，最近一天没有报价的不画。纵轴各自缩放，只看涨跌；金额写在旁边 */
function Trends({ past }: { past: FloorDay[] }) {
  if (!past.length) return null;
  const days = [...new Set(past.map((x) => x.day))].sort(), at = new Map(days.map((d) => [d, Date.parse(d)]));
  const first = at.get(days[0]!)!, span = at.get(days.at(-1)!)! - first;
  return (
    <section class="panel">
      <div><h2>底价走势</h2><p class="muted">{days.length < TREND_DAYS ? `从 ${days[0]} 开始每天记录，目前有 ${days.length} 天，满 ${TREND_DAYS} 天后显示走势。` : `${days[0]} 至 ${days.at(-1)}，每天记一次，线路不限。按当天汇率折成人民币，小幅波动可能来自汇率。`}</p></div>
      {days.length >= TREND_DAYS && <ul class="sparks">{[...Map.groupBy(past, (x) => x.ram)].filter(([, list]) => list.at(-1)!.day === days.at(-1)).map(([ram, list]) => {
        const v = list.map((x) => x.cny), lo = Math.min(...v), hi = Math.max(...v), last = v.at(-1)!, diff = Math.round((last / v[0]! - 1) * 100);
        // 底价在两次记录之间不变，画成阶梯
        const x = (d: string) => (4 + (212 * (at.get(d)! - first)) / span).toFixed(1), y = (n: number) => (hi === lo ? 24 : 42 - (36 * (n - lo)) / (hi - lo)).toFixed(1);
        return <li><h3>{bandLabel(ram)}{ram > 0 && ' 起'}</h3><b>{yuan(last)}</b><span class="muted">{diff === 0 ? '持平' : `${diff < 0 ? '降' : '涨'} ${Math.abs(diff)}%`}</span>
          <svg viewBox="0 0 220 48" role="img" aria-label={`${bandLabel(ram)}内存，最低 ${yuan(lo)}，最高 ${yuan(hi)}，现在 ${yuan(last)}`}><path d={list.map((p, i) => (i ? `H${x(p.day)}V${y(p.cny)}` : `M${x(p.day)} ${y(p.cny)}`)).join('')} /><circle cx={x(list.at(-1)!.day)} cy={y(last)} r="4" /></svg>
          <small class="muted">最低 {yuan(lo)}，最高 {yuan(hi)}</small></li>;
      })}</ul>}
    </section>
  );
}

export function MarketMap({ deals, rates, q, past }: { deals: Deal[]; rates: Rates; past: FloorDay[]; q: Record<string, string | undefined> }) {
  const region = isKey(REGIONS, q.region) ? q.region : '', line = isKey(LINES, q.line) ? q.line : '', by = isKey(METRICS, q.by) ? q.by : 'ram', mark = Number(q.plan) || 0, name = METRICS[by].label;
  const list = offers(deals, rates, region, line, by), low = floors(list, by);
  // 整个地区都很贵，或者正在看的那档更贵时，跟着放宽
  const near = low.filter((f) => f.best.year <= CEILING), pinned = locate(list, mark);
  const top = near.length ? Math.max(CEILING, pinned?.year ?? 0) : Infinity, drawn = low.filter((f) => f.best.year <= top);
  const shown = list.filter((x) => x.year <= top);
  const to = (r: string, l: string, m: string = by) => { const p = new URLSearchParams(Object.entries({ region: r, line: l, by: m === 'ram' ? '' : m }).filter(([, v]) => v)); return p.size ? `/map?${p}` : '/map'; };
  const none = parseFilters({ stock: '1' });
  const areas = (Object.keys(REGIONS) as Region[]).filter((r) => r !== 'other').map((r) => ({ r, n: applyFilters(deals, { ...none, region: r }, rates).length })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  return (
    <main class="page market-map" id="main">
      <div><h1>价格分布</h1><p class="lead">一个点是一档在售配置，越低越便宜。黄线是最低价：想要至少这么多{name}，最低要花多少钱。</p></div>
      <div class="map-filters">
        <nav class="seg" aria-label="按哪一项看">{(Object.keys(METRICS) as Metric[]).map((m) => <a rel="nofollow" href={to(region, line, m)} aria-current={m === by ? 'true' : undefined}>按{METRICS[m].label}</a>)}</nav>
        <nav class="chips" aria-label="地区"><a class="chip" href={to('', line)} aria-current={region ? undefined : 'true'}>全部地区</a>
          {areas.map(({ r }) => <a class="chip" rel="nofollow" href={to(r, line)} aria-current={r === region ? 'true' : undefined}>{REGIONS[r]}</a>)}</nav>
        <nav class="chips" aria-label="线路"><a class="chip" rel="nofollow" href={to(region, '')} aria-current={line ? undefined : 'true'}>线路不限</a>
          {(Object.keys(LINES) as Line[]).map((l) => <a class="chip" rel="nofollow" href={to(region, l)} aria-current={l === line ? 'true' : undefined}>{LINES[l]}</a>)}</nav>
      </div>
      {pinned && <p class="notice plain">你在看的是 <b>{pinned.deal.provider_name} · {pinned.deal.title}</b>，折合 {yuan(pinned.year)}/年，图上用带黑圈的大点标出。</p>}
      {list.length ? <>
        <section class="panel">
          <ul class="legend"><li><i class="on" />该{name}起的最低价</li>{(Object.keys(AREAS) as (keyof typeof AREAS)[]).map((k) => [k, shown.filter((x) => areaOf(x.deal.regions) === k).length] as const).filter(([, n]) => n > 0).map(([k, n]) => <li><i class={k} />{AREAS[k]} <span class="muted">{n}</span></li>)}<li class="muted">画出 {shown.length} 档{list.length > shown.length && `，另有 ${list.length - shown.length} 档年价超过 ${yuan(top)} 没画`}。纵轴按倍数拉开</li></ul>
          <Plot list={shown} line={drawn} mark={pinned?.plan.id ?? 0} by={by} />
        </section>
        <section class="panel">
          <h2>每一档最便宜的是谁</h2>
          <div class="table-wrap"><table class="floors">
            <thead><tr><th>至少要</th><th>最低年价</th><th>比上一档</th><th>套餐</th><th>配置</th><th>第二便宜的商家</th><th><span class="sr-only">对比</span></th></tr></thead>
            <tbody>{low.map((f, i) => <tr>
              <td>{f.band ? `${bandLabel(f.band, by)} ${name}` : `${name}随意`}</td>
              <td><b>{yuan(f.best.year)}</b><small>{paid(f.best.plan)}</small></td>
              <td>{!i ? <span class="muted">起步价</span> : f.best.plan.id === low[i - 1]!.best.plan.id ? <>不加钱<small>同一台</small></> : `+${yuan(f.best.year - low[i - 1]!.best.year)}`}</td>
              <td><a href={link(f.best)}><b>{f.best.deal.provider_name}</b></a><small>{f.best.deal.title}</small></td>
              <td>{spec(f.best.plan)}</td>
              <td>{f.next ? <><a href={link(f.next)}>{f.next.deal.provider_name}</a> {yuan(f.next.year)}<small>{f.next.year - f.best.year < 1 ? '价格相同' : `贵 ${Math.round((f.next.year / f.best.year - 1) * 100)}%`}</small></> : <span class="muted">没有第二家</span>}</td>
              <td><Pick plan={f.best.plan} /></td>
            </tr>)}</tbody>
          </table></div>
          <p class="muted">只算近 7 天核验有货、写明{name}的配置，不含共享 IP 和仅 IPv6。年价按当前汇率折合，不代表续费价。优化线路本来就贵，比价时先选好线路。</p>
        </section>
        {by === 'ram' && !line && <Trends past={past} />}
      </> : <div class="empty"><p>这个地区和线路没有近期核验有货的报价。</p><a class="btn" href="/map">看全部行情</a></div>}
    </main>
  );
}

/** 价格尺：每条短线是一款同类，圆点是这台。按倍数排开，左边便宜 */
export function Ruler({ years, year }: { years: number[]; year: number }) {
  const all = [...years, year], lo = Math.log(Math.min(...all)), hi = Math.log(Math.max(...all));
  const x = (v: number) => (hi === lo ? 150 : 10 + (280 * (Math.log(v) - lo)) / (hi - lo)).toFixed(1);
  return <svg class="ruler" viewBox="0 0 300 26" aria-hidden="true"><path class="grid" d="M4 13H296" />{years.map((v) => <path class="rival" d={`M${x(v)} 7v12`} />)}<circle cx={x(year)} cy="13" r="7" /></svg>;
}
/** 详情页上的一小条：这一档在同类里偏贵还是偏便宜 */
export function Standing({ at, plan }: { at: NonNullable<ReturnType<typeof standing>>; plan: number }) {
  return (
    <div class="standing">
      <p>{at.cheaper === 0 ? '同类里最便宜' : `同类 ${at.years.length} 款里，${at.cheaper} 款更便宜`}<a href={`/map?region=${at.region}&line=${at.line}&plan=${plan}`}>看价格分布</a></p>
      <Ruler years={at.years} year={at.year} />
      <small class="muted">同类指{at.area}、{LINES[at.line]}、内存不低于它的有货套餐，左边便宜，右边贵</small>
    </div>
  );
}

/** 商家页：各地区各线路的价格在同行里排在哪。位置相近的合成一个点，写上档数 */
export function Levels({ list }: { list: Level[] }) {
  if (!list.length) return null;
  const all = list.flatMap((g) => g.items), low = all.filter((x) => x.cheaper / x.of < 0.5).length;
  return (
    <section class="panel">
      <div><h2>价格在同行里算贵吗</h2><p class="muted">{all.length} 档有货配置里，{low} 档比一半以上的别家便宜。只和同地区、同类线路、内存不低于它的有货套餐比，没有比较网络质量和售后。圆点里的数字是档数。</p></div>
      <ul class="levels">{list.map((g) => (
        <li><div><b>{REGIONS[g.region]} · {LINES[g.line]}</b><span class="muted">{g.items.length} 档，{g.middle <= 0.25 ? '多数偏便宜' : g.middle <= 0.6 ? '多数居中' : '多数偏贵'}</span></div>
          <svg viewBox="0 0 400 28" role="img" aria-label={`${REGIONS[g.region]}${LINES[g.line]}的 ${g.items.length} 档配置，中间位置有 ${Math.round(g.middle * 100)}% 的别家更便宜`}><path class="grid" d="M10 14H390M10 9v10M200 9v10M390 9v10" />
            {[...Map.groupBy(g.items, (x) => Math.round((380 * x.cheaper) / x.of / 20))].map(([slot, same]) => { const x = 10 + slot * 20; return (
              <g><title>{same.slice(0, 6).map((i) => `${i.deal.title} ${[cpuRam(i.plan), paid(i.plan)].filter(Boolean).join(' ')}：${i.of} 款里 ${i.cheaper} 款更便宜`).join('\n')}{same.length > 6 && `\n等 ${same.length} 档`}</title><circle cx={x} cy="14" r={same.length > 1 ? 10 : 6} />{same.length > 1 && <text x={x} y="18" text-anchor="middle">{same.length}</text>}</g>); })}</svg></li>))}
      </ul>
      <p class="axis muted" aria-hidden="true"><span>← 便宜</span><span>贵 →</span></p>
    </section>
  );
}
