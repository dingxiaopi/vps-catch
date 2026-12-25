import { remainingValue } from '../../public/renewal.js';
import { CURRENCIES, CYCLES, isKey } from '../lib/dict';
import { beijingDay, realDay, toCny, type Rates } from '../lib/format';
import { yuan } from './parts';

const exact = (n: number) => `¥${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const amount = (v: string | undefined) => { const n = Number(v); return v?.trim() && Number.isFinite(n) && n >= 0 && n <= 1e7 ? n : null; };

/** 一个付款周期铺成格子，一行大约一个月。周期超过一年时一格代表几天，格数不超过 366 */
export function dayGrid(cycle: number, days: number) {
  const per = Math.ceil(cycle / 366), total = Math.ceil(cycle / per), left = Math.min(total, Math.ceil(days / per)), cols = total <= 31 ? 8 : 31;
  const cell = (i: number) => `M${(i % cols) * 10 + 1} ${Math.floor(i / cols) * 10 + 1}h8v8h-8z`;
  const all = Array.from({ length: total }, (_, i) => cell(i));
  return { per, left, total, cols, rows: Math.ceil(total / cols), gone: all.slice(0, total - left).join(''), kept: all.slice(total - left).join('') };
}
const Days = ({ cycle, days }: { cycle: number; days: number }) => {
  const g = dayGrid(cycle, days);
  return <><svg class="days" viewBox={`0 0 ${g.cols * 10} ${g.rows * 10}`} aria-hidden="true"><path class="gone" d={g.gone} /><path class="left" d={g.kept} /></svg>
    <p class="legend"><span>一格是 {g.per} 天，整块是一个付款周期</span><span>黄的是还没用的</span></p></>;
};

export function Remaining({ rates, origin, q, today = beijingDay() }: { rates: Rates; origin: string; q: Record<string, string | undefined>; today?: string }) {
  const price = amount(q.price), ask = amount(q.ask);
  const currency = isKey(CURRENCIES, q.currency) ? q.currency : 'USD', cycle = isKey(CYCLES, q.cycle) ? q.cycle : 'yearly';
  const due = realDay(q.due) ? q.due : '';
  const cost = price ? toCny(Math.round(price * 100), currency, rates) : 0;
  const left = cost && due ? remainingValue(cost, 12 / CYCLES[cycle].perYear, due, today) : null;
  const gap = left && ask != null ? ask - left.value : 0;
  const share = left && `${origin}/remaining?${new URLSearchParams({ price: String(price), currency, cycle, due, ...(ask == null ? {} : { ask: String(ask) }) })}`;
  return (
    <main class="page tools" id="main">
      <div><h1>二手 VPS 值多少？</h1><p class="lead">转让或接手一台之前，按剩下的天数算算它还值多少钱。</p></div>
      <div class="weigh"><section class="panel">
        <textarea id="transfer" rows={3} placeholder={'把转让帖贴进来，自动填表\n例如 年付 $49.99，2027-03-01 到期，出 200 元'} aria-label="转让帖" maxlength={5000} />
        <p id="transfer-read" class="muted" role="status" hidden />
        {!q.price && <p class="samples"><span class="muted">手边没有？</span><a class="chip" rel="nofollow" href={`/remaining?${new URLSearchParams({ price: '49.99', currency: 'USD', cycle: 'yearly', due: beijingDay(Math.floor(Date.parse(today) / 1000) + 150 * 86400), ask: '200' })}`}>看个例子</a></p>}
        <form action="/remaining" class="page-form" id="remaining">
          <div class="fields">
            <label class="field">续费金额<input required name="price" type="number" min=".01" max="10000000" step=".01" value={price || ''} /></label>
            <label class="field">币种<select name="currency">{Object.keys(CURRENCIES).map((k) => <option selected={k === currency}>{k}</option>)}</select></label>
            <label class="field">付款周期<select name="cycle">{Object.entries(CYCLES).map(([k, v]) => <option value={k} selected={k === cycle}>{v.label}付</option>)}</select></label>
            <label class="field">到期日<input required name="due" type="date" value={due} /></label>
            <label class="field">转让价（人民币，可不填）<input name="ask" type="number" min="0" max="10000000" step=".01" value={ask ?? ''} /></label>
          </div>
          <button class="btn">算一下</button>
        </form>
      </section>
      {!(left && share) ? <section class="panel verdict" aria-label="计算结果"><Days cycle={365} days={0} />
        {q.price || q.due ? <p class="notice warn">金额要大于 0，到期日要是真实存在的日期。</p> : <div class="valuation"><p class="call">还剩几格，就值几格的钱</p><p class="muted">填好金额和到期日，没用完的日子会亮起来。</p></div>}</section> : (
        <section class="panel verdict" aria-label="计算结果"><Days cycle={left.cycle} days={left.days} />
          <h2 class="call">{left.days > 0 ? `还剩 ${left.days} 天，值 ${exact(left.value)}` : due === today ? '今天到期，没有剩余价值' : '已经过期，没有剩余价值'}</h2>
          {left.days > 0 && <p>{exact(cost)} ÷ {left.cycle} 天 × {left.days} 天。{currency !== 'CNY' && `${currency} 按站点汇率折成人民币。`}{left.days > left.cycle && '剩下的时间超过一个付款周期，按预付了多期算。'}</p>}
          {ask != null && <p><b>{Math.abs(gap) < 0.01 ? '转让价和剩余价值一样。' : gap > 0 ? `转让价高出 ${exact(gap)}，这是溢价。` : `转让价低了 ${exact(-gap)}，比剩余价值便宜。`}</b></p>}
          <p class="muted">按北京时间 {today} 计算，每天会变。没算商家的过户费，也不代表机器本身好不好。</p>
          <div class="row">
            <button class="btn small ghost" type="button" data-copy={share}>复制结果链接</button>
            <a class="btn small ghost" rel="nofollow" href={`/?${new URLSearchParams({ cap: (cost * CYCLES[cycle].perYear).toFixed(2), stock: '1' })}`}>一年 {yuan(cost * CYCLES[cycle].perYear)} 以内能买到什么</a>
          </div>
        </section>
      )}</div>
    </main>
  );
}
