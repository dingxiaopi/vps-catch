import { raw } from 'hono/html';
import { find, show, unpack } from '../../public/build.js';
import { blueprint, machine, machineHeight } from '../../public/machine.js';
import type { Deal } from '../db';
import { ago, freshness, now, type Rates } from '../lib/format';
import { JOBS, LADDERS, POOR_FIT, TERMS, fileSeconds, perTb, span } from '../lib/learn';
import { METRICS, floors, offers } from '../lib/market';
import { pack } from './build';
import { Logo, yuan } from './parts';

const PARAM = { ram: (v: number) => `ram=${v / 1024}`, disk: (v: number) => `disk=${v}`, traffic: (v: number) => `traffic=${v === Infinity ? 'max' : v}` };
const wantUrl = (n: { ram: number; cpu: number; disk: number; traffic: number }) => `/build?${PARAM.ram(n.ram)}&cpu=${n.cpu}&${PARAM.disk(n.disk)}&${PARAM.traffic(n.traffic)}`;
const PARTS = [['ram', '内存', '同时能开多少程序'], ['cpu', '核心', '算得快不快'], ['disk', '硬盘', '能放多少东西'], ['traffic', '月流量', '一个月能传多少'], ['port', '带宽', '同一时刻传多快'], ['route', '线路', '从国内连快不快']] as const;

const CORES = [[1, '网站、脚本'], [2, '几个服务同时跑'], [4, '编译、处理图片'], [8, '多人业务、大型游戏服']] as const;

export function Learn({ deals, rates }: { deals: Deal[]; rates: Rates }) {
  const rows = unpack(pack(deals, rates));
  const jobs = JOBS.map((job) => ({ job, best: find(rows, { ...job.need, region: '', line: '' }) }));
  const cores = CORES.map(([n, text]) => [n, text, find(rows, { ram: 256, cpu: n, disk: 0, traffic: 0, region: '', line: '' })[0]] as const);
  return (
    <main id="main" class="page learn">
      <div><h1>VPS 百科</h1><p class="lead">每个参数是什么意思，做什么事要多大配置。旁边的价格是本站现在收录的有货最低价，会跟着报价变。</p></div>
      <section class="panel learn-top" aria-labelledby="parts">
        {raw(blueprint({ cpu: 4, ram: 4096, disk: 80, port: 1000, regions: ['japan'] }, { cpu: ['4 核', 'CPU'], ram: ['4 GB', '内存'], disk: ['80 GB', 'NVMe 硬盘'], net: ['1 Gbps', '2 TB/月'] }, 'plain'))}
        <div><h2 id="parts">一台 VPS 看六样</h2>
          <ul class="parts">{PARTS.map(([id, name, text]) => <li><a href={`#${id}`}><b>{name}</b><span>{text}</span></a></li>)}</ul>
          <p class="muted">买之前按这个顺序想：先定<a href="#jobs">用途</a>，再定内存和硬盘，最后挑线路和价格。</p>
        </div>
      </section>

      <section aria-labelledby="jobs"><div class="head"><h2 id="jobs">什么配置适合干什么</h2><p class="muted">下面是起步配置，不是上限。点进去可以接着调。</p></div>
        <ul class="jobs">{jobs.map(({ job: { name, first, need, note }, best }) => <li class="panel">
          {raw(machine({ ram: need.ram, cpu: need.cpu, disk: need.disk, port: need.traffic >= 5000 ? 1000 : 200, regions: [] }, { tall: machineHeight(4096) + 6 }))}
          <div><h3><a class="primary-link" href={wantUrl(need)}>{name}</a></h3>
            <p class="need">{[show('cpu', need.cpu), show('ram', need.ram), `${show('disk', need.disk)} 硬盘`, need.traffic > 0 && `${show('traffic', need.traffic)} 流量`].filter(Boolean).join(' · ')}</p></div>
          <p>{note}</p>
          <p class="from"><span class="muted">先看{first}</span>{best[0] ? <span><b>{yuan(best[0].year)}</b>/年起</span> : <span class="muted">暂无有货报价</span>}</p>
        </li>)}</ul>
      </section>

      {LADDERS.map(({ key, title, what, tip, tiers }) => {
        const low = new Map(floors(offers(deals, rates, '', '', key), key).map((f) => [f.band, f])), top = Math.max(...tiers.map(([at]) => low.get(at)?.best.year ?? 0));
        return <section class="panel" aria-labelledby={key}>
          <div class="head"><h2 id={key}>{title}</h2><p>{what}</p></div>
          <ul class="ladder">{tiers.map(([at, text]) => { const f = low.get(at); return <li>
            <b>{METRICS[key].show(at)}</b><span>{text}</span>
            {f ? <a href={`/build?${{ ram: 'cpu=0&disk=0&traffic=0', disk: 'ram=0.25&cpu=0&traffic=0', traffic: 'ram=0.25&cpu=0&disk=0' }[key]}&${PARAM[key](at)}`}><svg viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="6" /><rect class="on" width={Math.max(2, (f.best.year / top) * 100).toFixed(1)} height="6" /></svg><span>{yuan(f.best.year)}/年起</span></a> : <span class="muted">暂无有货报价</span>}
          </li>; })}</ul>
          <p class="tip">{tip}</p>
          {key === 'traffic' && <div class="tb"><h3>1 TB 能做什么</h3><dl>
            <div><dt>{(perTb.pages / 10000).toFixed(0)} 万次</dt><dd>打开一个 2 MB 的网页</dd></div>
            <div><dt>{perTb.videoHours} 小时</dt><dd>看 5 Mbps 的 1080p 视频</dd></div>
            <div><dt>{perTb.steadyMbps.toFixed(1)} Mbps</dt><dd>一个月不停地传，平均速度</dd></div>
          </dl></div>}
        </section>;
      })}

      <div class="cols">
        <section class="panel"><h2 id="cpu">核心</h2>
          <p>同时能算几件事。做网站很少用满，内存往往先不够。</p>
          <table class="ports"><thead><tr><th>核心</th><th>够做什么</th><th>有货最低</th></tr></thead>
            <tbody>{cores.map(([n, text, best]) => <tr><td>{n} 核</td><td>{text}</td><td>{best ? <a href={wantUrl({ ram: 256, cpu: n, disk: 0, traffic: 0 })}>{yuan(best.year)}/年</a> : '暂无'}</td></tr>)}</tbody></table>
          <p>核心数不等于性能。同样是 1 核，新的 AMD Ryzen 比十年前的 Xeon 快好几倍。便宜的 VPS 大多是共享核心，一直跑满会被限速或警告。</p>
        </section>
        <section class="panel"><h2 id="port">带宽</h2>
          <p>带宽是最高速度，流量是总量，两个都要看。</p>
          <table class="ports"><thead><tr><th>带宽</th><th>传 1 GB 要</th><th>跑满时，1 TB 用完要</th></tr></thead>
            <tbody>{[100, 500, 1000, 10000].map((m) => <tr><td>{m >= 1000 ? `${m / 1000} Gbps` : `${m} Mbps`}</td><td>{span(fileSeconds(m))}</td><td>{span(fileSeconds(m, 1000))}</td></tr>)}</tbody></table>
          <p class="muted">这是理论上最快的情况。从国内连，实际速度多半卡在线路和你家的宽带上。</p>
        </section>
      </div>
      <section class="panel"><h2 id="route">线路</h2>
        <p>同样在洛杉矶，好线路晚上照样流畅，差线路可能打开网页都慢。给国内用的机器，线路比配置更值得花钱。只给海外用，就不用为线路多付钱。</p>
        <p><a href="/guide">按你的宽带选线路，看选购指南 →</a></p>
      </section>
      <section aria-labelledby="poor"><h2 id="poor">这些事别指望 VPS</h2><ul class="poor">{POOR_FIT.map(([name, text]) => <li class="panel"><h3>{name}</h3><p>{text}</p></li>)}</ul></section>

      <section class="panel" aria-labelledby="terms"><div class="head"><h2 id="terms">名词解释</h2><input id="term-filter" type="search" placeholder="找一个词，例如 NAT" aria-label="在名词里查找" hidden /></div>
        {TERMS.map(({ group, id, items }) => <div class="terms"><h3 id={`terms-${id}`}>{group}</h3><dl>{items.map(([name, text]) => <div><dt>{name}</dt><dd>{text}</dd></div>)}</dl></div>)}
        <p id="term-none" class="muted" role="status" hidden>没有这个词。</p>
      </section>
    </main>
  );
}

/** 数据从哪来：来源、规模、新鲜度和不收录的理由，数字都按当前数据现算 */
export function Sources({ deals }: { deals: Deal[] }) {
  const plans = deals.flatMap((d) => d.plans), day = now() - 86400, manual = deals.filter((d) => !d.ext_id).length;
  const shops = [...Map.groupBy(deals, (d) => d.provider_slug)].map(([slug, list]) => {
    const own = list.flatMap((d) => d.plans);
    return { slug, name: list[0]!.provider_name, plans: own.length, stock: own.filter((p) => p.stock === 'in_stock' && freshness(p.checked_at) === 'fresh').length, at: Math.max(0, ...own.map((p) => p.checked_at ?? 0)) };
  }).sort((a, b) => b.plans - a.plans);
  const recent = plans.filter((p) => (p.checked_at ?? 0) >= day).length;
  return (
    <main id="main" class="page learn">
      <div><h1>数据从哪来</h1><p class="lead">价格、配置和库存直接读商家官网，不抄别的比价站。每一档都标出上次核验的时间，可以点进官网核对。</p></div>
      <dl class="totals"><div><dt>商家</dt><dd>{shops.length}</dd></div><div><dt>报价</dt><dd>{plans.length.toLocaleString('en-US')}</dd></div><div><dt>有货</dt><dd>{shops.reduce((n, s) => n + s.stock, 0).toLocaleString('en-US')}</dd></div><div><dt>24 小时内核验</dt><dd>{plans.length ? Math.round((recent / plans.length) * 100) : 0}%</dd></div></dl>
      <section class="panel"><h2>一条报价怎么来的</h2><ol class="checks">
        <li><b>读官网</b>。程序打开商家公开的商品页或公开接口，不登录，不绕过验证，每页之间留间隔。</li>
        <li><b>看不懂就不收</b>。没写清币种、付款周期的跳过。配置没写的显示“未注明”，不会猜。</li>
        <li><b>和上次比</b>。价格突然跌到三成以下或涨到三倍以上，先标“价格待确认”，下次读到同样的价格才采用。</li>
        <li><b>没再看到的</b>。先标“库存待核验”，再次确认仍然没有，才标缺货。</li>
        <li><b>过期提醒</b>。超过 7 天没核验的，标“可能已过期”，不参与最低价。</li>
      </ol>{manual > 0 && <p class="muted">另有 {manual} 款来自论坛帖子，由人工核对后发布。</p>}</section>
      <section class="panel"><h2>为什么有的商家没有</h2><p>有的网站收录更多，我们没有一味追数量。遇到下面的情况就不收：</p>
        <ul class="plain"><li>官网的 robots.txt 不允许程序读取，或者直接拒绝访问。</li><li>要登录、过验证码，或伪装成别的设备才能看到价格。</li><li>抓到的价格和官网对不上，或者配置写得太少，没法比较。</li></ul></section>
      <section class="panel"><h2>收录的商家</h2><div class="table-wrap"><table class="shops"><thead><tr><th>商家</th><th>报价</th><th>有货</th><th>上次核验</th></tr></thead>
        <tbody>{shops.map((s) => <tr><td><a href={`/providers/${s.slug}`}><Logo name={s.name} slug={s.slug} />{s.name}</a></td><td>{s.plans}</td><td>{s.stock || <span class="muted">0</span>}</td><td>{s.at ? ago(s.at) : <span class="muted">尚未核验</span>}</td></tr>)}</tbody></table></div>
        <p class="muted">“有货”表示近 7 天核验过，并且官网给出了库存数，或提供下单入口。有的商家不公开库存，这一栏会是 0，套餐上标“官网未标库存”。</p></section>
    </main>
  );
}
