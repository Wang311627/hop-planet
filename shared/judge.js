/**
 * 落点判定（技术方案 v2.5 §1.4 / §4.3）
 *
 * 整数判定链（单位毫寸 = 1/1000 px）：
 *   |err| ≤ PB(46 × band.perfect_band_mul) → PERFECT
 *   |err| ≤ hw × 0.8                        → SAFE
 *   |err| ≤ hw                              → RISKY
 *   |err| ≤ hw + SNAP(8)                    → SNAPPED（落点吸到边缘内侧 4px）
 *   其余                                     → MISS
 *
 * OBB：平台按 dir 旋转，落点投影到"沿跳跃方向"的局部轴上再比较半宽。
 */

import { Q, UNIT_MICRO, unitQ } from './tables.js';

/** @param {import('./types.js').JudgeInput} input */
export function judgeLanding(input) {
  const u = unitQ(input.dirDeg);
  const landingXQ = input.fromXQ + Math.round((input.distanceQ * u.x) / UNIT_MICRO);
  const landingYQ = input.fromYQ + Math.round((input.distanceQ * u.y) / UNIT_MICRO);

  const dxQ = landingXQ - input.targetXQ;
  const dyQ = landingYQ - input.targetYQ;
  const errQ = Math.round((dxQ * u.x + dyQ * u.y) / UNIT_MICRO);

  const hwQ = Math.floor(input.widthQ / 2);
  const perfectQ = Math.round((input.perfectBandQ * input.perfectBandMulMilli) / 1000);
  const softQ = Math.floor((hwQ * 8) / 10);

  let type;
  let snappedErrQ;
  const abs = Math.abs(errQ);
  if (abs <= perfectQ) type = 'PERFECT';
  else if (abs <= softQ) type = 'SAFE';
  else if (abs <= hwQ) type = 'RISKY';
  else if (abs <= hwQ + input.snapTolQ) {
    type = 'SNAPPED';
    const inner = Math.max(0, hwQ - 4 * Q);
    snappedErrQ = errQ > 0 ? inner : -inner;
  } else type = 'MISS';

  return { type, errQ, snappedErrQ, landingXQ, landingYQ, hwQ, perfectQ };
}
