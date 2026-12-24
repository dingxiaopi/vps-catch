import { describe, expect, it } from 'vitest';
import { calendarFile, compareRenewal, nextDue, remainingValue, schedule } from '../public/renewal.js';

describe('剩余价值', () => {
  it('按到期前最后一期的实际天数折算', () => {
    expect(remainingValue(365, 12, '2027-03-01', '2026-12-25')).toEqual({ days: 66, cycle: 365, value: 66 });
    expect(remainingValue(366, 12, '2028-03-01', '2028-02-01')).toEqual({ days: 29, cycle: 366, value: 29 });
    expect(remainingValue(31, 1, '2027-01-31', '2027-01-21')).toEqual({ days: 10, cycle: 31, value: 10 });
  });
  it('刚续费等于全价，过期是 0，预付多期会超过一期的价格', () => {
    expect(remainingValue(100, 12, '2027-12-25', '2026-12-25').value).toBe(100);
    expect(remainingValue(100, 12, '2026-12-25', '2026-12-25').value).toBe(0);
    expect(remainingValue(100, 12, '2026-01-01', '2026-12-25').value).toBe(0);
    expect(remainingValue(100, 1, '2027-03-25', '2026-12-25').value).toBeGreaterThan(290);
  });
});

const machine = { cost: 50, months: 1, region: 'japan' };
const criteria = { fee: 20, overlap: 10, target: 100, ram: 2, cpu: 1, disk: 20, verified: false };
const entry = { deal: 1, regions: ['japan'], months: 12, first: 365, ram: 2, cpu: 2, disk: 30 };
const run = (offers, overrides) => compareRenewal(machine, offers, { ...criteria, ...overrides });

it('把迁移与重叠费用计入第一年，按分比较最低净节省', () => {
  expect(run([entry])).toMatchObject({ baseline: 60000, rows: [{ saving: 20500, duplicate: 1000, estimated: false }] });
  expect(run([entry], { target: 205.01 }).rows).toHaveLength(0);
  expect(run([entry], { fee: 225, target: 0 }).rows).toHaveLength(0);
});
it('一次性设置费计入第一年，不影响年均成本', () => {
  expect(run([{ ...entry, setup: 30 }]).rows[0]).toMatchObject({ saving: 17500, setup: 3000, runRate: 36500 });
});
it('按首购加后续周期核算，跳过已知涨价却缺少续费金额的档位', () => {
  const monthly = { ...entry, months: 1, first: 10 };
  expect(run([monthly]).rows[0]).toMatchObject({ estimated: true, runRate: 12000 });
  expect(run([monthly], { verified: true }).rows).toHaveLength(0);
  expect(run([{ ...monthly, increase: true }]).rows).toHaveLength(0);
  expect(run([{ ...monthly, renewal: 20 }]).rows[0]).toMatchObject({ estimated: false, runRate: 23000 });
});
it('不混用不同档位的条件，多年付保留首付金额并折合年均成本', () => {
  const list = [
    { ...entry, ram: 1 },
    { ...entry, cpu: null },
    { ...entry, disk: 10 },
    { ...entry, regions: ['hongkong'] },
  ];
  expect(run(list).rows).toHaveLength(0);
  expect(run([entry, { ...entry, months: 24, first: 600 }]).rows).toMatchObject([{ first: 600, runRate: 30000 }]);
});
it('标记已续费时顺延到期日，月底不漂移', () => {
  expect(nextDue('2026-12-21', 1)).toBe('2027-01-21');
  expect(nextDue('2026-12-21', 36)).toBe('2029-12-21');
  expect(nextDue('2027-01-31', 1)).toBe('2027-02-28');
  expect(nextDue('2027-02-28', 1, 31)).toBe('2027-03-31');
  expect(nextDue('2028-02-29', 12)).toBe('2029-02-28');
});

describe('付款日历', () => {
  const vps = (o) => ({ label: 'a', cost: 10, months: 1, due: '2026-12-31', ...o });
  it('月底到期的每个月都有，不会越推越早', () => {
    const list = schedule([vps()], '2026-12-25');
    expect(list.map((m) => m.total)).toEqual(Array(12).fill(10));
    expect([list[2].items[0].date, list[3].items[0].date]).toEqual(['2027-02-28', '2027-03-31']);
  });
  it('年付只在到期那个月出现，三年付超出范围就没有', () => {
    const list = schedule([vps({ months: 12, due: '2027-03-05', cost: 99 }), vps({ months: 36, due: '2028-01-01' })], '2026-12-25');
    expect(list.filter((m) => m.total).map((m) => [m.month, m.total])).toEqual([['2027-03', 99]]);
  });
  it('过期没续的算在本月一次，不把漏掉的都堆上来', () => {
    const list = schedule([vps({ due: '2026-05-10' })], '2026-12-25');
    expect(list[0].items).toMatchObject([{ date: '2026-05-10', late: true }]);
    expect(list.slice(1).every((m) => m.total === 10)).toBe(true);
  });
  it('本月已过期的标出来', () => {
    expect(schedule([vps({ due: '2026-12-20', months: 12 })], '2026-12-25')[0].items[0].late).toBe(true);
  });
});

describe('日历文件', () => {
  const at = new Date('2026-12-25T01:02:03Z');
  it('编号固定，重名的不撞，特殊字符转义', () => {
    const file = calendarFile([{ label: 'a, b; c', date: '2027-01-05' }, { label: 'a, b; c', date: '2027-01-05' }], at);
    expect(file).toContain('SUMMARY:VPS 到期 · a\\, b\\; c\r\n');
    expect(file).toContain('DTSTART;VALUE=DATE:20270105\r\n');
    const ids = file.match(/^UID:.*$/gm);
    expect(new Set(ids).size).toBe(2);
    expect(calendarFile([{ label: 'a, b; c', date: '2027-01-05' }], at).match(/^UID:.*$/m)[0]).toBe(ids[0]);
  });
  it('每行不超过 75 字节，折行还原后内容不变，换行注入不进来', () => {
    const label = '东京 🐔 '.repeat(8) + '\r\nBEGIN:VEVENT', file = calendarFile([{ label, date: '2027-01-05' }], at);
    for (const line of file.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(file.match(/^BEGIN:VEVENT/gm)).toHaveLength(1);
    expect(file.replace(/\r\n /g, '')).toContain('东京 🐔 东京 🐔 ');
  });
});
