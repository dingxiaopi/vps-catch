// 将本站一个 RSS 订阅转发到站长指定的 Telegram 会话。首次运行仅建立基线。
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { parseEnv } from 'node:util';
import { decodeEntities } from '../src/lib/feed.ts';

const file = new URL('../.dev.vars', import.meta.url);
const vars = { ...(existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {}), ...process.env };
const url = new URL(vars.WATCH_URL || 'http://localhost:8787/watch.rss');
const preview = process.argv.includes('--dry-run');
if (!preview && (!vars.WATCH_URL || !vars.TELEGRAM_BOT_TOKEN || !vars.TELEGRAM_CHAT_ID))
  throw Error('请配置 WATCH_URL、TELEGRAM_BOT_TOKEN 和 TELEGRAM_CHAT_ID');
const dir = new URL('../.collector/', import.meta.url);
const state = new URL('telegram.json', dir);
const temp = new URL('telegram.tmp', dir);
const target = JSON.stringify([url.href, vars.TELEGRAM_CHAT_ID]);
async function poll() {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Error('RSS 读取失败 ' + response.status);
  const xml = await response.text();
  if (!xml.includes('<rss ') || !xml.includes('</rss>')) throw Error('未收到完整订阅');
  const entries = [...xml.matchAll(/<item><title>(.*?)<\/title><link>(.*?)<\/link><guid[^>]*>(.*?)<\/guid>/gs)].map(
    ([, title, link, id]) => ({ id, text: decodeEntities(title) + '\n' + decodeEntities(link) }),
  );
  if (preview) {
    console.log(
      '当前订阅共',
      entries.length,
      '条，预览前三条',
      entries.slice(0, 3).map((x) => x.text),
    );
    return;
  }
  mkdirSync(dir, { recursive: true });
  const prior = existsSync(state) ? JSON.parse(readFileSync(state, 'utf8')) : null;
  const ids = new Set(prior?.target === target ? prior.ids : []);
  function persist() {
    writeFileSync(temp, JSON.stringify({ target, ids: [...ids].slice(-5000) }), { mode: 0o600 });
    renameSync(temp, state);
  }
  if (prior?.target !== target) {
    entries.forEach((e) => ids.add(e.id));
    persist();
    console.log('已记录初始报价，不发送历史条目。');
    return;
  }
  const fresh = entries.filter((e) => !ids.has(e.id));
  while (fresh.length) {
    const group = fresh.splice(0, 5);
    const r = await fetch('https://api.telegram.org/bot' + vars.TELEGRAM_BOT_TOKEN + '/sendMessage', {
      method: 'POST',
      redirect: 'error',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        chat_id: vars.TELEGRAM_CHAT_ID,
        text: group.map((e) => e.text.slice(0, 750)).join('\n\n'),
        disable_web_page_preview: true,
      }),
    });
    if (!r.ok || !(await r.json()).ok) throw Error('Telegram 投递失败 ' + r.status);
    group.forEach((e) => ids.add(e.id));
    persist();
    if (fresh.length) await delay(1500);
  }
}
if (preview) await poll();
else
  for (;;) {
    try {
      await poll();
    } catch {
      console.error('订阅检查或投递失败，稍后重试。');
    }
    await delay(10 * 60_000);
  }
