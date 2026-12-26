/**
 * W2 验收：确定性随机
 *  - 同 seed 的 mulberry32 序列完全一致
 *  - 每层固定消费 6 个随机数（前 10 层 = 60 个，可从 seed 复现）
 */

import { describe, expect, it } from 'vitest';
import { deriveSeed, mulberry32 } from '../src/core/rng';
import { PlatformGenerator } from '../src/core/generator';
import { getTables } from '../src/core/tables';

const SEED = deriveSeed('20261226', 1, 'W2_TEST_SALT');

describe('rng', () => {
  it('mulberry32 同 seed 前 6 个随机数固定', () => {
    const rng = mulberry32(123456789);
    const first6 = Array.from({ length: 6 }, () => rng());
    expect(first6.map((v) => v.toFixed(9))).toEqual([
      '0.257790744',
      '0.970772112',
      '0.785328014',
      '0.206164580',
      '0.303071887',
      '0.747066047',
    ]);
  });

  it('deriveSeed 稳定且与算法版本相关', () => {
    expect(deriveSeed('20261226', 1, 'salt')).toBe(deriveSeed('20261226', 1, 'salt'));
    expect(deriveSeed('20261226', 1, 'salt')).not.toBe(deriveSeed('20261226', 2, 'salt'));
  });

  it('每层消费 6 个随机数：前 10 个生成层共 60 个', () => {
    const gen = new PlatformGenerator(SEED, getTables(), { keepAll: true });
    gen.appendLayers(10); // 第 2..11 层
    expect(gen.rngConsumed).toBe(60);
    expect(gen.lastIndex).toBe(11);
  });

  it('同 seed 前 10 层的 60 个随机数可复现（逐值比对）', () => {
    const collect = (): number[] => {
      const rng = mulberry32(SEED);
      return Array.from({ length: 60 }, () => rng());
    };
    const a = collect();
    const b = collect();
    expect(a).toEqual(b);
    expect(a).toHaveLength(60);
    // 冻结首个值，防止实现被悄悄替换
    expect(a[0].toFixed(9)).toBe('0.002232983');
  });
});
