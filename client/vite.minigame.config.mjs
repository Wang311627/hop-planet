/**
 * 小游戏产物体积测量用构建（W6）
 *
 * 把 client 打成一个 IIFE 单包（微信小游戏主域不支持 DOM 入口 html），
 * 输出到 client/dist-minigame，再由 tools/build-minigame.mjs 组装进 minigame/js。
 *
 * 注意：当前 HUD 仍是 DOM 实现，产物只用于「包体门禁 + 结构占位」，
 * 不能直接在微信开发者工具里跑（见 docs/wechat-launch-todo.md）。
 */

import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  build: {
    outDir: 'dist-minigame',
    emptyOutDir: true,
    target: 'es2017',
    cssCodeSplit: false,
    lib: {
      entry: resolve(dir, 'src/main.ts'),
      name: 'HopPlanet',
      formats: ['iife'],
      fileName: () => 'main.js',
    },
    rollupOptions: {
      output: { inlineDynamicImports: true },
    },
  },
});
