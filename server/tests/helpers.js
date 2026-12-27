/**
 * 测试工具：构造"必定 Perfect"的合法 trace，让服务端回放能得到确定成绩。
 */

import { ChargeTable } from '../../shared/charge.js';
import { generateLayers } from '../../shared/generator.js';
import { replayRun } from '../../shared/replay.js';
import { encodeTrace } from '../../shared/trace.js';
import { tables } from '../src/config.js';

let runSeq = 0;

export function nextRunId() {
  runSeq += 1;
  return `r_test_${String(runSeq).padStart(4, '0')}_${Date.now()}`;
}

/**
 * 生成一段真实可落地的跳跃序列（按每层 gap 反查蓄力，全 Perfect）。
 * @param {{seed:number, jumps?:number, missAtEnd?:boolean}} opts
 */
export function buildRun({ seed, jumps = 12, missAtEnd = false }) {
  const layers = generateLayers(seed >>> 0, tables, jumps + 6);
  const charge = new ChargeTable(tables);
  const traceMs = [];
  for (let k = 0; k < jumps; k++) {
    const target = layers[k + 1]; // layers[0] = 第 1 层
    traceMs.push(
      charge.chargeMsForDistanceQ(target.gapQ, tables.planetFor(target.i).airtimeMulMilli),
    );
  }
  if (missAtEnd) traceMs.push(1000); // 满蓄力必然过冲落空

  const rep = replayRun({ seed: seed >>> 0, trace: traceMs, tables });
  const encoded = encodeTrace(traceMs);
  return {
    seed: seed >>> 0,
    traceMs,
    trace: encoded.b64,
    truncated: encoded.truncated,
    rep,
    layers: rep.landings,
    score: rep.score,
    coin: Math.min(rep.coin, tables.rule('COIN_PER_GAME_CAP')),
    perfects: rep.perfects,
    maxCombo: rep.maxCombo,
    durationMs: Math.max(2400, rep.landings * 2000),
  };
}

export function toPayload(run, { mode = 'endless', revives = [], overrides = {} } = {}) {
  return {
    mode,
    runId: nextRunId(),
    seed: run.seed,
    score: run.score,
    layers: run.layers,
    perfects: run.perfects,
    maxCombo: run.maxCombo,
    coin: run.coin,
    durationMs: run.durationMs,
    revives,
    trace: run.trace,
    truncated: run.truncated,
    ...overrides,
  };
}
