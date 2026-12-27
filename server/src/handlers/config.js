/**
 * config（云函数：cloudfunctions/config）
 *
 * 下发 14 张策划表 + 当日 seed + 每日挑战 Top100 每小时快照 + 功能开关。
 *
 * 榜单快照（技术方案 §4.7 / §9.4）：
 *   客户端带 payload.rankVer = "rank_YYYYMMDD_HH" 请求，命中则回同一份快照（可缓存），
 *   未命中则生成并冻结该小时快照；正式环境由云开发定时器每小时 05 分预写。
 */

import { checkVersion, requireUser } from '../auth.js';
import { CONFIG_VERSION, FLAGS, exportTables } from '../config.js';
import { defaultContext } from '../context.js';
import { fail, ok } from '../errors.js';
import { AD_FALLBACK } from '../../../shared/adPolicy.js';
import { rankVer } from '../store.js';

const RANK_VER_RE = /^rank_(\d{8})_(\d{2})$/;

/**
 * 云开发定时器（触发器在 cloudfunctions/config/config.json）：
 *   dailySeed    每天 00:05 预生成当日 seed
 *   rankSnapshot 每小时 05 分冻结上一小时榜单快照
 * 无 DB 持久化时只预热当前实例；客户端仍按需生成，不影响正确性。
 */
function runTimer(event, ctx) {
  const trigger = String(event.TriggerName ?? event.triggerName ?? '');
  if (trigger === 'dailySeed') {
    const daily = ctx.store.dailySeed();
    return ok({ job: 'dailySeed', dateKey: daily.dateKey, seed: daily.seed });
  }
  if (trigger === 'rankSnapshot') {
    const snap = ctx.store.ensureRankSnapshot();
    return ok({ job: 'rankSnapshot', ver: snap.ver, total: snap.total });
  }
  return ok({ job: trigger || 'timer', skipped: true });
}

export async function main(event = {}, ctx = defaultContext) {
  if (event.Type === 'Timer' || event.type === 'Timer') return runTimer(event, ctx);

  const versionError = checkVersion(event);
  if (versionError) return versionError;

  const auth = requireUser(ctx, event);
  if (auth.error) return auth.error;
  const { uid } = auth;

  if (!ctx.store.rateOk(uid, 30)) return fail(5002);

  const payload = event.payload ?? {};
  if (payload.configVersion && payload.configVersion !== CONFIG_VERSION) {
    return fail(2001, { configVersion: CONFIG_VERSION });
  }

  const daily = ctx.store.dailySeed();
  const st = ctx.store.dailyState(uid);

  // 榜单快照：请求版本合法且是今天 → 命中/生成该小时；否则回落到当前小时
  let dateKey = daily.dateKey;
  let hour = ctx.store.currentHour();
  const reqVer = typeof payload.rankVer === 'string' ? payload.rankVer : '';
  const m = RANK_VER_RE.exec(reqVer);
  if (m && m[1] === daily.dateKey) {
    dateKey = m[1];
    hour = Math.min(23, Math.max(0, Number(m[2])));
  }
  const snap = ctx.store.ensureRankSnapshot(dateKey, hour);

  return ok({
    configVersion: CONFIG_VERSION,
    serverTime: ctx.now(),
    daily: {
      dateKey: daily.dateKey,
      algoVer: daily.algoVer,
      seed: daily.seed,
      used: st.used,
      limit: st.limit,
      left: Math.max(0, st.limit - st.used),
    },
    tables: exportTables(),
    // 榜单快照：ver 供客户端做本地缓存键（最多滞后 1 小时）
    rank: snap,
    rank_daily: snap.board,
    features: {
      adEnabled: ctx.adEnabled === true,
      adFallback: AD_FALLBACK,
      rankVerMaxAgeMs: 3600 * 1000,
      // W6 远程开关（§12.2）：出问题可单点关闭商店/每日榜/宝箱，无需发版
      flags: { ...FLAGS, adEnabled: ctx.adEnabled === true },
    },
  });
}

export { rankVer };
