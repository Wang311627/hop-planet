/**
 * 配置表构建脚本（技术方案 v2.5 §5.2）
 *
 *   config/csv/*.csv  →  src/assets/configs/*.json
 *   tb_global 的 T_MAX/CHARGE_CURVE_EXP/VX/T_AIR →  tb_charge.json（整数毫寸查表）
 *
 * 纪律：
 *  1) tb_charge 只能由本脚本生成，禁止手改；构建期才允许出现 Math.pow。
 *  2) 生成后立即断言 D_q[0] / D_q[1000] 与单调性（§5.2 一致性断言）。
 *  3) 同一份产物后续要同步给云函数（shared/），所以输出必须逐字节稳定
 *     （固定字段顺序、无时间戳、无随机）。
 */

import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CSV_DIR = join(ROOT, 'config/csv');
const OUT_DIR = join(ROOT, 'src/assets/configs');
/** 三端共享目录：客户端、本地 Node 服务、云函数都从这里读，构建脚本负责写入 */
const SHARED_DIR = resolve(ROOT, '..', 'shared');
const SHARED_CONFIG_DIR = join(SHARED_DIR, 'config');

/** 与客户端表名一致的映射（§5.1） */
const TABLES = [
  ['00_global_params.csv', 'tb_global', 'key'],
  ['02_planet_config.csv', 'tb_planet', 'array'],
  ['03_platform_type.csv', 'tb_platform', 'array'],
  ['04_difficulty_curve.csv', 'tb_difficulty', 'array'],
  ['05_combo_table.csv', 'tb_combo', 'array'],
  ['06_score_rule.csv', 'tb_score', 'key'],
  ['07_session_rhythm.csv', 'tb_rhythm', 'array'],
  ['08_ad_placement.csv', 'tb_ad', 'array'],
  ['09_quest_config.csv', 'tb_quest', 'array'],
  ['10_signin_config.csv', 'tb_signin', 'array'],
  ['11_shop_config.csv', 'tb_shop', 'array'],
  ['12_analytics_events.csv', 'tb_analytics', 'array'],
  ['13_achievement_config.csv', 'tb_achievement', 'array'],
];

/** RFC4180 简版解析（支持引号内逗号 / 转义引号 / CRLF） */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/** 数字串转 number，其余保持字符串（0/1 布尔按数字保留，调用方按需比较） */
function coerce(value) {
  const v = value.trim();
  if (v === '') return '';
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v;
}

function loadTable(file) {
  const rows = parseCsv(readFileSync(join(CSV_DIR, file), 'utf8'));
  const [header, ...body] = rows;
  const keys = header.map((h) => h.trim());
  return body.map((cells) => {
    const obj = {};
    keys.forEach((k, i) => {
      obj[k] = coerce(cells[i] ?? '');
    });
    return obj;
  });
}

function toKeyed(rows) {
  const out = {};
  for (const r of rows) {
    const keys = Object.keys(r);
    out[String(r[keys[0]])] = r;
  }
  return out;
}

/**
 * tb_charge：t(0..1000ms) → D_q（毫寸，1/1000 px）
 *   D = (VX_MIN + (VX_MAX - VX_MIN) * p) * T_AIR / 1000，p = (t/T_MAX)^exp
 * 契约：D_q[0] = 140000、D_q[1000] = 980000、严格单调递增。
 */
function buildChargeTable(global) {
  const T_MAX = global.T_MAX_CHARGE_MS.value;
  const EXP = global.CHARGE_CURVE_EXP.value;
  const VX_MIN = global.VX_MIN.value;
  const VX_MAX = global.VX_MAX.value;
  const T_AIR = global.T_AIR_MS.value;

  if (T_MAX !== 1000) throw new Error(`T_MAX_CHARGE_MS 必须为 1000，实际 ${T_MAX}`);
  const table = new Array(T_MAX + 1);
  for (let t = 0; t <= T_MAX; t++) {
    const p = Math.pow(t / T_MAX, EXP);
    const vx = VX_MIN + (VX_MAX - VX_MIN) * p;
    table[t] = Math.round((vx * T_AIR) / 1000 * 1000); // px → 毫寸
  }
  return table;
}

function assertChargeTable(table) {
  if (table[0] !== 140_000) throw new Error(`D_q[0] 应为 140000，实际 ${table[0]}`);
  if (table[1000] !== 980_000) throw new Error(`D_q[1000] 应为 980000，实际 ${table[1000]}`);
  for (let i = 1; i < table.length; i++) {
    if (!(table[i] > table[i - 1])) throw new Error(`D_q 非单调递增，位置 ${i}`);
  }
}

function writeJson(name, data) {
  const text = JSON.stringify(data) + '\n';
  mkdirSync(OUT_DIR, { recursive: true });
  mkdirSync(SHARED_CONFIG_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, `${name}.json`), text);
  writeFileSync(join(SHARED_CONFIG_DIR, `${name}.json`), text);
}

/** tb_charge 单独放 shared 根目录（技术方案 §7.4：云函数顶层 require 常驻） */
function writeCharge(data) {
  const text = JSON.stringify(data) + '\n';
  writeFileSync(join(SHARED_DIR, 'tb_charge.json'), text);
}

function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  mkdirSync(SHARED_CONFIG_DIR, { recursive: true });
  mkdirSync(SHARED_DIR, { recursive: true });
  const available = new Set(readdirSync(CSV_DIR));
  const built = [];
  const bundle = {};
  for (const [file, tableName, shape] of TABLES) {
    if (!available.has(file)) {
      console.warn(`[config] 跳过缺失文件 ${file}`);
      continue;
    }
    const rows = loadTable(file);
    const data = shape === 'key' ? toKeyed(rows) : rows;
    bundle[tableName] = data;
    writeJson(tableName, data);
    built.push(`${tableName}(${rows.length})`);
  }

  const global = toKeyed(loadTable('00_global_params.csv'));
  const charge = buildChargeTable(global);
  assertChargeTable(charge);
  writeJson('tb_charge', charge);
  writeCharge(charge);
  built.push(`tb_charge(${charge.length})`);

  // 云函数 / Node 服务直接 import 这份 JS，部署时无需带 JSON 文件
  bundle.tb_charge = charge;
  const generated =
    '/**\n' +
    ' * 自动生成，请勿手改（client/tools/build-configs.mjs）。\n' +
    ' * 来源：client/config/csv/*.csv；客户端打包 JSON、服务端 import 本文件，三端同源。\n' +
    ' */\n' +
    `export const CONFIG = ${JSON.stringify(bundle)};\n`;
  writeFileSync(join(SHARED_DIR, 'config.generated.js'), generated);

  console.log(`[config] 已生成 ${built.length} 张表 → src/assets/configs + shared/config`);
  console.log(`[config] ${built.join(', ')}`);
}

main();
