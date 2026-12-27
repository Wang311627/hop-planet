/**
 * 输入 trace 编解码（技术方案 v2.5 §4.5 / §9.2）
 *
 *  varint + zigzag 差分：push(chargeMs) 存的是相邻蓄力差
 *  上限 INPUT_LOG_MAX_BYTES = 1024 字节；超出截断并标记 truncated
 *
 * 客户端录制、服务端解码必须共用本文件（否则字节边界会差一跳）。
 */

const DEFAULT_MAX_BYTES = 1024;

function zigzag(n) {
  return n >= 0 ? n * 2 : -n * 2 - 1;
}

function unzigzag(v) {
  return v % 2 === 0 ? v / 2 : -(v + 1) / 2;
}

function writeVarint(buf, value) {
  let v = value;
  while (v >= 0x80) {
    buf.push((v & 0x7f) | 0x80);
    v = Math.floor(v / 0x80);
  }
  buf.push(v);
}

/** @returns {number | null} null = 末尾截断，整个 varint 丢弃 */
function readVarint(bytes, pos) {
  let result = 0;
  let mult = 1;
  let i = pos;
  while (i < bytes.length) {
    const b = bytes[i++];
    result += (b & 0x7f) * mult;
    if ((b & 0x80) === 0) return { value: result, next: i };
    mult *= 128;
    if (mult > 0x10000000) return null;
  }
  return null;
}

function bytesToBase64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function base64ToBytes(b64) {
  if (typeof b64 !== 'string') return [];
  if (typeof Buffer !== 'undefined') return Array.from(Buffer.from(b64, 'base64'));
  const bin = atob(b64);
  const out = new Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export class ReplayRecorder {
  constructor(maxBytes = DEFAULT_MAX_BYTES) {
    this.maxBytes = maxBytes;
    this.last = 0;
    this.buf = [];
    this.count = 0;
  }

  push(chargeMs) {
    const t = Math.round(chargeMs);
    writeVarint(this.buf, zigzag(t - this.last));
    this.last = t;
    this.count += 1;
  }

  /** 返回 { b64, truncated, bytes, count } */
  serialize() {
    const truncated = this.buf.length > this.maxBytes;
    const bytes = truncated ? this.buf.slice(0, this.maxBytes) : this.buf.slice();
    return { b64: bytesToBase64(bytes), truncated, bytes: bytes.length, count: this.count };
  }

  reset() {
    this.last = 0;
    this.buf = [];
    this.count = 0;
  }
}

/** 解码 base64 trace → 逐跳蓄力毫秒（末尾被截断的半条 varint 自动丢弃） */
export function decodeTrace(b64) {
  const bytes = base64ToBytes(b64);
  const out = [];
  let pos = 0;
  let last = 0;
  while (pos < bytes.length) {
    const r = readVarint(bytes, pos);
    if (!r) break;
    last += unzigzag(r.value);
    out.push(last);
    pos = r.next;
  }
  return out;
}

/** 调试 / 单测：把毫秒数组编码成 base64 */
export function encodeTrace(list, maxBytes = DEFAULT_MAX_BYTES) {
  const rec = new ReplayRecorder(maxBytes);
  for (const t of list) rec.push(t);
  return rec.serialize();
}

export { bytesToBase64, base64ToBytes };
