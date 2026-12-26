/**
 * 运行时选择平台实现：微信环境走 WxAdapter，其余走 MockAdapter。
 */

import type { IPlatform } from './IPlatform';
import { MockAdapter } from './MockAdapter';
import { WxAdapter } from './WxAdapter';

export async function createPlatform(): Promise<IPlatform> {
  const wx = (globalThis as { wx?: unknown }).wx;
  const platform: IPlatform =
    wx && typeof (wx as { getStorageSync?: unknown }).getStorageSync === 'function'
      ? new WxAdapter(wx as never)
      : new MockAdapter();
  await platform.init();
  return platform;
}
