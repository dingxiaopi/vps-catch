// 关注的一款（或一组条件）和上次查到的比，有什么值得说的。没有底数、没货、变化太小都不说
export function news(before, now, single) {
  if (!before || !now.count) return '';
  if (!before.count) return single ? '有货了' : '有符合的了';
  if (before.best && now.best < before.best * 0.98) return single ? '降价了' : '有更便宜的了';
  return before.news || '';
}
