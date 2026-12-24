import { loadSnapshot, logRun, touch, type InboxItem } from './db';
import type { Env } from './env';
import { classifyPage } from './lib/check';
import { aiRequest, extractByRules, looksLikeOffer, normalizeAi, type Extracted } from './lib/extract';
import { parseFeed } from './lib/feed';
import { CURRENCIES, type Region } from './lib/dict';
import { floors, offers } from './lib/market';
import { beijingDay, now } from './lib/format';

const FEEDS = [
  { source: 'LowEndTalk', url: 'https://lowendtalk.com/categories/offers/feed.rss' },
  { source: 'LowEndBox', url: 'https://lowendbox.com/feed/' },
];
const UA = { 'user-agent': 'Mozilla/5.0 (compatible; vps-deals-bot/1.0)' };
const get = (url: string) => fetch(url, { headers: UA, signal: AbortSignal.timeout(20_000), redirect: 'follow' });
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** 读论坛 RSS，把近 30 天的新帖放进待审核。旧帖和重复的会跳过。 */
export async function collectFeeds(env: Env): Promise<string> {
  const known = (await env.DB.prepare('SELECT name FROM providers').all<{ name: string }>()).results.map((r) => r.name);
  const notes: string[] = [];
  let failed = 0;
  for (const feed of FEEDS) {
    try {
      const res = await get(feed.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const items = parseFeed(await res.text()).filter((i) => i.publishedAt == null || i.publishedAt > now() - 30 * 86400);
      if (items.length === 0) { notes.push(`${feed.source} 没有近期帖子`); continue; }
      const insert = env.DB.prepare('INSERT INTO inbox (source, guid, url, title, excerpt, published_at, status, extracted, ai_state) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT (guid) DO NOTHING');
      const results = await env.DB.batch(items.map((i) => {
        const e = extractByRules(i.title, i.excerpt, known);
        const offer = looksLikeOffer(i.title, e);
        return insert.bind(feed.source, i.guid, i.url, i.title, i.excerpt, i.publishedAt, offer ? 'new' : 'ignored', JSON.stringify(e), offer ? 'pending' : 'skip');
      }));
      notes.push(`${feed.source} 新增 ${results.reduce((n, r) => n + r.meta.changes, 0)} 条`);
    } catch (e) {
      failed++;
      notes.push(`${feed.source} 失败：${reason(e)}`);
    }
  }
  const message = notes.join('；');
  if (failed === FEEDS.length) throw new Error(message);
  return message;
}

/** 用 Workers AI 补全待审核条目。AI 不可用时保留规则提取的结果，不影响审核。 */
export async function enrichInbox(env: Env, limit = 5): Promise<string> {
  if (!env.AI) return '没有配置 AI，使用规则提取';
  const { results } = await env.DB.prepare("SELECT * FROM inbox WHERE status = 'new' AND ai_state = 'pending' ORDER BY published_at DESC LIMIT ?").bind(limit).all<InboxItem>();
  let done = 0, error = '';
  for (const item of results) {
    let out: { response?: unknown };
    try {
      out = (await env.AI.run(env.AI_MODEL as keyof AiModels, aiRequest(item.title, item.excerpt) as never)) as typeof out;
    } catch (e) {
      // 服务本身不可用或额度用完：条目留着下次再试。只有模型给不出 JSON 才算这一条失败。
      if (!/json mode/i.test(reason(e))) throw new Error(`AI 暂时不可用，已处理 ${done} 条，其余下次再试（${reason(e)}）`);
      out = {};
    }
    try {
      const merged = normalizeAi(out.response, item.title, item.excerpt, JSON.parse(item.extracted) as Extracted);
      await env.DB.prepare("UPDATE inbox SET extracted = ?, ai_state = 'done' WHERE id = ?").bind(JSON.stringify(merged), item.id).run();
      done++;
    } catch (e) {
      error = reason(e);
      await env.DB.prepare("UPDATE inbox SET ai_state = 'failed' WHERE id = ?").bind(item.id).run();
    }
  }
  return `AI 处理 ${done}/${results.length} 条${error ? `（${error}）` : ''}`;
}

/** 只处理后台手工填了核验网址的档位。每次挑最久没查的 15 档，打开商家页面核对。查不出结论就保留原状态并记下原因。 */
export async function checkPlans(env: Env, limit = 15): Promise<string> {
  const { results } = await env.DB.prepare(
    `SELECT pl.id, pl.check_url, pl.check_text FROM plans pl JOIN deals d ON d.id = pl.deal_id
     WHERE pl.check_url IS NOT NULL AND pl.replaced_by IS NULL AND d.status = 'published' ORDER BY pl.tried_at IS NOT NULL, pl.tried_at LIMIT ?`,
  ).bind(limit).all<{ id: number; check_url: string; check_text: string | null }>();
  if (!results.length) return '';
  let ok = 0;
  const check = async (p: (typeof results)[number]) => {
    let r;
    try {
      const res = await get(p.check_url);
      r = classifyPage(res.status, await res.text(), p.check_text);
    } catch (e) {
      r = { error: reason(e) };
    }
    if ('error' in r) return env.DB.prepare('UPDATE plans SET tried_at = ?, check_error = ? WHERE id = ?').bind(now(), r.error.slice(0, 200), p.id).run();
    ok++;
    return env.DB.prepare('UPDATE plans SET tried_at = ?1, checked_at = ?1, check_error = NULL, stock_count=NULL, stock = ?2 WHERE id = ?3').bind(now(), r.stock, p.id).run();
  };
  // 同一家商家逐个访问（并发访问同一站点容易被卡住），最多同时访问 5 家
  const queue = [...Map.groupBy(results, (p) => new URL(p.check_url).host).values()];
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let group = queue.shift(); group; group = queue.shift()) for (const p of group) await check(p);
  }));
  await touch(env.DB).run();
  return `核验 ${results.length} 档，成功 ${ok} 档`;
}

export async function refreshRates(env: Env): Promise<string> {
  const res = await get('https://open.er-api.com/v6/latest/USD');
  if (!res.ok) throw new Error(`汇率接口 HTTP ${res.status}`);
  const { rates } = await res.json<{ rates?: Record<string, number> }>();
  const rows = Object.keys(CURRENCIES).flatMap((c) => (typeof rates?.[c] === 'number' && rates[c] > 0 ? [[c, rates[c]] as const] : []));
  if (rows.length === 0) throw new Error('汇率接口没有返回数据');
  await env.DB.batch(rows.map(([c, r]) => env.DB.prepare('INSERT INTO fx VALUES (?, ?, unixepoch()) ON CONFLICT (currency) DO UPDATE SET per_usd = excluded.per_usd, updated_at = excluded.updated_at').bind(c, r)));
  await touch(env.DB).run();
  return `更新 ${rows.length} 种货币`;
}

export async function cleanup(env: Env): Promise<string> {
  const [ended] = await env.DB.batch([
    env.DB.prepare("UPDATE deals SET status = 'ended', updated_at = unixepoch() WHERE status = 'published' AND ends_on < ?").bind(beijingDay()),
    env.DB.prepare('DELETE FROM runs WHERE at < unixepoch() - 30 * 86400'),
    env.DB.prepare('DELETE FROM events WHERE at < unixepoch() - 180 * 86400'),
    env.DB.prepare('DELETE FROM crawls WHERE at < unixepoch() - 90 * 86400'),
    env.DB.prepare('DELETE FROM login_attempts WHERE at < unixepoch() - 86400'),
    env.DB.prepare("DELETE FROM inbox WHERE status = 'ignored' AND created_at < unixepoch() - 90 * 86400"),
  ]);
  await touch(env.DB).run();
  return `下架 ${ended!.meta.changes} 条过期优惠`;
}

/** 记下今天的捡漏线，攒出底价走势。只用近 24 小时核验过的报价，抓取停了就不记，免得旧价格冒充新的一天 */
export async function recordFloors(env: Env): Promise<string> {
  const { deals, rates } = await loadSnapshot(env.DB);
  const fresh = deals.map((d) => ({ ...d, plans: d.plans.filter((p) => (p.checked_at ?? 0) > now() - 86400) }));
  const areas = ['', ...new Set(deals.flatMap((d) => d.regions).flatMap((r) => (r === 'other' ? [] : r.startsWith('us_') ? [r, 'us' as const] : [r])))] as ('' | Region)[];
  const insert = env.DB.prepare('INSERT INTO floors (day, region, ram, cny, plan_id) VALUES (?, ?, ?, ?, ?) ON CONFLICT (region, ram, day) DO UPDATE SET cny = excluded.cny, plan_id = excluded.plan_id');
  const rows = areas.flatMap((area) => floors(offers(fresh, rates, area)).map((f) => insert.bind(beijingDay(), area, f.band, Math.round(f.best.year * 100) / 100, f.best.plan.id)));
  if (!rows.length) return '近 24 小时没有核验过的报价，今天不记底价';
  await env.DB.batch([...rows, env.DB.prepare("DELETE FROM floors WHERE day < date('now', '-400 days')")]);
  return `记录 ${areas.length} 个范围的底价，共 ${rows.length} 条`;
}

export const JOBS = {
  feeds: { label: '采集论坛优惠', run: collectFeeds },
  ai: { label: 'AI 补全配置', run: (env: Env) => enrichInbox(env) },
  check: { label: '核验价格库存', run: (env: Env) => checkPlans(env) },
  fx: { label: '更新汇率', run: refreshRates },
  floors: { label: '记录每日底价', run: recordFloors },
  cleanup: { label: '下架过期优惠', run: cleanup },
} as const;
export type JobName = keyof typeof JOBS;

/** 运行并记录结果；一个任务失败不影响其他任务 */
export async function runJob(env: Env, name: JobName): Promise<{ ok: boolean; message: string }> {
  let ok = true, message: string;
  try {
    message = await JOBS[name].run(env);
  } catch (e) {
    ok = false;
    message = reason(e);
  }
  // 没有要做的就不留记录
  if (message) await logRun(env.DB, name, ok, message);
  return { ok, message };
}
