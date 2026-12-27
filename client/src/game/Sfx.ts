/**
 * 程序化音效（W3：4 档判定独立音效 + 8 段连击音高递增 / W7f：参数外置）
 *
 * 不引入任何音频资源：全部用 WebAudio 振荡器合成，包体 0KB。
 * 合成参数统一放在 `assets/configs/sfx.json`，同时供：
 *   - 本文件（Web / wx WebAudio 实时合成）；
 *   - tools/gen-sfx.mjs（离线生成小游戏 InnerAudioContext 用的 ≤10KB WAV）；
 * 避免"Web 一套参数、小游戏一套参数"。
 *
 * 三档设计约束：
 *  - PERFECT 用上行双音 + 连击音高（tb_combo.sfx_pitch，1.0→1.42 封顶）；
 *  - 稳 用单音短鸣（不抢戏）；
 *  - 险 / 吸附 用低频警示音，与"落空"的下坠音明显区分。
 */

import type { JudgeType } from '../core/types';
import type { Tables } from '../core/tables';
import { hasWebAudio } from '../core/env';
import type { SfxApi } from './SfxApi';
import sfxConfig from '../assets/configs/sfx.json';

const SPEC = sfxConfig as unknown as SfxSpec;

const MASTER_GAIN = SPEC.masterGain;

export interface ToneSpec {
  freq: number;
  durMs: number;
  type?: OscillatorType;
  gain?: number;
  delayMs?: number;
  /** 滑音终点（Hz） */
  glideTo?: number;
}

interface SfxSpec {
  masterGain: number;
  tones: {
    judgePerfect: ToneSpec[];
    judgeSafe: ToneSpec[];
    judgeRisky: ToneSpec[];
    judgeSnapped: ToneSpec[];
    judgeMiss: ToneSpec[];
    tap: ToneSpec[];
    fragile: ToneSpec[];
    milestone: ToneSpec[];
    resultBest: ToneSpec[];
    result: ToneSpec[];
    gameOver: ToneSpec[];
  };
  jump: {
    baseHz: number;
    spanHz: number;
    durMs: number;
    type: OscillatorType;
    gain: number;
    glideBaseHz: number;
    glideSpanHz: number;
  };
  charge: {
    startHz: number;
    spanHz: number;
    type: OscillatorType;
    gain: number;
    attackSec: number;
    smoothSec: number;
    releaseSec: number;
    stopAfterSec: number;
  };
  chargeSample: ToneSpec;
}

/** 上下文工厂：Web 默认取全局 AudioContext；小游戏注入 wx.createWebAudioContext */
export type AudioContextFactory = () => AudioContext | null;

export class Sfx implements SfxApi {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private chargeOsc: OscillatorNode | null = null;
  private chargeGain: GainNode | null = null;
  private on = true;

  constructor(
    private readonly tables: Tables,
    private readonly createContext?: AudioContextFactory,
  ) {}

  get enabled(): boolean {
    return this.on;
  }

  /** 必须在用户手势里调用一次（浏览器自动播放策略）；无可用上下文 → 静音 */
  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    // 注入工厂时（小游戏 wx.createWebAudioContext）不再检查浏览器 AudioContext
    if (!this.createContext && !hasWebAudio()) return;
    let ctx: AudioContext | null = null;
    try {
      ctx = this.createContext ? this.createContext() : defaultContext();
    } catch {
      ctx = null;
    }
    if (!ctx) return;
    try {
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.on ? MASTER_GAIN : 0;
      this.master.connect(ctx.destination);
    } catch {
      this.ctx = null;
      this.master = null;
    }
  }

  toggle(): boolean {
    this.on = !this.on;
    if (this.master) this.master.gain.value = this.on ? MASTER_GAIN : 0;
    return this.on;
  }

  setEnabled(on: boolean): void {
    this.on = on;
    if (this.master) this.master.gain.value = on ? MASTER_GAIN : 0;
  }

  /** 切后台静音：挂起上下文并停掉蓄力长音（Web 入口不调用） */
  suspend(): void {
    this.stopCharge();
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      void ctx.suspend();
    } catch {
      /* 已挂起 / 不支持 */
    }
  }

  resume(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      void ctx.resume();
    } catch {
      /* 已运行 / 不支持 */
    }
  }

  /** 4 档判定音效 + 连击音高（PERFECT 时按 tb_combo 升调，8 段封顶） */
  judge(type: JudgeType, combo = 1): void {
    switch (type) {
      case 'PERFECT': {
        const idx = Math.max(1, Math.min(combo, this.tables.combo.length)) - 1;
        const pitch = this.tables.combo[idx].sfxPitchMilli / 1000;
        for (const tone of SPEC.tones.judgePerfect) {
          this.tone({ ...tone, freq: tone.freq * pitch });
        }
        break;
      }
      case 'SAFE':
        for (const tone of SPEC.tones.judgeSafe) this.tone(tone);
        break;
      case 'RISKY':
        for (const tone of SPEC.tones.judgeRisky) this.tone(tone);
        break;
      case 'SNAPPED':
        for (const tone of SPEC.tones.judgeSnapped) this.tone(tone);
        break;
      case 'MISS':
        for (const tone of SPEC.tones.judgeMiss) this.tone(tone);
        break;
    }
  }

  /** 起跳：力度越大音越高 */
  jump(power01: number): void {
    const p = Math.max(0, Math.min(1, power01));
    const j = SPEC.jump;
    this.tone({
      freq: j.baseHz + j.spanHz * p,
      durMs: j.durMs,
      type: j.type,
      gain: j.gain,
      glideTo: j.glideBaseHz + j.glideSpanHz * p,
    });
  }

  /** 蓄力长音：180→520Hz，让"力度"听得见（规划 §3.9 / W1 原型） */
  startCharge(): void {
    const ctx = this.ctx;
    const master = this.master;
    const c = SPEC.charge;
    if (!ctx || !master || !this.on) return;
    this.stopCharge();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = c.type;
    osc.frequency.value = c.startHz;
    gain.gain.value = 0.0001;
    osc.connect(gain);
    gain.connect(master);
    const t = ctx.currentTime;
    gain.gain.exponentialRampToValueAtTime(c.gain, t + c.attackSec);
    osc.start(t);
    this.chargeOsc = osc;
    this.chargeGain = gain;
  }

  updateCharge(power01: number): void {
    if (!this.chargeOsc || !this.ctx) return;
    const c = SPEC.charge;
    const p = Math.max(0, Math.min(1, power01));
    this.chargeOsc.frequency.setTargetAtTime(c.startHz + c.spanHz * p, this.ctx.currentTime, c.smoothSec);
  }

  stopCharge(): void {
    const ctx = this.ctx;
    const osc = this.chargeOsc;
    const gain = this.chargeGain;
    if (!ctx || !osc || !gain) return;
    const c = SPEC.charge;
    this.chargeOsc = null;
    this.chargeGain = null;
    try {
      gain.gain.setTargetAtTime(0.0001, ctx.currentTime, c.releaseSec);
      osc.stop(ctx.currentTime + c.stopAfterSec);
    } catch {
      /* 已停止 */
    }
  }

  /** 结算：破纪录上行三音 / 普通单音 */
  result(isBest: boolean): void {
    for (const tone of isBest ? SPEC.tones.resultBest : SPEC.tones.result) this.tone(tone);
  }

  /** 按钮 / 提示音 */
  tap(): void {
    for (const tone of SPEC.tones.tap) this.tone(tone);
  }

  /** 易碎碎裂 */
  fragileCrack(): void {
    for (const tone of SPEC.tones.fragile) this.tone(tone);
  }

  /** 里程碑（每 5 层） */
  milestone(): void {
    for (const tone of SPEC.tones.milestone) this.tone(tone);
  }

  gameOver(): void {
    for (const tone of SPEC.tones.gameOver) this.tone(tone);
  }

  private tone(o: ToneSpec): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || !this.on) return;
    const t0 = ctx.currentTime + (o.delayMs ?? 0) / 1000;
    const dur = o.durMs / 1000;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(Math.max(20, o.freq), t0);
    if (o.glideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.glideTo), t0 + dur);
    const peak = o.gain ?? 0.06;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(peak, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }
}

/** 浏览器默认上下文（webkit 前缀兜底） */
function defaultContext(): AudioContext | null {
  const scope = globalThis as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
  return Ctor ? new Ctor() : null;
}
