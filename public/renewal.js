// 本机使用的报价比较。首周期按实付，后续按已核实续费金额或当前报价估算。
export function compareRenewal(machine, offers, { fee, overlap, target, ram, cpu, disk, verified }) {
  const cents = (value) => Math.round(value * 100);
  const baseline = cents((machine.cost * 12) / machine.months);
  const candidates = new Map();
  for (const offer of offers) {
    if (machine.region && !offer.regions.includes(machine.region)) continue;
    if ((offer.ram ?? 0) < ram || (offer.cpu ?? 0) < cpu || (offer.disk ?? 0) < disk) continue;
    const cycles = 12 / offer.months;
    const estimated = cycles > 1 && offer.renewal == null;
    if (estimated && (verified || offer.increase)) continue;
    const runRate = cycles > 1 ? offer.first + (cycles - 1) * (offer.renewal ?? offer.first) : offer.first * cycles;
    const duplicate = cents((runRate * overlap) / 365);
    const setup = cents(offer.setup ?? 0);
    const cost = cents(runRate) + setup + duplicate + cents(fee);
    const saving = baseline - cost;
    if (saving <= 0 || saving < cents(target)) continue;
    const prior = candidates.get(offer.deal);
    if (!prior || prior.cost > cost || (prior.cost === cost && prior.estimated && !estimated)) {
      candidates.set(offer.deal, { ...offer, estimated, saving, cost, setup, duplicate, runRate: cents(runRate) });
    }
  }
  return { baseline, rows: [...candidates.values()].sort((a, b) => a.cost - b.cost || a.first - b.first) };
}

/** 到期日往后推几个月。day 是最初的到期日，避免 1 月 31 日续到 2 月 28 日之后一直停在 28 日 */
export function nextDue(due, months, day = Number(due.slice(8))) {
  const [year, month] = due.split('-').map(Number);
  const last = new Date(Date.UTC(year, month - 1 + months + 1, 0));
  last.setUTCDate(Math.min(day, last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}

/**
 * 接下来 12 个月每月要付多少。machines 的 cost 是每期人民币金额。
 * 已经过期还没续的，算在本月；同一个月付几次就加几次。
 */
export function schedule(machines, today) {
  const start = today.slice(0, 7);
  const months = Array.from({ length: 12 }, (_, i) => ({ month: nextDue(start + '-01', i).slice(0, 7), total: 0, items: [] }));
  const at = new Map(months.map((m) => [m.month, m]));
  for (const m of machines) {
    const day = m.day ?? Number(m.due.slice(8));
    // 每次都从最初的到期日往后推，免得月底的日子越推越早
    for (let i = 0; ; i++) {
      const date = nextDue(m.due, m.months * i, day);
      const slot = at.get(date < start ? start : date.slice(0, 7));
      if (!slot) break;
      slot.total += m.cost;
      slot.items.push({ label: m.label, date, cost: m.cost, late: date < today });
      if (date < start) {
        // 过期很久的，补交一次之后从本月往后算，不把漏掉的每一期都堆上来
        while (nextDue(m.due, m.months * (i + 1), day).slice(0, 7) <= start) i++;
      }
    }
  }
  for (const m of months) m.items.sort((a, b) => a.date.localeCompare(b.date));
  return months;
}
