/**
 * W7d 联调测试：假 wx 运行时 + 真实子域 index.js
 *
 * 目的：在没有微信开发者工具的容器里，验证「主域 WxOpenDataBridge → postMessage →
 * 子域 index.js → wx.getFriendCloudStorage → 排序 → postMessage → 主域」整条链路。
 *
 * 假 wx 分两个对象模拟两个 JS 上下文：
 *   - mainWx：主域，只有 getOpenDataContext().postMessage 与 onMessage；
 *   - subWx：子域，只有好友/自己 KV 接口与 onMessage/postMessage。
 * 消息复制走 JSON 序列化，与微信跨域通信一致（也能覆盖字符串解析路径）。
 */

import { describe, expect, it } from 'vitest';
import subdomainSource from '../../minigame/open-data-domain/index.js?raw';
import subdomainEntry from '../../minigame/open-data-domain/game.js?raw';
import subdomainJson from '../../minigame/open-data-domain/game.json?raw';
import rootGameJson from '../../minigame/game.json?raw';
import { WxOpenDataBridge, createOpenDataBridge } from '../src/platform/openData';
import { OpenDataError } from '../src/platform/openDataProtocol';

interface SubDomainModule {
  PROTOCOL_VERSION: number;
  handleMessage(
    wxApi: unknown,
    raw: unknown,
    post: (msg: Record<string, unknown>) => void,
  ): Promise<unknown>;
}

interface WxCallOptions {
  keyList?: string[];
  openIdList?: string[];
  KVDataList?: { key: string; value: string }[];
  success?: (res: unknown) => void;
  fail?: (err: unknown) => void;
}

interface WxEnv {
  mainWx: {
    getOpenDataContext(): { postMessage(msg: unknown): void };
    onMessage(cb: (msg: unknown) => void): void;
  };
  subWx: {
    onMessage(cb: (raw: unknown) => void): void;
    postMessage(msg: unknown): void;
    getFriendCloudStorage(opts: WxCallOptions): void;
    getUserCloudStorage(opts: WxCallOptions): void;
    getUserInfo(opts: WxCallOptions): void;
    setUserCloudStorage(opts: WxCallOptions): void;
  };
  sent: () => number;
  selfValue: () => string;
}

interface EnvOptions {
  /** 好友接口失败 */
  friendFail?: boolean;
  /** 好友列表为空 */
  empty?: boolean;
  /** 自己不写 KV */
  noSelf?: boolean;
  /** 子域完全不回包（模拟超时） */
  silent?: boolean;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function createWxEnv(options: EnvOptions = {}): WxEnv {
  const mainHandlers: ((msg: unknown) => void)[] = [];
  const subHandlers: ((raw: unknown) => void)[] = [];
  let sent = 0;
  let selfValue = options.noSelf
    ? ''
    : JSON.stringify({
        wxgame: { score: 700, update_time: 3000 },
        daily: { score: 650, dateKey: '20261227' },
      });

  const users = [
    {
      openid: 'o_a',
      nickname: 'A',
      avatarUrl: 'https://a',
      KVDataList: [
        {
          key: 'score',
          value: JSON.stringify({
            wxgame: { score: 500, update_time: 2000 },
            daily: { score: 300, dateKey: '20261227' },
          }),
        },
      ],
    },
    {
      openid: 'o_b',
      nickname: 'B',
      avatarUrl: 'https://b',
      KVDataList: [
        {
          key: 'score',
          value: JSON.stringify({
            wxgame: { score: 900, update_time: 1000 },
            daily: { score: 800, dateKey: '20261227' },
          }),
        },
      ],
    },
    { openid: 'o_c', nickname: 'C', KVDataList: [{ key: 'score', value: '{bad-json' }] },
    { openid: 'o_d', nickname: 'D', KVDataList: [] },
  ];

  const subWx = {
    onMessage(cb: (raw: unknown) => void) {
      subHandlers.push(cb);
    },
    postMessage(msg: unknown) {
      if (options.silent) return;
      for (const cb of mainHandlers) cb(clone(msg));
    },
    getFriendCloudStorage(opts: WxCallOptions) {
      if (options.friendFail) {
        opts.fail?.({ errMsg: 'getFriendCloudStorage:fail mock' });
        return;
      }
      opts.success?.({ data: options.empty ? [] : clone(users) });
    },
    getUserCloudStorage(opts: WxCallOptions) {
      opts.success?.({ KVDataList: selfValue ? [{ key: 'score', value: selfValue }] : [] });
    },
    getUserInfo(opts: WxCallOptions) {
      opts.success?.({ data: [{ openId: 'o_self', nickName: '我', avatarUrl: 'https://me' }] });
    },
    setUserCloudStorage(opts: WxCallOptions) {
      const kv = (opts.KVDataList ?? []).find((d) => d.key === 'score');
      if (kv) selfValue = kv.value;
      opts.success?.({});
    },
  };

  const mainWx = {
    getOpenDataContext() {
      return {
        postMessage(msg: unknown) {
          sent += 1;
          // 模拟微信序列化后跨上下文投递
          for (const cb of subHandlers) cb(clone(msg));
        },
      };
    },
    onMessage(cb: (msg: unknown) => void) {
      mainHandlers.push(cb);
    },
  };

  return { mainWx, subWx, sent: () => sent, selfValue: () => selfValue };
}

function loadSubdomain(wxApi: unknown): SubDomainModule {
  const module = { exports: {} as Record<string, unknown> };
  // 子域不是 ESM/TS，用 Function 注入独立的 wx 上下文来执行真实 index.js
  const fn = new Function('wx', 'module', 'exports', subdomainSource);
  fn(wxApi, module, module.exports);
  return module.exports as unknown as SubDomainModule;
}

describe('W7d 联调：主域 ↔ 真实子域（假 wx）', () => {
  it('子域入口完整，且源码不接触主域 DOM / Canvas', () => {
    expect(subdomainEntry).toContain("require('./index.js')");
    expect(JSON.parse(subdomainJson)).toMatchObject({ deviceOrientation: 'portrait', showStatusBar: false });
    expect(JSON.parse(rootGameJson).openDataContext).toBe('open-data-domain');
    // 子域只允许 wx 开放数据域 API；出现 document/window/getContext 即为越界
    expect(subdomainSource).not.toMatch(/\b(document|window|HTMLCanvasElement)\b/);
    expect(subdomainSource).not.toMatch(/getContext\s*\(/);
  });

  it('好友榜往返：真实 getFriendCloudStorage 数据排序、daily 解析、自己补齐并高亮', async () => {
    const env = createWxEnv();
    const sub = loadSubdomain(env.subWx);
    expect(sub.PROTOCOL_VERSION).toBe(1);

    const bridge = new WxOpenDataBridge(env.mainWx);
    const list = await bridge.getFriendRecords();

    // B 900 > 自己 700 > A 500 > C/D 0（脏数据当 0，按 openid 稳定排序）
    expect(list.map((r) => r.nickname)).toEqual(['B', '我', 'A', 'C', 'D']);
    expect(list.map((r) => r.score)).toEqual([900, 700, 500, 0, 0]);

    const me = list.find((r) => r.self);
    expect(me?.openid).toBe('o_self');
    expect(me?.daily).toEqual({ score: 650, dateKey: '20261227' });
    expect(list.find((r) => r.openid === 'o_a')?.daily).toEqual({ score: 300, dateKey: '20261227' });
    expect(list.find((r) => r.openid === 'o_b')?.daily).toEqual({ score: 800, dateKey: '20261227' });
    // 非法 JSON 的 C 不打断整榜
    expect(list.find((r) => r.openid === 'o_c')?.score).toBe(0);
    expect(env.sent()).toBe(1);
  });

  it('空好友数据：返回空数组而不是错误', async () => {
    const env = createWxEnv({ empty: true, noSelf: true });
    loadSubdomain(env.subWx);
    const bridge = new WxOpenDataBridge(env.mainWx);
    await expect(bridge.getFriendRecords()).resolves.toEqual([]);
  });

  it('好友接口失败：子域回 FRIEND_API_FAIL，主域收到 SUB_DOMAIN_ERROR', async () => {
    const env = createWxEnv({ friendFail: true });
    loadSubdomain(env.subWx);
    const bridge = new WxOpenDataBridge(env.mainWx, { timeoutMs: 200 });
    const err = (await bridge.getFriendRecords().catch((e) => e as OpenDataError)) as OpenDataError;
    expect(err).toBeInstanceOf(OpenDataError);
    expect(err.code).toBe('SUB_DOMAIN_ERROR');
    expect(err.message).toContain('FRIEND_API_FAIL');
    expect(env.sent()).toBe(1); // 业务错误不重试
  });

  it('上报成绩：主域 postMessage → 子域 setUserCloudStorage → 再读榜看到新分数', async () => {
    const env = createWxEnv();
    loadSubdomain(env.subWx);
    const bridge = new WxOpenDataBridge(env.mainWx);

    await bridge.setMyRecord({ score: 1500, dailyScore: 1200, dateKey: '20261227' });
    const saved = JSON.parse(env.selfValue()) as {
      wxgame: { score: number; update_time: number };
      daily: { score: number; dateKey: string };
    };
    expect(saved.wxgame.score).toBe(1500);
    expect(saved.wxgame.update_time).toBeGreaterThan(0);
    expect(saved.daily).toEqual({ score: 1200, dateKey: '20261227' });

    const list = await bridge.getFriendRecords();
    expect(list[0].self).toBe(true);
    expect(list[0].score).toBe(1500);
  });

  it('非法消息 / 未知方法 / 非法上报：子域丢弃或回错误码，不抛异常', async () => {
    const env = createWxEnv();
    const sub = loadSubdomain(env.subWx);
    const responses: Record<string, unknown>[] = [];
    const post = (msg: Record<string, unknown>) => responses.push(msg);

    await sub.handleMessage(env.subWx, '{bad-json', post);
    expect(responses).toHaveLength(0);

    await sub.handleMessage(env.subWx, { v: 1, type: 'req', id: 'x1', method: 'nope' }, post);
    expect(responses[0]).toMatchObject({
      v: 1,
      type: 'res',
      id: 'x1',
      ok: false,
      error: { code: 'UNSUPPORTED_METHOD' },
    });

    await sub.handleMessage(
      env.subWx,
      { v: 1, type: 'req', id: 'x2', method: 'report', payload: { score: -1, dailyScore: 0, dateKey: '20261227' } },
      post,
    );
    expect(responses[1]).toMatchObject({ id: 'x2', ok: false, error: { code: 'INVALID_PAYLOAD' } });
  });

  it('子域不回包：主域按协议超时重试 1 次后报 TIMEOUT', async () => {
    const env = createWxEnv({ silent: true });
    loadSubdomain(env.subWx);
    const bridge = new WxOpenDataBridge(env.mainWx, {
      timeoutMs: 20,
      retries: 1,
      retryDelayMs: 5,
    });
    const err = (await bridge.getFriendRecords().catch((e) => e as OpenDataError)) as OpenDataError;
    expect(err).toBeInstanceOf(OpenDataError);
    expect(err.code).toBe('TIMEOUT');
    expect(env.sent()).toBe(2);
  });

  it('浏览器 / 无 wx：createOpenDataBridge 回退 Mock', async () => {
    const bridge = createOpenDataBridge();
    expect(bridge.mode).toBe('mock');
    const list = await bridge.getFriendRecords();
    expect(list.length).toBeGreaterThan(0);
  });

  it('存在 wx.getOpenDataContext 时选择真实桥，即使 onMessage 缺失也不回退 Mock', () => {
    const holder = globalThis as { wx?: unknown };
    const prev = holder.wx;
    holder.wx = { getOpenDataContext: () => ({ postMessage: () => {} }) };
    try {
      expect(createOpenDataBridge().mode).toBe('wx');
    } finally {
      if (prev === undefined) delete holder.wx;
      else holder.wx = prev;
    }
  });
});
