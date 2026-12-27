/**
 * 请求上下文：把 store / 时间 / 依赖注入进来，方便单测替换（无需真连云开发）。
 */

import { MemoryStore } from './store.js';

export function createContext({ store = new MemoryStore(), now = () => Date.now() } = {}) {
  if (now !== store.now) store.now = now;
  return {
    store,
    now,
    getDaily(dateKey = store.dateKey()) {
      return store.dailySeed(dateKey);
    },
  };
}

/** 本地 HTTP 服务默认上下文 */
export const defaultContext = createContext();
