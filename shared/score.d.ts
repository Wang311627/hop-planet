import type { JudgeType, PlatformTypeId, TablesLike } from './types.js';

export class ScoreSystem {
  constructor(tables: TablesLike);
  readonly tables: TablesLike;
  score: number;
  combo: number;
  maxCombo: number;
  perfects: number;
  layers: number;
  coin: number;
  coinToday: number;
  reset(): void;
  onLand(tier: JudgeType, platformType: PlatformTypeId): void;
  multiplierMilli(): number;
  onRevive(): void;
  finalize(): number;
}
