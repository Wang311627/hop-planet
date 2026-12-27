# 云开发部署（W7e）

目标：拿到微信小游戏 AppID 与云开发环境 ID 后，按本文即可上传 5 个云函数、
开通云函数登录、配置定时器并验证 `login / config / scoreSubmit`，不需要改业务代码。

> 持久化：W7e 用 `state/main` 单文档作为 5 个云函数的共享状态（`server/src/cloudState.js`，
> 通过 `wx-server-sdk` 读写），login 写入的 uid 在 config/scoreSubmit 里可见。
> 单文档上限 1MB，`compactStore` 会裁剪 runs/快照/nonce；并发是最后写入者胜。
> 用户量上来前可用，正式规模需要拆集合 + 事务（集合清单已备好）。

## 0. 需要用户提供的值

| 值 | 从哪里拿 | 填到哪里 | 是否保密 |
| --- | --- | --- | --- |
| 小游戏 AppID | 微信公众平台 → 开发 → 开发设置 | `minigame/project.config.json` 的 `appid`（或开发者工具项目设置） | 否 |
| AppSecret | 微信公众平台 → 开发 → 开发设置 | 云函数环境变量 `WX_SECRET` | **是**，只放云函数 |
| 云开发环境 ID | 开发者工具 → 云开发 → 环境设置 | `minigame/cloud.config.json` 的 `env`，或本地存储 `hop.cloud.env` | 否 |
| `HOP_DAILY_SALT` | 自己生成 32 位以上随机串 | 5 个云函数环境变量 | **是** |
| `HOP_AUTH_SECRET` | 自己生成 32 位以上随机串 | 5 个云函数环境变量 | **是** |
| `HOP_SIGN_SECRET` | 自己生成 32 位以上随机串 | 5 个云函数环境变量 | **是** |
| 广告位 ID（可选） | 流量主后台 | `client/src/platform/ads.ts` 的 `AD_UNITS` | 否 |

生成随机串示例：

```bash
openssl rand -hex 32
```

## 1. 注册 AppID 与导入工程

1. 在 [微信公众平台](https://mp.weixin.qq.com/) 注册「小游戏」，拿到 AppID。
2. 安装微信开发者工具，导入仓库的 `minigame/` 目录（`compileType: game`）。
3. 把 `minigame/project.config.json` 的 `"appid": "touristappid"` 改成你的 AppID
   （或在开发者工具「详情 → 基本信息」里改）。
4. `project.config.json` 已配置 `"cloudfunctionRoot": "cloudfunctions/"`，
   云函数会出现在开发者工具的云开发目录中。

## 2. 开通云开发环境

1. 开发者工具顶部点「云开发」，按提示开通（需主体实名）。
2. 创建环境（例如 `hop-prod`），复制 **环境 ID**（不是环境名称）。
3. 云开发控制台 → 设置 → 环境变量：按 `cloud-deploy/env.example` 给 5 个函数配置。
   微信云开发的环境变量是**按函数**配置的，5 个函数都建议配同一份。

## 3. 客户端配置（不写死 env）

`minigame/cloud.config.json`：

```json
{
  "env": "你的云环境ID",
  "useCloud": true
}
```

然后重新构建小游戏包：

```bash
node tools/build-minigame.mjs
```

运行时也可覆盖（适合多环境切换，不用改文件）：

```js
wx.setStorageSync('hop.cloud.env', '你的云环境ID');
wx.setStorageSync('hop.use.cloud', '1'); // '0' 强制关闭
```

规则（`client/src/platform/cloudSettings.ts`）：

- 存储 `hop.cloud.env` > `cloud.config.json.env`；
- `hop.use.cloud` = `'1'` 走云函数，`'0'` 关闭；未设置时读 `cloud.config.json.useCloud`；
- 关闭或 `wx.cloud.init` 失败 → 自动回退 HTTP（`hop.api.base`）→ 离线，不会卡死。

## 4. 构建云函数

```bash
npm --prefix server run build:cloud
```

产物：

- `server/dist/cloudfunctions/<login|config|save|adVerify|scoreSubmit>/`
- 自动同步到 `minigame/cloudfunctions/`（含 `index.js`、`package.json`、`config.json`、
  `manifest.json`），每个函数自包含 shared 判定链与 14 张表；运行期只依赖
  云开发提供的 `wx-server-sdk`（已写入 package.json，上传时选「云端安装依赖」）。
- 构建前会校验 `shared/hashes.json`，防止三端判定链漂移。

不要手改 `minigame/cloudfunctions/`，改 `server/src` 后重新构建。

## 5. 上传 5 个云函数（三种方式）

### 方式 A：微信开发者工具（推荐）

1. 左侧 `cloudfunctions/` 下逐个右键 `login`、`config`、`save`、`adVerify`、`scoreSubmit`；
2. 选择「上传并部署：云端安装依赖」（函数 `package.json` 依赖 `wx-server-sdk`）；
3. 上传后在「云开发 → 云函数」确认 5 个函数都是最新版本；
4. `config/config.json` 会带两个定时触发器（见第 7 节），上传后在「定时触发器」确认。

### 方式 B：云开发控制台

1. 把 `minigame/cloudfunctions/<name>/` 下的 `index.js`、`package.json`、`config.json`
   打成 zip；
2. 云开发控制台 → 云函数 → 新建函数：名称与目录一致，运行时 Nodejs18（不可选时 Nodejs16），
   超时 10s、内存 256MB；
3. 上传 zip → 部署（选择「云端安装依赖」，安装 `wx-server-sdk`）；
4. 在「函数配置」里填环境变量；在「触发器」里按 `cloud-deploy/timers.json` 建 cron。

### 方式 C：CloudBase CLI

```bash
npm i -g @cloudbase/cli
tcb login
tcb env:list                      # 确认环境 ID
# 逐个部署（命令参数以本机 tcb 版本 --help 为准）
tcb functions:deploy login      -e <envId> --dir minigame/cloudfunctions/login
tcb functions:deploy config     -e <envId> --dir minigame/cloudfunctions/config
tcb functions:deploy save       -e <envId> --dir minigame/cloudfunctions/save
tcb functions:deploy adVerify   -e <envId> --dir minigame/cloudfunctions/adVerify
tcb functions:deploy scoreSubmit -e <envId> --dir minigame/cloudfunctions/scoreSubmit
```

触发器与变量仍建议在控制台核对一遍（CLI 版本差异较大）。

## 6. 集合与索引（用户后台操作）

按 [`cloud-deploy/collections.json`](../cloud-deploy/collections.json) 在
云开发控制台 → 数据库创建集合：

`state / users / saves / devices / daily / runs / ads / free / nonces / seeds / configs /
doubled / revived`

其中 `state` 是当前云函数实际使用的共享状态文档（`_id = main`），**必须先建**；
其余集合是后续拆库的目标结构。

至少建以下索引（其余可按清单补）：

| 集合 | 索引 | 用途 |
| --- | --- | --- |
| `runs` | `dateKey` 升序 + `mode` 升序 + `score` 降序 | 每日榜 Top100 |
| `runs` | `uid` 升序 + `dateKey` 升序 | 个人当日名次 |
| `daily` | `uid` 升序 + `dateKey` 升序 | 每日次数 |
| `devices` | `uid` 升序 | 双设备版本 |
| `saves` | `updatedAt` 降序 | 存档排查 |
| `nonces` / `doubled` / `revived` | `ts` 升序 | 清理过期数据 |

权限建议：全部设为「仅创建者可读写」或「所有用户不可读写」（云函数使用管理员权限，
客户端不直接访问数据库）。

## 7. 定时器（用户后台操作）

`server/cloudfunctions/config/config.json` 已声明两个触发器，随 `config` 函数上传：

| 名称 | cron（秒 分 时 日 月 周 年） | 作用 |
| --- | --- | --- |
| `dailySeed` | `0 5 0 * * * *` | 每天 00:05 预生成当日 seed |
| `rankSnapshot` | `0 5 * * * * *` | 每小时 05 分冻结榜单快照 `rank_YYYYMMDD_HH` |

配置项说明见 [`cloud-deploy/timers.json`](../cloud-deploy/timers.json)。若控制台里没自动
出现，手动新建「定时触发器」，事件名与上表一致（handler 通过 `event.TriggerName` 区分）。

> W7e 起定时器通过 `state/main` 共享状态生效；即使触发器没配好，客户端仍会按需生成
> seed/快照，正确性不依赖定时器，只影响首屏命中率。

## 8. 部署验证（login / config / scoreSubmit）

在开发者工具的调试器 Console 执行（`env` 换成你的环境 ID）：

```js
wx.cloud.init({ env: '你的云环境ID', traceUser: true });

// 1) login：code 0，返回 uid/token；loginSource 说明走了哪条链路
const login = await wx.cloud.callFunction({
  name: 'login',
  data: { version: '0.4.0', payload: { deviceId: 'devtools-test' } },
});
console.log('login', login.result);
// 期望：code=0；配置了 WX_APPID/WX_SECRET 且 wx.login 成功 → loginSource='code2Session'
// 云函数上下文有 openid → 'wxContext'；本地无配置 → 'local'

const { uid, token } = login.result.data;

// 2) config：14 张表与今日 seed
const cfg = await wx.cloud.callFunction({
  name: 'config',
  data: { uid, token, version: '0.4.0', payload: {} },
});
console.log('config', cfg.result.code, cfg.result.data.tables.tb_planet.length, cfg.result.data.daily.seed);
// 期望：0 6 <整数 seed>

// 3) scoreSubmit：先生成一份合法 trace（仓库根目录执行）
//    cd server && node tools/make-score-payload.mjs > /tmp/hop-score.json
// 把 /tmp/hop-score.json 内容粘到 payload：
const payload = { /* 粘贴 make-score-payload 输出 */ };
const submit = await wx.cloud.callFunction({
  name: 'scoreSubmit',
  data: { uid, token, version: '0.4.0', payload },
});
console.log('scoreSubmit', submit.result.code, submit.result.data?.accepted, submit.result.data?.coin);
// 期望：code=0，accepted=true，coin>0
```

也可以真机跑一局结算，然后看「云开发 → 云函数 → 日志」里 `scoreSubmit` 是否 `accepted`。

## 9. 常见错误

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `login` 返回 `1002` | code2Session 的 code 无效/已使用 | 重新 `wx.login` 取新 code；不要复用 |
| `login` 返回 `5001` + `reason=timeout/network` | 云函数访问微信接口失败 | 检查云函数出网、超时；重试 |
| `login` 返回 `5002` | 45011 频率限制 | 降低登录频率 |
| 每次登录 uid 都变 | 未配 `WX_APPID/WX_SECRET`，且用真机 wx code 当 loginKey | 配齐两个变量后重新部署 login |
| `config`/`scoreSubmit` 返回 `1002/1003` | token 过期或 uid 不匹配 | 重新 login，不要跨环境复用 token |
| `config` 返回 `1004` | 客户端版本低于 `MIN_CLIENT_VERSION` | 升级客户端或云函数一起发版 |
| 客户端一直走离线 | `hop.use.cloud` 未开 / env 未填 / `wx.cloud.init` 失败 | 看 Console `[cloud]` 日志，检查 cloud.config.json |
| 云函数报 `ctx.store` undefined | 上传的是旧产物 | 重新 `npm --prefix server run build:cloud` 后上传 |

## 10. 当前边界与后续

- 共享状态是 `state/main` 单文档（最多 1MB，超限自动裁剪 runs/快照/nonce）；
  并发写为最后写入者胜，高并发可能丢更新。正式规模需把 users/saves/runs 等拆成独立集合
  并用事务/原子自增（清单见 `cloud-deploy/collections.json`）。
- `wx-server-sdk` 不可用或集合未建时函数会降级为进程内存：能返回结果，但跨函数数据不共享。
  部署后请按第 8 节验证 login → config → scoreSubmit 全链路。
- 广告默认关闭；`HOP_AD_ENABLED=1` 后仍需真实广告位与流量主资质。
- 小游戏备案、隐私指引后台勾选、版号/软著仍需主体在平台完成，不属于代码部署。
