import { defineConfig } from 'vite';

// base './' 便于任意静态目录/小游戏容器托管；构建目标对齐微信小游戏基础库
export default defineConfig({
  base: './',
  server: {
    // shared/ 位于 client 之外，开发期允许读取（三端同源的关键）
    fs: { allow: ['..'] },
    proxy: {
      // 本地 Node 服务（server/）默认 8787；生产走微信云函数同名 action
      '/api': { target: 'http://127.0.0.1:8787', changeOrigin: true },
    },
  },
  build: {
    target: 'es2018',
    assetsInlineLimit: 4096,
  },
});
