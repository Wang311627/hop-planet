/**
 * 每日挑战种子（技术方案 v2.5 §9.1）
 *
 *   dateKey = YYYYMMDD（Asia/Shanghai）
 *   seed    = fmix32(fnv1a32(dateKey + "|" + algoVer + "|" + SALT))
 *
 * SALT 仅存在服务端，客户端拿不到 → 无法提前算出未来日期的平台序列。
 * 定时器在本地由"按需派生 + 缓存"替代（云函数版每小时 / 每日 00:05 预热）。
 */

import { deriveSeed, dateKeyCN } from '../../shared/rng.js';

export const ALGO_VER = 1;

/** 生产环境必须通过环境变量覆盖，且不得随客户端下发 */
export const DAILY_SEED_SALT = process.env.HOP_DAILY_SALT || 'HOP_PLANET_W4_LOCAL_SALT';

/**
 * @param {string} dateKey
 * @returns {{ dateKey: string, algoVer: number, seed: number }}
 */
export function makeDailySeed(dateKey) {
  return {
    dateKey,
    algoVer: ALGO_VER,
    seed: deriveSeed(dateKey, ALGO_VER, DAILY_SEED_SALT),
  };
}

/** 服务器当前自然日（测试可注入 now） */
export function currentDateKey(nowMs = Date.now()) {
  return dateKeyCN(new Date(nowMs));
}
