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
import { createPlatform } from './platform/createPlatform';
import { GameSession } from './game/GameSession';
import { CameraRig } from './game/CameraRig';
import { IsoRenderer } from './game/IsoRenderer';
import { Hud } from './ui/Hud';

const BEST_KEY = 'hop_planet_best_score';

async function boot(): Promise<void> {
  const bootStart = performance.now();
  const tables = getTables();
  const platform = await createPlatform();
  const daily = await platform.requestDailySeed();

  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const renderer = new IsoRenderer(canvas, tables);
  const camera = new CameraRig();

  let running = false;
  let best = Number(platform.getStorage(BEST_KEY) ?? '0') || 0;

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
      hud.hidePause();
      hud.hideResult();
      hud.showStart(daily.seed, daily.dateKey);
    },
  });

  const session = new GameSession(tables, daily.seed, {
    onJudge: (res, layer) => {
      hud.flashJudge(res, layer);
      if (res.type === 'PERFECT') {
        renderer.addRing(layer.xQ, layer.yQ, 'rgba(255,215,95,0.95)', 150);
        camera.shake(4, 150);
        platform.vibrate(1);
      } else if (res.type === 'RISKY') {
        camera.shake(2, 110);
        platform.vibrate(1);
      } else if (res.type === 'SNAPPED') {
        camera.shake(2, 110);
      } else if (res.type === 'MISS') {
        camera.shake(9, 300);
        platform.vibrate(3);
      }
    },
    onLand: (layer) => {
      renderer.addRing(layer.xQ, layer.yQ, 'rgba(255,255,255,0.4)', 110, 320);
      if (layer.type === 'milestone') {
        hud.toast('里程碑 +50 分');
        camera.shake(3, 180);
      }
    },
    onPlanetChange: (planet) => {
      hud.toast(`${planet.name} · 规则变化`);
      camera.shake(5, 340);
    },
    onDeadzone: () => hud.toast('轻点无效（<30ms）'),
    onGameOver: (result) => {
      running = false;
      const isNewBest = result.score > best;
      if (isNewBest) {
        best = result.score;
        platform.setStorage(BEST_KEY, String(best));
      }
      hud.showResult(result, best, isNewBest);
      platform.track('game_over', {
        mode: 'daily',
        layer: result.layers,
        score: result.score,
        perfects: result.perfects,
        combo_max: result.maxCombo,
        duration_ms: result.durationMs,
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
    },
  });

  function startRun(): void {
    session.start(daily.seed);
    running = true;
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

  // —— 输入：按下蓄力 / 松手起跳（对局中唯一交互）——
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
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
      if (running && !session.paused) session.press();
    } else if (e.key.toLowerCase() === 'd') {
      hud.toggleDebug();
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
    (window as unknown as Record<string, unknown>).__hop = { session, platform, tables, startRun };
  }
}

void boot();
