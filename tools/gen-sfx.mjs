#!/usr/bin/env node
/**
 * 小游戏音效 WAV 离线生成（W7f）
 *
 * 与 client/src/game/Sfx.ts 共用同一份合成参数：
 *   client/src/assets/configs/sfx.json
 * 浏览器 / wx WebAudio 实时合成；只有退回 InnerAudioContext 时播放这里生成的 WAV。
 *
 * 规格：8000Hz / 16bit / 单声道 PCM，单文件 ≤10KB，全量 ≤100KB。
 * 生成物提交进仓库（minigame/assets/audio/），构建脚本会做体积门禁。
 *
 * 用法：node tools/gen-sfx.mjs           # 重新生成
 *       node tools/gen-sfx.mjs --check   # 只校验生成物与参数是否一致
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SPEC_PATH = join(ROOT, 'client', 'src', 'assets', 'configs', 'sfx.json');
const OUT_DIR = join(ROOT, 'minigame', 'assets', 'audio');

export const SAMPLE_RATE = 8000;
export const MAX_FILE_BYTES = 10 * 1024;
export const MAX_TOTAL_BYTES = 100 * 1024;
/** 与 Web 的 masterGain × peak 对齐的参考峰值 */
const REFERENCE_PEAK = 0.09;

const spec = JSON.parse(readFileSync(SPEC_PATH, 'utf8'));

/** 标准波形（相位 0..1） */
function wave(type, phase) {
  const p = phase - Math.floor(phase);
  switch (type) {
    case 'square':
      return p < 0.5 ? 1 : -1;
    case 'sawtooth':
      return 2 * (p - Math.floor(p + 0.5));
    case 'triangle':
      return 2 * Math.abs(2 * (p - Math.floor(p + 0.5))) - 1;
    default:
      return Math.sin(2 * Math.PI * p);
  }
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/** 按 Sfx.tone 的包络合成一组音（支持 delay / glide），返回 Float64Array */
function renderTones(tones) {
  let totalMs = 0;
  for (const t of tones) totalMs = Math.max(totalMs, (t.delayMs ?? 0) + t.durMs);
  const length = Math.ceil(((totalMs + 30) / 1000) * SAMPLE_RATE);
  const out = new Float64Array(length);

  for (const tone of tones) {
    const gain = tone.gain ?? 0.06;
    const start = Math.round(((tone.delayMs ?? 0) / 1000) * SAMPLE_RATE);
    const durSamples = Math.round((tone.durMs / 1000) * SAMPLE_RATE);
    const attack = Math.max(1, Math.round(0.008 * SAMPLE_RATE));
    const base = Math.max(20, tone.freq);
    const glide = tone.glideTo ? Math.max(20, tone.glideTo) : null;
    let phase = 0;
    for (let i = 0; i < durSamples; i++) {
      const p = durSamples <= 1 ? 1 : i / (durSamples - 1);
      // 与 WebAudio exponentialRampToValueAtTime 同口径的指数滑音
      const freq = glide ? base * Math.pow(glide / base, p) : base;
      phase += freq / SAMPLE_RATE;
      const env = Math.min(1, i / attack) * Math.exp(Math.log(0.001) * p);
      const idx = start + i;
      if (idx < out.length) out[idx] += wave(tone.type ?? 'sine', phase) * gain * env;
    }
  }
  return out;
}

/** 蓄力 loop：整数周期（220Hz × 0.5s = 110 周期），首尾都在 0，循环无爆音 */
function renderCharge(sample) {
  const length = Math.round((sample.durMs / 1000) * SAMPLE_RATE);
  const out = new Float64Array(length);
  let phase = 0;
  for (let i = 0; i < length; i++) {
    phase += sample.freq / SAMPLE_RATE;
    out[i] = wave(sample.type ?? 'triangle', phase);
  }
  return out;
}

function peakOf(buf) {
  let peak = 0;
  for (const v of buf) peak = Math.max(peak, Math.abs(v));
  return peak;
}

/** Float 波形 → 16bit 有符号单声道 WAV（归一化到 0.9，音量在播放时按 peak 还原） */
function toWav(buf) {
  const peak = peakOf(buf);
  const scale = peak > 0 ? 0.9 / peak : 0;
  const dataBytes = buf.length * 2;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28); // byteRate = sr * 1ch * 2byte
  header.writeUInt16LE(2, 32); // blockAlign
  header.writeUInt16LE(16, 34); // bits
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataBytes, 40);
  const data = Buffer.alloc(dataBytes);
  for (let i = 0; i < buf.length; i++) {
    const v = clamp(Math.round(buf[i] * scale * 32767), -32768, 32767);
    data.writeInt16LE(v, i * 2);
  }
  return { wav: Buffer.concat([header, data]), peak };
}

/** 与 Web 一致的音量映射：peak 0.09 → 0.5，限制在 0.15–0.8 */
function volumeFor(peak) {
  return Math.round(clamp((peak / REFERENCE_PEAK) * 0.5, 0.15, 0.8) * 100) / 100;
}

function perfect(pitch) {
  return spec.tones.judgePerfect.map((t) => ({ ...t, freq: t.freq * pitch }));
}

function jump(p) {
  const j = spec.jump;
  return [
    {
      freq: j.baseHz + j.spanHz * p,
      durMs: j.durMs,
      type: j.type,
      gain: j.gain,
      glideTo: j.glideBaseHz + j.glideSpanHz * p,
    },
  ];
}

/** 文件名 → 合成参数（与 MiniSfx 里的 key 一一对应） */
export function assetSpecs() {
  return {
    tap: spec.tones.tap,
    judge_perfect: perfect(1),
    judge_perfect_hi: perfect(1.42),
    judge_safe: spec.tones.judgeSafe,
    judge_risky: spec.tones.judgeRisky,
    judge_snapped: spec.tones.judgeSnapped,
    judge_miss: spec.tones.judgeMiss,
    jump_low: jump(0),
    jump_mid: jump(0.5),
    jump_high: jump(1),
    charge: { loopSample: spec.chargeSample },
    milestone: spec.tones.milestone,
    result_best: spec.tones.resultBest,
    result: spec.tones.result,
    gameover: spec.tones.gameOver,
    fragile: spec.tones.fragile,
  };
}

/** 纯函数产物：单测用它和仓库里的文件逐字节比对，防止参数与资源漂移 */
export function buildAssets() {
  const specs = assetSpecs();
  const files = new Map();
  const manifest = {
    generatedBy: 'tools/gen-sfx.mjs',
    spec: 'client/src/assets/configs/sfx.json',
    sampleRate: SAMPLE_RATE,
    bits: 16,
    channels: 1,
    totalBytes: 0,
    files: {},
  };

  for (const [key, value] of Object.entries(specs)) {
    const buf = value.loopSample ? renderCharge(value.loopSample) : renderTones(value);
    const { wav, peak } = toWav(buf);
    if (wav.length > MAX_FILE_BYTES) {
      throw new Error(`[gen-sfx] ${key}.wav ${wav.length}B 超过单文件上限 ${MAX_FILE_BYTES}B`);
    }
    files.set(`${key}.wav`, wav);
    manifest.files[key] = {
      file: `${key}.wav`,
      bytes: wav.length,
      peakGain: Math.round(peak * 1e6) / 1e6,
      volume: volumeFor(peak),
    };
    manifest.totalBytes += wav.length;
  }

  if (manifest.totalBytes > MAX_TOTAL_BYTES) {
    throw new Error(`[gen-sfx] 音频总量 ${manifest.totalBytes}B 超过上限 ${MAX_TOTAL_BYTES}B`);
  }
  return { files, manifest };
}

function writeAll() {
  mkdirSync(OUT_DIR, { recursive: true });
  const { files, manifest } = buildAssets();
  for (const [name, buf] of files) writeFileSync(join(OUT_DIR, name), buf);
  writeFileSync(join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  const stale = readdirSync(OUT_DIR).filter((f) => f.endsWith('.wav') && !files.has(f));
  console.log(
    `[gen-sfx] ${files.size} 个 WAV，共 ${(manifest.totalBytes / 1024).toFixed(1)}KB` +
      `（单文件最大 ${(Math.max(...[...files.values()].map((b) => b.length)) / 1024).toFixed(1)}KB）`,
  );
  if (stale.length > 0) console.log(`[gen-sfx] 注意：存在未在参数表中的旧文件 ${stale.join(', ')}`);
  return manifest;
}

function checkAll() {
  const { files, manifest } = buildAssets();
  const problems = [];
  for (const [name, buf] of files) {
    const path = join(OUT_DIR, name);
    if (!existsSync(path)) {
      problems.push(`缺少 ${name}`);
      continue;
    }
    const actual = readFileSync(path);
    if (!actual.equals(buf)) problems.push(`${name} 与合成参数不一致`);
    if (actual.length > MAX_FILE_BYTES) problems.push(`${name} 超过 10KB`);
  }
  const manifestPath = join(OUT_DIR, 'manifest.json');
  if (!existsSync(manifestPath)) problems.push('缺少 manifest.json');
  else {
    const actual = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (JSON.stringify(actual) !== JSON.stringify(manifest)) problems.push('manifest.json 已过期');
  }
  const total = [...files.values()].reduce((s, b) => s + b.length, 0);
  if (total > MAX_TOTAL_BYTES) problems.push(`音频总量 ${total}B 超过 100KB`);
  if (problems.length > 0) {
    for (const p of problems) console.error(`[gen-sfx] ${p}`);
    process.exit(1);
  }
  console.log(`[gen-sfx] 校验通过：${files.size} 个文件 / ${(total / 1024).toFixed(1)}KB`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--check')) checkAll();
  else writeAll();
}
