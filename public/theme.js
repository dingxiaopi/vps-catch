// 在页面画出来之前套上用户选过的主题、展示方式和价格单位，避免闪一下。网址里写明的优先
for (const key of ['theme', 'view', 'unit']) {
  try { const v = localStorage.getItem(key); if (v) document.documentElement.dataset[key] ||= v; } catch {}
}
