document.getElementById('theme')?.addEventListener('click', () => {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.theme = dark ? 'light' : 'dark';
  try { localStorage.setItem('theme', root.dataset.theme); } catch {}
});
document.addEventListener('click', async (e) => {
  const copy = e.target.closest('[data-copy]');
  if (copy) {
    // 记住按钮原来的字，连点两次也能还原
    const label = (copy.dataset.label ??= copy.textContent);
    try { await navigator.clipboard.writeText(copy.dataset.copy); copy.textContent = '已复制'; } catch { copy.textContent = '请手动复制'; }
    setTimeout(() => { copy.textContent = label; }, 1200);
  }
  if (e.target.closest('#add-plan')) {
    const row = document.getElementById('plan-template').content.cloneNode(true);
    document.getElementById('plans').append(row);
  }
  const remove = e.target.closest('.remove-plan');
  if (remove) remove.closest('.plan-row').remove();
  const ask = e.target.closest('[data-confirm]');
  if (ask && !confirm(ask.dataset.confirm)) e.preventDefault();
});
