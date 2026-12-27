/**
 * 同步法务文案（W7c）
 *
 * launch-package 是文案真源；客户端把两份 md 打进包里（Vite ?raw），
 * 不在运行时请求外链。改了文案后执行：
 *   node tools/sync-legal.mjs           # 覆盖 client/src/legal/{privacy,terms}.md
 *   node tools/sync-legal.mjs --check   # 只校验是否一致（源不存在时跳过）
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = process.env.LEGAL_SRC || '/home/trae/hop-planet/launch-package';
const DST = join(ROOT, 'client/src/legal');
const PAIRS = [
  ['隐私政策.md', 'privacy.md'],
  ['用户协议.md', 'terms.md'],
];

const checkOnly = process.argv.includes('--check');
let mismatch = 0;

for (const [srcName, dstName] of PAIRS) {
  const src = join(SRC, srcName);
  const target = join(DST, dstName);
  if (!existsSync(src)) {
    console.warn(`[legal] 跳过（源文件不存在）：${src}`);
    continue;
  }
  const next = readFileSync(src, 'utf8');
  const current = existsSync(target) ? readFileSync(target, 'utf8') : '';
  if (checkOnly) {
    if (next !== current) {
      console.error(`[legal] 不一致：${dstName}，请执行 node tools/sync-legal.mjs`);
      mismatch += 1;
    } else {
      console.log(`[legal] 一致：${dstName}`);
    }
    continue;
  }
  writeFileSync(target, next);
  console.log(`[legal] 已同步：${srcName} → client/src/legal/${dstName}`);
}

if (checkOnly && mismatch > 0) process.exit(1);
