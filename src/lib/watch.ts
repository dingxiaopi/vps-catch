import type { Change, Deal, Plan } from '../db';
import { applyFilters, parseFilters } from './filter';
import { CYCLES } from './dict';
import { annualCny, money, now, type Rates } from './format';

export function watched(deals: Deal[], rates: Rates, query: Record<string, string | undefined>) {
  if (query.plan !== undefined) {
    // 条件关注绑定原档位、商品、币种和付款周期，防止下架后 ID 被复用。
    const { plan, slug, currency, cycle, limit } = query;
    const maximum = limit === undefined ? Infinity : Math.round(Number(limit) * 100);
    deals = deals
      .filter((d) => d.slug === slug)
      .map((d) => ({
        ...d,
        plans: d.plans.filter(
          (p) => p.id === Number(plan) && p.currency === currency && p.cycle === cycle && p.price_cents <= maximum,
        ),
      }));
  }
  const filters = parseFilters({ ...query, stock: '1', sort: 'price' });
  // 订阅按档位匹配，不能只检查同款最低价。过期快照不触发通知。
  const cutoff = now() - 86400;
  return applyFilters(
    deals.flatMap((d) => d.plans.filter((p) => (p.checked_at ?? 0) >= cutoff).map((p) => ({ ...d, plans: [p] }))),
    filters,
    rates,
  );
}
const xml = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
export async function watchFeed(db: D1Database, deals: Deal[], rates: Rates, url: URL) {
  const query = Object.fromEntries(url.searchParams);
  const matches = watched(deals, rates, query);
  const byId = new Map(matches.map((m) => [m.plan.id, m]));
  // 首次见到的在售档位保留一个稳定条目；后续降价、补货各用独立事件编号。
  const changes = (
    await db
      .prepare(
        `SELECT id,plan_id,kind,at,new_cents FROM matching_events
    WHERE at>unixepoch()-30*86400 AND (kind='restock' OR new_cents<old_cents)
    ORDER BY at DESC,id DESC LIMIT 1000`,
      )
      .all<{ id: number; plan_id: number; kind: string; at: number; new_cents: number }>()
  ).results;
  const item = (id: string, d: Deal, p: Plan, title: string, at?: number) => {
    const link = url.origin + '/deals/' + d.slug + '?plan=' + p.id;
    const body = [
      title,
      d.provider_name,
      d.title,
      p.name,
      money(p.price_cents, p.currency) + '/' + CYCLES[p.cycle].label,
      '折合 ¥' + annualCny(p, rates).toFixed(2) + '/年',
    ]
      .filter(Boolean)
      .join(' · ');
    return `<item><title>${xml(body)}</title><link>${xml(link)}</link><guid isPermaLink="false">${xml(url.href)}#${id}</guid>${at ? '<pubDate>' + new Date(at * 1000).toUTCString() + '</pubDate>' : ''}</item>`;
  };
  const seen = new Set<number>();
  const entries = changes.flatMap((c) => {
    const m = byId.get(c.plan_id);
    if (!m || c.new_cents !== m.plan.price_cents || seen.has(c.plan_id)) return [];
    seen.add(c.plan_id);
    return [item('event-' + c.id, m.deal, m.plan, c.kind === 'restock' ? '补货' : '降价', c.at)];
  });
  for (const { deal, plan } of matches) if (!seen.has(plan.id)) entries.push(item('plan-' + plan.id, deal, plan, '符合条件'));
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>VPS 捡漏 · ${xml(query.label?.slice(0, 100) || '套餐提醒')}</title><link>${xml(url.origin)}</link><description>24 小时内核验有货的匹配档位</description>${entries.slice(0, 100).join('')}</channel></rss>`;
}

/** 近 30 天的降价和补货。同一次抓取里同一款的几档合成一条，免得刷屏 */
export function changesFeed(list: Change[], origin: string, site: string): string {
  const good = list.filter((c) => c.kind === 'restock' || (c.kind === 'price' && c.new_cents < c.old_cents));
  const items = [...Map.groupBy(good, (c) => [c.deal_id, c.kind, c.at, c.currency, c.cycle].join('-'))].slice(0, 100).map(([key, group]) => {
    const c = group.reduce((a, b) => (b.new_cents < a.new_cents ? b : a)), price = `${money(c.new_cents, c.currency)}/${CYCLES[c.cycle].label}`;
    const title = `${c.kind === 'restock' ? '补货' : '降价'} · ${c.provider_name} · ${c.title} · ${c.kind === 'price' ? `${money(c.old_cents, c.currency)} → ` : ''}${price}${group.length > 1 ? ` 等 ${group.length} 档` : ''}`;
    return `<item><title>${xml(title)}</title><link>${xml(`${origin}/deals/${c.slug}?plan=${c.plan_id}`)}</link><guid isPermaLink="false">${xml(`${origin}/changes#${key}`)}</guid><pubDate>${new Date(c.at * 1000).toUTCString()}</pubDate></item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${xml(site)} · 降价和补货</title><link>${xml(origin)}/changes</link><description>近 30 天在商家官网看到的降价和补货</description>${items.join('')}</channel></rss>`;
}
