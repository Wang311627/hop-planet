/**
 * W5 验收（离线链路）：成就幂等 / 双倍重放拒绝 / 角色商店持久化 / 分包 Mock 无卡顿
 *
 * 容器内没有微信运行时，用 MockAdapter（离线 ?offline=1 同一条路径）跑通同一套规则；
 * HttpAdapter/WxAdapter 走的是同一个服务端 handler（见 server/tests/w5.test.js）。
 */

import { describe, expect, it } from 'vitest';
import { MockAdapter } from '../src/platform/MockAdapter';
import { loadSubpackage, resetSubpackageCache } from '../src/platform/subpackage';
import type { ScoreSubmitPayload } from '../src/platform/IPlatform';

function payload(over: Partial<ScoreSubmitPayload> = {}): ScoreSubmitPayload {
  return {
    mode: 'daily',
    runId: `r_offline_${Math.random().toString(36).slice(2, 10)}`,
    seed: 20261227,
    score: 800,
    layers: 10,
    perfects: 8,
    maxCombo: 6,
    coin: 60,
    durationMs: 20000,
    revives: [],
    trace: 'AA',
    truncated: false,
    ...over,
  };
}

describe('W5 离线：成就金币幂等', () => {
  it('10 层发 200；连续提交同一 bestLayers 不重复发币', async () => {
    const mock = new MockAdapter();
    await mock.init();

    const first = await mock.submitScore(payload({ layers: 10 }));
    expect(first.code).toBe(0);
    expect(first.achievements?.map((a) => a.id)).toEqual(['A01']);
    expect(first.achievementCoin).toBe(200);
    expect((first.coinBalance ?? 0) - (first.coinEarned ?? 0)).toBe(200);

    const second = await mock.submitScore(payload({ layers: 10, coin: 0, score: 10 }));
    expect(second.achievementCoin).toBe(0);
    expect(second.achievements).toEqual([]);

    const relogin = await mock.login();
    expect(relogin.profile?.claimedAchievements).toEqual(['A01']);
  });

  it('60 层一次判发 200/400/600 与 20/40/60 层主题', async () => {
    const mock = new MockAdapter();
    await mock.init();
    const res = await mock.save({
      op: 'merge',
      patch: { bestScore: 3000, bestLayers: 60 },
    });
    expect(res.code).toBe(0);
    expect(res.coinGranted).toBe(1200);
    expect(res.save?.themeUnlocked).toEqual(['theme_01', 'theme_02', 'theme_03', 'theme_04']);

    const again = await mock.save({ op: 'merge', patch: { bestScore: 3000, bestLayers: 60 } });
    expect(again.coinGranted).toBe(0);
  });
});

describe('W5 离线：双倍金币与重放', () => {
  it('首发 120，同一 runId 再领被拒（4003）', async () => {
    const mock = new MockAdapter();
    await mock.init();
    const first = await mock.adVerify({ scene: 'double', runId: 'r_off_dup_01', runCoin: 120, nonce: 'n-1' });
    expect(first.code).toBe(0);
    expect(first.channel).toBe('free');
    expect(first.coinGranted).toBe(120);

    const replay = await mock.adVerify({ scene: 'double', runId: 'r_off_dup_01', runCoin: 120, nonce: 'n-2' });
    expect(replay.code).toBe(4003);
  });

  it('复活门槛：best=0 不弹（4005）', async () => {
    const mock = new MockAdapter();
    await mock.init();
    const res = await mock.adVerify({ scene: 'revive', runScore: 100, nonce: 'n-3' });
    expect(res.code).toBe(4005);
  });
});

describe('W5 离线：角色商店持久化', () => {
  it('金币购买后登录仍可见；重复购买不重复扣费；不足 2004', async () => {
    const mock = new MockAdapter();
    await mock.init();
    // 三局双倍（免费 1 次 + 金币 2 次）累计 1,100 金币
    for (let i = 0; i < 3; i++) {
      const r = await mock.adVerify({ scene: 'double', runId: `r_buy_${i}`, runCoin: 400, nonce: `n-buy-${i}` });
      expect(r.code).toBe(0);
    }

    const buy = await mock.save({ op: 'buyRole', roleId: 'role_02' });
    expect(buy.code).toBe(0);
    expect(buy.spent).toBe(800);
    expect(buy.save?.coin).toBe(300);

    const again = await mock.save({ op: 'buyRole', roleId: 'role_02' });
    expect(again.code).toBe(0);
    expect(again.alreadyOwned).toBe(true);
    expect(again.spent).toBe(0);
    expect(again.save?.coin).toBe(300);

    const relogin = await mock.login();
    expect(relogin.profile?.ownedRoles).toContain('role_02');
    expect(relogin.profile?.role).toBe('role_02');

    const poor = await mock.save({ op: 'buyRole', roleId: 'role_04' });
    expect(poor.code).toBe(2004);
  });
});

describe('W5 离线：分包加载（Mock）无卡顿', () => {
  it('分块加载并让出主线程，最大单帧阻塞 < 16ms', async () => {
    resetSubpackageCache();
    const progress: number[] = [];
    const res = await loadSubpackage('sub_theme', {
      onProgress: (p) => progress.push(p),
      yieldTo: () => new Promise((r) => setTimeout(r, 0)),
    });
    expect(res.mode).toBe('mock');
    expect(res.chunks).toBe(10);
    expect(res.progressEvents).toBe(10);
    expect(progress[progress.length - 1]).toBe(100);
    expect(res.maxBlockMs).toBeLessThan(16);
    expect(res.totalMs).toBeGreaterThan(0);

    // 重复打开商店不重复加载
    const cached = await loadSubpackage('sub_theme');
    expect(cached.chunks).toBe(0);
    expect(cached.totalMs).toBe(0);
  });
});
