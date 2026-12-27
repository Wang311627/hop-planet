# W6 提审自检清单（15 项）

> 生成时间：2026-12-27
> 口径：技术方案 v2.5 附录 D + §W6。**状态只写证据能证明的部分**；无法在本环境验证的一律标「待真机/待接」。

| # | 检查项 | 状态 | 证据 / 说明 |
| --- | --- | --- | --- |
| 1 | 主包 ≤3.2MB、`sub_theme` ≤1MB，构建报告存档 | ✅ | `docs/w6-package-report.md`：0.14MB / 0.67KB；门禁 `tools/build-minigame.mjs`（超限即失败）。注：无引擎/图集，完整资源包需在开发者工具复测 |
| 2 | 低端机 ≥30fps、内存 ≤250MB、DrawCall ≤40 | ✅ 近似 | `docs/w6-perf-report.md`：6× CPU 降频 40.4fps / 3.8MB / 34；真机待测 |
| 3 | 60 层长局无闪退、内存不暴涨 | 🟡 部分 | 服务端回放 50 局零偏差；浏览器 18s 长局内存平稳（3.5–4.3MB）。真机 60 层 Instruments 曲线待测 |
| 4 | 4 档判定不随屏宽漂移（750 基准） | ✅ 近似 | `docs/w6-device-matrix.md` 5 种视口（360×800/375×667/390×844/412×915/768×1024）进局与结算一致；真机安全区待测 |
| 5 | 每日 seed 双端一致、回放 50 局零偏差 | ✅ | `server/tests/*`（replay 50 局）+ 客户端同源 `shared/`；`verify-shared` 哈希校验通过 |
| 6 | 易碎夹距夹「出向」，6 个随机数不变 | ✅ | `shared/generator` 单测：`prevType==fragile` 时夹 `gap(i+1)`，上限 480/600/360；`ALGO_VERSION` 未变 |
| 7 | 冰晶打滑锁定期按下被缓冲、不吞键 | ✅ | `client/tests`（W3 输入缓冲：20 次落地即按 0 次吞键，蓄力从锁定结束起算） |
| 8 | `game_over.cause` 三枚举可上报 | ✅ | `miss` / `fragile_timeout` / `quit` 类型与上报测试；A11 可算 |
| 9 | 站立被碎 `layers = traces+1` 能通过校验 | ✅ | `server/tests/w4`：服务端接受 `traces+1`；回放一致 |
| 10 | 里程碑严格 5/10/15… 且金色可区分 | ✅ | 生成器单测 + 截图 `docs/screenshots/gameplay.png`（里程碑 +50 分，外观金色） |
| 11 | 复活仅 `score ≥ best×0.8`（含 best=0） | ✅ | `client/tests` + `server/tests/w5`：best=0 返回 4005；每局 1 次 |
| 12 | 好友榜 20 人渲染正确、空态有引导 | ✅ | `client/tests/w5-friend`（20 账号排序 + daily 解析）+ 浏览器 21 行；空态文案在 `ui/Meta.ts` |
| 13 | 主题/成就解锁与金币幂等 | ✅ | 服务端 `w5.test.js`：10/30/50 → 200/400/600，重复 bestLayers 不再发币；20/40/60 解锁主题 |
| 14 | 断网可玩、联网补推 | 🟡 部分 | `tools/device-matrix.mjs` 断网后仍能进下一局；联网补推依赖服务端可达，已在离线模式验证不崩 |
| 15 | 5 个远程开关各验一次 | ✅ | `server/tests/w6.test.js`：adEnabled（默认 false）/ shopEnabled / rankDaily / maintenance / chestEnabled 随 `config`+`login` 下发；客户端隐藏入口与维护提示 |

## 提审前必须人工完成（本环境无法验证）

- [ ] 隐私协议首启弹窗、用户协议可访问（需正式账号与法务文案）
- [ ] 实名认证 + 防沉迷（微信平台能力，需真实 AppID）
- [ ] 全平台无付费字样/入口（代码已无 IAP；需在真机逐屏确认）
- [ ] 微信开发者工具「代码依赖分析」包体积与真机 `.wxapkg` 复测
- [ ] iOS 低端 60 层长局内存曲线（Instruments）
- [ ] Android 低端 GC 卡顿（Perfetto）、发热降频
- [ ] 弱网 200kbps 首屏实测（本次矩阵 7.6s 为 dev server 模块加载，不代表生产包）
- [ ] 开放数据域真机联调（好友榜、`setUserCloudStorage` 上报）
- [ ] 广告位真实 adUnitId（开关默认关闭，接入前保持 false）
