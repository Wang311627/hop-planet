/**
 * 平台生成器（技术方案 v2.5 §4.2，策划 v0.4 §3.1）
 *
 * 三条不可破坏的纪律：
 *  1) 每层固定消费 6 个随机数，顺序 dir / gap / width / type / paramA / paramB，
 *     第 3、5、6 位当前未使用也必须消费（跳着抽会让后续层整体错位）。
 *  2) 硬性覆盖优先级写死：里程碑 > 星球首层 > 前 3 层 > 连难限制 > 易碎后普通 > band 权重。
 *  3) 易碎"出向"夹距：生成第 i 层时若第 i-1 层是易碎，gap(i) 再夹到
 *     上一层所属星球的 fragile_gap_max_px；夹距发生在随机数抽完之后，不改变消费次数。
 *
 * 窗口：数据 40 层、前瞻 12 层，rng 单调推进永不回退（丢旧层只丢数据）。
 */

import { clamp } from './charge';
import { Q, UNIT_MICRO, unitQ, type Tables } from './tables';
import { mulberry32 } from './rng';
import type { BandInfo, Layer, PlatformTypeId } from './types';

export const WINDOW_SIZE = 40;
export const LOOKAHEAD_LAYERS = 12;

/** 平台基准宽度上限（v2.5 §1.2③：320px；配置表未收录，属渲染/生成通用约束） */
const PLATFORM_W_MAX_PX = 320;

export interface GeneratorOptions {
  /** 单测用：保留全部层，不做 40 层窗口裁剪 */
  keepAll?: boolean;
}

export class PlatformGenerator {
  readonly seed: number;
  /** 已消费的随机数个数（单测断言：前 10 层 = 60 个） */
  rngConsumed = 0;

  private readonly rng: () => number;
  private readonly layers: Layer[] = [];
  private readonly tables: Tables;
  private readonly keepAll: boolean;
  private windowStart = 1;
  private hardStreak = 0;

  constructor(seed: number, tables: Tables, opts: GeneratorOptions = {}) {
    this.seed = seed >>> 0;
    this.tables = tables;
    this.keepAll = opts.keepAll ?? false;
    this.rng = mulberry32(this.seed);
    this.layers.push(this.makeStartLayer());
  }

  /** 当前已生成到的层号 */
  get lastIndex(): number {
    return this.windowStart + this.layers.length - 1;
  }

  get windowStartIndex(): number {
    return this.windowStart;
  }

  getLayer(i: number): Layer | undefined {
    if (i < this.windowStart || i > this.lastIndex) return undefined;
    return this.layers[i - this.windowStart];
  }

  /** 保证 playerLayer + 前瞻 已生成；并按窗口丢弃旧层（rng 不回退） */
  ensureWindow(playerLayer: number): void {
    while (this.lastIndex < playerLayer + LOOKAHEAD_LAYERS) this.append();
    if (this.keepAll) return;
    while (this.layers.length > WINDOW_SIZE && playerLayer - this.windowStart > 20) {
      this.layers.shift();
      this.windowStart++;
    }
  }

  /** 连续生成到第 n 层（含），返回第 n 层 */
  generateTo(n: number): Layer {
    this.ensureWindow(n - LOOKAHEAD_LAYERS);
    const layer = this.getLayer(n);
    if (!layer) throw new Error(`生成失败：第 ${n} 层不在窗口内`);
    return layer;
  }

  /** 追加 n 层（单测 / 工具用；不受前瞻影响，便于核对随机数消费次数） */
  appendLayers(n: number): void {
    for (let k = 0; k < n; k++) this.append();
  }

  /** 起始平台（第 1 层，不消费随机数） */
  private makeStartLayer(): Layer {
    const band = this.tables.bandFor(1);
    const planet = this.tables.planetFor(1);
    const baseQ = this.tables.num('PLATFORM_W_BASE') * Q;
    return {
      i: 1,
      dirDeg: 0,
      gapQ: 0,
      // 教学首台宽度 ×1.15（B01 的 width_scale 已含 1.15，这里仅取基准放大，避免二次叠乘）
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

  private append(): void {
    const i = this.lastIndex + 1;
    const band = this.tables.bandFor(i);
    const planet = this.tables.planetFor(i);
    const prev = this.layers[this.layers.length - 1];

    // —— 1) 固定 6 次随机数，顺序不可变 ——
    const rDir = this.next();
    const rGap = this.next();
    this.next(); // rWidth：本版宽度不做 ±6px 抖动，但必须消费
    const rType = this.next();
    const paramA = this.next();
    const paramB = this.next();

    const dirDeg = rDir < 0.5 ? -55 : 55;
    const layerInPlanet = i - planet.from;

    // —— 2) 间距：星球基准 × band 缩放 × 星球内增长 + 抖动 ——
    let gapBaseQ = planet.gapBaseQ;
    if (planet.id === 'P06' && i >= 51) {
      // 虚空循环区：每满 10 层 cycle+1，gap_base = min(430 + 12×cycle, 560)（策划 §3.3）
      const cycle = Math.floor((i - 51) / 10);
      gapBaseQ = Math.round(Math.min(430 + 12 * cycle, 560) * Q);
    }
    const scaledQ = Math.round((gapBaseQ * band.gapScaleMilli) / 1000);
    const growthMilli = 1000 + planet.gapGrowthMilli * layerInPlanet;
    let gapQ = Math.round((scaledQ * growthMilli) / 1000) + Math.round((rGap * 2 - 1) * planet.gapJitterQ);
    gapQ = this.clampGap(gapQ);

    // —— 3) 易碎"出向"夹距（夹 gap(i)，用上一层所属星球的取值）——
    if (prev.type === 'fragile' && this.tables.bool('FRAGILE_GAP_CLAMP_ENABLED')) {
      const maxQ = this.tables.planetFor(prev.i).fragileGapMaxQ;
      gapQ = this.clampGap(Math.min(gapQ, maxQ));
    }

    // —— 4) 类型：band 权重 + 硬性覆盖 ——
    const type = this.pickType(i, band, rType, prev.type);

    // —— 5) 宽度 ——
    const typeInfo = this.tables.platformType(type);
    let widthQ = Math.round((this.tables.num('PLATFORM_W_BASE') * Q * planet.widthMulMilli) / 1000);
    widthQ = Math.round((widthQ * band.widthScaleMilli) / 1000);
    widthQ = Math.round((widthQ * typeInfo.widthMulMilli) / 1000);
    if (type === 'normal' && this.tables.isPlanetFirstLayer(i)) widthQ = Math.round((widthQ * 1200) / 1000);
    widthQ = Math.round(
      clamp(widthQ, this.tables.num('PLATFORM_W_MIN') * Q, PLATFORM_W_MAX_PX * Q),
    );

    // —— 6) 逻辑平面落位（相对正上方 ±55°）——
    const u = unitQ(dirDeg);
    const xQ = prev.xQ + Math.round((gapQ * u.x) / UNIT_MICRO);
    const yQ = prev.yQ + Math.round((gapQ * u.y) / UNIT_MICRO);

    // 连难计数（窄 / 易碎 记为"难"）
    if (type === 'narrow' || type === 'fragile') this.hardStreak += 1;
    else this.hardStreak = 0;

    const layer: Layer = {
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
    };
    this.layers.push(layer); // 窗口裁剪统一由 ensureWindow 处理
  }

  /** band 权重抽取（窄 → 易碎 → 普通 的累积分布） */
  private pickTypeByWeight(band: BandInfo, r: number): PlatformTypeId {
    const total = band.normalW + band.narrowW + band.fragileW;
    let acc = Math.floor(r * total);
    if (acc < band.narrowW) return 'narrow';
    acc -= band.narrowW;
    if (acc < band.fragileW) return 'fragile';
    return 'normal';
  }

  private pickType(i: number, band: BandInfo, r: number, prevType: PlatformTypeId): PlatformTypeId {
    let type = this.pickTypeByWeight(band, r);
    if (i % 5 === 0) {
      type = 'milestone'; // 优先级最高：每 5 层强制喘息点
      return type;
    }
    if (this.tables.isPlanetFirstLayer(i)) return 'normal'; // 换挡缓冲
    if (i <= 3) return 'normal'; // 教学：前 3 跳必普通
    if (band.hardStreakLimit > 0 && this.hardStreak >= band.hardStreakLimit) return 'normal';
    if (prevType === 'fragile') return 'normal'; // 易碎后必普通
    if (i <= 7) return 'normal'; // 8 层前无窄平台
    if (i <= 17 && type === 'fragile') return 'normal'; // 18 层前无易碎
    return type;
  }

  private clampGap(gapQ: number): number {
    return Math.round(clamp(gapQ, this.tables.num('GAP_MIN') * Q, this.tables.num('GAP_MAX') * Q));
  }

  private next(): number {
    this.rngConsumed++;
    return this.rng();
  }
}

/** 便捷：生成前 n 层完整序列（单测 / 回放校验用，不做窗口裁剪） */
export function generateLayers(seed: number, tables: Tables, n: number): Layer[] {
  const gen = new PlatformGenerator(seed, tables, { keepAll: true });
  gen.ensureWindow(n - LOOKAHEAD_LAYERS);
  const out: Layer[] = [];
  for (let i = 1; i <= n; i++) {
    const layer = gen.getLayer(i);
    if (!layer) throw new Error(`第 ${i} 层缺失`);
    out.push(layer);
  }
  return out;
}
