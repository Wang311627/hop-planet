# 跳跳星球（hop-planet）

微信小游戏优先的跳跃游戏。当前里程碑：**W7 小游戏 Canvas UI（DOM → Canvas）**。

## 目录

```
client/          正式客户端（Vite + TS；core 只 re-export shared）
  config/csv/    14 张策划表（唯一数值真源）
  src/app/       AppCore：业务编排 + AppView 接口（Web / 小游戏共用）
  src/           渲染 / 会话 / 平台适配（Http·Wx·离线 Mock）
server/          W4 服务端（5 个云函数式 handler + 本地 Node 适配 + 内存库）
  src/handlers/  login / config / save / adVerify / scoreSubmit
  cloudfunctions/ 5 个云函数入口（build:cloud 打包 CJS + wx-server-sdk 依赖）
  tests/         接口 / 错误码 / 每日挑战 / 存档合并 / 回放测试
shared/          三端同源：rng / judge / score / generator / charge / trace / replay / tables
  config.generated.js  由 CSV 生成，服务端直接 import
  tb_charge.json       1001 项距离查表
tools/           shared 哈希清单与 CI 门禁
minigame/        微信小游戏工程（W7：Canvas UI，无 DOM）
  src/           小游戏入口 / 平台层 / Canvas UI（kit + MiniView）
  js/main.js     构建产物（tools/build-minigame.mjs）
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

### W5：广告 + 榜单 + 解锁

**广告留接口、默认不接**：`adEnabled` 默认 `false`（服务端 `ctx.adEnabled`，
可用环境变量 `HOP_AD_ENABLED=1` 打开）。

- 关闭时：不弹广告、不发广告奖励；复活 / 双倍 / 加次数走
  **每日免费 1 次 → 金币兜底**（复活 100、双倍 50、加次数 100，见 `shared/adPolicy.js`）；
- 打开时：客户端先调 `wx.createRewardedVideoAd`（`client/src/platform/ads.ts`），
  看完再 `adVerify` 校验 `channel='ad'`；广告失败自动落回免费/金币；
- 服务端校验：复活 `score ≥ best×0.8`（否则 4005）、同一 `runId` 复活/双倍只发一次（4003）、
  nonce 重放 3002、日限 3003、最小间隔 3005、每日金币上限 1,200。

榜单与解锁：

- 好友榜：`client/src/platform/openData.ts`（真实 `wx.getFriendCloudStorage` /
  `wx.setUserCloudStorage` 调用点 + 20 账号 Mock，`score` key 内含
  `wxgame` 与 `daily` 两个字段）；
- 每日挑战 Top100：服务端每小时快照（`rank_YYYYMMDD_HH` 并入 `config`），
  客户端按版本缓存，并把自身成绩**乐观插入**（`client/src/core/rank.ts`）；
- 成就：10/30/50 层发金币 200/400/600（`claimedAchievements` 幂等），
  20/40/60 层解锁主题；由服务端在 `scoreSubmit` / `save.merge` / `login` 判发；
- 角色商店：`save op=buyRole/equipRole`，扣币与拥有关系都在服务端；
  主题/角色资源走分包 `sub_theme`（容器内 `wx.loadSubpackage` 以 Mock 分块加载，
  单帧阻塞 < 16ms）。

### W6：性能优化 + 提审准备

- **性能（浏览器近似）**：`tools/perf-measure.mjs` 用 Chrome + CDP CPU 降频跑真实玩法，
  采集 fps / p95 帧时间 / Canvas DrawCall / JS 堆 / 首屏；报告 `docs/w6-perf-report.md`。
  本轮优化：星空 70 次 fill → 2 次批次绘制、Perfect 8 条星芒合并 1 次 stroke、
  平台视口剔除 + 远景只画顶面（DrawCall 峰值 121 → 34）。
- **包体**：`tools/build-minigame.mjs` 产出 `minigame/js/main.js`，按 `shared/budget.js`
  门禁（主包 3.2MB / `sub_theme` 1MB）；实测 0.14MB / 0.67KB，见 `docs/w6-package-report.md`。
- **小游戏工程**：`minigame/`（`game.js`、`game.json`、`project.config.json`、
  `open-data-domain/`、`sub_theme/`）。W6 时 HUD 仍是 DOM，W7 已完成 Canvas 化。
- **真机矩阵**：`tools/device-matrix.mjs` 用 6 档视口 + CPU/网络降频跑 6×4 项，
  报告 `docs/w6-device-matrix.md`（近似 6/6，通过不等于真机通过）。
- **合规**：`docs/w6-compliance-checklist.md`（15 项）、`docs/wechat-launch-todo.md`（上线待办）。
- 远程开关：`config` / `login` 下发 `features.flags`（adEnabled / shopEnabled / rankDaily /
  maintenance / chestEnabled），客户端据此隐藏入口、维护拦截。

```bash
node tools/build-minigame.mjs          # 小游戏包体门禁（minigame/js + build-report.json）
npm i puppeteer-core --prefix /tmp/verify
PUPPETEER_DIR=/tmp/verify node tools/perf-measure.mjs    # 性能测量
PUPPETEER_DIR=/tmp/verify node tools/device-matrix.mjs   # 真机矩阵近似
```

### W7：小游戏 UI 从 DOM 迁移到 Canvas

- **架构**：业务编排整段抽到 `client/src/app/AppCore.ts`，只通过 `AppView` 接口驱动界面；
  Web 用 `ui/DomAppView.ts`（行为不变），小游戏用 `minigame/src/ui/MiniView.ts`（Canvas）。
  判定 / 计分 / 随机 / 表 / `shared/` 全部未改动。
- **界面**：首页（今日卡 / 星球图鉴 / 音效震动 / 商店 / 榜单 / 开始）、对局 HUD
  （分数 / 层数 / 连击 / Perfect / 今日最佳）、暂停、结算（归因 / 再来一次 / 战绩卡）、
  次数用完弹窗、复活、商店·成就、排行榜，全部 Canvas 绘制；触摸走
  `wx.onTouchStart/Move/End`，命中区 ≥44px，列表可拖动滚动。
- **适配**：DPR（≤2）、`safeArea` 刘海、375 基准字体缩放（0.84–1.32）、横竖屏锁定竖屏。
- **无 DOM**：`grep` `minigame/src`、`game.js`、构建产物均为 0 处
  `document` / `window` / `localStorage` / `navigator`；小游戏平台层只用 wx API重写。
- **预览**：`node tools/minigame-preview.mjs 8788` 用最小 wx shim 在 Chrome 跑同一份
  `minigame/js/main.js`（截图 `docs/screenshots/w7-*.png`）；离线用
  `API_TARGET=127.0.0.1:9`。
- 细节与未完成项见 `docs/w7-canvas-ui.md`。

```bash
node tools/build-minigame.mjs            # 小游戏 Canvas 包 + 包体门禁
cd client && npx tsc -p tsconfig.minigame.json
node tools/minigame-preview.mjs 8788     # 浏览器 wx shim 预览
```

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
| `config` | 14 张表 + 当日 seed + `rank`（每小时 Top100 快照，`rank_YYYYMMDD_HH`）+ `features.adEnabled` |
| `save` | 合并 / 拉取 / 扣金币 / `buyRole` / `equipRole`；`bestLayers`、金币、角色与主题均以服务端为准 |
| `adVerify` | 7 场景 + 通道 `ad/free/coin/auto`：默认关广告时三核心位走免费/金币兜底 |
| `scoreSubmit` | L1 轻校验 + daily 全量重放 + endless 1% 抽检 + 成就判发（幂等） |

请求体与云函数 event 同构：`{ uid, token, version, payload }`；
返回 `{ code, message, data }`，HTTP 恒 200，业务错误看 `code`。

### 错误码（24 个）

`1001` 参数 · `1002` 未登录 · `1003` 签名 → `1004` 版本过低
`2001` 配置版本 · `2002` 存档不存在 · `2003` 版本冲突 · `2004` 资源不足
`3001` 广告凭证 · `3002` nonce 重复 · `3003` 广告日限 · `3004` 场景非法 · `3005` 频控/额度
`4001` 每日次数用尽 · `4002` 分数与层数/时长不符 · `4003` runId 重复 · `4004` seed 缺失
`4005` 复活门槛 · `4006` trace 缺失/长度不符 · `4007` 回放不符 · `4008` seed 跨日 · `4009` 加次数用尽
`5001` 内部错误 · `5002` 请求过频

## 部署到微信云开发

完整步骤（AppID → 云环境 → 上传 → 集合 → 定时器 → env → 验证）见
[`docs/cloud-deploy.md`](docs/cloud-deploy.md)，配置清单在 `cloud-deploy/`。

1. `npm --prefix server run build:cloud`：生成 5 个自包含云函数并同步到
   `minigame/cloudfunctions/`（已内联 shared 与 14 张表）。
2. 开发者工具导入 `minigame/`，填 AppID；`project.config.json` 已配
   `cloudfunctionRoot: cloudfunctions/`，逐个「上传并部署：云端安装依赖」。
3. 环境变量：`WX_APPID` / `WX_SECRET`（真实 code2Session）、`HOP_DAILY_SALT` /
   `HOP_AUTH_SECRET` / `HOP_SIGN_SECRET`（随机长串），模板见 `cloud-deploy/env.example`。
4. 集合：先建 `state`（共享状态，_id=main）；`users / saves / devices / daily / runs /
   ads / free / nonces / seeds / configs / doubled / revived` 为后续拆库清单。
5. 定时器：`config` 函数自带 `dailySeed`（每天 00:05）与 `rankSnapshot`（每小时 05 分）。
6. 客户端在 `minigame/cloud.config.json` 填 `env` 并设 `useCloud=true`（或
   `wx.setStorageSync('hop.cloud.env'/'hop.use.cloud','1')`），重新
   `node tools/build-minigame.mjs`；关闭时走 HTTP/离线。
7. 开放数据域：子域读 `score` key（`wxgame` 排序、`daily` 扩展字段），主域只通过
   `wx.getOpenDataContext().postMessage` 通信（W7d 已联调）。

## 未完成（W7）

- 微信开发者工具打包与真机 `.wxapkg`、真机性能/内存/发热/弱网数据（本环境无工具与真机）。
- 云函数共享状态目前是 `state/main` 单文档（1MB、最后写入者胜）；
  正式规模需拆集合并用事务，不能直接承载高并发。
- 小游戏音效已由 W7f 接入（InnerAudio 池 / wx WebAudio 兜底，参数与 Web 同源），
  iOS 静音键、来电中断与真机音量仍需真机确认。
- 真实广告位 adUnitId 与流量主开通（`flags.adEnabled` 默认 false，广告不发奖）。
- 版号/软著/备案、隐私协议、实名与防沉迷（需主体、法务与平台账号）。
