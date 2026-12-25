import { expect, test } from 'vitest';
import { DIALS } from '../public/build.js';
import { JOBS, LADDERS, TERMS, fileSeconds, perTb, span, suits } from '../src/lib/learn';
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
test('这台够做什么：缺一项给出差多少，没注明的不判断，共用 IP 不推荐建站', () => {
  const p = { cpu: 1, ram_mb: 1024, disk_gb: 25, traffic_gb: 1000 }, names = (x: ReturnType<typeof suits>) => x?.ok.map((j) => j.name);
  expect(names(suits(p))).toEqual(['个人博客、作品集', '脚本、机器人、探针', '学 Linux、练手']);
  expect(suits(p)?.next).toBeNull();
  expect(names(suits(p, true))).not.toContain('个人博客、作品集');
  expect(suits({ cpu: 2, ram_mb: 1024, disk_gb: 40, traffic_gb: 1000 })?.next).toMatchObject({ key: 'ram', job: { name: 'Docker 自建服务' } });
  expect(suits({ ...p, disk_gb: null })).toBeNull();
  expect(suits({ ...p, ram_mb: null })).toBeNull();
  expect(names(suits({ cpu: 16, ram_mb: 65536, disk_gb: 2000, traffic_gb: -1 }))).toHaveLength(8);
  expect(suits({ cpu: 1, ram_mb: 256, disk_gb: 3, traffic_gb: 500 })?.ok).toEqual([]);
});
