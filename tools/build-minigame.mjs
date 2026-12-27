/**
 * 微信小游戏构建 / 包体门禁（W7：Canvas UI 版）
 *
 * 流程：
 *   1) 用 minigame/vite.config.mjs 把 minigame/src 打成 CommonJS 单包 → minigame/js/main.js；
 *   2) 统计主包（排除 sub_theme / open-data-domain）与 sub_theme 体积；
 *   3) 按 shared/budget.js 的门禁判定，写 minigame/build-report.json。
 *
 * 边界：本脚本不用（也没有）微信开发者工具，不生成 .wxapkg，不做真机包；
 * 仅保证工程结构、构建链路与预算门禁可复现。真机打包见 docs/wechat-launch-todo.md。
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateBudget, formatMb } from '../shared/budget.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT = join(ROOT, 'client');
const MINIGAME = join(ROOT, 'minigame');
const VITE = join(CLIENT, 'node_modules', '.bin', 'vite');

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else out.push({ path: p, size: st.size });
  }
  return out;
}

console.log('[minigame] 构建 Canvas UI 单包（minigame/src → minigame/js）…');
execFileSync(VITE, ['build', '--config', 'vite.minigame.config.mjs'], { cwd: CLIENT, stdio: 'inherit' });

if (!existsSync(join(MINIGAME, 'js', 'main.js'))) {
  console.error('[minigame] 失败：未产出 minigame/js/main.js');
  process.exit(1);
}

// 微信开发者工具的结构要求（不满足会直接编译报错）：
//   1) 每个分包根目录必须有 game.js 入口；
//   2) 开放数据域目录必须有 index.js 入口。
const gameJson = JSON.parse(readFileSync(join(MINIGAME, 'game.json'), 'utf8'));
const missing = [];
for (const pkg of gameJson.subpackages ?? []) {
  const root = String(pkg.root ?? '').replace(/\/+$/, '');
  if (!existsSync(join(MINIGAME, root, 'game.js'))) missing.push(`分包 ${pkg.name} 缺少 ${root}/game.js`);
}
if (gameJson.openDataContext && !existsSync(join(MINIGAME, gameJson.openDataContext, 'index.js'))) {
  missing.push(`开放数据域 ${gameJson.openDataContext} 缺少 index.js`);
}
const CLOUD_ACTIONS = ['login', 'config', 'save', 'adVerify', 'scoreSubmit'];
for (const action of CLOUD_ACTIONS) {
  if (!existsSync(join(MINIGAME, 'cloudfunctions', action, 'index.js'))) {
    missing.push(`云函数 cloudfunctions/${action}/index.js 缺失（先 npm --prefix server run build:cloud）`);
  }
}
if (missing.length > 0) {
  for (const m of missing) console.error(`[minigame] 结构错误：${m}`);
  process.exit(1);
}
console.log('[minigame] 结构检查通过：分包入口 / 开放数据域入口 / 5 个云函数齐全');

// 音效包体门禁（W7f）：先校验资源与合成参数一致，再按 10KB/100KB 限额检查
execFileSync(process.execPath, ['tools/gen-sfx.mjs', '--check'], { cwd: ROOT, stdio: 'inherit' });
const AUDIO_DIR = join(MINIGAME, 'assets', 'audio');
const AUDIO_FILE_LIMIT = 10 * 1024;
const AUDIO_TOTAL_LIMIT = 100 * 1024;
if (!existsSync(AUDIO_DIR)) {
  console.error('[minigame] 结构错误：缺少 minigame/assets/audio（先 node tools/gen-sfx.mjs）');
  process.exit(1);
}
const audioFiles = walk(AUDIO_DIR);
const wavFiles = audioFiles.filter((f) => f.path.endsWith('.wav'));
const audioBytes = audioFiles.reduce((s, f) => s + f.size, 0);
if (wavFiles.length === 0) {
  console.error('[minigame] 结构错误：minigame/assets/audio 下没有 WAV');
  process.exit(1);
}
const oversized = wavFiles.filter((f) => f.size > AUDIO_FILE_LIMIT);
if (oversized.length > 0) {
  for (const f of oversized) {
    console.error(`[minigame] 音频超限：${f.path} ${(f.size / 1024).toFixed(1)}KB > 10KB`);
  }
  process.exit(1);
}
if (audioBytes > AUDIO_TOTAL_LIMIT) {
  console.error(`[minigame] 音频总量 ${(audioBytes / 1024).toFixed(1)}KB > 100KB`);
  process.exit(1);
}
console.log(
  `[minigame] 音频检查通过：${wavFiles.length} 个 WAV，共 ${(audioBytes / 1024).toFixed(1)}KB` +
    `（单文件上限 10KB / 总量上限 100KB）`,
);

const files = walk(MINIGAME).map((f) => ({ ...f, rel: relative(MINIGAME, f.path) }));
const SUB_PREFIX = 'sub_theme/';
const ODC_PREFIX = 'open-data-domain/';
const CLOUD_PREFIX = 'cloudfunctions/';
const isSubTheme = (rel) => rel.startsWith(SUB_PREFIX);
const isOpenData = (rel) => rel.startsWith(ODC_PREFIX);
const isCloud = (rel) => rel.startsWith(CLOUD_PREFIX);
/** 开发期源码与报告不进小游戏包（与 project.config.json 的 packOptions.ignore 一致） */
const isDevOnly = (rel) => rel.startsWith('src/') || rel === 'build-report.json';

const mainFiles = files.filter(
  (f) => !isSubTheme(f.rel) && !isOpenData(f.rel) && !isCloud(f.rel) && !isDevOnly(f.rel),
);
const mainBytes = mainFiles.reduce((s, f) => s + f.size, 0);
const subThemeBytes = files.filter((f) => isSubTheme(f.rel)).reduce((s, f) => s + f.size, 0);
const openDataBytes = files.filter((f) => isOpenData(f.rel)).reduce((s, f) => s + f.size, 0);
const cloudBytes = files.filter((f) => isCloud(f.rel)).reduce((s, f) => s + f.size, 0);

const budget = evaluateBudget({ mainBytes, subThemeBytes });
console.log(`[minigame] 主包 ${formatMb(mainBytes)}（不含分包/开放数据域/云函数）`);
console.log(
  `[minigame] sub_theme ${formatMb(subThemeBytes)} · open-data-domain ${(openDataBytes / 1024).toFixed(1)}KB · cloudfunctions ${(cloudBytes / 1024).toFixed(1)}KB`,
);
for (const f of mainFiles.sort((a, b) => b.size - a.size).slice(0, 8)) {
  console.log(`  TOP ${f.rel.padEnd(28)} ${(f.size / 1024).toFixed(1)}KB`);
}
console.log(`[minigame] ${budget.message}`);

const report = {
  generatedAt: new Date().toISOString(),
  gateway: budget.ok ? 'pass' : 'fail',
  mainBytes,
  subThemeBytes,
  openDataBytes,
  cloudBytes,
  audioBytes,
  audioFiles: wavFiles.length,
  ui: 'canvas',
  files: files.map((f) => ({ path: f.rel, bytes: f.size })),
  budget,
  notes: [
    '产物 = minigame/src（Canvas UI）+ client/src 的 core/app/game + shared（无引擎运行时、无图集、无 DOM）',
    '音效 = tools/gen-sfx.mjs 按 client/src/assets/configs/sfx.json 离线生成（8000Hz/16bit 单声道 WAV）',
    '目标 2.57MB 的主包预算按 Cocos 引擎 1.28MB + 图集 0.62MB + 音效等计算，当前仓库未包含这些资源',
    '未使用微信开发者工具，未生成 .wxapkg；真机包体积需在开发者工具中复测',
  ],
};
writeFileSync(join(MINIGAME, 'build-report.json'), JSON.stringify(report, null, 2) + '\n');
console.log('[minigame] 报告已写入 minigame/build-report.json');

if (!budget.ok) {
  console.error('[minigame] 包体门禁失败');
  process.exit(1);
}
