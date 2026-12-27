/**
 * 隐私同意状态（Web / 小游戏共用）
 *
 * 口径：
 *   - 只在用户点击「同意并继续」后写入本地存储，值带版本号；
 *   - 版本变化视为未同意，需要重新弹窗（隐私政策重大变更时递增）；
 *   - 存储不可用（隐私模式 / 存储写满）时按未同意处理，不阻塞渲染。
 */

export const PRIVACY_CONSENT_VERSION = 1;
export const PRIVACY_CONSENT_KEY = 'hop.privacy.consent.v1';

export interface ConsentStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

interface ConsentRecord {
  agreed: true;
  version: number;
  at: number;
}

export class PrivacyConsent {
  constructor(
    private readonly storage: ConsentStorage,
    readonly version: number = PRIVACY_CONSENT_VERSION,
  ) {}

  /** 已同意且版本匹配 */
  get agreed(): boolean {
    try {
      const raw = this.storage.get(PRIVACY_CONSENT_KEY);
      if (!raw) return false;
      const record = JSON.parse(raw) as Partial<ConsentRecord>;
      return record.agreed === true && record.version === this.version;
    } catch {
      return false;
    }
  }

  /** 同意时间（未同意返回 null） */
  get agreedAt(): number | null {
    try {
      const raw = this.storage.get(PRIVACY_CONSENT_KEY);
      if (!raw) return null;
      const record = JSON.parse(raw) as Partial<ConsentRecord>;
      if (record.agreed !== true || record.version !== this.version) return null;
      return typeof record.at === 'number' ? record.at : null;
    } catch {
      return null;
    }
  }

  agree(at: number = Date.now()): void {
    const record: ConsentRecord = { agreed: true, version: this.version, at };
    try {
      this.storage.set(PRIVACY_CONSENT_KEY, JSON.stringify(record));
    } catch {
      // 存储失败：本次会话仍可继续，但下次启动会再次弹窗
    }
  }

  /** 撤回 / 调试：清空同意记录 */
  reset(): void {
    try {
      this.storage.set(PRIVACY_CONSENT_KEY, '');
    } catch {
      // 忽略
    }
  }
}
