import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { csrf } from 'hono/csrf';
import { allDeals, attention, getDeal, health, providerFacts, providers, suspects, touch, type InboxItem, type Provider } from './db';
import type { AppEnv, Env } from './env';
import { JOBS, runJob } from './jobs';
import { SESSION_SECONDS, createSession, passwordMatches, sessionValid } from './lib/auth';
import { CURRENCIES, CYCLES, REGIONS, RENEWALS, ROUTES, STOCKS, FACTS, isKey, pickKeys, type FactKind } from './lib/dict';
import type { Extracted } from './lib/extract';
import { STALE_AFTER, affLink, beijingDay, httpUrl, now, slugify } from './lib/format';
import { Dashboard, DealForm, DealList, findDeals, HealthPage, Inbox, Login, ProviderForm, ProviderList } from './views/admin';
import { Layout } from './views/layout';

type C = Context<AppEnv>;
const page = (c: C, title: string, body: unknown, status: 200 | 400 | 401 | 404 | 429 | 503 = 200) =>
  c.html(`<!DOCTYPE html>${<Layout site={c.env.SITE_NAME} title={title} path={c.req.path} admin>{body as never}</Layout>}`, status);
const back = (c: C, path: string, notice: string) => c.redirect(`${path}${path.includes('?') ? '&' : '?'}notice=${encodeURIComponent(notice)}`, 303);
const notice = (c: C) => c.req.query('notice')?.slice(0, 300);
const id = (c: C) => Number(c.req.param('id'));

type Form = Record<string, string | File | (string | File)[]>;
const str = (f: Form, k: string) => { const v = f[k]; return typeof v === 'string' && v.trim() ? v.trim() : null; };
const list = (f: Form, k: string) => { const v = f[k]; return (Array.isArray(v) ? v : v == null ? [] : [v]).map((x) => (typeof x === 'string' ? x.trim() : '')); };
const numOrNull = (s: string | undefined) => (s && Number.isFinite(Number(s)) ? Number(s) : null);

async function providerByName(db: D1Database, name: string): Promise<number> {
  const found = await db.prepare('SELECT id FROM providers WHERE name = ? COLLATE NOCASE').bind(name).first<{ id: number }>();
  if (found) return found.id;
  const slug = slugify(name) || 'provider';
  const taken = await db.prepare('SELECT 1 FROM providers WHERE slug = ?').bind(slug).first();
  const row = await db.prepare('INSERT INTO providers (slug, name) VALUES (?, ?) RETURNING id')
    .bind(taken ? `${slug}-${crypto.randomUUID().slice(0, 4)}` : slug, name).first<{ id: number }>();
  return row!.id;
}
const dealSlug = (provider: string, title: string) =>
  [slugify(`${provider} ${title}`).slice(0, 50).replace(/-+$/, ''), crypto.randomUUID().slice(0, 6)].filter(Boolean).join('-');

async function saveDeal(env: Env, f: Form, dealId: number | null): Promise<{ id: number } | { error: string }> {
  const db = env.DB;
  const title = str(f, 'title');
  if (!title) return { error: '请填写标题。' };
  const action = str(f, 'action');
  const status = action === 'published' || action === 'ended' ? action : 'draft';
  const newName = str(f, 'new_provider');
  const pid = Number(str(f, 'provider_id'));
  if (!newName && !pid) return { error: '请选择商家，或填写新商家名称。' };
  const links = { url: str(f, 'url'), aff_url: str(f, 'aff_url'), source_url: str(f, 'source_url') };
  for (const v of Object.values(links)) if (v && !httpUrl(v)) return { error: `链接格式不对：${v}` };
  const ends = str(f, 'ends_on');
  if (ends && !/^\d{4}-\d{2}-\d{2}$/.test(ends)) return { error: '活动最后一天的日期格式不对。' };

  const col = (k: string) => list(f, `${k}[]`);
  const [ids, names, prices, currencies, cycles, cpus, rams, disks, types, traffics, ports, stocks, urls, texts, buyUrls] =
    ['plan_id', 'plan_name', 'price', 'currency', 'cycle', 'cpu', 'ram_mb', 'disk_gb', 'disk_type', 'traffic_gb', 'port_mbps', 'stock', 'check_url', 'check_text', 'plan_url'].map(col) as string[][];
  if (prices!.length === 0) return { error: '至少保留一档规格。' };
  const setups = col('setup_price'), renewals = col('renewal_price'), sources = col('renewal_source'), dates = col('renewal_date');
  const rows = [];
  for (let i = 0; i < prices!.length; i++) {
    const cents = Math.round(Number(prices![i]) * 100);
    const currency = currencies![i], cycle = cycles![i], stock = stocks![i], checkUrl = urls![i], buyUrl = buyUrls![i];
    if (!(cents > 0)) return { error: `第 ${i + 1} 档的价格不对。` };
    if (!isKey(CURRENCIES, currency) || !isKey(CYCLES, cycle) || !isKey(STOCKS, stock)) return { error: `第 ${i + 1} 档的选项不对。` };
    if (checkUrl && !httpUrl(checkUrl)) return { error: `第 ${i + 1} 档的核验网址格式不对。` };
    if (buyUrl && !httpUrl(buyUrl)) return { error: `第 ${i + 1} 档的购买链接格式不对。` };
    if (status === 'published' && !buyUrl && !links.url && !links.aff_url) return { error: `第 ${i + 1} 档没有商家链接。请填官网购买链接、返佣链接，或这一档自己的购买链接。` };
    const renewalCents = Math.round(Number(renewals[i]) * 100);
    const setup = Math.round(Number(setups[i]) * 100);
    if (setups[i] && !(Number.isSafeInteger(setup) && setup >= 0)) return { error: `第 ${i + 1} 档的设置费不对。` };
    const source = httpUrl(sources[i]), date = dates[i];
    const setRenewal = !!(renewals[i] || sources[i] || date);
    if (setRenewal && (!source || !date || !/^\d{4}-\d\d-\d\d$/.test(date) || date > beijingDay()
      || !Number.isSafeInteger(renewalCents) || renewalCents <= 0)) return { error: `第 ${i+1} 档请填写有效的续费金额、来源网址和核验日期，或同时留空。` };
    rows.push({
      id: Number(ids![i]) || null,
      setup: setup || null,
      values: [i, names![i] || null, numOrNull(cpus![i]), numOrNull(rams![i]), numOrNull(disks![i]), types![i] || null,
        numOrNull(traffics![i]), numOrNull(ports![i]), cents, currency, cycle, stock, httpUrl(checkUrl), texts![i] || null, httpUrl(buyUrl), setRenewal ? renewalCents : null, source, date || null],
    });
  }

  const providerId = newName ? await providerByName(db, newName) : pid;
  const provider = await db.prepare('SELECT name FROM providers WHERE id = ?').bind(providerId).first<{ name: string }>();
  if (!provider) return { error: '找不到这个商家。' };
  const renewal = str(f, 'renewal');
  const fields = [providerId, title, pickKeys(REGIONS, list(f, 'regions')).join(','), str(f, 'location'), pickKeys(ROUTES, list(f, 'routes')).join(','),
    isKey(RENEWALS, renewal) ? renewal : 'unknown', str(f, 'promo_code'), str(f, 'test_ip'), str(f, 'note'),
    httpUrl(links.url), httpUrl(links.aff_url), httpUrl(links.source_url), status, str(f, 'is_pick') ? 1 : 0, ends];

  if (dealId == null) {
    const row = await db.prepare(
      'INSERT INTO deals (provider_id, title, regions, location, routes, renewal, promo_code, test_ip, note, url, aff_url, source_url, status, is_pick, ends_on, slug) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id',
    ).bind(...fields, dealSlug(provider.name, title)).first<{ id: number }>();
    dealId = row!.id;
  } else {
    await db.prepare(
      'UPDATE deals SET provider_id=?, title=?, regions=?, location=?, routes=?, renewal=?, promo_code=?, test_ip=?, note=?, url=?, aff_url=?, source_url=?, status=?, is_pick=?, ends_on=?, updated_at=unixepoch() WHERE id=?',
    ).bind(...fields, dealId).run();
  }

  const verified = str(f, 'verified') ? now() : null;
  const existing = (await db.prepare('SELECT id FROM plans WHERE deal_id = ? AND replaced_by IS NULL').bind(dealId).all<{ id: number }>()).results.map((r) => r.id);
  const kept = new Set(rows.map((r) => r.id).filter((x): x is number => x != null && existing.includes(x)));
  await db.batch([
    // 自动抓取的档位删了下次还会抓回来，所以只藏起来（指向自己），历史报价也留着。手工录入的直接删
    ...existing.filter((x) => !kept.has(x)).flatMap((x) => [
      db.prepare('UPDATE plans SET replaced_by = id WHERE id = ? AND ext_id IS NOT NULL').bind(x), db.prepare('DELETE FROM plans WHERE id = ? AND ext_id IS NULL').bind(x),
    ]),
    ...rows.map((r) => r.id != null && kept.has(r.id)
      // 保留原 ID（跳转链接和点击统计要用）。价格、货币或周期变了，旧的核验时间就作废。
      ? db.prepare(`UPDATE plans SET sort=?1, name=?2, cpu=?3, ram_mb=?4, disk_gb=?5, disk_type=?6, traffic_gb=?7, port_mbps=?8,
          checked_at = CASE WHEN ?19 IS NOT NULL THEN ?19 WHEN price_cents=?9 AND currency=?10 AND cycle=?11 AND stock=?12 THEN checked_at ELSE NULL END,
          check_error = CASE WHEN check_url IS ?13 AND check_text IS ?14 AND ?19 IS NULL THEN check_error ELSE NULL END,
          stock_count = CASE WHEN stock=?12 AND ?19 IS NULL THEN stock_count ELSE NULL END,
          price_cents=?9, currency=?10, cycle=?11, stock=?12, check_url=?13, check_text=?14, url=?15,
          renewal_cents=?16, renewal_source=?17, renewal_date=?18, setup_cents=?21 WHERE id=?20`).bind(...r.values, verified, r.id, r.setup)
      : db.prepare(`INSERT INTO plans (sort, name, cpu, ram_mb, disk_gb, disk_type, traffic_gb, port_mbps, price_cents, currency, cycle, stock, check_url, check_text, url, renewal_cents, renewal_source, renewal_date, checked_at, deal_id, setup_cents)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(...r.values, verified, dealId, r.setup)),
    touch(db),
  ]);
  return { id: dealId };
}

export const admin = new Hono<AppEnv>();
admin.use(csrf());
admin.use(async (c, next) => {
  c.header('Cache-Control', 'no-store');
  const password = c.env.ADMIN_PASSWORD;
  if (!password) return page(c, '后台未启用', <main id="main" class="page"><div class="empty"><h1>后台还没启用</h1><p>请先设置 ADMIN_PASSWORD，步骤见 README。</p></div></main>, 503);
  if (c.req.path === '/admin/login' || (await sessionValid(getCookie(c, 'session'), password, now()))) return next();
  return c.redirect('/admin/login');
});

admin.get('/login', (c) => page(c, '登录', <Login />));
admin.post('/login', async (c) => {
  const ip = c.req.header('cf-connecting-ip') ?? 'local';
  const recent = await c.env.DB.prepare('SELECT count(*) AS n FROM login_attempts WHERE ip = ? AND at > unixepoch() - 900').bind(ip).first<{ n: number }>();
  if (recent!.n >= 10) return page(c, '登录', <Login error="尝试次数太多，请 15 分钟后再试。" />, 429);
  const input = (await c.req.parseBody()).password;
  if (typeof input !== 'string' || !(await passwordMatches(input, c.env.ADMIN_PASSWORD!))) {
    await c.env.DB.prepare('INSERT INTO login_attempts VALUES (?, unixepoch())').bind(ip).run();
    return page(c, '登录', <Login error="密码不对。" />, 401);
  }
  setCookie(c, 'session', await createSession(c.env.ADMIN_PASSWORD!, now()), {
    path: '/admin', httpOnly: true, sameSite: 'Lax', secure: new URL(c.req.url).protocol === 'https:', maxAge: SESSION_SECONDS,
  });
  return c.redirect('/admin', 303);
});
admin.post('/logout', (c) => { deleteCookie(c, 'session', { path: '/admin' }); return c.redirect('/admin/login', 303); });

admin.get('/', async (c) => {
  const db = c.env.DB, since = beijingDay(now() - 6 * 86400);
  const [stats, runs, top] = await db.batch([
    db.prepare(`SELECT (SELECT count(*) FROM inbox WHERE status='new') AS inbox, (SELECT count(*) FROM deals WHERE status='published') AS published,
      (SELECT count(*) FROM plans p JOIN deals d ON d.id=p.deal_id WHERE d.status='published' AND p.replaced_by IS NULL AND (p.checked_at IS NULL OR p.checked_at < unixepoch() - ?)) AS stale,
      (SELECT coalesce(sum(n),0) FROM clicks WHERE day >= ?) AS clicks`).bind(STALE_AFTER, since),
    db.prepare('SELECT job, ok, message, at FROM runs ORDER BY id DESC LIMIT 12'),
    db.prepare('SELECT d.title, d.slug, sum(c.n) AS n FROM clicks c JOIN deals d ON d.id=c.deal_id WHERE c.day >= ? GROUP BY d.id ORDER BY n DESC LIMIT 10').bind(since),
  ]);
  const issues = await attention(db, await health(db, STALE_AFTER));
  return page(c, '概览', <Dashboard issues={issues} stats={stats!.results[0] as never} runs={runs!.results as never} top={top!.results as never} notice={notice(c)} />);
});
admin.post('/jobs/:job', async (c) => {
  const job = c.req.param('job');
  if (!isKey(JOBS, job)) return c.notFound();
  const r = await runJob(c.env, job);
  return back(c, '/admin', `${JOBS[job].label}${r.ok ? '' : '失败'}：${r.message || '没有要处理的内容'}`);
});

admin.get('/health', async (c) => page(c, '数据健康', <HealthPage rows={await health(c.env.DB, STALE_AFTER)} suspects={await suspects(c.env.DB)} />));

admin.get('/inbox', async (c) => {
  const q = c.req.query('status');
  const status = q === 'drafted' || q === 'ignored' ? q : 'new';
  const { results } = await c.env.DB.prepare('SELECT * FROM inbox WHERE status = ? ORDER BY published_at DESC LIMIT 100').bind(status).all<InboxItem>();
  return page(c, '待审核', <Inbox items={results} status={status} notice={notice(c)} />);
});
admin.post('/inbox/:id{[0-9]+}/ignore', async (c) => {
  await c.env.DB.prepare("UPDATE inbox SET status = 'ignored' WHERE id = ? AND status = 'new'").bind(id(c)).run();
  return back(c, '/admin/inbox', '已忽略');
});
admin.post('/inbox/:id{[0-9]+}/draft', async (c) => {
  const db = c.env.DB;
  const item = await db.prepare('SELECT * FROM inbox WHERE id = ?').bind(id(c)).first<InboxItem>();
  if (!item) return c.notFound();
  if (item.deal_id) return c.redirect(`/admin/deals/${item.deal_id}`, 303);
  const e = JSON.parse(item.extracted) as Extracted;
  const name = e.provider ?? '待确认商家';
  const providerId = await providerByName(db, name);
  const deal = await db.prepare('INSERT INTO deals (slug, provider_id, title, regions, routes, renewal, promo_code, source_url, url) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,(SELECT website FROM providers WHERE id = ?2)) RETURNING id')
    .bind(dealSlug(name, item.title), providerId, item.title, e.regions.join(','), e.routes.join(','), e.recurring ? 'same' : 'unknown', e.promo_code, item.url).first<{ id: number }>();
  await db.batch([
    ...e.plans.map((p, i) => db.prepare('INSERT INTO plans (deal_id, sort, cpu, ram_mb, disk_gb, disk_type, traffic_gb, port_mbps, price_cents, currency, cycle) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .bind(deal!.id, i, p.cpu, p.ram_mb, p.disk_gb, p.disk_type, p.traffic_gb, p.port_mbps, p.price_cents, p.currency, p.cycle)),
    db.prepare("UPDATE inbox SET status = 'drafted', deal_id = ? WHERE id = ?").bind(deal!.id, item.id),
  ]);
  return back(c, `/admin/deals/${deal!.id}`, '已转为草稿。请改写标题，填上商家的购买链接，核对价格后发布。');
});

admin.get('/deals', async (c) => {
  const q = c.req.query('q')?.trim().slice(0, 60) ?? '';
  return page(c, '优惠', <DealList deals={findDeals(await allDeals(c.env.DB), q)} notice={notice(c)} q={q} />);
});
admin.get('/deals/new', async (c) => page(c, '新建优惠', <DealForm providers={await providers(c.env.DB)} />));
admin.get('/deals/:id{[0-9]+}', async (c) => {
  const deal = await getDeal(c.env.DB, 'id', id(c));
  return deal ? page(c, '编辑优惠', <DealForm deal={deal} hidden={await hiddenPlans(c.env.DB, deal.id)} providers={await providers(c.env.DB)} notice={notice(c)} />) : c.notFound();
});
const hiddenPlans = async (db: D1Database, dealId: number) =>
  (await db.prepare('SELECT name FROM plans WHERE deal_id = ? AND replaced_by = id ORDER BY sort, id').bind(dealId).all<{ name: string | null }>()).results.map((p) => p.name ?? '基础款');
const save = async (c: C, dealId: number | null) => {
  const deal = dealId == null ? undefined : await getDeal(c.env.DB, 'id', dealId);
  if (deal === null) return c.notFound();
  const r = await saveDeal(c.env, (await c.req.parseBody({ all: true })) as Form, dealId);
  if ('error' in r) return page(c, '编辑优惠', <DealForm deal={deal} providers={await providers(c.env.DB)} error={`没有保存：${r.error} 可以按浏览器的返回键找回刚才填的内容。`} />, 400);
  return back(c, `/admin/deals/${r.id}`, '已保存');
};
admin.post('/deals/:id{[0-9]+}/restore', async (c) => {
  await c.env.DB.batch([c.env.DB.prepare('UPDATE plans SET replaced_by = NULL WHERE deal_id = ? AND replaced_by = id').bind(id(c)), touch(c.env.DB)]);
  return back(c, `/admin/deals/${id(c)}`, '已恢复');
});
admin.post('/deals/new', (c) => save(c, null));
admin.post('/deals/:id{[0-9]+}', (c) => save(c, id(c)));

admin.get('/providers', async (c) => page(c, '商家', <ProviderList list={await providers(c.env.DB)} notice={notice(c)} />));
admin.get('/providers/new', (c) => page(c, '新建商家', <ProviderForm />));
admin.get('/providers/:id{[0-9]+}', async (c) => {
  const p = await c.env.DB.prepare('SELECT * FROM providers WHERE id = ?').bind(id(c)).first<Provider>();
  return p ? page(c, '编辑商家', <ProviderForm p={p} facts={await providerFacts(c.env.DB, p.id)} />) : c.notFound();
});
const saveProvider = async (c: C, providerId: number | null) => {
  const f = (await c.req.parseBody()) as Form;
  const name = str(f, 'name');
  if (!name) return page(c, '编辑商家', <ProviderForm error="请填写名称。" />, 400);
  const template = str(f, 'aff_template');
  if (template && !(/\{(pid|url)\}/.test(template) && affLink(template, 'https://example.com/cart.php?a=add&pid=1'))) {
    const p = providerId == null ? undefined : (await c.env.DB.prepare('SELECT * FROM providers WHERE id = ?').bind(providerId).first<Provider>()) ?? undefined;
    return page(c, '编辑商家', <ProviderForm p={p} facts={p && await providerFacts(c.env.DB, p.id)} error="没有保存：返佣模板要是完整网址，并且包含 {pid} 或 {url}。" />, 400);
  }
  const target = providerId ?? (await providerByName(c.env.DB, name));
  await c.env.DB.prepare('UPDATE providers SET name=?, website=?, summary=?, aff_template=? WHERE id=?')
    .bind(name, httpUrl(str(f, 'website')), str(f, 'summary'), template, target).run();
  const old = new Map((await providerFacts(c.env.DB, target)).map((x) => [x.kind, x]));
  for (const kind of Object.keys(FACTS) as FactKind[]) {
    const body = str(f, `fact_${kind}`)?.slice(0, 400) ?? '', source = httpUrl(str(f, `source_${kind}`)), was = old.get(kind);
    if (body === (was?.body ?? '') && source === (was?.source ?? null)) continue;
    await c.env.DB.prepare('INSERT INTO provider_facts VALUES (?, ?, ?, ?, ?) ON CONFLICT (provider_id, kind) DO UPDATE SET body = excluded.body, source = excluded.source, checked_on = excluded.checked_on')
      .bind(target, kind, body, source, beijingDay()).run();
  }
  await touch(c.env.DB).run();
  return back(c, '/admin/providers', '已保存');
};
admin.post('/providers/new', (c) => saveProvider(c, null));
admin.post('/providers/:id{[0-9]+}', (c) => saveProvider(c, id(c)));
