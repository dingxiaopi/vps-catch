import type { Stock } from './dict';

export type CheckResult = { stock: Stock } | { error: string };
const SOLD_OUT = /out of stock|sold out|currently unavailable|(?<![\d.,])0 available|缺货|售罄|已售完/i;
const CHALLENGE = /just a moment\.\.\.|cf-chl|challenge-platform\/h|attention required! \| cloudflare|verify you are human/i;

/** 判断商家页面。只有看到明确证据才下结论，否则返回 error，由人工核对。 */
export function classifyPage(status: number, html: string, mustContain: string | null): CheckResult {
  if (CHALLENGE.test(html) || status === 403 || status === 503) return { error: `被商家拦截（HTTP ${status}）` };
  if (status === 404 || status === 410) return { error: `页面不存在（HTTP ${status}）` };
  if (status < 200 || status >= 300) return { error: `HTTP ${status}` };
  const text = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  const soldOut = SOLD_OUT.test(text);
  // 单个商品的缺货页通常很短，而且不显示价格
  if (soldOut && text.length < 2500 && (!mustContain || !text.includes(mustContain))) return { stock: 'out_of_stock' };
  if (!mustContain) return { error: '没填核对文字，无法确认价格' };
  const at = text.indexOf(mustContain);
  if (at < 0) return { error: `页面上找不到“${mustContain}”，价格可能变了` };
  if (!soldOut) return { stock: 'in_stock' };
  // 一页有多个套餐时，别的套餐缺货不能算到这一档头上
  return text.length < 2500 ? { stock: 'out_of_stock' } : { error: '页面上有缺货字样，分不清是不是这一档，请人工核对' };
}
