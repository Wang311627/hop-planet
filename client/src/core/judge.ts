/**
 * 落点判定（技术方案 v2.5 §1.4 / §4.3，策划 v0.4 §2.4）
 *
 * 整数判定链（单位毫寸 = 1/1000 px）：
 *   |err| ≤ PB(46 × band.perfect_band_mul) → PERFECT
 *   |err| ≤ hw × 0.8                        → SAFE
 *   |err| ≤ hw                              → RISKY
 *   |err| ≤ hw + SNAP(8)                    → SNAPPED（落点吸到边缘内侧 4px）
 *   其余                                     → MISS
 *
 * OBB：平台按 dir 旋转，落点必须投影到平台"沿跳跃方向"的局部轴上再比较半宽，
 * 不能直接用欧氏距离（否则 ±55° 会把横向偏移算进误差）。
 */

import { Q, UNIT_MICRO, unitQ } from './tables';
import type { JudgeResult, JudgeType } from './types';

export interface JudgeInput {
  /** 起跳平台中心（毫寸） */
  fromXQ: number;
  fromYQ: number;
  /** 目标平台方向（0 / ±55） */
  dirDeg: number;
  /** 本次跳跃距离（毫寸） */
  distanceQ: number;
  /** 目标平台中心（毫寸） */
  targetXQ: number;
  targetYQ: number;
  /** 目标平台宽度（毫寸） */
  widthQ: number;
  /** Perfect 半宽乘子（毫，1.4 → 1400） */
  perfectBandMulMilli: number;
  /** PERFECT_BAND_PX（毫寸，46000） */
  perfectBandQ: number;
  /** SNAP_TOL_PX（毫寸，8000） */
  snapTolQ: number;
}

export interface JudgeOutput extends JudgeResult {
  hwQ: number;
  perfectQ: number;
}

export function judgeLanding(input: JudgeInput): JudgeOutput {
  const u = unitQ(input.dirDeg);
  const landingXQ = input.fromXQ + Math.round((input.distanceQ * u.x) / UNIT_MICRO);
  const landingYQ = input.fromYQ + Math.round((input.distanceQ * u.y) / UNIT_MICRO);

  // 落点相对平台中心的位移，投影到"沿跳跃方向"的本地轴
  // u 为毫单位（819152 = sin55），两处毫单位相乘需再除 1000
  const dxQ = landingXQ - input.targetXQ;
  const dyQ = landingYQ - input.targetYQ;
  const errQ = Math.round((dxQ * u.x + dyQ * u.y) / UNIT_MICRO);

  const hwQ = Math.floor(input.widthQ / 2);
  const perfectQ = Math.round((input.perfectBandQ * input.perfectBandMulMilli) / 1000);
  const softQ = Math.floor((hwQ * 8) / 10); // 稳区上限 = 半宽 80%

  let type: JudgeType;
  let snappedErrQ: number | undefined;
  const abs = Math.abs(errQ);
  if (abs <= perfectQ) type = 'PERFECT';
  else if (abs <= softQ) type = 'SAFE';
  else if (abs <= hwQ) type = 'RISKY';
  else if (abs <= hwQ + input.snapTolQ) {
    type = 'SNAPPED';
    // 吸附：落点被拉回边缘内侧 4px（表现层用，不参与计分）
    const inner = Math.max(0, hwQ - 4 * Q);
    snappedErrQ = errQ > 0 ? inner : -inner;
  } else type = 'MISS';

  return { type, errQ, snappedErrQ, landingXQ, landingYQ, hwQ, perfectQ };
}
