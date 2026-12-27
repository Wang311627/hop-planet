/**
 * CI 门禁：shared 三端一致性
 *
 *  1) shared/*.js + tb_charge.json 的 sha256 必须与 shared/hashes.json 一致；
 *  2) 客户端 core 必须是 re-export，不允许出现第二份实现；
 *  3) 服务端必须从 shared 引入判定链；
 *  4) client 打包的 tb_charge 与 shared 真源逐字节一致。
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { SHARED_FILES, buildManifest, sha256 } from './hash-shared.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];

// 1) 哈希清单
const manifestPath = join(ROOT, 'shared/hashes.json');
const expected = JSON.parse(readFileSync(manifestPath, 'utf8'));
const actual = buildManifest();
for (const rel of SHARED_FILES) {
  if (expected.files?.[rel] !== actual.files[rel]) {
    errors.push(`hash drift: ${rel}`);
  }
}

// 2) 客户端只允许 re-export
const CLIENT_IMPORTS = {
  'client/src/core/rng.ts': '../../../shared/rng.js',
  'client/src/core/judge.ts': '../../../shared/judge.js',
  'client/src/core/score.ts': '../../../shared/score.js',
  'client/src/core/generator.ts': '../../../shared/generator.js',
  'client/src/core/charge.ts': '../../../shared/charge.js',
  'client/src/core/tables.ts': '../../../shared/tables.js',
};
for (const [rel, spec] of Object.entries(CLIENT_IMPORTS)) {
  const text = readFileSync(join(ROOT, rel), 'utf8');
  if (!text.includes(spec)) errors.push(`${rel} 未引用 ${spec}`);
}

// 3) 禁止在 client/src 或 server/src 重写核心函数
const FORBIDDEN = [
  /function\s+mulberry32\s*\(/,
  /function\s+judgeLanding\s*\(/,
  /class\s+ScoreSystem\s*\{/,
  /class\s+PlatformGenerator\s*\{/,
];
for (const dir of ['client/src', 'server/src']) {
  for (const file of walk(join(ROOT, dir))) {
    if (file.endsWith('shared/tables.js')) continue;
    const text = readFileSync(file, 'utf8');
    for (const re of FORBIDDEN) {
      if (re.test(text)) errors.push(`${relative(ROOT, file)} 出现重复实现 ${re}`);
    }
  }
}

// 4) 服务端必须从 shared 取表 / 回放
const serverChecks = [
  ['server/src/config.js', '../../shared/tables.js'],
  ['server/src/handlers/scoreSubmit.js', '../../../shared/replay.js'],
];
for (const [rel, spec] of serverChecks) {
  if (!readFileSync(join(ROOT, rel), 'utf8').includes(spec)) errors.push(`${rel} 未引用 ${spec}`);
}

// 5) tb_charge 真源 / 客户端打包 / 生成 JS 三处一致
const chargeRaw = JSON.parse(readFileSync(join(ROOT, 'shared/tb_charge.json'), 'utf8'));
const clientCharge = JSON.parse(
  readFileSync(join(ROOT, 'client/src/assets/configs/tb_charge.json'), 'utf8'),
);
const generated = readFileSync(join(ROOT, 'shared/config.generated.js'), 'utf8');
const match = generated.match(/export const CONFIG = (\{[\s\S]*\});\n$/);
if (!match) errors.push('shared/config.generated.js 格式异常');
else {
  const config = JSON.parse(match[1]);
  if (hashJson(chargeRaw) !== hashJson(clientCharge)) errors.push('client tb_charge 与 shared 不一致');
  if (hashJson(chargeRaw) !== hashJson(config.tb_charge)) errors.push('config.generated tb_charge 与 shared 不一致');
}

if (errors.length) {
  console.error('[verify-shared] 失败：');
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}
console.log('[verify-shared] 通过：shared 哈希一致，客户端/服务端均无重复实现');
console.log(`[verify-shared] rng=${sha256('shared/rng.js').slice(0, 12)} judge=${sha256('shared/judge.js').slice(0, 12)} score=${sha256('shared/score.js').slice(0, 12)} tb_charge=${sha256('shared/tb_charge.json').slice(0, 12)}`);

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p);
    else if (/\.(ts|js|mjs)$/.test(name)) yield p;
  }
}

function hashJson(v) {
  return createHash('sha256').update(JSON.stringify(v)).digest('hex');
}
