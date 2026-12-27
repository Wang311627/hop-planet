/**
 * 小游戏平台层（W7）
 *
 * 不复用浏览器版 HttpAdapter / MockAdapter：那两个实现带 localStorage / fetch /
 * navigator 兜底，会把 Web API 带进小游戏包。这里按同一份 IPlatform 契约重写，
 * 只用 wx API：
 *   1) 云开发开关打开且存在 wx.cloud → WxAdapter（5 个云函数）；
 *   2) wx.request 可用 → HTTP（先健康检查）；
 *   3) 否则离线兜底：wx 本地存储 + 与服务端同口径的本地规则。
 *
 * 业务逻辑（AppCore）与视图不感知差异。
 */

import { dateKeyCN, deriveSeed } from '../../client/src/core/rng';
import { AD_FALLBACK, fallbackFor } from '../../shared/adPolicy.js';
import tbAchievement from '../../client/src/assets/configs/tb_achievement.json';
import tbShop from '../../client/src/assets/configs/tb_shop.json';
import { CLIENT_VERSION } from '../../client/src/platform/IPlatform';
import type {
  AchievementStatus,
  AdVerifyRequest,
  AdVerifyResult,
  ClaimedAchievement,
  DailyInfo,
  Features,
  IPlatform,
  LoginResult,
  RankEntry,
  RankSnapshot,
  SaveRequest,
  SaveResult,
  ScoreSubmitPayload,
  ScoreSubmitResult,
  ServerConfig,
} from '../../client/src/platform/IPlatform';
import { WxAdapter } from '../../client/src/platform/WxAdapter';
import { initMiniCloud } from './cloud';

interface WxRequestRes {
  statusCode: number;
  data: unknown;
}

export interface MiniWx {
  getStorageSync(key: string): unknown;
  setStorageSync(key: string, value: unknown): void;
  request?(opts: {
    url: string;
    method?: string;
    header?: Record<string, string>;
    data?: unknown;
    timeout?: number;
    success?: (res: WxRequestRes) => void;
    fail?: (err: unknown) => void;
  }): void;
  cloud?: {
    init(opts?: { env?: string; traceUser?: boolean }): void;
    callFunction?(opts: { name: string; data: unknown }): Promise<{ result: unknown }>;
  };
  login?(opts: { success?: (r: { code: string }) => void; fail?: () => void }): void;
  vibrateShort?(opts: { type: 'light' | 'medium' | 'heavy' }): void;
  shareAppMessage?(opts: { title: string }): void;
}

/** 默认 HTTP 网关：开发者工具里改成本机/测试环境；线上换成备案域名 */
const DEFAULT_API_BASE = 'http://127.0.0.1:8787';
const API_BASE_KEY = 'hop.api.base';
const DEVICE_KEY = 'hop.device.id';
const LOCAL_SALT = 'HOP_PLANET_W4_OFFLINE_SALT';
const ALGO_VER = 1;
const DAILY_LIMIT = 3;
const COIN_DAILY_CAP = 1200;
const COIN_PER_GAME_CAP = 400;

function storageGet(wx: MiniWx, key: string): string | null {
  try {
    const v = wx.getStorageSync(key);
    return typeof v === 'string' && v.length > 0 ? v : null;
  } catch {
    return null;
  }
}

function storageSet(wx: MiniWx, key: string, value: string): void {
  try {
    wx.setStorageSync(key, value);
  } catch {
    /* 存储不可用：只影响本地缓存 */
  }
}

// —— HTTP（wx.request） ——

export class MiniHttpPlatform implements IPlatform {
  readonly name = 'wx-http';
  readonly recentEvents: { event: string; params?: Record<string, number | string> }[] = [];
  private uid = '';
  private token = '';
  private readonly deviceId: string;

  constructor(
    private readonly wx: MiniWx,
    private readonly base: string,
  ) {
    this.deviceId = storageGet(wx, DEVICE_KEY) ?? `wx-${Date.now().toString(36)}`;
    storageSet(wx, DEVICE_KEY, this.deviceId);
  }

  async init(): Promise<void> {
    this.uid = storageGet(this.wx, 'hop.uid') ?? '';
    this.token = storageGet(this.wx, 'hop.token') ?? '';
  }

  async health(): Promise<boolean> {
    try {
      const res = await this.raw(`${this.base}/api/health`, 'GET');
      return res.statusCode >= 200 && res.statusCode < 300;
    } catch {
      return false;
    }
  }

  private raw(url: string, method: 'GET' | 'POST', body?: string): Promise<WxRequestRes> {
    return new Promise((resolve, reject) => {
      if (!this.wx.request) {
        reject(new Error('wx.request 不可用'));
        return;
      }
      this.wx.request({
        url,
        method,
        header: body ? { 'content-type': 'application/json' } : undefined,
        data: body,
        timeout: 8000,
        success: resolve,
        fail: reject,
      });
    });
  }

  private async call<T>(action: string, payload: unknown): Promise<{ code: number; message?: string; data?: T }> {
    const res = await this.raw(
      `${this.base}/api/${action}`,
      'POST',
      JSON.stringify({ uid: this.uid, token: this.token, version: CLIENT_VERSION, payload }),
    );
    if (res.statusCode < 200 || res.statusCode >= 300) throw new Error(`HTTP ${res.statusCode}`);
    return res.data as { code: number; message?: string; data?: T };
  }

  async login(options?: { dailyEnter?: boolean }): Promise<LoginResult> {
    const loginCode = await new Promise<string | null>((resolve) => {
      if (!this.wx.login) return resolve(null);
      this.wx.login({ success: (r) => resolve(r.code), fail: () => resolve(null) });
    });
    const r = await this.call<Omit<LoginResult, 'code' | 'message'>>('login', {
      loginCode: loginCode ?? this.deviceId,
      deviceId: this.deviceId,
      dailyEnter: options?.dailyEnter === true,
    });
    const data = r.data;
    if (r.code === 0 && data?.uid && data.token) {
      this.uid = data.uid;
      this.token = data.token;
      storageSet(this.wx, 'hop.uid', this.uid);
      storageSet(this.wx, 'hop.token', this.token);
    }
    return { code: r.code, message: r.message, ...(data ?? {}) };
  }

  async fetchConfig(rankVer?: string): Promise<ServerConfig> {
    const r = await this.call<Omit<ServerConfig, 'code' | 'message'>>('config', rankVer ? { rankVer } : {});
    return { code: r.code, message: r.message, ...(r.data ?? {}) };
  }

  async save(req: SaveRequest): Promise<SaveResult> {
    const r = await this.call<Omit<SaveResult, 'code' | 'message'>>('save', { deviceId: this.deviceId, ...req });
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
      achievements: ClaimedAchievement[];
      achievementBoard: AchievementStatus[];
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
    return storageGet(this.wx, key);
  }

  setStorage(key: string, value: string): void {
    storageSet(this.wx, key, value);
  }

  vibrate(level: number): void {
    if (level <= 0) return;
    this.wx.vibrateShort?.({ type: level >= 3 ? 'heavy' : level === 2 ? 'medium' : 'light' });
  }

  async share(text: string): Promise<void> {
    this.wx.shareAppMessage?.({ title: text });
  }

  track(event: string, params?: Record<string, number | string>): void {
    void event;
    void params;
  }
}

// —— 离线兜底（wx 存储 + 与服务端同口径的本地规则） ——

interface AchRow {
  achievement_id: string;
  name: string;
  threshold: number;
  reward_type: string;
  reward_value: number | string;
  mvp_enabled: number;
  desc: string;
}

interface ShopRow {
  item_id: string;
  name: string;
  type: string;
  unlock_type: string;
  price_or_condition: number;
  mvp_enabled: number;
}

const ACHIEVEMENTS = (tbAchievement as AchRow[]).filter((r) => Number(r.mvp_enabled) === 1);
const SHOP = (tbShop as ShopRow[]).filter((r) => Number(r.mvp_enabled) === 1);
const ROLES = SHOP.filter((r) => r.type === 'role');
const THEMES = SHOP.filter((r) => r.type === 'theme');
const FEATURES: Features = { adEnabled: false, adFallback: AD_FALLBACK };

interface OfflineState {
  bestScore?: number;
  bestLayers?: number;
  bestCombo?: number;
  coin?: number;
  coinToday?: number;
  coinDate?: string;
  role?: string;
  ownedRoles?: string[];
  themeUnlocked?: string[];
  claimed?: string[];
  dailyDate?: string;
  dailyUsed?: number;
  dailyExtra?: number;
  freeUsed?: [string, number][];
}

export class MiniOfflinePlatform implements IPlatform {
  readonly name = 'offline';
  readonly recentEvents: { event: string; params?: Record<string, number | string> }[] = [];

  private bestScore = 0;
  private bestLayers = 0;
  private bestCombo = 0;
  private coin = 0;
  private coinToday = 0;
  private coinDate = '';
  private tickets = 0;
  private role = 'role_01';
  private ownedRoles = ['role_01'];
  private themeUnlocked = ['theme_01'];
  private claimed: string[] = [];
  private runs = 0;
  private dailyDate = dateKeyCN();
  private dailyUsed = 0;
  private dailyExtra = 0;
  private freeUsed = new Map<string, number>();
  private doubled = new Set<string>();
  private revived = new Set<string>();
  private readonly key = 'hop.offline.state.v1';

  constructor(private readonly wx: MiniWx) {}

  async init(): Promise<void> {
    const raw = storageGet(this.wx, this.key);
    if (!raw) return;
    try {
      const s = JSON.parse(raw) as OfflineState;
      this.bestScore = Number(s.bestScore ?? 0);
      this.bestLayers = Number(s.bestLayers ?? 0);
      this.bestCombo = Number(s.bestCombo ?? 0);
      this.coin = Number(s.coin ?? 0);
      this.coinToday = Number(s.coinToday ?? 0);
      this.coinDate = String(s.coinDate ?? '');
      this.role = String(s.role ?? 'role_01');
      this.ownedRoles = Array.isArray(s.ownedRoles) ? s.ownedRoles.map(String) : ['role_01'];
      this.themeUnlocked = Array.isArray(s.themeUnlocked) ? s.themeUnlocked.map(String) : ['theme_01'];
      this.claimed = Array.isArray(s.claimed) ? s.claimed.map(String) : [];
      this.dailyDate = String(s.dailyDate ?? dateKeyCN());
      this.dailyUsed = Number(s.dailyUsed ?? 0);
      this.dailyExtra = Number(s.dailyExtra ?? 0);
      this.freeUsed = new Map(s.freeUsed ?? []);
    } catch {
      /* 脏存档：当作新号 */
    }
  }

  private persist(): void {
    storageSet(
      this.wx,
      this.key,
      JSON.stringify({
        bestScore: this.bestScore,
        bestLayers: this.bestLayers,
        bestCombo: this.bestCombo,
        coin: this.coin,
        coinToday: this.coinToday,
        coinDate: this.coinDate,
        role: this.role,
        ownedRoles: this.ownedRoles,
        themeUnlocked: this.themeUnlocked,
        claimed: this.claimed,
        dailyDate: this.dailyDate,
        dailyUsed: this.dailyUsed,
        dailyExtra: this.dailyExtra,
        freeUsed: Array.from(this.freeUsed.entries()),
      }),
    );
  }

  private daily(): DailyInfo {
    const dateKey = dateKeyCN();
    if (dateKey !== this.dailyDate) {
      this.dailyDate = dateKey;
      this.dailyUsed = 0;
      this.dailyExtra = 0;
      this.freeUsed.clear();
      this.coinToday = 0;
      this.coinDate = dateKey;
      this.persist();
    }
    const limit = DAILY_LIMIT + this.dailyExtra;
    return {
      dateKey,
      algoVer: ALGO_VER,
      seed: deriveSeed(dateKey, ALGO_VER, LOCAL_SALT),
      used: this.dailyUsed,
      limit,
      left: Math.max(0, limit - this.dailyUsed),
      local: true,
    };
  }

  private rollDay(): void {
    const d = this.daily();
    if (this.coinDate !== d.dateKey) {
      this.coinDate = d.dateKey;
      this.coinToday = 0;
      this.persist();
    }
  }

  private credit(amount: number): number {
    this.rollDay();
    const want = Math.max(0, Math.round(amount));
    const grant = Math.min(want, Math.max(0, COIN_DAILY_CAP - this.coinToday));
    this.coin += grant;
    this.coinToday += grant;
    this.persist();
    return grant;
  }

  private freeLeft(scene: string): number {
    const rule = fallbackFor(scene);
    if (!rule) return 0;
    return Math.max(0, rule.freeDaily - (this.freeUsed.get(scene) ?? 0));
  }

  private themesForLayers(layers: number): string[] {
    const out = THEMES.filter(
      (t) => t.unlock_type === 'default' || layers >= Number(t.price_or_condition),
    ).map((t) => t.item_id);
    if (!out.includes('theme_01')) out.unshift('theme_01');
    return Array.from(new Set(out));
  }

  private applyAchievements(): ClaimedAchievement[] {
    const claimed: ClaimedAchievement[] = [];
    for (const id of this.themesForLayers(this.bestLayers)) {
      if (!this.themeUnlocked.includes(id)) this.themeUnlocked.push(id);
    }
    for (const a of ACHIEVEMENTS) {
      if (this.bestLayers < Number(a.threshold)) continue;
      if (this.claimed.includes(a.achievement_id)) continue;
      let coin = 0;
      if (a.reward_type === 'coin') coin = this.credit(Number(a.reward_value));
      else if (a.reward_type === 'theme' && !this.themeUnlocked.includes(String(a.reward_value))) {
        this.themeUnlocked.push(String(a.reward_value));
      }
      this.claimed.push(a.achievement_id);
      claimed.push({
        id: a.achievement_id,
        name: a.name,
        threshold: Number(a.threshold),
        rewardType: a.reward_type,
        rewardValue: a.reward_value,
        coin,
      });
    }
    if (claimed.length > 0) this.persist();
    return claimed;
  }

  private board(): AchievementStatus[] {
    return ACHIEVEMENTS.map((a) => ({
      id: a.achievement_id,
      name: a.name,
      threshold: Number(a.threshold),
      rewardType: a.reward_type,
      rewardValue: a.reward_value,
      desc: a.desc,
      claimed: this.claimed.includes(a.achievement_id),
      reached: this.bestLayers >= Number(a.threshold),
    }));
  }

  private snapshot(): RankSnapshot {
    const d = this.daily();
    const names = ['星野', '毛豆', '拾光', '蓝鲸', '橘子', '纸鸢', '晚风', '松果'];
    const board: RankEntry[] = names.map((n, i) => ({
      uidHash: `offline${i}`,
      nickname: n,
      score: 2480 - i * 260,
      layers: 34 - i * 3,
      perfects: 20 - i * 2,
      rank: i + 1,
    }));
    return {
      ver: `rank_${d.dateKey}_offline`,
      dateKey: d.dateKey,
      hour: new Date().getHours(),
      updatedAt: Date.now() - 15 * 60 * 1000,
      board,
      total: board.length,
    };
  }

  async login(options?: { dailyEnter?: boolean }): Promise<LoginResult> {
    const d = this.daily();
    if (options?.dailyEnter) {
      if (d.used >= d.limit) return { code: 4001, message: '每日挑战次数已用尽', daily: d };
      this.dailyUsed += 1;
      this.persist();
    }
    this.rollDay();
    const pending = this.applyAchievements();
    return {
      code: 0,
      uid: 'offline',
      token: 'offline',
      isNew: false,
      profile: {
        bestScore: this.bestScore,
        bestLayers: this.bestLayers,
        bestCombo: this.bestCombo,
        coin: this.coin,
        coinToday: this.coinToday,
        tickets: this.tickets,
        role: this.role,
        ownedRoles: this.ownedRoles.slice(),
        themeUnlocked: this.themeUnlocked.slice(),
        claimedAchievements: this.claimed.slice(),
        runs: this.runs,
        rev: 0,
      },
      achievements: this.board(),
      pendingAchievements: pending,
      features: FEATURES,
      daily: this.daily(),
    };
  }

  async fetchConfig(rankVer?: string): Promise<ServerConfig> {
    const snap = this.snapshot();
    if (rankVer) snap.ver = rankVer;
    return {
      code: 0,
      configVersion: `offline-${CLIENT_VERSION}`,
      daily: this.daily(),
      tables: {},
      rank: snap,
      rank_daily: snap.board,
      features: FEATURES,
    };
  }

  async save(req: SaveRequest): Promise<SaveResult> {
    this.rollDay();
    if (req.op === 'spend') {
      const amount = Math.max(0, Math.round(Number(req.amount ?? 0)));
      if (this.coin < amount) return { code: 2004, message: '金币不足' };
      this.coin -= amount;
      this.persist();
      return { code: 0, save: this.serverSave(), spent: amount };
    }
    if (req.op === 'buyRole') {
      const item = ROLES.find((r) => r.item_id === req.roleId);
      if (!item) return { code: 1001, message: '角色不存在' };
      if (this.ownedRoles.includes(item.item_id)) {
        return { code: 0, save: this.serverSave(), alreadyOwned: true, spent: 0 };
      }
      const price = Number(item.price_or_condition);
      if (this.coin < price) return { code: 2004, message: '金币不足' };
      this.coin -= price;
      this.ownedRoles.push(item.item_id);
      this.role = item.item_id;
      this.persist();
      return {
        code: 0,
        save: this.serverSave(),
        item: { id: item.item_id, name: item.name, price },
        alreadyOwned: false,
        spent: price,
      };
    }
    if (req.op === 'equipRole') {
      const item = ROLES.find((r) => r.item_id === req.roleId);
      if (!item) return { code: 1001, message: '角色不存在' };
      if (!this.ownedRoles.includes(item.item_id)) return { code: 2004, message: '尚未拥有该角色' };
      this.role = item.item_id;
      this.persist();
      return { code: 0, save: this.serverSave(), role: this.role };
    }

    const patch = req.patch ?? {};
    this.bestScore = Math.max(this.bestScore, Number(patch.bestScore ?? 0));
    this.bestLayers = Math.max(this.bestLayers, Number(patch.bestLayers ?? 0));
    this.bestCombo = Math.max(this.bestCombo, Number(patch.bestCombo ?? 0));
    const claimed = this.applyAchievements();
    this.persist();
    return {
      code: 0,
      deviceRev: 1,
      save: this.serverSave(),
      serverAuthoritative: {
        bestScore: this.bestScore,
        bestLayers: this.bestLayers,
        coin: this.coin,
        coinToday: this.coinToday,
      },
      achievements: this.board(),
      claimed,
      coinGranted: claimed.reduce((s, a) => s + a.coin, 0),
    };
  }

  private serverSave(): NonNullable<SaveResult['save']> {
    return {
      bestScore: this.bestScore,
      bestLayers: this.bestLayers,
      bestCombo: this.bestCombo,
      coin: this.coin,
      coinToday: this.coinToday,
      tickets: this.tickets,
      role: this.role,
      ownedRoles: this.ownedRoles.slice(),
      themeUnlocked: this.themeUnlocked.slice(),
      claimedAchievements: this.claimed.slice(),
      runs: this.runs,
      rev: 1,
    };
  }

  async adVerify(req: AdVerifyRequest): Promise<AdVerifyResult> {
    const rule = fallbackFor(req.scene);
    const freeLeft = this.freeLeft(req.scene);
    const cost = rule ? rule.coinCost : 0;
    const requested = req.channel ?? 'auto';
    let channel: 'free' | 'coin' | 'none' = 'none';
    if (requested === 'free') channel = freeLeft > 0 ? 'free' : 'none';
    else if (requested === 'coin') channel = this.coin >= cost ? 'coin' : 'none';
    else if (requested === 'ad') channel = 'none';
    else if (freeLeft > 0) channel = 'free';
    else if (rule && this.coin >= cost) channel = 'coin';

    if (req.scene === 'revive') {
      const runScore = Number(req.runScore ?? 0);
      if (this.bestScore <= 0 || runScore * 100 < this.bestScore * 80) {
        return { code: 4005, message: '复活门槛未达标' };
      }
      if (req.runId && this.revived.has(req.runId)) return { code: 4003, message: '本局已复活过' };
    }
    if (req.scene === 'double') {
      if (!req.runId || !req.runCoin || req.runCoin <= 0) return { code: 1001, message: 'runId/runCoin 缺失' };
      if (this.doubled.has(req.runId)) return { code: 4003, message: '本局双倍已领取' };
    }
    if (req.scene === 'dailyRetry' && this.dailyExtra >= 2) {
      return { code: 4009, message: '加次数已用尽' };
    }
    if (!rule) {
      return { code: 0, scene: req.scene, channel: 'none', adSkipped: true, coinGranted: 0, freeLeft: 0, coinCost: 0 };
    }
    if (channel === 'none') {
      return { code: 3005, message: '免费次数与金币都不足', channel: 'none', freeLeft, coinCost: cost };
    }

    if (channel === 'free') this.freeUsed.set(req.scene, (this.freeUsed.get(req.scene) ?? 0) + 1);
    if (channel === 'coin') this.coin -= cost;

    if (req.scene === 'revive' && req.runId) this.revived.add(req.runId);
    if (req.scene === 'double' && req.runId) {
      this.doubled.add(req.runId);
      this.credit(Math.min(Number(req.runCoin ?? 0), COIN_PER_GAME_CAP));
    }
    if (req.scene === 'dailyRetry') this.dailyExtra += 1;
    this.persist();

    return {
      code: 0,
      scene: req.scene,
      channel,
      adEnabled: false,
      coinGranted: req.scene === 'double' ? Math.min(Number(req.runCoin ?? 0), COIN_PER_GAME_CAP) : 0,
      coinCost: channel === 'coin' ? cost : 0,
      freeLeft: this.freeLeft(req.scene),
      usage: { count: 0, cap: 99, minIntervalSec: 0 },
      save: { coin: this.coin, coinToday: this.coinToday },
      daily: (() => {
        const d = this.daily();
        return { used: d.used, limit: d.limit, left: d.left };
      })(),
    };
  }

  async submitScore(payload: ScoreSubmitPayload): Promise<ScoreSubmitResult> {
    this.rollDay();
    const isNewBest = payload.score > this.bestScore;
    this.bestScore = Math.max(this.bestScore, payload.score);
    this.bestLayers = Math.max(this.bestLayers, payload.layers);
    this.bestCombo = Math.max(this.bestCombo, payload.maxCombo);
    this.runs += 1;
    const coinEarned = this.credit(Math.min(payload.coin, COIN_PER_GAME_CAP));
    const claimed = this.applyAchievements();
    this.persist();
    return {
      code: 0,
      accepted: true,
      coinEarned,
      best: this.bestScore,
      isNewBest,
      bestLayers: this.bestLayers,
      dailyRank: 0,
      daily: (() => {
        const d = this.daily();
        return { used: d.used, limit: d.limit, left: d.left };
      })(),
      replayOk: false,
      replayReason: 'offline',
      coinBalance: this.coin,
      coinToday: this.coinToday,
      achievementCoin: claimed.reduce((s, a) => s + a.coin, 0),
      achievements: claimed,
      achievementBoard: this.board(),
      themeUnlocked: this.themeUnlocked.slice(),
    };
  }

  async enterDaily(): Promise<{ code: number; daily?: DailyInfo; message?: string }> {
    const res = await this.login({ dailyEnter: true });
    return { code: res.code, daily: res.daily, message: res.message };
  }

  getStorage(key: string): string | null {
    return storageGet(this.wx, key);
  }

  setStorage(key: string, value: string): void {
    storageSet(this.wx, key, value);
  }

  vibrate(level: number): void {
    if (level <= 0) return;
    this.wx.vibrateShort?.({ type: level >= 3 ? 'heavy' : level === 2 ? 'medium' : 'light' });
  }

  async share(text: string): Promise<void> {
    this.wx.shareAppMessage?.({ title: text });
  }

  track(event: string, params?: Record<string, number | string>): void {
    this.recentEvents.push({ event, params });
    if (this.recentEvents.length > 50) this.recentEvents.shift();
  }
}

/** 运行时选择（优先级见文件头） */
export async function createMiniPlatform(wx: MiniWx): Promise<IPlatform> {
  // 1) 云开发：入口按 cloud.config.json / 本地存储决定是否 init，再显式开关
  const cloud = initMiniCloud(wx);
  if (cloud.enabled && wx.cloud) {
    const platform = new WxAdapter(wx as never, { skipCloudInit: true });
    await platform.init();
    console.info(`[minigame] 云开发已启用 env=${cloud.env || '(默认环境)'}`);
    return platform;
  }

  // 2) HTTP：先健康检查，通了才用
  if (typeof wx.request === 'function') {
    const base = storageGet(wx, API_BASE_KEY) ?? DEFAULT_API_BASE;
    const http = new MiniHttpPlatform(wx, base);
    await http.init();
    if (await http.health()) return http;
    console.warn('[minigame] HTTP 服务端不可达，退回离线（成绩不上传）');
  }

  // 3) 离线兜底
  const offline = new MiniOfflinePlatform(wx);
  await offline.init();
  return offline;
}
