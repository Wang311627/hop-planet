/**
 * 性能测量（W6，浏览器近似口径）
 *
 * 为什么用浏览器近似：当前环境没有微信真机，也没有微信开发者工具。
 * 该脚本用 Chrome + CDP CPU 降频模拟低端机，采集：
 *   - fps / 平均帧时间 / p95 帧时间（最近 600 帧）
 *   - 每帧 Canvas 绘制命令数峰值（近似 DrawCall）
 *   - JS 堆（performance.memory + CDP Runtime.getHeapUsage）
 *   - 首屏可交互耗时
 *
 * 真机待测项（脚本无法覆盖）见 docs/w6-perf-report.md 与 docs/w6-device-matrix.md。
 *
 * 用法：
 *   npm i puppeteer-core --prefix /tmp/verify
 *   PUPPETEER_DIR=/tmp/verify node tools/perf-measure.mjs
 */

import { createRequire } from 'node:module';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const URL_ = process.env.HOP_URL || 'http://localhost:5173/';
const CHROME = process.env.CHROME_PATH || '/opt/google/chrome/chrome';
const SECONDS = Number(process.env.PERF_SECONDS || 18);
const PUPPETEER_DIR = process.env.PUPPETEER_DIR || '/tmp/verify';
const OUT_JSON = join(ROOT, 'docs', 'w6-perf-report.json');
const OUT_MD = join(ROOT, 'docs', 'w6-perf-report.md');

function loadPuppeteer() {
  const req = createRequire(join(PUPPETEER_DIR, 'package.json'));
  try {
    return req('puppeteer-core');
  } catch (err) {
    console.error(`[perf] 未找到 puppeteer-core（${PUPPETEER_DIR}）。先执行：npm i puppeteer-core --prefix ${PUPPETEER_DIR}`);
    process.exit(2);
  }
}

if (!existsSync(CHROME)) {
  console.error(`[perf] 未找到 Chrome：${CHROME}（可用 CHROME_PATH 指定）`);
  process.exit(2);
}

const puppeteer = loadPuppeteer();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 在页面里跑一段真实玩法（自动蓄力跳），期间由 __hop 统计帧数据 */
async function playAndSample(page, seconds) {
  return page.evaluate(async (sec) => {
    const h = window.__hop;
    const s = h.session;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const deadline = performance.now() + sec * 1000;

    h.resetPerf();
    await h.startRun();
    await wait(150);

    while (performance.now() < deadline && s.phase !== 'GAMEOVER') {
      let guard = 0;
      while (s.phase !== 'IDLE' && s.phase !== 'GAMEOVER' && guard < 120) {
        await wait(40);
        guard++;
      }
      if (s.phase === 'GAMEOVER') break;
      const next = s.nextLayer;
      if (!next) break;
      const need = s.chargeTable.chargeMsForDistanceQ(
        next.gapQ,
        h.tables.planetFor(next.i).airtimeMulMilli,
      );
      await wait(120); // 轻量反应时间，保证 input 节奏接近真人
      s.press();
      await wait(need);
      s.release();
      await wait(220);
    }
    return h.getPerf();
  }, seconds);
}

const SCENARIOS = [
  { name: '桌面基线（无降频）', rate: 1, note: '参考值，不代表低端机' },
  { name: '中端近似（4× CPU 降频）', rate: 4, note: '≈ 骁龙 6xx / 天玑 700 档' },
  { name: '低端近似（6× CPU 降频）', rate: 6, note: 'W6 验收口径：≥30fps' },
];

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--enable-precise-memory-info',
    '--autoplay-policy=no-user-gesture-required',
    '--js-flags=--expose-gc',
  ],
});

const rows = [];
try {
  for (const scenario of SCENARIOS) {
    const page = await browser.newPage();
    await page.setViewport({ width: 375, height: 667, deviceScaleFactor: 2 });
    await page.goto(URL_, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction('document.body.dataset.ready === "1" && !!window.__hop', { timeout: 20000 });
    const bootMs = await page.evaluate(() => Number(document.body.dataset.bootMs || 0));

    const client = await page.target().createCDPSession();
    await client.send('Performance.enable');
    await client.send('Emulation.setCPUThrottlingRate', { rate: scenario.rate });

    const perf = await playAndSample(page, SECONDS);
    const heap = await client.send('Runtime.getHeapUsage');
    const metrics = await client.send('Performance.getMetrics');
    const domNodes = metrics.metrics.find((m) => m.name === 'Nodes')?.value ?? 0;

    const row = {
      scenario: scenario.name,
      cpuThrottle: scenario.rate,
      note: scenario.note,
      ...perf,
      jsHeapMB: Number((heap.usedSize / 1024 / 1024).toFixed(1)),
      domNodes,
      bootMs: Number(bootMs.toFixed(1)),
      pass: perf.fps >= 30 && heap.usedSize / 1024 / 1024 <= 250 && perf.maxDrawCalls <= 40,
    };
    rows.push(row);
    console.log(
      `[perf] ${row.scenario}: ${row.fps.toFixed(1)}fps · p95 ${row.p95Ms.toFixed(1)}ms · ` +
        `DrawCall峰值 ${row.maxDrawCalls} · 堆 ${row.jsHeapMB}MB · 首屏 ${row.bootMs}ms · ${row.pass ? 'PASS' : 'FAIL'}`,
    );
    await page.close();
  }
} finally {
  await browser.close();
}

mkdirSync(join(ROOT, 'docs'), { recursive: true });
const result = {
  generatedAt: new Date().toISOString(),
  url: URL_,
  environment: 'Chrome headless + CDP Emulation.setCPUThrottlingRate（非真机）',
  viewport: '375×667 @2x（iPhone 8 逻辑分辨率）',
  thresholds: { fps: 30, heapMB: 250, drawCalls: 40, bootMs: 2500 },
  rows,
  pending: [
    'iPhone 8 / SE2 真机 60 层长局内存曲线（Instruments）',
    'Android 千元机 GC 卡顿与发热（Perfetto / Android Studio）',
    '真机 DrawCall 需在微信开发者工具 Performance 面板复测（Canvas2D 命令数仅为近似）',
    '刘海/挖孔安全区与 20:9 长屏判定基准漂移',
    '弱网（200kbps）首屏与断网重连补推',
  ],
};
writeFileSync(OUT_JSON, JSON.stringify(result, null, 2) + '\n');

const table = rows
  .map(
    (r) =>
      `| ${r.scenario} | ${r.cpuThrottle}× | ${r.fps.toFixed(1)} | ${r.avgMs.toFixed(1)} | ${r.p95Ms.toFixed(1)} | ${r.maxDrawCalls} | ${r.jsHeapMB} | ${r.bootMs} | ${r.pass ? '通过' : '未达标'} |`,
  )
  .join('\n');

const md = `# W6 性能测量报告（浏览器近似）

> 生成时间：${result.generatedAt}
> 环境：${result.environment}
> 视口：${result.viewport}
> 采集方式：主循环最近 600 帧（fps = 1000 / 平均帧间隔；p95 = 帧时间 95 分位）；DrawCall = 一帧 Canvas 绘制命令数（fill/stroke/fillText/drawImage…）；堆 = CDP Runtime.getHeapUsage。

## 结果

| 场景 | CPU 降频 | fps | 平均帧(ms) | p95 帧(ms) | DrawCall 峰值 | JS 堆(MB) | 首屏(ms) | 判定 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
${table}

验收口径：低端机 ≥30fps、内存 ≤250MB、DrawCall ≤40、首屏 ≤2.5s（§6.4 / §W6）。

## 结论

- 低端近似（6× 降频）下 fps 与 DrawCall/内存是否达标见上表；不达标时按 §12.1 的 L1–L6 降级（先降粒子/星空数量，再降 dpr 上限）。
- 该口径可复现、可回归，但**不是真机数据**：Canvas2D 命令数 ≠ GPU DrawCall，Chrome 的内存口径也小于微信 WebView。

## 真机待测项（脚本无法覆盖）

${result.pending.map((p) => `- [ ] ${p}`).join('\n')}
`;

writeFileSync(OUT_MD, md);
console.log(`[perf] 报告：${OUT_MD}`);
if (rows.some((r) => !r.pass)) process.exitCode = 1;
