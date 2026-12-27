/**
 * 程序化音效（W3：4 档判定独立音效 + 8 段连击音高递增）
 *
 * 不引入任何音频资源：全部用 WebAudio 振荡器合成，包体 0KB，
 * 也避免微信小游戏 InnerAudioContext 的资源下载与首帧卡顿。
 * 迁移 Cocos 时替换为 AudioManager，事件语义不变。
 *
 * 三档设计约束：
 *  - PERFECT 用上行双音 + 连击音高（tb_combo.sfx_pitch，1.0→1.42 封顶）；
 *  - 稳 用单音短鸣（不抢戏）；
 *  - 险 / 吸附 用低频警示音，与"落空"的下坠音明显区分。
 */

import type { JudgeType } from '../core/types';
import type { Tables } from '../core/tables';
import { hasWebAudio } from '../core/env';

const MASTER_GAIN = 0.16;

type ToneOpts = {
  freq: number;
  durMs: number;
  type?: OscillatorType;
  gain?: number;
  delayMs?: number;
  /** 滑音终点（Hz） */
  glideTo?: number;
};

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private chargeOsc: OscillatorNode | null = null;
  private chargeGain: GainNode | null = null;
  private on = true;

  constructor(private readonly tables: Tables) {}

  get enabled(): boolean {
    return this.on;
  }

  /** 必须在用户手势里调用一次（浏览器自动播放策略）；小游戏无 WebAudio → 静音 */
  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    if (!hasWebAudio()) return;
    const scope = globalThis as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
    if (!Ctor) return;
    try {
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.on ? MASTER_GAIN : 0;
      this.master.connect(this.ctx.destination);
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

  /** 4 档判定音效 + 连击音高（PERFECT 时按 tb_combo 升调，8 段封顶） */
  judge(type: JudgeType, combo = 1): void {
    switch (type) {
      case 'PERFECT': {
        const idx = Math.max(1, Math.min(combo, this.tables.combo.length)) - 1;
        const pitch = this.tables.combo[idx].sfxPitchMilli / 1000;
        this.tone({ freq: 880 * pitch, durMs: 130, type: 'sine', gain: 0.09 });
        this.tone({ freq: 1320 * pitch, durMs: 170, type: 'sine', gain: 0.07, delayMs: 45 });
        break;
      }
      case 'SAFE':
        this.tone({ freq: 620, durMs: 90, type: 'sine', gain: 0.05 });
        break;
      case 'RISKY':
        this.tone({ freq: 300, durMs: 150, type: 'square', gain: 0.045, glideTo: 240 });
        this.tone({ freq: 150, durMs: 120, type: 'sine', gain: 0.06 });
        break;
      case 'SNAPPED':
        this.tone({ freq: 220, durMs: 180, type: 'triangle', gain: 0.07, glideTo: 520 });
        break;
      case 'MISS':
        this.tone({ freq: 320, durMs: 460, type: 'sawtooth', gain: 0.075, glideTo: 70 });
        break;
    }
  }

  /** 起跳：力度越大音越高 */
  jump(power01: number): void {
    const p = Math.max(0, Math.min(1, power01));
    this.tone({ freq: 260 + 180 * p, durMs: 120, type: 'triangle', gain: 0.05, glideTo: 420 + 300 * p });
  }

  /** 蓄力长音：180→520Hz，让"力度"听得见（规划 §3.9 / W1 原型） */
  startCharge(): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || !this.on) return;
    this.stopCharge();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = 180;
    gain.gain.value = 0.0001;
    osc.connect(gain);
    gain.connect(master);
    const t = ctx.currentTime;
    gain.gain.exponentialRampToValueAtTime(0.05, t + 0.05);
    osc.start(t);
    this.chargeOsc = osc;
    this.chargeGain = gain;
  }

  updateCharge(power01: number): void {
    if (!this.chargeOsc || !this.ctx) return;
    const p = Math.max(0, Math.min(1, power01));
    this.chargeOsc.frequency.setTargetAtTime(180 + 340 * p, this.ctx.currentTime, 0.03);
  }

  stopCharge(): void {
    const ctx = this.ctx;
    const osc = this.chargeOsc;
    const gain = this.chargeGain;
    if (!ctx || !osc || !gain) return;
    this.chargeOsc = null;
    this.chargeGain = null;
    try {
      gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.02);
      osc.stop(ctx.currentTime + 0.09);
    } catch {
      /* 已停止 */
    }
  }

  /** 结算：破纪录上行三音 / 普通单音 */
  result(isBest: boolean): void {
    if (isBest) {
      [523.25, 659.25, 880].forEach((f, i) =>
        this.tone({ freq: f, durMs: 220, type: 'sine', gain: 0.07, delayMs: i * 90 }),
      );
    } else {
      this.tone({ freq: 392, durMs: 200, type: 'sine', gain: 0.05 });
    }
  }

  /** 按钮 / 提示音 */
  tap(): void {
    this.tone({ freq: 640, durMs: 50, type: 'sine', gain: 0.04 });
  }

  /** 易碎碎裂 */
  fragileCrack(): void {
    this.tone({ freq: 110, durMs: 90, type: 'square', gain: 0.08 });
    this.tone({ freq: 880, durMs: 60, type: 'sawtooth', gain: 0.05, delayMs: 15 });
  }

  /** 里程碑（每 5 层） */
  milestone(): void {
    this.tone({ freq: 660, durMs: 90, type: 'sine', gain: 0.05 });
    this.tone({ freq: 990, durMs: 90, type: 'sine', gain: 0.05, delayMs: 70 });
    this.tone({ freq: 1320, durMs: 140, type: 'sine', gain: 0.05, delayMs: 140 });
  }

  gameOver(): void {
    this.tone({ freq: 400, durMs: 520, type: 'sawtooth', gain: 0.06, glideTo: 150 });
  }

  private tone(o: ToneOpts): void {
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
