/**
 * 离线兜底适配器（仅在服务端不可达 / ?offline=1 时启用）
 *
 * 明确标注三处临时实现，避免被误认为正式逻辑：
 *   1) seed 本地派生（正式由服务端下发，盐只在服务端）；
 *   2) 存档只存在本地；
 *   3) 成绩不重放、不发金币。
 *
 * 正式联调请用 HttpAdapter（浏览器）或 WxAdapter（小游戏）。
 */

import { dateKeyCN, deriveSeed } from '../core/rng';
import { CLIENT_VERSION, type AdVerifyRequest, type AdVerifyResult, type DailyInfo, type IPlatform, type LoginResult, type SaveRequest, type SaveResult, type ScoreSubmitPayload, type ScoreSubmitResult, type ServerConfig } from './IPlatform';

const LOCAL_SALT = 'HOP_PLANET_W4_OFFLINE_SALT';
const ALGO_VER = 1;
const DAILY_LIMIT = 3;

export class MockAdapter implements IPlatform {
  readonly name = 'mock';
  readonly recentEvents: { event: string; params?: Record<string, number | string> }[] = [];

  private memory = new Map<string, string>();
  private storageOk = true;
  private bestScore = 0;
  private bestLayers = 0;
  private dailyDate = dateKeyCN();
  private dailyUsed = 0;

  async init(): Promise<void> {
    try {
      const probe = '__hop_probe__';
      localStorage.setItem(probe, '1');
      localStorage.removeItem(probe);
    } catch {
      this.storageOk = false;
    }
  }

  private daily(): DailyInfo {
    const dateKey = dateKeyCN();
    if (dateKey !== this.dailyDate) {
      this.dailyDate = dateKey;
      this.dailyUsed = 0;
    }
    return {
      dateKey,
      algoVer: ALGO_VER,
      seed: deriveSeed(dateKey, ALGO_VER, LOCAL_SALT),
      used: this.dailyUsed,
      limit: DAILY_LIMIT,
      left: Math.max(0, DAILY_LIMIT - this.dailyUsed),
      local: true,
    };
  }

  async login(options?: { dailyEnter?: boolean }): Promise<LoginResult> {
    if (options?.dailyEnter) {
      const d = this.daily();
      if (d.used >= d.limit) return { code: 4001, message: '每日挑战次数已用尽', daily: d };
      this.dailyUsed += 1;
    }
    return {
      code: 0,
      uid: 'offline',
      token: 'offline',
      isNew: false,
      profile: {
        bestScore: this.bestScore,
        bestLayers: this.bestLayers,
        bestCombo: 0,
        coin: 0,
        coinToday: 0,
        tickets: 0,
        ownedRoles: [],
        themeUnlocked: [],
        claimedAchievements: [],
        runs: 0,
        rev: 0,
      },
      daily: this.daily(),
    };
  }

  async fetchConfig(): Promise<ServerConfig> {
    return { code: 0, configVersion: `offline-${CLIENT_VERSION}`, daily: this.daily(), tables: {}, rank_daily: [] };
  }

  async save(req: SaveRequest): Promise<SaveResult> {
    const patch = req.patch ?? {};
    this.bestScore = Math.max(this.bestScore, Number(patch.bestScore ?? 0));
    this.bestLayers = Math.max(this.bestLayers, Number(patch.bestLayers ?? 0));
    return {
      code: 0,
      deviceRev: 1,
      save: {
        bestScore: this.bestScore,
        bestLayers: this.bestLayers,
        bestCombo: Number(patch.bestCombo ?? 0),
        coin: 0,
        coinToday: 0,
        tickets: 0,
        ownedRoles: [],
        themeUnlocked: [],
        claimedAchievements: [],
        runs: 0,
        rev: 1,
      },
      serverAuthoritative: { bestScore: this.bestScore, bestLayers: this.bestLayers, coin: 0, coinToday: 0 },
    };
  }

  async adVerify(req: AdVerifyRequest): Promise<AdVerifyResult> {
    if (req.scene === 'revive') {
      const runScore = Number(req.runScore ?? 0);
      if (this.bestScore <= 0 || runScore * 100 < this.bestScore * 80) {
        return { code: 4005, message: '复活门槛未达标' };
      }
    }
    return {
      code: 0,
      scene: req.scene,
      coinGranted: 0,
      usage: { count: 1, cap: 99, minIntervalSec: 0 },
      daily: this.daily(),
    };
  }

  async submitScore(payload: ScoreSubmitPayload): Promise<ScoreSubmitResult> {
    this.track('score_submit_offline', { score: payload.score, layers: payload.layers });
    this.bestScore = Math.max(this.bestScore, payload.score);
    this.bestLayers = Math.max(this.bestLayers, payload.layers);
    return {
      code: 0,
      accepted: true,
      coinEarned: 0,
      best: this.bestScore,
      isNewBest: payload.score >= this.bestScore,
      bestLayers: this.bestLayers,
      dailyRank: 0,
      daily: this.daily(),
      replayOk: false,
      replayReason: 'offline',
    };
  }

  async enterDaily(): Promise<{ code: number; daily?: DailyInfo; message?: string }> {
    const res = await this.login({ dailyEnter: true });
    return { code: res.code, daily: res.daily, message: res.message };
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
