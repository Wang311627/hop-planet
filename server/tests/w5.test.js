/**
 * W5 验收：广告 + 榜单 + 解锁
 *
 * 覆盖：
 *   1) 三个广告位（复活 / 双倍 / 加次数）+ 服务端校验：正常发奖、4005 门槛、重放被拒；
 *      广告默认关闭（adEnabled=false）→ 免费次数 → 金币兜底；开关打开回到广告通道。
 *   2) 成就金币幂等：10/30/50 层发 200/400/600，连续提交同一 bestLayers 不重复发币。
 *   3) 主题解锁：20/40/60 层解锁 theme_02/03/04。
 *   4) 每日挑战 Top100 每小时快照：同小时冻结、跨小时更新、config 版本命中。
 *   5) 角色商店：金币购买持久化（登录可见）、重复购买不重复扣费。
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext } from '../src/context.js';
import { MemoryStore } from '../src/store.js';
import { main as loginMain } from '../src/handlers/login.js';
import { main as configMain } from '../src/handlers/config.js';
import { main as saveMain } from '../src/handlers/save.js';
import { main as adMain } from '../src/handlers/adVerify.js';
import { main as submitMain } from '../src/handlers/scoreSubmit.js';
import { buildRun, nextRunId, toPayload } from './helpers.js';

const T0 = Date.parse('2026-12-27T10:20:00+08:00'); // 10 点档
const VERSION = '0.4.0';

function newCtx({ now = T0, adEnabled = false } = {}) {
  const store = new MemoryStore({ now: () => now });
  return { ctx: createContext({ store, now: () => now, adEnabled }), store };
}

async function login(ctx, code, extra = {}) {
  const res = await loginMain({ payload: { loginCode: code, deviceId: 'dev-A', ...extra }, version: VERSION }, ctx);
  assert.equal(res.code, 0, `login ${res.code} ${res.message}`);
  return res.data;
}

function authed(auth, payload) {
  return { uid: auth.uid, token: auth.token, version: VERSION, payload };
}

let nonceSeq = 0;
function nonce(tag) {
  nonceSeq += 1;
  return `w5-${tag}-${nonceSeq}`;
}

// —— 1. 三个广告位 ——

test('广告默认关闭：复活走免费兜底 → 金币兜底 → 额度用尽 4005/3005 分层', async () => {
  const { ctx, store } = newCtx();
  const auth = await login(ctx, 'w5-revive');
  await saveMain(authed(auth, { op: 'merge', deviceId: 'dev-A', patch: { bestScore: 1000 } }), ctx);
  store.getSave(auth.uid).coin = 150;

  const runId = 'r_w5_revive_001';
  const free = await adMain(
    authed(auth, { scene: 'revive', runScore: 900, runId, nonce: nonce('revive') }),
    ctx,
  );
  assert.equal(free.code, 0, JSON.stringify(free.data));
  assert.equal(free.data.channel, 'free', '默认不发广告奖励，先走每日免费 1 次');
  assert.equal(free.data.coinGranted, 0);

  // 同一 runId 再复活 → 重放被拒（4003）
  const replay = await adMain(
    authed(auth, { scene: 'revive', runScore: 900, runId, nonce: nonce('revive') }),
    ctx,
  );
  assert.equal(replay.code, 4003);
  assert.equal(replay.data.reason, 'revive_taken');

  // 免费额度用尽 → 金币兜底（100）
  const runId2 = 'r_w5_revive_002';
  const coin = await adMain(
    authed(auth, { scene: 'revive', runScore: 900, runId: runId2, nonce: nonce('revive') }),
    ctx,
  );
  assert.equal(coin.code, 0, JSON.stringify(coin.data));
  assert.equal(coin.data.channel, 'coin');
  assert.equal(coin.data.coinCost, 100);
  assert.equal(store.getSave(auth.uid).coin, 50);

  // 金币也只够一次 → 第二次既无免费也无金币 → 3005
  const none = await adMain(
    authed(auth, { scene: 'revive', runScore: 900, runId: 'r_w5_revive_003', nonce: nonce('revive') }),
    ctx,
  );
  assert.equal(none.code, 3005);
  assert.equal(none.data.reason, 'no_channel');

  // 门槛不达标仍优先返回 4005（门槛先于发奖通道）
  const low = await adMain(
    authed(auth, { scene: 'revive', runScore: 700, nonce: nonce('revive') }),
    ctx,
  );
  assert.equal(low.code, 4005);
});

test('双倍金币：正常发奖、同 runId 重放被拒、金币通道扣 50', async () => {
  const { ctx, store } = newCtx();
  const auth = await login(ctx, 'w5-double');
  store.getSave(auth.uid).coin = 500;

  const runId = 'r_w5_double_001';
  const first = await adMain(
    authed(auth, { scene: 'double', runId, runCoin: 120, nonce: nonce('double') }),
    ctx,
  );
  assert.equal(first.code, 0, JSON.stringify(first.data));
  assert.equal(first.data.coinGranted, 120);
  assert.equal(first.data.channel, 'free');
  assert.equal(store.getSave(auth.uid).coin, 620, '本局金币 ×2 = 再发一份 120');

  // 重放：同一 runId 再领一次 → 4003
  const replay = await adMain(
    authed(auth, { scene: 'double', runId, runCoin: 120, nonce: nonce('double') }),
    ctx,
  );
  assert.equal(replay.code, 4003);
  assert.equal(replay.data.reason, 'double_taken');

  // 新的一局：免费额度已用 → 扣 50 金币再发 120
  const second = await adMain(
    authed(auth, { scene: 'double', runId: 'r_w5_double_002', runCoin: 120, nonce: nonce('double') }),
    ctx,
  );
  assert.equal(second.code, 0, JSON.stringify(second.data));
  assert.equal(second.data.channel, 'coin');
  assert.equal(second.data.coinCost, 50);
  assert.equal(store.getSave(auth.uid).coin, 690); // 620 - 50 + 120

  // 超过单局金币封顶 → 4002
  const tooBig = await adMain(
    authed(auth, { scene: 'double', runId: 'r_w5_double_003', runCoin: 9999, nonce: nonce('double') }),
    ctx,
  );
  assert.equal(tooBig.code, 4002);
});

test('每日挑战加次数：免费 +1 → 金币 +1 → 4009 上限', async () => {
  const { ctx, store } = newCtx();
  const auth = await login(ctx, 'w5-retry');
  store.getSave(auth.uid).coin = 200;

  const free = await adMain(authed(auth, { scene: 'dailyRetry', nonce: nonce('retry') }), ctx);
  assert.equal(free.code, 0, JSON.stringify(free.data));
  assert.equal(free.data.daily.limit, 4);

  const coin = await adMain(authed(auth, { scene: 'dailyRetry', nonce: nonce('retry') }), ctx);
  assert.equal(coin.code, 0, JSON.stringify(coin.data));
  assert.equal(coin.data.channel, 'coin');
  assert.equal(coin.data.daily.limit, 5);

  const capped = await adMain(authed(auth, { scene: 'dailyRetry', nonce: nonce('retry') }), ctx);
  assert.equal(capped.code, 4009);
});

test('广告开关打开后回到广告通道：复活/双倍/加次数计数与发奖', async () => {
  const { ctx, store } = newCtx({ adEnabled: true });
  const auth = await login(ctx, 'w5-ad-on');
  await saveMain(authed(auth, { op: 'merge', deviceId: 'dev-A', patch: { bestScore: 1000 } }), ctx);
  assert.equal(ctx.adEnabled, true);

  const revive = await adMain(
    authed(auth, { scene: 'revive', runScore: 900, runId: 'r_w5_on_001', nonce: nonce('on') }),
    ctx,
  );
  assert.equal(revive.code, 0, JSON.stringify(revive.data));
  assert.equal(revive.data.channel, 'ad');
  assert.equal(revive.data.usage.count, 1);

  const doubled = await adMain(
    authed(auth, { scene: 'double', runId: 'r_w5_on_002', runCoin: 80, nonce: nonce('on') }),
    ctx,
  );
  assert.equal(doubled.code, 0, JSON.stringify(doubled.data));
  assert.equal(doubled.data.channel, 'ad');
  assert.equal(doubled.data.coinGranted, 80);
  assert.equal(store.getSave(auth.uid).coin, 80);

  const retry = await adMain(authed(auth, { scene: 'dailyRetry', nonce: nonce('on') }), ctx);
  assert.equal(retry.code, 0, JSON.stringify(retry.data));
  assert.equal(retry.data.channel, 'ad');
  assert.equal(retry.data.daily.limit, 4);
});

test('广告 nonce 重放被拒（3002）', async () => {
  const { ctx } = newCtx();
  const auth = await login(ctx, 'w5-nonce');
  const n = nonce('dup');
  const first = await adMain(authed(auth, { scene: 'dailyRetry', nonce: n }), ctx);
  assert.equal(first.code, 0);
  const second = await adMain(authed(auth, { scene: 'dailyRetry', nonce: n }), ctx);
  assert.equal(second.code, 3002);
});

// —— 2/3. 成就与主题 ——

test('成就金币：10 层发 200，同一 bestLayers 连续提交不重复发币', async () => {
  const { ctx, store } = newCtx();
  const auth = await login(ctx, 'w5-ach');

  const run = buildRun({ seed: 20261227, jumps: 10 });
  assert.equal(run.layers, 10, '构造的样本必须是 10 层');

  const first = await submitMain(authed(auth, toPayload(run, { mode: 'endless' })), ctx);
  assert.equal(first.code, 0, JSON.stringify(first.data));
  assert.deepEqual(
    first.data.achievements.map((a) => a.id),
    ['A01'],
  );
  assert.equal(first.data.achievementCoin, 200);
  assert.equal(store.getSave(auth.uid).coin, first.data.coin + 200);

  // 第二次同样 10 层（另一局）→ 不再发成就金币
  const second = await submitMain(authed(auth, toPayload(run, { mode: 'endless' })), ctx);
  assert.equal(second.code, 0, JSON.stringify(second.data));
  assert.equal(second.data.achievementCoin, 0);
  assert.deepEqual(second.data.achievements, []);
  assert.deepEqual(store.getSave(auth.uid).claimedAchievements, ['A01']);

  // 金币差额只能等于本局金币
  const coinAfterFirst = first.data.coin + 200;
  const coinAfterSecond = coinAfterFirst + second.data.coin;
  assert.equal(store.getSave(auth.uid).coin, coinAfterSecond);
});

test('成就金币：30/50 层发 400/600，20/40/60 层解锁主题（幂等）', async () => {
  const { ctx, store } = newCtx();
  const auth = await login(ctx, 'w5-ach-2');

  // 老存档迁移场景：直接合并 bestLayers（服务端合并后立刻判发）
  const at30 = await saveMain(
    authed(auth, { op: 'merge', deviceId: 'dev-A', patch: { bestLayers: 30 } }),
    ctx,
  );
  assert.equal(at30.code, 0);
  assert.equal(at30.data.coinGranted, 600, '10 层 200 + 30 层 400');
  // 20 层的主题档在同一次判发里一并达成（A02 记入 claimed，不重复解锁）
  assert.deepEqual(at30.data.save.claimedAchievements, ['A01', 'A02', 'A03']);
  assert.deepEqual(at30.data.save.themeUnlocked, ['theme_01', 'theme_02']);

  const repeat = await saveMain(
    authed(auth, { op: 'merge', deviceId: 'dev-A', patch: { bestLayers: 30 } }),
    ctx,
  );
  assert.equal(repeat.data.coinGranted, 0, '同一 bestLayers 不重复发币');

  const at60 = await saveMain(
    authed(auth, { op: 'merge', deviceId: 'dev-A', patch: { bestLayers: 60 } }),
    ctx,
  );
  assert.equal(at60.data.coinGranted, 600, '50 层 600（30 层档此前已领）');
  assert.deepEqual(at60.data.save.claimedAchievements, ['A01', 'A02', 'A03', 'A04', 'A05', 'A06']);
  assert.deepEqual(at60.data.save.themeUnlocked, ['theme_01', 'theme_02', 'theme_03', 'theme_04']);
  assert.equal(store.getSave(auth.uid).coin, 1200, '成就金币合计 1,200');

  // 登录补判：不会再次发币
  const again = await login(ctx, 'w5-ach-2');
  assert.equal(again.pendingAchievements.length, 0);
  assert.equal(store.getSave(auth.uid).coin, 1200);
});

// —— 4. Top100 每小时快照 ——

test('每日挑战 Top100：每小时快照冻结、跨小时更新、config 命中版本', async () => {
  let now = T0;
  const store = new MemoryStore({ now: () => now });
  const ctx = createContext({ store, now: () => now });
  const auth = await login(ctx, 'w5-rank-self');

  const dateKey = store.dateKey();
  const insert = (uid, nickname, score, layers, ts) => {
    store.createUser(uid, nickname);
    store.addRun({
      runId: `r_${uid}_${score}`,
      uid,
      mode: 'daily',
      dateKey,
      seed: 1,
      score,
      layers,
      perfects: layers,
      maxCombo: layers,
      coin: 0,
      durationMs: layers * 2000,
      replayOk: true,
      accepted: true,
      ts,
    });
  };

  insert('u_alpha', '阿尔法', 900, 30, T0 - 60_000);
  insert('u_beta', '贝塔', 1200, 40, T0 - 120_000);
  insert('u_gamma', '伽马', 700, 20, T0 - 30_000);

  const snap10 = store.ensureRankSnapshot(dateKey, 10);
  assert.equal(snap10.ver, `rank_${dateKey}_10`);
  assert.deepEqual(
    snap10.board.map((r) => r.score),
    [1200, 900, 700],
    '快照必须按分数倒序',
  );
  assert.equal(snap10.board[0].rank, 1);
  assert.equal(snap10.board[1].nickname, '阿**', '昵称脱敏');

  // 同一小时再生成 → 冻结（后到的成绩不改历史快照）
  insert('u_delta', '德尔塔', 2000, 60, T0 + 5 * 60_000);
  const snap10again = store.ensureRankSnapshot(dateKey, 10);
  assert.equal(snap10again, snap10);
  assert.equal(snap10again.board.length, 3);

  // 下一小时 → 新快照，包含新成绩
  now = Date.parse('2026-12-27T11:05:00+08:00');
  const snap11 = store.ensureRankSnapshot(dateKey, 11);
  assert.equal(snap11.ver, `rank_${dateKey}_11`);
  assert.equal(snap11.board[0].score, 2000);
  assert.equal(snap11.board[0].rank, 1);

  // config：带 rankVer 命中该小时快照
  const cfg = await configMain(authed(auth, { rankVer: snap10.ver }), ctx);
  assert.equal(cfg.code, 0);
  assert.equal(cfg.data.rank.ver, snap10.ver);
  assert.equal(cfg.data.rank.board.length, 3);
  assert.equal(cfg.data.rank_daily.length, 3);
  assert.equal(cfg.data.features.adEnabled, false);

  // 非法/跨日版本 → 回落到当前小时
  const fallback = await configMain(authed(auth, { rankVer: 'rank_20260101_03' }), ctx);
  assert.equal(fallback.data.rank.ver, `rank_${dateKey}_11`);
});

// —— 5. 角色商店 ——

test('角色商店：金币购买持久化、重复购买不重复扣费、金币不足 2004', async () => {
  const { ctx, store } = newCtx();
  const auth = await login(ctx, 'w5-shop');
  store.getSave(auth.uid).coin = 5000;

  const bought = await saveMain(authed(auth, { op: 'buyRole', roleId: 'role_02' }), ctx);
  assert.equal(bought.code, 0, JSON.stringify(bought.data));
  assert.equal(bought.data.spent, 800);
  assert.equal(bought.data.save.coin, 4200);
  assert.deepEqual(bought.data.save.ownedRoles, ['role_01', 'role_02']);
  assert.equal(bought.data.save.role, 'role_02');

  const again = await saveMain(authed(auth, { op: 'buyRole', roleId: 'role_02' }), ctx);
  assert.equal(again.code, 0);
  assert.equal(again.data.alreadyOwned, true);
  assert.equal(again.data.spent, 0);
  assert.equal(store.getSave(auth.uid).coin, 4200, '重复购买不重复扣费');

  // 登录可见（持久化）
  const relogin = await login(ctx, 'w5-shop');
  assert.deepEqual(relogin.profile.ownedRoles, ['role_01', 'role_02']);
  assert.equal(relogin.profile.role, 'role_02');
  assert.equal(relogin.profile.coin, 4200);

  // 穿戴未拥有角色 → 2004
  const equipFail = await saveMain(authed(auth, { op: 'equipRole', roleId: 'role_04' }), ctx);
  assert.equal(equipFail.code, 2004);

  // 金币不足 → 2004，且不写入 ownedRoles
  store.getSave(auth.uid).coin = 100;
  const poor = await saveMain(authed(auth, { op: 'buyRole', roleId: 'role_04' }), ctx);
  assert.equal(poor.code, 2004);
  assert.equal(store.getSave(auth.uid).ownedRoles.includes('role_04'), false);
});
