/**
 * 核心数据类型（引擎无关）
 *
 * 坐标系约定（技术方案 v2.5 §1.4）：
 *  - 逻辑平面：x 向右、y 向上，单位"毫寸"（Q = 1/1000 px），全程整数。
 *  - dirDeg：相对正上方的偏转角，取值 0 / +55 / -55（生成器给出，渲染与判定共用）。
 *  - 判定用平台局部坐标：沿跳跃方向的偏移量即 errQ。
 */

export type PlatformTypeId = 'normal' | 'narrow' | 'fragile' | 'milestone';

export type JudgeType = 'PERFECT' | 'SAFE' | 'RISKY' | 'SNAPPED' | 'MISS';

/** 运行期一层的全部数据；同 seed 必须逐字节一致 */
export interface Layer {
  /** 层号，从 1 开始 */
  i: number;
  /** 相对正上方的偏转角（0 / ±55） */
  dirDeg: number;
  /** 与上一层中心距（毫寸） */
  gapQ: number;
  /** 平台宽度（毫寸） */
  widthQ: number;
  type: PlatformTypeId;
  /** 第 5 个随机数（易碎抖动相位，MVP 未用但必须消费并留存） */
  paramAQ: number;
  /** 第 6 个随机数（预留移动/弹性） */
  paramBQ: number;
  /** 逻辑平面中心（毫寸） */
  xQ: number;
  yQ: number;
  planetId: string;
  bandId: string;
  /** Perfect 半宽乘子（毫，1.4 → 1400） */
  perfectBandMulMilli: number;
}

/** 星球（由 02_planet_config 量化而来） */
export interface PlanetInfo {
  id: string;
  name: string;
  from: number;
  to: number;
  gravityMulMilli: number;
  airtimeMulMilli: number;
  gapBaseQ: number;
  gapJitterQ: number;
  gapGrowthMilli: number;
  widthMulMilli: number;
  fragileGapMaxQ: number;
  themeColor: string;
  /** 落地操作锁定（冰晶星 150ms，其余 0） */
  slipLockMs: number;
}

/** 难度带（04_difficulty_curve） */
export interface BandInfo {
  id: string;
  from: number;
  to: number;
  normalW: number;
  narrowW: number;
  fragileW: number;
  /** 毫（1000 = 1.0） */
  gapScaleMilli: number;
  widthScaleMilli: number;
  perfectBandMulMilli: number;
  hardStreakLimit: number;
}

export interface JudgeResult {
  type: JudgeType;
  /** 落点沿跳跃方向的偏移（毫寸，正=过冲，负=不足） */
  errQ: number;
  /** 吸附后的实际偏移（仅 SNAPPED 有效） */
  snappedErrQ?: number;
  /** 未吸附的原始落点（毫寸，逻辑平面） */
  landingXQ: number;
  landingYQ: number;
}

export interface SessionSnapshot {
  phase: 'IDLE' | 'CHARGING' | 'JUMPING' | 'LANDING_LOCK' | 'FALLING' | 'GAMEOVER';
  layer: number;
  score: number;
  combo: number;
  maxCombo: number;
  perfects: number;
  coin: number;
  chargeMs: number;
  chargeP: number;
  planetId: string;
  planetName: string;
  bandId: string;
  fragileRemainMs: number | null;
  runMs: number;
}
