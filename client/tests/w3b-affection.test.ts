/**
 * W3b 喜爱度增强：本地存档 / 星球点亮 / 里程碑 / 失败归因 / 战绩卡文案
 *
 * 这些能力只影响表现与留存，不改变判定与计分；测试同样只断言存档与文案，
 * 不重复断言 W3 已有规则（见 w3-rules / w3-sim）。
 */

import { describe, expect, it } from 'vitest';
import { Profile, PROFILE_KEY, LEGACY_BEST_KEY, DAILY_FREE_ATTEMPTS } from '../src/core/profile';
import { COMBO_MILESTONES, isMilestone, nextMilestone } from '../src/core/milestones';
import { pickComfort, pickQuips, pickTitle, type CardRun } from '../src/ui/Card';
import { getTables } from '../src/core/tables';
import { GameSession } from '../src/game/GameSession';

class MemoryStorage {
  map = new Map<string, string>();
  get(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  set(key: string, value: string): void {
    this.map.set(key, value);
  }
}

function runCard(patch: Partial<CardRun> = {}): CardRun {
  return {
    score: 320,
    layers: 12,
    perfects: 3,
    combo: 3,
    maxMult: 1.6,
    cause: 'miss',
    planetName: '熔岩星',
    missInfo: null,
    ...patch,
  };
}

describe('本地存档（规划 §3.2 / §4.4）', () => {
  it('迁移旧版最高分，并按日期重置每日次数', () => {
    const st = new MemoryStorage();
    st.set(LEGACY_BEST_KEY, '888');
    const p = new Profile(st, '2026-12-27');
    expect(p.best).toBe(888);
    expect(p.dailyLeft()).toBe(DAILY_FREE_ATTEMPTS);
    p.consumeDaily();
    p.consumeDaily();
    expect(p.dailyLeft()).toBe(1);

    // 第二天：次数重置、最高分保留
    const p2 = new Profile(st, '2026-12-28');
    expect(p2.dailyLeft()).toBe(DAILY_FREE_ATTEMPTS);
    expect(p2.best).toBe(888);
  });

  it('结算写档：最高分 / 最高层 / 最高连击 / 局数 / Perfect 累计', () => {
    const st = new MemoryStorage();
    const p = new Profile(st, '2026-12-27');
    expect(p.record({ score: 300, layers: 12, perfects: 3, combo: 4 })).toBe(true);
    expect(p.record({ score: 200, layers: 15, perfects: 6, combo: 2 })).toBe(false);
    expect(p.best).toBe(300);
    expect(p.bestLayers).toBe(15);
    expect(p.bestCombo).toBe(4);
    expect(p.data.runs).toBe(2);
    expect(p.data.perfectsTotal).toBe(9);
    // 持久化
    const again = new Profile(st, '2026-12-27');
    expect(again.best).toBe(300);
    expect(again.data.runs).toBe(2);
    expect(st.get(PROFILE_KEY)).toBeTruthy();
  });

  it('6 星球点亮：到达过首层即点亮', () => {
    const p = new Profile(new MemoryStorage(), '2026-12-27');
    p.record({ score: 420, layers: 23, perfects: 5, combo: 3 }); // 到深海星（21 层）
    const list = [
      { id: 'P01', name: '苔原星', from: 1, themeColor: '#3FBF8F' },
      { id: 'P02', name: '熔岩星', from: 11, themeColor: '#E8663C' },
      { id: 'P03', name: '深海星', from: 21, themeColor: '#2A6FD6' },
      { id: 'P04', name: '霓虹星', from: 31, themeColor: '#B14FE0' },
      { id: 'P05', name: '冰晶星', from: 41, themeColor: '#5FCBE8' },
      { id: 'P06', name: '虚空星', from: 51, themeColor: '#2B2B33' },
    ];
    const lit = p.planets(list);
    expect(lit.filter((x) => x.lit).map((x) => x.id)).toEqual(['P01', 'P02', 'P03']);
    expect(lit[3].lit).toBe(false);
  });

  it('明日种子倒计时按东八区 00:00 计算', () => {
    const now = new Date('2026-12-27T23:59:30+08:00');
    expect(Profile.countdownToNextDay(now)).toBe('00:00:30');
    const noon = new Date('2026-12-27T12:00:00+08:00');
    expect(Profile.countdownToNextDay(noon)).toBe('12:00:00');
  });
});

describe('连击里程碑（规划 §4.2）', () => {
  it('档位为 5/10/20/30/50，且 nextMilestone 给出还差几个', () => {
    expect([...COMBO_MILESTONES]).toEqual([5, 10, 20, 30, 50]);
    expect(isMilestone(5)).toBe(true);
    expect(isMilestone(7)).toBe(false);
    expect(nextMilestone(3)).toEqual({ next: 5, need: 2 });
    expect(nextMilestone(10)).toEqual({ next: 20, need: 10 });
    expect(nextMilestone(50)).toBeNull();
  });
});

describe('失败归因（规划 §4.3）', () => {
  it('跳空：记录落点误差、平台半宽、差多少 px / ms', () => {
    const tables = getTables();
    const s = new GameSession(tables, 20261226);
    s.press();
    s.tick(1000);
    s.release();
    for (let i = 0; i < 120 && s.phase !== 'GAMEOVER'; i++) s.tick(16);
    expect(s.phase).toBe('GAMEOVER');
    const m = s.result!.missInfo!;
    expect(m.kind).toBe('miss');
    expect(m.hwQ).toBeGreaterThan(0);
    expect(m.needQ).toBeGreaterThan(0);
    expect(m.chargeMs).toBe(1000);
    expect(Math.abs(m.errQ)).toBeGreaterThan(m.hwQ);
  });

  it('易碎超时：记录限时与下一跳 gap', () => {
    const tables = getTables();
    const s = new GameSession(tables, 20261226);
    while (s.phase !== 'GAMEOVER' && s.layerIndex < 80) {
      const next = s.nextLayer!;
      const mul = tables.planetFor(next.i).airtimeMulMilli;
      const ms = s.chargeTable.chargeMsForDistanceQ(next.gapQ, mul);
      s.press();
      for (let t = 0; t < ms; t += 16) s.tick(Math.min(16, ms - t));
      s.release();
      while (s.phase === 'JUMPING') s.tick(16);
      if (next.type === 'fragile') break; // 已落到易碎平台
    }
    expect(s.currentLayer.type).toBe('fragile');
    for (let t = 0; t < 2200 && s.phase !== 'GAMEOVER'; t += 16) s.tick(16);
    const m = s.result!.missInfo!;
    expect(m.kind).toBe('fragile_timeout');
    expect(m.limitMs).toBe(800);
    expect(m.nextGapQ).toBeGreaterThan(0);
  });
});

describe('高光战绩卡文案（规划 §3.1 / §3.5 / §3.8）', () => {
  it('称号只给正向标签', () => {
    expect(pickTitle(runCard({ cause: 'fragile_timeout' }))).toBe('和时间赛跑的人');
    expect(pickTitle(runCard({ maxMult: 5 }))).toBe('满倍率信徒');
    expect(pickTitle(runCard({ layers: 45 }))).toBe('深空长跑者');
    expect(pickTitle(runCard({ layers: 12, combo: 3 }))).toBe('初入星海');
  });

  it('鼓励语带具体差距，不嘲讽', () => {
    expect(pickComfort(runCard({ cause: 'fragile_timeout' }))).toContain('800ms');
    const near = pickComfort(
      runCard({
        missInfo: {
          kind: 'miss',
          errQ: 3000,
          hwQ: 2000,
          overQ: 1000,
          needQ: 1000,
          needMs: 12,
          chargeMs: 300,
          gapQ: 300000,
        },
      }),
    );
    expect(near).toContain('1px');
    expect(near).not.toMatch(/菜|废|手残/);
  });

  it('梗文案候选 ≥3 条且带真实数字', () => {
    const quips = pickQuips(runCard({ combo: 8, perfects: 9, layers: 31, score: 900 }), 20);
    expect(quips.length).toBeGreaterThanOrEqual(3);
    expect(quips.some((q) => q.includes('900'))).toBe(true);
  });
});
