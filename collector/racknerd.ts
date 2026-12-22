import type { Raw } from './convert.ts';

/** RackNerd 的年付特价页。采集程序只读普通款，这一页自己读（2026-12-22 核对，robots.txt 允许） */
export const SPECIALS = 'https://www.racknerd.com/specials/';

const strip = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const base = (at: string) => ({ sourceId: 'racknerd-specials', providerId: 'racknerd', provider: 'RackNerd', sourceUrl: SPECIALS, fetchedAt: at, observedAt: at });

export function parseSpecials(html: string, at: string): Raw[] {
  // 官网常见问题写明“特价款可以一直按同样的价格续费”。每次都重新找这句话，找不到就不再当作续费同价
  const same = /VPS specials are lifetime recurring\.\s*You can renew at the same rate/i.test(strip(html));
  const cards = [...html.matchAll(/<article class="sn-plan[^>]*>([\s\S]*?)<\/article>/g)].map((m) => m[1]!);
  if (!cards.length) throw new Error('RackNerd 特价页的结构变了');
  return cards.map((card) => {
    const text = strip(card);
    const name = strip(/<h3>([\s\S]*?)<\/h3>/.exec(card)?.[1] ?? '');
    const price = strip(/class="sn-price">([\s\S]*?)<\/p>/.exec(card)?.[1] ?? '').replace(/\s/g, '');
    const items = [...card.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => strip(m[1]!));
    const pick = (re: RegExp) => items.find((x) => re.test(x)) ?? '';
    const amount = Number(/^\$(\d+(?:\.\d+)?)\/year$/.exec(price)?.[1]);
    const pid = /https:\/\/my\.racknerd\.com\/cart\.php\?a=add&(?:amp;)?pid=(\d+)/.exec(card)?.[1];
    const soldOut = /sold out|out of stock/i.test(text);
    if (!name || !(amount > 0) || (!pid && !soldOut)) throw new Error(`RackNerd 特价页有一款读不懂：${text.slice(0, 60)}`);
    return {
      ...base(at), id: `racknerd-specials:${pid ? `pid:${pid}` : name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, region: '多地区（下单选择）', route: null, name, title: '年付特价 VPS',
      hardware: [pick(/vCPU/i), pick(/\bRAM\b/i), pick(/storage/i)].join(' / '), bandwidth: [pick(/transfer/i), pick(/port/i)].join(' / '),
      price: `$${amount} /year`, priceValue: amount, currency: 'USD', status: soldOut ? 'unavailable' : 'available',
      orderUrl: pid && !soldOut ? `https://my.racknerd.com/cart.php?a=add&pid=${pid}` : null, sameRenewal: same,
    };
  });
}

/** 读不到时返回一条失败记录，让这家这一轮算“没读全”，不会误判下架 */
export async function racknerdSpecials(agent: string): Promise<Raw[]> {
  const at = new Date().toISOString();
  try {
    const res = await fetch(SPECIALS, { headers: { 'user-agent': agent }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`RackNerd 特价页 HTTP ${res.status}`);
    return parseSpecials(await res.text(), at);
  } catch (e) {
    return [{ ...base(at), id: 'racknerd-specials:error', name: '年付特价', status: 'error', diagnostic: true, error: e instanceof Error ? e.message : String(e) }];
  }
}
