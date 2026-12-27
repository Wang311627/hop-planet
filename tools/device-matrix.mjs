/**
 * 真机矩阵的浏览器近似回归（W6，附录 C）
 *
 * 6 档 × 4 项：能进游戏 / 能玩完一局 / 结算数据正确 / 无报错。
 * 有真机的 3 档（iOS/Android 低中高端）这里用「视口 + CPU/网络降频」近似，
 * 真机项在 docs/w6-device-matrix.md 中明确列为待测，不假装通过。
 *
 * 用法：
 *   PUPPETEER_DIR=/tmp/verify node tools/device-matrix.mjs
 */

import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const URL_ = process.env.HOP_URL || 'http://localhost:5173/';
const CHROME = process.env.CHROME_PATH || '/opt/google/chrome/chrome';
const PUPPETEER_DIR = process.env.PUPPETEER_DIR || '/tmp/verify';
const req = createRequire(join(PUPPETEER_DIR, 'package.json'));
const puppeteer = req('puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SCENARIOS = [
  { id: 'ios-low', name: 'iOS 低端近似', device: 'iPhone 8 / SE2', viewport: { width: 375, height: 667 }, cpu: 6 },
  { id: 'ios-high', name: 'iOS 中高端近似', device: 'iPhone 13+', viewport: { width: 390, height: 844 }, cpu: 1 },
  { id: 'android-low', name: 'Android 低端近似', device: '骁龙 6xx / 天玑 700', viewport: { width: 360, height: 800 }, cpu: 6 },
  { id: 'android-high', name: 'Android 中高端近似', device: '骁龙 8 系', viewport: { width: 412, height: 915 }, cpu: 1 },
  { id: 'tablet', name: '平板 / 长屏近似', device: 'iPad / 20:9', viewport: { width: 768, height: 1024 }, cpu: 2 },
  { id: 'network', name: '弱网 + 断网', device: '4G / 200kbps / 断网', viewport: { width: 375, height: 667 }, cpu: 4, slow: true },
];

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'],
});

const rows = [];
try {
  for (const s of SCENARIOS) {
    const page = await browser.newPage();
    await page.setViewport({ ...s.viewport, deviceScaleFactor: 2 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const client = await page.target().createCDPSession();
    await client.send('Emulation.setCPUThrottlingRate', { rate: s.cpu });
    // 每档清一次本地存储 → 新设备/新账号，避免前几档把 3 次挑战用光
    await client.send('Storage.clearDataForOrigin', {
      origin: new URL(URL_).origin,
      storageTypes: 'local_storage',
    });
    if (s.slow) {
      await client.send('Network.enable');
      await client.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: 400,
        downloadThroughput: (200 * 1024) / 8,
        uploadThroughput: (100 * 1024) / 8,
      });
    }

    const t0 = Date.now();
    await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction('document.body.dataset.ready === "1" && !!window.__hop', { timeout: 30000 });
    const readyMs = Date.now() - t0;

    // 1) 能进游戏
    await page.evaluate(() => document.getElementById('btn-start').click());
    const entered = await page.evaluate(() => window.__hop.session.phase !== 'READY');
    await sleep(300);

    // 2) 能玩完一局：打 3 跳后故意过冲落空
    await page.evaluate(async () => {
      const h = window.__hop;
      const s = h.session;
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      for (let k = 0; k < 3; k++) {
        let g = 0;
        while (s.phase !== 'IDLE' && s.phase !== 'GAMEOVER' && g < 100) { await wait(40); g++; }
        if (s.phase === 'GAMEOVER') break;
        const next = s.nextLayer;
        if (!next) break;
        const need = s.chargeTable.chargeMsForDistanceQ(next.gapQ, h.tables.planetFor(next.i).airtimeMulMilli);
        await wait(400);
        s.press(); await wait(need); s.release();
        await wait(200);
      }
      let g = 0;
      while ((s.phase === 'JUMPING' || s.phase === 'LANDING_LOCK') && g < 100) { await wait(50); g++; }
      if (s.phase !== 'GAMEOVER') { s.press(); await wait(1050); s.release(); }
      g = 0;
      while (s.phase !== 'GAMEOVER' && g < 200) { await wait(50); g++; }
    });
    const finished = await page.evaluate(async () => {
      try {
        await new Promise((r) => setTimeout(r, 1200));
        return !document.getElementById('overlay-result').classList.contains('hidden');
      } catch (e) {
        return false;
      }
    });

    // 3) 结算数据正确
    const result = await page.evaluate(() => {
      const last = window.__hop.getLastRun();
      return {
        score: last ? last.score : null,
        layers: last ? last.layers : null,
        scoreText: document.getElementById('result-score')?.textContent ?? '',
        overlay: !document.getElementById('overlay-result').classList.contains('hidden'),
      };
    });
    const dataOk = result.overlay && typeof result.score === 'number' && result.score >= 0 && Number(result.scoreText) === result.score;

    // 断网补测：断网后仍能进下一局（离线可玩），不崩
    let offlineOk = null;
    if (s.slow) {
      await page.setOfflineMode(true);
      await page.evaluate(() => document.getElementById('btn-result-home').click());
      await sleep(300);
      await page.evaluate(() => document.getElementById('btn-start').click());
      offlineOk = await page.evaluate(() => window.__hop.session.phase !== 'READY');
      await page.setOfflineMode(false);
    }

    const row = {
      id: s.id,
      name: s.name,
      device: s.device,
      viewport: `${s.viewport.width}×${s.viewport.height}`,
      cpuThrottle: s.cpu,
      items: {
        enter: entered,
        finish: finished,
        result: dataOk,
        noError: errors.length === 0,
      },
      readyMs,
      errors,
      offlineOk,
    };
    rows.push(row);
    const ok = entered && finished && dataOk && errors.length === 0 && offlineOk !== false;
    console.log(`[matrix] ${row.name}: 进局=${entered} 完成=${finished} 结算=${dataOk} 无报错=${errors.length === 0} 离线=${offlineOk} 就绪=${readyMs}ms → ${ok ? 'PASS' : 'FAIL'}`);
    await page.close();
  }
} finally {
  await browser.close();
}

mkdirSync(join(ROOT, 'docs'), { recursive: true });
const out = {
  generatedAt: new Date().toISOString(),
  environment: 'Chrome headless：视口 + CPU/网络降频近似，非真机',
  rows,
  pending: [
    'iOS 低端：Instruments 内存曲线（60 层长局）、首屏时间、闪退',
    'iOS 中高端：真实 60fps、刘海安全区（env(safe-area-inset-*)）',
    'Android 低端：是否触发 §12.1 L2/L3 降级、GC 卡顿（Perfetto）',
    'Android 中高端：高刷 120Hz、发热降频',
    '异形屏/平板：判定基准是否随屏宽漂移（750 基准逐帧抽样）',
    '弱网：200kbps 首屏重试、断网可玩与联网补推（微信开发者工具弱网模拟 + 真机）',
  ],
};
writeFileSync(join(ROOT, 'docs', 'w6-device-matrix.json'), JSON.stringify(out, null, 2) + '\n');

const mark = (v) => (v === true ? '✅' : v === false ? '❌' : '—');
const table = rows
  .map((r) => `| ${r.name} | ${r.device} | ${r.viewport} | ${r.cpuThrottle}× | ${mark(r.items.enter)} | ${mark(r.items.finish)} | ${mark(r.items.result)} | ${mark(r.items.noError)} | ${r.readyMs}ms |`)
  .join('\n');

const md = `# W6 真机矩阵回归（浏览器近似）

> 生成时间：${out.generatedAt}
> 环境：${out.environment}
> 说明：✅/❌ 为浏览器近似结果；真机项未执行，见文末待测清单（不假装通过）。

| 档位 | 代表机型 | 视口 | CPU 降频 | 能进游戏 | 能玩完一局 | 结算正确 | 无报错 | 就绪耗时 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
${table}

> 「弱网 + 断网」档额外验证：断网后仍可进入下一局（离线可玩）= ${mark(rows.find((r) => r.id === 'network')?.offlineOk ?? null)}。
>
> 注：弱网档 7.6s 就绪是 **dev server 按需加载模块**的耗时，不代表生产包首屏；
> 生产首屏以 `docs/w6-perf-report.md` 的构建后数据为准，真机需用开发者工具弱网复测。

## 真机待测项（必须人工执行）

${out.pending.map((p) => `- [ ] ${p}`).join('\n')}
`;
writeFileSync(join(ROOT, 'docs', 'w6-device-matrix.md'), md);
console.log(`[matrix] 报告：docs/w6-device-matrix.md`);
if (rows.some((r) => !(r.items.enter && r.items.finish && r.items.result && r.items.noError) || r.offlineOk === false)) {
  process.exitCode = 1;
}
