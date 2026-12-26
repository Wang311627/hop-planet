/**
 * 种子与随机数（技术方案 v2.5 §4.2 / 策划 v0.4 §3.4）
 *
 *  seed = fmix32(fnv1a32(`${dateKey}|${algoVer}|${salt}`))
 *  rng  = mulberry32(seed)
 *
 * 纯整数运算，客户端 / Node 单测 / 服务端必须共用同一份实现（shared 真源）。
 * 禁止在此文件使用 Math.random / Date.now。
 */

const encoder = new TextEncoder();

/** FNV-1a 32 位（对 UTF-8 字节运算） */
export function fnv1a32(str: string): number {
  let h = 0x811c9dc5;
  const bytes = encoder.encode(str);
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** MurmurHash3 fmix32 终结混合 */
export function fmix32(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/** 派生种子 */
export function deriveSeed(dateKey: string, algoVer: number, salt: string): number {
  return fmix32(fnv1a32(`${dateKey}|${algoVer}|${salt}`));
}

/** mulberry32：[0,1) 序列，同 seed 完全一致 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function next(): number {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Asia/Shanghai 自然日 YYYYMMDD */
export function dateKeyCN(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}${get('month')}${get('day')}`;
}

/** 种子展示用 */
export function seedHex(seed: number): string {
  return '0x' + (seed >>> 0).toString(16).padStart(8, '0');
}
