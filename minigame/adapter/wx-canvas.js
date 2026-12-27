/**
 * wx 画布 / 触摸适配（W6）
 *
 * 把小游戏的全局画布与触摸事件映射成渲染层与输入层需要的接口。
 * 布局基准仍是 750×1334 设计分辨率（技术方案 §1.2），按屏幕宽等比缩放。
 */

const DESIGN_W = 750;
const DESIGN_H = 1334;

function createGameCanvas() {
  const info = wx.getSystemInfoSync();
  const canvas = wx.createCanvas();
  const dpr = Math.min(info.pixelRatio || 1, 2);
  canvas.width = Math.round(info.windowWidth * dpr);
  canvas.height = Math.round(info.windowHeight * dpr);
  // 渲染层使用 CSS 像素；这里存一份逻辑尺寸供投影换算
  canvas._dpr = dpr;
  canvas._cssW = info.windowWidth;
  canvas._cssH = info.windowHeight;
  canvas._scale = Math.min(info.windowWidth / DESIGN_W, info.windowHeight / DESIGN_H);
  return canvas;
}

/**
 * @param {object} canvas
 * @param {{onPress:Function, onRelease:Function}} input
 */
function bindTouch(canvas, input) {
  const point = (t) => ({
    x: (t.clientX ?? t.x ?? 0) / (canvas._dpr || 1),
    y: (t.clientY ?? t.y ?? 0) / (canvas._dpr || 1),
  });
  wx.onTouchStart((e) => {
    const t = e.touches && e.touches[0];
    if (t) input.onPress(point(t));
  });
  wx.onTouchEnd((e) => {
    const t = e.changedTouches && e.changedTouches[0];
    input.onRelease(t ? point(t) : null);
  });
  wx.onTouchCancel(() => input.onRelease(null));
}

module.exports = { createGameCanvas, bindTouch, DESIGN_W, DESIGN_H };
