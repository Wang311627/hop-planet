# 跳跳星球 · 客户端（W2 工程骨架）

W2 目标：工程结构 + `IPlatform` + 40 层窗口生成器 + 整数判定链 + 包体门禁，
并额外打通一条可玩的单局闭环（蓄力 / 判定 / 平台生成 / 相机 / 连击 / 基础 UI）。

## 运行

```bash
cd client
npm install
npm run dev        # http://localhost:5173
npm test           # 40 条确定性 / 判定 / 计分 / 闭环单测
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
│   └── tables.ts            # 配置加载 / 量化 / 启动期断言
├── src/platform/            # IPlatform + MockAdapter + WxAdapter
├── src/game/                # 会话、蓄力状态机、相机、等距渲染
├── src/ui/Hud.ts            # HUD / 蓄力条 / 判定提示 / 结算
└── tests/                   # vitest（确定性、窗口、判定边界、闭环）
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

## 已知限制（W2 范围内）

- `MockAdapter.requestDailySeed()` 用固定盐本地派生种子，**正式必须改为服务端下发**（否则每日挑战不同图）。
- `submitScore` 为 Mock 回包，未接回放校验；金币不入账（正式逻辑在 W4）。
- 每日次数、复活广告、排行榜、商店、任务均未实现（W3–W5）。
- 首屏与包体门禁已跑通；真机帧率/内存与微信小游戏分包体积尚未验证（W6）。
