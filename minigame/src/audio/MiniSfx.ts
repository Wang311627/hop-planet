/**
 * 小游戏音效管理器（W7f）
 *
 * 能力探测顺序：
 *   1) wx.createInnerAudioContext → InnerAudioEngine（播放 tools/gen-sfx.mjs 离线生成的小 WAV，
 *      音频池复用；蓄力用 loop + playbackRate 变调）；
 *   2) 否则 wx.createWebAudioContext → 复用 Web 的 Sfx 实时合成（参数同源）；
 *   3) 都没有 / 创建失败 → 静默（所有方法 no-op，不影响游戏）。
 *
 * 开关沿用 Profile.sfx（AppCore 调 setEnabled / toggle）；切后台走 suspend/resume。
 * 这里只做"能响就响"，任何异常都吞掉，最多 warn 一次。
 */

import { Sfx } from '../../../client/src/game/Sfx';
import type { SfxApi } from '../../../client/src/game/SfxApi';
import type { JudgeType } from '../../../client/src/core/types';
import type { Tables } from '../../../client/src/core/tables';
import { InnerAudioEngine, type InnerAudioStats } from './innerAudio';
import type { MiniAudioHost } from './types';

export type MiniAudioMode = 'inner' | 'webaudio' | 'silent';

/** 各 WAV 的播放音量：按 Sfx 峰值增益归一，保证相对轻重与 Web 一致 */
const VOLUME = {
  tap: 0.22,
  judge_perfect: 0.5,
  judge_perfect_hi: 0.5,
  judge_safe: 0.3,
  judge_risky: 0.3,
  judge_snapped: 0.38,
  judge_miss: 0.45,
  jump_low: 0.3,
  jump_mid: 0.3,
  jump_high: 0.3,
  charge: 0.28,
  milestone: 0.32,
  result_best: 0.4,
  result: 0.3,
  gameover: 0.36,
  fragile: 0.4,
} as const;

/** 按钮连点去重：避免 UI 层与业务层同时触发 tap 时叠两遍 */
const TAP_THROTTLE_MS = 40;
/** 连击达到该值后 INNER 模式用升调版 Perfect（对齐 Web 的 tb_combo 升调） */
const PERFECT_HI_COMBO = 5;

export interface MiniSfxStats {
  mode: MiniAudioMode;
  enabled: boolean;
  suspended: boolean;
  inner: InnerAudioStats | null;
}

export class MiniSfx implements SfxApi {
  readonly mode: MiniAudioMode;

  private inner: InnerAudioEngine | null = null;
  private web: Sfx | null = null;
  private on = true;
  private suspended = false;
  private lastTapAt = Number.NEGATIVE_INFINITY;
  private webWarned = false;
  private readonly now: () => number;

  constructor(
    host: MiniAudioHost,
    tables: Tables,
    opts: { base?: string; now?: () => number } = {},
  ) {
    this.now = opts.now ?? (() => Date.now());

    const createInner =
      typeof host.createInnerAudioContext === 'function'
        ? host.createInnerAudioContext.bind(host)
        : null;
    if (createInner) {
      try {
        this.inner = new InnerAudioEngine(createInner, opts.base ?? 'assets/audio/');
        this.mode = 'inner';
        return;
      } catch {
        this.inner = null;
      }
    }

    if (typeof host.createWebAudioContext === 'function') {
      try {
        const factory = host.createWebAudioContext.bind(host);
        this.web = new Sfx(tables, () => (factory() as AudioContext | null) ?? null);
        this.mode = 'webaudio';
        return;
      } catch {
        this.web = null;
      }
    }

    this.mode = 'silent';
  }

  get enabled(): boolean {
    return this.on;
  }

  /** 用户手势里调用一次（InnerAudio 不需要；wx WebAudio 需要 resume） */
  unlock(): void {
    this.webSafe((web) => web.unlock());
  }

  toggle(): boolean {
    this.on = !this.on;
    this.applyEnabled();
    return this.on;
  }

  setEnabled(on: boolean): void {
    this.on = on;
    this.applyEnabled();
  }

  /** 切后台 / 音频中断：停掉所有池内实例 */
  suspend(): void {
    this.suspended = true;
    this.inner?.stopAll();
    this.webSafe((web) => web.suspend?.());
  }

  resume(): void {
    this.suspended = false;
    this.webSafe((web) => web.resume?.());
  }

  judge(type: JudgeType, combo = 1): void {
    if (!this.ready()) return;
    if (this.web && this.webSafe((web) => web.judge(type, combo))) return;
    const inner = this.inner;
    if (!inner) return;
    switch (type) {
      case 'PERFECT':
        inner.play(combo >= PERFECT_HI_COMBO ? 'judge_perfect_hi' : 'judge_perfect', VOLUME.judge_perfect);
        break;
      case 'SAFE':
        inner.play('judge_safe', VOLUME.judge_safe);
        break;
      case 'RISKY':
        inner.play('judge_risky', VOLUME.judge_risky);
        break;
      case 'SNAPPED':
        inner.play('judge_snapped', VOLUME.judge_snapped);
        break;
      case 'MISS':
        inner.play('judge_miss', VOLUME.judge_miss);
        break;
    }
  }

  jump(power01: number): void {
    if (!this.ready()) return;
    if (this.web && this.webSafe((web) => web.jump(power01))) return;
    const p = Math.max(0, Math.min(1, power01));
    // InnerAudio 不能实时改频率：按力度分 3 档采样（低/中/高）
    const key = p < 0.34 ? 'jump_low' : p < 0.67 ? 'jump_mid' : 'jump_high';
    this.inner?.play(key, VOLUME[key]);
  }

  startCharge(): void {
    if (!this.ready()) return;
    if (this.web && this.webSafe((web) => web.startCharge())) return;
    this.inner?.play('charge', VOLUME.charge, true, 0.8);
  }

  updateCharge(power01: number): void {
    if (!this.ready()) return;
    if (this.web && this.webSafe((web) => web.updateCharge(power01))) return;
    const p = Math.max(0, Math.min(1, power01));
    // playbackRate 0.8→1.35，听感接近 Web 的 180→520Hz
    this.inner?.setRate('charge', 0.8 + 0.55 * p);
  }

  stopCharge(): void {
    if (this.web) {
      this.webSafe((web) => web.stopCharge());
      return;
    }
    this.inner?.stopKey('charge');
  }

  result(isBest: boolean): void {
    if (!this.ready()) return;
    if (this.web && this.webSafe((web) => web.result(isBest))) return;
    this.inner?.play(isBest ? 'result_best' : 'result', isBest ? VOLUME.result_best : VOLUME.result);
  }

  tap(): void {
    if (!this.ready()) return;
    // UI 层与 AppCore 都可能触发，40ms 内只响一次
    const t = this.now();
    if (t - this.lastTapAt < TAP_THROTTLE_MS) return;
    this.lastTapAt = t;
    if (this.web && this.webSafe((web) => web.tap())) return;
    this.inner?.play('tap', VOLUME.tap);
  }

  fragileCrack(): void {
    if (!this.ready()) return;
    if (this.web && this.webSafe((web) => web.fragileCrack())) return;
    this.inner?.play('fragile', VOLUME.fragile);
  }

  milestone(): void {
    if (!this.ready()) return;
    if (this.web && this.webSafe((web) => web.milestone())) return;
    this.inner?.play('milestone', VOLUME.milestone);
  }

  gameOver(): void {
    if (!this.ready()) return;
    if (this.web && this.webSafe((web) => web.gameOver())) return;
    this.inner?.play('gameover', VOLUME.gameover);
  }

  /** 诊断用（预览 harness / 自动化验收）；mode 反映当前实际后端 */
  stats(): MiniSfxStats {
    return {
      mode: this.inner ? 'inner' : this.web ? 'webaudio' : 'silent',
      enabled: this.on,
      suspended: this.suspended,
      inner: this.inner?.stats() ?? null,
    };
  }

  private ready(): boolean {
    return this.on && !this.suspended;
  }

  private applyEnabled(): void {
    this.webSafe((web) => web.setEnabled(this.on));
    if (!this.on) {
      this.inner?.stopAll();
      this.webSafe((web) => web.stopCharge());
    }
  }

  /** WebAudio 兜底路径同样静默降级：调用抛错就丢弃该后端，后续走静默 */
  private webSafe(action: (web: Sfx) => void): boolean {
    const web = this.web;
    if (!web) return false;
    try {
      action(web);
      return true;
    } catch {
      this.web = null;
      if (!this.webWarned) {
        this.webWarned = true;
        try {
          console.warn('[audio] WebAudio 不可用，已静默降级');
        } catch {
          /* 无 console 环境 */
        }
      }
      return false;
    }
  }
}
