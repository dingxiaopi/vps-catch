import { expect, it } from 'vitest';
import { Layout, SECTIONS } from '../src/views/layout';

const page = (path: string) => String(Layout({ site: 'VPS 捡漏', path, children: undefined }));
const top = (html: string) => html.match(/<header[\s\S]*?<\/header>/)![0];

it('页头只有五个入口，每个页面只归一组', () => {
  expect(SECTIONS).toHaveLength(5);
  const urls = SECTIONS.flatMap((s) => s.pages.map(([url]) => url));
  expect(new Set(urls).size).toBe(urls.length);
});

it.each(SECTIONS.flatMap((s) => s.pages.map(([url]) => [url, s.name] as const)))('%s 在页头点亮“%s”', (url, name) => {
  const lit = [...top(page(url)).matchAll(/aria-current="page"[^>]*>([^<]+)</g)].map((m) => m[1]);
  expect(lit).toEqual([name]);
});

it.each([['/deals/abc', '找 VPS'], ['/vps/japan', '找 VPS'], ['/providers/racknerd', '看行情']])('下级页面 %s 归到“%s”', (path, name) => {
  expect(top(page(path))).toMatch(new RegExp(`aria-current="page"[^>]*>${name}<`));
});

it('我的 VPS 不属于任何一组，不出现二级菜单', () => expect(page('/nest')).not.toContain('class="subnav"'));
