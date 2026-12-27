/**
 * 入口：装配 配置 / 平台 / 存档 / 会话 / 渲染 / 输入 / HUD
 *
 * 分层与 Cocos 版一一对应（技术方案 §2）：
 *   core/     纯逻辑（shared 真源，可被云函数复用）
 *   platform/ IPlatform（Mock / Wx）
 *   game/     会话、状态机、相机、渲染、程序化音效
 *   ui/       HUD / 战绩卡
 *
 * W3b 按《用户喜爱度功能规划 v0.1》补齐：今日星球卡、6 星球点亮、新手引导、
 * 连击里程碑高光、失败归因、高光战绩卡（下载）、暂停/切后台、本地存档。
 * 判定与计分（含里程碑 +50）保持 W3 验收口径不变。
 */

import './styles.css';
import { getTables } from './core/tables';
import { seedHex } from './core/rng';
import { canOfferRevive } from './core/revive';
import { Profile } from './core/profile';
import { isMilestone, nextMilestone } from './core/milestones';
import { createPlatform } from './platform/createPlatform';
import { GameSession, type RunResult } from './game/GameSession';
import { CameraRig } from './game/CameraRig';
import { IsoRenderer } from './game/IsoRenderer';
import { Sfx } from './game/Sfx';
import { Hud } from './ui/Hud';
import { drawCard, pickComfort, pickQuips, pickTitle, type CardRun } from './ui/Card';

/** 复活弹窗倒计时（策划 v0.4 §4.5：3 秒未选择自动放弃） */
const REVIVE_SECONDS = 3;

async function boot(): Promise<void> {
  const bootStart = performance.now();
  const tables = getTables();
  const platform = await createPlatform();
  const daily = await platform.requestDailySeed();
  const profile = new Profile(
    {
      get: (k) => platform.getStorage(k),
      set: (k, v) => platform.setStorage(k, v),
    },
    daily.dateKey,
  );

  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const renderer = new IsoRenderer(canvas, tables);
  const camera = new CameraRig();
  const sfx = new Sfx(tables);
  sfx.setEnabled(profile.sfx);

  let running = false;
  let recorded = false;
  let runBestBefore = profile.best;
  let hitStopMs = 0;
  let chargeToneOn = false;

  /** 待处理的复活弹窗（3 秒内未选择 → 结算） */
  let pendingRevive: { result: RunResult } | null = null;
  let reviveCountdown = 0;

  /** 最近一局的高光卡数据 */
  let lastCardRun: CardRun | null = null;
  let lastCardTheme = '#3FBF8F';
  let lastCardIsBest = false;
  let quips: string[] = [];
  let quipIdx = 0;

  const hud = new Hud(tables, {
    onStart: () => startRun(),
    onRestart: () => startRun(),
    onPause: () => pauseGame(),
    onResume: () => {
      session.resume();
      hud.hidePause();
    },
    onHome: () => goHome(),
    onRevive: () => doRevive(),
    onReviveSkip: () => closeReviveToResult(),
    onToggleSound: () => {
      sfx.unlock();
      const on = sfx.toggle();
      profile.sfx = on;
      hud.setSoundOn(on);
      if (on) sfx.tap();
    },
    onToggleHaptic: () => {
      profile.haptic = !profile.haptic;
      hud.setHapticOn(profile.haptic);
      if (profile.haptic) buzz(2);
    },
    onShareCard: () => openCard(),
    onShuffleQuip: () => {
      if (!quips.length) return;
      quipIdx = (quipIdx + 1) % quips.length;
      drawCurrentCard();
      sfx.tap();
    },
    onSaveCard: () => saveCard(),
    onCloseCard: () => hud.hideCard(),
  });

  const session = new GameSession(tables, daily.seed, {
    onJudge: (res, layer) => {
      hud.flashJudge(res, layer);
      // 4 档独立视觉（PERFECT 星芒 / SAFE 白环 / RISKY 红闪 / SNAPPED 磁吸环 + 抖动）
      renderer.addJudgeFx(res.type, layer.xQ, layer.yQ, res.errQ, layer.dirDeg);
      // PERFECT 时连击音高按 tb_combo 升调，8 段封顶
      const comboForSfx = res.type === 'PERFECT' ? session.score.combo + 1 : session.score.combo;
      sfx.judge(res.type, comboForSfx);
      if (res.type === 'PERFECT') {
        camera.shake(4, 150);
        buzz(1);
      } else if (res.type === 'RISKY') {
        camera.shake(2, 110);
        buzz(1);
      } else if (res.type === 'SNAPPED') {
        camera.shake(3, 140);
      } else if (res.type === 'MISS') {
        camera.shake(9, 300);
        buzz(3);
      }
    },
    onJump: (chargeMs) => {
      sfx.stopCharge();
      chargeToneOn = false;
      sfx.jump(session.chargeTable.powerMilli(chargeMs) / 1000);
    },
    onLand: (layer) => {
      renderer.addRing(layer.xQ, layer.yQ, 'rgba(255,255,255,0.4)', 110, 320);
      if (layer.type === 'milestone') {
        hud.toast('里程碑平台 +50 分');
        camera.shake(3, 180);
        sfx.milestone();
      }

      // 连击里程碑高光（规划 §4.2：5/10/20/30/50 连，只加表现不改计分）
      if (isMilestone(session.score.combo)) {
        const combo = session.score.combo;
        hud.showMilestone(combo, `×${(session.score.multiplierMilli() / 1000).toFixed(1)}`);
        camera.shake(9, 320);
        sfx.milestone();
        buzz(3);
        hitStopMs = 140;
      }

      // 首次 Perfect 的强反馈 + 收起新手引导（规划 §4.1）
      if (session.score.perfects === 1 && !profile.data.guideDone) {
        profile.takeFirstPerfect();
        profile.markGuideDone();
        hud.hideGuide();
        hud.toast('Perfect！这就是完美落点');
      }
    },
    onPlanetChange: (planet) => {
      hud.toast(`${planet.name} · 规则变化`);
      camera.shake(5, 340);
    },
    onFragileTimeout: () => {
      sfx.fragileCrack();
      hud.toast('易碎平台碎了');
    },
    onDeadzone: () => hud.toast('轻点无效（<30ms）'),
    onGameOver: (result) => handleGameOver(result),
  });

  function buzz(ms: number): void {
    if (profile.haptic) platform.vibrate(ms);
  }

  function pauseSub(): string {
    const s = session.snapshot();
    return `第 ${s.layer} 层 · ${s.score} 分 · 切后台会自动暂停`;
  }

  function pauseGame(): void {
    if (!running || session.phase === 'GAMEOVER') return;
    session.pause();
    hud.showPause(pauseSub());
  }

  function refreshHomeMeta(): void {
    hud.setHomeMeta({
      dateKey: daily.dateKey,
      seedHex: seedHex(daily.seed),
      best: profile.best,
      left: profile.dailyLeft(),
      countdown: Profile.countdownToNextDay(),
      bestLayers: profile.bestLayers,
      bestCombo: profile.bestCombo,
      runs: profile.data.runs,
      planets: profile.planets(
        tables.planets.map((p) => ({
          id: p.id,
          name: p.name,
          from: p.from,
          themeColor: p.themeColor,
        })),
      ),
    });
  }

  /** 关闭复活弹窗（放弃 / 倒计时结束 / 重开） */
  function clearRevive(): void {
    if (reviveCountdown) {
      window.clearInterval(reviveCountdown);
      reviveCountdown = 0;
    }
    pendingRevive = null;
    hud.hideRevive();
  }

  function closeReviveToResult(): void {
    if (!pendingRevive) return;
    const { result } = pendingRevive;
    clearRevive();
    finalizeResult(result);
  }

  /** 分数 ≥ 个人最高 80% 才弹（best=0 与已复活过都不弹，见 core/revive.ts） */
  function beginReviveOffer(result: RunResult): void {
    pendingRevive = { result };
    let seconds = REVIVE_SECONDS;
    hud.showRevive(result.score, result.layers, profile.best);
    hud.setReviveCountdown(seconds);
    platform.track('revive_offer', {
      layer: result.layers,
      score: result.score,
      best_score: profile.best,
      eligible: 1,
      ticket_available: 0,
    });
    if (reviveCountdown) window.clearInterval(reviveCountdown);
    reviveCountdown = window.setInterval(() => {
      seconds -= 1;
      hud.setReviveCountdown(seconds);
      if (seconds <= 0) closeReviveToResult();
    }, 1000);
  }

  function doRevive(): void {
    const pending = pendingRevive;
    if (!pending) return;
    const { result } = pending;
    clearRevive();
    platform.track('revive_click', { layer: result.layers, score: result.score, cost_type: 'ad' });
    // W3 没有广告 SDK：Mock 直接视为看完；W5 接激励视频后只替换这一处
    if (!session.revive()) {
      finalizeResult(result);
      return;
    }
    running = true;
    camera.snapTo(session.playerXQ, session.playerYQ);
    hud.toast('复活成功 · 连击归 1');
    platform.track('revive_result', {
      success: 1,
      cost_type: 'ad',
      layer: result.layers,
      ticket_used_today: 0,
    });
    sfx.milestone();
  }

  function handleGameOver(result: RunResult): void {
    running = false;
    platform.track('game_over', {
      mode: 'daily',
      layer: result.layers,
      score: result.score,
      perfects: result.perfects,
      combo_max: result.maxCombo,
      duration_ms: result.durationMs,
      // fragile_timeout = 易碎平台没来得及起跳（盲测 A11 的唯一数据来源）
      cause: result.cause,
      seed: result.seed,
    });
    void platform.submitScore({
      seed: result.seed,
      score: result.score,
      layers: result.layers,
      perfects: result.perfects,
      maxCombo: result.maxCombo,
      durationMs: result.durationMs,
      traces: [],
    });
    sfx.gameOver();

    const gate = canOfferRevive({ score: result.score, best: profile.best, revived: result.revived });
    if (gate.eligible) beginReviveOffer(result);
    else finalizeResult(result);
  }

  /** 归因 HTML（本地字符串，不含用户输入） */
  function buildAttrHtml(result: RunResult): string {
    const m = result.missInfo;
    if (!m) return '';
    if (m.kind === 'fragile_timeout') {
      const nextQ = m.nextGapQ ?? 0;
      const nextPlanet = tables.planetFor(result.layers + 1);
      const needMs = nextQ > 0 ? session.chargeTable.chargeMsForDistanceQ(nextQ, nextPlanet.airtimeMulMilli) : 0;
      return (
        `<span class="k">死因</span> 易碎平台碎裂 <b>${m.limitMs ?? 0}ms</b> 内没起跳<br>` +
        `<span class="k">下一跳</span> gap ${Math.round(nextQ / 1000)}px，约需 <b>${Math.round(needMs)}ms</b> 蓄力 + 150ms 反应`
      );
    }
    const sign = m.errQ >= 0 ? '+' : '';
    const overTxt =
      m.overQ <= 500
        ? '落点压在平台边缘外一点点'
        : `落到平台外 <b>${(m.overQ / 1000).toFixed(1)}px</b>`;
    return (
      `<span class="k">落点偏差</span> <b>${sign}${(m.errQ / 1000).toFixed(1)}px</b>（平台半宽 ${(m.hwQ / 1000).toFixed(0)}px）<br>` +
      `<span class="k">判定</span> ${overTxt} · 本跳蓄力 <b>${Math.round(m.chargeMs)}ms</b>`
    );
  }

  /** 结算只落一次：记录存档、生成归因/鼓励/下一目标，并刷新首页 */
  function finalizeResult(result: RunResult): void {
    const planet = tables.planetFor(result.layers);
    const maxMult =
      result.maxCombo > 0
        ? tables.combo[Math.min(result.maxCombo, tables.combo.length) - 1].multiplierMilli / 1000
        : 1;
    const prevBest = profile.best;
    const isNewBest = result.score > runBestBefore;
    if (!recorded) {
      profile.record({
        score: result.score,
        layers: result.layers,
        perfects: result.perfects,
        combo: result.maxCombo,
      });
      recorded = true;
    }
    const cardRun: CardRun = {
      score: result.score,
      layers: result.layers,
      perfects: result.perfects,
      combo: result.maxCombo,
      maxMult,
      cause: result.cause,
      planetName: planet.name,
      missInfo: result.missInfo,
    };
    lastCardRun = cardRun;
    lastCardTheme = planet.themeColor;
    lastCardIsBest = isNewBest;
    quips = pickQuips(cardRun, profile.bestLayers);
    quipIdx = 0;

    const nm = nextMilestone(result.maxCombo);
    const dailyText =
      prevBest <= 0
        ? '今天的第一个成绩，已记为今日最佳'
        : result.score > prevBest
          ? `超过之前的今日最佳 ${prevBest} 分，新的今日最佳 ${profile.best} 分`
          : `距今日最佳还差 ${prevBest - result.score + 1} 分`;
    hud.showResult(result, profile.best, isNewBest, {
      attrHtml: buildAttrHtml(result),
      comfort: pickComfort(cardRun),
      nextText: nm
        ? `距下一个连击里程碑（${nm.next} 连）还差 ${nm.need} 个 Perfect`
        : '已拿下最高里程碑 50 连',
      dailyText,
      dailyBeat: prevBest <= 0 || result.score > prevBest,
    });
    sfx.result(isNewBest);
    refreshHomeMeta();
  }

  function drawCurrentCard(): void {
    if (!lastCardRun) return;
    drawCard(hud.getCardCanvas(), {
      ...lastCardRun,
      theme: lastCardTheme,
      modeLabel: '今日挑战',
      dateKey: daily.dateKey,
      seedHex: seedHex(daily.seed),
      algoVer: String(daily.algoVer),
      isBest: lastCardIsBest,
      quip: quips[quipIdx] ?? '每日同种子，同一天全服一张图',
      title: pickTitle(lastCardRun),
      planets: tables.planets.map((p) => ({
        id: p.id,
        name: p.name,
        from: p.from,
        themeColor: p.themeColor,
      })),
    });
  }

  function openCard(): void {
    if (!lastCardRun) return;
    quips = pickQuips(lastCardRun, profile.bestLayers);
    if (quipIdx >= quips.length) quipIdx = 0;
    drawCurrentCard();
    hud.showCard();
    sfx.tap();
  }

  function saveCard(): void {
    if (!lastCardRun) return;
    try {
      const url = hud.getCardCanvas().toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `hop-planet-${daily.dateKey}-${lastCardRun.score}.png`;
      a.click();
      hud.toast('战绩卡已保存为 PNG');
    } catch {
      hud.toast('保存失败，可长按图片另存');
    }
  }

  function startRun(): void {
    profile.consumeDaily();
    recorded = false;
    runBestBefore = profile.best;
    hitStopMs = 0;
    session.start(daily.seed);
    running = true;
    sfx.unlock();
    sfx.setEnabled(profile.sfx);
    hud.setSoundOn(profile.sfx);
    hud.setHapticOn(profile.haptic);
    clearRevive();
    hud.hideStart();
    hud.hideResult();
    hud.hidePause();
    hud.hideCard();
    hud.hideGuide();
    hud.setChargeHint('按住蓄力 · 松手起跳');
    const next = session.nextLayer;
    camera.snapTo(
      session.playerXQ + (next ? (next.xQ - session.playerXQ) * 0.35 : 0),
      session.playerYQ + (next ? (next.yQ - session.playerYQ) * 0.35 : 0),
    );
    refreshHomeMeta();
    platform.track('game_start', { mode: 'daily', seed: daily.seed });
  }

  function goHome(): void {
    running = false;
    clearRevive();
    sfx.stopCharge();
    chargeToneOn = false;
    hud.hidePause();
    hud.hideResult();
    hud.hideCard();
    hud.hideGuide();
    hud.showStart(daily.seed, daily.dateKey);
    refreshHomeMeta();
  }

  /** 每帧提示：新手建议毫秒 / 引导 / 易碎警告 */
  function updateHints(): void {
    const s = session.snapshot();
    if (!running || s.phase === 'GAMEOVER') {
      hud.hideGuide();
      hud.setChargeHint('按住蓄力 · 松手起跳');
      return;
    }

    if (!profile.data.guideDone) {
      if (s.layer <= 3 && s.phase !== 'FALLING') {
        hud.showGuide(
          s.phase === 'CHARGING' ? `蓄力 ${Math.round(s.chargeMs)}ms · 松手起跳` : '按住屏幕蓄力，松手起跳',
        );
      } else {
        hud.hideGuide();
      }
    } else {
      hud.hideGuide();
    }

    const next = session.nextLayer;
    let text = '按住蓄力 · 松手起跳';
    let warn = false;
    if (s.fragileRemainMs !== null) {
      text = '易碎！快跳';
      warn = s.fragileRemainMs < 300;
    } else if (s.phase === 'LANDING_LOCK') {
      text = '打滑锁定…';
    } else if (profile.data.runs < 3 && next && (s.phase === 'IDLE' || s.phase === 'CHARGING')) {
      const planet = tables.planetFor(next.i);
      const pbQ = Math.round((tables.num('PERFECT_BAND_PX') * 1000 * next.perfectBandMulMilli) / 1000);
      const tNeed = session.chargeTable.chargeMsForDistanceQ(next.gapQ, planet.airtimeMulMilli);
      const tLo = session.chargeTable.chargeMsForDistanceQ(next.gapQ - pbQ, planet.airtimeMulMilli);
      const tHi = session.chargeTable.chargeMsForDistanceQ(next.gapQ + pbQ, planet.airtimeMulMilli);
      const half = Math.max(8, Math.round((tHi - tLo) / 2));
      if (s.phase === 'CHARGING') {
        const diff = Math.round(s.chargeMs - tNeed);
        text = diff >= 0 ? `已超出完美点 +${diff}ms` : `再按 ${-diff}ms 到完美点`;
        warn = Math.abs(diff) > 120;
      } else {
        text = `建议松手 ≈ ${Math.round(tNeed)}ms（完美 ±${half}ms 内）`;
      }
    } else if (s.phase === 'CHARGING') {
      text = `蓄力 ${Math.round(s.chargeMs)}ms`;
    }
    hud.setChargeHint(text, warn);
  }

  hud.showStart(daily.seed, daily.dateKey);
  hud.setSoundOn(profile.sfx);
  hud.setHapticOn(profile.haptic);
  refreshHomeMeta();

  // 明日种子倒计时（1 秒粒度）
  window.setInterval(() => hud.setCountdown(Profile.countdownToNextDay()), 1000);

  // —— 输入：按下蓄力 / 松手起跳（对局中唯一交互）——
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sfx.unlock();
    if (!running || session.paused || session.phase === 'GAMEOVER') return;
    session.press();
  });
  const release = (e: Event) => {
    e.preventDefault();
    if (!running || session.paused) return;
    session.release();
    sfx.stopCharge();
    chargeToneOn = false;
  };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      sfx.unlock();
      if (running && !session.paused) session.press();
    } else if (e.key.toLowerCase() === 'd') {
      hud.toggleDebug();
    } else if (e.key.toLowerCase() === 'm') {
      sfx.unlock();
      const on = sfx.toggle();
      profile.sfx = on;
      hud.setSoundOn(on);
    } else if (e.key === 'Escape' && running) {
      if (session.paused) {
        session.resume();
        hud.hidePause();
      } else {
        pauseGame();
      }
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      session.release();
      sfx.stopCharge();
      chargeToneOn = false;
    }
  });

  // 切后台自动暂停（规划 §3.2：随时中断、随时回来）
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    if (running && !session.paused && session.phase !== 'GAMEOVER') {
      session.pause();
      hud.showPause(pauseSub());
      sfx.stopCharge();
      chargeToneOn = false;
    }
  });

  window.addEventListener('resize', () => renderer.resize());

  // 主循环：逻辑固定步长感由 dt 上限保证（切后台回来不会瞬移）
  let last = performance.now();
  const frame = (now: number): void => {
    const dt = Math.max(0, Math.min(50, now - last));
    last = now;

    if (hitStopMs > 0) {
      hitStopMs = Math.max(0, hitStopMs - dt);
    } else if (running && !session.paused && session.phase !== 'GAMEOVER') {
      session.tick(dt);
    }

    // 蓄力长音与状态同步（力度听得见）
    if (running && session.phase === 'CHARGING') {
      if (!chargeToneOn) {
        sfx.startCharge();
        chargeToneOn = true;
      }
      sfx.updateCharge(session.chargeTable.powerMilli(session.charge.chargeMs) / 1000);
    } else if (chargeToneOn) {
      sfx.stopCharge();
      chargeToneOn = false;
    }

    updateHints();

    const next = session.nextLayer;
    const aimX = session.playerXQ + (next ? (next.xQ - session.playerXQ) * 0.35 : 0);
    const aimY = session.playerYQ + (next ? (next.yQ - session.playerYQ) * 0.35 : 0);
    camera.update(aimX, aimY, dt);

    renderer.draw(session, camera, dt);
    hud.update(session.snapshot(), session);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // 首屏可交互耗时（W2 验收项：≤ 2.5s；本地构建通常 < 100ms）
  const bootMs = performance.now() - bootStart;
  console.info(
    `[boot] 可交互耗时 ${bootMs.toFixed(1)}ms · seed ${seedHex(daily.seed)}${daily.local ? '（本地派生，待服务端下发）' : ''}`,
  );
  document.body.dataset.ready = '1';

  // 仅开发环境暴露调试句柄，便于自动化验收（build 不会包含）
  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__hop = {
      session,
      platform,
      tables,
      profile,
      startRun,
      getBest: () => profile.best,
      setBest: (v: number) => {
        profile.data.best = v;
        profile.save();
        refreshHomeMeta();
      },
      canOfferRevive,
      sfx,
    };
  }
}

void boot();
