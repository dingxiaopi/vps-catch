import { describe, expect, it } from 'vitest';
import type { Deal, Plan } from '../src/db';
import { createSession, passwordMatches, sessionValid } from '../src/lib/auth';
import { classifyPage } from '../src/lib/check';
import { extractByRules, looksLikeOffer, normalizeAi } from '../src/lib/extract';
import { parseFeed } from '../src/lib/feed';
import { applyFilters, href, parseFilters, variants, undecided } from '../src/lib/filter';
import { searchFilters } from '../src/lib/search';
import { annualUsd, freshness, httpUrl, money, size } from '../src/lib/format';

describe('RSS 解析', () => {
  const xml = `<rss><channel><title>Offers</title>
    <item><title>A &amp; B | $7/yr</title><link>https://x.test/1</link><guid isPermaLink="false">1@/d</guid><pubDate>Mon, 14 Dec 2026 17:01:47 +0000</pubDate><description><![CDATA[<p>Hello&hellip; <b>KVM</b></p>]]></description></item>
    <item><title><![CDATA[坏链接]]></title><link>javascript:alert(1)</link></item>
    <item><title>被截断</title><link>https://x.test/2</link>`;
  it('解出字段，跳过非 http 链接和不完整条目', () => {
    expect(parseFeed(xml)).toEqual([{ guid: '1@/d', url: 'https://x.test/1', title: 'A & B | $7/yr', excerpt: 'Hello… KVM', publishedAt: Date.UTC(2026, 11, 14, 17, 1, 47) / 1000 }]);
  });
  it('内容不是 RSS 时返回空', () => expect(parseFeed('<html>提示信息</html>')).toEqual([]));
});

describe('规则提取（真实标题）', () => {
  it('单一价格时带上全部配置', () => {
    const e = extractByRules('ST-Hosting | Frankfurt KVM | 8 GB RAM, 50 GB NVMe | €49/yr recurring excl. VAT | 10× 1-year giveaway', '');
    expect(e).toMatchObject({ provider: 'ST-Hosting', regions: ['germany'], recurring: true });
    expect(e.plans).toEqual([{ price_cents: 4900, currency: 'EUR', cycle: 'yearly', cpu: null, ram_mb: 8192, disk_gb: 50, disk_type: 'NVMe', traffic_gb: null, port_mbps: null }]);
  });
  it('多个价格不串配置，并识别优惠码', () => {
    const e = extractByRules('MAM-JAHN | Frankfurt DE | EPYC KVM €32/yr ($37.76) | VPS 4GB €8.46/mo ($9.98) | code LET10 | own ASN', '');
    expect(e.plans.map((p) => [p.price_cents, p.currency, p.cycle])).toEqual([[3200, 'EUR', 'yearly'], [846, 'EUR', 'monthly']]);
    expect(e.promo_code).toBe('LET10');
  });
  it('标题里没写 RAM 的内存、方括号里的商家名也能认', () => {
    const e = extractByRules('[Prepaid-Host] Frankfurt EPYC KVM | 8GB €58.80/yr | 16GB €7.99/mo', '');
    expect(e.provider).toBe('Prepaid-Host');
    expect(e.plans.map((p) => p.ram_mb)).toEqual([8192, 16384]);
    expect(extractByRules('ph24: 4c/12GB/200GB NVMe EPYC VPS at €6.70/mo', '').plans[0]).toMatchObject({ cpu: 4, ram_mb: 12288, disk_gb: 200 });
  });
  it('存储空间、促销词和地点不误认', () => {
    expect(extractByRules('Storage VPS 32GB $5/mo', '').plans[0]!.ram_mb).toBeNull();
    expect(extractByRules('S3 | 100 GB from $7.20/year', '').plans[0]!.ram_mb).toBeNull();
    for (const t of ['[GIVEAWAY] VPS $5/mo', '[NL] VPS $5/mo', '[Black Friday Specials] VPS $5/mo', 'NYC Location | VPS $4/mo']) expect(extractByRules(t, '').provider).toBeNull();
  });
  it('货币在后、“28 USD a year”、$12/Year 都能认', () => {
    expect(extractByRules('VPS 9.99€/yr', '').plans[0]).toMatchObject({ price_cents: 999, currency: 'EUR' });
    expect(extractByRules('KVM from 28 USD a year', '').plans[0]).toMatchObject({ price_cents: 2800, currency: 'USD', cycle: 'yearly' });
    expect(extractByRules('$12/Year EPYC VPS in Frankfurt + $100 Christmas Giveaway', '').plans).toHaveLength(1);
  });
  it('没有周期的奖金、0 元不算价格；硬件和新闻不算优惠', () => {
    expect(extractByRules('VPS | $1000 Cash Prize | Free plan ($0/mo)', '').plans).toEqual([]);
    const t = 'HARDWARE SALE Supermicro AS-4124GQ-TNMI';
    expect(looksLikeOffer(t, extractByRules(t, ''))).toBe(false);
  });
});

describe('AI 结果校验', () => {
  const title = 'Acme KVM VPS | 2GB RAM | $10/yr';
  const rules = extractByRules(title, '');
  it('丢掉原文没有的价格、配置和线路', () => {
    const e = normalizeAi({ provider: 'Acme', regions: ['japan', 'mars'], routes: ['cn2gia'], plans: [
      { price: 10, currency: 'USD', cycle: 'yearly', ram_gb: 2, disk_gb: 40, disk_type: 'NVMe' }, { price: 99, currency: 'USD', cycle: 'yearly' }] }, title, '', rules);
    expect(e.plans).toHaveLength(1);
    expect(e.plans[0]).toMatchObject({ price_cents: 1000, ram_mb: 2048, disk_gb: null, disk_type: null });
    expect(e.routes).toEqual([]);
    expect(e.regions).not.toContain('mars');
  });
  it('返回坏 JSON 时报错，由调用方回退', () => expect(() => normalizeAi('not json', title, '', rules)).toThrow());
});

describe('库存核验', () => {
  it('只有看到证据才下结论', () => {
    expect(classifyPage(200, '<p>Price: <b>$39.99</b></p>', '$39.99')).toEqual({ stock: 'in_stock' });
    expect(classifyPage(200, '<p>$39.99</p><p>Out of Stock</p>', '$39.99')).toEqual({ stock: 'out_of_stock' });
    expect(classifyPage(200, '<p>Out of Stock</p>', '$39.99')).toEqual({ stock: 'out_of_stock' });
    expect(classifyPage(200, '<p>$39.99</p><p>10 available</p>', '$39.99')).toEqual({ stock: 'in_stock' });
    expect(classifyPage(200, '<p>$39.99</p><p>0 available</p>', '$39.99')).toEqual({ stock: 'out_of_stock' });
    const long = `<p>$39.99 Order</p>${'<p>other plan details</p>'.repeat(200)}`;
    expect(classifyPage(200, long, '$39.99')).toEqual({ stock: 'in_stock' });
    expect(classifyPage(200, `${long}<p>$99 Sold out</p>`, '$39.99')).toHaveProperty('error');
    expect(classifyPage(200, '<p>$45</p>', '$39.99')).toHaveProperty('error');
    expect(classifyPage(200, '<p>$39.99</p>', null)).toHaveProperty('error');
    expect(classifyPage(200, '<title>Just a moment...</title>', '$39.99')).toHaveProperty('error');
    expect(classifyPage(403, '', '$39.99')).toHaveProperty('error');
    expect(classifyPage(200, '<script>var m="Out of Stock"</script>$39.99', '$39.99')).toEqual({ stock: 'in_stock' });
  });
});

describe('价格与筛选', () => {
  const rates = { USD: 1, EUR: 0.8, CNY: 7 };
  const plan = (o: Partial<Plan>): Plan => ({ id: 1, deal_id: 1, sort: 0, name: null, cpu: 1, ram_mb: 1024, disk_gb: 10, disk_type: 'SSD', traffic_gb: 1000, port_mbps: 1000, price_cents: 1200, currency: 'USD', cycle: 'yearly', stock: 'unknown', checked_at: null, check_url: null, check_text: null, tried_at: null, check_error: null, url: null, ext_id: null, ...o });
  const deal = (o: Partial<Deal>): Deal => ({ id: 1, slug: 'a', provider_id: 1, title: 'A', regions: ['germany'], location: null, routes: [], renewal: 'unknown', promo_code: null, test_ip: null, note: null, url: null, aff_url: null, source_url: null, status: 'published', is_pick: 0, ends_on: null, created_at: 0, updated_at: 0, provider_name: 'P', provider_slug: 'p', aff_template: null, ext_id: null, plans: [plan({})], ...o });
  it('不同周期和货币折成每年美元', () => {
    expect(annualUsd(300, 'USD', 'monthly', rates)).toBe(36);
    expect(annualUsd(800, 'EUR', 'yearly', rates)).toBeCloseTo(10);
    expect(annualUsd(3000, 'USD', 'triennial', rates)).toBeCloseTo(10);
  });
  it('预算、周期要落在同一档上，并取最便宜的一档', () => {
    const d = deal({ plans: [plan({ id: 1, price_cents: 1200 }), plan({ id: 2, price_cents: 500, cycle: 'monthly' })] });
    const run = (q: Record<string, string>) => applyFilters([d], parseFilters(q), rates).map((m) => m.plan.id);
    expect(run({})).toEqual([1]);
    expect(run({ cycle: 'monthly' })).toEqual([2]);
    expect(run({ cycle: 'monthly', budget: 'b15' })).toEqual([]);
  });
  it('搜索提取地区、内存和预算，不把美元当成人民币或把带宽当内存', () => {
    expect(searchFilters(parseFilters({q:'日本 2G 每月30元'}))).toMatchObject({region:'japan',ram:2,cap:360,q:''});
    expect(searchFilters(parseFilters({q:'香港 至少 1.5GB 内存，每年120元'}))).toMatchObject({region:'hongkong',ram:1.5,cap:120,q:''});
    expect(searchFilters(parseFilters({q:'年付30美元 1Gbps'}))).toMatchObject({cap:0,ram:0});
    expect(href(parseFilters({region:'japan'}),{},false)).toBe('/?region=japan');
  });
  it.each([
    ['100元以内', { cap: 100 }], ['50元/年', { cap: 50 }], ['30元/月 日本', { cap: 360, region: 'japan' }], ['一百块', { cap: 100 }], ['百元年付', { cap: 100, cycle: 'yearly' }],
    ['$20/年', { cap: 140 }], ['每月5刀', { cap: 420 }], ['€8/月', { cap: 840 }], ['月付 2核4G 30元以内', { cap: 360, cycle: 'monthly', cpu: 2, ram: 4 }],
    ['1T流量', { tb: 1 }], ['每月2T流量', { tb: 2, cap: 0 }], ['无限流量', { tb: 1000 }], ['1T硬盘', { disk: 1000, ram: 0 }], ['1g 1核 20g ssd', { ram: 1, cpu: 1, disk: 20 }],
    ['内存2G 硬盘50G', { ram: 2, disk: 50 }], ['512MB 日本', { ram: 0.5, region: 'japan' }], ['2h4g', { cpu: 2, ram: 4 }], ['香港 1G带宽', { port: 1000, ram: 0, region: 'hongkong' }],
    ['cn2 gia 美国', { route: 'cn2gia', region: 'us' }], ['家宽 臺灣', { route: 'isp', region: 'taiwan' }], ['hk 1c1g', { region: 'hongkong', cpu: 1, ram: 1 }], ['求推荐便宜的日本vps', { region: 'japan' }],
  ])('搜索听得懂“%s”', (q, want) => {
    expect(searchFilters(parseFilters({ q }), rates)).toMatchObject({ q: '', ...want });
  });
  it('拿不准的文字保留为关键词，不当成条件', () => {
    const same = ['搬瓦工', 'HKCloudX', '9950X', '洛杉矶', '三网优化', '1T', '原生IP'];
    for (const q of same) expect(searchFilters(parseFilters({ q }), rates)).toEqual({ ...parseFilters({ q }), page: 1 });
    expect(searchFilters(parseFilters({ q: '日本 香港' }), rates).q).toBe('日本或香港');
    expect(searchFilters(parseFilters({ q: '$20/年' })).cap).toBe(0);
    for (const CNY of [6.7081, 6.7084, 7.1234]) {
      const fx = { ...rates, CNY };
      expect(applyFilters([deal({ plans: [plan({ price_cents: 2000 })] })], searchFilters(parseFilters({ q: '$20/年' }), fx), fx)).toHaveLength(1);
    }
    expect(applyFilters([deal({ title: '德国 VPS（仅 IPv6）' })], parseFilters({ q: '（仅 ipv6）' }), rates)).toHaveLength(1);
  });
  it('按地区筛时，另外列出下单才选机房的，其他条件照样要符合', () => {
    const list = [deal({ regions: ['japan'] }), deal({ regions: [], location: '多机房，下单时选择', plans: [plan({ ram_mb: 2048 })] }), deal({ regions: [], location: '多机房，下单时选择', plans: [plan({ ram_mb: 512 })] }), deal({ regions: [], location: null })];
    expect(undecided(list, searchFilters(parseFilters({ q: '日本 2G' }), rates), rates)).toMatchObject({ area: '日本', matches: [{ deal: list[1] }] });
    expect(undecided(list, searchFilters(parseFilters({ q: '日本或香港' }), rates), rates)!.matches).toHaveLength(2);
    expect(undecided(list, parseFilters({ ram: '1' }), rates)).toBeNull();
  });
  it('口语写法：区间取上限，省略单位，内存核心倒着写', () => {
    const find = (q: string) => { const { q: rest, cap, region, ram, cpu, port, route, tb } = searchFilters(parseFilters({ q }), rates); return { rest, cap, region, ram, cpu, port, route, tb }; };
    expect(find('30-50元 香港')).toMatchObject({ rest: '', cap: 50, region: 'hongkong' });
    expect(find('100到200元 日本')).toMatchObject({ rest: '', cap: 200, region: 'japan' });
    expect(find('100-200一年')).toMatchObject({ rest: '', cap: 200 });
    expect(find('20一个月')).toMatchObject({ rest: '', cap: 240 });
    expect(find('50r/月')).toMatchObject({ rest: '', cap: 600 });
    expect(find('200内')).toMatchObject({ rest: '', cap: 200 });
    expect(find('低于200')).toMatchObject({ rest: '', cap: 200 });
    expect(find('2g2c')).toMatchObject({ rest: '', ram: 2, cpu: 2 });
    expect(find('2T流量/月 日本')).toMatchObject({ rest: '', tb: 2, region: 'japan' });
    expect(find('日本 100M')).toMatchObject({ rest: '', port: 100, region: 'japan' });
    expect(find('iij')).toMatchObject({ rest: '', route: 'softbank' });
    expect(find('日本 or 香港 2g')).toMatchObject({ rest: '日本或香港', ram: 2 });
    // 这些不能误伤
    expect(find('ryzen 9950x')).toMatchObject({ rest: 'ryzen 9950x', cap: 0 });
    expect(find('4G内存')).toMatchObject({ rest: '', ram: 4, cap: 0 });
    expect(find('512M')).toMatchObject({ rest: '', ram: 0.5, port: 0 });
  });
  it('多地区任选，核心、硬盘与内存同时达标',()=>{
    const f=searchFilters(parseFilters({q:'日本或者香港 2核 2G 内存 20G硬盘 每月30元'}));
    expect(f).toMatchObject({q:'日本或者香港',region:'',ram:2,cpu:2,disk:20,cap:360});
    const d=deal({regions:['japan'],plans:[plan({ram_mb:2048,cpu:2,disk_gb:20})]});
    expect(applyFilters([d,{...d,regions:['germany']},deal({regions:['hongkong']})],f,rates)).toHaveLength(1);
    expect(href(f)).toContain('cpu=2&disk=20&ram=2&cap=360');
  });
  it('按年均人民币和同档内存、流量筛选，不限流量也可以匹配',()=>{
    const d = deal({plans:[plan({id:1, ram_mb:512}),plan({id:2,traffic_gb:500}),plan({id:3,currency:'CNY',cycle:'monthly',traffic_gb:-1,price_cents:1000})]});
    const filter = {cap:'120',ram:'1',tb:'1'};
    expect(applyFilters([d],parseFilters(filter),rates).map(m=>m.plan.id)).toEqual([3]);
    expect(applyFilters([d],parseFilters({...filter,cap:'119.99'}),rates)).toHaveLength(0);
  });
  it('翻页：换条件回到第一页，乱填页码不出错', () => {
    expect(href(parseFilters({ page: '3' }), { region: 'japan' })).toBe('/vps/japan');
    expect(href(parseFilters({ view: 'list' }), { page: 2 })).toBe('/?view=list&page=2');
    expect([parseFilters({ page: '-5' }).page, parseFilters({ page: 'x' }).page, parseFilters({ page: '1e99' }).page]).toEqual([1, 1, 999]);
  });
  it('同配置的月付和年付合成一档，划算的在前', () => {
    const g = variants([plan({ id: 1, price_cents: 1999, cycle: 'monthly' }), plan({ id: 2, price_cents: 19999 }), plan({ id: 3, cpu: 2, price_cents: 100 })], rates);
    expect(g.map((x) => x.map((p) => p.id))).toEqual([[3], [2, 1]]);
  });
  it('有能买的就不拿缺货的当代表，整款缺货的排最后', () => {
    const mixed = deal({ id: 1, plans: [plan({ id: 1, price_cents: 100, stock: 'out_of_stock' }), plan({ id: 2, price_cents: 900, stock: 'in_stock' })] });
    const gone = deal({ id: 2, plans: [plan({ id: 3, price_cents: 50, stock: 'out_of_stock' })] });
    expect(applyFilters([gone, mixed], parseFilters({}), rates).map((m) => m.plan.id)).toEqual([2, 3]);
    const unsure = deal({ id: 3, plans: [plan({ id: 4, price_cents: 10 })] });
    const ids = (q: Record<string, string>) => applyFilters([gone, unsure, mixed], parseFilters(q), rates).map((m) => m.plan.id);
    expect(ids({})).toEqual([2, 4, 3]);
    expect(ids({ sort: 'new' })).toEqual([4, 2, 3]);
  });
  it('可按中文地区名搜索，无效参数被忽略', () => {
    expect(applyFilters([deal({})], parseFilters({ q: '德国' }), rates)).toHaveLength(1);
    expect(applyFilters([deal({})], parseFilters({ region: 'japan' }), rates)).toHaveLength(0);
    expect(parseFilters({ region: 'toString', budget: '__proto__', sort: 'x' })).toMatchObject({ region: '', budget: '', sort: 'price', view: '', page: 1 });
    expect(href(parseFilters({ region: 'japan', stock: '1' }), { stock: false })).toBe('/vps/japan');
  });
  it('核验时间与显示格式', () => {
    expect(freshness(null)).toBe('never');
    expect(freshness(0, 7 * 86400)).toBe('fresh');
    expect(freshness(0, 7 * 86400 + 1)).toBe('stale');
    expect([money(3999, 'USD'), money(1200, 'EUR'), size(1000), size(2048), size(500)]).toEqual(['$39.99', '€12', '1 TB', '2 TB', '500 GB']);
    expect([httpUrl('javascript:alert(1)'), httpUrl('https://a.test')]).toEqual([null, 'https://a.test/']);
  });
});

describe('登录', () => {
  it('会话可验证，会过期，改密码后失效', async () => {
    const s = await createSession('pw', 1000);
    expect(await sessionValid(s, 'pw', 1001)).toBe(true);
    expect(await sessionValid(s, 'new', 1001)).toBe(false);
    expect(await sessionValid(s, 'pw', 1000 + 8 * 86400)).toBe(false);
    expect(await sessionValid(s.replace(/^\d+/, '9999999999'), 'pw', 1001)).toBe(false);
    expect([await passwordMatches('pw', 'pw'), await passwordMatches('pW', 'pw')]).toEqual([true, false]);
  });
});
