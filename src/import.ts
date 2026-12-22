import type { Batch } from '../collector/convert';
import { CURRENCIES, CYCLES, FACTS, REGIONS, type FactKind, ROUTES, STOCKS, isKey, pickKeys } from './lib/dict';
import { touch } from './db';
import { httpUrl, now } from './lib/format';

const text = (v: unknown, max = 200) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const renewal = (v: Batch['plans'][number]['renewal']) => v && {
  cents: v.cents == null ? null : need(Number.isSafeInteger(v.cents) && v.cents > 0 && v.cents, '续费价格'),
  source: need(httpUrl(v.source), '续费出处'), date: need(/^\d{4}-\d\d-\d\d$/.test(v.date) && v.date, '续费核对日期'),
};
const need = <T>(v: T | null | undefined | false, what: string): T => {
  if (v == null || v === false) throw new Error(`导入数据不对：${what}`);
  return v;
};

/** 检查抓取程序发来的数据，不合格就整份拒绝 */
export function parseBatch(raw: unknown): Batch {
  need(raw && typeof raw === 'object', '格式');
  const b = raw as Batch;
  const slug = need(text(b.provider?.slug, 60), '商家编号');
  need(/^[a-z0-9-]+$/.test(slug), '商家编号');
  need(Array.isArray(b.deals) && Array.isArray(b.plans) && b.plans.length > 0 && b.plans.length <= 1000 && b.deals.length <= 300, '数量');
  const deals = b.deals.map((d) => ({
    ext_id: need(text(d.ext_id), '优惠编号'), slug: need(/^[a-z0-9-]{3,80}$/.test(d.slug) && d.slug, '优惠网址'), title: need(text(d.title), '标题'),
    regions: pickKeys(REGIONS, d.regions ?? []), location: text(d.location), routes: pickKeys(ROUTES, d.routes ?? []), source_url: need(httpUrl(d.source_url), '来源链接'),
  }));
  const ids = new Set(deals.map((d) => d.ext_id));
  const plans = b.plans.map((p) => ({
    ext_id: need(text(p.ext_id), '套餐编号'), deal: need(ids.has(p.deal) && p.deal, '套餐所属优惠'), sort: num(p.sort) ?? 0, name: need(text(p.name), '套餐名'),
    cpu: num(p.cpu), ram_mb: num(p.ram_mb), disk_gb: num(p.disk_gb), disk_type: text(p.disk_type, 10), traffic_gb: num(p.traffic_gb), port_mbps: num(p.port_mbps),
    price_cents: need(Number.isSafeInteger(p.price_cents) && p.price_cents > 0 && p.price_cents, '价格'),
    currency: need(isKey(CURRENCIES, p.currency) && p.currency, '货币'), cycle: need(isKey(CYCLES, p.cycle) && p.cycle, '付款周期'),
    stock_count: Number.isSafeInteger(p.stock_count) && p.stock_count!>=0?p.stock_count:null,
    stock: need(isKey(STOCKS, p.stock) && p.stock, '库存'), checked_at: Math.min(need(num(p.checked_at), '核验时间'), now()), url: need(httpUrl(p.url), '购买链接'),
    setup_cents: Number.isSafeInteger(p.setup_cents) && p.setup_cents! > 0 ? p.setup_cents : null, renewal: renewal(p.renewal) ?? null,
  }));
  return { provider: { slug, name: need(text(b.provider.name, 60), '商家名称'), website: need(httpUrl(b.provider.website), '商家官网') }, complete: b.complete === true, deals, plans };
}

type Row = { id: number; ext_id: string; name: string | null; url: string | null; cycle: string; currency: string; price_cents: number; pending_cents: number | null; checked_at: number | null };
type Incoming = Batch['plans'][number] & { pending_cents: number | null };

const sameProduct = (p: { name: string | null; url: string | null; cycle: string; currency: string }) =>
  [p.url, p.cycle, p.currency, (p.name ?? '').toLowerCase().replace(/[-\s]/g, '')].join('|');
/** 上面名称规则的 SQL 写法，和 current_quotes 视图里的一致 */
const plain = (col: string) => `lower(replace(replace(${col},'-',''),' ',''))`;
/** 两次抓取至少隔这么久才算“又看了一次”，同一份数据重复导入不算 */
const AGAIN = 600;
/** 一下子跌到三成以下或涨到三倍以上，多半是读错了，等下一次抓取确认 */
export const priceJump = (before: number, after: number) => after < before * 0.3 || after > before * 3;

/**
 * 写入之前和库里的旧数据对一遍：
 * - 商品名写法变了（“VDS-1” 和 “VDS 1”），沿用原来那一档，不另存一份；
 * - 价格突变先保留旧价，记下新价，连续两次读到同样的价格才采用。
 */
export function reconcile(rows: Row[], plans: Batch['plans']) {
  const known = new Map(rows.map((r) => [r.ext_id, r]));
  const incoming = new Set(plans.map((p) => p.ext_id));
  const orphans = Map.groupBy(rows.filter((r) => !incoming.has(r.ext_id)), sameProduct);
  const renamed: { id: number; ext_id: string }[] = [], replaced: { id: number; by: number }[] = [];
  const out = plans.map((p): Incoming => {
    let old = known.get(p.ext_id);
    const twins = orphans.get(sameProduct(p)) ?? [];
    if (!old && twins.length === 1) {
      old = twins[0]!;
      renamed.push({ id: old.id, ext_id: p.ext_id });
    } else if (old) for (const t of twins) replaced.push({ id: t.id, by: old.id });
    orphans.delete(sameProduct(p));
    const confirmed = old?.pending_cents === p.price_cents && p.checked_at - (old.checked_at ?? 0) >= AGAIN;
    if (!old || old.currency !== p.currency || old.cycle !== p.cycle || !priceJump(old.price_cents, p.price_cents) || confirmed) return { ...p, pending_cents: null };
    return { ...p, price_cents: old.price_cents, pending_cents: p.price_cents, stock: 'unknown', stock_count: null, renewal: null };
  });
  return { plans: out, renamed, replaced, held: out.filter((p) => p.pending_cents != null).length };
}

/**
 * 写入一家商家。新优惠直接发布；已有的优惠只更新规格、价格和库存，
 * 后台改过的标题、说明、上下架状态都保留，后台删掉的档位（replaced_by 指向自己）不会再出现。整份数据用一条 SQL 写入，避开免费版的查询次数限制。
 */
export async function importBatch(db: D1Database, b: Batch): Promise<string> {
  const mine = 'SELECT d.id FROM deals d JOIN providers p ON p.id = d.provider_id WHERE p.slug = ?1 AND d.ext_id IS NOT NULL';
  const rows = (await db.prepare(`SELECT id, ext_id, name, url, cycle, currency, price_cents, pending_cents, checked_at, stock FROM plans
    WHERE ext_id IS NOT NULL AND (replaced_by IS NULL OR replaced_by = id) AND deal_id IN (${mine})`).bind(b.provider.slug).all<Row & { stock: string }>()).results;
  const fix = reconcile(rows, b.plans);
  // 一下子少了一半以上，更可能是商家改版导致没读全，不能当成下架
  const trusted = b.complete && b.plans.length * 2 >= rows.filter((r) => r.stock !== 'out_of_stock').length;
  const deals = JSON.stringify(b.deals.map((d) => ({ ...d, regions: d.regions.join(','), routes: d.routes.join(',') })));
  const plans = JSON.stringify(fix.plans);
  const statements = [
    db.prepare('UPDATE plans SET ext_id = v ->> \'ext_id\' FROM (SELECT value AS v FROM json_each(?1)) WHERE plans.id = v ->> \'id\'').bind(JSON.stringify(fix.renamed)),
    db.prepare('UPDATE plans SET replaced_by = v ->> \'by\' FROM (SELECT value AS v FROM json_each(?1)) WHERE plans.id = v ->> \'id\'').bind(JSON.stringify(fix.replaced)),
    db.prepare('INSERT INTO providers (slug, name, website) VALUES (?, ?, ?) ON CONFLICT (slug) DO NOTHING').bind(b.provider.slug, b.provider.name, b.provider.website),
  ];
  const add = (s: D1PreparedStatement) => statements.push(s) - 1;
  const created = add(db.prepare(`INSERT INTO deals (ext_id, slug, provider_id, title, regions, location, routes, source_url, url, status)
      SELECT v ->> 'ext_id', v ->> 'slug', (SELECT id FROM providers WHERE slug = ?1), v ->> 'title', v ->> 'regions', v ->> 'location', v ->> 'routes', v ->> 'source_url', v ->> 'source_url', 'published'
      FROM (SELECT value AS v FROM json_each(?2)) WHERE true ON CONFLICT (ext_id) DO NOTHING`).bind(b.provider.slug, deals));
  // 要在更新价格之前比对，才知道原来是多少。missed > 0 的缺货是推断出来的，再次看到时不算补货
  const changed = add(db.prepare(`INSERT INTO events (plan_id, kind, old_cents, new_cents, spec)
      SELECT p.id, iif(p.price_cents <> v ->> 'price_cents', 'price', 'restock'), p.price_cents, v ->> 'price_cents', c.spec
      FROM (SELECT value AS v FROM json_each(?1)) JOIN plans p ON p.ext_id = v ->> 'ext_id'
      JOIN current_quotes c ON c.plan_id=p.id
      WHERE p.deal_id=(SELECT id FROM deals WHERE ext_id=v ->> 'deal') AND ${plain('p.name')} IS ${plain("(v ->> 'name')")} AND p.replaced_by IS NOT p.id
        AND p.cpu IS (v ->> 'cpu') AND p.ram_mb IS (v ->> 'ram_mb') AND p.disk_gb IS (v ->> 'disk_gb')
        AND p.disk_type IS (v ->> 'disk_type') AND p.traffic_gb IS (v ->> 'traffic_gb') AND p.port_mbps IS (v ->> 'port_mbps')
        AND p.currency = v ->> 'currency' AND p.cycle = v ->> 'cycle'
        AND (p.price_cents <> v ->> 'price_cents' OR (p.stock = 'out_of_stock' AND p.missed = 0 AND v ->> 'stock' = 'in_stock'))`).bind(plans));
  add(db.prepare(`INSERT INTO plans (ext_id, deal_id, sort, name, cpu, ram_mb, disk_gb, disk_type, traffic_gb, port_mbps, price_cents, currency, cycle, stock, stock_count, checked_at, url, setup_cents, pending_cents, first_seen)
      SELECT v ->> 'ext_id', (SELECT id FROM deals WHERE ext_id = v ->> 'deal'), v ->> 'sort', v ->> 'name', v ->> 'cpu', v ->> 'ram_mb', v ->> 'disk_gb', v ->> 'disk_type',
        v ->> 'traffic_gb', v ->> 'port_mbps', v ->> 'price_cents', v ->> 'currency', v ->> 'cycle', v ->> 'stock', v ->> 'stock_count', v ->> 'checked_at', v ->> 'url', v ->> 'setup_cents', v ->> 'pending_cents', v ->> 'checked_at'
      FROM (SELECT value AS v FROM json_each(?1)) WHERE true
      ON CONFLICT (ext_id) DO UPDATE SET deal_id = excluded.deal_id, sort = excluded.sort, name = excluded.name, cpu = excluded.cpu, ram_mb = excluded.ram_mb,
        disk_gb = excluded.disk_gb, disk_type = excluded.disk_type, traffic_gb = excluded.traffic_gb, port_mbps = excluded.port_mbps, price_cents = excluded.price_cents,
        currency = excluded.currency, cycle = excluded.cycle, stock = excluded.stock, stock_count=excluded.stock_count, checked_at = excluded.checked_at, url = excluded.url, setup_cents = excluded.setup_cents,
        pending_cents = excluded.pending_cents, missed = 0, replaced_by = iif(plans.replaced_by = plans.id, plans.id, NULL)`).bind(plans));
  // 续费证据：日期更新的才覆盖，后台填的较新记录不动；官网撤掉承诺时，只撤从同一页来的
  add(db.prepare(`UPDATE plans SET renewal_cents = r ->> 'cents', renewal_source = iif(r ->> 'cents' IS NULL, NULL, r ->> 'source'), renewal_date = iif(r ->> 'cents' IS NULL, NULL, r ->> 'date')
      FROM (SELECT value ->> 'ext_id' AS ext, value -> 'renewal' AS r FROM json_each(?1) WHERE value ->> 'renewal' IS NOT NULL)
      WHERE plans.ext_id = ext AND iif(r ->> 'cents' IS NULL, plans.renewal_source = r ->> 'source', plans.renewal_date IS NULL OR plans.renewal_date < r ->> 'date')`).bind(plans));
  let gone = -1;
  if (trusted) {
    const absent = `ext_id IS NOT NULL AND replaced_by IS NULL AND deal_id IN (${mine}) AND ext_id NOT IN (SELECT value ->> 'ext_id' FROM json_each(?2))`;
    // 早先就缺货、这次仍然没有的，也算刚核验过，不然几天后会变成“可能已过期”。放在前面，免得和下一句重复处理
    add(db.prepare(`UPDATE plans SET checked_at = unixepoch() WHERE stock = 'out_of_stock' AND ${absent}`).bind(b.provider.slug, plans));
    gone = add(db.prepare(`UPDATE plans SET stock = iif(missed > 0, 'out_of_stock', 'unknown'), missed = missed + 1, stock_count = NULL, checked_at = unixepoch()
      WHERE stock <> 'out_of_stock' AND (missed = 0 OR checked_at <= unixepoch() - ${AGAIN}) AND ${absent}`).bind(b.provider.slug, plans));
  }
  // 以前没有线路、这次有了的补上；后台保存过的不动
  add(db.prepare(`UPDATE deals SET routes = v ->> 'routes' FROM (SELECT value AS v FROM json_each(?1))
    WHERE deals.ext_id = v ->> 'ext_id' AND deals.routes = '' AND v ->> 'routes' <> '' AND deals.updated_at = deals.created_at`).bind(deals));
  add(touch(db));
  const results = await db.batch(statements);
  const count = (i: number) => results[i]!.meta.changes;
  const inStock = fix.plans.filter((p) => p.stock === 'in_stock').length;
  return `${b.provider.name}：更新 ${b.plans.length} 档（${inStock} 档可下单），新增 ${count(created)} 组，改价或补货 ${count(changed)} 档`
    + (trusted ? `，官网没再看到 ${count(gone)} 档` : '，这次没读全，没有判断下架')
    + (fix.held ? `，${fix.held} 档价格突变待确认` : '');
}

/** 每家商家这一轮抓取的结果，成功失败都记，后台“数据健康”页用 */
export type CrawlReport = { provider: string; ok: boolean; complete: boolean; plans: number; skipped: number; ms: number | null; error: string | null };
export function parseReports(raw: unknown): CrawlReport[] {
  need(Array.isArray(raw) && raw.length <= 300, '抓取报告');
  return (raw as Record<string, unknown>[]).map((r) => ({
    provider: need(text(r?.provider, 60), '商家编号'), ok: r.ok === true, complete: r.complete === true, plans: num(r.plans) ?? 0, skipped: num(r.skipped) ?? 0,
    ms: num(r.ms), error: typeof r.error === 'string' && r.error ? r.error.slice(0, 200) : null,
  }));
}
export const saveReports = (db: D1Database, reports: CrawlReport[]) =>
  db.prepare(`INSERT INTO crawls (provider, ok, complete, plans, skipped, ms, error)
    SELECT v ->> 'provider', v ->> 'ok', v ->> 'complete', v ->> 'plans', v ->> 'skipped', v ->> 'ms', v ->> 'error' FROM (SELECT value AS v FROM json_each(?))`).bind(JSON.stringify(reports)).run();

/** 商家资料。来源是 collector/profiles.json，每一条都要有官网出处和核对日期 */
export type Profile = { slug: string; facts: { kind: FactKind; body: string; source: string; checked_on: string }[] };
export function parseProfiles(raw: unknown): Profile[] {
  need(Array.isArray(raw) && raw.length <= 300, '商家资料');
  return (raw as Profile[]).map((p) => ({
    slug: need(text(p?.slug, 60), '商家编号'),
    facts: need(Array.isArray(p.facts) && p.facts, '资料').map((f) => ({
      kind: need(isKey(FACTS, f?.kind) && f.kind, '资料种类'), body: need(text(f.body, 400), '资料内容'), source: need(httpUrl(f.source), '资料出处'),
      checked_on: need(/^\d{4}-\d\d-\d\d$/.test(f.checked_on) && f.checked_on, '核对日期'),
    })),
  }));
}
/** 核对日期更新的才覆盖，后台改过的不会被旧资料盖掉 */
export async function saveProfiles(db: D1Database, profiles: Profile[]): Promise<number> {
  const rows = profiles.flatMap((p) => p.facts.map((f) => ({ slug: p.slug, ...f })));
  const done = await db.prepare(`INSERT INTO provider_facts (provider_id, kind, body, source, checked_on)
    SELECT p.id, v ->> 'kind', v ->> 'body', v ->> 'source', v ->> 'checked_on' FROM (SELECT value AS v FROM json_each(?)) JOIN providers p ON p.slug = v ->> 'slug' WHERE true
    ON CONFLICT (provider_id, kind) DO UPDATE SET body = excluded.body, source = excluded.source, checked_on = excluded.checked_on WHERE excluded.checked_on > provider_facts.checked_on`).bind(JSON.stringify(rows)).run();
  return done.meta.changes;
}
