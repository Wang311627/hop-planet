/**
 * 音效接口（W7f）
 *
 * Web 用 Sfx（WebAudio 实时合成），小游戏用 MiniSfx（InnerAudio 池 /
 * wx WebAudio / 静默降级）。AppCore 只依赖本接口，事件语义完全一致。
 */

import type { JudgeType } from '../core/types';

export interface SfxApi {
  /** 当前开关状态（与 Profile.sfx 同步） */
  readonly enabled: boolean;
  /** 用户手势里调用一次，解锁音频上下文 */
  unlock(): void;
  /** 切换开关，返回切换后的状态 */
  toggle(): boolean;
  setEnabled(on: boolean): void;

  /** 4 档判定 + 落空；PERFECT 按连击升调 */
  judge(type: JudgeType, combo?: number): void;
  /** 起跳：力度越大音越高 */
  jump(power01: number): void;
  /** 蓄力长音 */
  startCharge(): void;
  updateCharge(power01: number): void;
  stopCharge(): void;
  /** 结算：破纪录三音 / 普通单音 */
  result(isBest: boolean): void;
  /** 按钮 / 提示 */
  tap(): void;
  fragileCrack(): void;
  milestone(): void;
  gameOver(): void;

  /** 切后台 / 音频中断时静音（可选能力，Web 入口不调用） */
  suspend?(): void;
  resume?(): void;
}
