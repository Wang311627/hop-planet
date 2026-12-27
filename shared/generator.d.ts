import type { Layer, TablesLike } from './types.js';

export const WINDOW_SIZE: number;
export const LOOKAHEAD_LAYERS: number;

export interface GeneratorOptions {
  keepAll?: boolean;
}

export class PlatformGenerator {
  constructor(seed: number, tables: TablesLike, opts?: GeneratorOptions);
  readonly seed: number;
  rngConsumed: number;
  readonly lastIndex: number;
  readonly windowStartIndex: number;
  getLayer(i: number): Layer | undefined;
  ensureWindow(playerLayer: number): void;
  generateTo(n: number): Layer;
  appendLayers(n: number): void;
}

export function generateLayers(seed: number, tables: TablesLike, n: number): Layer[];
