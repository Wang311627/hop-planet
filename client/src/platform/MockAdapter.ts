/**
 * 离线兜底适配器（仅在服务端不可达 / ?offline=1 时启用）
 *
 * 明确标注四处临时实现，避免被误认为正式逻辑：
 *   1) seed 本地派生（正式由服务端下发，盐只在服务端）；
 *   2) 存档只存在本地内存 / localStorage；
 *   3) 成绩不重放（但成就金币、商店、免费/金币兜底按服务端同一套规则在本地跑一遍，
 *      保证离线也能验收 UI 与数值口径）；
 *   4) 榜单是本地假数据（真实榜单来自服务端每小时快照 + 开放数据域好友榜）。
 *
 * 正式联调请用 HttpAdapter（浏览器）或 WxAdapter（小游戏）。
 */

import { dateKeyCN, deriveSeed } from '../core/rng';
import { AD_FALLBACK, fallbackFor } from '../../../shared/adPolicy.js';
import tbAchievement from '../assets/configs/tb_achievement.json';
import tbShop from '../assets/configs/tb_shop.json';
import {
  CLIENT_VERSION,
  type AchievementStatus,
  type AdVerifyRequest,
  type AdVerifyResult,
  type ClaimedAchievement,
  type DailyInfo,
  type Features,
  type IPlatform,
  type LoginResult,
  type RankEntry,
  type RankSnapshot,
  type SaveRequest,
  type SaveResult,
  type ScoreSubmitPayload,
  type ScoreSubmitResult,
  type ServerConfig,
} from './IPlatform';

const LOCAL_SALT = 'HOP_PLANET_W4_OFFLINE_SALT';
const ALGO_VER = 1;
const DAILY_LIMIT = 3;
const COIN_DAILY_CAP = 1200;
const COIN_PER_GAME_CAP = 400;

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

export interface MockStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export class MockAdapter implements IPlatform {
  readonly name = 'mock';
  readonly recentEvents: { event: string; params?: Record<string, number | string> }[] = [];

  private memory = new Map<string, string>();
  private storageOk = true;
  /** 小游戏注入 wx.getStorageSync / setStorageSync；浏览器默认 localStorage */
  private readonly store: MockStorage | null;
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
  private perfectsTotal = 0;
  private dailyDate = dateKeyCN();
  private dailyUsed = 0;
  private dailyExtra = 0;
  private freeUsed = new Map<string, number>();
  private doubled = new Set<string>();
  private revived = new Set<string>();

  constructor(store?: MockStorage) {
    this.store = store ?? null;
    if (this.store) this.storageOk = true;
  }

  async init(): Promise<void> {
    if (this.store) return;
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
      this.dailyExtra = 0;
      this.freeUsed.clear();
      this.coinToday = 0;
      this.coinDate = dateKey;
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
    const dateKey = this.daily();
    if (this.coinDate !== dateKey.dateKey) {
      this.coinDate = dateKey.dateKey;
      this.coinToday = 0;
    }
  }

  private credit(amount: number): number {
    this.rollDay();
    const want = Math.max(0, Math.round(amount));
    const grant = Math.min(want, Math.max(0, COIN_DAILY_CAP - this.coinToday));
    this.coin += grant;
    this.coinToday += grant;
    return grant;
  }

  private freeLeft(scene: string): number {
    const rule = fallbackFor(scene);
    if (!rule) return 0;
    const used = this.freeUsed.get(scene) ?? 0;
    return Math.max(0, rule.freeDaily - used);
  }

  private themesForLayers(layers: number): string[] {
    const out = THEMES.filter((t) => t.unlock_type === 'default' || layers >= Number(t.price_or_condition)).map(
      (t) => t.item_id,
    );
    if (!out.includes('theme_01')) out.unshift('theme_01');
    return Array.from(new Set(out));
  }

  /** 与服务端 applyAchievements 同口径（幂等） */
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
    const board = this.mockRankBoard();
    return {
      ver: `rank_${d.dateKey}_offline`,
      dateKey: d.dateKey,
      hour: new Date().getHours(),
      updatedAt: Date.now() - 15 * 60 * 1000,
      board,
      total: board.length,
    };
  }

  /** 离线榜单假数据：8 个固定账号，分数递减（真实数据来自服务端快照） */
  private mockRankBoard(): RankEntry[] {
    const names = ['星野', '毛豆', '拾光', '蓝鲸', '橘子', '纸鸢', '晚风', '松果'];
    return names.map((n, i) => ({
      uidHash: `offline${i}`,
      nickname: n,
      score: 2480 - i * 260,
      layers: 34 - i * 3,
      perfects: 20 - i * 2,
      rank: i + 1,
    }));
  }

  async login(options?: { dailyEnter?: boolean }): Promise<LoginResult> {
    const d = this.daily();
    if (options?.dailyEnter) {
      if (d.used >= d.limit) return { code: 4001, message: '每日挑战次数已用尽', daily: d };
      this.dailyUsed += 1;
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
      return { code: 0, save: this.serverSave(), role: this.role };
    }

    const patch = req.patch ?? {};
    this.bestScore = Math.max(this.bestScore, Number(patch.bestScore ?? 0));
    this.bestLayers = Math.max(this.bestLayers, Number(patch.bestLayers ?? 0));
    this.bestCombo = Math.max(this.bestCombo, Number(patch.bestCombo ?? 0));
    const claimed = this.applyAchievements();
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

  /** 离线也跑同一套广告兜底：免费次数 → 金币（广告开关默认关） */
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
    if (!rule) return { code: 0, scene: req.scene, channel: 'none', adSkipped: true, coinGranted: 0, freeLeft: 0, coinCost: 0 };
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
    this.track('score_submit_offline', { score: payload.score, layers: payload.layers });
    this.rollDay();
    const isNewBest = payload.score > this.bestScore;
    this.bestScore = Math.max(this.bestScore, payload.score);
    this.bestLayers = Math.max(this.bestLayers, payload.layers);
    this.bestCombo = Math.max(this.bestCombo, payload.maxCombo);
    this.runs += 1;
    this.perfectsTotal += payload.perfects;
    const coinEarned = this.credit(Math.min(payload.coin, COIN_PER_GAME_CAP));
    const claimed = this.applyAchievements();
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
    if (this.store) return this.store.get(key);
    if (!this.storageOk) return this.memory.get(key) ?? null;
    try {
      return localStorage.getItem(key);
    } catch {
      return this.memory.get(key) ?? null;
    }
  }

  setStorage(key: string, value: string): void {
    this.memory.set(key, value);
    if (this.store) {
      this.store.set(key, value);
      return;
    }
    if (!this.storageOk) return;
    try {
      localStorage.setItem(key, value);
    } catch {
      this.storageOk = false;
    }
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
