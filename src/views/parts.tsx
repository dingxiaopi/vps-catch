import { raw } from 'hono/html';
import type { Deal, Plan } from '../db';
import { CYCLES, REGION_CODES, RENEWALS, REGIONS, ROUTES, STOCKS } from '../lib/dict';
import { affLink, annualCny, ago, annualUsd, beijingTime, freshness, money, port, ram, size, toCny, traffic, type Rates } from '../lib/format';
import { renewalCents, totalCny } from '../lib/cost';
import { variants } from '../lib/filter';
import { LOGOS } from '../lib/logos';
import { layers, AREAS, blueprint, machine } from '../../public/machine.js';

export const Logo = ({ name, slug }: { name: string; slug: string }) =>
  LOGOS.has(slug) ? <img class="logo" src={`/logos/${slug}.png`} alt="" width="40" height="40" loading="lazy" />
    : <span class="logo mono" aria-hidden="true">{name.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase()}</span>;

export const cpuRam = (p: Plan) => [p.cpu != null && `${p.cpu} 核`, ram(p.ram_mb)].filter(Boolean).join(' ') || null;
export const disk = (p: Plan) => (p.disk_gb == null ? null : [size(p.disk_gb)!.replace(/ ([GT])B$/, '$1'), p.disk_type].filter(Boolean).join(' '));
/** 一行写完配置，没注明的略过 */
export const spec = (p: Plan) => [cpuRam(p), disk(p), traffic(p.traffic_gb), port(p.port_mbps)].filter(Boolean).join(' · ');
export const paid = (p: Plan) => `${money(p.price_cents, p.currency)}/${CYCLES[p.cycle].label}`;
export const yuan = (n: number) => `¥${Math.round(n).toLocaleString('en-US')}`;
/** 不同周期和货币统一折成每月人民币，方便横向比较 */
const perMonth = (p: Plan, rates: Rates) => {
  const cny = toCny(annualUsd(p.price_cents, p.currency, p.cycle, rates) * 100, 'USD', rates) / 12;
  return cny < 10 ? cny.toFixed(1) : String(Math.round(cny));
};
export const Price = ({ plan, rates }: { plan: Plan; rates: Rates }) => (
  <div class={plan.stock === 'out_of_stock' ? 'price off' : 'price'}>
    <div class="price-tag"><b>{money(plan.price_cents, plan.currency)}</b><span>/{CYCLES[plan.cycle].label}</span></div>
    {!(plan.currency === 'CNY' && plan.cycle === 'monthly') && <small>约 ¥{perMonth(plan, rates)}/月</small>}
    {plan.was_cents && <small class="cut">降价前 {money(plan.was_cents, plan.currency)}</small>}
  </div>
);

export function StockBadge({ plan }: { plan: Plan }) {
  const state = freshness(plan.checked_at);
  if (state === 'never') return <span class="badge warn">待核验</span>;
  if (plan.pending_cents) return <span class="badge warn" title="官网报价变化很大，等下一次抓取确认后再更新">价格待确认</span>;
  if (state === 'stale') return <span class="badge warn">可能已过期</span>;
  if (plan.stock==='in_stock' && plan.ext_id) return <span class="badge ok" title={plan.stock_count?'上次核验时官网显示的库存':'上次核验时官网有下单入口，未标明具体余量'}>{plan.stock_count?'余 '+plan.stock_count+' 台':'可下单'}</span>;
  // 程序读过官网，只是商家不公布库存。连续没看到的（missed）不算
  if (plan.stock === 'unknown' && plan.ext_id && !plan.missed) return <span class="badge" title="程序在商家官网上没有读到库存数，也没有读到缺货。点进官网看">官网未标库存</span>;
  return <span class={`badge ${plan.stock === 'in_stock' ? 'ok' : plan.stock === 'out_of_stock' ? 'bad' : 'warn'}`}>{STOCKS[plan.stock]}</span>;
}
export const Checked = ({ plan }: { plan: Plan }) =>
  plan.checked_at == null ? <span class="muted">价格和库存尚未核验</span>
    : <time class="muted" datetime={new Date(plan.checked_at * 1000).toISOString()} title={`北京时间 ${beijingTime(plan.checked_at)}`}>{ago(plan.checked_at)}核验</time>;

export const Places = ({ deal }: { deal: Deal }) => (
  <span title={named(deal).length > SHOWN ? named(deal).join(' · ') : undefined}>{named(deal).slice(0, named(deal).length > SHOWN ? 2 : SHOWN).join(' · ') || deal.location || '地区未注明'}{named(deal).length > SHOWN && ` 等 ${named(deal).length} 地`}</span>
);
/** 大厂一款能选十几个地区，卡片上只写前两个 */
const SHOWN = 4;
const named = (deal: Deal) => (deal.location ? deal.regions.filter((r) => r !== 'other') : deal.regions).map((r) => REGIONS[r]);
export const Tags = ({ deal }: { deal: Deal }) => (
  <>
    {deal.routes.map((r) => <span class="tag">{ROUTES[r]}</span>)}
    {deal.renewal === 'same' && <span class="tag ok">{RENEWALS.same}</span>}
    {deal.promo_code && <button class="code" type="button" data-copy={deal.promo_code} title="点击复制优惠码">{deal.promo_code}</button>}
  </>
);
/**
 * 跳转目标：这一档的链接 > 返佣链接 > 官网链接 > 原帖。
 * 自动抓取的档位自带的是不含返佣的官网链接，所以先用商家返佣模板和返佣链接。
 */
export const vendorUrl = (d: Deal, p: Plan) => (p.ext_id && (affLink(d.aff_template, p.url) || d.aff_url)) || p.url || d.aff_url || d.url;
export const buyTarget = (d: Deal, p: Plan) => vendorUrl(d, p) || d.source_url;
export const BuyButton = ({ deal, plan, small }: { deal: Deal; plan: Plan; small?: boolean }) =>
  buyTarget(deal, plan) ? <a class={`btn${small ? ' small' : ''}${plan.stock === 'out_of_stock' ? ' ghost' : ''}`} href={`/go/${plan.id}`} rel="nofollow sponsored noopener" target="_blank">{!vendorUrl(deal, plan) ? '看原帖' : plan.stock === 'out_of_stock' ? '看补货' : '去购买'} ↗</a> : null;

export const Icon = ({ id, size = 18 }: { id: string; size?: number }) => (
  <svg class="ico" aria-hidden="true" width={size} height={size} fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
    <use href={`/hardware.svg#${id}`} />
  </svg>
);

/** 按这一档的配置画出来的小机器。配置都有文字，图只帮忙一眼比大小，读屏跳过 */
export const Machine = ({ deal, plan: p, tall, cls }: { deal: Deal; plan: Plan; tall?: number; cls?: string }) => raw(
  machine(shape(deal, p), { tall, cls }));
const shape = (deal: Deal, p: Plan) => ({ cpu: p.cpu, ram: p.ram_mb, disk: p.disk_gb, port: p.port_mbps, regions: deal.regions, off: p.stock === 'out_of_stock' });
/** 详情页的大图，配置标在对应的部件旁边。同样的内容另有一份给读屏的列表 */
export const Blueprint = ({ deal, plan: p }: { deal: Deal; plan: Plan }) => raw(blueprint(shape(deal, p), {
  cpu: [p.cpu == null ? null : `${p.cpu} 核`, 'CPU'], ram: [ram(p.ram_mb)?.replace(/([MG])$/, ' $1B') ?? null, '内存'],
  disk: [size(p.disk_gb), p.disk_type ? `${p.disk_type} 硬盘` : '硬盘'],
  net: [port(p.port_mbps), p.traffic_gb == null ? '带宽，流量未注明' : p.traffic_gb === -1 ? '不限流量' : `${traffic(p.traffic_gb)}/月`],
}));

/** 三种挑法互相切换 */
export const Ways = ({ here }: { here: string }) => (
  <nav class="seg ways-nav" aria-label="挑机器的方式">{[['/catch', '说用途'], ['/build', '捏配置'], ['/flock', '拼一窝']].map(([h, t]) => <a href={h} aria-current={h === here ? 'page' : undefined}>{t}</a>)}</nav>
);

/** 说明小机器每个部位代表什么 */
export const Key = () => (
  <details class="key"><summary>图怎么看</summary><div class="key-card">
    {raw(blueprint({ cpu: 4, ram: 4096, disk: 80, port: 1000, regions: ['japan'] }, { cpu: ['格子是核心', '越多越强'], ram: ['层数是内存', '多一层翻一倍'], disk: ['盘位是硬盘', '越多越大'], net: ['亮灯是带宽', '越多越快'] }, 'plain'))}
    <ul>{Object.entries(AREAS).map(([k, t]) => <li><i class={`swatch ${k}`} />{t}</li>)}<li><i class="swatch none" />线框是缺货</li></ul>
    <p class="muted">都按商家写明的配置画，没写明的部位留空。</p>
  </div></details>
);

export const Pick = ({ plan }: { plan: Plan }) =>
  <button class="pick" data-pick={plan.id} type="button" title="加入对比单" aria-label={`加入对比单 ${plan.name ?? plan.id}`} aria-pressed="false">+</button>;

/** 收藏和关注都存在浏览器里，需要的信息放在按钮上 */
const about = (deal: Deal, plan: Plan) => ({
  'data-name': `${deal.provider_name} · ${plan.name || deal.title} / ${CYCLES[plan.cycle].label}付`, 'data-deal': deal.slug, 'data-cycle': plan.cycle, 'data-currency': plan.currency,
  'data-price': money(plan.price_cents, plan.currency),
});
export const Fav = ({ deal, plan }: { deal: Deal; plan: Plan }) => (
  <button class="tool" type="button" data-fav={plan.id} data-cents={plan.price_cents} {...about(deal, plan)} title="收藏" aria-label={`收藏 ${deal.provider_name}`} aria-pressed="false"><Icon id="star" /></button>
);
export const Follow = ({ deal, plan, text }: { deal: Deal; plan: Plan; text?: boolean }) => {
  const label = plan.stock === 'out_of_stock' ? '补货提醒' : '关注降价';
  return <button class={text ? 'btn small ghost' : 'tool'} type="button" data-follow={plan.id} {...about(deal, plan)} title={label} aria-label={`${label} ${deal.provider_name}`} aria-pressed="false">{text ? '关注' : <Icon id="bell" />}</button>;
};

/** 卡片上取整数方便扫读，精确金额放在提示和详情页。十块以内保留一位小数 */
const rounded = (n: number) => (n < 10 ? n.toFixed(1).replace(/\.0$/, '') : String(Math.round(n)));
/** 折合价用大字，实付价写在下面。本来就是人民币并且周期一致时，折合价就是实付价，不加“约” */
function PriceTag({ plan, rates }: { plan: Plan; rates: Rates }) {
  const year = annualCny(plan, rates);
  const cost = (value: number, unit: string, cycle: 'yearly' | 'monthly') => (
    <span class={cycle === 'yearly' ? 'year-cost' : 'month-cost'} title={`折合 ¥${value.toFixed(2)} / ${unit}`}>
      {!(plan.currency === 'CNY' && plan.cycle === cycle) && <i>约</i>}¥{rounded(value)}<i>/{unit}</i>
    </span>
  );
  return <b class="label">{cost(year, '年', 'yearly')}{cost(year / 12, '月', 'monthly')}</b>;
}

type Items = { items: { deal: Deal; plan: Plan }[]; rates: Rates };
type SpecIcon = 'cpu' | 'ram' | 'disk';

/** 流量和带宽跨度太大，按倍数分 8 格，只表示量级 */
const TRAFFIC_STEPS = [300, 600, 1100, 2100, 4200, 8200, 16500], PORT_STEPS = [30, 100, 200, 500, 1000, 2500, 5000];
export const level = (value: number | null, steps: number[]) => (value == null ? 0 : value === -1 ? 8 : 1 + steps.filter((s) => value > s).length);

function CardSpec({ icon, label, value, bars }: { icon?: SpecIcon; label: string; value: string | null; bars?: number }) {
  return (
    <div class={value ? 'spec' : 'spec unknown'}>
      <dt>{icon && <Icon id={icon} size={20} />}<span>{label}</span></dt>
      <dd>{value ?? '未注明'}</dd>
      {bars != null && <dd class={`bars n${bars}`} aria-hidden="true" />}
    </div>
  );
}

type Specs = Pick<Plan, 'cpu' | 'ram_mb' | 'disk_gb' | 'disk_type' | 'traffic_gb' | 'port_mbps'>;
export function CardSpecs({ plan: p }: { plan: Specs }) {
  if ([p.cpu, p.ram_mb, p.disk_gb, p.traffic_gb, p.port_mbps].every(v => v == null)) {
    return <p class="specs muted">来源没有写明配置，请到商家官网查看。</p>;
  }
  return (
    <div class="specs">
      <dl class="hardware-specs">
        <CardSpec icon="cpu" label="CPU" value={p.cpu == null ? null : `${p.cpu} 核`} />
        <CardSpec icon="ram" label="内存" value={ram(p.ram_mb)?.replace(/([MG])$/, ' $1B') ?? null} />
        <CardSpec icon="disk" label={p.disk_type ? `${p.disk_type} 硬盘` : '硬盘'} value={size(p.disk_gb)} />
      </dl>
      <dl class="network-specs">
        <CardSpec label="月流量" value={traffic(p.traffic_gb)} bars={level(p.traffic_gb, TRAFFIC_STEPS)} />
        <CardSpec label="带宽" value={port(p.port_mbps)} bars={level(p.port_mbps, PORT_STEPS)} />
      </dl>
    </div>
  );
}

const RECENT = 3 * 86400;
/** 近三天内的真实变动，标在卡片上 */
function EventTag({ plan }: { plan: Plan }) {
  const since = Date.now() / 1000 - RECENT;
  if (plan.was_cents && (plan.cut_at ?? 0) > since) return <span class="event cut" title={`${ago(plan.cut_at!)}降价`}>降 {Math.max(1, Math.round((1 - plan.price_cents / plan.was_cents) * 100))}%</span>;
  if (plan.stock === 'in_stock' && (plan.restock_at ?? 0) > since) return <span class="event restock" title={`${ago(plan.restock_at!)}补货`}>刚补货</span>;
  return null;
}
/** 地区代码 + 名称，后面跟线路 */
function Where({ deal }: { deal: Deal }) {
  const regions = deal.regions.filter((r) => r !== 'other');
  const all = [...new Set(regions.map((r) => REGIONS[r].replace('其他', '')))], names = (all.length > SHOWN ? `${all.slice(0, 2).join(' · ')} 等 ${all.length} 地` : all.join(' · ')) || (deal.location?.startsWith('多机房') ? '多机房可选' : deal.location) || '地区未注明';
  return (
    <div class="where">
      <span class={regions.length && regions.every((r) => deal.title.includes(REGIONS[r].replace('其他', ''))) ? 'place dup' : 'place'} title={names}><i aria-hidden="true">{regions[0] ? REGION_CODES[regions[0]] : '··'}</i>{names}</span>
      {deal.routes.slice(0, 3).map((r) => <span class={`tag route ${r}`}>{ROUTES[r]}</span>)}
      {deal.promo_code && <button class="code" type="button" data-copy={deal.promo_code} title="点击复制优惠码">{deal.promo_code}</button>}
    </div>
  );
}
const sameRenewal = (d: Deal, p: Plan) => (p.renewal_cents ? p.renewal_cents === p.price_cents : d.renewal === 'same');

/** 分隔点由样式加在每项前面，换到新一行时自动藏起来 */
const dots = (list: unknown[]) => list.map((t) => <><span>{t}</span> </>);
/** 配置写成两行字，没写明的不占位置，详情页会注明 */
export function SpecLines({ plan: p }: { plan: Specs }) {
  const hard = [p.cpu != null && `${p.cpu} 核`, ram(p.ram_mb)?.replace(/([MG])$/, ' $1B'), p.disk_gb != null && [size(p.disk_gb), p.disk_type ?? '硬盘'].join(' ')].filter(Boolean);
  const net = [p.traffic_gb != null && (p.traffic_gb === -1 ? '不限流量' : `${traffic(p.traffic_gb)} 流量`), port(p.port_mbps)].filter(Boolean);
  if (!hard.length && !net.length) return <p class="brief muted">配置未写明，请看官网</p>;
  return <div class="brief"><p>{dots(hard)}</p><p>{dots(net)}</p></div>;
}

/**
 * 套餐卡片。同一份结构兼作列表：html 上的 data-view=list 或 mode="list" 会把它排成一行一款。
 * 切换视图只改样式，不用重新请求。
 */
export const DealCards = ({ items, rates, mode, best, unit, bands }: Items & { /** 在这几张卡片前面插一行小标题 */ bands?: Map<number, string>; mode?: 'list' | 'cards'; /** 单价榜上每档的单价 */ unit?: Map<number, string>; /** 同档最低的档位和理由 */ best?: Map<number, string> }) => {
  // 货架上每一段按这一段里最高的机器留空，矮机器那几排不会空一大截
  const rise = new Map<number, number>();
  let part: Items['items'] = [];
  const close = () => { const top = Math.max(1, ...part.map((x) => layers(x.plan.ram_mb))); for (const x of part) rise.set(x.plan.id, top); part = []; };
  for (const x of items) { if (bands?.has(x.plan.id)) close(); part.push(x); }
  close();
  return (
  <div class={`deals${mode ? ` as-${mode}` : ''}`}>
    <div class="columns" aria-hidden="true"><span>商家 / 套餐</span><span>地区 / 线路</span><span>配置</span><span>流量 / 带宽</span><span>价格</span><span>库存 / 续费</span><span /></div>
    <ul class="cards">
      {items.map(({ deal, plan }) => {
        const n = variants(deal.plans, rates).length;
        const same = sameRenewal(deal, plan), renewal = renewalCents(deal, plan), two = renewal == null ? null : totalCny(deal, plan, 2, rates);
        const why = best?.get(plan.id), out = plan.stock === 'out_of_stock';
        const band = bands?.get(plan.id);
        return (<>
          {band && <li class="band"><h3>{band}</h3></li>}
          <li class={`offer rise-${rise.get(plan.id)}${out ? ' off' : ''}`}>
            <div class="who">
              <Logo name={deal.provider_name} slug={deal.provider_slug} />
              <div>
                <div class="name-line"><h3><a class="primary-link" href={`/deals/${deal.slug}?plan=${plan.id}`} aria-label={`${deal.provider_name} · ${deal.title}`}>{deal.provider_name}</a></h3><EventTag plan={plan} /></div>
                <p title={plan.name ?? undefined}>{deal.title}</p>
              </div>
            </div>
            <Where deal={deal} />
            <SpecLines plan={plan} />
            <div class="priced">
              <PriceTag plan={plan} rates={rates} />
              {(same || renewal != null || why || unit) && <div class="flags">
                {unit?.has(plan.id) && <span>{unit.get(plan.id)}</span>}
                {why && <span title={why}>同档最低</span>}
                {same ? <span>{RENEWALS.same}</span> : renewal != null && <span class="plain">续费 {money(renewal, plan.currency)}</span>}
                {two != null && <span class="muted" title="按实际扣款次数算，含一次性设置费">两年 ¥{rounded(two)}</span>}
              </div>}
              <small>实付 <span class="paid">{money(plan.price_cents, plan.currency)} / {CYCLES[plan.cycle].label}</span>{plan.was_cents && <s>{money(plan.was_cents, plan.currency)}</s>}{!!plan.setup_cents && ` + 首次设置费 ${money(plan.setup_cents, plan.currency)}`}</small>
            </div>
            <div class="state">
              <StockBadge plan={plan} />
              {plan.checked_at != null && plan.checked_at < Date.now() / 1000 - 43200 && <small title={`北京时间 ${beijingTime(plan.checked_at)} 核验`}>{ago(plan.checked_at)}核验</small>}
              {renewal == null && (deal.renewal === 'higher' ? <small class="renewal">{RENEWALS.higher}</small>
                : <small class="renewal" title="续费价待确认：官网没有写明，可能会涨，下单前先问清楚"><span aria-hidden="true">续费 ?</span><span class="sr-only">{RENEWALS.unknown}</span></small>)}
              <span class="more" aria-hidden="true">{n > 1 ? `${n} 档可选` : '看详情'} →</span>
            </div>
            <Machine deal={deal} plan={plan} cls="rig" />
            <div class="acts">
              <button class="tool menu" type="button" data-menu aria-label={`${deal.provider_name} 的更多操作`} aria-expanded="false"><Icon id="more" /></button>
              <Pick plan={plan} /><Follow deal={deal} plan={plan} /><Fav deal={deal} plan={plan} />
            </div>
          </li></>
        );
      })}
    </ul>
  </div>
  );
};
