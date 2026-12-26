/**
 * 本地存档（原型用 localStorage 代替服务端存档）
 *
 * 只存"看得见的成长"，不参与判定与计分：
 *   - 最高分（无尽 / 每日按日期）
 *   - 历史最高层数（用于星球点亮）
 *   - 最高连击
 *   - 今日挑战剩余次数（免费 3 次，与 00_global_params.DAILY_ATTEMPTS_FREE 一致）
 *   - 新手引导标记、首次 Perfect 标记、音效开关
 *
 * 正式版这些字段必须由服务端判发（见 tech v2.5 §5.3 / §7.2），这里仅做表现层验证。
 */

import { PLANETS } from './config.js';

const KEY = 'hopW1.profile.v1';

const EMPTY = {
  bestEndless: 0,
  bestDaily: 0,
  dailyDate: '',
  dailyUsed: 0,
  bestLayers: 0,
  bestCombo: 0,
  runs: 0,
  perfectsTotal: 0,
  guideDone: false,
  firstPerfect: false,
  sfx: true,
  haptic: true,
};

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...EMPTY };
    return { ...EMPTY, ...JSON.parse(raw) };
  } catch (e) {
    return { ...EMPTY };
  }
}

function write(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch (e) { /* 隐私模式忽略 */ }
}

export class Profile {
  constructor(dateKey) {
    this.dateKey = dateKey;
    this.data = read();
    // 跨日刷新今日挑战次数
    if (this.data.dailyDate !== dateKey) {
      this.data.dailyDate = dateKey;
      this.data.dailyUsed = 0;
      this.save();
    }
  }

  save() { write(this.data); }

  get sfx() { return this.data.sfx; }
  set sfx(v) { this.data.sfx = !!v; this.save(); }

  get haptic() { return this.data.haptic; }
  set haptic(v) { this.data.haptic = !!v; this.save(); }

  get bestEndless() { return this.data.bestEndless; }
  get bestDaily() { return this.data.bestDaily; }
  get bestLayers() { return this.data.bestLayers; }
  get bestCombo() { return this.data.bestCombo; }

  /** 今日免费次数上限（对齐 00 表 DAILY_ATTEMPTS_FREE = 3） */
  static DAILY_FREE = 3;

  dailyLeft() {
    return Math.max(0, Profile.DAILY_FREE - this.data.dailyUsed);
  }

  /** 开局计入一次今日挑战 */
  consumeDaily() {
    this.data.dailyUsed += 1;
    this.save();
    return this.dailyLeft();
  }

  /** 结算写入；返回是否刷新纪录 */
  record(result) {
    const d = this.data;
    d.runs += 1;
    d.perfectsTotal += result.perfects;
    d.bestLayers = Math.max(d.bestLayers, result.layers);
    d.bestCombo = Math.max(d.bestCombo, result.combo);

    let isBest = false;
    if (result.mode === 'daily') {
      if (result.score > d.bestDaily) { d.bestDaily = result.score; isBest = true; }
    } else if (result.score > d.bestEndless) {
      d.bestEndless = result.score;
      isBest = true;
    }
    this.save();
    return isBest;
  }

  markGuideDone() {
    if (!this.data.guideDone) { this.data.guideDone = true; this.save(); }
  }

  /** 首次 Perfect：只触发一次强反馈 */
  takeFirstPerfect() {
    if (this.data.firstPerfect) return false;
    this.data.firstPerfect = true;
    this.save();
    return true;
  }

  /** 星球点亮：到达过该星球首层即点亮 */
  planets() {
    return PLANETS.map((p) => ({
      id: p.id,
      name: p.name,
      from: p.from,
      color: p.color,
      lit: this.data.bestLayers >= p.from,
    }));
  }

  /** 明日种子倒计时（Asia/Shanghai 00:00 切换） */
  static countdownToNextDay(now = new Date()) {
    const ms = 24 * 3600 * 1000;
    const offset = 8 * 3600 * 1000; // Asia/Shanghai 无夏令时
    const sh = now.getTime() + offset;
    const left = ms - (sh % ms);
    const s = Math.floor(left / 1000);
    const pad = (v) => String(v).padStart(2, '0');
    return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  }
}
