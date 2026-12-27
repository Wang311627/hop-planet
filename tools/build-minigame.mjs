/**
 * 微信小游戏构建 / 包体门禁（W6，技术方案 §6.1–§6.3）
 *
 * 流程：
 *   1) 调 client 的 minigame:build，把逻辑+渲染打成 IIFE 单包；
 *   2) 复制到 minigame/js（主包）与 minigame/css；
 *   3) 统计主包（排除 sub_theme / open-data-domain）与 sub_theme 体积；
 *   4) 按 shared/budget.js 的门禁判定，写 minigame/build-report.json。
 *
 * 边界：本脚本不用（也没有）微信开发者工具，不生成 .wxapkg，不做真机包；
 * 仅保证工程结构、构建链路与预算门禁可复现。真机打包见 docs/wechat-launch-todo.md。
 */

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateBudget, formatMb } from '../shared/budget.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT = join(ROOT, 'client');
const OUT = join(CLIENT, 'dist-minigame');
const MINIGAME = join(ROOT, 'minigame');

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else out.push({ path: p, size: st.size });
  }
  return out;
}

console.log('[minigame] 构建客户端 IIFE 包…');
execFileSync('npm', ['run', 'minigame:build'], { cwd: CLIENT, stdio: 'inherit' });

if (!existsSync(join(OUT, 'main.js'))) {
  console.error('[minigame] 失败：未产出 dist-minigame/main.js');
  process.exit(1);
}

rmSync(join(MINIGAME, 'js'), { recursive: true, force: true });
rmSync(join(MINIGAME, 'css'), { recursive: true, force: true });
mkdirSync(join(MINIGAME, 'js'), { recursive: true });
mkdirSync(join(MINIGAME, 'css'), { recursive: true });
cpSync(join(OUT, 'main.js'), join(MINIGAME, 'js', 'main.js'));
const cssFile = readdirSync(OUT).find((n) => n.endsWith('.css'));
if (cssFile) {
  cpSync(join(OUT, cssFile), join(MINIGAME, 'css', 'main.css'));
}

const files = walk(MINIGAME).map((f) => ({ ...f, rel: relative(MINIGAME, f.path) }));
const SUB_PREFIX = `sub_theme${'/'}`;
const ODC_PREFIX = `open-data-domain${'/'}`;
const isSubTheme = (rel) => rel.startsWith(SUB_PREFIX);
const isOpenData = (rel) => rel.startsWith(ODC_PREFIX);

const mainFiles = files.filter((f) => !isSubTheme(f.rel) && !isOpenData(f.rel));
const mainBytes = mainFiles.reduce((s, f) => s + f.size, 0);
const subThemeBytes = files.filter((f) => isSubTheme(f.rel)).reduce((s, f) => s + f.size, 0);
const openDataBytes = files.filter((f) => isOpenData(f.rel)).reduce((s, f) => s + f.size, 0);

const budget = evaluateBudget({ mainBytes, subThemeBytes });
console.log(`[minigame] 主包 ${formatMb(mainBytes)}（不含分包/开放数据域）`);
console.log(`[minigame] sub_theme ${formatMb(subThemeBytes)} · open-data-domain ${(openDataBytes / 1024).toFixed(1)}KB`);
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
  files: files.map((f) => ({ path: f.rel, bytes: f.size })),
  budget,
  notes: [
    '测量的产物 = client/src 的 IIFE 单包 + 小游戏壳工程（无引擎运行时、无图集）',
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
