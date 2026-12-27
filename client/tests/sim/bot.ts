/**
 * W3 验收：机器人对局模拟器（仅测试用，不进构建产物）
 *
 * 为什么需要它：W3 的"通过率 / 局时长 / P50 层数 / 平均 combo / 险档占比"
 * 都是**分布型指标**，单测断言单局没有意义。这里用"时序噪声 + 反应延迟"建模玩家：
 *  - sigmaChargeMs：松手时机的高斯误差（人类计时标准差约 30–50ms，新手更大）；
 *  - reactMs：落地到按下的反应时间（易碎平台 800ms 预算里的第一段消耗）；
 *  - sigmaReactMs：反应时间波动。
 *
 * 全部随机数来自 mulberry32（固定 seed），因此指标可复现、可回归。
 * 夹距/权重/判定/计分全部走正式代码（GameSession / judge / score），不重复实现。
 */

import { mulberry32 } from '../../src/core/rng';
import { getTables } from '../../src/core/tables';
import { GameSession } from '../../src/game/GameSession';
import type { JudgeType, PlatformTypeId } from '../../src/core/types';

export interface BotProfile {
  name: string;
  /** 蓄力时长的高斯误差（ms） */
  sigmaChargeMs: number;
  /** 落地→按下 的平均反应（ms） */
  reactMs: number;
  /** 反应时间的高斯误差（ms） */
  sigmaReactMs: number;
  /** 非易碎平台的"观察/瞄准"停顿（ms）；易碎平台会跳过，模拟紧急起跳 */
  hesitateMs: number;
}

export interface JumpRecord {
  layer: number;
  platform: PlatformTypeId;
  tier: JudgeType;
  combo: number;
  chargeMs: number;
  /** 本次落地净得分（含底分/Perfect/类型加分） */
  scoreDelta: number;
}

export interface RunRecord {
  seed: number;
  layers: number;
  score: number;
  coin: number;
  durationMs: number;
  cause: string;
  jumps: JumpRecord[];
  /** 每次落地时的 combo 均值 */
  avgCombo: number;
  /** 里程碑层贡献的分数（含其底分与 Perfect） */
  milestoneScore: number;
  fragileTimeout: boolean;
  /** 目标层 ≤ 8 的跳跃次数 / 其中失败次数（逐跳通过率口径） */
  first8Attempts: number;
  first8Misses: number;
  perfects: number;
  maxCombo: number;
  /** 回放数据（W4：客户端 trace → 服务端重放） */
  trace: string;
  truncated: boolean;
  revives: { layer: number; type: 'ad' | 'ticket' }[];
}

const MAX_LAYERS = 120;

export const PROFILES: Record<'novice' | 'normal' | 'skilled', BotProfile> = {
  // 参数按"能复现策划分层"的原则标定，见 tests/w3-sim.test.ts 的实测输出
  novice: { name: '新手', sigmaChargeMs: 55, reactMs: 220, sigmaReactMs: 90, hesitateMs: 420 },
  normal: { name: '普通', sigmaChargeMs: 39.5, reactMs: 190, sigmaReactMs: 70, hesitateMs: 300 },
  skilled: { name: '熟练', sigmaChargeMs: 28, reactMs: 150, sigmaReactMs: 55, hesitateMs: 160 },
};

/** 推进固定步长（易碎倒计时需要 16ms 粒度，否则会漏掉"蓄力中途碎裂"） */
function tickFor(session: GameSession, ms: number): void {
  let remain = Math.max(0, Math.round(ms));
  while (remain > 0 && session.phase !== 'GAMEOVER') {
    const step = Math.min(16, remain);
    session.tick(step);
    remain -= step;
  }
}

export function playRun(
  seed: number,
  profile: BotProfile,
  noiseSeed: number,
  opts: { reviveOnce?: boolean } = {},
): RunRecord {
  const tables = getTables();
  const rng = mulberry32(noiseSeed);
  const gauss = (): number => {
    const u1 = Math.max(1e-6, rng());
    const u2 = rng();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    return Math.max(-3, Math.min(3, z)); // 截断 3σ，避免一次异常值主导统计
  };

  const jumps: JumpRecord[] = [];
  let milestoneScore = 0;
  let scoreBefore = 0;
  let pendingTier: JudgeType = 'SAFE';
  let lastCharge = 0;

  const session = new GameSession(tables, seed, {
    onJudge: (res) => {
      pendingTier = res.type;
    },
    onLand: (layer) => {
      const delta = session.score.score - scoreBefore;
      scoreBefore = session.score.score;
      jumps.push({
        layer: layer.i,
        platform: layer.type,
        tier: pendingTier,
        combo: session.score.combo,
        chargeMs: lastCharge,
        scoreDelta: delta,
      });
      if (layer.type === 'milestone') milestoneScore += delta;
    },
  });

  let guard = 0;
  let first8Attempts = 0;
  let first8Misses = 0;
  // 用函数读取 phase，避免 TS 对 session.phase 做不可变收窄（tick 内部会改状态）
  const phase = (): string => session.phase;
  while (guard++ < 200 && session.layerIndex < MAX_LAYERS) {
    if (phase() === 'GAMEOVER') {
      // 复活局：验证"回放必须复现 combo 归 1 + 站位回平台中心"
      if (opts.reviveOnce && session.canRevive()) {
        session.revive('ad');
        continue;
      }
      break;
    }
    if (session.phase === 'LANDING_LOCK') {
      // 冰晶打滑：落地即按，验证输入缓冲在真实链路上不吞键
      session.press();
      let g = 0;
      while (session.phase === 'LANDING_LOCK' && g++ < 40) session.tick(16);
      if (phase() !== 'CHARGING') break;
    } else {
      // 易碎平台不做"观察停顿"，否则会人为制造 fragile_timeout
      const urge = session.pendingFragileMs !== null ? 0 : profile.hesitateMs;
      const react = Math.max(0, profile.reactMs + urge + gauss() * profile.sigmaReactMs);
      tickFor(session, react);
      if (phase() === 'GAMEOVER') break;
      session.press();
      if (phase() !== 'CHARGING') break;
    }

    const next = session.nextLayer;
    if (!next) break;
    if (next.i <= 8) first8Attempts += 1;
    const mul = tables.planetFor(next.i).airtimeMulMilli;
    const need = session.chargeTable.chargeMsForDistanceQ(next.gapQ, mul);
    const raw = need + gauss() * profile.sigmaChargeMs;
    const charge = Math.max(31, Math.min(1000, Math.round(raw))); // 31ms 避开 30ms 死区

    lastCharge = charge;
    tickFor(session, charge);
    if (phase() === 'GAMEOVER') break;
    session.release();

    let air = 0;
    while (phase() === 'JUMPING' && air++ < 80) session.tick(16);
    if (phase() === 'FALLING') {
      let fall = 0;
      while (phase() === 'FALLING' && fall++ < 80) session.tick(16);
    }
    if (phase() === 'GAMEOVER' && next.i <= 8) first8Misses += 1;
  }

  const snapshot = session.snapshot();
  const result = session.result;
  const comboSum = jumps.reduce((s, j) => s + j.combo, 0);
  return {
    seed,
    layers: result?.layers ?? snapshot.layer - 1,
    score: result?.score ?? snapshot.score,
    coin: result?.coin ?? 0,
    durationMs: result?.durationMs ?? Math.round(snapshot.runMs),
    cause: result?.cause ?? 'layer_cap',
    jumps,
    avgCombo: jumps.length ? comboSum / jumps.length : 0,
    milestoneScore,
    fragileTimeout: (result?.cause ?? '') === 'fragile_timeout',
    first8Attempts,
    first8Misses,
    perfects: jumps.filter((j) => j.tier === 'PERFECT').length,
    maxCombo: result?.maxCombo ?? snapshot.maxCombo,
    trace: result?.trace ?? '',
    truncated: result?.truncated ?? false,
    revives: result?.revives ?? [],
  };
}

export interface BatchSummary {
  profile: string;
  runs: number;
  /** 第 1–8 层逐跳成功率（跳空率的口径，与"整局活到第 9 层"分开看） */
  jumpPassRateFirst8: number;
  /** 整局活到第 9 层的比例 */
  reach9Rate: number;
  perfectRate: number;
  medianLayers: number;
  medianDurationSec: number;
  medianScore: number;
  p90Layers: number;
  avgComboMedian: number;
  riskyShare8to20: number;
  /** 第 8–20 层"窄平台上"的险/吸附占比（W3 窄平台 0.55 是否过苛的直接指标） */
  riskyShareOnNarrow8to20: number;
  fragileTimeoutRate: number;
  milestoneScoreShare: number;
  scoreP25: number;
  scoreP75: number;
}

function quantile(values: number[], q: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** 批量跑固定 seed 集合，输出 W3 验收需要的分布指标 */
export function runBatch(
  profile: BotProfile,
  runs: number,
  baseSeed = 20261226,
  noiseBase = 0x9e3779b9,
): BatchSummary {
  const records: RunRecord[] = [];
  for (let k = 0; k < runs; k++) {
    const seed = (baseSeed + k * 7919) >>> 0;
    records.push(playRun(seed, profile, (noiseBase ^ (k * 2654435761)) >>> 0));
  }

  const layers = records.map((r) => r.layers);
  const scores = records.map((r) => r.score);
  const durations = records.map((r) => r.durationMs / 1000);
  const comboAvgs = records.map((r) => r.avgCombo);

  let risky = 0;
  let inRange = 0;
  let narrowJumps = 0;
  let narrowRisky = 0;
  for (const r of records) {
    for (const j of r.jumps) {
      if (j.layer < 8 || j.layer > 20) continue;
      inRange += 1;
      if (j.tier === 'RISKY' || j.tier === 'SNAPPED') risky += 1;
      if (j.platform === 'narrow') {
        narrowJumps += 1;
        if (j.tier === 'RISKY' || j.tier === 'SNAPPED') narrowRisky += 1;
      }
    }
  }

  const totalScore = records.reduce((s, r) => s + r.score, 0);
  const totalMilestone = records.reduce((s, r) => s + r.milestoneScore, 0);
  const deaths = records.length;
  const first8Attempts = records.reduce((s, r) => s + r.first8Attempts, 0);
  const first8Misses = records.reduce((s, r) => s + r.first8Misses, 0);
  const totalJumps = records.reduce((s, r) => s + r.jumps.length, 0);
  const totalPerfects = records.reduce((s, r) => s + r.perfects, 0);

  return {
    profile: profile.name,
    runs,
    jumpPassRateFirst8: first8Attempts ? 1 - first8Misses / first8Attempts : 1,
    reach9Rate: records.filter((r) => r.layers >= 9).length / records.length,
    perfectRate: totalJumps ? totalPerfects / totalJumps : 0,
    medianLayers: quantile(layers, 0.5),
    p90Layers: quantile(layers, 0.9),
    medianDurationSec: quantile(durations, 0.5),
    medianScore: quantile(scores, 0.5),
    scoreP25: quantile(scores, 0.25),
    scoreP75: quantile(scores, 0.75),
    avgComboMedian: quantile(comboAvgs, 0.5),
    riskyShare8to20: inRange ? risky / inRange : 0,
    riskyShareOnNarrow8to20: narrowJumps ? narrowRisky / narrowJumps : 0,
    fragileTimeoutRate: records.filter((r) => r.fragileTimeout).length / deaths,
    milestoneScoreShare: totalScore ? totalMilestone / totalScore : 0,
  };
}
