/**
 * 云开发持久化桥（W7e）
 *
 * 业务 handler 是同步的 MemoryStore 口径；云数据库 API 是异步的。
 * 这里用「请求开始时 hydrate / 请求结束时整份写回」的单文档方案，
 * 让 5 个独立云函数共享同一份用户/存档/榜单状态，避免 login 写入的 uid
 * 在 config/scoreSubmit 里查不到（1003）。
 *
 * 边界：
 *   - 单文档上限 1MB，compactStore 会裁剪 runs / 快照 / nonce；用户量上来前够用；
 *   - 并发写是"最后写入者胜"，高并发下可能丢更新；正式规模需拆集合 + 事务；
 *   - 没有 wx-server-sdk / 集合未建时降级为进程内存（仅适合本地/排障）。
 */

import { MemoryStore } from './store.js';

export const STATE_COLLECTION = 'state';
export const STATE_DOC_ID = 'main';
export const STATE_VERSION = 1;
/** 预留余量：云数据库单文档上限 1MB */
const MAX_STATE_BYTES = 800 * 1024;

function mapToObject(map) {
  return Object.fromEntries(map.entries());
}

function objectToMap(obj) {
  const map = new Map();
  if (obj && typeof obj === 'object') {
    for (const [key, value] of Object.entries(obj)) map.set(key, value);
  }
  return map;
}

/** MemoryStore → 可 JSON 化的普通对象 */
export function serializeStore(store) {
  return {
    users: mapToObject(store.users),
    saves: mapToObject(store.saves),
    devices: mapToObject(store.devices),
    daily: mapToObject(store.daily),
    runs: mapToObject(store.runs),
    runList: store.runList.slice(),
    ads: mapToObject(store.ads),
    free: mapToObject(store.free),
    nonces: mapToObject(store.nonces),
    seeds: mapToObject(store.seeds),
    doubled: mapToObject(store.doubled),
    revived: mapToObject(store.revived),
    rankSnapshots: mapToObject(store.rankSnapshots),
  };
}

/** 普通对象 → MemoryStore（清空后填充，requests 频控是实例级不持久化） */
export function hydrateStore(store, state) {
  const data = state && typeof state === 'object' ? state : {};
  store.users = objectToMap(data.users);
  store.saves = objectToMap(data.saves);
  store.devices = objectToMap(data.devices);
  store.daily = objectToMap(data.daily);
  store.runList = Array.isArray(data.runList) ? data.runList.slice() : [];
  store.runs = new Map(store.runList.map((run) => [run.runId, run]));
  store.ads = objectToMap(data.ads);
  store.free = objectToMap(data.free);
  store.nonces = objectToMap(data.nonces);
  store.seeds = objectToMap(data.seeds);
  store.doubled = objectToMap(data.doubled);
  store.revived = objectToMap(data.revived);
  store.rankSnapshots = objectToMap(data.rankSnapshots);
  store.requests = new Map();
  return store;
}

export function stateBytes(store) {
  return Buffer.byteLength(JSON.stringify(serializeStore(store)));
}

/** 超过单文档预算时按时间裁剪可丢数据（用户/存档永不裁） */
export function compactStore(store, maxBytes = MAX_STATE_BYTES) {
  if (stateBytes(store) <= maxBytes) return store;

  const keepRuns = (count) => {
    store.runList = store.runList.slice(-count);
    store.runs = new Map(store.runList.map((run) => [run.runId, run]));
  };
  const keepSnapshots = (count) => {
    const entries = Array.from(store.rankSnapshots.entries())
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
      .slice(-count);
    store.rankSnapshots = new Map(entries);
  };
  const keepNonces = (count) => {
    const entries = Array.from(store.nonces.entries())
      .sort((a, b) => Number(a[1]) - Number(b[1]))
      .slice(-count);
    store.nonces = new Map(entries);
  };

  keepRuns(800);
  keepSnapshots(48);
  keepNonces(1500);
  if (stateBytes(store) <= maxBytes) return store;

  keepRuns(200);
  keepSnapshots(24);
  keepNonces(300);
  return store;
}

/** 读取共享状态；集合/文档不存在时返回空 store（首次部署） */
export async function loadStore(db, store = new MemoryStore()) {
  try {
    const res = await db.collection(STATE_COLLECTION).doc(STATE_DOC_ID).get();
    const payload = res?.data?.state;
    if (payload) hydrateStore(store, payload);
    return { ok: true, found: Boolean(payload) };
  } catch (err) {
    // -502004 / "not exist" 等视为首次部署；其他错误也降级为空，避免 login 直接失败
    console.warn('[cloud] 读取 state 失败，按空存档启动', err?.errCode ?? err?.message ?? err);
    return { ok: false, found: false, error: err };
  }
}

/** 写回共享状态；集合不存在时尝试创建一次 */
export async function saveStore(db, store) {
  compactStore(store);
  const payload = {
    version: STATE_VERSION,
    updatedAt: Date.now(),
    state: serializeStore(store),
  };
  const write = () => db.collection(STATE_COLLECTION).doc(STATE_DOC_ID).set({ data: payload });
  try {
    await write();
    return { ok: true, bytes: Buffer.byteLength(JSON.stringify(payload.state)) };
  } catch (err) {
    if (typeof db.createCollection === 'function') {
      try {
        await db.createCollection(STATE_COLLECTION);
        await write();
        return { ok: true, bytes: Buffer.byteLength(JSON.stringify(payload.state)), created: true };
      } catch (retryErr) {
        console.error('[cloud] 写 state 失败', retryErr?.errCode ?? retryErr?.message ?? retryErr);
        return { ok: false, error: retryErr };
      }
    }
    console.error('[cloud] 写 state 失败', err?.errCode ?? err?.message ?? err);
    return { ok: false, error: err };
  }
}
