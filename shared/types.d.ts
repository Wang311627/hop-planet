/**
 * 三端共享类型（技术方案 v2.5 §1.4 / §7 / §9）
 *
 * 本文件只声明类型，运行期实现全部在 shared/*.js：
 * 客户端（Vite/TS）、本地 Node 服务、云函数引用的是**同一份 .js 文件**，
 * 避免"各写一份判定链"导致回放误杀。
 */

export type PlatformTypeId = 'normal' | 'narrow' | 'fragile' | 'milestone';

export type JudgeType = 'PERFECT' | 'SAFE' | 'RISKY' | 'SNAPPED' | 'MISS';

/** 运行期一层的全部数据；同 seed 必须逐字节一致 */
export interface Layer {
  i: number;
  dirDeg: number;
  gapQ: number;
  widthQ: number;
  type: PlatformTypeId;
  paramAQ: number;
  paramBQ: number;
  xQ: number;
  yQ: number;
  planetId: string;
  bandId: string;
  perfectBandMulMilli: number;
}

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
  slipLockMs: number;
}

export interface BandInfo {
  id: string;
  from: number;
  to: number;
  normalW: number;
  narrowW: number;
  fragileW: number;
  gapScaleMilli: number;
  widthScaleMilli: number;
  perfectBandMulMilli: number;
  hardStreakLimit: number;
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

export interface JudgeResult {
  type: JudgeType;
  errQ: number;
  snappedErrQ?: number;
  landingXQ: number;
  landingYQ: number;
}

export interface JudgeOutput extends JudgeResult {
  hwQ: number;
  perfectQ: number;
}

export interface JudgeInput {
  fromXQ: number;
  fromYQ: number;
  dirDeg: number;
  distanceQ: number;
  targetXQ: number;
  targetYQ: number;
  widthQ: number;
  perfectBandMulMilli: number;
  perfectBandQ: number;
  snapTolQ: number;
}

/** 生成器 / 判定 / 计分只依赖这个最小接口，客户端 Tables 与 server Tables 都满足 */
export interface TablesLike {
  num(key: string): number;
  bool(key: string): boolean;
  rule(key: string): number;
  planetFor(layer: number): PlanetInfo;
  bandFor(layer: number): BandInfo;
  isPlanetFirstLayer(layer: number): boolean;
  platformType(id: PlatformTypeId): PlatformTypeInfo;
  readonly charge: ArrayLike<number>;
  readonly planets: PlanetInfo[];
  readonly bands: BandInfo[];
  readonly combo: ComboInfo[];
}

/** 配置表原始 JSON（与 config/csv 构建产物一一对应） */
export interface TablesBundle {
  global: Record<string, { param_key: string; value: number | string }>;
  planet: Record<string, number | string>[];
  platform: Record<string, number | string>[];
  difficulty: Record<string, number | string>[];
  combo: Record<string, number | string>[];
  score: Record<string, { rule_key: string; value: number | string }>;
  charge: number[];
}

export interface ReviveRecord {
  layer: number;
  type: 'ad' | 'ticket';
  /**
   * 复活发生在第几跳之前（客户端录制时的 trace 长度）。
   * 落空死亡：含失败那一跳；易碎站立死亡：不含（没起跳）。
   * 服务端据此在正确位置应用"连击归 1 + 回到平台中心"。
   */
  traceIndex?: number;
}

/** 服务端回放结果（§9.2） */
export interface ReplayResult {
  /** 成功落地次数（= 客户端 RunResult.layers） */
  landings: number;
  score: number;
  coin: number;
  perfects: number;
  maxCombo: number;
  /** 回放结束时站立的层号 */
  endLayer: number;
  /** 回放是否完整走完 trace */
  consumed: number;
  /** miss / fragile_timeout / layer_missing / trace_end */
  endReason: string;
  jumps: number;
}

export interface ReplayInput {
  seed: number;
  /** 解压后的逐跳蓄力毫秒 */
  trace: number[];
  revives?: ReviveRecord[];
  tables: TablesLike;
}
