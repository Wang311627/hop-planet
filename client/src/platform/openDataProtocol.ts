/**
 * 好友榜开放数据域协议（W7d）
 *
 * 微信要求好友关系数据只能在开放数据域（子域）里读写，主域与子域只能通过
 * `wx.getOpenDataContext().postMessage()` / `wx.onMessage()` 单向消息通信。
 * 这里定义两端共用的一份轻量协议（子域侧 minigame/open-data-domain/index.js 为纯 JS，
 * 常量与校验规则需要与本文保持一致）：
 *
 *   请求（主域 → 子域）
 *     { v: 1, type: 'req', id: 'hop_1_xxx', method: 'friendBoard' | 'report', payload?, ts }
 *   成功响应（子域 → 主域）
 *     { v: 1, type: 'res', id, ok: true, data, ts }
 *   失败响应（子域 → 主域）
 *     { v: 1, type: 'res', id, ok: false, error: { code, message }, ts }
 *
 * 约定：
 *   - 主域不发请求就收不到响应；响应必须带同一个 id，找不到 id 的响应直接丢弃
 *     （超时重试后迟到的旧响应不能串到新请求上）。
 *   - 非法 JSON / 非对象 / 版本或结构不符的消息一律丢弃，不抛异常，不打断渲染。
 *   - 只在「超时」时重试；子域明确返回的错误属于业务失败，不重试。
 *   - 子域不接触主域 DOM/Canvas，只回数据；主域负责展示。
 */

export const OPEN_DATA_PROTOCOL_VERSION = 1;
/** 子域读取的微信 KV key；value 内再分 wxgame / daily 两段 */
export const SCORE_KEY = 'score';
/** 单次请求超时；微信子域正常在几十毫秒内返回 */
export const OPEN_DATA_TIMEOUT_MS = 3000;
/** 超时后的重试次数（1 次 = 最多发 2 次） */
export const OPEN_DATA_RETRIES = 1;
/** 重试前的等待，避免子域刚好在忙 */
export const OPEN_DATA_RETRY_DELAY_MS = 200;

export type OpenDataMethod = 'friendBoard' | 'report';

export interface FriendBoardPayload {
  /** 预留：按日期过滤 daily 展示（当前子域返回全量好友） */
  dateKey?: string;
}

export interface ReportPayload {
  score: number;
  dailyScore: number;
  dateKey: string;
}

export interface OpenDataRequest {
  v: typeof OPEN_DATA_PROTOCOL_VERSION;
  type: 'req';
  id: string;
  method: OpenDataMethod;
  payload?: unknown;
  ts: number;
}

export interface OpenDataResponseOk {
  v: typeof OPEN_DATA_PROTOCOL_VERSION;
  type: 'res';
  id: string;
  ok: true;
  data: unknown;
  ts: number;
}

export interface OpenDataResponseErr {
  v: typeof OPEN_DATA_PROTOCOL_VERSION;
  type: 'res';
  id: string;
  ok: false;
  error: { code: string; message: string };
  ts: number;
}

export type OpenDataResponse = OpenDataResponseOk | OpenDataResponseErr;
export type OpenDataMessage = OpenDataRequest | OpenDataResponse;

export type OpenDataErrorCode =
  | 'TIMEOUT'
  | 'NO_CONTEXT'
  | 'BAD_MESSAGE'
  | 'SUB_DOMAIN_ERROR'
  | 'UNSUPPORTED_METHOD'
  | 'INVALID_PAYLOAD'
  | 'DISPOSED';

export class OpenDataError extends Error {
  constructor(
    readonly code: OpenDataErrorCode,
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'OpenDataError';
  }
}

/** 把 wx 传来的任意值（对象 / JSON 字符串 / 垃圾）解析成合法协议消息；不合法返回 null */
export function parseOpenDataMessage(raw: unknown): OpenDataMessage | null {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) return null;
    try {
      value = JSON.parse(text);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const msg = value as Record<string, unknown>;
  if (msg.v !== OPEN_DATA_PROTOCOL_VERSION) return null;
  if (msg.type !== 'req' && msg.type !== 'res') return null;
  if (typeof msg.id !== 'string' || msg.id.length === 0 || msg.id.length > 64) return null;

  if (msg.type === 'req') {
    if (typeof msg.method !== 'string' || msg.method.length === 0) return null;
    return msg as unknown as OpenDataRequest;
  }

  if (typeof msg.ok !== 'boolean') return null;
  if (msg.ok === false) {
    const error = msg.error as { code?: unknown; message?: unknown } | undefined;
    if (!error || typeof error.code !== 'string' || typeof error.message !== 'string') return null;
  }
  return msg as unknown as OpenDataResponse;
}

/** 协议消息的发送/订阅通道；真实实现包 wx，单测用内存实现 */
export interface OpenDataTransport {
  send(message: OpenDataRequest): void;
  /** 返回取消订阅函数（wx.onMessage 没有 off，真实实现为空函数） */
  subscribe(handler: (raw: unknown) => void): () => void;
}

export interface OpenDataClientOptions {
  timeoutMs?: number;
  retries?: number;
  retryDelayMs?: number;
  /** 请求 id 前缀，便于日志区分（默认 hop） */
  idPrefix?: string;
}

interface PendingRequest {
  id: string;
  method: OpenDataMethod;
  payload: unknown;
  attempts: number;
  timer: ReturnType<typeof setTimeout> | null;
  retryTimer: ReturnType<typeof setTimeout> | null;
  resolve: (data: unknown) => void;
  reject: (err: OpenDataError) => void;
}

/**
 * 协议客户端：负责请求 id、超时、重试、响应路由。
 * 与具体通道解耦，浏览器 / 小游戏 / 单测共用同一份逻辑。
 */
export class OpenDataClient {
  private readonly transport: OpenDataTransport;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly retryDelayMs: number;
  private readonly idPrefix: string;
  private readonly unsubscribe: () => void;
  private readonly pending = new Map<string, PendingRequest>();
  private seq = 0;
  private disposed = false;

  constructor(transport: OpenDataTransport, options: OpenDataClientOptions = {}) {
    this.transport = transport;
    this.timeoutMs = Math.max(1, options.timeoutMs ?? OPEN_DATA_TIMEOUT_MS);
    this.retries = Math.max(0, options.retries ?? OPEN_DATA_RETRIES);
    this.retryDelayMs = Math.max(0, options.retryDelayMs ?? OPEN_DATA_RETRY_DELAY_MS);
    this.idPrefix = options.idPrefix ?? 'hop';
    this.unsubscribe = transport.subscribe((raw) => this.onMessage(raw));
  }

  /** 未完成请求数（调试 / 测试用） */
  get pendingCount(): number {
    return this.pending.size;
  }

  request<T = unknown>(method: OpenDataMethod, payload?: unknown): Promise<T> {
    if (this.disposed) {
      return Promise.reject(new OpenDataError('DISPOSED', '开放数据域客户端已销毁'));
    }
    const id = `${this.idPrefix}_${(this.seq += 1)}_${Date.now().toString(36)}`;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        id,
        method,
        payload,
        attempts: 0,
        timer: null,
        retryTimer: null,
        resolve: resolve as (data: unknown) => void,
        reject,
      });
      this.sendAttempt(id);
    });
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribe();
    for (const entry of this.pending.values()) {
      if (entry.timer) clearTimeout(entry.timer);
      if (entry.retryTimer) clearTimeout(entry.retryTimer);
      entry.reject(new OpenDataError('DISPOSED', '开放数据域客户端已销毁'));
    }
    this.pending.clear();
  }

  private sendAttempt(id: string): void {
    const entry = this.pending.get(id);
    if (!entry || this.disposed) return;
    entry.attempts += 1;
    const message: OpenDataRequest = {
      v: OPEN_DATA_PROTOCOL_VERSION,
      type: 'req',
      id,
      method: entry.method,
      payload: entry.payload,
      ts: Date.now(),
    };
    try {
      this.transport.send(message);
    } catch (err) {
      this.fail(id, new OpenDataError('NO_CONTEXT', `开放数据域不可用：${errorText(err)}`, err));
      return;
    }
    // 假 wx / 单测可能同步回包：此时请求已结束，不要再挂超时定时器
    if (!this.pending.has(id)) return;
    entry.timer = setTimeout(() => this.onTimeout(id), this.timeoutMs);
  }

  private onTimeout(id: string): void {
    const entry = this.pending.get(id);
    if (!entry || this.disposed) return;
    entry.timer = null;
    if (entry.attempts <= this.retries) {
      entry.retryTimer = setTimeout(() => {
        entry.retryTimer = null;
        this.sendAttempt(id);
      }, this.retryDelayMs);
      return;
    }
    this.fail(
      id,
      new OpenDataError('TIMEOUT', `开放数据域请求超时（${entry.method}，共 ${entry.attempts} 次）`),
    );
  }

  private onMessage(raw: unknown): void {
    const msg = parseOpenDataMessage(raw);
    // 非法 JSON / 结构不符 / 子域发来的请求：静默丢弃
    if (!msg || msg.type !== 'res') return;
    const entry = this.pending.get(msg.id);
    // 超时后迟到的响应、陌生 id：丢弃，避免串号
    if (!entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    if (entry.retryTimer) clearTimeout(entry.retryTimer);
    entry.timer = null;
    entry.retryTimer = null;
    this.pending.delete(msg.id);

    if (msg.ok) {
      entry.resolve(msg.data);
      return;
    }
    entry.reject(
      new OpenDataError(mapSubDomainCode(msg.error.code), `${msg.error.code}: ${msg.error.message}`),
    );
  }

  private fail(id: string, error: OpenDataError): void {
    const entry = this.pending.get(id);
    if (!entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    if (entry.retryTimer) clearTimeout(entry.retryTimer);
    this.pending.delete(id);
    entry.reject(error);
  }
}

/** 子域错误码归一到客户端错误码；未知码统一按子域失败处理 */
function mapSubDomainCode(code: string): OpenDataErrorCode {
  if (code === 'INVALID_PAYLOAD') return 'INVALID_PAYLOAD';
  if (code === 'UNSUPPORTED_METHOD') return 'UNSUPPORTED_METHOD';
  return 'SUB_DOMAIN_ERROR';
}

function errorText(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object' && 'errMsg' in err) return String((err as { errMsg: unknown }).errMsg);
  return String(err);
}

/** 给日志 / UI 用的可读文案 */
export function openDataErrorText(err: unknown): string {
  if (err instanceof OpenDataError) {
    switch (err.code) {
      case 'TIMEOUT':
        return '好友榜加载超时，请检查网络后重试';
      case 'NO_CONTEXT':
        return '开放数据域未就绪，请重启小游戏';
      case 'INVALID_PAYLOAD':
        return '上报数据格式有误';
      case 'UNSUPPORTED_METHOD':
        return '子域不支持该请求';
      case 'DISPOSED':
        return '页面已关闭';
      default:
        return '好友榜暂时不可用，请稍后重试';
    }
  }
  return '好友榜暂时不可用，请稍后重试';
}
