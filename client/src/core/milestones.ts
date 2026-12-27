/**
 * 连击里程碑（规划文档 §4.2 / W1 原型）
 *
 * 只影响表现层，不改判定与计分：达到 5/10/20/30/50 连时给大字、定格、专属音效。
 * 放在 core 里是为了让 HUD、结算页和测试共用同一份档位，避免三处各写一套。
 */

export const COMBO_MILESTONES = [5, 10, 20, 30, 50] as const;

export function isMilestone(combo: number): boolean {
  return (COMBO_MILESTONES as readonly number[]).includes(combo);
}

/** 距下一个里程碑还差几个 Perfect；已超过 50 连返回 null */
export function nextMilestone(combo: number): { next: number; need: number } | null {
  const next = (COMBO_MILESTONES as readonly number[]).find((m) => m > combo);
  return next ? { next, need: next - combo } : null;
}
