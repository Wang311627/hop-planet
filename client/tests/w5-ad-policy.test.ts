/**
 * W5 验收：广告开关 + 兜底策略（三端同源 shared/adPolicy.js）
 *
 * 口径：adEnabled 默认 false → 不弹广告、不发广告奖励；
 *       复活 / 双倍 / 加次数走「每日免费 1 次 → 金币」兜底。
 */

import { describe, expect, it } from 'vitest';
import { AD_ENABLED_DEFAULT, AD_FALLBACK, fallbackFor, pickChannel, resolveAdEnabled } from '../../shared/adPolicy.js';

describe('W5 广告策略：默认关闭 + 兜底通道', () => {
  it('默认 false；环境变量可打开', () => {
    expect(AD_ENABLED_DEFAULT).toBe(false);
    expect(resolveAdEnabled(undefined)).toBe(false);
    expect(resolveAdEnabled('0')).toBe(false);
    expect(resolveAdEnabled('1')).toBe(true);
    expect(resolveAdEnabled('true')).toBe(true);
  });

  it('三个核心位的兜底价格与免费次数', () => {
    expect(AD_FALLBACK.revive).toMatchObject({ freeDaily: 1, coinCost: 100 });
    expect(AD_FALLBACK.double).toMatchObject({ freeDaily: 1, coinCost: 50 });
    expect(AD_FALLBACK.dailyRetry).toMatchObject({ freeDaily: 1, coinCost: 100 });
    expect(fallbackFor('coinChest')).toBeNull();
  });

  it('auto 通道优先级：广告（开关开）→ 免费 → 金币 → 无', () => {
    expect(pickChannel('auto', { adEnabled: true, freeLeft: 1, coin: 0, cost: 100 })).toBe('ad');
    expect(pickChannel('auto', { adEnabled: false, freeLeft: 1, coin: 0, cost: 100 })).toBe('free');
    expect(pickChannel('auto', { adEnabled: false, freeLeft: 0, coin: 100, cost: 100 })).toBe('coin');
    expect(pickChannel('auto', { adEnabled: false, freeLeft: 0, coin: 99, cost: 100 })).toBe('none');
  });

  it('显式通道：关广告时 ad 不可用；free/coin 按额度判定', () => {
    const off = { adEnabled: false, freeLeft: 0, coin: 0, cost: 100 };
    expect(pickChannel('ad', off)).toBe('none');
    expect(pickChannel('free', { ...off, freeLeft: 1 })).toBe('free');
    expect(pickChannel('coin', { ...off, coin: 100 })).toBe('coin');
  });
});
