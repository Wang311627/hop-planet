/**
 * 小游戏 Canvas UI 工具箱（W7）
 *
 * 设计要点：
 *   1) 立即模式：每帧重绘并登记可点击区域（region），触摸事件用上一帧的区域做命中；
 *   2) 命中热区不小于 44px（`MIN_HIT`），小按钮也能点得中；
 *   3) 滚动容器：拖动改 scrollOffset，区域按偏移绘制并裁剪命中；
 *   4) 坐标系是 CSS 逻辑像素，DPR 只影响画布分辨率（ctx 已 setTransform）。
 *
 * 这里不引用任何 DOM / wx API，输入由入口转成坐标后传进来。
 */

import { COLOR, FONT } from './theme';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Region extends Rect {
  id: string;
  onTap?: () => void;
  /** 所属滚动容器：拖动时按 dy 滚动，而不是触发点击 */
  scroll?: string;
  /** 命中裁剪区（滚动容器可视区） */
  clip?: Rect;
  /** 最小命中尺寸（默认 44） */
  minHit?: number;
}

export interface ButtonOpts {
  kind?: 'primary' | 'ghost' | 'danger' | 'text' | 'gold';
  size?: number;
  disabled?: boolean;
  /** 点击回调；不传 = 纯展示 */
  onTap?: () => void;
  scroll?: string;
  clip?: Rect;
  minHit?: number;
}

const MIN_HIT = 44;

export class UI {
  ctx!: CanvasRenderingContext2D;
  w = 0;
  h = 0;
  /** UI 缩放：以 375 宽为基准，限制在 0.84–1.32，保证小屏不挤、大屏不空 */
  s = 1;
  safeTop = 0;
  safeBottom = 0;
  /** 任意可点击区域的统一回调（用于按钮音效；不改变命中语义） */
  onAnyTap?: () => void;

  private regions: Region[] = [];
  private scrollOffset = new Map<string, number>();
  /** 上一帧测得的容器视口与内容高度（跨帧保留，滚动才有边界） */
  private scrollMeta = new Map<string, { rect: Rect; contentH: number }>();
  private pressed: Region | null = null;
  private pressX = 0;
  private pressY = 0;
  private moved = false;
  private activeScroll: string | null = null;
  private scrollDragging = false;

  begin(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    this.ctx = ctx;
    this.w = w;
    this.h = h;
    this.s = Math.max(0.84, Math.min(1.32, Math.min(w / 375, h / 667)));
    this.regions.length = 0;
  }

  setSafeArea(top: number, bottom: number): void {
    this.safeTop = top;
    this.safeBottom = bottom;
  }

  px(v: number): number {
    return v * this.s;
  }

  font(size: number, weight = 400): string {
    return `${weight} ${Math.round(size * this.s)}px ${FONT}`;
  }

  // —— 基础绘制 ——

  text(
    str: string,
    x: number,
    y: number,
    o: { size?: number; color?: string; weight?: number; align?: 'left' | 'center' | 'right'; baseline?: 'top' | 'middle' | 'alphabetic'; alpha?: number } = {},
  ): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = this.font(o.size ?? 14, o.weight ?? 400);
    ctx.fillStyle = o.color ?? COLOR.text;
    ctx.textAlign = o.align ?? 'left';
    ctx.textBaseline = o.baseline ?? 'alphabetic';
    if (o.alpha !== undefined) ctx.globalAlpha = o.alpha;
    ctx.fillText(str, x, y);
    ctx.restore();
  }

  measure(str: string, size: number, weight = 400): number {
    this.ctx.save();
    this.ctx.font = this.font(size, weight);
    const w = this.ctx.measureText(str).width;
    this.ctx.restore();
    return w;
  }

  /** 按宽度折行（中文逐字测量），用于归因 / 鼓励等长文案 */
  wrap(str: string, maxW: number, size: number, weight = 400): string[] {
    const out: string[] = [];
    this.ctx.save();
    this.ctx.font = this.font(size, weight);
    for (const para of String(str).split('\n')) {
      let line = '';
      for (const ch of para) {
        const test = line + ch;
        if (this.ctx.measureText(test).width > maxW && line) {
          out.push(line);
          line = ch;
        } else {
          line = test;
        }
      }
      out.push(line);
    }
    this.ctx.restore();
    return out;
  }

  roundRect(x: number, y: number, w: number, h: number, r: number): void {
    const ctx = this.ctx;
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  fillRound(r: Rect, color: string, radius = 12, alpha = 1): void {
    const ctx = this.ctx;
    ctx.save();
    if (alpha !== 1) ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    this.roundRect(r.x, r.y, r.w, r.h, radius);
    ctx.fill();
    ctx.restore();
  }

  strokeRound(r: Rect, color: string, radius = 12, lineWidth = 1): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    this.roundRect(r.x, r.y, r.w, r.h, radius);
    ctx.stroke();
    ctx.restore();
  }

  /** 全屏遮罩 */
  scrim(alpha = 0.72): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = `rgba(4,7,14,${alpha})`;
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.restore();
  }

  /** 弹窗面板（居中，自动限制在安全区内） */
  panel(rect: Rect, radius = 18): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 24;
    ctx.fillStyle = COLOR.panel;
    this.roundRect(rect.x, rect.y, rect.w, rect.h, radius);
    ctx.fill();
    ctx.restore();
    this.strokeRound(rect, COLOR.line, radius, 1);
  }

  // —— 组件 ——

  button(id: string, rect: Rect, label: string, o: ButtonOpts = {}): void {
    const kind = o.kind ?? 'ghost';
    const disabled = o.disabled === true;
    const ctx = this.ctx;
    const fs = o.size ?? 16;
    ctx.save();
    if (disabled) ctx.globalAlpha = 0.45;
    if (kind === 'primary' || kind === 'gold' || kind === 'danger') {
      ctx.fillStyle = kind === 'primary' ? COLOR.primary : kind === 'gold' ? COLOR.gold : COLOR.danger;
      this.roundRect(rect.x, rect.y, rect.w, rect.h, rect.h / 2);
      ctx.fill();
    } else if (kind === 'ghost') {
      ctx.fillStyle = COLOR.panelSoft;
      this.roundRect(rect.x, rect.y, rect.w, rect.h, rect.h / 2);
      ctx.fill();
      this.strokeRound(rect, COLOR.line, rect.h / 2, 1);
    }
    ctx.restore();

    const color =
      kind === 'primary' || kind === 'gold' ? COLOR.primaryInk : kind === 'danger' ? '#fff' : COLOR.text;
    this.text(label, rect.x + rect.w / 2, rect.y + rect.h / 2 + 0.5, {
      size: fs,
      color,
      weight: 600,
      align: 'center',
      baseline: 'middle',
      alpha: disabled ? 0.6 : 1,
    });

    this.region(id, rect, disabled ? undefined : o.onTap, {
      scroll: o.scroll,
      clip: o.clip,
      minHit: o.minHit,
    });
  }

  /** 小胶囊开关（音效 / 震动） */
  pill(id: string, rect: Rect, label: string, active: boolean, onTap: () => void, scroll?: string, clip?: Rect): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = active ? 'rgba(126,240,196,0.16)' : COLOR.panelSoft;
    this.roundRect(rect.x, rect.y, rect.w, rect.h, rect.h / 2);
    ctx.fill();
    ctx.restore();
    this.strokeRound(rect, active ? 'rgba(126,240,196,0.55)' : COLOR.line, rect.h / 2, 1);
    this.text(label, rect.x + rect.w / 2, rect.y + rect.h / 2 + 0.5, {
      size: 13,
      color: active ? COLOR.primary : COLOR.dim,
      weight: 600,
      align: 'center',
      baseline: 'middle',
    });
    this.region(id, rect, onTap, { scroll, clip });
  }

  /** 登记一个可点击区域（也可只做命中，不绘制） */
  region(
    id: string,
    rect: Rect,
    onTap?: () => void,
    o: { scroll?: string; clip?: Rect; minHit?: number } = {},
  ): void {
    const min = o.minHit ?? MIN_HIT;
    let { x, y, w, h } = rect;
    if (h < min) {
      y -= (min - h) / 2;
      h = min;
    }
    if (w < min) {
      x -= (min - w) / 2;
      w = min;
    }
    this.regions.push({ id, x, y, w, h, onTap, scroll: o.scroll, clip: o.clip });
  }

  // —— 滚动容器 ——

  /** 返回内容起点 y（调用方按此往下画），区域请带上 scroll+clip */
  scrollTop(id: string, rect: Rect): number {
    const prev = this.scrollMeta.get(id);
    const contentH = prev?.contentH ?? 0;
    const off = this.clampTo(this.scrollOffset.get(id) ?? 0, contentH, rect.h);
    this.scrollOffset.set(id, off);
    this.scrollMeta.set(id, { rect, contentH });
    // 整块可视区都可拖动（空白处也能滚），内部按钮后注册、优先级更高
    this.region(`scroll:${id}`, rect, undefined, { scroll: id, minHit: 0 });
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    return rect.y - off;
  }

  scrollEnd(id: string, rect: Rect, contentH: number): void {
    const off = this.clampTo(this.scrollOffset.get(id) ?? 0, contentH, rect.h);
    this.scrollOffset.set(id, off);
    this.scrollMeta.set(id, { rect, contentH });
    this.ctx.restore();
    // 滚动条：内容超出时画一条细指示
    if (contentH > rect.h + 1) {
      const barH = Math.max(this.px(28), (rect.h / contentH) * rect.h);
      const max = contentH - rect.h;
      const barY = rect.y + (off / Math.max(1, max)) * (rect.h - barH);
      const ctx = this.ctx;
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      this.roundRect(rect.x + rect.w - this.px(3), barY, this.px(2.5), barH, this.px(1.5));
      ctx.fill();
      ctx.restore();
    }
  }

  private clampTo(v: number, contentH: number, viewH: number): number {
    return Math.max(0, Math.min(Math.max(0, contentH - viewH), v));
  }

  scrollBy(id: string, dy: number): void {
    const meta = this.scrollMeta.get(id);
    const cur = this.scrollOffset.get(id) ?? 0;
    this.scrollOffset.set(id, this.clampTo(cur + dy, meta?.contentH ?? 0, meta?.rect.h ?? 0));
  }

  resetScroll(id: string): void {
    this.scrollOffset.set(id, 0);
  }

  // —— 命中与触摸 ——

  hitTest(x: number, y: number): Region | null {
    for (let i = this.regions.length - 1; i >= 0; i--) {
      const r = this.regions[i];
      if (r.clip && !(x >= r.clip.x && x <= r.clip.x + r.clip.w && y >= r.clip.y && y <= r.clip.y + r.clip.h)) {
        continue;
      }
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r;
    }
    return null;
  }

  /** 返回 true 表示这次触摸被 UI 消费（不应该再触发蓄力） */
  onTouchStart(x: number, y: number): boolean {
    const r = this.hitTest(x, y);
    this.pressed = r;
    this.pressX = x;
    this.pressY = y;
    this.moved = false;
    this.activeScroll = r?.scroll ?? null;
    this.scrollDragging = false;
    return !!r;
  }

  onTouchMove(x: number, y: number): boolean {
    if (!this.pressed) return false;
    const dx = x - this.pressX;
    const dy = y - this.pressY;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) this.moved = true;
    if (this.activeScroll && Math.abs(dy) > 2) {
      this.scrollBy(this.activeScroll, -dy);
      this.pressX = x;
      this.pressY = y;
      this.scrollDragging = true;
      this.moved = true;
    }
    return true;
  }

  onTouchEnd(x: number, y: number): boolean {
    const r = this.pressed;
    const dragging = this.scrollDragging;
    this.pressed = null;
    this.activeScroll = null;
    this.scrollDragging = false;
    if (!r) return false;
    if (!this.moved && !dragging && r.onTap) {
      this.onAnyTap?.();
      r.onTap();
    }
    void x;
    void y;
    return true;
  }

  onTouchCancel(): void {
    this.pressed = null;
    this.activeScroll = null;
    this.scrollDragging = false;
  }

  get scrolling(): boolean {
    return this.scrollDragging;
  }
}
