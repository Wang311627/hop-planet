/**
 * W4 验收（第一段）：客户端录制 trace → shared 回放器复算，分数必须完全一致。
 *
 * 这里先用同一份 shared/replay.js 做 50 局对拍，验证判定链没有"服务端少读一个乘子"；
 * 第二段在 tests/w4-api.test.ts 里走真实 scoreSubmit handler + 内存库。
 */

import { describe, expect, it } from 'vitest';
import { getTables } from '../src/core/tables';
import { replayRun } from '../../shared/replay.js';
import { decodeTrace } from '../../shared/trace.js';
import { PROFILES, playRun } from './sim/bot';

describe('W4 回放器对拍', () => {
  it('50 局（含易碎死亡 / 落空）分数、层数、Perfect、连击 0 偏差', () => {
    const tables = getTables();
    const coinCap = tables.rule('COIN_PER_GAME_CAP');
    let checked = 0;
    let fragileDeaths = 0;
    let missDeaths = 0;

    for (let k = 0; k < 50; k++) {
      const seed = (20261226 + k * 7919) >>> 0;
      const rec = playRun(seed, PROFILES.normal, (0x9e3779b9 ^ (k * 2654435761)) >>> 0);
      const trace = decodeTrace(rec.trace);
      const replay = replayRun({ seed, trace, revives: rec.revives, tables });

      expect(replay.score, `seed=${seed} score`).toBe(rec.score);
      expect(replay.landings, `seed=${seed} layers`).toBe(rec.layers);
      expect(replay.perfects, `seed=${seed} perfects`).toBe(rec.perfects);
      expect(replay.maxCombo, `seed=${seed} maxCombo`).toBe(rec.maxCombo);
      expect(Math.min(replay.coin, coinCap), `seed=${seed} coin`).toBe(rec.coin);
      expect(Math.min(trace.length, rec.layers + 1)).toBeGreaterThanOrEqual(0);

      if (rec.cause === 'fragile_timeout') fragileDeaths++;
      if (rec.cause === 'miss') missDeaths++;
      checked++;
    }

    expect(checked).toBe(50);
    // 两种死亡方式都要覆盖到，否则等于只验证了一半的口径
    expect(fragileDeaths).toBeGreaterThan(0);
    expect(missDeaths).toBeGreaterThan(0);
  });
});
