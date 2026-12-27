/**
 * 包体预算（技术方案 v2.5 §6.1–§6.3 / W6）
 *
 * 微信小游戏主包 ≤ 3.2MB（目标 2.57MB），分包 sub_theme ≤ 1MB。
 * 该文件被构建脚本（Node）与单测共用，避免"报告一套、门禁一套"。
 */

export const MAIN_LIMIT_BYTES = Math.round(3.2 * 1024 * 1024);
export const MAIN_TARGET_BYTES = Math.round(2.57 * 1024 * 1024);
export const SUB_THEME_LIMIT_BYTES = Math.round(1 * 1024 * 1024);

export function formatMb(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(2)}MB`;
}

/**
 * @param {{mainBytes:number, subThemeBytes:number}} input
 * @returns {{ok:boolean, items:{name:string,bytes:number,limit:number,target?:number,ok:boolean}[], message:string}}
 */
export function evaluateBudget({ mainBytes, subThemeBytes }) {
  const items = [
    {
      name: '主包',
      bytes: mainBytes,
      limit: MAIN_LIMIT_BYTES,
      target: MAIN_TARGET_BYTES,
      ok: mainBytes <= MAIN_LIMIT_BYTES,
    },
    {
      name: 'sub_theme',
      bytes: subThemeBytes,
      limit: SUB_THEME_LIMIT_BYTES,
      ok: subThemeBytes <= SUB_THEME_LIMIT_BYTES,
    },
  ];
  const ok = items.every((i) => i.ok);
  const message = items
    .map((i) => {
      const target = i.target ? `（目标 ${formatMb(i.target)}）` : '';
      return `${i.name} ${formatMb(i.bytes)} / 上限 ${formatMb(i.limit)}${target} ${i.ok ? '通过' : '超限'}`;
    })
    .join('；');
  return { ok, items, message };
}
