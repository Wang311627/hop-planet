/**
 * 蓄力 → 距离（技术方案 v2.5 §1.4）
 *
 * 运行期只做整数查表：t(ms) → D_q（毫寸），全部来自构建期生成的 tb_charge.json。
 * 禁止在运行期使用 Math.pow（JSCore / V8 末位差异会破坏回放一致性）。
 */

import { Q, type Tables } from './tables';

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export class ChargeTable {
  constructor(private readonly tables: Tables) {}

  /** 蓄力毫秒取整并夹到 [0, T_MAX]（回放存的就是这个整数） */
  clampMs(tMs: number): number {
    const max = this.tables.num('T_MAX_CHARGE_MS');
    return Math.round(clamp(tMs, 0, max));
  }

  /**
   * 跳跃距离（毫寸）
   * @param tMs 蓄力毫秒（整数）
   * @param airtimeMulMilli 滞空乘子（深海 ×1.25 → 1250）
   */
  distanceQ(tMs: number, airtimeMulMilli = 1000): number {
    const t = this.clampMs(tMs);
    return Math.round((this.tables.charge[t] * airtimeMulMilli) / 1000);
  }

  /** 归一化力度 p（毫，1000 = 1.0）。由 D = 140 + 840p 反解，不做二次曲线 */
  powerMilli(tMs: number): number {
    const t = this.clampMs(tMs);
    return Math.round(((this.tables.charge[t] - 140 * Q) * 1000) / (840 * Q));
  }

  /** 反查：飞 distanceQ 需要多少毫秒蓄力（仅调试/教学辅助，判定链不依赖） */
  chargeMsForDistanceQ(distanceQ: number, airtimeMulMilli = 1000): number {
    const target = Math.max(0, Math.round(distanceQ));
    const arr = this.tables.charge;
    let lo = 0;
    let hi = arr.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (Math.round((arr[mid] * airtimeMulMilli) / 1000) < target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
}
