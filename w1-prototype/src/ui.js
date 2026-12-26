/**
 * DOM 界面层：开始页 / HUD / 蓄力条 / 参数面板 / 判定调试器 / 结算页
 * 所有数值都从 Game 的实时状态读取，不额外维护一份。
 */

import { DEFAULTS, COMBO_TABLE } from './config.js';
import { distanceAt, powerAt } from './charge.js';
import { TIER_LABEL } from './judge.js';
import { seedHex } from './rng.js';

/** 参数面板 schema：key 与 DEFAULTS / 配置表同名 */
const PANEL_SCHEMA = [
  {
    title: '蓄力与距离',
    items: [
      { key: 'T_MAX_CHARGE_MS', label: '满蓄力时长', unit: 'ms', min: 400, max: 2000, step: 10 },
      { key: 'CHARGE_CURVE_EXP', label: '蓄力曲线指数', unit: '', min: 0.8, max: 1.6, step: 0.05 },
      { key: 'VX_MIN', label: '最小水平速度', unit: 'px/s', min: 100, max: 400, step: 10 },
      { key: 'VX_MAX', label: '最大水平速度', unit: 'px/s', min: 800, max: 2000, step: 20 },
      { key: 'T_AIR_MS', label: '基准滞空', unit: 'ms', min: 400, max: 1200, step: 10 },
    ],
  },
  {
    title: '落点判定',
    items: [
      { key: 'PERFECT_BAND_PX', label: 'Perfect 半宽', unit: 'px', min: 20, max: 120, step: 1 },
      { key: 'SNAP_TOL_PX', label: '吸附容差', unit: 'px', min: 0, max: 30, step: 1 },
      { key: 'CHARGE_DEADZONE_MS', label: '误触死区', unit: 'ms', min: 0, max: 120, step: 5 },
    ],
  },
  {
    title: '间距与平台',
    items: [
      { key: 'GAP_MIN', label: '间距下限', unit: 'px', min: 120, max: 400, step: 5 },
      { key: 'GAP_MAX', label: '间距上限', unit: 'px', min: 600, max: 1000, step: 5 },
      { key: 'PLATFORM_W_BASE', label: '平台基准宽', unit: 'px', min: 160, max: 320, step: 5 },
      { key: 'PLATFORM_W_MIN', label: '平台宽度下限', unit: 'px', min: 80, max: 200, step: 5 },
    ],
  },
  {
    title: '易碎与星球规则',
    items: [
      { key: 'FRAGILE_DELAY_MS', label: '易碎碎裂延迟', unit: 'ms', min: 400, max: 1500, step: 10 },
      { key: 'FRAGILE_GAP_MAX_STD', label: '易碎出向 gap 上限（常规）', unit: 'px', min: 300, max: 700, step: 10 },
      { key: 'FRAGILE_GAP_MAX_DEEPSEA', label: '易碎 gap 上限（深海）', unit: 'px', min: 300, max: 800, step: 10 },
      { key: 'FRAGILE_GAP_MAX_ICE', label: '易碎 gap 上限（冰晶）', unit: 'px', min: 240, max: 600, step: 10 },
      { key: 'ICE_SLIP_LOCK_MS', label: '冰晶落地锁定', unit: 'ms', min: 0, max: 300, step: 10 },
      { key: 'FRAGILE_GAP_CLAMP_ENABLED', label: '启用易碎出向夹距', type: 'bool' },
      { key: 'PLANET_RULES', label: '星球特殊规则（深海 / 冰晶）', type: 'bool' },
    ],
  },
  {
    title: '显示',
    items: [
      { key: 'DEBUG', label: '判定调试器', type: 'bool' },
      { key: 'ASSIST', label: '完美区辅助刻度', type: 'bool' },
    ],
  },
];

const CAUSE_TEXT = {
  miss: '跳空坠落',
  fragile_timeout: '易碎平台碎裂',
  quit: '主动退出',
};

function alphaColor(hex, a) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export class UI {
  constructor({ cfg, onStart, onRestart, onHome }) {
    this.cfg = cfg;
    this.onStart = onStart;
    this.onRestart = onRestart;
    this.onHome = onHome;

    const $ = (id) => document.getElementById(id);
    this.el = {
      hud: $('hud'),
      score: $('hud-score'),
      layer: $('hud-layer'),
      planet: $('hud-planet'),
      seed: $('hud-seed'),
      combo: $('hud-combo'),
      perfect: $('hud-perfect'),

      chargeWrap: $('charge-wrap'),
      chargeLabel: $('charge-label'),
      chargeVal: $('charge-val'),
      chargeFill: $('charge-fill'),
      chargePerfect: $('charge-perfect'),

      debug: $('debug'),
      start: $('start'),
      result: $('result'),
      resCause: $('res-cause'),
      resScore: $('res-score'),
      resLayer: $('res-layer'),
      resPerfect: $('res-perfect'),
      resCombo: $('res-combo'),
      resCoin: $('res-coin'),
      resBest: $('res-best'),
      seedLine: $('seed-line'),
      bestLine: $('best-line'),

      panel: $('panel'),
      panelBody: $('panel-body'),
      panelMask: $('panel-mask'),
      fab: $('panel-fab'),
      toast: $('toast'),
    };

    this.rows = [];
    this.lastDebug = '';
    this.toastTimer = 0;

    this._buildPanel();
    this._bind();
  }

  _bind() {
    document.getElementById('btn-daily').addEventListener('click', () => this.onStart('daily'));
    document.getElementById('btn-endless').addEventListener('click', () => this.onStart('endless'));
    document.getElementById('btn-panel').addEventListener('click', () => this.openPanel());
    document.getElementById('btn-again').addEventListener('click', () => this.onRestart());
    document.getElementById('btn-home').addEventListener('click', () => this.onHome());
    document.getElementById('panel-close').addEventListener('click', () => this.closePanel());
    document.getElementById('panel-mask').addEventListener('click', () => this.closePanel());
    document.getElementById('panel-reset').addEventListener('click', () => this._resetParams());
    document.getElementById('panel-restart').addEventListener('click', () => {
      this.closePanel();
      this.onRestart();
    });
    this.el.fab.addEventListener('click', () => this.openPanel());
  }

  /* ---------------- 参数面板 ---------------- */

  _buildPanel() {
    const body = this.el.panelBody;
    body.innerHTML = '';
    this.rows = [];

    this.derived = document.createElement('div');
    this.derived.className = 'derived';
    body.appendChild(this.derived);

    for (const group of PANEL_SCHEMA) {
      const section = document.createElement('section');
      section.className = 'panel-group';
      const title = document.createElement('h3');
      title.className = 'group-title';
      title.textContent = group.title;
      section.appendChild(title);

      for (const item of group.items) {
        section.appendChild(item.type === 'bool' ? this._buildSwitch(item) : this._buildSlider(item));
      }
      body.appendChild(section);
    }
    this._updateDerived();
  }

  _buildSlider(item) {
    const cfg = this.cfg;
    const row = document.createElement('label');
    row.className = 'row';
    row.title = item.key;

    const label = document.createElement('span');
    label.className = 'row-label';
    label.innerHTML = `${item.label}${item.unit ? `<small>${item.unit}</small>` : ''}`;

    const num = document.createElement('input');
    num.type = 'number';
    num.min = item.min;
    num.max = item.max;
    num.step = item.step;
    num.value = cfg[item.key];
    num.inputMode = 'decimal';

    const range = document.createElement('input');
    range.type = 'range';
    range.min = item.min;
    range.max = item.max;
    range.step = item.step;
    range.value = cfg[item.key];

    const apply = (raw) => {
      let v = Number(raw);
      if (!Number.isFinite(v)) v = cfg[item.key];
      v = Math.min(item.max, Math.max(item.min, v));
      cfg[item.key] = v;
      range.value = v;
      num.value = Number(v.toFixed(item.step < 1 ? 2 : 0));
      this._updateDerived();
    };

    range.addEventListener('input', () => apply(range.value));
    num.addEventListener('change', () => apply(num.value));

    row.append(label, num, range);
    this.rows.push({ item, range, num });
    return row;
  }

  _buildSwitch(item) {
    const row = document.createElement('label');
    row.className = 'row switch';
    row.title = item.key;

    const label = document.createElement('span');
    label.className = 'row-label';
    label.textContent = item.label;

    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = !!this.cfg[item.key];
    box.addEventListener('change', () => {
      this.cfg[item.key] = box.checked;
      this._applyVisibility();
      this._updateDerived();
    });

    row.append(label, box);
    this.rows.push({ item, box });
    return row;
  }

  _resetParams() {
    Object.assign(this.cfg, DEFAULTS);
    for (const row of this.rows) {
      const v = this.cfg[row.item.key];
      if (row.range) {
        row.range.value = v;
        row.num.value = v;
      }
      if (row.box) row.box.checked = !!v;
    }
    this._applyVisibility();
    this._updateDerived();
    this.toast('参数已恢复默认（对齐 config）');
  }

  _updateDerived() {
    if (!this.derived) return;
    const cfg = this.cfg;
    const d0 = distanceAt(0, cfg);
    const dMax = distanceAt(cfg.T_MAX_CHARGE_MS, cfg);
    const reachOK = cfg.GAP_MAX <= dMax + cfg.PLATFORM_W_MIN / 2 + cfg.SNAP_TOL_PX;
    this.derived.innerHTML =
      `D(0) <b>${d0.toFixed(0)}px</b> · D(${cfg.T_MAX_CHARGE_MS}) <b>${dMax.toFixed(0)}px</b> · ` +
      `vx ${cfg.VX_MIN}→${cfg.VX_MAX} px/s<br>` +
      `GAP 上限 ${cfg.GAP_MAX}px ${reachOK ? '<b style="color:#7fe0a8">可完成 ✓</b>' : '<b style="color:#ff7a6a">不可达 ✗</b>'}<br>` +
      `易碎出向夹距 ${cfg.FRAGILE_GAP_CLAMP_ENABLED ? `常规 ${cfg.FRAGILE_GAP_MAX_STD} / 深海 ${cfg.FRAGILE_GAP_MAX_DEEPSEA} / 冰晶 ${cfg.FRAGILE_GAP_MAX_ICE}` : '已关闭'}`;
  }

  /* ---------------- 显隐 ---------------- */

  _applyVisibility() {
    const playing = !this.el.start.classList.contains('hidden')
      ? false
      : this.el.result.classList.contains('hidden');
    this.el.debug.classList.toggle('hidden', !(playing && this.cfg.DEBUG));
    this.el.fab.classList.toggle('hidden', !playing);
  }

  openPanel() {
    this.el.panel.classList.add('open');
    this.el.panelMask.classList.remove('hidden');
    this._updateDerived();
  }

  closePanel() {
    this.el.panel.classList.remove('open');
    this.el.panelMask.classList.add('hidden');
  }

  togglePanel() {
    if (this.el.panel.classList.contains('open')) this.closePanel();
    else this.openPanel();
  }

  /* ---------------- 页面 ---------------- */

  setSeedPreview(seed, dateKey) {
    this.el.seedLine.textContent = `${dateKey} · ALGO v${this.cfg.ALGO_VER} · seed ${seedHex(seed)}`;
  }

  showStart() {
    this.el.start.classList.remove('hidden');
    this.el.result.classList.add('hidden');
    this.el.hud.classList.add('hidden');
    this.el.chargeWrap.classList.add('hidden');
    this.el.debug.classList.add('hidden');
    this.el.fab.classList.add('hidden');
    this.closePanel();
    this._renderBestLine();
  }

  showPlaying(mode, seed) {
    this.el.start.classList.add('hidden');
    this.el.result.classList.add('hidden');
    this.el.hud.classList.remove('hidden');
    this.el.chargeWrap.classList.remove('hidden');
    this.el.seed.textContent = seedHex(seed);
    this.el.fab.classList.remove('hidden');
    this.el.debug.classList.toggle('hidden', !this.cfg.DEBUG);
    this.closePanel();
    this.lastDebug = '';
  }

  showResult(r) {
    this.el.hud.classList.add('hidden');
    this.el.chargeWrap.classList.add('hidden');
    this.el.debug.classList.add('hidden');
    this.el.fab.classList.add('hidden');

    const score = r.score;
    const prevBest = this._loadBest(r.mode);
    const isBest = score > prevBest;
    if (isBest) this._saveBest(r.mode, score);

    this.el.resCause.textContent = CAUSE_TEXT[r.cause] || '对局结束';
    this.el.resScore.textContent = String(score);
    this.el.resLayer.textContent = String(r.layers);
    this.el.resPerfect.textContent = String(r.perfects);
    this.el.resCombo.innerHTML = r.combo > 0
      ? `${r.combo}<span class="sub">×${r.maxMult.toFixed(1)}</span>`
      : '0';
    this.el.resCoin.textContent = String(r.coin);

    const best = Math.max(prevBest, score);
    this.el.resBest.textContent = isBest
      ? `新纪录！${r.mode === 'daily' ? '今日挑战' : '无尽'}最高分 ${best}`
      : `${r.mode === 'daily' ? '今日挑战' : '无尽'}最高分 ${best}`;

    this.el.result.classList.remove('hidden');
    this._renderBestLine();
  }

  /* ---------------- 每帧刷新 ---------------- */

  tick(game, now) {
    if (!game) return;

    // 提示队列
    if (game.toasts.length) {
      const t = game.toasts.shift();
      game.toasts.length = 0;
      this.toast(t);
    }

    const cfg = this.cfg;
    const planet = game.gen.layers[game.current - 1].planet;

    this.el.score.textContent = String(game.score);
    this.el.layer.textContent = String(game.layers);
    this.el.planet.textContent = planet.name;
    this.el.perfect.textContent = `Perfect ${game.perfects}`;

    // 连击倍率
    const idx = Math.min(Math.max(game.combo, 1), COMBO_TABLE.length);
    const mult = game.combo > 0 ? COMBO_TABLE[idx - 1].mult : 1.0;
    const color = game.combo > 0 ? COMBO_TABLE[idx - 1].color : 'rgba(255,255,255,.45)';
    this.el.combo.textContent = `×${mult.toFixed(1)}`;
    this.el.combo.style.color = color;
    this.el.combo.style.borderColor = game.combo > 0 ? alphaColor(COMBO_TABLE[idx - 1].color, 0.5) : 'rgba(255,255,255,.12)';
    this.el.combo.style.boxShadow = game.combo >= 4 ? `0 0 18px ${alphaColor(COMBO_TABLE[idx - 1].color, 0.4)}` : 'none';
    this.el.combo.classList.toggle('hot', game.combo >= 3);

    // 蓄力条
    const power = game.state === 'charging' ? game.chargePower() : game.chargeMs / cfg.T_MAX_CHARGE_MS;
    const shownPower = game.state === 'charging' ? power : 0;
    this.el.chargeFill.style.width = `${Math.min(100, shownPower * 100)}%`;
    this.el.chargeVal.textContent = `${Math.round(shownPower * 100)}%`;

    let label = '按住蓄力';
    if (game.state === 'charging') label = `蓄力 ${Math.round(game.chargeMs)}ms`;
    else if (game.state === 'lock') label = '打滑锁定…';
    else if (game.fragile) label = '易碎！快跳';
    else if (game.state === 'airborne') label = '滞空中';
    else if (game.state === 'falling') label = '坠落';
    this.el.chargeLabel.textContent = label;

    const aim = game.getAimInfo();
    if (cfg.ASSIST && aim && game.state !== 'airborne') {
      const pMin = powerAt(aim.tMin, cfg);
      const pMax = powerAt(aim.tMax, cfg);
      this.el.chargePerfect.style.left = `${Math.max(0, pMin * 100)}%`;
      this.el.chargePerfect.style.width = `${Math.max(0, (pMax - pMin) * 100)}%`;
      this.el.chargePerfect.style.display = 'block';
    } else {
      this.el.chargePerfect.style.display = 'none';
    }

    // 调试器
    if (cfg.DEBUG) {
      const lines = [];
      const band = game.gen.layers[game.current - 1].band;
      lines.push(`层 ${game.layers} · ${planet.name} · ${band.id} · PB×${band.perfectMul}`);
      if (aim) {
        lines.push(`目标 gap ${aim.gap.toFixed(1)}px · 宽 ${aim.width.toFixed(1)} · 半宽 ${aim.hw.toFixed(1)}`);
        lines.push(`Perfect ±${aim.pb.toFixed(1)}px → t ${aim.tMin.toFixed(0)}–${aim.tMax.toFixed(0)}ms`);
      }
      lines.push(`状态 ${game.state} · 蓄力 ${Math.round(game.chargeMs)}ms · p ${game.chargePower().toFixed(3)}`);
      if (aim) {
        const tAir = cfg.T_AIR_MS * aim.airtimeMul;
        const dNow = distanceAt(game.chargeMs, cfg, aim.airtimeMul);
        lines.push(`vx ${(cfg.VX_MIN + (cfg.VX_MAX - cfg.VX_MIN) * game.chargePower()).toFixed(0)} px/s · D ${dNow.toFixed(1)}px · T_air ${tAir.toFixed(0)}ms`);
      }
      if (game.lastTier) {
        const sign = game.lastErr >= 0 ? '+' : '';
        lines.push(`上次 err ${sign}${game.lastErr.toFixed(1)}px · ${TIER_LABEL[game.lastTier]} · D ${game.lastD.toFixed(1)}`);
      } else {
        lines.push('上次 —');
      }
      if (game.fragile) {
        lines.push(`易碎剩余 ${Math.max(0, game.fragile.deadline - now).toFixed(0)}ms（${cfg.FRAGILE_DELAY_MS}ms 碎裂）`);
      } else {
        lines.push('易碎 —');
      }
      lines.push(`seed ${seedHex(game.seed)}`);
      const text = lines.join('\n');
      if (text !== this.lastDebug) {
        this.el.debug.textContent = text;
        this.lastDebug = text;
      }
    }
  }

  /* ---------------- 提示 ---------------- */

  toast(text) {
    const el = this.el.toast;
    el.textContent = text;
    el.classList.remove('hidden');
    el.classList.remove('hide');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      el.classList.add('hide');
      this.toastTimer = setTimeout(() => el.classList.add('hidden'), 320);
    }, 1150);
  }

  /* ---------------- 最高分 ---------------- */

  _bestKey(mode) {
    return `hopW1.best.${mode}`;
  }

  _loadBest(mode) {
    try {
      return Number(localStorage.getItem(this._bestKey(mode)) || 0) || 0;
    } catch (e) {
      return 0;
    }
  }

  _saveBest(mode, score) {
    try {
      localStorage.setItem(this._bestKey(mode), String(score));
    } catch (e) { /* 隐私模式忽略 */ }
  }

  _renderBestLine() {
    const endless = this._loadBest('endless');
    const daily = this._loadBest('daily');
    this.el.bestLine.textContent = `无尽最高 ${endless} · 今日挑战最高 ${daily}`;
  }
}
