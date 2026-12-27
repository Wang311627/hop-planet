/**
 * 每日挑战 Top100 榜单（W5）
 *
 * 服务端每小时快照最多滞后 1 小时，所以刚提交的成绩必须由客户端"乐观插入"：
 *   - 自己已在榜（uidHash 前 8 位命中）→ 取更高分并打 self 标记
 *   - 不在榜 → 按分数插入，重新编号 1..100
 */

import type { RankEntry } from '../platform/IPlatform';

/** 快照版本键：rank_YYYYMMDD_HH（与服务端 store.rankVer 一致） */
export function rankVerFor(dateKey: string, hour: number): string {
  const h = String(Math.max(0, Math.min(23, Math.round(hour)))).padStart(2, '0');
  return `rank_${dateKey}_${h}`;
}

export interface SelfScore {
  uid: string;
  score: number;
  layers: number;
  perfects: number;
  nickname?: string;
}

/**
 * 把自己的成绩乐观插入榜单（返回新数组，不改入参）。
 * score <= 0 时原样返回（还没打今日挑战）。
 */
export function mergeSelfRank(board: RankEntry[], self: SelfScore): RankEntry[] {
  const score = Math.max(0, Math.round(self.score));
  if (score <= 0) return board.slice();
  const myHash = self.uid.slice(0, 8);
  const list = board.slice();
  const idx = myHash ? list.findIndex((e) => e.uidHash === myHash) : -1;

  if (idx >= 0) {
    list[idx] = {
      ...list[idx],
      score: Math.max(list[idx].score, score),
      layers: Math.max(list[idx].layers, Math.max(0, Math.round(self.layers))),
      perfects: Math.max(list[idx].perfects, Math.max(0, Math.round(self.perfects))),
      self: true,
    };
  } else {
    list.push({
      uidHash: myHash || 'self',
      nickname: self.nickname ?? '我',
      score,
      layers: Math.max(0, Math.round(self.layers)),
      perfects: Math.max(0, Math.round(self.perfects)),
      rank: 0,
      self: true,
    });
  }

  list.sort((a, b) => b.score - a.score);
  return list.slice(0, 100).map((e, i) => ({ ...e, rank: i + 1 }));
}
