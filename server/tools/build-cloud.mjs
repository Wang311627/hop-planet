/**
 * 云函数打包：server/cloudfunctions/<name>/index.js → dist/cloudfunctions/<name>/index.js
 *
 * 打包后每个函数自包含（含 shared 判定链与 14 张表），可直接在微信云开发上传。
 * 构建前会自动校验 shared 哈希，防止客户端/服务端判定链漂移。
 */

import { build } from 'esbuild';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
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
    JSON.stringify({ name: `hop-${action}`, version: '0.4.0', main: 'index.js' }, null, 2) + '\n',
  );
  console.log(`[cloud] ${action} → dist/cloudfunctions/${action}/index.js`);
}
console.log('[cloud] 完成：5 个函数可直接上传微信云开发');
