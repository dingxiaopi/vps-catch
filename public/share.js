// 把对比单画成一张图。只在点“存成图片”时加载，全部在浏览器里完成，不上传
const W = 1080, PAD = 56, FONT = "Geist, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif";

/** 一行放不下就截短，结尾加省略号 */
function fit(ctx, text, width) {
  if (ctx.measureText(text).width <= width) return text;
  const chars = [...text];
  while (chars.length && ctx.measureText(chars.join('') + '…').width > width) chars.pop();
  return chars.join('').trimEnd() + '…';
}

export async function drawCompare(items, site, host) {
  await Promise.all([document.fonts.load('600 40px Geist'), document.fonts.load('400 28px Geist')]).catch(() => {});
  const CARD = 268, GAP = 20, TOP = 176;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = TOP + items.length * (CARD + GAP) + 92;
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
  text('VPS 对比', PAD, 96, 52, 600);
  text(items.length > 1 ? '按折合年价从低到高' : '按当前报价', PAD, 142, 26, 400, '#696970');
  text(site, W - PAD, 96, 30, 600, '#18181b', 'right');
  text(host, W - PAD, 138, 24, 400, '#696970', 'right');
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
  text('价格和库存会变，付款前以商家结账页为准', PAD, canvas.height - 40, 24, 400, '#696970');
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(Error('toBlob'))), 'image/png'));
}
