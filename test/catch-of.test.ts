import { expect, it } from 'vitest';
import type { Deal } from '../src/db';
import { catchOf, ordinary } from '../src/lib/highlights';

const deal = (title: string, routes: string[] = []) => ({ title, routes }) as unknown as Deal;
it.each([['香港 VPS（仅 IPv6）', [], '没有 IPv4'], ['日本 NAT', ['nat'], '共用 IP'], ['香港 VPS', ['bgp'], undefined]])('%s 的限制写清楚', (title, routes, name) => {
  expect(catchOf(deal(title, routes))?.name).toBe(name);
  expect(ordinary(deal(title, routes))).toBe(!name);
});
