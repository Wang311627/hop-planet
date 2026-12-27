export function fnv1a32(str: string): number;
export function fmix32(h: number): number;
export function deriveSeed(dateKey: string, algoVer: number, salt: string): number;
export function mulberry32(seed: number): () => number;
export function dateKeyCN(date?: Date): string;
export function seedHex(seed: number): string;
