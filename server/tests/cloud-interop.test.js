/**
 * W7e：5 个云函数共享状态联调（假 wx-server-sdk / 假云数据库）
 *
 * 验证 login 写入的 uid 能被 config / scoreSubmit 读到：
 *   login（event.userInfo.openId）→ state/main → config → scoreSubmit
 * 这是"直接部署后不出现 1003"的关键链路。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudMain } from '../src/cloudContext.js';
import { main as loginHandler } from '../src/handlers/login.js';
import { main as configHandler } from '../src/handlers/config.js';
import { main as scoreSubmitHandler } from '../src/handlers/scoreSubmit.js';
import { buildRun, toPayload } from './helpers.js';

const VERSION = '0.4.0';

function createFakeDb() {
  let doc = null;
  return {
    collection(name) {
      assert.equal(name, 'state');
      return {
        doc(id) {
          assert.equal(id, 'main');
          return {
            async get() {
              if (!doc) throw Object.assign(new Error('document not exist'), { errCode: -502004 });
              return { data: doc };
            },
            async set({ data }) {
              doc = data;
            },
          };
        },
      };
    },
    async createCollection() {},
  };
}

test('login → config → scoreSubmit 共享 state/main', async () => {
  const db = createFakeDb();
  const loadSdk = async () => ({ cloud: {}, db });
  const login = createCloudMain(loginHandler, { loadSdk });
  const config = createCloudMain(configHandler, { loadSdk });
  const submit = createCloudMain(scoreSubmitHandler, { loadSdk });

  // 1) login：云函数注入 openid，不依赖 deviceId
  const loginRes = await login(
    { version: VERSION, payload: { deviceId: 'dev-cloud' }, userInfo: { openId: 'o_cloud_1', appId: 'wx-app' } },
    { requestID: 'req-login' },
  );
  assert.equal(loginRes.code, 0, loginRes.message);
  assert.equal(loginRes.data.loginSource, 'wxContext');
  const { uid, token } = loginRes.data;

  // 2) config：另一个"函数实例"从同一 state 读到用户
  const cfg = await config({ uid, token, version: VERSION, payload: {} });
  assert.equal(cfg.code, 0, `${cfg.code} ${cfg.message}`);
  assert.equal(cfg.data.tables.tb_planet.length, 6);
  assert.equal(cfg.data.tables.tb_charge.length, 1001);
  assert.equal(cfg.data.daily.seed, loginRes.data.daily.seed);

  // 3) scoreSubmit：第三个实例仍能鉴权并回放通过
  const run = buildRun({ seed: 998877 });
  const payload = toPayload(run, { mode: 'endless' });
  const submitted = await submit({ uid, token, version: VERSION, payload });
  assert.equal(submitted.code, 0, submitted.message);
  assert.equal(submitted.data.accepted, true);
  assert.equal(submitted.data.best, run.score);
  assert.equal(submitted.data.sign.length, 32);

  // 4) 再登录同一 openid：仍是同一 uid（状态持久化）
  const again = await login(
    { version: VERSION, payload: {}, userInfo: { openId: 'o_cloud_1' } },
    {},
  );
  assert.equal(again.code, 0);
  assert.equal(again.data.uid, uid);
  assert.equal(again.data.isNew, false);
});
