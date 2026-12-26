/**
 * 蓄力 → 距离换算（策划 v0.4 §2.2 / §2.3）
 *
 *   p     = clamp(t / T_MAX, 0, 1) ^ CHARGE_CURVE_EXP
 *   vx    = VX_MIN + (VX_MAX - VX_MIN) * p
 *   D     = vx * T_air              （T_air 基准 700ms，深海星 ×1.25）
 *   基准下等价于 D = 140 + 840p
 *
 * 注意：本原型用闭式反解求"某距离所需蓄力"，正式工程 W2 会改成
 * 构建期冻结的整数查表 tb_charge（见 tools/gen-tb-charge.mjs），
 * 避免 Math.pow 在 JSCore / V8 上的末位差异。
 */

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** 归一化力度 p ∈ [0,1] */
export function powerAt(tMs, cfg) {
  const t = clamp(tMs, 0, cfg.T_MAX_CHARGE_MS);
  return Math.pow(t / cfg.T_MAX_CHARGE_MS, cfg.CHARGE_CURVE_EXP);
}

/** 水平速度 px/s */
export function vxAt(tMs, cfg) {
  return cfg.VX_MIN + (cfg.VX_MAX - cfg.VX_MIN) * powerAt(tMs, cfg);
}

/** 某星球的滞空时长（ms） */
export function airtimeMsFor(planet, cfg) {
  const mul = cfg.PLANET_RULES ? planet.airtimeMul : 1;
  return cfg.T_AIR_MS * mul;
}

/** 跳跃距离 D（px）。airtimeMul 默认 1，深海星传 1.25 */
export function distanceAt(tMs, cfg, airtimeMul = 1) {
  const seconds = (cfg.T_AIR_MS * airtimeMul) / 1000;
  return vxAt(tMs, cfg) * seconds;
}

/** 反解：要飞 distance 像素需要的蓄力毫秒（未取整，调用方自行 Math.round） */
export function chargeForDistance(distance, cfg, airtimeMul = 1) {
  const seconds = (cfg.T_AIR_MS * airtimeMul) / 1000;
  const vNeeded = distance / seconds;
  let p = (vNeeded - cfg.VX_MIN) / (cfg.VX_MAX - cfg.VX_MIN);
  p = clamp(p, 0, 1);
  const t = cfg.T_MAX_CHARGE_MS * Math.pow(p, 1 / cfg.CHARGE_CURVE_EXP);
  return clamp(t, 0, cfg.T_MAX_CHARGE_MS);
}

/**
 * 生成整数毫寸距离表 D_q[0..1000]（单位 1/1000 px），
 * 与 tools/gen-tb-charge.mjs 的产物一致：D_q[0]=140000、D_q[1000]=980000。
 */
export function makeChargeTable(cfg, airtimeMul = 1) {
  const out = new Int32Array(cfg.T_MAX_CHARGE_MS + 1);
  for (let t = 0; t <= cfg.T_MAX_CHARGE_MS; t++) {
    out[t] = Math.round(distanceAt(t, cfg, airtimeMul) * 1000);
  }
  return out;
}

/** 视觉弧高（仅表现）：vy0² / 2g = 840² / 4800 = 147px */
export function arcPeak(cfg) {
  return (cfg.VY0 * cfg.VY0) / (2 * cfg.GRAVITY);
}
