import { raw } from 'hono/html';
import type { Deal } from '../db';
import { totalCny } from '../lib/cost';
import { REGIONS, CYCLES, CURRENCIES, RENEWALS, ROUTES, isKey } from '../lib/dict';
import { annualCny, beijingTime, money, traffic, port, type Rates, toCny } from '../lib/format';
import { applyFilters, parseFilters } from '../lib/filter';
import { UNITS, unitPrices, type Unit } from '../lib/market';
import { evaluate, readQuote, yearOf } from '../lib/valuation';
import { BuyButton, Checked, DealCards, Machine, StockBadge, cpuRam, disk, Places } from './parts';
import { blueprint, machineHeight } from '../../public/machine.js';
import { Ruler } from './chart';

type Catalog = { deals: Deal[]; rates: Rates };
/** 唯一最突出的那一个的下标。没写明的不参与，并列或只有一个有值时返回 -1 */
export function winner(values: (number | null)[], pick: 'min' | 'max'): number {
  const known = values.filter((v) => v != null) as number[];
  if (known.length < 2) return -1;
  const top = Math[pick](...known);
  return known.filter((v) => v === top).length === 1 ? values.indexOf(top) : -1;
}
export function Compare({ deals, rates, ids }: Catalog & { ids: number[] }) {
  const items = deals
    .flatMap((d) => d.plans.filter((p) => ids.includes(p.id)).map((p) => ({ d, p, year: annualCny(p, rates) })))
    .sort((a, b) => a.year - b.year);
  const delta = items.length > 1 ? items.at(-1)!.year - items[0]!.year : 0;
  const rows = {
    折合年价: items.map(({ year }) => '¥' + year.toFixed(2)),
    折合月价: items.map(({ year }) => '¥' + (year / 12).toFixed(2)),
    实付: items.map(({ p }) => money(p.price_cents, p.currency) + ' / ' + CYCLES[p.cycle].label),
    续费: items.map(({ d, p }) =>
      p.renewal_cents ? money(p.renewal_cents, p.currency) + ' / ' + CYCLES[p.cycle].label : RENEWALS[d.renewal],
    ),
    使用两年需付: items.map(({ d, p }) => {
      const total = totalCny(d, p, 2, rates);
      return total == null ? '续费金额未知' : '¥' + total.toFixed(2) + (p.cycle === 'triennial' ? '（需付三年）' : '');
    }),
    一次性设置费: items.map(({ p }) => (p.setup_cents ? money(p.setup_cents, p.currency) : null)),
    '核心 / 内存': items.map(({ p }) => cpuRam(p)),
    硬盘: items.map(({ p }) => disk(p)),
    月流量: items.map(({ p }) => traffic(p.traffic_gb)),
    带宽: items.map(({ p }) => port(p.port_mbps)),
    线路标注: items.map(({ d }) => d.routes.map((k) => ROUTES[k]).join(' · ') || null),
    优惠码: items.map(({ d }) => d.promo_code),
  };
  const wins: Record<string, [string, number]> = {
    折合年价: ['最低', winner(items.map((x) => Math.round(x.year * 100)), 'min')], '核心 / 内存': ['内存最大', winner(items.map((x) => x.p.ram_mb), 'max')], 硬盘: ['最大', winner(items.map((x) => x.p.disk_gb), 'max')],
    月流量: ['最多', winner(items.map((x) => (x.p.traffic_gb === -1 ? Infinity : x.p.traffic_gb)), 'max')], 带宽: ['最高', winner(items.map((x) => x.p.port_mbps), 'max')],
  };
  return (
    <main class="page" id="main">
      <div class="row">
        <h1>对比单</h1>
        <a href="/" class="btn ghost small">
          继续挑选
        </a>
        {items.length > 0 && (
          <button id="share" class="btn small">
            复制对比链接
          </button>
        )}
        {items.length > 0 && (
          <button id="share-image" class="btn ghost small" type="button" data-items={JSON.stringify(items.map(({ d, p, year }) => {
            const two = totalCny(d, p, 2, rates);
            return {
              name: d.provider_name, title: [d.title, p.name].filter(Boolean).join(' · '), year: '¥' + Math.round(year), out: p.stock === 'out_of_stock',
              spec: [cpuRam(p), disk(p), traffic(p.traffic_gb) && (p.traffic_gb === -1 ? '不限流量' : traffic(p.traffic_gb) + ' 流量'), port(p.port_mbps)].filter(Boolean).join(' · '),
              route: d.routes.map((k) => ROUTES[k]).join(' · '),
              pay: '实付 ' + money(p.price_cents, p.currency) + '/' + CYCLES[p.cycle].label + '　' + (p.renewal_cents ? '续费 ' + money(p.renewal_cents, p.currency) : RENEWALS[d.renewal]) + (two == null ? '' : '　两年共 ¥' + Math.round(two)),
              checked: p.checked_at ? beijingTime(p.checked_at) : '',
            };
          }))}>
            存成图片
          </button>
        )}
        {ids.length > 0 && (
          <button class="btn ghost small" id="clear-list">
            清空此单
          </button>
        )}
      </div>
      {ids.length > items.length && <p class="notice warn">有 {ids.length - items.length} 个档位已下架或不存在。</p>}
      {items.length ? (
        <>
          <div class="row">
            <p>
              {items.length > 1 ? (
                <>
                  按当前报价折算，最高和最低每年相差 <strong>¥{delta.toFixed(2)}</strong>
                </>
              ) : (
                '再选一档，比较每年价差'
              )}
            </p>
            {items.length > 1 && (
              <label class="check">
                <input type="checkbox" id="different" /> 隐藏相同配置与价格
              </label>
            )}
          </div>
          <section class="panel">
            <div class="table-wrap">
              <table class="compare">
                <tbody>
                  <tr>
                    <th>商家 / 套餐</th>
                    {items.map(({ d, p }) => (
                      <td>
                        <Machine deal={d} plan={p} tall={Math.max(...items.map((x) => machineHeight(x.p.ram_mb))) + 6} />
                        <a href={`/deals/${d.slug}?plan=${p.id}`}>
                          <b>{d.provider_name} ↗</b>
                          {d.title}
                        </a>
                        <small class="other muted">{p.name}</small>
                        <div class="row">
                          <button class="btn ghost small" data-remove={p.id}>
                            移除
                          </button>
                        </div>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th>地区</th>
                    {items.map(({ d }) => (
                      <td>
                        <Places deal={d} />
                      </td>
                    ))}
                  </tr>
                  {Object.entries(rows).map(([name, values]) => (
                    <tr data-equal={new Set(values).size === 1 ? 'yes' : 'no'} class={name === '折合年价' ? 'diff' : ''}>
                      <th>{name}</th>
                      {values.map((v, i) => (
                        <td>{wins[name]?.[1] === i ? <><strong>{v}</strong> <span class="win">{wins[name]![0]}</span></> : v || <span class="muted">未注明</span>}</td>
                      ))}
                    </tr>
                  ))}
                  <tr>
                    <th>库存</th>
                    {items.map(({ p }) => (
                      <td>
                        <StockBadge plan={p} />
                        <small class="other">
                          <Checked plan={p} />
                        </small>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th>官网</th>
                    {items.map(({ d, p }) => (
                      <td>
                        <BuyButton deal={d} plan={p} small />
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
            <p class="muted">链接按档位展示最新收录的报价。折合价按当前价格和汇率计算，实际扣款以实付周期为准，未计手续费。</p>
          </section>
        </>
      ) : (
        <div class="empty">
          <p>拿不准选哪个？在套餐上点 ＋ 加进来，并排看配置、价格和两年总花费，最多 4 档。<span class="touch">手机上先点 ⋯ 才会出现 ＋。</span></p>
          <a href="/" class="btn">
            去选套餐
          </a>
        </div>
      )}
    </main>
  );
}

const Region = () => (
  <label class="field">
    地区
    <select name="region">
      <option value="">全部地区</option>
      {Object.entries(REGIONS).map(([k, v]) => (
        <option value={k}>{v}</option>
      ))}
    </select>
  </label>
);
export function Nest({ rates }: { rates: Rates }) {
  return (
    <main class="page tools" id="main">
      <div>
        <h1>我的 VPS</h1>
        <p class="lead">买了的、看中的、在等降价的，都收在这里。不用注册，记录只存在你的浏览器里。</p>
        <noscript><p class="notice warn">记录存在浏览器里，要靠脚本读写。当前没有启用脚本，这一页用不了，比价和搜索不受影响。</p></noscript>
      </div>
      <section class="panel">
        <div class="row">
          <h2>已经买的</h2>
          <button id="new-machine" class="btn small">
            ＋ 添加机器
          </button>
        </div>
        <form id="machine" hidden class="page-form" data-rates={JSON.stringify(Object.fromEntries(Object.keys(CURRENCIES).map((k) => [k, toCny(100, k as keyof typeof CURRENCIES, rates)])))}>
          <input type="hidden" name="plan" />
          <input type="hidden" name="slug" />
          <p class="notice plain" id="prefilled" hidden>已按套餐页填好。首购价和续费价可能不同，核对金额和到期日再保存。</p>
          <div class="fields">
            <label class="field">
              机器名称
              <input required name="label" maxlength={80} placeholder="东京 · 个人博客" />
            </label>
            <label class="field">
              每期续费金额
              <input required type="number" name="cost" min="0.01" step="0.01" max="10000000" />
            </label>
            <label class="field">
              币种
              <select name="currency">
                {(['CNY', ...Object.keys(CURRENCIES).filter((k) => k !== 'CNY')]).map((k) => (
                  <option>{k}</option>
                ))}
              </select>
            </label>
            <label class="field">
              付款周期
              <select name="months">
                {[12, 1, 3, 6, 24, 36].map((m) => (
                  <option value={m}>{m} 个月</option>
                ))}
              </select>
            </label>
            <label class="field">
              下次到期日
              <input required type="date" name="due" min="2000-01-01" max="2100-12-31" />
            </label>
            <Region />
            <label class="field">
              内存（GB）
              <input name="ram" type="number" min="0" step="any" placeholder="选填" />
            </label>
          </div>
          <div class="row">
            <button class="btn">保存机器</button>
            <button type="button" id="cancel" class="btn ghost">
              取消
            </button>
          </div>
        </form>
        <div id="scene" hidden></div>
        <div class="nest-total" id="total">买过 VPS？点“添加机器”记下续费价和到期日，到期前一周页头会提醒你，还能看到一年一共要付多少。</div>
        <figure class="agenda" id="agenda" hidden><figcaption>未来 12 个月要付的钱</figcaption><div class="months" /><details class="history"><summary>按月列出</summary><div /></details><div class="row" id="nest-more" /></figure>
        <div id="machines"></div>
      </section>
      <section class="panel" id="renewal" hidden>
        <div class="row">
          <h2>续费还是换机？</h2>
          <button class="btn ghost small" id="close-renewal">
            收起
          </button>
        </div>
        <p id="renewing" />
        <form id="cost-form" class="page-form">
          <div class="fields">
            <label class="field">
              搬迁一次性费用（元）
              <input type="number" name="fee" min="0" max="10000000" step="0.01" required value="0" />
            </label>
            <label class="field">
              新旧机器重叠天数
              <input type="number" name="overlap" min="0" max="365" required value="0" />
            </label>
            <label class="field">
              每年至少省（元）
              <input type="number" name="target" min="0" max="10000000" step="0.01" required value="0" />
            </label>
            <label class="field">
              最低内存（GB）
              <input name="ram" type="number" min="0" step="any" placeholder="不限" />
            </label>
            <label class="field">
              最低核心数
              <input name="cpu" type="number" min="0" step="any" placeholder="不限" />
            </label>
            <label class="field">
              最低硬盘（GB）
              <input name="disk" type="number" min="0" step="any" placeholder="不限" />
            </label>
          </div>
          <div class="row">
            <label>
              <input name="verified" type="checkbox" /> 排除需要猜测续费价的方案
            </label>
            <button class="btn small">重新计算</button>
          </div>
        </form>
        <div id="savings" aria-live="polite"></div>
        <p class="muted">
          只比较 24 小时内核验可买的报价。按一年使用成本加搬迁费和额外重叠租金估算，重叠租金按新机年成本除以 365
          天计算。多年付仍须预付全款。迁移前请核对线路、IP、流量和续费条款。
        </p>
      </section>
      <section class="panel">
        <h2>看中的</h2>
        <p class="muted">点套餐上的 ☆ 收藏，会出现在这里，价格变了能看出比收藏时贵了还是便宜了。</p>
        <div id="favs"></div>
      </section>
      <section class="panel">
        <h2>在等降价或补货的</h2>
        <p class="muted">点套餐上的铃铛关注一款，或在首页筛选后点“保存条件”。以后你来本站会顺便查一遍，有货了或降价了，页头会提示。想不来也收到，把 RSS 链接加进阅读器。</p>
        <div id="watches"></div>
        <div>
          <a href="/">去首页找一款 →</a>
        </div>
      </section>
      <section class="panel">
        <h2>备份和换设备</h2>
        <p class="muted">清理浏览器数据会把这些记录一起删掉，记得存一份。</p>
        <div class="row">
          <button class="btn ghost small" id="backup">
            导出备份
          </button>
          <button class="btn ghost small" id="carry" title="复制一条链接，在另一台设备打开就能接着用。记录在链接里，不经过服务器">
            带到另一台设备
          </button>
          <label class="btn ghost small">
            导入备份
            <input type="file" id="restore" accept=".json" class="sr-only" />
          </label>
        </div>
      </section>
    </main>
  );
}

export function Rankings({ deals, rates, tab }: Catalog & { tab: string }) {
  const groups = [
    ['budget', '一年百元内', { cap: '100' }],
    ['ram', '2G 内存起', { ram: '2' }],
    ['traffic', '月流量 1T 起', { tb: '1' }],
    ['hk', '香港机房', { region: 'hongkong' }],
    ['jp', '日本机房', { region: 'japan' }],
  ] as const;
  const unit = isKey(UNITS, tab) ? UNITS[tab] : null;
  const ranked = isKey(UNITS, tab) ? unitPrices(deals, tab, rates).slice(0, 10) : [];
  const [key, name, params] = groups.find((g) => g[0] === tab) ?? groups[0]!;
  const items = unit ? ranked.map((x) => ({ ...x, annual: x.year })) : applyFilters(deals, parseFilters({ ...params, stock: '1' }), rates).slice(0, 10);
  const costs = new Map(ranked.map((x) => [x.plan.id, `${unit!.per} ¥${x.cost < 100 ? x.cost.toFixed(1) : Math.round(x.cost)}`]));
  return (
    <main class="page market" id="main">
      <div>
        <h1>低价榜</h1>
        <p class="lead">{unit ? `按单价从低到高，每款取最划算的一档，不含共享 IP 和仅 IPv6。${unit.by === 'traffic' ? '不限流量的算不出单价，没有列入。' : ''}大套餐单价低，总价不一定低。` : '按一年要花的钱从低到高排，每款只列满足条件的最便宜一档。'}都是近 7 天核对过、有货的。</p>
      </div>
      <nav class="row" aria-label="按什么排">
        {groups.map(([k, label]) => <a class="chip" href={'/rank?tab=' + k} aria-current={!unit && k === key ? 'true' : undefined}>{label}</a>)}
        {(Object.keys(UNITS) as Unit[]).map((k) => <a class="chip" href={'/rank?tab=' + k} aria-current={k === tab ? 'true' : undefined}>{UNITS[k].label}</a>)}
      </nav>
      <h2 class="sr-only">{unit ? unit.label : name}</h2>
      {items.length ? <DealCards items={items} rates={rates} mode="list" unit={unit ? costs : undefined} /> : <p>暂无符合条件的套餐。</p>}
    </main>
  );
}

const SAMPLES = [
  ['一条报价', '日本 2核 2G 内存 40G 硬盘 1T 流量 $39.99/年'],
  ['一篇促销文', '双旦特惠，数量有限\n美国洛杉矶 1核 1G 20G SSD 1T 流量 $10.99/年\n美国洛杉矶 2核 2G 40G SSD 3T 流量 $18.99/年\n美国洛杉矶 4核 8G 100G SSD 5T 流量 $69.99/年'],
] as const;
const VERDICTS = { thin: '可比的套餐太少，不下结论', low: '价格偏低，值得考虑', fair: '价格正常', high: '价格偏高，有不少更便宜的' } as const;
export function Tools({ deals, rates, q }: Catalog & { q: Record<string, string | undefined> }) {
  const offer = readQuote(q), { region, currency, cycle, cpu, ram, price, valid } = offer;
  const year = yearOf(offer, rates);
  const result = valid ? evaluate(deals, { region, cpu, ram, cycle, year }, rates) : null;
  return (
    <main class="page tools" id="main">
      <div>
        <h1>这个报价值不值？</h1>
        <p class="lead">在群里、论坛看到促销，先别急着买。把那段话贴进来，和在售的同类比一比，告诉你是便宜、正常还是贵了。</p>
      </div>
      <div class={result ? 'weigh done' : 'weigh'}>
      <section class="panel">
        <textarea id="paste" rows={4} placeholder={'日本 2核 2G 内存 $39.99/年\n可以一次贴多档，逐档比价'} aria-label="报价文字" maxlength={20000} />
        <div class="row">
          <button class="btn" type="button" id="extract">看看值不值</button>
          <span id="parsed" role="status" />
        </div>
        {!result && <div class="samples"><span class="muted">手边没有？点一个试试</span>{SAMPLES.map(([name, text]) => <button type="button" class="chip" data-sample={text}>{name}</button>)}</div>}
        <div id="offers" class="table-wrap" hidden />
        <details class="by-hand" id="by-hand" open={!!q.price && !result}><summary>{result ? '改一改配置和价格' : '没有原文？自己填配置和价格'}</summary>
        <form action="/tools" class="page-form" id="valuation">
          <div class="fields">
            <label class="field">
              地区
              <select name="region">
                <option value="">全部地区</option>
                {Object.entries(REGIONS).map(([k, v]) => (
                  <option value={k} selected={region === k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label class="field">
              最低核心数
              <input name="cpu" type="number" step="any" min="0" max="100000" value={cpu || ''} />
            </label>
            <label class="field">
              最低内存（GB）
              <input required name="ram" type="number" step="any" min=".01" max="100000" value={ram || ''} />
            </label>
            <label class="field">
              实付金额
              <input required name="price" type="number" min=".01" max="10000000" step=".01" value={valid ? price : ''} />
            </label>
            <label class="field">
              币种
              <select name="currency">
                {Object.keys(CURRENCIES).map((k) => (
                  <option selected={k === currency}>{k}</option>
                ))}
              </select>
            </label>
            <label class="field">
              付款周期
              <select required name="cycle">
                {Object.entries(CYCLES).map(([k, v]) => (
                  <option value={k} selected={cycle === k}>
                    {v.label}付
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div>
            <button class="btn ghost">重新比较</button>
          </div>
        </form>
        </details>
        <p class="muted">文字只在你的浏览器里识别，不会上传，比价时只用到认出的配置和价格。</p>
      </section>
      <section class="panel verdict" aria-label="比价结果">
        {raw(blueprint({ cpu: cpu || null, ram: ram ? ram * 1024 : 2048, disk: null, port: null, regions: region ? [region] : [], off: !result }, result
          ? { cpu: [cpu ? `${cpu} 核` : null, 'CPU'], ram: [ram < 1 ? `${Math.round(ram * 1024)} MB` : `${ram} GB`, '内存'], disk: null, net: null } : {}))}
        {result ? <div class="valuation">
          <p class={`call ${result.verdict}`}>{VERDICTS[result.verdict]}</p>
          <p class="sum"><b>¥{Math.round(year).toLocaleString('en-US')}</b>/年 <span class="muted">实付 {price} {currency}/{CYCLES[cycle].label}</span></p>
          {result.all.length > 0 && <Ruler years={result.all.map((x) => annualCny(x.plan, rates))} year={year} />}
          <p>
            {result.all.length === 0
              ? '目前没有收录同地区、配置不低于它的有货套餐，没法比较。'
              : `同地区、配置不低于它的有货套餐有 ${result.all.length} 款，其中 ${result.below} 款更便宜，中间价约 ¥${result.middle!.toFixed(0)}/年。`}
            {result.same.length > 0 && result.same.length < result.all.length && `同样${CYCLES[cycle].label}付的有 ${result.same.length} 款，${result.belowSame} 款更便宜。`}
          </p>
          {result.all.length > 0 && <p class="muted">尺上每条短线是一款同类，圆点是你这台，越靠左越便宜。</p>}
        </div> : <div class="valuation"><p class="call">结论会出现在这里</p><p class="muted">拿同地区、配置不低于它的在售套餐来比，看有几款比它便宜。</p></div>}
      </section>
      </div>
      {result && result.all.length > 0 && (
        <section class="rivals">
          <h2>拿来比的套餐</h2>
          <p class="muted">近 7 天核验有货，每款取最低的折合年价，付款周期不限，不含共用 IP 和仅 IPv6。没有比较线路质量、硬盘和续费，优化线路本来就会贵一些。</p>
          <DealCards items={result.all.slice(0, 10)} rates={rates} mode="list" />
        </section>
      )}
    </main>
  );
}
