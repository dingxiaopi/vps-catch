import type { Deal } from '../db';
import { REGIONS, isKey, type Region } from '../lib/dict';
import { MOST, flock } from '../lib/flock';
import { ram, traffic, type Rates } from '../lib/format';
import { LINES, offers, type Line } from '../lib/market';
import { machineHeight } from '../../public/machine.js';
import { Logo, Machine, Ways, cpuRam, disk, paid, yuan } from './parts';

export function Flock({ deals, rates, areas, lineKey }: { deals: Deal[]; rates: Rates; areas: string[]; lineKey?: string }) {
  const line: Line | '' = isKey(LINES, lineKey) ? lineKey : '';
  const counts = (Object.keys(REGIONS) as Region[]).filter((r) => r !== 'other').map((r) => [r, new Set(offers(deals, rates, r, line).map((x) => x.deal.id)).size] as const).filter(([r, n]) => n > 0 || areas.includes(r)).sort((a, b) => b[1] - a[1]);
  const all = [...new Set(areas.filter((r): r is Region => isKey(REGIONS, r) && r !== 'other'))], asked = all.slice(0, MOST);
  // 没选过时，先给最常见的三地组合
  const chosen = asked.length ? asked : (['hongkong', 'japan', 'us_west'] as Region[]).filter((r) => counts.some(([k, n]) => k === r && n > 0));
  const rungs = chosen.length > 1 ? flock(deals, chosen, line, rates) : [];
  return (
    <main class="page catch" id="main">
      <div class="title-row"><div><h1>拼一窝</h1><p class="lead">几个地区各来一台，分散在不同商家，一家出事不会全灭。看看一年最少要花多少。</p></div><Ways here="/flock" /></div>
      <form class="panel catch-form flock-form" action="/flock">
        <fieldset class="pills"><legend>要哪些地区（2 到 {MOST} 个）</legend>
          {counts.map(([r, n]) => <label><input type="checkbox" name="r" value={r} checked={chosen.includes(r)} /><span>{REGIONS[r]} <i>{n}</i></span></label>)}
        </fieldset>
        <fieldset class="pills"><legend>线路</legend>
          {([['', '不限'], ...Object.entries(LINES)] as [string, string][]).map(([k, v]) => <label><input type="radio" name="line" value={k} checked={k === line} /><span>{v}</span></label>)}
        </fieldset>
        <div><button class="btn">拼一窝</button></div>
      </form>
      {all.length > MOST && <p class="notice warn">最多选 {MOST} 个地区，这次只算了{asked.map((r) => REGIONS[r]).join('、')}。</p>}
      {rungs.length > 0 ? <section aria-labelledby="rungs"><h2 id="rungs">{chosen.map((r) => REGIONS[r]).join(' + ')}</h2>
        <ul class="picks">{rungs.map((x, i) => { const last = rungs[i - 1]; return (
          <li class="panel">
            <h3>每台至少 {ram(x.ram)} 内存</h3>
            <p class="cost"><b>{yuan(x.year)}</b>/年 <small class="muted">{last ? `比上一级多 ${yuan(x.year - last.year)}` : `平均每台每月 ${yuan(x.year / x.picks.length / 12)}`}</small></p>
            <div class="lineup">{x.picks.map((o) => <Machine deal={o.deal} plan={o.plan} tall={Math.max(...x.picks.map((p) => machineHeight(p.plan.ram_mb))) + 6} />)}</div>
            <ul class="nestlings">{x.picks.map((o, k) => <li><Logo name={o.deal.provider_name} slug={o.deal.provider_slug} />
              <div><a href={`/deals/${o.deal.slug}?plan=${o.plan.id}`}>{REGIONS[chosen[k]!]} · {o.deal.provider_name}</a><small class="muted">{[cpuRam(o.plan), disk(o.plan), traffic(o.plan.traffic_gb)].filter(Boolean).join(' · ')}</small><small class="muted">实付 {paid(o.plan)}</small></div><b>{yuan(o.year)}</b></li>)}</ul>
            {x.year - x.loose > 1 && <p class="muted">不要求分散的话可以省 {yuan(x.year - x.loose)}。</p>}
            <a class="btn ghost small" rel="nofollow" href={`/compare?ids=${x.picks.map((o) => o.plan.id).join(',')}`}>放在一起对比</a>
          </li>); })}</ul>
      </section> : <div class="empty"><h2>{chosen.length < 2 ? '至少选两个地区' : '拼不出来'}</h2><p>{chosen.length < 2 ? '只要一台的话，去「抓一台」更合适。' : '有的地区没有符合的有货套餐，或者只有同一家在卖。换个地区或放宽线路试试。'}</p><a class="btn ghost" href="/catch">抓一台</a></div>}
      <p class="muted">只从近 7 天核验有货、写明内存的套餐里选，不含共享 IP 和仅 IPv6。年价按当前汇率折合，不代表续费价。返佣不影响结果。</p>
    </main>
  );
}
