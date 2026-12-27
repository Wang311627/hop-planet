/**
 * Web 端隐私授权层（DOM）
 *
 * 首次启动必须先同意；未同意时不创建平台、不登录、不进入对局。
 * 同意后写入 localStorage，后续启动不再弹出；开始页/暂停页保留入口可再查看。
 * 文案来自 legal/content（与 launch-package 两份 md 一致，不引外链）。
 */

import type { ConsentStorage } from '../legal/consent';
import { PrivacyConsent, PRIVACY_CONSENT_KEY } from '../legal/consent';
import { legalBlocks, LEGAL_TITLES, PRIVACY_BRIEF, type LegalDocKey } from '../legal/content';
import type { LegalBlock } from '../legal/markdown';

function must<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`缺少 DOM 节点 #${id}`);
  return node as T;
}

/** localStorage 适配（隐私模式 / 禁用存储时不抛错，按未同意处理） */
export function browserConsentStorage(): ConsentStorage {
  return {
    get(key: string) {
      try {
        return window.localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    set(key: string, value: string) {
      try {
        window.localStorage.setItem(key, value);
      } catch {
        // 忽略：下次启动会再次弹窗
      }
    },
  };
}

function renderBlocks(container: HTMLElement, blocks: LegalBlock[]): void {
  container.textContent = '';
  for (const block of blocks) {
    let node: HTMLElement;
    switch (block.kind) {
      case 'h1':
      case 'h2':
      case 'h3':
        node = document.createElement('div');
        node.className = `legal-h${block.kind.slice(1)}`;
        node.textContent = block.text;
        break;
      case 'quote':
        node = document.createElement('blockquote');
        node.className = 'legal-quote';
        node.textContent = block.text;
        break;
      case 'li':
        node = document.createElement('div');
        node.className = 'legal-li';
        node.textContent = `• ${block.text}`;
        break;
      case 'row':
        node = document.createElement('div');
        node.className = 'legal-row';
        node.textContent = block.cells?.join(' ｜ ') ?? block.text;
        break;
      case 'hr':
        node = document.createElement('hr');
        node.className = 'legal-hr';
        break;
      default:
        node = document.createElement('p');
        node.className = 'legal-p';
        node.textContent = block.text;
    }
    container.appendChild(node);
  }
}

export class PrivacyGate {
  readonly consent: PrivacyConsent;

  private readonly root = must('privacy-gate');
  private readonly docWrap = must('privacy-doc-wrap');
  private readonly docBody = must('privacy-doc');
  private readonly docTitle = must('privacy-doc-title');
  private readonly gateView = must('privacy-gate-view');
  private readonly backBtn = must<HTMLButtonElement>('btn-privacy-doc-back');
  private readonly closeBtn = must<HTMLButtonElement>('btn-privacy-close');
  private readonly tip = must('privacy-tip');

  private resolver: (() => void) | null = null;
  private readOnly = false;

  constructor(storage: ConsentStorage = browserConsentStorage()) {
    this.consent = new PrivacyConsent(storage);
    must('privacy-brief').textContent = PRIVACY_BRIEF;

    must('btn-privacy-doc-privacy').addEventListener('click', () => this.showDoc('privacy'));
    must('btn-privacy-doc-terms').addEventListener('click', () => this.showDoc('terms'));
    this.backBtn.addEventListener('click', () => this.showGateView());
    this.closeBtn.addEventListener('click', () => this.close());
    must('btn-privacy-agree').addEventListener('click', () => this.agree());
    must('btn-privacy-decline').addEventListener('click', () => this.decline());
  }

  /** 首次启动：返回的 Promise 只在用户同意后 resolve */
  waitForAgree(): Promise<void> {
    this.readOnly = false;
    this.tip.classList.add('hidden');
    this.showGateView();
    this.root.classList.remove('hidden');
    document.body.dataset.privacy = 'gate';
    return new Promise((resolve) => {
      this.resolver = resolve;
    });
  }

  /** 开始页/暂停页入口：直接看文档 */
  openDoc(key: LegalDocKey): void {
    this.readOnly = true;
    this.root.classList.remove('hidden');
    this.docTitle.textContent = LEGAL_TITLES[key];
    renderBlocks(this.docBody, legalBlocks(key));
    this.docBody.scrollTop = 0;
    this.showDocView();
    document.body.dataset.privacy = 'doc';
  }

  private showDoc(key: LegalDocKey): void {
    this.docTitle.textContent = LEGAL_TITLES[key];
    renderBlocks(this.docBody, legalBlocks(key));
    this.docBody.scrollTop = 0;
    this.showDocView();
  }

  private showGateView(): void {
    this.gateView.classList.remove('hidden');
    this.docWrap.classList.add('hidden');
    this.backBtn.classList.add('hidden');
    this.closeBtn.classList.toggle('hidden', !this.readOnly);
    this.tip.classList.add('hidden');
  }

  private showDocView(): void {
    this.gateView.classList.add('hidden');
    this.docWrap.classList.remove('hidden');
    this.backBtn.classList.toggle('hidden', this.readOnly);
    this.closeBtn.classList.toggle('hidden', !this.readOnly);
  }

  private agree(): void {
    this.consent.agree();
    const resolve = this.resolver;
    this.resolver = null;
    this.readOnly = false;
    this.root.classList.add('hidden');
    delete document.body.dataset.privacy;
    resolve?.();
  }

  private decline(): void {
    this.tip.textContent = '你选择了不同意。未同意将无法进入游戏；可先查看两份文档，再决定是否同意。';
    this.tip.classList.remove('hidden');
  }

  private close(): void {
    this.root.classList.add('hidden');
    delete document.body.dataset.privacy;
    this.resolver = null;
  }
}

export { PRIVACY_CONSENT_KEY };
