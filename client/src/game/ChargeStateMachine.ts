/**
 * 蓄力状态机（技术方案 v2.5 §4.1）
 *
 *  IDLE ──press──▶ CHARGING ──release(≥30ms)──▶ 交给 GameSession 起跳
 *    ▲                  │
 *    └── LANDING_LOCK ◀──┘（落地锁定：冰晶 150ms）
 *
 * 两条容易做错的规则：
 *  1) 死区 30ms：小于它松手 = 误触，不起跳、不入 trace。
 *  2) 输入缓冲：锁定期间的 press 必须入 buffer，锁定结束下一帧立即进入 CHARGING，
 *     且 chargeMs 从锁定结束时刻起算（不能把锁定时间算进蓄力）。
 */

import type { Tables } from '../core/tables';

export type ChargeState = 'IDLE' | 'CHARGING' | 'LANDING_LOCK';

export type PressResult = 'charging' | 'buffered' | 'ignored';

export class ChargeStateMachine {
  state: ChargeState = 'IDLE';
  chargeMs = 0;

  private isDown = false;
  private pendingPress = false;
  private lockRemainMs = 0;

  constructor(private readonly tables: Tables) {}

  reset(): void {
    this.state = 'IDLE';
    this.chargeMs = 0;
    this.isDown = false;
    this.pendingPress = false;
    this.lockRemainMs = 0;
  }

  press(): PressResult {
    if (this.state === 'LANDING_LOCK') {
      this.isDown = true;
      this.pendingPress = true;
      return 'buffered';
    }
    if (this.state === 'CHARGING') {
      this.isDown = true;
      return 'ignored';
    }
    this.isDown = true;
    this.beginCharge();
    return 'charging';
  }

  /** 松手；返回取整后的蓄力毫秒，null 表示未起跳（死区/非蓄力态） */
  release(): number | null {
    this.isDown = false;
    if (this.state !== 'CHARGING') return null;
    const t = Math.round(this.chargeMs);
    this.state = 'IDLE';
    this.chargeMs = 0;
    if (t < this.tables.num('CHARGE_DEADZONE_MS')) return null; // 误触
    return t;
  }

  /** 落地锁定（冰晶星打滑 / 易碎抖动），锁定期间按键入 buffer */
  startLock(ms: number): void {
    if (ms <= 0) return;
    this.state = 'LANDING_LOCK';
    this.lockRemainMs = ms;
    this.chargeMs = 0;
  }

  tick(dtMs: number): void {
    if (this.state === 'CHARGING') {
      const max = this.tables.num('T_MAX_CHARGE_MS');
      this.chargeMs = Math.min(max, this.chargeMs + dtMs);
      return;
    }
    if (this.state === 'LANDING_LOCK') {
      this.lockRemainMs -= dtMs;
      if (this.lockRemainMs > 0) return;
      this.lockRemainMs = 0;
      this.state = 'IDLE';
      if (this.pendingPress && this.isDown) {
        this.pendingPress = false;
        this.beginCharge(); // chargeMs 从锁定结束这一帧起算
      } else {
        this.pendingPress = false;
      }
    }
  }

  /** 归一化蓄力进度（0..1，线性），仅调试展示；力度条要显示 p 时用 ChargeTable.powerMilli */
  chargeProgress(): number {
    return this.chargeMs / this.tables.num('T_MAX_CHARGE_MS');
  }

  private beginCharge(): void {
    this.state = 'CHARGING';
    this.chargeMs = 0;
  }
}
