/**
 * 微信小游戏适配器（最小实现，W5/W6 真机联调时扩展）
 *
 * 当前只覆盖 W2 需要的能力：存储、震动、分享、埋点。
 * 两处依赖服务端的能力（每日种子、成绩提交）暂用本地派生 / 直接拒绝，
 * 必须在 W4 接入云函数后替换，否则线上无法同图与防作弊。
 */

import { dateKeyCN, deriveSeed } from '../core/rng';
import type { DailySeed, IPlatform, ScoreSubmitPayload, ScoreSubmitResult } from './IPlatform';

interface WxLike {
  getStorageSync(key: string): unknown;
  setStorageSync(key: string, value: string): void;
  vibrateShort(opts: { type: 'light' | 'medium' | 'heavy' }): void;
  shareAppMessage?(opts: { title: string }): void;
  cloud?: { callFunction(opts: { name: string; data: unknown }): Promise<{ result: unknown }> };
}

const ALGO_VER = 1;
const LOCAL_SALT = 'HOP_PLANET_W2_LOCAL_SALT';

export class WxAdapter implements IPlatform {
  readonly name = 'wx';

  constructor(private readonly wx: WxLike) {}

  async init(): Promise<void> {
    // 预留：wx.login → 换 uid、拉远端存档（W4）
  }

  async requestDailySeed(): Promise<DailySeed> {
    // TODO(W4)：改为 wx.cloud.callFunction('api', { action: 'config' }) 返回服务端 seed
    const dateKey = dateKeyCN();
    return {
      dateKey,
      algoVer: ALGO_VER,
      seed: deriveSeed(dateKey, ALGO_VER, LOCAL_SALT),
      local: true,
    };
  }

  async submitScore(payload: ScoreSubmitPayload): Promise<ScoreSubmitResult> {
    // TODO(W4)：调用 scoreSubmit，服务端回放后回 coinEarned；未接通前不发放金币
    void payload;
    return { accepted: false, coinEarned: 0, code: 4005 };
  }

  getStorage(key: string): string | null {
    const v = this.wx.getStorageSync(key);
    return typeof v === 'string' && v.length > 0 ? v : null;
  }

  setStorage(key: string, value: string): void {
    this.wx.setStorageSync(key, value);
  }

  vibrate(level: number): void {
    if (level <= 0) return;
    this.wx.vibrateShort({ type: level >= 3 ? 'heavy' : level === 2 ? 'medium' : 'light' });
  }

  async share(text: string): Promise<void> {
    this.wx.shareAppMessage?.({ title: text });
  }

  track(event: string, params?: Record<string, number | string>): void {
    // TODO(W5)：接入微信自定义分析 / 服务端埋点
    void event;
    void params;
  }
}
