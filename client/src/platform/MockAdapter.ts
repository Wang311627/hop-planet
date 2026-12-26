/**
 * 浏览器 Mock 适配器（W2 默认实现）
 *
 * 目标：本地不依赖微信环境即可跑通"种子 → 生成 → 判定 → 计分 → 提交"全流程。
 * 明确标注两处临时实现，避免被误认为正式逻辑：
 *   1) seed 本地派生（正式由服务端下发）；
 *   2) submitScore 本地回包（正式由云函数回放校验后发币）。
 */

import { dateKeyCN, deriveSeed } from '../core/rng';
import type { DailySeed, IPlatform, ScoreSubmitPayload, ScoreSubmitResult } from './IPlatform';

/** 仅本地自测用；正式盐只在服务端，不下发（技术方案 §4.2） */
const LOCAL_SALT = 'HOP_PLANET_W2_LOCAL_SALT';
const ALGO_VER = 1;

export class MockAdapter implements IPlatform {
  readonly name = 'mock';
  /** 调试用：最近 50 条埋点 */
  readonly recentEvents: { event: string; params?: Record<string, number | string> }[] = [];

  private memory = new Map<string, string>();

  async init(): Promise<void> {
    // 浏览器 localStorage 在隐私模式下可能抛异常，降级到内存
    try {
      const probe = '__hop_probe__';
      localStorage.setItem(probe, '1');
      localStorage.removeItem(probe);
    } catch {
      this.storageOk = false;
    }
  }

  private storageOk = true;

  async requestDailySeed(): Promise<DailySeed> {
    const dateKey = dateKeyCN();
    return {
      dateKey,
      algoVer: ALGO_VER,
      seed: deriveSeed(dateKey, ALGO_VER, LOCAL_SALT),
      local: true,
    };
  }

  async submitScore(payload: ScoreSubmitPayload): Promise<ScoreSubmitResult> {
    // Mock：不做回放校验，按客户端结果原样接受（正式实现见 §7.2）
    this.track('score_submit_mock', { score: payload.score, layers: payload.layers });
    return { accepted: true, coinEarned: 0 };
  }

  getStorage(key: string): string | null {
    if (!this.storageOk) return this.memory.get(key) ?? null;
    try {
      return localStorage.getItem(key);
    } catch {
      return this.memory.get(key) ?? null;
    }
  }

  setStorage(key: string, value: string): void {
    this.memory.set(key, value);
    if (!this.storageOk) return;
    try {
      localStorage.setItem(key, value);
    } catch {
      this.storageOk = false;
    }
  }

  vibrate(level: number): void {
    if (level <= 0) return;
    navigator.vibrate?.(level >= 3 ? [24, 30, 24] : level === 2 ? 18 : 10);
  }

  async share(text: string): Promise<void> {
    if (navigator.share) {
      try {
        await navigator.share({ text });
        return;
      } catch {
        /* 用户取消，忽略 */
      }
    }
    this.track('share_fallback', { len: text.length });
  }

  track(event: string, params?: Record<string, number | string>): void {
    this.recentEvents.push({ event, params });
    if (this.recentEvents.length > 50) this.recentEvents.shift();
    if (import.meta.env.DEV) console.debug('[track]', event, params ?? '');
  }
}
