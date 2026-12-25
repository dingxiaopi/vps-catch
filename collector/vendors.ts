import type { Currency, Route } from '../src/lib/dict.ts';
import type { Raw } from './convert.ts';

/**
 * 逐家核对过的商家设置。
 * currency：官网只写“$”“¥”时到底是哪种货币。没登记的一律跳过，不猜。
 * pages：官网的分类页（网址最后一段，或 gid）对应的中文名，同一分类的套餐归成一款。
 * setup：分类页写明的一次性设置费，和套餐同币种，单位是分。
 * link：官网不给每一档单独的下单链接时，用这个选购页。 fix：来源写法特殊时先整理一遍，返回 null 表示不收这一档。
 * orderable：官网不公布库存，但每一档旁边都有下单按钮，有下单链接就算可下单。
 * title：整家只有一款时的标题。 skip：不是套餐的条目。
 */
export type Vendor = { currency?: Currency; pages?: Record<string, string>; title?: string; skip?: RegExp; setup?: Record<string, number>; link?: string; fix?: (r: Raw) => Raw | null; orderable?: boolean };
export const VENDORS: Record<string, Vendor> = {
  racknerd: { currency: 'USD', title: '多机房可选 KVM VPS' },
  dedirock: { currency: 'USD', title: '年付特价 VPS' },
  buyvm: { pages: { 37: '拉斯维加斯 Ryzen', 38: '纽约 Ryzen', 48: '迈阿密 Ryzen', 39: 'Ryzen' } },
  spartan: { currency: 'USD', pages: { 'dallas-premium-vps': '达拉斯 Premium', 'ddos-protected-ssd-premium-kvm-vps-seattle': '西雅图 大陆优化 高防', 'cmin2-premium-kvm-vps-seattle': '西雅图 AS9929 / CMIN2' } },
  bage: {
    currency: 'USD',
    pages: {
      'los-angeles-servers': '洛杉矶', 'los-angeles2-servers': '洛杉矶 2 区', 'salt-lake-city-servers': '盐湖城', 'hong-kong-lite-servers': 'Lite', 'hong-kong-servers': 'Standard',
      'singapore-standard-servers': 'Standard', 'singapore-servers': '', 'japan-standard-servers': 'Standard', 'japan-servers': '', 'germany-servers': '', 'united-kingdom-servers': '', 'tw-hinet-vds': 'HiNet VDS',
    },
  },
  breadcloud: { currency: 'USD' },
  quicksrv: { currency: 'EUR', skip: /^KVM VPS / },
  orangevps: { currency: 'USD', pages: { 'vps-ap-basic-cpu': '亚太 Basic', 'vps-us-basic-cpu': 'Basic', vds: 'VDS', 'vps-budget': 'Budget' } },
  tcs: { currency: 'USD', pages: { 'taipei-premium': '台北 Premium', 'taiwan-vps-dynamic': '动态 IP', 'taiwan-vps-fixed': '固定 IP' } },
  highendnetwork: { currency: 'USD' },
  boil: {
    currency: 'USD',
    pages: {
      'hong-kong-shared-bandwidth': '共享带宽', 'hongkong-dedicated-bandwidth': '独享带宽', 'taiwan-home-broadband': '家宽线路', 'japan-shared-bandwidth': '共享带宽',
      'canada-shared-bandwidth': 'Telus 共享带宽', 'usa-shared-bandwidth': '共享带宽',
    },
  },
  hkcloudx: {},
  lamhosting: {
    currency: 'CNY',
    pages: { 'hongkong-chinaroute': '大陆线路', 'taiwan-literoute': 'Lite 线路', 'germany-chinaroute': '大陆线路', 'united-states-chinaroute': '大陆线路', 'japan-chinaroute': '大陆线路', 'hinet-vds': 'HiNet VDS' },
  },
  ciallonetworks: { currency: 'CNY', pages: { frankfurt: '法兰克福', phoenix: '凤凰城', hongkong: '标准版', 'hong-kong-performance': '性能版' } },
  zorocloud: { currency: 'CNY' },
  cstonecloud: { currency: 'CNY' },
  // 设置费只在首次购买时收，续费不收（2026-12-21 核对四个分类页）
  nosla: { setup: { 54: 1000, 55: 2000, 56: 2000, 32: 3000 }, pages: { 54: '洛杉矶 标准优化', 55: '法兰克福 精品优化', 56: '圣何塞 精品优化', 32: '东京 精品优化' } },
  akko: { currency: 'CNY', skip: /\bold$/, pages: { 27: '伦敦 CN2', 7: '法兰克福 CN2', 17: '圣何塞 CN2' } },
  // 以下 2026-12-25 核对：币种在各自的商品页或下单页写明
  // 名称是“HKT.NAT.2500M.VPS.7”这种写法，NAT 和独立 IP 的分开
  tamago: { currency: 'USD', fix: (r) => { const net = /^[A-Z]+/.exec(r.name)?.[0], jp = net === 'SOFTBANK'; return net ? { ...r, region: jp ? '日本' : '香港', title: `${jp ? '日本 软银' : `香港 ${net}`}${/\.NAT\./.test(r.name) ? ' NAT' : ''} VPS` } : null; } },
  hosthatch: { link: 'https://hosthatch.com/products', fix: (r) => { const [size, kind] = r.name.split(' · '); return { ...r, name: size!, title: kind === 'Storage VM' ? '大硬盘存储 VPS' : 'NVMe 计算 VPS' }; } },
  // 三个网络等级各是一款，配置型号当档位名
  evoxt: { orderable: true, fix: (r) => { const [size, net] = r.name.split(' · '); return net ? { ...r, name: size!, title: `${net.replace(' Network', '')} 网络 VPS` } : null; } },
  // 四十个国家页卖的是同样几档，只有香港和台湾另外定价。其余的合成一款，国内少用的地区不列
  lightnode: { orderable: true, fix: (r) => {
    const name = r.name.replace(/\s*\([^)]*\)$/, '');
    if (r.region === 'Hong Kong' || r.region === 'Taiwan') return { ...r, name, region: r.region === 'Taiwan' ? '台湾' : '香港' };
    return /^(?:Japan|Korea|Singapore|USA|Germany|UK)$/.test(r.region ?? '') ? { ...r, name, region: '日本 / 韩国 / 新加坡 / 美国 / 德国 / 英国', title: '云服务器' } : null;
  } },
  // 名称里带着整段说明，硬盘和流量写在同一句
  hostdzire: { fix: (r) => {
    const m = /(\w[\w ]*?VPS #\d+)/.exec(r.name.replace(/^Plan\/CPU\/RAM\s*/, '')), text = `${r.name} ${r.hardware ?? ''}`, flow = /With (\d+(?:\.\d+)?\s*TB) Bandwidth/i.exec(text)?.[1], port = /(\d+)\s*Gbit Port/i.exec(text)?.[1];
    return m && flow ? { ...r, name: m[1]!, bandwidth: `${flow} / ${port ?? ''} Gbps` } : null;
  } },
  // “上海某地”“沪联网”是专线中转，不是普通 VPS
  leikwanhost: { fix: (r) => (/上海|滬|沪/.test(r.name) ? null : r) },
  vps: { orderable: true },
  // 名称是“规格 · 机房”，同一机房的几个规格归成一款。整机定制的不收，接口里有、官网商品页上看不到的特价款也不收
  iaclouds: { skip: /定制主机|GGBOOM/, fix: (r) => {
    const [size, pool] = r.name.split(' · '), city = r.region ?? '';
    return { ...r, name: size!, title: `${(pool ?? city).replace('CN2GIA', 'CN2 GIA')} VPS`, region: ({ 法兰克福: '德国', 巴黎: '法国', 伦敦: '英国' } as Record<string, string>)[city] ?? r.region };
  } },
  '100tb': { skip: /DIY/i }, fxtransit: {},
};
/**
 * 抓取结果里没有线路时，按优惠编号补上。只写商家明确写出的，只说“优化”“直连”的不算（2026-12-21 核对）。
 * 不要并进 VENDORS：给没登记的商家加条目会改变优惠编号，导入后出现重复套餐。
 */
export const KNOWN_ROUTES: [RegExp, Route[]][] = [
  [/^akko\|.*\|(?:27|7|17)$/, ['cn2gia']],
  [/^lamhosting\|.*germany-chinaroute$/, ['as9929']],
  // 还写了 AS4809，但没说是不是 GIA，不标 CN2 GIA
  [/^lamhosting\|.*united-states-chinaroute$/, ['cmin2', 'as9929']],
  [/^ciallonetworks\|.*frankfurt$/, ['as9929']],
  // 写明家宽、住宅 ISP 或 Home broadband
  [/^boil\||^lamhosting\|.*hinet-vds$|^highendnetwork\|台湾\|(?:hinet|so-net|seednet)$|^(?:666clouds|nmcloud)\|.*家宽/, ['isp']],
  // 写明 BGP 国际网络，或列出多家国际上游
  [/^bage\|.*-servers$|^lisahost\|(?:新加坡|台湾)\|原生 IP|^hhost\|香港\|HK Global BGP|^halocloud\|香港\|HK Standard IPv6/, ['bgp']],
];
/**
 * 官网写明续费同价的套餐（按套餐编号）。只写看得到原文的，条款里笼统的“可以调价”“按当时价格”都不算。
 * cents 是核对时的价格，抓到的价格变了就不再套用，要重新核对。
 */
export const SAME_RENEWAL: Record<string, { cents: number; source: string; date: string }> = {
  // “年付特价499元，续费同价，限量33份”
  'catalog-666clouds:sku:231:67': { cents: 49900, source: 'https://www.666clouds.com/shop/231', date: '2026-12-22' },
};
/** 分类页的编号：gid、group_id，或网址最后一段 */
export const pageKey = (url: string) => {
  const u = decodeURIComponent(url);
  return /[?&](?:gid|group_id)=(\d+)/.exec(u)?.[1] ?? u.replace(/[/?#]+$/, '').split('/').at(-1)!;
};
