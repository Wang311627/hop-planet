# 云开发部署包（W7e）

本目录是「拿到 AppID 后不用改代码」所需的配置清单，完整步骤见
[`docs/cloud-deploy.md`](../docs/cloud-deploy.md)。

| 文件 | 用途 |
| --- | --- |
| `cloud-config.json` | 5 个云函数的运行时 / 超时 / 内存 / 触发器对照 |
| `collections.json` | 集合、字段与索引清单；`state` 为 W7e 实际使用的共享状态文档 |
| `timers.json` | 每日 00:05 seed、每小时 05 分榜单快照的 cron |
| `env.example` | 云函数环境变量模板（`WX_APPID` / `WX_SECRET` / 三个密钥 / 开关） |

## 三种部署方式

1. **微信开发者工具（推荐）**：导入 `minigame/` → 填 AppID → 开通云开发 → 右键
   `cloudfunctions/<name>`「上传并部署：云端安装依赖」→ 控制台配环境变量与定时器。
2. **云开发控制台**：把 `minigame/cloudfunctions/<name>` 打成 zip（`index.js` +
   `package.json` + `config.json`），逐个创建 Nodejs18 云函数并上传（云端安装依赖），
   再配变量/触发器。
3. **CloudBase CLI**：`tcb login` 后 `tcb functions:deploy <name> -e <envId> --dir
   minigame/cloudfunctions/<name>`（以本机 CLI 的帮助为准），触发器按控制台或
   `config.json` 再同步。

> 云函数产物由 `npm --prefix server run build:cloud` 生成并同步到
> `minigame/cloudfunctions/`；不要手改产物，改 `server/src` 后重新构建。
