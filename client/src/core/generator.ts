/**
 * 平台生成器（shared 真源，技术方案 v2.5 §4.2）
 *
 * 实现位于 shared/generator.js；客户端与服务端回放逐字节同源。
 */

export {
  LOOKAHEAD_LAYERS,
  PlatformGenerator,
  WINDOW_SIZE,
  generateLayers,
} from '../../../shared/generator.js';
export type { GeneratorOptions } from '../../../shared/generator.js';
