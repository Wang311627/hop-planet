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

import type { Layer, PlanetInfo } from '../core/types';
import { mulberry32 } from '../core/rng';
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

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly tables: Tables,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D 不可用');
    this.ctx = ctx;
    // 星空用固定种子生成，避免每帧抖动
    const rng = mulberry32(20261226);
    for (let i = 0; i < 70; i++) {
      this.stars.push({ x: rng(), y: rng(), r: 0.6 + rng() * 1.8, a: 0.15 + rng() * 0.5 });
    }
    this.resize();
  }

  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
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

    this.drawBackground(planet, camera);
    this.drawPlatforms(session, camera);
    this.drawPlayer(session, camera, dtMs);
    this.drawRings(camera, dtMs);
  }

  private drawBackground(planet: PlanetInfo, camera: CameraRig): void {
    const ctx = this.ctx;
    const top = mix(planet.themeColor, [8, 10, 22], 0.72);
    const bottom = mix(planet.themeColor, [4, 5, 12], 0.93);
    const g = ctx.createLinearGradient(0, 0, 0, this.h);
    g.addColorStop(0, `rgb(${top[0]},${top[1]},${top[2]})`);
    g.addColorStop(1, `rgb(${bottom[0]},${bottom[1]},${bottom[2]})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.w, this.h);

    // 视差星点
    const shiftX = (-camera.xQ / 1000) * 0.06 * this.scale;
    const shiftY = (camera.yQ / 1000) * 0.06 * this.scale * ISO_Y;
    for (const s of this.stars) {
      const x = ((s.x * this.w + shiftX) % this.w + this.w) % this.w;
      const y = ((s.y * this.h * 0.85 + shiftY) % (this.h * 0.85) + this.h * 0.85) % (this.h * 0.85);
      ctx.fillStyle = `rgba(255,255,255,${s.a})`;
      ctx.beginPath();
      ctx.arc(x, y, s.r, 0, Math.PI * 2);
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
    const start = Math.max(1, session.layerIndex - 2);
    const end = session.layerIndex + 14;
    for (let i = start; i <= end; i++) {
      const layer = session.layerAt(i);
      if (!layer) continue;
      const pos = this.project(layer.xQ, layer.yQ, camera);
      const r = (layer.widthQ / 2000) * this.scale;
      if (r <= 0.5) continue;
      const isCurrent = i === session.layerIndex;
      const isNext = i === session.layerIndex + 1;
      const past = i < session.layerIndex;

      let alpha = 1;
      if (past) alpha = 0.55;
      if (i > session.layerIndex + 10) alpha *= Math.max(0, 1 - (i - session.layerIndex - 10) / 5);
      if (pos.y < -this.h * 0.2 || pos.y > this.h * 1.2) continue;

      const color = this.platformColor(layer);

      // 侧壁（厚度感）
      ctx.globalAlpha = alpha;
      ctx.fillStyle = rgba(color, 0.35);
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y + r * 0.26, r, r * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();

      // 顶面
      const grad = ctx.createRadialGradient(pos.x - r * 0.3, pos.y - r * 0.2, r * 0.2, pos.x, pos.y, r);
      grad.addColorStop(0, rgba(color, 0.95));
      grad.addColorStop(0.65, rgba(color, 0.72));
      grad.addColorStop(1, rgba(color, 0.45));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y, r, r * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.lineWidth = isCurrent ? 2.5 : 1.5;
      ctx.strokeStyle = isNext
        ? 'rgba(255,255,255,0.85)'
        : isCurrent
          ? 'rgba(255,255,255,0.55)'
          : rgba(color, 0.85);
      ctx.stroke();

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
        const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 260);
        ctx.strokeStyle = `rgba(255,255,255,${0.18 + pulse * 0.22})`;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.ellipse(pos.x, pos.y, r * (1.04 + pulse * 0.05), r * 0.52 * (1.04 + pulse * 0.05), 0, 0, Math.PI * 2);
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

    // 地面影子
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.beginPath();
    ctx.ellipse(base.x, base.y + 3, 22 * this.scale * 1.4, 9 * this.scale * 1.4, 0, 0, Math.PI * 2);
    ctx.fill();

    // 蓄力下蹲（视觉）
    const charging = session.phase === 'CHARGING';
    const squash = charging ? 1 - Math.min(0.22, session.snapshot().chargeP * 0.22) : 1;
    const r = 34 * this.scale;
    const bodyW = r;
    const bodyH = r * squash;

    ctx.save();
    ctx.translate(pos.x, pos.y);
    const bodyGrad = ctx.createLinearGradient(0, -bodyH, 0, bodyH);
    bodyGrad.addColorStop(0, '#ffffff');
    bodyGrad.addColorStop(1, '#b9e5ff');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.ellipse(0, -bodyH * 0.55, bodyW * 0.85, bodyH, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,30,50,0.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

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
