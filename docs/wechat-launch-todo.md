# 微信小游戏上线待办（W6 起，W7 更新）

> 结论先行：**代码与工程结构已准备好，但未打包、未提审、未真机验证。**
> 当前 Linux 容器没有微信开发者工具与真机，以下每一项都需要你在有微信环境后执行。
> W7 已把 `minigame/` 的 UI 全部改为 Canvas（见 `docs/w7-canvas-ui.md`），
> 现在导入开发者工具即可看到完整界面，不再是 DOM 占位。

## 1. 账号与主体
- [ ] 注册微信小游戏账号（主体：企业/个人，建议企业主体，便于后续广告与支付能力）
- [ ] 取得 AppID，替换 `minigame/project.config.json` 的 `appid`（当前为 `touristappid`）
- [ ] 绑定开发者/体验成员（W7 内部体验版 10 人）
- [ ] 完成主体认证（企业需对公打款）

## 2. 类目与资质
- [ ] 选择类目：**休闲游戏 / 跳跃**（以平台最新类目为准）
- [ ] 游戏版号：纯广告变现、无内购的休闲小游戏按当期政策判断是否需要版号（**上线前必须按最新政策确认**）
- [ ] 软著：申请《跳跳星球》计算机软件著作权（名称与游戏名一致，约 1–3 个月，建议先启动）
- [ ] 备案：小游戏备案（工信部）+ 域名备案/HTTPS（服务端云开发可免域名备案，但云环境需实名）
- [x] 隐私政策与用户协议：首启弹窗已完成（Web DOM / 小游戏 Canvas），同意后本地持久化；
      文案由 `tools/sync-legal.mjs` 从 launch-package 同步。上线前仍需在微信公众平台配置
      「用户隐私保护指引」并勾选对应信息类型，否则 `wx.openPrivacyContract` /
      `wx.requirePrivacyAuthorize` 没有官方内容可展示

## 3. 广告位（**默认关闭，接入前保持 false**）
- [ ] 流量主开通（需满足平台门槛，通常要求累计用户/广告位审核）
- [ ] 创建 3 个激励视频位：复活 `revive`、双倍 `double`、加次数 `dailyRetry`
      （另有 coinChest / questBonus / skinTrial / interstitial 预留）
- [ ] 把真实 adUnitId 填入 `client/src/platform/ads.ts` 的 `AD_UNITS`
- [ ] 云函数环境变量设 `HOP_AD_ENABLED=1`，同时在 `flags.adEnabled` 打开（灰度可只开一个场景）
- [ ] 关闭状态回归：复活/双倍/加次数走「免费 1 次/日 → 金币」，不发广告奖励（W5b 已验证）

## 4. 服务端与云开发

> W7e 已把部署物料与共享状态准备好，完整步骤见 `docs/cloud-deploy.md`。
- [ ] 创建微信云开发环境，把 `minigame/cloudfunctions/*` 五个函数「上传并部署：云端安装依赖」
- [x] 云函数 bundle：`npm --prefix server run build:cloud` 生成并同步 5 个自包含函数
- [ ] 创建集合：先建 `state`；其余 users / saves / devices / daily / runs / ads / free / nonces / seeds / configs 按 `cloud-deploy/collections.json` 建索引
- [x] 定时器：`config` 函数自带 `dailySeed`（00:05）与 `rankSnapshot`（每小时 05 分）触发器配置
- [ ] 环境变量：`WX_APPID` / `WX_SECRET` + `HOP_DAILY_SALT` / `HOP_AUTH_SECRET` / `HOP_SIGN_SECRET` + 四个功能开关（模板 `cloud-deploy/env.example`）
- [x] 真实 `code2Session`（`server/src/wxLogin.js`）：有 `WX_APPID/WX_SECRET` 时调微信接口，无配置回退 loginCode/deviceId
- [x] 5 个云函数共享 `state/main` 状态（W7e；单文档 1MB，正式规模仍需拆集合+事务）

## 5. 工程与打包（本环境未执行）
- [ ] 安装微信开发者工具，导入 `minigame/`（`compileType: game`）
- [ ] 执行 `node tools/build-minigame.mjs` 生成 `minigame/js/main.js`（当前产物 0.14MB）
- [x] **小游戏 UI 层 Canvas 化（W7）**：首页 / HUD / 暂停 / 结算 / 复活 / 次数弹窗 /
      商店·成就 / 排行榜 / 战绩卡全部 Canvas 绘制，触摸走 `wx.onTouch*`，无 DOM 依赖
- [ ] 在开发者工具里过一遍真机预览：字体、安全区、列表滚动惯性、低端机帧率
- [ ] 接入 Cocos 引擎与图集后，在开发者工具复测主包体积（目标 2.57MB / 上限 3.2MB）
- [ ] 开放数据域：把 `minigame/open-data-domain/` 配为开放数据域，主域通过
      `wx.getOpenDataContext().postMessage({type:'friendBoard'})` 取好友榜
      （子域解析/排序已完成，主域 ↔ 子域消息协议待联调）
- [ ] 分包 `sub_theme` 在开发者工具中确认已登记（`game.json` 已声明；W7b 已补
      `sub_theme/game.js` 入口，构建脚本会校验「分包 game.js + 开放数据域 index.js」是否齐全）
- [x] 音效：W7f 已接 `InnerAudioContext` 音频池（离线 WAV 65.7KB），
      无此能力时用 `wx.createWebAudioContext` 合成，失败静默降级；真机音量/中断待验

## 6. 真机测试（附录 C：6 档 × 4 项）
- [ ] iOS 低端（iPhone 8 / SE2）：首屏、内存、60 层长局稳定
- [ ] iOS 中高端（iPhone 13+）：60fps、刘海安全区
- [ ] Android 低端（骁龙 6xx / 天玑 700）：是否触发 L2/L3 降级、GC 卡顿
- [ ] Android 中高端（骁龙 8 系）：高刷、发热
- [ ] 异形屏/平板（20:9、iPad）：判定基准是否随屏宽漂移
- [ ] 网络异常（4G / 200kbps / 断网）：首屏重试、离线可玩、补推
- 每档 4 项：能进游戏 / 能玩完一局 / 结算数据正确 / 无报错
- 浏览器近似结果见 `docs/w6-device-matrix.md`（6/6 通过，**不等于真机通过**）

## 7. 提审步骤
1. 开发者工具上传体验版 → 添加体验成员 → 内部 10 人体验（W7 一）
2. 修复体验期问题，确认 `4007` 回放失败率 < 0.5%、崩溃率 < 0.5%
3. 提交审核：填写游戏名称、类目、简介、截图（建议 5 张 + 1 视频）、隐私政策链接
4. 审核要点自查：无诱导分享、无付费字样、无第三方跳转、隐私弹窗、实名防沉迷
5. 审核通过后发布，按 10% → 50% → 100% 灰度（W7 三 / 五、W8 二）
6. 灰度观测：首屏失败率、广告拉取失败率、次留、单局时长、复活点击率、榜单异常率

## 8. 已知未完成（诚实清单）
- W7 已完成 UI 的 Canvas 化；仍未在微信开发者工具中编译、未生成 `.wxapkg`、未真机验证
- 好友榜主域 ↔ 开放数据域的消息协议未联调（子域解析/排序已就绪）
- 小游戏音效已接（W7f）；iOS 静音键 / 来电中断 / 真机扬声器音量未验证
- 未接真实广告位、未开通流量主
- 服务端为本地 Node 内存实现，云开发迁移（数据库/定时器/鉴权）未执行
- 版号/软著/备案未办理（需主体与时间）
