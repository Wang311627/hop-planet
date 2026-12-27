/**
 * adVerify（云函数：cloudfunctions/adVerify）
 *
 * 7 个场景：revive / double / dailyRetry / coinChest / questBonus / skinTrial / interstitial
 * 校验链（技术方案 v2.5 §8.2）：
 *   场景白名单 → nonce → 日限 → 最小间隔 → 复活门槛 → 金币上限
 *
 * 本地没有广告 SDK，"看完了"由 nonce 证明；正式版把 nonce 换成
 * wx 广告回调的服务端凭证（或 cloudbase 广告校验接口）即可。
 */

import { checkVersion, requireUser } from '../auth.js';
import { AD_SCENES, SCENE_TO_PLACEMENT, adPlacements, tables } from '../config.js';
import { defaultContext } from '../context.js';
import { fail, ok } from '../errors.js';
import { fnv1a32 } from '../../../shared/rng.js';

const COIN_CHEST_MIN = 150;
const COIN_CHEST_MAX = 300;
const QUEST_BONUS = 150;

export async function main(event = {}, ctx = defaultContext) {
  const versionError = checkVersion(event);
  if (versionError) return versionError;

  const auth = requireUser(ctx, event);
  if (auth.error) return auth.error;
  const { uid } = auth;

  if (!ctx.store.rateOk(uid, 30)) return fail(5002);

  const payload = event.payload ?? {};
  const scene = String(payload.scene ?? '');
  if (!AD_SCENES.includes(scene)) return fail(3004, { scene });

  const placementId = SCENE_TO_PLACEMENT[scene];
  const placement = adPlacements.get(placementId);
  if (!placement) return fail(3004, { placementId });

  const nonce = payload.nonce;
  if (typeof nonce !== 'string' || nonce.length < 8) return fail(3001, { field: 'nonce' });
  if (!ctx.store.useNonce(uid, nonce)) return fail(3002, { nonce });

  const save = ctx.store.getSave(uid);
  const usage = ctx.store.adUsage(uid, scene);
  const dailyCap = Number(placement.daily_cap ?? 0);
  const minIntervalSec = Number(placement.min_interval_sec ?? 0);
  const now = ctx.now();

  // 业务硬上限（每日挑战加次数：最多 2 次）优先于广告平台日限；
  // 先判断再落库，避免后续 3003/3005 失败却已加次数
  if (scene === 'dailyRetry') {
    const st = ctx.store.dailyState(uid);
    if (st.extra >= 2) return fail(4009, { daily: st });
  }

  if (dailyCap > 0 && usage.count >= dailyCap) {
    return fail(3003, { scene, cap: dailyCap, count: usage.count });
  }
  if (minIntervalSec > 0 && usage.lastAt > 0 && now - usage.lastAt < minIntervalSec * 1000) {
    return fail(3005, {
      scene,
      minIntervalSec,
      retryAfterMs: minIntervalSec * 1000 - (now - usage.lastAt),
    });
  }

  if (scene === 'dailyRetry') {
    const retry = ctx.store.addDailyRetry(uid);
    if (!retry.ok) return fail(4009, { daily: retry });
  }

  // 复活门槛：本局分数 ≥ 个人最高 × 0.8；best=0 不弹（W3 口径）
  if (scene === 'revive') {
    const runScore = Number(payload.runScore ?? 0);
    if (!Number.isFinite(runScore) || runScore < 0) return fail(1001, { field: 'runScore' });
    if (save.bestScore <= 0 || runScore * 100 < save.bestScore * 80) {
      return fail(4005, { runScore, bestScore: save.bestScore, threshold: Math.floor(save.bestScore * 0.8) });
    }
  }

  let coinGranted = 0;
  if (scene === 'coinChest') {
    const left = Math.max(0, tables.rule('COIN_DAILY_CAP') - save.coinToday);
    if (left <= 0) return fail(3005, { scene, reason: 'coin_cap' });
    const span = COIN_CHEST_MAX - COIN_CHEST_MIN + 1;
    const reward = COIN_CHEST_MIN + (fnv1a32(`${uid}|${ctx.store.dateKey()}|${nonce}`) % span);
    coinGranted = ctx.store.creditCoin(uid, Math.min(reward, left));
  } else if (scene === 'questBonus') {
    coinGranted = ctx.store.creditCoin(uid, QUEST_BONUS);
  }

  usage.count += 1;
  usage.lastAt = now;

  const st = ctx.store.dailyState(uid);
  return ok({
    scene,
    placementId,
    coinGranted,
    save: {
      coin: ctx.store.getSave(uid).coin,
      coinToday: ctx.store.getSave(uid).coinToday,
    },
    usage: { count: usage.count, cap: dailyCap, minIntervalSec },
    daily: { used: st.used, limit: st.limit, left: Math.max(0, st.limit - st.used) },
  });
}
