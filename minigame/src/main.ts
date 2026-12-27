/**
 * 微信小游戏入口（W7：Canvas UI / W7c：隐私授权）
 *
 * 只做平台装配：画布 / 安全区 / 触摸 / 生命周期 / 主循环；
 * 业务编排在 client/src/app/AppCore，界面在 minigame/src/ui/MiniView。
 * 本文件与 MiniView 均不引用 document / window / DOM 事件。
 *
 * 隐私：首次启动先画 Canvas 授权层，同意后才创建平台（登录/配置）与对局；
 * 同时接入 wx.onNeedPrivacyAuthorization / wx.requirePrivacyAuthorize /
 * wx.openPrivacyContract，与自定义弹窗共用同一份同意状态。
 */

import { AppCore } from '../../client/src/app/AppCore';
import { loadBoot } from '../../client/src/app/boot';
import { getTables } from '../../client/src/core/tables';
import { Profile } from '../../client/src/core/profile';
import { THEME_COLORS } from '../../client/src/core/catalog';
import { nowMs } from '../../client/src/core/env';
import { createOpenDataBridge } from '../../client/src/platform/openData';
import { RewardedAdService } from '../../client/src/platform/ads';
import { CameraRig } from '../../client/src/game/CameraRig';
import { IsoRenderer } from '../../client/src/game/IsoRenderer';
import { MiniSfx } from './audio/MiniSfx';
import type { InnerAudioLike } from './audio/types';
import { PrivacyConsent } from '../../client/src/legal/consent';
import type { LegalDocKey } from '../../client/src/legal/content';
import { MiniView } from './ui/MiniView';
import { createMiniPlatform, type MiniWx as MiniWxBase } from './platform';
import { getLastCloudInit } from './cloud';

interface SystemInfo {
  windowWidth: number;
  windowHeight: number;
  pixelRatio: number;
  safeArea?: { top: number; bottom: number };
}

interface PrivacyResolve {
  (res: { event: 'agree' | 'disagree'; buttonId?: string }): void;
}

interface MiniWx extends MiniWxBase {
  createCanvas(): {
    width: number;
    height: number;
    getContext(type: '2d'): CanvasRenderingContext2D;
  };
  getSystemInfoSync(): SystemInfo;
  onTouchStart(cb: (e: TouchEventLike) => void): void;
  onTouchMove(cb: (e: TouchEventLike) => void): void;
  onTouchEnd(cb: (e: TouchEventLike) => void): void;
  onTouchCancel(cb: () => void): void;
  onHide?(cb: () => void): void;
  onShow?(cb: () => void): void;
  /** 音频中断（来电 / 其他 App 抢占），基础库回调可选 */
  onAudioInterruptionBegin?(cb: () => void): void;
  onAudioInterruptionEnd?(cb: () => void): void;
  /** 音频能力探测（基础库 1.6.0+ / 2.19.0+） */
  createInnerAudioContext?(): InnerAudioLike;
  createWebAudioContext?(): unknown;
  canvasToTempFilePath?(opts: {
    canvas: unknown;
    success?: (res: { tempFilePath: string }) => void;
    fail?: (err: unknown) => void;
  }): void;
  saveImageToPhotosAlbum?(opts: { filePath: string; success?: () => void; fail?: (err: unknown) => void }): void;
  getPrivacySetting?(opts: {
    success?: (res: { needAuthorization: boolean }) => void;
    fail?: (err: unknown) => void;
  }): void;
  requirePrivacyAuthorize?(opts: { success?: () => void; fail?: (err: unknown) => void }): void;
  openPrivacyContract?(opts: { success?: () => void; fail?: (err: unknown) => void }): void;
  onNeedPrivacyAuthorization?(cb: (resolve: PrivacyResolve) => void): void;
}

interface TouchEventLike {
  touches?: { clientX: number; clientY: number }[];
  changedTouches?: { clientX: number; clientY: number }[];
}

const wx = (globalThis as unknown as { wx?: MiniWx }).wx;

async function boot(): Promise<void> {
  if (!wx) throw new Error('[hop-planet] 需要微信小游戏运行时（wx 不存在）');
  const bootStart = nowMs();

  const system = wx.getSystemInfoSync();
  const dpr = Math.min(system.pixelRatio || 1, 2);
  const vw = system.windowWidth;
  const vh = system.windowHeight;
  const safeTop = system.safeArea ? Math.max(0, system.safeArea.top) : 0;
  const safeBottom = system.safeArea ? Math.max(0, vh - system.safeArea.bottom) : 0;

  // 第一个 canvas 是上屏画布，之后创建的都是离屏画布（战绩卡）
  const canvas = wx.createCanvas();
  canvas.width = Math.round(vw * dpr);
  canvas.height = Math.round(vh * dpr);
  const ctx = canvas.getContext('2d');
  const cardCanvas = wx.createCanvas();

  const tables = getTables();
  const view = new MiniView(tables, cardCanvas, wx);
  view.setContext(ctx);
  view.setViewport(vw, vh, safeTop, safeBottom);
  view.setDpr(dpr);

  const raf =
    (globalThis as { requestAnimationFrame?: (cb: (t: number) => void) => number }).requestAnimationFrame ??
    ((cb: (t: number) => void) => setTimeout(() => cb(nowMs()), 16) as unknown as number);

  // —— 触摸：先注册，隐私授权层也要能点（未同意时 app 为空，不触发蓄力） ——
  let app: AppCore | null = null;
  let pressing = false;
  wx.onTouchStart((e) => {
    const t = e.touches?.[0];
    if (!t) return;
    if (view.onTouchStart(t.clientX, t.clientY)) return;
    if (!app) return;
    app.press();
    pressing = true;
  });
  wx.onTouchMove((e) => {
    const t = e.touches?.[0];
    if (t) view.onTouchMove(t.clientX, t.clientY);
  });
  wx.onTouchEnd((e) => {
    const t = e.changedTouches?.[0];
    view.onTouchEnd(t?.clientX ?? 0, t?.clientY ?? 0);
    if (pressing) {
      app?.release();
      pressing = false;
    }
  });
  wx.onTouchCancel(() => {
    view.onTouchCancel();
    if (pressing) {
      app?.release();
      pressing = false;
    }
  });

  // 切后台自动暂停（与技术方案 §12 一致）
  let pauseSfx: (() => void) | null = null;
  wx.onHide?.(() => {
    app?.pauseGame();
    pauseSfx?.();
  });

  // —— 隐私授权（本地持久化 + 微信官方接口） ——
  const consent = new PrivacyConsent({
    get: (key) => {
      try {
        const value = wx.getStorageSync?.(key);
        return typeof value === 'string' && value.length > 0 ? value : null;
      } catch {
        return null;
      }
    },
    set: (key, value) => {
      try {
        wx.setStorageSync?.(key, value);
      } catch {
        // 存储失败：本次会话继续，下次启动会再次弹窗
      }
    },
  });

  let consentResolve: (() => void) | null = null;
  let officialResolve: PrivacyResolve | null = null;
  let agreeingInFlight = false;

  const openPrivacy = (key: LegalDocKey): void => {
    const readOnly = consent.agreed;
    // 微信侧优先打开官方隐私协议，失败/不支持时回落到内置文档
    if (key === 'privacy' && typeof wx?.openPrivacyContract === 'function') {
      wx.openPrivacyContract({
        fail: () => view.openPrivacyDoc('privacy', readOnly),
      });
      return;
    }
    view.openPrivacyDoc(key, readOnly);
  };

  view.onOpenPrivacy = () => openPrivacy('privacy');
  view.onOpenTerms = () => view.openPrivacyDoc('terms', consent.agreed);
  view.onPrivacyClose = () => view.hidePrivacyGate();
  view.onPrivacyDecline = () => {
    officialResolve?.({ event: 'disagree' });
    officialResolve = null;
    view.setPrivacyTip('未同意将无法进入游戏。可先查看两份文档，再决定是否同意。');
  };
  view.onPrivacyAgree = () => {
    void handleAgree();
  };

  function finishAgree(): void {
    consent.agree();
    officialResolve?.({ event: 'agree', buttonId: 'privacy-agree' });
    officialResolve = null;
    view.hidePrivacyGate();
    view.setPrivacyOnly(false);
    const resolve = consentResolve;
    consentResolve = null;
    resolve?.();
  }

  async function handleAgree(): Promise<void> {
    if (agreeingInFlight) return;
    agreeingInFlight = true;
    const ok = await requireOfficialPrivacy();
    agreeingInFlight = false;
    if (!ok) {
      view.setPrivacyTip('未同意微信隐私保护指引，暂时无法继续。');
      return;
    }
    finishAgree();
  }

  /** 微信要求时触发官方授权；未要求/接口缺失直接通过 */
  function requireOfficialPrivacy(): Promise<boolean> {
    if (
      typeof wx?.getPrivacySetting !== 'function' ||
      typeof wx?.requirePrivacyAuthorize !== 'function'
    ) {
      return Promise.resolve(true);
    }
    const api = wx;
    return new Promise((resolve) => {
      api.getPrivacySetting?.({
        success: (res) => {
          if (!res?.needAuthorization) {
            resolve(true);
            return;
          }
          api.requirePrivacyAuthorize?.({
            success: () => resolve(true),
            fail: () => resolve(false),
          });
        },
        fail: () => resolve(true),
      });
    });
  }

  if (typeof wx.onNeedPrivacyAuthorization === 'function') {
    wx.onNeedPrivacyAuthorization((resolve) => {
      // 已同意，或正在走 requirePrivacyAuthorize（用户刚在我们的弹窗点了同意）
      if (consent.agreed || agreeingInFlight) {
        resolve({ event: 'agree', buttonId: 'privacy-agree' });
        return;
      }
      officialResolve = resolve;
      view.showPrivacyGate(false);
      view.render();
    });
  }

  if (!consent.agreed) {
    view.setPrivacyOnly(true);
    view.showPrivacyGate(false);
    let gateActive = true;
    const gateLoop = (): void => {
      if (!gateActive) return;
      view.render();
      raf(gateLoop);
    };
    raf(gateLoop);
    await new Promise<void>((resolve) => {
      consentResolve = resolve;
    });
    gateActive = false;
    view.setPrivacyOnly(false);
  }

  const platform = await createMiniPlatform(wx);
  const bootData = await loadBoot(platform);
  const profile = new Profile(
    {
      get: (k) => platform.getStorage(k),
      set: (k, v) => platform.setStorage(k, v),
    },
    bootData.daily.dateKey,
  );
  if (bootData.serverProfile) profile.hydrateFromServer(bootData.serverProfile);
  view.setAdEnabled(bootData.features.adEnabled === true);

  const renderer = new IsoRenderer(canvas as unknown as HTMLCanvasElement, tables);
  renderer.resize({ w: vw, h: vh, dpr });
  renderer.setRole(profile.role);
  renderer.setTheme(THEME_COLORS[profile.theme] ?? null);

  const camera = new CameraRig();
  // 音效：InnerAudio 池（离线 WAV）优先，其次 wx WebAudio，最后静默降级
  const sfx = new MiniSfx(wx, tables);
  sfx.setEnabled(profile.sfx);
  pauseSfx = () => sfx.suspend();
  // 切回前台 / 音频中断结束恢复；中断开始与切后台同样静音
  wx.onShow?.(() => sfx.resume());
  wx.onAudioInterruptionBegin?.(() => sfx.suspend());
  wx.onAudioInterruptionEnd?.(() => sfx.resume());
  const ads = new RewardedAdService();
  ads.setEnabled(bootData.features.adEnabled === true);
  const openData = createOpenDataBridge();

  const core = new AppCore({
    platform,
    tables,
    view,
    renderer,
    camera,
    sfx,
    ads,
    openData,
    profile,
    boot: bootData,
  });
  app = core;

  // 视图回调（全部走 AppCore，视图本身不持有业务规则）
  view.onStart = () => void core.startRun();
  view.onRestart = () => void core.startRun();
  view.onPause = () => {
    core.pauseGame();
    sfx.suspend();
  };
  view.onResume = () => {
    core.resumeGame();
    sfx.resume();
  };
  view.onHome = () => core.goHome();
  // Canvas 按钮统一点击音（MiniSfx 内 40ms 去重，避免与 AppCore.tap 叠音）
  view.onUiTap = () => sfx.tap();
  view.onRevive = () => void core.doRevive();
  view.onReviveSkip = () => core.closeReviveToResult();
  view.onToggleSound = () => core.toggleSound();
  view.onToggleHaptic = () => core.toggleHaptic();
  view.onShareCard = () => core.openCard();
  view.onShuffleQuip = () => core.shuffleQuip();
  view.onSaveCard = () => core.saveCard();
  view.onCloseCard = () => core.closeCard();
  view.onDouble = () => void core.doDouble();
  view.onAdRetry = () => void core.doAdRetry();
  view.onOpenShop = () => void core.openShop();
  view.onOpenRank = () => void core.openRank('daily');
  view.onExtraAttempt = () => void core.doExtraAttempt();
  view.onDismissNoDaily = () => core.dismissNoDaily();
  view.onBuyRole = (id) => void core.buyRole(id);
  view.onEquipRole = (id) => void core.equipRole(id);
  view.onPickTheme = (id) => void core.pickTheme(id);
  view.onRankTab = (tab) => void core.renderRank(tab);
  view.onCloseShop = () => core.closeShop();
  view.onCloseRank = () => core.closeRank();

  core.start();

  // —— 主循环 ——
  let last = nowMs();
  const loop = (): void => {
    const now = nowMs();
    const dt = Math.max(0, Math.min(50, now - last));
    last = now;
    core.frame(dt); // 逻辑 + 相机 + 等距场景
    view.render(); // Canvas UI（HUD / 弹层 / 隐私层）
    raf(loop);
  };
  raf(loop);

  console.info(
    `[minigame] boot ${(nowMs() - bootStart).toFixed(1)}ms · ${vw}x${vh}@${dpr} · safe ${safeTop}/${safeBottom} · platform ${platform.name}` +
      `${bootData.offline ? '（离线）' : ''}`,
  );

  // 开发/自动化钩子：容器内没有微信开发者工具，用浏览器 wx shim 跑通同一份代码
  (globalThis as unknown as Record<string, unknown>).__hopMini = {
    app: core,
    view,
    session: core.session,
    profile,
    platform,
    tables,
    renderer,
    consent,
    showPrivacyGate: () => view.showPrivacyGate(false),
    openPrivacyDoc: (key: LegalDocKey) => view.openPrivacyDoc(key, true),
    startRun: () => core.startRun(),
    openShop: () => core.openShop(),
    openRank: (tab: 'friend' | 'daily') => core.openRank(tab),
    goHome: () => core.goHome(),
    getFeatures: () => core.getFeatures(),
    getLastRun: () => core.getLastRun(),
    getDrawCalls: () => renderer.getDrawCalls(),
    getCloud: () => getLastCloudInit(),
    getAudio: () => sfx.stats(),
  };
}

void boot().catch((err) => {
  console.error('[minigame] 启动失败', err);
  const c = (globalThis as unknown as { wx?: MiniWx }).wx;
  if (!c) return;
  const canvas = c.createCanvas();
  const info = c.getSystemInfoSync();
  canvas.width = info.windowWidth * 2;
  canvas.height = info.windowHeight * 2;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#080b16';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#ff8a8a';
  ctx.font = '16px sans-serif';
  ctx.fillText('启动失败：' + String((err as Error)?.message ?? err), 24, 80);
});
