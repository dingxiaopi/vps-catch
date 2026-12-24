import { CURRENCIES, CYCLES, type Currency, type Cycle } from './dict.ts';

/** 每 1 美元可换多少该货币。没取到实时汇率时用这组近似值。 */
export const FALLBACK_RATES: Record<string, number> = { USD: 1, EUR: 0.86, GBP: 0.75, CNY: 7.1, HKD: 7.8, CAD: 1.39, JPY: 155 };
export type Rates = Record<string, number>;

export function annualUsd(priceCents: number, currency: Currency, cycle: Cycle, rates: Rates): number {
  const rate = rates[currency] ?? FALLBACK_RATES[currency] ?? 1;
  return (priceCents / 100 / rate) * CYCLES[cycle].perYear;
}
export function toCny(priceCents: number, currency: Currency, rates: Rates): number {
  const rate = rates[currency] ?? FALLBACK_RATES[currency] ?? 1;
  return (priceCents / 100 / rate) * (rates.CNY ?? FALLBACK_RATES.CNY!);
}

const trim = (n: number) => String(Math.round(n * 100) / 100);
export const money = (cents: number, currency: Currency) =>
  CURRENCIES[currency] + (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));
export const ram = (mb: number | null) => (mb == null ? null : mb < 1024 ? `${mb}M` : `${trim(mb / 1024)}G`);
export const size = (gb: number | null) => (gb == null ? null : gb >= 1000 ? `${trim(gb / (gb % 1024 === 0 ? 1024 : 1000))} TB` : `${gb} GB`);
export const traffic = (gb: number | null) => (gb === -1 ? '不限流量' : size(gb));
export const port = (mbps: number | null) => (mbps == null ? null : mbps >= 1000 ? `${trim(mbps / 1000)} Gbps` : `${mbps} Mbps`);

export const now = () => Math.floor(Date.now() / 1000);
/** 北京时间的 YYYY-MM-DD */
export const beijingDay = (ts = now()) => new Date((ts + 8 * 3600) * 1000).toISOString().slice(0, 10);
/** 是不是真实存在的日期。2027-02-30 这类会被自动进位，进位后对不上的不算 */
export function realDay(s: string | undefined): s is string {
  const time = /^\d{4}-\d\d-\d\d$/.test(s ?? '') ? Date.parse(s!) : NaN;
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === s;
}
export const beijingTime =(ts: number) => new Date((ts + 8 * 3600) * 1000).toISOString().slice(0, 16).replace('T', ' ');

export function ago(ts: number, at = now()): string {
  const s = Math.max(0, at - ts);
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  return `${Math.floor(s / 86400)} 天前`;
}

export const STALE_AFTER = 7 * 86400;
export type Freshness = 'fresh' | 'stale' | 'never';
export const freshness = (checkedAt: number | null, at = now()): Freshness =>
  checkedAt == null ? 'never' : at - checkedAt > STALE_AFTER ? 'stale' : 'fresh';

/** 只接受 http(s) 链接，其余一律当作没填 */
export function httpUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const u = new URL(value.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}
/** 用商家的返佣模板生成链接。{pid} 是商品编号，{url} 是购买页；缺少需要的内容就返回 null。 */
export function affLink(template: string | null, url: string | null): string | null {
  if (!template || !url) return null;
  const pid = /[?&]pid=(\d+)/.exec(url)?.[1];
  if (template.includes('{pid}') && !pid) return null;
  // {url} 放在开头表示在原网址后面加参数，放在中间表示作为参数值，需要编码
  return httpUrl(template.replaceAll('{pid}', pid ?? '').replace(/\{url\}/g, (_, at: number) => (at === 0 ? url : encodeURIComponent(url))));
}
export const slugify = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');

export const annualCny = (p: { price_cents: number; currency: Currency; cycle: Cycle }, rates: Rates) =>
  toCny(p.price_cents, p.currency, rates) * CYCLES[p.cycle].perYear;
