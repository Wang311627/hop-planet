/**
 * 小游戏 UI 主题（W7 Canvas UI）
 *
 * 与 client/src/styles.css 的配色保持一致：同一套视觉，只是从 DOM 换成 Canvas 绘制。
 * 颜色集中在这里，避免散落的魔法值。
 */

export const COLOR = {
  bg: '#080b16',
  panel: 'rgba(13,19,33,0.94)',
  panelSolid: '#0d1321',
  panelSoft: 'rgba(255,255,255,0.06)',
  line: 'rgba(255,255,255,0.14)',
  text: '#e8f4ff',
  dim: 'rgba(232,244,255,0.62)',
  faint: 'rgba(232,244,255,0.38)',
  primary: '#7ef0c4',
  primaryInk: '#07231c',
  gold: '#FFD75F',
  danger: '#ff5c4a',
  risky: '#ff8a5c',
  self: 'rgba(126,240,196,0.16)',
} as const;

/** 判定档位颜色（与 DOM 版 tier-* 一致） */
export const TIER_COLOR: Record<string, string> = {
  PERFECT: COLOR.gold,
  SAFE: '#e8f4ff',
  RISKY: COLOR.risky,
  SNAPPED: '#ffb886',
  MISS: COLOR.danger,
};

export const TIER_LABEL: Record<string, string> = {
  PERFECT: 'Perfect',
  SAFE: '稳',
  RISKY: '险！',
  SNAPPED: '吸附',
  MISS: '落空',
};

/** 中文优先字体栈；小游戏基础库自带系统字体，无需额外资源 */
export const FONT = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif';
