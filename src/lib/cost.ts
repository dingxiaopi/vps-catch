import type { Deal, Plan } from '../db';
import { CYCLES } from './dict';
import { toCny, type Rates } from './format';

/** 每次续费扣多少。没有依据时返回 null，不按首购价猜 */
export const renewalCents = (d: Pick<Deal, 'renewal'>, p: Plan): number | null => p.renewal_cents ?? (d.renewal === 'same' ? p.price_cents : null);
/** 用满几年一共要付多少人民币，按实际扣款次数算，含一次性设置费。需要续费但不知道续费价时返回 null */
export function totalCny(d: Pick<Deal, 'renewal'>, p: Plan, years: number, rates: Rates): number | null {
  const extra = Math.ceil(years * CYCLES[p.cycle].perYear) - 1;
  const renewal = renewalCents(d, p);
  if (extra > 0 && renewal == null) return null;
  return toCny(p.price_cents + (p.setup_cents ?? 0) + extra * (renewal ?? 0), p.currency, rates);
}
