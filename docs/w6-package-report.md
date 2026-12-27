# W6 包体报告（实际构建产物）

> 生成方式：`node tools/build-minigame.mjs`
> 产物：`minigame/js/main.js`（client/src 的 IIFE 单包）+ 小游戏壳工程
> 报告原文：`minigame/build-report.json`

## 实测

| 项 | 实测 | 上限 | 目标 | 结论 |
| --- | --- | --- | --- | --- |
| 主包（不含分包/开放数据域） | **0.14MB**（139.4KB） | 3.20MB | 2.57MB | 通过 |
| `sub_theme` | **0.67KB**（配色清单） | 1.00MB | — | 通过 |
| 开放数据域 | 3.7KB | 独立计数 | — | 通过 |
| 主包 JS（gzip） | 120.2KB（gzip 39.9KB） | — | — | — |

主包 TOP 文件：`js/main.js` 120.2KB、`css/main.css` 13.4KB、`game.js` 1.8KB、`adapter/wx-canvas.js` 1.4KB。

## 重要口径（不要误读）

1. **当前仓库没有 Cocos 引擎运行时、图集、音效**：2.57MB 的目标是 §6.1 的完整资源包预算
   （引擎 1.28MB + 图集 0.62MB + 音效 0.06MB + …）。本仓库只有代码，所以实测 0.14MB
   只能证明「**代码增量没有膨胀、门禁链路可用**」，**不能**证明完整资源包达标。
2. 未安装微信开发者工具，**没有生成 `.wxapkg`**，也没有真机包体积数据；
   接入引擎与图集后必须在开发者工具的「代码依赖分析 / 包体积」里复测。
3. `sub_theme` 目前是程序化配色（3 套主题颜色 + 解锁层数），换成背景图后按 3×0.26MB
   预算，需重新跑一次门禁（门禁上限 1MB 已就位）。

## 门禁

`shared/budget.js` 是唯一真源：主包 >3.2MB 或 `sub_theme` >1MB 时
`tools/build-minigame.mjs` 直接以非 0 退出，并打印各文件体积 TOP。
