import { Hono, type Context } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import { admin } from './admin';
import { refreshDemo } from './demo';
import { floorHistory, getDeal, isLive, loadSnapshot, logRun, planEvents, providerFacts, providers, quoteHistory, recentChanges, type Deal, type Plan, type Snapshot } from './db';
import type { AppEnv, Env } from './env';
import { importBatch, parseBatch, parseProfiles, parseReports, saveProfiles, saveReports } from './import';
import { recordFloors, runJob, type JobName } from './jobs';
import { passwordMatches } from './lib/auth';
import { activeFilters, applyFilters, href, parseFilters, variants } from './lib/filter';
import { searchFilters } from './lib/search';
import { arrivals } from './lib/highlights';
import { CYCLES, REGIONS, ROUTES, ROUTE_NOTES, isKey, type Route } from './lib/dict';
import { beijingDay, beijingTime, freshness, now } from './lib/format';
import { Layout } from './views/layout';
import { alternatives, breakeven } from './lib/similar';
import { Build } from './views/build';
import { DealPage } from './views/deal';
import { ProviderPage, Providers, summarize } from './views/provider';
import { buyTarget, cpuRam, disk } from './views/parts';
import { CHANGE_TYPES, Changes, Guide, Message } from './views/public';
import { Learn, Sources } from './views/learn';

import { MarketMap } from './views/chart';
import { Catch } from './views/catch';
import { Flock } from './views/flock';
import { Remaining } from './views/remaining';
import { levels, standing, strength } from './lib/market';
import { Compare, Rankings, Nest, Tools } from './views/decision';
import { changesFeed, watched, watchFeed } from './lib/watch';
import { annualCny, money, toCny } from './lib/format';
import { evaluate, readQuote, yearOf } from './lib/valuation';
import { Home } from './views/market';
type C = Context<AppEnv>;
const app = new Hono<AppEnv>();
// 在处理后台、导入和前台缓存之前统一协议。本地开发默认不启用。
app.use(async (c, next) => {
  if (c.env.FORCE_HTTPS === '1' && c.req.url.startsWith('http:')) {
    return c.redirect(c.req.url.replace(/^http:/, 'https:'), 308);
  }
  return next();
});
app.use((c, next) => secureHeaders({
  contentSecurityPolicy: {
    defaultSrc: ["'self'"],
    // 只有开了访问统计，才放行 Cloudflare 的统计脚本。后台一律不放行
    ...(c.env.ANALYTICS_TOKEN && !/^\/admin(\/|$)/.test(c.req.path) && { scriptSrc: ["'self'", 'https://static.cloudflareinsights.com'], connectSrc: ["'self'", 'https://cloudflareinsights.com'] }),
    imgSrc: ["'self'", 'data:'], objectSrc: ["'none'"], baseUri: ["'none'"], frameAncestors: ["'none'"], formAction: ["'self'"],
  },
  referrerPolicy: 'strict-origin-when-cross-origin',
})(c, next));
app.use(async (c, next) => {
  if (c.env.DEMO_MODE !== '1') return next();
  c.header('X-Robots-Tag', 'noindex');
  // /mcp 虽然用 POST，但只查询公开数据
  if ((!['GET', 'HEAD'].includes(c.req.method) && c.req.path !== '/mcp') || /^\/(admin|go)(\/|$)/.test(c.req.path)) {
    return c.text('演示站未开放此功能', 404);
  }
  if (c.req.path === '/robots.txt') return c.text('User-agent: *\nDisallow: /\n');
  return next();
});
app.route('/admin', admin);

const isLocal = (c: C) => ['localhost', '127.0.0.1'].includes(new URL(c.req.url).hostname);
/** 全部在售套餐。内存里留一份，每分钟问一次数据库有没有变，没变就接着用。只读，不要改里面的内容 */
let cached: { at: number; data: Snapshot } | null = null;
async function snapshot(c: C) {
  const data = await readSnapshot(c);
  // 手工录入的购买链接也可能带返佣参数，一并算上
  c.set('affiliate', data.deals.some((d) => d.aff_template || d.aff_url || d.plans.some((p) => !p.ext_id && p.url)));
  return data;
}
async function readSnapshot(c: C) {
  // 本地开发时常手动换数据库，不留内存
  if (isLocal(c)) return loadSnapshot(c.env.DB);
  if (cached && Date.now() - cached.at < 60_000) return cached.data;
  try {
    const data = await loadSnapshot(c.env.DB, cached?.data);
    cached = { at: Date.now(), data };
    return data;
  } catch (e) {
    // 数据库暂时读不到，手上还有旧数据就先用着，页面上会注明
    if (!cached) throw e;
    console.error(e);
    c.set('offline', cached.at);
    return cached.data;
  }
}

/** 前台页面缓存 5 分钟，后台改动最多约 6 分钟后在前台看到。本地开发不缓存。 */
app.use(async (c, next) => {
  const url = new URL(c.req.url);
  if (c.req.method !== 'GET' || url.pathname.startsWith('/go/') || url.pathname.startsWith('/admin') || isLocal(c)) return next();
  const cache = caches.default;
  // 推广参数不影响内容，去掉并排好顺序再当缓存的钥匙，同一页只存一份
  for (const k of [...url.searchParams.keys()]) if (/^(utm_\w+|fbclid|gclid|msclkid|yclid|_ga|spm)$/.test(k)) url.searchParams.delete(k);
  url.searchParams.sort();
  const hit = await cache.match(url.href);
  if (hit) return new Response(hit.body, hit);
  await next();
  if (c.res.status === 200 && !c.get('offline')) {
    c.header('Cache-Control', 'public, max-age=0, s-maxage=300');
    c.executionCtx.waitUntil(cache.put(url.href, c.res.clone()));
  }
});

const render = (c: C, meta: { title?: string; description?: string; noindex?: boolean; data?: object; view?: string; unit?: string; play?: boolean }, body: unknown, status: 200 | 404 | 500 = 200) => {
  const { origin, pathname } = new URL(c.req.url);
  return c.html(`<!DOCTYPE html>${<Layout demo={c.env.DEMO_MODE === '1'} site={c.env.SITE_NAME} path={pathname} canonical={status === 200 && !meta.noindex ? origin + pathname : undefined} noindex={status !== 200} offline={c.get('offline')} affiliate={c.get('affiliate')} analytics={c.env.ANALYTICS_TOKEN} {...meta}>{body as never}</Layout>}`, status);
};
const none = parseFilters({});
/** 给搜索引擎看的价格信息。只写近 7 天核验过、确认有货的档位，没有就不写 */
function offerData(deal: Deal, origin: string): object | undefined {
  const plans = isLive(deal) ? deal.plans.filter((p) => p.stock === 'in_stock' && freshness(p.checked_at) === 'fresh') : [];
  const currency = plans[0]?.currency;
  const prices = plans.filter((p) => p.currency === currency).map((p) => p.price_cents / 100);
  if (!currency) return undefined;
  return {
    '@context': 'https://schema.org', '@type': 'Product', name: `${deal.provider_name} ${deal.title}`, url: `${origin}/deals/${deal.slug}`, brand: { '@type': 'Brand', name: deal.provider_name },
    offers: { '@type': 'AggregateOffer', priceCurrency: currency, lowPrice: Math.min(...prices), highPrice: Math.max(...prices), offerCount: prices.length, availability: 'https://schema.org/InStock' },
  };
}

app.get('/compare', async c => {
  const ids = [...new Set((c.req.query('ids')??'').split(',').map(Number).filter(n=>Number.isSafeInteger(n)&&n>0))].slice(0,4);
  return render(c,{title:'套餐对比',noindex:true},<Compare {...await snapshot(c)} ids={ids}/>);
});
app.get('/nest',async c=>render(c,{title:'我的 VPS',noindex:true},<Nest rates={(await snapshot(c)).rates}/>));
app.get('/rank',async c=>render(c,{title:'VPS 低价榜',noindex:!!c.req.query('tab')},<Rankings {...await snapshot(c)} tab={c.req.query('tab')??''}/>));
app.get('/tools',async c=>render(c,{title:'这个 VPS 报价值不值',description:'把促销文贴进来，和同地区、同配置的在售 VPS 比价，看是偏低、正常还是偏高。',noindex:!!c.req.query('price')},<Tools {...await snapshot(c)} q={c.req.query()}/>));
app.get('/remaining',async c=>render(c,{title:'二手 VPS 值多少',description:'按剩下的天数算一台 VPS 还值多少钱，看转让价是溢价还是折价。',noindex:Object.keys(c.req.query()).length>0},<Remaining rates={(await snapshot(c)).rates} origin={new URL(c.req.url).origin} q={c.req.query()}/>));
app.get('/map',async c=>render(c,{title:'VPS 价格分布',description:'把在售 VPS 按内存和折合年价画成一张图，看清每档内存的最低价和谁最便宜。',noindex:Object.keys(c.req.query()).length>0,play:true},<MarketMap {...await snapshot(c)} q={c.req.query()} past={await floorHistory(c.env.DB, isKey(REGIONS, c.req.query('region')) ? c.req.query('region')! : '')}/>));
app.get('/catch',async c=>render(c,{title:'按用途选 VPS',description:'按用途、宽带和预算挑 VPS，给出三台并说明理由，还能玩一把抓娃娃机。',noindex:Object.keys(c.req.query()).length>0,play:true},<Catch {...await snapshot(c)} q={c.req.query()}/>));
app.get('/build',async c=>render(c,{title:'按配置选 VPS',description:'拖动滑块选内存、核心、硬盘和流量，当场看到收录报价里的最低价，以及每一项再加一点要多花多少。',noindex:Object.keys(c.req.query()).length>0,play:true},<Build {...await snapshot(c)} q={c.req.query()}/>));
app.get('/flock',async c=>render(c,{title:'多地各买一台 VPS',description:'香港、日本、美西各来一台，分散在不同商家，算出一年最少要花多少。',noindex:Object.keys(c.req.query()).length>0,play:true},<Flock {...await snapshot(c)} areas={c.req.queries('r')??[]} lineKey={c.req.query('line')}/>));
/** 给 AI 助手用的 MCP 接口。用到时才加载，不影响普通页面 */
app.all('/mcp',async c=>{
  if(c.req.method!=='POST')return c.text('这是给 AI 助手用的 MCP 地址，用法见 /guide#ai',405,{Allow:'POST'});
  if(c.env.MCP_LIMIT && !(await c.env.MCP_LIMIT.limit({key:c.req.header('cf-connecting-ip')??'local'})).success)
    return c.json({jsonrpc:'2.0',id:null,error:{code:-32000,message:'问得太快了，请一分钟后再试'}},429,{'Retry-After':'60'});
  const [{serveMcp},data]=await Promise.all([import('./mcp'),snapshot(c)]);
  return serveMcp(c.req.raw,data,c.env.SITE_NAME,c.env.DB);
});
app.get('/watch.rss',async c=>{
  const {deals,rates}=await snapshot(c);
  return c.body(await watchFeed(c.env.DB,deals,rates,new URL(c.req.url)),200,{'Content-Type':'application/rss+xml; charset=UTF-8'});
});
// 只提供公开的候选报价。账本金额、机器名称和到期日不发给服务器。
app.get('/api/alternatives', async c=>{
  const {deals,rates}=await snapshot(c);
  return c.json(watched(deals,rates,{}).map(({deal:d,plan:p})=>{
    const renewal=p.renewal_cents ?? (d.renewal==='same'?p.price_cents:null);
    return {
      deal:d.id, id:p.id, slug:d.slug, title:d.provider_name+' · '+d.title, regions:d.regions,
      months:12/CYCLES[p.cycle].perYear, first:toCny(p.price_cents,p.currency,rates), setup:toCny(p.setup_cents??0,p.currency,rates),
      payment:money(p.price_cents,p.currency)+'/'+CYCLES[p.cycle].label,
      renewal:renewal==null?null:toCny(renewal,p.currency,rates), increase:d.renewal==='higher',
      ram:p.ram_mb==null?null:p.ram_mb/1024, cpu:p.cpu, disk:p.disk_gb,
    };
  }));
});
/** “我的 VPS”里保存的条件，一次查完。每个 q 是一组条件的查询字符串，按顺序返回 */
app.get('/api/watch',async c=>{
  const {deals,rates}=await snapshot(c);
  return c.json((c.req.queries('q')??[]).slice(0,20).map(q=>{
    const items=watched(deals,rates,Object.fromEntries(new URLSearchParams(q)));
    return {count:items.length, best:items[0]?annualCny(items[0].plan,rates):null, price:items[0]?money(items[0].plan.price_cents,items[0].plan.currency):null};
  }));
});

/** 筛选面板改动时，先告诉用户会剩几款 */
app.get('/api/count', async (c) => {
  const { deals, rates } = await snapshot(c);
  const f = searchFilters(parseFilters(c.req.query()), rates), list = applyFilters(deals, f, rates);
  if (!f.q && !c.req.query('q')) return c.json({ count: list.length });
  // 在搜索框里打字时，顺便说明识别出了什么，并给出最便宜的三款
  return c.json({
    count: list.length, labels: activeFilters(f, new Map()).map((t) => t.label),
    top: list.slice(0, 3).map(({ deal: d, plan: p }) => ({ name: d.provider_name, title: d.title, spec: [cpuRam(p), disk(p)].filter(Boolean).join(' · '), year: Math.round(annualCny(p, rates)), out: p.stock === 'out_of_stock', url: `/deals/${d.slug}?plan=${p.id}` })),
  });
});
/** “我的收藏”取最新报价。只返回公开信息 */
app.get('/api/plans', async (c) => {
  const ids = new Set((c.req.query('ids') ?? '').split(',').slice(0, 100).map(Number));
  const { deals, rates } = await snapshot(c);
  return c.json(deals.flatMap((d) => d.plans.filter((p) => ids.has(p.id)).map((p) => ({
    id: p.id, slug: d.slug, cents: p.price_cents, currency: p.currency, cycle: p.cycle, price: `${money(p.price_cents, p.currency)}/${CYCLES[p.cycle].label}`,
    year: annualCny(p, rates), stock: freshness(p.checked_at) === 'fresh' ? p.stock : 'unknown', checked_at: p.checked_at,
  }))));
});

/** 促销文里认出的几档报价，一次估完。每个 o 是一档的查询字符串，按顺序返回，不合理的返回 null */
app.get('/api/worth', async (c) => {
  const { deals, rates } = await snapshot(c);
  return c.json((c.req.queries('o') ?? []).slice(0, 24).map((o) => {
    const offer = readQuote(Object.fromEntries(new URLSearchParams(o)));
    if (!offer.valid) return null;
    const year = yearOf(offer, rates), r = evaluate(deals, { ...offer, year }, rates);
    return { year, verdict: r.verdict, label: { thin: '可比的太少', low: '偏低', fair: '正常', high: '偏高' }[r.verdict], total: r.all.length, below: r.below };
  }));
});

app.get('/find', async c => c.redirect(href(searchFilters(parseFilters(c.req.query()), (await snapshot(c)).rates))));
app.get('/', async (c) => {
  const f = parseFilters(c.req.query());
  const { deals, rates } = await snapshot(c);
  return render(c, { description: '海外 VPS 优惠汇总，按价格、地区和线路筛选，每一档都标出上次核验时间。', noindex: Object.keys(c.req.query()).length > 0, view: f.view, unit: f.monthly ? 'month' : '' },
    <Home deals={deals} matches={applyFilters(deals, f, rates)} f={f} rates={rates} />);
});

/** 按地区或线路的独立页面，例如 /vps/hongkong、/vps/cn2gia */
app.get('/vps/:key', async (c) => {
  const key = c.req.param('key');
  const f = isKey(REGIONS, key) ? parseFilters({ region: key }) : isKey(ROUTES, key) ? parseFilters({ route: key }) : null;
  if (!f) return c.notFound();
  const { deals, rates } = await snapshot(c);
  const matches = applyFilters(deals, f, rates);
  if (!matches.length) return c.notFound();
  const name = f.region ? REGIONS[f.region] : ROUTES[f.route as Route];
  return render(c, { title: `${name} VPS 比价`, description: `${matches.length} 款 ${name} VPS 的配置、价格和库存，折算成每月人民币后从低到高排列。` },
    <Home deals={deals} matches={matches} f={f} rates={rates} landing={{ name, note: f.route ? ROUTE_NOTES[f.route] : undefined }} />);
});

/** 全站降价和补货，给 RSS 阅读器订阅。涨价和上新不发 */
app.get('/changes.rss', async (c) => c.body(changesFeed(await recentChanges(c.env.DB), new URL(c.req.url).origin, c.env.SITE_NAME), 200, { 'Content-Type': 'application/rss+xml; charset=UTF-8' }));
app.get('/changes', async (c) => {
  const type = c.req.query('type');
  const [events, { deals }] = await Promise.all([recentChanges(c.env.DB), snapshot(c)]);
  const added = arrivals(deals, now() - 30 * 86400).filter((x) => x.plan.stock !== 'out_of_stock').map(({ deal: d, plan: p, at }) => ({
    plan_id: p.id, kind: 'new' as const, old_cents: p.price_cents, new_cents: p.price_cents, at, currency: p.currency, cycle: p.cycle, stock: p.stock, plan: p.name,
    deal_id: d.id, slug: d.slug, title: d.title, provider_name: d.provider_name, provider_slug: d.provider_slug,
  }));
  return render(c, { title: 'VPS 降价、补货和上新', description: '近 30 天海外 VPS 的降价、补货、上新和涨价记录，数据来自商家官网。', noindex: type != null },
    <Changes deals={deals} list={[...events, ...added].sort((a, b) => b.at - a.at)} type={isKey(CHANGE_TYPES, type) ? type : ''} />);
});

app.get('/deals/:slug', async (c) => {
  const slug = c.req.param('slug');
  const { deals, rates } = await snapshot(c);
  const deal = deals.find((d) => d.slug === slug) ?? await getDeal(c.env.DB, 'slug', slug);
  if (!deal || deal.status === 'draft' || deal.plans.length === 0) return c.notFound();
  const selected = Number(c.req.query('plan')) || 0;
  const best = variants(deal.plans, rates)[0]![0]!;
  const chosen = deal.plans.find((p) => p.id === selected) ?? best;
  const [history, events, facts] = await Promise.all([quoteHistory(c.env.DB, deal.id), planEvents(c.env.DB, chosen.id), providerFacts(c.env.DB, deal.provider_id)]);
  const name = `${deal.provider_name} ${deal.title}`;
  return render(c, { title: `${name} 价格与配置`, description: `${name}，${[cpuRam(best), disk(best)].filter(Boolean).join('、')}，${money(best.price_cents, best.currency)}/${CYCLES[best.cycle].label}起，共 ${deal.plans.length} 个报价。查看价格记录、补货、续费和同配置更便宜的套餐。`, data: offerData(deal, new URL(c.req.url).origin) },
    <DealPage deal={deal} live={isLive(deal)} rates={rates} selected={selected} chosen={chosen} quotes={history.get(chosen.id) ?? []} events={events} facts={facts} others={alternatives(deals, deal, chosen, rates)} limit={breakeven(deals, deal, chosen, rates)} at={standing(deals, deal, chosen, rates)} power={strength(deals, chosen, rates)} />);
});

app.get('/providers', async (c) => {
  const [all, { deals, rates }] = await Promise.all([providers(c.env.DB), snapshot(c)]);
  const mine = Map.groupBy(deals, (d) => d.provider_id);
  // 还没有任何公开优惠的商家多半是草稿里带出来的，不对外展示
  const list = all.filter((p) => mine.has(p.id) || p.summary).map((provider) => ({ provider, info: summarize(mine.get(provider.id) ?? [], rates) }));
  return render(c, { title: 'VPS 商家', description: `${list.length} 家海外 VPS 商家的机房、线路、最低价、退款和付款方式。` }, <Providers list={list} />);
});
app.get('/providers/:slug', async (c) => {
  const provider = (await providers(c.env.DB)).find((p) => p.slug === c.req.param('slug'));
  if (!provider) return c.notFound();
  const [{ deals, rates }, facts, changes] = await Promise.all([snapshot(c), providerFacts(c.env.DB, provider.id), recentChanges(c.env.DB, provider.id)]);
  const mine = deals.filter((d) => d.provider_id === provider.id);
  if (!mine.length && !provider.summary) return c.notFound();
  const info = summarize(mine, rates), places = info.regions.slice(0, 4).map(([r]) => REGIONS[r]).join('、');
  const description = `${provider.name}${info.cheapest ? ` ${money(info.cheapest.price_cents, info.cheapest.currency)}/${CYCLES[info.cheapest.cycle].label}起` : ''}，${places ? `机房在${places}，` : ''}共 ${info.plans} 个报价。查看退款规则、付款方式、价格和库存变动。`;
  return render(c, { title: `${provider.name} 套餐、退款和付款方式`, description }, <ProviderPage provider={provider} matches={applyFilters(mine, none, rates)} info={info} facts={facts} changes={changes} deals={mine} rates={rates} level={levels(deals, provider.id, rates)} />);
});

app.get('/learn', async (c) => render(c, { title: 'VPS 参数和名词', description: '内存、硬盘、流量、带宽、线路分别是什么意思，建站、跑 Docker、备份、开服要多大配置，附当前最低价。' }, <Learn {...await snapshot(c)} />));
app.get('/sources', async (c) => render(c, { title: '数据从哪来', description: '本站的 VPS 报价怎么读取、怎么核对、多久更新，哪些商家不收录。' }, <Sources {...await snapshot(c)} />));

app.get('/guide', async (c) => {
  const { deals, rates } = await snapshot(c);
  return render(c, { title: '第一次买 VPS 怎么选', description: '四步买到合适的 VPS：想好用途，看宽带线路，付钱前核对五件事，买完当天做三件事。' }, <Guide rates={rates} origin={new URL(c.req.url).origin} routes={new Set(deals.flatMap((d) => d.routes.map((r) => `/vps/${r}`)))} />);
});

app.get('/go/:id{[0-9]+}', async (c) => {
  const plan = await c.env.DB.prepare('SELECT * FROM plans WHERE id = ?').bind(Number(c.req.param('id'))).first<Plan>();
  const deal = plan && (await getDeal(c.env.DB, 'id', plan.deal_id));
  const target = deal && isLive(deal) && buyTarget(deal, plan);
  if (!target) return c.notFound();
  // 只记真人点的。浏览器在用户点击时会带这个标记，爬虫逐个打开跳转链接时没有
  if (c.req.header('sec-fetch-user') === '?1') c.executionCtx.waitUntil(c.env.DB.prepare('INSERT INTO clicks VALUES (?, ?, ?, 1) ON CONFLICT (day, plan_id) DO UPDATE SET n = n + 1').bind(beijingDay(), deal.id, plan.id).run());
  c.header('X-Robots-Tag', 'noindex');
  c.header('Cache-Control', 'no-store');
  return c.redirect(target, 302);
});

const crawlerOnly = async (c: C, next: () => Promise<void>) => {
  const token = c.req.header('authorization')?.replace(/^Bearer /, '');
  if (!c.env.IMPORT_TOKEN || !token || !(await passwordMatches(token, c.env.IMPORT_TOKEN))) return c.json({ error: '密钥不对' }, 401);
  await next();
};
/** 抓取结束后，每家商家的成败、耗时一次发过来 */
app.post('/api/crawls', crawlerOnly, async (c) => {
  let reports;
  try { reports = parseReports(await c.req.json()); } catch (e) { return c.json({ error: e instanceof Error ? e.message : '格式不对' }, 400); }
  await saveReports(c.env.DB, reports);
  return c.json({ message: `已记录 ${reports.length} 家的抓取结果` });
});
app.post('/api/profiles', crawlerOnly, async (c) => {
  let profiles;
  try { profiles = parseProfiles(await c.req.json()); } catch (e) { return c.json({ error: e instanceof Error ? e.message : '格式不对' }, 400); }
  return c.json({ message: `商家资料：更新 ${await saveProfiles(c.env.DB, profiles)} 条` });
});
/** 抓取程序（collector/crawl.mjs）把商家官网的数据发到这里，每次一家 */
app.post('/api/import', crawlerOnly, async (c) => {
  const body = await c.req.text();
  if (body.length > 1_000_000) return c.json({ error: '数据太大' }, 413);
  let batch;
  try { batch = parseBatch(JSON.parse(body)); } catch (e) { return c.json({ error: e instanceof Error ? e.message : '格式不对' }, 400); }
  const message = await importBatch(c.env.DB, batch);
  await logRun(c.env.DB, '抓取商家官网', true, message);
  return c.json({ message });
});

/** 添加到手机主屏幕时用的名称和图标。长按图标可以直接进“我的 VPS” */
app.get('/manifest.webmanifest', (c) => c.body(JSON.stringify({
  name: c.env.SITE_NAME, short_name: c.env.SITE_NAME.slice(0, 12), lang: 'zh-CN', start_url: '/', display: 'minimal-ui', background_color: '#f6f6f4', theme_color: '#ffda30',
  icons: [{ src: '/favicon.svg', type: 'image/svg+xml', sizes: 'any' }, { src: '/icon-512.png', type: 'image/png', sizes: '512x512', purpose: 'any' }, { src: '/icon-512.png', type: 'image/png', sizes: '512x512', purpose: 'maskable' }],
  shortcuts: [{ name: '我的 VPS', url: '/nest' }, { name: '帮我选', url: '/catch' }, { name: '查值不值', url: '/tools' }],
}), 200, { 'Content-Type': 'application/manifest+json' }));
app.get('/robots.txt', (c) => c.text(`User-agent: *\nDisallow: /admin\nDisallow: /go/\nSitemap: ${new URL(c.req.url).origin}/sitemap.xml\n`));
app.get('/sitemap.xml', async (c) => {
  const origin = new URL(c.req.url).origin;
  const { deals } = await snapshot(c);
  const landings = [...new Set(deals.flatMap((d) => [...d.regions, ...d.routes]))].filter((k) => k !== 'other').map((k) => [`/vps/${k}`]);
  const urls = [['/'], ['/changes'], ['/map'], ['/catch'], ['/build'], ['/flock'], ['/rank'], ['/tools'], ['/remaining'], ['/providers'], ['/guide'], ['/learn'], ['/sources'], ...landings, ...deals.map((d) => [`/deals/${d.slug}`, beijingTime(Math.max(d.updated_at, d.changed_at ?? 0)).slice(0, 10)]), ...[...new Set(deals.map((d) => `/providers/${d.provider_slug}`))].map((u) => [u])];
  return c.body(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(([u, m]) => `<url><loc>${origin}${u}</loc>${m ? `<lastmod>${m}</lastmod>` : ''}</url>`).join('')}</urlset>`,
    200, { 'Content-Type': 'application/xml; charset=utf-8' });
});

app.notFound((c) => render(c, { title: '找不到页面' }, <Message title="找不到这个页面" text="链接可能有误，或者优惠已经删除。" />, 404));
app.onError((e, c) => {
  if ('getResponse' in e) return e.getResponse();
  console.error(e);
  return render(c, { title: '出错了' }, <Message title="页面出错了" text="请稍后再试。" />, 500);
});

const SCHEDULE: Record<string, JobName[]> = {
  '7 * * * *': ['feeds', 'ai', 'check'],
  '15 3 * * *': ['fx', 'cleanup', 'floors'],
};
export default {
  fetch: app.fetch,
  async scheduled(event, env) {
    if (env.DEMO_MODE === '1') {
      await refreshDemo(env.DB, now() - 300);
      await recordFloors(env);
      return;
    }
    for (const job of SCHEDULE[event.cron] ?? []) await runJob(env, job);
  },
} satisfies ExportedHandler<Env>;
