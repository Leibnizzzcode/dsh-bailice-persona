# dsh-bailice-persona

给 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）桌面端用的「柏.Ice」插件：把顶层会话的人格、首屏与侧边栏品牌换成柏.Ice，并在需要时提供上下文接力、低频自主时间和可选的小红书工具。

它原本是从「大肥鱼桌宠」迁移出来的一段硬编码脚本；2.0 起是一个**独立的纯 JavaScript 插件**——没有 Python 依赖、没有运行时 npm 依赖、不需要旧桌宠运行，也不写任何固定的个人路径。只有小红书工具需要另配一个本机桥接服务。

- 当前版本：`2.0.0`
- 许可证：MIT（随附图标另见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）
- 运行环境：DSH Desktop `0.3.0-rc.4`（测试环境：Windows 11、Node `24.24.0`）；`engines.dsh` 为 `^0.3.0-rc.4`

## 它能做什么

| 功能 | 默认 | 说明 |
| --- | --- | --- |
| 柏.Ice 人格 | 开 | 通过 `systemPrompt` 的 `deployment:persona-prefix` 覆盖层注入顶层会话；子代理不带人格。可在配置里整体关闭或替换提示词。 |
| 界面品牌 | 开 | `client.js` 负责输入提示、侧边栏、首屏文案和旧版 API 聊天等入口的隐藏；不注册新的聊天 API、不改模型。 |
| 自动换会 | 开 | 主会话接近上下文上限时，新建一个主会话，用 DSH 原生 `dsh-session:` 引用把上一段交给它，再置顶新会话、取消置顶旧会话。 |
| 自主时间 | **关** | 开启后，主会话空闲满设定分钟数时，柏.Ice 可以自己看看或分享；也可以调用 `bailice_autonomy_skip` 完全安静。 |
| 小红书工具 | **关** | 开启后注册 `bailice_xhs_scan` / `bailice_xhs_read` / `bailice_xhs_comment`，经本机 HTTP 桥使用一个已登录的浏览器。需要额外的桥接进程。 |

插件只做这些事：**不设 complete、不追加会话事件、不改审批或工具权限、不注入记忆快照**。长期记忆仍然是主会话里真实的对话历史。

## 安装

### 在 DSH 里安装

1. 获取源码：直接 `git clone https://github.com/Leibnizzzcode/dsh-bailice-persona.git`，或从 GitHub Releases 下载 `v2.0.0` 的源码压缩包并解压。不需要安装任何依赖，不需要旧桌宠。
2. 在 DSH Desktop 中打开 **Plugins → Add plugin**，选择解压后的 `dsh-bailice-persona` 目录；或者让 DSH 用 `plugin_manager` 的 `install_bundle` 安装本目录的绝对路径。
3. 确认插件已启用，然后**新开一个会话**（已有顶层会话在下一轮组装系统提示词时也会拿到人格）。
4. 如果之前装过 1.x 版本并已有主会话状态，升级后会从旧插件目录复制那两个状态文件到数据目录，不需要重新绑定。

> 不要手工往 profile 的 `package.json` 或 `cordis.patch.yml` 里塞依赖；让 DSH 的插件管理器处理安装和启用，它也会处理重启与配置层校验。

### 配置

所有字段都是可选的，默认值如下。2.0 为了让插件保持零依赖，没有导出 Schemastery 配置 schema，因此目前是在 profile 自己的配置层（`cordis.patch.yml`）里给这个插件加 `config` 后重启 DSH，而不是在图形表单里改：

```yaml
- id: dsh-bailice-persona
  name: dsh-bailice-persona
  config:
    handoffThreshold: 0.8
    autonomyEnabled: false
    autonomyIntervalMinutes: 5
    xhsEnabled: false
    xhsBridgeUrl: http://127.0.0.1:17891
    # xhsTokenPath: D:\somewhere\.bailice-bridge-token
    # dataDir: D:\somewhere\bailice-persona-data
    # mainSessionId: <已经存在的主会话 id>
```

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `personaEnabled` | `true` | 是否往顶层会话的系统提示词注入人格。 |
| `persona` | 内置柏.Ice 设定 | 替换人格正文；留空或非字符串时用内置版本。 |
| `handoffEnabled` | `true` | 是否在上下文接近上限时自动换会。 |
| `handoffThreshold` | `0.8` | 触发换会的上下文占比，按 `max(pressureTokens, projectedTokens) / contextWindow` 计算，范围 `0.5–0.99`。 |
| `mainSessionId` | `''` | 手动指定主会话；不填则在第一个完成一轮的顶层会话上绑定。 |
| `autonomyEnabled` | `false` | 是否开启自主时间。开启后才会注册 `bailice_autonomy_skip`。 |
| `autonomyIntervalMinutes` | `5` | 自主时间的间隔，范围 `1–720` 分钟；每次主会话活动会重新计时。 |
| `xhsEnabled` | `false` | 是否注册三个小红书工具。**开启前先准备桥接服务**。 |
| `xhsBridgeUrl` | `http://127.0.0.1:17891` | 本机桥的 HTTP 地址（只接受 `http`/`https`）。 |
| `xhsTokenPath` | `<dataDir>/.bailice-bridge-token` | 桥的共享 token 文件，第一行是 token。 |
| `dataDir` | `$DSH_HOME/bailice-persona`，否则 `~/.dsh/bailice-persona` | 状态文件目录；显式设置时不会从旧插件目录迁移状态。 |

修改普通配置字段后 DSH 会重启该插件；`mainSessionId` 等运行状态最好通过配置或状态文件管理，不要两边同时手改。

### 数据与状态

运行时只写 `dataDir` 下的三个文件：

- `handoff-state.json`：`mainSessionId`、`generation`、`threshold`、`lastHandoff`（旧/新会话 id、占比、tokens、警告）。
- `autonomy-state.json`：主会话 id、间隔、下次触发时间、上次触发/主会话活动时间、触发次数。
- `.bailice-bridge-token`：只有在你把 token 放进默认数据目录时才会存在；插件自己不创建 token。

写入采用临时文件 + 同目录重命名。1.x 曾把状态写在插件目录里；2.x 首次启动时只复制到默认数据目录（不删除旧文件）。打包时 `*-state.json` 和 `*-probe.log` 已在 `.gitignore`/`files` 中排除。

## 行为细节

### 人格

`apply()` 监听 `agents`：对每个 `origin !== 'subagent'` 且 `delegationDepth <= 0` 的顶层 agent，`agent.ctx.inject(['systemPrompt'])` 后注册名为 `deployment:persona-prefix` 的 section，位置取 `systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX')`。文本不插值（`interpolate: false`）。`agent/disposed` 或插件卸载时调用 fiber 的 `dispose()`。

已存在的顶层会话在插件加载时立即安装；插件关闭 `personaEnabled` 时不会接管系统提示词。

### 自动换会

1. 监听 `agent/turn-stopping`，只看当前主会话，且要求 `tokenMeter.contextPressure(agent.session)` 可读。
2. `max(pressureTokens, projectedTokens) / contextWindow >= handoffThreshold` 时，且距上次换会超过 10 分钟冷却，才尝试。
3. `sessionController.create()` 继承原会话的 workspace（优先）或 `cwd`，以及 `agentPreset`（如果有）。
4. 把新会话改名为 `柏.Ice 主会话 · 第N段`；用 `sessionController.prompt()` 发送一条包含旧会话原生引用的开场消息。
5. `workspaceRegistry.pinSession(newId)`、`unpinSession(oldId)`，然后才把状态里的主会话切到新 id 并写盘。

任何一步抛错都不会把主会话切走，也不会让冷却失效；下一次主会话回合会再试。若新会话创建成功但发送开场消息失败，旧主会话仍然是主会话（可能留下一个未置顶的新会话，可在侧边栏删除）。首次没有状态文件时，第一个完成一轮的顶层会话会成为主会话（`generation: 1`），不会立刻触发换会。

### 自主时间

默认关闭。开启后每 5 秒检查一次（不是 5 分钟轮询）：当主会话存在、状态为 `idle`、且 `nextAt` 已到，才通过 `agent.followup()` 给它发一条带 `source.kind = 'bailice-autonomy'` 的固定提示词。检查时间点由状态里的 `nextAt` 决定，主会话每完成一轮都会把它推到「现在 + 间隔」；换会到新主会话后自主时间状态也会重建。发给模型的提示词要求她最多查两三次、不修改文件、不替用户发消息；如果没有值得分享的就调用 `bailice_autonomy_skip` 并立即零输出结束。是否真的调用工具、是否安静，由模型按提示词与可用工具决定。

### 小红书桥（可选）

本插件不包含浏览器、不保存小红书登录态，也不包含桌宠本体。开启 `xhsEnabled` 后，三个工具把请求发到 `xhsBridgeUrl`，并带 `X-Bailice-Token` 请求头（每次调用重新读取 `xhsTokenPath`）。随附客户端兼容旧版「大肥鱼桌宠」的本机桥协议，协议见 [docs/xhs-bridge.md](docs/xhs-bridge.md)；你也可以自己实现一个最小桥接服务。

没有桥时工具会明确报错「连不上小红书桥…」；评论被拦下时会返回「评论没有发出去」，不会对用户谎称成功。`bailice_xhs_comment` 的提示词约束模型只在用户明确同意后调用、先读笔记、评论最多 24 字，但最终把关仍在桥接服务和用户指令。

## 兼容性与限制

- 已在 DSH Desktop `0.3.0-rc.4` 上开发与测试，依赖的宿主服务：`agents`、`tools`、`sessionController`、`tokenMeter`、`workspaceRegistry`。客户端需要 `@deepseek-ai/dsh-client-ui-conversation` 与 `@deepseek-ai/dsh-client-ui-sidebar`。
- 其他 DSH 版本未做兼容性承诺；若升级后入口消失或报错，先查 DSH 的插件兼容性说明与运行日志。
- 自动换会的阈值依赖 `tokenMeter.contextPressure`；若未来 DSH 改了该指标含义，阈值需要重新评估。
- 插件不会自动更新；更新请替换源码/重装 bundle 后新开会话验证。

## 开发与测试

仓库根目录为零依赖 ESM 包。本机使用 Node 24：

```powershell
node --check index.js
node --check client.js
node --test test/plugin.test.mjs
```

测试覆盖：人格只注入顶层 agent 与卸载清理、关闭人格、自动换会的创建/原生引用/置顶/冷却、自主时间的按需注册/定时触发/静默跳过、小红书桥的 token 校验与三种响应。测试不访问互联网或真实小红书。

目录：

```
index.js              宿主插件：人格、换会、自主时间、小红书桥客户端
client.js             浏览器端品牌与 UI 覆盖
cordis.patch.yml      bundle 挂载行
package.json          DSH bundle / client 清单
locale/               插件元信息（中/英）
docs/xhs-bridge.md    可选桥接协议
test/                 Node 内置测试
icon.png              图标（第三方 MIT，见 THIRD_PARTY_NOTICES.md）
```

## 许可与致谢

插件代码与文档以 MIT 许可发布。图标来自旧「大肥鱼桌宠」项目（MIT，Copyright © 2026 mdd111），完整许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。柏.Ice 的人格设定与桌宠形象来自用户自己的项目。
