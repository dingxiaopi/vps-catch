import { expect, it } from 'vitest';
import { news } from '../public/news.js';

const at = (count, best, extra) => ({ count, best, ...extra });
it.each([
  ['第一次查，只记底数', undefined, at(1, 100), ''],
  ['一直没货', at(0, null), at(0, null), ''],
  ['补货', at(0, null), at(1, 100), '有货了'],
  ['降价', at(1, 100), at(1, 90), '降价了'],
  ['汇率小波动不算', at(1, 100), at(1, 99), ''],
  ['涨价不提示', at(1, 100), at(1, 130), ''],
  ['还没看过的消息留着', at(1, 90, { news: '降价了' }), at(1, 90), '降价了'],
  ['又没货了就撤掉', at(1, 90, { news: '有货了' }), at(0, null), ''],
])('%s', (_, before, now, text) => expect(news(before, now, true)).toBe(text));
it('一组条件用另一套说法', () => {
  expect(news(at(0, null), at(2, 80), false)).toBe('有符合的了');
  expect(news(at(2, 80), at(3, 60), false)).toBe('有更便宜的了');
});
