import { expect, it } from 'vitest';
import { findDeals } from '../src/views/admin';

const deal = (id: number, provider_name: string, title: string, status: string, names: string[]) => ({ id, provider_name, title, status, plans: names.map((name) => ({ name })) }) as never;
const all = [deal(1, 'LisaHost', '香港 双 ISP', 'published', ['HK-1']), deal(2, 'LisaHost', '日本 CN2', 'draft', ['JP-Mini', 'JP-Pro']), deal(3, 'BWH', '香港 GIA', 'published', [])];
const ids = (q: string) => findDeals(all, q).map((d) => d.id);

it('后台搜索要求每个词都出现，不分大小写', () => {
  expect(ids('')).toEqual([1, 2, 3]);
  expect(ids('lisa 香港')).toEqual([1]);
  expect(ids('  jp-pro ')).toEqual([2]);
  expect(ids('草稿')).toEqual([2]);
  expect(ids('没有这个')).toEqual([]);
});
it('不会把两个字段首尾相接误当成一个词', () => expect(ids('lisahost香港')).toEqual([]));
