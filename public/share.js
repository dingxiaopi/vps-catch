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
    if (value) ctx.fillText(fit(ctx, value, width), x, y);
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

/** 晒鸡窝。list 是 { ram, region, place }，图上不出现机器名称；year 传 null 就不写金额 */
export async function drawNest({ list, year }, site, host) {
  const { nestImage } = await import('./nest.js');
  // 到期提醒是给自己看的，不画到图上
  const { img, ratio } = await nestImage(list.map((m) => ({ label: '', ram: m.ram, region: m.region, days: 99 })));
  const wide = W - 2 * PAD, scale = Math.min(1, 760 / (wide * ratio)), w = wide * scale, h = w * ratio, TOP = 350, height = Math.round(TOP + h + 170);
  const { ctx, text, save } = await sheet(height, site, host);
  text('我的 VPS', PAD, 96, 52, 600);
  const areas = [...new Set(list.map((m) => m.place).filter(Boolean))], ram = list.reduce((n, m) => n + (m.ram || 0), 0);
  const facts = [[String(list.length), '台小鸡'], [String(areas.length), '个地区'], ...(ram ? [[(ram < 10 ? Number(ram.toFixed(1)) : Math.round(ram)) + 'G', '内存合计']] : []), ...(year == null ? [] : [['¥' + Math.round(year).toLocaleString('en-US'), '一年续费']])];
  const step = (W - 2 * PAD) / facts.length;
  facts.forEach(([n, label], i) => {
    // 数字不能截短，放不下就缩小
    ctx.font = `600 76px ${FONT}`;
    text(n, PAD + step * i, 232, Math.floor(Math.min(76, (76 * (step - 24)) / ctx.measureText(n).width)), 600);
    text(label, PAD + step * i, 276, 26, 400, '#696970');
  });
  ctx.drawImage(img, (W - w) / 2, TOP, w, h);
  text(areas.join(' · '), PAD, height - 84, 28, 500, '#18181b', 'left', W - 2 * PAD);
  text(list.length > 35 ? `还有 ${list.length - 35} 台没有画出来` : '机器越高内存越大，只画了地区，没有机器名称', PAD, height - 40, 24, 400, '#696970');
  return save();
}

/** 一台机器的海报：黄底，机器站在黑色台面上。没写明的配置照实写“未注明” */
export async function drawPlan(x, site, host) {
  const [{ raster }, { machine, machineHeight }] = await Promise.all([import('./nest.js'), import('./machine.js')]);
  const H = 1350, FLOOR = 800, tall = machineHeight(x.m.ram) + 6, w = Math.min(560, (580 * 112) / tall), h = (w * tall) / 112;
  const img = await raster(machine(x.m, { tall }), Math.round(w * 2), Math.round(h * 2));
  const { ctx, text, save } = await sheet(H, '', '');
  ctx.fillStyle = '#ffda30';
  ctx.fillRect(0, 0, W, FLOOR - 60);
  ctx.fillStyle = '#18181b';
  ctx.fillRect(0, FLOOR - 60, W, H);
  text(x.name, PAD, 120, 60, 600, '#18181b', 'left', 700);
  text(x.title, PAD, 172, 30, 400, '#18181b', 'left', 700);
  text(site, W - PAD, 104, 30, 600, '#18181b', 'right');
  if (x.out) text('已缺货', W - PAD, 172, 30, 600, '#b3262d', 'right');
  ctx.drawImage(img, (W - w) / 2, FLOOR - h, w, h);
  // 四项配置平分一行，太长就缩小，不截断
  const step = (W - 2 * PAD) / 4;
  x.specs.forEach(([value, label], i) => {
    ctx.font = `600 44px ${FONT}`;
    text(value, PAD + step * i, 905, Math.floor(Math.min(44, (44 * (step - 20)) / ctx.measureText(value).width)), 600, value === '未注明' ? '#8a8a90' : '#fff');
    text(label, PAD + step * i, 946, 24, 400, '#a0a0a6');
  });
  ctx.fillStyle = '#3a3a40';
  ctx.fillRect(PAD, 990, W - 2 * PAD, 2);
  text(x.price, PAD, 1112, 96, 600, '#ffda30', 'left', W - 2 * PAD);
  text(x.pay, PAD, 1166, 30, 400, '#fff', 'left', W - 2 * PAD);
  text(x.checked ? `北京时间 ${x.checked} 核验，价格和库存会变，以结账页为准` : '尚未核验，价格和库存以结账页为准', PAD, 1262, 24, 400, '#a0a0a6', 'left', W - 2 * PAD);
  text(host + x.path, PAD, 1300, 24, 400, '#a0a0a6', 'left', W - 2 * PAD);
  return save();
}
