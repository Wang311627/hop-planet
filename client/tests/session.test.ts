/**
 * W2 冒烟：会话闭环（蓄力 → 起跳 → 判定 → 落地 → 计分）
 * 以及输入缓冲 / 死区两条易错规则。
 */

import { describe, expect, it } from 'vitest';
import { getTables } from '../src/core/tables';
import { GameSession } from '../src/game/GameSession';
import { ChargeStateMachine } from '../src/game/ChargeStateMachine';

const tables = getTables();

describe('GameSession 闭环', () => {
  it('按目标间距精确蓄力可落地并计分', () => {
    const session = new GameSession(tables, 20261226);
    const next = session.nextLayer!;
    const needMs = session.chargeTable.chargeMsForDistanceQ(next.gapQ);

    session.press();
    session.tick(needMs);
    session.release();
    expect(session.phase).toBe('JUMPING');

    for (let i = 0; i < 60 && session.phase === 'JUMPING'; i++) session.tick(16);
    expect(session.layerIndex).toBe(2);
    expect(session.score.layers).toBe(1);
    expect(session.score.score).toBeGreaterThanOrEqual(10);
  });

  it('死区：<30ms 松手不起跳、不计层', () => {
    const session = new GameSession(tables, 20261226);
    session.press();
    session.tick(12);
    session.release();
    expect(session.phase).toBe('IDLE');
    expect(session.layerIndex).toBe(1);
    expect(session.score.layers).toBe(0);
  });

  it('严重过冲会落空并结束本局', () => {
    const session = new GameSession(tables, 20261226);
    session.press();
    session.tick(1000); // 满蓄力：980px，远超第 2 层间距
    session.release();
    for (let i = 0; i < 120 && session.phase !== 'GAMEOVER'; i++) session.tick(16);
    expect(session.phase).toBe('GAMEOVER');
    expect(session.result?.cause).toBe('miss');
    expect(session.result?.layers).toBe(0);
  });

  it('同 seed 同输入序列结果一致（为 W4 回放校验铺路）', () => {
    const run = (): { score: number; layers: number } => {
      const session = new GameSession(tables, 987654321);
      for (let k = 0; k < 5; k++) {
        const next = session.nextLayer!;
        if (!next) break;
        const ms = session.chargeTable.chargeMsForDistanceQ(next.gapQ);
        session.press();
        session.tick(ms);
        session.release();
        for (let i = 0; i < 80 && session.phase === 'JUMPING'; i++) session.tick(16);
      }
      return { score: session.score.score, layers: session.score.layers };
    };
    expect(run()).toEqual(run());
  });

  it('连续 40 跳走通多星球（含易碎/锁定/夹距），不出现细胞级卡死', () => {
    const session = new GameSession(tables, 20261226);
    for (let jump = 0; jump < 40; jump++) {
      if (session.phase === 'GAMEOVER') break;
      const next = session.nextLayer;
      if (!next) break;
      const mul = tables.planetFor(next.i).airtimeMulMilli;

      session.press();
      let guard = 0;
      while (session.phase !== 'CHARGING' && guard++ < 60) session.tick(16); // 等落地锁定结束
      expect(session.phase).toBe('CHARGING');

      session.tick(session.chargeTable.chargeMsForDistanceQ(next.gapQ, mul));
      session.release();
      while (session.phase === 'JUMPING') session.tick(16);
    }
    expect(session.phase).not.toBe('GAMEOVER');
    expect(session.layerIndex).toBeGreaterThan(35);
    expect(session.score.layers).toBeGreaterThan(30);
    // 走到第 4 个星球以上，说明星球切换与易碎规则都没有把玩家卡死
    expect(tables.planetFor(session.layerIndex).id).not.toBe('P01');
  });
});

describe('ChargeStateMachine 输入缓冲', () => {
  it('锁定期间按键入 buffer，锁定结束立即蓄力且从 0 起算', () => {
    const sm = new ChargeStateMachine(tables);
    sm.startLock(tables.num('ICE_SLIP_LOCK_MS'));
    expect(sm.press()).toBe('buffered');
    sm.tick(tables.num('ICE_SLIP_LOCK_MS'));
    expect(sm.state).toBe('CHARGING');
    expect(sm.chargeMs).toBe(0);
    sm.tick(100);
    expect(sm.release()).toBe(100);
  });

  it('锁定期间完整点按（已松手）不产生起跳', () => {
    const sm = new ChargeStateMachine(tables);
    sm.startLock(150);
    sm.press();
    expect(sm.release()).toBeNull();
    sm.tick(150);
    expect(sm.state).toBe('IDLE');
  });
});
