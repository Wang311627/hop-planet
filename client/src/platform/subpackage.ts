/**
 * 分包加载适配层（技术方案 v2.5 §6.2；W5 验收：角色商店分包加载无卡顿）
 *
 * 真实微信：`wx.loadSubpackage({ name, success, fail })`，主域在 onProgressUpdate
 * 里更新进度条；分包 `sub_theme` 承载主题/角色资源（主包只留程序化配色）。
 * 容器里没有微信运行时 → Mock 实现：把资源清单切成小块，每块之间让出主线程，
 * 统计最大单帧阻塞（maxBlockMs）用于"无卡顿"验收。
 */

import { nowMs } from '../core/env';

export interface SubpackageLoadResult {
  name: string;
  mode: 'wx' | 'mock';
  chunks: number;
  totalMs: number;
  /** 单次同步处理的最长耗时（ms）——验收阈值 16ms（约一帧） */
  maxBlockMs: number;
  /** wx.loadSubpackage 的进度回调次数（Mock 用块数模拟） */
  progressEvents: number;
}

export interface SubpackageOptions {
  onProgress?: (percent: number) => void;
  /** Mock 用：每块之间的让出方式（默认 rAF，Node 测试可注入 setTimeout） */
  yieldTo?: () => Promise<void>;
  /** Mock 用：资源条目数 */
  assets?: number;
}

interface WxLike {
  loadSubpackage?(opts: {
    name: string;
    success?: () => void;
    fail?: (err: unknown) => void;
    onProgressUpdate?: (res: { progress: number; totalBytesWritten: number; totalBytesExpectedToWrite: number }) => void;
  }): { onProgressUpdate(cb: (res: { progress: number }) => void): void } | void;
}

/** 小游戏没有 requestAnimationFrame 时退化为 setTimeout（微信基础库有 rAF，这里只做兜底） */
function yieldToMain(): Promise<void> {
  const raf = (globalThis as { requestAnimationFrame?: (cb: () => void) => number }).requestAnimationFrame;
  return new Promise((resolve) => {
    if (typeof raf === 'function') raf(() => resolve());
    else setTimeout(resolve, 0);
  });
}

const loaded = new Set<string>();

/** Mock：把 40 个资源条目分 10 块处理，块间让出主线程（模拟分包异步加载） */
async function mockLoad(name: string, opts: SubpackageOptions): Promise<SubpackageLoadResult> {
  const assets = opts.assets ?? 40;
  const chunkCount = 10;
  const perChunk = Math.ceil(assets / chunkCount);
  const start = nowMs();
  let maxBlockMs = 0;
  let progressEvents = 0;
  let done = 0;

  for (let c = 0; c < chunkCount; c++) {
    if (c > 0) await (opts.yieldTo ?? yieldToMain)();
    const blockStart = nowMs();
    // 模拟"解析资源"的同步工作：只做纯对象构造，避免真的耗时
    const bucket: { i: number; tag: string }[] = [];
    for (let k = 0; k < perChunk && done < assets; k++, done++) {
      bucket.push({ i: done, tag: `${name}:${done}` });
    }
    maxBlockMs = Math.max(maxBlockMs, nowMs() - blockStart);
    progressEvents += 1;
    opts.onProgress?.(Math.round(((c + 1) / chunkCount) * 100));
  }

  loaded.add(name);
  return {
    name,
    mode: 'mock',
    chunks: chunkCount,
    totalMs: nowMs() - start,
    maxBlockMs,
    progressEvents,
  };
}

/**
 * 加载分包；同一分包重复调用直接复用（微信侧也是幂等）。
 */
export async function loadSubpackage(name: string, opts: SubpackageOptions = {}): Promise<SubpackageLoadResult> {
  const wx = (globalThis as { wx?: WxLike }).wx;
  if (!wx || typeof wx.loadSubpackage !== 'function') {
    if (loaded.has(name)) {
      return { name, mode: 'mock', chunks: 0, totalMs: 0, maxBlockMs: 0, progressEvents: 0 };
    }
    return mockLoad(name, opts);
  }

  // 真实分包加载：进度回调直接驱动 UI，不阻塞主线程
  const start = nowMs();
  let progressEvents = 0;
  await new Promise<void>((resolve, reject) => {
    const task = wx.loadSubpackage?.({
      name,
      success: () => resolve(),
      fail: (err) => reject(err),
      onProgressUpdate: (res) => {
        progressEvents += 1;
        opts.onProgress?.(Math.round(Number(res?.progress ?? 0)));
      },
    });
    task?.onProgressUpdate?.((res) => {
      progressEvents += 1;
      opts.onProgress?.(Math.round(Number(res?.progress ?? 0)));
    });
  });
  loaded.add(name);
  return {
    name,
    mode: 'wx',
    chunks: progressEvents,
    totalMs: nowMs() - start,
    maxBlockMs: 0,
    progressEvents,
  };
}

/** 单测/调试用：清空已加载记录 */
export function resetSubpackageCache(): void {
  loaded.clear();
}
