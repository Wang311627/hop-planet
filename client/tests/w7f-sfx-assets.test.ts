/**
 * W7f：小游戏音效资源门禁
 *
 * 生成物由 tools/gen-sfx.mjs 按 client/src/assets/configs/sfx.json 产出；
 * 这里校验清单完整性、单文件 ≤10KB、总量 ≤100KB，防止后续误提交大音频。
 * 字节级一致性（资源是否与参数同步）由 `node tools/gen-sfx.mjs --check`
 * 在构建脚本里校验，避免测试依赖 Node 文件 API 的类型声明。
 */

import { describe, expect, it } from 'vitest';
import manifest from '../../minigame/assets/audio/manifest.json';

const EXPECTED = [
  'tap',
  'judge_perfect',
  'judge_perfect_hi',
  'judge_safe',
  'judge_risky',
  'judge_snapped',
  'judge_miss',
  'jump_low',
  'jump_mid',
  'jump_high',
  'charge',
  'milestone',
  'result_best',
  'result',
  'gameover',
  'fragile',
];

describe('W7f 小游戏音效资源', () => {
  it('覆盖全部游戏事件，且 JSON 清单未过期', () => {
    expect(Object.keys(manifest.files).sort()).toEqual([...EXPECTED].sort());
    expect(manifest.generatedBy).toBe('tools/gen-sfx.mjs');
    expect(manifest.spec).toBe('client/src/assets/configs/sfx.json');
  });

  it('格式统一：8000Hz / 16bit / 单声道', () => {
    expect(manifest.sampleRate).toBe(8000);
    expect(manifest.bits).toBe(16);
    expect(manifest.channels).toBe(1);
  });

  it('单文件 ≤10KB、总量 ≤100KB（总包增量限制）', () => {
    let total = 0;
    for (const [key, item] of Object.entries(manifest.files)) {
      expect(item.file).toBe(`${key}.wav`);
      expect(item.bytes).toBeGreaterThan(44); // 至少 WAV 头
      expect(item.bytes).toBeLessThanOrEqual(10 * 1024);
      expect(item.volume).toBeGreaterThanOrEqual(0.15);
      expect(item.volume).toBeLessThanOrEqual(0.8);
      total += item.bytes;
    }
    expect(total).toBe(manifest.totalBytes);
    expect(total).toBeLessThanOrEqual(100 * 1024);
  });
});
