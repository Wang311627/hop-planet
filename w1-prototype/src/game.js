/**
 * 对局状态机 + 判定 + 计分（策划 v0.4 §2 / 技术方案 §4.1 / §4.3 / §4.4）
 *
 * 状态：idle（站立蓄力前） → charging（蓄力） → airborne（滞空 700ms）
 *       → idle / lock（冰晶打滑）/ falling（坠落） → over
 *
 * 易碎计时：从"落地判定成功那一帧"起算 FRAGILE_DELAY_MS，与动画解耦。
 */

import { clamp, powerAt, distanceAt, chargeForDistance, airtimeMsFor, arcPeak } from './charge.js';
import { judgeTier, TIER } from './judge.js';
import { COMBO_TABLE, COMBO_MILESTONES, PLATFORM_TYPES } from './config.js';

export class Game {
  /**
   * @param {object} cfg 全局参数
   * @param {Generator} gen 平台生成器
   * @param {'endless'|'daily'} mode
   * @param {(result:object)=>void} onOver 结算回调
   */
  constructor(cfg, gen, mode, onOver) {
    this.cfg = cfg;
    this.gen = gen;
    this.mode = mode;
    this.onOver = onOver;
    this.seed = gen.seed;

    this.gen.ensure(10);

    this.state = 'idle';          // idle | charging | airborne | lock | falling | over
    this.current = 1;             // 当前站立层号
    const start = this.gen.layers[0];
    this.playerPos = { x: start.x, y: start.y };
    this.playerArc = 0;           // 视觉弧高（px）
    this.fallDrop = 0;            // 坠落视觉位移

    this.chargeMs = 0;
    this.chargeStart = 0;
    this.pendingPress = false;
    this.lockUntil = 0;

    this.score = 0;
    this.layers = 1;
    this.combo = 0;               // 连续 Perfect 次数（只在落空 / 复活时清零）
    this.maxCombo = 0;
    this.perfects = 0;
    this.coin = 0;

    this.lastTier = null;
    this.lastErr = 0;
    this.lastD = 0;
    this.lastT = 0;
    this.lastGain = 0;

    this.fragile = null;          // { layer, deadline }
    this.jump = null;
    this.falling = null;
    this.cause = '';
    this.planetId = start.planet.id;

    this.fx = [];                 // 渲染层消费的特效事件
    this.sfx = [];                // 音效/震动事件（main 循环消费）
    this.toasts = [];             // UI 消费的提示
    this.milestone = null;        // 最近一次连击里程碑 { combo, mult, at }
    this.missInfo = null;         // 失败归因（结算页用）
    this.freezeMs = 0;            // 剩余顿帧毫秒（主循环消费，冻结时不推进时间轴）
    this.landAt = -1e9;           // 最近一次落地判定时刻（落地挤压/冲击波用）
    this.shake = 0;
    this.startedAt = performance.now();
    this.resultShown = false;
  }

  /** 下一层平台（目标） */
  target() {
    return this.gen.layers[this.current] || null;
  }

  /** 当前目标所需的完美蓄力区间（ms），用于蓄力条刻度与调试器 */
  getAimInfo() {
    const t = this.target();
    if (!t) return null;
    const cfg = this.cfg;
    const mul = cfg.PLANET_RULES ? t.planet.airtimeMul : 1;
    const hw = t.width / 2;
    const pb = cfg.PERFECT_BAND_PX * t.perfectMul;
    const tMin = clamp(chargeForDistance(t.gap - pb, cfg, mul), 0, cfg.T_MAX_CHARGE_MS);
    const tMax = clamp(chargeForDistance(t.gap + pb, cfg, mul), 0, cfg.T_MAX_CHARGE_MS);
    return {
      gap: t.gap,
      width: t.width,
      hw,
      pb,
      airtimeMul: mul,
      tMin,
      tMax,
      tNeed: chargeForDistance(t.gap, cfg, mul),
      type: t.type,
    };
  }

  /** 按下：锁定期进入缓冲，不吞按键（v0.4 §2.4 / 技术方案 §4.1） */
  press(now) {
    if (this.state === 'lock') {
      this.pendingPress = true;
      return;
    }
    if (this.state !== 'idle') return;
    this.state = 'charging';
    this.chargeStart = now;
    this.chargeMs = 0;
  }

  /** 松手 */
  release(now) {
    if (this.state === 'lock') {
      // 锁定期间松手视为取消缓冲（玩家只是轻点，不是想立刻起跳）
      this.pendingPress = false;
      return;
    }
    if (this.state !== 'charging') return;
    const t = clamp(Math.round(now - this.chargeStart), 0, this.cfg.T_MAX_CHARGE_MS);
    if (t < this.cfg.CHARGE_DEADZONE_MS) {
      // 误触：不起跳、不入 trace
      this.state = 'idle';
      this.chargeMs = 0;
      this.lastT = 0;
      this.toasts.push(`误触（${t}ms < ${this.cfg.CHARGE_DEADZONE_MS}ms）`);
      return;
    }
    this._launch(t, now);
  }

  _launch(t, now) {
    const cfg = this.cfg;
    const target = this.target();
    if (!target) return;
    const mul = cfg.PLANET_RULES ? target.planet.airtimeMul : 1;
    const dur = (cfg.T_AIR_MS * mul) / 1000;
    const D = distanceAt(t, cfg, mul);
    const center = this.gen.layers[this.current - 1];

    // 起跳点固定在平台中心（策划 §2.2）
    this.playerPos = { x: center.x, y: center.y };
    this.playerArc = 0;
    this.chargeMs = t;
    this.lastT = t;
    this.lastD = D;

    this.jump = {
      t, D, dur, dirDeg: target.dirDeg,
      from: { x: center.x, y: center.y },
      start: now, target, resolved: false,
      airtimeMul: mul,
    };
    this.state = 'airborne';
    this.sfx.push({ type: 'jump' });
    this.fragile = null;   // 已经离开平台，碎裂计时不再约束
  }

  update(now, dt) {
    const cfg = this.cfg;
    if (this.state === 'over') return;

    if (this.state === 'charging') {
      this.chargeMs = clamp(now - this.chargeStart, 0, cfg.T_MAX_CHARGE_MS);
    }

    if (this.state === 'airborne' && this.jump) {
      const j = this.jump;
      const u = clamp((now - j.start) / (j.dur * 1000), 0, 1);
      const rad = (j.dirDeg * Math.PI) / 180;
      const ux = Math.sin(rad);
      const uy = Math.cos(rad);
      this.playerPos = {
        x: j.from.x + j.D * ux * u,
        y: j.from.y + j.D * uy * u,
      };
      // 视觉弧线：峰值高度恒定 147px（深海星拉长滞空不改变弧高）
      this.playerArc = arcPeak(cfg) * 4 * u * (1 - u);
      if (u >= 1 && !j.resolved) this._resolve(now);
    }

    if (this.state === 'falling' && this.falling) {
      const u = clamp((now - this.falling.start) / 650, 0, 1);
      this.fallDrop = 620 * u * u;
      this.playerArc = 0;
      if (u >= 1) {
        this.state = 'over';
        this._finish(now);
      }
    }

    if (this.state === 'lock' && now >= this.lockUntil) {
      // 打滑锁定结束：缓冲的按下在下一帧立即转为蓄力（不吞按键）
      this.state = 'idle';
      if (this.pendingPress) {
        this.pendingPress = false;
        this.press(now);
      }
    }

    // 易碎碎裂：只要人还在台上（未起跳）就到点碎裂
    if (this.fragile
      && (this.state === 'idle' || this.state === 'charging' || this.state === 'lock')
      && now >= this.fragile.deadline) {
      this._breakFragile(now);
    }

    // 落地后向平台中心收拢（纯视觉，不影响下一跳起点）
    if (this.state === 'idle' || this.state === 'charging' || this.state === 'lock') {
      const center = this.gen.layers[this.current - 1];
      const k = 1 - Math.exp(-dt * 14);
      this.playerPos.x += (center.x - this.playerPos.x) * k;
      this.playerPos.y += (center.y - this.playerPos.y) * k;
      this.playerArc = 0;
      this.fallDrop = 0;
    }

    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 40);
  }

  _resolve(now) {
    const cfg = this.cfg;
    const j = this.jump;
    j.resolved = true;

    const target = j.target;
    const hw = target.width / 2;
    const pb = cfg.PERFECT_BAND_PX * target.perfectMul;
    const err = j.D - target.gap;
    const tier = judgeTier(err, hw, pb, cfg.SNAP_TOL_PX);

    this.lastErr = err;
    this.lastD = j.D;
    this.lastTier = tier;

    if (tier === TIER.MISS) {
      // 失败归因：告诉玩家"差多少"而不是只说"你死了"（规划 §4.3）
      const overPx = Math.abs(err) - hw - cfg.SNAP_TOL_PX;
      this.missInfo = {
        kind: 'miss',
        err,
        hw,
        overPx: Math.max(0, overPx),
        needPx: Math.max(0, overPx),
        needMs: Math.max(0, Math.abs(err) - hw) / Math.max(1, j.D) * j.t,
        tUsed: j.t,
        gap: target.gap,
      };
      this.state = 'falling';
      this.falling = { start: now };
      this.cause = 'miss';
      this.playerArc = 0;
      this.sfx.push({ type: 'miss' });
      this.fx.push({ type: 'miss', x: this.playerPos.x, y: this.playerPos.y });
      return;
    }

    // 吸附：落点被拉回平台边缘内侧 4px（按"险"结算）
    const ex = clamp(err, -hw + 4, hw - 4);
    const rad = (j.dirDeg * Math.PI) / 180;
    this.playerPos = {
      x: target.x + Math.sin(rad) * ex,
      y: target.y + Math.cos(rad) * ex,
    };
    this.playerArc = 0;
    this.landAt = now;

    const prevPlanet = this.planetId;
    this.current = target.i;
    this.layers = target.i;
    this._score(tier, target, now);

    // 落地表现事件
    const fxType = tier === TIER.PERFECT ? 'perfect'
      : tier === TIER.SNAPPED ? 'snap'
      : tier === TIER.RISKY ? 'risky' : 'safe';
    this.fx.push({ type: fxType, x: target.x, y: target.y, text: tier, w: target.width });
    if (tier === TIER.PERFECT) this.shake = 5;

    // 易碎计时从判定成功这一帧开始
    this.fragile = target.type === 'fragile'
      ? { layer: target.i, deadline: now + cfg.FRAGILE_DELAY_MS, planetId: target.planet.id }
      : null;

    // 冰晶星落地锁定（缓冲按下）
    if (cfg.PLANET_RULES && target.planet.slipLock > 0) {
      this.state = 'lock';
      this.lockUntil = now + cfg.ICE_SLIP_LOCK_MS;
    } else {
      this.state = 'idle';
    }

    if (target.planet.id !== prevPlanet) {
      this.toasts.push(`进入 ${target.planet.name}`);
    }
    this.planetId = target.planet.id;

    this.gen.ensure(this.current + 12);
  }

  _score(tier, target, now) {
    const cfg = this.cfg;
    const tScore = PLATFORM_TYPES[target.type].score;
    const tCoin = PLATFORM_TYPES[target.type].coin;

    this.score += cfg.SCORE_PER_LAYER + tScore;
    this.coin += cfg.COIN_PER_LAYER + tCoin;
    this.lastGain = cfg.SCORE_PER_LAYER + tScore;

    if (tier === TIER.PERFECT) {
      this.combo += 1;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.perfects += 1;
      const idx = Math.min(this.combo, COMBO_TABLE.length); // 8 段封顶
      const mult = COMBO_TABLE[idx - 1].mult;
      const gain = Math.round(cfg.PERFECT_SCORE_R * mult);
      this.score += gain;
      this.coin += cfg.COIN_PER_PERFECT;
      this.lastGain += gain;
      this.sfx.push({ type: 'perfect', combo: this.combo });
      // 打击反馈：Perfect 顿帧 70ms（仅冻结表现，时间轴在解冻时整体平移）
      this.freezeMs = 70;

      // 连击里程碑：只加表现层反馈，不改倍率与计分（规划 §4.2）
      if (COMBO_MILESTONES.includes(this.combo)) {
        this.milestone = { combo: this.combo, mult, at: now };
        this.sfx.push({ type: 'milestone', combo: this.combo });
        this.shake = 9;
        this.freezeMs = 140;
        this.fx.push({ type: 'milestone', x: target.x, y: target.y });
      }
    } else if (tier === TIER.RISKY) {
      this.sfx.push({ type: 'risky' });
    } else if (tier === TIER.SNAPPED) {
      this.sfx.push({ type: 'snap' });
    } else {
      this.sfx.push({ type: 'safe' });
    }
    // 稳 / 险 / 吸附：连击不涨不断
  }

  /** 距下一个连击里程碑还差几个 Perfect（UI 用） */
  nextMilestone() {
    const next = COMBO_MILESTONES.find((m) => m > this.combo);
    return next ? { next, need: next - this.combo } : null;
  }

  _breakFragile(now) {
    const layer = this.gen.layers[this.current - 1];
    if (layer) layer.broken = true;
    this.fragile = null;
    this.state = 'falling';
    this.falling = { start: now };
    this.cause = 'fragile_timeout';
    this.playerArc = 0;
    this.missInfo = {
      kind: 'fragile_timeout',
      layer: this.current,
      limitMs: this.cfg.FRAGILE_DELAY_MS,
      nextGap: this.gen.layers[this.current] ? this.gen.layers[this.current].gap : 0,
    };
    this.toasts.push('易碎平台碎裂');
    this.sfx.push({ type: 'break' });
    this.fx.push({ type: 'break', x: layer.x, y: layer.y });
  }

  _finish(now) {
    if (this.resultShown) return;
    this.resultShown = true;
    this.coin = Math.min(this.coin, this.cfg.COIN_PER_GAME_CAP);

    const maxMultIdx = Math.min(this.maxCombo, COMBO_TABLE.length);
    const planet = this.gen.layers[this.current - 1].planet;
    this.onOver({
      mode: this.mode,
      seed: this.seed,
      score: this.score,
      layers: this.layers,
      perfects: this.perfects,
      combo: this.maxCombo,
      maxMult: this.maxCombo > 0 ? COMBO_TABLE[maxMultIdx - 1].mult : 1,
      coin: this.coin,
      cause: this.cause,
      durationMs: Math.round(now - this.startedAt),
      planetName: planet.name,
      planetColor: planet.color,
      missInfo: this.missInfo,
      nextMilestone: this.nextMilestone(),
    });
  }

  /** 立即结束（调试 / 主动退出） */
  quit(now = performance.now()) {
    if (this.state === 'over') return;
    this.cause = this.cause || 'quit';
    this.state = 'over';
    this._finish(now);
  }

  /** 蓄力进度 p（0–1） */
  chargePower() {
    return powerAt(this.chargeMs, this.cfg);
  }

  /**
   * 暂停恢复：把所有"绝对时间戳"整体平移，保证暂停期间不消耗
   * 蓄力时长 / 滞空进度 / 易碎倒计时（规划 §3.2 断点续玩的最小实现）。
   */
  shiftTime(deltaMs) {
    if (!deltaMs) return;
    this.startedAt += deltaMs;
    this.chargeStart += deltaMs;
    this.lockUntil += deltaMs;
    if (this.jump) this.jump.start += deltaMs;
    if (this.falling) this.falling.start += deltaMs;
    if (this.fragile) this.fragile.deadline += deltaMs;
    if (this.milestone) this.milestone.at += deltaMs;
  }
}
