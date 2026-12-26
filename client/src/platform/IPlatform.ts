/**
 * 平台适配层（技术方案 v2.5 §2）
 *
 * 业务层只依赖这个接口，运行环境差异（微信小游戏 / 浏览器 Mock）在这里收口。
 * 同时它也是与服务端的契约草案（W4 才联调，W2 全部走 Mock）：
 *
 *   requestDailySeed() → { dateKey, algoVer, seed }   // 服务端下发，客户端不本地算（正式）
 *   submitScore(payload) → { accepted, coinEarned }    // 服务端回放校验后决定金币（§7.2）
 *
 * 阻塞项（W2 无服务端）：seed 目前由 MockAdapter 用固定盐本地派生，
 * 与正式环境不一致；接通 cloudCall 后必须替换，否则每日挑战无法同图。
 */

import type { RunResult } from '../game/GameSession';

export interface DailySeed {
  dateKey: string;
  algoVer: number;
  seed: number;
  /** true = 本地临时派生（非服务端下发），仅用于 W2 自测 */
  local: boolean;
}

export interface ScoreSubmitPayload {
  seed: number;
  score: number;
  layers: number;
  perfects: number;
  maxCombo: number;
  durationMs: number;
  /** 逐跳蓄力毫秒（W4 接回放器时补） */
  traces: number[];
}

export interface ScoreSubmitResult {
  accepted: boolean;
  coinEarned: number;
  /** 服务端错误码（4001–4009，见 §7.3） */
  code?: number;
}

export interface IPlatform {
  readonly name: string;
  init(): Promise<void>;

  requestDailySeed(): Promise<DailySeed>;
  submitScore(payload: ScoreSubmitPayload): Promise<ScoreSubmitResult>;

  getStorage(key: string): string | null;
  setStorage(key: string, value: string): void;

  /** 0 = 关，1 = 轻，2 = 中，3 = 重 */
  vibrate(level: number): void;
  share(text: string): Promise<void>;
  /** 埋点（key 只能取 12_analytics_events 字典） */
  track(event: string, params?: Record<string, number | string>): void;
}

export type { RunResult };
