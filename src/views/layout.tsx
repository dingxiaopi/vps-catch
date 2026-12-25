import type { Child } from 'hono/jsx';
import { beijingTime } from '../lib/format';
import { Icon } from './parts';

type Props = { site: string; demo?: boolean; title?: string; description?: string; path?: string; canonical?: string; noindex?: boolean; admin?: boolean; data?: object; view?: string; unit?: string; offline?: number; affiliate?: boolean; analytics?: string; /** 价格分布图和抓娃娃机用的脚本和样式 */ play?: boolean; children?: Child };
/** 按“想做什么”分组，一组一个入口，组里的页面在页头下面切换。名字用大白话，不用只有我们自己懂的叫法 */
export const SECTIONS: { name: string; pages: [url: string, name: string][] }[] = [
  { name: '找 VPS', pages: [['/', '全部套餐']] },
  { name: '帮我选', pages: [['/catch', '按用途选'], ['/build', '按配置选'], ['/flock', '多地各买一台']] },
  { name: '看行情', pages: [['/rank', '低价榜'], ['/changes', '降价补货'], ['/map', '价格分布'], ['/providers', '按商家看']] },
  { name: '值不值', pages: [['/tools', '商家报价'], ['/remaining', '二手转让']] },
  { name: '新手入门', pages: [['/guide', '怎么选'], ['/learn', '参数和名词'], ['/sources', '数据从哪来']] },
];
const inside = (path: string | undefined, url: string) => path === url || (url === '/' ? /^\/(?:vps|deals)\//.test(path ?? '') : !!path?.startsWith(url + '/'));
const ADMIN_NAV = [['/admin', '概览'], ['/admin/inbox', '待审核'], ['/admin/deals', '优惠'], ['/admin/providers', '商家'], ['/admin/health', '数据健康']] as const;

export function Layout(p: Props) {
  const signedOut = p.path === '/admin/login';
  const here = p.admin ? undefined : SECTIONS.find((s) => s.pages.some(([url]) => inside(p.path, url)));
  const nav = signedOut ? [] : p.admin ? ADMIN_NAV : SECTIONS.map((s) => [s.pages[0]![0], s.name] as const);
  const title = p.title ? `${p.title} | ${p.site}` : `${p.site} · 海外 VPS 比价和优惠`;
  const home = p.path === '/' || !!p.path?.startsWith('/vps/');
  const active = (h: string) => (here ? here.pages[0]![0] === h : p.path === h || (h !== '/' && h !== '/admin' && !!p.path?.startsWith(h)));
  return (
    <html lang="zh-CN" data-view={p.view || undefined} data-unit={p.unit || undefined}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title}</title>
        {p.description && <meta name="description" content={p.description} />}
        {p.canonical && <>
          <link rel="canonical" href={p.canonical} />
          <meta property="og:type" content="website" />
          <meta property="og:site_name" content={p.site} />
          <meta property="og:title" content={title} />
          {p.description && <meta property="og:description" content={p.description} />}
          <meta property="og:url" content={p.canonical} />
          <meta property="og:image" content={new URL('/og.png', p.canonical).href} />
          <meta name="twitter:card" content="summary_large_image" />
        </>}
        {p.data != null && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(p.data).replace(/</g, '\\u003c') }} />}
        {(p.noindex || p.admin) && <meta name="robots" content="noindex" />}
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        {!p.admin && <><link rel="manifest" href="/manifest.webmanifest" /><link rel="apple-touch-icon" href="/icon-180.png" /></>}
        <link rel="stylesheet" href="/style.css" />
        {!p.admin && <><link rel="preload" href="/fonts/geist.woff2" as="font" type="font/woff2" crossorigin="anonymous" /><link rel="stylesheet" href="/market.css"/><script src="/market.js" defer></script></>}
        {p.play && <><link rel="stylesheet" href="/play.css" /><script src="/play.js" defer></script></>}
        <script src="/theme.js"></script>
        <script src="/app.js" defer></script>
        {p.analytics && p.analytics !== 'auto' && !p.admin && !p.demo && <script type="module" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon={JSON.stringify({ token: p.analytics })}></script>}
      </head>
      <body class={p.admin?undefined:"store"}>
        <a class="skip" href="#main">跳到主要内容</a>
        {p.demo && <div class="demo-bar"><strong>演示站</strong>报价和库存均为虚构，仅供体验<a href="https://github.com/dingxiaopi/vps-catch">GitHub ↗</a></div>}
        <header class="top"><div class="top-in">
          <a class="brand" href={p.admin ? '/admin' : '/'}><img src="/favicon.svg" alt="" width="28" height="28" />{p.site}{p.admin && <small>后台</small>}</a>
          <nav aria-label="主导航">{nav.map(([h, t]) => <a href={h} aria-current={active(h) ? 'page' : undefined}>{t}</a>)}</nav>
          <div class="top-end">
            {!p.admin && !home && <form class="top-search" action="/find"><Icon id="search" size={16} /><input type="search" name="q" aria-label="搜索套餐" placeholder="搜索套餐" maxlength={60} data-hotkey /><kbd>/</kbd></form>}
            {!p.admin && <a class="nest-link" href="/nest" aria-current={active('/nest') ? 'page' : undefined}><Icon id="nest" size={18} /><span>我的 VPS</span><b id="due-count" hidden></b><b id="news-count" hidden></b></a>}
            {!p.admin && <a id="compare-link" aria-current={active('/compare')?'page':undefined} href="/compare">对比单 <b>0</b></a>}
            {p.admin && <><a class="btn ghost" href="/">看前台</a>{!signedOut && <form method="post" action="/admin/logout"><button class="btn ghost">退出</button></form>}</>}
            <button class="btn ghost icon" id="theme" type="button" aria-label="切换深色模式"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5v17a8.5 8.5 0 0 0 0-17z" fill="currentColor" /></svg></button>
          </div>
        </div></header>
        {p.offline && <p class="notice warn offline" role="status">暂时连不上数据库，显示的是北京时间 {beijingTime(p.offline / 1000)} 的数据。</p>}
        {here && here.pages.length > 1 && <nav class="subnav" aria-label={here.name}><div>{here.pages.filter(([url]) => !p.demo || url !== '/sources').map(([url, name]) => <a href={url} aria-current={inside(p.path, url) ? 'page' : undefined}>{name}</a>)}</div></nav>}
        {p.children}
        {!p.admin && (
          <><FollowDialog /><div id="toast" role="status" hidden></div>
          <div id="tray" role="region" aria-label="对比单" hidden><span>已选 <b>0</b> 档，最多比 4 档</span><button type="button" class="btn small ghost" id="tray-clear">清空</button><a class="btn small" href="/compare">开始对比</a></div>
          <footer>
            <p>{p.demo ? '演示数据定时重置，收藏和关注只保存在当前浏览器。' : `${p.affiliate ? '部分链接含推广返佣，不增加你的购买成本。' : ''}价格、库存和续费规则以商家结账页为准。`}{!p.demo && <a href="/sources">数据从哪来</a>}</p>
          </footer></>
        )}
      </body>
    </html>
  );
}

/** 关注一档的弹窗，卡片和详情页共用 */
const FollowDialog = () => (
  <dialog id="follow-dialog" aria-labelledby="follow-heading">
    <form id="follow-form" class="page-form">
      <h2 id="follow-heading">等它降价或补货</h2>
      <p id="follow-name"></p>
      <label class="field"><span id="follow-unit"></span>
        <input name="limit" type="number" min="0.01" step="0.01" max="10000000" placeholder="不填就是什么价都行" />
      </label>
      <p class="muted">以后你来本站，会顺便查一遍。它有货了或降价了，页头的“我的 VPS”会提示。本站不发邮件和短信，想不来也收到，可在那里复制 RSS 链接到阅读器。</p>
      <div class="row"><button class="btn">保存关注</button><button type="button" class="btn ghost" id="cancel-follow">返回</button>
        <button type="button" class="btn ghost danger" id="unfollow">取消关注</button></div>
    </form>
  </dialog>
);
