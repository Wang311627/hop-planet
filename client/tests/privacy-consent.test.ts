import { describe, expect, it } from 'vitest';
import { PrivacyConsent, PRIVACY_CONSENT_KEY, PRIVACY_CONSENT_VERSION } from '../src/legal/consent';
import { parseMarkdown, blocksToText } from '../src/legal/markdown';
import { legalBlocks, LEGAL_TITLES, PRIVACY_BRIEF } from '../src/legal/content';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    get: (key: string) => map.get(key) ?? null,
    set: (key: string, value: string) => void map.set(key, value),
    map,
  };
}

describe('隐私同意状态', () => {
  it('首次启动默认未同意', () => {
    const consent = new PrivacyConsent(memoryStorage());
    expect(consent.agreed).toBe(false);
    expect(consent.agreedAt).toBeNull();
  });

  it('同意后持久化，重新读取仍为已同意', () => {
    const storage = memoryStorage();
    new PrivacyConsent(storage).agree(1700000000000);

    const raw = storage.get(PRIVACY_CONSENT_KEY);
    expect(raw).toBeTruthy();
    const record = JSON.parse(raw!);
    expect(record).toEqual({ agreed: true, version: PRIVACY_CONSENT_VERSION, at: 1700000000000 });

    const reloaded = new PrivacyConsent(storage);
    expect(reloaded.agreed).toBe(true);
    expect(reloaded.agreedAt).toBe(1700000000000);
  });

  it('版本不一致需要重新同意', () => {
    const storage = memoryStorage();
    new PrivacyConsent(storage, 1).agree();
    expect(new PrivacyConsent(storage, 1).agreed).toBe(true);
    expect(new PrivacyConsent(storage, 2).agreed).toBe(false);
  });

  it('损坏数据 / 空值按未同意处理', () => {
    const storage = memoryStorage();
    storage.set(PRIVACY_CONSENT_KEY, '{oops');
    expect(new PrivacyConsent(storage).agreed).toBe(false);
    storage.set(PRIVACY_CONSENT_KEY, '');
    expect(new PrivacyConsent(storage).agreed).toBe(false);
  });

  it('reset 后重新变为未同意', () => {
    const storage = memoryStorage();
    const consent = new PrivacyConsent(storage);
    consent.agree();
    expect(consent.agreed).toBe(true);
    consent.reset();
    expect(consent.agreed).toBe(false);
  });

  it('存储写入失败不抛错', () => {
    const consent = new PrivacyConsent({
      get: () => null,
      set: () => {
        throw new Error('quota');
      },
    });
    expect(() => consent.agree()).not.toThrow();
    expect(consent.agreed).toBe(false);
  });
});

describe('法务文案解析', () => {
  it('隐私政策包含标题、表格与占位主体信息', () => {
    const blocks = legalBlocks('privacy');
    expect(blocks[0]).toMatchObject({ kind: 'h1' });
    expect(blocks.some((b) => b.kind === 'row')).toBe(true);
    const text = blocksToText(blocks);
    expect(text).toContain('微信 OpenID');
    expect(text).toContain('【待填】');
    expect(text).not.toContain('**');
  });

  it('用户协议可解析且包含必备条款', () => {
    const blocks = legalBlocks('terms');
    const text = blocksToText(blocks);
    expect(blocks.length).toBeGreaterThan(10);
    expect(text).toContain('用户协议');
    expect(text).toContain('【待填】');
  });

  it('保留列表、引用与分隔线语义', () => {
    const blocks = parseMarkdown('# 标题\n\n> 引用\n\n1. 第一条\n- 第二条\n\n---\n\n| A | B |\n| --- | --- |\n| 1 | 2 |');
    expect(blocks.map((b) => b.kind)).toEqual(['h1', 'quote', 'li', 'li', 'hr', 'row', 'row']);
    expect(blocks[5].cells).toEqual(['A', 'B']);
  });

  it('标题与简述文案存在且明确待填', () => {
    expect(LEGAL_TITLES.privacy).toBe('隐私政策');
    expect(LEGAL_TITLES.terms).toBe('用户协议');
    expect(PRIVACY_BRIEF).toContain('【待填】');
    expect(PRIVACY_BRIEF).toContain('不同意');
  });
});
