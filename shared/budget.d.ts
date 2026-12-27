export const MAIN_LIMIT_BYTES: number;
export const MAIN_TARGET_BYTES: number;
export const SUB_THEME_LIMIT_BYTES: number;

export function formatMb(bytes: number): string;

export interface BudgetItem {
  name: string;
  bytes: number;
  limit: number;
  target?: number;
  ok: boolean;
}

export function evaluateBudget(input: { mainBytes: number; subThemeBytes: number }): {
  ok: boolean;
  items: BudgetItem[];
  message: string;
};
