import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { convert, type Batch, type Raw } from '../collector/convert';
import { parseSpecials, SPECIALS } from '../collector/racknerd';
import type { Plan } from '../src/db';
import worker from '../src/index';
import { importBatch, parseBatch } from '../src/import';

const PROMISE = '<p>Yes. These RackNerd VPS specials are lifetime recurring. You can renew at the same rate for as long as you decide to keep the service.</p>';
const card = (pid: number, price: string, foot = 'Order now') => `<article class="sn-plan is-featured"><header><h3>1 GB KVM VPS</h3>
  <p class="sn-price"><span>$</span>${price}<small>/year</small></p></header><ul><li><svg></svg>1 vCPU Core</li><li>20 GB SSD Storage</li><li>1 GB RAM</li><li>3 TB Monthly Transfer</li><li>1Gbps Network Port</li></ul>
  <a href="https://my.racknerd.com/cart.php?a=add&amp;pid=${pid}">${foot}</a></article>`;
const at = '2026-12-22T01:00:00.000Z';

describe('RackNerd 特价页', () => {
  it('读出配置、年付价和续费承诺，和普通款分成两组', () => {
    const kvm: Raw = { id: 'racknerd-kvm:pid:1', sourceId: 'racknerd-kvm', providerId: 'racknerd', provider: 'RackNerd', sourceUrl: 'https://www.racknerd.com/kvm-vps', fetchedAt: at, region: '多地区（下单选择）',
      name: 'KVM VPS · 512 MB RAM', price: '$26.99 /year', priceValue: 26.99, status: 'available', orderUrl: 'https://my.racknerd.com/cart.php?a=add&pid=1' };
    const b = convert([kvm, ...parseSpecials(card(952, '21.99') + PROMISE, at)]).batches[0]!;
    expect(b.deals.map((d) => d.title)).toEqual(['多机房可选 KVM VPS', '年付特价 VPS']);
    expect(b.plans.find((p) => p.price_cents === 2199)).toMatchObject({ cpu: 1, ram_mb: 1024, disk_gb: 20, disk_type: 'SSD', traffic_gb: 3000, port_mbps: 1000, currency: 'USD', cycle: 'yearly', stock: 'in_stock',
      url: 'https://my.racknerd.com/cart.php?a=add&pid=952', renewal: { cents: 2199, source: SPECIALS, date: '2026-12-22' } });
    expect(b.plans.find((p) => p.price_cents === 2699)!.renewal).toBeNull();
  });
  it('承诺没了就不再算续费同价；页面读不懂就报错，不猜', () => {
    expect(convert(parseSpecials(card(952, '21.99'), at)).batches[0]!.plans[0]!.renewal).toMatchObject({ cents: null });
    expect(() => parseSpecials('<html></html>', at)).toThrow('结构变了');
    expect(() => parseSpecials(card(952, '--'), at)).toThrow('读不懂');
  });
  it('售罄的标为缺货', () => {
    expect(convert(parseSpecials(card(952, '21.99', 'Sold Out') + PROMISE, at)).batches[0]!.plans[0]!.stock).toBe('out_of_stock');
  });
});

it('逐款核对过的续费同价，只在价格没变时套用', () => {
  const raw = (v: number): Raw => ({ id: 'catalog-666clouds:sku:231:67', sourceId: 'x', providerId: '666clouds', provider: '六六云', sourceUrl: 'https://www.666clouds.com/shop', fetchedAt: at, region: '德国', name: '德国 · 2核2G',
    price: `CNY ${v}/年`, priceValue: v, currency: 'CNY', status: 'available', orderUrl: 'https://www.666clouds.com/shop/231' });
  const of = (v: number) => convert([raw(v)]).batches[0]!.plans[0]!.renewal;
  expect(of(499)).toMatchObject({ cents: 49900 });
  expect(of(599)).toBeNull();
});

describe('写入续费证据', () => {
  let db: DatabaseSync, d1: D1Database;
  beforeEach(() => {
    db = new DatabaseSync(':memory:');
    for (const f of readdirSync('migrations').sort()) db.exec(readFileSync(`migrations/${f}`, 'utf8'));
    type S = { sql: string; args: unknown[] };
    const exec = ({ sql, args }: S) => { const s = db.prepare(sql);
      return /^\s*(select|with)/i.test(sql) ? { results: s.all(...(args as never[])), meta: { changes: 0 } } : { results: [], meta: { changes: Number(s.run(...(args as never[])).changes) } }; };
    const stmt = (sql: string, args: unknown[] = []) => ({ sql, args, bind: (...a: unknown[]) => stmt(sql, a), all: async () => exec({ sql, args }), run: async () => exec({ sql, args }), first: async () => exec({ sql, args }).results[0] ?? null });
    d1 = { prepare: (sql: string) => stmt(sql), batch: async (l: S[]) => l.map(exec) } as unknown as D1Database;
  });
  const load = (price: string, promise = true, day = '22') => importBatch(d1, parseBatch(JSON.parse(JSON.stringify(convert(parseSpecials(card(952, price) + (promise ? PROMISE : ''), `2026-12-${day}T01:00:00.000Z`)).batches[0]!)) as Batch));
  const row = () => { const p = db.prepare('SELECT * FROM plans').all()[0] as unknown as Plan; return [p.renewal_cents, p.renewal_date]; };

  it('随价格更新，承诺撤掉后清空，后台较新的记录不覆盖', async () => {
    await load('21.99'); expect(row()).toEqual([2199, '2026-12-22']);
    await load('25.99', true, '23'); expect(row()).toEqual([2599, '2026-12-23']);
    db.exec("UPDATE plans SET renewal_cents = 3000, renewal_date = '2026-12-30'");
    await load('25.99', true, '24'); expect(row()).toEqual([3000, '2026-12-30']);
    await load('25.99', false, '25'); expect(row()).toEqual([null, null]);
  });
  it('价格突变待确认时不写续费价', async () => {
    await load('21.99'); await load('99.99', true, '23');
    expect(row()).toEqual([2199, '2026-12-22']);
  });
  it('首页标出续费同价；没配返佣就不写返佣说明；统计脚本按需放行', async () => {
    await load('21.99');
    const open = async (env = {}) => { const r = await worker.fetch(new Request('http://localhost/?same=1'), { DB: d1, SITE_NAME: 't', AI_MODEL: 't', ...env }, {} as ExecutionContext); return { html: await r.text(), csp: r.headers.get('content-security-policy')! }; };
    const a = await open();
    expect(a.html).toMatch(/class="flags"><span>续费同价/);
    expect(a.html).not.toContain('推广返佣');
    expect(a.html + a.csp).not.toContain('cloudflareinsights');
    db.exec("UPDATE providers SET aff_template = 'https://r.test/?pid={pid}'; UPDATE snapshot SET version = version + 1");
    const b = await open({ ANALYTICS_TOKEN: 'abc' });
    expect(b.html).toContain('推广返佣');
    expect(b.html).toContain('data-cf-beacon="{&quot;token&quot;:&quot;abc&quot;}"');
    expect(b.csp).toContain('https://static.cloudflareinsights.com');
    // Cloudflare 自动插入时只放行，不插第二份
    const auto = await open({ ANALYTICS_TOKEN: 'auto' });
    expect(auto.html).not.toContain('cloudflareinsights');
    expect(auto.csp).toContain('https://static.cloudflareinsights.com');
  });
});
