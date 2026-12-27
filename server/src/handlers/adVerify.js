/**
 * adVerify（云函数：cloudfunctions/adVerify）
 *
 * W5 追加口径「广告留接口、默认不接」：
 *   - `adEnabled` 默认 false（服务端 HOP_AD_ENABLED=1 打开）：默认不弹广告、不发广告奖励。
 *   - 三个核心位（revive / double / dailyRetry）走兜底链路：每日免费 1 次 → 金币消耗。
 *   - 其余只靠广告的场景（coinChest / questBonus / skinTrial / interstitial）默认返回
 *     `adSkipped: true`、`coinGranted: 0`，仍保留频控与日限计数，方便一开开关即恢复。
 *
 * 校验链（技术方案 v2.5 §8.2）：场景白名单 → nonce → 日限/间隔 → 业务门槛 → 发奖。
 * 正式接广告时把 nonce 换成 wx 广告回调的服务端凭证即可，接口与客户端调用点不变。
 */

import { checkVersion, requireUser } from '../auth.js';
import { AD_SCENES, SCENE_TO_PLACEMENT, adPlacements, tables } from '../config.js';
import { defaultContext } from '../context.js';
import { fail, ok } from '../errors.js';
import { fnv1a32 } from '../../../shared/rng.js';
import { fallbackFor, pickChannel } from '../../../shared/adPolicy.js';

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

  const adEnabled = ctx.adEnabled === true;
  const payload = event.payload ?? {};
  const scene = String(payload.scene ?? '');
  if (!AD_SCENES.includes(scene)) return fail(3004, { scene });

  const placementId = SCENE_TO_PLACEMENT[scene];
  const placement = adPlacements.get(placementId);
  if (!placement) return fail(3004, { placementId });

  const nonce = payload.nonce;
  if (typeof nonce !== 'string' || nonce.length < 8) return fail(3001, { field: 'nonce' });
  // nonce 去重：同一个 nonce 二次提交 = 重放，直接拒绝（3002）
  if (!ctx.store.useNonce(uid, nonce)) return fail(3002, { nonce });

  const save = ctx.store.getSave(uid);
  const usage = ctx.store.adUsage(uid, scene);
  const dailyCap = Number(placement.daily_cap ?? 0);
  const minIntervalSec = Number(placement.min_interval_sec ?? 0);
  const now = ctx.now();

  // 业务硬上限（每日挑战加次数：最多 2 次）优先于发奖通道
  if (scene === 'dailyRetry') {
    const st = ctx.store.dailyState(uid);
    if (st.extra >= 2) return fail(4009, { daily: st });
  }

  const rule = fallbackFor(scene);
  const freeLeft = rule ? ctx.store.freeLeft(uid, scene) : 0;
  const coinCost = rule ? rule.coinCost : 0;
  const requested = payload.channel ?? 'auto';
  if (!['ad', 'free', 'coin', 'auto'].includes(requested)) {
    return fail(1001, { field: 'channel' });
  }

  // 复活门槛：本局分数 ≥ 个人最高 × 0.8；best=0 不弹（W3 口径）
  if (scene === 'revive') {
    const runScore = Number(payload.runScore ?? 0);
    if (!Number.isFinite(runScore) || runScore < 0) return fail(1001, { field: 'runScore' });
    if (save.bestScore <= 0 || runScore * 100 < save.bestScore * 80) {
      return fail(4005, {
        runScore,
        bestScore: save.bestScore,
        threshold: Math.floor(save.bestScore * 0.8),
      });
    }
    // 每局只能复活 1 次（客户端传 runId 时服务端强制；重放同一 runId 被拒）
    if (typeof payload.runId === 'string' && payload.runId.length >= 8) {
      if (!ctx.store.markRevived(uid, payload.runId)) {
        return fail(4003, { reason: 'revive_taken', runId: payload.runId });
      }
    }
  }

  // 双倍金币：需要 runId + 本局金币；同一局重复领取 = 重放，拒绝
  let runCoin = 0;
  if (scene === 'double') {
    runCoin = Math.round(Number(payload.runCoin ?? 0));
    if (!Number.isFinite(runCoin) || runCoin <= 0) return fail(1001, { field: 'runCoin' });
    if (runCoin > tables.rule('COIN_PER_GAME_CAP')) {
      return fail(4002, { reason: 'coin_upper_bound', max: tables.rule('COIN_PER_GAME_CAP') });
    }
    if (typeof payload.runId !== 'string' || payload.runId.length < 8) {
      return fail(1001, { field: 'runId' });
    }
    // 每日金币上限（含榜奖/成就）：额度用尽就不再发双倍
    if (tables.rule('COIN_DAILY_CAP') - save.coinToday <= 0) {
      return fail(3005, { scene, reason: 'coin_cap' });
    }
    if (!ctx.store.markDoubled(uid, payload.runId)) {
      return fail(4003, { reason: 'double_taken', runId: payload.runId });
    }
  }

  // 选通道：广告（开关打开）→ 免费次数 → 金币
  const channel = pickChannel(requested, {
    adEnabled,
    freeLeft,
    coin: save.coin,
    cost: coinCost,
  });

  // 纯广告位：日限与最小间隔始终校验（关广告也保留计数，便于开关恢复后口径一致）
  const adOnly = !rule;
  if (adOnly || channel === 'ad') {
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
  }

  // 关广告时的纯广告位：不发奖，但计一次使用后返回（一开开关即恢复原逻辑）
  if (adOnly && channel !== 'ad') {
    usage.count += 1;
    usage.lastAt = now;
    return ok({
      scene,
      placementId,
      channel: 'none',
      adEnabled,
      adSkipped: true,
      coinGranted: 0,
      freeLeft,
      coinCost,
      usage: { count: usage.count, cap: dailyCap, minIntervalSec },
      save: { coin: save.coin, coinToday: save.coinToday },
      daily: dailyInfo(ctx, uid),
    });
  }

  if (channel === 'none') {
    return fail(3005, {
      scene,
      reason: requested === 'ad' ? 'ad_disabled' : 'no_channel',
      adEnabled,
      freeLeft,
      coinCost,
      coin: save.coin,
    });
  }

  // 广告通道计一次使用（兜底链路按免费额度/金币计，不占广告日限）
  if (channel === 'ad') {
    usage.count += 1;
    usage.lastAt = now;
  }

  // 免费兜底额度扣减（金币在下面统一扣）
  if (channel === 'free') ctx.store.consumeFree(uid, scene);
  if (channel === 'coin') {
    if (!ctx.store.spend(uid, coinCost)) {
      return fail(2004, { coin: ctx.store.getSave(uid).coin, amount: coinCost });
    }
  }

  if (scene === 'dailyRetry') {
    const retry = ctx.store.addDailyRetry(uid);
    if (!retry.ok) return fail(4009, { daily: retry });
  }

  let coinGranted = 0;
  if (scene === 'double') {
    const left = Math.max(0, tables.rule('COIN_DAILY_CAP') - ctx.store.getSave(uid).coinToday);
    coinGranted = left > 0 ? ctx.store.creditCoin(uid, Math.min(runCoin, left)) : 0;
  } else if (scene === 'coinChest') {
    const left = Math.max(0, tables.rule('COIN_DAILY_CAP') - save.coinToday);
    if (left <= 0) return fail(3005, { scene, reason: 'coin_cap' });
    const span = COIN_CHEST_MAX - COIN_CHEST_MIN + 1;
    const reward = COIN_CHEST_MIN + (fnv1a32(`${uid}|${ctx.store.dateKey()}|${nonce}`) % span);
    coinGranted = ctx.store.creditCoin(uid, Math.min(reward, left));
  } else if (scene === 'questBonus') {
    coinGranted = ctx.store.creditCoin(uid, QUEST_BONUS);
  }

  const after = ctx.store.getSave(uid);
  return ok({
    scene,
    placementId,
    channel,
    adEnabled,
    coinGranted,
    coinCost: channel === 'coin' ? coinCost : 0,
    freeLeft: rule ? ctx.store.freeLeft(uid, scene) : 0,
    doubled: scene === 'double' ? coinGranted > 0 : undefined,
    usage: { count: usage.count, cap: dailyCap, minIntervalSec },
    save: { coin: after.coin, coinToday: after.coinToday },
    daily: dailyInfo(ctx, uid),
  });
}

function dailyInfo(ctx, uid) {
  const st = ctx.store.dailyState(uid);
  return { used: st.used, limit: st.limit, left: Math.max(0, st.limit - st.used) };
}
