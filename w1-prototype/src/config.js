/**
 * 全局配置与表数据
 * 默认值严格对齐 `design/config/` 下的策划配置表（v0.4 正式稿）：
 *   00_global_params / 01_jump_curve / 02_planet_config / 03_platform_type
 *   04_difficulty_curve / 05_combo_table / 06_score_rule
 *
 * 面板可改的项都放在 DEFAULTS 里；表数据（星球 / 难度带 / 平台类型 / 连击）保持只读，
 * 与策划 CSV 一一对应，改数值请改 CSV 后同步本文件。
 */

/** 可调参数默认值（key 与 00_global_params.csv 的 param_key 同名，便于对照） */
export const DEFAULTS = {
  // —— 蓄力与距离（2.2 / 2.3）——
  T_MAX_CHARGE_MS: 1000,     // 满蓄力时长，超过不再增长
  CHARGE_CURVE_EXP: 1.2,     // p = (t/1000)^1.2
  VX_MIN: 200,               // px/s，0% 蓄力
  VX_MAX: 1400,              // px/s，100% 蓄力
  T_AIR_MS: 700,             // 固定滞空（深海星 ×1.25）
  GRAVITY: 2400,             // px/s^2（仅用于视觉弧高，不参与落点）
  VY0: 840,                  // px/s（峰值高度 147px）

  // —— 尺寸 ——
  CHAR_W: 96,                // 角色直径（设计分辨率 750×1334）
  PLATFORM_W_BASE: 240,      // 基准平台宽度
  PLATFORM_W_MIN: 120,       // 平台宽度下限
  PLATFORM_W_MAX: 320,       // 平台宽度上限（v2.5 §1.2③）

  // —— 判定（2.4）——
  PERFECT_BAND_PX: 46,       // Perfect 半宽，实际值 × band.perfect_band_mul
  SNAP_TOL_PX: 8,            // 出界吸附容差
  LAND_FORGIVE_PX: 6,        // 视觉容错（仅表现，不进判定）
  CHARGE_DEADZONE_MS: 30,    // 小于此值松手视为误触

  // —— 间距（2.5）——
  GAP_MIN: 200,
  GAP_MAX: 860,

  // —— 计分（2.7 / 06）——
  SCORE_PER_LAYER: 10,
  PERFECT_SCORE_R: 10,
  COIN_PER_LAYER: 2,
  COIN_PER_PERFECT: 10,
  COIN_PER_GAME_CAP: 400,
  COMBO_CAP: 5.0,

  // —— 易碎与星球规则（2.9 / 02 / 00）——
  FRAGILE_DELAY_MS: 800,
  FRAGILE_GAP_CLAMP_ENABLED: true,
  FRAGILE_GAP_MAX_STD: 480,      // P01 / P02 / P04 / P06
  FRAGILE_GAP_MAX_DEEPSEA: 600,  // P03
  FRAGILE_GAP_MAX_ICE: 360,      // P05
  ICE_SLIP_LOCK_MS: 150,         // P05 落地操作锁定

  // —— 种子（3.4）——
  ALGO_VER: 1,
  DAILY_SALT: 'HOP_PLANET_W1_DEMO_SALT', // 原型用固定盐；正式环境由服务端保密下发

  // —— 原型开关（非策划参数）——
  PLANET_RULES: true,        // 星球特殊规则（深海滞空 ×1.25 / 冰晶打滑）
  DEBUG: true,               // 判定调试器
  ASSIST: true,              // 蓄力完美区刻度 + 地面落点辅助
  SFX: true,                 // 程序化音效
  HAPTIC: true,              // 震动（浏览器支持时）
};

/**
 * 连击里程碑（喜爱度规划 §4.2：5/10/20/30/50 连给高光反馈）
 * 只影响表现层（大字弹字 / 分级震屏 / 专属音效），不改判定与计分。
 */
export const COMBO_MILESTONES = [5, 10, 20, 30, 50];

/**
 * 星球表（02_planet_config.csv）
 * layerInPlanet 由生成器负责，gapGrowth 是"星球内每层 +5%~6%"
 */
export const PLANETS = [
  { id: 'P01', name: '苔原星', from: 1,   to: 10,  gravityMul: 1.0,  airtimeMul: 1.0,  gapBase: 300, gapJitter: 60, gapGrowth: 0.050, widthMul: 1.00, fragileGapMax: 480, color: '#3FBF8F', slipLock: 0 },
  { id: 'P02', name: '熔岩星', from: 11,  to: 20,  gravityMul: 1.0,  airtimeMul: 1.0,  gapBase: 340, gapJitter: 70, gapGrowth: 0.045, widthMul: 1.00, fragileGapMax: 480, color: '#E8663C', slipLock: 0 },
  { id: 'P03', name: '深海星', from: 21,  to: 30,  gravityMul: 0.8,  airtimeMul: 1.25, gapBase: 380, gapJitter: 60, gapGrowth: 0.050, widthMul: 1.05, fragileGapMax: 600, color: '#2A6FD6', slipLock: 0 },
  { id: 'P04', name: '霓虹星', from: 31,  to: 40,  gravityMul: 1.0,  airtimeMul: 1.0,  gapBase: 370, gapJitter: 75, gapGrowth: 0.055, widthMul: 0.95, fragileGapMax: 480, color: '#B14FE0', slipLock: 0 },
  { id: 'P05', name: '冰晶星', from: 41,  to: 50,  gravityMul: 1.0,  airtimeMul: 1.0,  gapBase: 390, gapJitter: 70, gapGrowth: 0.055, widthMul: 1.00, fragileGapMax: 360, color: '#5FCBE8', slipLock: 150 },
  { id: 'P06', name: '虚空星', from: 51,  to: 9999, gravityMul: 1.0, airtimeMul: 1.0,  gapBase: 430, gapJitter: 70, gapGrowth: 0.060, widthMul: 0.95, fragileGapMax: 480, color: '#2B2B33', slipLock: 0 },
];

/** 难度带表（04_difficulty_curve.csv） */
export const BANDS = [
  { id: 'B01', from: 1,   to: 3,   normalW: 100, narrowW: 0,  fragileW: 0,  gapScale: 0.85, widthScale: 1.15, perfectMul: 1.4,  breatherEvery: 0, hardStreakLimit: 0 },
  { id: 'B02', from: 4,   to: 7,   normalW: 100, narrowW: 0,  fragileW: 0,  gapScale: 0.95, widthScale: 1.05, perfectMul: 1.2,  breatherEvery: 0, hardStreakLimit: 0 },
  { id: 'B03', from: 8,   to: 10,  normalW: 78,  narrowW: 22, fragileW: 0,  gapScale: 1.00, widthScale: 1.00, perfectMul: 1.0,  breatherEvery: 0, hardStreakLimit: 0 },
  { id: 'B04', from: 11,  to: 17,  normalW: 70,  narrowW: 30, fragileW: 0,  gapScale: 1.00, widthScale: 1.00, perfectMul: 1.0,  breatherEvery: 4, hardStreakLimit: 3 },
  { id: 'B05', from: 18,  to: 20,  normalW: 60,  narrowW: 30, fragileW: 10, gapScale: 1.02, widthScale: 1.00, perfectMul: 1.0,  breatherEvery: 4, hardStreakLimit: 3 },
  { id: 'B06', from: 21,  to: 25,  normalW: 55,  narrowW: 28, fragileW: 17, gapScale: 1.00, widthScale: 1.00, perfectMul: 1.0,  breatherEvery: 4, hardStreakLimit: 3 },
  { id: 'B07', from: 26,  to: 30,  normalW: 48,  narrowW: 30, fragileW: 22, gapScale: 1.05, widthScale: 0.98, perfectMul: 1.0,  breatherEvery: 4, hardStreakLimit: 3 },
  { id: 'B08', from: 31,  to: 35,  normalW: 45,  narrowW: 28, fragileW: 27, gapScale: 1.05, widthScale: 0.98, perfectMul: 1.0,  breatherEvery: 4, hardStreakLimit: 3 },
  { id: 'B09', from: 36,  to: 40,  normalW: 40,  narrowW: 30, fragileW: 30, gapScale: 1.10, widthScale: 0.96, perfectMul: 1.0,  breatherEvery: 5, hardStreakLimit: 3 },
  { id: 'B10', from: 41,  to: 45,  normalW: 42,  narrowW: 28, fragileW: 30, gapScale: 1.00, widthScale: 1.00, perfectMul: 1.0,  breatherEvery: 4, hardStreakLimit: 3 },
  { id: 'B11', from: 46,  to: 50,  normalW: 38,  narrowW: 28, fragileW: 34, gapScale: 1.05, widthScale: 0.98, perfectMul: 1.0,  breatherEvery: 4, hardStreakLimit: 3 },
  { id: 'B12', from: 51,  to: 60,  normalW: 34,  narrowW: 30, fragileW: 36, gapScale: 1.05, widthScale: 0.96, perfectMul: 0.95, breatherEvery: 5, hardStreakLimit: 3 },
  { id: 'B13', from: 61,  to: 9999, normalW: 30, narrowW: 30, fragileW: 40, gapScale: 1.12, widthScale: 0.94, perfectMul: 0.95, breatherEvery: 5, hardStreakLimit: 3 },
];

/** 平台类型（03_platform_type.csv，MVP 仅 4 种） */
export const PLATFORM_TYPES = {
  normal:    { name: '普通', widthMul: 1.00, score: 0,  coin: 0,  color: null },
  narrow:    { name: '窄',   widthMul: 0.55, score: 5,  coin: 2,  color: '#9fdcff' },
  fragile:   { name: '易碎', widthMul: 1.00, score: 15, coin: 8,  color: '#ffb04a' },
  milestone: { name: '里程碑', widthMul: 1.20, score: 50, coin: 30, color: '#FFD75F' },
};

/** 连击倍率表（05_combo_table.csv），下标 = 连击次数 - 1 */
export const COMBO_TABLE = [
  { streak: 1, mult: 1.0, score: 10, color: '#FFFFFF', pitch: 1.00 },
  { streak: 2, mult: 1.3, score: 13, color: '#B9F0D0', pitch: 1.06 },
  { streak: 3, mult: 1.6, score: 16, color: '#8FE3B4', pitch: 1.12 },
  { streak: 4, mult: 2.0, score: 20, color: '#5FD08A', pitch: 1.18 },
  { streak: 5, mult: 2.5, score: 25, color: '#FFD75F', pitch: 1.24 },
  { streak: 6, mult: 3.0, score: 30, color: '#FFB03A', pitch: 1.30 },
  { streak: 7, mult: 4.0, score: 40, color: '#FF7A3A', pitch: 1.36 },
  { streak: 8, mult: 5.0, score: 50, color: '#FF4D4D', pitch: 1.42 },
];

/** 按层号查星球 */
export function planetFor(layer) {
  for (const p of PLANETS) if (layer >= p.from && layer <= p.to) return p;
  return PLANETS[PLANETS.length - 1];
}

/** 按层号查难度带 */
export function bandFor(layer) {
  for (const b of BANDS) if (layer >= b.from && layer <= b.to) return b;
  return BANDS[BANDS.length - 1];
}

/** 是否星球首层（11 / 21 / 31 / 41 / 51，强制普通 + 宽 ×1.2） */
export function isPlanetFirstLayer(layer) {
  return layer !== 1 && planetFor(layer).from === layer;
}

/** 易碎层出向 gap 上限：按"上一层所属星球"取值（配置 480 / 600 / 360） */
export function fragileGapMaxFor(planetId, cfg) {
  if (planetId === 'P03') return cfg.FRAGILE_GAP_MAX_DEEPSEA;
  if (planetId === 'P05') return cfg.FRAGILE_GAP_MAX_ICE;
  return cfg.FRAGILE_GAP_MAX_STD;
}

/** 按 band 权重抽类型：普通 → 窄 → 易碎 的累积分布；r ∈ [0,1) */
export function pickTypeByWeight(band, r) {
  const total = band.normalW + band.narrowW + band.fragileW;
  const acc = r * total;
  if (acc < band.normalW) return 'normal';
  if (acc < band.normalW + band.narrowW) return 'narrow';
  return 'fragile';
}
