# W7：微信小游戏 UI 从 DOM 迁移到 Canvas

> 结论：`minigame/` 内所有界面（首页 / 对局 HUD / 暂停 / 结算 / 复活 / 次数弹窗 /
> 商店·成就 / 排行榜 / 战绩卡）已改为 Canvas 2D 绘制，触摸走 `wx.onTouchStart/Move/End`，
> 不再依赖 `document` / `window` / DOM 事件，也没有留 DOM 兜底。
> 未在微信开发者工具中打包与真机运行（环境没有工具与真机），见文末「未完成」。

## 1. 分层

```
shared/                判定 / 计分 / 随机 / 表 / 广告兜底（未改动）
client/src/core/       纯逻辑（未改动，新增 core/env.ts 做环境探测）
client/src/game/       GameSession / CameraRig / IsoRenderer / Sfx（核心未改动）
client/src/app/        AppCore（W7 新增）：全部业务编排 + AppView 接口
client/src/ui/         Web DOM 视图（Hud / MetaUI / DomAppView），行为不变
minigame/src/          小游戏 Canvas 视图
  main.ts              入口：画布 / DPR / 安全区 / 触摸 / 生命周期 / 主循环
  platform.ts          平台层：wx 云开发 / wx.request HTTP / 离线兜底（全 wx API）
  ui/kit.ts            Canvas UI 工具箱：命中区、滚动、最小 44px 热区、字体缩放
  ui/theme.ts          配色与字体（与 styles.css 对齐）
  ui/MiniView.ts       AppView 的 Canvas 实现（所有界面）
```

为什么要抽 `AppCore`：改之前 1200 行的业务编排全在 `client/src/main.ts` 里，和 DOM 绑死。
W7 把它整段搬到 `app/AppCore.ts`，只通过 `AppView` 接口驱动界面；Web 入口 `main.ts`
退化成 DOM 适配层（`ui/DomAppView.ts` + 输入 + rAF），小游戏入口注入 Canvas 版视图。
两个平台跑的是同一份判定、计分、次数、广告兜底、商店/成就/榜单逻辑，不存在第二套规则。

## 2. 覆盖范围（逐项）

| 场景 | 状态 | 说明 |
| --- | --- | --- |
| 开始页 | ✅ | 今日卡（日期/今日最佳/剩余次数/明日种子/seed）、6 星球图鉴、音效/震动开关、金币、商店/成就入口、排行榜入口、挑战次数 +1、个人纪录、开始按钮 |
| 对局 HUD | ✅ | 分数、层数、星球、连击倍率 + 8 颗连击点、Perfect 计数、今日最佳、金币、蓄力条 + Perfect 区间、易碎倒计时、新手引导、判定大字、Toast、连击里程碑、暂停/音效按钮 |
| 暂停 | ✅ | 继续 / 重新开始 / 返回首页；`wx.onHide` 自动暂停 |
| 结算 | ✅ | 新纪录/最高、分数、死因、层数/Perfect/连击/用时、复活说明、失败归因、鼓励语、下一目标、今日对比、金币、双倍按钮、再来一局、战绩卡、返回首页（面板可滚动） |
| 复活 | ✅ | 3 秒倒计时、分数/层数/个人最高、复活（广告关闭时走免费/金币兜底）、放弃 |
| 次数用完弹窗 | ✅ | 「今日挑战次数已用完」+ 每天 3 次说明 + 加 1 次（处理中/金币不足提示）+ 明天再来 |
| 商店 / 成就 | ✅ | 角色 4 个（购买/使用）、主题 4 个（解锁/使用）、成就 6 条（已领取/可领取/未达成）、分包加载进度；列表可拖动滚动，金币不足有 Toast |
| 排行榜 | ✅ | 好友榜 / 每日 Top100 两个页签、自身高亮、加载中/空态/错误态、版本与说明；可滚动 |
| 战绩卡 | ✅ | 1080×1440 Canvas 绘制，缩放展示，换一句文案、保存相册（`canvasToTempFilePath` + `saveImageToPhotosAlbum`） |

没有做不了而放弃的项。音效已由 W7f 补齐（见 §9）：小游戏走 `InnerAudioContext` 音频池
播放离线合成的小 WAV，能力不足时用 `wx.createWebAudioContext` 实时合成，再不行静默降级；
Web 仍用原来的 WebAudio，行为不变。

## 3. 适配

- **DPR**：`canvas.width/height = 逻辑尺寸 × min(pixelRatio, 2)`，`ctx.setTransform(dpr,…)`；
  UI 与场景共用同一画布，坐标统一用 CSS 逻辑像素。
- **安全区**：`wx.getSystemInfoSync().safeArea` → 顶部/底部内边距，弹窗和首页内容不进入刘海区。
- **屏宽**：UI 缩放 `s = clamp(min(w/375, h/667), 0.84, 1.32)`；内容最大宽度 430–460 逻辑像素并居中。
- **热区**：所有按钮命中区不小于 44px（`kit.region` 自动补足），列表支持拖动滚动；
  滚动容器整块注册拖动区，空白处也能滚。
- **字体**：按 `s` 缩放，字号取整；中文用系统字体，无字体资源。

## 4. 验证（本容器可复现）

```bash
# 1) 小游戏包（纯 Canvas，无 DOM）
node tools/build-minigame.mjs          # → minigame/js/main.js + build-report.json

# 2) 无 DOM 静态检查（结果：0 处）
grep -rn "document\|window\.\|localStorage\|navigator" minigame/src minigame/game.js
grep -o "document\.\|window\.\|localStorage\|navigator\." minigame/js/main.js

# 3) 类型
cd client && npx tsc -p tsconfig.minigame.json

# 4) 浏览器 wx shim 预览（不是小游戏包的一部分）
node tools/minigame-preview.mjs 8788     # http://127.0.0.1:8788/
#    离线：API_TARGET=127.0.0.1:9 node tools/minigame-preview.mjs 8789
```

预览用最小 `wx` shim（canvas / 触摸 / 存储 / request / 震动）在 Chrome 里跑同一份
`minigame/js/main.js`，用于截图与交互验收；真实小游戏运行时不需要 shim。

实测（浏览器近似，非真机）：

- 在线（wx.request → 本地 8787）：首页 → 起跳（第 2 层 20 分）→ 暂停/继续 → 结算 →
  战绩卡（1080×1440）→ 商店（4/4/6，滚动 160px，购买返回「金币不足」）→
  排行榜（好友榜 20 行，滚动 202px）→ 次数用完弹窗 → 加 1 次成功并可开局；控制台 0 报错。
- 离线（服务端不可达）：平台自动降级 `offline`，3 次挑战、一局 12 金币、商店 4/4/6、
  离线榜 8 行、次数用完 → 加 1 次 → 直接开局，全链路可用。
- 屏幕矩阵：320×568（s=0.852）、390×844 + 刘海（safeTop 47 / safeBottom 34，s=1.04）、
  768×1024（s=1.32），关键按钮全部在视口内、命中高度 ≥44。

截图见 `docs/screenshots/w7-*.png`。

## 5. 未完成 / 需在微信侧确认

0. **工程结构（W7b 已修）**：微信开发者工具要求每个分包根目录有 `game.js`，否则报
   「未找到 subpackages[0].root 对应的 /sub_theme/game.js」。现已补 `minigame/sub_theme/game.js`
   最小入口（导出分包名与 manifest 路径），开放数据域目录已有 `index.js` + `game.js`；
   `node tools/build-minigame.mjs` 会校验这两个入口，缺失则直接失败。
1. **没有微信开发者工具**：未执行「导入 `minigame/` → 编译 → 上传体验版」，未生成 `.wxapkg`；
   真机包体积、真机帧率与内存、开放数据域真实链路都需要在有工具的环境复验。
2. **好友榜真机联调**：W7d 已接通主域 ↔ 子域协议（见 §8），并用假 wx 运行时做过完整往返；
   仍需在微信开发者工具/真机用真实好友关系验证（需 AppID 与已授权好友数据）。
3. **音效**：W7f 已接小游戏音频（InnerAudio 池 / wx WebAudio 兜底，见 §9）；
   真机扬声器音量、静音键、来电中断、iOS 首次手势解锁仍需真机确认。
4. **云开发**：W7e 起入口按 `minigame/cloud.config.json`（或 storage `hop.cloud.env` /
   `hop.use.cloud=1`）调用 `wx.cloud.init({env})` 走云函数；未开启/初始化失败回退
   `wx.request` HTTP 网关，再回退离线。部署步骤见 `docs/cloud-deploy.md`。
5. **真机适配细节**：字体渲染差异、长列表滚动惯性、低端机截图外的掉帧，需真机确认。

## 7. 隐私授权层（W7c）

- **入口顺序**：`minigame/src/main.ts` 先建画布与 `MiniView`（不联网），再判断同意状态；
  未同意只渲染隐私层，同意后才 `createMiniPlatform` / `loadBoot`（登录、配置）并进入对局。
  Web 同样在 `createPlatform` 之前完成授权，未同意不会发起 `/api/health`。
- **状态**：`client/src/legal/consent.ts`，key `hop.privacy.consent.v1`，带版本号；
  存储不可用时按未同意处理，下次启动重新弹窗。
- **文案**：`client/src/legal/{privacy,terms}.md` 由 `tools/sync-legal.mjs` 从
  `/home/trae/hop-planet/launch-package` 同步，经 Vite `?raw` 打进包内，不请求外链；
  主体信息保持【待填】。
- **Web**：`client/src/ui/PrivacyGate.ts` + `index.html#privacy-gate`，开始页与暂停页都有
  「隐私政策 / 用户协议」入口。
- **小游戏**：`MiniView.drawPrivacy()` 画授权层与文档（可滚动），开始页/暂停页有入口；
  「查看隐私政策」优先 `wx.openPrivacyContract`，失败/不支持时回落内置文档；
  同意时若 `wx.getPrivacySetting` 显示需授权，调用 `wx.requirePrivacyAuthorize`；
  同时注册 `wx.onNeedPrivacyAuthorization`，官方触发时复用同一个自定义弹窗。
- **未覆盖**：微信公众平台后台的隐私指引勾选/审核（需账号与 AppID），真机官方弹窗未验证。

## 8. 好友榜开放数据域协议（W7d）

微信只允许开放数据域（子域）读好友关系数据，主域必须用消息通信。W7d 接完后：

```
主域 WxOpenDataBridge                 子域 minigame/open-data-domain/index.js
  OpenDataClient                        wx.onMessage
    │  {v:1,type:'req',id,method,payload,ts}   │
    ├──────── wx.getOpenDataContext().postMessage ────────►│
    │                                      wx.getFriendCloudStorage({keyList:['score']})
    │                                      wx.getUserCloudStorage / getUserInfo('selfOpenId')
    │                                      parse score → {wxgame:{score,update_time}, daily:{score,dateKey}}
    │                                      sort(分降序 → 先达成 → openid) + 标记/补齐自己
    │  {v:1,type:'res',id,ok,data|error,ts}    │
    │◄─────────────── wx.onMessage ───────────────────────┤
    └─ 渲染好友榜（Web DOM / Canvas）
```

- **协议**：定义在 `client/src/platform/openDataProtocol.ts`，子域 `index.js` 保持纯 JS 同口径。
  `method` 只有 `friendBoard` / `report`；请求带自增 + 时间戳 id。
- **超时/重试**：单次 3s，超时重试 1 次（同一 id，最多 2 次）；业务错误（子域明确回 `ok:false`）
  不重试；超时后迟到的响应、陌生 id、非法 JSON 一律丢弃，避免串号。
- **错误码**：`TIMEOUT` / `NO_CONTEXT` / `SUB_DOMAIN_ERROR` / `INVALID_PAYLOAD` /
  `UNSUPPORTED_METHOD` / `DISPOSED`，UI 显示「加载失败，关闭后可重试」并附文案。
- **子域边界**：只调 wx 开放数据域 API，不引用主域模块、不访问 DOM/Canvas；
  `open-data-domain/game.js` 是入口，`game.json` 完整，根 `game.json` 的
  `openDataContext` 指向该目录。
- **自己高亮**：子域用 `wx.getUserInfo({openIdList:['selfOpenId']})` 取自己 openid，
  匹配好友项；若好友列表不含自己，再用 `wx.getUserCloudStorage` 补一条并标 `self: true`。
- **Mock 兜底**：浏览器 / 无 wx / 单测仍走 `MockOpenDataBridge`（20 账号 + 自己上报）；
  微信运行时只要有 `getOpenDataContext` 就一定走真实协议，不会静默回退 Mock。
- **测试**：`client/tests/w7d-open-data-protocol.test.ts`（校验/路由/超时重试/迟到响应）、
  `client/tests/w7d-open-data-integration.test.ts`（假 wx 双上下文 + 真实子域 index.js，
  覆盖排序、daily 解析、空数据、好友接口失败、上报、非法消息、超时、入口结构）。
- **未覆盖**：真实 AppID / 开发者工具 / 真机好友数据（容器内没有微信运行时）。

## 9. 小游戏音效（W7f）

- **能力探测**（`minigame/src/audio/MiniSfx.ts`）：
  1. `wx.createInnerAudioContext` → `InnerAudioEngine` 音频池，播放离线 WAV（优先，兼容性最好）；
  2. 否则 `wx.createWebAudioContext` → 复用 `client/src/game/Sfx` 实时合成（参数同源）；
  3. 都没有 / 创建或播放失败 → 静默（所有方法 no-op，只 warn 一次）。
- **参数同源**：合成参数放在 `client/src/assets/configs/sfx.json`，Web `Sfx` 与
  `tools/gen-sfx.mjs` 共用；改音效只改这一份，避免两端漂移。
- **资源**：`tools/gen-sfx.mjs` 离线生成 16 个 8000Hz / 16bit / 单声道 WAV
  （`minigame/assets/audio/`），共 65.7KB，单文件最大 8.6KB（上限 10KB / 总量 100KB）。
- **事件覆盖**：蓄力（loop + playbackRate 变调）、Perfect（连击 ≥5 切升调版）/ 稳 / 险 /
  吸附 / 落空、起跳（低/中/高三档力度）、里程碑、易碎碎裂、结算（破纪录三音 / 普通）、
  游戏结束、按钮（Canvas 所有命中区统一点击音，40ms 去重）。
- **音频池**：一次性音效共用 6 槽池（首次播放按需创建，之后切换 `src` 复用），
  蓄力 loop 单独 1 个上下文；合计 ≤7 个 `InnerAudioContext`，不随事件次数增长。
- **开关与暂停**：沿用 `Profile.sfx`（开始页/HUD 按钮 → `AppCore.toggleSound`）；
  `wx.onHide` / 暂停 / `onAudioInterruptionBegin` → `suspend()` 停掉全部实例，
  回前台 / 继续 / 中断结束 → `resume()`。
- **失败降级**：创建上下文、`play()`、异步 `onError` 全部 try/catch；累计 3 次错误后整体静默，
  不抛到 `AppCore`，判定/计分不受影响。
- **门槛**：`node tools/build-minigame.mjs` 先跑 `gen-sfx --check`（资源与参数逐字节一致），
  再检查单文件 ≤10KB、总量 ≤100KB；`build-report.json` 记录 `audioBytes / audioFiles`。
- **测试**：`client/tests/w7f-audio.test.ts`（能力探测/池复用/开关/去重/蓄力/后台/
  创建与播放失败降级/WebAudio 兜底降级/Web 参数回归）、
  `client/tests/w7f-sfx-assets.test.ts`（清单、格式、体积）。
- **浏览器 shim 联调**：`tools/minigame-preview.mjs` 增加 `createInnerAudioContext`
  shim 与 `/assets/` 静态路由，Chrome 里真实加载 WAV；实测「蓄力 → 起跳 → Perfect →
  开关 → 暂停/继续 → 切后台/回前台」全链路共创建 3 个上下文、播放 7 次、0 错误，
  关闭音效或暂停/切后台时播放数不再增长。截图：
  `docs/screenshots/w7f-audio-start.png`、`docs/screenshots/w7f-audio-hud.png`。
- **未验证（真机）**：iOS 静音键与首次手势解锁、来电话音频中断恢复、
  低端机多上下文内存占用、包内本地路径在开发者工具中的实际解析。

