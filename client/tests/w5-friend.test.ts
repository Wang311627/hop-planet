/**
 * W5 验收：好友榜（开放数据域适配层）
 *
 * 容器内没有微信运行时，验收口径是：
 *   1) 20 个账号排序正确（分数降序、同分先达成在前）；
 *   2) `score` key 的 `daily` 扩展字段解析正确（缺失 / 非法 JSON 不能打断渲染）；
 *   3) 真实 wx.* 调用点保留（WxOpenDataBridge），Mock 与真实实现共用同一套解析/排序。
 */

import { describe, expect, it } from 'vitest';
import {
  buildMockFriends,
  buildMyKvValue,
  MockOpenDataBridge,
  parseScoreValue,
  sortFriendBoard,
  toFriendRecords,
  type FriendRecord,
} from '../src/platform/openData';

describe('W5 好友榜：20 账号排序与 daily 解析', () => {
  it('20 个账号按分数降序，名次连续', () => {
    const list = sortFriendBoard(buildMockFriends(20));
    expect(list).toHaveLength(20);
    for (let i = 1; i < list.length; i++) {
      expect(list[i - 1].score).toBeGreaterThanOrEqual(list[i].score);
    }
    const scores = list.map((r) => r.score);
    expect(new Set(scores).size).toBe(20);
  });

  it('同分时先达成（update_time 更小）排前面', () => {
    const base: FriendRecord = {
      openid: 'a',
      nickname: 'A',
      avatarUrl: '',
      score: 500,
      updateTime: 2000,
      daily: null,
    };
    const list = sortFriendBoard([
      base,
      { ...base, openid: 'b', updateTime: 1000 },
      { ...base, openid: 'c', updateTime: 3000 },
    ]);
    expect(list.map((r) => r.openid)).toEqual(['b', 'a', 'c']);
  });

  it('daily 字段解析：正常 / 缺失 / 非法 JSON / 非法日期都安全', () => {
    const ok = parseScoreValue(
      JSON.stringify({ wxgame: { score: 880, update_time: 1798350000 }, daily: { score: 640, dateKey: '20261227' } }),
    );
    expect(ok.score).toBe(880);
    expect(ok.daily).toEqual({ score: 640, dateKey: '20261227' });

    const noDaily = parseScoreValue(JSON.stringify({ wxgame: { score: 120 } }));
    expect(noDaily.score).toBe(120);
    expect(noDaily.daily).toBeNull();

    const broken = parseScoreValue('{not-json');
    expect(broken).toEqual({ score: 0, updateTime: 0, daily: null });

    const badDaily = parseScoreValue(
      JSON.stringify({ wxgame: { score: 300 }, daily: { score: 'NaN', dateKey: 'x' } }),
    );
    expect(badDaily.score).toBe(300);
    expect(badDaily.daily).toBeNull();
  });

  it('wx KVDataList → FriendRecord（真实子域回传结构）', () => {
    const records = toFriendRecords([
      {
        openid: 'o1',
        nickname: '小行星',
        avatarUrl: 'https://a.png',
        KVDataList: [
          { key: 'score', value: buildMyKvValue({ score: 900, dailyScore: 700, dateKey: '20261227' }) },
        ],
      },
      { openid: 'o2', nickname: '月见', KVDataList: [{ key: 'other', value: 'x' }] },
      { openid: 'o3', nickname: '星野' },
    ]);
    expect(records[0].score).toBe(900);
    expect(records[0].daily?.score).toBe(700);
    expect(records[0].daily?.dateKey).toBe('20261227');
    expect(records[1].score).toBe(0);
    expect(records[2].daily).toBeNull();
  });

  it('MockBridge：20 账号 + 自己上报后 21 条，自己带 daily 成绩', async () => {
    const bridge = new MockOpenDataBridge(20);
    const before = await bridge.getFriendRecords();
    expect(before).toHaveLength(20);

    await bridge.setMyRecord({ score: 1500, dailyScore: 1200, dateKey: '20261227' });
    const after = await bridge.getFriendRecords();
    expect(after).toHaveLength(21);

    const me = after.find((r) => r.openid === 'self');
    expect(me?.score).toBe(1500);
    expect(me?.daily).toEqual({ score: 1200, dateKey: '20261227' });

    // 再次上报只更新自己，不重复插入
    await bridge.setMyRecord({ score: 2600, dailyScore: 2100, dateKey: '20261227' });
    const again = await bridge.getFriendRecords();
    expect(again).toHaveLength(21);
    expect(again[0].openid).toBe('self');
    expect(again[0].score).toBe(2600);
    for (let i = 1; i < again.length; i++) {
      expect(again[i - 1].score).toBeGreaterThanOrEqual(again[i].score);
    }
  });
});
