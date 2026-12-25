// 抓取商家官网并导入网站：npm run crawl
// 采集用的是开源项目 resnode-radar（MIT，https://github.com/Mr-HRJ/resnode-radar），固定在下面这个版本。
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { convert } from './convert.ts';
import { racknerdSpecials } from './racknerd.ts';
import { readClouds } from './clouds.ts';

const REPO = 'https://github.com/Mr-HRJ/resnode-radar.git';
const COMMIT = 'e329f0d8952599b56d9ef8279272eb74caef78bb';
const ORIGINAL_AGENT = 'Mozilla/5.0 ResNodeRadar/2.0 (+https://github.com/Mr-HRJ/resnode-radar)';
const AGENT = 'Mozilla/5.0 (compatible; vps-deals-bot/1.0)';

// 每家最多抓 5 分钟。默认的 150 秒不够：每页间隔 2 秒的商家会读不全，每次都漏几页
const BUDGET_MS = '300000';

const root = fileURLToPath(new URL('..', import.meta.url));
const tool = `${root}.collector/${COMMIT.slice(0, 12)}`;
const output = `${root}.collector/output/products.json`;
const devVars = existsSync(`${root}.dev.vars`) ? parseEnv(readFileSync(`${root}.dev.vars`, 'utf8')) : {};
const token = process.env.IMPORT_TOKEN ?? devVars.IMPORT_TOKEN;
const site = process.env.IMPORT_URL ?? 'http://localhost:8787';
const dryRun = process.argv.includes('--dry-run');
if (!token && !dryRun) throw new Error('缺少 IMPORT_TOKEN，见 README 的“自动抓取”。');

const post = (path, body) => fetch(new URL(path, site), {
  method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
});
/** 人工核对过的商家资料：退款、付款方式等。只写入有更新的 */
async function sendProfiles() {
  const res = await post('/api/profiles', JSON.parse(readFileSync(new URL('./profiles.json', import.meta.url), 'utf8')));
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  console.log(body.message);
}
if (process.argv.includes('--profiles')) {
  await sendProfiles();
  process.exit();
}

// 第三方程序只拿到运行必需的环境变量，拿不到导入密钥
const env = { PATH: process.env.PATH, HOME: process.env.HOME };
const run = (cmd, args, extra = {}) => execFileSync(cmd, args, { cwd: tool, stdio: ['ignore', 'inherit', 'inherit'], env: { ...env, ...extra } });

if (!existsSync(`${tool}/.ready`)) {
  console.log('首次运行，下载采集程序…');
  rmSync(tool, { recursive: true, force: true });
  mkdirSync(tool, { recursive: true });
  run('git', ['init', '-q']);
  run('git', ['fetch', '-q', '--depth', '1', REPO, COMMIT]);
  run('git', ['checkout', '-q', 'FETCH_HEAD']);
  // 默认标识是原作者的站点，换成我们自己的
  const file = `${tool}/apps/collector/src/runner.js`;
  const code = readFileSync(file, 'utf8');
  if (!code.includes(ORIGINAL_AGENT)) throw new Error('采集程序里找不到访问标识，版本可能变了。');
  writeFileSync(file, code.replaceAll(ORIGINAL_AGENT, AGENT));
  run('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund']);
  writeFileSync(`${tool}/.ready`, '');
}

// 官网的 robots.txt 不许读 /billing/，只读这几个公开的商品页，不让它顺着链接往下翻
const LIMITED = { 'catalog-hostdzire': { url: 'https://hostdzire.com/cloud-vps-singapore.html', catalogUrls: ['japan', 'netherlands', 'usa', 'canada', 'germany', 'uk'].map((x) => `https://hostdzire.com/cloud-vps-${x}.html`), discover: false, maxPages: 7 } };
const configFile = `${tool}/apps/collector/config/sources.json`, config = JSON.parse(readFileSync(configFile, 'utf8'));
for (const s of Array.isArray(config) ? config : config.sources) Object.assign(s, LIMITED[s.id]);
writeFileSync(configFile, JSON.stringify(config, null, 2));

// 只抓几家时：npm run crawl -- --only=bage,orangevps
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',').filter(Boolean);
const sources = JSON.parse(readFileSync(new URL('./sources.json', import.meta.url), 'utf8')).filter((id) => !only || only.some((name) => id === name || id === `catalog-${name}` || id === `official-${name}`));
if (!sources.length) throw new Error('--only 里的编号不在 collector/sources.json');
// official- 开头的由 collector/clouds.ts 直接读官网，其余交给采集程序
const clouds = sources.filter((id) => id.startsWith('official-')).map((id) => id.slice(9)), radar = sources.filter((id) => !id.startsWith('official-'));
mkdirSync(`${root}.collector/output`, { recursive: true });
function collect(ids) {
  rmSync(output, { force: true });
  run(process.execPath, ['scripts/monitor.mjs'], { MONITOR_ONLY: ids.join(','), MONITOR_OUTPUT: output, MONITOR_SOURCE_BUDGET_MS: BUDGET_MS });
  return JSON.parse(readFileSync(output, 'utf8')).products;
}
let products = radar.length ? collect(radar) : [];
// 网络偶尔会断：整个来源出错的再试一次。被商家拒绝（blocked）的不重试
const broken = radar.filter((id) => {
  const rows = products.filter((p) => p.sourceId === id);
  return rows.every((p) => p.status === 'error');
});
if (broken.length) {
  console.log(`重试 ${broken.join('、')}`);
  products = [...products.filter((p) => !broken.includes(p.sourceId)), ...collect(broken)];
  writeFileSync(output, JSON.stringify({ products }));
}

if (sources.includes('racknerd-kvm')) products.push(...await racknerdSpecials(AGENT));
const { batches, skipped } = convert(products);
const direct = await readClouds(clouds, AGENT);
for (const r of direct) if (r.batch) batches.push(r.batch); else console.log(`${r.cloud.name} 没抓到：${r.error}`);
const missing = [...new Set(products.map((p) => p.provider))].filter((name) => !batches.some((b) => b.provider.name === name));
if (missing.length) console.log(`这次没抓到，网站保留上次的数据：${missing.join('、')}`);
for (const s of skipped) console.log(`跳过 ${s}`);
let failed = batches.length === 0;
const imported = new Map();
for (const b of batches) {
  if (dryRun) { console.log(`${b.provider.name}：${b.deals.length} 组，${b.plans.length} 档`); continue; }
  let res;
  try {
    res = await post('/api/import', b);
  } catch (e) {
    console.error(`连不上网站 ${site}（${e.cause?.code ?? e.message}）。先用 npm run dev 启动网站；端口不是 8787 时加上 IMPORT_URL=http://localhost:端口。`);
    failed = true;
    break;
  }
  const text = await res.text();
  console.log(res.ok ? JSON.parse(text).message : `${b.provider.name} 导入失败：HTTP ${res.status} ${text.slice(0, 200)}`);
  if (res.ok) imported.set(b.provider.slug, b);
  else failed = true;
}
// 每家的成败都报给网站，后台“数据健康”页能看到谁连续失败
if (!dryRun) {
  const reports = [...direct.map((r) => ({ provider: r.cloud.slug, ok: imported.has(r.cloud.slug), complete: !!r.batch?.complete, plans: r.batch?.plans.length ?? 0, skipped: 0, ms: r.ms, error: r.error })), ...[...Map.groupBy(products, (p) => p.providerId)].map(([provider, rows]) => {
    const times = rows.map((r) => Date.parse(r.observedAt ?? r.fetchedAt)).filter(Number.isFinite);
    const b = imported.get(provider);
    return {
      provider, ok: !!b, complete: !!b?.complete, plans: b?.plans.length ?? 0, skipped: skipped.filter((s) => s.startsWith(rows[0].provider)).length,
      ms: times.length ? Math.max(...times) - Math.min(...times) : null,
      error: rows.find((r) => r.diagnostic || r.status === 'error' || r.status === 'blocked')?.error ?? (b ? null : '没有读到可用的套餐'),
    };
  })];
  try {
    const res = await post('/api/crawls', reports);
    if (!res.ok) console.error(`抓取记录没存上：HTTP ${res.status}`);
  } catch (e) { console.error(`抓取记录没存上：${e.message}`); }
  await sendProfiles().catch((e) => console.error(`商家资料没存上：${e.message}`));
}
if (failed) process.exitCode = 1;
