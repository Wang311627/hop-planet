/**
 * 平台生成器（策划 v0.4 §3.1 / 技术方案 §4.2）
 *
 * 关键纪律：
 *  1) 每层固定消费 6 个随机数，顺序 dir / gap / width / type / paramA / paramB，
 *     禁止按需抽取（同种子可复现的前提）。
 *  2) 硬性覆盖顺序：里程碑 > 星球首层 > 前 3 层 > 连难限制 > 易碎后普通 > band 权重。
 *  3) 易碎层"出向"夹距：生成第 i 层时若第 i-1 层是易碎，gap(i) 再夹到
 *     上一层所属星球的 fragile_gap_max_px（480 / 600 / 360）。
 *     夹距在随机数抽完之后执行，不改变消费次数。
 *  4) 教学层不重复叠乘：前 3 层的 gap×0.85 / width×1.15 已写在 B01 的
 *     gap_scale / width_scale 里（配置表即真源），代码只做"强制普通"的类型覆盖，
 *     否则会变成 0.85×0.85，与文档 §2.5 推导出的 P01 间距区间 200–495px 不符。
 */

import { clamp } from './charge.js';
import {
  PLATFORM_TYPES,
  bandFor,
  planetFor,
  isPlanetFirstLayer,
  fragileGapMaxFor,
  pickTypeByWeight,
} from './config.js';
import { mulberry32 } from './rng.js';

export class Generator {
  /**
   * @param {number} seed  u32 种子
   * @param {object} cfg   全局参数（生成期读取，改动只影响尚未生成的层）
   */
  constructor(seed, cfg) {
    this.seed = seed >>> 0;
    this.cfg = cfg;
    this.rng = mulberry32(this.seed);
    this.layers = [];
    this.hardStreak = 0;
    this._pushStartPlatform();
  }

  /** 起始平台（层 1，不消费随机数） */
  _pushStartPlatform() {
    const cfg = this.cfg;
    const planet = planetFor(1);
    const band = bandFor(1);
    this.layers.push({
      i: 1,
      dirDeg: 0,
      gap: 0,
      width: Math.min(cfg.PLATFORM_W_MAX, cfg.PLATFORM_W_BASE * 1.15),
      type: 'normal',
      x: 0,
      y: 0,
      paramA: 0,
      paramB: 0,
      planet,
      band,
      perfectMul: band.perfectMul,
    });
  }

  /** 保证至少生成到第 layerCount 层（含） */
  ensure(layerCount) {
    while (this.layers.length < layerCount) this._genNext();
  }

  _genNext() {
    const i = this.layers.length + 1;
    const cfg = this.cfg;
    const band = bandFor(i);
    const planet = planetFor(i);
    const prev = this.layers[this.layers.length - 1];

    // —— 1) 固定 6 次随机数（rWidth 本版未用于宽度抖动，但必须消费）——
    const rDir = this.rng();
    const rGap = this.rng();
    const rWidth = this.rng(); // eslint-disable-line no-unused-vars
    const rType = this.rng();
    const paramA = this.rng();
    const paramB = this.rng();

    const dirDeg = rDir < 0.5 ? -55 : 55;
    const layerInPlanet = i - planet.from;

    // —— 2) 间距：planet × band × 星球内增长 + 抖动 ——
    let gap = planet.gapBase * band.gapScale * (1 + planet.gapGrowth * layerInPlanet)
            + (rGap * 2 - 1) * planet.gapJitter;
    gap = clamp(gap, cfg.GAP_MIN, cfg.GAP_MAX);

    // —— 3) 易碎"出向"夹距（v0.4 §2.9）：夹的是 gap(i+1)，用上一层星球的上限 ——
    if (prev.type === 'fragile' && cfg.FRAGILE_GAP_CLAMP_ENABLED) {
      gap = clamp(Math.min(gap, fragileGapMaxFor(prev.planet.id, cfg)), cfg.GAP_MIN, cfg.GAP_MAX);
    }

    // —— 4) 类型：band 权重 + 硬性覆盖 ——
    let type = pickTypeByWeight(band, rType);
    if (i % 5 === 0) {
      // 里程碑优先级最高（每 5 层强制，金色喘息点）
      type = 'milestone';
    } else {
      if (i <= 3) type = 'normal';                 // 教学：前 3 跳必普通
      if (i <= 7) type = 'normal';                 // 层 8 前无窄平台
      else if (i <= 17 && type === 'fragile') type = 'normal'; // 层 18 前无易碎
      if (isPlanetFirstLayer(i)) type = 'normal';   // 星球首层换挡缓冲
      if (prev.type === 'fragile') type = 'normal'; // 易碎后必普通，防"落地即碎"
      if (band.hardStreakLimit > 0 && this.hardStreak >= band.hardStreakLimit) {
        type = 'normal';                            // 连难 ≤ 3
      }
    }

    // —— 5) 宽度：基准 × 星球 × band × 类型（教学乘子已在 band 内）——
    let width = cfg.PLATFORM_W_BASE * planet.widthMul * band.widthScale * PLATFORM_TYPES[type].widthMul;
    if (type === 'normal' && isPlanetFirstLayer(i)) width *= 1.2;
    width = clamp(width, cfg.PLATFORM_W_MIN, cfg.PLATFORM_W_MAX);

    // —— 6) 逻辑平面落位（相对正上方 ±55°）——
    const rad = (dirDeg * Math.PI) / 180;
    const x = prev.x + gap * Math.sin(rad);
    const y = prev.y + gap * Math.cos(rad);

    // 连难计数（窄 / 易碎 记为"难"）
    if (type === 'narrow' || type === 'fragile') this.hardStreak += 1;
    else this.hardStreak = 0;

    this.layers.push({
      i, dirDeg, gap, width, type, x, y, paramA, paramB,
      planet, band, perfectMul: band.perfectMul,
    });
  }
}
