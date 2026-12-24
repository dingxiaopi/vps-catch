import { remainingValue } from '../../public/renewal.js';
import { CURRENCIES, CYCLES, isKey } from '../lib/dict';
import { beijingDay, toCny, type Rates } from '../lib/format';
import { yuan } from './parts';

const exact = (n: number) => `¥${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const amount = (v: string | undefined) => { const n = Number(v); return v?.trim() && Number.isFinite(n) && n >= 0 && n <= 1e7 ? n : null; };

export function Remaining({ rates, origin, q, today = beijingDay() }: { rates: Rates; origin: string; q: Record<string, string | undefined>; today?: string }) {
  const price = amount(q.price), ask = amount(q.ask);
  const currency = isKey(CURRENCIES, q.currency) ? q.currency : 'USD', cycle = isKey(CYCLES, q.cycle) ? q.cycle : 'yearly';
  // 2027-02-30 这类日期会被自动进位，进位后对不上的不算数
  const time = /^\d{4}-\d\d-\d\d$/.test(q.due ?? '') ? Date.parse(q.due!) : NaN;
  const due = !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === q.due ? q.due! : '';
  const cost = price ? toCny(Math.round(price * 100), currency, rates) : 0;
  const left = cost && due ? remainingValue(cost, 12 / CYCLES[cycle].perYear, due, today) : null;
  const gap = left && ask != null ? ask - left.value : 0;
  const share = left && `${origin}/remaining?${new URLSearchParams({ price: String(price), currency, cycle, due, ...(ask == null ? {} : { ask: String(ask) }) })}`;
  return (
    <main class="page tools" id="main">
      <div><h1>剩余价值计算器</h1><p class="lead">转让或接手一台 VPS 前，先按剩下的天数算算它还值多少钱。</p></div>
      <section class="panel">
        <textarea id="transfer" rows={3} placeholder={'把转让帖贴进来，自动填表\n例如 年付 $49.99，2027-03-01 到期，出 200 元'} aria-label="转让帖" maxlength={5000} />
        <p id="transfer-read" class="muted" role="status" hidden />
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
      {!left && (q.price || q.due) && <p class="notice warn">金额要大于 0，到期日要是真实存在的日期。</p>}
      {left && share && (
        <section class="panel">
          <h2>{left.days > 0 ? `还剩 ${left.days} 天，值 ${exact(left.value)}` : due === today ? '今天到期，没有剩余价值' : '已经过期，没有剩余价值'}</h2>
          {left.days > 0 && <p>{exact(cost)} ÷ {left.cycle} 天 × {left.days} 天。{currency !== 'CNY' && `${currency} 按站点汇率折成人民币。`}{left.days > left.cycle && '剩下的时间超过一个付款周期，按预付了多期算。'}</p>}
          {ask != null && <p><b>{Math.abs(gap) < 0.01 ? '转让价和剩余价值一样。' : gap > 0 ? `转让价高出 ${exact(gap)}，这是溢价。` : `转让价低了 ${exact(-gap)}，比剩余价值便宜。`}</b></p>}
          <p class="muted">按北京时间 {today} 计算，每天会变。没算商家的过户费，也不代表机器本身好不好。</p>
          <div class="row">
            <button class="btn small ghost" type="button" data-copy={share}>复制结果链接</button>
            <a class="btn small ghost" rel="nofollow" href={`/?${new URLSearchParams({ cap: (cost * CYCLES[cycle].perYear).toFixed(2), stock: '1' })}`}>一年 {yuan(cost * CYCLES[cycle].perYear)} 以内能买到什么</a>
          </div>
        </section>
      )}
    </main>
  );
}
