/**
 * 入口：组装配置 / 存档 / 音效 / 生成器 / 对局 / 渲染 / 界面，并驱动主循环。
 * 无构建步骤，浏览器原生 ES Module 直接运行（需经本地 HTTP 服务打开）。
 */

import { DEFAULTS } from './config.js';
import { Generator } from './generator.js';
import { Game } from './game.js';
import { Renderer } from './render.js';
import { UI } from './ui.js';
import { Audio } from './audio.js';
import { Profile } from './profile.js';
import { deriveSeed, dateKeyCN } from './rng.js';

const cfg = { ...DEFAULTS };
const canvas = document.getElementById('game');
const renderer = new Renderer(canvas);

const dateKey0 = dateKeyCN();
const profile = new Profile(dateKey0);
cfg.SFX = profile.sfx;
cfg.HAPTIC = profile.haptic;

const audio = new Audio(cfg.SFX);

let game = null;
let mode = 'daily';
let pressing = false;
let paused = false;
let pausedAt = 0;

function onGameOver(result) {
  ui.showResult(result);
  audio.result(!!ui.lastResult?.isBest);
}

/** 开始一局：daily = 当日同种子，endless = 随机种子 */
function start(m = mode) {
  mode = m;
  const dateKey = dateKeyCN();
  const seed = m === 'daily'
    ? deriveSeed(dateKey, cfg.ALGO_VER, cfg.DAILY_SALT)
    : (Math.random() * 0x100000000) >>> 0;

  const gen = new Generator(seed, cfg);
  game = new Game(cfg, gen, m, onGameOver);
  renderer.reset(game);
  pressing = false;
  paused = false;
  frozenAccum = 0;
  audio.stopCharge();

  const left = m === 'daily' ? profile.consumeDaily() : null;
  ui.showPlaying(m, seed);
  ui.toast(m === 'daily'
    ? (left > 0 ? `今日挑战 · 剩余 ${left} 次` : '今日挑战 · 免费次数已用完（原型不限）')
    : '无尽模式');
}

function home() {
  game = null;
  pressing = false;
  paused = false;
  audio.stopCharge();
  ui.showStart();
}

function pause() {
  if (!game || game.state === 'over' || paused) return;
  paused = true;
  pausedAt = performance.now();
  pressing = false;
  audio.stopCharge();
  ui.showPause(true);
}

function resume() {
  if (!paused) return;
  const delta = performance.now() - pausedAt;
  paused = false;
  if (game) game.shiftTime(delta);
  ui.hidePause();
}

const ui = new UI({
  cfg,
  profile,
  audio,
  dateKey: dateKey0,
  onStart: start,
  onRestart: () => start(mode),
  onHome: home,
  onPause: pause,
  onResume: resume,
  onPauseRestart: () => start(mode),
  onPauseQuit: () => {
    if (game && game.state !== 'over') game.quit(performance.now());
  },
});

ui.setSeedPreview(deriveSeed(dateKey0, cfg.ALGO_VER, cfg.DAILY_SALT), dateKey0);
ui.showStart();

/* ---------------- 音效 / 震动事件 ---------------- */

function drainSfx() {
  if (!game || !game.sfx.length) return;
  for (const evt of game.sfx) {
    switch (evt.type) {
      case 'jump': audio.jump(); break;
      case 'perfect': audio.perfect(evt.combo); break;
      case 'milestone':
        audio.milestone();
        vibrate([18, 40, 30]);
        break;
      case 'safe': audio.landSafe(); break;
      case 'risky': audio.landRisky(); break;
      case 'snap': audio.snap(); break;
      case 'miss': audio.miss(); vibrate(60); break;
      case 'break': audio.breakFragile(); vibrate([30, 50, 30]); break;
      default: break;
    }
  }
  game.sfx.length = 0;
}

function vibrate(pattern) {
  if (!cfg.HAPTIC) return;
  if (navigator.vibrate) {
    try { navigator.vibrate(pattern); } catch (e) { /* 忽略 */ }
  }
}

/* ---------------- 输入 ---------------- */

function canPlay() {
  return game && game.state !== 'over' && !paused && game.freezeMs <= 0;
}

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  audio.unlock();
  if (!canPlay()) return;
  pressing = true;
  game.press(performance.now());
  if (game.state === 'charging') audio.startCharge();
});

window.addEventListener('pointerup', () => {
  if (!pressing) return;
  pressing = false;
  audio.stopCharge();
  if (canPlay()) game.release(performance.now());
});

window.addEventListener('pointercancel', () => {
  if (!pressing) return;
  pressing = false;
  audio.stopCharge();
  if (canPlay()) game.release(performance.now());
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// 桌面端空格模拟按住/松手，P 参数面板，Esc 暂停
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') {
    e.preventDefault();
    if (e.repeat) return;
    audio.unlock();
    if (canPlay() && !pressing) {
      pressing = true;
      game.press(performance.now());
      if (game.state === 'charging') audio.startCharge();
    }
  } else if (e.code === 'KeyP') {
    e.preventDefault();
    ui.togglePanel();
  } else if (e.code === 'Escape') {
    e.preventDefault();
    if (paused) resume();
    else pause();
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code !== 'Space') return;
  e.preventDefault();
  if (!pressing) return;
  pressing = false;
  audio.stopCharge();
  if (canPlay()) game.release(performance.now());
});

// 切后台自动暂停（规划 §3.2：随时中断、随时回来）
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});

/* ---------------- 主循环 ---------------- */

let last = performance.now();
let frozenAccum = 0;   // 顿帧期间累积的毫秒，解冻时整体平移时间轴（不改变物理与判定）

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  if (game && !paused && game.freezeMs > 0) {
    // 顿帧：只冻结表现，不推进对局；累积时长留到解冻时一次性平移
    const take = Math.min(game.freezeMs, dt * 1000);
    game.freezeMs -= take;
    frozenAccum += take;
  } else if (game && !paused) {
    if (frozenAccum > 0) {
      game.shiftTime(frozenAccum);
      frozenAccum = 0;
    }
    game.update(now, dt);
    drainSfx();
    if (game.state === 'charging') audio.updateCharge(game.chargePower());
    else audio.stopCharge();
  }

  renderer.render(game, now, paused ? 0 : dt);
  if (!paused) ui.tick(game, now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// 方便在控制台调试 / 自动化验证
window.__hop = { cfg, profile, audio, get game() { return game; }, get paused() { return paused; }, renderer };
