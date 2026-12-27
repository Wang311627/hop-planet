/**
 * InnerAudioContext 音频池（W7f）
 *
 * 设计：
 *   - 一次性音效共用一个 6 槽池（首次播放按需创建，之后复用），
 *     不同音效只切换 `src`，不再每次事件 new 音频对象；
 *   - loop 音效（蓄力）单独 1 个上下文，避免被按钮音抢走；
 *     合计最多 7 个 InnerAudioContext，低于微信的同时实例上限；
 *   - 优先空闲槽；全忙时轮转覆盖（短音效被打断可接受）；
 *   - 任何 wx 调用都可能抛错/异步失败：统一 catch，累计 3 次后整体静默降级，
 *     只 warn 一次，绝不影响对局；
 *   - 切后台统一 stopAll，回来后可继续复用同一批上下文。
 */

import type { InnerAudioLike } from './types';

interface Slot {
  ctx: InnerAudioLike;
  busy: boolean;
  /** 当前挂载的音效 key（空 = 还没设过 src） */
  key: string;
}

export interface InnerAudioStats {
  contexts: number;
  plays: number;
  errors: number;
  degraded: boolean;
  /** 当前上下文挂载的 key */
  keys: string[];
  /** 本次会话播放过的 key（覆盖验收用） */
  played: string[];
}

/** 一次性音效的全局槽位上限 */
const POOL_SIZE = 6;
/** 累计错误达到该值后静默 */
const MAX_ERRORS = 3;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export class InnerAudioEngine {
  private readonly pool: Slot[] = [];
  private readonly loops = new Map<string, Slot>();
  private readonly playedKeys = new Set<string>();
  private muted = false;
  private broken = false;
  private errors = 0;
  private plays = 0;
  private contexts = 0;
  private cursor = 0;
  private warned = false;

  constructor(
    private readonly create: () => InnerAudioLike,
    /** 包内相对路径前缀（InnerAudioContext 支持本地路径） */
    private readonly base = 'assets/audio/',
  ) {}

  get degraded(): boolean {
    return this.broken;
  }

  /** 播放某个音效；失败静默返回 */
  play(key: string, volume: number, loop = false, rate = 1): void {
    if (this.broken || this.muted) return;
    const slot = loop ? this.loopSlot(key) : this.pickOneShot(key);
    if (!slot) return;
    const audio = slot.ctx;
    try {
      if (slot.busy) {
        try {
          audio.stop();
        } catch {
          /* 未在播放 */
        }
      }
      // 同一个上下文换音效时才改 src（本地文件，微信侧会复用解码缓存）
      if (slot.key !== key) {
        audio.src = this.base + key + '.wav';
        slot.key = key;
      }
      audio.volume = clamp(volume, 0, 1);
      audio.loop = loop;
      try {
        audio.playbackRate = clamp(rate, 0.5, 2);
      } catch {
        /* 低版本不支持变速：保持 1.0 */
      }
      audio.play();
      slot.busy = true;
      this.plays++;
      this.playedKeys.add(key);
    } catch {
      slot.busy = false;
      this.fail('play', key);
    }
  }

  /** 调整正在 loop 的音效音高（蓄力力度） */
  setRate(key: string, rate: number): void {
    const slot = this.loops.get(key);
    if (!slot) return;
    try {
      slot.ctx.playbackRate = clamp(rate, 0.5, 2);
    } catch {
      /* 不支持 */
    }
  }

  stopKey(key: string): void {
    const stop = (slot: Slot): void => {
      try {
        slot.ctx.loop = false;
        slot.ctx.stop();
      } catch {
        /* 未在播放 */
      }
      slot.busy = false;
    };
    const loop = this.loops.get(key);
    if (loop) stop(loop);
    for (const slot of this.pool) {
      if (slot.key === key) stop(slot);
    }
  }

  stopAll(): void {
    for (const key of this.loops.keys()) this.stopKey(key);
    for (const slot of this.pool) {
      try {
        slot.ctx.loop = false;
        slot.ctx.stop();
      } catch {
        /* 未在播放 */
      }
      slot.busy = false;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.stopAll();
  }

  stats(): InnerAudioStats {
    const keys = [...this.loops.keys(), ...this.pool.map((s) => s.key)].filter((k) => k.length > 0);
    return {
      contexts: this.contexts,
      plays: this.plays,
      errors: this.errors,
      degraded: this.broken,
      keys: [...new Set(keys)],
      played: [...this.playedKeys],
    };
  }

  destroy(): void {
    for (const slot of [...this.loops.values(), ...this.pool]) {
      try {
        slot.ctx.destroy?.();
      } catch {
        /* 忽略 */
      }
    }
    this.loops.clear();
    this.pool.length = 0;
    this.broken = true;
  }

  /** loop 音效固定 1 个上下文 */
  private loopSlot(key: string): Slot | null {
    const existing = this.loops.get(key);
    if (existing) return existing;
    const slot = this.makeSlot('');
    if (!slot) return null;
    this.loops.set(key, slot);
    return slot;
  }

  /** 一次性音效：优先同 key/idle，其次 idle，池满则轮转覆盖 */
  private pickOneShot(key: string): Slot | null {
    const same = this.pool.find((s) => !s.busy && s.key === key);
    if (same) return same;
    const idle = this.pool.find((s) => !s.busy);
    if (idle) return idle;
    if (this.pool.length < POOL_SIZE) {
      const slot = this.makeSlot('');
      if (!slot) return null;
      this.pool.push(slot);
      return slot;
    }
    const slot = this.pool[this.cursor % this.pool.length];
    this.cursor++;
    return slot;
  }

  private makeSlot(key: string): Slot | null {
    try {
      const ctx = this.create();
      const slot: Slot = { ctx, busy: false, key };
      ctx.onEnded?.(() => {
        slot.busy = false;
      });
      ctx.onError?.(() => {
        slot.busy = false;
        this.fail('error', slot.key || 'unknown');
      });
      this.contexts++;
      return slot;
    } catch {
      this.fail('create', key || 'unknown');
      return null;
    }
  }

  private fail(where: string, key: string): void {
    this.errors++;
    if (!this.warned) {
      this.warned = true;
      try {
        console.warn(`[audio] InnerAudio 不可用（${where}:${key}），已静默降级`);
      } catch {
        /* 无 console 环境 */
      }
    }
    if (this.errors >= MAX_ERRORS) this.broken = true;
  }
}
