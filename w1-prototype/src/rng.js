/**
 * 种子与随机数（3.4 每日挑战）
 *
 *  seedStr = YYYYMMDD + "|" + ALGO_VER + "|" + SALT
 *  seed    = murmur3_fmix32( fnv1a32(seedStr) )
 *  rng     = mulberry32(seed)
 *
 * 全部纯整数运算，客户端 / Node 自测 / 后续服务端可共用同一份实现。
 */

const encoder = new TextEncoder();

/** FNV-1a 32 位（对 UTF-8 字节运算） */
export function fnv1a32(str) {
  let h = 0x811c9dc5;
  const bytes = encoder.encode(str);
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** MurmurHash3 的 fmix32 终结混合 */
export function fmix32(h) {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/** 派生当日种子（u32） */
export function deriveSeed(dateKey, algoVer, salt) {
  return fmix32(fnv1a32(`${dateKey}|${algoVer}|${salt}`));
}

/** mulberry32：返回 [0,1) 的函数；同 seed 序列完全一致 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Asia/Shanghai 自然日的 YYYYMMDD（每日 00:00 切换） */
export function dateKeyCN(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}${get('month')}${get('day')}`;
}

/** 种子转 8 位十六进制展示 */
export function seedHex(seed) {
  return '0x' + (seed >>> 0).toString(16).padStart(8, '0');
}
