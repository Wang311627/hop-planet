/**
 * 配置表加载（技术方案 v2.5 §5.1 / §5.2）
 *
 * 实现已下沉到 shared/tables.js（客户端 / Node 服务 / 云函数共用）。
 * 本文件只负责注入构建期生成的 JSON，并保留单例入口。
 */

import tbGlobalRaw from '../assets/configs/tb_global.json';
import tbPlanetRaw from '../assets/configs/tb_planet.json';
import tbPlatformRaw from '../assets/configs/tb_platform.json';
import tbDifficultyRaw from '../assets/configs/tb_difficulty.json';
import tbComboRaw from '../assets/configs/tb_combo.json';
import tbScoreRaw from '../assets/configs/tb_score.json';
import tbChargeRaw from '../assets/configs/tb_charge.json';
import { Tables as SharedTables } from '../../../shared/tables.js';
import type { TablesBundle } from '../../../shared/types.js';

export { Q, UNIT_MICRO, UNIT_Q, unitQ } from '../../../shared/tables.js';
export type { ComboInfo, PlatformTypeInfo } from '../../../shared/types.js';

/** 本地打包的默认配置（服务端 config 接口不可用时兜底） */
export const BUNDLED_CONFIG: TablesBundle = {
  global: tbGlobalRaw as unknown as TablesBundle['global'],
  planet: tbPlanetRaw as unknown as TablesBundle['planet'],
  platform: tbPlatformRaw as unknown as TablesBundle['platform'],
  difficulty: tbDifficultyRaw as unknown as TablesBundle['difficulty'],
  combo: tbComboRaw as unknown as TablesBundle['combo'],
  score: tbScoreRaw as unknown as TablesBundle['score'],
  charge: tbChargeRaw as unknown as number[],
};

export class Tables extends SharedTables {
  constructor(bundle: TablesBundle = BUNDLED_CONFIG) {
    super(bundle);
  }
}

/** config 接口下发的 tb_* → shared Tables 需要的 bundle */
export function bundleFromServerTables(tables: Record<string, unknown>): TablesBundle {
  const t = tables as Record<string, unknown>;
  const need = ['tb_global', 'tb_planet', 'tb_platform', 'tb_difficulty', 'tb_combo', 'tb_score', 'tb_charge'];
  for (const key of need) {
    if (t[key] === undefined) throw new Error(`config 缺少配置表 ${key}`);
  }
  return {
    global: t.tb_global as TablesBundle['global'],
    planet: t.tb_planet as TablesBundle['planet'],
    platform: t.tb_platform as TablesBundle['platform'],
    difficulty: t.tb_difficulty as TablesBundle['difficulty'],
    combo: t.tb_combo as TablesBundle['combo'],
    score: t.tb_score as TablesBundle['score'],
    charge: t.tb_charge as number[],
  };
}

let cached: Tables | null = null;

/** 单例；传入服务端下发的 bundle 时重建（表只读，可安全复用） */
export function getTables(bundle?: TablesBundle): Tables {
  if (bundle) {
    cached = new Tables(bundle);
    return cached;
  }
  if (!cached) cached = new Tables();
  return cached;
}
