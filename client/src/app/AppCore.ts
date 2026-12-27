/**
 * 应用核心（W7）：全部业务编排从 Web 入口抽出，Web DOM 与微信小游戏 Canvas 共用
 *
 * 这里只做「状态 + 规则 + 调用视图接口」，不引用 document / window / wx：
 *   - 对局：GameSession（判定/计分/回放全在 core 与 shared，未改动）
 *   - 每日次数、复活门槛、双倍、加次数：平台层 + shared/adPolicy
 *   - 商店 / 成就 / 榜单：平台层接口 + core/catalog + core/rank
 * 视图实现见 client/src/ui/Hud.ts（Web）与 minigame/src/ui/MiniView.ts（Canvas）。
 */

import { seedHex } from '../core/rng';
import { canOfferRevive } from '../core/revive';
import { mergeSelfRank, rankVerFor } from '../core/rank';
import { isMilestone, nextMilestone } from '../core/milestones';
import { ACHIEVEMENTS, ROLES, THEMES, THEME_COLORS, rewardText } from '../core/catalog';
import { Profile } from '../core/profile';
import type { Tables } from '../core/tables';
import type { IPlatform, DailyInfo, Features, RankEntry, RankSnapshot } from '../platform/IPlatform';
import type { OpenDataBridge } from '../platform/openData';
import { openDataErrorText } from '../platform/openDataProtocol';
import { loadSubpackage, type SubpackageLoadResult } from '../platform/subpackage';
import type { RewardedAdService } from '../platform/ads';
import { GameSession, type RunResult } from '../game/GameSession';
import type { CameraRig } from '../game/CameraRig';
import type { SfxApi } from '../game/SfxApi';
import type { JudgeType, Layer } from '../core/types';
import { drawCard, pickComfort, pickQuips, pickTitle, type CardRun } from '../ui/Card';
import { AD_FALLBACK } from '../../../shared/adPolicy.js';
import type { AppView } from './AppView';
import type { BootData } from './boot';

/** 复活弹窗倒计时（策划 v0.4 §4.5：3 秒未选择自动放弃） */
const REVIVE_SECONDS = 3;

/** 渲染层最小接口（IsoRenderer 满足；Canvas 版直接复用同一个类） */
export interface RendererLike {
  setRole(roleId: string): void;
  setTheme(color: string | null): void;
  addRing(xQ: number, yQ: number, color: string, maxR?: number, lifeMs?: number): void;
  addJudgeFx(type: JudgeType, xQ: number, yQ: number, errQ: number, dirDeg: number): void;
  draw(session: GameSession, camera: CameraRig, dtMs: number): void;
}

export interface AppDeps {
  platform: IPlatform;
  tables: Tables;
  view: AppView;
  renderer: RendererLike;
  camera: CameraRig;
  sfx: SfxApi;
  ads: RewardedAdService;
  openData: OpenDataBridge;
  profile: Profile;
  boot: BootData;
}

export class AppCore {
  readonly platform: IPlatform;
  readonly tables: Tables;
  readonly view: AppView;
  readonly renderer: RendererLike;
  readonly camera: CameraRig;
  readonly sfx: SfxApi;
  readonly ads: RewardedAdService;
  readonly openData: OpenDataBridge;
  readonly profile: Profile;
  readonly session: GameSession;

  features: Features;
  daily: DailyInfo;
  myUid: string;

  /** 本局运行中（开始页 / 结算后为 false） */
  running = false;

  private recorded = false;
  private submitted = false;
  private runBestBefore = 0;
  private hitStopMs = 0;
  private chargeToneOn = false;
  /** 本局 runId：复活 / 双倍 / 成绩提交共用，服务端据此做幂等与重放拒绝 */
  private currentRunId = '';
  /** 最近一局结果（双倍金币与乐观插入榜单用） */
  private lastRun: RunResult | null = null;
  private doubleUsed = false;
  private subResult: SubpackageLoadResult | null = null;
  private rankTab: 'friend' | 'daily' = 'daily';
  private rankSnapshot: RankSnapshot | null = null;
  /** 待处理的复活弹窗（3 秒内未选择 → 结算） */
  private pendingRevive: { result: RunResult } | null = null;
  private reviveCountdown: ReturnType<typeof setInterval> | null = null;
  private lastCardRun: CardRun | null = null;
  private lastCardTheme = '#3FBF8F';
  private lastCardIsBest = false;
  private quips: string[] = [];
  private quipIdx = 0;

  constructor(deps: AppDeps) {
    this.platform = deps.platform;
    this.tables = deps.tables;
    this.view = deps.view;
    this.renderer = deps.renderer;
    this.camera = deps.camera;
    this.sfx = deps.sfx;
    this.ads = deps.ads;
    this.openData = deps.openData;
    this.profile = deps.profile;
    this.features = deps.boot.features;
    this.daily = deps.boot.daily;
    this.myUid = deps.boot.myUid;

    const tables = deps.tables;
    const profile = deps.profile;

    this.session = new GameSession(tables, this.daily.seed, {
      onJudge: (res, layer) => {
        this.view.flashJudge(res, layer);
        // 4 档独立视觉（PERFECT 星芒 / SAFE 白环 / RISKY 红闪 / SNAPPED 磁吸环 + 抖动）
        this.renderer.addJudgeFx(res.type, layer.xQ, layer.yQ, res.errQ, layer.dirDeg);
        // PERFECT 时连击音高按 tb_combo 升调，8 段封顶
        const comboForSfx = res.type === 'PERFECT' ? this.session.score.combo + 1 : this.session.score.combo;
        this.sfx.judge(res.type, comboForSfx);
        if (res.type === 'PERFECT') {
          this.camera.shake(4, 150);
          this.buzz(1);
        } else if (res.type === 'RISKY') {
          this.camera.shake(2, 110);
          this.buzz(1);
        } else if (res.type === 'SNAPPED') {
          this.camera.shake(3, 140);
        } else if (res.type === 'MISS') {
          this.camera.shake(9, 300);
          this.buzz(3);
        }
      },
      onJump: (chargeMs) => {
        this.sfx.stopCharge();
        this.chargeToneOn = false;
        this.sfx.jump(this.session.chargeTable.powerMilli(chargeMs) / 1000);
      },
      onLand: (layer) => {
        this.renderer.addRing(layer.xQ, layer.yQ, 'rgba(255,255,255,0.4)', 110, 320);
        if (layer.type === 'milestone') {
          this.view.toast('里程碑平台 +50 分');
          this.camera.shake(3, 180);
          this.sfx.milestone();
        }

        // 连击里程碑高光（规划 §4.2：5/10/20/30/50 连，只加表现不改计分）
        if (isMilestone(this.session.score.combo)) {
          const combo = this.session.score.combo;
          this.view.showMilestone(combo, `×${(this.session.score.multiplierMilli() / 1000).toFixed(1)}`);
          this.camera.shake(9, 320);
          this.sfx.milestone();
          this.buzz(3);
          this.hitStopMs = 140;
        }

        // 首次 Perfect 的强反馈 + 收起新手引导（规划 §4.1）
        if (this.session.score.perfects === 1 && !profile.data.guideDone) {
          profile.takeFirstPerfect();
          profile.markGuideDone();
          this.view.hideGuide();
          this.view.toast('Perfect！这就是完美落点');
        }
      },
      onPlanetChange: (planet) => {
        this.view.toast(`${planet.name} · 规则变化`);
        this.camera.shake(5, 340);
      },
      onFragileTimeout: () => {
        this.sfx.fragileCrack();
        this.view.toast('易碎平台碎了');
      },
      onDeadzone: () => this.view.toast('轻点无效（<30ms）'),
      onGameOver: (result) => this.handleGameOver(result),
    });
  }

  /** 启动：远程开关、首页信息、倒计时、旧存档上推 */
  start(): void {
    const flags = this.features.flags;
    this.view.setEntryVisible({ shop: flags?.shopEnabled !== false, rank: flags?.rankDaily !== false });
    if (!this.daily.local) this.profile.syncDaily(this.daily.dateKey, this.daily.used, this.daily.limit);
    this.view.showStart(this.daily.seed, this.daily.dateKey);
    this.view.setSoundOn(this.profile.sfx);
    this.view.setHapticOn(this.profile.haptic);
    this.refreshHomeMeta();
    if (!this.daily.local) void this.saveProfile();

    // 明日种子倒计时（1 秒粒度）
    setInterval(() => this.view.setCountdown(Profile.countdownToNextDay()), 1000);
  }

  buzz(ms: number): void {
    if (this.profile.haptic) this.platform.vibrate(ms);
  }

  // —— 输入（对局中唯一交互：按住蓄力 / 松手起跳） ——

  /** 按下：仅在运行中且未暂停时生效 */
  press(): void {
    this.sfx.unlock();
    if (!this.running || this.session.paused || this.session.phase === 'GAMEOVER') return;
    this.session.press();
  }

  release(): void {
    if (!this.running || this.session.paused) return;
    this.session.release();
    this.sfx.stopCharge();
    this.chargeToneOn = false;
  }

  pauseGame(): void {
    if (!this.running || this.session.paused || this.session.phase === 'GAMEOVER') return;
    this.session.pause();
    this.view.showPause(this.pauseSub());
  }

  resumeGame(): void {
    this.session.resume();
    this.view.hidePause();
  }

  closeShop(): void {
    this.view.hideShop();
  }

  closeRank(): void {
    this.view.hideRank();
  }

  dismissNoDaily(): void {
    this.view.hideNoDaily();
  }

  toggleSound(): void {
    this.sfx.unlock();
    const on = this.sfx.toggle();
    this.profile.sfx = on;
    this.view.setSoundOn(on);
    if (on) this.sfx.tap();
  }

  toggleHaptic(): void {
    this.profile.haptic = !this.profile.haptic;
    this.view.setHapticOn(this.profile.haptic);
    if (this.profile.haptic) this.buzz(2);
  }

  goHome(): void {
    this.running = false;
    this.clearRevive();
    this.sfx.stopCharge();
    this.chargeToneOn = false;
    this.view.hidePause();
    this.view.hideResult();
    this.view.hideCard();
    this.view.hideGuide();
    this.view.hideShop();
    this.view.hideRank();
    this.view.hideNoDaily();
    this.view.setDoubleState('', false);
    this.view.showStart(this.daily.seed, this.daily.dateKey);
    this.refreshHomeMeta();
  }

  async startRun(): Promise<void> {
    if (this.features.flags?.maintenance) {
      this.view.toast('服务器维护中，请稍后再试');
      return;
    }
    // 每日挑战次数由服务端扣减（login.dailyEnter），第 4 次返回 4001
    let enter: { code: number; daily?: DailyInfo; message?: string } | null = null;
    try {
      enter = await this.platform.enterDaily();
    } catch (err) {
      console.warn('[startRun] enterDaily 网络失败，按本地次数继续', err);
    }
    if (enter?.code === 4001) {
      // 次数用完不再 toast 静默：弹明确弹窗（每天 3 次 + 可加 1 次 + 两个出口）
      if (enter.daily) {
        this.daily = { ...this.daily, ...enter.daily };
        this.profile.syncDaily(this.daily.dateKey, this.daily.used, this.daily.limit);
      }
      this.refreshHomeMeta();
      this.view.showNoDaily(this.daily.limit, this.daily.used);
      return;
    }
    if (enter?.code === 0 && enter.daily) {
      this.daily = { ...this.daily, ...enter.daily };
      this.profile.syncDaily(this.daily.dateKey, this.daily.used, this.daily.limit);
    } else if (this.daily.local) {
      this.profile.consumeDaily();
    }

    this.recorded = false;
    this.submitted = false;
    this.runBestBefore = this.profile.best;
    this.hitStopMs = 0;
    // 本局幂等键：复活 / 双倍 / 成绩提交共用（服务端据此拒绝重放）
    this.currentRunId = this.newRunId();
    this.lastRun = null;
    this.doubleUsed = false;
    this.session.start(this.daily.seed);
    this.running = true;
    this.sfx.unlock();
    this.sfx.setEnabled(this.profile.sfx);
    this.view.setSoundOn(this.profile.sfx);
    this.view.setHapticOn(this.profile.haptic);
    this.clearRevive();
    this.view.hideNoDaily();
    this.view.hideStart();
    this.view.hideResult();
    this.view.hidePause();
    this.view.hideCard();
    this.view.hideGuide();
    this.view.setChargeHint('按住蓄力 · 松手起跳');
    const next = this.session.nextLayer;
    this.camera.snapTo(
      this.session.playerXQ + (next ? (next.xQ - this.session.playerXQ) * 0.35 : 0),
      this.session.playerYQ + (next ? (next.yQ - this.session.playerYQ) * 0.35 : 0),
    );
    this.refreshHomeMeta();
    this.platform.track('game_start', { mode: 'daily', seed: this.daily.seed });
  }

  // —— 主循环 ——

  /** 每帧：推进逻辑 + 相机 + 渲染 + HUD（entry 只负责 rAF 与性能统计） */
  frame(dtMs: number): void {
    if (this.hitStopMs > 0) {
      this.hitStopMs = Math.max(0, this.hitStopMs - dtMs);
    } else if (this.running && !this.session.paused && this.session.phase !== 'GAMEOVER') {
      this.session.tick(dtMs);
    }

    // 蓄力长音与状态同步（力度听得见）
    if (this.running && this.session.phase === 'CHARGING') {
      if (!this.chargeToneOn) {
        this.sfx.startCharge();
        this.chargeToneOn = true;
      }
      this.sfx.updateCharge(this.session.chargeTable.powerMilli(this.session.charge.chargeMs) / 1000);
    } else if (this.chargeToneOn) {
      this.sfx.stopCharge();
      this.chargeToneOn = false;
    }

    this.updateHints();

    const next = this.session.nextLayer;
    const aimX = this.session.playerXQ + (next ? (next.xQ - this.session.playerXQ) * 0.35 : 0);
    const aimY = this.session.playerYQ + (next ? (next.yQ - this.session.playerYQ) * 0.35 : 0);
    this.camera.update(aimX, aimY, dtMs);

    this.renderer.draw(this.session, this.camera, dtMs);
    this.view.update(this.session.snapshot(), this.session);
  }

  // —— 首页 / 次数弹窗 ——

  private pauseSub(): string {
    const s = this.session.snapshot();
    return `第 ${s.layer} 层 · ${s.score} 分 · 切后台会自动暂停`;
  }

  refreshHomeMeta(): void {
    this.view.setHomeMeta({
      dateKey: this.daily.dateKey,
      seedHex: seedHex(this.daily.seed),
      best: this.profile.best,
      left: this.profile.dailyLeft(),
      countdown: Profile.countdownToNextDay(),
      bestLayers: this.profile.bestLayers,
      bestCombo: this.profile.bestCombo,
      runs: this.profile.data.runs,
      planets: this.profile.planets(
        this.tables.planets.map((p) => ({
          id: p.id,
          name: p.name,
          from: p.from,
          themeColor: p.themeColor,
        })),
      ),
    });
    this.view.setHomeCoin(this.profile.coin);
    // 次数用尽时才露出 +1 入口；文案随广告开关切换（默认走免费/金币兜底）
    const rule = this.features.adFallback?.dailyRetry ?? AD_FALLBACK.dailyRetry;
    this.view.setAdRetry(
      this.profile.dailyLeft() <= 0,
      this.ads.adEnabled ? '看广告 挑战次数 +1' : `挑战次数 +1（免费 1 次/日，或 ◈${rule.coinCost}）`,
    );
  }

  private clearRevive(): void {
    if (this.reviveCountdown) {
      clearInterval(this.reviveCountdown);
      this.reviveCountdown = null;
    }
    this.pendingRevive = null;
    this.view.hideRevive();
  }

  closeReviveToResult(): void {
    if (!this.pendingRevive) return;
    const { result } = this.pendingRevive;
    this.clearRevive();
    this.finalizeResult(result);
  }

  /** 分数 ≥ 个人最高 80% 才弹（best=0 与已复活过都不弹，见 core/revive.ts） */
  private beginReviveOffer(result: RunResult): void {
    this.pendingRevive = { result };
    let seconds = REVIVE_SECONDS;
    this.view.showRevive(result.score, result.layers, this.profile.best);
    this.view.setReviveCountdown(seconds);
    this.platform.track('revive_offer', {
      layer: result.layers,
      score: result.score,
      best_score: this.profile.best,
      eligible: 1,
      ticket_available: 0,
    });
    if (this.reviveCountdown) clearInterval(this.reviveCountdown);
    this.reviveCountdown = setInterval(() => {
      seconds -= 1;
      this.view.setReviveCountdown(seconds);
      if (seconds <= 0) this.closeReviveToResult();
    }, 1000);
  }

  async doRevive(): Promise<void> {
    const pending = this.pendingRevive;
    if (!pending) return;
    const { result } = pending;
    this.platform.track('revive_click', {
      layer: result.layers,
      score: result.score,
      cost_type: this.ads.adEnabled ? 'ad' : 'free',
    });

    // 服务端复核复活门槛（4005 静默拒绝）+ 每局一次（runId 重放被拒 4003）
    const ad = await this.requestAdReward('revive', { runScore: result.score, runId: this.currentRunId });
    if (ad.code === 4005) {
      this.view.toast('本局分数未达复活门槛');
      this.closeReviveToResult();
      return;
    }
    if (ad.code === 4003) {
      this.view.toast('本局已复活过');
      this.closeReviveToResult();
      return;
    }
    if (ad.code === 3005 || ad.code === 2004) {
      this.view.toast(ad.code === 2004 ? '金币不足，无法复活' : '今日复活额度已用完');
      this.closeReviveToResult();
      return;
    }
    if (ad.code !== 0) {
      this.view.toast(ad.message ?? '复活校验失败，请稍后再试');
      this.closeReviveToResult();
      return;
    }
    if (ad.channel === 'free' || ad.channel === 'coin') {
      this.view.toast(ad.channel === 'free' ? '免费复活（今日 1 次）' : `消耗 ${ad.coinCost ?? 0} 金币复活`);
    }
    if (ad.save) this.profile.applyCoin(ad.save.coin, ad.save.coinToday);

    this.clearRevive();
    if (!this.session.revive()) {
      this.finalizeResult(result);
      return;
    }
    this.running = true;
    this.camera.snapTo(this.session.playerXQ, this.session.playerYQ);
    this.view.toast('复活成功 · 连击归 1');
    this.platform.track('revive_result', {
      success: 1,
      cost_type: ad.channel ?? 'free',
      layer: result.layers,
      ticket_used_today: 0,
    });
    this.sfx.milestone();
  }

  private handleGameOver(result: RunResult): void {
    this.running = false;
    this.platform.track('game_over', {
      mode: 'daily',
      layer: result.layers,
      score: result.score,
      perfects: result.perfects,
      combo_max: result.maxCombo,
      duration_ms: result.durationMs,
      // fragile_timeout = 易碎平台没来得及起跳（盲测 A11 的唯一数据来源）
      cause: result.cause,
      seed: result.seed,
    });
    this.sfx.gameOver();

    // 成绩提交放到 finalizeResult（复活后才是完整一局，trace 才完整）
    const gate = canOfferRevive({ score: result.score, best: this.profile.best, revived: result.revived });
    if (gate.eligible) this.beginReviveOffer(result);
    else this.finalizeResult(result);
  }

  /** 归因文案（Web 用 HTML 片段，小游戏渲染时按行解析；都是本地字符串） */
  private buildAttrHtml(result: RunResult): string {
    const m = result.missInfo;
    if (!m) return '';
    if (m.kind === 'fragile_timeout') {
      const nextQ = m.nextGapQ ?? 0;
      const nextPlanet = this.tables.planetFor(result.layers + 1);
      const needMs =
        nextQ > 0 ? this.session.chargeTable.chargeMsForDistanceQ(nextQ, nextPlanet.airtimeMulMilli) : 0;
      return (
        `<span class="k">死因</span> 易碎平台碎裂 <b>${m.limitMs ?? 0}ms</b> 内没起跳<br>` +
        `<span class="k">下一跳</span> gap ${Math.round(nextQ / 1000)}px，约需 <b>${Math.round(needMs)}ms</b> 蓄力 + 150ms 反应`
      );
    }
    const sign = m.errQ >= 0 ? '+' : '';
    const overTxt =
      m.overQ <= 500 ? '落点压在平台边缘外一点点' : `落到平台外 <b>${(m.overQ / 1000).toFixed(1)}px</b>`;
    return (
      `<span class="k">落点偏差</span> <b>${sign}${(m.errQ / 1000).toFixed(1)}px</b>（平台半宽 ${(m.hwQ / 1000).toFixed(0)}px）<br>` +
      `<span class="k">判定</span> ${overTxt} · 本跳蓄力 <b>${Math.round(m.chargeMs)}ms</b>`
    );
  }

  /** 结算只落一次：记录存档、生成归因/鼓励/下一目标，并刷新首页 */
  private finalizeResult(result: RunResult): void {
    this.lastRun = result;
    const planet = this.tables.planetFor(result.layers);
    const maxMult =
      result.maxCombo > 0
        ? this.tables.combo[Math.min(result.maxCombo, this.tables.combo.length) - 1].multiplierMilli / 1000
        : 1;
    const prevBest = this.profile.best;
    const isNewBest = result.score > this.runBestBefore;
    if (!this.recorded) {
      this.profile.record({
        score: result.score,
        layers: result.layers,
        perfects: result.perfects,
        combo: result.maxCombo,
      });
      this.recorded = true;
    }
    const cardRun: CardRun = {
      score: result.score,
      layers: result.layers,
      perfects: result.perfects,
      combo: result.maxCombo,
      maxMult,
      cause: result.cause,
      planetName: planet.name,
      missInfo: result.missInfo,
    };
    this.lastCardRun = cardRun;
    this.lastCardTheme = planet.themeColor;
    this.lastCardIsBest = isNewBest;
    this.quips = pickQuips(cardRun, this.profile.bestLayers);
    this.quipIdx = 0;

    const nm = nextMilestone(result.maxCombo);
    const dailyText =
      prevBest <= 0
        ? '今天的第一个成绩，已记为今日最佳'
        : result.score > prevBest
          ? `超过之前的今日最佳 ${prevBest} 分，新的今日最佳 ${this.profile.best} 分`
          : `距今日最佳还差 ${prevBest - result.score + 1} 分`;
    this.view.showResult(result, this.profile.best, isNewBest, {
      attrHtml: this.buildAttrHtml(result),
      comfort: pickComfort(cardRun),
      nextText: nm
        ? `距下一个连击里程碑（${nm.next} 连）还差 ${nm.need} 个 Perfect`
        : '已拿下最高里程碑 50 连',
      dailyText,
      dailyBeat: prevBest <= 0 || result.score > prevBest,
    });
    this.sfx.result(isNewBest);
    this.refreshHomeMeta();
    this.doubleUsed = false;
    this.refreshDoubleButton();

    // 一局只提交一次：复活后 result 已包含完整 trace / revives
    if (!this.submitted) {
      this.submitted = true;
      void this.submitRun(result);
      void this.saveProfile();
    }
  }

  /** 生成 runId（服务端用于幂等与 1% 抽检） */
  private newRunId(): string {
    return `r_${this.daily.dateKey}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }

  private makeNonce(): string {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  /** 成绩提交：服务端按 trace 重放，分数一致才入榜/发币 */
  private async submitRun(result: RunResult): Promise<void> {
    try {
      const res = await this.platform.submitScore({
        mode: 'daily',
        runId: this.currentRunId || this.newRunId(),
        seed: result.seed,
        score: result.score,
        layers: result.layers,
        perfects: result.perfects,
        maxCombo: result.maxCombo,
        coin: result.coin,
        durationMs: result.durationMs,
        revives: result.revives,
        trace: result.trace,
        truncated: result.truncated,
      });
      if (res.code === 0) {
        if (typeof res.best === 'number') {
          this.profile.applyServerSave({
            bestScore: res.best,
            bestLayers: res.bestLayers ?? this.profile.bestLayers,
          });
        }
        if (res.daily) this.profile.syncDaily(this.daily.dateKey, res.daily.used, res.daily.limit);
        if (res.coinBalance !== undefined) {
          this.profile.applyCoin(res.coinBalance, res.coinToday ?? this.profile.coinToday);
        }
        if (res.coinEarned > 0) this.view.toast(`金币 +${res.coinEarned}`);
        const ach = res.achievements ?? [];
        if (ach.length > 0) {
          // 成就金币由服务端判发（同一 bestLayers 只发一次），这里只提示
          const text = ach
            .map((a) => (a.rewardType === 'coin' ? `${a.name} 金币+${a.coin}` : `${a.name} 解锁主题`))
            .join(' · ');
          this.view.toast(`成就达成：${text}`);
          if (res.themeUnlocked?.length) {
            this.profile.applyServerSave({
              bestScore: this.profile.best,
              bestLayers: this.profile.bestLayers,
              themeUnlocked: res.themeUnlocked,
            });
            this.renderer.setTheme(THEME_COLORS[this.profile.theme] ?? null);
          }
        }
        // 好友榜上报（真实微信：postMessage 给子域，由子域调 wx.setUserCloudStorage）
        void this.openData
          .setMyRecord({
            score: this.profile.best,
            dailyScore: result.score,
            dateKey: this.daily.dateKey,
          })
          .catch((err) => console.warn('[openData] 好友榜上报失败（不影响本局）', err));
      } else if (res.code === 4006 || res.code === 4007) {
        // 回放不一致：本地成绩作废，不提示具体原因（避免暴露校验细节）
        console.warn('[scoreSubmit] 回放校验拒绝', res.code, res.replayReason);
      }
      this.refreshHomeMeta();
      this.refreshShop();
    } catch (err) {
      console.warn('[scoreSubmit] 网络失败，成绩仅本地', err);
    }
  }

  /** 存档合并：bestLayers 以服务端返回为准 */
  private async saveProfile(): Promise<void> {
    try {
      const res = await this.platform.save({
        op: 'merge',
        patch: {
          bestScore: this.profile.best,
          bestLayers: this.profile.bestLayers,
          bestCombo: this.profile.bestCombo,
        },
      });
      if (res.code === 0 && res.serverAuthoritative) {
        this.profile.applyServerSave({
          bestScore: res.serverAuthoritative.bestScore,
          bestLayers: res.serverAuthoritative.bestLayers,
        });
        this.refreshHomeMeta();
      }
    } catch (err) {
      console.warn('[save] 网络失败，存档仅本地', err);
    }
  }

  // —— W5：广告兜底 / 双倍 / 加次数 ——

  private channelLabel(channel: string | undefined, cost = 0): string {
    if (channel === 'ad') return '广告';
    if (channel === 'free') return '今日免费';
    if (channel === 'coin') return `消耗 ${cost} 金币`;
    return '免费额度';
  }

  /**
   * 统一发奖请求：
   *   adEnabled=false（默认）→ 服务端自动走免费次数 / 金币兜底；
   *   adEnabled=true         → 先拉激励视频，看完走 ad 通道，失败落回 auto。
   */
  private async requestAdReward(
    scene: 'revive' | 'double' | 'dailyRetry',
    extra: { runScore?: number; runId?: string; runCoin?: number } = {},
  ): Promise<import('../platform/IPlatform').AdVerifyResult> {
    let channel: 'ad' | 'auto' = 'auto';
    if (this.ads.adEnabled) {
      const shown = await this.ads.show(scene);
      channel = shown.ok ? 'ad' : 'auto';
      if (!shown.ok && shown.reason === 'cancelled') this.view.toast('广告未看完，改走免费/金币');
    }
    try {
      return await this.platform.adVerify({ scene, nonce: this.makeNonce(), channel, ...extra });
    } catch (err) {
      console.warn('[adVerify] 网络失败', err);
      return { code: -1, message: '网络异常，请稍后再试' };
    }
  }

  /** 结算页双倍按钮：文案随开关切换，成功后置灰 */
  private refreshDoubleButton(): void {
    const coin = this.lastRun?.coin ?? 0;
    if (!this.lastRun) {
      this.view.setDoubleState('', false);
      return;
    }
    if (this.doubleUsed) {
      this.view.setDoubleState('本局双倍已领取', false);
      return;
    }
    if (coin <= 0) {
      this.view.setDoubleState('本局没有可得金币', false);
      return;
    }
    const rule = this.features.adFallback?.double ?? AD_FALLBACK.double;
    const label = this.ads.adEnabled
      ? `看广告，本局金币 ×2（+${coin}）`
      : `本局金币 ×2（今日免费 1 次，或 ◈${rule.coinCost}）`;
    this.view.setDoubleState(label, true);
  }

  async doDouble(): Promise<void> {
    if (!this.lastRun || this.doubleUsed) return;
    this.doubleUsed = true;
    this.view.setDoubleState('双倍处理中…', false);
    const res = await this.requestAdReward('double', { runId: this.currentRunId, runCoin: this.lastRun.coin });
    if (res.code === 0) {
      if (res.save) this.profile.applyCoin(res.save.coin, res.save.coinToday);
      this.view.setDoubleState(`双倍到账 +${res.coinGranted ?? 0}（${this.channelLabel(res.channel, res.coinCost)}）`, false);
      this.view.toast(`金币 +${res.coinGranted ?? 0}`);
      this.sfx.milestone();
      this.refreshHomeMeta();
    } else {
      this.doubleUsed = false;
      const msg =
        res.code === 2004
          ? '金币不足'
          : res.code === 4003
            ? '本局双倍已领取'
            : res.code === 3005
              ? '今日双倍额度已用完'
              : (res.message ?? '双倍失败');
      this.view.setDoubleState(msg, true);
      this.view.toast(msg);
    }
  }

  async doAdRetry(): Promise<void> {
    const res = await this.requestAdReward('dailyRetry', {});
    if (res.code === 0 && res.daily) {
      this.applyDaily(res.daily);
      this.view.toast(`挑战次数 +1（${this.channelLabel(res.channel, res.coinCost)}）`);
      this.refreshHomeMeta();
      return;
    }
    this.view.toast(
      res.code === 4009 ? '今日加次数已用尽（最多 2 次）' : res.code === 2004 ? '金币不足' : (res.message ?? '加次数失败'),
    );
  }

  /** 次数弹窗里的「加 1 次」：与首页 +1 同一条兜底链路（默认不发广告奖励） */
  async doExtraAttempt(): Promise<void> {
    this.view.setNoDailyBusy(true);
    this.view.setNoDailyTip('');
    const res = await this.requestAdReward('dailyRetry', {});
    this.view.setNoDailyBusy(false);
    if (res.code === 0 && res.daily) {
      this.applyDaily(res.daily);
      this.view.hideNoDaily();
      this.view.toast(`挑战次数 +1（${this.channelLabel(res.channel, res.coinCost)}），可以开始了`);
      this.refreshHomeMeta();
      return;
    }
    // 失败必须在弹窗内说明原因，不允许静默
    const msg =
      res.code === 2004 || res.code === 3005
        ? '金币不足'
        : res.code === 4009
          ? '今日加次数已用尽（最多 2 次）'
          : (res.message ?? '加次数失败，请稍后再试');
    this.view.setNoDailyTip(msg);
    if (msg === '金币不足') this.view.toast('金币不足');
  }

  private applyDaily(d: { used: number; limit: number; left?: number }): void {
    this.profile.syncDaily(this.daily.dateKey, d.used, d.limit);
    this.daily = { ...this.daily, used: d.used, limit: d.limit, left: d.left ?? Math.max(0, d.limit - d.used) };
  }

  // —— W5：商店 / 成就 / 主题 ——

  private refreshShop(): void {
    if (!this.view.shopOpen) return;
    this.view.renderShop({
      coin: this.profile.coin,
      roles: ROLES.map((r) => ({
        id: r.id,
        name: r.name,
        price: r.price,
        desc: r.desc,
        owned: this.profile.hasRole(r.id),
        equipped: this.profile.role === r.id,
      })),
      themes: THEMES.map((t) => ({
        id: t.id,
        name: t.name,
        needLayers: t.needLayers,
        desc: t.desc,
        unlocked: this.profile.hasTheme(t.id),
        active: this.profile.theme === t.id,
        color: THEME_COLORS[t.id] ?? '#3FBF8F',
      })),
      achievements: ACHIEVEMENTS.map((a) => ({
        ...a,
        claimed: this.profile.claimedAchievements.includes(a.id),
        reached: this.profile.bestLayers >= a.threshold,
        rewardText: rewardText(a),
      })),
      subText: this.subResult
        ? `分包 sub_theme：${this.subResult.mode === 'wx' ? '微信' : 'Mock'} 加载 ${this.subResult.totalMs.toFixed(0)}ms · ` +
          `最大单帧 ${this.subResult.maxBlockMs.toFixed(1)}ms · ${this.subResult.chunks} 块`
        : '分包：未加载',
    });
  }

  async openShop(): Promise<void> {
    if (this.features.flags?.shopEnabled === false) {
      this.view.toast('商店暂未开放');
      return;
    }
    // 分包加载（真实 wx.loadSubpackage / 容器内 Mock）：打开商店时懒加载，避免首屏卡顿
    if (!this.subResult) {
      this.view.renderShop({
        coin: this.profile.coin,
        roles: [],
        themes: [],
        achievements: [],
        subText: '分包加载中…',
      });
      this.view.showShop();
      try {
        this.subResult = await loadSubpackage('sub_theme', {
          onProgress: (p) => this.view.setShopSub(`分包加载中 ${p}%…`),
        });
      } catch (err) {
        console.warn('[subpackage] 加载失败，使用主包兜底资源', err);
        this.subResult = { name: 'sub_theme', mode: 'mock', chunks: 0, totalMs: 0, maxBlockMs: 0, progressEvents: 0 };
      }
    }
    this.refreshShop();
    this.view.showShop();
    this.platform.track('shop_open', { sub_ms: Math.round(this.subResult?.totalMs ?? 0) });
  }

  async buyRole(roleId: string): Promise<void> {
    try {
      const res = await this.platform.save({ op: 'buyRole', roleId });
      if (res.code === 0 && res.save) {
        this.profile.applyServerSave(res.save);
        this.renderer.setRole(this.profile.role);
        this.view.toast(res.alreadyOwned ? '已拥有该角色' : `${res.item?.name ?? '角色'} 已解锁`);
        this.sfx.milestone();
      } else if (res.code === 2004) {
        this.view.toast('金币不足');
      } else {
        this.view.toast(res.message ?? '购买失败');
      }
      this.refreshShop();
      this.refreshHomeMeta();
    } catch (err) {
      console.warn('[shop] 购买失败', err);
      this.view.toast('网络异常，购买失败');
    }
  }

  async equipRole(roleId: string): Promise<void> {
    try {
      const res = await this.platform.save({ op: 'equipRole', roleId });
      if (res.code === 0 && res.save) {
        this.profile.applyServerSave(res.save);
        this.renderer.setRole(this.profile.role);
        this.view.toast('已切换角色');
      } else {
        this.view.toast(res.message ?? '切换失败');
      }
      this.refreshShop();
    } catch (err) {
      console.warn('[shop] 切换角色失败', err);
    }
  }

  pickTheme(themeId: string): void {
    if (!this.profile.hasTheme(themeId)) {
      this.view.toast('该主题尚未解锁');
      return;
    }
    this.profile.setTheme(themeId);
    this.renderer.setTheme(THEME_COLORS[themeId] ?? null);
    this.view.toast('主题已切换');
    this.refreshShop();
  }

  // —— W5：排行榜（好友榜 / 每日 Top100 快照） ——

  /** 自身成绩乐观插入（服务端快照最多滞后 1 小时；实现见 core/rank.ts） */
  withSelf(board: RankEntry[], score: number, layers: number, perfects: number): RankEntry[] {
    return mergeSelfRank(board, { uid: this.myUid, score, layers, perfects });
  }

  private ownDailyScore(): number {
    return Math.max(this.lastRun?.score ?? 0, 0);
  }

  async openRank(tab: 'friend' | 'daily'): Promise<void> {
    if (this.features.flags?.rankDaily === false) {
      this.view.toast('排行榜暂未开放');
      return;
    }
    this.view.showRank();
    await this.renderRank(tab);
  }

  async renderRank(tab: 'friend' | 'daily'): Promise<void> {
    this.rankTab = tab;
    this.view.setTab(tab);
    this.view.renderRank(tab, [], '加载中…', '');
    if (tab === 'friend') {
      try {
        const list = await this.openData.getFriendRecords();
        if (this.rankTab !== 'friend') return; // 等待期间已切到每日榜，丢弃过期结果
        const entries: RankEntry[] = list.map((r, i) => ({
          uidHash: r.openid,
          nickname: r.nickname,
          score: r.score,
          layers: 0,
          perfects: 0,
          rank: i + 1,
          self: r.self === true || r.openid === 'self',
        }));
        this.view.renderRank(
          'friend',
          entries,
          `好友 ${entries.length} 人 · ${this.openData.mode === 'wx' ? '开放数据域' : 'Mock'}`,
          '好友榜展示无尽最佳（wxgame.score）；每日成绩在 daily 字段，子域单独解析',
        );
      } catch (err) {
        console.warn('[rank] 好友榜加载失败', err);
        if (this.rankTab !== 'friend') return;
        // 超时 / 子域异常都要有明确错误态，不能停在“加载中…”或假空榜
        this.view.renderRank('friend', [], '加载失败', openDataErrorText(err));
      }
      return;
    }

    // 每日 Top100：按当前小时请求快照；同版本优先读本地缓存（最多滞后 1 小时）
    const now = new Date();
    const ver = rankVerFor(this.daily.dateKey, now.getHours());
    let snap: RankSnapshot | null = null;
    const cacheKey = `hop.rank.${ver}`;
    const cached = this.platform.getStorage(cacheKey);
    if (cached) {
      try {
        snap = JSON.parse(cached) as RankSnapshot;
      } catch {
        snap = null;
      }
    }
    if (!snap) {
      try {
        const cfg = await this.platform.fetchConfig(ver);
        snap = cfg.rank ?? null;
        if (snap) this.platform.setStorage(cacheKey, JSON.stringify(snap));
      } catch (err) {
        console.warn('[rank] 拉取快照失败', err);
      }
    }
    this.rankSnapshot = snap;
    if (!snap) {
      this.view.renderRank(
        'daily',
        this.withSelf([], this.ownDailyScore(), this.lastRun?.layers ?? 0, this.lastRun?.perfects ?? 0),
        '离线',
        '暂无榜单数据',
      );
      return;
    }
    const board = this.withSelf(snap.board, this.ownDailyScore(), this.lastRun?.layers ?? 0, this.lastRun?.perfects ?? 0);
    this.view.renderRank(
      'daily',
      board,
      `${snap.ver} · 共 ${board.length} 人`,
      '每小时快照（最多滞后 1 小时）；自己的成绩已乐观插入并高亮',
    );
  }

  // —— 高光战绩卡 ——

  private drawCurrentCard(): void {
    if (!this.lastCardRun) return;
    drawCard(this.view.getCardCanvas(), {
      ...this.lastCardRun,
      theme: this.lastCardTheme,
      modeLabel: '今日挑战',
      dateKey: this.daily.dateKey,
      seedHex: seedHex(this.daily.seed),
      algoVer: String(this.daily.algoVer),
      isBest: this.lastCardIsBest,
      quip: this.quips[this.quipIdx] ?? '每日同种子，同一天全服一张图',
      title: pickTitle(this.lastCardRun),
      planets: this.tables.planets.map((p) => ({
        id: p.id,
        name: p.name,
        from: p.from,
        themeColor: p.themeColor,
      })),
    });
  }

  openCard(): void {
    if (!this.lastCardRun) return;
    this.quips = pickQuips(this.lastCardRun, this.profile.bestLayers);
    if (this.quipIdx >= this.quips.length) this.quipIdx = 0;
    this.drawCurrentCard();
    this.view.showCard();
    this.sfx.tap();
  }

  shuffleQuip(): void {
    if (!this.quips.length) return;
    this.quipIdx = (this.quipIdx + 1) % this.quips.length;
    this.drawCurrentCard();
    this.sfx.tap();
  }

  saveCard(): void {
    if (!this.lastCardRun) return;
    this.view.saveCard(`hop-planet-${this.daily.dateKey}-${this.lastCardRun.score}.png`);
  }

  closeCard(): void {
    this.view.hideCard();
  }

  // —— 每帧提示：新手建议毫秒 / 引导 / 易碎警告 ——

  private updateHints(): void {
    const s = this.session.snapshot();
    if (!this.running || s.phase === 'GAMEOVER') {
      this.view.hideGuide();
      this.view.setChargeHint('按住蓄力 · 松手起跳');
      return;
    }

    if (!this.profile.data.guideDone) {
      if (s.layer <= 3 && s.phase !== 'FALLING') {
        this.view.showGuide(
          s.phase === 'CHARGING' ? `蓄力 ${Math.round(s.chargeMs)}ms · 松手起跳` : '按住屏幕蓄力，松手起跳',
        );
      } else {
        this.view.hideGuide();
      }
    } else {
      this.view.hideGuide();
    }

    const next = this.session.nextLayer;
    let text = '按住蓄力 · 松手起跳';
    let warn = false;
    if (s.fragileRemainMs !== null) {
      text = '易碎！快跳';
      warn = s.fragileRemainMs < 300;
    } else if (s.phase === 'LANDING_LOCK') {
      text = '打滑锁定…';
    } else if (this.profile.data.runs < 3 && next && (s.phase === 'IDLE' || s.phase === 'CHARGING')) {
      const planet = this.tables.planetFor(next.i);
      const pbQ = Math.round((this.tables.num('PERFECT_BAND_PX') * 1000 * next.perfectBandMulMilli) / 1000);
      const tNeed = this.session.chargeTable.chargeMsForDistanceQ(next.gapQ, planet.airtimeMulMilli);
      const tLo = this.session.chargeTable.chargeMsForDistanceQ(next.gapQ - pbQ, planet.airtimeMulMilli);
      const tHi = this.session.chargeTable.chargeMsForDistanceQ(next.gapQ + pbQ, planet.airtimeMulMilli);
      const half = Math.max(8, Math.round((tHi - tLo) / 2));
      if (s.phase === 'CHARGING') {
        const diff = Math.round(s.chargeMs - tNeed);
        text = diff >= 0 ? `已超出完美点 +${diff}ms` : `再按 ${-diff}ms 到完美点`;
        warn = Math.abs(diff) > 120;
      } else {
        text = `建议松手 ≈ ${Math.round(tNeed)}ms（完美 ±${half}ms 内）`;
      }
    } else if (s.phase === 'CHARGING') {
      text = `蓄力 ${Math.round(s.chargeMs)}ms`;
    }
    this.view.setChargeHint(text, warn);
  }

  // —— 调试 / 验收钩子（仅 DEV 由 entry 暴露） ——

  setBest(v: number): void {
    this.profile.data.best = v;
    this.profile.save();
    this.refreshHomeMeta();
  }

  getFeatures(): Features {
    return this.features;
  }

  getLastRun(): RunResult | null {
    return this.lastRun;
  }

  getDoubleUsed(): boolean {
    return this.doubleUsed;
  }

  getRankSnapshot(): RankSnapshot | null {
    return this.rankSnapshot;
  }

  getSubResult(): SubpackageLoadResult | null {
    return this.subResult;
  }

  getUid(): string {
    return this.myUid;
  }

  getRankTab(): 'friend' | 'daily' {
    return this.rankTab;
  }

  /** 供视图渲染用：当前关卡图层（调试文案） */
  layerInfo(layer: Layer): string {
    return `${Math.round(layer.widthQ / 1000)}px ${layer.type}`;
  }
}
