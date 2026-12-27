/**
 * 小游戏音频的类型面（W7f）
 *
 * 只描述用到的 wx API 子集，方便单测注入假实现；运行时不引入任何 DOM 类型。
 */

export interface InnerAudioLike {
  src: string;
  volume: number;
  loop: boolean;
  playbackRate?: number;
  play(): void;
  stop(): void;
  pause?(): void;
  destroy?(): void;
  onError?(cb: (err: unknown) => void): void;
  onEnded?(cb: () => void): void;
}

/** 能力探测用的宿主对象（wx 全局或单测里的假 wx） */
export interface MiniAudioHost {
  createInnerAudioContext?: () => InnerAudioLike;
  /** 基础库 2.19.0+：返回 WebAudioContext（接口与浏览器 AudioContext 基本一致） */
  createWebAudioContext?: () => unknown;
}
