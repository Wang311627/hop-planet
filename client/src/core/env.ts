/**
 * 运行时环境探测（浏览器 / 微信小游戏共用）
 *
 * W7：小游戏没有 DOM，渲染层不能直接读全局，这里统一收口并给出安全兜底。
 * 浏览器里 `window` 就是 globalThis，所以读 globalThis 上的 innerWidth / devicePixelRatio
 * 与改造前取值完全一致（不出现 window 标识符，便于小游戏侧做静态检查）。
 */

type Scope = {
  devicePixelRatio?: number;
  innerWidth?: number;
  innerHeight?: number;
  performance?: { now?: () => number };
  AudioContext?: unknown;
};

function scope(): Scope {
  return globalThis as Scope;
}

/** 单调时钟：浏览器与微信基础库都有 performance，缺失时退回 Date.now */
export function nowMs(): number {
  const perf = scope().performance;
  return perf && typeof perf.now === 'function' ? perf.now() : Date.now();
}

/** 设备像素比（小游戏由调用方显式传入，这里只做 Web 兜底） */
export function deviceDpr(): number {
  return Math.max(1, Number(scope().devicePixelRatio) || 1);
}

/** 视口逻辑尺寸（CSS px）；小游戏由调用方显式传入 */
export function windowSize(): { w: number; h: number } {
  const g = scope();
  return { w: Number(g.innerWidth) || 0, h: Number(g.innerHeight) || 0 };
}

/** 是否具备 WebAudio（小游戏没有 OscillatorNode，音效自动降级为静音） */
export function hasWebAudio(): boolean {
  return typeof (globalThis as { AudioContext?: unknown }).AudioContext === 'function';
}
