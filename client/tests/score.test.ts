/**
 * W2 验收：计分与连击（对表 1x=20 / 5x=60 / 8 段封顶）
 */

import { describe, expect, it } from 'vitest';
import { ScoreSystem } from '../src/core/score';
import { getTables } from '../src/core/tables';

const tables = getTables();

describe('ScoreSystem', () => {
  it('1x Perfect 层 = 20 分，5x = 35 分，8x = 60 分', () => {
    const s = new ScoreSystem(tables);
    s.onLand('PERFECT', 'normal');
    expect(s.score).toBe(20);
    expect(s.combo).toBe(1);
    expect(s.multiplierMilli()).toBe(1000);

    for (let i = 0; i < 4; i++) s.onLand('PERFECT', 'normal');
    // 第 5 次 Perfect：底分 10 + 25
    expect(s.score).toBe(20 + 23 + 26 + 30 + 35);
    expect(s.combo).toBe(5);
    expect(s.multiplierMilli()).toBe(2500);

    for (let i = 0; i < 3; i++) s.onLand('PERFECT', 'normal');
    expect(s.combo).toBe(8);
    // 第 8 次：底分 10 + 50
    expect(s.score).toBe(20 + 23 + 26 + 30 + 35 + 40 + 50 + 60);
    expect(s.score - (20 + 23 + 26 + 30 + 35 + 40 + 50)).toBe(60);
  });

  it('稳 / 险 / 吸附 不涨不断连击；落空清零', () => {
    const s = new ScoreSystem(tables);
    s.onLand('PERFECT', 'normal');
    s.onLand('SAFE', 'normal');
    s.onLand('RISKY', 'normal');
    s.onLand('SNAPPED', 'normal');
    expect(s.combo).toBe(1);
    expect(s.layers).toBe(4);
    s.onLand('MISS', 'normal');
    expect(s.combo).toBe(0);
  });

  it('平台类型加分：窄 5 / 易碎 15 / 里程碑 50', () => {
    const s = new ScoreSystem(tables);
    s.onLand('SAFE', 'narrow');
    s.onLand('SAFE', 'fragile');
    s.onLand('SAFE', 'milestone');
    expect(s.score).toBe(10 * 3 + 5 + 15 + 50);
  });

  it('单局金币封顶 400，且每日额度二次夹取', () => {
    const s = new ScoreSystem(tables);
    for (let i = 0; i < 60; i++) s.onLand('PERFECT', 'milestone');
    expect(s.coin).toBeGreaterThan(400);
    expect(s.finalize()).toBe(400);

    const s2 = new ScoreSystem(tables);
    s2.coinToday = 1100;
    for (let i = 0; i < 60; i++) s2.onLand('PERFECT', 'normal');
    expect(s2.finalize()).toBe(100);
  });

  it('复活保留分数、连击归 1', () => {
    const s = new ScoreSystem(tables);
    s.onLand('PERFECT', 'normal');
    s.onLand('PERFECT', 'normal');
    const score = s.score;
    s.onRevive();
    expect(s.score).toBe(score);
    expect(s.combo).toBe(1);
  });
});
