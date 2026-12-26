/**
 * DOM 界面层：开始页 / HUD / 蓄力条 / 参数面板 / 判定调试器 / 结算页
 * 所有数值都从 Game 的实时状态读取，不额外维护一份。
 */

import { DEFAULTS, COMBO_TABLE, COMBO_MILESTONES } from './config.js';
import { distanceAt, powerAt } from './charge.js';
import { TIER_LABEL } from './judge.js';
import { seedHex } from './rng.js';
import { pickTitle, pickComfort, pickQuips, drawCard } from './card.js';
import { Profile } from './profile.js';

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
  constructor({ cfg, profile, audio, dateKey, onStart, onRestart, onHome, onPause, onResume, onPauseRestart, onPauseQuit }) {
    this.cfg = cfg;
    this.profile = profile;
    this.audio = audio;
    this.dateKey = dateKey;
    this.onStart = onStart;
    this.onRestart = onRestart;
    this.onHome = onHome;
    this.onPause = onPause;
    this.onResume = onResume;
    this.onPauseRestart = onPauseRestart;
    this.onPauseQuit = onPauseQuit;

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

      dailyDate: $('daily-date'),
      dailyBest: $('daily-best'),
      dailyLeft: $('daily-left'),
      dailyCountdown: $('daily-countdown'),
      planets: $('planets'),
      pillSfx: $('pill-sfx'),
      pillDebug: $('pill-debug'),
      pillAssist: $('pill-assist'),

      btnPause: $('btn-pause'),
      hudNext: $('hud-next-milestone'),
      hudTarget: $('hud-target'),
      chargeHint: $('charge-hint'),
      resDaily: $('res-daily'),
      resAttr: $('res-attr'),
      resComfort: $('res-comfort'),
      resNext: $('res-next'),

      cardLayer: $('card-layer'),
      cardCanvas: $('card-canvas'),
      btnShare: $('btn-share'),
      cardShuffle: $('card-shuffle'),
      cardSave: $('card-save'),
      cardClose: $('card-close'),

      pause: $('pause'),
      pauseSub: $('pause-sub'),
      pauseResume: $('pause-resume'),
      pauseRestart: $('pause-restart'),
      pauseQuit: $('pause-quit'),

      guide: $('guide'),
      guideText: $('guide-text'),

      panel: $('panel'),
      panelBody: $('panel-body'),
      panelMask: $('panel-mask'),
      fab: $('panel-fab'),
      toast: $('toast'),
    };

    this.rows = [];
    this.lastDebug = '';
    this.toastTimer = 0;
    this.lastCountdown = '';
    this.lastResult = null;
    this.quips = [];
    this.quipIdx = 0;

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

    // 首页开关：音效 / 判定调试 / 辅助线
    this.el.pillSfx.addEventListener('click', () => {
      this.cfg.SFX = !this.cfg.SFX;
      if (this.profile) this.profile.sfx = this.cfg.SFX;
      if (this.audio) this.audio.setEnabled(this.cfg.SFX);
      this._renderPills();
      if (this.cfg.SFX) this.audio?.tap();
    });
    this.el.pillDebug.addEventListener('click', () => {
      this.cfg.DEBUG = !this.cfg.DEBUG;
      this._renderPills();
      this._applyVisibility();
    });
    this.el.pillAssist.addEventListener('click', () => {
      this.cfg.ASSIST = !this.cfg.ASSIST;
      this._renderPills();
    });

    // 暂停
    this.el.btnPause.addEventListener('click', () => this.onPause && this.onPause());
    this.el.pauseResume.addEventListener('click', () => {
      this.hidePause();
      this.onResume && this.onResume();
    });
    this.el.pauseRestart.addEventListener('click', () => {
      this.hidePause();
      this.onPauseRestart && this.onPauseRestart();
    });
    this.el.pauseQuit.addEventListener('click', () => {
      this.hidePause();
      this.onPauseQuit && this.onPauseQuit();
    });

    // 高光战绩卡
    this.el.btnShare.addEventListener('click', () => this.openCard());
    this.el.cardShuffle.addEventListener('click', () => {
      if (!this.quips.length) return;
      this.quipIdx = (this.quipIdx + 1) % this.quips.length;
      this._drawCardNow();
    });
    this.el.cardSave.addEventListener('click', () => this.saveCard());
    this.el.cardClose.addEventListener('click', () => {
      this.el.cardLayer.classList.add('hidden');
    });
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
    this.seed = seed;
    this.dateKey = dateKey;
    this.el.seedLine.textContent = `seed ${seedHex(seed)} · ALGO v${this.cfg.ALGO_VER} · 00:00 换种子`;
    this.el.dailyDate.textContent = dateKey;
    this._renderHomeMeta();
  }

  /** 首页：今日星球卡 + 星球点亮 + 开关状态 */
  _renderHomeMeta() {
    if (!this.profile) return;
    this.el.dailyBest.textContent = String(this.profile.bestDaily);
    const left = this.profile.dailyLeft();
    this.el.dailyLeft.textContent = left > 0 ? String(left) : '0（不限）';
    this.el.dailyCountdown.textContent = Profile.countdownToNextDay();
    this._renderPills();
    this._renderPlanets();
  }

  _renderPills() {
    const set = (el, on, label) => {
      el.textContent = `${label} ${on ? '开' : '关'}`;
      el.classList.toggle('on', on);
    };
    set(this.el.pillSfx, this.cfg.SFX, '音效');
    set(this.el.pillDebug, this.cfg.DEBUG, '判定调试');
    set(this.el.pillAssist, this.cfg.ASSIST, '辅助线');
  }

  _renderPlanets() {
    if (!this.profile) return;
    const list = this.profile.planets();
    const reached = this.profile.bestLayers;
    this.el.planets.innerHTML = list.map((p) => `
      <div class="planet-chip${p.lit ? ' lit' : ''}" style="color:${p.lit ? p.color : ''}">
        <span class="dot" style="${p.lit ? `background:${p.color}` : ''}"></span>
        <span>${p.name.replace('星', '')}</span>
        <span style="opacity:.7">${p.lit ? '已点亮' : `${p.from}层`}</span>
      </div>`).join('');
    this.el.planets.title = `最高到达第 ${reached} 层`;
  }

  showStart() {
    this.el.start.classList.remove('hidden');
    this.el.result.classList.add('hidden');
    this.el.hud.classList.add('hidden');
    this.el.chargeWrap.classList.add('hidden');
    this.el.debug.classList.add('hidden');
    this.el.fab.classList.add('hidden');
    this.el.guide.classList.add('hidden');
    this.el.cardLayer.classList.add('hidden');
    this.closePanel();
    this._renderBestLine();
    this._renderHomeMeta();
  }

  showPlaying(mode, seed) {
    this.el.start.classList.add('hidden');
    this.el.result.classList.add('hidden');
    this.el.hud.classList.remove('hidden');
    this.el.chargeWrap.classList.remove('hidden');
    this.el.seed.textContent = seedHex(seed);
    this.el.fab.classList.remove('hidden');
    this.el.debug.classList.toggle('hidden', !this.cfg.DEBUG);
    this.el.pause.classList.add('hidden');
    this.el.cardLayer.classList.add('hidden');
    // 新手引导：未完成引导时，前 3 层给动作提示
    this.el.guide.classList.toggle('hidden', !this._needGuide());
    this.closePanel();
    this.lastDebug = '';
  }

  /** 是否需要显示新手引导 */
  _needGuide() {
    return !!this.profile && !this.profile.data.guideDone;
  }

  showResult(r) {
    this.el.hud.classList.add('hidden');
    this.el.chargeWrap.classList.add('hidden');
    this.el.debug.classList.add('hidden');
    this.el.fab.classList.add('hidden');
    this.el.guide.classList.add('hidden');
    this.el.cardLayer.classList.add('hidden');

    const score = r.score;
    const prevBest = this._loadBest(r.mode);
    const isBest = score > prevBest;
    if (isBest) this._saveBest(r.mode, score);
    const prevDailyBest = this.profile ? this.profile.bestDaily : 0;
    if (this.profile) this.profile.record(r);
    this.lastResult = { ...r, isBest };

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

    // 失败归因（规划 §4.3）：先说清楚"为什么死"，再给鼓励
    this.el.resAttr.innerHTML = this._attrText(r);
    this.el.resComfort.textContent = pickComfort(r);
    this.el.resNext.textContent = r.nextMilestone
      ? `距下一个连击里程碑（${r.nextMilestone.next} 连）还差 ${r.nextMilestone.need} 个 Perfect`
      : `已拿下最高里程碑 ${COMBO_MILESTONES[COMBO_MILESTONES.length - 1]} 连`;

    // 每日挑战：结算给出"与今日最佳的关系"，并把再来一次做成主入口（规划 §4.4）
    const again = document.getElementById('btn-again');
    if (r.mode === 'daily' && this.profile) {
      const best = this.profile.bestDaily;      // 已含本局
      const prev = prevDailyBest;
      const left = this.profile.dailyLeft();
      if (prev > 0 && r.score > prev) {
        this.el.resDaily.textContent = `超过之前的今日最佳 ${prev} 分，新的今日最佳 ${best} 分`;
        this.el.resDaily.classList.add('beat');
      } else if (prev > 0) {
        this.el.resDaily.textContent = `距今日最佳还差 ${prev - r.score + 1} 分`;
        this.el.resDaily.classList.remove('beat');
      } else {
        this.el.resDaily.textContent = '今天的第一个成绩，已记为今日最佳';
        this.el.resDaily.classList.add('beat');
      }
      again.textContent = left > 0 ? `再来一次（今日剩余 ${left} 次）` : '再来一次（免费次数已用完）';
    } else {
      this.el.resDaily.textContent = '';
      this.el.resDaily.classList.remove('beat');
      again.textContent = '再来一局';
    }

    this.el.result.classList.remove('hidden');
    this._renderBestLine();
    this._renderHomeMeta();

    // 高光卡文案候选
    this.quips = pickQuips(r, this.profile ? this.profile.bestLayers : 0);
    this.quipIdx = 0;
  }

  /** 归因文案 */
  _attrText(r) {
    const m = r.missInfo;
    if (!m) return '';
    if (m.kind === 'fragile_timeout') {
      const need = Math.round(m.nextGap || 0);
      return `<span class="k">死因</span> 易碎平台碎裂 <b>${m.limitMs}ms</b> 内没起跳<br>`
        + `<span class="k">下一跳</span> gap ${need}px，约需 ${Math.round(this._needMs(need))}ms 蓄力 + 150ms 反应`;
    }
    const sign = m.err >= 0 ? '+' : '';
    const overTxt = m.overPx <= 0.5
      ? '落点压在平台边缘外一点点'
      : `落到平台外 <b>${m.overPx.toFixed(1)}px</b>`;
    return `<span class="k">落点偏差</span> <b>${sign}${m.err.toFixed(1)}px</b>（平台半宽 ${m.hw.toFixed(0)}px）<br>`
      + `<span class="k">判定</span> ${overTxt} · 本跳蓄力 <b>${Math.round(m.tUsed)}ms</b>`;
  }

  _needMs(gapPx) {
    // 粗略反解：用当前模型估算蓄力时长（仅用于文案，不参与判定）
    const seconds = this.cfg.T_AIR_MS / 1000;
    const vNeed = gapPx / seconds;
    const p = Math.max(0, Math.min(1, (vNeed - this.cfg.VX_MIN) / (this.cfg.VX_MAX - this.cfg.VX_MIN)));
    return this.cfg.T_MAX_CHARGE_MS * Math.pow(p, 1 / this.cfg.CHARGE_CURVE_EXP);
  }

  /* ---------------- 暂停 ---------------- */

  showPause(show) {
    this.el.pause.classList.toggle('hidden', !show);
    this.el.fab.classList.toggle('hidden', show);
    if (show) this.el.guide.classList.add('hidden');
    if (show) {
      const g = this._game;
      if (g) {
        this.el.pauseSub.textContent = `第 ${g.layers} 层 · ${g.score} 分 · 切后台会自动暂停`;
      }
    }
  }

  hidePause() {
    this.el.pause.classList.add('hidden');
    if (this._game) this.el.fab.classList.remove('hidden');
  }

  /* ---------------- 高光战绩卡 ---------------- */

  openCard() {
    const r = this.lastResult;
    if (!r) return;
    this.el.cardLayer.classList.remove('hidden');
    this._drawCardNow();
    if (this.audio) this.audio.tap();
  }

  _drawCardNow() {
    const r = this.lastResult;
    if (!r) return;
    drawCard(this.el.cardCanvas, {
      score: r.score,
      layers: r.layers,
      perfects: r.perfects,
      combo: r.combo,
      maxMult: r.maxMult,
      planetName: r.planetName || '苔原星',
      theme: r.planetColor || '#3FBF8F',
      modeLabel: r.mode === 'daily' ? '今日挑战' : '无尽模式',
      dateKey: this.dateKey,
      seedHex: seedHex(r.seed),
      algoVer: this.cfg.ALGO_VER,
      isBest: !!r.isBest,
      quip: this.quips[this.quipIdx] || '每日同种子，同一天全服一张图',
      title: pickTitle(r),
    });
  }

  saveCard() {
    try {
      const url = this.el.cardCanvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `hop-planet-${this.dateKey}-${this.lastResult?.score ?? 0}.png`;
      a.click();
      this.toast('战绩卡已保存为 PNG');
    } catch (e) {
      this.toast('保存失败，可长按图片另存');
    }
  }

  /* ---------------- 每帧刷新 ---------------- */

  tick(game, now) {
    if (!game) return;
    this._game = game;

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

    // 距下一个连击里程碑（把"下一局目标"前置到对局内，规划 §4.2）
    const nm = game.nextMilestone();
    this.el.hudNext.textContent = nm ? `再 ${nm.need} 个 Perfect → ${nm.next} 连` : '';

    // 每日挑战：把"超过今日最佳"做成对局内可见目标（规划 §4.4）
    if (game.mode === 'daily' && this.profile) {
      const best = this.profile.bestDaily;
      if (best <= 0) {
        this.el.hudTarget.textContent = '今日最佳：等你创造';
        this.el.hudTarget.classList.remove('beat');
      } else if (game.score > best) {
        this.el.hudTarget.textContent = `已超过今日最佳 +${game.score - best}`;
        this.el.hudTarget.classList.add('beat');
      } else {
        this.el.hudTarget.textContent = `今日最佳 ${best} · 还差 ${best - game.score + 1} 分`;
        this.el.hudTarget.classList.remove('beat');
      }
    } else {
      this.el.hudTarget.textContent = '';
      this.el.hudTarget.classList.remove('beat');
    }

    // 新手期（前三局）：直接给"建议松手毫秒"，降低首局学习成本（规划 §4.1）
    const novice = !!this.profile && this.profile.data.runs < 3;
    const aimNow = game.getAimInfo();
    if (novice && aimNow && game.state !== 'airborne' && game.state !== 'falling') {
      if (game.state === 'charging') {
        const diff = Math.round(game.chargeMs - aimNow.tNeed);
        this.el.chargeHint.textContent = diff >= 0
          ? `已超出完美点 +${diff}ms`
          : `再按 ${-diff}ms 到完美点`;
        this.el.chargeHint.classList.toggle('warn', Math.abs(diff) > 120);
      } else {
        this.el.chargeHint.textContent = `建议松手 ≈ ${Math.round(aimNow.tNeed)}ms（完美 ±${Math.round(aimNow.tMax - aimNow.tMin)}ms 内）`;
        this.el.chargeHint.classList.remove('warn');
      }
    } else {
      this.el.chargeHint.textContent = '';
    }

    // 新手引导：第 1-3 层给动作提示，首次 Perfect 后收起（规划 §4.1）
    if (this._needGuide()) {
      const show = game.layers <= 3 && game.state !== 'falling' && game.state !== 'over';
      this.el.guide.classList.toggle('hidden', !show);
      if (show) {
        this.el.guideText.textContent = game.state === 'charging'
          ? `蓄力 ${Math.round(game.chargeMs)}ms · 松手起跳`
          : '按住屏幕蓄力，松手起跳';
      }
      if (game.perfects > 0) {
        this.profile.markGuideDone();
        this.el.guide.classList.add('hidden');
        this.toast('Perfect！这就是完美落点');
      }
    } else {
      this.el.guide.classList.add('hidden');
    }

    // 明日种子倒计时（1 秒粒度，避免每帧写 DOM）
    const cd = Profile.countdownToNextDay();
    if (cd !== this.lastCountdown) {
      this.lastCountdown = cd;
      this.el.dailyCountdown.textContent = cd;
    }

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
