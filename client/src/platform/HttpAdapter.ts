/**
 * 浏览器 / Node 用的 HTTP 适配器（W4 默认实现）
 *
 * 请求体与云函数 event 同构：{ uid, token, version, payload }
 * 本地由 server/ 提供同构 handler；线上把 base 换成云开发 HTTP 网关即可。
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

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '';
const DEVICE_KEY = 'hop.device.id';

function newDeviceId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return `web-${c.randomUUID()}`;
  return `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 隐私模式忽略 */
  }
}

export interface HttpStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

/** 小游戏用 wx.request 注入，浏览器默认 fetch */
export type HttpTransport = (
  url: string,
  init: { method: 'GET' | 'POST'; headers?: Record<string, string>; body?: string },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface HttpAdapterOptions {
  transport?: HttpTransport;
  storage?: HttpStorage;
}

export class HttpAdapter implements IPlatform {
  readonly name = 'http';
  readonly recentEvents: { event: string; params?: Record<string, number | string> }[] = [];

  private uid = '';
  private token = '';
  private readonly deviceId: string;
  private readonly storage: HttpStorage;

  constructor(
    private readonly base = API_BASE,
    private readonly opts: HttpAdapterOptions = {},
  ) {
    this.storage = opts.storage ?? { get: storageGet, set: storageSet };
    this.deviceId = this.storage.get(DEVICE_KEY) ?? newDeviceId();
    this.storage.set(DEVICE_KEY, this.deviceId);
  }

  async init(): Promise<void> {
    this.uid = this.storage.get('hop.uid') ?? '';
    this.token = this.storage.get('hop.token') ?? '';
  }

  /** 健康检查：服务端可达才走真实接口 */
  async health(): Promise<boolean> {
    try {
      const res = await this.call(`${this.base}/api/health`, { method: 'GET' });
      return res.ok;
    } catch {
      return false;
    }
  }

  private async call(
    url: string,
    init: { method: 'GET' | 'POST'; headers?: Record<string, string>; body?: string },
  ): Promise<{ ok: boolean; status: number; json(): Promise<unknown> }> {
    if (this.opts.transport) return this.opts.transport(url, init);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      return res;
    } finally {
      clearTimeout(timer);
    }
  }

  private async request<T>(action: string, payload: unknown): Promise<{ code: number; message?: string; data?: T }> {
    const res = await this.call(`${this.base}/api/${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        uid: this.uid,
        token: this.token,
        version: CLIENT_VERSION,
        payload,
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as { code: number; message?: string; data?: T };
  }

  async login(options?: { dailyEnter?: boolean }): Promise<LoginResult> {
    const r = await this.request<Omit<LoginResult, 'code' | 'message'>>('login', {
      loginCode: this.deviceId,
      deviceId: this.deviceId,
      dailyEnter: options?.dailyEnter === true,
    });
    const data = r.data;
    if (r.code === 0 && data?.uid && data.token) {
      this.uid = data.uid;
      this.token = data.token;
      this.storage.set('hop.uid', this.uid);
      this.storage.set('hop.token', this.token);
    }
    return { code: r.code, message: r.message, ...(data ?? {}) };
  }

  async fetchConfig(rankVer?: string): Promise<ServerConfig> {
    const r = await this.request<Omit<ServerConfig, 'code' | 'message'>>('config', rankVer ? { rankVer } : {});
    return { code: r.code, message: r.message, ...(r.data ?? {}) };
  }

  async save(req: SaveRequest): Promise<SaveResult> {
    const r = await this.request<Omit<SaveResult, 'code' | 'message'>>('save', {
      deviceId: this.deviceId,
      ...req,
    });
    return { code: r.code, message: r.message, ...(r.data ?? {}) };
  }

  async adVerify(req: AdVerifyRequest): Promise<AdVerifyResult> {
    const r = await this.request<Omit<AdVerifyResult, 'code' | 'message'>>('adVerify', req);
    return { code: r.code, message: r.message, ...(r.data ?? {}) };
  }

  async submitScore(payload: ScoreSubmitPayload): Promise<ScoreSubmitResult> {
    const r = await this.request<{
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
    return this.storage.get(key);
  }

  setStorage(key: string, value: string): void {
    this.storage.set(key, value);
  }

  vibrate(level: number): void {
    if (level <= 0) return;
    const nav = (globalThis as { navigator?: { vibrate?: (p: number | number[]) => boolean } }).navigator;
    nav?.vibrate?.(level >= 3 ? [24, 30, 24] : level === 2 ? 18 : 10);
  }

  async share(text: string): Promise<void> {
    const nav = (globalThis as { navigator?: { share?: (data: { text: string }) => Promise<void> } }).navigator;
    if (nav?.share) {
      try {
        await nav.share({ text });
        return;
      } catch {
        /* 用户取消 */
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
