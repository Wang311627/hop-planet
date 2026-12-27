/**
 * 蓄力 → 距离（技术方案 v2.5 §1.4）
 *
 * 运行期只做整数查表：t(ms) → D_q（毫寸），全部来自构建期生成的 tb_charge.json。
 * 禁止运行期 Math.pow（JSCore / V8 末位差异会破坏回放一致性）。
 */

import { Q } from './tables.js';

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export class ChargeTable {
  /** @param {import('./types.js').TablesLike} tables */
  constructor(tables) {
    this.tables = tables;
  }

  /** 蓄力毫秒取整并夹到 [0, T_MAX]（回放存的就是这个整数） */
  clampMs(tMs) {
    const max = this.tables.num('T_MAX_CHARGE_MS');
    return Math.round(clamp(tMs, 0, max));
  }

  /** 跳跃距离（毫寸） */
  distanceQ(tMs, airtimeMulMilli = 1000) {
    const t = this.clampMs(tMs);
    return Math.round((this.tables.charge[t] * airtimeMulMilli) / 1000);
  }

  /** 归一化力度 p（毫，1000 = 1.0），由 D = 140 + 840p 反解 */
  powerMilli(tMs) {
    const t = this.clampMs(tMs);
    return Math.round(((this.tables.charge[t] - 140 * Q) * 1000) / (840 * Q));
  }

  /** 反查：飞 distanceQ 需要多少毫秒蓄力（仅调试/教学辅助） */
  chargeMsForDistanceQ(distanceQ, airtimeMulMilli = 1000) {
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
