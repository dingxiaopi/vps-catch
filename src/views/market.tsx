import { ordinary } from '../lib/highlights';
import { raw } from 'hono/html';
import { machine } from '../../public/machine.js';
import type { Deal } from '../db';
import { CYCLES, REGIONS, ROUTES } from '../lib/dict';
import { PRESETS, activeFilters, undecided, UNLIMITED_TB, applyFilters, href, variants, parseFilters, ramLabel, type Filters, type Match } from '../lib/filter';
import { ago, annualCny, beijingTime, freshness, money, now, port, type Rates } from '../lib/format';
import { bargains, highlights, lastUpdate, type Highlight } from '../lib/highlights';
import { cityIn } from '../lib/search';
import { Claw } from './claw';
import { DealCards, Icon, Key, Machine } from './parts';

const none = parseFilters({});

/** 首页固定要算的几样东西，同一份数据只算一次 */
const memo = new WeakMap<Deal[], { shops: Map<string, string>; total: number; count: number; updated: number; picks: Highlight[]; best: Map<number, string>; regions: Option[]; presets: { name: string; tip: string; url: string; n: number; from?: Match }[] }>();
function overview(deals: Deal[], rates: Rates) {
  const hit = memo.get(deals);
  if (hit) return hit;
  const all = variants(deals.flatMap((d) => d.plans), rates);
  const data = {
    shops: new Map(deals.map((d) => [d.provider_slug, d.provider_name])),
    total: all.length,
    count: all.filter((g) => g.some((p) => p.stock === 'in_stock' && freshness(p.checked_at) === 'fresh')).length,
    updated: lastUpdate(deals),
    picks: highlights(deals, rates),
    best: new Map(bargains(deals, rates, now()).map((x) => [x.plan.id, x.why])),
    // 套餐多的地区排前面，“其他”垫底
    regions: (Object.entries(REGIONS) as [Filters['region'], string][]).map(([k, t]) => ({ k, t, n: applyFilters(deals, { ...none, region: k }, rates).length })).filter((r) => r.n > 0)
      .sort((a, b) => Number(a.t.endsWith('其他')) - Number(b.t.endsWith('其他')) || b.n - a.n).map((r): Option => [r.k, r.t]),
    presets: PRESETS.map((p) => {
      const f = { ...none, ...p.set };
      const hits = applyFilters(deals, f, rates);
      return { name: p.name, tip: p.tip, url: href(f), n: hits.length, from: hits.find((m) => m.plan.stock === 'in_stock' && ordinary(m.deal)) };
    }).filter((p) => p.n > 0),
  };
  memo.set(deals, data);
  return data;
}

/** 各类条件眼下的最低价，点进去就是那一类的全部套餐 */
const Shelf = ({ presets, here, rates }: { presets: { name: string; tip: string; url: string; n: number; from?: Match }[]; here: string; rates: Rates }) => (
  <nav class="shelf" aria-label="常用条件和各自的最低价">
    {presets.map(({ name, tip, url, n, from }) => <a href={url} title={tip} aria-current={url === here ? 'true' : undefined}>
      {from ? <Machine deal={from.deal} plan={from.plan} tall={132} /> : <span />}
      <p>{name} <i>{n} 款</i>{from && <b>¥{Math.round(annualCny(from.plan, rates))}<small>/年起</small></b>}</p></a>)}
    <a class="own-build" href="/build" title="拖动滑块选配置，当场看最低价">{raw(machine({ ram: 2048, off: true }, { tall: 132 }))}<p>自己定配置<b class="go">调一调 →</b></p></a>
  </nav>
);

const KIND = { cut: '降价', restock: '补货', new: '上新', best: '同档最低' } as const;
function Today({ items, rates }: { items: Highlight[]; rates: Rates }) {
  return (
    <section class="today" aria-labelledby="today">
      <header><h2 id="today" title="近 24 小时的真实变动，和同地区同内存里明显更便宜的一档">今日值得看</h2><a href="/changes">全部降价补货 →</a></header>
      <ul>
        {items.map(({ kind, deal, plan, why, at }) => (
          <li>
            <h3><span class={`event ${kind}`}>{KIND[kind]}</span><a class="primary-link" href={`/deals/${deal.slug}?plan=${plan.id}`} title={deal.title}>{deal.provider_name}</a>
              <b title={`实付 ${money(plan.price_cents, plan.currency)} / ${CYCLES[plan.cycle].label}`}>¥{Math.round(annualCny(plan, rates))}<i>/年</i></b></h3>
            <p title={why}>{kind === 'best' ? why : <>{why} · {deal.title}</>}{at && <time datetime={new Date(at * 1000).toISOString()}> · {ago(at)}</time>}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

type Option = [value: string | number, label: string];
/** 搜索框写出来的数值不一定在选项里，补一个，免得一提交就丢了 */
const withCurrent = (options: Option[], value: number, label: (n: number) => string): Option[] =>
  !value || options.some(([v]) => v === value) ? options : [...options, [value, label(value)] as Option].sort((a, b) => Number(a[0]) - Number(b[0]));
const Select = ({ label, name, value, any, options }: { label: string; name: string; value: string | number; any: string; options: Option[] }) => (
  <label class={value ? 'pull on' : 'pull'}>
    <span>{label}</span>
    <select name={name} data-submit>
      <option value="">{any}</option>
      {options.map(([v, t]) => <option value={v} selected={String(v) === String(value)}>{t}</option>)}
    </select>
  </label>
);

/** 常用条件直接铺开，点一下就筛 */
const Pills = ({ label, name, value, options }: { label: string; name: string; value: string | number; options: Option[] }) => (
  <fieldset class="pills">
    <legend>{label}</legend>
    {([['', '不限'], ...options] as Option[]).map(([v, t]) => <label><input type="radio" name={name} value={v} checked={String(v) === String(value || '')} data-submit /><span>{t}</span></label>)}
  </fieldset>
);

function FilterBar({ f, shops, regions, count, active }: { f: Filters; shops: Map<string, string>; regions: Option[]; count: number; active: number }) {
  const steps = (list: number[], label: (n: number) => string): Option[] => list.map((n) => [n, label(n)]);
  const pick = (name: 'ram' | 'cap' | 'cpu' | 'disk' | 'tb' | 'port', list: number[], label: (n: number) => string) => withCurrent(steps(list, label), f[name], label);
  return (
    <div id="filters" class="filters" role="group" aria-label="筛选">
      <div class="sheet-head"><strong>筛选</strong>{active > 0 && <a class="reset" href="/">清空</a>}<button type="button" class="tool" data-close-filters aria-label="关闭筛选"><Icon id="close" /></button></div>
      <div class="filters-scroll">
        <div class="switches">
          <label class="toggle"><input type="checkbox" name="stock" value="1" checked={f.stock} data-submit /><span>只看有货</span></label>
          <label class="toggle"><input type="checkbox" name="same" value="1" checked={f.same} data-submit /><span>续费同价</span></label>
          <label class="toggle"><input type="checkbox" name="fresh" value="1" checked={f.fresh} data-submit /><span>7 天内核过价</span></label>
        </div>
        <Pills label="地区" name="region" value={f.region} options={!f.region || regions.some(([k]) => k === f.region) ? regions : [...regions, [f.region, REGIONS[f.region]]]} />
        <Pills label="每年预算" name="cap" value={f.cap} options={pick('cap', [100, 200, 300, 500, 1000], (n) => `≤ ¥${n}`)} />
        <Pills label="内存" name="ram" value={f.ram} options={pick('ram', [0.5, 1, 2, 4, 8, 16], ramLabel)} />
        <div class="pulls">
        <Select label="线路" name="route" value={f.route} any="全部线路" options={Object.entries(ROUTES)} />
        <Select label="付款周期" name="cycle" value={f.cycle} any="周期不限" options={[['yearly', '年付或多年付'], ['monthly', '月、季或半年付']]} />
        <Select label="核心" name="cpu" value={f.cpu} any="核心不限" options={pick('cpu', [1, 2, 4, 8, 16], (n) => `${n} 核起`)} />
        <Select label="硬盘" name="disk" value={f.disk} any="硬盘不限" options={pick('disk', [20, 40, 100, 200, 500], (n) => `${n}G 起`)} />
        <Select label="月流量" name="tb" value={f.tb} any="流量不限" options={pick('tb', [1, 2, 5, 10, UNLIMITED_TB], (n) => (n >= UNLIMITED_TB ? '不限流量' : `${n}T 起`))} />
        <Select label="带宽" name="port" value={f.port} any="带宽不限" options={pick('port', [100, 500, 1000, 2500, 10000], (n) => `${port(n)} 起`)} />
        <Select label="商家" name="provider" value={f.provider} any="全部商家" options={[...shops].sort((a, b) => a[1].localeCompare(b[1], 'zh'))} />
        </div>
      </div>
      <div class="sheet-foot">{active > 0 && <a class="btn ghost" href="/">清空</a>}<button class="btn" id="apply">查看 {count} 款</button></div>
    </div>
  );
}

/** 没有结果时，告诉用户去掉哪个条件能找到东西 */
function Empty({ deals, f, rates, active }: { deals: Deal[]; f: Filters; rates: Rates; active: ReturnType<typeof activeFilters> }) {
  if (!deals.length) return <div class="empty"><h2>还没有套餐数据</h2><p>先运行一次采集，或到后台录入。</p></div>;
  // 搜的字哪儿都没有，先不管它，看其余条件够不够、哪个卡住了
  const lost = f.q && !cityIn(f.q) && !applyFilters(deals, { ...parseFilters({}), q: f.q }, rates).length ? f.q : '', base = lost ? { ...f, q: '' } : f;
  const rest = lost && active.length > 1 ? applyFilters(deals, base, rates).length : 0;
  const ways = rest ? [] : active.filter((t) => !(lost && 'q' in t.off)).map((t) => ({ ...t, off: { ...(lost && { q: '' }), ...t.off }, n: applyFilters(deals, { ...base, ...t.off }, rates).length })).filter((t) => t.n > 0).sort((a, b) => b.n - a.n).slice(0, 4);
  // 商家没写明城市时，按城市搜不到，改看所在地区。地区已经选了就只去掉城市
  const hit = cityIn(f.q), wide = hit && { ...f, q: f.q.replace(hit.city, ' ').replace(/\s+/g, ' ').trim(), region: f.region || hit.region };
  const near = wide ? applyFilters(deals, wide, rates).length : 0;
  return (
    <div class="empty">
      <Claw empty />
      <h2>没有找到符合的</h2>
      {lost && <p>名称、地区和线路里都没有“{lost}”。可以这样搜：<a class="chip" rel="nofollow" href={`/find?q=${encodeURIComponent('日本 2G 每年300以内')}`}>日本 2G 每年300以内</a></p>}
      {rest > 0 && <p>不管这几个字，其余条件都满足的有：<a class="chip" rel="nofollow" href={href(base)}>看这 <i>{rest}</i> 款</a></p>}
      {!(lost && !ways.length) && <p>{ways.length && active.length > 1 ? lost ? '其余条件也没有同时满足的，去掉其中一个试试：' : '没有同时满足这些条件的套餐，去掉其中一个试试：' : f.same ? '目前还没有核实过续费同价的套餐。续费规则需要逐家查证，没查到的都写“续费待确认”。' : '没有符合条件的套餐。'}</p>}
      {hit && wide && near > 0 && <p>按“{hit.city}”没有找到，很多套餐只写了国家。<a class="chip" rel="nofollow" href={href(wide)}>看{REGIONS[wide.region as keyof typeof REGIONS]}的 <i>{near}</i></a></p>}
      {ways.length > 0 && active.length > 1 && <div class="row chips">{ways.map((t) => <a class="chip" rel="nofollow" href={href(f, t.off)}>去掉 {t.label} <i>{t.n}</i></a>)}</div>}
      <div class="row"><a class="btn" href="/">看全部套餐</a><a class="btn ghost" href="/catch">不知道选什么，帮我选</a></div>
    </div>
  );
}

const STEPS = [100, 200, 300, 500, 1000, 2000, 5000];
/** 按低价排时，每进入一个新的价位就插一行标题。只有一段，或者总共不到 24 款时不插，免得每段只有一两张卡片 */
export function priceBands(all: Match[], shown: Match[], rates: Rates, monthly = false): Map<number, string> | undefined {
  const cuts = monthly ? STEPS.map((n) => n / 10) : STEPS;
  const at = (m: Match) => (m.plan.stock === 'out_of_stock' ? -2 : m.plan.stock === 'unknown' ? -1 : cuts.filter((c) => annualCny(m.plan, rates) / (monthly ? 12 : 1) > c).length);
  const name = (i: number) => (i === -2 ? '缺货' : i === -1 ? '库存不明，点进官网看' : i === 0 ? `¥${cuts[0]} 以内` : i === cuts.length ? `¥${cuts.at(-1)} 以上` : `¥${cuts[i - 1]} – ${cuts[i]}`);
  const count = Map.groupBy(all, at);
  if (count.size < 2 || all.length < 24) return undefined;
  const out = new Map<number, string>();
  shown.forEach((m, i) => { if (!i || at(m) !== at(shown[i - 1]!)) out.set(m.plan.id, `${at(m) < 0 ? '' : monthly ? '每月 ' : '每年 '}${name(at(m))} · ${count.get(at(m))!.length} 款`); });
  return out;
}

export function Home({ deals, matches, f, rates, landing }: { deals: Deal[]; matches: Match[]; f: Filters; rates: Rates; landing?: { name: string; note?: string } }) {
  const { shops, total, count, updated, picks, best, regions, presets } = overview(deals, rates);
  const pages = Math.max(1, Math.ceil(matches.length / 48)), page = Math.min(f.page, pages);
  const items = matches.slice((page - 1) * 48, page * 48);
  const active = activeFilters(f, shops);
  const filterLink = href({ ...f, view: '', sort: 'price', monthly: false }, {}, false);
  const here = href({ ...f, view: '', monthly: false, sort: 'price' });
  const plain = !active.length && page === 1;
  const later = undecided(deals, f, rates);
  const halted = updated > 0 && updated < now() - 86400;
  const toggle = (name: 'view' | 'unit', value: string, label: unknown, on: boolean, to: Partial<Filters>, title?: string) => (
    <a rel="nofollow" role="button" href={href(f, { ...to, page })} data-set={name} data-value={value} aria-pressed={on ? 'true' : 'false'} title={title} aria-label={title}>{label}</a>
  );
  return (
    <main id="main" class={landing ? "home market landing" : "home market"}>
      <form class="market-form" method="get" action="/find" id="search-form">
        <div class="mast">
          <div>
            <h1>{landing ? `${landing.name} VPS 比价` : '海外 VPS 比价'}</h1>
            <p class="lead">{landing?.note ?? '买之前比一比，续费之前再看一眼。'}</p>
            <div class="search-box">
              <Icon id="search" />
              <input type="search" name="q" aria-label="搜索套餐" value={f.q} placeholder="说说你要什么，例如 日本 2G 每月30元" maxlength={60} data-hotkey enterkeyhint="search" />
              <kbd aria-hidden="true">/</kbd>
              <button class="btn">搜索</button>
            </div>
          </div>
          {plain && !landing && <nav class="starts" aria-label="从哪里开始">
            <a href="/catch">不知道选哪台？<b>帮我选</b></a><a href="/tools">看到一条促销？<b>查值不值</b></a><a href="/guide">第一次买？<b>先看入门</b></a>
          </nav>}
        </div>
        {presets.length > 0 && matches.length > 0 && <Shelf presets={presets} here={here} rates={rates} />}
        {halted && <p class="notice warn">最近一次核验是 {ago(updated)}（北京时间 {beijingTime(updated)}），价格和库存可能已经变了，下单前请到官网确认。</p>}
        {plain && !landing && picks.length > 0 && <Today items={picks} rates={rates} />}

        <div class="toolbar">
          <button type="button" class="chip open-filters" id="expand" aria-expanded="false" aria-controls="filters"><Icon id="filter" size={16} />筛选{active.length > 0 && <i>{active.length}</i>}</button>
          <FilterBar f={f} shops={shops} regions={regions} count={matches.length} active={active.length} />
          <div class="display">
            <select name="sort" aria-label="排序" data-submit>
              {Object.entries({ price: '低价优先', new: '最新收录', checked: '最近核验' }).map(([k, v]) => <option value={k} selected={f.sort === k}>{v}</option>)}
            </select>
            <div class="seg" role="group" aria-label="折合单位">
              {toggle('unit', 'year', '年价', !f.monthly, { monthly: false }, '折合年价')}
              {toggle('unit', 'month', '月价', f.monthly, { monthly: true }, '折合月价')}
            </div>
            <div class="seg" role="group" aria-label="展示方式">
              {toggle('view', 'cards', <Icon id="grid" size={16} />, f.view === '' || f.view === 'cards', { view: 'cards' }, '卡片')}
              {toggle('view', 'list', <Icon id="rows" size={16} />, f.view === 'list', { view: 'list' }, '列表')}
              {toggle('view', 'wall', <Icon id="wall" size={16} />, f.view === 'wall', { view: 'wall' }, '货架')}
            </div>
          </div>
        </div>
        {f.budget && <input type="hidden" name="budget" value={f.budget} />}
        {f.view && <input type="hidden" name="view" value={f.view} />}
        {f.monthly && <input type="hidden" name="monthly" value="1" />}
      </form>

      <h2 class="sr-only">套餐列表</h2>
      <div class="results">
        <p><strong>{matches.length} 款</strong>{plain ? <span>{shops.size} 家商家，<span class="wide">{total} 档配置，</span>{count} 档可下单{updated > 0 && <span class="wide">，{ago(updated)}更新</span>}</span> : <span>每款显示满足条件的最低价</span>}</p><Key />
        {later && later.matches.length > 0 && <p class="elsewhere muted">另有 {later.matches.length} 款下单时才选机房，没有算进来：{[...new Set(later.matches.map((m) => m.deal.provider_name))].slice(0, 4).join('、')}。<a rel="nofollow" href={href(later.filters)}>去看看有没有{later.area}</a></p>}
        {active.length > 0 && (
          <div class="tokens">
            {active.map((t) => <a class="token" rel="nofollow" href={href(f, t.off)} aria-label={`去掉条件 ${t.label}`}>{t.label}<Icon id="close" size={12} /></a>)}
            {active.length > 1 && <a class="clear" href="/">全部清除</a>}
            <button type="button" class="watch" data-watch={filterLink} data-label={active.map((t) => t.label).join(' · ')}>＋ 保存条件</button>
          </div>
        )}
      </div>
      {items.length ? <DealCards items={items} rates={rates} best={best} bands={f.sort === 'price' ? priceBands(matches, items, rates, f.monthly) : undefined} /> : <Empty deals={deals} f={f} rates={rates} active={active} />}
      {pages > 1 && (
        <nav class="pager" aria-label="分页">
          {page > 1 ? <a class="btn ghost" href={href(f, { page: page - 1 })}>上一页</a> : <span />}
          <span class="muted">第 {page} / {pages} 页</span>
          {page < pages ? <a class="btn ghost" href={href(f, { page: page + 1 })}>下一页</a> : <span />}
        </nav>
      )}
    </main>
  );
}
