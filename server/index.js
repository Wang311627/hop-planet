/**
 * 本地服务入口：node index.js（默认 8787）
 *
 * 生产部署走微信云开发：server/cloudfunctions/<name> 由 npm run build:cloud 生成。
 */

import { createApp } from './src/http.js';

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';

const server = createApp();

server.listen(PORT, HOST, () => {
  console.log(`[hop-planet] W4 服务端已启动 http://${HOST}:${PORT}`);
  console.log('[hop-planet] 接口：POST /api/{login,config,save,adVerify,scoreSubmit}');
  console.log('[hop-planet] 健康检查：GET /api/health');
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
  });
}
