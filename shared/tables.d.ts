import type {
  BandInfo,
  ComboInfo,
  PlatformTypeId,
  PlatformTypeInfo,
  PlanetInfo,
  TablesBundle,
} from './types.js';

export const Q: number;
export const UNIT_MICRO: number;
export const UNIT_Q: Record<number, { x: number; y: number }>;
export function unitQ(dirDeg: number): { x: number; y: number };

export class Tables {
  constructor(bundle: TablesBundle);
  readonly global: Map<string, number | string>;
  readonly planets: PlanetInfo[];
  readonly bands: BandInfo[];
  readonly platformTypes: Map<PlatformTypeId, PlatformTypeInfo>;
  readonly combo: ComboInfo[];
  readonly score: Map<string, number | string>;
  readonly charge: Int32Array;
  num(key: string): number;
  bool(key: string): boolean;
  rule(key: string): number;
  planetFor(layer: number): PlanetInfo;
  bandFor(layer: number): BandInfo;
  isPlanetFirstLayer(layer: number): boolean;
  platformType(id: PlatformTypeId): PlatformTypeInfo;
  assertChargeTable(): void;
}
