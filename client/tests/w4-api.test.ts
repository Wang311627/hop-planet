/**
 * W4 验收（端到端）：客户端真实 trace → 服务端 scoreSubmit handler 重放。
 *
 * 连跑 50 局（普通档机器人，含每 10 局一次复活局），要求：
 *   - 50/50 accepted
 *   - 服务端回放分数、层数、Perfect、连击与客户端完全一致（0 偏差）
 *   - 服务端返回的 best 等于本局分数
 *
 * 服务端 handler 与云函数是同一个 main（见 server/cloudfunctions/*）。
 */

import { describe, expect, it } from 'vitest';
import { createContext } from '../../server/src/context.js';
import { MemoryStore } from '../../server/src/store.js';
import { main as loginMain } from '../../server/src/handlers/login.js';
import { main as submitMain } from '../../server/src/handlers/scoreSubmit.js';
import { PROFILES, playRun } from './sim/bot';

const NOW = Date.parse('2026-12-27T10:00:00+08:00');
const VERSION = '0.4.0';
const RUNS = 50;

describe('W4 端到端回放（客户端 trace → 服务端 scoreSubmit）', () => {
  it(`连跑 ${RUNS} 局分数完全一致`, async () => {
    const store = new MemoryStore({ now: () => NOW });
    const ctx = createContext({ store, now: () => NOW });

    let accepted = 0;
    let revived = 0;
    const deviations: string[] = [];

    for (let k = 0; k < RUNS; k++) {
      const auth = await loginMain(
        { payload: { loginCode: `e2e-${k}`, dailyEnter: true }, version: VERSION },
        ctx,
      );
      expect(auth.code, `login #${k}`).toBe(0);
      const { uid, token, daily } = auth.data as {
        uid: string;
        token: string;
        daily: { seed: number };
      };

      const rec = playRun(
        daily.seed,
        PROFILES.normal,
        (0x9e3779b9 ^ (k * 2654435761)) >>> 0,
        { reviveOnce: k % 10 === 0 },
      );
      if (rec.revives.length > 0) revived++;

      const res = await submitMain(
        {
          uid,
          token,
          version: VERSION,
          payload: {
            mode: 'daily',
            runId: `r_e2e_${String(k).padStart(3, '0')}_${NOW}`,
            seed: rec.seed,
            score: rec.score,
            layers: rec.layers,
            perfects: rec.perfects,
            maxCombo: rec.maxCombo,
            coin: rec.coin,
            durationMs: rec.durationMs,
            revives: rec.revives,
            trace: rec.trace,
            truncated: rec.truncated,
          },
        },
        ctx,
      );

      if (res.code !== 0) {
        deviations.push(`#${k} code=${res.code} reason=${JSON.stringify(res.data)}`);
        continue;
      }
      const data = res.data as { best: number; replayOk: boolean };
      accepted++;
      if (data.best !== rec.score) {
        deviations.push(`#${k} best=${data.best} client=${rec.score}`);
      }
      if (data.replayOk !== true) {
        deviations.push(`#${k} replayOk=${data.replayOk}`);
      }
    }

    console.table({ runs: RUNS, accepted, revived, deviations: deviations.length });
    expect(deviations, deviations.slice(0, 5).join('\n')).toEqual([]);
    expect(accepted).toBe(RUNS);
    expect(revived).toBeGreaterThan(0);
  });
});
