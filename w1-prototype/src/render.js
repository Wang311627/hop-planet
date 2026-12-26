/**
 * Canvas 2D 渲染（原型阶段，无美术资源）
 *
 * 逻辑平面：x 向右、y 向上；屏幕投影做 0.62 的纵向压缩，模拟等距斜视。
 * 平台按 02 表的半径画成椭圆石台：判定用"沿跳跃方向的半宽"，
 * 与圆盘半径一致，保证"看到的就是判定的"（W1 简化，W2 换 OBB）。
 */

import { COMBO_TABLE } from './config.js';
import { TIER_COLOR } from './judge.js';

const ISO = 0.62;          // 纵向压缩
const ANCHOR_Y = 0.6;      // 玩家在屏幕上的纵向锚点
const VIEW_MIN_W = 750;    // 至少可见 750×1200 世界像素
const VIEW_MIN_H = 1200;

function hexToRgb(hex) {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function rgba(hex, a) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}
function mix(hex, target, k) {
  const a = hexToRgb(hex);
  const b = hexToRgb(target);
  return `rgb(${Math.round(a.r + (b.r - a.r) * k)},${Math.round(a.g + (b.g - a.g) * k)},${Math.round(a.b + (b.b - a.b) * k)})`;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.w = 0;
    this.h = 0;
    this.scale = 1;
    this.cam = { x: 0, y: 0 };
    this.camReady = false;
    this.particles = [];
    this.rings = [];        // 落地冲击波
    this.pops = [];         // 飘字（+分数 / 判定）
    this.time = 0;
    this.stars = Array.from({ length: 90 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.6 + Math.random() * 1.8,
      depth: 0.15 + Math.random() * 0.55,
      a: 0.15 + Math.random() * 0.5,
    }));
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.dpr = dpr;
    this.w = w;
    this.h = h;
    this.scale = Math.min(w / VIEW_MIN_W, h / VIEW_MIN_H);
    this.viewW = w / this.scale;
    this.viewH = h / this.scale;
  }

  reset(game) {
    this.camReady = false;
    this.particles.length = 0;
    if (game) this.cam = { x: game.playerPos.x, y: game.playerPos.y };
  }

  project(x, y) {
    return {
      x: (x - this.cam.x) * this.scale + this.w / 2,
      y: -(y - this.cam.y) * ISO * this.scale + this.h * ANCHOR_Y,
    };
  }

  /** 相机跟随：偏向下一层平台，保证目标在视野内 */
  _updateCamera(game, dt) {
    const p = game.playerPos;
    let tx = p.x;
    let ty = p.y;
    const next = game.target();
    if (next) {
      tx = p.x * 0.68 + next.x * 0.32;
      ty = p.y * 0.68 + next.y * 0.32;
    }
    if (!this.camReady) {
      this.cam.x = tx;
      this.cam.y = ty;
      this.camReady = true;
      return;
    }
    const k = 1 - Math.exp(-dt * 9);
    this.cam.x += (tx - this.cam.x) * k;
    this.cam.y += (ty - this.cam.y) * k;
  }

  render(game, now, dt) {
    const ctx = this.ctx;
    this.time = now / 1000;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);

    const theme = game ? game.gen.layers[game.current - 1].planet.color : '#3FBF8F';
    this._drawBackground(theme);

    if (!game) return;
    this._updateCamera(game, dt);
    this._consumeFx(game);
    this._updateParticles(dt);
    this._updateRings(dt);

    ctx.save();
    if (game.shake > 0.2) {
      ctx.translate((Math.random() * 2 - 1) * game.shake, (Math.random() * 2 - 1) * game.shake);
    }

    this._drawPathGuide(game);
    this._drawPlatforms(game, now);
    this._drawPerfectZone(game);
    this._drawRings();
    this._drawPlayer(game, now);
    this._drawParticles();
    this._drawPops();
    ctx.restore();

    this._drawMilestone(game, now);
  }

  /** 连击里程碑高光：大字弹字 + 短暂白闪（规划 §4.2） */
  _drawMilestone(game, now) {
    const m = game.milestone;
    if (!m) return;
    const dt = now - m.at;
    if (dt > 1150) return;
    const ctx = this.ctx;

    // 白闪（只用 120ms，避免影响读数）
    if (dt < 130) {
      ctx.save();
      ctx.globalAlpha = 0.22 * (1 - dt / 130);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, this.w, this.h);
      ctx.restore();
    }

    const t = dt / 1150;
    const alpha = t < 0.12 ? t / 0.12 : 1 - Math.max(0, (t - 0.5) / 0.5);
    const pop = 1 + 0.4 * Math.exp(-dt / 150);
    const rise = -18 * Math.min(1, dt / 400);

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(this.w / 2, this.h * 0.3 + rise);
    ctx.scale(pop, pop);
    ctx.textAlign = 'center';

    const size = Math.round(56 * Math.max(0.85, this.scale));
    ctx.font = `800 ${size}px "PingFang SC","Microsoft YaHei",system-ui,sans-serif`;
    const grad = ctx.createLinearGradient(0, -size, 0, size * 0.4);
    grad.addColorStop(0, '#FFF6D0');
    grad.addColorStop(0.55, '#FFD75F');
    grad.addColorStop(1, '#FF7A3A');
    ctx.fillStyle = grad;
    ctx.shadowColor = 'rgba(255, 190, 80, .65)';
    ctx.shadowBlur = 26;
    ctx.fillText(`${m.combo} COMBO`, 0, 0);
    ctx.shadowBlur = 0;

    ctx.font = `700 ${Math.round(26 * Math.max(0.85, this.scale))}px "PingFang SC","Microsoft YaHei",system-ui,sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,.92)';
    ctx.fillText(`倍率 ×${m.mult.toFixed(1)}`, 0, size * 0.78);
    ctx.restore();
  }

  _drawBackground(theme) {
    const ctx = this.ctx;
    const g = ctx.createLinearGradient(0, 0, this.w * 0.3, this.h);
    g.addColorStop(0, mix(theme, '#000000', 0.62));
    g.addColorStop(0.45, '#0a1122');
    g.addColorStop(1, '#04060c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.w, this.h);

    // 视差星点
    const ox = this.cam.x * this.scale * 0.05;
    const oy = -this.cam.y * ISO * this.scale * 0.05;
    for (const s of this.stars) {
      let x = (s.x * this.w - ox * s.depth) % this.w;
      if (x < 0) x += this.w;
      let y = (s.y * this.h - oy * s.depth) % this.h;
      if (y < 0) y += this.h;
      ctx.globalAlpha = s.a;
      ctx.fillStyle = '#cfe9ff';
      ctx.beginPath();
      ctx.arc(x, y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  _consumeFx(game) {
    if (!game.fx.length) return;
    for (const f of game.fx) {
      const p = this.project(f.x, f.y);
      if (f.type === 'perfect') {
        this._burst(p.x, p.y - 10, TIER_COLOR.PERFECT, 26, 280);
        this._ring(p.x, p.y, TIER_COLOR.PERFECT, 1.0, f.w);
        this._pop(p.x, p.y - 30, `+${game.lastGain}`, TIER_COLOR.PERFECT);
      } else if (f.type === 'milestone') {
        this._burst(p.x, p.y - 10, '#FFD75F', 34, 340);
        this._ring(p.x, p.y, '#FFD75F', 1.35, f.w);
      } else if (f.type === 'snap') {
        this._burst(p.x, p.y, '#FFB886', 12, 160);
        this._ring(p.x, p.y, '#FFB886', 0.8, f.w);
        this._pop(p.x, p.y - 20, '吸附', '#FFB886');
      } else if (f.type === 'risky') {
        this._burst(p.x, p.y, '#FF8A6A', 10, 150);
        this._ring(p.x, p.y, '#FF8A6A', 0.7, f.w);
      } else if (f.type === 'safe') {
        this._burst(p.x, p.y, '#dff0ff', 6, 90);
        this._ring(p.x, p.y, 'rgba(223,240,255,.75)', 0.6, f.w);
      } else if (f.type === 'miss') {
        this._burst(p.x, p.y, '#FF5C4A', 16, 200);
      } else if (f.type === 'break') {
        this._burst(p.x, p.y, '#FFB04A', 26, 280);
        this._ring(p.x, p.y, '#FFB04A', 1.2);
      }
    }
    game.fx.length = 0;
  }

  /** 落地冲击波：半径以平台宽度为基准，保证和平台同尺寸可读 */
  _ring(x, y, color, scale, platformW = 240) {
    const r0 = Math.max(10, (platformW * 0.18) * this.scale * scale);
    const r1 = Math.max(40, (platformW * 0.62) * this.scale * scale);
    this.rings.push({ x, y, color, r0, r1, life: 0.36, max: 0.36 });
  }

  /** 飘字 */
  _pop(x, y, text, color) {
    this.pops.push({ x, y, text, color, life: 0.8, max: 0.8 });
  }

  _updateRings(dt) {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) this.rings.splice(i, 1);
    }
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const p = this.pops[i];
      p.life -= dt;
      if (p.life <= 0) this.pops.splice(i, 1);
    }
  }

  _drawRings() {
    const ctx = this.ctx;
    for (const r of this.rings) {
      const k = 1 - r.life / r.max;
      const rad = r.r0 + (r.r1 - r.r0) * k;
      ctx.globalAlpha = Math.max(0, 1 - k) * 0.85;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(1.5, 4 * this.scale * (1 - k));
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, rad, rad * ISO, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  _drawPops() {
    const ctx = this.ctx;
    for (const p of this.pops) {
      const k = 1 - p.life / p.max;
      ctx.globalAlpha = Math.max(0, 1 - k * k);
      ctx.fillStyle = p.color;
      ctx.font = `800 ${Math.round(27 * this.scale)}px "PingFang SC",system-ui,sans-serif`;
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(0,0,0,.45)';
      ctx.shadowBlur = 8;
      ctx.fillText(p.text, p.x, p.y - 62 * this.scale * k);
      ctx.shadowBlur = 0;
    }
    ctx.globalAlpha = 1;
  }

  _burst(x, y, color, count, speed) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.35 + Math.random() * 0.9);
      this.particles.push({
        x, y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - 60,
        life: 0.5 + Math.random() * 0.5,
        max: 1,
        color,
        size: 1.6 + Math.random() * 3.2,
      });
    }
  }

  _updateParticles(dt) {
    const arr = this.particles;
    for (let i = arr.length - 1; i >= 0; i--) {
      const p = arr[i];
      p.life -= dt;
      if (p.life <= 0) { arr.splice(i, 1); continue; }
      p.vy += 900 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.985;
    }
  }

  _drawParticles() {
    const ctx = this.ctx;
    for (const p of this.particles) {
      const a = Math.max(0, Math.min(1, p.life / 0.7));
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  _drawPathGuide(game) {
    if (!game.cfg.ASSIST) return;
    const cur = game.gen.layers[game.current - 1];
    const next = game.target();
    if (!next) return;
    const a = this.project(cur.x, cur.y);
    const b = this.project(next.x, next.y);
    const ctx = this.ctx;
    ctx.save();
    ctx.setLineDash([6, 10]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(160, 210, 255, .22)';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.restore();
  }

  _drawPlatforms(game, now) {
    const layers = game.gen.layers;
    // 只画视野附近的层，按 y 从远到近
    const visible = layers.filter((l) => !l.broken
      && Math.abs(l.x - this.cam.x) < this.viewW * 0.9
      && Math.abs(l.y - this.cam.y) < this.viewH * 0.9);
    visible.sort((a, b) => b.y - a.y);

    for (const l of visible) this._drawPlatform(l, game, now);
  }

  _drawPlatform(l, game, now) {
    const ctx = this.ctx;
    const { x: sx, y: sy } = this.project(l.x, l.y);
    const r = (l.width / 2) * this.scale;
    const ry = r * ISO;
    const th = Math.max(7, 16 * this.scale);
    const theme = l.planet.color;

    const isTarget = game && game.target() === l;
    const isCurrent = game && game.current === l.i;
    const isFragile = l.type === 'fragile';

    // 易碎平台：碎裂倒计时的抖动
    let shakeX = 0;
    if (isFragile && game && game.fragile && game.fragile.layer === l.i) {
      const left = game.fragile.deadline - now;
      if (left < 260) shakeX = Math.sin(now * 0.06) * 2.5 * (1 - left / 260);
    }

    ctx.save();
    ctx.translate(sx + shakeX, sy);

    // 底部投影
    ctx.fillStyle = 'rgba(0,0,0,.25)';
    ctx.beginPath();
    ctx.ellipse(0, th + 8, r * 1.05, ry * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();

    // 侧壁：按类型取色（里程碑金色、易碎琥珀色），避免金台配绿底
    let sideBase = theme;
    if (l.type === 'milestone') sideBase = '#a97c14';
    else if (isFragile) sideBase = '#8a4a12';
    else if (l.type === 'narrow') sideBase = '#2b7fa8';
    ctx.fillStyle = mix(sideBase, '#000000', 0.5);
    ctx.beginPath();
    ctx.ellipse(0, th, r, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-r, 0, r * 2, th);

    // 顶面
    let topLight = 0.3;
    let topDark = 0.05;
    if (l.type === 'milestone') { topLight = 0.55; topDark = 0.1; }
    if (l.type === 'narrow') { topLight = 0.45; }
    if (isFragile) { topLight = 0.2; }
    const grad = ctx.createLinearGradient(0, -ry, 0, ry);
    if (isFragile) {
      grad.addColorStop(0, '#ffcf8a');
      grad.addColorStop(1, '#c96a24');
    } else if (l.type === 'milestone') {
      grad.addColorStop(0, '#ffe9a6');
      grad.addColorStop(1, '#c9962a');
    } else {
      grad.addColorStop(0, mix(theme, '#ffffff', topLight));
      grad.addColorStop(1, mix(theme, '#000000', topDark));
    }
    ctx.fillStyle = grad;
    if (l.type === 'milestone') {
      ctx.shadowColor = 'rgba(255, 215, 95, .55)';
      ctx.shadowBlur = 22 * this.scale;
    }
    ctx.beginPath();
    ctx.ellipse(0, 0, r, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // 描边
    ctx.lineWidth = Math.max(1, 1.6 * this.scale);
    if (l.type === 'milestone') ctx.strokeStyle = 'rgba(255, 236, 160, .95)';
    else if (isFragile) ctx.strokeStyle = 'rgba(255, 196, 120, .75)';
    else if (l.type === 'narrow') ctx.strokeStyle = 'rgba(190, 240, 255, .8)';
    else ctx.strokeStyle = 'rgba(255, 255, 255, .28)';
    ctx.beginPath();
    ctx.ellipse(0, 0, r, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 易碎裂纹（用 paramA 做确定性偏移）
    if (isFragile) {
      ctx.strokeStyle = 'rgba(120, 55, 10, .65)';
      ctx.lineWidth = Math.max(1, 1.4 * this.scale);
      for (let k = 0; k < 3; k++) {
        const a0 = (l.paramA * 6.28 + k * 2.1) % 6.28;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a0) * r * 0.15, Math.sin(a0) * ry * 0.15);
        ctx.lineTo(Math.cos(a0 + 0.4) * r * 0.72, Math.sin(a0 + 0.4) * ry * 0.72);
        ctx.stroke();
      }
    }

    // 里程碑星标
    if (l.type === 'milestone') {
      ctx.fillStyle = 'rgba(90, 62, 0, .85)';
      ctx.font = `700 ${Math.round(15 * this.scale)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('★', 0, 1);
    }

    // 层号
    ctx.fillStyle = 'rgba(255,255,255,.28)';
    ctx.font = `600 ${Math.round(9 * this.scale)}px ui-monospace, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(l.i), 0, l.type === 'milestone' ? 14 * this.scale : 0);

    // 当前目标：呼吸描边
    if (isTarget && game.state !== 'airborne' && game.state !== 'falling') {
      const pulse = 0.45 + 0.35 * Math.sin(this.time * 4.2);
      ctx.strokeStyle = `rgba(120, 230, 255, ${pulse})`;
      ctx.lineWidth = Math.max(2, 2.4 * this.scale);
      ctx.beginPath();
      ctx.ellipse(0, 0, r + 4, ry + 3, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 易碎倒计时圆环
    if (isFragile && game && game.fragile && game.fragile.layer === l.i) {
      const frac = Math.max(0, Math.min(1, (game.fragile.deadline - now) / game.cfg.FRAGILE_DELAY_MS));
      ctx.strokeStyle = frac > 0.4 ? 'rgba(255, 210, 120, .95)' : 'rgba(255, 90, 70, .95)';
      ctx.lineWidth = Math.max(2, 3 * this.scale);
      ctx.beginPath();
      ctx.ellipse(0, 0, r + 7, ry + 5, 0, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  _drawPerfectZone(game) {
    if (!game.cfg.ASSIST) return;
    const next = game.target();
    if (!next) return;
    const cfg = game.cfg;
    const hw = next.width / 2;
    const pb = Math.min(cfg.PERFECT_BAND_PX * next.perfectMul, hw);
    const rad = (next.dirDeg * Math.PI) / 180;
    const ux = Math.sin(rad);
    const uy = Math.cos(rad);
    const a = this.project(next.x - ux * pb, next.y - uy * pb);
    const b = this.project(next.x + ux * pb, next.y + uy * pb);
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = 'rgba(130, 255, 190, .65)';
    ctx.lineWidth = Math.max(2, 4 * this.scale);
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(95, 208, 138, .8)';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.restore();
  }

  _drawPlayer(game, now) {
    const ctx = this.ctx;
    const p = this.playerScreen(game);
    const r = (game.cfg.CHAR_W / 2) * this.scale;
    const airborne = game.state === 'airborne';
    const falling = game.state === 'falling';

    // 影子
    const ground = this.project(game.playerPos.x, game.playerPos.y);
    const shadowScale = airborne ? 0.55 : 1;
    ctx.fillStyle = `rgba(0,0,0,${airborne ? 0.18 : 0.3})`;
    ctx.beginPath();
    ctx.ellipse(ground.x, ground.y + 2, r * 0.8 * shadowScale, r * 0.3 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();

    // 蓄力压缩
    let sx = 1;
    let sy = 1;
    if (game.state === 'charging') {
      const pw = game.chargePower();
      sx = 1 + 0.24 * pw;
      sy = 1 - 0.3 * pw;
    }

    // 落地挤压回弹：Perfect 更明显，让"踩准了"有身体反馈
    const landDt = now - game.landAt;
    if (landDt >= 0 && landDt < 200) {
      const k = 1 - landDt / 200;
      const amp = game.lastTier === 'PERFECT' ? 0.34 : 0.18;
      sx *= 1 + amp * k;
      sy *= 1 - amp * k;
    }
    if (falling) {
      ctx.globalAlpha = Math.max(0, 1 - (game.fallDrop / 700));
    }

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(sx, sy);

    // 光晕
    const glow = ctx.createRadialGradient(0, 0, r * 0.3, 0, 0, r * 1.6);
    glow.addColorStop(0, 'rgba(150, 230, 255, .35)');
    glow.addColorStop(1, 'rgba(150, 230, 255, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.6, 0, Math.PI * 2);
    ctx.fill();

    // 身体
    const body = ctx.createRadialGradient(-r * 0.32, -r * 0.38, r * 0.2, 0, 0, r);
    body.addColorStop(0, '#ffffff');
    body.addColorStop(0.55, '#d7f2ff');
    body.addColorStop(1, '#57b7e6');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = Math.max(1, 1.5 * this.scale);
    ctx.strokeStyle = 'rgba(255,255,255,.65)';
    ctx.stroke();

    // 眼睛看向目标方向
    const next = game.target();
    const face = next ? Math.sign(Math.sin((next.dirDeg * Math.PI) / 180)) || 1 : 1;
    ctx.fillStyle = '#12324a';
    const eyeR = r * 0.11;
    ctx.beginPath();
    ctx.ellipse(-r * 0.24 + face * r * 0.05, -r * 0.14, eyeR, eyeR * 1.15, 0, 0, Math.PI * 2);
    ctx.ellipse(r * 0.24 + face * r * 0.05, -r * 0.14, eyeR, eyeR * 1.15, 0, 0, Math.PI * 2);
    ctx.fill();

    // 嘴
    ctx.strokeStyle = 'rgba(18, 50, 74, .7)';
    ctx.lineWidth = Math.max(1, 1.2 * this.scale);
    ctx.beginPath();
    ctx.arc(0, r * 0.12, r * 0.22, 0.25, Math.PI - 0.25);
    ctx.stroke();

    ctx.restore();
    ctx.globalAlpha = 1;

    // 蓄力时脚下的能量环
    if (game.state === 'charging') {
      const pw = game.chargePower();
      ctx.strokeStyle = `rgba(125, 224, 255, ${0.25 + pw * 0.55})`;
      ctx.lineWidth = Math.max(2, 3 * this.scale);
      ctx.beginPath();
      ctx.ellipse(ground.x, ground.y + 4, r * (0.9 + pw * 0.7), r * ISO * (0.9 + pw * 0.7), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  /** 玩家的屏幕坐标（含弧高 / 坠落位移） */
  playerScreen(game) {
    const p = this.project(game.playerPos.x, game.playerPos.y);
    return {
      x: p.x,
      y: p.y - game.playerArc * this.scale + game.fallDrop * this.scale,
    };
  }

  /** 供 UI 取用：完美区在蓄力条上的位置 */
  static comboColor(combo) {
    const idx = Math.min(Math.max(combo, 1), COMBO_TABLE.length);
    return COMBO_TABLE[idx - 1].color;
  }
}
