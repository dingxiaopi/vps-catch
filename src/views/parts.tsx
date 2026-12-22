import type { Deal, Plan } from '../db';
import { CYCLES, REGION_CODES, RENEWALS, REGIONS, ROUTES, STOCKS } from '../lib/dict';
import { affLink, annualCny, ago, annualUsd, beijingTime, freshness, money, port, ram, size, toCny, traffic, type Rates } from '../lib/format';
import { variants } from '../lib/filter';
import { LOGOS } from '../lib/logos';

export const Logo = ({ name, slug }: { name: string; slug: string }) =>
  LOGOS.has(slug) ? <img class="logo" src={`/logos/${slug}.png`} alt="" width="40" height="40" loading="lazy" />
    : <span class="logo mono" aria-hidden="true">{name.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase()}</span>;

export const cpuRam = (p: Plan) => [p.cpu != null && `${p.cpu} 核`, ram(p.ram_mb)].filter(Boolean).join(' ') || null;
export const disk = (p: Plan) => (p.disk_gb == null ? null : [size(p.disk_gb)!.replace(/ ([GT])B$/, '$1'), p.disk_type].filter(Boolean).join(' '));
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
  return <span class={`badge ${plan.stock === 'in_stock' ? 'ok' : plan.stock === 'out_of_stock' ? 'bad' : 'warn'}`}>{STOCKS[plan.stock]}</span>;
}
export const Checked = ({ plan }: { plan: Plan }) =>
  plan.checked_at == null ? <span class="muted">价格和库存尚未核验</span>
    : <time class="muted" datetime={new Date(plan.checked_at * 1000).toISOString()} title={`北京时间 ${beijingTime(plan.checked_at)}`}>{ago(plan.checked_at)}核验</time>;

export const Places = ({ deal }: { deal: Deal }) => (
  <span>{(deal.location ? deal.regions.filter((r) => r !== 'other') : deal.regions).map((r) => REGIONS[r]).join(' · ') || deal.location || '地区未注明'}</span>
);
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

/** 折合价和实付价分开写。本来就是人民币并且周期一致时，折合价就是实付价 */
export function Estimates({ plan, rates }: { plan: Plan; rates: Rates }) {
  const year = annualCny(plan, rates);
  const exact = (cycle: 'yearly' | 'monthly') => plan.currency === 'CNY' && plan.cycle === cycle;
  const cost = (value: number, unit: string, same: boolean) => <>{same ? <i class="kind">实付</i> : <i class="kind">折合</i>}¥{value.toFixed(value < 1000 ? 2 : 0)}<span class="estimate-unit"> / {unit}</span></>;
  return (
    <div class="estimate">
      <b>
        <span class="year-cost">{cost(year, '年', exact('yearly'))}</span>
        <span class="month-cost">{cost(year / 12, '月', exact('monthly'))}</span>
      </b>
      <small>实付 <span class="paid">{money(plan.price_cents, plan.currency)} / {CYCLES[plan.cycle].label}</span>{plan.was_cents && <s>{money(plan.was_cents, plan.currency)}</s>}</small>
      {!!plan.setup_cents && <small>首次另收设置费 {money(plan.setup_cents, plan.currency)}</small>}
    </div>
  );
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
  const names = [...new Set(regions.map((r) => REGIONS[r].replace('其他', '')))].join(' · ') || (deal.location?.startsWith('多机房') ? '多机房可选' : deal.location) || '地区未注明';
  return (
    <div class="where">
      <span class="place" title={names}><i aria-hidden="true">{regions[0] ? REGION_CODES[regions[0]] : '··'}</i>{names}</span>
      {deal.routes.length ? deal.routes.slice(0, 3).map((r) => <span class={`tag route ${r}`}>{ROUTES[r]}</span>) : <span class="muted">线路未注明</span>}
      {deal.promo_code && <button class="code" type="button" data-copy={deal.promo_code} title="点击复制优惠码">{deal.promo_code}</button>}
    </div>
  );
}
const sameRenewal = (d: Deal, p: Plan) => (p.renewal_cents ? p.renewal_cents === p.price_cents : d.renewal === 'same');
const renewalText = (d: Deal, p: Plan) => (sameRenewal(d, p) ? RENEWALS.same : p.renewal_cents ? `续费 ${money(p.renewal_cents, p.currency)}` : RENEWALS[d.renewal]);

/**
 * 套餐卡片。同一份结构兼作列表：html 上的 data-view=list 或 mode="list" 会把它排成一行一款。
 * 切换视图只改样式，不用重新请求。
 */
export const DealCards = ({ items, rates, mode }: Items & { mode?: 'list' | 'cards' }) => (
  <div class={`deals${mode ? ` as-${mode}` : ''}`}>
    <div class="columns" aria-hidden="true"><span>商家 / 套餐</span><span>地区 / 线路</span><span>配置</span><span>月流量 / 带宽</span><span>价格</span><span>库存 / 续费</span><span /></div>
    <ul class="cards">
      {items.map(({ deal, plan }) => {
        const n = variants(deal.plans, rates).length;
        const link = `/deals/${deal.slug}?plan=${plan.id}`;
        return (
          <li class={plan.stock === 'out_of_stock' ? 'offer off' : 'offer'}>
            <div class="who">
              <Logo name={deal.provider_name} slug={deal.provider_slug} />
              <div>
                <div class="name-line"><h3><a class="primary-link" href={link} aria-label={`${deal.provider_name} · ${deal.title}`}>{deal.provider_name}</a></h3><EventTag plan={plan} /></div>
                <p title={plan.name ?? undefined}>{deal.title}</p>
              </div>
            </div>
            <Where deal={deal} />
            <CardSpecs plan={plan} />
            <Estimates plan={plan} rates={rates} />
            <div class="acts">
              <Fav deal={deal} plan={plan} /><Follow deal={deal} plan={plan} /><Pick plan={plan} />
              {n > 1 ? <a class="btn small go" href={link}>看 {n} 档</a> : <BuyButton deal={deal} plan={plan} small />}
            </div>
            <div class="state">
              <StockBadge plan={plan} />
              {plan.checked_at != null && <small title={`北京时间 ${beijingTime(plan.checked_at)} 核验`}>{ago(plan.checked_at)}<span class="word">核验</span></small>}
              <small class={sameRenewal(deal, plan) ? 'renewal good' : 'renewal'}>{renewalText(deal, plan)}</small>
            </div>
          </li>
        );
      })}
    </ul>
  </div>
);
