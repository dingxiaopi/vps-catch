// 把对比单画成一张图。只在点“存成图片”时加载，全部在浏览器里完成，不上传
const W = 1080, PAD = 56, FONT = "Geist, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif";

/** 一行放不下就截短，结尾加省略号 */
function fit(ctx, text, width) {
  if (ctx.measureText(text).width <= width) return text;
  const chars = [...text];
  while (chars.length && ctx.measureText(chars.join('') + '…').width > width) chars.pop();
  return chars.join('').trimEnd() + '…';
}

/** 画布、写字的函数和页眉，两种图共用 */
async function sheet(height, site, host) {
  await Promise.all([document.fonts.load('600 40px Geist'), document.fonts.load('400 28px Geist')]).catch(() => {});
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const text = (value, x, y, size, weight = 400, color = '#18181b', align = 'left', width = Infinity) => {
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(fit(ctx, value, width), x, y);
  };
  ctx.fillStyle = '#f6f6f4';
  ctx.fillRect(0, 0, W, canvas.height);
  ctx.fillStyle = '#ffda30';
  ctx.fillRect(0, 0, W, 12);
  text(site, W - PAD, 96, 30, 600, '#18181b', 'right');
  text(host, W - PAD, 138, 24, 400, '#696970', 'right');
  const save = () => new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(Error('toBlob'))), 'image/png'));
  return { ctx, text, save };
}

export async function drawCompare(items, site, host) {
  const CARD = 268, GAP = 20, TOP = 176, height = TOP + items.length * (CARD + GAP) + 92;
  const { ctx, text, save } = await sheet(height, site, host);
  text('VPS 对比', PAD, 96, 52, 600);
  text(items.length > 1 ? '按折合年价从低到高' : '按当前报价', PAD, 142, 26, 400, '#696970');
  items.forEach((x, i) => {
    const y = TOP + i * (CARD + GAP), left = PAD + 36, right = W - PAD - 36;
    ctx.beginPath();
    ctx.roundRect(PAD, y, W - 2 * PAD, CARD, 24);
    ctx.fillStyle = '#fff';
    ctx.fill();
    text(x.year, right - 44, y + 84, 60, 600, x.out ? '#a0a0a0' : '#18181b', 'right');
    text('/年', right, y + 84, 26, 400, '#696970', 'right');
    text(x.name, left, y + 64, 38, 600, '#18181b', 'left', 520);
    text(x.title, left, y + 106, 26, 400, '#696970', 'left', 520);
    text(x.spec || '配置未写明', left, y + 166, 30, 500, '#18181b', 'left', right - left);
    text([x.pay, x.route].filter(Boolean).join('　'), left, y + 208, 25, 400, '#696970', 'left', right - left);
    text([x.out ? '缺货' : '', x.checked && x.checked + ' 核验'].filter(Boolean).join('　') || '尚未核验', left, y + 243, 22, 400, x.out ? '#b3262d' : '#8a8a90');
  });
  text('价格和库存会变，付款前以商家结账页为准', PAD, height - 40, 24, 400, '#696970');
  return save();
}

/** 晒鸡窝。places 是每台的地区名，图上不出现机器名称；year 传 null 就不写金额 */
export async function drawNest({ places, ram, year }, site, host) {
  const COLS = 6, shown = places.slice(0, 24), rows = Math.ceil(shown.length / COLS), CELL = (W - 2 * PAD) / COLS, TOP = 420, height = TOP + rows * 196 + 110;
  const { ctx, text, save } = await sheet(height, site, host);
  text('我的鸡窝', PAD, 96, 52, 600);
  const areas = [...new Set(places.filter(Boolean))];
  const facts = [[String(places.length), '台小鸡'], [String(areas.length), '个地区'], ...(ram ? [[(ram < 10 ? Number(ram.toFixed(1)) : Math.round(ram)) + 'G', '内存合计']] : []), ...(year == null ? [] : [['¥' + Math.round(year).toLocaleString('en-US'), '一年续费']])];
  const step = (W - 2 * PAD) / facts.length;
  facts.forEach(([n, label], i) => {
    // 数字不能截短，放不下就缩小
    ctx.font = `600 76px ${FONT}`;
    text(n, PAD + step * i, 262, Math.floor(Math.min(76, (76 * (step - 24)) / ctx.measureText(n).width)), 600);
    text(label, PAD + step * i, 306, 26, 400, '#696970');
  });
  shown.forEach((place, i) => {
    const x = PAD + CELL * (i % COLS) + CELL / 2, y = TOP + Math.floor(i / COLS) * 196;
    const box = (dx, dy, w, h, r, color) => { ctx.beginPath(); ctx.roundRect(x + dx, y + dy, w, h, r); ctx.fillStyle = color; ctx.fill(); };
    // 和站点图标里一样的小服务器，隔一台歪一点
    ctx.save();
    ctx.translate(x, y + 50);
    ctx.rotate(((i % 3) - 1) * 0.07);
    ctx.translate(-x, -(y + 50));
    box(-54, 0, 108, 100, 16, '#1d201d');
    box(-54, 47, 108, 6, 0, '#ffda30');
    for (const dy of [18, 68]) { box(-40, dy, 16, 14, 2, '#fffdf3'); box(-8, dy, 46, 14, 2, '#fffdf3'); }
    ctx.restore();
    text(place || '未写地区', x, y + 142, 25, 500, '#18181b', 'center', CELL - 10);
  });
  text(places.length > shown.length ? `还有 ${places.length - shown.length} 台没有画出来` : '只画了地区，没有机器名称', PAD, height - 40, 24, 400, '#696970');
  return save();
}
