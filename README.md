# dsh-bailice-persona

给 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）桌面端用的「柏.Ice」插件：把顶层会话的人格、首屏与侧边栏品牌换成柏.Ice；**开启插件时自动启动桌面桌宠，关闭插件时让插件自己启动的桌宠退出**；另可选上下文接力、低频自主时间和小红书工具。

2.1 起，Windows 发行包里带有可独立运行的「大肥鱼桌宠」程序，激活插件不再需要另点桌面图标。宿主逻辑仍是零 npm 依赖的 ESM；桌宠是随包提供的 Windows x64 可执行程序，用户不需要另装 Python。

- 当前版本：`2.1.0`
- 许可证：MIT（随附图标与桌宠运行时另见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）
- 运行环境：DSH Desktop `0.3.0-rc.4`（测试环境：Windows 11、Node `24.24.0`）；`engines.dsh` 为 `^0.3.0-rc.4`
- 桌宠运行时只支持 Windows x64；其余人格/界面/换会逻辑是 JS，不依赖桌宠进程

## 它能做什么

| 功能 | 默认 | 说明 |
| --- | --- | --- |
| 柏.Ice 人格 | 开 | 通过 `systemPrompt` 的 `deployment:persona-prefix` 覆盖层注入顶层会话；子代理不带人格。可在配置里整体关闭或替换提示词。 |
| 界面品牌 | 开 | `client.js` 负责输入提示、侧边栏、首屏文案和旧版 API 聊天等入口的隐藏；不注册新的聊天 API、不改模型。 |
| 桌面桌宠 | 开 | 发行包内含运行时。插件加载后启动一个由它托管的桌宠进程；插件停用/卸载时通过本机命名管道让该进程退出。没有运行时则跳过并记日志，不影响其它功能。 |
| 自动换会 | 开 | 主会话接近上下文上限时，新建一个主会话，用 DSH 原生 `dsh-session:` 引用把上一段交给它，再置顶新会话、取消置顶旧会话。 |
| 自主时间 | **关** | 开启后，主会话空闲满设定分钟数时，柏.Ice 可以自己看看或分享；也可以调用 `bailice_autonomy_skip` 完全安静。 |
| 小红书工具 | **关** | 开启后注册 `bailice_xhs_scan` / `bailice_xhs_read` / `bailice_xhs_comment`，经本机 HTTP 桥使用一个已登录的浏览器。需要可用的桥接进程。 |

插件不设 complete、不追加会话事件、不改审批或工具权限、不注入记忆快照。长期记忆仍然是主会话里真实的对话历史。

## 安装

### 方式 A：完整发行包（推荐给新用户）

1. 从 GitHub Releases 下载 `dsh-bailice-persona-2.1.0-win-x64-full.zip`（约 233 MB 压缩，解压约 600 MB）。
2. **完整解压**，得到含 `index.js`、`client.js` 和 `pet-runtime\大肥鱼桌宠.exe` 的 `dsh-bailice-persona` 文件夹。不要只把 `index.js` 单独拖进 DSH。
3. 在 DSH Desktop 打开 **Plugins → Add plugin**，选择这个解压后的 `dsh-bailice-persona` 目录；或者让 DSH 用 `plugin_manager` 的 `install_bundle` 安装本目录的绝对路径。
4. 确认插件已启用。桌宠会自动出现；若没有，先看下节「桌宠管理与旧版共存」。新开一个会话即可拿到柏.Ice 人格。

release 里的 runtime 压缩包是供源码方式安装或单独升级桌宠用的，不含插件 JS；`dsh-bailice-persona-2.1.0.tgz` 是 npm 打包，不含约 600 MB 的桌宠运行时。

### 方式 B：从源码安装

1. `git clone https://github.com/Leibnizzzcode/dsh-bailice-persona.git`（仓库只跟踪轻量源码，`pet-runtime/` 在 `.gitignore` 中）。
2. 从同一 release 下载 `dsh-bailice-persona-pet-runtime-win-x64-2.1.0.zip`，把它解压到克隆目录里，使 `dsh-bailice-persona\pet-runtime\大肥鱼桌宠.exe` 存在。也可以从完整发行包中复制 `pet-runtime` 整个文件夹过来。
3. 在 DSH Desktop 的 **Plugins → Add plugin** 选择该目录，确认启用。

如果从源码用旧版 Python 环境调试桌宠，可不带 `pet-runtime`，在配置里显式设置 `petExecutable`（例如 `.venv\Scripts\pythonw.exe`）和 `petScript`（桌宠源码路径），并保持 `petEnabled: true`。生产安装不需要这一步。

> 不要手工往 profile 的 `package.json` 或 `cordis.patch.yml` 里塞依赖；让 DSH 的插件管理器处理安装和启用。已有 1.x 主会话状态在首次以 2.x 启动时会从旧插件目录复制到默认数据目录。

### 桌宠管理与旧版共存

- 插件启用并加载时，如果 `petEnabled` 为 `true`，会解析运行时并启动桌宠；禁用插件、卸载或重载时，会先通过命名管道发送 `quit`，超时再用 `taskkill /PID <子进程> /T /F` 兜底，只针对自己启动并记录的子进程。
- 桌宠是单实例程序。**如果你还保留旧版桌宠的桌面快捷方式、开始菜单项或开机自启，并且它先独自运行了，插件启动的新实例会把控制权交给旧实例，禁用插件也不能关掉那个并非由插件启动的旧进程。** 请先退出旧实例，并移除或关闭旧版自启/快捷方式；插件不会擅自删除这些入口，也不会杀掉不是自己启动的进程。
- 旧版桌宠的个人源码目录如果只在配置里被引用，可以保留作为数据目录和历史备份；运行本体来自发行包内的 `pet-runtime`，不再需要从那里启动 `桌宠.py`。
- 桌宠有自己的配置、记忆和浏览器桥 token。想让随包桌面程序继续用旧版数据目录，给它设置 `petDataDir`（见下）。同一份数据目录不要同时给两个运行中的桌宠使用。

### 配置

所有字段都是可选的，默认值如下。2.x 没有导出 Schemastery 配置 schema，因此目前是在 profile 自己的配置层（`cordis.patch.yml`）里给这个插件加 `config`：

```yaml
- id: dsh-bailice-persona
  name: dsh-bailice-persona
  config:
    handoffThreshold: 0.8
    autonomyEnabled: false
    autonomyIntervalMinutes: 5
    xhsEnabled: false
    xhsBridgeUrl: http://127.0.0.1:17891
    petEnabled: true
    # petExecutable: D:\somewhere\大肥鱼桌宠.exe
    # petScript: D:\somewhere\桌宠.py
    # petArgs: []
    # petCwd: D:\somewhere\pet-runtime
    # petDataDir: D:\somewhere\bailice-pet-data
    # petInstanceKey: dafeiyu-pet-whale-single-instance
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
| `xhsTokenPath` | `<petDataDir 或 dataDir>/.bailice-bridge-token` | 桥的共享 token 文件，第一行是 token；设置 `petDataDir` 且未显式设置本项时自动跟随桌宠目录。 |
| `dataDir` | `$DSH_HOME/bailice-persona`，否则 `~/.dsh/bailice-persona` | **插件宿主状态**目录；显式设置时不会从旧插件目录迁移状态。 |
| `petEnabled` | `true` | 是否由插件启动并托管桌宠。`false` 时不启动，也不会尝试关闭外部已运行的桌宠。 |
| `petExecutable` | 随包的 `pet-runtime/大肥鱼桌宠.exe` | 自定义桌宠可执行文件；例如旧版联调用的 `pythonw.exe`。非 Windows 一律跳过托管。 |
| `petScript` | `''` | 可选，作为第一个参数传给 `petExecutable` 的 `.py` 脚本；设置后默认工作目录是脚本所在目录。 |
| `petArgs` | `[]` | 追加给桌宠进程的字符串参数。 |
| `petCwd` | 脚本目录或可执行文件目录 | 桌宠子进程工作目录。 |
| `petDataDir` | `''`（桌宠用 `%APPDATA%\大肥鱼桌宠`） | 设置时通过 `BAILICE_PET_DATA_DIR` 传给桌宠，使它读写指定的数据目录（旧版配置、记忆、桥 token 等）；插件自身状态目录不随之改变。 |
| `petInstanceKey` | `dafeiyu-pet-whale-single-instance` | 桌宠单实例本机命名管道的名字；停用时插件向它发送 `quit`。 |

修改普通配置字段后 DSH 会重启该插件；`mainSessionId` 等运行状态最好通过配置或状态文件管理，不要两边同时手改。

### 数据与状态

插件宿主只写 `dataDir` 下的状态文件：

- `handoff-state.json`：`mainSessionId`、`generation`、`threshold`、`lastHandoff`（旧/新会话 id、占比、tokens、警告）。
- `autonomy-state.json`：主会话 id、间隔、下次触发时间、上次触发/主会话活动时间、触发次数。
- `.bailice-bridge-token`：只有在你把 token 放进默认数据目录或自定义路径时才会存在；插件自己不创建 token。

插件状态写入采用临时文件 + 同目录重命名。1.x 曾把状态写在插件目录里；2.x 首次启动时只复制到默认数据目录（不删除旧文件）。打包时 `*-state.json` 和 `*-probe.log` 已在 `.gitignore`/`files` 中排除。

桌宠进程自己的 `config.json`、长期记忆、日志、缓存、浏览器配置和 `.bailice-bridge-token` 位于 `petDataDir`，未设置时是 `%APPDATA%\大肥鱼桌宠`。这些个人数据不随发行包分发；订阅、个人路径和登录态由桌宠自己管理。

## 行为细节

### 人格

`apply()` 监听 `agents`：对每个 `origin !== 'subagent'` 且 `delegationDepth <= 0` 的顶层 agent，`agent.ctx.inject(['systemPrompt'])` 后注册名为 `deployment:persona-prefix` 的 section，位置取 `systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX')`。文本不插值（`interpolate: false`）。`agent/disposed` 或插件卸载时调用 fiber 的 `dispose()`。

已存在的顶层会话在插件加载时立即安装；插件关闭 `personaEnabled` 时不会接管系统提示词。

### 桌宠托管

1. `apply()` 用 `ctx.effect` 注册启动/清理。启动前若已有自己记录的进程则跳过；解析不到随包 exe 或显式路径时记一条一次性的跳过日志。
2. 启动前会先尝试向 `petInstanceKey` 管道发 `quit` 并短暂等待，避免上次卸载的实例还持锁；然后用 `spawn` 启动，窗口由桌宠自己创建，不放在 DSH 窗口里。
3. 记录 PID。子进程极早退出（例如单实例锁未释放）时最多重试若干次；如果用户已手工启动旧实例，新进程可能把消息交给它后退出，重试仍不会接管那个旧 PID。
4. 停用时先向管道发送 `quit` 并等子进程退出；宽限超时后 `taskkill /T /F` 清理该子进程树并释放引用。清理由 DSH 插件卸载钩子触发，不依赖前端页面仍保持打开。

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

本插件不包含浏览器、不保存小红书登录态。开启 `xhsEnabled` 后，三个工具把请求发到 `xhsBridgeUrl`，并带 `X-Bailice-Token` 请求头（每次调用重新读取 `xhsTokenPath`）。随附客户端兼容旧版「大肥鱼桌宠」的本机桥协议，协议见 [docs/xhs-bridge.md](docs/xhs-bridge.md)；如果随包桌宠的配置已启用其本机桥，它可作为桥接进程。也可以自己实现一个最小桥接服务。

没有桥时工具会明确报错「连不上小红书桥…」；评论被拦下时会返回「评论没有发出去」，不会对用户谎称成功。`bailice_xhs_comment` 的提示词约束模型只在用户明确同意后调用、先读笔记、评论最多 24 字，但最终把关仍在桥接服务和用户指令。

## 兼容性与限制

- 已在 DSH Desktop `0.3.0-rc.4` 上开发与测试，依赖的宿主服务：`agents`、`tools`、`sessionController`、`tokenMeter`、`workspaceRegistry`。客户端需要 `@deepseek-ai/dsh-client-ui-conversation` 与 `@deepseek-ai/dsh-client-ui-sidebar`。
- 随包桌宠需要 Windows x64，且并未做代码签名；SmartScreen 可能提示未知发布者。其他系统只使用人格/界面等 JS 功能时不会被桌宠缺失阻塞。
- 插件只拥有自己启动的桌宠子进程。旧快捷方式或自启动启动的独立实例，需要用户自行关闭并停用；单实例管道和退出兜底只覆盖受插件托管的进程。
- 桌宠是独立窗口，不在 DSH 页面内嵌；其形象和气泡/聊天窗口由桌宠程序绘制。插件只改变人格/品牌外观，不会把旧桌宠的全部功能（如浏览器桥登录态）自动迁入 DSH。
- 其他 DSH 版本未做兼容性承诺；若升级后入口消失或报错，先查 DSH 的插件兼容性说明与运行日志。
- 自动换会的阈值依赖 `tokenMeter.contextPressure`；若未来 DSH 改了该指标含义，阈值需要重新评估。
- 插件不会自动更新；更新请替换源码/运行时/重装 bundle 后新开或重载会话验证。运行时是 PyInstaller `onedir`，升级时要整体替换 `pet-runtime`，不要只覆盖 exe。

## 开发与测试

仓库根目录为零依赖 ESM 包。本机使用 Node 24：

```powershell
node --check index.js
node --check client.js
node --test test/plugin.test.mjs
```

测试覆盖：人格只注入顶层 agent 与卸载清理、关闭人格、自动换会的创建/原生引用/置顶/冷却、自主时间的按需注册/定时触发/静默跳过、小红书桥的 token 校验与三种响应，以及桌宠的托管生命周期：假桌宠使用本机命名管道在 `dispose` 时收到 `quit` 并退出；关闭 `petEnabled` 时既不启动也不发送退出信号。测试不访问互联网或真实小红书。

目录：

```
index.js              宿主插件：人格、换会、自主时间、小红书桥客户端、桌宠托管
client.js             浏览器端品牌与 UI 覆盖
cordis.patch.yml      bundle 挂载行
package.json          DSH bundle / client 清单
locale/               插件元信息（中/英）
docs/xhs-bridge.md    可选桥接协议
test/                 Node 内置测试
icon.png              图标（第三方 MIT，见 THIRD_PARTY_NOTICES.md）
pet-runtime/          Windows x64 桌宠运行时（仅发行包/本地安装携带，git 忽略）
```

## 许可与致谢

插件代码与文档以 MIT 许可发布。图标与从旧「大肥鱼桌宠」项目（MIT，Copyright © 2026 mdd111）打包而来的桌宠运行时，其归属与许可说明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。运行时内含 PySide6/Qt、Python 等第三方组件，各自保留其许可。柏.Ice 的人格设定与桌宠形象来自用户自己的项目。
