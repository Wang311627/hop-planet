/**
 * 微信小游戏入口（W7：Canvas UI）
 *
 * 只做平台装配：画布 / 安全区 / 触摸 / 生命周期 / 主循环；
 * 业务编排在 client/src/app/AppCore，界面在 minigame/src/ui/MiniView。
 * 本文件与 MiniView 均不引用 document / window / DOM 事件。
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
import { Sfx } from '../../client/src/game/Sfx';
import { MiniView } from './ui/MiniView';
import { createMiniPlatform, type MiniWx as MiniWxBase } from './platform';

interface SystemInfo {
  windowWidth: number;
  windowHeight: number;
  pixelRatio: number;
  safeArea?: { top: number; bottom: number };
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
  canvasToTempFilePath?(opts: {
    canvas: unknown;
    success?: (res: { tempFilePath: string }) => void;
    fail?: (err: unknown) => void;
  }): void;
  saveImageToPhotosAlbum?(opts: { filePath: string; success?: () => void; fail?: (err: unknown) => void }): void;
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

  const platform = await createMiniPlatform(wx);
  const bootData = await loadBoot(platform);
  const tables = getTables();
  const profile = new Profile(
    {
      get: (k) => platform.getStorage(k),
      set: (k, v) => platform.setStorage(k, v),
    },
    bootData.daily.dateKey,
  );
  if (bootData.serverProfile) profile.hydrateFromServer(bootData.serverProfile);

  const view = new MiniView(tables, cardCanvas, wx);
  view.setContext(ctx);
  view.setViewport(vw, vh, safeTop, safeBottom);
  view.setAdEnabled(bootData.features.adEnabled === true);

  const renderer = new IsoRenderer(canvas as unknown as HTMLCanvasElement, tables);
  renderer.resize({ w: vw, h: vh, dpr });
  renderer.setRole(profile.role);
  renderer.setTheme(THEME_COLORS[profile.theme] ?? null);

  const camera = new CameraRig();
  const sfx = new Sfx(tables);
  sfx.setEnabled(profile.sfx);
  const ads = new RewardedAdService();
  ads.setEnabled(bootData.features.adEnabled === true);
  const openData = createOpenDataBridge();

  const app = new AppCore({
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

  // 视图回调（全部走 AppCore，视图本身不持有业务规则）
  view.onStart = () => void app.startRun();
  view.onRestart = () => void app.startRun();
  view.onPause = () => app.pauseGame();
  view.onResume = () => app.resumeGame();
  view.onHome = () => app.goHome();
  view.onRevive = () => void app.doRevive();
  view.onReviveSkip = () => app.closeReviveToResult();
  view.onToggleSound = () => app.toggleSound();
  view.onToggleHaptic = () => app.toggleHaptic();
  view.onShareCard = () => app.openCard();
  view.onShuffleQuip = () => app.shuffleQuip();
  view.onSaveCard = () => app.saveCard();
  view.onCloseCard = () => app.closeCard();
  view.onDouble = () => void app.doDouble();
  view.onAdRetry = () => void app.doAdRetry();
  view.onOpenShop = () => void app.openShop();
  view.onOpenRank = () => void app.openRank('daily');
  view.onExtraAttempt = () => void app.doExtraAttempt();
  view.onDismissNoDaily = () => app.dismissNoDaily();
  view.onBuyRole = (id) => void app.buyRole(id);
  view.onEquipRole = (id) => void app.equipRole(id);
  view.onPickTheme = (id) => app.pickTheme(id);
  view.onRankTab = (tab) => void app.renderRank(tab);
  view.onCloseShop = () => app.closeShop();
  view.onCloseRank = () => app.closeRank();

  app.start();

  // —— 触摸：UI 消费优先，其余作为蓄力/起跳 ——
  let pressing = false;
  wx.onTouchStart((e) => {
    const t = e.touches?.[0];
    if (!t) return;
    if (view.onTouchStart(t.clientX, t.clientY)) return;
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
      app.release();
      pressing = false;
    }
  });
  wx.onTouchCancel(() => {
    view.onTouchCancel();
    if (pressing) {
      app.release();
      pressing = false;
    }
  });

  // 切后台自动暂停（与技术方案 §12 一致）
  wx.onHide?.(() => {
    app.pauseGame();
    sfx.stopCharge();
  });

  // —— 主循环 ——
  const raf =
    (globalThis as { requestAnimationFrame?: (cb: (t: number) => void) => number }).requestAnimationFrame ??
    ((cb: (t: number) => void) => setTimeout(() => cb(nowMs()), 16) as unknown as number);
  let last = nowMs();
  const loop = (): void => {
    const now = nowMs();
    const dt = Math.max(0, Math.min(50, now - last));
    last = now;
    app.frame(dt); // 逻辑 + 相机 + 等距场景
    view.render(); // Canvas UI（HUD / 弹层）
    raf(loop);
  };
  raf(loop);

  console.info(
    `[minigame] boot ${(nowMs() - bootStart).toFixed(1)}ms · ${vw}x${vh}@${dpr} · safe ${safeTop}/${safeBottom} · platform ${platform.name}` +
      `${bootData.offline ? '（离线）' : ''}`,
  );

  // 开发/自动化钩子：容器内没有微信开发者工具，用浏览器 wx shim 跑通同一份代码
  (globalThis as unknown as Record<string, unknown>).__hopMini = {
    app,
    view,
    session: app.session,
    profile,
    platform,
    tables,
    renderer,
    startRun: () => app.startRun(),
    openShop: () => app.openShop(),
    openRank: (tab: 'friend' | 'daily') => app.openRank(tab),
    goHome: () => app.goHome(),
    getFeatures: () => app.getFeatures(),
    getLastRun: () => app.getLastRun(),
    getDrawCalls: () => renderer.getDrawCalls(),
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
