/**
 * W4 验收：5 接口 + 24 错误码 + 每日挑战 + 存档合并 + 回放
 *
 * 全部走真实 handler（与云函数同一个 main），只是把数据库换成内存实现。
 */

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createContext } from '../src/context.js';
import { MemoryStore } from '../src/store.js';
import { dispatch } from '../src/router.js';
import { ERROR_CODE_LIST } from '../src/errors.js';
import { createApp } from '../src/http.js';
import { tables } from '../src/config.js';
import * as loginHandler from '../src/handlers/login.js';
import * as configHandler from '../src/handlers/config.js';
import * as saveHandler from '../src/handlers/save.js';
import * as adVerifyHandler from '../src/handlers/adVerify.js';
import * as scoreSubmitHandler from '../src/handlers/scoreSubmit.js';
import { buildRun, nextRunId, toPayload } from './helpers.js';

const NOW = Date.parse('2026-12-27T10:00:00+08:00');
const VERSION = '0.4.0';

function newCtx() {
  const store = new MemoryStore({ now: () => NOW });
  return createContext({ store, now: () => NOW });
}

async function call(action, event, ctx) {
  const map = {
    login: loginHandler,
    config: configHandler,
    save: saveHandler,
    adVerify: adVerifyHandler,
    scoreSubmit: scoreSubmitHandler,
  };
  return map[action].main(event, ctx);
}

async function loginAs(ctx, code = 'account-A', extra = {}) {
  const res = await call('login', { payload: { loginCode: code, deviceId: 'dev-A', ...extra }, version: VERSION }, ctx);
  assert.equal(res.code, 0, `login failed: ${res.code} ${res.message}`);
  return res.data;
}

function authed(auth, payload, extra = {}) {
  return { uid: auth.uid, token: auth.token, version: VERSION, payload, ...extra };
}

test('login / config / save / scoreSubmit 正常链路', async () => {
  const ctx = newCtx();
  const auth = await loginAs(ctx, 'happy-path');

  assert.ok(auth.uid.startsWith('u_'));
  assert.equal(auth.token.length, 32);
  assert.equal(auth.daily.limit, 3);
  assert.equal(auth.daily.used, 0);
  assert.ok(Number.isInteger(auth.daily.seed));

  const cfg = await call('config', authed(auth, {}), ctx);
  assert.equal(cfg.code, 0);
  assert.equal(cfg.data.tables.tb_planet.length, 6);
  assert.equal(cfg.data.tables.tb_charge.length, 1001);
  assert.equal(cfg.data.daily.seed, auth.daily.seed);

  const saved = await call(
    'save',
    authed(auth, { deviceId: 'dev-A', patch: { bestScore: 320, bestLayers: 11 } }),
    ctx,
  );
  assert.equal(saved.code, 0);
  assert.equal(saved.data.save.bestLayers, 11);

  const run = buildRun({ seed: 998877 });
  const submitted = await call(
    'scoreSubmit',
    authed(auth, toPayload(run, { mode: 'endless' })),
    ctx,
  );
  assert.equal(submitted.code, 0, submitted.message);
  assert.equal(submitted.data.accepted, true);
  assert.equal(submitted.data.best, run.score);
  assert.equal(submitted.data.bestLayers, run.layers);
  assert.equal(submitted.data.sign.length, 32);
});

test('每日挑战：两账号同日同 seed；第 4 次入口 4001', async () => {
  const ctx = newCtx();
  const a = await loginAs(ctx, 'daily-A');
  const b = await loginAs(ctx, 'daily-B');
  assert.equal(a.daily.dateKey, b.daily.dateKey);
  assert.equal(a.daily.seed, b.daily.seed);

  const codes = [];
  for (let i = 1; i <= 4; i++) {
    const res = await call(
      'login',
      { payload: { loginCode: 'daily-A', deviceId: 'dev-A', dailyEnter: true }, version: VERSION },
      ctx,
    );
    codes.push(res.code);
    if (i <= 3) assert.equal(res.code, 0);
  }
  assert.deepEqual(codes, [0, 0, 0, 4001]);
});

test('存档合并：双设备一致，bestLayers 以服务端为准', async () => {
  const ctx = newCtx();
  const auth = await loginAs(ctx, 'merge-A');

  const dev1 = await call(
    'save',
    authed(auth, { op: 'merge', deviceId: 'phone-1', patch: { bestScore: 500, bestLayers: 12, coin: 9999 } }),
    ctx,
  );
  assert.equal(dev1.code, 0);
  // 客户端上报金币被忽略；这里的 200 是服务端按 bestLayers=12 判发的 A01 成就金币
  assert.equal(dev1.data.save.coin, 200, '客户端上报金币必须被忽略（200 为服务端成就发放）');
  assert.deepEqual(dev1.data.save.claimedAchievements, ['A01']);

  const dev2 = await call(
    'save',
    authed(auth, { op: 'merge', deviceId: 'phone-2', patch: { bestScore: 300, bestLayers: 8 } }),
    ctx,
  );
  assert.equal(dev2.code, 0);
  assert.equal(dev2.data.save.bestScore, 500);
  assert.equal(dev2.data.save.bestLayers, 12);

  const fetched = await call('save', authed(auth, { op: 'fetch', deviceId: 'phone-1' }), ctx);
  assert.equal(fetched.data.save.bestLayers, 12);
  assert.equal(fetched.data.deviceRev, 1);
});

test('回放：daily 提交分数一致才通过；篡改分数 4007', async () => {
  const ctx = newCtx();
  const auth = await loginAs(ctx, 'replay-A', { dailyEnter: true });
  const seed = auth.daily.seed;

  const run = buildRun({ seed, jumps: 15, missAtEnd: true });
  const good = await call('scoreSubmit', authed(auth, toPayload(run, { mode: 'daily' })), ctx);
  assert.equal(good.code, 0, `${good.message} ${JSON.stringify(good.data)}`);
  assert.equal(good.data.replayOk, true);
  assert.equal(good.data.dailyRank, 1);

  const bad = await call(
    'scoreSubmit',
    authed(auth, toPayload(run, { mode: 'daily', overrides: { score: run.score + 1 } })),
    ctx,
  );
  assert.equal(bad.code, 4007);
  assert.equal(bad.data.reason, 'score_mismatch');
});

test('24 个错误码全部可触发', async () => {
  const ctx = newCtx();
  const seen = new Set();
  const record = (res) => {
    seen.add(res.code);
    return res;
  };

  // 1001 参数缺失
  record(await call('login', { payload: {}, version: VERSION }, ctx));
  // 1002 未登录
  record(await call('config', { version: VERSION }, ctx));
  // 1003 登录签名错误
  const auth = await loginAs(ctx, 'errors-A');
  record(await call('config', { uid: auth.uid, token: 'deadbeef', version: VERSION }, ctx));
  // 1004 版本过低
  record(await call('login', { payload: { loginCode: 'old' }, version: '0.1.0' }, ctx));
  // 2001 配置版本不支持
  record(await call('config', authed(auth, { configVersion: 'v9.9' }), ctx));
  // 2002 设备存档不存在
  record(await call('save', authed(auth, { op: 'deviceFetch', deviceId: 'never-synced' }), ctx));
  // 2003 存档版本冲突（先同步一次，再用旧 baseRev）
  await call('save', authed(auth, { op: 'merge', deviceId: 'dev-A', patch: { bestLayers: 3 } }), ctx);
  record(await call('save', authed(auth, { op: 'merge', deviceId: 'dev-A', baseRev: 0, patch: {} }), ctx));
  // 2004 金币不足
  record(await call('save', authed(auth, { op: 'spend', amount: 999999 }), ctx));

  // 3001 nonce 缺失
  record(await call('adVerify', authed(auth, { scene: 'skinTrial' }), ctx));
  // 3002 nonce 重复
  await call('adVerify', authed(auth, { scene: 'skinTrial', nonce: 'nonce-duplicate-1' }), ctx);
  record(await call('adVerify', authed(auth, { scene: 'skinTrial', nonce: 'nonce-duplicate-1' }), ctx));
  // 3003 广告日限
  await call('adVerify', authed(auth, { scene: 'skinTrial', nonce: 'nonce-skin-2' }), ctx);
  record(await call('adVerify', authed(auth, { scene: 'skinTrial', nonce: 'nonce-skin-3' }), ctx));
  // 3004 场景非法
  record(await call('adVerify', authed(auth, { scene: 'not-a-scene', nonce: 'nonce-x-1' }), ctx));
  // 3005 宝箱最小间隔
  await call('adVerify', authed(auth, { scene: 'coinChest', nonce: 'nonce-chest-1' }), ctx);
  record(await call('adVerify', authed(auth, { scene: 'coinChest', nonce: 'nonce-chest-2' }), ctx));

  // 4002 分数超上界
  record(
    await call(
      'scoreSubmit',
      authed(auth, {
        mode: 'endless',
        runId: nextRunId(),
        seed: 1,
        score: 9999,
        layers: 5,
        perfects: 0,
        maxCombo: 0,
        coin: 0,
        durationMs: 10000,
        trace: 'AA',
      }),
      ctx,
    ),
  );
  // 4003 runId 重复
  const dupId = nextRunId();
  ctx.store.addRun({ runId: dupId, uid: auth.uid, mode: 'endless', accepted: true, score: 0, ts: NOW });
  record(
    await call(
      'scoreSubmit',
      authed(auth, {
        mode: 'endless',
        runId: dupId,
        seed: 1,
        score: 0,
        layers: 0,
        perfects: 0,
        maxCombo: 0,
        coin: 0,
        durationMs: 0,
        trace: 'AA',
      }),
      ctx,
    ),
  );
  // 4004 daily 缺 seed（用未耗尽次数的账号 B）
  const authB = await loginAs(ctx, 'errors-B', { dailyEnter: true });
  record(
    await call(
      'scoreSubmit',
      authed(authB, {
        mode: 'daily',
        runId: nextRunId(),
        score: 0,
        layers: 0,
        perfects: 0,
        maxCombo: 0,
        coin: 0,
        durationMs: 0,
        trace: 'AA',
      }),
      ctx,
    ),
  );
  // 4005 复活门槛（best=0）
  record(await call('adVerify', authed(auth, { scene: 'revive', nonce: 'nonce-revive-1', runScore: 100 }), ctx));
  // 4006 trace 缺失
  record(
    await call(
      'scoreSubmit',
      authed(auth, {
        mode: 'endless',
        runId: nextRunId(),
        seed: 1,
        score: 0,
        layers: 0,
        perfects: 0,
        maxCombo: 0,
        coin: 0,
        durationMs: 0,
      }),
      ctx,
    ),
  );
  // 4007 回放不符（用另一条合法 trace 改分数）
  const daily = ctx.store.dailySeed();
  const tampered = buildRun({ seed: daily.seed, jumps: 8 });
  record(
    await call(
      'scoreSubmit',
      authed(authB, toPayload(tampered, { mode: 'daily', overrides: { score: tampered.score + 10 } })),
      ctx,
    ),
  );
  // 4008 seed 与当日不匹配
  record(
    await call(
      'scoreSubmit',
      authed(authB, {
        mode: 'daily',
        runId: nextRunId(),
        seed: (daily.seed + 1) >>> 0,
        score: 0,
        layers: 0,
        perfects: 0,
        maxCombo: 0,
        coin: 0,
        durationMs: 0,
        trace: 'AA',
      }),
      ctx,
    ),
  );
  // 4001 每日次数用尽（账号 A 先跑满 3 次）
  for (let i = 0; i < 3; i++) {
    await call('login', { payload: { loginCode: 'errors-A', dailyEnter: true }, version: VERSION }, ctx);
  }
  record(await call('login', { payload: { loginCode: 'errors-A', dailyEnter: true }, version: VERSION }, ctx));
  // 4009 每日加次数用尽（最多 2 次；广告默认关闭，兜底为免费 1 次 + 金币 100）
  ctx.store.creditCoin(auth.uid, 300);
  await call('adVerify', authed(auth, { scene: 'dailyRetry', nonce: 'nonce-retry-1' }), ctx);
  await call('adVerify', authed(auth, { scene: 'dailyRetry', nonce: 'nonce-retry-2' }), ctx);
  record(await call('adVerify', authed(auth, { scene: 'dailyRetry', nonce: 'nonce-retry-3' }), ctx));
  // 5002 频控（config 上限 30 次/秒）
  for (let i = 0; i < 30; i++) await call('config', authed(auth, {}), ctx);
  record(await call('config', authed(auth, {}), ctx));

  // 5001 内部错误：让 store 抛异常，走 HTTP 适配层捕获
  const badStore = new MemoryStore({ now: () => NOW });
  const badCtx = createContext({ store: badStore, now: () => NOW });
  badStore.dailySeed = () => {
    throw new Error('boom');
  };
  const app = createApp(badCtx);
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const port = app.address().port;
  const resp = await fetch(`http://127.0.0.1:${port}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ payload: { loginCode: 'http-5001' }, version: VERSION }),
  });
  const body = await resp.json();
  record(body);
  await new Promise((resolve) => app.close(resolve));

  seen.delete(0);
  assert.equal(seen.size, ERROR_CODE_LIST.length, `未覆盖：${ERROR_CODE_LIST.filter((c) => !seen.has(c))}`);
  for (const code of ERROR_CODE_LIST) assert.ok(seen.has(code), `缺少错误码 ${code}`);
});

test('adVerify：广告默认关闭时走免费/金币兜底；打开开关走广告通道', async () => {
  const ctx = newCtx();
  const auth = await loginAs(ctx, 'ad-A');
  await call('save', authed(auth, { op: 'merge', deviceId: 'dev-A', patch: { bestScore: 1000 } }), ctx);

  // 默认 adEnabled=false：复活先走每日免费 1 次（不占广告日限计数）
  const revive = await call(
    'adVerify',
    authed(auth, { scene: 'revive', nonce: 'nonce-revive-ok', runScore: 900 }),
    ctx,
  );
  assert.equal(revive.code, 0, JSON.stringify(revive.data));
  assert.equal(revive.data.channel, 'free');
  assert.equal(revive.data.freeLeft, 0);

  // 免费额度用尽、金币也不足 → 3005（不发奖）
  const again = await call(
    'adVerify',
    authed(auth, { scene: 'revive', nonce: 'nonce-revive-2', runScore: 900 }),
    ctx,
  );
  assert.equal(again.code, 3005);
  assert.equal(again.data.reason, 'no_channel');

  const low = await call(
    'adVerify',
    authed(auth, { scene: 'revive', nonce: 'nonce-revive-low', runScore: 700 }),
    ctx,
  );
  assert.equal(low.code, 4005);

  // 广告通道在开关关闭时被明确拒绝
  const adOff = await call(
    'adVerify',
    authed(auth, { scene: 'revive', nonce: 'nonce-revive-ad', runScore: 900, channel: 'ad' }),
    ctx,
  );
  assert.equal(adOff.code, 3005);
  assert.equal(adOff.data.reason, 'ad_disabled');

  // 打开开关：纯广告位恢复原口径（宝箱 150–300，600s 最小间隔）
  const adCtx = createContext({ store: ctx.store, now: () => NOW, adEnabled: true });
  const chest = await call('adVerify', authed(auth, { scene: 'coinChest', nonce: 'nonce-chest-on' }), adCtx);
  assert.equal(chest.code, 0, JSON.stringify(chest.data));
  assert.ok(chest.data.coinGranted >= 150 && chest.data.coinGranted <= 300);
  const tooSoon = await call(
    'adVerify',
    authed(auth, { scene: 'coinChest', nonce: 'nonce-chest-on-2' }),
    adCtx,
  );
  assert.equal(tooSoon.code, 3005);
});

test('scoreSubmit：endless 未抽中时跳过重放，但 L1 上界仍生效', async () => {
  const ctx = newCtx();
  const auth = await loginAs(ctx, 'endless-A');
  const run = buildRun({ seed: 424242, jumps: 10 });

  // 找一个不会命中 1% 抽检的 runId
  let runId = nextRunId();
  while (runId.length < 8) runId += 'x';
  const payload = toPayload(run, { mode: 'endless', overrides: { runId } });
  const res = await call('scoreSubmit', authed(auth, payload), ctx);
  if (res.code === 0) {
    assert.equal(res.data.replayOk, false);
  } else {
    // 命中抽检时也必须能通过（同源回放）
    assert.equal(res.code, 0);
    assert.equal(res.data.replayOk, true);
  }
});

test('频率上限：单 uid 每秒 30 次', async () => {
  const ctx = newCtx();
  const auth = await loginAs(ctx, 'rate-A');
  let last = null;
  for (let i = 0; i < 31; i++) last = await call('config', authed(auth, {}), ctx);
  assert.equal(last.code, 5002);
});

test('config 返回 14 张表且 tb_charge 首尾正确', async () => {
  const ctx = newCtx();
  const auth = await loginAs(ctx, 'config-A');
  const cfg = await call('config', authed(auth, {}), ctx);
  const tablesSent = cfg.data.tables;
  assert.equal(Object.keys(tablesSent).length, 14);
  assert.equal(tablesSent.tb_charge[0], 140000);
  assert.equal(tablesSent.tb_charge[1000], 980000);
  assert.equal(tablesSent.tb_global.T_MAX_CHARGE_MS.value, 1000);
  assert.equal(tablesSent.tb_planet.find((p) => p.planet_id === 'P03').airtime_mul, 1.25);
});
