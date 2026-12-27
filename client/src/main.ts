/**
 * 入口：装配 配置 / 平台 / 存档 / 会话 / 渲染 / 输入 / HUD
 *
 * 分层与 Cocos 版一一对应（技术方案 §2）：
 *   core/     纯逻辑（shared 真源，可被云函数复用）
 *   platform/ IPlatform（Mock / Wx）
 *   game/     会话、状态机、相机、渲染、程序化音效
 *   ui/       HUD / 战绩卡
 *
 * W3b 按《用户喜爱度功能规划 v0.1》补齐：今日星球卡、6 星球点亮、新手引导、
 * 连击里程碑高光、失败归因、高光战绩卡（下载）、暂停/切后台、本地存档。
 * 判定与计分（含里程碑 +50）保持 W3 验收口径不变。
 */

import './styles.css';
import { getTables, bundleFromServerTables } from './core/tables';
import { dateKeyCN, deriveSeed, seedHex } from './core/rng';
import { canOfferRevive } from './core/revive';
import { mergeSelfRank, rankVerFor } from './core/rank';
import { FrameWindow } from './core/perf';
import { Profile } from './core/profile';
import { isMilestone, nextMilestone } from './core/milestones';
import { ACHIEVEMENTS, ROLES, THEMES, THEME_COLORS, rewardText } from './core/catalog';
import { createPlatform } from './platform/createPlatform';
import type {
  AdVerifyResult,
  DailyInfo,
  Features,
  RankEntry,
  RankSnapshot,
  ServerProfile,
} from './platform/IPlatform';
import { createOpenDataBridge, type OpenDataBridge } from './platform/openData';
import { loadSubpackage, type SubpackageLoadResult } from './platform/subpackage';
import { RewardedAdService } from './platform/ads';
import { GameSession, type RunResult } from './game/GameSession';
import { CameraRig } from './game/CameraRig';
import { IsoRenderer } from './game/IsoRenderer';
import { Sfx } from './game/Sfx';
import { Hud } from './ui/Hud';
import { MetaUI } from './ui/Meta';
import { drawCard, pickComfort, pickQuips, pickTitle, type CardRun } from './ui/Card';
import { AD_FALLBACK } from '../../shared/adPolicy.js';

/** 复活弹窗倒计时（策划 v0.4 §4.5：3 秒未选择自动放弃） */
const REVIVE_SECONDS = 3;

async function boot(): Promise<void> {
  const bootStart = performance.now();
  const platform = await createPlatform();

  // W4：login → config 都走真实接口；失败才退回离线数据（保底可玩）
  let daily: DailyInfo;
  let serverProfile: ServerProfile | null = null;
  // W5：广告默认关闭（服务端 features.adEnabled，缺省 false → 不弹广告、不发广告奖励）
  let features: Features = { adEnabled: false, adFallback: AD_FALLBACK };
  let myUid = '';
  try {
    const auth = await platform.login();
    if (auth.code !== 0 || !auth.daily) throw new Error(`login ${auth.code} ${auth.message ?? ''}`);
    const cfg = await platform.fetchConfig();
    if (cfg.code !== 0) throw new Error(`config ${cfg.code} ${cfg.message ?? ''}`);
    if (cfg.tables && Object.keys(cfg.tables).length > 0) {
      getTables(bundleFromServerTables(cfg.tables));
    }
    daily = cfg.daily ?? auth.daily;
    serverProfile = auth.profile ?? null;
    features = cfg.features ?? auth.features ?? features;
    myUid = auth.uid ?? '';
  } catch (err) {
    console.warn('[boot] 服务端不可用，使用离线 seed（成绩不上传）', err);
    daily = {
      dateKey: dateKeyCN(),
      algoVer: 1,
      seed: deriveSeed(dateKeyCN(), 1, 'HOP_PLANET_W4_OFFLINE_SALT'),
      used: 0,
      limit: 3,
      left: 3,
      local: true,
    };
  }

  const tables = getTables();
  const profile = new Profile(
    {
      get: (k) => platform.getStorage(k),
      set: (k, v) => platform.setStorage(k, v),
    },
    daily.dateKey,
  );
  if (serverProfile) profile.hydrateFromServer(serverProfile);
  // W6 远程开关：维护中只提示；关闭商店/每日榜则隐藏入口（§12.2）
  const flags = features.flags;
  document.getElementById('btn-shop')?.classList.toggle('hidden', flags?.shopEnabled === false);
  document.getElementById('btn-rank')?.classList.toggle('hidden', flags?.rankDaily === false);
  if (!daily.local) profile.syncDaily(daily.dateKey, daily.used, daily.limit);

  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const renderer = new IsoRenderer(canvas, tables);
  // W6：最近 600 帧（约 10s@60fps）的性能窗口
  const perfWindow = new FrameWindow(600);
  const camera = new CameraRig();
  const sfx = new Sfx(tables);
  sfx.setEnabled(profile.sfx);
  renderer.setRole(profile.role);
  renderer.setTheme(THEME_COLORS[profile.theme] ?? null);

  // W5：广告服务（默认关闭；打开后先拉激励视频再走 adVerify）+ 开放数据域 + 分包
  const ads = new RewardedAdService();
  ads.setEnabled(features.adEnabled === true);
  const openData: OpenDataBridge = createOpenDataBridge();

  let running = false;
  let recorded = false;
  let submitted = false;
  let runBestBefore = profile.best;
  let hitStopMs = 0;
  let chargeToneOn = false;
  /** 本局 runId：复活 / 双倍 / 成绩提交共用，服务端据此做幂等与重放拒绝 */
  let currentRunId = '';
  /** 最近一局结果（双倍金币与乐观插入榜单用） */
  let lastRun: RunResult | null = null;
  let doubleUsed = false;
  let subResult: SubpackageLoadResult | null = null;
  let rankTab: 'friend' | 'daily' = 'daily';
  let rankSnapshot: RankSnapshot | null = null;

  /** 待处理的复活弹窗（3 秒内未选择 → 结算） */
  let pendingRevive: { result: RunResult } | null = null;
  let reviveCountdown = 0;

  /** 最近一局的高光卡数据 */
  let lastCardRun: CardRun | null = null;
  let lastCardTheme = '#3FBF8F';
  let lastCardIsBest = false;
  let quips: string[] = [];
  let quipIdx = 0;

  const hud = new Hud(tables, {
    onStart: () => {
      void startRun();
    },
    onRestart: () => {
      void startRun();
    },
    onPause: () => pauseGame(),
    onResume: () => {
      session.resume();
      hud.hidePause();
    },
    onHome: () => goHome(),
    onRevive: () => {
      void doRevive();
    },
    onReviveSkip: () => closeReviveToResult(),
    onToggleSound: () => {
      sfx.unlock();
      const on = sfx.toggle();
      profile.sfx = on;
      hud.setSoundOn(on);
      if (on) sfx.tap();
    },
    onToggleHaptic: () => {
      profile.haptic = !profile.haptic;
      hud.setHapticOn(profile.haptic);
      if (profile.haptic) buzz(2);
    },
    onShareCard: () => openCard(),
    onShuffleQuip: () => {
      if (!quips.length) return;
      quipIdx = (quipIdx + 1) % quips.length;
      drawCurrentCard();
      sfx.tap();
    },
    onSaveCard: () => saveCard(),
    onCloseCard: () => hud.hideCard(),
    onDouble: () => {
      void doDouble();
    },
    onAdRetry: () => {
      void doAdRetry();
    },
    onOpenShop: () => {
      void openShop();
    },
    onOpenRank: () => {
      void openRank('daily');
    },
    onExtraAttempt: () => {
      void doExtraAttempt();
    },
    onDismissNoDaily: () => hud.hideNoDaily(),
  });

  // W5 面板：商店 / 排行榜（DOM 在 index.html，逻辑与对局 HUD 分开）
  const meta = new MetaUI({
    onBuyRole: (id) => {
      void buyRole(id);
    },
    onEquipRole: (id) => {
      void equipRole(id);
    },
    onPickTheme: (id) => pickTheme(id),
    onCloseShop: () => meta.hideShop(),
    onTab: (tab) => {
      void renderRank(tab);
    },
    onCloseRank: () => meta.hideRank(),
  });

  const session = new GameSession(tables, daily.seed, {
    onJudge: (res, layer) => {
      hud.flashJudge(res, layer);
      // 4 档独立视觉（PERFECT 星芒 / SAFE 白环 / RISKY 红闪 / SNAPPED 磁吸环 + 抖动）
      renderer.addJudgeFx(res.type, layer.xQ, layer.yQ, res.errQ, layer.dirDeg);
      // PERFECT 时连击音高按 tb_combo 升调，8 段封顶
      const comboForSfx = res.type === 'PERFECT' ? session.score.combo + 1 : session.score.combo;
      sfx.judge(res.type, comboForSfx);
      if (res.type === 'PERFECT') {
        camera.shake(4, 150);
        buzz(1);
      } else if (res.type === 'RISKY') {
        camera.shake(2, 110);
        buzz(1);
      } else if (res.type === 'SNAPPED') {
        camera.shake(3, 140);
      } else if (res.type === 'MISS') {
        camera.shake(9, 300);
        buzz(3);
      }
    },
    onJump: (chargeMs) => {
      sfx.stopCharge();
      chargeToneOn = false;
      sfx.jump(session.chargeTable.powerMilli(chargeMs) / 1000);
    },
    onLand: (layer) => {
      renderer.addRing(layer.xQ, layer.yQ, 'rgba(255,255,255,0.4)', 110, 320);
      if (layer.type === 'milestone') {
        hud.toast('里程碑平台 +50 分');
        camera.shake(3, 180);
        sfx.milestone();
      }

      // 连击里程碑高光（规划 §4.2：5/10/20/30/50 连，只加表现不改计分）
      if (isMilestone(session.score.combo)) {
        const combo = session.score.combo;
        hud.showMilestone(combo, `×${(session.score.multiplierMilli() / 1000).toFixed(1)}`);
        camera.shake(9, 320);
        sfx.milestone();
        buzz(3);
        hitStopMs = 140;
      }

      // 首次 Perfect 的强反馈 + 收起新手引导（规划 §4.1）
      if (session.score.perfects === 1 && !profile.data.guideDone) {
        profile.takeFirstPerfect();
        profile.markGuideDone();
        hud.hideGuide();
        hud.toast('Perfect！这就是完美落点');
      }
    },
    onPlanetChange: (planet) => {
      hud.toast(`${planet.name} · 规则变化`);
      camera.shake(5, 340);
    },
    onFragileTimeout: () => {
      sfx.fragileCrack();
      hud.toast('易碎平台碎了');
    },
    onDeadzone: () => hud.toast('轻点无效（<30ms）'),
    onGameOver: (result) => handleGameOver(result),
  });

  function buzz(ms: number): void {
    if (profile.haptic) platform.vibrate(ms);
  }

  function pauseSub(): string {
    const s = session.snapshot();
    return `第 ${s.layer} 层 · ${s.score} 分 · 切后台会自动暂停`;
  }

  function pauseGame(): void {
    if (!running || session.phase === 'GAMEOVER') return;
    session.pause();
    hud.showPause(pauseSub());
  }

  function refreshHomeMeta(): void {
    hud.setHomeMeta({
      dateKey: daily.dateKey,
      seedHex: seedHex(daily.seed),
      best: profile.best,
      left: profile.dailyLeft(),
      countdown: Profile.countdownToNextDay(),
      bestLayers: profile.bestLayers,
      bestCombo: profile.bestCombo,
      runs: profile.data.runs,
      planets: profile.planets(
        tables.planets.map((p) => ({
          id: p.id,
          name: p.name,
          from: p.from,
          themeColor: p.themeColor,
        })),
      ),
    });
    hud.setHomeCoin(profile.coin);
    // 次数用尽时才露出 +1 入口；文案随广告开关切换（默认走免费/金币兜底）
    const rule = features.adFallback?.dailyRetry ?? AD_FALLBACK.dailyRetry;
    hud.setAdRetry(
      profile.dailyLeft() <= 0,
      ads.adEnabled ? '看广告 挑战次数 +1' : `挑战次数 +1（免费 1 次/日，或 ◈${rule.coinCost}）`,
    );
  }

  /** 关闭复活弹窗（放弃 / 倒计时结束 / 重开） */
  function clearRevive(): void {
    if (reviveCountdown) {
      window.clearInterval(reviveCountdown);
      reviveCountdown = 0;
    }
    pendingRevive = null;
    hud.hideRevive();
  }

  function closeReviveToResult(): void {
    if (!pendingRevive) return;
    const { result } = pendingRevive;
    clearRevive();
    finalizeResult(result);
  }

  /** 分数 ≥ 个人最高 80% 才弹（best=0 与已复活过都不弹，见 core/revive.ts） */
  function beginReviveOffer(result: RunResult): void {
    pendingRevive = { result };
    let seconds = REVIVE_SECONDS;
    hud.showRevive(result.score, result.layers, profile.best);
    hud.setReviveCountdown(seconds);
    platform.track('revive_offer', {
      layer: result.layers,
      score: result.score,
      best_score: profile.best,
      eligible: 1,
      ticket_available: 0,
    });
    if (reviveCountdown) window.clearInterval(reviveCountdown);
    reviveCountdown = window.setInterval(() => {
      seconds -= 1;
      hud.setReviveCountdown(seconds);
      if (seconds <= 0) closeReviveToResult();
    }, 1000);
  }

  async function doRevive(): Promise<void> {
    const pending = pendingRevive;
    if (!pending) return;
    const { result } = pending;
    platform.track('revive_click', { layer: result.layers, score: result.score, cost_type: ads.adEnabled ? 'ad' : 'free' });

    // 服务端复核复活门槛（4005 静默拒绝）+ 每局一次（runId 重放被拒 4003）
    const ad = await requestAdReward('revive', { runScore: result.score, runId: currentRunId });
    if (ad.code === 4005) {
      hud.toast('本局分数未达复活门槛');
      closeReviveToResult();
      return;
    }
    if (ad.code === 4003) {
      hud.toast('本局已复活过');
      closeReviveToResult();
      return;
    }
    if (ad.code === 3005 || ad.code === 2004) {
      hud.toast(ad.code === 2004 ? '金币不足，无法复活' : '今日复活额度已用完');
      closeReviveToResult();
      return;
    }
    if (ad.code !== 0) {
      hud.toast(ad.message ?? '复活校验失败，请稍后再试');
      closeReviveToResult();
      return;
    }
    if (ad.channel === 'free' || ad.channel === 'coin') {
      hud.toast(ad.channel === 'free' ? '免费复活（今日 1 次）' : `消耗 ${ad.coinCost ?? 0} 金币复活`);
    }
    if (ad.save) profile.applyCoin(ad.save.coin, ad.save.coinToday);

    clearRevive();
    if (!session.revive()) {
      finalizeResult(result);
      return;
    }
    running = true;
    camera.snapTo(session.playerXQ, session.playerYQ);
    hud.toast('复活成功 · 连击归 1');
    platform.track('revive_result', {
      success: 1,
      cost_type: ad.channel ?? 'free',
      layer: result.layers,
      ticket_used_today: 0,
    });
    sfx.milestone();
  }

  function handleGameOver(result: RunResult): void {
    running = false;
    platform.track('game_over', {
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
    sfx.gameOver();

    // 成绩提交放到 finalizeResult（复活后才是完整一局，trace 才完整）
    const gate = canOfferRevive({ score: result.score, best: profile.best, revived: result.revived });
    if (gate.eligible) beginReviveOffer(result);
    else finalizeResult(result);
  }

  /** 归因 HTML（本地字符串，不含用户输入） */
  function buildAttrHtml(result: RunResult): string {
    const m = result.missInfo;
    if (!m) return '';
    if (m.kind === 'fragile_timeout') {
      const nextQ = m.nextGapQ ?? 0;
      const nextPlanet = tables.planetFor(result.layers + 1);
      const needMs = nextQ > 0 ? session.chargeTable.chargeMsForDistanceQ(nextQ, nextPlanet.airtimeMulMilli) : 0;
      return (
        `<span class="k">死因</span> 易碎平台碎裂 <b>${m.limitMs ?? 0}ms</b> 内没起跳<br>` +
        `<span class="k">下一跳</span> gap ${Math.round(nextQ / 1000)}px，约需 <b>${Math.round(needMs)}ms</b> 蓄力 + 150ms 反应`
      );
    }
    const sign = m.errQ >= 0 ? '+' : '';
    const overTxt =
      m.overQ <= 500
        ? '落点压在平台边缘外一点点'
        : `落到平台外 <b>${(m.overQ / 1000).toFixed(1)}px</b>`;
    return (
      `<span class="k">落点偏差</span> <b>${sign}${(m.errQ / 1000).toFixed(1)}px</b>（平台半宽 ${(m.hwQ / 1000).toFixed(0)}px）<br>` +
      `<span class="k">判定</span> ${overTxt} · 本跳蓄力 <b>${Math.round(m.chargeMs)}ms</b>`
    );
  }

  /** 结算只落一次：记录存档、生成归因/鼓励/下一目标，并刷新首页 */
  function finalizeResult(result: RunResult): void {
    lastRun = result;
    const planet = tables.planetFor(result.layers);
    const maxMult =
      result.maxCombo > 0
        ? tables.combo[Math.min(result.maxCombo, tables.combo.length) - 1].multiplierMilli / 1000
        : 1;
    const prevBest = profile.best;
    const isNewBest = result.score > runBestBefore;
    if (!recorded) {
      profile.record({
        score: result.score,
        layers: result.layers,
        perfects: result.perfects,
        combo: result.maxCombo,
      });
      recorded = true;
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
    lastCardRun = cardRun;
    lastCardTheme = planet.themeColor;
    lastCardIsBest = isNewBest;
    quips = pickQuips(cardRun, profile.bestLayers);
    quipIdx = 0;

    const nm = nextMilestone(result.maxCombo);
    const dailyText =
      prevBest <= 0
        ? '今天的第一个成绩，已记为今日最佳'
        : result.score > prevBest
          ? `超过之前的今日最佳 ${prevBest} 分，新的今日最佳 ${profile.best} 分`
          : `距今日最佳还差 ${prevBest - result.score + 1} 分`;
    hud.showResult(result, profile.best, isNewBest, {
      attrHtml: buildAttrHtml(result),
      comfort: pickComfort(cardRun),
      nextText: nm
        ? `距下一个连击里程碑（${nm.next} 连）还差 ${nm.need} 个 Perfect`
        : '已拿下最高里程碑 50 连',
      dailyText,
      dailyBeat: prevBest <= 0 || result.score > prevBest,
    });
    sfx.result(isNewBest);
    refreshHomeMeta();
    doubleUsed = false;
    refreshDoubleButton();

    // 一局只提交一次：复活后 result 已包含完整 trace / revives
    if (!submitted) {
      submitted = true;
      void submitRun(result);
      void saveProfile();
    }
  }

  /** 生成 runId（服务端用于幂等与 1% 抽检） */
  function newRunId(): string {
    return `r_${daily.dateKey}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }

  function makeNonce(): string {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  /** 成绩提交：服务端按 trace 重放，分数一致才入榜/发币 */
  async function submitRun(result: RunResult): Promise<void> {
    try {
      const res = await platform.submitScore({
        mode: 'daily',
        runId: currentRunId || newRunId(),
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
          profile.applyServerSave({
            bestScore: res.best,
            bestLayers: res.bestLayers ?? profile.bestLayers,
          });
        }
        if (res.daily) profile.syncDaily(daily.dateKey, res.daily.used, res.daily.limit);
        if (res.coinBalance !== undefined) profile.applyCoin(res.coinBalance, res.coinToday ?? profile.coinToday);
        if (res.coinEarned > 0) hud.toast(`金币 +${res.coinEarned}`);
        const ach = res.achievements ?? [];
        if (ach.length > 0) {
          // 成就金币由服务端判发（同一 bestLayers 只发一次），这里只提示
          const text = ach
            .map((a) =>
              a.rewardType === 'coin' ? `${a.name} 金币+${a.coin}` : `${a.name} 解锁主题`,
            )
            .join(' · ');
          hud.toast(`成就达成：${text}`);
          if (res.themeUnlocked?.length) {
            profile.applyServerSave({
              bestScore: profile.best,
              bestLayers: profile.bestLayers,
              themeUnlocked: res.themeUnlocked,
            });
            renderer.setTheme(THEME_COLORS[profile.theme] ?? null);
          }
        }
        // 好友榜上报（真实微信：wx.setUserCloudStorage，由子域读取）
        void openData.setMyRecord({
          score: profile.best,
          dailyScore: result.score,
          dateKey: daily.dateKey,
        });
      } else if (res.code === 4006 || res.code === 4007) {
        // 回放不一致：本地成绩作废，不提示具体原因（避免暴露校验细节）
        console.warn('[scoreSubmit] 回放校验拒绝', res.code, res.replayReason);
      }
      refreshHomeMeta();
      refreshShop();
    } catch (err) {
      console.warn('[scoreSubmit] 网络失败，成绩仅本地', err);
    }
  }

  /** 存档合并：bestLayers 以服务端返回为准 */
  async function saveProfile(): Promise<void> {
    try {
      const res = await platform.save({
        op: 'merge',
        patch: {
          bestScore: profile.best,
          bestLayers: profile.bestLayers,
          bestCombo: profile.bestCombo,
        },
      });
      if (res.code === 0 && res.serverAuthoritative) {
        profile.applyServerSave({
          bestScore: res.serverAuthoritative.bestScore,
          bestLayers: res.serverAuthoritative.bestLayers,
        });
        refreshHomeMeta();
      }
    } catch (err) {
      console.warn('[save] 网络失败，存档仅本地', err);
    }
  }

  // —— W5：广告兜底 / 双倍 / 加次数 ——

  function channelLabel(channel: string | undefined, cost = 0): string {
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
  async function requestAdReward(
    scene: 'revive' | 'double' | 'dailyRetry',
    extra: { runScore?: number; runId?: string; runCoin?: number } = {},
  ): Promise<AdVerifyResult> {
    let channel: 'ad' | 'auto' = 'auto';
    if (ads.adEnabled) {
      const shown = await ads.show(scene);
      channel = shown.ok ? 'ad' : 'auto';
      if (!shown.ok && shown.reason === 'cancelled') hud.toast('广告未看完，改走免费/金币');
    }
    try {
      return await platform.adVerify({ scene, nonce: makeNonce(), channel, ...extra });
    } catch (err) {
      console.warn('[adVerify] 网络失败', err);
      return { code: -1, message: '网络异常，请稍后再试' };
    }
  }

  /** 结算页双倍按钮：文案随开关切换，成功后置灰 */
  function refreshDoubleButton(): void {
    const coin = lastRun?.coin ?? 0;
    if (!lastRun) {
      hud.setDoubleState('', false);
      return;
    }
    if (doubleUsed) {
      hud.setDoubleState('本局双倍已领取', false);
      return;
    }
    if (coin <= 0) {
      hud.setDoubleState('本局没有可得金币', false);
      return;
    }
    const rule = features.adFallback?.double ?? AD_FALLBACK.double;
    const label = ads.adEnabled
      ? `看广告，本局金币 ×2（+${coin}）`
      : `本局金币 ×2（今日免费 1 次，或 ◈${rule.coinCost}）`;
    hud.setDoubleState(label, true);
  }

  async function doDouble(): Promise<void> {
    if (!lastRun || doubleUsed) return;
    doubleUsed = true;
    hud.setDoubleState('双倍处理中…', false);
    const res = await requestAdReward('double', { runId: currentRunId, runCoin: lastRun.coin });
    if (res.code === 0) {
      if (res.save) profile.applyCoin(res.save.coin, res.save.coinToday);
      hud.setDoubleState(
        `双倍到账 +${res.coinGranted ?? 0}（${channelLabel(res.channel, res.coinCost)}）`,
        false,
      );
      hud.toast(`金币 +${res.coinGranted ?? 0}`);
      sfx.milestone();
      refreshHomeMeta();
    } else {
      doubleUsed = false;
      const msg =
        res.code === 2004
          ? '金币不足'
          : res.code === 4003
            ? '本局双倍已领取'
            : res.code === 3005
              ? '今日双倍额度已用完'
              : (res.message ?? '双倍失败');
      hud.setDoubleState(msg, true);
      hud.toast(msg);
    }
  }

  async function doAdRetry(): Promise<void> {
    const res = await requestAdReward('dailyRetry', {});
    if (res.code === 0 && res.daily) {
      profile.syncDaily(daily.dateKey, res.daily.used, res.daily.limit);
      daily = { ...daily, used: res.daily.used, limit: res.daily.limit, left: res.daily.left };
      hud.toast(`挑战次数 +1（${channelLabel(res.channel, res.coinCost)}）`);
      refreshHomeMeta();
      return;
    }
    hud.toast(
      res.code === 4009
        ? '今日加次数已用尽（最多 2 次）'
        : res.code === 2004
          ? '金币不足'
          : (res.message ?? '加次数失败'),
    );
  }

  /** 次数弹窗里的「加 1 次」：与首页 +1 同一条兜底链路（默认不发广告奖励） */
  async function doExtraAttempt(): Promise<void> {
    hud.setNoDailyBusy(true);
    hud.setNoDailyTip('');
    const res = await requestAdReward('dailyRetry', {});
    hud.setNoDailyBusy(false);
    if (res.code === 0 && res.daily) {
      profile.syncDaily(daily.dateKey, res.daily.used, res.daily.limit);
      daily = { ...daily, used: res.daily.used, limit: res.daily.limit, left: res.daily.left };
      hud.hideNoDaily();
      hud.toast(`挑战次数 +1（${channelLabel(res.channel, res.coinCost)}），可以开始了`);
      refreshHomeMeta();
      return;
    }
    // 失败必须在弹窗内说明原因，不允许静默
    const msg =
      res.code === 2004 || res.code === 3005
        ? '金币不足'
        : res.code === 4009
          ? '今日加次数已用尽（最多 2 次）'
          : (res.message ?? '加次数失败，请稍后再试');
    hud.setNoDailyTip(msg);
    if (msg === '金币不足') hud.toast('金币不足');
  }

  // —— W5：商店 / 成就 / 主题 ——

  function refreshShop(): void {
    if (!meta.shopOpen) return;
    meta.renderShop({
      coin: profile.coin,
      roles: ROLES.map((r) => ({
        id: r.id,
        name: r.name,
        price: r.price,
        desc: r.desc,
        owned: profile.hasRole(r.id),
        equipped: profile.role === r.id,
      })),
      themes: THEMES.map((t) => ({
        id: t.id,
        name: t.name,
        needLayers: t.needLayers,
        desc: t.desc,
        unlocked: profile.hasTheme(t.id),
        active: profile.theme === t.id,
        color: THEME_COLORS[t.id] ?? '#3FBF8F',
      })),
      achievements: ACHIEVEMENTS.map((a) => ({
        ...a,
        claimed: profile.claimedAchievements.includes(a.id),
        reached: profile.bestLayers >= a.threshold,
        rewardText: rewardText(a),
      })),
      subText: subResult
        ? `分包 sub_theme：${subResult.mode === 'wx' ? '微信' : 'Mock'} 加载 ${subResult.totalMs.toFixed(0)}ms · ` +
          `最大单帧 ${subResult.maxBlockMs.toFixed(1)}ms · ${subResult.chunks} 块`
        : '分包：未加载',
    });
  }

  async function openShop(): Promise<void> {
    if (features.flags?.shopEnabled === false) {
      hud.toast('商店暂未开放');
      return;
    }
    // 分包加载（真实 wx.loadSubpackage / 容器内 Mock）：打开商店时懒加载，避免首屏卡顿
    if (!subResult) {
      const pendingText = '分包加载中…';
      meta.renderShop({
        coin: profile.coin,
        roles: [],
        themes: [],
        achievements: [],
        subText: pendingText,
      });
      meta.showShop();
      try {
        subResult = await loadSubpackage('sub_theme', {
          onProgress: (p) => {
            const node = document.getElementById('shop-sub');
            if (node) node.textContent = `分包加载中 ${p}%…`;
          },
        });
      } catch (err) {
        console.warn('[subpackage] 加载失败，使用主包兜底资源', err);
        subResult = { name: 'sub_theme', mode: 'mock', chunks: 0, totalMs: 0, maxBlockMs: 0, progressEvents: 0 };
      }
    }
    refreshShop();
    meta.showShop();
    platform.track('shop_open', { sub_ms: Math.round(subResult?.totalMs ?? 0) });
  }

  async function buyRole(roleId: string): Promise<void> {
    try {
      const res = await platform.save({ op: 'buyRole', roleId });
      if (res.code === 0 && res.save) {
        profile.applyServerSave(res.save);
        renderer.setRole(profile.role);
        hud.toast(res.alreadyOwned ? '已拥有该角色' : `${res.item?.name ?? '角色'} 已解锁`);
        sfx.milestone();
      } else if (res.code === 2004) {
        hud.toast('金币不足');
      } else {
        hud.toast(res.message ?? '购买失败');
      }
      refreshShop();
      refreshHomeMeta();
    } catch (err) {
      console.warn('[shop] 购买失败', err);
      hud.toast('网络异常，购买失败');
    }
  }

  async function equipRole(roleId: string): Promise<void> {
    try {
      const res = await platform.save({ op: 'equipRole', roleId });
      if (res.code === 0 && res.save) {
        profile.applyServerSave(res.save);
        renderer.setRole(profile.role);
        hud.toast('已切换角色');
      } else {
        hud.toast(res.message ?? '切换失败');
      }
      refreshShop();
    } catch (err) {
      console.warn('[shop] 切换角色失败', err);
    }
  }

  function pickTheme(themeId: string): void {
    if (!profile.hasTheme(themeId)) {
      hud.toast('该主题尚未解锁');
      return;
    }
    profile.setTheme(themeId);
    renderer.setTheme(THEME_COLORS[themeId] ?? null);
    hud.toast('主题已切换');
    refreshShop();
  }

  // —— W5：排行榜（好友榜 / 每日 Top100 快照） ——

  /** 自身成绩乐观插入（服务端快照最多滞后 1 小时；实现见 core/rank.ts） */
  function withSelf(board: RankEntry[], score: number, layers: number, perfects: number): RankEntry[] {
    return mergeSelfRank(board, { uid: myUid, score, layers, perfects });
  }

  function ownDailyScore(): number {
    return Math.max(lastRun?.score ?? 0, 0);
  }

  async function openRank(tab: 'friend' | 'daily'): Promise<void> {
    if (features.flags?.rankDaily === false) {
      hud.toast('排行榜暂未开放');
      return;
    }
    meta.showRank();
    await renderRank(tab);
  }

  async function renderRank(tab: 'friend' | 'daily'): Promise<void> {
    rankTab = tab;
    meta.setTab(tab);
    meta.renderRank(tab, [], '加载中…', '');
    if (tab === 'friend') {
      const list = await openData.getFriendRecords();
      const entries: RankEntry[] = list.map((r, i) => ({
        uidHash: r.openid,
        nickname: r.nickname,
        score: r.score,
        layers: 0,
        perfects: 0,
        rank: i + 1,
        self: r.openid === 'self',
      }));
      meta.renderRank(
        'friend',
        entries,
        `好友 ${entries.length} 人 · ${openData.mode === 'wx' ? '开放数据域' : 'Mock'}`,
        '好友榜展示无尽最佳（wxgame.score）；每日成绩在 daily 字段，子域单独解析',
      );
      return;
    }

    // 每日 Top100：按当前小时请求快照；同版本优先读本地缓存（最多滞后 1 小时）
    const now = new Date();
    const ver = rankVerFor(daily.dateKey, now.getHours());
    let snap: RankSnapshot | null = null;
    const cacheKey = `hop.rank.${ver}`;
    const cached = platform.getStorage(cacheKey);
    if (cached) {
      try {
        snap = JSON.parse(cached) as RankSnapshot;
      } catch {
        snap = null;
      }
    }
    if (!snap) {
      try {
        const cfg = await platform.fetchConfig(ver);
        snap = cfg.rank ?? null;
        if (snap) platform.setStorage(cacheKey, JSON.stringify(snap));
      } catch (err) {
        console.warn('[rank] 拉取快照失败', err);
      }
    }
    rankSnapshot = snap;
    if (!snap) {
      meta.renderRank('daily', withSelf([], ownDailyScore(), lastRun?.layers ?? 0, lastRun?.perfects ?? 0), '离线', '暂无榜单数据');
      return;
    }
    const board = withSelf(snap.board, ownDailyScore(), lastRun?.layers ?? 0, lastRun?.perfects ?? 0);
    meta.renderRank(
      'daily',
      board,
      `${snap.ver} · 共 ${board.length} 人`,
      '每小时快照（最多滞后 1 小时）；自己的成绩已乐观插入并高亮',
    );
    void rankSnapshot;
  }

  function drawCurrentCard(): void {
    if (!lastCardRun) return;
    drawCard(hud.getCardCanvas(), {
      ...lastCardRun,
      theme: lastCardTheme,
      modeLabel: '今日挑战',
      dateKey: daily.dateKey,
      seedHex: seedHex(daily.seed),
      algoVer: String(daily.algoVer),
      isBest: lastCardIsBest,
      quip: quips[quipIdx] ?? '每日同种子，同一天全服一张图',
      title: pickTitle(lastCardRun),
      planets: tables.planets.map((p) => ({
        id: p.id,
        name: p.name,
        from: p.from,
        themeColor: p.themeColor,
      })),
    });
  }

  function openCard(): void {
    if (!lastCardRun) return;
    quips = pickQuips(lastCardRun, profile.bestLayers);
    if (quipIdx >= quips.length) quipIdx = 0;
    drawCurrentCard();
    hud.showCard();
    sfx.tap();
  }

  function saveCard(): void {
    if (!lastCardRun) return;
    try {
      const url = hud.getCardCanvas().toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `hop-planet-${daily.dateKey}-${lastCardRun.score}.png`;
      a.click();
      hud.toast('战绩卡已保存为 PNG');
    } catch {
      hud.toast('保存失败，可长按图片另存');
    }
  }

  async function startRun(): Promise<void> {
    if (features.flags?.maintenance) {
      hud.toast('服务器维护中，请稍后再试');
      return;
    }
    // 每日挑战次数由服务端扣减（login.dailyEnter），第 4 次返回 4001
    let enter: { code: number; daily?: DailyInfo; message?: string } | null = null;
    try {
      enter = await platform.enterDaily();
    } catch (err) {
      console.warn('[startRun] enterDaily 网络失败，按本地次数继续', err);
    }
    if (enter?.code === 4001) {
      // 次数用完不再 toast 静默：弹明确弹窗（每天 3 次 + 可加 1 次 + 两个出口）
      if (enter.daily) {
        daily = { ...daily, ...enter.daily };
        profile.syncDaily(daily.dateKey, daily.used, daily.limit);
      }
      refreshHomeMeta();
      hud.showNoDaily(daily.limit, daily.used);
      return;
    }
    if (enter?.code === 0 && enter.daily) {
      daily = { ...daily, ...enter.daily };
      profile.syncDaily(daily.dateKey, daily.used, daily.limit);
    } else if (daily.local) {
      profile.consumeDaily();
    }

    recorded = false;
    submitted = false;
    runBestBefore = profile.best;
    hitStopMs = 0;
    // 本局幂等键：复活 / 双倍 / 成绩提交共用（服务端据此拒绝重放）
    currentRunId = newRunId();
    lastRun = null;
    doubleUsed = false;
    session.start(daily.seed);
    running = true;
    sfx.unlock();
    sfx.setEnabled(profile.sfx);
    hud.setSoundOn(profile.sfx);
    hud.setHapticOn(profile.haptic);
    clearRevive();
    hud.hideNoDaily();
    hud.hideStart();
    hud.hideResult();
    hud.hidePause();
    hud.hideCard();
    hud.hideGuide();
    hud.setChargeHint('按住蓄力 · 松手起跳');
    const next = session.nextLayer;
    camera.snapTo(
      session.playerXQ + (next ? (next.xQ - session.playerXQ) * 0.35 : 0),
      session.playerYQ + (next ? (next.yQ - session.playerYQ) * 0.35 : 0),
    );
    refreshHomeMeta();
    platform.track('game_start', { mode: 'daily', seed: daily.seed });
  }

  function goHome(): void {
    running = false;
    clearRevive();
    sfx.stopCharge();
    chargeToneOn = false;
    hud.hidePause();
    hud.hideResult();
    hud.hideCard();
    hud.hideGuide();
    meta.hideShop();
    meta.hideRank();
    hud.hideNoDaily();
    hud.setDoubleState('', false);
    hud.showStart(daily.seed, daily.dateKey);
    refreshHomeMeta();
  }

  /** 每帧提示：新手建议毫秒 / 引导 / 易碎警告 */
  function updateHints(): void {
    const s = session.snapshot();
    if (!running || s.phase === 'GAMEOVER') {
      hud.hideGuide();
      hud.setChargeHint('按住蓄力 · 松手起跳');
      return;
    }

    if (!profile.data.guideDone) {
      if (s.layer <= 3 && s.phase !== 'FALLING') {
        hud.showGuide(
          s.phase === 'CHARGING' ? `蓄力 ${Math.round(s.chargeMs)}ms · 松手起跳` : '按住屏幕蓄力，松手起跳',
        );
      } else {
        hud.hideGuide();
      }
    } else {
      hud.hideGuide();
    }

    const next = session.nextLayer;
    let text = '按住蓄力 · 松手起跳';
    let warn = false;
    if (s.fragileRemainMs !== null) {
      text = '易碎！快跳';
      warn = s.fragileRemainMs < 300;
    } else if (s.phase === 'LANDING_LOCK') {
      text = '打滑锁定…';
    } else if (profile.data.runs < 3 && next && (s.phase === 'IDLE' || s.phase === 'CHARGING')) {
      const planet = tables.planetFor(next.i);
      const pbQ = Math.round((tables.num('PERFECT_BAND_PX') * 1000 * next.perfectBandMulMilli) / 1000);
      const tNeed = session.chargeTable.chargeMsForDistanceQ(next.gapQ, planet.airtimeMulMilli);
      const tLo = session.chargeTable.chargeMsForDistanceQ(next.gapQ - pbQ, planet.airtimeMulMilli);
      const tHi = session.chargeTable.chargeMsForDistanceQ(next.gapQ + pbQ, planet.airtimeMulMilli);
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
    hud.setChargeHint(text, warn);
  }

  hud.showStart(daily.seed, daily.dateKey);
  hud.setSoundOn(profile.sfx);
  hud.setHapticOn(profile.haptic);
  refreshHomeMeta();
  // 把本地旧存档推到服务端（bestLayers 由服务端 max 合并）
  if (!daily.local) void saveProfile();

  // 明日种子倒计时（1 秒粒度）
  window.setInterval(() => hud.setCountdown(Profile.countdownToNextDay()), 1000);

  // —— 输入：按下蓄力 / 松手起跳（对局中唯一交互）——
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sfx.unlock();
    if (!running || session.paused || session.phase === 'GAMEOVER') return;
    session.press();
  });
  const release = (e: Event) => {
    e.preventDefault();
    if (!running || session.paused) return;
    session.release();
    sfx.stopCharge();
    chargeToneOn = false;
  };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      sfx.unlock();
      if (running && !session.paused) session.press();
    } else if (e.key.toLowerCase() === 'd') {
      hud.toggleDebug();
    } else if (e.key.toLowerCase() === 'm') {
      sfx.unlock();
      const on = sfx.toggle();
      profile.sfx = on;
      hud.setSoundOn(on);
    } else if (e.key === 'Escape' && running) {
      if (session.paused) {
        session.resume();
        hud.hidePause();
      } else {
        pauseGame();
      }
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      session.release();
      sfx.stopCharge();
      chargeToneOn = false;
    }
  });

  // 切后台自动暂停（规划 §3.2：随时中断、随时回来）
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    if (running && !session.paused && session.phase !== 'GAMEOVER') {
      session.pause();
      hud.showPause(pauseSub());
      sfx.stopCharge();
      chargeToneOn = false;
    }
  });

  window.addEventListener('resize', () => renderer.resize());

  // 主循环：逻辑固定步长感由 dt 上限保证（切后台回来不会瞬移）
  let last = performance.now();
  const frame = (now: number): void => {
    const dt = Math.max(0, Math.min(50, now - last));
    last = now;
    perfWindow.push(dt);

    if (hitStopMs > 0) {
      hitStopMs = Math.max(0, hitStopMs - dt);
    } else if (running && !session.paused && session.phase !== 'GAMEOVER') {
      session.tick(dt);
    }

    // 蓄力长音与状态同步（力度听得见）
    if (running && session.phase === 'CHARGING') {
      if (!chargeToneOn) {
        sfx.startCharge();
        chargeToneOn = true;
      }
      sfx.updateCharge(session.chargeTable.powerMilli(session.charge.chargeMs) / 1000);
    } else if (chargeToneOn) {
      sfx.stopCharge();
      chargeToneOn = false;
    }

    updateHints();

    const next = session.nextLayer;
    const aimX = session.playerXQ + (next ? (next.xQ - session.playerXQ) * 0.35 : 0);
    const aimY = session.playerYQ + (next ? (next.yQ - session.playerYQ) * 0.35 : 0);
    camera.update(aimX, aimY, dt);

    renderer.draw(session, camera, dt);
    hud.update(session.snapshot(), session);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // 首屏可交互耗时（W2 验收项：≤ 2.5s；本地构建通常 < 100ms）
  const bootMs = performance.now() - bootStart;
  console.info(
    `[boot] 可交互耗时 ${bootMs.toFixed(1)}ms · seed ${seedHex(daily.seed)}${daily.local ? '（本地派生，待服务端下发）' : ''}`,
  );
  document.body.dataset.bootMs = bootMs.toFixed(1);
  document.body.dataset.ready = '1';

  // 仅开发环境暴露调试句柄，便于自动化验收（build 不会包含）
  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__hop = {
      session,
      platform,
      tables,
      profile,
      startRun,
      getBest: () => profile.best,
      setBest: (v: number) => {
        profile.data.best = v;
        profile.save();
        refreshHomeMeta();
      },
      canOfferRevive,
      sfx,
      // W5 验收钩子（仅 DEV）
      ads,
      openData,
      meta,
      openRank,
      openShop,
      doDouble,
      doAdRetry,
      buyRole,
      equipRole,
      pickTheme,
      withSelf,
      getFeatures: () => features,
      getLastRun: () => lastRun,
      getDoubleUsed: () => doubleUsed,
      getRankSnapshot: () => rankSnapshot,
      getSubResult: () => subResult,
      getUid: () => myUid,
      getRankTab: () => rankTab,
      // W6 性能钩子（仅 DEV）：帧率/帧时间 p95/DrawCall 峰值/JS 堆
      getPerf: () => ({
        ...perfWindow.summary(),
        drawCalls: renderer.getDrawCalls().frame,
        maxDrawCalls: renderer.getDrawCalls().max,
        heapBytes:
          (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0,
      }),
      getDrawSections: () => renderer.getDrawCalls(),
      resetPerf: () => {
        perfWindow.reset();
        renderer.resetDrawCallPeak();
      },
    };
  }
}

void boot();
