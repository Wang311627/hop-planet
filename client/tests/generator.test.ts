/**
 * W2 验收：平台生成器确定性 + 40 层窗口 + 硬性规则
 */

import { describe, expect, it } from 'vitest';
import { generateLayers, PlatformGenerator, WINDOW_SIZE } from '../src/core/generator';
import { deriveSeed } from '../src/core/rng';
import { getTables } from '../src/core/tables';
import type { Layer } from '../src/core/types';

const tables = getTables();
const SEED = deriveSeed('20261226', 1, 'W2_TEST_SALT');

/** 稳定哈希：只取参与判定/回放的整数字段，便于大量重复比对 */
function hashLayers(layers: Layer[]): string {
  let h = 0x811c9dc5;
  const push = (n: number): void => {
    h ^= n | 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  for (const l of layers) {
    push(l.i);
    push(l.dirDeg);
    push(l.gapQ);
    push(l.widthQ);
    push(l.xQ);
    push(l.yQ);
    push(l.paramAQ);
    push(l.paramBQ);
    for (let k = 0; k < l.type.length; k++) push(l.type.charCodeAt(k));
  }
  return h.toString(16).padStart(8, '0');
}

describe('PlatformGenerator', () => {
  it('同 seed 生成 1000 层逐字节一致', () => {
    const a = JSON.stringify(generateLayers(SEED, tables, 1000));
    const b = JSON.stringify(generateLayers(SEED, tables, 1000));
    expect(a).toBe(b);
  });

  it('重复生成 200 次（每次 1000 层）哈希完全一致', () => {
    const baseline = hashLayers(generateLayers(SEED, tables, 1000));
    for (let k = 0; k < 200; k++) {
      expect(hashLayers(generateLayers(SEED, tables, 1000))).toBe(baseline);
    }
  });

  it('不同 seed 在第 1 层之后立刻分叉', () => {
    const a = generateLayers(SEED, tables, 20);
    const b = generateLayers((SEED + 1) >>> 0, tables, 20);
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
  });

  it('1000 层全部满足间距/宽度/类型硬性规则', () => {
    const layers = generateLayers(SEED, tables, 1000);
    for (let idx = 0; idx < layers.length; idx++) {
      const l = layers[idx];
      const prev = idx > 0 ? layers[idx - 1] : null;
      if (l.i === 1) {
        expect(l.dirDeg).toBe(0);
        expect(l.gapQ).toBe(0);
        continue;
      }
      expect(l.gapQ, `第 ${l.i} 层 gap`).toBeGreaterThanOrEqual(200_000);
      expect(l.gapQ, `第 ${l.i} 层 gap`).toBeLessThanOrEqual(860_000);
      expect(l.widthQ, `第 ${l.i} 层 width`).toBeGreaterThanOrEqual(120_000);
      expect(l.widthQ, `第 ${l.i} 层 width`).toBeLessThanOrEqual(320_000);
      expect([-55, 55]).toContain(l.dirDeg);
      if (l.i % 5 === 0) expect(l.type, `第 ${l.i} 层应为里程碑`).toBe('milestone');
      if (l.i < 8 && l.i % 5 !== 0) expect(l.type).toBe('normal'); // 里程碑优先级更高
      if (l.i < 18) expect(l.type).not.toBe('fragile');
      if (prev?.type === 'fragile') {
        // 里程碑优先级更高，允许覆盖"易碎后必普通"（里程碑本身是宽平台，无落地即碎风险）
        if (l.i % 5 !== 0) expect(l.type, `第 ${l.i} 层：易碎后必普通（里程碑除外）`).toBe('normal');
        else expect(l.type).toBe('milestone');
        // 出向夹距取"上一层所属星球"的上限
        const maxQ = tables.planetFor(prev.i).fragileGapMaxQ;
        expect(l.gapQ, `第 ${l.i} 层：易碎出向夹距`).toBeLessThanOrEqual(maxQ);
      }
      if (tables.isPlanetFirstLayer(l.i) && l.i % 5 !== 0) expect(l.type).toBe('normal');
    }
  });

  it('40 层窗口：前瞻 12 层，旧层丢弃但 rng 不回退', () => {
    const gen = new PlatformGenerator(SEED, tables);
    gen.ensureWindow(100);
    expect(gen.lastIndex).toBeGreaterThanOrEqual(112);
    expect(gen.windowStartIndex).toBeGreaterThan(1);
    expect(gen.lastIndex - gen.windowStartIndex + 1).toBeLessThanOrEqual(WINDOW_SIZE);
    expect(gen.getLayer(1)).toBeUndefined();
    expect(gen.getLayer(100)).toBeDefined();
    // 窗口裁剪不影响序列：与完整序列同层号一致
    const full = generateLayers(SEED, tables, 112);
    expect(gen.getLayer(100)).toEqual(full[99]);
  });

  it('每层固定消费 6 个随机数', () => {
    const gen = new PlatformGenerator(SEED, tables, { keepAll: true });
    gen.appendLayers(50);
    expect(gen.rngConsumed).toBe(300);
  });
});
