/**
 * 配置表加载与量化（技术方案 v2.5 §5.1 / §5.2）
 *
 * 唯一真源 = config/csv/*.csv（构建期 tools/build-configs.mjs 转 JSON）。
 * 这里不再写任何业务常量，只做三件事：
 *   1) 把 px 常量量化成毫寸整数（Q = 1/1000 px）；
 *   2) 提供按层号查 band / planet；
 *   3) 启动期断言 tb_charge 的首尾与单调性（防止导出截断）。
 */

import tbGlobalRaw from '../assets/configs/tb_global.json';
import tbPlanetRaw from '../assets/configs/tb_planet.json';
import tbPlatformRaw from '../assets/configs/tb_platform.json';
import tbDifficultyRaw from '../assets/configs/tb_difficulty.json';
import tbComboRaw from '../assets/configs/tb_combo.json';
import tbScoreRaw from '../assets/configs/tb_score.json';
import tbChargeRaw from '../assets/configs/tb_charge.json';
import type { BandInfo, PlanetInfo, PlatformTypeId } from './types';

/** 1px = 1000 毫寸 */
export const Q = 1000;

interface GlobalRow {
  param_key: string;
  value: number | string;
  unit: string;
  desc: string;
}

export interface PlatformTypeInfo {
  id: PlatformTypeId;
  name: string;
  widthMulMilli: number;
  scoreBonus: number;
  coinBonus: number;
  spawnFromLayer: number;
  mvpEnabled: boolean;
  colorHint: string;
  paramA: number;
  paramB: number;
}

export interface ComboInfo {
  streak: number;
  multiplierMilli: number;
  perfectScore: number;
  uiColor: string;
  sfxPitchMilli: number;
  screenEffect: string;
}

export class Tables {
  readonly global = new Map<string, number | string>();
  readonly planets: PlanetInfo[] = [];
  readonly bands: BandInfo[] = [];
  readonly platformTypes = new Map<PlatformTypeId, PlatformTypeInfo>();
  readonly combo: ComboInfo[] = [];
  readonly score = new Map<string, number | string>();
  readonly charge: Int32Array;

  constructor() {
    for (const row of Object.values(tbGlobalRaw) as GlobalRow[]) this.global.set(row.param_key, row.value);
    for (const row of Object.values(tbScoreRaw) as { rule_key: string; value: number | string }[]) {
      this.score.set(row.rule_key, row.value);
    }

    const slipLockMs = this.num('ICE_SLIP_LOCK_MS');
    for (const p of tbPlanetRaw as Record<string, number | string>[]) {
      this.planets.push({
        id: String(p.planet_id),
        name: String(p.name),
        from: Number(p.layer_min),
        to: Number(p.layer_max),
        gravityMulMilli: Math.round(Number(p.gravity_mul) * 1000),
        airtimeMulMilli: Math.round(Number(p.airtime_mul) * 1000),
        gapBaseQ: Math.round(Number(p.gap_base_px) * Q),
        gapJitterQ: Math.round(Number(p.gap_jitter_px) * Q),
        gapGrowthMilli: Math.round(Number(p.gap_growth_per_layer) * 1000),
        widthMulMilli: Math.round(Number(p.width_mul) * 1000),
        fragileGapMaxQ: Math.round(Number(p.fragile_gap_max_px) * Q),
        themeColor: String(p.theme_color),
        // 冰晶星落地 150ms 打滑（02 表 special_rule），其余星球无锁定
        slipLockMs: String(p.planet_id) === 'P05' ? slipLockMs : 0,
      });
    }

    for (const b of tbDifficultyRaw as Record<string, number | string>[]) {
      this.bands.push({
        id: String(b.band_id),
        from: Number(b.layer_min),
        to: Number(b.layer_max),
        normalW: Number(b.normal_w),
        narrowW: Number(b.narrow_w),
        fragileW: Number(b.fragile_w),
        gapScaleMilli: Math.round(Number(b.gap_scale) * 1000),
        widthScaleMilli: Math.round(Number(b.width_scale) * 1000),
        perfectBandMulMilli: Math.round(Number(b.perfect_band_mul) * 1000),
        hardStreakLimit: Number(b.hard_streak_limit),
      });
    }

    for (const t of tbPlatformRaw as Record<string, number | string>[]) {
      const id = String(t.type_id) as PlatformTypeId;
      this.platformTypes.set(id, {
        id,
        name: String(t.name),
        widthMulMilli: Math.round(Number(t.width_mul) * 1000),
        scoreBonus: Number(t.score_bonus),
        coinBonus: Number(t.coin_bonus),
        spawnFromLayer: Number(t.spawn_from_layer),
        mvpEnabled: Number(t.mvp_enabled) === 1,
        colorHint: String(t.color_hint),
        paramA: Number(t.param_a),
        paramB: Number(t.param_b),
      });
    }

    for (const c of tbComboRaw as Record<string, number | string>[]) {
      this.combo.push({
        streak: Number(c.perfect_streak),
        multiplierMilli: Math.round(Number(c.multiplier) * 1000),
        perfectScore: Number(c.perfect_score),
        uiColor: String(c.ui_color),
        sfxPitchMilli: Math.round(Number(c.sfx_pitch) * 1000),
        screenEffect: String(c.screen_effect),
      });
    }

    this.charge = Int32Array.from(tbChargeRaw as number[]);
    this.assertChargeTable();
  }

  num(key: string): number {
    const v = this.global.get(key);
    if (typeof v === 'number') return v;
    const n = Number(v);
    if (!Number.isFinite(n)) throw new Error(`缺少全局参数 ${key}`);
    return n;
  }

  bool(key: string): boolean {
    return this.num(key) === 1;
  }

  rule(key: string): number {
    const v = this.score.get(key);
    const n = Number(v);
    if (!Number.isFinite(n)) throw new Error(`缺少计分规则 ${key}`);
    return n;
  }

  /** 按层号取星球（51 层后 P06 循环） */
  planetFor(layer: number): PlanetInfo {
    for (const p of this.planets) {
      if (layer >= p.from && layer <= p.to) return p;
    }
    return this.planets[this.planets.length - 1];
  }

  /** 按层号取难度带 */
  bandFor(layer: number): BandInfo {
    for (const b of this.bands) {
      if (layer >= b.from && layer <= b.to) return b;
    }
    return this.bands[this.bands.length - 1];
  }

  /** 星球首层（11 / 21 / 31 / 41 / 51 …） */
  isPlanetFirstLayer(layer: number): boolean {
    const planet = this.planetFor(layer);
    return layer === planet.from && layer > 1;
  }

  platformType(id: PlatformTypeId): PlatformTypeInfo {
    const t = this.platformTypes.get(id);
    if (!t) throw new Error(`未知平台类型 ${id}`);
    return t;
  }

  /** 启动期一致性断言（§5.2） */
  private assertChargeTable(): void {
    if (this.charge.length !== 1001) throw new Error(`tb_charge 长度应为 1001，实际 ${this.charge.length}`);
    if (this.charge[0] !== 140_000 || this.charge[1000] !== 980_000) {
      throw new Error(`tb_charge 首尾错误：${this.charge[0]} / ${this.charge[1000]}`);
    }
    for (let i = 1; i < this.charge.length; i++) {
      if (!(this.charge[i] > this.charge[i - 1])) throw new Error(`tb_charge 非单调递增：${i}`);
    }
  }
}

let cached: Tables | null = null;

/** 单例（表只读，可安全复用） */
export function getTables(): Tables {
  if (!cached) cached = new Tables();
  return cached;
}

/** 单位向量以"微"存储（sin55 = 819152 ≈ 0.819152 × 1e6），乘算后除以 UNIT_MICRO */
export const UNIT_MICRO = 1_000_000;

/** 单位向量（微）：dir = 0 / ±55，sin/cos 预先固化为整数常量，避免跨端三角差异 */
export const UNIT_Q: Record<number, { x: number; y: number }> = {
  0: { x: 0, y: 1_000_000 },
  [-55]: { x: -819152, y: 573576 },
  [55]: { x: 819152, y: 573576 },
};

export function unitQ(dirDeg: number): { x: number; y: number } {
  const u = UNIT_Q[dirDeg];
  if (!u) throw new Error(`非法方向 ${dirDeg}`);
  return u;
}
