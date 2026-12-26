/**
 * W1 自测脚本：公式校验 + 连续 10 跳数据 + 平台可完成性 + 生成规则校验
 *
 * 直接复用浏览器端的同一份 shared 模块（config / charge / judge / generator / rng），
 * 因此这里跑出的判定与页面里完全一致。
 *
 * 运行：node tools/selftest.mjs
 */

import { DEFAULTS, PLATFORM_TYPES, COMBO_TABLE, fragileGapMaxFor } from '../src/config.js';
import { Generator } from '../src/generator.js';
import {
  chargeForDistance, distanceAt, makeChargeTable, powerAt, clamp, vxAt,
} from '../src/charge.js';
import { judgeTier, TIER_LABEL } from '../src/judge.js';
import { deriveSeed, mulberry32, seedHex } from '../src/rng.js';
import { Game } from '../src/game.js';

const cfg = { ...DEFAULTS };
const DATE_KEY = '20261226';
const seed = deriveSeed(DATE_KEY, cfg.ALGO_VER, cfg.DAILY_SALT);

let failed = 0;
function check(cond, msg) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!cond) failed += 1;
}
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const s1 = (v) => `${v >= 0 ? '+' : ''}${f1(v)}`;

console.log('==============================================');
console.log(' 跳跳星球 W1 自测报告数据');
console.log(` 日期种子 ${DATE_KEY} · ALGO v${cfg.ALGO_VER} · seed ${seedHex(seed)}`);
console.log('==============================================\n');

/* ---------------- 1. 公式与查表 ---------------- */

console.log('【1】蓄力公式与 tb_charge');
const table = makeChargeTable(cfg, 1);
check(table[0] === 140000, `D_q[0] = ${table[0]}（期望 140000）`);
check(table[1000] === 980000, `D_q[1000] = ${table[1000]}（期望 980000）`);
let mono = true;
for (let t = 1; t <= 1000; t++) if (table[t] < table[t - 1]) { mono = false; break; }
check(mono, 'D_q 单调不减');

let vxConsistent = true;
for (let t = 0; t <= 1000; t += 50) {
  const d = distanceAt(t, cfg, 1);
  const byVx = vxAt(t, cfg) * (cfg.T_AIR_MS / 1000);
  if (Math.abs(d - byVx) > 1e-9) vxConsistent = false;
}
check(vxConsistent, 'D = vx × T_air 恒等（t=0..1000 每 50ms）');

const csv = [140.0, 163.1, 193.0, 226.2, 261.8, 299.2, 338.1, 378.3, 419.7, 462.2, 505.6, 549.9, 595.1, 640.9, 687.5, 734.8, 782.7, 831.2, 880.2, 929.9, 980.0];
let maxDiff = 0;
for (let i = 0; i < csv.length; i++) maxDiff = Math.max(maxDiff, Math.abs(table[i * 50] / 1000 - csv[i]));
check(maxDiff <= 0.11, `与 01_jump_curve.csv 抽样最大偏差 ${maxDiff.toFixed(3)}px`);

/* ---------------- 2. 生成器 ---------------- */

const gen = new Generator(seed, cfg);
gen.ensure(400);

console.log('\n【2】连续 10 次跳跃（完美蓄力 + 人类计时噪声 ±45ms）');

const noiseRng = mulberry32((seed ^ 0x9E3779B9) >>> 0);
let combo = 0;
let maxCombo = 0;
let perfects = 0;
let score = 0;
let coin = 0;
const rows = [];

for (let i = 2; i <= 11; i++) {
  const tgt = gen.layers[i - 1];
  const mul = cfg.PLANET_RULES ? tgt.planet.airtimeMul : 1;
  const tNeed = chargeForDistance(tgt.gap, cfg, mul);
  const noise = (noiseRng() * 2 - 1) * 45;
  const used = clamp(Math.round(tNeed + noise), 0, cfg.T_MAX_CHARGE_MS);
  const D = distanceAt(used, cfg, mul);
  const err = D - tgt.gap;
  const hw = tgt.width / 2;
  const pb = cfg.PERFECT_BAND_PX * tgt.perfectMul;
  const tier = judgeTier(err, hw, pb, cfg.SNAP_TOL_PX);

  score += cfg.SCORE_PER_LAYER + PLATFORM_TYPES[tgt.type].score;
  coin += cfg.COIN_PER_LAYER + PLATFORM_TYPES[tgt.type].coin;

  let mult = 1;
  if (tier === 'PERFECT') {
    combo += 1;
    perfects += 1;
    maxCombo = Math.max(maxCombo, combo);
    const idx = Math.min(combo, COMBO_TABLE.length);
    mult = COMBO_TABLE[idx - 1].mult;
    score += Math.round(cfg.PERFECT_SCORE_R * mult);
    coin += cfg.COIN_PER_PERFECT;
  }

  rows.push({
    i, planet: tgt.planet.name, type: tgt.type, gap: tgt.gap, hw, pb, mul,
    tNeed, used, p: powerAt(used, cfg), vx: vxAt(used, cfg), D, err, tier, mult,
    score, tLo: chargeForDistance(tgt.gap - hw - cfg.SNAP_TOL_PX, cfg, mul),
    tHi: chargeForDistance(tgt.gap + hw + cfg.SNAP_TOL_PX, cfg, mul),
    dMax: distanceAt(cfg.T_MAX_CHARGE_MS, cfg, mul),
  });

  if (tier === 'MISS') {
    console.log(`第 ${i} 层落空，模拟终止`);
    break;
  }
}

console.log('\n| 跳 | 层 | 星球 | 类型 | gap(px) | 理论 t* | 实际 t | p | vx | D(px) | err(px) | 判定 | 倍率 | 累计分 |');
console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const r of rows) {
  console.log(`| ${r.i - 1} | ${r.i} | ${r.planet} | ${PLATFORM_TYPES[r.type].name} | ${f1(r.gap)} | ${r.tNeed.toFixed(0)} | ${r.used} | ${r.p.toFixed(3)} | ${f1(r.vx)} | ${f1(r.D)} | ${s1(r.err)} | ${TIER_LABEL[r.tier]} | ×${r.mult.toFixed(1)} | ${r.score} |`);
}

const missCount = rows.filter((r) => r.tier === 'MISS').length;
check(rows.length === 10, `连续完成 10 跳（实际 ${rows.length} 跳，落空 ${missCount}）`);
check(missCount === 0, '10 跳内无落空（平台均可达）');
check(perfects >= 6, `Perfect ${perfects}/10（阈值 ≥6）`);
check(maxCombo >= 3, `最高连击 ${maxCombo}（阈值 ≥3）`);

/* ---------------- 3. 10 层的可完成性窗口 ---------------- */

console.log('\n【3】10 层可完成性窗口（|err| ≤ 半宽 + 吸附 = 可站立）');
console.log('\n| 层 | 类型 | 宽(px) | 半宽 | Perfect ± | 可完成 t 区间 | 该星球 T_air | 最大跳距 | 结论 |');
console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const r of rows) {
  const ok = r.tLo <= r.tHi && r.tHi >= 0 && r.tLo <= cfg.T_MAX_CHARGE_MS;
  console.log(`| ${r.i} | ${PLATFORM_TYPES[r.type].name} | ${f1(r.hw * 2)} | ${f1(r.hw)} | ±${f1(r.pb)} | ${r.tLo.toFixed(0)}–${r.tHi.toFixed(0)} ms | ${(cfg.T_AIR_MS * r.mul).toFixed(0)} ms | ${f1(r.dMax)} | ${ok ? '可完成' : '不可达'} |`);
}

/* ---------------- 3.5 四档判定边界 ---------------- */

console.log('\n【3.5】四档判定边界（第 9 层，普通平台：半宽 120 / Perfect ±46）');
const bt = gen.layers[8];
const bhw = bt.width / 2;
const bpb = cfg.PERFECT_BAND_PX * bt.perfectMul;
const cases = [
  ['Perfect 内侧', -(bpb - 2), 'PERFECT'],
  ['Perfect 外侧', -(bpb + 2), 'SAFE'],
  ['稳 内侧', -(bhw * 0.8 - 2), 'SAFE'],
  ['稳 外侧', -(bhw * 0.8 + 2), 'RISKY'],
  ['险 内侧', -(bhw - 2), 'RISKY'],
  ['险 外侧', -(bhw + 2), 'SNAPPED'],
  ['吸附 内侧', -(bhw + cfg.SNAP_TOL_PX - 2), 'SNAPPED'],
  ['吸附 外侧', -(bhw + cfg.SNAP_TOL_PX + 2), 'MISS'],
  ['右侧 险外侧', bhw + 2, 'SNAPPED'],
];
console.log('\n| 用例 | 目标 err | 实际 err | 判定 | 期望 | 结果 |');
console.log('| --- | --- | --- | --- | --- | --- |');
let boundaryFail = 0;
for (const [name, wantErr, expect] of cases) {
  const guess = chargeForDistance(bt.gap + wantErr, cfg, 1);
  let bestT = 0;
  let bestErr = Infinity;
  for (let t = Math.max(0, Math.floor(guess) - 5); t <= Math.min(1000, Math.ceil(guess) + 5); t++) {
    const e = distanceAt(t, cfg, 1) - bt.gap;
    if (Math.abs(e - wantErr) < Math.abs(bestErr - wantErr)) {
      bestErr = e;
      bestT = t;
    }
  }
  const got = judgeTier(bestErr, bhw, bpb, cfg.SNAP_TOL_PX);
  const ok = got === expect;
  if (!ok) boundaryFail += 1;
  console.log(`| ${name} | ${s1(wantErr)} | ${s1(bestErr)}（t=${bestT}） | ${TIER_LABEL[got]} | ${TIER_LABEL[expect]} | ${ok ? 'PASS' : 'FAIL'} |`);
}
check(boundaryFail === 0, `四档判定边界 ${cases.length} 条用例全部命中`);

/* ---------------- 4. 400 层遍历：可完成性 / 规则 ---------------- */

console.log('\n【4】1–400 层全量校验');
let unreachable = 0;
let minMargin = Infinity;
let minMarginLayer = 0;
for (const l of gen.layers.slice(1)) {
  const mul = cfg.PLANET_RULES ? l.planet.airtimeMul : 1;
  const hw = l.width / 2;
  const dMax = distanceAt(cfg.T_MAX_CHARGE_MS, cfg, mul);
  const dMin = distanceAt(0, cfg, mul);
  const needMax = l.gap - hw - cfg.SNAP_TOL_PX;
  const reachable = needMax <= dMax && (l.gap + hw + cfg.SNAP_TOL_PX) >= dMin;
  if (!reachable) unreachable += 1;
  const margin = dMax - needMax;
  if (margin < minMargin) { minMargin = margin; minMarginLayer = l.i; }
}
check(unreachable === 0, `400 层内不可完成层数 = ${unreachable}`);
console.log(`     最紧的一层：第 ${minMarginLayer} 层，可达裕量 ${f1(minMargin)}px`);

const milestoneBad = gen.layers.filter((l) => l.i % 5 === 0 && l.type !== 'milestone');
check(gen.layers.filter((l) => l.i % 5 === 0).length === 80, `每 5 层里程碑数量 = ${gen.layers.filter((l) => l.i % 5 === 0).length}（期望 80）`);
check(milestoneBad.length === 0, `里程碑覆盖正确（异常 ${milestoneBad.length} 层）`);

const fragileNextBad = gen.layers.filter((l, idx) => idx > 0
  && gen.layers[idx - 1].type === 'fragile'
  && l.type !== 'normal' && l.type !== 'milestone');
check(fragileNextBad.length === 0, `易碎后一层不用难平台（普通 / 里程碑，异常 ${fragileNextBad.length} 层）`);
const milestoneOverFragile = gen.layers.filter((l, idx) => idx > 0
  && gen.layers[idx - 1].type === 'fragile' && l.type === 'milestone').length;
console.log(`     其中因"里程碑优先级最高"覆盖为里程碑 ${milestoneOverFragile} 层（策划 §3.1 冲突优先级）`);

const earlyNarrow = gen.layers.filter((l) => l.i < 8 && l.type === 'narrow');
const earlyFragile = gen.layers.filter((l) => l.i < 18 && l.type === 'fragile');
check(earlyNarrow.length === 0 && earlyFragile.length === 0, '层 8 前无窄平台、层 18 前无易碎平台');

let maxHardStreak = 0;
let streak = 0;
for (const l of gen.layers) {
  if (l.type === 'narrow' || l.type === 'fragile') {
    streak += 1;
    maxHardStreak = Math.max(maxHardStreak, streak);
  } else {
    streak = 0;
  }
}
check(maxHardStreak <= 3, `连难平台最长 ${maxHardStreak}（≤3）`);

// 易碎出向夹距：40 个种子 × 300 层，按星球聚合（覆盖 480 / 600 / 360 三档）
const capStats = {};
let clampBad = 0;
let totalFragileEdges = 0;
for (let s = 0; s < 40; s++) {
  const g = new Generator(deriveSeed(`${DATE_KEY}#scan${s}`, cfg.ALGO_VER, cfg.DAILY_SALT), cfg);
  g.ensure(300);
  for (let idx = 1; idx < g.layers.length; idx++) {
    const prev = g.layers[idx - 1];
    if (prev.type !== 'fragile') continue;
    const cur = g.layers[idx];
    const cap = fragileGapMaxFor(prev.planet.id, cfg);
    const key = prev.planet.id;
    if (!capStats[key]) capStats[key] = { cap, count: 0, max: 0, atCap: 0 };
    capStats[key].count += 1;
    capStats[key].max = Math.max(capStats[key].max, cur.gap);
    if (Math.abs(cur.gap - cap) < 0.01) capStats[key].atCap += 1;
    if (cur.gap > cap + 1e-9) clampBad += 1;
    totalFragileEdges += 1;
  }
}
check(clampBad === 0, `易碎出向后一跳 gap 全部 ≤ 星球上限（40 seed × 300 层，${totalFragileEdges} 次，越界 ${clampBad}）`);
console.log('     易碎出向夹距统计（按易碎层所属星球）：');
for (const [pid, v] of Object.entries(capStats)) {
  console.log(`       ${pid}：上限 ${v.cap}px · ${v.count} 次 · 实际最大 ${f1(v.max)}px · 触顶 ${v.atCap} 次`);
}
const caps = [cfg.FRAGILE_GAP_MAX_STD, cfg.FRAGILE_GAP_MAX_DEEPSEA, cfg.FRAGILE_GAP_MAX_ICE];
const hitCaps = Object.values(capStats).filter((v) => v.atCap > 0).map((v) => v.cap);
check(caps.every((c) => hitCaps.includes(c)), `480 / 600 / 360 三档均被实际触发（命中 ${[...new Set(hitCaps)].join(' / ')}）`);

// 类型分布
const typeCount = { normal: 0, narrow: 0, fragile: 0, milestone: 0 };
for (const l of gen.layers) typeCount[l.type] += 1;
console.log(`     类型分布（400 层）：普通 ${typeCount.normal} / 窄 ${typeCount.narrow} / 易碎 ${typeCount.fragile} / 里程碑 ${typeCount.milestone}`);

/* ---------------- 5. 同种子可复现 ---------------- */

console.log('\n【5】同种子可复现');
const g2 = new Generator(seed, cfg);
g2.ensure(400);
const sig = (g) => g.layers.map((l) => `${l.i}:${l.dirDeg}:${l.gap.toFixed(4)}:${l.width.toFixed(4)}:${l.type}`).join('|');
check(sig(gen) === sig(g2), '同 seed 两次生成 400 层逐字段一致');
const g3 = new Generator((seed + 1) >>> 0, cfg);
g3.ensure(20);
check(sig(gen).slice(0, 200) !== sig(g3).slice(0, 200), '不同 seed 前 20 层不同');

/* ---------------- 5.5 易碎平台时间预算（状态机实跑） ---------------- */

console.log('\n【5.5】易碎平台时间预算（直接驱动 Game 状态机，每日种子第 32 层易碎）');

function playToFragile(cfg, gen, stopLayer) {
  let now = 1000;
  let over = null;
  const g = new Game(cfg, gen, 'daily', (r) => { over = r; });
  for (let i = 2; i <= stopLayer; i++) {
    const tgt = g.gen.layers[i - 1];
    const mul = cfg.PLANET_RULES ? tgt.planet.airtimeMul : 1;
    const t = Math.round(chargeForDistance(tgt.gap, cfg, mul));
    g.press(now);
    now += t;
    g.release(now);
    now += cfg.T_AIR_MS * mul + 1;
    g.update(now, 0.016);
    if (g.state === 'over' || g.state === 'falling') break;
  }
  return { g, now, over };
}

const fragileLayer = gen.layers.find((l) => l.type === 'fragile' && l.i > 2) || gen.layers.find((l) => l.type === 'fragile');
check(!!fragileLayer, `每日种子存在易碎层：第 ${fragileLayer?.i} 层（${fragileLayer?.planet.name}）`);

// A：落地后 150ms 反应 + 蓄力 + 起跳，检查是否在 800ms 内离开
const A = playToFragile(cfg, new Generator(seed, cfg), fragileLayer.i);
check(A.g.fragile !== null && A.g.state === 'idle', `落上易碎层后计时开始（state=${A.g.state}）`);
const fragDeadline = A.g.fragile.deadline;
const nextTgt = A.g.gen.layers[A.g.current];
const nextGap = nextTgt.gap;
const nextMul = cfg.PLANET_RULES ? nextTgt.planet.airtimeMul : 1;
const nextT = Math.round(chargeForDistance(nextGap, cfg, nextMul));
let nowA = A.now + 150 + nextT;          // 反应 150ms + 蓄力
A.g.press(A.now + 150);
A.g.release(nowA);
const tookMs = nowA - (fragDeadline - cfg.FRAGILE_DELAY_MS);
check(A.g.state === 'airborne', `易碎层起跳成功（反应 150ms + 蓄力 ${nextT}ms = ${tookMs}ms < 800ms）`);
nowA += cfg.T_AIR_MS * nextMul + 2;
A.g.update(nowA, 0.016);
check(A.g.state === 'idle' && A.g.current === fragileLayer.i + 1, `离开易碎层后落到第 ${A.g.current} 层（gap ${nextGap.toFixed(1)} ≤ 夹距上限）`);
console.log(`     易碎层 ${fragileLayer.i} → 下一跳 gap ${nextGap.toFixed(1)}px，所需蓄力 ${nextT}ms，总耗时 ${tookMs}ms，余量 ${(cfg.FRAGILE_DELAY_MS - tookMs)}ms`);

// B：落上易碎层后不动，800ms 后应碎裂并结束
const B = playToFragile(cfg, new Generator(seed, cfg), fragileLayer.i);
B.g.update(B.now + cfg.FRAGILE_DELAY_MS + 60, 0.016);
check(B.g.state === 'falling' && B.g.cause === 'fragile_timeout', `超时未起跳 → 碎裂坠落（state=${B.g.state} / cause=${B.g.cause}）`);
B.g.update(B.now + cfg.FRAGILE_DELAY_MS + 900, 0.016);
check(B.g.state === 'over' && B.g.cause === 'fragile_timeout' && B.g.resultShown, '结算上报 game_over.cause = fragile_timeout');

/* ---------------- 6. 汇总 ---------------- */

const finalCoin = Math.min(coin, cfg.COIN_PER_GAME_CAP);
console.log('\n【6】10 跳汇总');
console.log(`     得分 ${score} · 层数 ${rows.length + 1} · Perfect ${perfects} · 最高连击 ${maxCombo} · 金币 ${finalCoin}`);
console.log(`     单跳节奏估算：蓄力均值 ${(rows.reduce((a, r) => a + r.used, 0) / rows.length).toFixed(0)}ms + 滞空 700ms + 结算过渡 ≈ ${((rows.reduce((a, r) => a + r.used, 0) / rows.length + 700 + 120) / 1000).toFixed(2)}s`);

console.log('\n==============================================');
console.log(failed === 0 ? ' 自测结果：全部通过 ✅' : ` 自测结果：${failed} 项失败 ❌`);
console.log('==============================================');
if (failed) process.exitCode = 1;
