import { refreshDemo } from '../src/demo';
import { createSession } from '../src/lib/auth';
import worker from '../src/index';
import { watchFeed, watched } from '../src/lib/watch';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Batch, CrawledPlan } from '../collector/convert';
import { liveDeals, loadSnapshot, planEvents, quoteHistory, recentChanges, touch } from '../src/db';
import { importBatch, parseBatch, parseProfiles } from '../src/import';
import type { Plan } from '../src/db';
import { totalCny } from '../src/lib/cost';

/** 用 Node 自带的 SQLite 顶替 D1，跑真实的建表语句和 SQL */
function fakeD1() {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync('migrations').sort()) db.exec(readFileSync(`migrations/${f}`, 'utf8'));
  type Stmt = { sql: string; args: unknown[] };
  const exec = ({ sql, args }: Stmt) => {
    const s = db.prepare(sql);
    if (/^\s*(select|with)|RETURNING id/i.test(sql)) return { results: s.all(...(args as never[])), meta: { changes: 0 } };
    return { results: [], meta: { changes: Number(s.run(...(args as never[])).changes) } };
  };
  const stmt = (sql: string, args: unknown[] = []) => ({
    sql, args, bind: (...a: unknown[]) => stmt(sql, a), all: async () => exec({ sql, args }), run: async () => exec({ sql, args }),
    first: async () => exec({ sql, args }).results[0] ?? null,
  });
  const d1 = { prepare: (sql: string) => stmt(sql), batch: async (list: Stmt[]) => list.map(exec) } as unknown as D1Database;
  return { db, d1 };
}

const now = () => Math.floor(Date.now() / 1000);
const plan = (id: string, o: Partial<CrawledPlan> = {}): CrawledPlan => ({
  ext_id: id, deal: 'shop|香港', sort: 0, name: id, cpu: 1, ram_mb: 1024, disk_gb: 10, disk_type: 'SSD', traffic_gb: 500, port_mbps: 100,
  price_cents: 1000, currency: 'USD', cycle: 'monthly', stock: 'in_stock', checked_at: now(), url: 'https://shop.test/cart.php?pid=1', ...o,
});
const batch = (plans: CrawledPlan[], complete = true): Batch => parseBatch(JSON.parse(JSON.stringify({
  provider: { slug: 'shop', name: 'Shop', website: 'https://shop.test' }, complete, plans,
  deals: [{ ext_id: 'shop|香港', slug: 'shop-hk', title: '香港 VPS', regions: ['hongkong'], location: null, routes: [], source_url: 'https://shop.test/' }],
})));

describe('导入数据库', () => {
  let db: DatabaseSync, d1: D1Database;
  const live = async () => new Map((await liveDeals(d1)).deals.flatMap((d) => d.plans).map((p) => [p.ext_id, p]));
  /** 假装上次抓取是一小时前 */
  const age = () => db.exec('UPDATE plans SET checked_at = checked_at - 3600');
  beforeEach(async () => { ({ db, d1 } = fakeD1()); await importBatch(d1, batch([plan('a'), plan('b'), plan('c', { stock: 'out_of_stock' })])); });

  it('同日重复核验只记一次，价格变化追加，配置变化后重新积累',async()=>{
    const previous = (await live()).get('a')!;
    const history = async()=> (await quoteHistory(d1,previous.deal_id)).get(previous.id)!.map(q=>q.price_cents);
    await importBatch(d1,batch([plan('a'),plan('b')]));
    expect(await history()).toEqual([1000]);
    await importBatch(d1,batch([plan('a',{price_cents:800}),plan('b')]));
    expect(await history()).toEqual([800,1000]);
    await importBatch(d1,batch([plan('a',{price_cents:1400,ram_mb:2048}),plan('b')]));
    expect(await history()).toEqual([1400]);
    expect(await recentChanges(d1)).toEqual([]);
  });
  it('记录不足三天时不画走势，三天同价也能正确显示',async()=>{
    const page = async()=> (await worker.fetch(new Request('http://localhost/deals/shop-hk'),{DB:d1,SITE_NAME:'test',AI_MODEL:'test'},{} as ExecutionContext)).text();
    expect(await page()).not.toContain('class="trend"');
    db.exec("INSERT INTO quotes(plan_id,at,price_cents,stock,spec) SELECT plan_id,at-86400,price_cents,stock,spec FROM current_quotes");
    db.exec("INSERT INTO quotes(plan_id,at,price_cents,stock,spec) SELECT plan_id,at-172800,price_cents,stock,spec FROM current_quotes");
    const html=await page();
    expect(html).toContain('class="trend"');
    expect(html).not.toContain('NaN');
    expect(html).toMatch(/日均价<\/dt><dd>\$10</);
  });
  it('订阅检查所有档位，排除旧库存，同时处理 XML 转义和降价事件',async()=>{
    await importBatch(d1,batch([plan('a',{price_cents:800}),plan('b'),plan('c',{checked_at:now()-90000})]));
    const {deals,rates}=await liveDeals(d1);
    expect(watched(deals,rates,{region:'hongkong'})).toHaveLength(2);
    expect(watched(deals,rates,{region:'japan'})).toHaveLength(0);
    const rss=await watchFeed(d1,deals,rates,new URL('https://unit.test/watch.rss?label=A%26B&cap=800'));
    expect(rss).toContain('A&amp;B');
    expect(rss).toContain('降价');
    expect(rss.match(/<item>/g)).toHaveLength(1);
  });
  it('关注单档只匹配原商品、周期、币种和实付上限',async()=>{
    const {deals,rates}=await liveDeals(d1);
    const query={plan:String(deals[0]!.plans[0]!.id),slug:'shop-hk',currency:'USD',cycle:'monthly',limit:'10'};
    expect(watched(deals,rates,query)).toHaveLength(1);
    for(const patch of [{currency:'CNY'},{cycle:'yearly'},{limit:'9.99'},{slug:'other'}]) {
      expect(watched(deals,rates,{...query,...patch})).toHaveLength(0);
    }
  });
  it('后台保存固定续费金额与核验依据，报价改变时不沿用', async()=>{
    const env={DB:d1,ADMIN_PASSWORD:'test',SITE_NAME:'test',AI_MODEL:'test'};
    const url='http://localhost/admin/deals/';
    const headers={Origin:'http://localhost',Cookie:'session='+await createSession('test',now())};
    const body=new URLSearchParams({title:'示例',provider_id:'1',action:'published',url:'https://shop.test/',
      'price[]':'10','stock[]':'in_stock','currency[]':'USD','cycle[]':'yearly','renewal_price[]':'20',
      'renewal_source[]':'https://shop.test/terms','renewal_date[]':'2024-01-01'});
    const post=(path:string)=>worker.fetch(new Request(url+path,{method:'POST',headers,body}),env,{} as ExecutionContext);
    expect((await post('new')).status).toBe(303);
    const created=(await liveDeals(d1)).deals.find(d=>d.title==='示例')!;
    expect(created.plans[0]?.renewal_cents).toBe(2000);
    body.set('plan_id[]',String(created.plans[0]!.id));
    body.set('renewal_source[]','');
    expect((await post(String(created.id))).status).toBe(400);
    body.set('renewal_source[]','https://shop.test/terms');
    body.set('price[]','12');
    expect((await post(String(created.id))).status).toBe(303);
    expect((await liveDeals(d1)).deals.find(d=>d.id===created.id)!.plans[0]?.renewal_cents).toBeNull();
  });
  it('库存数可以回落到仅可下单的状态',async()=>{
    await importBatch(d1,batch([plan('a',{stock_count:5}),plan('b')]));
    expect((await live()).get('a')?.stock_count).toBe(5);
    await importBatch(d1,batch([plan('a'),plan('b')]));
    expect((await live()).get('a')?.stock_count).toBeNull();
  });
  it('第一次导入不算变动，重复导入也不算', async () => {
    await importBatch(d1, batch([plan('a'), plan('b'), plan('c', { stock: 'out_of_stock' })]));
    expect(await recentChanges(d1)).toEqual([]);
    expect((await live()).size).toBe(3);
  });
  it('记录降价、涨价和补货，降价的带上原价', async () => {
    await importBatch(d1, batch([plan('a', { price_cents: 800 }), plan('b', { price_cents: 1200 }), plan('c')]));
    const changes = await recentChanges(d1);
    expect(changes.map((c) => [c.plan, c.kind, c.old_cents, c.new_cents]).sort()).toEqual([['a', 'price', 1000, 800], ['b', 'price', 1000, 1200], ['c', 'restock', 1000, 1000]]);
    const plans = await live();
    expect([plans.get('a')!.was_cents, plans.get('b')!.was_cents]).toEqual([1000, undefined]);
  });
  it('连续降价时和两周内最早的价格比，涨回去就不算降价', async () => {
    await importBatch(d1, batch([plan('a', { price_cents: 900 }), plan('b')]));
    await importBatch(d1, batch([plan('a', { price_cents: 700 }), plan('b')]));
    expect((await live()).get('a')!.was_cents).toBe(1000);
    await importBatch(d1, batch([plan('a', { price_cents: 1000 }), plan('b')]));
    expect((await live()).get('a')!.was_cents).toBeUndefined();
  });
  it('换了货币或付款周期，不当成改价', async () => {
    await importBatch(d1, batch([plan('a', { price_cents: 7000, currency: 'CNY' }), plan('b', { price_cents: 9000, cycle: 'yearly' })]));
    expect(await recentChanges(d1)).toEqual([]);
  });
  it('官网没再看到的先待核验，隔一段时间再没看到才标缺货；没读全时不判断', async () => {
    const b = async () => (await live()).get('b')!;
    await importBatch(d1, batch([plan('a')], false));
    expect((await b()).stock).toBe('in_stock');
    await importBatch(d1, batch([plan('a')]));
    expect((await b()).stock).toBe('unknown');
    // 同一份数据马上又导入一次，不算第二次
    await importBatch(d1, batch([plan('a')]));
    expect((await b()).stock).toBe('unknown');
    age();
    await importBatch(d1, batch([plan('a')]));
    expect((await b()).stock).toBe('out_of_stock');
  });
  it('漏读后又读到，不算补货；官网明确写过缺货的才算', async () => {
    for (let i = 0; i < 2; i++) { age(); await importBatch(d1, batch([plan('a'), plan('c', { stock: 'out_of_stock' })])); }
    expect((await live()).get('b')!.stock).toBe('out_of_stock');
    await importBatch(d1, batch([plan('a'), plan('b'), plan('c')]));
    expect((await live()).get('b')!).toMatchObject({ stock: 'in_stock', missed: 0 });
    expect((await recentChanges(d1)).map((c) => [c.plan, c.kind])).toEqual([['c', 'restock']]);
  });
  it('一下子少了一半以上，当作没读全', async () => {
    const many = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => plan(id));
    await importBatch(d1, batch(many));
    await importBatch(d1, batch(many.slice(0, 2)));
    expect([...(await live()).values()].every((p) => p.stock === 'in_stock')).toBe(true);
  });
  it('价格突变先保留旧价，隔一段时间再读到同价才采用并记为降价', async () => {
    const a = async () => (await live()).get('a')!;
    const cheap = () => batch([plan('a', { price_cents: 100 }), plan('b')]);
    expect(await importBatch(d1, cheap())).toContain('1 档价格突变待确认');
    expect(await a()).toMatchObject({ price_cents: 1000, pending_cents: 100, stock: 'unknown' });
    await importBatch(d1, cheap());
    expect((await a()).price_cents).toBe(1000);
    expect(await recentChanges(d1)).toEqual([]);
    age();
    await importBatch(d1, cheap());
    expect(await a()).toMatchObject({ price_cents: 100, pending_cents: null, stock: 'in_stock' });
    expect((await recentChanges(d1)).map((c) => [c.kind, c.old_cents, c.new_cents])).toEqual([['price', 1000, 100]]);
  });
  it('价格突变只是读错一次，恢复后不留下任何变动', async () => {
    await importBatch(d1, batch([plan('a', { price_cents: 100 }), plan('b')]));
    age();
    await importBatch(d1, batch([plan('a'), plan('b')]));
    expect((await live()).get('a')!).toMatchObject({ price_cents: 1000, pending_cents: null, stock: 'in_stock' });
    expect(await recentChanges(d1)).toEqual([]);
  });
  it('商品名只差横线和空格时沿用原来那一档，不另存一份', async () => {
    const url = 'https://shop.test/cart.php?pid=9';
    await importBatch(d1, batch([plan('a'), plan('b'), plan('v-old', { name: 'VDS-1', url })]));
    const id = (await live()).get('v-old')!.id;
    await importBatch(d1, batch([plan('a'), plan('b'), plan('v-new', { name: 'VDS 1', url })]));
    const plans = await live();
    expect(plans.get('v-new')!.id).toBe(id);
    expect(plans.has('v-old')).toBe(false);
  });
  it('抓取记录只收带口令的请求，失败的商家也留下记录', async () => {
    const env = { DB: d1, IMPORT_TOKEN: 'secret', SITE_NAME: 'test', AI_MODEL: 'test' } as never;
    const send = (token: string, body: unknown) => worker.fetch(new Request('http://localhost/api/crawls', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) }), env, {} as ExecutionContext);
    const rows = [{ provider: 'shop', ok: true, complete: true, plans: 3, skipped: 0, ms: 900, error: null }, { provider: 'down', ok: false, error: 'HTTP 503' }];
    expect((await send('wrong', rows)).status).toBe(401);
    expect((await send('secret', { nope: 1 })).status).toBe(400);
    expect((await send('secret', rows)).status).toBe(200);
    expect(db.prepare('SELECT provider, ok, plans, error FROM crawls ORDER BY id').all().map((r) => Object.values(r as object))).toEqual([['shop', 1, 3, null], ['down', 0, 0, 'HTTP 503']]);
  });
  it('商家资料必须有出处；核对日期更新的才覆盖，后台删掉的不补回来', async () => {
    const env = { DB: d1, IMPORT_TOKEN: 'secret', SITE_NAME: 'test', AI_MODEL: 'test' } as never;
    const fact = (o = {}) => [{ slug: 'shop', facts: [{ kind: 'refund', body: '三天内可退', source: 'https://shop.test/tos', checked_on: '2026-01-02', ...o }] }];
    const send = (body: unknown, token = 'secret') => worker.fetch(new Request('http://localhost/api/profiles', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) }), env, {} as ExecutionContext);
    const page = async (path: string) => (await worker.fetch(new Request('http://localhost' + path), env, {} as ExecutionContext)).text();
    expect((await send(fact(), 'wrong')).status).toBe(401);
    for (const bad of [{ source: null }, { source: 'javascript:alert(1)' }, { kind: 'rating' }, { checked_on: '昨天' }]) expect((await send(fact(bad))).status).toBe(400);
    expect((await send(fact())).status).toBe(200);
    for (const path of ['/providers/shop', '/deals/shop-hk']) {
      const html = await page(path);
      expect(html).toContain('三天内可退');
      expect(html).toContain('https://shop.test/tos');
      expect(html).toContain('2026-01-02 核对');
    }
    await send(fact({ body: '旧规则', checked_on: '2025-01-01' }));
    expect(await page('/providers/shop')).not.toContain('旧规则');
    db.exec("UPDATE provider_facts SET body = '', checked_on = '2026-03-01'");
    await send(fact());
    expect(await page('/providers/shop')).not.toContain('三天内可退');
    expect(await page('/providers/shop')).toContain('还没有核对到');
  });
  it('后台保存商家资料，没改动的不更新核对日期', async () => {
    const env = { DB: d1, ADMIN_PASSWORD: 'test', SITE_NAME: 'test', AI_MODEL: 'test' };
    db.exec("INSERT INTO provider_facts VALUES (1, 'refund', '三天内可退', 'https://shop.test/tos', '2026-01-02')");
    const body = new URLSearchParams({ name: 'Shop', fact_refund: '三天内可退', source_refund: 'https://shop.test/tos', fact_payment: '支付宝', source_payment: 'https://shop.test/pay' });
    const res = await worker.fetch(new Request('http://localhost/admin/providers/1', { method: 'POST', headers: { Origin: 'http://localhost', Cookie: 'session=' + await createSession('test', now()) }, body }), env as never, {} as ExecutionContext);
    expect(res.status).toBe(303);
    const rows = db.prepare('SELECT kind, body, checked_on FROM provider_facts ORDER BY kind').all() as { kind: string; body: string; checked_on: string }[];
    expect(rows.map((r) => [r.kind, r.body])).toEqual([['payment', '支付宝'], ['refund', '三天内可退']]);
    expect(rows[1]!.checked_on).toBe('2026-01-02');
    expect(rows[0]!.checked_on).not.toBe('2026-01-02');
  });
  it('商品名写法变了、补上线路标签，历史报价和变动都接得上', async () => {
    await importBatch(d1, batch([plan('a', { name: 'VDS-1' }), plan('b')]));
    age();
    const id = (await live()).get('a')!.id, deal = (await live()).get('a')!.deal_id;
    await importBatch(d1, batch([plan('a2', { name: 'vds 1', price_cents: 800 }), plan('b')]));
    await importBatch(d1, { ...batch([plan('a2', { name: 'vds 1', price_cents: 800 }), plan('b')]), deals: batch([plan('a')]).deals.map((d) => ({ ...d, routes: ['cmi'] })) });
    expect((await live()).get('a2')!.id).toBe(id);
    expect((await liveDeals(d1)).deals[0]!.routes).toEqual(['cmi']);
    expect((await quoteHistory(d1, deal)).get(id)!.map((q) => q.price_cents)).toEqual([800, 1000]);
    expect((await planEvents(d1, id)).map((e) => [e.old_cents, e.new_cents])).toEqual([[1000, 800]]);
  });
  it('后台删掉的抓取档位不会再抓回来，历史报价还在，可以恢复', async () => {
    const env = { DB: d1, ADMIN_PASSWORD: 'test', SITE_NAME: 'test', AI_MODEL: 'test' } as never;
    const post = async (path: string, body?: URLSearchParams) => worker.fetch(new Request('http://localhost' + path, { method: 'POST', headers: { Origin: 'http://localhost', Cookie: 'session=' + await createSession('test', now()) }, body }), env, {} as ExecutionContext);
    const a = (await live()).get('a')!;
    const keep = new URLSearchParams({ title: '香港 VPS', provider_id: '1', action: 'published', url: 'https://shop.test', 'plan_id[]': String(a.id), 'plan_name[]': 'a', 'price[]': '10', 'currency[]': 'USD', 'cycle[]': 'monthly', 'stock[]': 'in_stock' });
    expect((await post('/admin/deals/' + a.deal_id, keep)).status).toBe(303);
    expect([...(await live()).keys()]).toEqual(['a']);
    age();
    await importBatch(d1, batch([plan('a'), plan('b', { price_cents: 700 }), plan('c')]));
    expect([...(await live()).keys()]).toEqual(['a']);
    expect(await recentChanges(d1)).toEqual([]);
    expect(db.prepare("SELECT count(*) n FROM quotes q JOIN plans p ON p.id = q.plan_id WHERE p.ext_id = 'b'").all()[0]).toEqual({ n: 2 });
    expect((await post(`/admin/deals/${a.deal_id}/restore`)).status).toBe(303);
    expect([...(await live()).keys()].sort()).toEqual(['a', 'b', 'c']);
  });
  it('网站地图的更新日期跟着价格变动走', async () => {
    const env = { DB: d1, SITE_NAME: 'test', AI_MODEL: 'test' } as never;
    db.exec('UPDATE deals SET created_at = 1700000000, updated_at = 1700000000; UPDATE plans SET first_seen = 1700000000');
    const map = async () => (await (await worker.fetch(new Request('http://localhost/sitemap.xml'), env, {} as ExecutionContext)).text()).match(/shop-hk<\/loc><lastmod>([^<]+)/)![1];
    expect(await map()).toBe('2023-11-15');
    await importBatch(d1, batch([plan('a', { price_cents: 800 }), plan('b')]));
    expect(await map()).toBe(new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10));
  });
  it('数量预览和收藏报价接口只返回公开的在售数据', async () => {
    const env = { DB: d1, SITE_NAME: 'test', AI_MODEL: 'test' } as never;
    const get = async (path: string) => (await worker.fetch(new Request('http://localhost' + path), env, {} as ExecutionContext)).json();
    expect(await get('/api/count?region=hongkong')).toEqual({ count: 1 });
    expect(await get('/api/count?region=japan')).toEqual({ count: 0 });
    const id = (await live()).get('a')!.id;
    expect(await get(`/api/plans?ids=${id},99999,x`)).toMatchObject([{ id, slug: 'shop-hk', cents: 1000, currency: 'USD', stock: 'in_stock' }]);
    db.exec("UPDATE deals SET status = 'draft'; UPDATE snapshot SET version = version + 1");
    expect(await get(`/api/plans?ids=${id}`)).toEqual([]);
  });
  it('空着的线路会补上，已有的和后台保存过的不动', async () => {
    const routes = () => (db.prepare('SELECT routes FROM deals').all()[0] as { routes: string }).routes;
    const send = (r: Batch['deals'][number]['routes']) => { const b = batch([plan('a'), plan('b'), plan('c', { stock: 'out_of_stock' })]); b.deals[0]!.routes = r; return importBatch(d1, b); };
    db.exec('UPDATE deals SET updated_at = created_at + 60');
    await send(['as9929']);
    expect(routes()).toBe('');
    db.exec('UPDATE deals SET updated_at = created_at');
    await send(['as9929']);
    expect(routes()).toBe('as9929');
    await send(['bgp']);
    expect(routes()).toBe('as9929');
  });
  it('后台改过的标题和上下架状态不会被覆盖', async () => {
    db.exec("UPDATE deals SET title = '我改的标题'");
    await importBatch(d1, batch([plan('a', { price_cents: 500 })]));
    expect((await liveDeals(d1)).deals[0]!.title).toBe('我改的标题');
    db.exec("UPDATE deals SET status = 'draft'");
    await importBatch(d1, batch([plan('a')]));
    expect((await liveDeals(d1)).deals).toEqual([]);
  });
});

it('升级旧数据库时合并重复的档位，历史报价一条不少', () => {
  const db = new DatabaseSync(':memory:');
  const files = readdirSync('migrations').sort();
  const run = (f: string) => db.exec(readFileSync(`migrations/${f}`, 'utf8'));
  files.filter((f) => f < '0008').forEach(run);
  db.exec(`INSERT INTO providers (id, slug, name, website) VALUES (1, 's', 'S', 'https://s.test');
    INSERT INTO deals (id, ext_id, slug, provider_id, title, status) VALUES (1, 'd', 's-d', 1, 'D', 'published');
    INSERT INTO plans (id, ext_id, deal_id, name, price_cents, currency, cycle, url, checked_at) VALUES
      (1, 'old', 1, 'VDS-1', 500, 'USD', 'monthly', 'https://s.test/1', 100), (2, 'new', 1, 'VDS 1', 500, 'USD', 'monthly', 'https://s.test/1', 200),
      (3, 'other', 1, 'VDS 2', 900, 'USD', 'monthly', 'https://s.test/2', 200);`);
  const quotes = () => (db.prepare('SELECT count(*) n FROM quotes').all()[0] as { n: number }).n;
  const before = quotes();
  files.filter((f) => f >= '0008').forEach(run);
  expect(db.prepare('SELECT id, replaced_by FROM plans ORDER BY id').all().map((r) => Object.values(r as object))).toEqual([[1, 2], [2, null], [3, null]]);
  expect(quotes()).toBe(before);
});

it('随代码保存的商家资料格式正确，每条都有官网出处', () => {
  const profiles = parseProfiles(JSON.parse(readFileSync('collector/profiles.json', 'utf8')));
  expect(new Set(profiles.map((p) => p.slug)).size).toBe(profiles.length);
  for (const p of profiles) expect(new Set(p.facts.map((f) => f.kind)).size).toBe(p.facts.length);
});

it('一次性设置费随抓取写入，算进两年总价，后台保存不丢', async () => {
  const { db, d1 } = fakeD1();
  await importBatch(d1, batch([plan('a', { currency: 'CNY', price_cents: 4000, setup_cents: 1000 }), plan('b', { setup_cents: -5 }), plan('c')]));
  const row = (id: string) => db.prepare('SELECT * FROM plans WHERE ext_id = ?').all(id as never)[0] as Plan;
  expect([row('a').setup_cents, row('b').setup_cents, row('c').setup_cents]).toEqual([1000, null, null]);
  expect(totalCny({ renewal: 'same' }, row('a'), 2, { USD: 1, CNY: 7 })).toBeCloseTo(970);
  const env = { DB: d1, SITE_NAME: 'test', AI_MODEL: 'test', ADMIN_PASSWORD: 'test' } as never;
  const page = await (await worker.fetch(new Request('http://localhost/deals/shop-hk?plan=' + row('a').id), env, {} as ExecutionContext)).text();
  expect(page).toContain('¥50，含一次性设置费 ¥10');
  const save = async (price: string) => {
    const form = new URLSearchParams({ title: '香港 VPS', provider_id: '1', action: 'published', url: 'https://shop.test/' });
    for (const [k, v] of Object.entries({ plan_id: String(row('a').id), plan_name: 'a', price: '40', currency: 'CNY', cycle: 'monthly', stock: 'in_stock', setup_price: price })) form.append(k + '[]', v);
    for (const k of ['cpu', 'ram_mb', 'disk_gb', 'disk_type', 'traffic_gb', 'port_mbps', 'check_url', 'check_text', 'plan_url', 'renewal_price', 'renewal_source', 'renewal_date']) form.append(k + '[]', '');
    return worker.fetch(new Request('http://localhost/admin/deals/1', { method: 'POST', headers: { Origin: 'http://localhost', Cookie: 'session=' + await createSession('test', now()) }, body: form }), env, {} as ExecutionContext);
  };
  expect((await save('12.5')).status).toBe(303);
  expect(row('a').setup_cents).toBe(1250);
  expect((await save('-1')).status).toBe(400);
  expect((await save('')).status).toBe(303);
  expect(row('a').setup_cents).toBeNull();
});
it('只统计真人点击，爬虫打开跳转链接不算', async () => {
  const { db, d1 } = fakeD1();
  await importBatch(d1, batch([plan('a')]));
  const jobs: Promise<unknown>[] = [];
  const open = async (headers: Record<string, string>) => {
    const res = await worker.fetch(new Request('http://localhost/go/1', { headers }), { DB: d1, SITE_NAME: 'test', AI_MODEL: 'test' } as never, { waitUntil: (p: Promise<unknown>) => jobs.push(p) } as never);
    await Promise.all(jobs);
    return [res.status, (db.prepare('SELECT coalesce(sum(n), 0) n FROM clicks').all()[0] as { n: number }).n];
  };
  expect(await open({})).toEqual([302, 0]);
  expect(await open({ 'sec-fetch-user': '?1' })).toEqual([302, 1]);
});

it('后台首页列出连续失败的商家、停掉的抓取和还没恢复的任务', async () => {
  const { db, d1 } = fakeD1();
  await importBatch(d1, batch([plan('a')]));
  const env = { DB: d1, SITE_NAME: 'test', AI_MODEL: 'test', ADMIN_PASSWORD: 'test' } as never;
  const issues = async () => {
    const res = await worker.fetch(new Request('http://localhost/admin', { headers: { Cookie: 'session=' + await createSession('test', now()) } }), env, {} as ExecutionContext);
    return /需要处理.*?<ul>(.*?)<\/ul>/s.exec(await res.text())?.[1]!.match(/<li>/g)?.length ?? 0;
  };
  const crawl = (ok: number, hours: number) => db.exec(`INSERT INTO crawls (at, provider, ok, complete) VALUES (unixepoch() - ${hours * 3600}, 'shop', ${ok}, ${ok})`);
  expect(await issues()).toBe(0);
  crawl(1, 8); crawl(0, 2);
  expect(await issues()).toBe(0);
  crawl(0, 1);
  expect(await issues()).toBe(1);
  crawl(1, 0);
  expect(await issues()).toBe(0);
  db.exec('UPDATE crawls SET at = at - 20 * 3600');
  expect(await issues()).toBe(1);
  db.exec("INSERT INTO runs (job, ok, message) VALUES ('fx', 0, 'HTTP 500')");
  expect(await issues()).toBe(2);
  db.exec("INSERT INTO runs (job, ok, message) VALUES ('fx', 1, '更新 7 种货币')");
  expect(await issues()).toBe(1);
});

describe('打包好的全站数据', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('没变化就沿用手上那份，数据变了、过了一天才重新打包', async () => {
    const { db, d1 } = fakeD1();
    await importBatch(d1, batch([plan('a')]));
    const first = await loadSnapshot(d1);
    expect(await loadSnapshot(d1, first)).toBe(first);
    expect(await loadSnapshot(d1)).toEqual(JSON.parse(JSON.stringify(first)));
    await importBatch(d1, batch([plan('a', { price_cents: 800 })]));
    const next = await loadSnapshot(d1, first);
    expect(next.deals[0]!.plans[0]!.price_cents).toBe(800);
    db.exec("UPDATE snapshot SET built = '1|2020-01-01|1', body = '{}'");
    expect((await loadSnapshot(d1)).deals).toHaveLength(1);
  });
  it('打包途中又写入了新数据，这份旧的不会存下来', async () => {
    const { db, d1 } = fakeD1();
    await importBatch(d1, batch([plan('a')]));
    const slow = { prepare: (q: string) => d1.prepare(q), batch: async (l: never[]) => { const r = await d1.batch(l); await touch(d1).run(); return r; } } as unknown as D1Database;
    await loadSnapshot(slow);
    expect(db.prepare('SELECT body FROM snapshot').all()[0]).toEqual({ body: null });
  });
  it('线上：推广参数和参数顺序不同也只存一份；数据库断开时用旧数据并注明，且不进缓存', async () => {
    const { d1 } = fakeD1();
    await importBatch(d1, batch([plan('a')]));
    const store = new Map<string, Response>();
    vi.stubGlobal('caches', { default: { match: async (k: string) => store.get(k)?.clone(), put: async (k: string, v: Response) => void store.set(k, v) } });
    let down = false;
    const db = new Proxy(d1, { get: (t, k) => { if (down) throw new Error('D1 down'); return Reflect.get(t, k); } });
    const get = async (path: string) => { const wait: Promise<unknown>[] = []; const r = await worker.fetch(new Request('https://shop.example' + path), { DB: db, SITE_NAME: 'test', AI_MODEL: 'test' } as never, { waitUntil: (p: Promise<unknown>) => wait.push(p) } as never); await Promise.all(wait); return r; };
    for (const path of ['/', '/?utm_source=x&utm_medium=y', '/?fbclid=1', '/?region=hongkong&ram=1', '/?ram=1&region=hongkong']) expect((await get(path)).status).toBe(200);
    expect(store.size).toBe(2);
    vi.useFakeTimers({ now: Date.now() + 120_000 });
    try {
      down = true;
      const res = await get('/rank');
      expect(res.status).toBe(200);
      expect(await res.text()).toContain('暂时连不上数据库');
      expect(store.size).toBe(2);
    } finally { vi.useRealTimers(); }
  });
  it('一次查多组保存的条件，按顺序返回', async () => {
    const { d1 } = fakeD1();
    await importBatch(d1, batch([plan('a'), plan('b')]));
    const q = new URLSearchParams([['q', 'region=japan'], ['q', 'region=hongkong']]);
    const res = await worker.fetch(new Request('http://localhost/api/watch?' + q), { DB: d1, SITE_NAME: 'test', AI_MODEL: 'test' } as never, {} as ExecutionContext);
    expect((await res.json<{ count: number }[]>()).map((r) => r.count)).toEqual([0, 2]);
  });
});

describe('演示站', () => {
  it('标注虚构报价并关闭后台、导入和购买跳转', async () => {
    const { db, d1 } = fakeD1();
    db.exec(readFileSync('scripts/demo.sql', 'utf8'));
    const env = { DB: d1, DEMO_MODE: '1', SITE_NAME: 'VPS 捡漏', AI_MODEL: 'test', ADMIN_PASSWORD: 'test', IMPORT_TOKEN: 'test' };
    const request = (path: string, method = 'GET') =>
      worker.fetch(new Request('http://localhost' + path, { method }), env, {} as ExecutionContext);
    const home = await request('/');
    expect(home.headers.get('X-Robots-Tag')).toBe('noindex');
    expect(await home.text()).toContain('报价和库存均为虚构');
    expect((await request('/admin/login')).status).toBe(404);
    expect((await request('/api/import', 'POST')).status).toBe(404);
    expect((await request('/go/1')).status).toBe(404);
  });
  it('跨日刷新不重复添加历史记录，也不改变计划编号或真实数据', async () => {
    const { db, d1 } = fakeD1();
    await importBatch(d1, batch([plan('live')]));
    db.exec(readFileSync('scripts/demo.sql', 'utf8'));
    const rows = () => db.prepare('SELECT id,price_cents FROM quotes ORDER BY id').all();
    const before = rows();
    const original = db.prepare("SELECT checked_at FROM plans WHERE ext_id='live'").all();
    const at = now() + 3 * 86400;
    await refreshDemo(d1, at);
    await refreshDemo(d1, at);
    expect(rows()).toEqual(before);
    expect(db.prepare("SELECT checked_at FROM plans WHERE ext_id='live'").all()).toEqual(original);
    expect(db.prepare('SELECT DISTINCT at FROM events').all()).toEqual([{ at }]);
    expect(db.prepare("SELECT min(at) AS first FROM quotes JOIN plans ON plan_id=plans.id WHERE plans.name='Demo'").all()).toEqual([{ first: at - 6 * 86400 }]);
  });
});
