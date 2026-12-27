/**
 * shared 哈希清单（三端一致性门禁）
 *
 *   node tools/hash-shared.mjs           # 校验
 *   node tools/hash-shared.mjs --write   # 更新清单（共享逻辑改动后必须显式更新）
 *
 * 三端定义：
 *   1) 真源 shared/
 *   2) 客户端（client/src/core 只是 re-export，构建时打包同一份 shared）
 *   3) 云函数（server/cloudfunctions → esbuild bundle，内联同一份 shared）
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = join(ROOT, 'shared/hashes.json');

/** 回放校验强相关的 4 份 + 配套实现 */
export const SHARED_FILES = [
  'shared/rng.js',
  'shared/judge.js',
  'shared/score.js',
  'shared/tb_charge.json',
  'shared/tables.js',
  'shared/generator.js',
  'shared/charge.js',
  'shared/trace.js',
  'shared/replay.js',
];

export function sha256(rel) {
  const buf = readFileSync(join(ROOT, rel));
  return createHash('sha256').update(buf).digest('hex');
}

export function buildManifest() {
  const files = {};
  for (const rel of SHARED_FILES) files[rel] = sha256(rel);
  return { algorithm: 'sha256', files };
}

function main() {
  const write = process.argv.includes('--write');
  const manifest = buildManifest();

  if (write) {
    writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
    console.log(`[shared] 已更新 ${SHARED_FILES.length} 个文件的 sha256 → shared/hashes.json`);
    return;
  }

  if (!existsSync(MANIFEST)) {
    console.error('[shared] 缺少 shared/hashes.json，请先运行 node tools/hash-shared.mjs --write');
    process.exit(1);
  }

  const expected = JSON.parse(readFileSync(MANIFEST, 'utf8'));
  const drift = [];
  for (const rel of SHARED_FILES) {
    const want = expected.files?.[rel];
    const got = manifest.files[rel];
    if (want !== got) drift.push({ file: rel, want: want ?? '(missing)', got });
    else console.log(`[shared] OK ${rel} ${got.slice(0, 16)}…`);
  }
  if (drift.length) {
    console.error('[shared] 哈希漂移：');
    for (const d of drift) console.error(`  ${d.file}\n    expected ${d.want}\n    actual   ${d.got}`);
    console.error('[shared] 若确认是预期修改，请运行 node tools/hash-shared.mjs --write 并一起提交');
    process.exit(1);
  }
  console.log('[shared] 三端哈希一致：真源 / 客户端打包 / 云函数 bundle 均引用上述文件');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
