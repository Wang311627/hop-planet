/**
 * W2 验收：tb_charge 整数查表
 */

import { describe, expect, it } from 'vitest';
import { ChargeTable } from '../src/core/charge';
import { getTables } from '../src/core/tables';

const tables = getTables();
const charge = new ChargeTable(tables);

describe('ChargeTable', () => {
  it('首尾与单调性（构建期断言）', () => {
    expect(tables.charge[0]).toBe(140_000);
    expect(tables.charge[1000]).toBe(980_000);
    for (let i = 1; i <= 1000; i++) expect(tables.charge[i]).toBeGreaterThan(tables.charge[i - 1]);
  });

  it('距离换算与深海滞空乘子', () => {
    expect(charge.distanceQ(0)).toBe(140_000);
    expect(charge.distanceQ(1000)).toBe(980_000);
    expect(charge.distanceQ(1000, 1250)).toBe(1_225_000);
    expect(charge.distanceQ(500)).toBe(tables.charge[500]);
  });

  it('归一化力度 p 与公式一致（0 / 500 / 1000ms）', () => {
    expect(charge.powerMilli(0)).toBe(0);
    expect(charge.powerMilli(1000)).toBe(1000);
    expect(charge.powerMilli(500)).toBe(435);
  });

  it('反查蓄力毫秒可还原距离（误差 ≤ 1px）', () => {
    for (const gap of [200_000, 300_000, 480_000, 700_000, 860_000]) {
      const ms = charge.chargeMsForDistanceQ(gap);
      expect(Math.abs(charge.distanceQ(ms) - gap)).toBeLessThanOrEqual(1000);
    }
  });
});
