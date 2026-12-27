/**
 * W7e：真实 code2Session + 本地回退
 *
 * 不访问微信：注入 request，模拟 code2Session 成功 / errcode / 网络错误。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createContext } from '../src/context.js';
import { main as loginMain } from '../src/handlers/login.js';
import {
  code2Session,
  mapWxLoginErrcode,
  parseWxLoginEnv,
  resolveLoginIdentity,
} from '../src/wxLogin.js';

const ENV = { WX_APPID: ' wx-app ', WX_SECRET: ' wx-secret ' };
const okRequest = (captured) => async (url) => {
  captured.push(url);
  return { statusCode: 200, data: { openid: 'o_test', session_key: 'session-key' } };
};

test('parseWxLoginEnv：缺一不可，自动 trim', () => {
  assert.deepEqual(parseWxLoginEnv({}), { appid: '', secret: '', enabled: false });
  assert.deepEqual(parseWxLoginEnv({ WX_APPID: 'a' }), { appid: 'a', secret: '', enabled: false });
  assert.deepEqual(parseWxLoginEnv(ENV), { appid: 'wx-app', secret: 'wx-secret', enabled: true });
});

test('code2Session：成功返回 openid，URL 带 appid/code', async () => {
  const captured = [];
  const res = await code2Session('code-1', parseWxLoginEnv(ENV), { request: okRequest(captured) });
  assert.equal(res.ok, true);
  assert.equal(res.openid, 'o_test');
  assert.match(captured[0], /appid=wx-app/);
  assert.match(captured[0], /js_code=code-1/);
  assert.match(captured[0], /grant_type=authorization_code/);
});

test('code2Session：微信 errcode / 非 200 / 网络错误都映射到现有错误码', async () => {
  const invalid = await code2Session('bad', parseWxLoginEnv(ENV), {
    request: async () => ({ statusCode: 200, data: { errcode: 40029, errmsg: 'invalid code' } }),
  });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, 1002);
  assert.equal(invalid.data.wechatErrcode, '40029');

  const busy = await code2Session('busy', parseWxLoginEnv(ENV), {
    request: async () => ({ statusCode: 200, data: { errcode: 45011 } }),
  });
  assert.equal(busy.code, 5002);

  const http = await code2Session('http', parseWxLoginEnv(ENV), {
    request: async () => ({ statusCode: 502, data: {} }),
  });
  assert.equal(http.code, 5001);
  assert.equal(http.data.reason, 'http_status');

  const timeout = await code2Session('t', parseWxLoginEnv(ENV), {
    request: async () => {
      throw Object.assign(new Error('timeout'), { reason: 'timeout' });
    },
  });
  assert.equal(timeout.code, 5001);
  assert.equal(timeout.data.reason, 'timeout');

  assert.equal(mapWxLoginErrcode(40029), 1002);
  assert.equal(mapWxLoginErrcode(45011), 5002);
  assert.equal(mapWxLoginErrcode(-1), 5001);
});

test('resolveLoginIdentity：无配置回退 loginCode / deviceId', async () => {
  const local = await resolveLoginIdentity({ loginCode: 'acc-A', deviceId: 'dev-A' }, { env: {} });
  assert.deepEqual(local, { ok: true, loginKey: 'acc-A', source: 'local' });

  const device = await resolveLoginIdentity(
    { deviceId: 'dev-A' },
    { env: { WX_APPID: 'a', WX_SECRET: 's' } },
  );
  assert.deepEqual(device, { ok: true, loginKey: 'dev-A', source: 'deviceId' });

  const empty = await resolveLoginIdentity({}, { env: {} });
  assert.equal(empty.ok, false);
  assert.equal(empty.code, 1001);
});

test('resolveLoginIdentity：配置齐全时 code2Session，失败不回退', async () => {
  const ok = await resolveLoginIdentity(
    { loginCode: 'code-ok', deviceId: 'dev-A' },
    { env: ENV, request: okRequest([]) },
  );
  assert.deepEqual(ok, { ok: true, loginKey: 'o_test', source: 'code2Session' });

  const bad = await resolveLoginIdentity(
    { loginCode: 'code-bad', deviceId: 'dev-A' },
    {
      env: ENV,
      request: async () => ({ statusCode: 200, data: { errcode: 40163, errmsg: 'used' } }),
    },
  );
  assert.equal(bad.ok, false);
  assert.equal(bad.code, 1002);
});

test('resolveLoginIdentity：云函数注入 openid 优先，且不请求微信', async () => {
  let called = false;
  const res = await resolveLoginIdentity(
    { loginCode: 'code-1', deviceId: 'dev-A' },
    {
      env: ENV,
      openid: 'o_from_cloud',
      request: async () => {
        called = true;
        return { statusCode: 200, data: { openid: 'o_other' } };
      },
    },
  );
  assert.deepEqual(res, { ok: true, loginKey: 'o_from_cloud', source: 'wxContext' });
  assert.equal(called, false);
});

test('login handler：code2Session 同一 openid 稳定 uid，并返回 loginSource', async () => {
  const ctx = createContext({
    env: ENV,
    requestJson: okRequest([]),
  });
  const first = await loginMain({ payload: { loginCode: 'code-1', deviceId: 'dev-A' }, version: '0.4.0' }, ctx);
  assert.equal(first.code, 0, first.message);
  assert.equal(first.data.loginSource, 'code2Session');
  const uid = first.data.uid;

  const second = await loginMain({ payload: { loginCode: 'code-2', deviceId: 'dev-B' }, version: '0.4.0' }, ctx);
  assert.equal(second.code, 0);
  assert.equal(second.data.uid, uid, '同一 openid 两次不同 code 必须同一 uid');
});

test('login handler：code2Session 失败返回 1002，不透出 secret', async () => {
  const ctx = createContext({
    env: ENV,
    requestJson: async () => ({ statusCode: 200, data: { errcode: 40029, errmsg: 'bad code' } }),
  });
  const res = await loginMain({ payload: { loginCode: 'bad' }, version: '0.4.0' }, ctx);
  assert.equal(res.code, 1002);
  assert.equal(res.data.source, 'code2Session');
  assert.equal(res.data.wechatErrcode, '40029');
  assert.equal(JSON.stringify(res).includes('wx-secret'), false);
});

test('login handler：ctx.wxContext.openid 直接登录（云函数真实链路）', async () => {
  const ctx = createContext({ env: {} });
  ctx.wxContext = { openid: 'o_cloud_context' };
  const res = await loginMain({ payload: { deviceId: 'dev-A' }, version: '0.4.0' }, ctx);
  assert.equal(res.code, 0);
  assert.equal(res.data.loginSource, 'wxContext');
  assert.equal(res.data.uid.length > 2, true);
});
