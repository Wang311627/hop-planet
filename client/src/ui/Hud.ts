/**
 * 基础 UI（DOM 版 HUD）
 *
 * 对应技术方案 §3 的 UILayer：HUD(分数/层数/连击/金币) + ChargeBar + JudgeTips
 * + ReviveDialog(本版未接广告，先不弹) + ResultDialog。
 * 迁移 Cocos 时本文件整体由 UIManager 替换，业务数据仍来自 SessionSnapshot。
 */

import type { JudgeOutput } from '../core/judge';
import type { Tables } from '../core/tables';
import type { Layer, SessionSnapshot } from '../core/types';
import type { GameSession, RunResult } from '../game/GameSession';
import { seedHex } from '../core/rng';

const TIER_LABEL: Record<string, string> = {
  PERFECT: 'Perfect',
  SAFE: '稳',
  RISKY: '险！',
  SNAPPED: '吸附',
  MISS: '落空',
};

export interface HudCallbacks {
  onStart: () => void;
  onRestart: () => void;
  onPause: () => void;
  onResume: () => void;
  onHome: () => void;
  /** 复活弹窗：看广告（Mock）/ 放弃 */
  onRevive: () => void;
  onReviveSkip: () => void;
  onToggleSound: () => void;
}

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`缺少 DOM 节点 #${id}`);
  return node as T;
}

export class Hud {
  private scoreEl = el('score');
  private layerEl = el('layer');
  private planetEl = el('planet');
  private comboEl = el('combo');
  private dotsEl = el('combo-dots');
  private coinEl = el('coin');
  private chargeFill = el('charge-fill');
  private perfectZone = el('perfect-zone');
  private fragileEl = el('fragile');
  private tipEl = el('judge-tip');
  private toastEl = el('toast');
  private debugEl = el('debug');

  private startOverlay = el('overlay-start');
  private pauseOverlay = el('overlay-pause');
  private resultOverlay = el('overlay-result');
  private reviveOverlay = el('overlay-revive');
  private soundBtn = el('btn-sound');

  private dots: HTMLElement[] = [];
  private tipTimer = 0;
  private toastTimer = 0;
  private lastJudge: { tier: string; errQ: number } | null = null;
  private debugOn = false;

  constructor(
    private readonly tables: Tables,
    private readonly cb: HudCallbacks,
  ) {
    for (let i = 0; i < 8; i++) {
      const d = document.createElement('i');
      this.dotsEl.appendChild(d);
      this.dots.push(d);
    }
    el('btn-start').addEventListener('click', () => this.cb.onStart());
    el('btn-pause').addEventListener('click', () => this.cb.onPause());
    el('btn-resume').addEventListener('click', () => this.cb.onResume());
    el('btn-restart').addEventListener('click', () => this.cb.onRestart());
    el('btn-home').addEventListener('click', () => this.cb.onHome());
    el('btn-again').addEventListener('click', () => this.cb.onRestart());
    el('btn-result-home').addEventListener('click', () => this.cb.onHome());
    el('btn-revive').addEventListener('click', () => this.cb.onRevive());
    el('btn-revive-skip').addEventListener('click', () => this.cb.onReviveSkip());
    this.soundBtn.addEventListener('click', () => this.cb.onToggleSound());
  }

  toggleDebug(): void {
    this.debugOn = !this.debugOn;
    this.debugEl.classList.toggle('hidden', !this.debugOn);
  }

  showStart(seed: number, dateKey: string): void {
    el('start-seed').textContent = `seed ${seedHex(seed)} · ${dateKey}${''}`;
    this.startOverlay.classList.remove('hidden');
    this.pauseOverlay.classList.add('hidden');
    this.resultOverlay.classList.add('hidden');
  }

  hideStart(): void {
    this.startOverlay.classList.add('hidden');
  }

  showPause(): void {
    this.pauseOverlay.classList.remove('hidden');
  }

  hidePause(): void {
    this.pauseOverlay.classList.add('hidden');
  }

  /** 复活弹窗（W3 门槛：分数 ≥ 个人最高 80%，由 core/revive 判定） */
  showRevive(score: number, layers: number, best: number): void {
    el('revive-score').textContent = String(score);
    el('revive-layer').textContent = String(layers);
    el('revive-best').textContent = String(best);
    this.reviveOverlay.classList.remove('hidden');
  }

  setReviveCountdown(seconds: number): void {
    el('revive-count').textContent = `${Math.max(0, seconds)}s 后自动放弃`;
  }

  hideRevive(): void {
    this.reviveOverlay.classList.add('hidden');
  }

  setSoundOn(on: boolean): void {
    this.soundBtn.textContent = on ? '♪' : '×';
    this.soundBtn.classList.toggle('muted', !on);
    this.soundBtn.setAttribute('aria-label', on ? '音效已开' : '音效已关');
  }

  showResult(result: RunResult, best: number, isNewBest: boolean): void {
    el('result-score').textContent = String(result.score);
    el('result-layers').textContent = String(result.layers);
    el('result-perfect').textContent = String(result.perfects);
    el('result-combo').textContent = String(result.maxCombo);
    el('result-coin').textContent = `◈ ${result.coin}`;
    el('result-time').textContent = `${(result.durationMs / 1000).toFixed(1)}s`;
    el('result-best').textContent = isNewBest ? '新纪录！' : `最高 ${best}`;
    el('result-cause').textContent =
      result.cause === 'fragile_timeout' ? '易碎平台没来得及起跳' : '跳空了';
    el('result-note').textContent = result.revived ? '本局已使用 1 次复活（连击已归 1）' : '';
    this.resultOverlay.classList.remove('hidden');
  }

  hideResult(): void {
    this.resultOverlay.classList.add('hidden');
  }

  flashJudge(res: JudgeOutput, layer: Layer): void {
    this.lastJudge = { tier: res.type, errQ: res.errQ };
    this.tipEl.textContent = TIER_LABEL[res.type] ?? res.type;
    this.tipEl.className = `judge-tip tier-${res.type.toLowerCase()}`;
    void this.tipEl.offsetWidth; // 重启动画
    this.tipEl.classList.add('show');
    window.clearTimeout(this.tipTimer);
    this.tipTimer = window.setTimeout(() => this.tipEl.classList.remove('show'), 620);

    if (res.type === 'SNAPPED') this.toast('被吸回边缘');
    if (layer.type === 'fragile' && res.type !== 'MISS') this.toast('易碎平台！快跳');
  }

  toast(text: string): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), 900);
  }

  update(s: SessionSnapshot, session: GameSession): void {
    this.scoreEl.textContent = String(s.score);
    this.layerEl.textContent = `第 ${s.layer} 层`;
    this.planetEl.textContent = s.planetName;
    const planet = this.tables.planetFor(s.layer);
    this.planetEl.style.color = planet.themeColor;
    this.comboEl.textContent = `x${(session.score.multiplierMilli() / 1000).toFixed(1)}`;
    this.comboEl.style.color = s.combo >= 5 ? '#FFD75F' : '#e8f4ff';
    for (let i = 0; i < this.dots.length; i++) {
      this.dots[i].classList.toggle('on', i < Math.min(s.combo, 8));
    }
    this.coinEl.textContent = `◈ ${s.coin}`;

    const p = Math.max(0, Math.min(1, s.chargeP));
    this.chargeFill.style.width = `${p * 100}%`;
    this.chargeFill.classList.toggle('full', p >= 0.995);
    this.updatePerfectZone(session);

    if (s.fragileRemainMs !== null) {
      const delay = this.tables.platformType('fragile').paramA || this.tables.num('FRAGILE_DELAY_MS');
      const ratio = Math.max(0, Math.min(1, s.fragileRemainMs / delay));
      this.fragileEl.classList.remove('hidden');
      const bar = this.fragileEl.firstElementChild as HTMLElement;
      bar.style.width = `${ratio * 100}%`;
    } else {
      this.fragileEl.classList.add('hidden');
    }

    if (this.debugOn) this.renderDebug(s, session);
  }

  /** 蓄力条的 Perfect 区间刻度（由当前目标平台宽度与 band 反查） */
  private updatePerfectZone(session: GameSession): void {
    const next = session.nextLayer;
    if (!next) {
      this.perfectZone.style.width = '0%';
      return;
    }
    const planet = this.tables.planetFor(next.i);
    const pbQ = Math.round((this.tables.num('PERFECT_BAND_PX') * 1000 * next.perfectBandMulMilli) / 1000);
    const lo = session.chargeTable.chargeMsForDistanceQ(next.gapQ - pbQ, planet.airtimeMulMilli);
    const hi = session.chargeTable.chargeMsForDistanceQ(next.gapQ + pbQ, planet.airtimeMulMilli);
    const plo = session.chargeTable.powerMilli(lo) / 1000;
    const phi = session.chargeTable.powerMilli(hi) / 1000;
    this.perfectZone.style.left = `${Math.max(0, plo) * 100}%`;
    this.perfectZone.style.width = `${Math.max(1.5, (phi - plo) * 100)}%`;
  }

  private renderDebug(s: SessionSnapshot, session: GameSession): void {
    const next = session.nextLayer;
    const cur = session.currentLayer;
    const lines = [
      `seed      ${seedHex(session.seed)}`,
      `layer     ${s.layer}  band ${s.bandId}  ${s.planetId}`,
      `next      gap ${(next ? next.gapQ / 1000 : 0).toFixed(0)}px  w ${(next ? next.widthQ / 1000 : 0).toFixed(0)}px  ${next?.type ?? '-'}  dir ${next?.dirDeg ?? '-'}`,
      `cur       w ${(cur.widthQ / 1000).toFixed(0)}px  ${cur.type}`,
      `charge    ${s.chargeMs.toFixed(0)}ms  p ${(s.chargeP * 100).toFixed(0)}%`,
      `judge     ${this.lastJudge ? `${this.lastJudge.tier} err ${(this.lastJudge.errQ / 1000).toFixed(1)}px` : '-'}`,
      `combo     ${s.combo} (max ${s.maxCombo})  perfect ${s.perfects}`,
      `phase     ${s.phase}  run ${(s.runMs / 1000).toFixed(1)}s`,
    ];
    this.debugEl.textContent = lines.join('\n');
  }
}
