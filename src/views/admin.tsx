import type { Child } from 'hono/jsx';
import type { Deal, Fact, Health, InboxItem, Issue, Plan, Provider, suspects as loadSuspects } from '../db';
import { JOBS, type JobName } from '../jobs';
import { CURRENCIES, CYCLES, FACTS, REGIONS, RENEWALS, ROUTES, STOCKS, type FactKind } from '../lib/dict';
import type { Extracted, ExtractedPlan } from '../lib/extract';
import { ago, beijingTime, money, port, ram, size, traffic, freshness } from '../lib/format';
import { StockBadge, cpuRam } from './parts';

const Field = ({ label, full, children }: { label: string; full?: boolean; children?: Child }) => <label class={full ? 'field full' : 'field'}>{label}{children}</label>;
const Text = (p: { label: string; name: string; value?: string | number | null; full?: boolean; type?: string; required?: boolean; placeholder?: string; step?: string }) => (
  <Field label={p.label} full={p.full}><input name={p.name} value={p.value ?? ''} type={p.type ?? 'text'} required={p.required} placeholder={p.placeholder} step={p.step} /></Field>
);
const Select = ({ label, name, value, options }: { label: string; name: string; value?: string | number | null; options: [string | number, string][] }) => (
  <Field label={label}><select name={name}>{options.map(([v, t]) => <option value={v} selected={String(v) === String(value ?? '')}>{t}</option>)}</select></Field>
);
const entries = (dict: Record<string, string>) => Object.entries(dict) as [string, string][];
const Checks = ({ legend, name, dict, on }: { legend: string; name: string; dict: Record<string, string>; on: string[] }) => (
  <fieldset><legend>{legend}</legend>{entries(dict).map(([v, t]) => <label class="check"><input type="checkbox" name={name} value={v} checked={on.includes(v)} />{t}</label>)}</fieldset>
);

export const Login = ({ error }: { error?: string }) => (
  <main id="main" class="login panel">
    <h1>后台登录</h1>
    {error && <p class="notice bad" role="alert">{error}</p>}
    <form method="post" action="/admin/login" class="fields"><Text label="密码" name="password" type="password" required full /><button class="btn">登录</button></form>
  </main>
);

type Run = { job: string; ok: number; message: string; at: number };
export const Dashboard = ({ issues, stats, runs, top, notice }: { issues: Issue[]; stats: Record<string, number>; runs: Run[]; top: { title: string; slug: string; n: number }[]; notice?: string }) => (
  <main id="main" class="page">
    <h1>概览</h1>
    {notice && <p class="notice ok" role="status">{notice}</p>}
    {issues.length > 0 && <section class="panel"><h2>需要处理 <i>{issues.length} 项</i></h2>
      <ul>{issues.map((x) => <li>{x.job && `${JOBS[x.job as JobName]?.label ?? x.job}失败：`}{x.text}{x.url !== '/admin' && <> <a href={x.url}>查看</a></>}</li>)}</ul>
    </section>}
    <div class="stats">
      <a class="card" href="/admin/inbox"><span><b>{stats.inbox}</b>待审核</span></a>
      <a class="card" href="/admin/deals"><span><b>{stats.published}</b>已发布</span></a>
      <a class="card" href="/admin/deals"><span><b>{stats.stale}</b>档需要核验</span></a>
      <a class="card" href="/admin/deals"><span><b>{stats.clicks}</b>7 天跳转点击</span></a>
    </div>
    <section class="panel"><h2>立即运行</h2><p class="muted">这些任务会定时自动运行，这里可以手动触发。</p>
      <div class="row">{(Object.keys(JOBS) as JobName[]).map((j) => <form method="post" action={`/admin/jobs/${j}`}><button class="btn ghost">{JOBS[j].label}</button></form>)}</div>
    </section>
    <section class="panel"><h2>运行记录</h2>
      {runs.length === 0 ? <p class="muted">还没有运行过。</p> : <div class="table-wrap" tabindex={0} role="region" aria-label="运行记录"><table><tbody>{runs.map((r) => <tr><td>{beijingTime(r.at)}</td><td>{JOBS[r.job as JobName]?.label ?? r.job}</td><td><span class={`badge ${r.ok ? 'ok' : 'bad'}`}>{r.ok ? '完成' : '失败'}</span></td><td class="wrap">{r.message}</td></tr>)}</tbody></table></div>}
    </section>
    {top.length > 0 && <section class="panel"><h2>7 天点击最多</h2><div class="table-wrap"><table><tbody>{top.map((t) => <tr><td class="wrap"><a href={`/deals/${t.slug}`}>{t.title}</a></td><td>{t.n} 次</td></tr>)}</tbody></table></div></section>}
  </main>
);

const planLine = (p: ExtractedPlan) => [
  `${money(p.price_cents, p.currency)}/${CYCLES[p.cycle].label}`, p.cpu && `${p.cpu} 核`, p.ram_mb && `内存 ${ram(p.ram_mb)}`,
  p.disk_gb && `硬盘 ${size(p.disk_gb)} ${p.disk_type ?? ''}`, p.traffic_gb && `流量 ${traffic(p.traffic_gb)}`, p.port_mbps && port(p.port_mbps),
].filter(Boolean).join(' · ');

export const Inbox = ({ items, status, notice }: { items: InboxItem[]; status: string; notice?: string }) => (
  <main id="main" class="page">
    <div class="row"><h1>待审核 <i>{items.length} 条</i></h1>
      <div class="seg">{[['new', '待处理'], ['drafted', '已转草稿'], ['ignored', '已忽略']].map(([v, t]) => <a href={`/admin/inbox?status=${v}`} aria-current={status === v ? 'true' : undefined}>{t}</a>)}</div></div>
    {notice && <p class="notice ok" role="status">{notice}</p>}
    {items.map((i) => {
      const e = JSON.parse(i.extracted) as Extracted;
      return (
        <article class="panel inbox-item">
          <p class="muted">{i.source}{i.published_at && ` · ${ago(i.published_at)}发布`} · {i.ai_state === 'done' ? 'AI 已补全' : '规则提取'}</p>
          <h2><a href={i.url} target="_blank" rel="noopener nofollow">{i.title} ↗</a></h2>
          {i.excerpt && <p class="muted">{i.excerpt.slice(0, 320)}</p>}
          <p>商家：{e.provider ?? '未识别'} · 地区：{e.regions.map((r) => REGIONS[r]).join('、') || '未识别'}{e.promo_code && ` · 优惠码：${e.promo_code}`}</p>
          {e.plans.length > 0 && <ul>{e.plans.map((p) => <li>{planLine(p)}</li>)}</ul>}
          <div class="row">
            {i.deal_id ? <a class="btn" href={`/admin/deals/${i.deal_id}`}>编辑草稿</a> : <form method="post" action={`/admin/inbox/${i.id}/draft`}><button class="btn">转为草稿</button></form>}
            {i.status === 'new' && <form method="post" action={`/admin/inbox/${i.id}/ignore`}><button class="btn ghost">忽略</button></form>}
          </div>
        </article>
      );
    })}
    {items.length === 0 && <div class="empty"><p>没有内容。可以到概览页运行“采集论坛优惠”。</p></div>}
  </main>
);

const STATUS = { draft: ['草稿', 'warn'], published: ['已发布', 'ok'], ended: ['已结束', 'bad'] } as const;
/** 每个词都要出现在商家、标题、型号或状态里 */
export function findDeals(deals: Deal[], q: string): Deal[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return deals.filter((d) => {
    const text = [d.provider_name, d.title, STATUS[d.status][0], ...d.plans.map((p) => p.name)].join('\n').toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
export const DealList = ({ deals, notice, q }: { deals: Deal[]; notice?: string; q: string }) => (
  <main id="main" class="page">
    <div class="row"><h1>优惠 <i>{deals.length} 条</i></h1><a class="btn" href="/admin/deals/new">新建优惠</a></div>
    {notice && <p class="notice ok" role="status">{notice}</p>}
    <form class="row admin-search" method="get" role="search"><input type="search" name="q" value={q} maxlength={60} aria-label="搜索优惠" placeholder="商家、标题、型号或状态，例如 草稿" /><button class="btn ghost">搜索</button>{q && <a href="/admin/deals">看全部</a>}</form>
    <section class="panel"><div class="table-wrap"><table>
      <thead><tr><th>优惠</th><th>状态</th><th>核验</th><th>更新</th></tr></thead>
      <tbody>{deals.map((d) => {
        const oldest = d.plans.reduce<Plan | undefined>((a, b) => (!a || (b.checked_at ?? 0) < (a.checked_at ?? 0) ? b : a), undefined);
        const error = d.plans.find((p) => p.check_error)?.check_error;
        const inStock = d.plans.filter((p) => p.stock === 'in_stock').length;
        return <tr><td class="wrap"><a href={`/admin/deals/${d.id}`}>{d.provider_name} · {d.title}</a></td><td><span class={`badge ${STATUS[d.status][1]}`}>{STATUS[d.status][0]}</span></td>
          <td>{!oldest ? '没有规格' : freshness(oldest.checked_at) === 'fresh' ? <span class={`badge ${inStock ? 'ok' : 'bad'}`}>{inStock}/{d.plans.length} 档有货</span> : <StockBadge plan={oldest} />}{error && <div class="muted">{error}</div>}</td><td>{ago(d.updated_at)}</td></tr>;
      })}</tbody>
    </table></div>{deals.length === 0 && <p class="muted">{q ? '没有找到，换个词试试。' : '还没有优惠。'}</p>}</section>
  </main>
);

const PlanRow = ({ p }: { p?: Plan }) => (
  <div class="plan-row">
    <input type="hidden" name="plan_id[]" value={p?.id ?? ''} />
    <div class="fields">
      <Text label="型号名称" name="plan_name[]" value={p?.name} />
      <Text label="价格 *" name="price[]" type="number" step="0.01" required value={p ? p.price_cents / 100 : ''} />
      <Select label="货币" name="currency[]" value={p?.currency ?? 'USD'} options={Object.keys(CURRENCIES).map((c) => [c, c])} />
      <Select label="付款周期" name="cycle[]" value={p?.cycle ?? 'yearly'} options={Object.entries(CYCLES).map(([k, v]) => [k, `每${v.label}`])} />
      <Text label="一次性设置费（同币种）" name="setup_price[]" type="number" step="0.01" value={p?.setup_cents ? p.setup_cents / 100 : ''} />
      <Text label="CPU 核数" name="cpu[]" type="number" step="0.1" value={p?.cpu} />
      <Text label="内存 MB" name="ram_mb[]" type="number" value={p?.ram_mb} />
      <Text label="硬盘 GB" name="disk_gb[]" type="number" value={p?.disk_gb} />
      <Select label="硬盘类型" name="disk_type[]" value={p?.disk_type} options={[['', '未注明'], ['NVMe', 'NVMe'], ['SSD', 'SSD'], ['HDD', 'HDD']]} />
      <Text label="月流量 GB（-1 不限）" name="traffic_gb[]" type="number" value={p?.traffic_gb} />
      <Text label="带宽 Mbps" name="port_mbps[]" type="number" value={p?.port_mbps} />
      <Select label="库存" name="stock[]" value={p?.stock ?? 'unknown'} options={entries(STOCKS)} />
    </div>
    <div class="fields"><Text label="这一档的购买链接（可带返佣参数，留空就用上面的链接）" name="plan_url[]" type="url" value={p?.url} full /></div>
    <div class="fields">
      <Text label="自动核验网址（商家的购买页）" name="check_url[]" type="url" value={p?.check_url} />
      <Text label="页面上应出现的文字，一般填价格" name="check_text[]" value={p?.check_text} placeholder="例如 $39.99" />
    </div>
    <div class="fields">
      <Text label="固定续费金额（同币种、同周期）" name="renewal_price[]" type="number" step="0.01" value={p?.renewal_cents ? p.renewal_cents/100 : ''} />
      <Text label="续费条款来源" name="renewal_source[]" type="url" value={p?.renewal_source} />
      <Text label="续费核验日期" name="renewal_date[]" type="date" value={p?.renewal_date} />
    </div>
    {p?.check_error && <p class="notice warn">上次自动核验没成功：{p.check_error}</p>}
    <div><button class="btn ghost small danger remove-plan" type="button">删除这一档</button>{p?.checked_at && <span class="muted"> {beijingTime(p.checked_at)} 核验</span>}</div>
  </div>
);

export const DealForm = ({ deal: d, hidden = [], providers, notice, error }: { deal?: Deal; hidden?: string[]; providers: Provider[]; notice?: string; error?: string }) => (
  <main id="main" class="page">
    <div class="row"><h1>{d ? '编辑优惠' : '新建优惠'}</h1>{d && <span class={`badge ${STATUS[d.status][1]}`}>{STATUS[d.status][0]}</span>}{d && d.status !== 'draft' && <a class="btn ghost" href={`/deals/${d.slug}`}>看前台页面</a>}</div>
    {notice && <p class="notice ok" role="status">{notice}</p>}
    {error && <p class="notice bad" role="alert">{error}</p>}
    {d?.ext_id && <p class="notice warn">这条由程序自动抓取。价格、配置和库存下次抓取时会重新覆盖；标题、说明、标签和上下架状态按你改的保留。改价或换配置后需重新核实续费金额。</p>}
    <form method="post" action={d ? `/admin/deals/${d.id}` : '/admin/deals/new'} class="page-form">
      <section class="panel">
        <div class="fields">
          <Text label="标题 *" name="title" value={d?.title} required full />
          <Select label="商家" name="provider_id" value={d?.provider_id} options={[['', '— 用右边的新商家 —'], ...providers.map((p): [number, string] => [p.id, p.name])]} />
          <Text label="新商家名称" name="new_provider" placeholder="列表里没有时填写" />
          <Select label="续费" name="renewal" value={d?.renewal ?? 'unknown'} options={entries(RENEWALS)} />
          <Text label="活动最后一天" name="ends_on" type="date" value={d?.ends_on} />
          <Text label="优惠码" name="promo_code" value={d?.promo_code} />
          <Text label="测试 IP" name="test_ip" value={d?.test_ip} />
          <Text label="机房说明" name="location" value={d?.location} full />
          <Text label="官网购买链接" name="url" type="url" value={d?.url} full />
          <Text label="返佣链接（优先于官网链接）" name="aff_url" type="url" value={d?.aff_url} full />
          <Text label="信息来源链接" name="source_url" type="url" value={d?.source_url} full />
          <Field label="说明和注意事项" full><textarea name="note" rows={4}>{d?.note ?? ''}</textarea></Field>
        </div>
        <Checks legend="地区" name="regions" dict={REGIONS} on={d?.regions ?? []} />
        <Checks legend="线路与特色（商家明确写了才勾）" name="routes" dict={ROUTES} on={d?.routes ?? []} />
        <div><label class="check"><input type="checkbox" name="is_pick" value="1" checked={!!d?.is_pick} />排在最前</label></div>
      </section>
      <section class="panel">
        <h2>规格与价格</h2>
        <div id="plans">{d?.plans.length ? d.plans.map((p) => <PlanRow p={p} />) : <PlanRow />}</div>
        <div><button class="btn ghost" type="button" id="add-plan">再加一档</button></div>
        <div><label class="check"><input type="checkbox" name="verified" value="1" />我刚在官网核对过以上价格和库存</label></div>
      </section>
      <div class="row">
        <button class="btn" name="action" value="published">{d?.status === 'published' ? '保存' : '保存并发布'}</button>
        <button class="btn ghost" name="action" value="draft">存为草稿</button>
        {d?.status === 'published' && <button class="btn ghost danger" name="action" value="ended" data-confirm="确定下架这个优惠？">下架</button>}
      </div>
    </form>
    {d && hidden.length > 0 && <form class="panel" method="post" action={`/admin/deals/${d.id}/restore`}><h2>已删除的抓取档位</h2><p class="muted">{hidden.join('、')}。前台不显示，抓取程序也不会再加回来，历史报价还留着。</p><div><button class="btn ghost">全部恢复</button></div></form>}
    <template id="plan-template"><PlanRow /></template>
  </main>
);

export const ProviderList = ({ list, notice }: { list: Provider[]; notice?: string }) => (
  <main id="main" class="page">
    <div class="row"><h1>商家 <i>{list.length} 家</i></h1><a class="btn" href="/admin/providers/new">新建商家</a></div>
    {notice && <p class="notice ok" role="status">{notice}</p>}
    <section class="panel"><div class="table-wrap"><table><tbody>{list.map((p) => <tr><td><a href={`/admin/providers/${p.id}`}>{p.name}</a></td><td class="wrap">{p.summary ?? <span class="muted">没有介绍</span>}</td></tr>)}</tbody></table></div>{list.length === 0 && <p class="muted">还没有商家。</p>}</section>
  </main>
);
export const ProviderForm = ({ p, facts = [], error }: { p?: Provider; facts?: Fact[]; error?: string }) => (
  <main id="main" class="page">
    <h1>{p ? '编辑商家' : '新建商家'}</h1>
    {error && <p class="notice bad" role="alert">{error}</p>}
    <form class="panel" method="post" action={p ? `/admin/providers/${p.id}` : '/admin/providers/new'}>
      <div class="fields">
        <Text label="名称 *" name="name" value={p?.name} required /><Text label="官网" name="website" type="url" value={p?.website} />
        <Text label="返佣模板：{pid} 会换成商品编号，{url} 会换成购买页网址。只用于自动抓取的套餐" name="aff_template" value={p?.aff_template} placeholder="https://商家网址/aff.php?aff=你的编号&pid={pid}" full />
        <Field label="介绍" full><textarea name="summary" rows={5}>{p?.summary ?? ''}</textarea></Field>
      </div>
      <h2>客观资料</h2><p class="muted">只写官网能查到的，并附上出处。改动后核对日期会更新成今天。</p>
      <div class="fields">{(Object.keys(FACTS) as FactKind[]).map((kind) => { const f = facts.find((x) => x.kind === kind); return <>
        <Text label={FACTS[kind]} name={`fact_${kind}`} value={f?.body} full /><Text label={`${FACTS[kind]}的出处${f ? `（${f.checked_on} 核对）` : ''}`} name={`source_${kind}`} type="url" value={f?.source} full />
      </>; })}</div>
      <div><button class="btn">保存</button></div>
    </form>
  </main>
);

/** 每家商家抓得怎么样，数据全不全。出问题的排前面 */
export const HealthPage = ({ rows, suspects }: { rows: Health[]; suspects: Awaited<ReturnType<typeof loadSuspects>> }) => {
  const sum = (k: 'plans' | 'stale' | 'incomplete' | 'runs' | 'ok_runs') => rows.reduce((n, r) => n + r[k], 0);
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
  return (
    <main id="main" class="page">
      <div><h1>数据健康</h1><p class="lead">近 30 天的抓取记录和当前在售数据。每次运行 npm run crawl 后更新。</p></div>
      <div class="stats">
        <div class="card"><span><b>{pct(sum('ok_runs'), sum('runs'))}</b>抓取成功率</span></div>
        <div class="card"><span><b>{rows.filter((r) => r.fails > 0).length}</b>家最近一次失败</span></div>
        <div class="card"><span><b>{pct(sum('plans') - sum('incomplete'), sum('plans'))}</b>配置五项齐全</span></div>
        <div class="card"><span><b>{sum('stale')}</b>档超过 7 天没核验</span></div>
        <div class="card"><span><b>{suspects.length}</b>档待人工核实</span></div>
      </div>
      {suspects.length > 0 && <section class="panel"><h2>待人工核实</h2><p class="muted">价格突变的，下次抓到同样的价格会自动采用。连续两次完整抓取都没看到的，会自动标为缺货。</p>
        <div class="table-wrap"><table><thead><tr><th>套餐</th><th>原因</th><th></th></tr></thead><tbody>{suspects.map((s) => (
          <tr><td class="wrap"><b>{s.provider_name}</b> {s.title} · {s.name}</td>
            <td>{s.pending_cents ? `${money(s.price_cents, s.currency)} → ${money(s.pending_cents, s.currency)} /${CYCLES[s.cycle].label}` : '官网上没看到'}</td>
            <td><a class="btn ghost small" href={`/admin/deals/${s.deal_id}`}>去核对</a></td></tr>))}</tbody></table></div></section>}
      <section class="panel"><h2>各商家</h2>
        <div class="table-wrap"><table class="health"><thead><tr><th>商家</th><th>最近成功</th><th>成功率</th><th>连续失败</th><th title="从第一页到最后一页">耗时</th><th>在售 / 有货</th><th>配置齐全</th><th>过期</th><th>说明</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr>
              <td><a href={`/providers/${r.slug}`}>{r.name}</a></td>
              <td>{r.last_ok ? <span title={beijingTime(r.last_ok)}>{ago(r.last_ok)}</span> : <span class="muted">没有记录</span>}</td>
              <td>{pct(r.ok_runs, r.runs)}{r.runs > 0 && <span class="muted"> / {r.runs} 次</span>}</td>
              <td>{r.fails ? <span class="badge bad">{r.fails} 次</span> : '0'}</td>
              <td>{r.last_ms == null ? '—' : `${Math.round(r.last_ms / 1000)} 秒`}</td>
              <td>{r.plans} / {r.in_stock}</td>
              <td>{pct(r.plans - r.incomplete, r.plans)}</td>
              <td>{r.stale || '0'}</td>
              <td class="wrap">{r.last_error ?? (r.last_complete === 0 ? '没读全，不判断下架' : '')}</td>
            </tr>))}</tbody></table></div>
      </section>
    </main>
  );
};
