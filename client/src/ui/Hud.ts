/**
 * 基础 UI（DOM 版 HUD）
 *
 * 对应技术方案 §3 的 UILayer：HUD + ChargeBar + JudgeTips + ReviveDialog + ResultDialog。
 * W3b 按《用户喜爱度功能规划》补齐：今日星球卡、6 星球点亮、新手引导、连击里程碑、
 * 失败归因、高光战绩卡、暂停信息、本地开关。迁移 Cocos 时整体由 UIManager 替换。
 */

import type { JudgeOutput } from '../core/judge';
import type { Tables } from '../core/tables';
import type { Layer, SessionSnapshot } from '../core/types';
import type { GameSession, RunResult } from '../game/GameSession';
import { nextMilestone } from '../core/milestones';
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
  onToggleHaptic: () => void;
  /** 高光战绩卡 */
  onShareCard: () => void;
  onShuffleQuip: () => void;
  onSaveCard: () => void;
  onCloseCard: () => void;
  /** W5：结算双倍金币 / 首页挑战次数 +1 / 商店 / 排行榜 */
  onDouble: () => void;
  onAdRetry: () => void;
  onOpenShop: () => void;
  onOpenRank: () => void;
  /** W5b：今日次数用完弹窗 */
  onExtraAttempt: () => void;
  onDismissNoDaily: () => void;
}

export interface HomeMeta {
  dateKey: string;
  seedHex: string;
  best: number;
  left: number;
  countdown: string;
  bestLayers: number;
  bestCombo: number;
  runs: number;
  planets: { name: string; from: number; color: string; lit: boolean }[];
}

export interface ResultExtras {
  /** 已转义的本地 HTML（归因文案） */
  attrHtml: string;
  comfort: string;
  nextText: string;
  dailyText: string;
  dailyBeat: boolean;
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
  private nextEl = el('hud-next');
  private chargeHintEl = el('charge-hint');

  private startOverlay = el('overlay-start');
  private pauseOverlay = el('overlay-pause');
  private resultOverlay = el('overlay-result');
  private reviveOverlay = el('overlay-revive');
  private cardOverlay = el('overlay-card');
  private soundBtn = el('btn-sound');
  private pillSfx = el('pill-sfx');
  private pillHaptic = el('pill-haptic');

  private guideEl = el('guide');
  private guideTextEl = el('guide-text');
  private milestoneEl = el('milestone');
  private cardCanvas = el<HTMLCanvasElement>('card-canvas');

  private dots: HTMLElement[] = [];
  private tipTimer = 0;
  private toastTimer = 0;
  private milestoneTimer = 0;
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
    el('btn-share').addEventListener('click', () => this.cb.onShareCard());
    el('btn-card-shuffle').addEventListener('click', () => this.cb.onShuffleQuip());
    el('btn-card-save').addEventListener('click', () => this.cb.onSaveCard());
    el('btn-card-close').addEventListener('click', () => this.cb.onCloseCard());
    el('btn-double').addEventListener('click', () => this.cb.onDouble());
    el('btn-ad-retry').addEventListener('click', () => this.cb.onAdRetry());
    el('btn-shop').addEventListener('click', () => this.cb.onOpenShop());
    el('btn-rank').addEventListener('click', () => this.cb.onOpenRank());
    el('btn-nodaily-extra').addEventListener('click', () => this.cb.onExtraAttempt());
    el('btn-nodaily-close').addEventListener('click', () => this.cb.onDismissNoDaily());
    this.soundBtn.addEventListener('click', () => this.cb.onToggleSound());
    this.pillSfx.addEventListener('click', () => this.cb.onToggleSound());
    this.pillHaptic.addEventListener('click', () => this.cb.onToggleHaptic());
  }

  toggleDebug(): void {
    this.debugOn = !this.debugOn;
    this.debugEl.classList.toggle('hidden', !this.debugOn);
  }

  showStart(seed: number, dateKey: string): void {
    el('start-seed').textContent = `seed ${seedHex(seed)} · ${dateKey}`;
    this.startOverlay.classList.remove('hidden');
    this.pauseOverlay.classList.add('hidden');
    this.resultOverlay.classList.add('hidden');
    this.reviveOverlay.classList.add('hidden');
    this.cardOverlay.classList.add('hidden');
    this.guideEl.classList.add('hidden');
    this.milestoneEl.classList.add('hidden');
  }

  /** 首页信息：今日星球卡 + 6 星球点亮 + 个人纪录 */
  setHomeMeta(m: HomeMeta): void {
    el('daily-date').textContent = m.dateKey;
    el('daily-best').textContent = String(m.best);
    el('daily-left').textContent = String(m.left);
    el('daily-countdown').textContent = m.countdown;
    el('best-line').textContent =
      m.runs > 0
        ? `最高 ${m.best} 分 · 最远 ${m.bestLayers} 层 · 最高 ${m.bestCombo} 连 · 已玩 ${m.runs} 局`
        : '第一局会记录在这里';
    el('planets').innerHTML = m.planets
      .map(
        (p) => `
        <div class="planet-item${p.lit ? ' lit' : ''}">
          <span class="dot"${p.lit ? ` style="background:${p.color}"` : ''}></span>
          <span class="pname">${p.name.replace('星', '')}</span>
          <span class="pstate">${p.lit ? '已点亮' : `${p.from}层`}</span>
        </div>`,
      )
      .join('');
  }

  setCountdown(text: string): void {
    el('daily-countdown').textContent = text;
  }

  /** 首页金币（服务端权威余额的展示缓存） */
  setHomeCoin(coin: number): void {
    el('home-coin').textContent = `◈ ${coin}`;
  }

  /** 挑战次数 +1 入口：仅在剩余 0 次时出现；文案随广告开关切换 */
  setAdRetry(visible: boolean, label: string): void {
    const btn = el('btn-ad-retry');
    btn.textContent = label;
    btn.classList.toggle('hidden', !visible);
  }

  /** 结算页双倍金币按钮状态 */
  setDoubleState(text: string, enabled: boolean): void {
    const btn = el<HTMLButtonElement>('btn-double');
    btn.disabled = !enabled;
    btn.classList.toggle('hidden', !enabled && !text);
    el('result-double').textContent = text;
  }

  hideStart(): void {
    this.startOverlay.classList.add('hidden');
  }

  /**
   * 今日挑战次数用完弹窗（W5b）：
   * 明确告知「每天 3 次」与「可加 1 次（免费 1 次/日，或 100 金币）」，
   * 并给两个出口：加 1 次 / 明天再来。
   */
  showNoDaily(limit: number, used: number): void {
    const body = el('nodaily-body');
    body.textContent =
      `每天 ${limit} 次挑战机会（今日已用 ${used} 次）。` +
      '可加 1 次：今日免费 1 次，之后 ◈100 金币（每日最多加 2 次）。';
    this.setNoDailyTip('');
    this.setNoDailyBusy(false);
    el('overlay-nodaily').classList.remove('hidden');
  }

  hideNoDaily(): void {
    el('overlay-nodaily').classList.add('hidden');
    this.setNoDailyBusy(false);
  }

  get noDailyOpen(): boolean {
    return !el('overlay-nodaily').classList.contains('hidden');
  }

  /** 弹窗内错误提示（金币不足 / 加次数已用尽），不要静默失败 */
  setNoDailyTip(text: string): void {
    const tip = el('nodaily-tip');
    tip.textContent = text;
    tip.classList.toggle('hidden', text.length === 0);
  }

  setNoDailyBusy(busy: boolean): void {
    const btn = el<HTMLButtonElement>('btn-nodaily-extra');
    btn.disabled = busy;
    btn.textContent = busy ? '处理中…' : '加 1 次';
  }

  showPause(sub: string): void {
    el('pause-sub').textContent = sub;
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
    this.pillSfx.textContent = `音效 ${on ? '开' : '关'}`;
    this.pillSfx.classList.toggle('on', on);
  }

  setHapticOn(on: boolean): void {
    this.pillHaptic.textContent = `震动 ${on ? '开' : '关'}`;
    this.pillHaptic.classList.toggle('on', on);
  }

  /** 新手引导（规划 §4.1：只教"按住-松手"一个动作） */
  showGuide(text: string): void {
    if (this.guideTextEl.textContent !== text) this.guideTextEl.textContent = text;
    this.guideEl.classList.remove('hidden');
  }

  hideGuide(): void {
    this.guideEl.classList.add('hidden');
  }

  /** 蓄力条上方的提示：新手期给建议毫秒，其余时候给状态文案 */
  setChargeHint(text: string, warn = false): void {
    if (this.chargeHintEl.textContent !== text) this.chargeHintEl.textContent = text;
    this.chargeHintEl.classList.toggle('warn', warn);
  }

  /** 连击里程碑大字（规划 §4.2：5/10/20/30/50 连） */
  showMilestone(combo: number, multText: string): void {
    el('ms-combo').textContent = String(combo);
    el('ms-mult').textContent = multText;
    this.milestoneEl.classList.remove('hidden', 'show');
    void this.milestoneEl.offsetWidth;
    this.milestoneEl.classList.add('show');
    window.clearTimeout(this.milestoneTimer);
    this.milestoneTimer = window.setTimeout(() => this.milestoneEl.classList.add('hidden'), 1100);
  }

  showResult(result: RunResult, best: number, isNewBest: boolean, extras?: ResultExtras): void {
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
    el('result-attr').innerHTML = extras?.attrHtml ?? '';
    el('result-comfort').textContent = extras?.comfort ?? '';
    el('result-next').textContent = extras?.nextText ?? '';
    el('result-daily').textContent = extras?.dailyText ?? '';
    el('result-daily').classList.toggle('beat', !!extras?.dailyBeat);
    this.guideEl.classList.add('hidden');
    this.milestoneEl.classList.add('hidden');
    this.resultOverlay.classList.remove('hidden');
  }

  hideResult(): void {
    this.resultOverlay.classList.add('hidden');
  }

  showCard(): void {
    this.cardOverlay.classList.remove('hidden');
  }

  hideCard(): void {
    this.cardOverlay.classList.add('hidden');
  }

  getCardCanvas(): HTMLCanvasElement {
    return this.cardCanvas;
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

    // 把"下一局目标"前置到对局内（规划 §4.2）
    const nm = nextMilestone(s.combo);
    this.nextEl.textContent = nm ? `再 ${nm.need} 个 Perfect → ${nm.next} 连` : '已达最高里程碑 50 连';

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
