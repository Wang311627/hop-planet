/**
 * 内存数据库（W4 本地实现）
 *
 * 集合与线上保持一致：users / saves / devices / daily / runs / ads / nonces / seeds。
 * 正式环境替换为微信云开发数据库时，只需保持方法签名（见 README 的集合与索引清单）。
 */

import { tables } from './config.js';
import { currentDateKey, makeDailySeed } from './seed.js';
import { fallbackFor } from '../../shared/adPolicy.js';

export function emptySave() {
  return {
    bestScore: 0,
    bestLayers: 0,
    bestCombo: 0,
    coin: 0,
    coinToday: 0,
    coinDate: '',
    tickets: 0,
    role: 'role_01',
    ownedRoles: ['role_01'],
    themeUnlocked: ['theme_01'],
    claimedAchievements: [],
    runs: 0,
    perfectsTotal: 0,
    rev: 0,
    updatedAt: 0,
  };
}

const DAILY_FREE = () => tables.num('DAILY_ATTEMPTS_FREE');
const RETRY_MAX = () => 2;
const DAILY_COIN_CAP = () => tables.rule('COIN_DAILY_CAP');

export class MemoryStore {
  constructor({ now = () => Date.now() } = {}) {
    this.now = now;
    /** @type {Map<string, object>} */
    this.users = new Map();
    /** @type {Map<string, object>} */
    this.saves = new Map();
    /** @type {Map<string, object>} 设备级版本号（双设备冲突检测） */
    this.devices = new Map();
    /** @type {Map<string, object>} uid|dateKey → { used, extra } */
    this.daily = new Map();
    /** @type {Map<string, object>} runId → run */
    this.runs = new Map();
    /** @type {object[]} */
    this.runList = [];
    /** @type {Map<string, object>} uid|scene|dateKey → { count, lastAt } */
    this.ads = new Map();
    /** @type {Map<string, number>} uid|free|scene|dateKey → 已用免费兜底次数 */
    this.free = new Map();
    /** @type {Map<string, number>} uid|nonce → ts */
    this.nonces = new Map();
    /** @type {Map<string, object>} dateKey → { seed, algoVer } */
    this.seeds = new Map();
    /** @type {Map<string, number>} uid|runId → ts（双倍金币每局只发一次） */
    this.doubled = new Map();
    /** @type {Map<string, number>} uid|runId → ts（每局复活最多 1 次） */
    this.revived = new Map();
    /** @type {Map<string, object>} rank_{dateKey}_{hour} → 每小时快照 */
    this.rankSnapshots = new Map();
    /** @type {Map<string, number[]>} 简易频控 */
    this.requests = new Map();
  }

  dateKey() {
    return currentDateKey(this.now());
  }

  dailySeed(dateKey = this.dateKey()) {
    if (!this.seeds.has(dateKey)) this.seeds.set(dateKey, makeDailySeed(dateKey));
    return this.seeds.get(dateKey);
  }

  user(uid) {
    return this.users.get(uid);
  }

  createUser(uid, nickname = '') {
    const user = { uid, nickname, createdAt: this.now(), banned: false };
    this.users.set(uid, user);
    this.saves.set(uid, emptySave());
    return user;
  }

  getSave(uid) {
    let save = this.saves.get(uid);
    if (!save) {
      save = emptySave();
      this.saves.set(uid, save);
    }
    // 跨日重置今日金币
    const today = this.dateKey();
    if (save.coinDate !== today) {
      save.coinDate = today;
      save.coinToday = 0;
    }
    return save;
  }

  dailyState(uid, dateKey = this.dateKey()) {
    const key = `${uid}|${dateKey}`;
    let st = this.daily.get(key);
    if (!st) {
      st = { used: 0, extra: 0 };
      this.daily.set(key, st);
    }
    return { used: st.used, extra: st.extra, limit: DAILY_FREE() + st.extra };
  }

  /** @returns {{ok:boolean, used:number, limit:number}} */
  enterDaily(uid) {
    const dateKey = this.dateKey();
    const key = `${uid}|${dateKey}`;
    const st = this.daily.get(key) ?? { used: 0, extra: 0 };
    const limit = DAILY_FREE() + st.extra;
    if (st.used >= limit) {
      this.daily.set(key, st);
      return { ok: false, used: st.used, limit };
    }
    st.used += 1;
    this.daily.set(key, st);
    return { ok: true, used: st.used, limit };
  }

  /** 广告加次数（ad_daily_retry） */
  addDailyRetry(uid) {
    const dateKey = this.dateKey();
    const key = `${uid}|${dateKey}`;
    const st = this.daily.get(key) ?? { used: 0, extra: 0 };
    if (st.extra >= RETRY_MAX()) return { ok: false, used: st.used, limit: DAILY_FREE() + st.extra };
    st.extra += 1;
    this.daily.set(key, st);
    return { ok: true, used: st.used, limit: DAILY_FREE() + st.extra };
  }

  device(uid, deviceId) {
    const key = `${uid}|${deviceId}`;
    let dev = this.devices.get(key);
    if (!dev) {
      dev = { rev: 0, lastSeen: 0 };
      this.devices.set(key, dev);
    }
    return dev;
  }

  /**
   * 存档合并（§7.1）：bestScore / bestLayers / bestCombo 取最大，集合取并集，
   * 金币与 coinToday 由服务端权威，客户端上报值一律忽略。
   */
  mergeSave(uid, patch = {}, deviceId = 'web', baseRev) {
    const save = this.getSave(uid);
    const dev = this.device(uid, deviceId);
    if (Number.isFinite(baseRev) && baseRev !== dev.rev) {
      return { conflict: true, deviceRev: dev.rev, save };
    }

    const num = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0);
    save.bestScore = Math.max(save.bestScore, num(patch.bestScore));
    save.bestLayers = Math.max(save.bestLayers, num(patch.bestLayers));
    save.bestCombo = Math.max(save.bestCombo, num(patch.bestCombo));
    if (Number.isFinite(Number(patch.tickets))) {
      save.tickets = Math.max(save.tickets, num(patch.tickets));
    }

    const uniq = (arr) => Array.from(new Set((Array.isArray(arr) ? arr : []).map(String)));
    save.ownedRoles = uniq([...save.ownedRoles, ...uniq(patch.ownedRoles)]);
    save.themeUnlocked = uniq([...save.themeUnlocked, ...uniq(patch.themeUnlocked)]);
    save.claimedAchievements = uniq([...save.claimedAchievements, ...uniq(patch.claimedAchievements)]);

    dev.rev += 1;
    dev.lastSeen = this.now();
    save.rev += 1;
    save.updatedAt = this.now();
    return { conflict: false, deviceRev: dev.rev, save };
  }

  /** 扣金币（返回 false = 不足） */
  spend(uid, amount) {
    const save = this.getSave(uid);
    const cost = Math.max(0, Math.round(Number(amount) || 0));
    if (save.coin < cost) return false;
    save.coin -= cost;
    save.rev += 1;
    save.updatedAt = this.now();
    return true;
  }

  /** 发金币（含每日 1200 上限；返回实际到账，可能被截断） */
  creditCoin(uid, amount) {
    const save = this.getSave(uid);
    const want = Math.max(0, Math.round(Number(amount) || 0));
    const left = Math.max(0, DAILY_COIN_CAP() - save.coinToday);
    const grant = Math.min(want, left);
    save.coin += grant;
    save.coinToday += grant;
    save.rev += 1;
    save.updatedAt = this.now();
    return grant;
  }

  hasRun(runId) {
    return this.runs.has(runId);
  }

  addRun(run) {
    this.runs.set(run.runId, run);
    this.runList.push(run);
  }

  /** 当日排行榜（每个 uid 取最高分，倒序） */
  dailyBoard(dateKey = this.dateKey(), untilTs = Infinity) {
    const best = new Map();
    for (const r of this.runList) {
      if (r.mode !== 'daily' || r.dateKey !== dateKey || !r.accepted) continue;
      if (r.ts > untilTs) continue;
      const prev = best.get(r.uid);
      if (!prev || r.score > prev.score) best.set(r.uid, r);
    }
    return Array.from(best.values()).sort((a, b) => b.score - a.score || a.ts - b.ts);
  }

  dailyRank(uid, dateKey = this.dateKey()) {
    const board = this.dailyBoard(dateKey);
    const idx = board.findIndex((r) => r.uid === uid);
    return idx >= 0 && idx < 100 ? idx + 1 : 0;
  }

  /**
   * 每日挑战 Top100 每小时快照（技术方案 §4.7 / §9.4）
   *
   * 正式环境由云开发定时器每小时 05 分写入 configs；本地用"首次请求即生成"模拟，
   * 同一 hourKey 生成后冻结（后续成绩不改变历史快照，最多滞后 1 小时）。
   * @param {string} dateKey
   * @param {number} hour 0–23
   */
  ensureRankSnapshot(dateKey = this.dateKey(), hour = this.currentHour()) {
    const ver = rankVer(dateKey, hour);
    const hit = this.rankSnapshots.get(ver);
    if (hit) return hit;
    const startOfHour = hourStartTs(dateKey, hour);
    const board = this.dailyBoard(dateKey, startOfHour + 3599999)
      .slice(0, 100)
      .map((r, i) => ({
        uidHash: r.uid.slice(0, 8),
        nickname: maskNickname(this.user(r.uid)?.nickname),
        score: r.score,
        layers: r.layers,
        perfects: r.perfects,
        rank: i + 1,
      }));
    const snap = {
      ver,
      dateKey,
      hour,
      updatedAt: Math.min(this.now(), startOfHour + 3599999),
      board,
      total: board.length,
    };
    this.rankSnapshots.set(ver, snap);
    return snap;
  }

  currentHour() {
    const d = new Date(this.now() + 8 * 3600 * 1000); // Asia/Shanghai
    return d.getUTCHours();
  }

  /** 双倍金币每局一次：返回 false = 本局已领过（重放被拒） */
  markDoubled(uid, runId) {
    const key = `${uid}|${runId}`;
    if (this.doubled.has(key)) return false;
    this.doubled.set(key, this.now());
    return true;
  }

  /** 每局复活一次：返回 false = 本局已复活过 */
  markRevived(uid, runId) {
    const key = `${uid}|${runId}`;
    if (this.revived.has(key)) return false;
    this.revived.set(key, this.now());
    return true;
  }

  adUsage(uid, scene) {
    const key = `${uid}|${scene}|${this.dateKey()}`;
    let usage = this.ads.get(key);
    if (!usage) {
      usage = { count: 0, lastAt: 0 };
      this.ads.set(key, usage);
    }
    return usage;
  }

  /** 免费兜底剩余次数（adEnabled=false 时的主链路） */
  freeLeft(uid, scene) {
    const rule = fallbackFor(scene);
    if (!rule) return 0;
    const used = this.free.get(`${uid}|free|${scene}|${this.dateKey()}`) ?? 0;
    return Math.max(0, rule.freeDaily - used);
  }

  /** 消耗 1 次免费兜底；返回 false = 今日额度已用尽 */
  consumeFree(uid, scene) {
    if (this.freeLeft(uid, scene) <= 0) return false;
    const key = `${uid}|free|${scene}|${this.dateKey()}`;
    this.free.set(key, (this.free.get(key) ?? 0) + 1);
    return true;
  }

  /** nonce 去重：返回 false = 已用过 */
  useNonce(uid, nonce) {
    if (typeof nonce !== 'string' || nonce.length < 8 || nonce.length > 64) return false;
    const key = `${uid}|${nonce}`;
    if (this.nonces.has(key)) return false;
    this.nonces.set(key, this.now());
    return true;
  }

  /** 简易频控：返回 false = 超限 */
  rateOk(uid, limit = 60, windowMs = 1000) {
    const now = this.now();
    const list = (this.requests.get(uid) ?? []).filter((t) => now - t < windowMs);
    list.push(now);
    this.requests.set(uid, list);
    return list.length <= limit;
  }

  resetForTest() {
    this.users.clear();
    this.saves.clear();
    this.devices.clear();
    this.daily.clear();
    this.runs.clear();
    this.runList.length = 0;
    this.ads.clear();
    this.free.clear();
    this.doubled.clear();
    this.revived.clear();
    this.rankSnapshots.clear();
    this.nonces.clear();
    this.seeds.clear();
    this.requests.clear();
  }
}

/** 榜单快照版本号：rank_YYYYMMDD_HH（§4.7 的缓存键） */
export function rankVer(dateKey, hour) {
  return `rank_${dateKey}_${String(Math.max(0, Math.min(23, hour))).padStart(2, '0')}`;
}

/** dateKey + 小时 → 该小时起点时间戳（Asia/Shanghai，无夏令时） */
export function hourStartTs(dateKey, hour) {
  const y = Number(dateKey.slice(0, 4));
  const m = Number(dateKey.slice(4, 6));
  const d = Number(dateKey.slice(6, 8));
  return Date.UTC(y, m - 1, d, Math.max(0, Math.min(23, hour)) - 8, 0, 0, 0);
}

/** 昵称脱敏（榜单只展示首字 + *） */
export function maskNickname(name) {
  const s = String(name ?? '');
  if (!s) return '玩家';
  if (s.length <= 1) return s;
  return s[0] + '*'.repeat(Math.min(2, s.length - 1));
}
