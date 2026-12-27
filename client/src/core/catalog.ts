/**
 * 商店 / 成就目录（W5）
 *
 * 唯一真源仍是策划 11_shop_config.csv / 13_achievement_config.csv（构建期转 JSON）。
 * 这里只做类型化与"按 bestLayers 推导展示状态"，数值不在这里写死。
 */

import tbShop from '../assets/configs/tb_shop.json';
import tbAchievement from '../assets/configs/tb_achievement.json';

interface ShopRow {
  item_id: string;
  name: string;
  type: string;
  unlock_type: string;
  price_or_condition: number;
  mvp_enabled: number;
  desc: string;
}

interface AchRow {
  achievement_id: string;
  name: string;
  threshold: number;
  reward_type: string;
  reward_value: number | string;
  mvp_enabled: number;
  desc: string;
}

export interface RoleItem {
  id: string;
  name: string;
  price: number;
  desc: string;
}

export interface ThemeItem {
  id: string;
  name: string;
  /** 解锁所需历史最高层数（默认主题为 0） */
  needLayers: number;
  desc: string;
}

export interface AchievementItem {
  id: string;
  name: string;
  threshold: number;
  rewardType: string;
  rewardValue: number | string;
  desc: string;
}

const SHOP = (tbShop as ShopRow[]).filter((r) => Number(r.mvp_enabled) === 1);

export const ROLES: RoleItem[] = SHOP.filter((r) => r.type === 'role').map((r) => ({
  id: r.item_id,
  name: r.name,
  price: Number(r.price_or_condition),
  desc: r.desc,
}));

export const THEMES: ThemeItem[] = SHOP.filter((r) => r.type === 'theme').map((r) => ({
  id: r.item_id,
  name: r.name,
  needLayers: r.unlock_type === 'default' ? 0 : Number(r.price_or_condition),
  desc: r.desc,
}));

export const ACHIEVEMENTS: AchievementItem[] = (tbAchievement as AchRow[])
  .filter((r) => Number(r.mvp_enabled) === 1)
  .map((r) => ({
    id: r.achievement_id,
    name: r.name,
    threshold: Number(r.threshold),
    rewardType: r.reward_type,
    rewardValue: r.reward_value,
    desc: r.desc,
  }));

/** 成就奖励文案（UI / Toast 共用） */
export function rewardText(a: AchievementItem): string {
  if (a.rewardType === 'coin') return `金币 +${a.rewardValue}`;
  const theme = THEMES.find((t) => t.id === String(a.rewardValue));
  return `解锁主题「${theme?.name ?? a.rewardValue}」`;
}

/** 主题对应的背景色（默认苔原为程序化配色，不占美术资源） */
export const THEME_COLORS: Record<string, string> = {
  theme_01: '#3FBF8F',
  theme_02: '#E2603C',
  theme_03: '#2E7FB8',
  theme_04: '#7A5CD6',
};
