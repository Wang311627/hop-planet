/**
 * 配置装载（三端同源）
 *
 * shared/config.generated.js 由 client/tools/build-configs.mjs 从 14 张 CSV 生成，
 * 客户端打包 JSON、本地 Node 服务、云函数引用同一份数据。
 * 服务端顶层只构造一次 Tables，冷启动后常驻（§7.4）。
 */

import { CONFIG } from '../../shared/config.generated.js';
import { Tables } from '../../shared/tables.js';

export const CONFIG_VERSION = 'v2.5';

export const tables = new Tables({
  global: CONFIG.tb_global,
  planet: CONFIG.tb_planet,
  platform: CONFIG.tb_platform,
  difficulty: CONFIG.tb_difficulty,
  combo: CONFIG.tb_combo,
  score: CONFIG.tb_score,
  charge: CONFIG.tb_charge,
});

/** 广告位配置按 placement_id 索引（08_ad_placement.csv） */
export const adPlacements = new Map(CONFIG.tb_ad.map((row) => [String(row.placement_id), row]));

/** 场景 → 广告位（§8.1：6 激励 + 1 插屏） */
export const SCENE_TO_PLACEMENT = {
  revive: 'ad_revive',
  double: 'ad_double_coin',
  dailyRetry: 'ad_daily_retry',
  coinChest: 'ad_coin_chest',
  questBonus: 'ad_quest_bonus',
  skinTrial: 'ad_skin_trial',
  interstitial: 'int_gameover',
};

export const AD_SCENES = Object.keys(SCENE_TO_PLACEMENT);

/** config 接口下发的 14 张表（客户端可全量刷新，不必跟包） */
export function exportTables() {
  return {
    tb_global: CONFIG.tb_global,
    tb_planet: CONFIG.tb_planet,
    tb_platform: CONFIG.tb_platform,
    tb_difficulty: CONFIG.tb_difficulty,
    tb_combo: CONFIG.tb_combo,
    tb_score: CONFIG.tb_score,
    tb_rhythm: CONFIG.tb_rhythm,
    tb_ad: CONFIG.tb_ad,
    tb_quest: CONFIG.tb_quest,
    tb_signin: CONFIG.tb_signin,
    tb_shop: CONFIG.tb_shop,
    tb_analytics: CONFIG.tb_analytics,
    tb_achievement: CONFIG.tb_achievement,
    tb_charge: CONFIG.tb_charge,
  };
}

export const MIN_CLIENT_VERSION = '0.4.0';

/** W6 远程开关（§12.2）：四个上线开关，默认全开业务、关广告/维护 */
export const FLAGS = {
  shopEnabled: process.env.HOP_SHOP_ENABLED !== '0',
  rankDaily: process.env.HOP_RANK_DAILY !== '0',
  maintenance: process.env.HOP_MAINTENANCE === '1',
  chestEnabled: process.env.HOP_CHEST_ENABLED === '1',
};
