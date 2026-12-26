/**
 * 复活门槛（技术方案 v2.5 §4.6 / §10 W3）
 *
 * 规则：本局分数 ≥ 个人最高分 80%，且本局未复活过，才弹复活窗。
 * 边界口径：
 *  - best = 0（无历史成绩）时**不弹**：否则 80% 门槛恒成立，首局就会被广告打断；
 *    这项在 W3 验收里被明确要求覆盖（"用例覆盖 best=0"）。
 *  - 门槛比较用整数乘法，避免浮点：score × 100 ≥ best × 80。
 */

/** 0.8 门槛（技术方案 §4.6；改动需同步服务端与策划） */
export const REVIVE_SCORE_RATIO_PCT = 80;

export interface ReviveGateInput {
  score: number;
  /** 个人历史最高分（本局之前的值） */
  best: number;
  /** 本局是否已经复活过（每局 1 次） */
  revived: boolean;
}

export type ReviveGateReason = 'ok' | 'no_best' | 'already_revived' | 'below_threshold';

export interface ReviveGateResult {
  eligible: boolean;
  reason: ReviveGateReason;
  /** 门槛分（best × 80%，向下取整），调试/HUD 展示用 */
  threshold: number;
}

export function canOfferRevive(input: ReviveGateInput): ReviveGateResult {
  const best = Math.max(0, Math.round(input.best));
  const score = Math.max(0, Math.round(input.score));
  const threshold = Math.floor((best * REVIVE_SCORE_RATIO_PCT) / 100);

  if (input.revived) return { eligible: false, reason: 'already_revived', threshold };
  if (best <= 0) return { eligible: false, reason: 'no_best', threshold };
  if (score * 100 < best * REVIVE_SCORE_RATIO_PCT) {
    return { eligible: false, reason: 'below_threshold', threshold };
  }
  return { eligible: true, reason: 'ok', threshold };
}
