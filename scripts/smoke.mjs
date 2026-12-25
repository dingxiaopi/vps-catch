// 整站冒烟测试：npm run smoke
// 用演示数据启动网站，从首页顺着站内链接把每一页打开一遍，有死链、报错或坏文字就失败。
// 测已经启动的网站：SMOKE_URL=http://localhost:8787 npm run smoke
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const LIMIT = 1000;
const port = 8799;
const base = new URL(process.env.SMOKE_URL ?? `http://localhost:${port}`).origin;
let server;
const stop = () => { try { if (server) process.kill(-server.pid, 'SIGTERM'); } catch {} };
process.on('exit', stop);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));

if (!process.env.SMOKE_URL) {
  // 单独一个进程组，结束时连同 workerd 一起关掉
  server = spawn('npx', ['wrangler', 'dev', '--local', '--persist-to', '.wrangler/demo', '--port', String(port), '--inspector-port', '0', '--var', 'DEMO_MODE:1'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)), detached: true, stdio: ['ignore', 'ignore', 'inherit'],
  });
}
const get = (path) => fetch(base + path, { redirect: 'manual', signal: AbortSignal.timeout(20_000) });
let ready = false;
for (let i = 0; i < 60 && !ready; i++) ready = await get('/robots.txt').then((r) => r.ok, () => false) || (await delay(1000), false);
if (!ready) throw new Error(`网站没有启动：${base}`);

const problems = [];
const seen = new Set(['/', '/nest', '/compare', '/sitemap.xml', '/watch.rss', '/api/alternatives', '/map?region=japan&line=plain', '/manifest.webmanifest', '/rank?tab=pertraffic', '/learn', '/sources', '/flock', '/build', '/build?ram=64&cpu=x&traffic=max&region=mars', '/build?ram=2&region=us&line=premium', '/flock?r=japan&r=us&line=x', '/flock?r=x', '/remaining?price=30&currency=USD&cycle=yearly&due=2099-12-31&ask=100', '/remaining?price=x', '/catch?use=flow&cap=1000&net=cm', '/catch?use=store&cap=50&net=x&region=x', '/tools?ram=1&price=30&currency=USD&cycle=yearly', '/api/worth?o=' + encodeURIComponent('ram=2&price=40&currency=USD&cycle=yearly'), '/find?q=' + encodeURIComponent('日本 2G 每月100元')]);
const queue = [...seen];
async function visit(path) {
  const res = await get(path);
  if (res.status >= 400) return problems.push(`${res.status} ${path}`);
  const next = res.headers.get('location');
  const type = res.headers.get('content-type') ?? '';
  const html = next || !type.includes('html') ? '' : await res.text();
  const text = html.replace(/<script[\s\S]*?<\/script>/g, '');
  const bad = /.{0,40}(?:\bundefined\b|\bNaN\b|\[object |\bInfinity\b).{0,20}/.exec(text);
  if (bad) problems.push(`坏文字 ${path}：${bad[0]}`);
  const links = [...html.matchAll(/\b(?:href|src)="(\/[^"]*)"/g)].map((m) => m[1].replaceAll('&amp;', '&'));
  for (const link of next ? [next] : links) {
    const url = new URL(link, base);
    // 购买跳转会离站；视图、排序和单位只改样式，不必每种都开
    if (url.origin !== base || /^\/(go|admin)(\/|$)/.test(url.pathname) || ['view', 'sort', 'monthly'].some((k) => url.searchParams.has(k))) continue;
    const target = url.pathname + url.search;
    if (seen.has(target) || seen.size >= LIMIT) continue;
    seen.add(target);
    queue.push(target);
  }
}
while (queue.length) await Promise.all(queue.splice(0, 8).map((p) => visit(p).catch((e) => problems.push(`${p}：${e.message}`))));
// 给 AI 助手用的接口只收 POST，单独问一次
const rpc = await fetch(base + '/mcp', {
  method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search_vps', arguments: { query: '日本' } } }), signal: AbortSignal.timeout(20_000),
}).then(async (r) => `${r.status} ${await r.text()}`, (e) => e.message);
if (!rpc.startsWith('200') || !rpc.includes('/deals/')) problems.push(`/mcp 没有返回套餐：${rpc.slice(0, 200)}`);
const missing = await get('/no-such-page');
if (missing.status !== 404) problems.push(`不存在的页面应返回 404，实际是 ${missing.status}`);

console.log(`检查了 ${seen.size} 个地址，${problems.length} 个问题`);
for (const p of problems) console.error(p);
process.exit(problems.length ? 1 : 0);
