/**
 * 性能采样（W6）
 *
 * 口径：
 *   - fps 由「平均帧间隔」换算（1000 / avgMs），避免瞬时抖动让数字虚高；
 *   - p95 帧时间用最近 N 帧（默认 600 ≈ 10s@60fps）排序取值，衡量卡顿尾部；
 *   - 浏览器脚本只负责采集，纯计算在这里，便于单测复现。
 */

export interface FrameSummary {
  frames: number;
  fps: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
}

export function percentile(samples: number[], p: number): number {
  if (samples.length === 0) return 0;
  const sorted = samples.slice().sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export function summarizeFrames(samples: number[]): FrameSummary {
  const valid = samples.filter((ms) => Number.isFinite(ms) && ms > 0);
  if (valid.length === 0) return { frames: 0, fps: 0, avgMs: 0, p95Ms: 0, maxMs: 0 };
  const total = valid.reduce((s, ms) => s + ms, 0);
  const avg = total / valid.length;
  return {
    frames: valid.length,
    fps: avg > 0 ? 1000 / avg : 0,
    avgMs: avg,
    p95Ms: percentile(valid, 95),
    maxMs: Math.max(...valid),
  };
}

/** 滚动窗口：主循环每帧 push 一次，随时取最近一段的汇总 */
export class FrameWindow {
  private samples: number[] = [];

  constructor(private readonly capacity = 600) {}

  push(frameMs: number): void {
    if (!Number.isFinite(frameMs) || frameMs <= 0) return;
    this.samples.push(frameMs);
    if (this.samples.length > this.capacity) this.samples.shift();
  }

  reset(): void {
    this.samples = [];
  }

  get size(): number {
    return this.samples.length;
  }

  summary(): FrameSummary {
    return summarizeFrames(this.samples);
  }
}
