/**
 * 本地存档（原型用 localStorage 代替服务端存档，规划文档 §3.2 / §4.4）
 *
 * 只存"看得见的成长"，不参与判定与计分：
 *   - 最高分 / 历史最高层数（用于 6 星球点亮）/ 最高连击
 *   - 今日挑战剩余次数（免费 3 次，与 00_global_params.DAILY_ATTEMPTS_FREE 一致）
 *   - 新手引导标记、音效/震动开关
 *
 * 正式版这些字段必须由服务端判发（tech v2.5 §5.3 / §7.2），这里只做表现层验证。
 * 通过 StorageLike 注入，便于单测（Node 环境没有 localStorage）。
 */

export interface StorageLike {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export const PROFILE_KEY = 'hopW3.profile.v1';
/** W2/W3 早期版本只存了最高分，迁移时读一次 */
export const LEGACY_BEST_KEY = 'hop_planet_best_score';
export const DAILY_FREE_ATTEMPTS = 3;

export interface ProfileData {
  best: number;
  bestLayers: number;
  bestCombo: number;
  runs: number;
  perfectsTotal: number;
  dailyDate: string;
  dailyUsed: number;
  dailyLimit: number;
  guideDone: boolean;
  firstPerfect: boolean;
  sfx: boolean;
  haptic: boolean;
  /** —— W5：金币经济（数值以服务端为准，这里只做展示缓存） —— */
  coin: number;
  coinToday: number;
  role: string;
  ownedRoles: string[];
  themeUnlocked: string[];
  claimedAchievements: string[];
  /** 当前使用的主题（本地偏好，主题本身由服务端解锁） */
  theme: string;
}

const EMPTY: ProfileData = {
  best: 0,
  bestLayers: 0,
  bestCombo: 0,
  runs: 0,
  perfectsTotal: 0,
  dailyDate: '',
  dailyUsed: 0,
  dailyLimit: DAILY_FREE_ATTEMPTS,
  guideDone: false,
  firstPerfect: false,
  sfx: true,
  haptic: true,
  coin: 0,
  coinToday: 0,
  role: 'role_01',
  ownedRoles: ['role_01'],
  themeUnlocked: ['theme_01'],
  claimedAchievements: [],
  theme: 'theme_01',
};

/** 服务端档案（字段可能随版本增减，按可选处理） */
export interface ServerProfileLike {
  bestScore: number;
  bestLayers: number;
  bestCombo?: number;
  coin?: number;
  coinToday?: number;
  role?: string;
  ownedRoles?: string[];
  themeUnlocked?: string[];
  claimedAchievements?: string[];
}

export interface RunRecordInput {
  score: number;
  layers: number;
  perfects: number;
  combo: number;
}

export class Profile {
  readonly dateKey: string;
  data: ProfileData;

  constructor(
    private readonly storage: StorageLike,
    dateKey: string,
  ) {
    this.dateKey = dateKey;
    this.data = { ...EMPTY };
    const raw = storage.get(PROFILE_KEY);
    if (raw) {
      try {
        this.data = { ...EMPTY, ...(JSON.parse(raw) as Partial<ProfileData>) };
      } catch {
        this.data = { ...EMPTY };
      }
    } else {
      const legacy = Number(storage.get(LEGACY_BEST_KEY) ?? '0') || 0;
      this.data.best = legacy;
    }
    // 跨日重置今日挑战次数
    if (this.data.dailyDate !== dateKey) {
      this.data.dailyDate = dateKey;
      this.data.dailyUsed = 0;
      this.save();
    }
    // 老存档迁移：默认角色/主题必须存在
    if (!this.data.ownedRoles.includes('role_01')) this.data.ownedRoles.unshift('role_01');
    if (!this.data.themeUnlocked.includes('theme_01')) this.data.themeUnlocked.unshift('theme_01');
    if (!this.data.role) this.data.role = 'role_01';
    if (!this.data.theme) this.data.theme = 'theme_01';
  }

  save(): void {
    try {
      this.storage.set(PROFILE_KEY, JSON.stringify(this.data));
      this.storage.set(LEGACY_BEST_KEY, String(this.data.best));
    } catch {
      /* 隐私模式：忽略 */
    }
  }

  get best(): number {
    return this.data.best;
  }

  get bestLayers(): number {
    return this.data.bestLayers;
  }

  get bestCombo(): number {
    return this.data.bestCombo;
  }

  get sfx(): boolean {
    return this.data.sfx;
  }

  set sfx(v: boolean) {
    this.data.sfx = !!v;
    this.save();
  }

  get haptic(): boolean {
    return this.data.haptic;
  }

  set haptic(v: boolean) {
    this.data.haptic = !!v;
    this.save();
  }

  dailyLeft(): number {
    return Math.max(0, this.data.dailyLimit - this.data.dailyUsed);
  }

  /** 服务端权威的今日次数（W4：不再由客户端自增决定能否开局） */
  syncDaily(dateKey: string, used: number, limit: number): void {
    this.data.dailyDate = dateKey;
    this.data.dailyUsed = Math.max(0, Math.round(used));
    this.data.dailyLimit = Math.max(0, Math.round(limit));
    this.save();
  }

  // —— W5：金币 / 角色 / 主题 ——

  get coin(): number {
    return this.data.coin;
  }

  get coinToday(): number {
    return this.data.coinToday;
  }

  get role(): string {
    return this.data.role;
  }

  get theme(): string {
    return this.data.theme;
  }

  get ownedRoles(): string[] {
    return this.data.ownedRoles.slice();
  }

  get themeUnlocked(): string[] {
    return this.data.themeUnlocked.slice();
  }

  get claimedAchievements(): string[] {
    return this.data.claimedAchievements.slice();
  }

  hasRole(roleId: string): boolean {
    return this.data.ownedRoles.includes(roleId);
  }

  hasTheme(themeId: string): boolean {
    return this.data.themeUnlocked.includes(themeId);
  }

  setRole(roleId: string): void {
    this.data.role = roleId;
    this.save();
  }

  setTheme(themeId: string): void {
    if (!this.hasTheme(themeId)) return;
    this.data.theme = themeId;
    this.save();
  }

  /** 服务端发放的金币（成就 / 双倍 / 榜奖）；入账前由服务端封顶，这里只同步 */
  applyCoin(coin: number, coinToday = this.data.coinToday): void {
    this.data.coin = Math.max(0, Math.round(coin));
    this.data.coinToday = Math.max(0, Math.round(coinToday));
    this.save();
  }

  /** 登录时合并本地旧存档：只升不降，随后立即 save 推给服务端 */
  hydrateFromServer(save: ServerProfileLike): void {
    this.data.best = Math.max(this.data.best, Math.round(save.bestScore));
    this.data.bestLayers = Math.max(this.data.bestLayers, Math.round(save.bestLayers));
    if (Number.isFinite(save.bestCombo)) {
      this.data.bestCombo = Math.max(this.data.bestCombo, Math.round(save.bestCombo as number));
    }
    this.applyCollections(save);
    this.save();
  }

  /** 服务端权威存档（bestLayers 以服务端为准） */
  applyServerSave(save: ServerProfileLike): void {
    this.data.best = Math.max(0, Math.round(save.bestScore));
    this.data.bestLayers = Math.max(0, Math.round(save.bestLayers));
    if (Number.isFinite(save.bestCombo)) {
      this.data.bestCombo = Math.max(0, Math.round(save.bestCombo as number));
    }
    this.applyCollections(save);
    this.save();
  }

  /** 金币 / 角色 / 主题 / 成就位图的并集同步（服务端为准，缺失字段不动） */
  private applyCollections(save: ServerProfileLike): void {
    if (Number.isFinite(save.coin)) this.data.coin = Math.max(0, Math.round(save.coin as number));
    if (Number.isFinite(save.coinToday)) {
      this.data.coinToday = Math.max(0, Math.round(save.coinToday as number));
    }
    if (save.role) this.data.role = String(save.role);
    if (Array.isArray(save.ownedRoles)) {
      this.data.ownedRoles = Array.from(new Set(['role_01', ...save.ownedRoles.map(String)]));
    }
    if (Array.isArray(save.themeUnlocked)) {
      this.data.themeUnlocked = Array.from(new Set(['theme_01', ...save.themeUnlocked.map(String)]));
    }
    if (Array.isArray(save.claimedAchievements)) {
      this.data.claimedAchievements = Array.from(new Set(save.claimedAchievements.map(String)));
    }
    if (!this.data.themeUnlocked.includes(this.data.theme)) this.data.theme = 'theme_01';
  }

  /** 开局计入一次今日挑战（与 W1 一致：原型不强制拦截，只展示剩余次数） */
  consumeDaily(): number {
    this.data.dailyUsed += 1;
    this.save();
    return this.dailyLeft();
  }

  /** 结算写入；返回是否刷新个人最高分 */
  record(r: RunRecordInput): boolean {
    const d = this.data;
    d.runs += 1;
    d.perfectsTotal += r.perfects;
    d.bestLayers = Math.max(d.bestLayers, r.layers);
    d.bestCombo = Math.max(d.bestCombo, r.combo);
    const isBest = r.score > d.best;
    if (isBest) d.best = r.score;
    this.save();
    return isBest;
  }

  markGuideDone(): void {
    if (this.data.guideDone) return;
    this.data.guideDone = true;
    this.save();
  }

  /** 首次 Perfect：只触发一次强反馈 */
  takeFirstPerfect(): boolean {
    if (this.data.firstPerfect) return false;
    this.data.firstPerfect = true;
    this.save();
    return true;
  }

  /** 6 星球点亮：到达过该星球首层即点亮 */
  planets(list: { id: string; name: string; from: number; themeColor: string }[]) {
    return list.map((p) => ({
      id: p.id,
      name: p.name,
      from: p.from,
      color: p.themeColor,
      lit: this.data.bestLayers >= p.from,
    }));
  }

  /** 明日种子倒计时（Asia/Shanghai 00:00 切换） */
  static countdownToNextDay(now = new Date()): string {
    const ms = 24 * 3600 * 1000;
    const offset = 8 * 3600 * 1000; // Asia/Shanghai 无夏令时
    const sh = now.getTime() + offset;
    const left = ms - (sh % ms);
    const s = Math.floor(left / 1000);
    const pad = (v: number): string => String(v).padStart(2, '0');
    return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  }
}
