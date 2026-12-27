/**
 * 平台适配层（技术方案 v2.5 §2 / §7）
 *
 * 业务层只依赖这个接口；W4 起默认走真实服务端（HttpAdapter / WxAdapter），
 * 浏览器离线时才退回 MockAdapter（本地派生 seed + 本地接受成绩）。
 *
 * 5 个服务端接口与云函数同名：login / config / save / adVerify / scoreSubmit。
 */

export const CLIENT_VERSION = '0.4.0';

/** W5：广告开关 + 兜底策略（服务端下发，三端同源 shared/adPolicy.js） */
export interface AdFallbackRule {
  freeDaily: number;
  coinCost: number;
  label: string;
}

export interface Features {
  adEnabled: boolean;
  adFallback: Record<'revive' | 'double' | 'dailyRetry', AdFallbackRule>;
  /** W6 远程开关（§12.2）：出问题可单点关闭，不必发版 */
  flags?: {
    adEnabled: boolean;
    shopEnabled: boolean;
    rankDaily: boolean;
    maintenance: boolean;
    chestEnabled: boolean;
  };
}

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
  /** 当前穿戴角色（role_01 默认） */
  role: string;
  ownedRoles: string[];
  themeUnlocked: string[];
  claimedAchievements: string[];
  runs: number;
  rev: number;
}

/** 成就状态（13_achievement_config.csv + 服务端 claimed 位图） */
export interface AchievementStatus {
  id: string;
  name: string;
  threshold: number;
  rewardType: 'coin' | 'theme' | string;
  rewardValue: number | string;
  desc: string;
  claimed: boolean;
  reached: boolean;
}

/** 本次判发到的成就（服务端返回） */
export interface ClaimedAchievement {
  id: string;
  name: string;
  threshold: number;
  rewardType: string;
  rewardValue: number | string;
  coin: number;
}

/** 每日挑战 Top100 快照条目 */
export interface RankEntry {
  uidHash: string;
  nickname: string;
  score: number;
  layers: number;
  perfects: number;
  rank: number;
  /** 乐观插入的本机成绩 */
  self?: boolean;
}

/** 每小时榜单快照（最多滞后 1 小时） */
export interface RankSnapshot {
  ver: string;
  dateKey: string;
  hour: number;
  updatedAt: number;
  board: RankEntry[];
  total: number;
}

export interface LoginResult {
  code: number;
  message?: string;
  uid?: string;
  token?: string;
  isNew?: boolean;
  profile?: ServerProfile;
  daily?: DailyInfo;
  features?: Features;
  achievements?: AchievementStatus[];
  /** 登录时补判发的成就（老存档迁移） */
  pendingAchievements?: ClaimedAchievement[];
}

export interface ServerConfig {
  code: number;
  message?: string;
  configVersion?: string;
  daily?: DailyInfo;
  tables?: Record<string, unknown>;
  rank?: RankSnapshot;
  rank_daily?: RankEntry[];
  features?: Features;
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
  role: string;
  ownedRoles: string[];
  themeUnlocked: string[];
  claimedAchievements: string[];
  runs: number;
  rev: number;
}

export interface SaveRequest {
  op?: 'merge' | 'fetch' | 'deviceFetch' | 'spend' | 'buyRole' | 'equipRole';
  deviceId?: string;
  patch?: SavePatch;
  baseRev?: number;
  amount?: number;
  /** buyRole / equipRole 用（11_shop_config 的 item_id） */
  roleId?: string;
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
  item?: { id: string; name: string; price: number };
  alreadyOwned?: boolean;
  spent?: number;
  role?: string;
  achievements?: AchievementStatus[];
  claimed?: ClaimedAchievement[];
  coinGranted?: number;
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
  /** 双倍场景必填：本局 runId（同一局重复领取会被拒） */
  runId?: string;
  /** 双倍场景必填：本局金币（服务端再发一份，日上限 1,200 截断） */
  runCoin?: number;
  /**
   * 发奖通道（W5 兜底口径）：
   *   ad   → 看激励视频（需服务端 adEnabled=true）
   *   free → 每日免费 1 次
   *   coin → 金币消耗
   *   auto → 有广告先广告，其次免费，最后金币（默认）
   */
  channel?: 'ad' | 'free' | 'coin' | 'auto';
  nonce: string;
}

export interface AdVerifyResult {
  code: number;
  message?: string;
  scene?: AdScene;
  channel?: 'ad' | 'free' | 'coin' | 'none';
  adEnabled?: boolean;
  /** 纯广告位在广告关闭时返回 true（不发奖，仅计数） */
  adSkipped?: boolean;
  coinGranted?: number;
  coinCost?: number;
  freeLeft?: number;
  doubled?: boolean;
  usage?: { count: number; cap: number; minIntervalSec: number };
  daily?: { used: number; limit: number; left: number };
  save?: { coin: number; coinToday: number };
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
  /** 服务端判发的成就金币（与 coinEarned 分开，便于 UI 分别提示） */
  achievementCoin?: number;
  achievements?: ClaimedAchievement[];
  achievementBoard?: AchievementStatus[];
  themeUnlocked?: string[];
  /** 结算后的金币余额（服务端权威） */
  coinBalance?: number;
  coinToday?: number;
}

export interface IPlatform {
  readonly name: string;
  init(): Promise<void>;

  /** login（dailyEnter=true 时同时消耗一次每日挑战次数） */
  login(options?: { dailyEnter?: boolean }): Promise<LoginResult>;
  /** 拉取 14 张表 + 当日 seed + 榜单快照（rankVer = rank_YYYYMMDD_HH） */
  fetchConfig(rankVer?: string): Promise<ServerConfig>;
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
