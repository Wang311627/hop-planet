/**
 * 程序化音效（WebAudio，零音频资源、零版权风险）
 *
 * 规划文档 §3.9 的 P0 项是"强化 Combo 音效"：
 *   - 蓄力：音高随 p 上升（p 就是玩家看到的力度，声音与视觉同源）
 *   - Perfect：音高按 05_combo_table 的 sfx_pitch 逐档升高（1.00 → 1.42）
 *   - 连击里程碑：两段上行琶音，与视觉大字同一帧
 *   - 险 / 吸附：短促低频提示；落空：下滑音；易碎碎裂：噪声爆
 *
 * 首次手势后才创建 AudioContext（避免浏览器自动播放拦截）。
 */

import { COMBO_TABLE } from './config.js';

export class Audio {
  constructor(enabled = true) {
    this.enabled = enabled;
    this.ctx = null;
    this.chargeOsc = null;
    this.chargeGain = null;
    this.master = 1;
  }

  setEnabled(v) {
    this.enabled = !!v;
    if (this.enabled) this.unlock();
    else this.stopCharge();
  }

  /** 必须在用户手势里调用一次 */
  unlock() {
    if (!this.enabled) return;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  get t() { return this.ctx ? this.ctx.currentTime : 0; }

  _tone({ freq = 440, dur = 0.12, type = 'sine', gain = 0.2, slideTo = null, delay = 0 }) {
    if (!this.enabled || !this.ctx) return;
    const t0 = this.t + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  _noise({ dur = 0.25, gain = 0.25, filter = 1200 }) {
    if (!this.enabled || !this.ctx) return;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = filter;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(bp); bp.connect(g); g.connect(this.master);
    src.start();
  }

  /* ---------------- 蓄力 ---------------- */

  startCharge() {
    if (!this.enabled || !this.ctx) return;
    this.stopCharge();
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = 180;
    g.gain.value = 0.0001;
    osc.connect(g); g.connect(this.master);
    osc.start();
    g.gain.exponentialRampToValueAtTime(0.06, this.t + 0.05);
    this.chargeOsc = osc;
    this.chargeGain = g;
  }

  /** p ∈ [0,1]，音高 180 → 520Hz，让"力度"听得见 */
  updateCharge(p) {
    if (!this.chargeOsc || !this.ctx) return;
    this.chargeOsc.frequency.setTargetAtTime(180 + 340 * p, this.t, 0.03);
  }

  stopCharge() {
    if (!this.chargeOsc || !this.ctx) return;
    const osc = this.chargeOsc;
    const g = this.chargeGain;
    this.chargeOsc = null;
    this.chargeGain = null;
    try {
      g.gain.setTargetAtTime(0.0001, this.t, 0.02);
      osc.stop(this.t + 0.09);
    } catch (e) { /* 已停止 */ }
  }

  /* ---------------- 事件音 ---------------- */

  jump() {
    this._tone({ freq: 520, slideTo: 780, dur: 0.09, type: 'triangle', gain: 0.16 });
  }

  landSafe() {
    this._tone({ freq: 300, dur: 0.07, type: 'sine', gain: 0.1 });
  }

  landRisky() {
    this._tone({ freq: 190, dur: 0.1, type: 'square', gain: 0.08 });
  }

  snap() {
    this._tone({ freq: 240, slideTo: 320, dur: 0.1, type: 'sawtooth', gain: 0.09 });
  }

  /** Perfect：音高按连击档位升高（05_combo_table.sfx_pitch） */
  perfect(combo) {
    const idx = Math.min(Math.max(combo, 1), COMBO_TABLE.length);
    const pitch = COMBO_TABLE[idx - 1].pitch;
    this._tone({ freq: 660 * pitch, dur: 0.11, type: 'sine', gain: 0.2 });
    this._tone({ freq: 990 * pitch, dur: 0.09, type: 'sine', gain: 0.1, delay: 0.02 });
  }

  /** 连击里程碑：短促三连音，情绪峰值 */
  milestone() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => this._tone({
      freq: f, dur: 0.16, type: 'triangle', gain: 0.16, delay: i * 0.06,
    }));
  }

  miss() {
    this._tone({ freq: 380, slideTo: 90, dur: 0.42, type: 'sawtooth', gain: 0.14 });
  }

  breakFragile() {
    this._noise({ dur: 0.32, gain: 0.22, filter: 900 });
    this._tone({ freq: 160, slideTo: 60, dur: 0.3, type: 'square', gain: 0.1 });
  }

  /** 结算：破纪录 / 普通 */
  result(isBest) {
    if (isBest) {
      [523.25, 659.25, 880].forEach((f, i) => this._tone({
        freq: f, dur: 0.22, type: 'sine', gain: 0.18, delay: i * 0.09,
      }));
    } else {
      this._tone({ freq: 392, dur: 0.2, type: 'sine', gain: 0.12 });
    }
  }

  /** 按钮 / 提示音 */
  tap() {
    this._tone({ freq: 640, dur: 0.05, type: 'sine', gain: 0.07 });
  }
}
