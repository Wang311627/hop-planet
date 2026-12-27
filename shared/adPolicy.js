/**
 * 广告策略（W5 追加口径：广告留接口、默认不接）
 *
 * 决策：`adEnabled` 默认 false —— 默认不弹广告、不发广告奖励。
 * 三个核心广告位（复活 / 双倍 / 加次数）走"免费次数 → 金币消耗"的兜底链路：
 *   1) 每日免费 1 次（按 uid|scene|dateKey 计数，服务端权威）
 *   2) 免费额度用尽后按金币价格扣费（服务端扣，客户端不自行记账）
 *
 * 保留真实广告接入点：
 *   - 客户端 client/src/platform/ads.ts 调用 wx.createRewardedVideoAd / ad.show()
 *   - 服务端 adVerify 的 channel='ad' 分支
 * 打开开关（服务端 HOP_AD_ENABLED=1）后客户端即先走广告，失败再落回免费/金币。
 *
 * 该文件三端同源（客户端 / 本地 Node 服务 / 云函数），避免价格与额度两边不一致。
 */

/** 默认关闭广告：留接口、不弹窗、不发广告奖励 */
export const AD_ENABLED_DEFAULT = false;

/** 三个核心位的兜底策略（价格与免费次数改动只需改这里） */
export const AD_FALLBACK = {
  revive: { freeDaily: 1, coinCost: 100, label: '复活' },
  double: { freeDaily: 1, coinCost: 50, label: '双倍金币' },
  dailyRetry: { freeDaily: 1, coinCost: 100, label: '挑战加次数' },
};

/** 有兜底链路的场景（其余广告位默认关闭时不发奖） */
export const FALLBACK_SCENES = Object.keys(AD_FALLBACK);

/**
 * 解析服务端开关。
 * @param {string|undefined} raw 环境变量 HOP_AD_ENABLED
 * @returns {boolean}
 */
export function resolveAdEnabled(raw) {
  if (raw === undefined || raw === null || raw === '') return AD_ENABLED_DEFAULT;
  return raw === '1' || raw === 'true' || raw === 'TRUE';
}

/** 该场景的兜底策略；没有兜底的返回 null */
export function fallbackFor(scene) {
  return AD_FALLBACK[scene] ?? null;
}

/**
 * 选择本次发奖通道。
 * @param {'ad'|'free'|'coin'|'auto'} requested
 * @param {{adEnabled:boolean, freeLeft:number, coin:number, cost:number}} state
 * @returns {'ad'|'free'|'coin'|'none'}
 */
export function pickChannel(requested, state) {
  if (requested === 'ad') return state.adEnabled ? 'ad' : 'none';
  if (requested === 'free') return state.freeLeft > 0 ? 'free' : 'none';
  if (requested === 'coin') return state.coin >= state.cost ? 'coin' : 'none';
  // auto：有广告先广告，其次免费额度，最后金币
  if (state.adEnabled) return 'ad';
  if (state.freeLeft > 0) return 'free';
  if (state.coin >= state.cost) return 'coin';
  return 'none';
}
