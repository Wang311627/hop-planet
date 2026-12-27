/**
 * 服务端回放器（技术方案 v2.5 §9.2）
 *
 * 与客户端 GameSession 的判定链逐步对齐：
 *   - 方向 dir（±55°）来自生成器；
 *   - 距离 D = tb_charge[t] × 目标星球 airtime_mul（深海星 1.25 必须参与）；
 *   - Perfect 窗口用目标层的 band.perfect_band_mul；
 *   - 落地后用实际误差修正站位（吸附取 snappedErrQ），与客户端逐跳一致；
 *   - 复活点由客户端上报：连击归 1，站位回到当前平台中心。
 *
 * 纯函数、无 IO、无 Date.now / Math.random。
 */

import { ChargeTable } from './charge.js';
import { PlatformGenerator } from './generator.js';
import { judgeLanding } from './judge.js';
import { ScoreSystem } from './score.js';
import { UNIT_MICRO, unitQ } from './tables.js';

/**
 * @param {import('./types.js').ReplayInput & { maxJumps?: number }} input
 * @returns {import('./types.js').ReplayResult}
 */
export function replayRun(input) {
  const { seed, trace, revives = [], tables } = input;
  const limit = Math.min(trace.length, input.maxJumps ?? trace.length);

  const gen = new PlatformGenerator(seed >>> 0, tables, { keepAll: true });
  gen.ensureWindow(1);
  const chargeTable = new ChargeTable(tables);
  const score = new ScoreSystem(tables);

  let layerIndex = 1;
  let current = gen.getLayer(1);
  if (!current) throw new Error('第 1 层缺失');
  let playerXQ = current.xQ;
  let playerYQ = current.yQ;

  // 复活点按 traceIndex 定位（客户端录制时的 trace 长度）；旧数据用层号兜底
  const reviveList = revives
    .filter((r) => r && Number.isFinite(r.layer))
    .map((r) => ({
      layer: Math.round(r.layer),
      type: r.type === 'ticket' ? 'ticket' : 'ad',
      traceIndex: Number.isFinite(r.traceIndex) ? Math.round(r.traceIndex) : null,
    }))
    .sort((a, b) => (a.traceIndex ?? Infinity) - (b.traceIndex ?? Infinity) || a.layer - b.layer);
  let reviveIdx = 0;

  /** 应用一次复活：连击归 1，站位回到记录层中心 */
  const applyRevive = (r) => {
    score.onRevive();
    const stand = gen.getLayer(r.layer);
    if (stand) {
      layerIndex = r.layer;
      playerXQ = stand.xQ;
      playerYQ = stand.yQ;
    }
    reviveIdx++;
  };

  let consumed = 0;
  let endReason = 'trace_end';

  for (let k = 0; k < limit; k++) {
    // 易碎站立死亡：trace 不含死亡那一跳，复活发生在第 k 跳之前
    while (reviveIdx < reviveList.length) {
      const r = reviveList[reviveIdx];
      const atTrace = r.traceIndex !== null ? r.traceIndex === k : false;
      // 旧协议（无 traceIndex）：仅当站在易碎平台时，下一跳前补应用
      const legacyFragile =
        r.traceIndex === null && r.layer === layerIndex && gen.getLayer(layerIndex)?.type === 'fragile';
      if (!atTrace && !legacyFragile) break;
      applyRevive(r);
    }

    const target = gen.getLayer(layerIndex + 1);
    if (!target) {
      endReason = 'layer_missing';
      break;
    }

    const chargeMs = trace[k];
    consumed++;
    const planet = tables.planetFor(target.i);
    const distanceQ = chargeTable.distanceQ(chargeMs, planet.airtimeMulMilli);

    const res = judgeLanding({
      fromXQ: playerXQ,
      fromYQ: playerYQ,
      dirDeg: target.dirDeg,
      distanceQ,
      targetXQ: target.xQ,
      targetYQ: target.yQ,
      widthQ: target.widthQ,
      perfectBandMulMilli: target.perfectBandMulMilli,
      perfectBandQ: tables.num('PERFECT_BAND_PX') * 1000,
      snapTolQ: tables.num('SNAP_TOL_PX') * 1000,
    });

    if (res.type === 'MISS') {
      score.onLand('MISS', target.type);
      // 落空死亡：死亡那一跳已在 trace 里，复活记录 traceIndex = k + 1
      if (reviveIdx < reviveList.length) {
        const r = reviveList[reviveIdx];
        const nextTrace = r.traceIndex === k + 1;
        const legacy = r.traceIndex === null && r.layer === layerIndex;
        if (nextTrace || legacy) {
          applyRevive(r);
          continue;
        }
      }
      endReason = 'miss';
      break;
    }

    const errQ = res.type === 'SNAPPED' && res.snappedErrQ !== undefined ? res.snappedErrQ : res.errQ;
    const u = unitQ(target.dirDeg);
    playerXQ = target.xQ + Math.round((errQ * u.x) / UNIT_MICRO);
    playerYQ = target.yQ + Math.round((errQ * u.y) / UNIT_MICRO);

    layerIndex = target.i;
    score.onLand(res.type, target.type);
    gen.ensureWindow(layerIndex);
  }

  return {
    landings: score.layers,
    score: score.score,
    coin: score.coin,
    perfects: score.perfects,
    maxCombo: score.maxCombo,
    endLayer: layerIndex,
    consumed,
    endReason,
    jumps: consumed,
  };
}
