/**
 * 等距斜视渲染（Canvas 2D 版，技术方案 §3 的等价实现）
 *
 * 说明：正式目标引擎是 Cocos Creator 3.8，但当前环境无编辑器，
 * 因此这里用 Canvas 2D 把"逻辑平面 → 屏幕"的投影先跑通；
 * 逻辑（core/）完全不含渲染依赖，后续换引擎只替换本文件与输入/HUD。
 *
 * 投影：x 直接映射屏幕横向，y 映射屏幕纵向并按 0.72 压扁（等距斜视观感）。
 * 平台按"圆盘"绘制：判定半宽 = 半径，因此视觉与判定天然一致（dis 越大越宽）。
 */

import type { JudgeType, Layer, PlanetInfo } from '../core/types';
import { UNIT_MICRO, unitQ } from '../core/tables';
import { mulberry32 } from '../core/rng';
import { deviceDpr, nowMs, windowSize } from '../core/env';
import { CameraRig } from './CameraRig';
import type { GameSession } from './GameSession';
import type { Tables } from '../core/tables';

const ISO_Y = 0.78;

const ARC_HEIGHT = 147; // vy0² / 2g，仅视觉

interface Ring {
  xQ: number;
  yQ: number;
  ageMs: number;
  lifeMs: number;
  color: string;
  maxR: number;
}

interface Star {
  x: number;
  y: number;
  r: number;
  a: number;
}

/** 4 档判定的即时反馈（每种档位视觉不同，W3 验收） */
interface JudgeFx {
  type: JudgeType;
  xQ: number;
  yQ: number;
  errQ: number;
  dirDeg: number;
  ageMs: number;
  lifeMs: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const v = parseInt(hex.replace('#', ''), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

function mix(hex: string, target: [number, number, number], t: number): [number, number, number] {
  const [r, g, b] = hexToRgb(hex);
  return [
    Math.round(r + (target[0] - r) * t),
    Math.round(g + (target[1] - g) * t),
    Math.round(b + (target[2] - b) * t),
  ];
}

export class IsoRenderer {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private scale = 0.5;
  private stars: Star[] = [];
  private rings: Ring[] = [];
  private fx: JudgeFx[] = [];
  /** 险档全屏红闪剩余时间 */
  private riskFlashMs = 0;
  /** 吸附后的角色抖动剩余时间（"被吸回"必须有可感知的位移） */
  private snapWobbleMs = 0;
  private static readonly SNAP_WOBBLE_MS = 280;
  /** W5：当前角色与主题（商店购买后立即换装 / 换配色） */
  private roleId = 'role_01';
  private themeColor: string | null = null;
  /** W6：DrawCall 近似计数（只统计真正提交绘制的命令） */
  private frameDrawCalls = 0;
  private maxDrawCalls = 0;
  private lastSections: Record<string, number> = {};
  private peakSections: Record<string, number> = {};

  /** 切换角色外观（role_01 圆形 / role_02 方形 / role_03 小一号 / role_04 猫耳） */
  setRole(roleId: string): void {
    this.roleId = roleId;
  }

  /** 切换主题背景基色（默认苔原为程序化配色） */
  setTheme(color: string | null): void {
    this.themeColor = color;
  }

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly tables: Tables,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D 不可用');
    // 用 Proxy 统计每帧绘制命令数（等距场景的近似 DrawCall），不改变绘制行为
    const counted = new Set(['fill', 'stroke', 'fillText', 'strokeText', 'fillRect', 'strokeRect', 'drawImage', 'putImageData']);
    const self = this;
    this.ctx = new Proxy(ctx, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver) as unknown;
        if (typeof value !== 'function') return value;
        const fn = value as (...args: unknown[]) => unknown;
        if (counted.has(String(prop))) {
          return (...args: unknown[]) => {
            self.frameDrawCalls += 1;
            return fn.apply(target, args);
          };
        }
        return fn.bind(target);
      },
      set(target, prop, value) {
        return Reflect.set(target, prop, value);
      },
    });
    // 星空用固定种子生成，避免每帧抖动
    const rng = mulberry32(20261226);
    for (let i = 0; i < 70; i++) {
      this.stars.push({ x: rng(), y: rng(), r: 0.6 + rng() * 1.8, a: 0.15 + rng() * 0.5 });
    }
    this.resize();
  }

  /**
   * 视口尺寸：Web 从 window 读，小游戏显式传入（wx 没有 window / clientWidth）。
   * 逻辑尺寸用 CSS px，画布按 DPR 放大后整体 setTransform。
   */
  resize(viewport?: { w: number; h: number; dpr: number }): void {
    const dpr = Math.min(viewport?.dpr ?? deviceDpr(), 2);
    const fallback = windowSize();
    const w = viewport?.w ?? (this.canvas.clientWidth || fallback.w);
    const h = viewport?.h ?? (this.canvas.clientHeight || fallback.h);
    this.w = w;
    this.h = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.scale = Math.min(w / 820, h / 1500);
  }

  addRing(xQ: number, yQ: number, color: string, maxR = 140, lifeMs = 420): void {
    this.rings.push({ xQ, yQ, ageMs: 0, lifeMs, color, maxR });
  }

  /**
   * 4 档判定的独立视觉：
   *  PERFECT 金色星芒 + 双环；SAFE 白色小环；RISKY 红色边缘闪；SNAPPED 橙色磁吸环 + 角色抖动。
   * 吸附抖动通过 snapWobbleMs 驱动角色位移，与相机震动叠加，保证"被吸回"可感知。
   */
  addJudgeFx(type: JudgeType, xQ: number, yQ: number, errQ: number, dirDeg: number): void {
    const lifeMs = type === 'PERFECT' ? 640 : type === 'SNAPPED' ? 460 : 320;
    this.fx.push({ type, xQ, yQ, errQ, dirDeg, ageMs: 0, lifeMs });
    if (this.fx.length > 8) this.fx.shift();
    if (type === 'RISKY') this.riskFlashMs = 240;
    if (type === 'SNAPPED') this.snapWobbleMs = IsoRenderer.SNAP_WOBBLE_MS;
  }

  private project(xQ: number, yQ: number, camera: CameraRig): { x: number; y: number } {
    const px = (xQ - camera.xQ) / 1000;
    const py = (yQ - camera.yQ) / 1000;
    return {
      x: this.w / 2 + px * this.scale + camera.offsetX,
      y: this.h * 0.6 - py * this.scale * ISO_Y + camera.offsetY,
    };
  }

  draw(session: GameSession, camera: CameraRig, dtMs: number): void {
    const planet = this.tables.planetFor(session.layerIndex);

    // W6 性能口径：一帧内 Canvas 绘制命令数（fill/stroke/fillText/drawImage…）= 近似 DrawCall
    this.frameDrawCalls = 0;
    const sections: Record<string, number> = {};
    const mark = (name: string): void => {
      sections[name] = this.frameDrawCalls;
    };
    this.drawBackground(planet, camera);
    mark('bg');
    this.drawPlatforms(session, camera);
    mark('platforms');
    this.drawPlayer(session, camera, dtMs);
    mark('player');
    this.drawRings(camera, dtMs);
    this.drawJudgeFx(camera, dtMs);
    this.drawRiskFlash(dtMs);
    mark('fx');
    this.lastSections = sections;
    if (this.frameDrawCalls > this.maxDrawCalls) {
      this.maxDrawCalls = this.frameDrawCalls;
      this.peakSections = sections;
    }
  }

  /** 上一帧绘制命令数 / 峰值 / 分段累计（给性能脚本与 DEV 调试用） */
  getDrawCalls(): {
    frame: number;
    max: number;
    sections: Record<string, number>;
    peakSections: Record<string, number>;
  } {
    return {
      frame: this.frameDrawCalls,
      max: this.maxDrawCalls,
      sections: this.lastSections,
      peakSections: this.peakSections,
    };
  }

  resetDrawCallPeak(): void {
    this.maxDrawCalls = 0;
  }

  private drawBackground(planet: PlanetInfo, camera: CameraRig): void {
    const ctx = this.ctx;
    const base = this.themeColor ?? planet.themeColor;
    const top = mix(base, [8, 10, 22], 0.72);
    const bottom = mix(base, [4, 5, 12], 0.93);
    const g = ctx.createLinearGradient(0, 0, 0, this.h);
    g.addColorStop(0, `rgb(${top[0]},${top[1]},${top[2]})`);
    g.addColorStop(1, `rgb(${bottom[0]},${bottom[1]},${bottom[2]})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.w, this.h);

    // 视差星点：按透明度分 3 组，单次 beginPath + fill（70 颗星 → 3 次 DrawCall）
    const shiftX = (-camera.xQ / 1000) * 0.06 * this.scale;
    const shiftY = (camera.yQ / 1000) * 0.06 * this.scale * ISO_Y;
    const buckets: Star[][] = [[], []];
    for (const s of this.stars) {
      buckets[s.a < 0.4 ? 0 : 1].push(s);
    }
    for (let b = 0; b < buckets.length; b++) {
      if (buckets[b].length === 0) continue;
      ctx.fillStyle = `rgba(255,255,255,${[0.26, 0.52][b]})`;
      ctx.beginPath();
      for (const st of buckets[b]) {
        const x = ((st.x * this.w + shiftX) % this.w + this.w) % this.w;
        const y = ((st.y * this.h * 0.85 + shiftY) % (this.h * 0.85) + this.h * 0.85) % (this.h * 0.85);
        ctx.moveTo(x + st.r, y);
        ctx.arc(x, y, st.r, 0, Math.PI * 2);
      }
      ctx.fill();
    }
  }
  private platformColor(layer: Layer): string {
    if (layer.type === 'milestone') return '#FFD75F';
    const base = this.tables.planetFor(layer.i).themeColor;
    if (layer.type === 'narrow') return lightenHex(base, 0.18);
    return base;
  }

  private drawPlatforms(session: GameSession, camera: CameraRig): void {
    const ctx = this.ctx;
    // W6：只画身后 1 层、身前 7 层（更远的在屏幕外，白画只会抬高 DrawCall）
    const start = Math.max(1, session.layerIndex - 1);
    const end = session.layerIndex + 5;
    for (let i = start; i <= end; i++) {
      const layer = session.layerAt(i);
      if (!layer) continue;
      const pos = this.project(layer.xQ, layer.yQ, camera);
      const r = (layer.widthQ / 2000) * this.scale;
      if (r <= 0.5) continue;
      // W6：视口剔除（屏幕外的平台不提交绘制，直接降低每帧 DrawCall）
      if (pos.x < -r * 2 || pos.x > this.w + r * 2 || pos.y < -r * 3 || pos.y > this.h + r * 3) continue;

      // 易碎平台：站立期间持续抖动，最后 300ms 预警加剧（param_b = 300）
      if (i === session.layerIndex && layer.type === 'fragile' && session.pendingFragileMs !== null) {
        const remain = session.pendingFragileMs;
        const warnMs = this.tables.platformType('fragile').paramB || 300;
        const urgency = remain <= warnMs ? 1 - remain / warnMs : 0;
        const now = nowMs();
        pos.x += Math.sin(now * 0.07) * (0.8 + urgency * 3.2) * this.scale * 1.6;
        pos.y += Math.cos(now * 0.09) * (0.4 + urgency * 1.4) * this.scale;
      }
      const isCurrent = i === session.layerIndex;
      const isNext = i === session.layerIndex + 1;
      const past = i < session.layerIndex;

      let alpha = 1;
      if (past) alpha = 0.55;
      if (i > session.layerIndex + 10) alpha *= Math.max(0, 1 - (i - session.layerIndex - 10) / 5);
      if (pos.y < -this.h * 0.2 || pos.y > this.h * 1.2) continue;
      if (alpha <= 0.02) continue;

      const color = this.platformColor(layer);

      // W6：远处平台只画顶面（不做侧壁/描边），每层少 2 次绘制，视觉几乎无差
      const near = i <= session.layerIndex + 4;
      ctx.globalAlpha = alpha;
      if (near) {
        // 侧壁（厚度感）
        ctx.fillStyle = rgba(color, 0.35);
        ctx.beginPath();
        ctx.ellipse(pos.x, pos.y + r * 0.26, r, r * 0.52, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // 顶面
      const grad = ctx.createRadialGradient(pos.x - r * 0.3, pos.y - r * 0.2, r * 0.2, pos.x, pos.y, r);
      grad.addColorStop(0, rgba(color, 0.95));
      grad.addColorStop(0.65, rgba(color, 0.72));
      grad.addColorStop(1, rgba(color, 0.45));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y, r, r * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();

      if (near) {
        ctx.lineWidth = isCurrent ? 2.5 : 1.5;
        ctx.strokeStyle = isNext
          ? 'rgba(255,255,255,0.85)'
          : isCurrent
            ? 'rgba(255,255,255,0.55)'
            : rgba(color, 0.85);
        ctx.stroke();
      }

      if (layer.type === 'milestone') {
        ctx.save();
        ctx.shadowColor = '#FFD75F';
        ctx.shadowBlur = 18;
        ctx.strokeStyle = 'rgba(255,215,95,0.9)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(pos.x, pos.y, r, r * 0.5, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      if (layer.type === 'fragile') {
        ctx.strokeStyle = 'rgba(255,90,70,0.85)';
        ctx.lineWidth = 1.2;
        for (let k = -1; k <= 1; k++) {
          ctx.beginPath();
          ctx.moveTo(pos.x + k * r * 0.32, pos.y - r * 0.32);
          ctx.lineTo(pos.x + k * r * 0.42, pos.y + r * 0.3);
          ctx.stroke();
        }
      }

      if (isNext) {
        const pulse = 0.5 + 0.5 * Math.sin(nowMs() / 260);
        ctx.strokeStyle = `rgba(255,255,255,${0.18 + pulse * 0.22})`;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.ellipse(pos.x, pos.y, r * (1.04 + pulse * 0.05), r * 0.52 * (1.04 + pulse * 0.05), 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 易碎倒计时环：剩余时间越少越红、越急促
      if (i === session.layerIndex && layer.type === 'fragile' && session.pendingFragileMs !== null) {
        const delay = this.tables.platformType('fragile').paramA || this.tables.num('FRAGILE_DELAY_MS');
        const p = Math.max(0, Math.min(1, session.pendingFragileMs / delay));
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = `rgba(255,92,74,${0.5 + 0.4 * Math.sin(nowMs() / 90)})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(pos.x, pos.y, r * 1.08, r * 0.54, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
        ctx.stroke();
      }

      // 里程碑层号标签
      if (layer.type === 'milestone') {
        ctx.globalAlpha = alpha * 0.95;
        ctx.fillStyle = '#FFD75F';
        ctx.font = `${Math.max(10, 12 * this.scale * 1.6)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(`${i}`, pos.x, pos.y - r * 0.62);
      }
      ctx.globalAlpha = 1;
    }
  }

  private drawPlayer(session: GameSession, camera: CameraRig, dtMs: number): void {
    const ctx = this.ctx;
    const base = this.project(session.playerXQ, session.playerYQ, camera);

    const progress = session.jumpProgress;
    const lift = progress >= 0 ? 4 * ARC_HEIGHT * progress * (1 - progress) : 0;
    const pos = { x: base.x, y: base.y - lift * this.scale * ISO_Y };

    // 吸附抖动：衰减振荡 + 轻微上跳，让"被吸回平台"看得见
    if (this.snapWobbleMs > 0) {
      this.snapWobbleMs = Math.max(0, this.snapWobbleMs - dtMs);
      const t = this.snapWobbleMs / IsoRenderer.SNAP_WOBBLE_MS;
      const amp = 7 * this.scale * t;
      pos.x += Math.sin((1 - t) * Math.PI * 6) * amp;
      pos.y -= Math.abs(Math.sin((1 - t) * Math.PI * 3)) * amp * 0.28;
    }

    // 地面影子
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.beginPath();
    ctx.ellipse(base.x, base.y + 3, 22 * this.scale * 1.4, 9 * this.scale * 1.4, 0, 0, Math.PI * 2);
    ctx.fill();

    // 蓄力下蹲（视觉）
    const charging = session.phase === 'CHARGING';
    const squash = charging ? 1 - Math.min(0.22, session.snapshot().chargeP * 0.22) : 1;
    // 角色皮肤（W5 商店）：方块君方形、豆丁小一号、喵喵带猫耳
    const sizeMul = this.roleId === 'role_03' ? 0.82 : 1;
    const r = 34 * this.scale * sizeMul;
    const bodyW = r;
    const bodyH = r * squash;

    ctx.save();
    ctx.translate(pos.x, pos.y);
    const bodyGrad = ctx.createLinearGradient(0, -bodyH, 0, bodyH);
    bodyGrad.addColorStop(0, '#ffffff');
    bodyGrad.addColorStop(1, this.roleId === 'role_04' ? '#ffd6e8' : this.roleId === 'role_02' ? '#cfe4ff' : '#b9e5ff');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    if (this.roleId === 'role_02') {
      // 方块君：圆角方体
      const w = bodyW * 1.5;
      const h = bodyH * 1.7;
      const rad = bodyW * 0.22;
      ctx.moveTo(-w / 2 + rad, -h);
      ctx.arcTo(w / 2, -h, w / 2, 0, rad);
      ctx.arcTo(w / 2, 0, -w / 2, 0, rad);
      ctx.arcTo(-w / 2, 0, -w / 2, -h, rad);
      ctx.arcTo(-w / 2, -h, w / 2, -h, rad);
      ctx.closePath();
    } else {
      ctx.ellipse(0, -bodyH * 0.55, bodyW * 0.85, bodyH, 0, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,30,50,0.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 喵喵：两只猫耳
    if (this.roleId === 'role_04') {
      ctx.fillStyle = '#ffe6f2';
      for (const sx of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(sx * bodyW * 0.62, -bodyH * 1.35);
        ctx.lineTo(sx * bodyW * 0.12, -bodyH * 1.18);
        ctx.lineTo(sx * bodyW * 0.52, -bodyH * 0.92);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 眼睛：朝向下一平台
    const next = session.nextLayer;
    const dirX = next ? Math.round((next.xQ - session.playerXQ) / 1000) : 0;
    const eyeShift = dirX > 0 ? 3 : dirX < 0 ? -3 : 0;
    ctx.fillStyle = '#20304a';
    ctx.beginPath();
    ctx.arc(-bodyW * 0.22 + eyeShift, -bodyH * 0.7, 2.4, 0, Math.PI * 2);
    ctx.arc(bodyW * 0.22 + eyeShift, -bodyH * 0.7, 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 坠落时整体变暗
    if (session.phase === 'FALLING') {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y - r, r, r * 1.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 蓄力进度环（角色脚下）
    if (charging) {
      const p = session.snapshot().chargeP;
      ctx.strokeStyle = `rgba(255,255,255,${0.35 + p * 0.5})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y + 4, 30 * this.scale * 1.3, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
      ctx.stroke();
    }

    void dtMs;
  }

  /** 4 档判定的即时视觉（与 HUD 文案、音效、震屏一起构成"每档可区分"） */
  private drawJudgeFx(camera: CameraRig, dtMs: number): void {
    const ctx = this.ctx;
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.ageMs += dtMs;
      if (f.ageMs >= f.lifeMs) {
        this.fx.splice(i, 1);
        continue;
      }
      const t = f.ageMs / f.lifeMs;
      const fade = 1 - t;
      const pos = this.project(f.xQ, f.yQ, camera);
      ctx.save();
      ctx.globalAlpha = fade;

      if (f.type === 'PERFECT') {
        // 金色星芒：8 条长短交替的光芒 + 外扩双环
        const radius = (24 + 82 * t) * this.scale;
        ctx.strokeStyle = '#FFD75F';
        ctx.lineWidth = 3 * fade + 0.8;
        // W6：8 条星芒合并成 1 个 path 一次 stroke（原 8 次 → 1 次）
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (Math.PI * 2 * k) / 8 + t * 0.5;
          const inner = radius * 0.38;
          const outer = radius * (k % 2 === 0 ? 1 : 0.7);
          ctx.moveTo(pos.x + Math.cos(a) * inner, pos.y + Math.sin(a) * inner * 0.48);
          ctx.lineTo(pos.x + Math.cos(a) * outer, pos.y + Math.sin(a) * outer * 0.48);
        }
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,215,95,0.9)';
        ctx.beginPath();
        ctx.ellipse(pos.x, pos.y, radius * 0.92, radius * 0.46, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (f.type === 'SAFE') {
        ctx.strokeStyle = 'rgba(232,244,255,0.9)';
        ctx.lineWidth = 2;
        const r = (12 + 30 * t) * this.scale;
        ctx.beginPath();
        ctx.ellipse(pos.x, pos.y, r, r * 0.5, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (f.type === 'RISKY' || f.type === 'SNAPPED') {
        const risky = f.type === 'RISKY';
        ctx.strokeStyle = risky ? 'rgba(255,92,74,0.95)' : 'rgba(255,184,134,0.95)';
        ctx.lineWidth = 2.6;
        const r = (16 + (risky ? 34 : 52) * t) * this.scale;
        ctx.setLineDash(risky ? [] : [6, 5]);
        ctx.beginPath();
        ctx.ellipse(pos.x, pos.y, r, r * 0.5, 0, 0, Math.PI * 2);
        ctx.stroke();
        // 吸附：从原始落点拉一条虚线回平台，表现"被吸回"的方向与距离
        if (!risky) {
          const u = unitQ(f.dirDeg);
          const landQ = {
            xQ: f.xQ + Math.round((f.errQ * u.x) / UNIT_MICRO),
            yQ: f.yQ + Math.round((f.errQ * u.y) / UNIT_MICRO),
          };
          const from = this.project(landQ.xQ, landQ.yQ, camera);
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = 'rgba(255,184,134,0.75)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(from.x, from.y);
          ctx.lineTo(pos.x, pos.y);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }
      ctx.restore();
    }
  }

  /** 险档：全屏红色边缘闪（与危险近在咫尺的体感） */
  private drawRiskFlash(dtMs: number): void {
    if (this.riskFlashMs <= 0) return;
    this.riskFlashMs = Math.max(0, this.riskFlashMs - dtMs);
    const t = this.riskFlashMs / 240;
    const ctx = this.ctx;
    const cx = this.w / 2;
    const cy = this.h / 2;
    const inner = Math.min(this.w, this.h) * 0.26;
    const outer = Math.max(this.w, this.h) * 0.64;
    const g = ctx.createRadialGradient(cx, cy, inner, cx, cy, outer);
    g.addColorStop(0, 'rgba(255,60,40,0)');
    g.addColorStop(1, `rgba(255,60,40,${0.38 * t})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.w, this.h);
  }

  private drawRings(camera: CameraRig, dtMs: number): void {
    const ctx = this.ctx;
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const ring = this.rings[i];
      ring.ageMs += dtMs;
      if (ring.ageMs >= ring.lifeMs) {
        this.rings.splice(i, 1);
        continue;
      }
      const t = ring.ageMs / ring.lifeMs;
      const pos = this.project(ring.xQ, ring.yQ, camera);
      ctx.strokeStyle = ring.color;
      ctx.globalAlpha = 1 - t;
      ctx.lineWidth = 3 * (1 - t) + 1;
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y, ring.maxR * this.scale * t, ring.maxR * this.scale * t * 0.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
}

function lightenHex(hex: string, t: number): string {
  const [r, g, b] = mix(hex, [255, 255, 255], t);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}
