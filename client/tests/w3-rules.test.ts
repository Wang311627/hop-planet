/**
 * W3 验收：规则层（4 档判定 / 吸附 / 连击倍率 / 平台规则 / 易碎可达性 / 输入缓冲 / 复活门槛）
 *
 * 所有断言都基于正式代码路径（GameSession → generator → judge → score），
 * 不复制实现，避免"测试通过但线上不一致"。
 */

import { describe, expect, it } from 'vitest';
import { ChargeTable } from '../src/core/charge';
import { generateLayers } from '../src/core/generator';
import { canOfferRevive } from '../src/core/revive';
import { getTables, Q, UNIT_MICRO, unitQ } from '../src/core/tables';
import type { JudgeType } from '../src/core/types';
import { ChargeStateMachine } from '../src/game/ChargeStateMachine';
import { GameSession } from '../src/game/GameSession';

const tables = getTables();
const chargeTable = new ChargeTable(tables);

/** 用精确蓄力跳下一层（err=0 → PERFECT），可附加距离偏移制造其它档位 */
function jumpNext(session: GameSession, deltaQ = 0): JudgeType {
  const next = session.nextLayer;
  if (!next) throw new Error('没有下一层');
  const mul = tables.planetFor(next.i).airtimeMulMilli;
  const ms = chargeTable.chargeMsForDistanceQ(next.gapQ + deltaQ, mul);

  if (session.phase === 'LANDING_LOCK') {
    session.press(); // 打滑锁定期间按下 → 入缓冲
    let g = 0;
    while (session.phase === 'LANDING_LOCK' && g++ < 40) session.tick(16);
  } else {
    session.press();
  }
  for (let t = 0; t < ms; t += 16) session.tick(Math.min(16, ms - t));
  session.release();
  while (session.phase === 'JUMPING') session.tick(16);
  return session.phase === 'GAMEOVER' ? 'MISS' : 'PERFECT';
}

describe('4 档判定与吸附（W3）', () => {
  it('险档不扣分、不额外限时：落地后停留 3 秒仍可继续', () => {
    const session = new GameSession(tables, 20261226);
    jumpNext(session); // 第 2 层 Perfect，建立 combo=1
    expect(session.score.combo).toBe(1);

    const next = session.nextLayer!;
    const hwQ = Math.floor(next.widthQ / 2);
    const scoreBefore = session.score.score;
    // 0.9 × 半宽 → 必为 RISKY（稳区上限 0.8 × 半宽）
    jumpNext(session, Math.floor(hwQ * 0.9));

    expect(session.phase).not.toBe('GAMEOVER');
    expect(session.score.score - scoreBefore).toBe(10); // 只有底分
    expect(session.score.combo).toBe(1); // 不涨不断

    const runBefore = session.snapshot().runMs;
    session.tick(3000); // 险档没有任何倒计时
    expect(session.phase).toBe('IDLE');
    expect(session.snapshot().runMs).toBeGreaterThan(runBefore + 2000);
  });

  it('吸附档：落点被拉回边缘内侧 4px 且按险结算', () => {
    const session = new GameSession(tables, 20261226);
    jumpNext(session);
    const next = session.nextLayer!;
    const hwQ = Math.floor(next.widthQ / 2);
    const scoreBefore = session.score.score;
    const comboBefore = session.score.combo;

    // 半宽 + 4px → 落在吸附带（hw, hw+8]
    jumpNext(session, hwQ + 4 * Q);
    expect(session.phase).not.toBe('GAMEOVER');
    expect(session.score.score - scoreBefore).toBe(10);
    expect(session.score.combo).toBe(comboBefore);

    // 吸附后玩家位置 = 平台中心 ± (半宽 - 4px)，而不是原始落点
    const layer = session.currentLayer;
    const u = unitQ(layer.dirDeg);
    const errQ = Math.round(
      ((session.playerXQ - layer.xQ) * u.x + (session.playerYQ - layer.yQ) * u.y) / UNIT_MICRO,
    );
    expect(Math.abs(errQ)).toBeLessThanOrEqual(hwQ - 4 * Q + 1);
  });

  it('稳档：底分 10，连击不涨不断', () => {
    const session = new GameSession(tables, 20261226);
    jumpNext(session); // combo 1
    const next = session.nextLayer!;
    const hwQ = Math.floor(next.widthQ / 2);
    const scoreBefore = session.score.score;
    // 0.7 × 半宽：位于稳区（≤ 0.8 半宽）且远离 Perfect 窗口
    jumpNext(session, Math.floor(hwQ * 0.7));
    expect(session.score.score - scoreBefore).toBe(10);
    expect(session.score.combo).toBe(1);
  });

  it('R=10：连击 8 段内每层 Perfect 合计 20/23/26/30/35/40/50/60，之后封顶 60', () => {
    // score.test.ts 已覆盖累计值；这里单独对 W3 验收口径做逐层增量断言
    const session = new GameSession(tables, 20261226);
    const totals: number[] = [];
    for (let k = 0; k < 9; k++) {
      const before = session.score.score;
      jumpNext(session); // 精确蓄力 = Perfect
      totals.push(session.score.score - before);
    }
    // 里程碑层（5/10）带 +50 加分，剔除后应与 tb_combo 完全一致
    const base = [20, 23, 26, 30, 35, 40, 50, 60, 60];
    for (let k = 0; k < totals.length; k++) {
      const layer = k + 2;
      const l = session.layerAt(layer)!;
      const bonus = tables.platformType(l.type).scoreBonus; // 窄 5 / 易碎 15 / 里程碑 50
      expect(totals[k], `第 ${layer} 层（${l.type}）`).toBe(base[k] + bonus);
    }
    expect(session.score.combo).toBe(9);
    expect(session.score.multiplierMilli()).toBe(5000); // 5.0 封顶
  });
});

describe('4 种平台（W3）', () => {
  it('里程碑严格每 5 层，且不早于第 5 层', () => {
    for (const seed of [1, 20261226, 987654321]) {
      const layers = generateLayers(seed, tables, 300);
      for (const l of layers) {
        expect(l.type === 'milestone', `seed ${seed} 第 ${l.i} 层`).toBe(l.i % 5 === 0);
      }
    }
  });

  it('易碎后一跳 gap 不超过所属星球上限（480 / 600 / 360）', () => {
    const seen = new Set<number>();
    for (let seed = 1; seed <= 60; seed++) {
      const layers = generateLayers(seed, tables, 80);
      for (let k = 0; k < layers.length - 1; k++) {
        if (layers[k].type !== 'fragile') continue;
        const maxQ = tables.planetFor(layers[k].i).fragileGapMaxQ;
        seen.add(Math.round(maxQ / 1000));
        expect(layers[k + 1].gapQ, `seed ${seed} 第 ${layers[k + 1].i} 层`).toBeLessThanOrEqual(maxQ);
      }
    }
    expect(seen.has(480)).toBe(true);
    expect(seen.has(600)).toBe(true); // 深海
    expect(seen.has(360)).toBe(true); // 冰晶
  });

  it('平台类型按 band 权重出现（8–20 窄平台、21–40 易碎，粗略分布约束）', () => {
    const SEEDS = 400;
    let narrow = 0;
    let fragile = 0;
    let totalA = 0;
    let totalB = 0;
    for (let seed = 1000; seed < 1000 + SEEDS; seed++) {
      const layers = generateLayers(seed, tables, 40);
      for (const l of layers) {
        if (l.i >= 8 && l.i <= 20) {
          totalA += 1;
          if (l.type === 'narrow') narrow += 1;
        }
        if (l.i >= 21 && l.i <= 40) {
          totalB += 1;
          if (l.type === 'fragile') fragile += 1;
        }
      }
    }
    const narrowShare = narrow / totalA;
    const fragileShare = fragile / totalB;
    // 配置值：窄 22–30%、易碎 17–30%；这里留出硬性覆盖（连难限制）的余量
    expect(narrowShare).toBeGreaterThan(0.1);
    expect(narrowShare).toBeLessThan(0.45);
    expect(fragileShare).toBeGreaterThan(0.05);
    expect(fragileShare).toBeLessThan(0.45);
  });
});

describe('易碎时间可达性（W3 验收：100 次样本 100% 可在 800ms 内起跳）', () => {
  it('夹距后所需的蓄力 + 反应 + 松手延迟 ≤ 800ms', () => {
    const react = tables.num('FRAGILE_REACT_ASSUME_MS');
    const release = tables.num('FRAGILE_RELEASE_LATENCY_MS');
    const margin = tables.num('FRAGILE_DESIGN_MARGIN_MS');
    const budget = tables.num('FRAGILE_DELAY_MS');

    const samples: { layer: number; gapPx: number; chargeMs: number; totalMs: number }[] = [];
    for (let seed = 1; seed <= 500 && samples.length < 100; seed++) {
      const layers = generateLayers(seed, tables, 80);
      for (let k = 0; k < layers.length - 1 && samples.length < 100; k++) {
        if (layers[k].type !== 'fragile') continue;
        const from = layers[k];
        const to = layers[k + 1];
        const need = chargeTable.chargeMsForDistanceQ(
          to.gapQ,
          tables.planetFor(to.i).airtimeMulMilli,
        );
        // 冰晶星落地有 150ms 打滑锁定，同样吃掉 800ms 预算
        const lock = tables.planetFor(from.i).slipLockMs;
        const total = react + lock + need + release;
        samples.push({ layer: to.i, gapPx: to.gapQ / 1000, chargeMs: need, totalMs: total });
      }
    }

    expect(samples.length).toBe(100);
    for (const s of samples) {
      expect(s.totalMs, `第 ${s.layer} 层：反应+蓄力+松手`).toBeLessThanOrEqual(budget);
      // 设计余量也必须在预算内：夹距是"数学可完成"，余量是"体感可完成"
      expect(s.totalMs + margin, `第 ${s.layer} 层：含设计余量`).toBeLessThanOrEqual(budget);
      expect(s.chargeMs).toBeLessThanOrEqual(600);
    }
    const max = samples.reduce((m, s) => Math.max(m, s.totalMs), 0);
    expect(max).toBeLessThanOrEqual(800);
  });
});

describe('输入缓冲（W3 验收：冰晶星连续 20 次落地即按 0 吞键）', () => {
  it('状态机 20 次锁定期按键全部生效，且蓄力从锁定结束起算', () => {
    const sm = new ChargeStateMachine(tables);
    const lock = tables.num('ICE_SLIP_LOCK_MS');
    for (let k = 0; k < 20; k++) {
      sm.startLock(lock);
      expect(sm.press(), `第 ${k + 1} 次`).toBe('buffered');
      let g = 0;
      while (sm.state === 'LANDING_LOCK' && g++ < 30) sm.tick(16);
      expect(sm.state, `第 ${k + 1} 次锁定结束应开始蓄力`).toBe('CHARGING');
      expect(sm.chargeMs).toBe(0);
      sm.tick(40);
      expect(sm.release()).toBe(40); // 40ms 完整保留，没有被锁定时间污染
    }
  });

  it('真实会话：落到冰晶星首层立刻按下，缓冲生效且 chargeMs 从 0 起算', () => {
    const session = new GameSession(tables, 20261226);
    let guard = 0;
    while (tables.planetFor(session.layerIndex).id !== 'P05' && guard++ < 60) {
      jumpNext(session);
      if (session.phase === 'LANDING_LOCK') break;
    }
    // 第 41 层（冰晶首层）落地后进入锁定
    expect(tables.planetFor(session.layerIndex).id).toBe('P05');
    expect(session.phase).toBe('LANDING_LOCK');

    session.press(); // 落地即按
    expect(session.charge.state).toBe('LANDING_LOCK');
    let g = 0;
    while (session.phase === 'LANDING_LOCK' && g++ < 30) session.tick(16);
    expect(session.charge.state).toBe('CHARGING');
    expect(session.charge.chargeMs).toBe(0);
  });
});

describe('复活门槛（W3 验收：低于最高 80% 不弹窗，覆盖 best=0）', () => {
  it('best=0 不弹（避免首局被广告打断）', () => {
    expect(canOfferRevive({ score: 0, best: 0, revived: false })).toMatchObject({
      eligible: false,
      reason: 'no_best',
    });
    expect(canOfferRevive({ score: 5000, best: 0, revived: false }).eligible).toBe(false);
  });

  it('80% 边界：799/1000 不弹，800/1000 弹', () => {
    expect(canOfferRevive({ score: 799, best: 1000, revived: false })).toMatchObject({
      eligible: false,
      reason: 'below_threshold',
      threshold: 800,
    });
    expect(canOfferRevive({ score: 800, best: 1000, revived: false })).toMatchObject({
      eligible: true,
      reason: 'ok',
      threshold: 800,
    });
  });

  it('每局只能复活一次', () => {
    expect(canOfferRevive({ score: 2000, best: 1000, revived: true })).toMatchObject({
      eligible: false,
      reason: 'already_revived',
    });
  });
});

describe('fragile_timeout 与复活（W3 埋点 / 状态机）', () => {
  it('易碎平台 800ms 未起跳 → cause=fragile_timeout，可被埋点上报', () => {
    const session = new GameSession(tables, 20261226);
    let topLayer = 1;
    let hitFragile = false;

    // 精确蓄力一路走到易碎平台
    while (session.phase !== 'GAMEOVER' && session.layerIndex < 80) {
      const next = session.nextLayer!;
      if (next.type === 'fragile') {
        jumpNext(session);
        topLayer = session.layerIndex;
        hitFragile = true;
        break;
      }
      jumpNext(session);
    }
    expect(hitFragile, '前 80 层内应出现易碎平台').toBe(true);
    expect(session.phase).not.toBe('GAMEOVER');
    expect(session.pendingFragileMs).not.toBeNull();

    // 不按：800ms 后判 fragile_timeout，再等坠落动画结束
    for (let t = 0; t < 2200 && session.phase !== 'GAMEOVER'; t += 16) session.tick(16);
    expect(session.phase).toBe('GAMEOVER');
    expect(session.result?.cause).toBe('fragile_timeout');
    expect(session.result?.layers).toBe(topLayer - 1);
    expect(session.result?.revived).toBe(false);
  });

  it('复活：分数/层数保留、连击归 1、每局仅 1 次', () => {
    const session = new GameSession(tables, 20261226);
    jumpNext(session);
    jumpNext(session);
    const score = session.score.score;
    const layer = session.layerIndex;

    // 满蓄力跳空
    session.press();
    session.tick(1000);
    session.release();
    for (let i = 0; i < 120 && session.phase !== 'GAMEOVER'; i++) session.tick(16);
    expect(session.phase).toBe('GAMEOVER');
    expect(session.result?.cause).toBe('miss');

    expect(session.revive()).toBe(true);
    expect(session.phase).toBe('IDLE');
    expect(session.result).toBeNull();
    expect(session.score.score).toBe(score);
    expect(session.layerIndex).toBe(layer);
    expect(session.score.combo).toBe(1);
    expect(session.reviveCount).toBe(1);

    // 再死一次：本局已复活过，不能再复活
    session.press();
    session.tick(1000);
    session.release();
    for (let i = 0; i < 120 && session.phase !== 'GAMEOVER'; i++) session.tick(16);
    expect(session.phase).toBe('GAMEOVER');
    expect(session.result?.revived).toBe(true);
    expect(session.revive()).toBe(false);
  });
});
