/**
 * 云开发运行配置解析（W7e）
 *
 * 目标：不把云环境 ID 写死在代码里。优先级：
 *   1) 微信本地存储 `hop.cloud.env`（DevTools 控制台/调试面板可改）
 *   2) 构建期配置 `minigame/cloud.config.json` 的 env
 * 开关 `hop.use.cloud`：
 *   - '1' 强制走云函数；'0' 强制关闭；
 *   - 未设置时读 cloud.config.json 的 useCloud（默认 false，保持 HTTP/离线）。
 *
 * 本文件不引用 wx / DOM，便于单测；真正调用 wx.cloud.init 在 minigame/src/cloud.ts。
 */

export const CLOUD_ENV_KEY = 'hop.cloud.env';
export const CLOUD_SWITCH_KEY = 'hop.use.cloud';

export interface CloudConfigFile {
  env?: string;
  useCloud?: boolean;
}

export interface CloudSettings {
  /** 云开发环境 ID；空串 = 交给微信默认环境（不推荐线上） */
  env: string;
  /** 是否走云函数 */
  useCloud: boolean;
  envSource: 'storage' | 'config' | 'none';
  switchSource: 'storage' | 'config' | 'default';
}

function clean(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function resolveCloudSettings(
  config: CloudConfigFile = {},
  read: (key: string) => string | null = () => null,
): CloudSettings {
  const storageEnv = clean(read(CLOUD_ENV_KEY));
  const configEnv = clean(config.env);
  const env = storageEnv || configEnv;

  const rawFlag = clean(read(CLOUD_SWITCH_KEY));
  let useCloud: boolean;
  let switchSource: CloudSettings['switchSource'];
  if (rawFlag === '1') {
    useCloud = true;
    switchSource = 'storage';
  } else if (rawFlag === '0') {
    useCloud = false;
    switchSource = 'storage';
  } else if (typeof config.useCloud === 'boolean') {
    useCloud = config.useCloud;
    switchSource = 'config';
  } else {
    useCloud = false;
    switchSource = 'default';
  }

  return {
    env,
    useCloud,
    envSource: storageEnv ? 'storage' : configEnv ? 'config' : 'none',
    switchSource,
  };
}
