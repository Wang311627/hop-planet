/**
 * 请求上下文：把 store / 时间 / 广告开关注入进来，方便单测替换（无需真连云开发）。
 *
 * adEnabled 对应 W5 追加口径"广告留接口、默认不接"：
 *   默认 false → 不弹广告、不发广告奖励；复活/双倍/加次数走免费次数或金币兜底。
 *   环境变量 HOP_AD_ENABLED=1 可打开（打开后客户端先走 wx 激励视频）。
 */

import { MemoryStore } from './store.js';
import { resolveAdEnabled } from '../../shared/adPolicy.js';

export function createContext({
  store = new MemoryStore(),
  now = () => Date.now(),
  adEnabled = resolveAdEnabled(process.env.HOP_AD_ENABLED),
} = {}) {
  if (now !== store.now) store.now = now;
  return {
    store,
    now,
    adEnabled: adEnabled === true,
    getDaily(dateKey = store.dateKey()) {
      return store.dailySeed(dateKey);
    },
  };
}

/** 本地 HTTP 服务默认上下文 */
export const defaultContext = createContext();
