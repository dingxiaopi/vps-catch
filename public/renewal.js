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

/** 按天折算的剩余价值。一个周期有几天，从到期日往回推一期来数，闰年和大小月都算进去 */
export function remainingValue(cost, months, due, today) {
  const gap = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5);
  const cycle = gap(nextDue(due, -months), due), days = Math.max(0, gap(today, due));
  return { days, cycle, value: (cost * days) / cycle };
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

/** 日历文件每行不超过 75 字节，超出的折到下一行，开头空一格 */
function fold(line) {
  const out = [];
  let row = '', size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > 74) { out.push(row); row = ' '; size = 1; }
    row += ch;
    size += n;
  }
  return [...out, row].join('\r\n');
}
/** 生成日历文件，提前一周提醒。同一台同一天的编号固定，再导入一次是更新，不会多出一条 */
export function calendarFile(events, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z/, 'Z'), seen = new Map();
  const lines = events.flatMap(({ label, date }) => {
    const key = date + '-' + Array.from(new TextEncoder().encode(label), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 120), n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return ['BEGIN:VEVENT', 'UID:' + key + (n ? '-' + n : '') + '@vps-catch', 'DTSTAMP:' + stamp, 'DTSTART;VALUE=DATE:' + date.replaceAll('-', ''),
      'SUMMARY:VPS 到期 · ' + label.replace(/[\r\n]/g, ' ').replace(/[\\,;]/g, '\\$&'), 'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-P7D', 'DESCRIPTION:VPS 将于一周后到期', 'END:VALARM', 'END:VEVENT'];
  });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//VPS Catch//Renewal//ZH', ...lines, 'END:VCALENDAR', ''].map(fold).join('\r\n');
}
