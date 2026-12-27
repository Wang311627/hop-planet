/**
 * W7e：云开发配置解析
 *
 * 覆盖：cloud.config.json 默认值（env 不写死）、storage 覆盖优先级、
 * use.cloud 开关、wx.cloud.init 参数与失败回退。
 */

import { describe, expect, it } from 'vitest';
import cloudConfigRaw from '../../minigame/cloud.config.json?raw';
import { resolveCloudSettings } from '../src/platform/cloudSettings';
import { initMiniCloud } from '../../minigame/src/cloud';

function reader(values: Record<string, string>): (key: string) => string | null {
  return (key) => values[key] ?? null;
}

describe('W7e 云开发配置', () => {
  it('仓库默认配置不写死 env，默认不走云函数', () => {
    const config = JSON.parse(cloudConfigRaw) as { env: string; useCloud: boolean };
    expect(config.env).toBe('');
    expect(config.useCloud).toBe(false);
    expect(resolveCloudSettings(config)).toMatchObject({
      env: '',
      useCloud: false,
      envSource: 'none',
      switchSource: 'config',
    });
  });

  it('storage 的 env / hop.use.cloud 覆盖配置文件', () => {
    const settings = resolveCloudSettings(
      { env: 'from-file', useCloud: false },
      reader({ 'hop.cloud.env': ' from-storage ', 'hop.use.cloud': '1' }),
    );
    expect(settings).toMatchObject({
      env: 'from-storage',
      useCloud: true,
      envSource: 'storage',
      switchSource: 'storage',
    });
  });

  it("hop.use.cloud='0' 可强制关闭，即使配置打开", () => {
    const settings = resolveCloudSettings(
      { env: 'env-1', useCloud: true },
      reader({ 'hop.use.cloud': '0' }),
    );
    expect(settings.useCloud).toBe(false);
    expect(settings.env).toBe('env-1');
    expect(settings.switchSource).toBe('storage');
  });

  it('配置文件的 env / useCloud 作为兜底', () => {
    const settings = resolveCloudSettings({ env: ' env-file ', useCloud: true }, reader({}));
    expect(settings).toMatchObject({
      env: 'env-file',
      useCloud: true,
      envSource: 'config',
      switchSource: 'config',
    });
  });

  it('initMiniCloud：开关打开时用配置 env 调 wx.cloud.init', () => {
    const calls: unknown[] = [];
    const result = initMiniCloud({
      getStorageSync: reader({ 'hop.cloud.env': 'env-test', 'hop.use.cloud': '1' }),
      cloud: {
        init(opts) {
          calls.push(opts);
        },
      },
    });
    expect(result).toMatchObject({ enabled: true, env: 'env-test', reason: 'ok' });
    expect(calls).toEqual([{ env: 'env-test', traceUser: true }]);
  });

  it('initMiniCloud：开关关闭 / 没有 wx.cloud 时不初始化', () => {
    let called = false;
    const off = initMiniCloud({
      getStorageSync: () => null,
      cloud: {
        init() {
          called = true;
        },
      },
    });
    expect(off).toMatchObject({ enabled: false, reason: 'switch-off' });
    expect(called).toBe(false);

    const noCloud = initMiniCloud({ getStorageSync: () => null });
    expect(noCloud).toMatchObject({ enabled: false, reason: 'no-cloud' });
  });

  it('initMiniCloud：wx.cloud.init 抛错时回退（enabled=false）', () => {
    const result = initMiniCloud({
      getStorageSync: reader({ 'hop.cloud.env': 'bad-env', 'hop.use.cloud': '1' }),
      cloud: {
        init() {
          throw new Error('invalid env');
        },
      },
    });
    expect(result).toMatchObject({ enabled: false, env: 'bad-env', reason: 'init-error' });
  });
});
