/**
 * 微信小游戏入口（W6 工程结构占位，未在微信开发者工具中打包/运行）
 *
 * 现状与边界（务必先读 docs/wechat-launch-todo.md）：
 *   1) 逻辑层（client/src/core、game/GameSession）与渲染层（IsoRenderer，Canvas 2D）
 *      已与 DOM 解耦，可直接复用；
 *   2) HUD / 商店 / 榜单目前是 DOM 实现，小游戏没有 DOM，需换成 Canvas UI —— 这是
 *      W6 之后的第一优先级（本文件不假装已完成）；
 *   3) 本入口只做三件事：创建 wx 画布、装触摸适配、按需加载分包 sub_theme；
 *      真正的游戏循环由 ./js/main.js（构建脚本产出）接入，当前为占位实现。
 */

const { createGameCanvas, bindTouch } = require('./adapter/wx-canvas.js');

const canvas = createGameCanvas();
const ctx = canvas.getContext('2d');

// 触摸 → 蓄力（按住）/ 起跳（松手）；具体回调由游戏循环注入
const input = { onPress: () => {}, onRelease: () => {} };
bindTouch(canvas, input);

// 分包懒加载：进商店/换主题前调用；失败不阻塞主流程
function loadSubTheme() {
  return new Promise((resolve, reject) => {
    wx.loadSubpackage({
      name: 'sub_theme',
      success: resolve,
      fail: reject,
    });
  });
}

// 主包占位：构建脚本会把 client 的 IIFE 包放到 ./js/main.js
// 没有该文件时打印提示，避免开发者误以为可直接运行。
try {
  require('./js/main.js');
} catch (err) {
  console.warn('[hop-planet] 未找到 ./js/main.js：请先执行 npm run minigame:build（见 docs）');
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#8fe0c8';
  ctx.font = '16px sans-serif';
  ctx.fillText('跳跳星球 · 小游戏工程占位（UI 层待 Canvas 化）', 24, 48);
}

module.exports = { loadSubTheme };
