import { expect, test } from 'vitest';
import { DIALS } from '../public/build.js';
import { JOBS, LADDERS, TERMS, fileSeconds, perTb, span } from '../src/lib/learn';
import { METRICS } from '../src/lib/market';

test('百科里的换算', () => {
  expect(span(fileSeconds(100))).toBe('1.3 分钟');
  expect(span(fileSeconds(1000, 1000))).toBe('2.2 小时');
  expect(perTb).toMatchObject({ pages: 500000, videoHours: 444 });
  expect(perTb.steadyMbps).toBeCloseTo(3.09, 2);
});
test('每一档都在行情图和捏一台的刻度上，点进去看到的条件才一致', () => {
  for (const { key, tiers } of LADDERS) for (const [at] of tiers) { expect(METRICS[key].bands).toContain(at); expect(DIALS[key].steps).toContain(at); }
  for (const { need } of JOBS) for (const k of ['ram', 'cpu', 'disk', 'traffic'] as const) expect(DIALS[k].steps).toContain(need[k]);
});
test('名词不重复', () => {
  const names = TERMS.flatMap((g) => g.items.map(([n]) => n));
  expect(new Set(names).size).toBe(names.length);
});
