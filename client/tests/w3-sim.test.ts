/**
 * W3 验收：难度 / 节奏 / 积分曲线 / 四项实测（模拟批量对局）
 *
 * 口径说明：通过率、P50 层数、局时长、平均 combo 都是**分布型指标**，
 * 用 tests/sim/bot.ts 的"时序噪声 + 反应延迟"机器人复现三档玩家。
 * 机器人不是玩家，但它把判定/生成/计分全部走正式代码，可用于回归与调参。
 */

import { describe, expect, it } from 'vitest';
import { generateLayers } from '../src/core/generator';
import { getTables } from '../src/core/tables';
import { PROFILES, runBatch, type BatchSummary } from './sim/bot';

const RUNS = 200;

const novice = runBatch(PROFILES.novice, RUNS, 20260101, 0x11111111);
const normal = runBatch(PROFILES.normal, RUNS, 20261226, 0x9e3779b9);
const skilled = runBatch(PROFILES.skilled, RUNS, 20260606, 0x22222222);

function pct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

function row(s: BatchSummary): Record<string, string> {
  return {
    档位: s.profile,
    逐跳通过率1_8: pct(s.jumpPassRateFirst8),
    活到9层: pct(s.reach9Rate),
    Perfect率: pct(s.perfectRate),
    P50层: String(s.medianLayers),
    P90层: s.p90Layers.toFixed(1),
    中位时长s: s.medianDurationSec.toFixed(1),
    P50分: String(s.medianScore),
    分数区间: `${s.scoreP25}–${s.scoreP75}`,
    P50平均combo: s.avgComboMedian.toFixed(2),
    险档占比8_20: pct(s.riskyShare8to20),
    窄台险档8_20: pct(s.riskyShareOnNarrow8to20),
    易碎死亡率: pct(s.fragileTimeoutRate),
    里程碑得分占比: pct(s.milestoneScoreShare),
  };
}

// 输出实测表（vitest 默认会打印 console）
console.table([row(novice), row(normal), row(skilled)]);

describe('W3 难度与节奏', () => {
  it('第 1–8 层通过率 ≥ 95%（逐跳口径，三档）', () => {
    for (const s of [novice, normal, skilled]) {
      expect(s.jumpPassRateFirst8, s.profile).toBeGreaterThanOrEqual(0.95);
    }
  });

  it('普通档一局中位时长 45–75s，P50 落在 28 层 ±4', () => {
    expect(normal.medianDurationSec).toBeGreaterThanOrEqual(45);
    expect(normal.medianDurationSec).toBeLessThanOrEqual(75);
    expect(normal.medianLayers).toBeGreaterThanOrEqual(24);
    expect(normal.medianLayers).toBeLessThanOrEqual(32);
  });

  it('P50 玩家平均 combo ≥ 3（连击倍率必须对大多数人有感）', () => {
    expect(normal.avgComboMedian).toBeGreaterThanOrEqual(3);
  });

  it('积分曲线对表：底分+平台加分构成落在 §1.6 普通区间 400–650', () => {
    // §1.6 的参考区间对 25–35 层成立。这里用真实生成的前 28 层核对"非 Perfect 部分"：
    // 若这部分已超上限，说明区间隐含了极低 Perfect 率，需要策划重标（见报告结论）。
    const tables = getTables();
    const layers = generateLayers(20261226, tables, 28).filter((l) => l.i >= 2);
    const basePlusType = layers.reduce(
      (s, l) => s + tables.rule('SCORE_PER_LAYER') + tables.platformType(l.type).scoreBonus,
      0,
    );
    expect(basePlusType).toBeGreaterThanOrEqual(400);
    expect(basePlusType).toBeLessThanOrEqual(650);

    // 模拟分随技能单调（同一套判定/计分，只改精度）
    expect(novice.medianScore).toBeLessThan(normal.medianScore);
    expect(normal.medianScore).toBeLessThan(skilled.medianScore);
  });

  it('W3 实测项有数据（窄平台险档 / 易碎死亡率 / 里程碑占比），供结论判定', () => {
    // 这里只校验"指标可测且落在合理区间"，具体结论见交付报告
    expect(normal.riskyShare8to20).toBeGreaterThan(0);
    expect(normal.riskyShare8to20).toBeLessThan(1);
    expect(normal.milestoneScoreShare).toBeGreaterThan(0);
    expect(normal.fragileTimeoutRate).toBeGreaterThanOrEqual(0);
    expect(normal.fragileTimeoutRate).toBeLessThanOrEqual(1);
  });
});
