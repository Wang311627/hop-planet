/**
 * config（云函数：cloudfunctions/config）
 *
 * 下发 14 张策划表 + 当日 seed + 每日榜单快照。
 * 客户端换表不必发版；表与 shared/config.generated.js 完全一致。
 */

import { checkVersion, requireUser } from '../auth.js';
import { CONFIG_VERSION, exportTables } from '../config.js';
import { defaultContext } from '../context.js';
import { fail, ok } from '../errors.js';

function maskNickname(name) {
  const s = String(name ?? '');
  if (!s) return '玩家';
  if (s.length <= 1) return s;
  return s[0] + '*'.repeat(Math.min(2, s.length - 1));
}

export async function main(event = {}, ctx = defaultContext) {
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
  const board = ctx.store.dailyBoard().slice(0, 100).map((r, i) => ({
    uidHash: r.uid.slice(0, 8),
    nickname: maskNickname(ctx.store.user(r.uid)?.nickname),
    score: r.score,
    layers: r.layers,
    perfects: r.perfects,
    rank: i + 1,
  }));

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
    rank_daily: board,
  });
}
