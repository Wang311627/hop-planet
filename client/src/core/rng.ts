/**
 * 种子与随机数（shared 真源）
 *
 * 实现位于 shared/rng.js，客户端 / Node 服务 / 云函数共用同一份文件。
 */

export { dateKeyCN, deriveSeed, fmix32, fnv1a32, mulberry32, seedHex } from '../../../shared/rng.js';
