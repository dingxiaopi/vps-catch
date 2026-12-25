(() => {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => document.querySelectorAll(s);
  const read = (key) => {
    try {
      const v = JSON.parse(localStorage.getItem('vps:' + key));
      if (Array.isArray(v)) return v.filter((x) => x != null);
    } catch {}
    return [];
  };
  let timer;
  function notify(message) {
    const el = $('#toast');
    clearTimeout(timer);
    el.textContent = message;
    el.hidden = false;
    timer = setTimeout(() => (el.hidden = true), 2600);
  }
  function save(key, value) {
    try {
      localStorage.setItem('vps:' + key, JSON.stringify(value));
      return true;
    } catch {
      notify('浏览器未能保存，请检查存储权限和可用空间');
      return false;
    }
  }
  async function copy(url, done = '链接已复制') {
    try {
      await navigator.clipboard.writeText(url);
      notify(done);
    } catch {
      prompt('复制链接', url);
    }
  }

  const active = location.pathname === '/compare';
  const params = new URLSearchParams(location.search);
  const unique = (list) => [...new Set(list.filter((n) => Number.isSafeInteger(n) && n > 0))].slice(0, 4);
  const current = () => unique(read('picks'));
  const comparison = (ids) => '/compare?ids=' + ids.join(',');
  if (active && !params.has('ids') && current().length) location.replace(comparison(current()));
  const shared = unique((params.get('ids') || '').split(',').map(Number));
  function sync() {
    const ids = current();
    $('#compare-link').href = comparison(ids);
    $('#compare-link b').textContent = ids.length;
    $('#compare-link').classList.toggle('has', ids.length > 0);
    $('#tray').hidden = !ids.length || active;
    $('#tray b').textContent = ids.length;
    $('#tray a').href = comparison(ids);
    $$('[data-pick]').forEach((b) => {
      const on = ids.includes(+b.dataset.pick);
      b.textContent = on ? '✓' : '+';
      b.setAttribute('aria-pressed', String(on));
      b.title = on ? '移出对比单' : '加入对比单';
      b.setAttribute(
        'aria-label',
        b.title + ' · ' + (b.closest('tr,.offer,.picks li,#prize')?.querySelector('a,b,h3')?.textContent || b.dataset.pick),
      );
    });
  }
  // 手机上价格卡片在两屏以下，没滑到时底部先放一条
  const bar = $('#buy-bar'), priced = $('.overview aside');
  if (bar && priced) new IntersectionObserver(([e]) => (bar.hidden = e.isIntersecting)).observe(priced);
  // 触屏上卡片的“更多”：展开关注和对比，点别处收起
  document.addEventListener('click', (e) => {
    const card = e.target.closest?.('[data-menu]')?.closest('.offer');
    $$('.offer.open').forEach((o) => {
      if (o !== card && !(e.target.closest?.('.acts') && o.contains(e.target))) toggle(o, false);
    });
    if (card) toggle(card, !card.classList.contains('open'));
  });
  function toggle(card, on) {
    card.classList.toggle('open', on);
    card.querySelector('[data-menu]').setAttribute('aria-expanded', String(on));
  }
  // 抓娃娃机的结果是后来才加进页面的，所以统一在这里接点击
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-pick]');
    if (!b) return;
    const id = Number(b.dataset.pick),
      ids = current(),
      on = ids.includes(id);
    if (!on && ids.length >= 4) return notify('最多对比 4 档，请先从对比单移除一档');
    if (save('picks', on ? ids.filter((i) => i !== id) : [...ids, id])) {
      sync();
      if (on) notify('已移出对比单');
    }
  });
  $('#tray-clear').onclick = () => save('picks', []) && sync();
  function replaceList(next) {
    if (current().join() === shared.join() && !save('picks', next)) return;
    location.replace(comparison(next));
  }
  $$('[data-remove]').forEach((b) => (b.onclick = () => replaceList(shared.filter((i) => i !== +b.dataset.remove))));
  $('#clear-list')?.addEventListener('click', () => replaceList([]));
  $('#share')?.addEventListener('click', () => copy(location.origin + comparison(shared)));
  function saveImage(blob, name) {
    const url = URL.createObjectURL(blob),
      a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('图片已保存');
  }
  $('#share-image')?.addEventListener('click', async (e) => {
    const b = e.target;
    b.disabled = true;
    try {
      const { drawCompare } = await import('/share.js');
      saveImage(await drawCompare(JSON.parse(b.dataset.items), $('.brand').textContent.trim(), location.host), 'vps-compare.png');
    } catch {
      notify('没有生成图片，请改用复制链接');
    }
    b.disabled = false;
  });
  $('#poster')?.addEventListener('click', async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try {
      const { drawPlan } = await import('/share.js');
      saveImage(await drawPlan(JSON.parse(b.dataset.plan), $('.brand').textContent.trim(), location.host), 'vps-plan.png');
    } catch {
      notify('没有生成图片，请刷新后再试');
    }
    b.disabled = false;
  });
  $('#different')?.addEventListener('change', (e) => $$('[data-equal=yes]').forEach((r) => (r.hidden = e.target.checked)));
  window.addEventListener('pageshow', sync);
  window.addEventListener('storage', sync);
  sync();

  // 一周内到期或已经过期的机器，在每一页的「我的 VPS」旁边提醒
  const daysLeft = (due) => {
    const t = new Date();
    return (Date.parse(due) - Date.UTC(t.getFullYear(), t.getMonth(), t.getDate())) / 86400000;
  };
  function syncDue() {
    const n = read('machines').filter((m) => typeof m?.due === 'string' && daysLeft(m.due) <= 7).length;
    const badge = $('#due-count');
    // 部署后几分钟内，缓存里的旧页面还没有这个元素
    if (!badge) return;
    badge.hidden = !n;
    badge.textContent = n;
    badge.title = n + ' 台机器一周内到期或已过期';
  }
  window.addEventListener('pageshow', syncDue);
  window.addEventListener('storage', syncDue);
  syncDue();

  const goodWatch = (w) =>
    typeof w?.path === 'string' &&
    typeof w.label === 'string' &&
    (/^\/(?:\?|vps\/[a-z0-9_]+$|$)/.test(w.path) ||
      (/^\/deals\/[a-z0-9-]+\?plan=\d+$/.test(w.path) &&
        typeof w.currency === 'string' &&
        typeof w.cycle === 'string' &&
        (w.limit === '' || Number(w.limit) > 0)));
  // 关注和保存的条件：和上次查到的比，有货了或便宜了才算新消息。汇率会让人民币价小幅波动，2% 以内不算
  const watchKey = (w) => w.path + '|' + (w.limit || '');
  function watchFeed(w) {
    const url = new URL(w.path, location.origin), rss = new URL('/watch.rss' + url.search, location.origin);
    if (url.pathname.startsWith('/deals/')) {
      rss.searchParams.set('slug', url.pathname.split('/')[2]);
      rss.searchParams.set('currency', w.currency);
      rss.searchParams.set('cycle', w.cycle);
      if (w.limit) rss.searchParams.set('limit', w.limit);
    }
    return rss;
  }
  async function checkWatches(list) {
    const r = await fetch('/api/watch?' + new URLSearchParams(list.map((w) => ['q', watchFeed(w).searchParams.toString()])));
    if (!r.ok) throw 0;
    const results = await r.json(), { news } = await import('/news.js'), before = new Map(read('seen').map((x) => [x.key, x]));
    const seen = list.map((w, i) => { const { count, best } = results[i], key = watchKey(w); return { key, count, best, news: news(before.get(key), results[i], w.path.startsWith('/deals/')) }; });
    save('seen', seen);
    try { localStorage.setItem('vps:seen-at', String(Date.now())); } catch {}
    return results.map((x, i) => ({ ...x, news: seen[i].news }));
  }
  function syncNews() {
    const keys = new Set(read('watches').filter(goodWatch).map(watchKey)), n = read('seen').filter((x) => x.news && keys.has(x.key)).length, badge = $('#news-count');
    if (!badge) return;
    badge.hidden = !n;
    badge.replaceChildren(String(n), Object.assign(document.createElement('span'), { textContent: ' 条新消息' }));
    badge.title = '关注的有货了或降价了';
  }
  syncNews();
  window.addEventListener('pageshow', syncNews);
  window.addEventListener('storage', syncNews);
  {
    // 最多 6 小时查一次，一次请求查完；刚加的关注没有底数，下次翻页就先记一次
    const list = read('watches').filter(goodWatch).slice(0, 20), known = new Set(read('seen').map((x) => x.key));
    let at = 0;
    try { at = Number(localStorage.getItem('vps:seen-at')) || 0; } catch {}
    if (list.length && !$('#watches') && (Date.now() - at > 216e5 || list.some((w) => !known.has(watchKey(w))))) setTimeout(() => checkWatches(list).then(syncNews, () => {}), 1500);
  }

  // 收藏：记下当时的价格，回头能看出涨跌
  const favs = () => read('favs').filter((f) => Number.isSafeInteger(f?.id) && typeof f.slug === 'string' && typeof f.label === 'string' && f.cents > 0);
  function syncFavs() {
    const ids = new Set(favs().map((f) => f.id));
    $$('[data-fav]').forEach((b) => {
      const on = ids.has(+b.dataset.fav);
      b.setAttribute('aria-pressed', String(on));
      b.title = on ? '取消收藏' : '收藏';
    });
  }
  $$('[data-fav]').forEach(
    (b) =>
      (b.onclick = () => {
        const id = +b.dataset.fav,
          list = favs(),
          on = list.some((f) => f.id === id);
        if (!on && list.length >= 100) return notify('最多收藏 100 档');
        const { name, deal, cents, currency, cycle } = b.dataset;
        const next = on ? list.filter((f) => f.id !== id) : [...list, { id, slug: deal, label: name, cents: +cents, currency, cycle, at: Math.floor(Date.now() / 1000) }];
        if (save('favs', next)) {
          syncFavs();
          notify(on ? '已取消收藏' : '已收藏，在「我的 VPS」查看');
        }
      }),
  );
  window.addEventListener('pageshow', syncFavs);
  window.addEventListener('storage', syncFavs);
  syncFavs();

  // 卡片或列表、年价或月价：只改样式，不重新请求，并记住选择
  const root = document.documentElement;
  const toggles = $$('[data-set]');
  const fallback = { view: 'cards', unit: 'year' };
  function showChoice() {
    toggles.forEach((a) => a.setAttribute('aria-pressed', String((root.dataset[a.dataset.set] || fallback[a.dataset.set]) === a.dataset.value)));
  }
  toggles.forEach((a) => {
    a.onclick = (e) => {
      if (e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      const { set, value } = a.dataset;
      root.dataset[set] = value;
      try {
        localStorage.setItem(set, value);
      } catch {}
      // 网址里写死的选项优先于记住的选择，改过之后就去掉
      const url = new URL(location.href);
      url.searchParams.delete(set === 'view' ? 'view' : 'monthly');
      history.replaceState(null, '', url);
      $('#search-form')
        ?.querySelector('input[type=hidden][name=' + (set === 'view' ? 'view' : 'monthly') + ']')
        ?.remove();
      showChoice();
    };
    a.onkeydown = (e) => {
      if (e.key !== ' ') return;
      e.preventDefault();
      a.click();
    };
  });
  showChoice();

  // 货架上只摆得下价格，悬停或键盘走到时弹出其余信息
  const peek = document.createElement('div');
  peek.className = 'peek';
  peek.setAttribute('aria-hidden', 'true');
  const look = (e) => {
    const card = root.dataset.view === 'wall' && e.target.closest?.('.market .offer');
    if (!card) return peek.remove();
    if (peek.parentNode === card) return;
    const text = (s) => card.querySelector(s)?.textContent.replace(/\s+/g, ' ').trim() ?? '';
    const title = document.createElement('b');
    title.textContent = text('.who h3') + ' · ' + text('.who p');
    const lines = [...[...card.querySelectorAll('.brief p')].map((p) => [...p.children].map((s) => s.textContent.trim()).join(' · ')), [...card.querySelectorAll('.where .place, .where .tag')].map((x) => x.lastChild?.textContent.trim()).filter(Boolean).join(' · '), text('.priced > small'), text('.state .badge')];
    peek.replaceChildren(title, ...lines.filter(Boolean).map((t) => { const d = document.createElement('div'); d.textContent = t; return d; }));
    const box = card.getBoundingClientRect(), list = card.parentNode.getBoundingClientRect(), mid = box.left + box.width / 2;
    peek.classList.toggle('to-left', mid + 125 > list.right);
    peek.classList.toggle('to-right', mid - 125 < list.left);
    const top = card.querySelector('.mc-t, .mc-off')?.getBoundingClientRect().top ?? box.top;
    peek.style.bottom = box.bottom - top + 16 + 'px';
    card.append(peek);
  };
  $('.market .cards')?.addEventListener('pointerover', (e) => e.pointerType === 'mouse' && look(e));
  $('.market .cards')?.addEventListener('pointerleave', () => peek.remove());
  $('.market .cards')?.addEventListener('focusin', look);

  // 筛选：宽屏固定在左栏，改了就生效；窄屏是底部面板，改完再提交
  const search = $('#search-form');
  if (search) {
    const expand = $('#expand'),
      panel = $('#filters'),
      narrow = matchMedia('(max-width: 1099px)');
    const closeSheet = () => {
      root.classList.remove('sheet');
      expand.setAttribute('aria-expanded', 'false');
      panel.removeAttribute('role');
      panel.removeAttribute('aria-modal');
      expand.focus();
    };
    narrow.onchange = () => root.classList.contains('sheet') && closeSheet();
    // 左栏自己能滚动，选完刷新后回到原来的位置
    const list = $('.filters-scroll');
    if (!narrow.matches) list.scrollTop = Number(sessionStorage.getItem('filters-top')) || 0;
    sessionStorage.removeItem('filters-top');
    expand.onclick = () => {
      root.classList.add('sheet');
      expand.setAttribute('aria-expanded', 'true');
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-modal', 'true');
      $('[data-close-filters]').focus();
    };
    $('[data-close-filters]').onclick = closeSheet;
    // 遮罩是阴影画的，点击会落到下面的元素上：先记下点在面板外，再拦住这次点击并关闭
    let outside = false;
    document.addEventListener('pointerdown', (e) => (outside = root.classList.contains('sheet') && !panel.contains(e.target)), true);
    document.addEventListener(
      'click',
      (e) => {
        if (!outside) return;
        outside = false;
        e.preventDefault();
        e.stopPropagation();
        closeSheet();
      },
      true,
    );
    panel.addEventListener('keydown', (e) => {
      if (!root.classList.contains('sheet')) return;
      if (e.key === 'Escape') return closeSheet();
      if (e.key !== 'Tab') return;
      const all = [...panel.querySelectorAll('button,select,input,a')],
        edge = e.shiftKey ? all[0] : all.at(-1);
      if (document.activeElement === edge) {
        e.preventDefault();
        (e.shiftKey ? all.at(-1) : all[0]).focus();
      }
    });
    const query = () => new URLSearchParams([...new FormData(search)].filter(([, v]) => v !== ''));
    let latest = 0;
    async function preview() {
      const turn = ++latest,
        button = $('#apply');
      try {
        const { count } = await (await fetch('/api/count?' + query())).json();
        if (turn === latest) button.textContent = count ? '查看 ' + count + ' 款' : '没有符合的套餐';
      } catch {
        if (turn === latest) button.textContent = '查看结果';
      }
    }
    // 空着的选项不进网址。只有搜索框里的文字要服务器拆成条件，其余直接到结果页，少跳转一次
    const go = () => {
      if (!narrow.matches) sessionStorage.setItem('filters-top', list.scrollTop);
      const p = query();
      if (p.get('sort') === 'price') p.delete('sort');
      if (p.has('q')) return location.assign('/find?' + p);
      const only = p.size === 1 && (p.get('region') || p.get('route'));
      location.assign(only ? '/vps/' + only : p.size ? '/?' + p : '/');
    };
    search.onsubmit = (e) => {
      e.preventDefault();
      go();
    };
    // 用方向键在单选里移动时先不跳转，按回车再筛
    let arrow = false;
    search.addEventListener('keydown', (e) => (arrow = e.key.startsWith('Arrow')));
    search.addEventListener('pointerdown', () => (arrow = false));
    $$('#search-form [data-submit]').forEach((s) => (s.onchange = () => (root.classList.contains('sheet') ? preview() : s.type === 'radio' && arrow || go())));
  }
  const hot = $('[data-hotkey]');
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input,textarea,select,dialog[open]') || !hot?.offsetParent) return;
    e.preventDefault();
    hot.focus();
    hot.select();
  });

  // 边打字边说明识别成了什么条件、有几款，不用提交了才发现理解错
  if (hot) {
    const box = document.createElement('div'),
      make = (tag, text, cls) => {
        const el = document.createElement(tag);
        if (cls) el.className = cls;
        el.textContent = text;
        return el;
      };
    box.className = 'hints';
    box.hidden = true;
    hot.parentElement.append(box);
    hot.setAttribute('autocomplete', 'off');
    let wait, turn = 0, shown = '';
    const close = () => {
      clearTimeout(wait);
      turn++;
      box.hidden = true;
    };
    async function look() {
      const q = hot.value.trim(),
        mine = ++turn;
      if (!q) return close();
      if (q === shown) return (box.hidden = false);
      let r;
      try {
        r = await (await fetch('/api/count?' + new URLSearchParams({ q }))).json();
      } catch {
        return close();
      }
      if (mine !== turn || !r.labels) return;
      shown = q;
      const head = make('p', '');
      head.setAttribute('role', 'status');
      head.append(make('b', r.count ? r.count + ' 款' : '没有找到'), ...r.labels.map((t) => make('span', t)));
      box.replaceChildren(
        head,
        ...r.top.map((t) => {
          const a = make('a', '');
          a.href = t.url;
          a.append(make('b', t.name), make('span', t.title + (t.spec ? ' · ' + t.spec : '')), make('i', t.out ? '缺货' : '¥' + t.year + '/年'));
          return a;
        }),
        make('small', r.count > r.top.length ? '回车看全部 ' + r.count + ' 款' : r.count ? '回车按这些条件筛选' : '回车后可以逐个去掉条件再试'),
      );
      box.hidden = false;
    }
    const later = () => {
      clearTimeout(wait);
      turn++;
      wait = setTimeout(look, 300);
    };
    // 拼音还没选字时不查
    hot.addEventListener('input', (e) => !e.isComposing && later());
    hot.addEventListener('compositionend', later);
    hot.form.addEventListener('submit', close);
    hot.parentElement.addEventListener('focusout', (e) => !hot.parentElement.contains(e.relatedTarget) && close());
    hot.parentElement.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !box.hidden) {
        e.preventDefault();
        close();
        hot.focus();
      }
      if (!['ArrowDown', 'ArrowUp'].includes(e.key) || box.hidden) return;
      const stops = [hot, ...box.querySelectorAll('a')],
        next = stops[stops.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1)];
      if (next) {
        e.preventDefault();
        next.focus();
      }
    });
    // Safari 点链接时不会给它焦点，先拦住失焦，免得面板在点击生效前就收起
    box.addEventListener('mousedown', (e) => e.preventDefault());
  }

  const watch = $('[data-watch]');
  if (watch) {
    const refresh = () => {
      const on = read('watches').some((w) => w.path === watch.dataset.watch);
      watch.textContent = on ? '✓ 已保存条件' : '＋ 保存条件';
      watch.setAttribute('aria-pressed', String(on));
    };
    refresh();
    watch.onclick = () => {
      const path = watch.dataset.watch,
        label = watch.dataset.label;
      const items = read('watches'),
        on = items.some((w) => w.path === path);
      if (!on && items.length >= 20) return notify('最多可保存 20 组条件');
      if (save('watches', on ? items.filter((w) => w.path !== path) : [...items, { path, label }])) {
        refresh();
        notify(on ? '已取消保存' : '已保存，在「我的 VPS」查看或订阅 RSS');
      }
    };
  }

  // 转让帖：贴进来就认，只填表，由用户自己点计算。原文不离开浏览器
  $('#transfer')?.addEventListener('input', async (e) => {
    const text = e.target.value,
      out = $('#transfer-read'),
      fields = $('#remaining').elements;
    if (!text.trim()) return (out.hidden = true);
    const { parseTransfer } = await import('/offers.js').catch(() => ({}));
    if (!parseTransfer || e.target.value !== text) return;
    const t = new Date(),
      got = parseTransfer(text, [t.getFullYear(), String(t.getMonth() + 1).padStart(2, '0'), String(t.getDate()).padStart(2, '0')].join('-'));
    // 换了一段文字，上一段填的要清掉
    for (const k of ['price', 'due', 'ask']) fields[k].value = got[k] ?? '';
    if (got.currency) fields.currency.value = got.currency;
    if (got.cycle) fields.cycle.value = got.cycle;
    const missing = [!got.price && '续费金额', !got.due && '到期日', !got.ask && '转让价'].filter(Boolean);
    out.textContent = missing.length === 3 ? '没认出来，请在下面手填。' : '已填好，核对后点“算一下”。' + (missing.length ? '没认出' + missing.join('、') + '。' : '');
    out.hidden = false;
  });
  // 贴进来就认，不用再点一次
  $('#paste')?.addEventListener('paste', () => setTimeout(() => $('#extract').click()));
  // 促销文比搜索框能放的长，搜也搜不出来，带去比价
  $$('input[data-hotkey]').forEach((el) => el.addEventListener('paste', (e) => {
    const text = e.clipboardData?.getData('text') ?? '';
    if (text.length <= 60 || !/[$¥€£]\s*\d|\d\s*(?:元|刀|USD|CNY|EUR|HKD)/i.test(text)) return;
    e.preventDefault();
    sessionStorage.setItem('vps:paste', text.slice(0, 20000));
    location.href = '/tools';
  }));
  $$('[data-sample]').forEach((b) => (b.onclick = () => { $('#paste').value = b.dataset.sample; $('#extract').click(); }));
  // 首页搜索框里贴了一整段促销文，带到这里直接比
  const carried = $('#paste') && sessionStorage.getItem('vps:paste');
  if (carried) { sessionStorage.removeItem('vps:paste'); $('#paste').value = carried; setTimeout(() => $('#extract').click()); }
  const byHand = (name) => { $('#by-hand').open = true; $('#valuation').elements.namedItem(name)?.focus(); };
  const FIELD = { 配置: 'ram', 内存: 'ram', 价格: 'price', 付款周期: 'cycle', 币种: 'currency' };
  $('#extract')?.addEventListener('click', async () => {
    const f = $('#valuation').elements, out = $('#parsed'), box = $('#offers');
    let parseOffers;
    try {
      ({ parseOffers } = await import('/offers.js'));
    } catch {
      return (out.textContent = '识别功能没有加载成功，请刷新后再试，或手动填写。');
    }
    const found = parseOffers($('#paste').value), text = (name, key) => [...f.namedItem(name).options].find((o) => o.value === key)?.text ?? '';
    if (box) box.hidden = true;
    if (!$('#paste').value.trim()) return $('#paste').focus(), (out.textContent = '先把报价贴到上面的框里。');
    if (!found.length) return byHand('ram'), (out.textContent = '没有认出价格，请在下面填写。');
    const [one] = found;
    if (found.length === 1 || !box) {
      for (const name of ['region', 'cpu', 'ram', 'price', 'currency', 'cycle']) f.namedItem(name).value = one[name] ?? '';
      if (one.missing.length) return byHand(FIELD[one.missing[0]] ?? 'ram'), (out.textContent = `没有认出${one.missing.join('和')}，请在下面补上。`);
      out.textContent = '正在比价…';
      return $('#valuation').requestSubmit();
    }
    const ready = found.filter((o) => !o.missing.length);
    if (!ready.length) return (out.textContent = `认出 ${found.length} 个价格，但没写清${found[0].missing.join('和')}，请在下面填写。`);
    const query = (o) => new URLSearchParams({ region: o.region, cpu: o.cpu ?? '', ram: o.ram, price: o.price, currency: o.currency, cycle: o.cycle }).toString();
    out.textContent = '正在比价…';
    let worth;
    try {
      const r = await fetch('/api/worth?' + new URLSearchParams(ready.map((o) => ['o', query(o)])));
      if (!r.ok) throw 0;
      worth = await r.json();
    } catch {
      return (out.textContent = `认出 ${ready.length} 档，但比价没有成功，请稍后再试。`);
    }
    const art = await import('/machine.js').catch(() => null);
    const rows = ready.map((o, i) => ({ o, w: worth[i] })).filter((x) => x.w).sort((a, b) => a.w.year - b.w.year);
    const make = (tag, content, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(content); return e; };
    const table = make('table', ''), head = make('tr', ''), body = make('tbody', '');
    head.append(...['', '配置', '和在售的比', '折合年价', '报价', '对照'].map((t) => make('th', t)));
    for (const { o, w } of rows) {
      const tr = make('tr', ''), a = make('a', '看可比套餐');
      a.href = '/tools?' + query(o);
      const verdict = make('td', make('b', w.label, w.verdict === 'low' ? 'good' : ''));
      if (w.verdict !== 'thin') verdict.append(make('small', w.below ? `${w.total} 款里 ${w.below} 款更便宜` : `${w.total} 款里没有更便宜的`));
      const pic = make('td', '');
      if (art) pic.innerHTML = art.machine({ cpu: Number(o.cpu) || null, ram: Number(o.ram) * 1024, regions: o.region ? [o.region] : [] }, { tall: Math.max(...rows.map((x) => art.machineHeight(x.o.ram * 1024))) + 6 });
      tr.append(
        pic,
        make('td', [o.region && text('region', o.region), o.cpu && o.cpu + ' 核', o.ram < 1 ? Math.round(o.ram * 1024) + 'M' : o.ram + 'G'].filter(Boolean).join(' · ')),
        verdict, make('td', '¥' + Math.round(w.year).toLocaleString('en-US')), make('td', `${o.price} ${o.currency}/${text('cycle', o.cycle).trim().replace(/付$/, '')}`), make('td', a),
      );
      body.append(tr);
    }
    const top = make('thead', head);
    table.replaceChildren(top, body);
    box.replaceChildren(table);
    // 结论都在表里了，旁边那块让出位置
    $('.verdict').hidden = true;
    $('.weigh').classList.add('solo');
    box.hidden = false;
    out.textContent = `认出 ${rows.length} 档，按年价从低到高。${found.length === 24 ? '最多取 24 档，后面的没有比。' : ''}请和原文核对。`;
  });

  const dialog = $('#follow-dialog');
  if (dialog) {
    const form = $('#follow-form');
    let selected;
    const filterKey = (b) => '/deals/' + b.dataset.deal + '?plan=' + b.dataset.follow;
    const refresh = () => {
      const all = read('watches');
      $$('[data-follow]').forEach((b) => {
        const on = all.some((w) => w.path === filterKey(b));
        if (!b.querySelector('svg')) b.textContent = on ? '已关注' : b.dataset.label;
        b.setAttribute('aria-pressed', String(on));
      });
    };
    refresh();
    window.addEventListener('pageshow', refresh);
    window.addEventListener('storage', refresh);
    $$('[data-follow]').forEach(
      (b) =>
        (b.onclick = () => {
          selected = b;
          const existing = read('watches').find((w) => w.path === filterKey(b));
          $('#follow-name').textContent = b.dataset.name + ' · 当前报价 ' + b.dataset.price;
          $('#follow-unit').textContent = '实付金额上限（' + b.dataset.currency + '）';
          form.elements.limit.value = existing?.limit || '';
          $('#unfollow').hidden = !existing;
          dialog.showModal();
        }),
    );
    $('#cancel-follow').onclick = () => dialog.close();
    function update(remove) {
      const { name, currency, cycle } = selected.dataset;
      const path = filterKey(selected);
      const limit = form.elements.limit.value;
      const list = read('watches').filter((w) => w.path !== path);
      if (!remove) {
        if (list.length >= 20) {
          dialog.close();
          notify('已达到 20 组关注上限，请先在「我的 VPS」移除一些');
          return;
        }
        list.push({ path, label: name + (limit ? ' · ≤ ' + limit + ' ' + currency : ''), currency, cycle, limit });
      }
      dialog.close();
      if (save('watches', list)) {
        refresh();
        notify(remove ? '已取消关注' : '已关注，前往「我的 VPS」查看');
      }
    }
    form.onsubmit = (e) => {
      e.preventDefault();
      update(false);
    };
    $('#unfollow').onclick = () => update(true);
  }

  if (!$('#machine')) return;
  const form = $('#machine'),
    watches = $('#watches'),
    machines = $('#machines');
  /** 每种货币 1 元折合多少人民币 */
  const perUnit = JSON.parse(form.dataset.rates || '{"CNY":1}');
  const node = (tag, text, cls = '') => {
    const el = document.createElement(tag);
    el.className = cls;
    el.textContent = text;
    return el;
  };
  const action = (label, fn) => {
    const b = node('button', label, 'btn small ghost');
    b.onclick = fn;
    return b;
  };
  const link = (label, url) => {
    const a = node('a', label, 'btn small ghost');
    a.href = url;
    return a;
  };
  const download = (filename, body, type) => {
    const url = URL.createObjectURL(new Blob([body], { type })),
      a = link('', url);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const goodMachine = (m) =>
    typeof m?.label === 'string' &&
    m.label.trim().length > 0 &&
    m.label.length <= 80 &&
    typeof m.cost === 'number' &&
    m.cost > 0 &&
    m.cost <= 1e7 &&
    [1, 3, 6, 12, 24, 36].includes(m.months) &&
    typeof m.due === 'string' &&
    /^\d{4}-\d\d-\d\d$/.test(m.due) &&
    Number.isFinite(Date.parse(m.due)) &&
    [...form.elements.region.options].some((o) => o.value === m.region) &&
    Number.isFinite(m.ram) &&
    m.ram >= 0 &&
    // 以前保存的机器没有币种，都是人民币
    (m.currency === undefined || Object.hasOwn(perUnit, m.currency)) &&
    (m.day === undefined || (Number.isInteger(m.day) && m.day >= 1 && m.day <= 31)) &&
    // 从套餐页记过来的才有，用来查同款现价
    (m.plan === undefined || (Number.isSafeInteger(m.plan) && m.plan > 0 && /^[a-z0-9-]+$/.test(m.slug)));
  const entries = () => read('machines').filter(goodMachine);
  const saved = () => read('watches').filter(goodWatch);
  const money = (n) => '¥' + n.toFixed(2);
  const yuan = (m) => m.cost * perUnit[m.currency || 'CNY'];
  const cost = (m) => paid(Math.round(m.cost * 100), m.currency || 'CNY') + ' / ' + m.months + ' 个月';
  let editing = -1;
  function edit(index = -1) {
    form.reset();
    editing = index;
    const m = entries()[index];
    // 隐藏的输入框不会被 reset 清空
    for (const field of ['plan', 'slug']) if (form.elements.namedItem(field)) form.elements.namedItem(field).value = '';
    if ($('#prefilled')) $('#prefilled').hidden = true;
    if (m) for (const field of ['label', 'cost', 'currency', 'months', 'due', 'ram', 'region', 'plan', 'slug']) {
      const input = form.elements.namedItem(field);
      if (input) input.value = m[field] ?? (field === 'currency' ? 'CNY' : '');
    }
    form.hidden = false;
    form.elements.namedItem('label').focus();
  }
  $('#new-machine').onclick = () => edit();
  /** 从套餐页点过来的，按网址里的内容填好，由用户核对后再保存 */
  async function prefill() {
    if (!params.has('add')) return;
    history.replaceState(null, '', location.pathname);
    edit();
    const fields = form.elements;
    fields.label.value = params.get('add').slice(0, 80);
    for (const k of ['cost', 'ram', 'plan', 'slug']) if (fields.namedItem(k)) fields.namedItem(k).value = params.get(k) || '';
    // 不在选项里的值会把下拉框清空，跳过
    for (const k of ['currency', 'months', 'region']) if ([...fields.namedItem(k).options].some((o) => o.value === params.get(k))) fields.namedItem(k).value = params.get(k);
    const t = new Date();
    try {
      const { nextDue } = await import('/renewal.js');
      fields.due.value = nextDue([t.getFullYear(), String(t.getMonth() + 1).padStart(2, '0'), String(t.getDate()).padStart(2, '0')].join('-'), Number(fields.months.value));
    } catch {}
    if ($('#prefilled')) $('#prefilled').hidden = false;
  }
  $('#cancel').onclick = () => {
    form.hidden = true;
    editing = -1;
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    const m = { ...data, label: data.label.trim(), cost: +data.cost, months: +data.months, ram: +data.ram, plan: +data.plan };
    if (!m.plan) delete m.plan, delete m.slug;
    if (!goodMachine(m)) return notify('请检查名称、金额和日期');
    const list = entries();
    if (list[editing]?.due === m.due && list[editing].day) m.day = list[editing].day;
    if (editing < 0) list.push(m);
    else list[editing] = m;
    if (save('machines', list)) {
      form.hidden = true;
      editing = -1;
      renderMachines();
    }
  };
  async function calendar(events, name) {
    try {
      const { calendarFile } = await import('/renewal.js');
      download(name, calendarFile(events), 'text/calendar');
    } catch {
      notify('没有导出，请刷新后再试');
    }
  }
  const renewal = $('#renewal'),
    costs = $('#cost-form'),
    savings = $('#savings');
  let selectedMachine, catalog, compareRenewal;
  const closeRenewal = () => {
    renewal.hidden = true;
    selectedMachine = null;
  };
  $('#close-renewal').onclick = closeRenewal;

  function recalculate() {
    if (!selectedMachine || !catalog) return;
    if (!costs.checkValidity()) {
      savings.replaceChildren(node('p', '请检查费用与天数。', 'notice warn'));
      return;
    }
    const inputs = Object.fromEntries(new FormData(costs));
    const settings = Object.fromEntries(['fee', 'overlap', 'target', 'ram', 'cpu', 'disk'].map((key) => [key, Number(inputs[key])]));
    settings.verified = !!inputs.verified;
    const { baseline, rows } = compareRenewal({ ...selectedMachine, cost: yuan(selectedMachine) }, catalog, settings);
    const summary = node('div', '', 'nest-total');
    summary.append(node('strong', '原机年均 ' + money(baseline / 100)));
    if (!rows.length) {
      const reason = !catalog.length ? '暂无近期核验的有货报价。' : '没有找到满足配置和节省目标的更便宜方案。';
      summary.append(node('p', reason + ' 可以先保留原机，或调整条件后再比较。'));
    } else {
      summary.append(node('p', rows.length + ' 款达到目标，按当前报价最多预计省 ' + money(rows[0].saving / 100) + '。'));
    }
    savings.replaceChildren(summary);
    for (const result of rows.slice(0, 5)) {
      const info = node('div', ''),
        line = node('div', '', 'nest-row');
      info.append(node('strong', result.title));
      const specs = [
        result.cpu && result.cpu + ' 核',
        result.ram && result.ram + 'G 内存',
        result.disk && result.disk + 'G 硬盘',
      ].filter(Boolean);
      info.append(
        node(
          'small',
          [...specs, '实付 ' + result.payment, result.estimated ? '续费未知，暂按首购价估算' : ''].filter(Boolean).join(' · '),
        ),
      );
      const detail = node('details', '', 'history');
      detail.append(
        node('summary', '预计一年省 ' + money(result.saving / 100) + ' · 展开明细'),
        node(
          'p',
          '新机年成本 ' +
            money(result.runRate / 100) +
            ' ＋ 搬迁 ' +
            money(settings.fee) +
            (result.setup ? ' ＋ 设置费 ' + money(result.setup / 100) : '') +
            ' ＋ 重叠租金 ' +
            money(result.duplicate / 100) +
            ' ＝ ' +
            money(result.cost / 100),
        ),
      );
      info.append(detail);
      line.append(info, link('查看报价', '/deals/' + result.slug + '?plan=' + result.id));
      savings.append(line);
    }
  }
  async function calculate(machine) {
    selectedMachine = machine;
    renewal.hidden = false;
    costs.reset();
    costs.elements.ram.value = machine.ram || '';
    const region = [...form.elements.region.options].find((o) => o.value === machine.region)?.text;
    $('#renewing').textContent = machine.label + ' · ' + region + ' · 现价 ' + cost(machine);
    savings.textContent = '正在读取公开报价…';
    renewal.scrollIntoView({ block: 'start' });
    try {
      const [module, r] = await Promise.all([import('/renewal.js'), fetch('/api/alternatives')]);
      if (!r.ok) throw Error();
      compareRenewal = module.compareRenewal;
      catalog = await r.json();
      recalculate();
    } catch {
      catalog = null;
      savings.replaceChildren(
        node('p', '读取报价失败，请稍后重试。'),
        action('重试', () => calculate(machine)),
      );
    }
  }
  costs.oninput = recalculate;
  costs.onsubmit = (e) => {
    e.preventDefault();
    recalculate();
  };
  async function renew(index) {
    try {
      const { nextDue } = await import('/renewal.js');
      const list = entries(),
        m = list[index],
        day = m.day ?? Number(m.due.slice(8));
      list[index] = { ...m, due: nextDue(m.due, m.months, day), day };
      if (save('machines', list)) {
        renderMachines();
        notify(m.label + ' 下次到期 ' + list[index].due);
      }
    } catch {
      notify('没有保存，请稍后重试');
    }
  }
  async function showOff(list) {
    const place = (m) => (m.region && m.region !== 'other' ? [...form.elements.region.options].find((o) => o.value === m.region)?.text.trim() : '');
    const year = confirm('图上要写一年续费多少钱吗？\n\n选“取消”就只画台数和地区。机器名称不会出现在图上。') ? list.reduce((n, m) => n + (yuan(m) * 12) / m.months, 0) : null;
    try {
      const { drawNest } = await import('/share.js');
      saveImage(await drawNest({ list: list.map((m) => ({ ram: m.ram, region: m.region, place: place(m) })), year }, $('.brand').textContent.trim(), location.host), 'vps-nest.png');
    } catch {
      notify('没有生成图片，请刷新后再试');
    }
  }
  /** 每月一根柱子，高度按金额。具体付哪几台在下面的清单里 */
  async function renderAgenda(list) {
    const box = $('#agenda');
    if (!box) return;
    box.hidden = !list.length;
    if (!list.length) return;
    const t = new Date(),
      today = [t.getFullYear(), String(t.getMonth() + 1).padStart(2, '0'), String(t.getDate()).padStart(2, '0')].join('-');
    let months;
    try {
      const { schedule, remainingValue } = await import('/renewal.js');
      months = schedule(list.map((m) => ({ ...m, cost: yuan(m) })), today);
      // 每台按天折算还值多少，转让时用。刚上线时可能拿到旧的 renewal.js，没有这个函数就不显示
      if (remainingValue) {
        const left = list.map((m) => remainingValue(yuan(m), m.months, m.due, today).value);
        $$('[data-left]').forEach((el) => (el.textContent = '剩余价值 ' + money(left[+el.dataset.left] ?? 0)));
        if (list.length > 1 && !$('#total').textContent.includes('剩余价值')) $('#total').textContent += '　剩余价值 ' + money(left.reduce((a, b) => a + b, 0));
      }
    } catch {
      box.hidden = true;
      return;
    }
    const areas = [...new Set(list.map((m) => m.region).filter((r) => r && r !== 'other'))];
    if ($('#nest-more')) {
      const due = months.flatMap((m) => m.items).filter((x) => !x.late);
      $('#nest-more').replaceChildren(
        ...(due.length ? [action('把这 ' + due.length + ' 次付款导出到日历', () => calendar(due, 'vps-nest.ics'))] : []),
        action('存成图片', () => showOff(list)),
        // “多地各买一台”最多算 4 个地区
        ...(areas.length > 1 && areas.length <= 4 ? [link('同样这几个地区重新买要多少', '/flock?' + new URLSearchParams(areas.map((r) => ['r', r])))] : []),
      );
    }
    const max = Math.max(...months.map((m) => m.total)),
      name = (m) => Number(m.month.slice(5)) + '月',
      full = (m) => m.month.slice(0, 4) + ' 年 ' + name(m);
    box.querySelector('.months').replaceChildren(
      ...months.map((m, i) => {
        const col = node('div', ''),
          bar = node('i', '');
        bar.style.height = m.total ? Math.max(3, (m.total / max) * 100) + '%' : '0';
        col.title = full(m) + '：' + (m.total ? money(m.total) + '，' + m.items.map((x) => x.label).join('、') : '不用付');
        col.append(node('b', m.total ? '¥' + Math.round(m.total) : ''), bar, node('span', name(m)));
        if (i && m.month.endsWith('-01')) col.lastChild.prepend(node('em', m.month.slice(2, 4) + '年'));
        return col;
      }),
    );
    box.querySelector('details > div').replaceChildren(
      ...months
        .filter((m) => m.total)
        .map((m) => {
          const p = node('p', '');
          p.append(node('b', full(m) + ' ' + money(m.total)), ...m.items.map((x) => node('span', x.date.slice(5) + ' ' + x.label + ' ' + money(x.cost) + (x.late ? '（已过期）' : ''))));
          return p;
        }),
    );
  }
  /** 院子全景。点机器跳到下面对应的那一行 */
  async function renderScene(list) {
    const box = $('#scene');
    if (!box) return;
    try {
      const { nestScene } = await import('/nest.js');
      box.innerHTML = nestScene(list.map((m) => ({ label: m.label, ram: m.ram, region: m.region, days: daysLeft(m.due) })), { ghosts: list.length ? 1 : 4 }).svg;
      box.hidden = false;
      box.onclick = (e) => {
        const unit = e.target.closest('[data-unit]');
        if (!unit) return e.target.closest('.ns-slot, .ns-plus') && $('#new-machine').click();
        const row = $('[data-row="' + unit.dataset.unit + '"]');
        row?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        $$('.nest-row.lit').forEach((r) => r.classList.remove('lit'));
        row?.classList.add('lit');
      };
    } catch {
      box.hidden = true;
    }
  }
  function renderMachines() {
    closeRenewal();
    machines.replaceChildren();
    const list = entries(),
      year = list.reduce((sum, m) => sum + (yuan(m) * 12) / m.months, 0);
    $('#total').textContent = list.length
      ? list.length + ' 台　月均 ' + money(year / 12) + '　年均 ' + money(year)
      : '买过 VPS？点“添加机器”记下续费价和到期日，到期前一周页头会提醒你，还能看到一年一共要付多少。';
    syncDue();
    renderScene(list);
    renderAgenda(list);
    list
      .map((m, i) => ({ m, i }))
      .sort((a, b) => a.m.due.localeCompare(b.m.due))
      .forEach(({ m, i }) => {
        const row = node('div', '', 'nest-row'),
          info = node('div', ''),
          days = daysLeft(m.due);
        row.dataset.row = i;
        info.append(
          node('strong', m.label + ' · ' + cost(m)),
          node('small', m.due + '　' + (days < 0 ? '已过期 ' + -days + ' 天' : days === 0 ? '今天到期' : '还有 ' + days + ' 天'), days <= 7 ? 'soon' : ''),
        );
        if (days > 0) {
          const left = node('small', '');
          left.dataset.left = i;
          info.append(left);
        }
        const search = new URLSearchParams({ cap: ((yuan(m) * 12) / m.months).toFixed(2), stock: '1' });
        if (m.region) search.set('region', m.region);
        if (m.ram) search.set('ram', String(m.ram));
        if (m.plan) {
          const now = node('small', '');
          now.dataset.plan = i;
          info.append(now);
        }
        if (days <= 30) info.append(action('已续费，顺延 ' + m.months + ' 个月', () => renew(i)));
        row.append(
          info,
          action('续费还是换机', () => calculate(m)),
          link('同预算找替代', '/?' + search),
          action('导出日历', () => calendar([{ label: m.label, date: m.due }], 'vps-' + m.due.replaceAll('-', '') + '.ics')),
          action('编辑', () => edit(i)),
          action('删除', () => {
            if (
              confirm('删除 ' + m.label + '？') &&
              save(
                'machines',
                list.filter((_, j) => i !== j),
              )
            ) {
              form.hidden = true;
              editing = -1;
              renderMachines();
            }
          }),
        );
        machines.append(row);
      });
    comparePrices(list);
  }
  /** 从套餐页记过来的机器，查一下同款现在卖多少 */
  async function comparePrices(list) {
    const linked = list.filter((m) => m.plan);
    if (!linked.length) return;
    let now;
    try {
      const r = await fetch('/api/plans?ids=' + [...new Set(linked.map((m) => m.plan))].join(','));
      if (!r.ok) return;
      now = new Map((await r.json()).map((p) => [p.id, p]));
    } catch {
      return;
    }
    $$('[data-plan]').forEach((el) => {
      const m = list[+el.dataset.plan],
        p = now.get(m?.plan);
      if (!m) return;
      if (!p) return (el.textContent = '站内已经没有这一档，可能下架了');
      // 编号对不上原来那款，可能是站点重建过数据，不拿来比
      if (p.slug !== m.slug) return;
      const mine = (yuan(m) * 12) / m.months,
        diff = mine - p.year;
      el.textContent = (p.stock === 'in_stock' ? '同款现在新购 ' : '同款最近的报价 ') + p.price + ({ out_of_stock: '（缺货）', unknown: '（库存待核验）' }[p.stock] ?? '') + (diff > 1 ? '，折合一年比你付的便宜 ' + money(diff) : diff < -1 ? '，折合一年比你付的贵 ' + money(-diff) : '，和你付的一样');
      el.className = diff > 1 && p.stock === 'in_stock' ? 'good' : '';
    });
  }
  function renderWatches() {
    const list = saved();
    watches.replaceChildren();
    if (!list.length) watches.append(node('p', '还没有在等的。', 'muted'));
    const checks = [];
    list.forEach((w, i) => {
      const row = node('div', '', 'nest-row'),
        info = node('div', ''),
        status = node('small', '正在查看最近 24 小时的报价…');
      info.append(node('strong', w.label), status);
      const rss = watchFeed(w), single = w.path.startsWith('/deals/');
      rss.searchParams.set('label', w.label);
      const feed = rss.href;
      row.append(
        info,
        link('查看', w.path),
        action('复制 RSS', () => copy(feed)),
        action('移除', () => {
          if (
            save(
              'watches',
              list.filter((_, j) => j !== i),
            )
          )
            renderWatches();
        }),
      );
      watches.append(row);
      checks.push({ status, single, info });
    });
    if (!checks.length) return;
    // 全部条件合成一次请求。看过就不再提示
    checkWatches(list)
      .then((results) => {
        checks.forEach(({ status, single, info }, i) => {
          const { count, best, price, news } = results[i];
          if (news) info.querySelector('strong').append(' ', node('span', news, 'event best'));
          if (single) status.textContent = count ? '可下单 · ' + price + ' · 年均 ' + money(best) : '过去 24 小时未核验到符合条件的现货';
          else status.textContent = count ? '24 小时内核验有货 ' + count + ' 档 · 年均 ' + money(best) + ' 起' : '24 小时内暂无匹配的有货报价';
        });
        save('seen', read('seen').map((x) => ({ ...x, news: '' })));
        syncNews();
      })
      .catch(() => checks.forEach(({ status }) => (status.textContent = '暂时无法读取报价')));
  }
  const signs = { USD: '$', EUR: '€', GBP: '£', CNY: '¥', HKD: 'HK$', CAD: 'CA$', JPY: 'JP¥' };
  const paid = (cents, currency) => (signs[currency] || '') + (cents % 100 ? (cents / 100).toFixed(2) : cents / 100);
  async function renderFavs() {
    const box = $('#favs'),
      list = favs();
    if (!list.length) return box.replaceChildren(node('p', '还没有收藏。', 'muted'));
    let now = null;
    try {
      const r = await fetch('/api/plans?ids=' + list.map((f) => f.id).join(','));
      if (r.ok) now = new Map((await r.json()).map((p) => [p.id, p]));
    } catch {}
    box.replaceChildren(
      ...list.map((f) => {
        const p = now?.get(f.id),
          row = node('div', '', 'nest-row'),
          info = node('div', '');
        // 编号对得上、但商品或付款方式变了的，不拿来比价
        const same = p && p.slug === f.slug && p.currency === f.currency && p.cycle === f.cycle;
        const diff = same ? p.cents - f.cents : 0;
        const text = !now
          ? '暂时读不到最新报价，收藏时 ' + paid(f.cents, f.currency)
          : !same
            ? '这一档已经撤下，收藏时 ' + paid(f.cents, f.currency)
            : [
                '现价 ' + p.price,
                '年均 ' + money(p.year),
                { in_stock: '可下单', out_of_stock: '缺货', unknown: '库存待核验' }[p.stock],
                diff ? '比收藏时' + (diff < 0 ? '便宜 ' : '贵 ') + paid(Math.abs(diff), f.currency) : '和收藏时同价',
              ].join(' · ');
        info.append(node('strong', f.label), node('small', text, diff < 0 ? 'good' : ''));
        row.append(info);
        if (same) row.append(link('查看', '/deals/' + f.slug + '?plan=' + f.id));
        row.append(
          action('移除', () => {
            if (save('favs', favs().filter((x) => x.id !== f.id))) renderFavs();
          }),
        );
        return row;
      }),
    );
  }
  $('#backup').onclick = () =>
    download('vps-nest.json', JSON.stringify({ machines: entries(), watches: saved(), favs: favs() }, null, 2), 'application/json');
  /** 用备份或链接里的内容替换当前记录。内容不对就抛错，由调用的地方提示 */
  function adopt(data, from) {
    if (
      !Array.isArray(data?.machines) ||
      !data.machines.every(goodMachine) ||
      !Array.isArray(data.watches) ||
      data.watches.length > 20 ||
      !data.watches.every(goodWatch)
    )
      throw Error();
    if (!confirm('用' + from + '中的 ' + data.machines.length + ' 台机器和 ' + data.watches.length + ' 组条件替换当前记录？')) return;
    if (save('machines', data.machines) && save('watches', data.watches) && (!Array.isArray(data.favs) || save('favs', data.favs.slice(0, 100)))) location.reload();
  }
  if ($('#carry')) $('#carry').onclick = async () => {
    const data = { machines: entries(), watches: saved(), favs: favs() };
    if (!data.machines.length && !data.watches.length && !data.favs.length) return notify('还没有记录，没有可以带走的');
    try {
      const url = location.origin + '/nest#from=' + (await (await import('/carry.js')).pack(data));
      // 太长的链接会被聊天软件截断
      if (url.length > 6000) return notify('记录太多，一条链接放不下，请用“导出备份”');
      copy(url, '链接已复制，在另一台设备打开。里面有你的机器记录，别发给别人');
    } catch {
      notify('这个浏览器不支持，请用“导出备份”');
    }
  };
  async function arrive() {
    if (!location.hash.startsWith('#from=')) return;
    const text = location.hash.slice(6);
    // 马上从地址栏去掉，免得留在历史记录里，或者刷新后再问一遍
    history.replaceState(null, '', location.pathname);
    try {
      adopt(await (await import('/carry.js')).unpack(text), '链接');
    } catch {
      notify('链接不完整，没有导入。请重新复制，或用“导出备份”');
    }
  }
  $('#restore').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';
    try {
      if (file.size > 1000000) throw Error();
      adopt(JSON.parse(await file.text()), '备份');
    } catch {
      notify('请使用本站导出的有效 JSON 备份');
    }
  };
  renderMachines();
  renderWatches();
  renderFavs();
  prefill();
  arrive();
  // 已经开着这一页时，打开链接只会改变 # 后面的部分
  window.addEventListener('hashchange', arrive);
})();

// 名词页：边输边找名词
{
  const box = document.getElementById('term-filter');
  if (box) {
    box.hidden = false;
    const none = document.getElementById('term-none'), groups = [...document.querySelectorAll('.terms')];
    box.addEventListener('input', () => {
      const want = box.value.trim().toLowerCase();
      for (const g of groups) {
        const rows = [...g.querySelectorAll('dl > div')];
        for (const r of rows) r.hidden = !r.textContent.toLowerCase().includes(want);
        g.hidden = rows.every((r) => r.hidden);
      }
      none.hidden = groups.some((g) => !g.hidden);
    });
  }
}
