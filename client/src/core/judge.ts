/**
 * 落点判定（shared 真源，技术方案 v2.5 §1.4）
 *
 * 实现位于 shared/judge.js；客户端 / Node 服务 / 云函数共用。
 */

export { judgeLanding } from '../../../shared/judge.js';
export type { JudgeInput, JudgeOutput } from '../../../shared/types.js';
