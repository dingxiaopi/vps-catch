// 价格分布图的悬停提示和抓娃娃机。两页都能在没有脚本时看到全部数字
(async () => {
  const plot = document.querySelector('[data-plot]');
  if (plot) {
    const svg = plot.querySelector('svg'), tip = plot.querySelector('.tip');
    const points = [...svg.querySelectorAll('a')].map((a) => ({ a, x: +a.firstElementChild.getAttribute('cx'), y: +a.firstElementChild.getAttribute('cy') }));
    let hot, draw;
    import('/machine.js').then((m) => (draw = m)).catch(() => {});
    const show = (p) => {
      if (hot === p) return;
      hot?.a.classList.remove('hot');
      hot = p;
      tip.hidden = !p;
      if (!p) return;
      p.a.classList.add('hot');
      const d = p.a.dataset;
      tip.children[0].textContent = d.p;
      tip.children[1].textContent = d.pay;
      tip.children[2].textContent = d.t;
      tip.children[3].textContent = d.s;
      if (draw && d.m && tip.children[4]) {
        const [cpu, ram, disk, port, ...regions] = d.m.split(',');
        tip.children[4].innerHTML = draw.machine({ cpu: +cpu, ram: +ram, disk: +disk, port: +port, regions: regions.filter(Boolean) }, { tall: draw.machineHeight(+ram) + 6 });
      }
      const scale = svg.clientWidth / svg.viewBox.baseVal.width, box = svg.getBoundingClientRect(), from = plot.getBoundingClientRect();
      const left = box.left - from.left + plot.scrollLeft + p.x * scale, top = box.top - from.top + p.y * scale;
      const right = plot.scrollLeft + plot.clientWidth, w = tip.offsetWidth, h = tip.offsetHeight;
      const side = left + 16 + w <= right ? left + 16 : left - 16 - w >= plot.scrollLeft ? left - 16 - w : null;
      // 屏幕窄，左右都放不下时放到点的上面或下面，免得盖住点
      tip.style.left = (side ?? Math.max(plot.scrollLeft, Math.min(right - w, left - w / 2))) + 'px';
      tip.style.top = (side == null ? (top - h - 14 >= 0 ? top - h - 14 : top + 14) : Math.max(0, Math.min(svg.clientHeight - h, top - h / 2))) + 'px';
    };
    // 点很小，找离指针最近的一个，不要求点准
    const nearest = (e) => {
      const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
      let best = null, min = 28 ** 2;
      for (const p of points) { const d = (p.x - at.x) ** 2 + (p.y - at.y) ** 2; if (d < min) { min = d; best = p; } }
      return best;
    };
    let touched = false;
    svg.addEventListener('pointermove', (e) => e.pointerType === 'mouse' && show(nearest(e)));
    svg.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && show(null));
    svg.addEventListener('pointerdown', (e) => (touched = e.pointerType !== 'mouse'));
    svg.addEventListener('click', (e) => {
      if (!e.detail || e.metaKey || e.ctrlKey) return; // 键盘回车和新标签页打开走原来的链接
      e.preventDefault();
      const p = nearest(e);
      // 触屏第一下看提示，再点同一个才打开
      if (touched && p !== hot) return show(p);
      if (p) location.href = p.a.href.baseVal;
    });
    svg.addEventListener('focusin', (e) => show(points.find((p) => p.a === e.target && e.target.matches(':focus-visible')) ?? null));
    svg.addEventListener('focusout', () => show(null));
  }

  // 改一个选项就重新挑，回来时停在原来的位置，不跳回顶部
  const KEEP = 'vps:keep' + location.pathname, kept = sessionStorage.getItem(KEEP);
  if (kept) { sessionStorage.removeItem(KEEP); scrollTo(0, Number(kept)); }
  document.querySelectorAll('[data-go]').forEach((el) => el.addEventListener('change', () => { sessionStorage.setItem(KEEP, String(scrollY)); el.form.requestSubmit(); }));

  const booth = document.querySelector('#booth');
  if (!booth) return;
  const $ = (s) => booth.querySelector(s), NS = 'http://www.w3.org/2000/svg';
  const stage = $('#machine-stage'), claw = $('#claw'), grab = $('#grab'), rope = $('#rope'), layer = $('#balls'), prize = $('#prize'), drop = $('#drop');
  const { machine, machineBody, machineHeight } = await import('/machine.js');
  const all = JSON.parse(booth.dataset.prizes), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // 手机上舞台窄一些、机器大一些，一次摆 4 台
  const small = matchMedia('(max-width: 480px)').matches, SIZE = small ? 0.9 : 0.78, MANY = small ? 4 : 7, MIN = small ? 190 : 60, MAX = 720 - MIN;
  if (small && $('#ground')) {
    stage.setAttribute('viewBox', '140 0 440 400');
    $('#glass').setAttribute('x', 148);
    $('#glass').setAttribute('width', 424);
    $('#rail').setAttribute('d', 'M170 40H550');
    $('#ground').setAttribute('d', 'M148 356H572V370a22 22 0 0 1-22 22H170a22 22 0 0 1-22-22z');
  }
  let queue = [...all], fresh = true, balls = [], x = 360, busy = false, tries = 0, wins = 0;
  const hint = prize.innerHTML;

  const el = (tag, attrs, text) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (text) n.textContent = text;
    return n;
  };
  const place = (b, bx, by) => b.g.setAttribute('transform', `translate(${bx} ${by}) rotate(${b.turn}) scale(${SIZE})`);
  const setClaw = (v) => { x = Math.max(MIN, Math.min(MAX, v)); claw.setAttribute('transform', `translate(${x} 0)`); };
  const setDrop = (d) => { grab.setAttribute('transform', `translate(0 ${d})`); rope.setAttribute('height', 50 + d); };
  const setArms = (deg) => { $('#arm-l').setAttribute('transform', `rotate(${deg} -10 104)`); $('#arm-r').setAttribute('transform', `rotate(${-deg} 10 104)`); };
  const tween = (ms, step) => new Promise((done) => {
    if (calm) { step(1); return done(); }
    const start = performance.now();
    const tick = (t) => { const k = Math.min(1, Math.max(0, (t - start) / ms)); step(k * k * (3 - 2 * k)); k < 1 ? requestAnimationFrame(tick) : done(); };
    requestAnimationFrame(tick);
  });
  const shuffle = (list) => { for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; } return list; };

  function fill() {
    layer.replaceChildren();
    if (queue.length < Math.min(MANY, all.length)) queue = shuffle([...all]);
    const batch = queue.splice(0, MANY), gap = Math.min(104, (small ? 400 : 560) / Math.max(1, batch.length));
    const first = 360 - (gap * (batch.length - 1)) / 2;
    balls = batch.map((item, i) => {
      const b = { item, x: first + gap * i + (Math.random() - 0.5) * (fresh ? 0 : Math.max(0, gap - 88)), y: 358, turn: 0, top: machineHeight(item.m.ram) * SIZE, g: el('g', { class: 'prize' }) };
      b.g.innerHTML = machineBody(item.m);
      const tag = el('text', { x: b.x, y: 380 }, item.code);
      b.tag = tag;
      layer.append(tag);
      place(b, b.x, b.y);
      layer.append(b.g);
      return b;
    });
    // 第一批照服务端摆好的来，之后才打乱
    if (fresh) shuffle(queue);
    fresh = false;
  }
  // 战利品架：只留在这个标签页里，关掉就没了
  const shelf = document.querySelector('#trophies');
  let won = [];
  try { won = JSON.parse(sessionStorage.getItem('trophies')) || []; } catch {}
  function trophies(add) {
    if (!shelf) return;
    if (add) {
      won = [add, ...won.filter((t) => t.id !== add.id)].slice(0, 10);
      try { sessionStorage.setItem('trophies', JSON.stringify(won)); } catch {}
    }
    const good = won.filter((t) => t?.m && /^\/deals\//.test(t.url));
    shelf.hidden = !good.length;
    if (!good.length) return;
    const tall = Math.max(...good.map((t) => machineHeight(t.m.ram))) + 6;
    shelf.querySelector('small').textContent = `${good.length} 台`;
    shelf.querySelector('ul').replaceChildren(...good.map((t) => {
      const li = document.createElement('li'), a = document.createElement('a'), b = document.createElement('b'), i = document.createElement('i');
      a.href = t.url;
      i.innerHTML = machine(t.m, { tall });
      b.textContent = t.name;
      a.append(i, b, `${t.year}/年`);
      li.append(a);
      return li;
    }));
  }
  function say(title, lines, item) {
    const h = document.createElement('h3');
    h.textContent = title;
    prize.replaceChildren(h, ...lines.map((t, i) => { const p = document.createElement('p'); p.textContent = t; if (i) p.className = 'muted'; return p; }));
    if (!item) return;
    const row = document.createElement('div'), a = document.createElement('a'), pick = document.createElement('button');
    row.className = 'row';
    a.className = 'btn small'; a.href = item.url; a.textContent = '看这台';
    pick.className = 'pick'; pick.type = 'button'; pick.dataset.pick = item.id;
    row.append(a, pick);
    prize.append(row);
    dispatchEvent(new Event('storage')); // 让 market.js 给新按钮标上对比状态
  }
  async function go() {
    if (busy) return;
    if (!balls.length) fill();
    busy = drop.disabled = true;
    tries++;
    const aim = balls.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a));
    const off = aim.x - x, hit = Math.abs(off) <= 20;
    // 爪尖落到机器顶上的边缘
    const depth = hit || Math.abs(off) < 48 ? 358 - aim.top - 112 : 208;
    setArms(12);
    await tween(700, (k) => setDrop(depth * k));
    await tween(220, (k) => setArms(12 - 20 * k * (hit ? 1 : 1.4)));
    await tween(800, (k) => { setDrop(depth * (1 - k)); if (hit) place(aim, aim.x - off * Math.min(1, k * 4), aim.y - depth * k); });
    if (hit) aim.tag.remove();
    if (hit) {
      wins++;
      balls = balls.filter((b) => b !== aim);
      const { item } = aim;
      say(`抓到了：${item.name}`, [`${item.spec}，折合 ${item.year}/年`, `${item.title}。${item.pay}`], item);
      trophies(item);
      await tween(350, (k) => { aim.g.setAttribute('opacity', 1 - k); });
      aim.g.remove();
    } else {
      // 蹭到边的机器晃一下，挪开一点
      if (Math.abs(off) < 48) { const from = aim.x, turn = aim.turn, to = Math.max(MIN, Math.min(MAX, from + Math.sign(off) * 14)); await tween(260, (k) => { aim.x = from + (to - from) * k; aim.turn = turn + Math.sign(off) * 9 * Math.sin(k * Math.PI); place(aim, aim.x, aim.y); aim.tag.setAttribute('x', aim.x); }); }
      say(Math.abs(off) < 48 ? '差一点，蹭到边了' : '抓空了', [`试了 ${tries} 次，抓到 ${wins} 台。对准机器正中再下爪。`]);
    }
    setArms(0);
    if (!balls.length) fill();
    busy = drop.disabled = false;
  }
  const nudge = async (dir) => { if (busy) return; const from = x; await tween(120, (k) => setClaw(from + dir * 24 * k)); };

  stage.addEventListener('pointermove', (e) => { if (!busy && (e.pointerType === 'mouse' || e.buttons)) setClaw(new DOMPoint(e.clientX, e.clientY).matrixTransform(stage.getScreenCTM().inverse()).x); });
  stage.addEventListener('click', (e) => { if (busy) return; setClaw(new DOMPoint(e.clientX, e.clientY).matrixTransform(stage.getScreenCTM().inverse()).x); go(); });
  stage.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); if (!busy) setClaw(x + (e.key === 'ArrowLeft' ? -12 : 12)); }
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) go(); }
  });
  booth.querySelectorAll('[data-move]').forEach((b) => b.addEventListener('click', () => nudge(+b.dataset.move)));
  drop.addEventListener('click', go);
  $('#refill').addEventListener('click', () => { if (!busy) { fill(); prize.innerHTML = hint; } });
  $('#refill').hidden = all.length <= MANY;
  setClaw(x);
  fill();
  trophies();
  booth.hidden = false; // 旧页面缓存里这一块是藏着的
})();

// 按配置选：拖动滑块，机器、最低价和每项的加减价当场重算，全在浏览器里，不发请求
(async () => {
  const bench = document.querySelector('#bench');
  if (!bench) return;
  const [B, { blueprint }] = await Promise.all([import('/build.js'), import('/machine.js')]);
  const { names, ...data } = JSON.parse(document.querySelector('#build-data').textContent), rows = B.unpack(data);
  const model = document.querySelector('#model'), answer = document.querySelector('#answer');
  const regions = [...bench.elements.region].map((r) => r.value), lines = [...bench.elements.line].map((r) => r.value);
  const query = new URLSearchParams(location.search);
  let want = B.readWant((k) => query.get(k), regions, lines), frame;
  const dials = [...bench.querySelectorAll('.dial')].map((el) => ({ el, key: el.dataset.key, input: el.querySelector('input'), out: el.querySelector('output'), least: el.querySelector('label span'), trades: el.querySelector('.trades') }));
  function draw() {
    frame = 0;
    model.innerHTML = blueprint({ cpu: want.cpu, ram: want.ram, disk: want.disk, port: null, regions: want.region ? [want.region] : [] }, {
      cpu: [B.show('cpu', want.cpu), 'CPU'], ram: [B.show('ram', want.ram), '内存'], disk: [B.show('disk', want.disk), '硬盘'], net: [B.show('traffic', want.traffic), '每月流量'],
    });
    const deltas = B.trades(rows, want);
    for (const d of dials) {
      const text = B.show(d.key, want[d.key]);
      d.input.value = B.DIALS[d.key].steps.indexOf(want[d.key]);
      d.input.setAttribute('aria-valuetext', text);
      d.out.textContent = text;
      d.least.textContent = want[d.key] ? '至少' : '';
      const html = B.tradeHtml(deltas.find((t) => t.key === d.key));
      if (d.trades.innerHTML !== html) d.trades.innerHTML = html;
    }
    for (const k of ['region', 'line']) bench.elements[k].value = want[k];
    answer.innerHTML = B.resultHtml(rows, want, names);
    document.querySelector('#tag').innerHTML = B.tagHtml(rows, want);
  }
  function set(change) {
    want = { ...want, ...change };
    // 拖得快时一帧只画一次
    frame ||= requestAnimationFrame(draw);
    clearTimeout(set.timer);
    // Safari 限制改网址的频率，停下来再写
    set.timer = setTimeout(() => history.replaceState(null, '', '/build' + (B.writeWant(want) && '?' + B.writeWant(want))), 300);
  }
  for (const d of dials) d.input.addEventListener('input', () => set({ [d.key]: B.DIALS[d.key].steps[+d.input.value] }));
  bench.addEventListener('change', (e) => { if (e.target.type === 'radio') set({ [e.target.name]: e.target.value }); });
  bench.addEventListener('submit', (e) => e.preventDefault());
  bench.addEventListener('click', (e) => {
    const b = e.target.closest('[data-set-key]');
    if (!b) return;
    const key = b.dataset.setKey;
    set({ [key]: key in B.DIALS ? (b.dataset.to === 'max' ? Infinity : Number(b.dataset.to)) : b.dataset.to });
    // 按钮重画后会消失，焦点交给对应的滑块
    dials.find((d) => d.key === key)?.input.focus({ preventScroll: true });
  });
  document.querySelector('#reset-build').onclick = () => set(B.readWant(() => null, regions, lines));
  document.querySelector('#copy-build').onclick = async (e) => {
    const url = location.origin + '/build' + (B.writeWant(want) && '?' + B.writeWant(want)), b = e.currentTarget, was = '复制这个配置的链接';
    try { await navigator.clipboard.writeText(url); b.textContent = '已复制'; setTimeout(() => (b.textContent = was), 1500); } catch { prompt('复制链接', url); }
  };
  draw();
})();
