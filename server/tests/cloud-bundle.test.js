/**
 * W7e：云函数 bundle / 部署配置完整性
 *
 * 校验 minigame/cloudfunctions 里 5 个自包含函数、manifest 哈希、
 * 不引用仓库相对路径，以及 cloud-deploy 清单与 project.config 接线。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CLOUD = resolve(ROOT, 'minigame/cloudfunctions');
const ACTIONS = ['login', 'config', 'save', 'adVerify', 'scoreSubmit'];

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

test('5 个云函数齐全且与 manifest 哈希一致', () => {
  const manifest = readJson(resolve(CLOUD, 'manifest.json'));
  assert.deepEqual(manifest.actions.map((a) => a.name).sort(), ACTIONS.slice().sort());
  assert.equal(manifest.runtime, 'node18');

  for (const action of ACTIONS) {
    const dir = resolve(CLOUD, action);
    const indexFile = resolve(dir, 'index.js');
    const pkgFile = resolve(dir, 'package.json');
    assert.ok(existsSync(indexFile), `${action}/index.js 缺失`);
    assert.ok(existsSync(pkgFile), `${action}/package.json 缺失`);

    const code = readFileSync(indexFile, 'utf8');
    const entry = manifest.actions.find((a) => a.name === action);
    assert.equal(createHash('sha256').update(code).digest('hex'), entry.sha256, `${action} 哈希漂移`);
    assert.equal(Buffer.byteLength(code), entry.bytes, `${action} 大小漂移`);

    assert.match(code, /module\.exports/, `${action} 不是 CommonJS`);
    assert.match(code, /main/, `${action} 未导出 main`);
    assert.doesNotMatch(code, /require\(["']\.\.?\//, `${action} 仍引用相对路径（非自包含）`);
    assert.ok(entry.bytes < 1024 * 1024, `${action} 单函数超过 1MB`);

    // 只做语法解析，不执行（避免真的加载 node:https / 数据表）
    assert.doesNotThrow(
      () => new Function('exports', 'require', 'module', '__filename', '__dirname', code),
      `${action} 语法错误`,
    );

    const pkg = readJson(pkgFile);
    assert.equal(pkg.main, 'index.js');
    assert.equal(pkg.name, `hop-${action}`);
    assert.equal(pkg.dependencies['wx-server-sdk'], '~2.6.3', `${action} 缺少 wx-server-sdk 依赖`);
  }
});

test('login bundle 内含真实 code2Session 代码', () => {
  const code = readFileSync(resolve(CLOUD, 'login/index.js'), 'utf8');
  assert.match(code, /jscode2session/);
  assert.match(code, /WX_APPID/);
  assert.match(code, /WX_SECRET/);
  // 共享状态：所有函数都应内联 cloudState + wx-server-sdk 引用
  for (const action of ACTIONS) {
    const bundle = readFileSync(resolve(CLOUD, action, 'index.js'), 'utf8');
    assert.match(bundle, /wx-server-sdk/, `${action} 未接入云数据库 SDK`);
    assert.match(bundle, /state/, `${action} 未引用共享状态`);
  }
});

test('config 定时触发器与 cloud-deploy/timers.json 一致', () => {
  const fnConfig = readJson(resolve(CLOUD, 'config/config.json'));
  const timers = readJson(resolve(ROOT, 'cloud-deploy/timers.json'));
  const byName = new Map(fnConfig.triggers.map((t) => [t.name, t]));
  assert.equal(byName.size, 2);
  for (const item of timers.triggers) {
    const trigger = byName.get(item.name);
    assert.ok(trigger, `缺少触发器 ${item.name}`);
    assert.equal(trigger.config, item.cron);
    assert.equal(trigger.type, 'timer');
  }
  assert.equal(byName.get('dailySeed').config, '0 5 0 * * * *');
  assert.equal(byName.get('rankSnapshot').config, '0 5 * * * * *');
});

test('集合清单 / 环境变量模板 / project.config 接线完整', () => {
  const collections = readJson(resolve(ROOT, 'cloud-deploy/collections.json'));
  const names = collections.collections.map((c) => c.name);
  for (const required of [
    'state',
    'users',
    'saves',
    'devices',
    'daily',
    'runs',
    'ads',
    'nonces',
    'seeds',
    'configs',
  ]) {
    assert.ok(names.includes(required), `集合清单缺少 ${required}`);
  }
  const runs = collections.collections.find((c) => c.name === 'runs');
  const dailyBoard = runs.indexes.find((i) => i.name === 'daily_board');
  assert.ok(dailyBoard, 'runs 缺少 daily_board 索引');
  assert.deepEqual(
    dailyBoard.keys.map((k) => `${k.field}:${k.direction}`),
    ['dateKey:asc', 'mode:asc', 'score:desc'],
  );

  const envFile = readFileSync(resolve(ROOT, 'cloud-deploy/env.example'), 'utf8');
  for (const key of ['WX_APPID', 'WX_SECRET', 'HOP_DAILY_SALT', 'HOP_AUTH_SECRET', 'HOP_SIGN_SECRET']) {
    assert.match(envFile, new RegExp(`^${key}=$`, 'm'), `${key} 必须是空占位`);
  }

  const project = readJson(resolve(ROOT, 'minigame/project.config.json'));
  assert.equal(project.cloudfunctionRoot, 'cloudfunctions/');

  const cloudConfig = readJson(resolve(ROOT, 'minigame/cloud.config.json'));
  assert.equal(cloudConfig.env, '', '不能把云环境 ID 写死在仓库里');
  assert.equal(typeof cloudConfig.useCloud, 'boolean');

  const deployConfig = readJson(resolve(ROOT, 'cloud-deploy/cloud-config.json'));
  assert.deepEqual(deployConfig.functions.map((f) => f.name).sort(), ACTIONS.slice().sort());
});
