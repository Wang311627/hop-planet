# W6 性能测量报告（浏览器近似）

> 生成时间：2026-12-27T07:21:05.793Z
> 环境：Chrome headless + CDP Emulation.setCPUThrottlingRate（非真机）
> 视口：375×667 @2x（iPhone 8 逻辑分辨率）
> 采集方式：主循环最近 600 帧（fps = 1000 / 平均帧间隔；p95 = 帧时间 95 分位）；DrawCall = 一帧 Canvas 绘制命令数（fill/stroke/fillText/drawImage…）；堆 = CDP Runtime.getHeapUsage。

## 结果

| 场景 | CPU 降频 | fps | 平均帧(ms) | p95 帧(ms) | DrawCall 峰值 | JS 堆(MB) | 首屏(ms) | 判定 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 桌面基线（无降频） | 1× | 60.0 | 16.7 | 16.7 | 35 | 3.5 | 72.7 | 通过 |
| 中端近似（4× CPU 降频） | 4× | 55.4 | 18.1 | 33.3 | 35 | 4.3 | 58.2 | 通过 |
| 低端近似（6× CPU 降频） | 6× | 40.4 | 24.7 | 33.4 | 34 | 3.8 | 46 | 通过 |

验收口径：低端机 ≥30fps、内存 ≤250MB、DrawCall ≤40、首屏 ≤2.5s（§6.4 / §W6）。

## 结论

- 低端近似（6× 降频）下 fps 与 DrawCall/内存是否达标见上表；不达标时按 §12.1 的 L1–L6 降级（先降粒子/星空数量，再降 dpr 上限）。
- 该口径可复现、可回归，但**不是真机数据**：Canvas2D 命令数 ≠ GPU DrawCall，Chrome 的内存口径也小于微信 WebView。

## 真机待测项（脚本无法覆盖）

- [ ] iPhone 8 / SE2 真机 60 层长局内存曲线（Instruments）
- [ ] Android 千元机 GC 卡顿与发热（Perfetto / Android Studio）
- [ ] 真机 DrawCall 需在微信开发者工具 Performance 面板复测（Canvas2D 命令数仅为近似）
- [ ] 刘海/挖孔安全区与 20:9 长屏判定基准漂移
- [ ] 弱网（200kbps）首屏与断网重连补推
