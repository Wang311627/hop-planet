/**
 * 平台生成器（技术方案 v2.5 §4.2，策划 v0.4 §3.1）
 *
 * 三条不可破坏的纪律：
 *  1) 每层固定消费 6 个随机数，顺序 dir / gap / width / type / paramA / paramB；
 *  2) 硬性覆盖优先级写死：里程碑 > 星球首层 > 前 3 层 > 连难限制 > 易碎后普通 > band 权重；
 *  3) 易碎"出向"夹距发生在随机数抽完之后，不改变消费次数。
 *
 * 客户端与服务端回放共用本文件（shared 真源）。
 */

import { clamp } from './charge.js';
import { Q, UNIT_MICRO, unitQ } from './tables.js';
import { mulberry32 } from './rng.js';

export const WINDOW_SIZE = 40;
export const LOOKAHEAD_LAYERS = 12;

/** 平台基准宽度上限（v2.5 §1.2③：320px） */
const PLATFORM_W_MAX_PX = 320;

export class PlatformGenerator {
  constructor(seed, tables, opts = {}) {
    this.seed = seed >>> 0;
    this.tables = tables;
    this.keepAll = opts.keepAll ?? false;
    this.rngConsumed = 0;
    this.layers = [];
    this.windowStart = 1;
    this.hardStreak = 0;
    this.rng = mulberry32(this.seed);
    this.layers.push(this.makeStartLayer());
  }

  get lastIndex() {
    return this.windowStart + this.layers.length - 1;
  }

  get windowStartIndex() {
    return this.windowStart;
  }

  getLayer(i) {
    if (i < this.windowStart || i > this.lastIndex) return undefined;
    return this.layers[i - this.windowStart];
  }

  /** 保证 playerLayer + 前瞻 已生成；并按窗口丢弃旧层（rng 不回退） */
  ensureWindow(playerLayer) {
    while (this.lastIndex < playerLayer + LOOKAHEAD_LAYERS) this.append();
    if (this.keepAll) return;
    while (this.layers.length > WINDOW_SIZE && playerLayer - this.windowStart > 20) {
      this.layers.shift();
      this.windowStart++;
    }
  }

  generateTo(n) {
    this.ensureWindow(n - LOOKAHEAD_LAYERS);
    const layer = this.getLayer(n);
    if (!layer) throw new Error(`生成失败：第 ${n} 层不在窗口内`);
    return layer;
  }

  appendLayers(n) {
    for (let k = 0; k < n; k++) this.append();
  }

  makeStartLayer() {
    const band = this.tables.bandFor(1);
    const planet = this.tables.planetFor(1);
    const baseQ = this.tables.num('PLATFORM_W_BASE') * Q;
    return {
      i: 1,
      dirDeg: 0,
      gapQ: 0,
      widthQ: Math.round((baseQ * 1150) / 1000),
      type: 'normal',
      paramAQ: 0,
      paramBQ: 0,
      xQ: 0,
      yQ: 0,
      planetId: planet.id,
      bandId: band.id,
      perfectBandMulMilli: band.perfectBandMulMilli,
    };
  }

  append() {
    const i = this.lastIndex + 1;
    const band = this.tables.bandFor(i);
    const planet = this.tables.planetFor(i);
    const prev = this.layers[this.layers.length - 1];

    const rDir = this.next();
    const rGap = this.next();
    this.next(); // rWidth：本版宽度不做 ±6px 抖动，但必须消费
    const rType = this.next();
    const paramA = this.next();
    const paramB = this.next();

    const dirDeg = rDir < 0.5 ? -55 : 55;
    const layerInPlanet = i - planet.from;

    let gapBaseQ = planet.gapBaseQ;
    if (planet.id === 'P06' && i >= 51) {
      const cycle = Math.floor((i - 51) / 10);
      gapBaseQ = Math.round(Math.min(430 + 12 * cycle, 560) * Q);
    }
    const scaledQ = Math.round((gapBaseQ * band.gapScaleMilli) / 1000);
    const growthMilli = 1000 + planet.gapGrowthMilli * layerInPlanet;
    let gapQ = Math.round((scaledQ * growthMilli) / 1000) + Math.round((rGap * 2 - 1) * planet.gapJitterQ);
    gapQ = this.clampGap(gapQ);

    if (prev.type === 'fragile' && this.tables.bool('FRAGILE_GAP_CLAMP_ENABLED')) {
      const maxQ = this.tables.planetFor(prev.i).fragileGapMaxQ;
      gapQ = this.clampGap(Math.min(gapQ, maxQ));
    }

    const type = this.pickType(i, band, rType, prev.type);

    const typeInfo = this.tables.platformType(type);
    let widthQ = Math.round((this.tables.num('PLATFORM_W_BASE') * Q * planet.widthMulMilli) / 1000);
    widthQ = Math.round((widthQ * band.widthScaleMilli) / 1000);
    widthQ = Math.round((widthQ * typeInfo.widthMulMilli) / 1000);
    if (type === 'normal' && this.tables.isPlanetFirstLayer(i)) widthQ = Math.round((widthQ * 1200) / 1000);
    widthQ = Math.round(clamp(widthQ, this.tables.num('PLATFORM_W_MIN') * Q, PLATFORM_W_MAX_PX * Q));

    const u = unitQ(dirDeg);
    const xQ = prev.xQ + Math.round((gapQ * u.x) / UNIT_MICRO);
    const yQ = prev.yQ + Math.round((gapQ * u.y) / UNIT_MICRO);

    if (type === 'narrow' || type === 'fragile') this.hardStreak += 1;
    else this.hardStreak = 0;

    this.layers.push({
      i,
      dirDeg,
      gapQ,
      widthQ,
      type,
      paramAQ: Math.round(paramA * 1_000_000),
      paramBQ: Math.round(paramB * 1_000_000),
      xQ,
      yQ,
      planetId: planet.id,
      bandId: band.id,
      perfectBandMulMilli: band.perfectBandMulMilli,
    });
  }

  pickTypeByWeight(band, r) {
    const total = band.normalW + band.narrowW + band.fragileW;
    let acc = Math.floor(r * total);
    if (acc < band.narrowW) return 'narrow';
    acc -= band.narrowW;
    if (acc < band.fragileW) return 'fragile';
    return 'normal';
  }

  pickType(i, band, r, prevType) {
    let type = this.pickTypeByWeight(band, r);
    if (i % 5 === 0) return 'milestone';
    if (this.tables.isPlanetFirstLayer(i)) return 'normal';
    if (i <= 3) return 'normal';
    if (band.hardStreakLimit > 0 && this.hardStreak >= band.hardStreakLimit) return 'normal';
    if (prevType === 'fragile') return 'normal';
    if (i <= 7) return 'normal';
    if (i <= 17 && type === 'fragile') return 'normal';
    return type;
  }

  clampGap(gapQ) {
    return Math.round(clamp(gapQ, this.tables.num('GAP_MIN') * Q, this.tables.num('GAP_MAX') * Q));
  }

  next() {
    this.rngConsumed++;
    return this.rng();
  }
}

/** 便捷：生成前 n 层完整序列（单测 / 回放校验用，不做窗口裁剪） */
export function generateLayers(seed, tables, n) {
  const gen = new PlatformGenerator(seed, tables, { keepAll: true });
  gen.ensureWindow(n - LOOKAHEAD_LAYERS);
  const out = [];
  for (let i = 1; i <= n; i++) {
    const layer = gen.getLayer(i);
    if (!layer) throw new Error(`第 ${i} 层缺失`);
    out.push(layer);
  }
  return out;
}
