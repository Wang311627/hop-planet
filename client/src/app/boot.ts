/**
 * 启动数据（Web 与小游戏共用）
 *
 * login → config 走真实接口；失败才退回离线数据（保底可玩）。
 * W5：广告默认关闭（features.adEnabled 缺省 false）。
 */

import { getTables, bundleFromServerTables } from '../core/tables';
import { dateKeyCN, deriveSeed } from '../core/rng';
import { AD_FALLBACK } from '../../../shared/adPolicy.js';
import type { IPlatform, DailyInfo, Features, ServerProfile } from '../platform/IPlatform';

export interface BootData {
  daily: DailyInfo;
  serverProfile: ServerProfile | null;
  features: Features;
  myUid: string;
  /** 服务端不可用（seed 本地派生、成绩不上传） */
  offline: boolean;
}

export async function loadBoot(platform: IPlatform): Promise<BootData> {
  let daily: DailyInfo;
  let serverProfile: ServerProfile | null = null;
  let features: Features = { adEnabled: false, adFallback: AD_FALLBACK };
  let myUid = '';
  try {
    const auth = await platform.login();
    if (auth.code !== 0 || !auth.daily) throw new Error(`login ${auth.code} ${auth.message ?? ''}`);
    const cfg = await platform.fetchConfig();
    if (cfg.code !== 0) throw new Error(`config ${cfg.code} ${cfg.message ?? ''}`);
    if (cfg.tables && Object.keys(cfg.tables).length > 0) {
      getTables(bundleFromServerTables(cfg.tables));
    }
    daily = cfg.daily ?? auth.daily;
    serverProfile = auth.profile ?? null;
    features = cfg.features ?? auth.features ?? features;
    myUid = auth.uid ?? '';
  } catch (err) {
    console.warn('[boot] 服务端不可用，使用离线 seed（成绩不上传）', err);
    daily = {
      dateKey: dateKeyCN(),
      algoVer: 1,
      seed: deriveSeed(dateKeyCN(), 1, 'HOP_PLANET_W4_OFFLINE_SALT'),
      used: 0,
      limit: 3,
      left: 3,
      local: true,
    };
  }
  return { daily, serverProfile, features, myUid, offline: !!daily.local };
}
