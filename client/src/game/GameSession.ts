/**
 * 单局会话：把生成器 / 蓄力 / 判定 / 计分 / 星球规则串成闭环（W2 可玩闭环）
 *
 * 这里有意把"引擎"隔在外面：本文件不引用任何渲染 API，
 * 后续移植到 Cocos Creator 时只需替换 Renderer / Input / Hud 三处。
 */

import { ChargeTable } from '../core/charge';
import { PlatformGenerator } from '../core/generator';
import { judgeLanding, type JudgeOutput } from '../core/judge';
import { ScoreSystem } from '../core/score';
import { Q, UNIT_MICRO, unitQ, type Tables } from '../core/tables';
import type { Layer, PlanetInfo, SessionSnapshot } from '../core/types';
import type { ReviveRecord } from '../../../shared/types.js';
import { ReplayRecorder } from '../../../shared/trace.js';
import { ChargeStateMachine } from './ChargeStateMachine';

export type GamePhase = 'READY' | 'IDLE' | 'CHARGING' | 'JUMPING' | 'LANDING_LOCK' | 'FALLING' | 'GAMEOVER';

export type GameOverCause = 'miss' | 'fragile_timeout';

/** 失败归因（规划 §4.3：告诉玩家"差多少"，而不是只说死了） */
export interface MissInfo {
  kind: GameOverCause;
  /** 落点误差（毫寸，正=跳远） */
  errQ: number;
  /** 目标平台半宽（毫寸） */
  hwQ: number;
  /** 超出平台边缘的距离（毫寸，≥0） */
  overQ: number;
  /** 差多少能站上去（毫寸，≥0） */
  needQ: number;
  /** 换算成蓄力毫秒（按本跳速度估算，仅文案用） */
  needMs: number;
  /** 本跳实际蓄力 */
  chargeMs: number;
  /** 目标 gap（毫寸） */
  gapQ: number;
  /** 易碎平台限时 */
  limitMs?: number;
  /** 易碎碎裂时下一跳 gap（毫寸） */
  nextGapQ?: number;
}

export interface RunResult {
  score: number;
  layers: number;
  perfects: number;
  maxCombo: number;
  coin: number;
  durationMs: number;
  cause: GameOverCause;
  seed: number;
  /** 本局是否用过复活（W3 复活门槛） */
  revived: boolean;
  /** 复活点（服务端回放必须用，§9.2） */
  revives: ReviveRecord[];
  /** varint+差分后的逐跳蓄力（base64，≤1024B） */
  trace: string;
  /** trace 是否因超 1KB 被截断（服务端退化为抽样重放） */
  truncated: boolean;
  /** 失败归因（计划 §4.3 / W1 原型 missInfo） */
  missInfo: MissInfo | null;
}

export interface SessionHooks {
  onJudge?: (result: JudgeOutput, layer: Layer) => void;
  onLand?: (layer: Layer) => void;
  onJump?: (chargeMs: number) => void;
  onDeadzone?: () => void;
  onPlanetChange?: (planet: PlanetInfo) => void;
  onFragile?: (layer: Layer) => void;
  /** 没来得及从易碎平台起跳（W3 埋点 A11 的触发点） */
  onFragileTimeout?: (layer: Layer) => void;
  onGameOver?: (result: RunResult) => void;
  onRevive?: () => void;
}

interface JumpState {
  dirDeg: number;
  distanceQ: number;
  airtimeMs: number;
  elapsedMs: number;
  fromXQ: number;
  fromYQ: number;
  /** 本次蓄力毫秒（失败归因换算用） */
  chargeMs: number;
  target: Layer;
}

const FALL_ANIM_MS = 700;

export class GameSession {
  readonly tables: Tables;
  readonly chargeTable: ChargeTable;
  readonly score: ScoreSystem;
  readonly charge: ChargeStateMachine;

  phase: GamePhase = 'READY';
  paused = false;
  seed = 0;

  /** 本局已复活次数（每局上限 REVIVE_PER_GAME） */
  reviveCount = 0;

  /** 回放录制：每次真正起跳才 push（死区/误触不入 trace） */
  private readonly recorder = new ReplayRecorder();
  /** 复活点（层号 + 类型），服务端回放按层号重放连击归 1 */
  readonly revives: ReviveRecord[] = [];

  playerXQ = 0;
  playerYQ = 0;
  /** 当前所在层（落地成功后递增） */
  layerIndex = 1;

  private gen: PlatformGenerator;
  private jump: JumpState | null = null;
  private fallElapsedMs = 0;
  private fallCause: GameOverCause = 'miss';
  private fallDirDeg = 0;
  private fragileRemainMs: number | null = null;
  private fragileLimitMs = 0;
  private missInfo: MissInfo | null = null;
  private runMs = 0;
  private planetId = '';
  private hooks: SessionHooks;
  result: RunResult | null = null;

  constructor(tables: Tables, seed: number, hooks: SessionHooks = {}) {
    this.tables = tables;
    this.chargeTable = new ChargeTable(tables);
    this.score = new ScoreSystem(tables);
    this.charge = new ChargeStateMachine(tables);
    this.gen = new PlatformGenerator(seed, tables);
    this.hooks = hooks;
    this.start(seed);
  }

  /** 开新一局（同 seed 可复现；每日挑战由服务端下发 seed） */
  start(seed: number): void {
    this.seed = seed >>> 0;
    this.gen = new PlatformGenerator(this.seed, this.tables);
    this.gen.ensureWindow(1);
    this.score.reset();
    this.charge.reset();
    this.jump = null;
    this.fragileRemainMs = null;
    this.fragileLimitMs = 0;
    this.missInfo = null;
    this.fallElapsedMs = 0;
    this.runMs = 0;
    this.result = null;
    this.paused = false;
    this.reviveCount = 0;
    this.recorder.reset();
    this.revives.length = 0;
    const start = this.gen.getLayer(1)!;
    this.playerXQ = start.xQ;
    this.playerYQ = start.yQ;
    this.layerIndex = 1;
    this.phase = 'IDLE';
    this.planetId = start.planetId;
  }

  get currentLayer(): Layer {
    return this.gen.getLayer(this.layerIndex) ?? this.gen.getLayer(1)!;
  }

  get nextLayer(): Layer | undefined {
    return this.gen.getLayer(this.layerIndex + 1);
  }

  /** 供渲染读取窗口内任意一层（不触发生成） */
  layerAt(i: number): Layer | undefined {
    return this.gen.getLayer(i);
  }

  /** 跳跃进度 0..1；不在跳跃中返回 -1（渲染起跳弧线用） */
  get jumpProgress(): number {
    if (!this.jump) return -1;
    return Math.min(1, this.jump.elapsedMs / this.jump.airtimeMs);
  }

  /** 当前跳跃的滞空时长（毫秒），用于视觉弧高归一 */
  get jumpAirtimeMs(): number {
    return this.jump?.airtimeMs ?? this.tables.num('T_AIR_MS');
  }

  get pendingFragileMs(): number | null {
    return this.fragileRemainMs;
  }

  press(): void {
    if (this.phase === 'GAMEOVER' || this.phase === 'READY' || this.phase === 'FALLING') return;
    const r = this.charge.press();
    if (r === 'charging') this.phase = 'CHARGING';
    else if (r === 'buffered') this.phase = 'LANDING_LOCK';
  }

  release(): void {
    if (this.phase !== 'CHARGING') {
      this.charge.release();
      return;
    }
    const t = this.charge.release();
    if (t === null) {
      this.hooks.onDeadzone?.(); // 死区：不起跳
      this.phase = 'IDLE';
      return;
    }
    this.startJump(t);
  }

  pause(): void {
    if (this.phase === 'GAMEOVER' || this.phase === 'READY') return;
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
  }

  /** 复活资格（每局上限取 REVIVE_PER_GAME；分数门槛在 core/revive.ts） */
  canRevive(): boolean {
    return this.phase === 'GAMEOVER' && this.reviveCount < this.tables.num('REVIVE_PER_GAME');
  }

  /**
   * 复活：原地回到失败平台，分数/层数/金币保留，连击归 1（§4.6）。
   * 清空易碎计时与跳跃中间态，避免复活后 1 帧内再次判死。
   */
  revive(type: 'ad' | 'ticket' = 'ad'): boolean {
    if (!this.canRevive()) return false;
    this.reviveCount += 1;
    const layer = this.currentLayer;
    // 死亡时站在哪一层，复活点就记哪一层；traceIndex 让服务端精确复现"连击归 1"
    this.revives.push({ layer: this.layerIndex, type, traceIndex: this.recorder.count });
    this.playerXQ = layer.xQ;
    this.playerYQ = layer.yQ;
    this.jump = null;
    this.fragileRemainMs = null;
    this.fragileLimitMs = 0;
    this.missInfo = null;
    this.fallElapsedMs = 0;
    this.charge.reset();
    this.score.onRevive(); // Combo 归 1，不是归 0
    this.result = null;
    this.paused = false;
    this.phase = 'IDLE';
    this.hooks.onRevive?.();
    return true;
  }

  /** 主循环推进（毫秒） */
  tick(dtMs: number): void {
    if (this.paused || this.phase === 'READY' || this.phase === 'GAMEOVER') return;
    this.runMs += dtMs;

    this.charge.tick(dtMs);
    if (this.phase === 'CHARGING' || this.phase === 'LANDING_LOCK' || this.phase === 'IDLE') {
      this.phase = this.charge.state;
    }

    if (this.phase === 'JUMPING' && this.jump) {
      const j = this.jump;
      j.elapsedMs += dtMs;
      const p = Math.min(1, j.elapsedMs / j.airtimeMs);
      const u = unitQ(j.dirDeg);
      const distQ = Math.round(j.distanceQ * p); // 沿方向线性推进（视觉）
      this.playerXQ = j.fromXQ + Math.round((distQ * u.x) / UNIT_MICRO);
      this.playerYQ = j.fromYQ + Math.round((distQ * u.y) / UNIT_MICRO);
      if (j.elapsedMs >= j.airtimeMs) this.land();
      return;
    }

    if (this.phase === 'FALLING') {
      this.fallElapsedMs += dtMs;
      // 视觉继续外滑
      const u = unitQ(this.fallDirDeg);
      this.playerXQ += Math.round((u.x * dtMs * 0.6) / 1000);
      this.playerYQ += Math.round((u.y * dtMs * 0.1) / 1000);
      if (this.fallElapsedMs >= FALL_ANIM_MS) this.finish();
      return;
    }

    // 易碎平台：落地 800ms 未起跳则碎裂
    if (this.fragileRemainMs !== null) {
      this.fragileRemainMs -= dtMs;
      if (this.fragileRemainMs <= 0) {
        this.fragileRemainMs = null;
        this.missInfo = {
          kind: 'fragile_timeout',
          errQ: 0,
          hwQ: 0,
          overQ: 0,
          needQ: 0,
          needMs: 0,
          chargeMs: 0,
          gapQ: this.currentLayer.gapQ,
          limitMs: this.fragileLimitMs,
          nextGapQ: this.nextLayer?.gapQ ?? 0,
        };
        this.hooks.onFragileTimeout?.(this.currentLayer);
        this.beginFall('fragile_timeout', this.currentLayer.dirDeg);
      }
    }
  }

  snapshot(): SessionSnapshot {
    const planet = this.tables.planetFor(this.layerIndex);
    const band = this.tables.bandFor(this.layerIndex);
    return {
      phase: this.phase === 'READY' ? 'IDLE' : this.phase,
      layer: this.layerIndex,
      score: this.score.score,
      combo: this.score.combo,
      maxCombo: this.score.maxCombo,
      perfects: this.score.perfects,
      coin: this.score.coin,
      chargeMs: this.charge.chargeMs,
      chargeP: this.chargeTable.powerMilli(this.charge.chargeMs) / 1000,
      planetId: planet.id,
      planetName: planet.name,
      bandId: band.id,
      fragileRemainMs: this.fragileRemainMs,
      runMs: this.runMs,
    };
  }

  private startJump(chargeMs: number): void {
    const target = this.gen.getLayer(this.layerIndex + 1);
    if (!target) return;
    const planet = this.tables.planetFor(target.i);
    const airtimeMs = (this.tables.num('T_AIR_MS') * planet.airtimeMulMilli) / 1000;
    const distanceQ = this.chargeTable.distanceQ(chargeMs, planet.airtimeMulMilli);
    this.jump = {
      dirDeg: target.dirDeg,
      distanceQ,
      airtimeMs,
      elapsedMs: 0,
      fromXQ: this.playerXQ,
      fromYQ: this.playerYQ,
      chargeMs,
      target,
    };
    this.phase = 'JUMPING';
    this.fragileRemainMs = null; // 离开易碎平台，计时作废
    this.recorder.push(chargeMs);
    this.hooks.onJump?.(chargeMs);
  }

  private land(): void {
    const j = this.jump!;
    const target = j.target;
    const res = judgeLanding({
      fromXQ: j.fromXQ,
      fromYQ: j.fromYQ,
      dirDeg: j.dirDeg,
      distanceQ: j.distanceQ,
      targetXQ: target.xQ,
      targetYQ: target.yQ,
      widthQ: target.widthQ,
      perfectBandMulMilli: target.perfectBandMulMilli,
      perfectBandQ: this.tables.num('PERFECT_BAND_PX') * Q,
      snapTolQ: this.tables.num('SNAP_TOL_PX') * Q,
    });
    this.hooks.onJudge?.(res, target);

    if (res.type === 'MISS') {
      const overQ = Math.max(0, Math.abs(res.errQ) - res.hwQ);
      this.missInfo = {
        kind: 'miss',
        errQ: res.errQ,
        hwQ: res.hwQ,
        overQ,
        needQ: overQ,
        // 按本跳"距离/蓄力"估算：差这么多 px 需要补多少 ms（仅文案）
        needMs: Math.round((overQ / Math.max(1, j.distanceQ)) * j.chargeMs),
        chargeMs: j.chargeMs,
        gapQ: target.gapQ,
      };
      this.playerXQ = res.landingXQ;
      this.playerYQ = res.landingYQ;
      this.score.onLand('MISS', target.type);
      this.beginFall('miss', j.dirDeg);
      return;
    }

    const errQ = res.type === 'SNAPPED' && res.snappedErrQ !== undefined ? res.snappedErrQ : res.errQ;
    const u = unitQ(j.dirDeg);
    this.playerXQ = target.xQ + Math.round((errQ * u.x) / UNIT_MICRO);
    this.playerYQ = target.yQ + Math.round((errQ * u.y) / UNIT_MICRO);

    this.layerIndex = target.i;
    this.score.onLand(res.type, target.type);
    this.gen.ensureWindow(this.layerIndex);
    this.jump = null;
    this.phase = 'IDLE';

    const planet = this.tables.planetFor(target.i);
    if (planet.id !== this.planetId) {
      this.planetId = planet.id;
      this.hooks.onPlanetChange?.(planet);
    }

    if (target.type === 'fragile') {
      const fragileType = this.tables.platformType('fragile');
      this.fragileLimitMs = fragileType.paramA || this.tables.num('FRAGILE_DELAY_MS');
      this.fragileRemainMs = this.fragileLimitMs;
      this.hooks.onFragile?.(target);
    } else {
      this.fragileRemainMs = null;
      this.fragileLimitMs = 0;
    }

    const slip = planet.slipLockMs;
    if (slip > 0) {
      this.charge.startLock(slip);
      this.phase = 'LANDING_LOCK';
    }
    this.hooks.onLand?.(target);
  }

  private beginFall(cause: GameOverCause, dirDeg: number): void {
    this.fallCause = cause;
    this.fallDirDeg = dirDeg;
    this.fallElapsedMs = 0;
    this.phase = 'FALLING';
    this.charge.reset();
  }

  private finish(): void {
    this.phase = 'GAMEOVER';
    const trace = this.recorder.serialize();
    this.result = {
      score: this.score.score,
      layers: this.score.layers,
      perfects: this.score.perfects,
      maxCombo: this.score.maxCombo,
      coin: this.score.finalize(),
      durationMs: Math.round(this.runMs),
      cause: this.fallCause,
      seed: this.seed,
      revived: this.reviveCount > 0,
      revives: this.revives.slice(),
      trace: trace.b64,
      truncated: trace.truncated,
      missInfo: this.missInfo,
    };
    this.hooks.onGameOver?.(this.result);
  }
}
