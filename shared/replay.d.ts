import type { ReplayInput, ReplayResult } from './types.js';

export function replayRun(input: ReplayInput & { maxJumps?: number }): ReplayResult;
