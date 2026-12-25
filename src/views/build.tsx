import { raw } from 'hono/html';
import type { Deal } from '../db';
import { DIALS, readWant, resultHtml, show, tagHtml, tradeHtml, trades, unpack } from '../../public/build.js';
import { blueprint } from '../../public/machine.js';
import { REGIONS } from '../lib/dict';
import type { Rates } from '../lib/format';
import { LINES, lineKey, offers } from '../lib/market';
import { Ways, paid } from './parts';

type Want = ReturnType<typeof readWant>;
type Key = keyof typeof DIALS;
/** 在售报价压成两段：套餐信息只写一次，每档只留数字 */
export function pack(deals: Deal[], rates: Rates) {
  const at = new Map<number, number>(), list: unknown[][] = [];
  const plans = offers(deals, rates).map(({ deal: d, plan: p, year }) => {
    if (!at.has(d.id)) { at.set(d.id, list.length); list.push([d.slug, d.provider_name, d.title, d.regions, lineKey(d)]); }
    return [at.get(d.id), p.id, p.cpu, p.ram_mb, p.disk_gb, p.traffic_gb, p.port_mbps, Math.round(year * 100) / 100, paid(p)];
  });
  return { deals: list, plans };
}
const labels = (w: Want): Record<'cpu' | 'ram' | 'disk' | 'net', [string, string]> => ({ cpu: [w.cpu ? show('cpu', w.cpu) : '随意', 'CPU'], ram: [show('ram', w.ram), '内存'], disk: [show('disk', w.disk), '硬盘'], net: [show('traffic', w.traffic), '每月流量'] });

export function Build({ deals, rates, q }: { deals: Deal[]; rates: Rates; q: Record<string, string | undefined> }) {
  const data = pack(deals, rates), rows = unpack(data);
  const here = (Object.keys(REGIONS) as (keyof typeof REGIONS)[]).filter((r) => r !== 'other').map((r) => [r, new Set(rows.filter((x) => x.regions.includes(r) || (r === 'us' && x.regions.some((y: string) => y.startsWith('us_')))).map((x) => x.deal)).size] as const).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const want = readWant((k: string) => q[k], here.map(([r]) => r), Object.keys(LINES));
  const names = { region: REGIONS, line: LINES }, deltas = trades(rows, want);
  const pills = (legend: string, name: 'region' | 'line', options: [string, string][]) => (
    <fieldset class="pills"><legend>{legend}</legend>{[['', '不限'] as [string, string], ...options].map(([v, t]) => <label><input type="radio" name={name} value={v} checked={v === want[name]} /><span>{t}</span></label>)}</fieldset>
  );
  return (
    <main class="page build" id="main">
      <div class="title-row"><div><h1>捏一台</h1><p class="lead">拖动滑块捏出想要的机器，看看眼下最低多少钱，再加一点或退一步差多少。</p></div><Ways here="/build" /></div>
      {rows.length ? <form class="bench" id="bench" action="/build">
        <section class="panel stage" aria-label="你捏的机器">
          <div id="model">{raw(blueprint({ cpu: want.cpu, ram: want.ram, disk: want.disk, port: null, regions: want.region ? [want.region] : [] }, labels(want)))}</div>
          <p id="tag" aria-hidden="true">{raw(tagHtml(rows, want))}</p>
          <div id="answer" aria-live="polite">{raw(resultHtml(rows, want, names))}</div>
        </section>
        <section class="panel dials" aria-label="调配置">
          {(Object.keys(DIALS) as Key[]).map((k) => { const steps: number[] = DIALS[k].steps, i = steps.indexOf(want[k]); return (
            <div class="dial" data-key={k}>
              <label for={`dial-${k}`}>{DIALS[k].label}<span class="muted">{want[k] && '至少'}</span></label><output for={`dial-${k}`}>{show(k, want[k])}</output>
              <input type="range" id={`dial-${k}`} min="0" max={steps.length - 1} step="1" value={i} aria-valuetext={show(k, want[k])} />
              <div class="trades">{raw(tradeHtml(deltas.find((t) => t.key === k)))}</div>
            </div>); })}
          {pills('机房', 'region', here.map(([r]) => [r, REGIONS[r]]))}
          {pills('线路', 'line', Object.entries(LINES))}
          <div class="row"><button type="button" class="btn ghost small" id="copy-build">复制这个配置的链接</button><button type="button" class="btn ghost small" id="reset-build">重新捏</button></div>
          <noscript><div class="fields">{(Object.keys(DIALS) as Key[]).map((k) => <label class="field">{DIALS[k].label}<select name={k}>{DIALS[k].steps.map((v: number) => <option value={k === 'ram' ? v / 1024 : v === Infinity ? 'max' : v} selected={v === want[k]}>{show(k, v)}</option>)}</select></label>)}</div><button class="btn">算一算</button></noscript>
        </section>
        {/* 只是数据，不会执行 */}
        <script type="application/json" id="build-data" dangerouslySetInnerHTML={{ __html: JSON.stringify({ ...data, names }).replace(/</g, '\\u003c') }} />
      </form> : <div class="empty"><p>近 7 天没有核验有货的报价，暂时算不出来。</p><a class="btn" href="/">看全部套餐</a></div>}
      <p class="muted">只算近 7 天核验有货、写明内存的套餐，不含共享 IP 和仅 IPv6。来源没写明硬盘或流量的，对那一项有要求时不算。按当前汇率折合年价，返佣不影响结果。</p>
    </main>
  );
}
