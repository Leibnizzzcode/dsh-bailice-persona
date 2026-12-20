# 可选：本机小红书桥协议

`bailice_xhs_*` 三个工具不直接访问小红书，而是把操作交给一个已经登录小红书、并跑在本机的浏览器桥。仓库不附带桥的实现；下面的协议与旧版「大肥鱼桌宠」的配合层兼容，实现自己的桥时照此返回即可。

## 连接与鉴权

- 默认地址：`http://127.0.0.1:17891`（配置项 `xhsBridgeUrl`）。
- 默认 token 文件：`<dataDir>/.bailice-bridge-token`（配置项 `xhsTokenPath`）；插件每次调用都会重新读取文件并 `trim()`。
- 每个请求都是 `POST`，`Content-Type: application/json; charset=utf-8`，并带 `X-Bailice-Token: <token>`。
- 插件单次请求超时 150 秒；连接失败、非 JSON 响应、HTTP 错误都转成给模型的文字结果，不会抛出到宿主。
- 桥必须只监听回环地址，拒绝来源不明的请求；token 是 bearer secret，不要提交到仓库或发给别人。

## `POST /xhs/scan`

请求：

```json
{ "limit": 12 }
```

响应（成功）：

```json
{
  "ok": true,
  "url": "https://www.xiaohongshu.com/",
  "candidates": [
    { "title": "笔记标题", "url": "https://www.xiaohongshu.com/explore/...", "seen": false }
  ]
}
```

`seen` 可选；标题和链接会按顺序拼给模型。`limit` 由插件限制到 `1–18`。失败时返回 `{"ok": false, "error": "原因"}`。

## `POST /xhs/read`

请求：

```json
{ "url": "https://www.xiaohongshu.com/explore/..." }
```

响应：

```json
{
  "ok": true,
  "title": "笔记标题",
  "url": "https://www.xiaohongshu.com/explore/...",
  "logged_in": true,
  "text": "正文与评论节选……"
}
```

`logged_in` 为 `false` 时插件会提醒模型桥当前未登录。失败时返回 `{"ok": false, "error": "原因"}`。

## `POST /xhs/comment`

请求：

```json
{ "url": "https://www.xiaohongshu.com/explore/...", "text": "最多 24 字的短评", "at": "可选用户名" }
```

响应（确实发出）：

```json
{ "posted": true, "url": "https://www.xiaohongshu.com/explore/...", "note_title": "可选的笔记标题" }
```

未发出时必须返回 `posted: false`（或任何不等于 `true` 的值）和原因：

```json
{ "posted": false, "error": "触发风控或登录失效" }
```

插件只有在 `posted === true` 时才告诉模型评论已发出；否则明确说「评论没有发出去」，由模型如实告知用户。`text` 的长度、内容与登录校验由桥最终把关；插件的工具描述是给模型的行为约束，不是安全边界。

## 旧桌宠的最小配合方式

旧桌宠本体不是本插件的依赖。若要复用旧桌宠已经启动的浏览器登录态，让它的桥：

1. 启动时生成随机 token，写到 `xhsTokenPath` 指向的文件（仅当前用户可读）；
2. 在 `127.0.0.1:17891` 暴露上面三个 JSON 端点，校验 `X-Bailice-Token`；
3. 把「扫描／读取／评论」转给它原有的浏览器逻辑，评论按真实结果返回 `posted`。

若不想用旧桌宠，可以用 Playwright、Selenium 或任何能操作已登录浏览器的本机程序实现同样的三个端点；不要把端口暴露到公网。
