export class ReplayRecorder {
  constructor(maxBytes?: number);
  readonly count: number;
  push(chargeMs: number): void;
  serialize(): { b64: string; truncated: boolean; bytes: number; count: number };
  reset(): void;
}

export function decodeTrace(b64: string): number[];
export function encodeTrace(
  list: number[],
  maxBytes?: number,
): { b64: string; truncated: boolean; bytes: number; count: number };
export function bytesToBase64(bytes: number[] | Uint8Array): string;
export function base64ToBytes(b64: string): number[];
