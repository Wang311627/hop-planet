/**
 * 云函数打包：server/cloudfunctions/<name>/index.js → dist/cloudfunctions/<name>/index.js
 *
 * 打包后每个函数自包含（含 shared 判定链与 14 张表），可直接在微信云开发上传。
 * 构建前会自动校验 shared 哈希，防止客户端/服务端判定链漂移。
 * 产物同时同步到 minigame/cloudfunctions/，供开发者工具按 cloudfunctionRoot 上传。
 */

import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'dist/cloudfunctions');
const ACTIONS = ['login', 'config', 'save', 'adVerify', 'scoreSubmit'];

// 1) 哈希门禁（shared 改动后必须更新 shared/hashes.json）
execFileSync(process.execPath, [resolve(ROOT, '../tools/verify-shared.mjs')], { stdio: 'inherit' });

// 2) 逐函数打包
rmSync(resolve(ROOT, 'dist'), { recursive: true, force: true });
for (const action of ACTIONS) {
  mkdirSync(resolve(OUT, action), { recursive: true });
  await build({
    entryPoints: [resolve(ROOT, `cloudfunctions/${action}/index.js`)],
    outfile: resolve(OUT, action, 'index.js'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    legalComments: 'none',
    logLevel: 'warning',
  });
  writeFileSync(
    resolve(OUT, action, 'package.json'),
    JSON.stringify(
      {
        name: `hop-${action}`,
        version: '0.4.0',
        main: 'index.js',
        // 云函数运行时依赖（云数据库共享状态）；上传时选「云端安装依赖」
        dependencies: { 'wx-server-sdk': '~2.6.3' },
      },
      null,
      2,
    ) + '\n',
  );
  // 云函数触发器 / 权限配置随函数目录一起上传（目前只有 config 配了定时器）
  const triggerConfig = resolve(ROOT, `cloudfunctions/${action}/config.json`);
  if (existsSync(triggerConfig)) copyFileSync(triggerConfig, resolve(OUT, action, 'config.json'));
  console.log(`[cloud] ${action} → dist/cloudfunctions/${action}/index.js`);
}

// 3) 同步到小游戏工程：微信开发者工具按 cloudfunctionRoot 直接上传
const MINIGAME_OUT = resolve(ROOT, '../minigame/cloudfunctions');
rmSync(MINIGAME_OUT, { recursive: true, force: true });
cpSync(OUT, MINIGAME_OUT, { recursive: true });
const manifest = {
  generatedAt: new Date().toISOString(),
  runtime: 'node18',
  actions: ACTIONS.map((action) => {
    const file = resolve(OUT, action, 'index.js');
    const buf = readFileSync(file);
    return {
      name: action,
      bytes: buf.length,
      sha256: createHash('sha256').update(buf).digest('hex'),
    };
  }),
};
writeFileSync(resolve(MINIGAME_OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('[cloud] 已同步 minigame/cloudfunctions + manifest.json');
console.log('[cloud] 完成：5 个函数可直接上传微信云开发');
