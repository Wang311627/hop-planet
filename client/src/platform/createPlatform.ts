/**
 * 运行时选择平台实现：
 *   1) 微信小游戏（存在 wx.cloud）→ WxAdapter（5 个云函数同名）
 *   2) 浏览器 / 编辑器 → HttpAdapter（真实接口，/api 由 vite 代理到 server）
 *   3) 服务端不可达或显式 ?offline=1 → MockAdapter（离线兜底，不参与线上榜）
 */

import type { IPlatform } from './IPlatform';
import { HttpAdapter } from './HttpAdapter';
import { MockAdapter } from './MockAdapter';
import { WxAdapter } from './WxAdapter';

export async function createPlatform(): Promise<IPlatform> {
  const wx = (globalThis as { wx?: unknown }).wx;
  const wxObj = wx as { getStorageSync?: unknown; cloud?: unknown } | undefined;

  if (wxObj && typeof wxObj.getStorageSync === 'function' && wxObj.cloud) {
    const platform = new WxAdapter(wxObj as never);
    await platform.init();
    return platform;
  }

  const offline =
    typeof location !== 'undefined' && new URLSearchParams(location.search).get('offline') === '1';
  if (!offline) {
    const http = new HttpAdapter();
    await http.init();
    if (await http.health()) return http;
    console.warn('[platform] 服务端不可达，退回离线 Mock（seed 本地派生，成绩不上传）');
  }

  const mock = new MockAdapter();
  await mock.init();
  return mock;
}
