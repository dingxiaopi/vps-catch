// 前台运行，Ctrl+C 即停。不写入系统启动项。
import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const interval = 6 * 3600_000;
const root = fileURLToPath(new URL('..', import.meta.url));
let wait = process.argv.includes('--later');
while (true) {
  if (wait) {
    console.log('下次更新', new Date(Date.now() + interval).toLocaleString('zh-CN'));
    await delay(interval);
  }
  wait = true;
  try {
    const url = new URL('/robots.txt', process.env.IMPORT_URL || 'http://localhost:8787');
    const ready = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!ready.ok || !(await ready.text()).includes('Disallow: /go/')) throw Error('请先启动本站');
    const result = spawnSync(process.execPath, ['collector/crawl.mjs'], { cwd: root, stdio: 'inherit', timeout: 25 * 60000 });
    if (result.status !== 0) console.error('本次采集未完整完成，下个周期重试。');
  } catch (e) {
    console.error('本次跳过', e.message);
  }
}
