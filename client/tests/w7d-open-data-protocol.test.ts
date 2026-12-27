/**
 * W7d 协议单测（主域侧）
 *
 * 覆盖：消息校验（非法 JSON / 版本 / 结构）、请求 id 路由、超时重试、
 * 业务错误不重试、迟到响应不串号、销毁清理。
 * 子域真实实现见 w7d-open-data-integration.test.ts。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OpenDataClient,
  OpenDataError,
  parseOpenDataMessage,
  type OpenDataRequest,
  type OpenDataTransport,
} from '../src/platform/openDataProtocol';

function createHub(): {
  transport: OpenDataTransport;
  sent: OpenDataRequest[];
  deliver: (raw: unknown) => void;
  subscribed: () => boolean;
} {
  let handler: ((raw: unknown) => void) | null = null;
  const sent: OpenDataRequest[] = [];
  return {
    transport: {
      send: (msg) => sent.push(msg),
      subscribe: (h) => {
        handler = h;
        return () => {
          handler = null;
        };
      },
    },
    sent,
    deliver: (raw) => handler?.(raw),
    subscribed: () => handler !== null,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('W7d 协议：消息校验', () => {
  it('合法请求 / 响应（对象或 JSON 字符串）可通过', () => {
    const req = { v: 1, type: 'req', id: 'r1', method: 'friendBoard', ts: 1 };
    expect(parseOpenDataMessage(req)).toEqual(req);
    expect(parseOpenDataMessage(JSON.stringify(req))).toEqual(req);

    const ok = { v: 1, type: 'res', id: 'r1', ok: true, data: { list: [] }, ts: 2 };
    expect(parseOpenDataMessage(JSON.stringify(ok))).toEqual(ok);

    const err = { v: 1, type: 'res', id: 'r1', ok: false, error: { code: 'X', message: 'y' }, ts: 3 };
    expect(parseOpenDataMessage(err)).toEqual(err);
  });

  it('非法 JSON / 空值 / 数组 / 版本不符 / 缺 id / 缺 method 一律丢弃', () => {
    const bad = [
      '{not-json',
      '',
      null,
      undefined,
      123,
      [1, 2],
      { v: 2, type: 'req', id: 'r1', method: 'friendBoard' },
      { v: 1, type: 'req', id: '', method: 'friendBoard' },
      { v: 1, type: 'req', id: 'r1' },
      { v: 1, type: 'res', id: 'r1', ok: false },
      { v: 1, type: 'res', id: 'r1', ok: false, error: { code: 'X' } },
      { v: 1, type: 'other', id: 'r1' },
    ];
    for (const raw of bad) expect(parseOpenDataMessage(raw)).toBeNull();
  });
});

describe('W7d 协议：请求路由', () => {
  it('按请求 id 匹配响应；陌生 id 与非法消息不影响挂起请求', async () => {
    const hub = createHub();
    const client = new OpenDataClient(hub.transport, { timeoutMs: 1000 });
    expect(hub.subscribed()).toBe(true);

    const pending = client.request<{ list: number[] }>('friendBoard');
    expect(hub.sent).toHaveLength(1);
    const id = hub.sent[0].id;
    expect(client.pendingCount).toBe(1);

    // 垃圾消息 / 陌生 id：忽略
    hub.deliver('{bad-json');
    hub.deliver({ v: 1, type: 'res', id: 'other', ok: true, data: { list: [9] }, ts: 1 });
    hub.deliver({ v: 9, type: 'res', id, ok: true, data: { list: [8] }, ts: 1 });
    expect(client.pendingCount).toBe(1);

    // 合法响应（用 JSON 字符串模拟微信序列化）
    hub.deliver(JSON.stringify({ v: 1, type: 'res', id, ok: true, data: { list: [1, 2] }, ts: 2 }));
    await expect(pending).resolves.toEqual({ list: [1, 2] });
    expect(client.pendingCount).toBe(0);
    client.dispose();
  });

  it('子域错误码映射为 SUB_DOMAIN_ERROR，且不重试', async () => {
    const hub = createHub();
    const client = new OpenDataClient(hub.transport, { timeoutMs: 1000, retries: 2 });
    const pending = client.request('friendBoard').catch((e) => e as OpenDataError);
    const id = hub.sent[0].id;
    hub.deliver({
      v: 1,
      type: 'res',
      id,
      ok: false,
      error: { code: 'FRIEND_API_FAIL', message: 'getFriendCloudStorage:fail' },
      ts: 1,
    });
    const err = (await pending) as OpenDataError;
    expect(err).toBeInstanceOf(OpenDataError);
    expect(err.code).toBe('SUB_DOMAIN_ERROR');
    expect(err.message).toContain('FRIEND_API_FAIL');
    expect(hub.sent).toHaveLength(1);
    client.dispose();
  });

  it('传输层抛错（无开放数据域上下文）立即失败，不重试', async () => {
    const transport: OpenDataTransport = {
      send: () => {
        throw new Error('no context');
      },
      subscribe: () => () => {},
    };
    const client = new OpenDataClient(transport, { retries: 2 });
    const err = (await client.request('friendBoard').catch((e) => e as OpenDataError)) as OpenDataError;
    expect(err.code).toBe('NO_CONTEXT');
    client.dispose();
  });
});

describe('W7d 协议：超时与重试', () => {
  it('首次超时重发一次；仍无响应则 TIMEOUT', async () => {
    vi.useFakeTimers();
    const hub = createHub();
    const client = new OpenDataClient(hub.transport, {
      timeoutMs: 1000,
      retries: 1,
      retryDelayMs: 200,
    });
    const settled = client.request('friendBoard').catch((e) => e as OpenDataError);

    expect(hub.sent).toHaveLength(1);
    const firstId = hub.sent[0].id;

    await vi.advanceTimersByTimeAsync(1000);
    expect(hub.sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(hub.sent).toHaveLength(2);
    expect(hub.sent[1].id).toBe(firstId); // 重试沿用同一 id，响应仍可匹配

    await vi.advanceTimersByTimeAsync(1000);
    const err = (await settled) as OpenDataError;
    expect(err.code).toBe('TIMEOUT');
    expect(client.pendingCount).toBe(0);
    client.dispose();
  });

  it('超时后迟到的响应被丢弃，不会影响后续请求', async () => {
    vi.useFakeTimers();
    const hub = createHub();
    const client = new OpenDataClient(hub.transport, {
      timeoutMs: 100,
      retries: 0,
      retryDelayMs: 0,
    });
    const first = client.request('friendBoard').catch((e) => e as OpenDataError);
    const firstId = hub.sent[0].id;
    await vi.advanceTimersByTimeAsync(100);
    expect(((await first) as OpenDataError).code).toBe('TIMEOUT');

    // 迟到响应：id 已不在 pending，直接丢弃
    hub.deliver({ v: 1, type: 'res', id: firstId, ok: true, data: { list: [1] }, ts: 1 });
    expect(client.pendingCount).toBe(0);

    const second = client.request<{ list: number[] }>('friendBoard');
    const secondId = hub.sent[1].id;
    hub.deliver({ v: 1, type: 'res', id: secondId, ok: true, data: { list: [2] }, ts: 2 });
    await expect(second).resolves.toEqual({ list: [2] });
    client.dispose();
  });

  it('dispose 清理挂起请求并拒绝', async () => {
    const hub = createHub();
    const client = new OpenDataClient(hub.transport, { timeoutMs: 1000 });
    const pending = client.request('friendBoard').catch((e) => e as OpenDataError);
    client.dispose();
    expect(((await pending) as OpenDataError).code).toBe('DISPOSED');
    expect(client.pendingCount).toBe(0);
    expect(hub.subscribed()).toBe(false);
  });
});
