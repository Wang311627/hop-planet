/**
 * W7e：云数据库共享状态快照
 *
 * 验证 serialize/hydrate 往返、超限裁剪、state/main 读写；
 * 这是 5 个独立云函数共享用户/存档的最小持久化方案。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../src/store.js';
import {
  STATE_COLLECTION,
  STATE_DOC_ID,
  compactStore,
  hydrateStore,
  loadStore,
  saveStore,
  serializeStore,
  stateBytes,
} from '../src/cloudState.js';

function newStore() {
  return new MemoryStore({ now: () => Date.parse('2026-12-27T10:00:00+08:00') });
}

function seededStore() {
  const store = newStore();
  store.createUser('u_1', '小行星');
  const save = store.getSave('u_1');
  save.bestScore = 1200;
  save.bestLayers = 18;
  save.coin = 300;
  store.enterDaily('u_1');
  store.device('u_1', 'dev-A').rev = 3;
  store.dailySeed('20261227');
  store.adUsage('u_1', 'revive').count = 2;
  store.consumeFree('u_1', 'revive');
  store.useNonce('u_1', 'nonce-12345678');
  store.markDoubled('u_1', 'run-1');
  store.markRevived('u_1', 'run-1');
  store.addRun({
    runId: 'run-1',
    uid: 'u_1',
    dateKey: '20261227',
    mode: 'daily',
    score: 1200,
    layers: 18,
    perfects: 12,
    accepted: true,
    ts: Date.parse('2026-12-27T10:00:00+08:00'),
  });
  store.ensureRankSnapshot('20261227', 10);
  return store;
}

test('serialize → JSON → hydrate：账号 / 存档 / 次数 / 成绩 / 快照全保留', () => {
  const store = seededStore();
  const json = JSON.stringify(serializeStore(store));
  const restored = hydrateStore(newStore(), JSON.parse(json));

  assert.equal(restored.user('u_1').nickname, '小行星');
  assert.equal(restored.getSave('u_1').bestScore, 1200);
  assert.equal(restored.getSave('u_1').coin, 300);
  assert.equal(restored.dailyState('u_1', '20261227').used, 1);
  assert.equal(restored.device('u_1', 'dev-A').rev, 3);
  assert.equal(restored.dailySeed('20261227').seed, store.dailySeed('20261227').seed);
  assert.equal(restored.adUsage('u_1', 'revive').count, 2);
  assert.equal(restored.freeLeft('u_1', 'revive'), 0, '免费 1 次已用完');
  assert.equal(restored.hasRun('run-1'), true);
  assert.equal(restored.dailyRank('u_1', '20261227'), 1);
  assert.equal(restored.ensureRankSnapshot('20261227', 10).total, 1);
});

test('compactStore：超预算时裁剪 runs / 快照 / nonce，用户与存档不丢', () => {
  const store = seededStore();
  for (let i = 0; i < 12000; i++) {
    const runId = `r_${i}`;
    store.addRun({
      runId,
      uid: 'u_1',
      dateKey: '20261227',
      mode: 'endless',
      score: i,
      layers: 2,
      perfects: 1,
      accepted: true,
      ts: 1000 + i,
    });
    store.nonces.set(`u_1|n_${i}_12345678`, i);
  }
  for (let h = 0; h < 72; h++) {
    store.rankSnapshots.set(`rank_20261227_${String(h % 24).padStart(2, '0')}_${h}`, { ver: `v${h}`, total: h });
  }
  const before = stateBytes(store);
  assert.ok(before > 800 * 1024, `构造数据应超预算，实际 ${before}`);
  compactStore(store);
  assert.ok(stateBytes(store) <= 800 * 1024, '裁剪后应回到预算内');
  assert.ok(store.runList.length <= 800);
  assert.ok(store.rankSnapshots.size <= 48);
  assert.ok(store.nonces.size <= 1500);
  assert.equal(store.getSave('u_1').bestScore, 1200);
  assert.equal(store.user('u_1').nickname, '小行星');
});

test('state/main 读写：saveStore → loadStore 可恢复；集合缺失时自动建', async () => {
  let doc = null;
  let collections = new Set();
  const db = {
    collection(name) {
      assert.equal(name, STATE_COLLECTION);
      return {
        doc(id) {
          assert.equal(id, STATE_DOC_ID);
          return {
            async get() {
              if (!doc) throw Object.assign(new Error('document not exist'), { errCode: -502004 });
              return { data: doc };
            },
            async set({ data }) {
              if (!collections.has(name)) throw Object.assign(new Error('collection not exist'), { errCode: -502005 });
              doc = data;
            },
          };
        },
      };
    },
    async createCollection(name) {
      collections.add(name);
    },
  };

  const store = seededStore();
  const saved = await saveStore(db, store);
  assert.equal(saved.ok, true);
  assert.equal(saved.created, true, '首次写应尝试建集合');
  assert.equal(doc.version, 1);
  assert.equal(doc.state.users.u_1.nickname, '小行星');

  const restored = newStore();
  const loaded = await loadStore(db, restored);
  assert.equal(loaded.ok, true);
  assert.equal(loaded.found, true);
  assert.equal(restored.getSave('u_1').bestScore, 1200);
  assert.equal(restored.hasRun('run-1'), true);
});
