/**
 * W7f：小游戏音效管理器
 *
 * 覆盖：能力探测（InnerAudio → WebAudio → 静默）、音频池复用、开关、
 * 切后台静音、创建/播放失败静默降级、按钮去重、蓄力变调；
 * 另加一组 Web Sfx 参数回归（确保外置 spec 后 Web 音高不变）。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { MiniSfx } from '../../minigame/src/audio/MiniSfx';
import type { InnerAudioLike } from '../../minigame/src/audio/types';
import { Sfx } from '../src/game/Sfx';
import type { Tables } from '../src/core/tables';

/** MiniSfx 只用到 combo 表（PERFECT 升调） */
const tables = {
  combo: [
    { sfxPitchMilli: 1000 },
    { sfxPitchMilli: 1040 },
    { sfxPitchMilli: 1100 },
    { sfxPitchMilli: 1180 },
    { sfxPitchMilli: 1280 },
    { sfxPitchMilli: 1420 },
  ],
} as unknown as Tables;

class FakeAudio implements InnerAudioLike {
  src = '';
  volume = 1;
  loop = false;
  playbackRate = 1;
  playCalls = 0;
  stopCalls = 0;
  failPlay = false;
  private ended: (() => void) | null = null;
  private errored: ((err: unknown) => void) | null = null;

  play(): void {
    if (this.failPlay) throw new Error('play failed');
    this.playCalls++;
  }

  stop(): void {
    this.stopCalls++;
  }

  onEnded(cb: () => void): void {
    this.ended = cb;
  }

  onError(cb: (err: unknown) => void): void {
    this.errored = cb;
  }

  finish(): void {
    this.ended?.();
  }

  failAsync(): void {
    this.errored?.(new Error('decode failed'));
  }
}

function innerHost() {
  const created: FakeAudio[] = [];
  return {
    created,
    host: {
      createInnerAudioContext: () => {
        const audio = new FakeAudio();
        created.push(audio);
        return audio;
      },
    },
  };
}

function freqParam() {
  const touched: number[] = [];
  return {
    touched,
    value: 0,
    setValueAtTime(v: number) {
      touched.push(v);
    },
    exponentialRampToValueAtTime(v: number) {
      touched.push(v);
    },
    setTargetAtTime(v: number) {
      touched.push(v);
    },
  };
}

/** 最小 AudioContext 假实现：记录振荡器频率与增益 */
function fakeAudioContext() {
  const oscillators: { type: string; frequency: ReturnType<typeof freqParam> }[] = [];
  const masterGains: { value: number }[] = [];
  const ctx = {
    currentTime: 0,
    destination: {},
    state: 'running',
    createOscillator() {
      const freq = freqParam();
      const osc = {
        type: 'sine',
        frequency: freq,
        connect() {},
        start() {},
        stop() {},
      };
      oscillators.push(osc);
      return osc;
    },
    createGain() {
      const gain = {
        value: 0,
        gain: {
          value: 0,
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          exponentialRampToValueAtTime() {},
          setTargetAtTime() {},
        },
        connect() {},
      };
      masterGains.push(gain.gain);
      return gain;
    },
    resume: () => Promise.resolve(),
    suspend: () => Promise.resolve(),
  };
  return { ctx: ctx as unknown as AudioContext, oscillators, masterGains };
}

afterEach(() => {
  vi.restoreAllMocks();
});

/** 从末尾取第 n 个（n=1 即最后一个；ES2020 没有 Array.at） */
function nth<T>(arr: T[], fromEnd: number): T | undefined {
  return arr[arr.length - fromEnd];
}

describe('W7f 小游戏音效：能力探测', () => {
  it('没有任何音频 API → 静默模式，所有事件都不抛错', () => {
    const sfx = new MiniSfx({}, tables);
    expect(sfx.mode).toBe('silent');
    expect(() => {
      sfx.unlock();
      sfx.judge('PERFECT', 3);
      sfx.judge('SAFE');
      sfx.judge('RISKY');
      sfx.judge('SNAPPED');
      sfx.judge('MISS');
      sfx.jump(0.6);
      sfx.startCharge();
      sfx.updateCharge(0.5);
      sfx.stopCharge();
      sfx.result(true);
      sfx.tap();
      sfx.fragileCrack();
      sfx.milestone();
      sfx.gameOver();
      sfx.suspend();
      sfx.resume();
      sfx.setEnabled(false);
      sfx.setEnabled(true);
    }).not.toThrow();
    expect(sfx.stats()).toMatchObject({ mode: 'silent', inner: null });
  });

  it('同时具备 InnerAudio 与 WebAudio 时优先 InnerAudio', () => {
    const { host } = innerHost();
    const sfx = new MiniSfx(
      { ...host, createWebAudioContext: () => fakeAudioContext().ctx },
      tables,
    );
    expect(sfx.mode).toBe('inner');
  });

  it('只有 wx.createWebAudioContext 时用实时合成（复用 Sfx）', () => {
    const { ctx, oscillators } = fakeAudioContext();
    const sfx = new MiniSfx({ createWebAudioContext: () => ctx }, tables);
    expect(sfx.mode).toBe('webaudio');
    sfx.unlock();
    sfx.judge('PERFECT', 2);
    sfx.milestone();
    sfx.startCharge();
    sfx.updateCharge(1);
    sfx.stopCharge();
    sfx.gameOver();
    expect(oscillators.length).toBeGreaterThanOrEqual(6);
    // PERFECT 第二档音高：1320 × 1.04
    expect(oscillators[1].frequency.touched[0]).toBeCloseTo(1320 * 1.04, 3);
  });
});

describe('W7f 小游戏音效：音频池与开关', () => {
  it('全局音频池：同音效播完复用同一上下文，不随播放次数增长', () => {
    const { created, host } = innerHost();
    const sfx = new MiniSfx(host, tables);

    sfx.judge('PERFECT');
    expect(created.length).toBe(1);
    expect(created[0].src).toBe('assets/audio/judge_perfect.wav');
    created[0].finish(); // 模拟 onEnded

    sfx.judge('PERFECT');
    expect(created.length).toBe(1);
    expect(created[0].playCalls).toBe(2);

    const stats = sfx.stats();
    expect(stats.inner).toMatchObject({ contexts: 1, plays: 2, degraded: false });
  });

  it('池上限 6 + 蓄力 1：大量事件也不会无限创建上下文', () => {
    const { created, host } = innerHost();
    const sfx = new MiniSfx(host, tables);
    const events = ['SAFE', 'RISKY', 'SNAPPED', 'MISS', 'PERFECT'] as const;
    for (let i = 0; i < 40; i++) sfx.judge(events[i % events.length]);
    expect(created.length).toBe(6);
    expect(sfx.stats().inner?.plays).toBe(40);

    sfx.startCharge();
    expect(created.length).toBe(7);
    expect(created.some((a) => a.src.endsWith('charge.wav'))).toBe(true);
  });

  it('全部游戏事件都能映射到对应 WAV（蓄力/判定/起跳/里程碑/按钮/结算）', () => {
    const { host } = innerHost();
    const sfx = new MiniSfx(host, tables);
    sfx.startCharge();
    sfx.updateCharge(0.5);
    sfx.stopCharge();
    sfx.judge('PERFECT');
    sfx.judge('SAFE');
    sfx.judge('RISKY');
    sfx.judge('SNAPPED');
    sfx.judge('MISS');
    sfx.jump(0);
    sfx.jump(0.5);
    sfx.jump(1);
    sfx.milestone();
    sfx.fragileCrack();
    sfx.tap();
    sfx.result(true);
    sfx.result(false);
    sfx.gameOver();

    const keys = new Set(sfx.stats().inner?.played ?? []);
    expect([...keys].sort()).toEqual(
      [
        'charge',
        'fragile',
        'gameover',
        'judge_miss',
        'judge_perfect',
        'judge_risky',
        'judge_safe',
        'judge_snapped',
        'jump_high',
        'jump_low',
        'jump_mid',
        'milestone',
        'result',
        'result_best',
        'tap',
      ].sort(),
    );
  });

  it('连击 ≥5 切换到升调版 Perfect', () => {
    const { created, host } = innerHost();
    const sfx = new MiniSfx(host, tables);
    sfx.judge('PERFECT', 6);
    expect(created[0].src).toBe('assets/audio/judge_perfect_hi.wav');
    expect(sfx.stats().inner?.played).toContain('judge_perfect_hi');
  });

  it('关闭音效后不播放，重新打开恢复；关闭时停掉池内实例', () => {
    const { created, host } = innerHost();
    let now = 0;
    const sfx = new MiniSfx(host, tables, { now: () => now });
    sfx.tap();
    expect(created[0].playCalls).toBe(1);

    sfx.setEnabled(false);
    expect(sfx.enabled).toBe(false);
    expect(created[0].stopCalls).toBeGreaterThan(0);

    now = 100;
    sfx.tap();
    expect(created[0].playCalls).toBe(1);

    sfx.setEnabled(true);
    now = 200;
    sfx.tap();
    expect(created[0].playCalls).toBe(2);
    expect(sfx.toggle()).toBe(false);
  });

  it('按钮 tap 40ms 内只响一次（避免 UI 与业务层叠音）', () => {
    const { host } = innerHost();
    let now = 1000;
    const sfx = new MiniSfx(host, tables, { now: () => now });
    sfx.tap();
    sfx.tap();
    expect(sfx.stats().inner?.plays).toBe(1);
    now += 41;
    sfx.tap();
    expect(sfx.stats().inner?.plays).toBe(2);
  });

  it('蓄力：loop 播放、按力度变调、停止时复位并 stop', () => {
    const { created, host } = innerHost();
    const sfx = new MiniSfx(host, tables);
    sfx.startCharge();
    const charge = created.find((a) => a.src.endsWith('charge.wav'));
    expect(charge).toBeDefined();
    expect(charge?.loop).toBe(true);
    expect(charge?.playbackRate).toBeCloseTo(0.8, 3);

    sfx.updateCharge(1);
    expect(charge?.playbackRate).toBeCloseTo(1.35, 3);

    sfx.stopCharge();
    expect(charge?.loop).toBe(false);
    expect(charge?.stopCalls).toBe(1);
  });

  it('切后台：停掉全部实例且不再出声，回前台恢复', () => {
    const { created, host } = innerHost();
    const sfx = new MiniSfx(host, tables);
    sfx.judge('MISS');
    const plays = sfx.stats().inner?.plays ?? 0;

    sfx.suspend();
    expect(created.every((a) => a.stopCalls > 0)).toBe(true);
    sfx.judge('MISS');
    expect(sfx.stats().inner?.plays).toBe(plays);

    sfx.resume();
    sfx.judge('MISS');
    expect(sfx.stats().inner?.plays).toBe(plays + 1);
  });
});

describe('W7f 小游戏音效：失败静默降级', () => {
  it('wx WebAudio 调用抛错 → 丢弃后端并静默降级', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ctx = {
      currentTime: 0,
      destination: {},
      createGain: () => ({
        gain: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} },
        connect() {},
      }),
      createOscillator: () => {
        throw new Error('no oscillator');
      },
      resume: () => Promise.resolve(),
      suspend: () => Promise.resolve(),
    };
    const sfx = new MiniSfx({ createWebAudioContext: () => ctx }, tables);
    expect(sfx.mode).toBe('webaudio');
    sfx.unlock();
    expect(() => sfx.judge('SAFE')).not.toThrow();
    expect(sfx.stats().mode).toBe('silent');
    expect(() => {
      sfx.milestone();
      sfx.startCharge();
      sfx.tap();
    }).not.toThrow();
  });

  it('创建上下文抛错 → 不抛出，累计 3 次后标记降级', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sfx = new MiniSfx(
      {
        createInnerAudioContext: () => {
          throw new Error('no audio device');
        },
      },
      tables,
    );
    expect(sfx.mode).toBe('inner');
    expect(() => {
      sfx.tap();
      sfx.judge('SAFE');
      sfx.milestone();
    }).not.toThrow();
    expect(sfx.stats().inner).toMatchObject({ degraded: true, errors: 3, contexts: 0 });
    // 降级后再调用仍然安全
    expect(() => sfx.judge('MISS')).not.toThrow();
  });

  it('play() 抛错 → 吞掉并降级；onError 只记一次', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const created: FakeAudio[] = [];
    const sfx = new MiniSfx(
      {
        createInnerAudioContext: () => {
          const audio = new FakeAudio();
          audio.failPlay = true;
          created.push(audio);
          return audio;
        },
      },
      tables,
    );
    expect(() => {
      sfx.tap();
      sfx.judge('SAFE');
      sfx.fragileCrack();
    }).not.toThrow();
    expect(created.length).toBeGreaterThan(0);
    expect(sfx.stats().inner?.degraded).toBe(true);

    const ok = innerHost();
    const sfx2 = new MiniSfx(ok.host, tables);
    sfx2.tap();
    ok.created[0].failAsync();
    expect(sfx2.stats().inner?.errors).toBe(1);
    expect(sfx2.stats().inner?.degraded).toBe(false);
  });
});

describe('W7f Web 音效参数回归（外置 spec 后行为不变）', () => {
  it('四档判定 / 里程碑 / 结算 / 滑音频率与旧实现一致', () => {
    const { ctx, oscillators } = fakeAudioContext();
    const sfx = new Sfx(tables, () => ctx);
    sfx.unlock();

    sfx.judge('SAFE');
    expect(nth(oscillators, 1)?.frequency.touched[0]).toBe(620);
    sfx.judge('RISKY');
    expect(nth(oscillators, 2)?.frequency.touched[0]).toBe(300);
    expect(nth(oscillators, 1)?.frequency.touched[0]).toBe(150);
    sfx.judge('SNAPPED');
    expect(nth(oscillators, 1)?.frequency.touched.slice(0, 2)).toEqual([220, 520]);
    sfx.judge('MISS');
    expect(nth(oscillators, 1)?.frequency.touched.slice(0, 2)).toEqual([320, 70]);

    const before = oscillators.length;
    sfx.judge('PERFECT', 6);
    expect(oscillators.length - before).toBe(2);
    expect(nth(oscillators, 2)?.frequency.touched[0]).toBeCloseTo(880 * 1.42, 3);
    expect(nth(oscillators, 1)?.frequency.touched[0]).toBeCloseTo(1320 * 1.42, 3);

    const beforeMs = oscillators.length;
    sfx.milestone();
    expect(oscillators.length - beforeMs).toBe(3);
    expect(oscillators.slice(-3).map((o) => o.frequency.touched[0])).toEqual([660, 990, 1320]);

    const beforeResult = oscillators.length;
    sfx.result(true);
    expect(oscillators.length - beforeResult).toBe(3);
    expect(oscillators.slice(-3).map((o) => o.frequency.touched[0])).toEqual([523.25, 659.25, 880]);

    sfx.jump(1);
    expect(nth(oscillators, 1)?.frequency.touched.slice(0, 2)).toEqual([440, 720]);
  });
});
