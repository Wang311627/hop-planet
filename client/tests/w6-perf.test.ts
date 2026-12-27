/**
 * W6 验收：性能统计与包体门禁（纯函数，保证测量口径可复现）
 */

import { describe, expect, it } from 'vitest';
import { FrameWindow, percentile, summarizeFrames } from '../src/core/perf';
import {
  MAIN_LIMIT_BYTES,
  MAIN_TARGET_BYTES,
  SUB_THEME_LIMIT_BYTES,
  evaluateBudget,
  formatMb,
} from '../../shared/budget.js';

describe('W6 性能统计', () => {
  it('60fps 稳定帧 → fps≈60，p95 等于帧时间', () => {
    const frames = Array.from({ length: 300 }, () => 16.667);
    const s = summarizeFrames(frames);
    expect(s.frames).toBe(300);
    expect(s.fps).toBeCloseTo(60, 1);
    expect(s.p95Ms).toBeCloseTo(16.667, 2);
    expect(s.maxMs).toBeCloseTo(16.667, 2);
  });

  it('p95 反映卡顿尾部，不被单帧极值带偏', () => {
    const frames = [...Array.from({ length: 95 }, () => 16), 200, 33, 40, 50, 60];
    const s = summarizeFrames(frames);
    expect(s.p95Ms).toBeLessThanOrEqual(40);
    expect(s.maxMs).toBe(200);
  });

  it('空样本 / 非法值安全', () => {
    expect(summarizeFrames([])).toEqual({ frames: 0, fps: 0, avgMs: 0, p95Ms: 0, maxMs: 0 });
    expect(percentile([], 95)).toBe(0);
    expect(summarizeFrames([NaN, 0, -5, 16]).frames).toBe(1);
  });

  it('滚动窗口只保留最近 N 帧', () => {
    const w = new FrameWindow(5);
    for (let i = 0; i < 10; i++) w.push(10 + i);
    expect(w.size).toBe(5);
    const s = w.summary();
    expect(s.frames).toBe(5);
    expect(s.avgMs).toBeCloseTo(17, 5); // 最后 5 帧：15..19
    w.reset();
    expect(w.size).toBe(0);
  });
});

describe('W6 包体门禁', () => {
  it('预算常量与技术方案一致', () => {
    expect(MAIN_LIMIT_BYTES).toBe(Math.round(3.2 * 1024 * 1024));
    expect(MAIN_TARGET_BYTES).toBe(Math.round(2.57 * 1024 * 1024));
    expect(SUB_THEME_LIMIT_BYTES).toBe(1024 * 1024);
    expect(formatMb(MAIN_TARGET_BYTES)).toBe('2.57MB');
  });

  it('主包/分包双达标', () => {
    const r = evaluateBudget({ mainBytes: 1.2 * 1024 * 1024, subThemeBytes: 0.2 * 1024 * 1024 });
    expect(r.ok).toBe(true);
    expect(r.items.map((i) => i.name)).toEqual(['主包', 'sub_theme']);
    expect(r.message).toContain('通过');
  });

  it('主包超 3.2MB 或分包超 1MB 判定失败', () => {
    expect(evaluateBudget({ mainBytes: 3.3 * 1024 * 1024, subThemeBytes: 0 }).ok).toBe(false);
    expect(evaluateBudget({ mainBytes: 0, subThemeBytes: 1.1 * 1024 * 1024 }).ok).toBe(false);
    expect(
      evaluateBudget({ mainBytes: 1, subThemeBytes: 2 * 1024 * 1024 }).message,
    ).toContain('超限');
  });
});
