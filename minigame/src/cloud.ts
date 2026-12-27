/**
 * 小游戏云开发初始化（W7e）
 *
 * 读取 cloud.config.json + 本地存储后决定是否 wx.cloud.init({ env })：
 *   - 只有开关打开才初始化，避免默认链路依赖未开通的云环境；
 *   - env 不写死，来自配置或 wx.setStorageSync('hop.cloud.env', '...')；
 *   - init 抛错时返回 disabled，平台层继续走 HTTP / 离线兜底。
 */

import cloudConfig from '../cloud.config.json';
import {
  resolveCloudSettings,
  type CloudSettings,
} from '../../client/src/platform/cloudSettings';

export interface CloudWxLike {
  getStorageSync?(key: string): unknown;
  cloud?: {
    init(opts?: { env?: string; traceUser?: boolean }): void;
    callFunction?(opts: { name: string; data: unknown }): Promise<{ result: unknown }>;
  };
}

export type CloudInitReason = 'ok' | 'no-cloud' | 'switch-off' | 'init-error';

export interface CloudInitResult {
  enabled: boolean;
  env: string;
  reason: CloudInitReason;
  settings: CloudSettings;
}

let lastResult: CloudInitResult | null = null;

function readStorage(wx: CloudWxLike, key: string): string | null {
  try {
    const value = wx.getStorageSync?.(key);
    return typeof value === 'string' && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

/** 解析配置并初始化 wx.cloud（幂等由调用方保证：平台创建只走一次） */
export function initMiniCloud(wx: CloudWxLike): CloudInitResult {
  const settings = resolveCloudSettings(cloudConfig, (key) => readStorage(wx, key));
  if (!wx.cloud) {
    lastResult = { enabled: false, env: settings.env, reason: 'no-cloud', settings };
    return lastResult;
  }
  if (!settings.useCloud) {
    lastResult = { enabled: false, env: settings.env, reason: 'switch-off', settings };
    return lastResult;
  }
  try {
    // env 为空时交给微信默认环境，仅建议本地预览使用
    wx.cloud.init(settings.env ? { env: settings.env, traceUser: true } : { traceUser: true });
    lastResult = { enabled: true, env: settings.env, reason: 'ok', settings };
    return lastResult;
  } catch (err) {
    console.warn('[cloud] wx.cloud.init 失败，回退 HTTP/离线', err);
    lastResult = { enabled: false, env: settings.env, reason: 'init-error', settings };
    return lastResult;
  }
}

export function getLastCloudInit(): CloudInitResult | null {
  return lastResult;
}
