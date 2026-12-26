import { defineConfig } from 'vite';

// base './' 便于任意静态目录/小游戏容器托管；构建目标对齐微信小游戏基础库
export default defineConfig({
  base: './',
  build: {
    target: 'es2018',
    assetsInlineLimit: 4096,
  },
});
