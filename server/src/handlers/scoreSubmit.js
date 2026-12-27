/**
 * scoreSubmit（云函数：cloudfunctions/scoreSubmit）
 *
 * 分层校验（技术方案 v2.5 §7.2 / §9.2）：
 *   L1 所有提交：时长 / 分数上界 / coin / runId 唯一 / trace 长度
 *   L2 daily 全量重放；L3 endless 1% 抽检
 *
 * 响应：{ accepted, best, isNewBest, bestLayers, dailyRank, daily, sign, coin, replayOk }
 */

import { checkVersion, requireUser, signScore } from '../auth.js';
import { tables } from '../config.js';
import { defaultContext } from '../context.js';
import { fail, ok } from '../errors.js';
import { applyAchievements, achievementBoard } from '../achievements.js';
import { replayRun } from '../../../shared/replay.js';
import { fnv1a32 } from '../../../shared/rng.js';
import { decodeTrace } from '../../../shared/trace.js';

const SCORE_PER_LAYER_CAP = 90; // 策划 §3.5 的保守上界
const SAMPLE_RATE = 100; // endless 1% 抽检
const TRUNCATED_REPLAY_JUMPS = 512;

function intOf(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : NaN;
}

export async function main(event = {}, ctx = defaultContext) {
  const versionError = checkVersion(event);
  if (versionError) return versionError;

  const auth = requireUser(ctx, event);
  if (auth.error) return auth.error;
  const { uid } = auth;

  if (!ctx.store.rateOk(uid, 30)) return fail(5002);

  const p = event.payload ?? {};
  const mode = p.mode === 'daily' ? 'daily' : p.mode === 'endless' ? 'endless' : '';
  if (!mode) return fail(1001, { field: 'mode' });

  const runId = typeof p.runId === 'string' ? p.runId : '';
  if (runId.length < 8 || runId.length > 64) return fail(1001, { field: 'runId' });

  const score = intOf(p.score);
  const layers = intOf(p.layers);
  const perfects = intOf(p.perfects ?? 0);
  const maxCombo = intOf(p.maxCombo ?? 0);
  const coin = intOf(p.coin ?? 0);
  const durationMs = intOf(p.durationMs);
  if (![score, layers, perfects, maxCombo, coin, durationMs].every(Number.isFinite)) {
    return fail(1001, { field: 'score|layers|perfects|maxCombo|coin|durationMs' });
  }
  if (score < 0 || layers < 0 || perfects < 0 || maxCombo < 0 || coin < 0 || durationMs < 0) {
    return fail(1001, { field: 'negative' });
  }
  if (perfects > layers || maxCombo > perfects) return fail(4002, { reason: 'perfects' });

  // L1：分数 / 时长 / 金币上界
  if (score > (layers + 1) * SCORE_PER_LAYER_CAP) {
    return fail(4002, { reason: 'score_upper_bound', max: (layers + 1) * SCORE_PER_LAYER_CAP });
  }
  if (layers > 0 && (durationMs < layers * 1200 || durationMs > layers * 6000)) {
    return fail(4002, { reason: 'duration', min: layers * 1200, max: layers * 6000 });
  }
  if (coin > tables.rule('COIN_PER_GAME_CAP')) {
    return fail(4002, { reason: 'coin_upper_bound', max: tables.rule('COIN_PER_GAME_CAP') });
  }

  if (ctx.store.hasRun(runId)) return fail(4003, { runId });

  // 每日次数：入口已扣（login.dailyEnter）；这里只做兜底拦截
  const st = ctx.store.dailyState(uid);
  if (mode === 'daily' && st.used >= st.limit) {
    return fail(4001, { daily: { used: st.used, limit: st.limit } });
  }

  // seed（daily 必须与当日一致；endless 也用于回放与签名）
  const daily = ctx.getDaily();
  const seed = intOf(p.seed);
  if (mode === 'daily' && !Number.isFinite(seed)) return fail(4004, { field: 'seed' });
  if (mode === 'daily' && (seed >>> 0) !== (daily.seed >>> 0)) {
    return fail(4008, { dateKey: daily.dateKey, seed: daily.seed });
  }
  const runSeed = Number.isFinite(seed) ? seed >>> 0 : 0;

  const revives = Array.isArray(p.revives) ? p.revives : [];
  if (revives.length > tables.num('REVIVE_PER_GAME')) {
    return fail(1001, { field: 'revives' });
  }
  for (const r of revives) {
    const layer = intOf(r?.layer);
    if (!Number.isFinite(layer) || layer < 1 || layer > Math.max(layers, 1)) {
      return fail(1001, { field: 'revives.layer' });
    }
    if (r?.traceIndex !== undefined) {
      const traceIndex = intOf(r.traceIndex);
      if (!Number.isFinite(traceIndex) || traceIndex < 0 || traceIndex > layers + revives.length + 1) {
        return fail(1001, { field: 'revives.traceIndex' });
      }
    }
  }

  // trace（§7.3 4006）
  // 跳数 = 落地次数 + 每次复活多出的一跳 + 最后落空那一跳（易碎站立死亡则为 +0）
  const truncated = p.truncated === true;
  if (typeof p.trace !== 'string' || p.trace.length === 0) return fail(4006, { reason: 'missing' });
  const trace = decodeTrace(p.trace);
  if (trace.length === 0) return fail(4006, { reason: 'decode_empty' });
  if (!truncated) {
    const minJumps = layers + revives.length;
    const maxJumps = layers + revives.length + 1;
    if (trace.length < minJumps || trace.length > maxJumps) {
      return fail(4006, { reason: 'length', traces: trace.length, layers, revives: revives.length, minJumps, maxJumps });
    }
  } else if (trace.length < Math.min(layers, 1)) {
    return fail(4006, { reason: 'truncated_empty' });
  }

  // L2 / L3：只有 daily（全服榜）和 1% endless 抽检做重放
  const needReplay = mode === 'daily' || fnv1a32(`${uid}|${runId}`) % SAMPLE_RATE === 0;
  let replayOk = false;
  let replayReason = 'skipped';

  if (needReplay) {
    const rep = replayRun({
      seed: runSeed,
      trace,
      revives,
      tables,
      maxJumps: truncated ? TRUNCATED_REPLAY_JUMPS : undefined,
    });

    if (truncated) {
      // 抽样重放：只保证前 512 跳不自相矛盾，总分仍在层数上界内
      if (rep.score > score) {
        return fail(4007, {
          reason: 'sampled_ahead',
          replayed: { score: rep.score, landings: rep.landings },
          claimed: { score, layers },
        });
      }
      replayOk = false;
      replayReason = 'truncated_sampled';
    } else {
      const replayCoin = Math.min(rep.coin, tables.rule('COIN_PER_GAME_CAP'));
      const mismatch =
        rep.landings !== layers
          ? 'layers_mismatch'
          : rep.score !== score
            ? 'score_mismatch'
            : replayCoin !== coin
              ? 'coin_mismatch'
              : rep.perfects !== perfects
                ? 'perfects_mismatch'
                : rep.maxCombo !== maxCombo
                  ? 'combo_mismatch'
                  : '';
      if (mismatch) {
        return fail(4007, {
          reason: mismatch,
          replayed: {
            score: rep.score,
            landings: rep.landings,
            perfects: rep.perfects,
            maxCombo: rep.maxCombo,
            coin: replayCoin,
          },
          claimed: { score, layers, perfects, maxCombo, coin },
        });
      }
      replayOk = true;
      replayReason = 'ok';
    }
  }

  const save = ctx.store.getSave(uid);
  const isNewBest = score > save.bestScore;
  const coinGranted = ctx.store.creditCoin(uid, coin);

  save.bestScore = Math.max(save.bestScore, score);
  save.bestLayers = Math.max(save.bestLayers, layers);
  save.bestCombo = Math.max(save.bestCombo, maxCombo);
  save.runs += 1;
  save.perfectsTotal += perfects;

  // 成就金币由服务端判发（幂等）：连续提交同一 bestLayers 不会重复发币
  const ach = applyAchievements(ctx.store, uid, { bestLayers: save.bestLayers });

  ctx.store.addRun({
    runId,
    uid,
    mode,
    dateKey: daily.dateKey,
    seed: runSeed,
    score,
    layers,
    perfects,
    maxCombo,
    coin: coinGranted,
    durationMs,
    replayOk,
    replayReason,
    accepted: true,
    ts: ctx.now(),
  });

  const dailyRank = mode === 'daily' ? ctx.store.dailyRank(uid) : 0;

  return ok({
    accepted: true,
    runId,
    best: save.bestScore,
    isNewBest,
    bestLayers: save.bestLayers,
    dailyRank,
    daily: { used: st.used, limit: st.limit, left: Math.max(0, st.limit - st.used) },
    coin: coinGranted,
    coinBalance: ctx.store.getSave(uid).coin,
    coinToday: ctx.store.getSave(uid).coinToday,
    achievementCoin: ach.coinGranted,
    achievements: ach.claimed,
    achievementBoard: achievementBoard(ctx.store.getSave(uid)),
    themeUnlocked: ach.themeUnlocked,
    replayOk,
    replayReason,
    sign: signScore(uid, score, runSeed),
  });
}
