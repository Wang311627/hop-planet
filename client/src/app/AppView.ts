/**
 * 应用层视图接口（W7：Web DOM 与微信小游戏 Canvas 共用同一份业务逻辑）
 *
 * AppCore 只通过本接口驱动界面，不碰 DOM / wx API；
 * 实现方：
 *   - client/src/ui/Hud.ts + Meta.ts（Web DOM）
 *   - minigame/src/ui/MiniView.ts（小游戏 Canvas）
 */

import type { JudgeOutput } from '../core/judge';
import type { Layer, SessionSnapshot } from '../core/types';
import type { GameSession, RunResult } from '../game/GameSession';
import type { HomeMeta, ResultExtras } from '../ui/Hud';
import type { ShopView } from '../ui/Meta';
import type { RankEntry } from '../platform/IPlatform';

export type { HomeMeta, ResultExtras, ShopView };

export interface AppView {
  // —— 首页 ——
  showStart(seed: number, dateKey: string): void;
  hideStart(): void;
  setHomeMeta(meta: HomeMeta): void;
  setHomeCoin(coin: number): void;
  /** 挑战次数 +1 入口（仅剩余 0 次时出现） */
  setAdRetry(visible: boolean, label: string): void;
  setCountdown(text: string): void;
  /** 远程开关：隐藏不可用入口 */
  setEntryVisible(flags: { shop: boolean; rank: boolean }): void;

  // —— 每日次数用完弹窗（W5b：不允许静默失败） ——
  showNoDaily(limit: number, used: number): void;
  hideNoDaily(): void;
  setNoDailyTip(text: string): void;
  setNoDailyBusy(busy: boolean): void;

  // —— 对局 HUD ——
  flashJudge(res: JudgeOutput, layer: Layer): void;
  toast(text: string): void;
  showMilestone(combo: number, multText: string): void;
  showGuide(text: string): void;
  hideGuide(): void;
  setChargeHint(text: string, warn?: boolean): void;
  update(snapshot: SessionSnapshot, session: GameSession): void;

  // —— 暂停 / 复活 / 结算 ——
  showPause(sub: string): void;
  hidePause(): void;
  showRevive(score: number, layers: number, best: number): void;
  setReviveCountdown(seconds: number): void;
  hideRevive(): void;
  showResult(result: RunResult, best: number, isNewBest: boolean, extras?: ResultExtras): void;
  hideResult(): void;
  setDoubleState(text: string, enabled: boolean): void;

  // —— 高光战绩卡 ——
  showCard(): void;
  hideCard(): void;
  getCardCanvas(): HTMLCanvasElement;
  /** 保存/分享战绩图（Web 下载 PNG，小游戏存相册） */
  saveCard(filename: string): void;

  // —— 商店 / 排行榜（W5） ——
  showShop(): void;
  hideShop(): void;
  readonly shopOpen: boolean;
  renderShop(view: ShopView): void;
  /** 分包加载进度文案 */
  setShopSub(text: string): void;
  showRank(): void;
  hideRank(): void;
  readonly rankOpen: boolean;
  setTab(tab: 'friend' | 'daily'): void;
  renderRank(tab: 'friend' | 'daily', entries: RankEntry[], verText: string, note: string): void;

  // —— 本地开关 ——
  setSoundOn(on: boolean): void;
  setHapticOn(on: boolean): void;

  /** 桌面端调试面板（小游戏可不实现） */
  toggleDebug?(): void;
}
