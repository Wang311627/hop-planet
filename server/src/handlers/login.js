/**
 * login（云函数：cloudfunctions/login）
 *
 * 请求：{ payload: { loginCode?, deviceId?, nickname?, dailyEnter? }, version }
 * 响应：{ uid, token, isNew, profile, daily:{ dateKey, algoVer, seed, used, limit, left } }
 *
 * 本地无法真连 wx.login 时用 loginCode（测试账号）或 deviceId 派生稳定 uid；
 * 配置 WX_APPID/WX_SECRET 后走真实 code2Session；云函数上下文有 openid 时优先使用。
 */

import { checkVersion, tokenFor, uidFromLoginKey } from '../auth.js';
import { defaultContext } from '../context.js';
import { fail, ok } from '../errors.js';
import { resolveLoginIdentity } from '../wxLogin.js';
import { AD_FALLBACK } from '../../../shared/adPolicy.js';
import { FLAGS } from '../config.js';
import { applyAchievements, achievementBoard } from '../achievements.js';

export async function main(event = {}, ctx = defaultContext) {
  const versionError = checkVersion(event);
  if (versionError) return versionError;

  const payload = event.payload ?? {};
  const identity = await resolveLoginIdentity(payload, {
    env: ctx.env ?? process.env,
    request: ctx.requestJson,
    openid: ctx.wxContext?.openid,
  });
  if (!identity.ok) return fail(identity.code, identity.data);

  const uid = uidFromLoginKey(identity.loginKey);
  let user = ctx.store.user(uid);
  let isNew = false;
  if (!user) {
    user = ctx.store.createUser(uid, String(payload.nickname ?? '').slice(0, 24));
    isNew = true;
  }

  let dailyEnter = null;
  if (payload.dailyEnter) {
    const entered = ctx.store.enterDaily(uid);
    if (!entered.ok) {
      return fail(4001, {
        daily: {
          used: entered.used,
          limit: entered.limit,
          left: Math.max(0, entered.limit - entered.used),
        },
      });
    }
    dailyEnter = entered;
  }

  const save = ctx.store.getSave(uid);
  const daily = ctx.store.dailySeed();
  const st = ctx.store.dailyState(uid);

  // 历史 bestLayers 可能已达标但未领奖（老存档迁移）：登录时补判一次，幂等
  const ach = applyAchievements(ctx.store, uid, { bestLayers: save.bestLayers });
  const after = ctx.store.getSave(uid);

  return ok({
    uid,
    token: tokenFor(uid),
    isNew,
    /** local / deviceId / code2Session / wxContext（排查真机登录用） */
    loginSource: identity.source,
    nickname: user.nickname,
    profile: {
      bestScore: after.bestScore,
      bestLayers: after.bestLayers,
      bestCombo: after.bestCombo,
      coin: after.coin,
      coinToday: after.coinToday,
      tickets: after.tickets,
      role: after.role,
      ownedRoles: after.ownedRoles,
      themeUnlocked: after.themeUnlocked,
      claimedAchievements: after.claimedAchievements,
      runs: after.runs,
      rev: after.rev,
    },
    achievements: achievementBoard(after),
    pendingAchievements: ach.claimed,
    features: {
      adEnabled: ctx.adEnabled === true,
      adFallback: AD_FALLBACK,
      flags: { ...FLAGS, adEnabled: ctx.adEnabled === true },
    },
    daily: {
      dateKey: daily.dateKey,
      algoVer: daily.algoVer,
      seed: daily.seed,
      used: st.used,
      limit: st.limit,
      left: Math.max(0, st.limit - st.used),
    },
    dailyEnter,
  });
}
