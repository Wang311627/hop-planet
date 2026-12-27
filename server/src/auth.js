/**
 * 登录态与签名（技术方案 v2.5 §7）
 *
 * 本地/云函数均为无状态 HMAC：
 *   token = HMAC_SHA256(uid, AUTH_SECRET)
 *   sign  = HMAC_SHA256(`${uid}|${score}|${seed}`, SIGN_SECRET)
 *
 * 正式环境 AUTH_SECRET / SIGN_SECRET 必须放云开发环境变量，不随代码提交。
 */

import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { fail } from './errors.js';
import { MIN_CLIENT_VERSION } from './config.js';

const AUTH_SECRET = process.env.HOP_AUTH_SECRET || 'HOP_W4_LOCAL_AUTH_SECRET';
const SIGN_SECRET = process.env.HOP_SIGN_SECRET || 'HOP_W4_LOCAL_SIGN_SECRET';

export function hmac(secret, text) {
  return createHmac('sha256', secret).update(String(text)).digest('hex');
}

export function tokenFor(uid) {
  return hmac(AUTH_SECRET, uid).slice(0, 32);
}

export function signScore(uid, score, seed) {
  return hmac(SIGN_SECRET, `${uid}|${score}|${seed}`).slice(0, 32);
}

export function uidFromLoginKey(loginKey) {
  return 'u_' + createHash('sha256').update(String(loginKey)).digest('hex').slice(0, 16);
}

/** 版本号比较：a < b 返回 true */
export function versionLess(a, b) {
  const pa = String(a).split('.').map((x) => Number(x) || 0);
  const pb = String(b).split('.').map((x) => Number(x) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const av = pa[i] ?? 0;
    const bv = pb[i] ?? 0;
    if (av !== bv) return av < bv;
  }
  return false;
}

export function checkVersion(event) {
  if (event && event.version && versionLess(event.version, MIN_CLIENT_VERSION)) {
    return fail(1004, { minVersion: MIN_CLIENT_VERSION });
  }
  return null;
}

export function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

/** 鉴权：失败的返回值是统一错误结构，成功返回 { uid } */
export function requireUser(ctx, event) {
  const uid = event?.uid;
  const token = event?.token;
  if (!uid || !token) return { error: fail(1002) };
  const user = ctx.store.user(uid);
  if (!user || !safeEqual(token, tokenFor(uid))) return { error: fail(1003) };
  if (user.banned) return { error: fail(1003, { reason: 'banned' }) };
  return { uid };
}
