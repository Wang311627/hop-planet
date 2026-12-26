/**
 * W2 验收：整数判定链（10 条边界 + ±55° 旋转）
 * 平台宽 240px → hw = 120000 毫寸；PB = 46000 × mul；SNAP = 8000。
 */

import { describe, expect, it } from 'vitest';
import { judgeLanding } from '../src/core/judge';
import { unitQ } from '../src/core/tables';
import type { JudgeInput } from '../src/core/judge';

const BASE: JudgeInput = {
  fromXQ: 0,
  fromYQ: 0,
  dirDeg: 0,
  distanceQ: 0,
  targetXQ: 0,
  targetYQ: 500_000,
  widthQ: 240_000,
  perfectBandMulMilli: 1000,
  perfectBandQ: 46_000,
  snapTolQ: 8_000,
};

/** 构造"沿 dir 方向、目标中心距 gap、跳跃距离 distance"的输入 */
function makeCase(dirDeg: number, gapQ: number, distanceQ: number, widthQ = 240_000): JudgeInput {
  const u = unitQ(dirDeg);
  return {
    ...BASE,
    dirDeg,
    distanceQ,
    targetXQ: Math.round((gapQ * u.x) / 1_000_000),
    targetYQ: Math.round((gapQ * u.y) / 1_000_000),
    widthQ,
  };
}

describe('judgeLanding 边界（每档 ±1 毫寸）', () => {
  const gap = 500_000;
  const cases: { name: string; distance: number; expect: string }[] = [
    { name: 'Perfect 内边界 -46000', distance: gap - 46_000, expect: 'PERFECT' },
    { name: 'Perfect 内边界 +46000', distance: gap + 46_000, expect: 'PERFECT' },
    { name: 'Perfect 外 1 毫寸 → 稳', distance: gap + 46_001, expect: 'SAFE' },
    { name: '稳 内边界 96000', distance: gap + 96_000, expect: 'SAFE' },
    { name: '稳 外 1 毫寸 → 险', distance: gap + 96_001, expect: 'RISKY' },
    { name: '险 内边界 120000', distance: gap + 120_000, expect: 'RISKY' },
    { name: '险 外 1 毫寸 → 吸附', distance: gap + 120_001, expect: 'SNAPPED' },
    { name: '吸附 内边界 128000', distance: gap + 128_000, expect: 'SNAPPED' },
    { name: '吸附 外 1 毫寸 → 落空', distance: gap + 128_001, expect: 'MISS' },
    { name: '负向 Perfect（不足 46000）', distance: gap - 46_000 - 1, expect: 'SAFE' },
  ];

  for (const c of cases) {
    it(c.name, () => {
      const out = judgeLanding(makeCase(0, gap, c.distance));
      expect(out.type).toBe(c.expect);
      expect(out.errQ).toBe(c.distance - gap);
    });
  }
});

describe('judgeLanding 旋转（±55° 局部坐标投影）', () => {
  for (const dir of [-55, 55]) {
    it(`dir ${dir} 正落中心判 PERFECT`, () => {
      const out = judgeLanding(makeCase(dir, 480_000, 480_000));
      expect(out.type).toBe('PERFECT');
      expect(Math.abs(out.errQ)).toBeLessThanOrEqual(1);
    });

    it(`dir ${dir} 过冲 60000 毫寸判 SAFE 且误差沿跳跃轴`, () => {
      const out = judgeLanding(makeCase(dir, 480_000, 540_000));
      expect(out.type).toBe('SAFE');
      expect(out.errQ).toBe(60_000);
    });
  }

  it('Perfect 窗口随 band 乘子缩放（教学 1.4）', () => {
    const out = judgeLanding({
      ...makeCase(0, 500_000, 560_000),
      perfectBandMulMilli: 1400,
    });
    // 56000 偏差：1.0 倍时是 SAFE，1.4 倍（64400）时应为 PERFECT
    expect(out.type).toBe('PERFECT');
  });
});
