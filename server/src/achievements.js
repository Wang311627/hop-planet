/**
 * 成就与主题解锁（技术方案 v2.5 §4.8 / §W5）
 *
 * 规则（唯一真源 = 13_achievement_config.csv / 11_shop_config.csv）：
 *   A01 10 层 → 金币 200；A02 20 层 → 主题 theme_02；A03 30 层 → 金币 400；
 *   A04 40 层 → 主题 theme_03；A05 50 层 → 金币 600；A06 60 层 → 主题 theme_04。
 *
 * 两个必须由服务端守住的点（§4.8）：
 *   ① 成就金币判发幂等：claimedAchievements 位图，重复提交同一 bestLayers 不重复发币；
 *   ② 金币入账统一走 store.creditCoin（含每日 1,200 上限，与榜奖共用同一计数）。
 */

import { CONFIG } from '../../shared/config.generated.js';

/** MVP 开放的成就（mvp_enabled = 1），按配置表顺序 */
export const ACHIEVEMENTS = CONFIG.tb_achievement
  .filter((row) => Number(row.mvp_enabled) === 1)
  .map((row) => ({
    id: String(row.achievement_id),
    name: String(row.name),
    conditionType: String(row.condition_type),
    threshold: Number(row.threshold),
    rewardType: String(row.reward_type),
    rewardValue: row.reward_type === 'coin' ? Number(row.reward_value) : String(row.reward_value),
    desc: String(row.desc ?? ''),
  }));

/** MVP 角色/主题配置（11_shop_config.csv） */
export const SHOP_ITEMS = CONFIG.tb_shop
  .filter((row) => Number(row.mvp_enabled) === 1)
  .map((row) => ({
    id: String(row.item_id),
    name: String(row.name),
    type: String(row.type),
    unlockType: String(row.unlock_type),
    /** 金币价格（role 用）或解锁层数（theme 用） */
    price: Number(row.price_or_condition),
    desc: String(row.desc ?? ''),
  }));

export const ROLE_ITEMS = SHOP_ITEMS.filter((it) => it.type === 'role');
export const THEME_ITEMS = SHOP_ITEMS.filter((it) => it.type === 'theme');

export function roleItem(roleId) {
  return ROLE_ITEMS.find((it) => it.id === String(roleId)) ?? null;
}

/**
 * 按历史最高层数推导应解锁的主题（幂等、可随时重算）。
 * 默认主题 theme_01 恒解锁（程序化调色，不占美术资源）。
 */
export function themesForLayers(bestLayers) {
  const layers = Math.max(0, Math.round(Number(bestLayers) || 0));
  const out = THEME_ITEMS.filter(
    (it) => it.unlockType === 'default' || layers >= it.price,
  ).map((it) => it.id);
  if (!out.includes('theme_01')) out.unshift('theme_01');
  return Array.from(new Set(out));
}

/**
 * 判发成就（幂等）。
 * @param {import('./store.js').MemoryStore} store
 * @param {string} uid
 * @param {{bestLayers:number}} input
 * @returns {{claimed:object[], coinGranted:number, themeUnlocked:string[]}}
 */
export function applyAchievements(store, uid, { bestLayers }) {
  const save = store.getSave(uid);
  const layers = Math.max(save.bestLayers, Math.round(Number(bestLayers) || 0));
  const claimed = [];
  let coinGranted = 0;

  // 主题解锁由 bestLayers 推导（纯函数，重复调用结果一致）
  const themes = themesForLayers(layers);
  for (const id of themes) {
    if (!save.themeUnlocked.includes(id)) {
      save.themeUnlocked.push(id);
      save.rev += 1;
    }
  }

  for (const a of ACHIEVEMENTS) {
    if (a.conditionType !== 'best_layer') continue;
    if (layers < a.threshold) continue;
    if (save.claimedAchievements.includes(a.id)) continue;

    let coin = 0;
    if (a.rewardType === 'coin') coin = store.creditCoin(uid, Number(a.rewardValue));
    else if (a.rewardType === 'theme' && !save.themeUnlocked.includes(String(a.rewardValue))) {
      save.themeUnlocked.push(String(a.rewardValue));
      save.rev += 1;
    }
    save.claimedAchievements.push(a.id);
    save.rev += 1;
    coinGranted += coin;
    claimed.push({
      id: a.id,
      name: a.name,
      threshold: a.threshold,
      rewardType: a.rewardType,
      rewardValue: a.rewardValue,
      coin,
    });
  }

  save.updatedAt = store.now();
  return {
    claimed,
    coinGranted,
    themeUnlocked: save.themeUnlocked.slice(),
    claimedAchievements: save.claimedAchievements.slice(),
    coin: save.coin,
    coinToday: save.coinToday,
  };
}

/** 成就总览（客户端展示用；不含金币余额） */
export function achievementBoard(save) {
  return ACHIEVEMENTS.map((a) => ({
    id: a.id,
    name: a.name,
    threshold: a.threshold,
    rewardType: a.rewardType,
    rewardValue: a.rewardValue,
    desc: a.desc,
    claimed: save.claimedAchievements.includes(a.id),
    reached: save.bestLayers >= a.threshold,
  }));
}
