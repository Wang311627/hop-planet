/**
 * 入口：组装配置 / 生成器 / 对局 / 渲染 / 界面，并驱动主循环。
 * 无构建步骤，浏览器原生 ES Module 直接运行（需经本地 HTTP 服务打开）。
 */

import { DEFAULTS } from './config.js';
import { Generator } from './generator.js';
import { Game } from './game.js';
import { Renderer } from './render.js';
import { UI } from './ui.js';
import { deriveSeed, dateKeyCN } from './rng.js';

const cfg = { ...DEFAULTS };
const canvas = document.getElementById('game');
const renderer = new Renderer(canvas);

let game = null;
let mode = 'daily';
let pressing = false;

function onGameOver(result) {
  ui.showResult(result);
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

  ui.showPlaying(m, seed);
  ui.toast(m === 'daily' ? `今日挑战 · ${dateKey}` : '无尽模式');
}

function home() {
  game = null;
  pressing = false;
  ui.showStart();
}

const ui = new UI({
  cfg,
  onStart: start,
  onRestart: () => start(mode),
  onHome: home,
});

// 首页展示今日种子（每日 00:00 Asia/Shanghai 切换）
ui.setSeedPreview(deriveSeed(dateKeyCN(), cfg.ALGO_VER, cfg.DAILY_SALT), dateKeyCN());
ui.showStart();

/* ---------------- 输入 ---------------- */

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (!game || game.state === 'over') return;
  pressing = true;
  game.press(performance.now());
});

window.addEventListener('pointerup', () => {
  if (!pressing) return;
  pressing = false;
  if (game && game.state !== 'over') game.release(performance.now());
});

window.addEventListener('pointercancel', () => {
  if (!pressing) return;
  pressing = false;
  if (game && game.state !== 'over') game.release(performance.now());
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// 桌面端用空格模拟按住/松手，P 打开参数面板
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') {
    e.preventDefault();
    if (e.repeat) return;
    if (game && game.state !== 'over' && !pressing) {
      pressing = true;
      game.press(performance.now());
    }
  } else if (e.code === 'KeyP') {
    e.preventDefault();
    ui.togglePanel();
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code !== 'Space') return;
  e.preventDefault();
  if (!pressing) return;
  pressing = false;
  if (game && game.state !== 'over') game.release(performance.now());
});

/* ---------------- 主循环 ---------------- */

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (game) game.update(now, dt);
  renderer.render(game, now, dt);
  ui.tick(game, now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// 方便在控制台调试
window.__hop = { cfg, get game() { return game; }, renderer };
