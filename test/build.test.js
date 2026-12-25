import { describe, expect, it } from 'vitest';
import { find, readWant, rescues, trades, unpack, writeWant } from '../public/build.js';
import { areaOf, layers, machine, blueprint } from '../public/machine.js';

const rows = unpack({
  deals: [['a', 'A', '日本', ['japan'], 'plain'], ['b', 'B', '美西', ['us_west'], 'plain'], ['c', 'C', '香港', ['hongkong'], 'premium']],
  plans: [
    [0, 1, 1, 1024, 20, 1000, 100, 100, '¥100/年'], [0, 2, 2, 2048, 40, 2000, 100, 160, '¥160/年'],
    [1, 3, 1, 2048, 20, -1, null, 150, '¥150/年'], [1, 4, 4, 8192, null, -1, null, 900, '¥900/年'],
    [2, 5, 1, 1024, 10, 500, 1000, 400, '¥400/年'],
  ],
});
const want = { ram: 1024, cpu: 1, disk: 20, traffic: 500, region: '', line: '' };

describe('捏一台', () => {
  it('每款取最便宜的一档；没写明硬盘的，有硬盘要求时不算', () => {
    expect(find(rows, want).map((x) => x.id)).toEqual([1, 3]);
    expect(find(rows, { ...want, ram: 8192 })).toEqual([]);
    expect(find(rows, { ...want, ram: 8192, disk: 0 }).map((x) => x.id)).toEqual([4]);
  });
  it('选美国时包含美西，线路分开算，不限流量满足所有流量要求', () => {
    expect(find(rows, { ...want, region: 'us' }).map((x) => x.id)).toEqual([3]);
    expect(find(rows, { ...want, line: 'premium', disk: 0 }).map((x) => x.id)).toEqual([5]);
    expect(find(rows, { ...want, traffic: Infinity }).map((x) => x.id)).toEqual([3]);
  });
  it('加一级多少钱；不加钱就能到的先说清楚；退一级不省钱也照实给 0', () => {
    const by = Object.fromEntries(trades(rows, want).map((t) => [t.key, t]));
    expect(by.ram).toMatchObject({ free: null, up: { to: 2048, more: 50 }, down: { to: 512, save: 0 } });
    expect(by.traffic).toMatchObject({ free: 1000, up: { to: 2000, more: 50 } });
    expect(by.cpu.up).toEqual({ to: 2, more: 60 });
  });
  it('一台都没有时，说出单独放宽哪一项能找到', () => {
    expect(rescues(rows, { ...want, ram: 8192 })).toEqual([{ key: 'ram', to: 2048, year: 150 }, { key: 'disk', to: 0, year: 900 }]);
    expect(rescues(rows, { ...want, region: 'korea' })).toEqual([{ key: 'region', to: '', year: 100 }]);
  });
  it('网址来回不变，乱填的用默认值', () => {
    const odd = { ram: 512, cpu: 0, disk: 160, traffic: Infinity, region: 'japan', line: 'plain' };
    const p = new URLSearchParams(writeWant(odd)), read = (q) => readWant((k) => q.get(k), ['japan'], ['plain']);
    expect(read(p)).toEqual(odd);
    expect(writeWant(want)).toBe('');
    expect(read(new URLSearchParams('ram=x&cpu=999&disk=15&region=mars&line=')))
      .toEqual({ ...want, cpu: 8, disk: 20 });
  });
});

describe('小机器', () => {
  it('内存每翻一倍多一层，最多 9 层', () => {
    expect([null, 128, 256, 512, 1024, 6144, 65536, 1e6].map(layers)).toEqual([0, 1, 1, 2, 3, 6, 9, 9]);
  });
  it('横跨大区的不归到其中一个', () => {
    expect([areaOf(['japan', 'korea']), areaOf(['japan', 'us']), areaOf([]), areaOf(['other'])]).toEqual(['asia', 'any', 'any', 'any']);
  });
  it('配置全空也画得出来，标注文字会转义', () => {
    expect(machine({})).not.toMatch(/NaN|undefined/);
    expect(blueprint({ ram: 1024 }, { cpu: ['<b>', 'x'], ram: ['1', 'x'], disk: [null, 'x'], net: [null, 'x'] })).toContain('&lt;b&gt;');
  });
});
