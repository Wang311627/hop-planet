/**
 * AppView 的 Web DOM 实现（W7）
 *
 * 只是把 AppCore 的调用转给 Hud / MetaUI，并把少量浏览器专属能力
 * （隐藏入口、分包进度、下载战绩图）留在 DOM 侧；不含业务规则。
 */

import type { AppView, HomeMeta, ResultExtras, ShopView } from '../app/AppView';
import type { JudgeOutput } from '../core/judge';
import type { Layer, SessionSnapshot } from '../core/types';
import type { GameSession, RunResult } from '../game/GameSession';
import type { RankEntry } from '../platform/IPlatform';
import type { Hud } from './Hud';
import type { MetaUI } from './Meta';

export class DomAppView implements AppView {
  constructor(
    private readonly hud: Hud,
    private readonly meta: MetaUI,
  ) {}

  // —— 首页 ——
  showStart(seed: number, dateKey: string): void {
    this.hud.showStart(seed, dateKey);
  }
  hideStart(): void {
    this.hud.hideStart();
  }
  setHomeMeta(meta: HomeMeta): void {
    this.hud.setHomeMeta(meta);
  }
  setHomeCoin(coin: number): void {
    this.hud.setHomeCoin(coin);
  }
  setAdRetry(visible: boolean, label: string): void {
    this.hud.setAdRetry(visible, label);
  }
  setCountdown(text: string): void {
    this.hud.setCountdown(text);
  }
  setEntryVisible(flags: { shop: boolean; rank: boolean }): void {
    document.getElementById('btn-shop')?.classList.toggle('hidden', !flags.shop);
    document.getElementById('btn-rank')?.classList.toggle('hidden', !flags.rank);
  }

  // —— 次数弹窗 ——
  showNoDaily(limit: number, used: number): void {
    this.hud.showNoDaily(limit, used);
  }
  hideNoDaily(): void {
    this.hud.hideNoDaily();
  }
  setNoDailyTip(text: string): void {
    this.hud.setNoDailyTip(text);
  }
  setNoDailyBusy(busy: boolean): void {
    this.hud.setNoDailyBusy(busy);
  }

  // —— 对局 ——
  flashJudge(res: JudgeOutput, layer: Layer): void {
    this.hud.flashJudge(res, layer);
  }
  toast(text: string): void {
    this.hud.toast(text);
  }
  showMilestone(combo: number, multText: string): void {
    this.hud.showMilestone(combo, multText);
  }
  showGuide(text: string): void {
    this.hud.showGuide(text);
  }
  hideGuide(): void {
    this.hud.hideGuide();
  }
  setChargeHint(text: string, warn = false): void {
    this.hud.setChargeHint(text, warn);
  }
  update(snapshot: SessionSnapshot, session: GameSession): void {
    this.hud.update(snapshot, session);
  }

  // —— 暂停 / 复活 / 结算 ——
  showPause(sub: string): void {
    this.hud.showPause(sub);
  }
  hidePause(): void {
    this.hud.hidePause();
  }
  showRevive(score: number, layers: number, best: number): void {
    this.hud.showRevive(score, layers, best);
  }
  setReviveCountdown(seconds: number): void {
    this.hud.setReviveCountdown(seconds);
  }
  hideRevive(): void {
    this.hud.hideRevive();
  }
  showResult(result: RunResult, best: number, isNewBest: boolean, extras?: ResultExtras): void {
    this.hud.showResult(result, best, isNewBest, extras);
  }
  hideResult(): void {
    this.hud.hideResult();
  }
  setDoubleState(text: string, enabled: boolean): void {
    this.hud.setDoubleState(text, enabled);
  }

  // —— 战绩卡 ——
  showCard(): void {
    this.hud.showCard();
  }
  hideCard(): void {
    this.hud.hideCard();
  }
  getCardCanvas(): HTMLCanvasElement {
    return this.hud.getCardCanvas();
  }
  saveCard(filename: string): void {
    try {
      const url = this.hud.getCardCanvas().toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      this.hud.toast('战绩卡已保存为 PNG');
    } catch {
      this.hud.toast('保存失败，可长按图片另存');
    }
  }

  // —— 商店 / 排行榜 ——
  showShop(): void {
    this.meta.showShop();
  }
  hideShop(): void {
    this.meta.hideShop();
  }
  get shopOpen(): boolean {
    return this.meta.shopOpen;
  }
  renderShop(view: ShopView): void {
    this.meta.renderShop(view);
  }
  setShopSub(text: string): void {
    const node = document.getElementById('shop-sub');
    if (node) node.textContent = text;
  }
  showRank(): void {
    this.meta.showRank();
  }
  hideRank(): void {
    this.meta.hideRank();
  }
  get rankOpen(): boolean {
    return this.meta.rankOpen;
  }
  setTab(tab: 'friend' | 'daily'): void {
    this.meta.setTab(tab);
  }
  renderRank(tab: 'friend' | 'daily', entries: RankEntry[], verText: string, note: string): void {
    this.meta.renderRank(tab, entries, verText, note);
  }

  // —— 本地开关 ——
  setSoundOn(on: boolean): void {
    this.hud.setSoundOn(on);
  }
  setHapticOn(on: boolean): void {
    this.hud.setHapticOn(on);
  }
  toggleDebug(): void {
    this.hud.toggleDebug();
  }
}
