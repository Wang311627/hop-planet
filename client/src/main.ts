/**
 * 入口：装配 配置 / 平台 / 会话 / 渲染 / 输入 / HUD
 *
 * 分层与 Cocos 版一一对应（技术方案 §2）：
 *   core/     纯逻辑（shared 真源，可被云函数复用）
 *   platform/ IPlatform（Mock / Wx）
 *   game/     会话、状态机、相机、渲染
 *   ui/       HUD
 */

import './styles.css';
import { getTables } from './core/tables';
import { seedHex } from './core/rng';
import { canOfferRevive } from './core/revive';
import { createPlatform } from './platform/createPlatform';
import { GameSession, type RunResult } from './game/GameSession';
import { CameraRig } from './game/CameraRig';
import { IsoRenderer } from './game/IsoRenderer';
import { Sfx } from './game/Sfx';
import { Hud } from './ui/Hud';

const BEST_KEY = 'hop_planet_best_score';
/** 复活弹窗倒计时（策划 v0.4 §4.5：3 秒未选择自动放弃） */
const REVIVE_SECONDS = 3;

async function boot(): Promise<void> {
  const bootStart = performance.now();
  const tables = getTables();
  const platform = await createPlatform();
  const daily = await platform.requestDailySeed();

  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const renderer = new IsoRenderer(canvas, tables);
  const camera = new CameraRig();
  const sfx = new Sfx(tables);

  let running = false;
  let best = Number(platform.getStorage(BEST_KEY) ?? '0') || 0;
  /** 待处理的复活弹窗（3 秒内未选择 → 结算） */
  let pendingRevive: { result: RunResult; isNewBest: boolean } | null = null;
  let reviveCountdown = 0;

  const hud = new Hud(tables, {
    onStart: () => startRun(),
    onRestart: () => startRun(),
    onPause: () => {
      if (!running || session.phase === 'GAMEOVER') return;
      session.pause();
      hud.showPause();
    },
    onResume: () => {
      session.resume();
      hud.hidePause();
    },
    onHome: () => {
      running = false;
      clearRevive();
      hud.hidePause();
      hud.hideResult();
      hud.showStart(daily.seed, daily.dateKey);
    },
    onRevive: () => doRevive(),
    onReviveSkip: () => closeReviveToResult(),
    onToggleSound: () => {
      sfx.unlock();
      hud.setSoundOn(sfx.toggle());
    },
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
        platform.vibrate(1);
      } else if (res.type === 'RISKY') {
        camera.shake(2, 110);
        platform.vibrate(1);
      } else if (res.type === 'SNAPPED') {
        camera.shake(3, 140);
      } else if (res.type === 'MISS') {
        camera.shake(9, 300);
        platform.vibrate(3);
      }
    },
    onJump: (chargeMs) => {
      sfx.jump(session.chargeTable.powerMilli(chargeMs) / 1000);
    },
    onLand: (layer) => {
      renderer.addRing(layer.xQ, layer.yQ, 'rgba(255,255,255,0.4)', 110, 320);
      if (layer.type === 'milestone') {
        hud.toast('里程碑 +50 分');
        camera.shake(3, 180);
        sfx.milestone();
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
    const { result, isNewBest } = pendingRevive;
    clearRevive();
    hud.showResult(result, best, isNewBest);
  }

  /** 分数 ≥ 个人最高 80% 才弹（best=0 与已复活过都不弹，见 core/revive.ts） */
  function beginReviveOffer(result: RunResult, isNewBest: boolean, bestBefore: number): void {
    pendingRevive = { result, isNewBest };
    let seconds = REVIVE_SECONDS;
    hud.showRevive(result.score, result.layers, bestBefore);
    hud.setReviveCountdown(seconds);
    platform.track('revive_offer', {
      layer: result.layers,
      score: result.score,
      best_score: bestBefore,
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

  function doRevive(): void {
    const pending = pendingRevive;
    if (!pending) return;
    const { result } = pending;
    clearRevive();
    platform.track('revive_click', { layer: result.layers, score: result.score, cost_type: 'ad' });
    // W3 没有广告 SDK：Mock 直接视为看完；W5 接激励视频后只替换这一处
    if (!session.revive()) {
      hud.showResult(result, best, false);
      return;
    }
    running = true;
    camera.snapTo(session.playerXQ, session.playerYQ);
    hud.toast('复活成功 · 连击归 1');
    platform.track('revive_result', {
      success: 1,
      cost_type: 'ad',
      layer: result.layers,
      ticket_used_today: 0,
    });
    sfx.milestone();
  }

  function handleGameOver(result: RunResult): void {
    running = false;
    const bestBefore = best;
    const isNewBest = result.score > best;
    if (isNewBest) {
      best = result.score;
      platform.setStorage(BEST_KEY, String(best));
    }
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
    void platform.submitScore({
      seed: result.seed,
      score: result.score,
      layers: result.layers,
      perfects: result.perfects,
      maxCombo: result.maxCombo,
      durationMs: result.durationMs,
      traces: [],
    });
    sfx.gameOver();

    const gate = canOfferRevive({ score: result.score, best: bestBefore, revived: result.revived });
    if (gate.eligible) beginReviveOffer(result, isNewBest, bestBefore);
    else hud.showResult(result, best, isNewBest);
  }

  function startRun(): void {
    session.start(daily.seed);
    running = true;
    sfx.unlock();
    hud.setSoundOn(sfx.enabled);
    clearRevive();
    hud.hideStart();
    hud.hideResult();
    hud.hidePause();
    const next = session.nextLayer;
    camera.snapTo(
      session.playerXQ + (next ? (next.xQ - session.playerXQ) * 0.35 : 0),
      session.playerYQ + (next ? (next.yQ - session.playerYQ) * 0.35 : 0),
    );
    platform.track('game_start', { mode: 'daily', seed: daily.seed });
  }

  hud.showStart(daily.seed, daily.dateKey);
  hud.setSoundOn(sfx.enabled);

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
      hud.setSoundOn(sfx.toggle());
    } else if (e.key === 'Escape' && running) {
      if (session.paused) {
        session.resume();
        hud.hidePause();
      } else {
        session.pause();
        hud.showPause();
      }
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      session.release();
    }
  });

  window.addEventListener('resize', () => renderer.resize());

  // 主循环：逻辑固定步长感由 dt 上限保证（切后台回来不会瞬移）
  let last = performance.now();
  const frame = (now: number): void => {
    const dt = Math.max(0, Math.min(50, now - last));
    last = now;
    if (running && !session.paused && session.phase !== 'GAMEOVER') session.tick(dt);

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
  console.info(`[boot] 可交互耗时 ${bootMs.toFixed(1)}ms · seed ${seedHex(daily.seed)}${daily.local ? '（本地派生，待服务端下发）' : ''}`);
  document.body.dataset.ready = '1';

  // 仅开发环境暴露调试句柄，便于自动化验收（build 不会包含）
  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__hop = {
      session,
      platform,
      tables,
      startRun,
      getBest: () => best,
      setBest: (v: number) => {
        best = v;
        platform.setStorage(BEST_KEY, String(v));
      },
      canOfferRevive,
      sfx,
    };
  }
}

void boot();
