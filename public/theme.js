// 在页面画出来之前套上用户选过的主题、展示方式和价格单位，避免闪一下。网址里写明的优先
for (const key of ['theme', 'view', 'unit']) {
  try { const v = localStorage.getItem(key); if (v) document.documentElement.dataset[key] ||= v; } catch {}
}
// 点机器进详情时，让卡片上的小图和详情页的大图接上。要赶在新页面画出来之前登记，所以放在这里
const rig = (url) => {
  if (document.querySelector('.blueprint.rig') || !url) return;
  const link = [...document.querySelectorAll('.offer a, .picks a')].find((a) => a.href === url);
  const art = link?.closest('.offer, .picks li')?.querySelector('.machine');
  if (art) art.style.viewTransitionName = 'rig';
  return art;
};
addEventListener('pageswap', (e) => e.viewTransition && rig(e.activation?.entry?.url));
addEventListener('pagereveal', (e) => {
  const art = e.viewTransition && rig(globalThis.navigation?.activation?.from?.url);
  if (art) e.viewTransition.finished.finally(() => (art.style.viewTransitionName = ''));
});
