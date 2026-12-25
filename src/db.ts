import type { Currency, Cycle, FactKind, Region, Renewal, Route, Stock } from './lib/dict';
import { FALLBACK_RATES, beijingDay, type Rates } from './lib/format';

export type Provider = { id: number; slug: string; name: string; website: string | null; payment: string | null; founded: number | null; summary: string | null; aff_template: string | null; created_at: number };
export type Plan = {
  id: number; deal_id: number; sort: number; name: string | null; cpu: number | null; ram_mb: number | null;
  disk_gb: number | null; disk_type: string | null; traffic_gb: number | null; port_mbps: number | null;
  price_cents: number; currency: Currency; cycle: Cycle; stock: Stock; stock_count?: number | null; checked_at: number | null;
  check_url: string | null; check_text: string | null; tried_at: number | null; check_error: string | null; url: string | null; ext_id: string | null;
  /** 首次购买另收一次的设置费，和价格同币种。空表示没写明 */
  setup_cents?: number | null;
  renewal_cents?: number | null; renewal_date?: string | null; renewal_source?: string | null;
  /** 连续几次完整抓取没看到；第一次看到的时间；突变后等待确认的新价；被哪一档取代 */
  missed?: number; first_seen?: number | null; pending_cents?: number | null; replaced_by?: number | null;
  /** 近 14 天内降过价时，降价前的价格和最近一次降价的时间 */
  was_cents?: number; cut_at?: number;
  /** 近 14 天内最近一次补货的时间 */
  restock_at?: number;
};
export type Change = {
  plan_id: number; kind: 'price' | 'restock' | 'new'; old_cents: number; new_cents: number; at: number; currency: Currency; cycle: Cycle; stock: Stock; plan: string | null;
  deal_id: number; slug: string; title: string; provider_name: string; provider_slug: string;
};
type DealRow = {
  id: number; slug: string; provider_id: number; title: string; regions: string; location: string | null; routes: string;
  renewal: Renewal; promo_code: string | null; test_ip: string | null; note: string | null; url: string | null; aff_url: string | null;
  source_url: string | null; status: 'draft' | 'published' | 'ended'; is_pick: number; ends_on: string | null;
  created_at: number; updated_at: number; provider_name: string; provider_slug: string; aff_template: string | null; ext_id: string | null;
  /** 最近一次改价、补货或新增档位的时间，只有 liveDeals 会带上 */
  changed_at?: number | null;
};
export type Deal = Omit<DealRow, 'regions' | 'routes'> & { regions: Region[]; routes: Route[]; plans: Plan[] };
export type InboxItem = { id: number; source: string; guid: string; url: string; title: string; excerpt: string; published_at: number | null; status: 'new' | 'drafted' | 'ignored'; extracted: string; ai_state: string; deal_id: number | null };

const SELECT = 'SELECT d.*, p.name AS provider_name, p.slug AS provider_slug, p.aff_template FROM deals d JOIN providers p ON p.id = d.provider_id';
const LIVE = "d.status = 'published' AND (d.ends_on IS NULL OR d.ends_on >= ?)";
const split = (s: string) => (s ? s.split(',') : []);

function assemble(rows: DealRow[], plans: Plan[]): Deal[] {
  const byDeal = Map.groupBy(plans, (p) => p.deal_id);
  return rows.map((r) => ({ ...r, regions: split(r.regions) as Region[], routes: split(r.routes) as Route[], plans: byDeal.get(r.id) ?? [] }));
}

export async function liveDeals(db: D1Database): Promise<{ deals: Deal[]; rates: Rates }> {
  const today = beijingDay();
  const [d, p, fx, cuts] = await db.batch([
    db.prepare(`${SELECT.replace(' FROM', `, (SELECT max(max(coalesce(x.first_seen, 0)), max(coalesce(e.at, 0))) FROM plans x LEFT JOIN events e ON e.plan_id = x.id WHERE x.deal_id = d.id) AS changed_at FROM`)} WHERE ${LIVE} ORDER BY d.is_pick DESC, d.created_at DESC LIMIT 1000`).bind(today),
    db.prepare(`SELECT pl.* FROM plans pl JOIN deals d ON d.id = pl.deal_id WHERE ${LIVE} AND pl.replaced_by IS NULL ORDER BY pl.sort, pl.id`).bind(today),
    db.prepare('SELECT currency, per_usd FROM fx'),
    db.prepare('SELECT plan_id, kind, old_cents, new_cents, at FROM matching_events WHERE at > unixepoch() - 14 * 86400 ORDER BY id DESC'),
  ]);
  const rates = { ...FALLBACK_RATES };
  for (const r of fx!.results as { currency: string; per_usd: number }[]) rates[r.currency] = r.per_usd;
  const plans = p!.results as Plan[];
  const changes = Map.groupBy(cuts!.results as { plan_id: number; kind: string; old_cents: number; new_cents: number; at: number }[], (r) => r.plan_id);
  if (changes.size) for (const x of plans) {
    const list = changes.get(x.id);
    if (!list) continue;
    const prices = list.filter((c) => c.kind === 'price');
    // 事件从新到旧。原价取两周内最早的那次，涨回去就不算降价
    const was = prices.at(-1)?.old_cents;
    if (was && was > x.price_cents) { x.was_cents = was; x.cut_at = prices.find((c) => c.new_cents < c.old_cents)?.at; }
    x.restock_at = list.find((c) => c.kind === 'restock')?.at;
  }
  return { deals: assemble(d!.results as DealRow[], plans).filter((x) => x.plans.length > 0), rates };
}

/** 前台要用的内容有变动时调用，下次访问会重新打包 */
export const touch = (db: D1Database) => db.prepare('UPDATE snapshot SET version = version + 1');
/** 打包内容的格式。改了 Deal 或 Plan 的字段就加一，免得部署后读到旧格式 */
const FORMAT = 2;
/** D1 单行上限 2 MB，留一点余量。超过就不存，每次现查 */
const MAX_BODY = 1_900_000;
export type Snapshot = Awaited<ReturnType<typeof liveDeals>> & { key: string };
/** 全部在售套餐。手上那份还是最新的就原样返回，否则读打包好的；打包过期（数据变了或过了一天）才重新查各张表 */
export async function loadSnapshot(db: D1Database, have?: Snapshot): Promise<Snapshot> {
  const suffix = `|${beijingDay()}|${FORMAT}`;
  const row = await db.prepare("SELECT version, iif(built = version || ?1 AND built IS NOT ?2, body, NULL) AS body FROM snapshot").bind(suffix, have?.key ?? null).first<{ version: number; body: string | null }>();
  const key = row!.version + suffix;
  if (have?.key === key) return have;
  if (row!.body) return { ...(JSON.parse(row!.body) as Awaited<ReturnType<typeof liveDeals>>), key };
  const data = await liveDeals(db);
  const body = JSON.stringify(data);
  // 打包期间又有新数据写入时 version 已经变了，这份就不存
  if (new TextEncoder().encode(body).length < MAX_BODY) await db.prepare('UPDATE snapshot SET body = ?, built = ? WHERE version = ?').bind(body, key, row!.version).run();
  return { ...data, key };
}

export async function getDeal(db: D1Database, by: 'id' | 'slug', value: string | number): Promise<Deal | null> {
  const row = await db.prepare(`${SELECT} WHERE d.${by} = ?`).bind(value).first<DealRow>();
  if (!row) return null;
  const { results } = await db.prepare('SELECT * FROM plans WHERE deal_id = ? AND replaced_by IS NULL ORDER BY sort, id').bind(row.id).all<Plan>();
  return assemble([row], results)[0]!;
}
export const isLive = (d: Deal) => d.status === 'published' && (!d.ends_on || d.ends_on >= beijingDay());

/** 近 30 天的价格和库存变动；指定商家时看近 180 天 */
export const recentChanges = async (db: D1Database, providerId?: number) =>
  (await db.prepare(`SELECT e.plan_id, e.kind, e.old_cents, e.new_cents, e.at, pl.currency, pl.cycle, pl.stock, pl.name AS plan, d.id AS deal_id, d.slug, d.title, p.name AS provider_name, p.slug AS provider_slug
    FROM matching_events e CROSS JOIN plans pl ON pl.id = e.plan_id JOIN deals d ON d.id = pl.deal_id JOIN providers p ON p.id = d.provider_id
    WHERE ${LIVE.replace('?', '?1')} AND pl.replaced_by IS NULL AND e.at > unixepoch() - ?2 * 86400 AND (?3 IS NULL OR d.provider_id = ?3) ORDER BY e.at DESC, e.id LIMIT 300`).bind(beijingDay(), providerId ? 180 : 30, providerId ?? null).all<Change>()).results;

export async function allDeals(db: D1Database): Promise<Deal[]> {
  const [d, p] = await db.batch([db.prepare(`${SELECT} ORDER BY d.updated_at DESC LIMIT 500`), db.prepare('SELECT * FROM plans WHERE replaced_by IS NULL ORDER BY sort, id')]);
  return assemble(d!.results as DealRow[], p!.results as Plan[]);
}
export const providers = async (db: D1Database) =>
  (await db.prepare('SELECT * FROM providers ORDER BY name COLLATE NOCASE').all<Provider>()).results;
export const logRun = (db: D1Database, job: string, ok: boolean, message: string) =>
  db.prepare('INSERT INTO runs (job, ok, message) VALUES (?, ?, ?)').bind(job, ok ? 1 : 0, message.slice(0, 500)).run();

export type Fact = { provider_id: number; kind: FactKind; body: string; source: string | null; checked_on: string };
export const providerFacts = async (db: D1Database, providerId: number) =>
  (await db.prepare("SELECT * FROM provider_facts WHERE provider_id = ? AND body <> ''").bind(providerId).all<Fact>()).results;

export type Quote = Pick<Plan, 'price_cents' | 'stock'> & { at: number; plan_id: number };
export async function quoteHistory(db: D1Database, dealId: number) {
  const { results } = await db.prepare(`SELECT q.plan_id,q.at,q.price_cents,q.stock FROM plans p
    JOIN current_quotes c ON c.plan_id=p.id JOIN quotes q ON q.plan_id=p.id AND q.spec=c.spec
    WHERE p.deal_id=? AND q.at>=unixepoch()-180*86400 ORDER BY q.at DESC,q.id DESC`).bind(dealId).all<Quote>();
  return Map.groupBy(results, q => q.plan_id);
}

export type PlanEvent = Pick<Change, 'old_cents' | 'new_cents' | 'at'> & { kind: 'price' | 'restock' };
/** 一档的降价、涨价和补货，只算和现在同规格的 */
export const planEvents = async (db: D1Database, planId: number) =>
  (await db.prepare('SELECT kind, old_cents, new_cents, at FROM matching_events WHERE plan_id = ? ORDER BY at DESC, id DESC LIMIT 10').bind(planId).all<PlanEvent>()).results;

export type Health = {
  slug: string; name: string; deals: number; plans: number; in_stock: number; stale: number; pending: number; missed: number; incomplete: number;
  last_ok: number | null; last_at: number | null; last_ms: number | null; last_error: string | null; last_complete: number | null; runs: number; ok_runs: number; fails: number;
};
/** 每家商家的抓取情况和数据完整度。出问题的排前面 */
export const health = async (db: D1Database, staleAfter: number) =>
  (await db.prepare(`WITH p AS (
      SELECT d.provider_id, count(DISTINCT d.id) deals, count(*) plans, sum(pl.stock = 'in_stock') in_stock, sum(pl.checked_at IS NULL OR pl.checked_at < unixepoch() - ?1) stale,
        sum(pl.pending_cents IS NOT NULL) pending, sum(pl.missed > 0 AND pl.stock = 'unknown') missed, sum(pl.cpu IS NULL OR pl.ram_mb IS NULL OR pl.disk_gb IS NULL OR pl.traffic_gb IS NULL OR pl.port_mbps IS NULL) incomplete
      FROM plans pl JOIN deals d ON d.id = pl.deal_id WHERE d.status = 'published' AND pl.replaced_by IS NULL GROUP BY d.provider_id),
    c AS (
      SELECT provider, max(at) last_at, max(iif(ok, at, NULL)) last_ok, count(*) runs, sum(ok) ok_runs, max(id) last_id, max(iif(ok, id, 0)) ok_id
      FROM crawls WHERE at > unixepoch() - 30 * 86400 GROUP BY provider)
    SELECT v.slug, v.name, p.*, c.last_at, c.last_ok, coalesce(c.runs, 0) runs, coalesce(c.ok_runs, 0) ok_runs, l.ms last_ms, l.error last_error, l.complete last_complete,
      (SELECT count(*) FROM crawls x WHERE x.provider = v.slug AND x.id > c.ok_id) fails
    FROM p JOIN providers v ON v.id = p.provider_id LEFT JOIN c ON c.provider = v.slug LEFT JOIN crawls l ON l.id = c.last_id
    ORDER BY fails DESC, stale DESC, pending DESC, l.complete, v.name COLLATE NOCASE`).bind(staleAfter).all<Health>()).results;
export const suspects = async (db: D1Database) =>
  (await db.prepare(`SELECT pl.id, pl.name, pl.price_cents, pl.pending_cents, pl.currency, pl.cycle, pl.missed, d.id AS deal_id, d.title, v.name AS provider_name
    FROM plans pl JOIN deals d ON d.id = pl.deal_id JOIN providers v ON v.id = d.provider_id
    WHERE d.status = 'published' AND pl.replaced_by IS NULL AND (pl.pending_cents IS NOT NULL OR (pl.missed > 0 AND pl.stock = 'unknown')) ORDER BY pl.pending_cents IS NULL, pl.id LIMIT 100`)
    .all<{ id: number; name: string | null; price_cents: number; pending_cents: number | null; currency: Currency; cycle: Cycle; missed: number; deal_id: number; title: string; provider_name: string }>()).results;

/** job 是出问题的任务编号，名称由页面去查 */
export type Issue = { text: string; url: string; job?: string };
/** 后台首页的“需要处理”。只列站长能动手解决的，没有就返回空数组 */
export async function attention(db: D1Database, rows: Health[]): Promise<Issue[]> {
  const [last, jobs] = await db.batch([
    db.prepare('SELECT (SELECT max(at) FROM crawls) AS crawl, (SELECT max(updated_at) FROM fx) AS fx, unixepoch() AS now'),
    // 每种任务只看最近一次，后来跑成功了就不再提
    db.prepare("SELECT job, message FROM runs WHERE id IN (SELECT max(id) FROM runs WHERE at > unixepoch() - 7 * 86400 GROUP BY job) AND ok = 0"),
  ]);
  const { crawl, fx, now } = last!.results[0] as { crawl: number | null; fx: number | null; now: number };
  const out: Issue[] = [];
  const hours = (at: number) => Math.floor((now - at) / 3600);
  // 定时抓取每 6 小时一轮，GitHub 偶尔会晚几个小时，连着缺两轮才提醒
  if (crawl && now - crawl > 13 * 3600) out.push({ text: `已经 ${hours(crawl)} 小时没有抓取商家官网，检查定时任务是否还在运行。`, url: '/admin/health' });
  const broken = rows.filter((r) => r.fails >= 2);
  if (broken.length) out.push({ text: `${broken.length} 家连续抓取失败：${broken.slice(0, 5).map((r) => `${r.name}（${r.fails} 次）`).join('、')}${broken.length > 5 ? ' 等' : ''}。`, url: '/admin/health' });
  const pending = rows.reduce((n, r) => n + r.pending, 0);
  if (pending) out.push({ text: `${pending} 档价格突变，等待下一次抓取确认，也可以到官网核对。`, url: '/admin/health' });
  if (fx && now - fx > 3 * 86400) out.push({ text: `汇率已经 ${Math.floor(hours(fx) / 24)} 天没有更新，折合价会不准。`, url: '/admin' });
  for (const r of jobs!.results as { job: string; message: string }[]) out.push({ job: r.job, text: r.message, url: '/admin' });
  return out;
}

export type FloorDay = { day: string; ram: number; cny: number };
/** 近 90 天每天的最低价，region 为空表示不限地区。走势只是附带的，查不到（比如还没跑 0012 迁移）时不影响价格分布图 */
export async function floorHistory(db: D1Database, region: string): Promise<FloorDay[]> {
  try {
    return (await db.prepare('SELECT day, ram, cny FROM floors WHERE region = ? AND day >= ? ORDER BY ram, day').bind(region, beijingDay(Math.floor(Date.now() / 1000) - 90 * 86400)).all<FloorDay>()).results;
  } catch (e) {
    console.error('底价走势没有读到', e);
    return [];
  }
}
