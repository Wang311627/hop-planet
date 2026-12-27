/**
 * W5 验收：每日 Top100 快照的客户端渲染数据
 *
 * 服务端每小时快照最多滞后 1 小时，客户端必须把自己的成绩"乐观插入"：
 *   - 分数位置正确、名次重排、自己带 self 标记；
 *   - 已在榜时取更高分，不重复占位；
 *   - 榜单上限 100。
 */

import { describe, expect, it } from 'vitest';
import { mergeSelfRank, rankVerFor } from '../src/core/rank';
import type { RankEntry } from '../src/platform/IPlatform';

const board: RankEntry[] = [
  { uidHash: 'aaaaaaaa', nickname: '阿尔法', score: 2000, layers: 50, perfects: 40, rank: 1 },
  { uidHash: 'bbbbbbbb', nickname: '贝塔', score: 1500, layers: 40, perfects: 30, rank: 2 },
  { uidHash: 'cccccccc', nickname: '伽马', score: 1000, layers: 28, perfects: 20, rank: 3 },
];

describe('W5 Top100：自身成绩乐观插入', () => {
  it('插入到正确分数位并重排名次', () => {
    const merged = mergeSelfRank(board, { uid: 'u_self1234', score: 1600, layers: 42, perfects: 33 });
    expect(merged.map((e) => e.score)).toEqual([2000, 1600, 1500, 1000]);
    expect(merged[1].self).toBe(true);
    expect(merged[1].nickname).toBe('我');
    expect(merged.map((e) => e.rank)).toEqual([1, 2, 3, 4]);
    // 入参不被修改
    expect(board).toHaveLength(3);
  });

  it('已在榜时不重复占位，取更高分并标记自己', () => {
    const merged = mergeSelfRank(board, {
      uid: 'bbbbbbbb-rest',
      score: 1800,
      layers: 46,
      perfects: 35,
    });
    expect(merged).toHaveLength(3);
    const me = merged.find((e) => e.uidHash === 'bbbbbbbb');
    expect(me?.self).toBe(true);
    expect(me?.score).toBe(1800);
    expect(merged[0].uidHash).toBe('aaaaaaaa');
    expect(merged[1].uidHash).toBe('bbbbbbbb');
  });

  it('分数没提升时保留原分数（不会降级）', () => {
    const merged = mergeSelfRank(board, { uid: 'cccccccc-x', score: 800, layers: 20, perfects: 10 });
    const me = merged.find((e) => e.uidHash === 'cccccccc');
    expect(me?.score).toBe(1000);
    expect(me?.layers).toBe(28);
  });

  it('没有成绩时原样返回；榜单最多 100 条', () => {
    expect(mergeSelfRank(board, { uid: 'u_new', score: 0, layers: 0, perfects: 0 })).toEqual(board);

    const full: RankEntry[] = Array.from({ length: 100 }, (_, i) => ({
      uidHash: `u${i}`,
      nickname: `玩家${i}`,
      score: 3000 - i,
      layers: 50,
      perfects: 30,
      rank: i + 1,
    }));
    // 100 条已满且都比自己高 → 自己不会挤进榜（快照仍是 100 条）
    const dropped = mergeSelfRank(full, { uid: 'u_me', score: 100, layers: 5, perfects: 2 });
    expect(dropped).toHaveLength(100);
    expect(dropped.find((e) => e.self)).toBeUndefined();

    // 99 条时自己补到第 100 名
    const almost = mergeSelfRank(full.slice(0, 99), { uid: 'u_me', score: 2500, layers: 30, perfects: 20 });
    expect(almost).toHaveLength(100);
    expect(almost[99].self).toBe(true);
    expect(almost[99].rank).toBe(100);
  });

  it('快照版本键：rank_YYYYMMDD_HH', () => {
    expect(rankVerFor('20261227', 14)).toBe('rank_20261227_14');
    expect(rankVerFor('20261227', 7)).toBe('rank_20261227_07');
    expect(rankVerFor('20261227', 99)).toBe('rank_20261227_23');
  });
});
