/**
 * 微信小游戏入口（W7）
 *
 * 实现全部在 ./js/main.js（由 tools/build-minigame.mjs 打包 minigame/src 产出）。
 * UI 已从 DOM 迁移到 Canvas：本入口不再做画布/触摸适配，也不引用 document / window。
 */

// 小游戏基础库不保证有 TextEncoder，而 shared/rng.js 在模块顶层就用到它：
// 这里在 require 之前补一个最小实现（UTF-8 编码，仅覆盖 hash 需要的输入）。
if (typeof TextEncoder !== 'function') {
  globalThis.TextEncoder = class TextEncoder {
    encode(str) {
      const out = [];
      for (const ch of String(str)) {
        let c = ch.codePointAt(0);
        if (c < 0x80) out.push(c);
        else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
        else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
        else {
          out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
        }
      }
      return new Uint8Array(out);
    }
  };
}

try {
  require('./js/main.js');
} catch (err) {
  // 没构建时给一条明确提示，避免开发者误以为代码坏了
  console.error('[hop-planet] 未找到可用的 ./js/main.js，请先执行 node tools/build-minigame.mjs', err);
  const info = wx.getSystemInfoSync();
  const canvas = wx.createCanvas();
  const dpr = Math.min(info.pixelRatio || 1, 2);
  canvas.width = Math.round(info.windowWidth * dpr);
  canvas.height = Math.round(info.windowHeight * dpr);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#080b16';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#8fe0c8';
  ctx.font = `${16 * dpr}px sans-serif`;
  ctx.fillText('跳跳星球 · 请先构建：node tools/build-minigame.mjs', 24 * dpr, 64 * dpr);
}
