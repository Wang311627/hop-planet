# W7f：小游戏音效接入报告

- 基线：`/home/trae/hop-planet/w7e-repo` main `bf340b9`
- 提交：`87d4b23` feat(w7f): 小游戏音效（InnerAudio 池/离线 WAV/能力探测/静默降级）
- 副本：`/home/trae/hop-planet/w7f-repo`（含 .git，未推送）

## 改动清单

| 文件 | 说明 |
| --- | --- |
| `client/src/assets/configs/sfx.json` | 音效合成参数真源（Web / 离线 WAV 共用） |
| `client/src/game/Sfx.ts` | 改为读取参数文件；支持注入 `wx.createWebAudioContext`；新增 suspend/resume |
| `client/src/game/SfxApi.ts` | 音效接口，Web `Sfx` 与 `MiniSfx` 共用 |
| `client/src/app/AppCore.ts` | 依赖类型改为 `SfxApi`（判定/计分/shared 未改） |
| `minigame/src/audio/MiniSfx.ts` | 能力探测、事件映射、开关/暂停、静默降级 |
| `minigame/src/audio/innerAudio.ts` | 6 槽一次性音效池 + 蓄力独享 1 个，复用/轮转/失败降级 |
| `minigame/src/audio/types.ts` | wx 音频 API 的最小子集 |
| `minigame/src/main.ts` | 接入 MiniSfx、切后台/中断/暂停静音、按钮音、诊断钩子 |
| `minigame/src/ui/{MiniView,kit}.ts` | 所有 Canvas 按钮统一点击音 |
| `tools/gen-sfx.mjs` | 离线生成 8000Hz/16bit WAV + manifest，支持 `--check` |
| `minigame/assets/audio/` | 16 个 WAV + manifest.json |
| `tools/build-minigame.mjs` | 构建前校验资源一致性；10KB/100KB 门禁；报告新增 audioBytes |
| `tools/minigame-preview.mjs` | wx 音频 shim、`/assets/` 静态路由、前后台模拟钩子 |
| `client/tests/w7f-audio.test.ts` | 15 条：能力探测/池/开关/暂停/失败降级/Web 参数回归 |
| `client/tests/w7f-sfx-assets.test.ts` | 3 条：清单/格式/体积 |
| `docs/w7-canvas-ui.md`、`docs/wechat-launch-todo.md`、`README.md` | 说明与未验证项 |
| `docs/screenshots/w7f-audio-*.png` | 首页音效开关、对局 HUD 截图 |

## 包体增量

- 主包：`178,088B` → `255,230B`，**+75.3KB**（≤100KB）
- 音频资源：16 个 WAV 共 65.7KB（含 manifest 67.8KB），单文件最大 8.6KB（≤10KB）
- 主包上限 3.20MB / 目标 2.57MB，门禁通过

## 验证

- `client` 152 条测试全过（基线 134 + 新增 18）；`server` 37 条全过
- `tsc --noEmit`、`tsc -p tsconfig.minigame.json` 通过
- `npm --prefix client run build` 通过（178.9KB / 3277KB）
- `node tools/build-minigame.mjs` 通过（资源一致性 + 10KB/100KB 门禁）
- 浏览器 wx shim 联调（Chrome，真实加载 WAV）：
  - 蓄力 → 起跳 → Perfect：`charge / jump_low / judge_perfect`，3 次播放、0 错误
  - 开关关闭后播放数停留 3；打开后 5
  - 暂停中 milestone 不播放（5），继续后 6；切后台同理（6 → 7）
  - 全链路共 3 个 `InnerAudioContext`、7 次播放、0 错误、0 请求失败

## 真机未验证

- iOS 静音键 / 首次手势解锁、扬声器实际音量
- 来电/其他 App 抢占时 `onAudioInterruptionBegin/End` 的实际恢复
- 包内相对路径 `assets/audio/*.wav` 在微信开发者工具/真机的解析
- 低端机 7 个音频上下文的内存与首帧影响
- `.wxapkg` 真机包体积（本环境无开发者工具）

## 复现

```bash
node tools/gen-sfx.mjs            # 重新生成音频
node tools/gen-sfx.mjs --check    # 资源与参数一致性
cd client && npx vitest run
cd client && npx tsc -p tsconfig.minigame.json
node tools/build-minigame.mjs
node tools/minigame-preview.mjs 8795   # 浏览器预览
```
