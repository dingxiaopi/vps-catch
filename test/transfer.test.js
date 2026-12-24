import { expect, it } from 'vitest';
import { parseTransfer } from '../public/offers.js';

const read = (text) => parseTransfer(text, '2026-12-25');

it.each([
  ['出搬瓦工 CN2 GIA，年付 $49.99，2027-03-01 到期，一口价 200 元', { price: 49.99, currency: 'USD', cycle: 'yearly', due: '2027-03-01', ask: 200 }],
  ['【转让】RackNerd 1G\n续费：$10.88/年\n到期时间：2027/8/9\n转让价：60', { price: 10.88, currency: 'USD', cycle: 'yearly', due: '2027-08-09', ask: 60 }],
  ['斯巴达 25元/月 到期日 1月20日 出 20块', { price: 25, currency: 'CNY', cycle: 'monthly', due: '2027-01-20', ask: 20 }],
  ['€36/year, expires 2027.12.01', { price: 36, currency: 'EUR', cycle: 'yearly', due: '2027-12-01', ask: null }],
  ['2026年11月1日买的，2027年11月1日到期，¥99/年，出价：80r', { price: 99, currency: 'CNY', cycle: 'yearly', due: '2027-11-01', ask: 80 }],
  ['【半出半换】明盘1098出大妈Pro.WEE 39.9刀\n续费：$39.9/年\n到期：2027-12-22\n四张重置卡：两张2026-12-31', { price: 39.9, currency: 'USD', cycle: 'yearly', due: '2027-12-22', ask: 1098 }],
  ['【已出】65出Vps.Taxi LA IPv6 Only Mini年付6刀', { price: 6, currency: 'USD', cycle: 'yearly', due: null, ask: 65 }],
])('读转让帖：%s', (text, want) => expect(read(text)).toEqual(want));

it('拿不准就留空', () => {
  expect(read('出一台日本 2G，有意私聊')).toEqual({ price: null, currency: null, cycle: null, due: null, ask: null });
  // 两个日期都没说是到期日；外币转让价不当成人民币；出 2 台不是价格
  expect(read('2027-01-01 和 2027-02-01')).toMatchObject({ due: null });
  expect(read('$30/年 2027-02-30 到期 出 20 刀')).toMatchObject({ due: null, ask: null });
  expect(read('出 2 台，$30/年')).toMatchObject({ ask: null });
  expect(read('出 1G 内存小鸡')).toMatchObject({ ask: null });
  expect(read('240r/个 出两台电视棒')).toMatchObject({ ask: null });
  expect(read('AN4 9929出口 流量 500出站')).toMatchObject({ ask: null });
});
it.each(['2026 出一台 RackNerd', '4837 出一台', '出 9929 小鸡', '出 616 套餐', '续费 99 出', '年付 99 出', '月付 25 出'])('年份、线路号和续费价不是转让价：%s', (text) => expect(read(text).ask).toBeNull());
it.each([['日本 2G 80 出', 80], ['$30/年 100出', 100], ['100 包 push 出', 100], ['剩余价值 80 出 90', 90], ['明盘616出', 616], ['出 163 元', 163], ['续费 99 元，出 50', 50]])('认得出转让价：%s', (text, want) => expect(read(text).ask).toBe(want));
it('很长的数字和重复文字不会卡住', () => {
  const start = performance.now();
  read('出'.repeat(2000) + '1'.repeat(3000));
  read('2027-1-'.repeat(700));
  expect(performance.now() - start).toBeLessThan(300);
});
