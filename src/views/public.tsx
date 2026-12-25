import { USES } from '../lib/picker';
import { raw } from 'hono/html';
import { machine, machineHeight } from '../../public/machine.js';
import type { Change, Deal } from '../db';
import { CYCLES } from '../lib/dict';
import { ago, beijingTime, money, toCny, type Rates } from '../lib/format';
import { Logo, Machine } from './parts';

export const CHANGE_TYPES = { cut: ['降价', 'ok'], restock: ['补货', 'ok'], new: ['上新', 'ok'], rise: ['涨价', 'bad'] } as const;
export type ChangeType = keyof typeof CHANGE_TYPES;
const typeOf = (c: Change): ChangeType => (c.kind !== 'price' ? c.kind : c.new_cents < c.old_cents ? 'cut' : 'rise');
/** 同一次抓取里，同一款的几档一起变动时合成一行 */
const grouped = (list: Change[]) => [...Map.groupBy(list, (c) => [c.deal_id, typeOf(c), c.at, c.currency, c.cycle].join('|')).values()];
export const ChangeRows = ({ list, deals, limit = Infinity }: { list: Change[]; deals: Deal[]; limit?: number }) => {
  const specs = new Map(deals.flatMap((deal) => deal.plans.map((plan) => [plan.id, { deal, plan }] as const)));
  const groups = grouped(list).slice(0, limit), tall = Math.max(...groups.map((g) => machineHeight(specs.get(g[0]!.plan_id)?.plan.ram_mb ?? 0))) + 6;
  return (
  <ul class="changes">{groups.map((g) => {
        g.sort((a,b)=>a.new_cents-b.new_cents);
        const c = g[0]!, x = specs.get(c.plan_id), t = typeOf(c), unit = CYCLES[c.cycle].label;
        return (
          <li>
            <Logo name={c.provider_name} slug={c.provider_slug} />
            <div><h3><a href={`/deals/${c.slug}?plan=${c.plan_id}`}>{c.provider_name} · {c.title}</a></h3><div class="sub">{g.length>1 ? <details class="history"><summary>查看全部 {g.length} 档</summary>
              {g.map(x=><a class="event-link" href={`/deals/${x.slug}?plan=${x.plan_id}`}>{x.plan||'基础款'} · {money(x.new_cents,x.currency)}/{unit} ›</a>)}
            </details> : <span>{c.plan}</span>}</div></div>
            <i class="art">{x && <Machine deal={x.deal} plan={x.plan} tall={tall} />}</i>
            <span class={`event ${t}`}>{CHANGE_TYPES[t][0]}</span>
            <span class="change-price">{c.kind === 'price' && <s>{money(c.old_cents, c.currency)}</s>}<b>{money(c.new_cents, c.currency)}</b>/{unit}{g.length>1 && '起'}</span>
            <time class="muted" datetime={new Date(c.at * 1000).toISOString()} title={`北京时间 ${beijingTime(c.at)}`}>{ago(c.at)}</time>
          </li>
        );
      })}</ul>
  );
};
export function Changes({ list, deals, type }: { deals: Deal[]; list: Change[]; type: ChangeType | '' }) {
  const groups = grouped(list);
  const total = (t: ChangeType) => groups.filter((g) => typeOf(g[0]!) === t).length;
  const rows = groups.filter((g) => !type || typeOf(g[0]!) === type);
  return (
    <main id="main" class="page">
      <div><h1>降价和补货</h1><p class="lead">近 30 天哪些 VPS 降价了、重新有货了、新上架了。在等某一款？打开它点“关注”，以后在<a href="/nest">我的 VPS</a>里看它到没到价，也可以<a href="/changes.rss">用 RSS 订阅</a>。</p></div>
      <nav class="row chips" aria-label="变动类型">
        <a class="chip" href="/changes" aria-current={type ? undefined : 'true'}>全部 <i>{groups.length}</i></a>
        {(Object.keys(CHANGE_TYPES) as ChangeType[]).map((t) => total(t) > 0 || t === type ? <a class="chip" rel="nofollow" href={`/changes?type=${t}`} aria-current={t === type ? 'true' : undefined}>{CHANGE_TYPES[t][0]} <i>{total(t)}</i></a> : null)}
      </nav>
      {rows.length ? <section class="panel list-wrap"><h2 class="sr-only">变动列表</h2><ChangeRows list={rows.flat()} deals={deals} /></section>
        : <div class="empty"><p>{type ? `近 30 天没有${CHANGE_TYPES[type][0]}记录。` : '近 30 天没有发现价格或库存变动。'}</p><a class="btn" href="/">看全部套餐</a></div>}
    </main>
  );
}

/** 站内去处：图、问题、入口、一句说明 */
const DOORS: [string, string, string, string, Parameters<typeof machine>[0]][] = [
  ['不知道选哪台', '/catch', '按用途选', '选用途、宽带和预算，给出三台和理由', { ram: 1024, cpu: 1, disk: 20, port: 500, regions: ['japan'] }],
  ['看到一段促销，想知道值不值', '/tools', '查值不值', '整段贴进去，多档一起比。原文只在你的浏览器里识别，不会上传', { ram: 2048, cpu: 2, disk: 40, port: 1000, regions: ['us'] }],
  ['不急着买，想等便宜', '/changes', '降价补货', '最近谁降价、谁补货，也可以关注一款慢慢等', { ram: 4096, cpu: 2, disk: 80, port: 500, regions: ['germany'] }],
  ['知道大概配置，想看价钱', '/build', '按配置选', '拖动滑块，看每加一点要多花多少', { ram: 8192, cpu: 4, off: true }],
  ['几个地区各要一台', '/flock', '多地各买一台', '商家互不重复，算出总价最低的组合', { ram: 512, cpu: 1, disk: 10, port: 100, regions: ['hongkong'] }],
  ['想转让或接手一台', '/remaining', '二手转让', '按剩下的天数折算，看转让价有没有溢价', { ram: 1024, cpu: 1, disk: 30, regions: [] }],
];
const ART = ['japan', 'us', 'germany', 'hongkong'];
const Art = ({ spec, tall }: { spec: Parameters<typeof machine>[0]; tall: number }) => raw(machine(spec, { tall: machineHeight(tall) + 6 }));

export const Guide = ({ rates, origin, routes }: { rates: Rates; origin: string; routes: Set<string> }) => (
  <main id="main" class="page guide">
    <div><h1>第一次买 VPS，照这四步走</h1><p class="lead">VPS 就是租一台一直开着的远程电脑。先想好拿来做什么，再看从你家连过去快不快，核对清楚再付钱。</p></div>
    <section class="panel step">
      <div><h2>想好拿来做什么</h2><p class="muted">点一个，直接看够用的三台。配置不用自己算。</p></div>
      <ul class="needs">{Object.entries(USES).map(([key, u], i) => <li><a href={`/catch?use=${key}`}><Art spec={{ ram: Number(u.need.ram) * 1024, cpu: Number(u.need.cpu), disk: Number(u.need.disk), port: 500, regions: [ART[i % ART.length]!] }} tall={4096} /><h3>{u.label}</h3><p>{u.tip}</p></a></li>)}
        <li><a href="/learn"><Art spec={{ ram: 1024, off: true }} tall={4096} /><h3>看不懂这些参数</h3><p>内存、流量、线路是什么意思，看这里</p></a></li></ul>
    </section>
    <section class="panel step">
      <div><h2>看你家用什么宽带</h2><p class="muted">从国内访问海外 VPS，速度主要取决于线路，不只是距离。先找和你宽带对应的线路。</p></div>
      <ul class="lines">{([['电信', 'CN2 GIA', 'AS4809', '163（AS4134），晚上容易堵', '/vps/cn2gia'], ['联通', 'AS9929', '', 'AS4837，价格低，多数时候够用', '/vps/as9929'], ['移动', 'CMIN2', 'AS58807', 'CMI（AS58453）', '/vps/cmin2']] as const).map(([net, best, as, plain, url]) =>
        <li><b>{net}</b><p>优先看</p><h3>{best}{as && <small class="muted">{as}</small>}</h3><p>普通线路：{plain}</p>{routes.has(url) && <a href={url}>看有哪些 →</a>}</li>)}</ul>
      <p>只写“CN2”不等于 CN2 GIA。只写“国际 BGP”的，通常没有为国内访问做优化，适合放面向海外的服务。</p>
    </section>
    <section class="panel step">
      <h2>付钱前核对五件事</h2>
      <ol class="checks">
        <li><b>续费价</b>是不是和首年一样。结账页没写，就发工单问。</li>
        <li><b>能不能退款</b>，促销款经常不支持。</li>
        <li><b>超出流量后</b>是限速、停机还是加收费用。</li>
        <li><b>欧元价格</b>是否含税。</li>
        <li><b>商家成立多久</b>。小商家先买短周期，重要数据在别处留一份备份。</li>
      </ol>
    </section>
    <section class="panel step">
      <h2>买完当天做三件事</h2>
      <ol class="checks">
        <li><b>晚上 8–11 点测速</b>。这时候最堵，太慢就趁还能退款时换。</li>
        <li><b>记下续费日</b>。记到<a href="/nest">我的 VPS</a>，到期前一周页头会提醒，顺便看看有没有更便宜的。</li>
        <li><b>做一份备份</b>。放到另一家或自己电脑上，别只留在这台机器里。</li>
      </ol>
    </section>
    <section aria-labelledby="doors"><h2 id="doors">其他情况，去这里</h2>
      <ul class="doors">{DOORS.map(([ask, url, name, text, spec]) => <li class="panel"><Art spec={spec} tall={8192} /><div><p class="muted">{ask}</p><h3><a class="primary-link" href={url}>{name}</a></h3><p>{text}</p></div></li>)}</ul>
    </section>
    <div class="cols"><section class="panel">
    <h2>本站数据怎么来的</h2>
    <p>多数套餐由程序从商家官网读取价格、配置和库存，论坛上的优惠由人工审核后发布。显示余量时，数字来自上次核验。仅有下单入口时标为“可下单”，不保证结账时仍有库存。超过 7 天没核验的标“可能已过期”，从没核验过的标“待核验”。标“未注明”表示来源里没有写，我们不会猜。<a href="/sources">看全部来源和核验时间</a></p>
    <p>人民币价格按最近获取的汇率折算，约为 1 美元 = ¥{toCny(100, 'USD', rates).toFixed(2)}，不含支付手续费。年均和月均价用于比较，按标注的原币周期付款。</p>
    </section><section class="panel">
    <h2 id="ai">在 AI 助手里直接问</h2>
    <p>支持 MCP 的 AI 助手可以接上本站数据，然后直接问“香港 1G 内存，一年 300 元以内有什么”或“这台 $39.99 一年值吗”。在助手里添加一个远程 MCP 服务，地址填：</p>
    <p><button class="code" type="button" data-copy={`${origin}/mcp`} title="点击复制">{origin}/mcp</button></p>
    <p>不用登录，只能查询公开报价，看不到你记录的机器、收藏和关注。</p>
    </section></div>
  </main>
);

export const Message = ({ title, text }: { title: string; text: string }) => (
  <main id="main" class="page"><div class="empty lost">{raw(machine({ ram: 2048, off: true }, { tall: machineHeight(2048) + 6 }))}<h1>{title}</h1><p>{text}</p><a class="btn" href="/">看全部套餐</a></div></main>
);
