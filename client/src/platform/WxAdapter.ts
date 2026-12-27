/**
 * 微信小游戏适配器（W4：真接口）
 *
 * 5 个云函数与 server/cloudfunctions 同名：
 *   wx.cloud.callFunction({ name: 'login' | 'config' | 'save' | 'adVerify' | 'scoreSubmit' })
 *
 * 注意：需在游戏入口先 wx.cloud.init({ env })；未开通云开发时 createPlatform
 * 会退回 HTTP / Mock，不影响编辑器内调试。
 */

import {
  CLIENT_VERSION,
  type AdVerifyRequest,
  type AdVerifyResult,
  type DailyInfo,
  type IPlatform,
  type LoginResult,
  type SaveRequest,
  type SaveResult,
  type ScoreSubmitPayload,
  type ScoreSubmitResult,
  type ServerConfig,
} from './IPlatform';

interface WxLike {
  getStorageSync(key: string): unknown;
  setStorageSync(key: string, value: string): void;
  vibrateShort(opts: { type: 'light' | 'medium' | 'heavy' }): void;
  shareAppMessage?(opts: { title: string }): void;
  login?(opts: { success?: (r: { code: string }) => void; fail?: () => void }): void;
  cloud?: {
    init(opts?: { env?: string; traceUser?: boolean }): void;
    callFunction(opts: { name: string; data: unknown }): Promise<{ result: unknown }>;
  };
}

const DEVICE_KEY = 'hop.device.id';

export interface WxAdapterOptions {
  /** 入口已按 cloud.config.json 完成 wx.cloud.init({ env }) 时跳过重复 init */
  skipCloudInit?: boolean;
}

export class WxAdapter implements IPlatform {
  readonly name = 'wx';
  private uid = '';
  private token = '';
  private readonly deviceId: string;

  constructor(
    private readonly wx: WxLike,
    private readonly options: WxAdapterOptions = {},
  ) {
    this.deviceId = String(this.wx.getStorageSync(DEVICE_KEY) || `wx-${Date.now().toString(36)}`);
    this.wx.setStorageSync(DEVICE_KEY, this.deviceId);
  }

  async init(): Promise<void> {
    if (!this.options.skipCloudInit) {
      // 不写死 env：优先读运行时存储（小游戏入口会按 cloud.config.json 先 init）
      const env = String(this.wx.getStorageSync('hop.cloud.env') || '').trim();
      this.wx.cloud?.init(env ? { env, traceUser: true } : { traceUser: true });
    }
    this.uid = String(this.wx.getStorageSync('hop.uid') || '');
    this.token = String(this.wx.getStorageSync('hop.token') || '');
  }

  private async call<T>(name: string, payload: unknown): Promise<{ code: number; message?: string; data?: T }> {
    if (!this.wx.cloud) throw new Error('wx.cloud 未初始化');
    const res = await this.wx.cloud.callFunction({
      name,
      data: { uid: this.uid, token: this.token, version: CLIENT_VERSION, payload },
    });
    return res.result as { code: number; message?: string; data?: T };
  }

  async login(options?: { dailyEnter?: boolean }): Promise<LoginResult> {
    const loginCode = await new Promise<string | null>((resolve) => {
      if (!this.wx.login) return resolve(null);
      this.wx.login({ success: (r) => resolve(r.code), fail: () => resolve(null) });
    });
    const r = await this.call<Omit<LoginResult, 'code' | 'message'>>('login', {
      // wx.login 失败时留空，由服务端回退 deviceId（不能把设备号当 code 换 openid）
      loginCode: loginCode ?? '',
      deviceId: this.deviceId,
      dailyEnter: options?.dailyEnter === true,
    });
    const data = r.data;
    if (r.code === 0 && data?.uid && data.token) {
      this.uid = data.uid;
      this.token = data.token;
      this.wx.setStorageSync('hop.uid', this.uid);
      this.wx.setStorageSync('hop.token', this.token);
    }
    return { code: r.code, message: r.message, ...(data ?? {}) };
  }

  async fetchConfig(rankVer?: string): Promise<ServerConfig> {
    const r = await this.call<Omit<ServerConfig, 'code' | 'message'>>('config', rankVer ? { rankVer } : {});
    return { code: r.code, message: r.message, ...(r.data ?? {}) };
  }

  async save(req: SaveRequest): Promise<SaveResult> {
    const r = await this.call<Omit<SaveResult, 'code' | 'message'>>('save', {
      deviceId: this.deviceId,
      ...req,
    });
    return { code: r.code, message: r.message, ...(r.data ?? {}) };
  }

  async adVerify(req: AdVerifyRequest): Promise<AdVerifyResult> {
    const r = await this.call<Omit<AdVerifyResult, 'code' | 'message'>>('adVerify', req);
    return { code: r.code, message: r.message, ...(r.data ?? {}) };
  }

  async submitScore(payload: ScoreSubmitPayload): Promise<ScoreSubmitResult> {
    const r = await this.call<{
      accepted: boolean;
      coin: number;
      best: number;
      isNewBest: boolean;
      bestLayers: number;
      dailyRank: number;
      daily: { used: number; limit: number; left: number };
      sign: string;
      replayOk: boolean;
      replayReason: string;
      achievementCoin: number;
      coinBalance: number;
      coinToday: number;
      achievements: import('./IPlatform').ClaimedAchievement[];
      achievementBoard: import('./IPlatform').AchievementStatus[];
      themeUnlocked: string[];
    }>('scoreSubmit', payload);
    const d = r.data;
    return {
      code: r.code,
      message: r.message,
      accepted: d?.accepted ?? false,
      coinEarned: d?.coin ?? 0,
      best: d?.best,
      isNewBest: d?.isNewBest,
      bestLayers: d?.bestLayers,
      dailyRank: d?.dailyRank,
      daily: d?.daily,
      sign: d?.sign,
      replayOk: d?.replayOk,
      replayReason: d?.replayReason,
      achievementCoin: d?.achievementCoin ?? 0,
      coinBalance: d?.coinBalance,
      coinToday: d?.coinToday,
      achievements: d?.achievements ?? [],
      achievementBoard: d?.achievementBoard,
      themeUnlocked: d?.themeUnlocked,
    };
  }

  async enterDaily(): Promise<{ code: number; daily?: DailyInfo; message?: string }> {
    const res = await this.login({ dailyEnter: true });
    return { code: res.code, daily: res.daily, message: res.message };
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
    // W5 接微信自定义分析；W4 先留出口，避免业务层分叉
    void event;
    void params;
  }
}
