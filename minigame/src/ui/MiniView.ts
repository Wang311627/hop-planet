/**
 * 小游戏 Canvas 版视图（W7）
 *
 * 实现 AppView：首页 / 对局 HUD / 暂停 / 结算 / 复活 / 次数弹窗 / 商店 / 成就 / 排行榜 /
 * 战绩卡，全部用 Canvas 2D 绘制，不依赖 document / window / DOM 事件。
 *
 * 交互：触摸坐标由入口转交（wx.onTouchStart/Move/End），命中与滚动在 ui/kit.ts。
 */

import type { AppView, HomeMeta, ResultExtras, ShopView } from '../../../client/src/app/AppView';
import type { JudgeOutput } from '../../../client/src/core/judge';
import type { Layer, SessionSnapshot } from '../../../client/src/core/types';
import type { GameSession, RunResult } from '../../../client/src/game/GameSession';
import type { RankEntry } from '../../../client/src/platform/IPlatform';
import type { Tables } from '../../../client/src/core/tables';
import { nextMilestone } from '../../../client/src/core/milestones';
import { nowMs } from '../../../client/src/core/env';
import { legalBlocks, LEGAL_TITLES, PRIVACY_BRIEF, type LegalDocKey } from '../../../client/src/legal/content';
import type { LegalBlock } from '../../../client/src/legal/markdown';
import { UI, type Rect } from './kit';
import { COLOR, TIER_COLOR, TIER_LABEL } from './theme';

interface WxCanvasLike {
  width: number;
  height: number;
  getContext(type: '2d'): CanvasRenderingContext2D;
}

interface WxLike {
  canvasToTempFilePath?(opts: {
    canvas: unknown;
    success?: (res: { tempFilePath: string }) => void;
    fail?: (err: unknown) => void;
  }): void;
  saveImageToPhotosAlbum?(opts: { filePath: string; success?: () => void; fail?: (err: unknown) => void }): void;
}

const fmt = (v: number): string => String(Math.round(v));

export class MiniView implements AppView {
  private readonly ui = new UI();
  private ctx: CanvasRenderingContext2D | null = null;
  private vw = 375;
  private vh = 667;
  private dpr = 1;

  private tables: Tables;
  private wx: WxLike | null;
  private cardCanvas: WxCanvasLike;

  // —— 首页状态 ——
  private startVisible = true;
  private home: HomeMeta | null = null;
  private homeCoin = 0;
  private seed = 0;
  private dateKey = '';
  private adRetryVisible = false;
  private adRetryLabel = '';
  private countdown = '--:--:--';
  private entryShop = true;
  private entryRank = true;
  private sfxOn = true;
  private hapticOn = true;

  // —— 对局状态 ——
  private snapshot: SessionSnapshot | null = null;
  private session: GameSession | null = null;
  private hint = '按住蓄力 · 松手起跳';
  private hintWarn = false;
  private guide: string | null = null;
  private toastText = '';
  private toastUntil = 0;
  private judgeText = '';
  private judgeTier = 'SAFE';
  private judgeUntil = 0;
  private milestone: { combo: number; mult: string; until: number } | null = null;

  // —— 弹层状态 ——
  private pauseOpen = false;
  private pauseSub = '';
  private resultOpen = false;
  private resultData: { result: RunResult; best: number; isNewBest: boolean; extras?: ResultExtras } | null = null;
  private doubleText = '';
  private doubleEnabled = false;
  private reviveOpen = false;
  private reviveData = { score: 0, layers: 0, best: 0, countdown: 3 };
  private noDailyOpen = false;
  private noDailyData = { limit: 3, used: 3, tip: '', busy: false };
  private cardOpen = false;

  // —— 隐私授权 / 法务文档（W7c） ——
  private privacyOpen = false;
  /** 首次启动只画隐私层（未同意前不渲染首页，避免看起来已进入游戏） */
  private privacyOnly = false;
  private privacyReadOnly = false;
  private privacyDoc: LegalDocKey | null = null;
  private privacyTip = '';
  private privacyBlocks: LegalBlock[] = [];

  // —— 商店 / 榜单 ——
  private shopOpenFlag = false;
  private shopView: ShopView | null = null;
  private shopSub = '分包：未加载';
  private rankOpenFlag = false;
  private rankTab: 'friend' | 'daily' = 'daily';
  private rankEntries: RankEntry[] = [];
  private rankVer = '';
  private rankNote = '';

  private adEnabled = false;

  constructor(tables: Tables, cardCanvas: WxCanvasLike, wx: WxLike | null) {
    this.tables = tables;
    this.cardCanvas = cardCanvas;
    this.wx = wx;
    // 所有命中区点击统一出声（具体按钮回调仍各自执行）
    this.ui.onAnyTap = () => this.onUiTap();
  }

  // —— 入口注入 ——

  setContext(ctx: CanvasRenderingContext2D): void {
    this.ctx = ctx;
  }

  setViewport(w: number, h: number, top: number, bottom: number): void {
    this.vw = w;
    this.vh = h;
    this.ui.setSafeArea(top, bottom);
  }

  /** 画布按 DPR 放大，逻辑坐标统一用 CSS px（与 IsoRenderer.resize 一致） */
  setDpr(dpr: number): void {
    this.dpr = Math.max(1, dpr);
  }

  /** 广告开关（默认 false）：影响复活按钮文案，不改变发奖逻辑 */
  setAdEnabled(on: boolean): void {
    this.adEnabled = on;
  }

  // —— 隐私授权 / 法务文档 ——

  /** 首次启动：只渲染隐私层，同意后才进入正常界面 */
  setPrivacyOnly(on: boolean): void {
    this.privacyOnly = on;
  }

  get privacyVisible(): boolean {
    return this.privacyOpen;
  }

  showPrivacyGate(readOnly = false): void {
    this.privacyOpen = true;
    this.privacyReadOnly = readOnly;
    this.privacyDoc = null;
    this.privacyTip = '';
  }

  hidePrivacyGate(): void {
    this.privacyOpen = false;
    this.privacyDoc = null;
    this.privacyTip = '';
  }

  /** 打开文档；readOnly=true 表示从开始页/暂停页进入（显示「关闭」），false 表示授权层内（显示「返回」） */
  openPrivacyDoc(key: LegalDocKey, readOnly: boolean): void {
    this.privacyOpen = true;
    this.privacyReadOnly = readOnly;
    this.privacyDoc = key;
    this.privacyBlocks = legalBlocks(key);
    this.ui.resetScroll('privacy-doc');
  }

  setPrivacyTip(text: string): void {
    this.privacyTip = text;
  }

  // —— 触摸转发（返回 true = 被 UI 消费） ——

  onTouchStart(x: number, y: number): boolean {
    return this.ui.onTouchStart(x, y);
  }

  onTouchMove(x: number, y: number): boolean {
    return this.ui.onTouchMove(x, y);
  }

  onTouchEnd(x: number, y: number): boolean {
    return this.ui.onTouchEnd(x, y);
  }

  onTouchCancel(): void {
    this.ui.onTouchCancel();
  }

  // —— AppView：首页 ——

  showStart(seed: number, dateKey: string): void {
    this.seed = seed;
    this.dateKey = dateKey;
    this.startVisible = true;
  }

  hideStart(): void {
    this.startVisible = false;
  }

  setHomeMeta(meta: HomeMeta): void {
    this.home = meta;
    this.countdown = meta.countdown;
  }

  setHomeCoin(coin: number): void {
    this.homeCoin = coin;
  }

  setAdRetry(visible: boolean, label: string): void {
    this.adRetryVisible = visible;
    this.adRetryLabel = label;
  }

  setCountdown(text: string): void {
    this.countdown = text;
  }

  setEntryVisible(flags: { shop: boolean; rank: boolean }): void {
    this.entryShop = flags.shop;
    this.entryRank = flags.rank;
  }

  // —— AppView：次数弹窗 ——

  showNoDaily(limit: number, used: number): void {
    this.noDailyData = { limit, used, tip: '', busy: false };
    this.noDailyOpen = true;
  }

  hideNoDaily(): void {
    this.noDailyOpen = false;
    this.noDailyData.busy = false;
  }

  setNoDailyTip(text: string): void {
    this.noDailyData.tip = text;
  }

  setNoDailyBusy(busy: boolean): void {
    this.noDailyData.busy = busy;
  }

  // —— AppView：HUD ——

  flashJudge(res: JudgeOutput, layer: Layer): void {
    this.judgeText = TIER_LABEL[res.type] ?? res.type;
    this.judgeTier = res.type;
    this.judgeUntil = nowMs() + 620;
    if (res.type === 'SNAPPED') this.toast('被吸回边缘');
    if (layer.type === 'fragile' && res.type !== 'MISS') this.toast('易碎平台！快跳');
  }

  toast(text: string): void {
    this.toastText = text;
    this.toastUntil = nowMs() + 900;
  }

  showMilestone(combo: number, multText: string): void {
    this.milestone = { combo, mult: multText, until: nowMs() + 1100 };
  }

  showGuide(text: string): void {
    this.guide = text;
  }

  hideGuide(): void {
    this.guide = null;
  }

  setChargeHint(text: string, warn = false): void {
    this.hint = text;
    this.hintWarn = warn;
  }

  update(snapshot: SessionSnapshot, session: GameSession): void {
    this.snapshot = snapshot;
    this.session = session;
  }

  // —— AppView：暂停 / 复活 / 结算 ——

  showPause(sub: string): void {
    this.pauseSub = sub;
    this.pauseOpen = true;
  }

  hidePause(): void {
    this.pauseOpen = false;
  }

  showRevive(score: number, layers: number, best: number): void {
    this.reviveData = { score, layers, best, countdown: 3 };
    this.reviveOpen = true;
  }

  setReviveCountdown(seconds: number): void {
    this.reviveData.countdown = seconds;
  }

  hideRevive(): void {
    this.reviveOpen = false;
  }

  showResult(result: RunResult, best: number, isNewBest: boolean, extras?: ResultExtras): void {
    this.resultData = { result, best, isNewBest, extras };
    this.resultOpen = true;
    this.ui.resetScroll('result');
  }

  hideResult(): void {
    this.resultOpen = false;
  }

  setDoubleState(text: string, enabled: boolean): void {
    this.doubleText = text;
    this.doubleEnabled = enabled;
  }

  // —— AppView：战绩卡 ——

  showCard(): void {
    this.cardOpen = true;
  }

  hideCard(): void {
    this.cardOpen = false;
  }

  getCardCanvas(): HTMLCanvasElement {
    return this.cardCanvas as unknown as HTMLCanvasElement;
  }

  saveCard(filename: string): void {
    const wx = this.wx;
    if (!wx?.canvasToTempFilePath) {
      this.toast('当前环境不支持保存图片');
      return;
    }
    wx.canvasToTempFilePath({
      canvas: this.cardCanvas,
      success: (res) => {
        if (!wx.saveImageToPhotosAlbum) {
          this.toast('已导出图片');
          return;
        }
        wx.saveImageToPhotosAlbum({
          filePath: res.tempFilePath,
          success: () => this.toast('战绩卡已保存到相册'),
          fail: () => this.toast('保存失败，请允许相册权限'),
        });
      },
      fail: () => this.toast('导出图片失败'),
    });
    void filename;
  }

  // —— AppView：商店 / 排行榜 ——

  showShop(): void {
    this.shopOpenFlag = true;
    this.ui.resetScroll('shop');
  }

  hideShop(): void {
    this.shopOpenFlag = false;
  }

  get shopOpen(): boolean {
    return this.shopOpenFlag;
  }

  renderShop(view: ShopView): void {
    this.shopView = view;
    this.shopSub = view.subText;
  }

  setShopSub(text: string): void {
    this.shopSub = text;
  }

  showRank(): void {
    this.rankOpenFlag = true;
    this.ui.resetScroll('rank');
  }

  hideRank(): void {
    this.rankOpenFlag = false;
  }

  get rankOpen(): boolean {
    return this.rankOpenFlag;
  }

  setTab(tab: 'friend' | 'daily'): void {
    this.rankTab = tab;
    this.ui.resetScroll('rank');
  }

  renderRank(tab: 'friend' | 'daily', entries: RankEntry[], verText: string, note: string): void {
    this.rankTab = tab;
    this.rankEntries = entries;
    this.rankVer = verText;
    this.rankNote = note;
  }

  // —— AppView：本地开关 ——

  setSoundOn(on: boolean): void {
    this.sfxOn = on;
  }

  setHapticOn(on: boolean): void {
    this.hapticOn = on;
  }

  // —— 渲染 ——

  render(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    // 隐私层可能先于 IsoRenderer 渲染（未同意时没有场景帧），这里自己保证 DPR 变换
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const ui = this.ui;
    ui.begin(ctx, this.vw, this.vh);

    // 未同意隐私政策：只画授权层，不画首页/对局
    if (this.privacyOnly) {
      ui.ctx.fillStyle = COLOR.bg;
      ui.ctx.fillRect(0, 0, this.vw, this.vh);
      this.drawPrivacy();
      return;
    }

    if (this.startVisible) this.drawStart();
    else this.drawHud();

    if (this.noDailyOpen) this.drawNoDaily();
    if (this.reviveOpen) this.drawRevive();
    if (this.pauseOpen) this.drawPause();
    if (this.resultOpen) this.drawResult();
    if (this.shopOpenFlag) this.drawShop();
    if (this.rankOpenFlag) this.drawRank();
    if (this.cardOpen) this.drawCardOverlay();

    if (this.privacyOpen) {
      this.drawPrivacy();
      return;
    }
    this.drawFloating();
  }

  // —— 首页 ——

  private drawStart(): void {
    const ui = this.ui;
    const s = ui.s;
    const home = this.home;
    ui.scrim(0.66);

    const m = ui.px(20);
    const top = ui.safeTop + ui.px(18);
    const w = Math.min(this.vw - m * 2, ui.px(430));
    const x = (this.vw - w) / 2;
    let y = top;

    ui.text('跳跳星球', x, y + ui.px(30), { size: 32, weight: 800 });
    y += ui.px(34);
    ui.text('每日同种子 · 同一天全服一张图', x, y + ui.px(12), { size: 12, color: COLOR.dim });
    y += ui.px(22);

    // 今日星球卡
    const cardH = ui.px(96);
    ui.fillRound({ x, y, w, h: cardH }, 'rgba(255,255,255,0.06)', ui.px(14));
    ui.strokeRound({ x, y, w, h: cardH }, COLOR.line, ui.px(14), 1);
    ui.text('今日星球', x + ui.px(14), y + ui.px(24), { size: 13, color: COLOR.dim, weight: 600 });
    ui.text(home?.dateKey ?? this.dateKey, x + w - ui.px(14), y + ui.px(24), {
      size: 12,
      color: COLOR.faint,
      align: 'right',
    });
    const cols = [
      ['今日最佳', fmt(home?.best ?? 0)],
      ['剩余次数', String(home?.left ?? 0)],
      ['明日种子', this.countdown],
    ] as const;
    const cw = (w - ui.px(28)) / 3;
    cols.forEach(([k, v], i) => {
      const cx = x + ui.px(14) + cw * i;
      ui.text(k, cx, y + ui.px(50), { size: 11, color: COLOR.faint });
      ui.text(v, cx, y + ui.px(72), { size: 16, weight: 700 });
    });
    ui.text(`seed 0x${(this.seed >>> 0).toString(16)} · ${home?.seedHex ? '' : ''}${this.dateKey}`, x + ui.px(14), y + cardH - ui.px(10), {
      size: 10,
      color: COLOR.faint,
    });
    y += cardH + ui.px(10);

    // 星球图鉴（6 个：点亮 = 到达过该星球首层）
    const planets = home?.planets ?? [];
    const pw = w / Math.max(1, planets.length || 6);
    planets.forEach((p, i) => {
      const cx = x + pw * i + pw / 2;
      const lit = p.lit;
      ui.ctx.save();
      ui.ctx.fillStyle = lit ? p.color : 'rgba(255,255,255,0.12)';
      ui.ctx.beginPath();
      ui.ctx.arc(cx, y + ui.px(10), ui.px(5), 0, Math.PI * 2);
      ui.ctx.fill();
      ui.ctx.restore();
      ui.text(p.name.replace('星', ''), cx, y + ui.px(28), {
        size: 11,
        color: lit ? COLOR.text : COLOR.faint,
        align: 'center',
        weight: lit ? 600 : 400,
      });
      ui.text(lit ? '已点亮' : `${p.from}层`, cx, y + ui.px(42), {
        size: 9,
        color: lit ? COLOR.dim : COLOR.faint,
        align: 'center',
      });
    });
    y += ui.px(50);

    // 音效 / 震动 / 金币
    const pillH = ui.px(40);
    const pillW = (w - ui.px(8) * 2) / 3;
    ui.pill('pill-sfx', { x, y, w: pillW, h: pillH }, `音效 ${this.sfxOn ? '开' : '关'}`, this.sfxOn, () => this.onToggleSound());
    ui.pill(
      'pill-haptic',
      { x: x + pillW + ui.px(8), y, w: pillW, h: pillH },
      `震动 ${this.hapticOn ? '开' : '关'}`,
      this.hapticOn,
      () => this.onToggleHaptic(),
    );
    ui.fillRound({ x: x + (pillW + ui.px(8)) * 2, y, w: pillW, h: pillH }, COLOR.panelSoft, pillH / 2);
    ui.text(`◈ ${this.homeCoin}`, x + (pillW + ui.px(8)) * 2 + pillW / 2, y + pillH / 2 + 0.5, {
      size: 13,
      weight: 600,
      color: COLOR.gold,
      align: 'center',
      baseline: 'middle',
    });
    y += pillH + ui.px(10);

    // 商店 / 排行榜
    const actW = (w - ui.px(10)) / 2;
    if (this.entryShop) {
      ui.button('btn-shop', { x, y, w: actW, h: ui.px(46) }, '商店 / 成就', { kind: 'ghost', size: 14, onTap: () => this.onOpenShop() });
    }
    if (this.entryRank) {
      ui.button(
        'btn-rank',
        { x: x + actW + ui.px(10), y, w: actW, h: ui.px(46) },
        '排行榜',
        { kind: 'ghost', size: 14, onTap: () => this.onOpenRank() },
      );
    }
    y += ui.px(56);

    if (this.adRetryVisible) {
      ui.button('btn-ad-retry', { x, y, w, h: ui.px(46) }, this.adRetryLabel, {
        kind: 'ghost',
        size: 13,
        onTap: () => this.onAdRetry(),
      });
      y += ui.px(56);
    }

    const bestLine =
      (home?.runs ?? 0) > 0
        ? `最高 ${home?.best ?? 0} 分 · 最远 ${home?.bestLayers ?? 0} 层 · 最高 ${home?.bestCombo ?? 0} 连 · 已玩 ${home?.runs ?? 0} 局`
        : '第一局会记录在这里';
    ui.text(bestLine, x + w / 2, y + ui.px(10), { size: 11, color: COLOR.faint, align: 'center' });
    y += ui.px(20);

    ui.button('btn-start', { x, y, w, h: ui.px(56) }, '开始游戏', {
      kind: 'primary',
      size: 18,
      onTap: () => this.onStart(),
    });
    y += ui.px(66);

    // 底部：操作提示 + 隐私政策 / 用户协议入口（热区 ≥44px）
    const bottom = this.vh - ui.safeBottom;
    ui.text('按住屏幕蓄力，松手起跳', x + w / 2, bottom - ui.px(46), {
      size: 10,
      color: COLOR.faint,
      align: 'center',
    });
    ui.text('隐私政策', x + w / 2 - ui.px(46), bottom - ui.px(16), {
      size: 11,
      color: COLOR.dim,
      align: 'center',
    });
    ui.text('·', x + w / 2, bottom - ui.px(16), { size: 11, color: COLOR.faint, align: 'center' });
    ui.text('用户协议', x + w / 2 + ui.px(46), bottom - ui.px(16), {
      size: 11,
      color: COLOR.dim,
      align: 'center',
    });
    ui.region('legal-privacy', { x: x + w / 2 - ui.px(86), y: bottom - ui.px(38), w: ui.px(84), h: ui.px(44) }, () =>
      this.onOpenPrivacy(),
    );
    ui.region('legal-terms', { x: x + w / 2 + ui.px(2), y: bottom - ui.px(38), w: ui.px(84), h: ui.px(44) }, () =>
      this.onOpenTerms(),
    );
    void s;
  }

  // —— 对局 HUD ——

  private drawHud(): void {
    const ui = this.ui;
    const s = this.snapshot;
    const session = this.session;
    if (!s || !session) return;

    const m = ui.px(14);
    const top = ui.safeTop + ui.px(6);

    // 顶部：暂停 / 音效
    ui.button('btn-pause', { x: m, y: top, w: ui.px(44), h: ui.px(36) }, '❚❚', {
      kind: 'ghost',
      size: 12,
      minHit: 44,
      onTap: () => this.onPause(),
    });
    ui.button('btn-sound', { x: m + ui.px(50), y: top, w: ui.px(44), h: ui.px(36) }, '♪', {
      kind: 'ghost',
      size: 14,
      minHit: 44,
      onTap: () => this.onToggleSound(),
    });

    // 中央：分数 / 层数 / 星球 / 下一里程碑
    ui.text(String(s.score), this.vw / 2, top + ui.px(26), {
      size: 34,
      weight: 800,
      align: 'center',
      baseline: 'middle',
    });
    ui.text(`第 ${s.layer} 层`, this.vw / 2 - ui.px(26), top + ui.px(48), {
      size: 12,
      color: COLOR.dim,
      align: 'center',
    });
    const planet = this.tables.planetFor(s.layer);
    ui.text(s.planetName, this.vw / 2 + ui.px(30), top + ui.px(48), {
      size: 12,
      color: planet.themeColor,
      align: 'center',
      weight: 600,
    });
    const nm = nextMilestone(s.combo);
    ui.text(nm ? `再 ${nm.need} 个 Perfect → ${nm.next} 连` : '已达最高里程碑 50 连', this.vw / 2, top + ui.px(65), {
      size: 10,
      color: COLOR.faint,
      align: 'center',
    });

    // 右侧：连击倍率 + 8 颗连击点
    const rightX = this.vw - m;
    ui.text(`x${(session.score.multiplierMilli() / 1000).toFixed(1)}`, rightX, top + ui.px(18), {
      size: 20,
      weight: 800,
      align: 'right',
      color: s.combo >= 5 ? COLOR.gold : COLOR.text,
    });
    const dotR = ui.px(2.6);
    for (let i = 0; i < 8; i++) {
      ui.ctx.save();
      ui.ctx.fillStyle = i < Math.min(s.combo, 8) ? COLOR.gold : 'rgba(255,255,255,0.18)';
      ui.ctx.beginPath();
      ui.ctx.arc(rightX - ui.px(8) - i * ui.px(9), top + ui.px(32), dotR, 0, Math.PI * 2);
      ui.ctx.fill();
      ui.ctx.restore();
    }
    ui.text(`今日最佳 ${this.home?.best ?? 0}`, rightX, top + ui.px(51), {
      size: 10,
      color: COLOR.faint,
      align: 'right',
    });

    // 底部：金币 / 蓄力条 / 易碎计时 / 提示
    const barH = ui.px(10);
    const barY = this.vh - ui.safeBottom - ui.px(78);
    ui.text(`◈ ${s.coin}`, m, barY - ui.px(14), { size: 12, color: COLOR.gold, weight: 600 });
    ui.text(`Perfect ${s.perfects}`, this.vw - m, barY - ui.px(14), {
      size: 11,
      color: COLOR.dim,
      align: 'right',
    });

    ui.fillRound({ x: m, y: barY, w: this.vw - m * 2, h: barH }, 'rgba(255,255,255,0.12)', barH / 2);

    // Perfect 区间刻度（按目标平台反查蓄力功率）
    const next = session.nextLayer;
    if (next) {
      const np = this.tables.planetFor(next.i);
      const pbQ = Math.round((this.tables.num('PERFECT_BAND_PX') * 1000 * next.perfectBandMulMilli) / 1000);
      const lo = session.chargeTable.chargeMsForDistanceQ(next.gapQ - pbQ, np.airtimeMulMilli);
      const hi = session.chargeTable.chargeMsForDistanceQ(next.gapQ + pbQ, np.airtimeMulMilli);
      const plo = Math.max(0, Math.min(1, session.chargeTable.powerMilli(lo) / 1000));
      const phi = Math.max(0, Math.min(1, session.chargeTable.powerMilli(hi) / 1000));
      const bw = this.vw - m * 2;
      ui.ctx.save();
      ui.ctx.fillStyle = 'rgba(255,215,95,0.35)';
      ui.ctx.fillRect(m + bw * plo, barY, Math.max(ui.px(4), bw * (phi - plo)), barH);
      ui.ctx.restore();
    }

    const p = Math.max(0, Math.min(1, s.chargeP));
    if (p > 0) {
      ui.fillRound({ x: m, y: barY, w: (this.vw - m * 2) * p, h: barH }, p >= 0.995 ? COLOR.gold : COLOR.primary, barH / 2);
    }

    if (s.fragileRemainMs !== null) {
      const delay = this.tables.platformType('fragile').paramA || this.tables.num('FRAGILE_DELAY_MS');
      const ratio = Math.max(0, Math.min(1, s.fragileRemainMs / delay));
      const fy = barY - ui.px(10);
      ui.fillRound({ x: m, y: fy, w: this.vw - m * 2, h: ui.px(4) }, 'rgba(255,92,74,0.2)', ui.px(2));
      ui.fillRound({ x: m, y: fy, w: (this.vw - m * 2) * ratio, h: ui.px(4) }, COLOR.danger, ui.px(2));
    }

    ui.text(this.hint, this.vw / 2, barY + barH + ui.px(20), {
      size: 12,
      color: this.hintWarn ? COLOR.risky : COLOR.dim,
      align: 'center',
    });

    if (this.guide) {
      const gh = ui.px(34);
      const gw = Math.min(this.vw - m * 2, ui.measure(this.guide, 12) + ui.px(28));
      const gx = (this.vw - gw) / 2;
      const gy = this.vh - ui.safeBottom - ui.px(150);
      ui.fillRound({ x: gx, y: gy, w: gw, h: gh }, 'rgba(8,14,26,0.82)', gh / 2);
      ui.strokeRound({ x: gx, y: gy, w: gw, h: gh }, COLOR.line, gh / 2, 1);
      ui.text(this.guide, this.vw / 2, gy + gh / 2 + 0.5, {
        size: 12,
        color: COLOR.text,
        align: 'center',
        baseline: 'middle',
      });
    }
  }

  // —— 浮动层：判定 / Toast / 里程碑 ——

  private drawFloating(): void {
    const ui = this.ui;
    const now = nowMs();

    if (now < this.judgeUntil && this.judgeText) {
      const t = 1 - (this.judgeUntil - now) / 620;
      ui.text(this.judgeText, this.vw / 2, this.vh * 0.4, {
        size: 28 + 10 * (1 - t),
        weight: 800,
        align: 'center',
        color: TIER_COLOR[this.judgeTier] ?? COLOR.text,
        alpha: Math.max(0, 1 - t),
      });
    }

    if (this.milestone && now < this.milestone.until) {
      const left = (this.milestone.until - now) / 1100;
      const alpha = Math.min(1, left * 2);
      ui.text(`${this.milestone.combo} 连击`, this.vw / 2, this.vh * 0.3, {
        size: 40,
        weight: 800,
        align: 'center',
        color: COLOR.gold,
        alpha,
      });
      ui.text(this.milestone.mult, this.vw / 2, this.vh * 0.3 + ui.px(28), {
        size: 18,
        weight: 700,
        align: 'center',
        color: COLOR.gold,
        alpha: alpha * 0.9,
      });
    }

    if (now < this.toastUntil && this.toastText) {
      const tw = Math.min(this.vw - ui.px(40), ui.measure(this.toastText, 12) + ui.px(28));
      const th = ui.px(34);
      const tx = (this.vw - tw) / 2;
      const ty = this.vh - ui.safeBottom - ui.px(170);
      ui.fillRound({ x: tx, y: ty, w: tw, h: th }, 'rgba(8,14,26,0.86)', th / 2);
      ui.strokeRound({ x: tx, y: ty, w: tw, h: th }, COLOR.line, th / 2, 1);
      ui.text(this.toastText, this.vw / 2, ty + th / 2 + 0.5, {
        size: 12,
        align: 'center',
        baseline: 'middle',
      });
    }
  }

  // —— 隐私授权层 / 法务文档 ——

  private drawPrivacy(): void {
    const ui = this.ui;
    ui.scrim(0.9);
    const m = ui.px(12);
    const w = Math.min(this.vw - m * 2, ui.px(430));
    const x = (this.vw - w) / 2;
    const top = ui.safeTop + ui.px(8);
    const avail = this.vh - top - ui.safeBottom - ui.px(8);
    // 授权层按内容收紧高度并居中；文档页占满可用高度（内部滚动）
    const h = this.privacyDoc ? avail : Math.min(avail, ui.px(430));
    const y = this.privacyDoc ? top : top + (avail - h) / 2;
    const rect: Rect = { x, y, w, h };
    ui.fillRound(rect, 'rgba(10,16,30,0.985)', ui.px(20));
    ui.strokeRound(rect, COLOR.line, ui.px(20), 1);
    if (this.privacyDoc) this.drawPrivacyDoc(rect);
    else this.drawPrivacyGateBody(rect);
  }

  private drawPrivacyGateBody(rect: Rect): void {
    const ui = this.ui;
    const pad = ui.px(18);
    const innerW = rect.w - pad * 2;
    ui.text('隐私保护提示', rect.x + rect.w / 2, rect.y + ui.px(26), { size: 20, weight: 800, align: 'center' });

    let cy = rect.y + ui.px(50);
    for (const line of ui.wrap(PRIVACY_BRIEF, innerW, 12)) {
      ui.text(line, rect.x + pad, cy, { size: 12, color: COLOR.dim });
      cy += ui.px(19);
    }
    cy += ui.px(2);

    const bw = (innerW - ui.px(8)) / 2;
    ui.button('privacy-doc-privacy', { x: rect.x + pad, y: cy, w: bw, h: ui.px(44) }, '查看隐私政策', {
      kind: 'ghost',
      size: 13,
      onTap: () => this.onOpenPrivacy(),
    });
    ui.button('privacy-doc-terms', { x: rect.x + pad + bw + ui.px(8), y: cy, w: bw, h: ui.px(44) }, '查看用户协议', {
      kind: 'ghost',
      size: 13,
      onTap: () => this.onOpenTerms(),
    });
    cy += ui.px(56);

    ui.text('同意后才会登录并进入游戏；主体信息为【待填】，上线前补齐。', rect.x + pad, cy, {
      size: 10,
      color: COLOR.faint,
    });

    if (this.privacyTip) {
      let ty = cy + ui.px(18);
      for (const line of ui.wrap(this.privacyTip, innerW, 11)) {
        ui.text(line, rect.x + pad, ty, { size: 11, color: COLOR.danger });
        ty += ui.px(16);
      }
    }

    const ay = rect.y + rect.h - ui.px(56);
    if (this.privacyReadOnly) {
      ui.button('privacy-close', { x: rect.x + pad, y: ay, w: innerW, h: ui.px(46) }, '关闭', {
        kind: 'primary',
        onTap: () => this.onPrivacyClose(),
      });
    } else {
      const half = (innerW - ui.px(10)) / 2;
      ui.button('privacy-decline', { x: rect.x + pad, y: ay, w: half, h: ui.px(46) }, '不同意', {
        kind: 'ghost',
        onTap: () => this.onPrivacyDecline(),
      });
      ui.button(
        'privacy-agree',
        { x: rect.x + pad + half + ui.px(10), y: ay, w: half, h: ui.px(46) },
        '同意并继续',
        { kind: 'primary', size: 15, onTap: () => this.onPrivacyAgree() },
      );
    }
  }

  private drawPrivacyDoc(rect: Rect): void {
    const ui = this.ui;
    const pad = ui.px(16);
    const key = this.privacyDoc;
    if (!key) return;
    ui.text(LEGAL_TITLES[key], rect.x + rect.w / 2, rect.y + ui.px(26), { size: 18, weight: 800, align: 'center' });
    ui.text('与上线文档一致 · 主体信息【待填】', rect.x + rect.w / 2, rect.y + ui.px(46), {
      size: 10,
      color: COLOR.faint,
      align: 'center',
    });

    const area: Rect = {
      x: rect.x + pad,
      y: rect.y + ui.px(58),
      w: rect.w - pad * 2,
      h: rect.h - ui.px(58) - ui.px(62),
    };
    const startY = ui.scrollTop('privacy-doc', area);
    let cy = startY + ui.px(4);

    const drawLines = (text: string, size: number, color: string, indent: number, lineH: number, weight = 400): void => {
      const maxW = area.w - indent;
      for (const line of ui.wrap(text, maxW, size, weight)) {
        ui.text(line, area.x + indent, cy, { size, color, weight });
        cy += ui.px(lineH);
      }
    };

    for (const block of this.privacyBlocks) {
      switch (block.kind) {
        case 'h1':
          cy += ui.px(6);
          drawLines(block.text, 15, COLOR.primary, 0, 22, 800);
          cy += ui.px(4);
          break;
        case 'h2':
          cy += ui.px(8);
          drawLines(block.text, 14, COLOR.text, 0, 20, 700);
          cy += ui.px(2);
          break;
        case 'h3':
          cy += ui.px(4);
          drawLines(block.text, 12, COLOR.dim, 0, 18, 700);
          break;
        case 'quote':
          drawLines(block.text, 11, COLOR.faint, ui.px(6), 17);
          cy += ui.px(4);
          break;
        case 'li':
          drawLines(`• ${block.text}`, 12, COLOR.dim, ui.px(4), 18);
          break;
        case 'row': {
          const text = block.cells?.join(' · ') ?? block.text;
          drawLines(text, 11, COLOR.faint, ui.px(2), 16);
          break;
        }
        case 'hr':
          ui.ctx.save();
          ui.ctx.fillStyle = COLOR.line;
          ui.ctx.fillRect(area.x, cy, area.w, 1);
          ui.ctx.restore();
          cy += ui.px(10);
          break;
        default:
          drawLines(block.text, 12, COLOR.dim, 0, 18);
          cy += ui.px(2);
      }
    }

    const contentH = cy - startY;
    ui.scrollEnd('privacy-doc', area, contentH);

    const label = this.privacyReadOnly ? '关闭' : '返回';
    ui.button(
      'privacy-doc-back',
      { x: rect.x + pad, y: rect.y + rect.h - ui.px(56), w: rect.w - pad * 2, h: ui.px(46) },
      label,
      {
        kind: 'ghost',
        onTap: () => {
          if (this.privacyReadOnly) this.onPrivacyClose();
          else this.privacyDoc = null;
        },
      },
    );
  }

  // —— 弹窗通用 ——

  private modal(rect: Rect, draw: (y: number, w: number) => void): void {
    const ui = this.ui;
    ui.scrim(0.74);
    ui.panel(rect, ui.px(18));
    draw(rect.y + ui.px(22), rect.w);
  }

  private centeredModal(height: number): Rect {
    const ui = this.ui;
    const w = Math.min(this.vw - ui.px(36), ui.px(400));
    const h = Math.min(height, this.vh - ui.safeTop - ui.safeBottom - ui.px(24));
    return { x: (this.vw - w) / 2, y: (this.vh - h) / 2, w, h };
  }

  // —— 暂停 ——

  private drawPause(): void {
    const ui = this.ui;
    const rect = this.centeredModal(ui.px(300));
    this.modal(rect, (y, w) => {
      const x = rect.x + ui.px(20);
      const cw = w - ui.px(40);
      ui.text('暂停', rect.x + w / 2, y + ui.px(14), { size: 22, weight: 800, align: 'center' });
      ui.text(this.pauseSub, rect.x + w / 2, y + ui.px(40), { size: 12, color: COLOR.dim, align: 'center' });
      let by = y + ui.px(66);
      ui.button('btn-resume', { x, y: by, w: cw, h: ui.px(48) }, '继续', { kind: 'primary', onTap: () => this.onResume() });
      by += ui.px(58);
      ui.button('btn-restart', { x, y: by, w: cw, h: ui.px(46) }, '重新开始', { kind: 'ghost', onTap: () => this.onRestart() });
      by += ui.px(56);
      ui.button('btn-home', { x, y: by, w: cw, h: ui.px(46) }, '返回首页', { kind: 'ghost', onTap: () => this.onHome() });
      // 设置入口：隐私政策 / 用户协议
      const ly = rect.y + rect.h - ui.px(22);
      ui.text('隐私政策', rect.x + rect.w / 2 - ui.px(46), ly, { size: 10, color: COLOR.faint, align: 'center' });
      ui.text('·', rect.x + rect.w / 2, ly, { size: 10, color: COLOR.faint, align: 'center' });
      ui.text('用户协议', rect.x + rect.w / 2 + ui.px(46), ly, { size: 10, color: COLOR.faint, align: 'center' });
      ui.region(
        'legal-privacy-pause',
        { x: rect.x + rect.w / 2 - ui.px(86), y: ly - ui.px(22), w: ui.px(84), h: ui.px(44) },
        () => this.onOpenPrivacy(),
      );
      ui.region(
        'legal-terms-pause',
        { x: rect.x + rect.w / 2 + ui.px(2), y: ly - ui.px(22), w: ui.px(84), h: ui.px(44) },
        () => this.onOpenTerms(),
      );
    });
  }

  // —— 暂停 / 复活 / 结算 / 次数 ——

  private drawRevive(): void {
    const ui = this.ui;
    const rect = this.centeredModal(ui.px(320));
    this.modal(rect, (y, w) => {
      const x = rect.x + ui.px(20);
      const cw = w - ui.px(40);
      ui.text('就差一点！', rect.x + w / 2, y + ui.px(14), { size: 20, weight: 800, align: 'center' });
      ui.text(String(this.reviveData.score), rect.x + w / 2, y + ui.px(66), {
        size: 46,
        weight: 800,
        align: 'center',
        color: COLOR.gold,
      });
      ui.text(`第 ${this.reviveData.layers} 层 · 个人最高 ${this.reviveData.best}`, rect.x + w / 2, y + ui.px(92), {
        size: 12,
        color: COLOR.dim,
        align: 'center',
      });
      let by = y + ui.px(108);
      ui.button(
        'btn-revive',
        { x, y: by, w: cw, h: ui.px(50) },
        this.adEnabled ? '看视频复活' : '复活（免费 1 次或 ◈100）',
        { kind: 'primary', size: 15, onTap: () => this.onRevive() },
      );
      by += ui.px(60);
      ui.button('btn-revive-skip', { x, y: by, w: cw, h: ui.px(44) }, '放弃，直接结算', {
        kind: 'ghost',
        onTap: () => this.onReviveSkip(),
      });
      by += ui.px(56);
      ui.text(`${Math.max(0, this.reviveData.countdown)}s 后自动放弃`, rect.x + w / 2, by, {
        size: 11,
        color: COLOR.faint,
        align: 'center',
      });
    });
  }

  private drawNoDaily(): void {
    const ui = this.ui;
    const rect = this.centeredModal(ui.px(300));
    this.modal(rect, (y, w) => {
      const x = rect.x + ui.px(20);
      const cw = w - ui.px(40);
      ui.text('今日挑战次数已用完', rect.x + w / 2, y + ui.px(16), { size: 19, weight: 800, align: 'center' });
      const body = `每天 ${this.noDailyData.limit} 次挑战机会（今日已用 ${this.noDailyData.used} 次）。可加 1 次：今日免费 1 次，之后 ◈100 金币（每日最多加 2 次）。`;
      const lines = ui.wrap(body, cw, 12);
      let by = y + ui.px(46);
      for (const ln of lines) {
        ui.text(ln, rect.x + w / 2, by, { size: 12, color: COLOR.dim, align: 'center' });
        by += ui.px(19);
      }
      by += ui.px(4);
      if (this.noDailyData.tip) {
        ui.text(this.noDailyData.tip, rect.x + w / 2, by, { size: 12, color: COLOR.danger, align: 'center' });
        by += ui.px(20);
      }
      ui.button(
        'btn-nodaily-extra',
        { x, y: by, w: cw, h: ui.px(50) },
        this.noDailyData.busy ? '处理中…' : '加 1 次',
        { kind: 'primary', disabled: this.noDailyData.busy, onTap: () => this.onExtraAttempt() },
      );
      by += ui.px(58);
      ui.button('btn-nodaily-close', { x, y: by, w: cw, h: ui.px(44) }, '明天再来', {
        kind: 'ghost',
        onTap: () => this.onDismissNoDaily(),
      });
    });
  }

  private drawResult(): void {
    const ui = this.ui;
    const d = this.resultData;
    if (!d) return;
    const rect = {
      x: ui.px(12),
      y: ui.safeTop + ui.px(10),
      w: this.vw - ui.px(24),
      h: this.vh - ui.safeTop - ui.safeBottom - ui.px(20),
    };
    ui.scrim(0.76);
    ui.panel(rect, ui.px(18));

    const innerX = rect.x + ui.px(18);
    const cw = rect.w - ui.px(36);
    const top = ui.scrollTop('result', { x: innerX, y: rect.y + ui.px(14), w: cw, h: rect.h - ui.px(28) });
    const clip = { x: innerX, y: rect.y + ui.px(14), w: cw, h: rect.h - ui.px(28) };
    let y = top + ui.px(16);

    ui.text(d.isNewBest ? '新纪录！' : `最高 ${d.best}`, rect.x + rect.w / 2, y, {
      size: 14,
      weight: 700,
      align: 'center',
      color: d.isNewBest ? COLOR.gold : COLOR.dim,
    });
    y += ui.px(34);
    ui.text(String(d.result.score), rect.x + rect.w / 2, y, { size: 46, weight: 800, align: 'center', baseline: 'middle' });
    y += ui.px(24);
    ui.text(d.result.cause === 'fragile_timeout' ? '易碎平台没来得及起跳' : '跳空了', rect.x + rect.w / 2, y, {
      size: 12,
      color: COLOR.dim,
      align: 'center',
    });
    y += ui.px(20);

    // 4 项数据
    const cells = [
      ['层数', String(d.result.layers)],
      ['Perfect', String(d.result.perfects)],
      ['最高连击', String(d.result.maxCombo)],
      ['用时', `${(d.result.durationMs / 1000).toFixed(1)}s`],
    ] as const;
    const cellW = cw / 2;
    cells.forEach(([k, v], i) => {
      const cx = innerX + cellW * (i % 2);
      const cy = y + Math.floor(i / 2) * ui.px(44);
      ui.text(v, cx + cellW / 2, cy + ui.px(12), { size: 18, weight: 700, align: 'center' });
      ui.text(k, cx + cellW / 2, cy + ui.px(28), { size: 10, color: COLOR.faint, align: 'center' });
    });
    y += ui.px(92);

    if (d.result.revived) {
      ui.text('本局已使用 1 次复活（连击已归 1）', innerX, y, { size: 11, color: COLOR.dim });
      y += ui.px(18);
    }

    // 失败归因（从本地 HTML 片段还原为纯文本行）
    if (d.extras?.attrHtml) {
      const plain = d.extras.attrHtml.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '');
      for (const ln of ui.wrap(plain, cw, 12)) {
        ui.text(ln, innerX, y, { size: 12, color: COLOR.text });
        y += ui.px(18);
      }
    }
    if (d.extras?.comfort) {
      y += ui.px(4);
      for (const ln of ui.wrap(d.extras.comfort, cw, 13)) {
        ui.text(ln, innerX, y, { size: 13, color: COLOR.primary });
        y += ui.px(19);
      }
    }
    if (d.extras?.nextText) {
      y += ui.px(4);
      ui.text(d.extras.nextText, innerX, y, { size: 11, color: COLOR.dim });
      y += ui.px(18);
    }
    if (d.extras?.dailyText) {
      ui.text(d.extras.dailyText, innerX, y, {
        size: 11,
        color: d.extras.dailyBeat ? COLOR.gold : COLOR.dim,
      });
      y += ui.px(18);
    }

    y += ui.px(6);
    ui.text(`◈ ${d.result.coin}`, innerX, y, { size: 14, color: COLOR.gold, weight: 700 });
    y += ui.px(16);

    // 双倍按钮（文案由 AppCore 按广告开关切换）
    if (this.doubleText) {
      ui.button(
        'btn-double',
        { x: innerX, y, w: cw, h: ui.px(44) },
        this.doubleText,
        { kind: this.doubleEnabled ? 'gold' : 'ghost', size: 13, disabled: !this.doubleEnabled, scroll: 'result', clip, onTap: () => this.onDouble() },
      );
      y += ui.px(54);
    }

    ui.button('btn-again', { x: innerX, y, w: cw, h: ui.px(52) }, '再来一局', {
      kind: 'primary',
      size: 16,
      scroll: 'result',
      clip,
      onTap: () => this.onRestart(),
    });
    y += ui.px(62);
    ui.button('btn-share', { x: innerX, y, w: cw, h: ui.px(46) }, '生成高光战绩卡', {
      kind: 'ghost',
      scroll: 'result',
      clip,
      onTap: () => this.onShareCard(),
    });
    y += ui.px(56);
    ui.button('btn-result-home', { x: innerX, y, w: cw, h: ui.px(46) }, '返回首页', {
      kind: 'ghost',
      scroll: 'result',
      clip,
      onTap: () => this.onHome(),
    });
    y += ui.px(56);

    ui.scrollEnd('result', { x: innerX, y: rect.y + ui.px(14), w: cw, h: rect.h - ui.px(28) }, Math.max(0, y - top));
  }

  // —— 商店 ——

  private drawShop(): void {
    const ui = this.ui;
    const v = this.shopView;
    const rect = { x: ui.px(10), y: ui.safeTop + ui.px(8), w: this.vw - ui.px(20), h: this.vh - ui.safeTop - ui.safeBottom - ui.px(16) };
    ui.scrim(0.82);
    ui.panel(rect, ui.px(16));

    const innerX = rect.x + ui.px(16);
    const cw = rect.w - ui.px(32);
    ui.text('星球商店', innerX, rect.y + ui.px(26), { size: 19, weight: 800 });
    ui.text(`◈ ${v?.coin ?? this.homeCoin}`, rect.x + rect.w - ui.px(16), rect.y + ui.px(26), {
      size: 15,
      weight: 700,
      color: COLOR.gold,
      align: 'right',
    });

    const viewTop = rect.y + ui.px(40);
    const viewH = rect.h - ui.px(40) - ui.px(62);
    const clip = { x: innerX, y: viewTop, w: cw, h: viewH };
    const originY = ui.scrollTop('shop', clip);
    let y = originY + ui.px(14);

    const section = (title: string): void => {
      y += ui.px(14);
      ui.text(title, innerX, y + ui.px(10), { size: 12, color: COLOR.faint, weight: 600 });
      y += ui.px(24);
    };

    if (!v || v.roles.length === 0) {
      ui.text('分包加载中…', innerX, y + ui.px(10), { size: 12, color: COLOR.dim });
      y += ui.px(34);
    } else {
      section('角色（金币购买，永久拥有）');
      for (const r of v.roles) {
        const cardH = ui.px(74);
        ui.fillRound({ x: innerX, y, w: cw, h: cardH }, r.equipped ? 'rgba(126,240,196,0.12)' : COLOR.panelSoft, ui.px(12));
        ui.text(r.name, innerX + ui.px(12), y + ui.px(24), { size: 14, weight: 700 });
        ui.text(r.desc, innerX + ui.px(12), y + ui.px(46), { size: 11, color: COLOR.dim });
        ui.text(`◈ ${r.price}`, innerX + ui.px(12), y + ui.px(64), { size: 11, color: COLOR.gold });
        const bw = ui.px(96);
        const bx = innerX + cw - bw - ui.px(10);
        const by = y + (cardH - ui.px(38)) / 2;
        if (r.equipped) {
          ui.text('使用中', bx + bw / 2, by + ui.px(19), { size: 12, color: COLOR.primary, align: 'center', baseline: 'middle' });
        } else if (r.owned) {
          ui.button(`role-equip-${r.id}`, { x: bx, y: by, w: bw, h: ui.px(38) }, '使用', {
            kind: 'ghost',
            size: 13,
            scroll: 'shop',
            clip,
            onTap: () => this.onEquipRole(r.id),
          });
        } else {
          ui.button(`role-buy-${r.id}`, { x: bx, y: by, w: bw, h: ui.px(38) }, '购买', {
            kind: 'gold',
            size: 13,
            scroll: 'shop',
            clip,
            onTap: () => this.onBuyRole(r.id),
          });
        }
        y += cardH + ui.px(8);
      }

      section('主题（成就解锁）');
      for (const t of v.themes) {
        const cardH = ui.px(66);
        ui.fillRound({ x: innerX, y, w: cw, h: cardH }, COLOR.panelSoft, ui.px(12));
        ui.ctx.save();
        ui.ctx.fillStyle = t.color;
        ui.ctx.beginPath();
        ui.ctx.arc(innerX + ui.px(18), y + ui.px(22), ui.px(6), 0, Math.PI * 2);
        ui.ctx.fill();
        ui.ctx.restore();
        ui.text(t.name, innerX + ui.px(32), y + ui.px(26), { size: 14, weight: 700 });
        ui.text(t.desc, innerX + ui.px(12), y + ui.px(48), { size: 10, color: COLOR.dim });
        const bw = ui.px(96);
        const bx = innerX + cw - bw - ui.px(10);
        const by = y + (cardH - ui.px(36)) / 2;
        if (t.active) {
          ui.text('使用中', bx + bw / 2, by + ui.px(18), { size: 12, color: COLOR.primary, align: 'center', baseline: 'middle' });
        } else if (t.unlocked) {
          ui.button(`theme-use-${t.id}`, { x: bx, y: by, w: bw, h: ui.px(36) }, '使用', {
            kind: 'ghost',
            size: 13,
            scroll: 'shop',
            clip,
            onTap: () => this.onPickTheme(t.id),
          });
        } else {
          ui.text(`${t.needLayers} 层解锁`, bx + bw / 2, by + ui.px(18), {
            size: 11,
            color: COLOR.faint,
            align: 'center',
            baseline: 'middle',
          });
        }
        y += cardH + ui.px(8);
      }

      section('成就');
      for (const a of v.achievements) {
        const rowH = ui.px(38);
        if (a.claimed) ui.fillRound({ x: innerX, y, w: cw, h: rowH - ui.px(4) }, 'rgba(255,255,255,0.03)', ui.px(8));
        ui.text(a.name, innerX + ui.px(8), y + ui.px(18), { size: 12, weight: 600 });
        ui.text(`${a.threshold} 层`, innerX + cw * 0.5, y + ui.px(18), { size: 11, color: COLOR.dim });
        ui.text(a.rewardText, innerX + cw * 0.68, y + ui.px(18), { size: 11, color: COLOR.gold });
        ui.text(a.claimed ? '已领取' : a.reached ? '可领取' : '未达成', innerX + cw, y + ui.px(18), {
          size: 11,
          color: a.claimed ? COLOR.faint : a.reached ? COLOR.primary : COLOR.faint,
          align: 'right',
        });
        y += rowH;
      }
    }

    y += ui.px(4);
    for (const ln of ui.wrap(this.shopSub, cw, 10)) {
      ui.text(ln, innerX, y, { size: 10, color: COLOR.faint });
      y += ui.px(15);
    }

    ui.scrollEnd('shop', clip, Math.max(0, y - originY + ui.px(8)));

    ui.button('btn-shop-close', { x: innerX, y: rect.y + rect.h - ui.px(54), w: cw, h: ui.px(46) }, '关闭', {
      kind: 'primary',
      onTap: () => this.onCloseShop(),
    });
  }

  // —— 排行榜 ——

  private drawRank(): void {
    const ui = this.ui;
    const rect = { x: ui.px(10), y: ui.safeTop + ui.px(8), w: this.vw - ui.px(20), h: this.vh - ui.safeTop - ui.safeBottom - ui.px(16) };
    ui.scrim(0.82);
    ui.panel(rect, ui.px(16));

    const innerX = rect.x + ui.px(16);
    const cw = rect.w - ui.px(32);
    ui.text('排行榜', innerX, rect.y + ui.px(26), { size: 19, weight: 800 });
    ui.text(this.rankVer, rect.x + rect.w - ui.px(16), rect.y + ui.px(26), {
      size: 10,
      color: COLOR.faint,
      align: 'right',
    });

    const tabW = (cw - ui.px(8)) / 2;
    const tabY = rect.y + ui.px(38);
    ui.pill('tab-friend', { x: innerX, y: tabY, w: tabW, h: ui.px(38) }, '好友榜', this.rankTab === 'friend', () =>
      this.onRankTab('friend'),
    );
    ui.pill(
      'tab-daily',
      { x: innerX + tabW + ui.px(8), y: tabY, w: tabW, h: ui.px(38) },
      '每日 Top100',
      this.rankTab === 'daily',
      () => this.onRankTab('daily'),
    );

    const listTop = tabY + ui.px(48);
    const listH = rect.y + rect.h - ui.px(96) - listTop;
    const clip = { x: innerX, y: listTop, w: cw, h: listH };
    const originY = ui.scrollTop('rank', clip);
    let y = originY + ui.px(12);

    if (this.rankEntries.length === 0) {
      const loading = this.rankVer === '加载中…';
      const failed = !loading && this.rankVer.includes('失败');
      const text = loading
        ? '正在读取好友榜…'
        : failed
          ? '好友榜加载失败，关闭后可重试'
          : this.rankTab === 'friend'
            ? '还没有好友成绩，先跑一局吧'
            : '还没有成绩，先跑一局吧';
      ui.text(text, innerX + cw / 2, y + ui.px(12), {
        size: 12,
        color: failed ? COLOR.danger : loading ? COLOR.primary : COLOR.dim,
        align: 'center',
      });
      y += ui.px(40);
    } else {
      for (const e of this.rankEntries) {
        const rowH = ui.px(38);
        if (e.self) ui.fillRound({ x: innerX, y: y - ui.px(10), w: cw, h: rowH - ui.px(2) }, COLOR.self, ui.px(8));
        ui.text(String(e.rank), innerX + ui.px(10), y + ui.px(8), { size: 12, color: COLOR.faint, weight: 600 });
        const name = e.nickname.length > 8 ? `${e.nickname.slice(0, 8)}…` : e.nickname;
        ui.text(`${name}${e.self && e.nickname !== '我' ? '（我）' : ''}`, innerX + ui.px(38), y + ui.px(8), {
          size: 12,
          weight: e.self ? 700 : 400,
          color: e.self ? COLOR.primary : COLOR.text,
        });
        if (e.layers > 0) {
          ui.text(`${e.layers} 层`, innerX + cw - ui.px(78), y + ui.px(8), { size: 11, color: COLOR.dim, align: 'right' });
        }
        ui.text(String(e.score), innerX + cw - ui.px(10), y + ui.px(8), { size: 13, weight: 600, align: 'right' });
        y += rowH;
      }
    }

    const noteY = y + ui.px(6);
    for (const ln of ui.wrap(this.rankNote, cw, 10)) {
      ui.text(ln, innerX, noteY, { size: 10, color: COLOR.faint });
      y += ui.px(14);
    }

    ui.scrollEnd('rank', clip, Math.max(0, y - originY + ui.px(8)));

    ui.button('btn-rank-close', { x: innerX, y: rect.y + rect.h - ui.px(54), w: cw, h: ui.px(46) }, '关闭', {
      kind: 'primary',
      onTap: () => this.onCloseRank(),
    });
  }

  // —— 战绩卡 ——

  private drawCardOverlay(): void {
    const ui = this.ui;
    ui.scrim(0.86);
    const w = Math.min(this.vw - ui.px(28), ui.px(360));
    const h = Math.min(this.vh - ui.safeTop - ui.safeBottom - ui.px(40), w * (4 / 3) + ui.px(96));
    const rect = { x: (this.vw - w) / 2, y: (this.vh - h) / 2, w, h };
    const imgH = h - ui.px(140);
    const scale = Math.min(w / this.cardCanvas.width, imgH / this.cardCanvas.height);
    const dw = this.cardCanvas.width * scale;
    const dh = this.cardCanvas.height * scale;
    ui.ctx.save();
    ui.ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ui.ctx.shadowBlur = 20;
    ui.ctx.drawImage(this.cardCanvas as unknown as CanvasImageSource, rect.x + (w - dw) / 2, rect.y + ui.px(46), dw, dh);
    ui.ctx.restore();

    const by = rect.y + ui.px(46) + dh + ui.px(12);
    const bw = (w - ui.px(20)) / 2;
    ui.button('btn-card-shuffle', { x: rect.x, y: by, w: bw, h: ui.px(44) }, '换一句文案', {
      kind: 'ghost',
      size: 13,
      onTap: () => this.onShuffleQuip(),
    });
    ui.button('btn-card-save', { x: rect.x + bw + ui.px(20), y: by, w: bw, h: ui.px(44) }, '保存图片', {
      kind: 'primary',
      size: 13,
      onTap: () => this.onSaveCard(),
    });
    ui.button('btn-card-close', { x: rect.x + w - ui.px(40), y: rect.y - ui.px(2), w: ui.px(40), h: ui.px(40) }, '×', {
      kind: 'ghost',
      size: 18,
      minHit: 44,
      onTap: () => this.onCloseCard(),
    });
  }

  // —— 回调（由入口注入，避免视图直接依赖 AppCore） ——

  onStart: () => void = () => {};
  /** 任意 Canvas 按钮点击（入口接到 MiniSfx.tap） */
  onUiTap: () => void = () => {};
  onRestart: () => void = () => {};
  onPause: () => void = () => {};
  onResume: () => void = () => {};
  onHome: () => void = () => {};
  onRevive: () => void = () => {};
  onReviveSkip: () => void = () => {};
  onToggleSound: () => void = () => {};
  onToggleHaptic: () => void = () => {};
  onShareCard: () => void = () => {};
  onShuffleQuip: () => void = () => {};
  onSaveCard: () => void = () => {};
  onCloseCard: () => void = () => {};
  onDouble: () => void = () => {};
  onAdRetry: () => void = () => {};
  onOpenShop: () => void = () => {};
  onOpenRank: () => void = () => {};
  onExtraAttempt: () => void = () => {};
  onDismissNoDaily: () => void = () => {};
  onBuyRole: (id: string) => void = () => {};
  onEquipRole: (id: string) => void = () => {};
  onPickTheme: (id: string) => void = () => {};
  onRankTab: (tab: 'friend' | 'daily') => void = () => {};
  onCloseShop: () => void = () => {};
  onCloseRank: () => void = () => {};

  // —— 隐私授权 / 法务文档 ——
  onPrivacyAgree: () => void = () => {};
  onPrivacyDecline: () => void = () => {};
  onPrivacyClose: () => void = () => {};
  onOpenPrivacy: () => void = () => {};
  onOpenTerms: () => void = () => {};
}
