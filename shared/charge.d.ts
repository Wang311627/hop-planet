import type { TablesLike } from './types.js';

export function clamp(v: number, lo: number, hi: number): number;

export class ChargeTable {
  constructor(tables: TablesLike);
  clampMs(tMs: number): number;
  distanceQ(tMs: number, airtimeMulMilli?: number): number;
  powerMilli(tMs: number): number;
  chargeMsForDistanceQ(distanceQ: number, airtimeMulMilli?: number): number;
}
