import { expect, it } from 'vitest';
import { winner } from '../src/views/decision';

it('只标唯一最突出的一格，没写明的不参与', () => {
  expect(winner([7299, 69900, 477600], 'min')).toBe(0);
  expect(winner([1024, null, 2048], 'max')).toBe(2);
  expect(winner([1024, Infinity], 'max')).toBe(1); // 不限流量
  expect(winner([1024, 1024], 'max')).toBe(-1); // 并列
  expect(winner([null, 1024], 'max')).toBe(-1); // 另一个没写明，不能说它更大
});
