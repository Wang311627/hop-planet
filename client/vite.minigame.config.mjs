/**
 * 小游戏主包构建（W7：Canvas UI）
 *
 * 把 minigame/src（纯 Canvas UI + 复用 client/src 的 core/app/game）打成 CommonJS 单包，
 * 产出 minigame/js/main.js，供 game.js 直接 require。
 *
 * 配置放在 client/ 下是为了让 `import 'vite'` 能解析到 client/node_modules；
 * Vite root 指向 minigame，产物落在 minigame/js。
 *
 * 注意：产物不含 DOM API；容器里没有微信开发者工具，不生成 .wxapkg，
 * 真机包体积与真机行为仍需在开发者工具中复测（见 docs/w7-canvas-ui.md）。
 */

import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(dir, '../minigame');

export default defineConfig({
  root,
  // 小游戏只跑在 wx 运行时：不需要 html / css / public
  publicDir: false,
  build: {
    outDir: resolve(root, 'js'),
    emptyOutDir: true,
    target: 'es2017',
    // Vite 8 默认用 oxc 压缩（不再内置 esbuild）
    minify: 'oxc',
    sourcemap: false,
    lib: {
      entry: resolve(root, 'src/main.ts'),
      formats: ['cjs'],
      fileName: () => 'main.js',
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
        // 入口无导出：避免产物出现 exports 引用，浏览器 wx shim 也能直接跑
        exports: 'none',
      },
    },
  },
});
