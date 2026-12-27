/**
 * 高光战绩卡（规划文档 §3.1 P0 静态卡，W1 原型 card.js 的 TS 版）
 *
 * 纯 Canvas 2D 绘制，不依赖美术资源：
 *   - 数据：分数、层数、Perfect、最高连击 ×倍率、到达星球、种子
 *   - 文案：规则模板拼装（§3.8 规则模板先行），玩家可切换候选
 *   - 称号：按本局行为给正向人格标签（§3.5 轻量版）
 *
 * 正式版交给微信分享（wx.shareAppMessage / 保存相册）；浏览器阶段落为"下载 PNG"。
 */

import type { MissInfo } from '../game/GameSession';

export interface CardRun {
  score: number;
  layers: number;
  perfects: number;
  combo: number;
  maxMult: number;
  cause: string;
  planetName: string;
  missInfo: MissInfo | null;
}

export interface CardPlanet {
  id: string;
  name: string;
  from: number;
  themeColor: string;
}

export interface CardData extends CardRun {
  theme: string;
  modeLabel: string;
  dateKey: string;
  seedHex: string;
  algoVer: string;
  isBest: boolean;
  quip: string;
  title: string;
  planets: CardPlanet[];
}

/** 称号：只给正向标签，避免负面身份（§3.5 风险项） */
export function pickTitle(r: CardRun): string {
  if (r.cause === 'fragile_timeout') return '和时间赛跑的人';
  if (r.maxMult >= 5) return '满倍率信徒';
  if (r.layers >= 40) return '深空长跑者';
  if (r.perfects >= 10 && r.perfects >= r.layers * 0.7) return '完美主义患者';
  if (r.combo >= 5) return '连击体质';
  if (r.layers >= 20) return '稳定输出型';
  if (r.layers >= 10) return '初入星海';
  return '刚学会跳的新人';
}

/** 鼓励语：落空后先归因再鼓励（§4.3 失败归因 + 治愈反馈） */
export function pickComfort(r: CardRun): string {
  if (r.cause === 'fragile_timeout') {
    return '易碎平台只给了 800ms——慢半拍就碎，这层不算你菜。';
  }
  if (r.missInfo) {
    const d = Math.round(r.missInfo.needQ / 1000);
    if (d <= 20) return `只差 ${d}px 就站上去了，手指再稳一点点。`;
    if (d <= 60) return `差 ${d}px，相当于少按了 ${Math.round(r.missInfo.needMs)}ms。`;
    return `差 ${d}px，这一跳按多了，下一局收一点力。`;
  }
  return '再来一局，星球的顺序每局都记在手上。';
}

/** 梗文案候选：每个模板带真实数字，避免空泛 */
export function pickQuips(r: CardRun, bestLayers = 0): string[] {
  const out: string[] = [];
  if (r.combo >= 8) {
    out.push(`${r.combo} 连 Perfect，倍率直接拉到 ×${r.maxMult.toFixed(1)}，这手速不去打职业可惜了`);
  }
  if (r.perfects >= 8) out.push(`一局 ${r.perfects} 次完美落点，我怀疑我的手指自带瞄准`);
  if (r.layers >= 30) out.push(`第 ${r.layers} 层，星球已经快不认识我了`);
  if (r.missInfo && r.missInfo.kind === 'miss' && r.missInfo.needQ / 1000 <= 30) {
    out.push(`差 ${Math.round(r.missInfo.needQ / 1000)}px 摸到第 ${r.layers + 1} 层，就一点点`);
  }
  if (bestLayers > 0 && r.layers >= bestLayers) {
    out.push(`本机最高 ${r.layers} 层，今天的我把昨天的我按在地上摩擦`);
  }
  if (r.cause === 'fragile_timeout') out.push('踩着会碎的石头跳舞，这次脚滑了');
  out.push(`在${r.planetName}拿到了 ${r.score} 分，不服来同一张地图试试`);
  out.push('每日同种子，同一天全服一张图——所以这不是运气');
  return out;
}

const W = 1080;
const H = 1440;
const FONT = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif';

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const ch of text) {
    const test = line + ch;
    if (ctx.measureText(test).width > maxW && line) {
      lines.push(line);
      line = ch;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** 绘制 1080×1440 战绩卡；返回画布便于下载 */
export function drawCard(canvas: HTMLCanvasElement, data: CardData): HTMLCanvasElement {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const g = ctx.createLinearGradient(0, 0, W * 0.4, H);
  g.addColorStop(0, data.theme);
  g.addColorStop(0.42, '#0d1526');
  g.addColorStop(1, '#05070d');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // 星点（随机只影响观感，不影响数据）
  ctx.save();
  for (let i = 0; i < 120; i++) {
    const x = Math.random() * W;
    const y = Math.random() * H;
    const r = Math.random() * 2.4 + 0.6;
    ctx.globalAlpha = 0.1 + Math.random() * 0.45;
    ctx.fillStyle = '#dff0ff';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = 'rgba(255,255,255,.72)';
  ctx.font = `600 34px ${FONT}`;
  ctx.fillText(`${data.modeLabel} · ${data.dateKey}`, 72, 118);

  if (data.isBest) {
    ctx.fillStyle = 'rgba(255,215,95,.16)';
    roundRect(ctx, W - 300, 78, 228, 62, 31);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,215,95,.65)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#FFD75F';
    ctx.font = `700 30px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('新纪录', W - 186, 120);
    ctx.textAlign = 'left';
  }

  ctx.fillStyle = '#ffffff';
  ctx.font = `800 176px ${FONT}`;
  ctx.fillText(String(data.score), 66, 300);
  const scoreW = ctx.measureText(String(data.score)).width;
  ctx.fillStyle = 'rgba(255,255,255,.6)';
  ctx.font = `600 40px ${FONT}`;
  ctx.fillText('分', 66 + scoreW + 16, 300);

  const rows: [string, string][] = [
    ['层数', String(data.layers)],
    ['Perfect', String(data.perfects)],
    ['最高连击', data.combo > 0 ? `${data.combo} ×${data.maxMult.toFixed(1)}` : '0'],
    ['到达星球', data.planetName],
  ];
  const rowY = 400;
  const rowH = 104;
  rows.forEach(([k, v], i) => {
    const y = rowY + i * rowH;
    ctx.fillStyle = 'rgba(255,255,255,.06)';
    roundRect(ctx, 66, y, W - 132, rowH - 18, 20);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    ctx.font = `600 30px ${FONT}`;
    ctx.fillText(k, 100, y + 56);
    ctx.fillStyle = '#eaf2ff';
    ctx.font = `700 40px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(v, W - 100, y + 58);
    ctx.textAlign = 'left';
  });

  const nextP = data.planets.find((p) => p.from > data.layers);
  const nextTxt = nextP
    ? `距 ${nextP.name} 还差 ${nextP.from - data.layers} 层 · 第 ${nextP.from} 层解锁`
    : `已进入虚空循环区 · 当前第 ${data.layers} 层`;
  const nextY = rowY + rows.length * rowH + 8;
  ctx.font = `600 28px ${FONT}`;
  ctx.fillStyle = 'rgba(143,214,255,.92)';
  ctx.fillText(nextTxt, 72, nextY + 28);

  const quipY = rowY + rows.length * rowH + 104;
  ctx.fillStyle = 'rgba(255,255,255,.9)';
  ctx.font = `600 44px ${FONT}`;
  const lines = wrap(ctx, data.quip, W - 144).slice(0, 3);
  lines.forEach((ln, i) => ctx.fillText(ln, 72, quipY + i * 62));

  const titleY = quipY + lines.length * 62 + 56;
  ctx.font = `700 32px ${FONT}`;
  const tw = ctx.measureText(data.title).width + 64;
  ctx.fillStyle = 'rgba(255,255,255,.1)';
  roundRect(ctx, 72, titleY - 44, tw, 64, 32);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,215,95,.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#FFD75F';
  ctx.fillText(data.title, 104, titleY);

  ctx.save();
  ctx.globalAlpha = 0.05;
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 140px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText(data.planetName, W / 2, H - 372);
  ctx.restore();

  ctx.fillStyle = 'rgba(255,255,255,.4)';
  ctx.font = '500 26px ui-monospace,Menlo,monospace';
  ctx.fillText(`seed ${data.seedHex} · ALGO v${data.algoVer}`, 72, H - 106);
  ctx.font = `600 30px ${FONT}`;
  ctx.fillStyle = 'rgba(255,255,255,.62)';
  ctx.fillText('跳跳星球 · 每日同种子，同一天全服一张图', 72, H - 56);

  ctx.strokeStyle = 'rgba(255,255,255,.14)';
  ctx.lineWidth = 4;
  roundRect(ctx, 26, 26, W - 52, H - 52, 36);
  ctx.stroke();

  return canvas;
}
