/**
 * 包体门禁（技术方案 v2.5 §6.3）
 *
 * 统计 dist/ 总量，超过 3.2MB 直接失败，并打印各目录占比 TOP10。
 * 微信小游戏构建产物后续替换目录参数即可复用同一脚本。
 */

import { readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const LIMIT = 3.2 * 1024 * 1024; // 主包上限 3.2MB

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else out.push({ path: p, size: st.size });
  }
  return out;
}

const files = walk(DIST);
const total = files.reduce((s, f) => s + f.size, 0);

const byType = new Map();
for (const f of files) {
  const ext = f.path.slice(f.path.lastIndexOf('.')) || '(none)';
  byType.set(ext, (byType.get(ext) ?? 0) + f.size);
}

console.log(`[size] dist 共 ${(total / 1024).toFixed(1)}KB / 上限 ${(LIMIT / 1024).toFixed(0)}KB`);
for (const [ext, size] of [...byType.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${ext.padEnd(10)} ${(size / 1024).toFixed(1)}KB`);
}
for (const f of files.sort((a, b) => b.size - a.size).slice(0, 10)) {
  console.log(`  TOP ${relative(DIST, f.path).padEnd(40)} ${(f.size / 1024).toFixed(1)}KB`);
}

if (total > LIMIT) {
  console.error(`[size] 失败：超出主包上限 ${((total - LIMIT) / 1024).toFixed(1)}KB`);
  process.exit(1);
}
console.log('[size] 通过');
