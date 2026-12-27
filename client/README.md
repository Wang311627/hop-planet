# 跳跳星球 · 客户端（W5 广告 + 榜单 + 解锁）

W2 已交付工程结构 + `IPlatform` + 40 层窗口生成器 + 整数判定链 + 包体门禁；
W3 补齐**判定与计分闭环**；W3b 按《用户喜爱度功能规划 v0.1》把 W1 原型里已验证的
留存/分享效果移植到正式客户端（判定与计分口径不变，里程碑 +50 维持）：

- 4 档判定独立音效（程序化 WebAudio，0 资源）与独立视觉（星芒 / 白环 / 红闪 / 磁吸抖动）；
- 8 段连击倍率（1.0→5.0 封顶）与音高递增；5/10/20/30/50 连里程碑大字 + 定格 + 震屏；
- 4 种平台（普通 / 窄 / 易碎 / 里程碑），里程碑每 5 层；
- 易碎可达性（100 次夹距样本全部 ≤800ms 可起跳）与 `fragile_timeout` 埋点；
- 冰晶星输入缓冲（连续 20 次落地即按 0 吞键）；
- 复活门槛（分数 ≥ 个人最高 80%，`best=0` 不弹）+ 每局 1 次复活；
- 今日星球卡（日期 / 今日最佳 / 剩余次数 / 明日种子倒计时 / 种子）；
- 6 星球点亮（按历史最高层数）+ 个人纪录（最高分 / 最远 / 最高连击 / 局数）；
- 新手引导（按住-松手、首 3 层提示、前 3 局建议松手毫秒、首次 Perfect 收尾）；
- 失败归因（落点偏差 px / 平台半宽 / 差多少 ms / 易碎限时）与治愈鼓励语；
- 高光战绩卡（Canvas 1080×1440、称号 / 梗文案可切换、下载 PNG）；
- 暂停 + 切后台自动暂停、音效/震动开关、本地存档（`localStorage`，待服务端判发）。

## W5 新增（广告留接口、默认不接）

- `platform/ads.ts`：`wx.createRewardedVideoAd` 真实调用点 + Mock；`adEnabled` 默认 false，
  关闭时业务层直接走免费/金币兜底，不弹任何广告；
- `platform/openData.ts`：好友榜（20 账号 Mock / `wx.getFriendCloudStorage`），
  `score` key 内 `wxgame` 用于排序、`daily` 为每日挑战扩展字段；
- `core/rank.ts`：每日 Top100 快照的自身成绩乐观插入（服务端最多滞后 1 小时）；
- `core/catalog.ts` + `ui/Meta.ts`：角色商店 / 主题（20/40/60 层解锁）/ 成就（10/30/50 层发币）；
- `platform/subpackage.ts`：分包 `sub_theme` 懒加载（容器内 Mock 分块 + 让帧，单帧 < 16ms）。

## 运行

```bash
cd client
npm install
npm run dev        # http://localhost:5173
npm test           # 93 条单测（确定性 / 判定 / 计分 / 闭环 / W3b 喜爱度 / W4 回放 / W5 榜单·商店·广告策略）
npm run build      # tsc 类型检查 + vite 构建 + 3.2MB 包体门禁
```

## 目录

```
client/
├── config/csv/              # 14 张策划配置表（真源副本）
├── tools/build-configs.mjs  # CSV → JSON + tb_charge 整数查表（构建期才允许 Math.pow）
├── tools/check-size.mjs     # 包体门禁：dist 超过 3.2MB 构建失败
├── src/core/                # 纯逻辑，引擎无关（未来 shared/ 真源）
│   ├── rng.ts               # fnv1a32 / fmix32 / mulberry32
│   ├── charge.ts            # t(ms) → D_q 毫寸查表
│   ├── generator.ts         # 40 层窗口、每层 6 随机数、硬性覆盖、易碎夹距
│   ├── judge.ts             # 整数判定链（Perfect/稳/险/吸附/落空）
│   ├── score.ts             # 8 段倍率、金币封顶
│   ├── revive.ts            # 复活门槛（≥ 个人最高 80%，best=0 不弹）
│   ├── profile.ts           # 本地存档（最高分/最远/连击/今日次数/引导/开关）
│   ├── milestones.ts        # 连击里程碑 5/10/20/30/50
│   └── tables.ts            # 配置加载 / 量化 / 启动期断言
├── src/platform/            # IPlatform + MockAdapter + WxAdapter
├── src/game/                # 会话、蓄力状态机、相机、等距渲染、Sfx（程序化音效）
├── src/ui/Hud.ts            # HUD / 蓄力条 / 判定提示 / 引导 / 里程碑 / 复活 / 结算
├── src/ui/Card.ts           # 高光战绩卡（Canvas 绘制 + 称号/梗文案）
└── tests/                   # vitest（确定性、窗口、判定边界、闭环、W3 规则、模拟、喜爱度）
```

## 确定性约定

- 单位「毫寸」Q = 1/1000 px，判定与生成全程整数，禁止运行期 `Math.pow` / `Math.random` / `Date.now`。
- 单位向量以微单位固化（`819152 = sin55 × 1e6`），避免跨端三角函数差异。
- 每层固定消费 6 个随机数（dir / gap / width / type / paramA / paramB），第 3/5/6 位未用也必须消费。
- 硬性覆盖优先级：里程碑 > 星球首层 > 前 3 层 > 连难限制 > 易碎后普通 > band 权重。
- 易碎出向夹距在随机数抽完之后执行，取「易碎层所属星球」的 `fragile_gap_max_px`。

## 关于引擎

当前环境没有 Cocos Creator（无编辑器二进制），因此本版用 **TypeScript + Vite + Canvas 2D**
实现与技术方案 §2 相同的分层；`src/core` 不依赖任何渲染 API，接回 Cocos 3.8 时只需替换
`IsoRenderer` / 输入 / `Hud` 三个表现层文件，判定链与生成器可原样复用（并可直接作为云函数 `shared/`）。

## 已知限制（W3b 范围内）

- `MockAdapter.requestDailySeed()` 用固定盐本地派生种子，**正式必须改为服务端下发**（否则每日挑战不同图）。
- `submitScore` 为 Mock 回包，未接回放校验；金币不入账（正式逻辑在 W4）。
- 复活走 Mock（无广告 SDK，点击即视为看完），真实激励视频与每日次数在 W5。
- 本地存档（最高分/层数/连击/引导/开关/今日次数）仅用于客户端验证，**正式必须服务端判发**。
- 今日挑战免费 3 次只展示与计数，原型不强制拦截；"看广告加 1 次"未接。
- 战绩卡当前为 Canvas 下载 PNG；微信分享/保存相册与好友榜、勋章、任务未实现（W4–W5）。
- 排行榜、商店、签到未实现（W4–W5）。
- 真机帧率/内存与微信小游戏分包体积尚未验证（W6）。
- W3 模拟结论：积分曲线在"高 Perfect 率"机器人下显著高于 §1.6 参考区间，需策划重标（详见交付报告）。
