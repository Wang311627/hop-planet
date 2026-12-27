export type AdChannel = 'ad' | 'free' | 'coin' | 'auto';

export interface AdFallbackRule {
  freeDaily: number;
  coinCost: number;
  label: string;
}

export const AD_ENABLED_DEFAULT: boolean;
export const AD_FALLBACK: Record<'revive' | 'double' | 'dailyRetry', AdFallbackRule>;
export const FALLBACK_SCENES: string[];

export function resolveAdEnabled(raw: string | undefined): boolean;
export function fallbackFor(scene: string): AdFallbackRule | null;
export function pickChannel(
  requested: AdChannel,
  state: { adEnabled: boolean; freeLeft: number; coin: number; cost: number },
): 'ad' | 'free' | 'coin' | 'none';
