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
  private on = true;

  constructor(private readonly tables: Tables) {}

  get enabled(): boolean {
    return this.on;
  }

  /** 必须在用户手势里调用一次（浏览器自动播放策略） */
  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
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
