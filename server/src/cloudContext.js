/**
 * 云函数上下文（W7e）
 *
 * 微信云函数的 context 参数不是业务 ctx，直接传给 handler 会拿不到 store。
 * 这里为每次调用：
 *   1) 用 wx-server-sdk 从 state/main 文档 hydrate MemoryStore；
 *   2) 把平台注入的 openid 透传给 login；
 *   3) handler 返回后整份写回（5 个函数共享同一份状态）。
 *
 * 没有 wx-server-sdk（本地/单测）时退回进程内 MemoryStore，保证函数仍可调用。
 */

import { createContext } from './context.js';
import { MemoryStore } from './store.js';
import { loadStore, saveStore } from './cloudState.js';

let instanceContext = null;
let sdkPromise = null;

export function getCloudContext() {
  if (!instanceContext) instanceContext = createContext();
  return instanceContext;
}

async function defaultLoadSdk() {
  if (sdkPromise) return sdkPromise;
  sdkPromise = (async () => {
    try {
      const mod = await import('wx-server-sdk');
      const cloud = mod.default ?? mod;
      cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
      return { cloud, db: cloud.database() };
    } catch (err) {
      console.warn('[cloud] wx-server-sdk 不可用，使用进程内存 store', err?.message ?? err);
      return null;
    }
  })();
  return sdkPromise;
}

/**
 * 包装业务 handler 为云函数 main(event, context)。
 * event.userInfo 由微信云开发注入（含 openId/appId），客户端无法伪造。
 * loadSdk 可注入，单测用假 db 验证 5 个函数共享状态。
 */
export function createCloudMain(handler, { loadSdk = defaultLoadSdk } = {}) {
  return async function main(event = {}, context = {}) {
    const userInfo = (event && event.userInfo) || {};
    const wxContext = {
      openid: String(userInfo.openId || userInfo.openid || context.OPENID || ''),
      appid: String(userInfo.appId || userInfo.appid || ''),
      requestId: String(context.requestID || context.requestId || ''),
    };

    const sdk = await loadSdk();
    if (!sdk) {
      const ctx = getCloudContext();
      return handler(event, { ...ctx, wxContext });
    }

    // wx-server-sdk 的 getWXContext 是平台权威来源，优先于 event.userInfo
    if (typeof sdk.cloud?.getWXContext === 'function') {
      try {
        const wx = sdk.cloud.getWXContext() || {};
        wxContext.openid = String(wx.OPENID || wx.openid || wxContext.openid);
        wxContext.appid = String(wx.APPID || wx.appid || wxContext.appid);
      } catch {
        // 本地/模拟环境没有上下文：保留 event.userInfo 的值
      }
    }

    const store = new MemoryStore();
    await loadStore(sdk.db, store);
    const ctx = createContext({ store });
    try {
      return await handler(event, { ...ctx, wxContext });
    } finally {
      const saved = await saveStore(sdk.db, store);
      if (!saved.ok) console.error('[cloud] state 写回失败，本请求结果仍返回');
    }
  };
}

export function cloudMain(handler) {
  return createCloudMain(handler);
}
