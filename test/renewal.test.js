import { expect, it } from 'vitest';
import { compareRenewal } from '../public/renewal.js';

const machine = { cost: 50, months: 1, region: 'japan' };
const criteria = { fee: 20, overlap: 10, target: 100, ram: 2, cpu: 1, disk: 20, verified: false };
const entry = { deal: 1, regions: ['japan'], months: 12, first: 365, ram: 2, cpu: 2, disk: 30 };
const run = (offers, overrides) => compareRenewal(machine, offers, { ...criteria, ...overrides });

it('把迁移与重叠费用计入第一年，按分比较最低净节省', () => {
  expect(run([entry])).toMatchObject({ baseline: 60000, rows: [{ saving: 20500, duplicate: 1000, estimated: false }] });
  expect(run([entry], { target: 205.01 }).rows).toHaveLength(0);
  expect(run([entry], { fee: 225, target: 0 }).rows).toHaveLength(0);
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
