/**
 * 落点判定（策划 v0.4 §2.4 / 技术方案 §1.4 / §1.5）
 *
 * err 为落点相对目标平台中心的横向误差（有符号，沿跳跃方向），
 * hw = 平台宽度 / 2，PB = 46 × band.perfect_band_mul。
 *
 *   |err| ≤ PB            → PERFECT  连击 +1，计 10 × 倍率
 *   |err| ≤ hw × 0.8      → SAFE     稳，底分，不断连击
 *   |err| ≤ hw            → RISKY    险，仅视觉警示
 *   |err| ≤ hw + SNAP     → SNAPPED  吸附，按险结算
 *   其余                  → MISS     落空
 */

export const TIER = {
  PERFECT: 'PERFECT',
  SAFE: 'SAFE',
  RISKY: 'RISKY',
  SNAPPED: 'SNAPPED',
  MISS: 'MISS',
};

export const TIER_LABEL = {
  PERFECT: 'Perfect',
  SAFE: '稳',
  RISKY: '险',
  SNAPPED: '吸附',
  MISS: '落空',
};

export function judgeTier(err, hw, perfectBand, snapTol) {
  const a = Math.abs(err);
  if (a <= perfectBand) return TIER.PERFECT;
  if (a <= hw * 0.8) return TIER.SAFE;
  if (a <= hw) return TIER.RISKY;
  if (a <= hw + snapTol) return TIER.SNAPPED;
  return TIER.MISS;
}

/** 判定档位对应的展示色 */
export const TIER_COLOR = {
  PERFECT: '#FFD75F',
  SAFE: '#E8F4FF',
  RISKY: '#FF8A6A',
  SNAPPED: '#FFB886',
  MISS: '#FF5C4A',
};
