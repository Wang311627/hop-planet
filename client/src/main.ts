/**
 * Web 入口（W7：业务逻辑已抽到 app/AppCore，这里只做 DOM 装配）
 *
 * 分层与 Cocos / 小游戏版一一对应：
 *   core/     纯逻辑（shared 真源，可被云函数复用）
 *   app/      AppCore：会话编排 + 规则 + 视图接口（三端共用）
 *   platform/ IPlatform（Http / Wx / Mock）
 *   game/     相机、渲染、程序化音效
 *   ui/       HUD / 面板（DOM），小游戏侧换成 Canvas 版
 *
 * 判定与计分（含里程碑 +50）保持 W3 验收口径不变。
 */

import './styles.css';
import { getTables } from './core/tables';
import { FrameWindow } from './core/perf';
import { Profile } from './core/profile';
import { THEME_COLORS } from './core/catalog';
import { createPlatform } from './platform/createPlatform';
import type { RankEntry } from './platform/IPlatform';
import { createOpenDataBridge } from './platform/openData';
import { RewardedAdService } from './platform/ads';
import { CameraRig } from './game/CameraRig';
import { IsoRenderer } from './game/IsoRenderer';
import { Sfx } from './game/Sfx';
import { Hud } from './ui/Hud';
import { MetaUI } from './ui/Meta';
import { DomAppView } from './ui/DomAppView';
import { PrivacyGate } from './ui/PrivacyGate';
import { AppCore } from './app/AppCore';
import { loadBoot } from './app/boot';
import { seedHex } from './core/rng';
import { canOfferRevive } from './core/revive';

async function boot(): Promise<void> {
  // 隐私授权层：未同意不创建平台（不发健康检查/登录）、不进入对局
  const privacy = new PrivacyGate();
  for (const [id, key] of [
    ['btn-legal-privacy', 'privacy'],
    ['btn-legal-terms', 'terms'],
    ['btn-legal-privacy-pause', 'privacy'],
    ['btn-legal-terms-pause', 'terms'],
  ] as const) {
    document.getElementById(id)?.addEventListener('click', () => privacy.openDoc(key));
  }
  if (!privacy.consent.agreed) await privacy.waitForAgree();

  const bootStart = performance.now();
  const platform = await createPlatform();

  // W4：login → config 都走真实接口；失败才退回离线数据（保底可玩）
  const bootData = await loadBoot(platform);
  const { daily } = bootData;

  const tables = getTables();
  const profile = new Profile(
    {
      get: (k) => platform.getStorage(k),
      set: (k, v) => platform.setStorage(k, v),
    },
    daily.dateKey,
  );
  if (bootData.serverProfile) profile.hydrateFromServer(bootData.serverProfile);

  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const renderer = new IsoRenderer(canvas, tables);
  // W6：最近 600 帧（约 10s@60fps）的性能窗口
  const perfWindow = new FrameWindow(600);
  const camera = new CameraRig();
  const sfx = new Sfx(tables);
  sfx.setEnabled(profile.sfx);
  renderer.setRole(profile.role);
  renderer.setTheme(THEME_COLORS[profile.theme] ?? null);

  // W5：广告服务（默认关闭；打开后先拉激励视频再走 adVerify）+ 开放数据域
  const ads = new RewardedAdService();
  ads.setEnabled(bootData.features.adEnabled === true);
  const openData = createOpenDataBridge();

  let app!: AppCore;
  const hud = new Hud(tables, {
    onStart: () => void app.startRun(),
    onRestart: () => void app.startRun(),
    onPause: () => app.pauseGame(),
    onResume: () => app.resumeGame(),
    onHome: () => app.goHome(),
    onRevive: () => void app.doRevive(),
    onReviveSkip: () => app.closeReviveToResult(),
    onToggleSound: () => app.toggleSound(),
    onToggleHaptic: () => app.toggleHaptic(),
    onShareCard: () => app.openCard(),
    onShuffleQuip: () => app.shuffleQuip(),
    onSaveCard: () => app.saveCard(),
    onCloseCard: () => app.closeCard(),
    onDouble: () => void app.doDouble(),
    onAdRetry: () => void app.doAdRetry(),
    onOpenShop: () => void app.openShop(),
    onOpenRank: () => void app.openRank('daily'),
    onExtraAttempt: () => void app.doExtraAttempt(),
    onDismissNoDaily: () => app.dismissNoDaily(),
  });

  // W5 面板：商店 / 排行榜（DOM 在 index.html，逻辑与对局 HUD 分开）
  const meta = new MetaUI({
    onBuyRole: (id) => void app.buyRole(id),
    onEquipRole: (id) => void app.equipRole(id),
    onPickTheme: (id) => app.pickTheme(id),
    onCloseShop: () => app.closeShop(),
    onTab: (tab) => void app.renderRank(tab),
    onCloseRank: () => app.closeRank(),
  });

  const view = new DomAppView(hud, meta);
  app = new AppCore({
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
  app.start();

  // —— 输入：按下蓄力 / 松手起跳（对局中唯一交互）——
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    app.press();
  });
  const release = (e: Event): void => {
    e.preventDefault();
    app.release();
  };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      if (app.running && !app.session.paused) app.press();
    } else if (e.key.toLowerCase() === 'd') {
      hud.toggleDebug();
    } else if (e.key.toLowerCase() === 'm') {
      app.toggleSound();
    } else if (e.key === 'Escape' && app.running) {
      if (app.session.paused) app.resumeGame();
      else app.pauseGame();
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      app.release();
    }
  });

  // 切后台自动暂停（规划 §3.2：随时中断、随时回来）
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    if (app.running && !app.session.paused && app.session.phase !== 'GAMEOVER') {
      app.pauseGame();
      sfx.stopCharge();
    }
  });

  window.addEventListener('resize', () => renderer.resize());

  // 主循环：逻辑固定步长感由 dt 上限保证（切后台回来不会瞬移）
  let last = performance.now();
  const frame = (now: number): void => {
    const dt = Math.max(0, Math.min(50, now - last));
    last = now;
    perfWindow.push(dt);
    app.frame(dt);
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
      app,
      session: app.session,
      platform,
      tables,
      profile,
      startRun: () => app.startRun(),
      getBest: () => profile.best,
      setBest: (v: number) => app.setBest(v),
      canOfferRevive,
      sfx,
      // W5 验收钩子（仅 DEV）
      ads,
      openData,
      meta,
      openRank: (tab: 'friend' | 'daily') => app.openRank(tab),
      openShop: () => app.openShop(),
      doDouble: () => app.doDouble(),
      doAdRetry: () => app.doAdRetry(),
      buyRole: (id: string) => app.buyRole(id),
      equipRole: (id: string) => app.equipRole(id),
      pickTheme: (id: string) => app.pickTheme(id),
      withSelf: (board: RankEntry[], score: number, layers: number, perfects: number) =>
        app.withSelf(board, score, layers, perfects),
      getFeatures: () => app.getFeatures(),
      getLastRun: () => app.getLastRun(),
      getDoubleUsed: () => app.getDoubleUsed(),
      getRankSnapshot: () => app.getRankSnapshot(),
      getSubResult: () => app.getSubResult(),
      getUid: () => app.getUid(),
      getRankTab: () => app.getRankTab(),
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
