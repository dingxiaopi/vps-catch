import { httpUrl } from './format.ts';

export type FeedItem = { guid: string; url: string; title: string; excerpt: string; publishedAt: number | null };

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', ndash: '–', mdash: '—' };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, code: string) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? all;
    const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
  });
}

function tag(item: string, name: string): string {
  const open = item.indexOf(`<${name}`);
  if (open < 0) return '';
  const start = item.indexOf('>', open) + 1;
  const end = item.indexOf(`</${name}>`, start);
  if (start === 0 || end < 0) return '';
  const raw = item.slice(start, end).trim();
  return raw.startsWith('<![CDATA[') ? raw.slice(9, raw.lastIndexOf(']]>')) : decodeEntities(raw);
}
const plain = (html: string) => decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** 只取 RSS 里需要的几个字段。用 indexOf 切分而不是完整 XML 解析，为的是省 CPU（免费版每次只有 10 ms）。 */
export function parseFeed(xml: string, limit = 100): FeedItem[] {
  const items: FeedItem[] = [];
  let at = 0;
  while (items.length < limit) {
    const open = xml.indexOf('<item', at);
    if (open < 0) break;
    const close = xml.indexOf('</item>', open);
    if (close < 0) break;
    const item = xml.slice(open, close);
    at = close + 7;
    const url = httpUrl(tag(item, 'link'));
    const title = plain(tag(item, 'title'));
    if (!url || !title) continue;
    const ms = Date.parse(tag(item, 'pubDate'));
    items.push({
      guid: tag(item, 'guid') || url, url, title,
      excerpt: plain(tag(item, 'description')).slice(0, 1200),
      publishedAt: Number.isNaN(ms) ? null : Math.floor(ms / 1000),
    });
  }
  return items;
}
