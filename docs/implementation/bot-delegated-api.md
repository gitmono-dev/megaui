# Bot 委托 API 与用户短期 Grant 实现说明

本文档为 `megaui` 侧 Service Principal Bot 委托体系的单一实现事实源（与 [系统管理员实现说明](./system-admin.md) 配套）。

## 1. 设置页 `"bot-grants"` 分区与短期动态 Grant（BOT-06 / BOT-20 / BOT-35）

个人设置导航不显示 Bot 授权入口。普通登录用户仍可通过直达链接 `/[lang]/workspace/settings?section=bot-grants` 管理对已启用 Bot 的个人短期委托授权（Grant）。

- **纯人类 Cookie 鉴权：** 所有 `/api/mega/bot-grants/**` 端点仅接受 Better Auth 纯 Cookie 人类会话；携带 `Authorization`、`X-Mega-Bot-Grant` 或 `X-Mega-Service-Assertion` 非 Cookie 凭据头或未登录请求一律返回 `401`。
- **可用接口：**
  - `GET /api/mega/bot-grants/bots`：列出当前 `status = "active"` 的 Bot 脱敏元数据（不含任何 Token/哈希）。
  - `GET /api/mega/bot-grants`：仅列出当前登录人类自己的脱敏 Grant 列表（按创建时间倒序，不含 `grantHash` 与 `mgrant_` 明文）。
  - `POST /api/mega/bot-grants`：签发短期 Grant（默认 TTL `1800s`［30m］、硬上限 `86400s`［24h］、无续期接口），当次响应一次性返回 `mgrant_` 明文并强制携带 `Cache-Control: no-store`。
  - `POST /api/mega/bot-grants/:id/revoke`：仅签发者本人可即时吊销（非所有者返回 `403`，缺失返回 `404`）。
- **运行时 `grant ∩ bot` 实时交集（`ADR-BOT-02`）：**
  - `effectiveScopes = grant.scopes ∩ bot.allowedScopes`；为空时所有路由拒绝 `403 BOT_SCOPE_DENIED`。
  - `effectivePathPrefixes = grant.pathPrefixes ∩ bot.allowedPathPrefixes`（按路径组件边界求交，`/app` 不匹配 `/app2`）；为空时仅阻断需要 `mega2` 仓库路径的路由（返回 `403 BOT_PATH_DENIED`），纯 Docs/Channels Grant 或混合 Grant 调用应用内 Docs/Channels 路由正常放行。
- **范围边界：** 首期仅支持人类在设置页同步签发；外部 Agent 异步发起 Grant 审批流延后至 `DEFER-BOT-03`。

## 2. 专用 Bot HTTP API 鉴权网关 `/api/mega/bot/v1/**`（BOT-21）

所有 `/api/mega/bot/v1/**` 端点统一通过 `apps/web/lib/bot-api/auth.ts::authenticateBotRequest` 进行双凭据无会话鉴权，彻底隔离人类 Cookie 与 Better Auth：

- **强制请求头：**
  - `Authorization: Bearer mbot_*`：校验活跃 Bot Token（缺失/无效/已吊销/Bot 停用 → `401 BOT_TOKEN_INVALID`）。
  - `X-Mega-Bot-Grant: mgrant_*`：校验归属同一 `bot_id` 的有效短期 Grant（缺失/无效/过期/已吊销/跨 Bot → `401 BOT_GRANT_INVALID`）。
- **零人类会话耦合：** 网关完全忽略 `Cookie` 请求头，不调用 Better Auth `getSession`。
- **无会话 FSL-156 委托人解析：** 直接按 `grant.userId` 查询 `user` 与 `feishu_identities` 核验账号未封禁并派生 `delegatorUsername`（飞书用户按 `fs_<userId>` 并经冲突核验；legacy 用户按 REF-10 规则派生）；账号禁用、缺失或无法映射时返回 `403 BOT_DELEGATOR_UNAVAILABLE`。
- **作用域与空路径前缀分流：**
  - `effectiveScopes` 为空或缺少路由所需作用域 → `403 BOT_SCOPE_DENIED`。
  - `requirePathPrefix: true`（Mega2 Code / CL / Traces 路由）且 `effectivePathPrefixes` 为空或未覆盖目标路径组件边界 → `403 BOT_PATH_DENIED`。
  - `requirePathPrefix: false`（`whoami` 及应用内 Docs / Channels 路由）对空 `effectivePathPrefixes` 的纯或混合 Grant 正常放行。

### 2.1 `GET /api/mega/bot/v1/whoami`（BOT-36）

- 仅接受合法双凭据（纯人类 Cookie 返回 `401 BOT_TOKEN_INVALID`），响应头强制 `Cache-Control: no-store`。
- 返回结构：`{ data: { bot: { id, slug, displayName }, delegator: { userId, username }, grant: { id, expiresAt }, effectiveScopes, effectivePathPrefixes } }`。
- 响应体与日志严禁回显 `mbot_`、`mgrant_`、`tokenHash` 或 `grantHash`，并实时反映管理员对 Bot 范围的收紧。
- 携带 Bot 双凭据访问 `/api/auth/get-session` 仍由 `HSG` 人类会话守卫拦截返回 `null`。

### 2.2 Mega2 共享代理与 Code 只读白名单 `/api/mega/bot/v1/code/[...path]`（BOT-08）

- **头剥离与断言注入（`apps/web/lib/bot-api/mega2-proxy.ts`）：** 转发至 `mega2` 前剥离客户端 `Cookie`、`Authorization`、`X-Mega-Bot-Grant` 及任意客户端伪造的 `X-Mega-Service-Assertion`，仅注入当次 60 秒 HS256 `X-Mega-Service-Assertion`；未配置 `MEGA2_BOT_ASSERTION_SECRET` 时返回 `503 BOT_UPSTREAM_UNCONFIGURED`。
- **允许的 8 条 `code:read` 白名单路由：**
  - `GET /latest-commit`、`GET /tree/commit-info`、`GET /blame`、`GET /tree/content-hash`、`GET /tree/dir-hash`、`GET /tree`、`GET /blob`
  - `POST /edit/diff-preview`
- **硬禁写入清单（发往下游前恒拒 `403 BOT_ROUTE_FORBIDDEN`）：** `create-entry`、`delete-entry`、`move-entry`、`edit/save`、`path/provision`、`..` / 编码穿越及一切非白名单方法与路径。目标 `path` 未命中 `effectivePathPrefixes` 组件边界返回 `403 BOT_PATH_DENIED`。

### 2.3 Bot CL 只读与 3 类协作写代理 `/api/mega/bot/v1/cls/[...path]`（BOT-22）

复用 `apps/web/lib/bot-api/mega2-proxy.ts`，将白名单路径映射至 `mega2` `/api/v1/cl/**`：

- **允许的 8 条 `cl:read` 白名单路由：**
  - `POST /list`、`POST /{link}/files-changed`
  - `GET /{link}/detail`、`GET /{link}/merge-box`、`GET /{link}/mui-tree`、`GET /{link}/files-list`、`GET /{link}/update-status`、`GET /{link}/commits`
- **允许的 3 条真实 `cl:collab_write` 协作写路由：**
  - `POST /{link}/comment`、`POST /{link}/title`、`POST /{link}/status`（仅放行目标状态 `draft` / `open`；传入 `closed` 或 `merged` 在代理层即拒 `403 BOT_CL_STATUS_FORBIDDEN`）
- **硬禁与延后路由（`403 BOT_ROUTE_FORBIDDEN`）：**
  - 永久禁止：`merge`、`close`、`reopen`、`update-branch`、`checks/ci`、创建 CL 及一切非 `GET`/`POST` 方法。
  - `DEFER-BOT-04`（`mega2` 已移除对应 HTTP 路由）：`labels`、`assignees`、`reviewers`、`code_review` 一律在代理层拒绝 `403 BOT_ROUTE_FORBIDDEN`。

### 2.4 Bot Traces 只读 9 端点代理 `/api/mega/bot/v1/traces/[...path]`（BOT-09）

复用 `apps/web/lib/bot-api/mega2-proxy.ts`，严格只读代理 9 条 `mega2` Traces GET 路由：

- **方法约束：** 拒绝一切非 `GET` 方法并返回 `405`（`Allow: GET`）。
- **允许的 9 条 `traces:read` 白名单路由：**
  - `GET /capabilities`
  - `GET /targets/resolve`
  - `GET /targets/{target_id}/streams`
  - `GET /streams/{stream_id}/search`
  - `GET /streams/{stream_id}/sessions`
  - `GET /streams/{stream_id}/sessions/{session_id}`
  - `GET /streams/{stream_id}/sessions/{session_id}/checkpoints`
  - `GET /streams/{stream_id}/sessions/{session_id}/checkpoints/{checkpoint_id}`
  - `GET /streams/{stream_id}/sessions/{session_id}/checkpoints/{checkpoint_id}/transcript`
- **同形 `404` 与零 transcript 日志：** 原样流式透传上游 `404` 响应（不追加存在性或权限区分文案）；代理日志仅记录 `{ botId, grantId, routeTemplate, status }` 元数据，严禁输出 transcript 正文。缺少 `traces:read` 返 `403 BOT_SCOPE_DENIED`，`effectivePathPrefixes` 为空返 `403 BOT_PATH_DENIED`。

### 2.5 Bot 文档新建与读取 `/api/mega/bot/v1/docs` & `/docs/[id]`（BOT-11）

- **`POST /api/mega/bot/v1/docs`：** 仅要求 `docs:write`（纯/混合 Grant 空 `effectivePathPrefixes` 均可调用）；在单一 PostgreSQL 事务内执行 `createDoc(..., { tx, actorBotId })` 与 `registerGrantResource(tx, { resourceType: "doc" })`，成功返回 `201`（`Cache-Control: no-store`）及含 `id`、`bodyRevision: 1`、`botWriteEpoch: 1`、`actorBotId` 的文档对象。
- **`GET /api/mega/bot/v1/docs/[id]`：** 校验 `docs:write`、当前 Grant 资源集（`mega_bot_grant_resources`）与委托人文档读权限（任一不满足返 `403`），返回正文、`bodyRevision`、`botWriteEpoch` 与 `actorBotId`。
- **`PUT /api/mega/bot/v1/docs/[id]`：** Bot 文档正文编辑端点（`BOT-23`）：
  - 必填正整数 `expectedBodyRevision`（缺失或非法返 `400`），且需同时通过 `docs:write` 作用域、Grant 资源集与委托人写 ACL（缺任一项返 `403`）。
  - 双层防覆盖围栏：写前经 `room-lock-client` 获取 `collab-server` 按 `docId` 写锁（遇活跃人类协作会话返 `409 DOC_ACTIVE_COLLAB_SESSION`，冲突锁返 `409 DOC_WRITE_LOCKED`，已配置但不可达 fail-closed 返 `503`）；PG `FOR UPDATE` 事务内执行 `SET LOCAL statement_timeout = 2000`、`expectedBodyRevision` 双列原子 CAS（过期回滚返 `409 DOC_REVISION_CONFLICT`）、`beforeCommit` 校验 `verifyRoomLock(docId, leaseId, 1500)` 及 `deadlineAt`（2500ms，任一失败回滚返 `409 DOC_WRITE_LOCK_LOST`）。
  - 无论调用方是否传入 `summary`，成功均递增 `body_revision` 与 `bot_write_epoch`、写入 `actor_bot_id` 并强制落盘带 `actor_bot_id` 的 `mega_doc_versions` 快照（返回 `200`）；成功与失败路径均在 `finally` 调用 `releaseRoomLock`（成功时透传新 `committedBotWriteEpoch` 驱逐旧分代房间）。
- **`DELETE /api/mega/bot/v1/docs/[id]`：** 永久禁止，返回 `405`（`Allow: GET, PUT`）。

### 2.6 Bot Channels 新建 `/api/mega/bot/v1/channels`（BOT-12）

- **`POST /api/mega/bot/v1/channels`：** 仅要求 `channels:write`（纯/混合 Grant 空 `effectivePathPrefixes` 均可调用；缺该作用域返 `403 BOT_SCOPE_DENIED`）。
- **频道类型限制：** 仅允许创建 `type = "public"` 或 `type = "private"` 频道；任何 `type = "dm"` 请求硬性拒绝返回 `403 BOT_DM_FORBIDDEN`。
- **单事务建频道 + 资源绑定：** 在单一 PostgreSQL 事务内调用 `members.createChannel(..., { tx })`（委托人自动成为频道管理员）与 `registerGrantResource(tx, { resourceType: "channel" })`，任一步失败整事务回滚；成功返回 `201`（`Cache-Control: no-store`）及含 `createdBy === delegatorUserId` 的频道元数据。
- **`POST /api/mega/bot/v1/channels/[id]/messages`（BOT-24）：** Bot 频道发言端点：
  - 三重门禁：要求 `channels:write`（缺则 `403 BOT_SCOPE_DENIED`）、硬禁 `dm` 频道（`403 BOT_DM_FORBIDDEN`）、核验 Grant 资源集（不在资源集返 `403`）与委托人频道访问/成员资格（非私有频道成员返 `403`）。
  - 写入 `mega_messages`（`author_id = delegatorUserId`、`actor_bot_id = bot.id`，人类发消息保持 `actor_bot_id = NULL`），落库后经既有 `collabInternalBridge.appendCollectionChild` 最佳努力推送实时提示（桥接失败不回滚已提交消息）；成功返回 `201`（`Cache-Control: no-store`）。
