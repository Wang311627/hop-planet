# 跳跳星球（hop-planet）

微信小游戏优先的跳跃游戏。当前里程碑：**W4 服务端 + 回放校验**。

## 目录

```
client/          正式客户端（Vite + TS；core 只 re-export shared）
  config/csv/    14 张策划表（唯一数值真源）
  src/           渲染 / 会话 / 平台适配（Http·Wx·离线 Mock）
server/          W4 服务端（5 个云函数式 handler + 本地 Node 适配 + 内存库）
  src/handlers/  login / config / save / adVerify / scoreSubmit
  cloudfunctions/ 5 个云函数入口（build:cloud 打成自包含 CJS）
  tests/         接口 / 错误码 / 每日挑战 / 存档合并 / 回放测试
shared/          三端同源：rng / judge / score / generator / charge / trace / replay / tables
  config.generated.js  由 CSV 生成，服务端直接 import
  tb_charge.json       1001 项距离查表
tools/           shared 哈希清单与 CI 门禁
w1-prototype/    第一周手感原型（保留，不参与 W4 构建）
```

## 本地运行

```bash
# 1) 服务端（默认 8787，内存库，重启即清空）
cd server
npm install
npm start

# 2) 客户端（5173，/api 已代理到 127.0.0.1:8787）
cd client
npm install
npm run dev
```

打开 `http://127.0.0.1:5173`。客户端启动时依次调用 `login` → `config`，
seed、14 张表、存档与每日次数全部来自服务端；服务端不可达时退回离线模式
（seed 本地派生、成绩不上传），也可显式 `?offline=1`。

### 测试与门禁

```bash
cd client && npm run config && npm run typecheck && npm test
cd server && npm test && npm run build:cloud

# shared 哈希（改动 shared 后需 --write 并一起提交）
node tools/hash-shared.mjs --write
node tools/verify-shared.mjs
```

客户端 `tests/w4-replay.test.ts` 对拍 50 局；`tests/w4-api.test.ts` 用真实
`scoreSubmit` handler 跑 50 局（含 5 局复活），要求 50/50 accepted、0 偏差。

## 接口（云函数同名）

| 接口 | 说明 |
| --- | --- |
| `login` | 登录 / 建号；`dailyEnter=true` 时扣一次每日挑战（第 4 次 4001） |
| `config` | 14 张表 + 当日 seed + `rank_daily` 快照 |
| `save` | 存档合并 / 拉取 / 扣金币；`bestLayers` 以服务端为准 |
| `adVerify` | 7 场景：revive / double / dailyRetry / coinChest / questBonus / skinTrial / interstitial |
| `scoreSubmit` | L1 轻校验 + daily 全量重放 + endless 1% 抽检 |

请求体与云函数 event 同构：`{ uid, token, version, payload }`；
返回 `{ code, message, data }`，HTTP 恒 200，业务错误看 `code`。

### 错误码（24 个）

`1001` 参数 · `1002` 未登录 · `1003` 签名 → `1004` 版本过低
`2001` 配置版本 · `2002` 存档不存在 · `2003` 版本冲突 · `2004` 资源不足
`3001` 广告凭证 · `3002` nonce 重复 · `3003` 广告日限 · `3004` 场景非法 · `3005` 频控/额度
`4001` 每日次数用尽 · `4002` 分数与层数/时长不符 · `4003` runId 重复 · `4004` seed 缺失
`4005` 复活门槛 · `4006` trace 缺失/长度不符 · `4007` 回放不符 · `4008` seed 跨日 · `4009` 加次数用尽
`5001` 内部错误 · `5002` 请求过频

## 部署到微信云开发（前置条件）

1. 开通云开发环境，创建 5 个云函数并上传 `server/dist/cloudfunctions/<name>/`
   （`npm run build:cloud` 产物，已内联 shared 与 14 张表，无需额外依赖）。
2. 配置环境变量：`HOP_DAILY_SALT`、`HOP_AUTH_SECRET`、`HOP_SIGN_SECRET`
   （生产必须是随机长串，不得提交进仓库）。
3. 集合：`users` / `saves` / `devices` / `daily` / `runs` / `ads` / `nonces` / `seeds`；
   `runs` 建 `(dateKey, mode, score desc)` 复合索引。
4. 定时器：每日 00:05 生成 `seed_{dateKey}`；每小时刷新 `rank_daily` 快照。
5. 客户端入口先 `wx.cloud.init({ env })`；本地 HTTP 版需给 `/api` 配反向代理/域名白名单。
6. 广告：把 `adVerify` 的 nonce 换成微信激励视频服务端回调凭证（W5）。

## 未完成（W5+）

- 真实广告 SDK 回调凭证与发奖闭环（当前 nonce 为本地证明）。
- 每日榜 Top100 定时快照（接口已返回，当前按 `runs` 实时聚合）。
- 好友榜（开放数据域）、商店购买、支付与退款、埋点上报落库。
- 云开发数据库替换内存实现（方法签名已对齐，见 `server/src/store.js`）。
