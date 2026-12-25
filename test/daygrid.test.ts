import { expect, it } from 'vitest';
import { dayGrid } from '../src/views/remaining';

it('格子数等于天数，周期超过一年时一格代表几天', () => {
  expect(dayGrid(365, 127)).toMatchObject({ per: 1, total: 365, left: 127 });
  expect(dayGrid(366, 0)).toMatchObject({ per: 1, total: 366, left: 0, kept: '' });
  expect(dayGrid(30, 45)).toMatchObject({ per: 1, total: 30, left: 30, gone: '' }); // 预付了多期，最多全亮
  expect(dayGrid(1096, 1)).toMatchObject({ per: 3, total: 366, left: 1 });
});
