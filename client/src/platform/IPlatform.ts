/**
 * 平台适配层（技术方案 v2.5 §2 / §7）
 *
 * 业务层只依赖这个接口；W4 起默认走真实服务端（HttpAdapter / WxAdapter），
 * 浏览器离线时才退回 MockAdapter（本地派生 seed + 本地接受成绩）。
 *
 * 5 个服务端接口与云函数同名：login / config / save / adVerify / scoreSubmit。
 */

export const CLIENT_VERSION = '0.4.0';

export interface DailyInfo {
  dateKey: string;
  algoVer: number;
  seed: number;
  used: number;
  limit: number;
  left: number;
  /** true = 离线兜底（本地派生），仅本地可玩，不参与线上榜 */
  local?: boolean;
}

export interface ServerProfile {
  bestScore: number;
  bestLayers: number;
  bestCombo: number;
  coin: number;
  coinToday: number;
  tickets: number;
  ownedRoles: string[];
  themeUnlocked: string[];
  claimedAchievements: string[];
  runs: number;
  rev: number;
}

export interface LoginResult {
  code: number;
  message?: string;
  uid?: string;
  token?: string;
  isNew?: boolean;
  profile?: ServerProfile;
  daily?: DailyInfo;
}

export interface ServerConfig {
  code: number;
  message?: string;
  configVersion?: string;
  daily?: DailyInfo;
  tables?: Record<string, unknown>;
  rank_daily?: {
    uidHash: string;
    nickname: string;
    score: number;
    layers: number;
    perfects: number;
    rank: number;
  }[];
}

export interface SavePatch {
  bestScore?: number;
  bestLayers?: number;
  bestCombo?: number;
  tickets?: number;
  ownedRoles?: string[];
  themeUnlocked?: string[];
  claimedAchievements?: string[];
}

export interface ServerSave {
  bestScore: number;
  bestLayers: number;
  bestCombo: number;
  coin: number;
  coinToday: number;
  tickets: number;
  ownedRoles: string[];
  themeUnlocked: string[];
  claimedAchievements: string[];
  runs: number;
  rev: number;
}

export interface SaveRequest {
  op?: 'merge' | 'fetch' | 'deviceFetch' | 'spend';
  deviceId?: string;
  patch?: SavePatch;
  baseRev?: number;
  amount?: number;
}

export interface SaveResult {
  code: number;
  message?: string;
  save?: ServerSave;
  deviceRev?: number;
  serverAuthoritative?: {
    bestScore: number;
    bestLayers: number;
    coin: number;
    coinToday: number;
  };
}

export type AdScene =
  | 'revive'
  | 'double'
  | 'dailyRetry'
  | 'coinChest'
  | 'questBonus'
  | 'skinTrial'
  | 'interstitial';

export interface AdVerifyRequest {
  scene: AdScene;
  /** 复活场景必填：本局分数（服务端按 best × 0.8 判门槛） */
  runScore?: number;
  nonce: string;
}

export interface AdVerifyResult {
  code: number;
  message?: string;
  scene?: AdScene;
  coinGranted?: number;
  usage?: { count: number; cap: number; minIntervalSec: number };
  daily?: { used: number; limit: number; left: number };
}

export interface ReviveRecord {
  layer: number;
  type: 'ad' | 'ticket';
  /** 复活发生在第几跳之前（trace 长度，回放据此定位） */
  traceIndex?: number;
}

export interface ScoreSubmitPayload {
  mode: 'endless' | 'daily';
  runId: string;
  seed: number;
  score: number;
  layers: number;
  perfects: number;
  maxCombo: number;
  /** 客户端算出的金币（单局 400 封顶）；服务端回放复核 */
  coin: number;
  durationMs: number;
  revives: ReviveRecord[];
  /** varint + zigzag 差分后的 base64 */
  trace: string;
  truncated: boolean;
}

export interface ScoreSubmitResult {
  code: number;
  message?: string;
  accepted: boolean;
  coinEarned: number;
  best?: number;
  isNewBest?: boolean;
  bestLayers?: number;
  dailyRank?: number;
  daily?: { used: number; limit: number; left: number };
  sign?: string;
  replayOk?: boolean;
  replayReason?: string;
}

export interface IPlatform {
  readonly name: string;
  init(): Promise<void>;

  /** login（dailyEnter=true 时同时消耗一次每日挑战次数） */
  login(options?: { dailyEnter?: boolean }): Promise<LoginResult>;
  /** 拉取 14 张表 + 当日 seed + 榜单快照 */
  fetchConfig(): Promise<ServerConfig>;
  /** 存档合并 / 拉取 / 扣金币 */
  save(req: SaveRequest): Promise<SaveResult>;
  /** 广告校验（7 个场景） */
  adVerify(req: AdVerifyRequest): Promise<AdVerifyResult>;
  /** 成绩提交（服务端回放校验） */
  submitScore(payload: ScoreSubmitPayload): Promise<ScoreSubmitResult>;

  /** 消耗一次每日挑战（内部走 login.dailyEnter，不新增接口） */
  enterDaily(): Promise<{ code: number; daily?: DailyInfo; message?: string }>;

  getStorage(key: string): string | null;
  setStorage(key: string, value: string): void;

  /** 0 = 关，1 = 轻，2 = 中，3 = 重 */
  vibrate(level: number): void;
  share(text: string): Promise<void>;
  /** 埋点（key 只能取 12_analytics_events 字典） */
  track(event: string, params?: Record<string, number | string>): void;
}

export type { RunResult } from '../game/GameSession';
