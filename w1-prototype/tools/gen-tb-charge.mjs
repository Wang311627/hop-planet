/**
 * tb_charge 生成脚本（技术方案 W1 交付物）
 *
 *   p    = (t/1000)^1.2
 *   D    = (140 + 840p)  … 基准滞空 700ms
 *   D_q  = round(D * 1000)  … 单位 1/1000 px 的整数表
 *
 * 产物：data/tb_charge.json（1001 项，构建期一次性生成，供客户端 / 服务端共用）
 * 校验：D_q[0] = 140000、D_q[1000] = 980000、严格单调递增；并与策划 01_jump_curve.csv 抽样对齐。
 *
 * 运行：node tools/gen-tb-charge.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULTS } from '../src/config.js';
import { makeChargeTable, distanceAt } from '../src/charge.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cfg = { ...DEFAULTS };
const table = makeChargeTable(cfg, 1);

let failed = 0;
function check(cond, msg) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!cond) failed += 1;
}

check(table.length === 1001, `表长度 = ${table.length}（期望 1001）`);
check(table[0] === 140000, `D_q[0] = ${table[0]}（期望 140000）`);
check(table[1000] === 980000, `D_q[1000] = ${table[1000]}（期望 980000）`);

let monotonic = true;
for (let t = 1; t < table.length; t++) {
  if (table[t] < table[t - 1]) { monotonic = false; break; }
}
check(monotonic, 'D_q 单调不减');

// 与策划 01_jump_curve.csv 的 jump_distance_px 列抽样对比（0..1000 每 50ms）
const expectedCsv = [
  140.0, 163.1, 193.0, 226.2, 261.8, 299.2, 338.1, 378.3, 419.7, 462.2,
  505.6, 549.9, 595.1, 640.9, 687.5, 734.8, 782.7, 831.2, 880.2, 929.9, 980.0,
];
let maxDiff = 0;
for (let i = 0; i < expectedCsv.length; i++) {
  const t = i * 50;
  maxDiff = Math.max(maxDiff, Math.abs(table[t] / 1000 - expectedCsv[i]));
}
check(maxDiff <= 0.11, `与 01_jump_curve.csv 最大偏差 ${maxDiff.toFixed(3)}px（阈值 0.11px）`);

// 输出
const outDir = path.join(__dirname, '..', 'data');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'tb_charge.json');
const payload = {
  version: 1,
  algo: 'p=(t/T_MAX)^exp; D=(VX_MIN+(VX_MAX-VX_MIN)*p)*T_air',
  exp: cfg.CHARGE_CURVE_EXP,
  tMaxMs: cfg.T_MAX_CHARGE_MS,
  tAirMs: cfg.T_AIR_MS,
  vxMin: cfg.VX_MIN,
  vxMax: cfg.VX_MAX,
  unit: '1/1000 px',
  key: 'D_q',
  d_q: Array.from(table),
};
fs.writeFileSync(outFile, JSON.stringify(payload));
console.log(`\n已生成 ${path.relative(path.join(__dirname, '..'), outFile)}（${table.length} 项）`);

// 打印关键标定点（便于写报告）
console.log('\n蓄力标定（每 100ms）：');
console.log('t(ms)\tp\tD(px)\tvx(px/s)');
for (let t = 0; t <= 1000; t += 100) {
  const p = Math.pow(t / 1000, cfg.CHARGE_CURVE_EXP);
  const d = distanceAt(t, cfg);
  const vx = cfg.VX_MIN + (cfg.VX_MAX - cfg.VX_MIN) * p;
  console.log(`${t}\t${p.toFixed(4)}\t${d.toFixed(1)}\t${vx.toFixed(1)}`);
}

if (failed) {
  console.error(`\n${failed} 项校验失败`);
  process.exitCode = 1;
} else {
  console.log('\n全部校验通过 ✅');
}
