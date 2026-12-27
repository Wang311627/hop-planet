/**
 * 法务文案（唯一真源：仓库内 privacy.md / terms.md）
 *
 * 这两份 md 从 /home/trae/hop-planet/launch-package 同步而来（tools/sync-legal.mjs），
 * 通过 Vite `?raw` 打进 Web 与小游戏包，不依赖外链、不在运行时请求。
 * 主体信息按文档保留【待填】，不做任何伪造。
 */

import privacyMd from './privacy.md?raw';
import termsMd from './terms.md?raw';
import { parseMarkdown, type LegalBlock } from './markdown';

export type LegalDocKey = 'privacy' | 'terms';

export const LEGAL_TITLES: Record<LegalDocKey, string> = {
  privacy: '隐私政策',
  terms: '用户协议',
};

export const PRIVACY_BRIEF =
  '欢迎来到《跳跳星球》。开始前请阅读并同意《隐私政策》和《用户协议》。' +
  '我们遵循最小必要原则，仅在提供每日挑战、存档与排行榜功能时处理必要信息；' +
  '运营者、联系方式等主体信息仍为【待填】，将在上线前补齐。' +
  '如不同意，将无法进入游戏。';

export const LEGAL_BLOCKS: Record<LegalDocKey, LegalBlock[]> = {
  privacy: parseMarkdown(privacyMd),
  terms: parseMarkdown(termsMd),
};

export function legalBlocks(key: LegalDocKey): LegalBlock[] {
  return LEGAL_BLOCKS[key];
}
