/**
 * W6 验收：远程开关（§12.2）
 *
 * 四个上线开关需要能单点关闭而不发版：
 *   adEnabled（广告，默认关）/ shopEnabled / rankDaily / maintenance / chestEnabled。
 * 这里只验证服务端下发口径；客户端 gating 见 client/src/main.ts（浏览器验收覆盖）。
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContext } from '../src/context.js';
import { MemoryStore } from '../src/store.js';
import { main as loginMain } from '../src/handlers/login.js';
import { main as configMain } from '../src/handlers/config.js';
import { FLAGS } from '../src/config.js';

const T0 = Date.parse('2026-12-27T10:20:00+08:00');
const VERSION = '0.4.0';

function newCtx(adEnabled = false) {
  const store = new MemoryStore({ now: () => T0 });
  return createContext({ store, now: () => T0, adEnabled });
}

async function login(ctx, code) {
  const res = await loginMain({ payload: { loginCode: code, deviceId: `dev-${code}` }, version: VERSION }, ctx);
  assert.equal(res.code, 0, `${res.code} ${res.message}`);
  return res.data;
}

test('config 下发 flags：默认关广告、开商店/榜单、非维护', async () => {
  const ctx = newCtx(false);
  const auth = await login(ctx, 'w6-flags');
  const cfg = await configMain({ uid: auth.uid, token: auth.token, version: VERSION, payload: {} }, ctx);
  assert.equal(cfg.code, 0);
  const flags = cfg.data.features.flags;
  assert.equal(flags.adEnabled, false, '广告默认关闭');
  assert.equal(flags.shopEnabled, true);
  assert.equal(flags.rankDaily, true);
  assert.equal(flags.maintenance, false);
  assert.equal(flags.chestEnabled, FLAGS.chestEnabled);
});

test('打开广告开关后 flags.adEnabled 跟随上下文；登录也下发 flags', async () => {
  const ctx = newCtx(true);
  const auth = await login(ctx, 'w6-flags-on');
  assert.equal(auth.features.flags.adEnabled, true);
  const cfg = await configMain({ uid: auth.uid, token: auth.token, version: VERSION, payload: {} }, ctx);
  assert.equal(cfg.data.features.flags.adEnabled, true);
  assert.equal(typeof cfg.data.features.flags.shopEnabled, 'boolean');
});
