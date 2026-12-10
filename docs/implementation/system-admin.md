# 系统管理员

本文记录 megaui 系统管理员与代码管理员分离后的实现约定（`docs/plan/plan-20261128-system-admin.md`）。各节由对应任务卡在其提交中补充。

## 关闭遗留身份变更入口（ADM-18）

Better Auth 的 admin 插件仍注册，但下列身份写操作在 legacy 与飞书模式都不可用。HTTP 与直接 `auth.api` 调用共用 `isClosedIdentityWriteOperation`：

- `/admin/create-user`
- `/admin/update-user`
- `/admin/set-role`
- `/admin/set-user-password`
- `/admin/ban-user`
- `/admin/unban-user`
- `/admin/impersonate-user`
- `/admin/stop-impersonating`
- `/admin/remove-user`
- `/admin/revoke-user-sessions`
- `/admin/revoke-user-session`
- `/delete-user`

HTTP 回答 `404`，响应体 `{ "error": "NOT_FOUND" }`，`Cache-Control: no-store`。直接调用在改数据库之前以 `NOT_FOUND` 拒绝。`deleteUser.enabled` 为 `false`。飞书模式原有的 request、verify、get-session、sign-out 允许列表不变。

`resolveWebActor` 读到非空 `session.impersonatedBy` 时不产生 actor，因此代登录会话不能进入系统后台。

## 登录证明与引导表（ADM-01）

迁移 `0030_system_admin_bootstrap` 增加五张表，没有 down migration：

- `system_admin_login_proof`：`method` 只允许 `feishu`、`legacy_verified`、`oauth_verified`，`user_id` 级联删除，并有 `(email_normalized, user_id)` 索引。
- `system_admin_bootstrap`：`email_normalized` 主键，`consumed_at` 与 `consumed_user_id` 可空。
- `system_admin_bootstrap_seal`：只允许 `id = 1`。
- `system_admin_session`：`session_id` 主键，级联删除对应 `session`。
- `system_admin_email_token`：以 token hash 为主键，含过期时间和可空的 `consumed_at`。

开工时 journal 末项已是 `0029_issue_public_id`，所以本卡不用计划初稿里的 `0029`。

## 审计与操作表（ADM-17）

迁移 `0031_system_admin_audit` 增加 `system_admin_audit` 与 `system_admin_operation`。审计表没有 `recovery_json`。操作表的 `recovery_json` 和 `result_json` 不进入审计列表。两张表都有 `(created_at, id)` 索引。

## 飞书登录证明（ADM-19）

飞书验证码消费事务把本次邮箱交回调用方。会话标记写入成功后，`apps/web/lib/auth.ts` 注入的回调调用 `recordFeishuLoginProof`：

- 邮箱与本地 `user.email` 按 `lower(email COLLATE "C")` 相同，且是 ASCII 邮箱时，插入一行 `method = feishu` 的证明。重复登录再插入一行，不修改 `user.role`。
- 同一身份的本次邮箱与本地邮箱不同时，不写新证明，并删除该用户已有的飞书证明。
- 代登录会话不写证明。
- 只有当时 `role = system_admin` 才写 `system_admin_session`。凭证写入失败则回滚这次证明、删除刚建会话并返回 503。

## 拦住未证明的邮箱关联（ADM-33）

`trustedProviders` 为空。GitHub 不再把每个资料都标成邮箱已验证；只有资料明确给出 `email_verified` 或 `emailVerified` 为 true 时才这样标记。Google 和 GitHub 都不会因为在可信列表里而关联到已有用户。

## legacy 与 Google 会话凭证（ADM-35）

`POST /api/mega/system-admin/verify-email/request` 只给当前会话用户自己的邮箱发信，每分钟最多一次。`consume` 只接受服务端保存的 token hash，15 分钟内有效，并用 `consumed_at` 防止重放。消费成功时写入 `legacy_verified` 并创建新会话；只有当时 `role = system_admin` 才给这个新会话写凭证。旧会话不会补发凭证。

Google 登录在会话创建后写入 `oauth_verified`，并且只在资料对应的本地邮箱已验证、且当时已是系统管理员时签发凭证。GitHub 不写证明、不签发凭证。首次升权后的签发仍由 `ADM-36` 负责。

## 引导名单的 seal（ADM-31）

`MEGAUI_SYSTEM_ADMIN_EMAILS` 由 `parseSystemAdminEmails` 解析。未提供名单时启动不写库。还没有消费时，非法名单使启动失败，错误只有 `SYSTEM_ADMIN_BOOTSTRAP_LIST_INVALID`。第一次合法名单在一个事务里写入 pending 和 `id=1` 的 seal。已有 seal 且尚无消费时，合法名单替换未消费的 pending。已有消费后变量被忽略。本卡不授予角色，也不消费 proof。

## 按证明一次性引导（ADM-02）

飞书登录在证明写入后、同一事务里消费匹配的 pending。邮箱必须与本地用户按 `lower(email COLLATE "C")` 相同，且这个邮箱只对应一个用户。多人命中写 `rejected` 审计，不改角色。消费成功把该用户设为 `system_admin`，写一条 `bootstrap.grant` 成功审计，并给本次飞书会话补上凭证。两个并发消费只会提交一次。

`scripts/system-admin-replace-bootstrap.mjs` 用 `MEGAUI_BOOTSTRAP_REPLACE_TOKEN` 做常量时间比较。token 不对时不改角色。`from` 必须仍持有未补偿的 `bootstrap.grant`，`to` 必须已有和当前邮箱一致的证明。不能把有效管理员人数降到 0。同一个 `operationId` 重放不第二次改角色。

## legacy 与 Google 的引导接线（ADM-36）

legacy 邮箱 token 消费成功后，同一请求里按「proof → 消费 → 重读角色 → 本次新会话凭证」执行。Google 登录回调做同样的事。GitHub 不调用消费。已经是 `system_admin` 的凭证仍由 `ADM-35` 在消费前签发，不重复插入。消费没有授予角色时不插入凭证。凭证写入失败会回滚这次消费和角色变更，并删除本次新会话，HTTP 503。

启动扫描只消费已有的 `legacy_verified` 和 `oauth_verified` 证明，不消费飞书历史证明，也不签发凭证。

## 系统门与 me（ADM-03）

`GET /api/mega/system-admin/me` 由正式 catch-all 分发。已登录非管理员得到 200 和 `systemAdmin=false`。角色是 `system_admin` 但当前会话没有凭证时返回 `systemAdminCredential=missing`。`role` 为 `admin`、`user` 或 `null` 都不是系统管理员。mega2 明确否定时 `mega2CodeAdmin=false`；探测不可用时省略该字段并返回 `mega2CodeAdminStatus=unavailable`，HTTP 仍是 200。响应不含 cookie 或上游 secret。

`requireSystemAdmin` 先分辨会话：没有 cookie 是 401，代登录、角色不符、无凭证或有效禁用是 403，会话库或数据库失败是 503，并且不会授予。升权前的旧会话没有凭证，因此被拒绝。

## 上游错误映射（ADM-34）

`MEGA_ERROR_CODES` 增加本计划使用的稳定 code：`LAST_SYSTEM_ADMIN`、`OPERATION_MISMATCH`、`IN_PROGRESS`、`UNKNOWN_OUTCOME`、`UPSTREAM_NO_CHANGE`、`UPSTREAM_UNKNOWN`、`MEGA2_CODE_ADMIN_REQUIRED`、`CODE_ADMIN_API_UNAVAILABLE`、`MEGA2_CODE_ADMIN_UNAVAILABLE`。超时、网络失败和上游 5xx 抛 `MegaUpstreamUnknownError`，统一映射为 HTTP 504，而不是 500。中英文 `messageKey` 成对。

## 授予和撤销系统角色（ADM-04）

`POST /api/mega/system-admin/users/{userId}/role` 的 body 只能是 `{ role, operationId }`。授予没有合格证明的用户返回 404，不会创建用户。撤销不看 proof，但最后一名有效管理员不能被撤销：角色不变，提交 `rejected` / `LAST_SYSTEM_ADMIN` 审计，返回 409。成功时同一事务提交角色和 success 审计。撤销删除目标全部系统管理员凭证。授予不给已有会话签发凭证。同一个 `operationId` 重放不第二次改角色。锁后操作者不再是有效系统管理员时返回 403。

## 禁用和解禁（ADM-21）

`POST /api/mega/system-admin/users/{userId}/ban` 不要求登录证明。禁用设置 `banned=true` 和空 `ban_expires`，删除该用户全部 `session` 和系统管理员凭证，并写 success 审计。禁用最后一名有效系统管理员时，用户和会话都不改，提交 rejected 审计，返回 409。解禁清空三个禁用字段，不恢复被删会话。

新会话创建和禁用使用同一把 advisory lock，锁内拒绝仍有效的禁用。旧 cookie 的 mega2 会话投影为 `null`。解禁后必须重新登录。

## 用户列表（ADM-05）

`GET /api/mega/system-admin/users` 只列出已有用户，按 `id` 稳定分页，默认 50，最大 100。没有邮箱新建入口。`/{lang}/workspace/admin/users` 把角色和禁用提交到 `ADM-04`、`ADM-21` 的路径，并展示 404、409、403。非管理员直接打开页面得到 403，列表请求数为 0。

可选 `q`（trim 后至多 200 字符）按姓名、邮箱、用户 ID 或 `fs_<id>` 做不区分大小写的子串过滤，`%`、`_`、`\` 按字面匹配；`limit` 与 `after` 游标语义不变。每行保留原有字段，另加 `feishuBound`（是否有 `feishu_identities` 绑定）与 `mega2Principal`：有飞书绑定或处于飞书模式时为 `fs_<id>`，否则按 `deriveMega2Actor` 推导，推导不出为 `null`。页面提供搜索、上一页 / 下一页、可一键复制的身份徽标，以及按用户打开的「管理 Git 凭据」面板。这个查询同时驱动代码管理员与访问控制页的用户选择器。

## 按用户管理 Mega2 凭据

以下路由都先过 `requireSystemCodeAdmin`，用本地用户 ID 寻址，由服务端解析 Mega2 身份，不接受客户端给出的身份：

- `GET /api/mega/system-admin/users/{userId}/credentials` 返回 `{ userId, principal, tokens, sshKeys }`，令牌只含掩码与 `expiresAt`。
- `DELETE …/users/{userId}/tokens/{tokenId}` 与 `DELETE …/users/{userId}/ssh/{keyId}`：id 必须是十进制整数，否则 400 且不打 mega2；分别写 `mega2.user.token.revoke`、`mega2.user.ssh.revoke` 审计。`deleted=false` 记 rejected。
- `POST …/users/{userId}/credentials/revoke-all` 与禁用流程相同，优先使用 `MEGA2_INTERNAL_ADMIN_BEARER`，写 `mega2.user.credentials.revoke_all` 审计；未完成时先审计再返回错误（mega2 拒绝为 403 / 409，无响应为 504）。

列表与单条删除只转发操作者 Cookie。未知用户 404，推导不出身份 400。

## 审计列表（ADM-06）

`GET /api/mega/system-admin/audit` 按 `created_at desc, id desc` 分页，使用 `beforeCreatedAt` 与 `beforeId` 游标。时间戳相同时不重复、不漏行。只返回 id、actor、action、target_ref、result、reason_code、request_id、created_at，不返回 recovery_json。页面区分 success、rejected、upstream_failed、unknown。非管理员 403。

## Code README 的系统管理员写入（ADM-07）

`PUT /api/mega/admin/code-readme` 不再调用 mega2 做写入授权。只有系统管理员可以保存或清空。只有代码角色或两者都没有得到 403，未登录得到 401。403 不写 `mega_site_settings`，只提交 rejected 审计。

保存或清空与 success 审计在同一事务提交。审计失败时内容回滚。审计不保存 markdown。GET 仍对普通登录用户可用。旧编辑页在 `ADM-32` 前仍可能按 mega2 `admin/me` 显示表单，但保存会得到 403。

## 后台入口（ADM-20）

工作区壳层只在 `me.systemAdmin` 为 true 时显示系统管理链接。mega2 探测不可用不会隐藏这个入口。直接打开 `/{lang}/workspace/admin` 时，非管理员得到 403。系统管理员看到空的概览壳，本卡不加载队列或 Orion。隔离 Playwright 配置不读取仓库 `.env`。

## 代码管理员名单（ADM-08）

`GET /api/mega/system-admin/code-admins` 先过系统门，再探测一次 mega2 `admin/me`，最后调用 `GET /api/v1/admin/list`。成功恰好 2 次 GET。明确非代码管理员返回 403 `MEGA2_CODE_ADMIN_REQUIRED`，探测超时、5xx 或坏包返回 503（`CODE_ADMIN_API_UNAVAILABLE`），业务 list 都不调用。legacy 和 OAuth 会话的代码域返回 `MEGA2_CODE_ADMIN_UNAVAILABLE`，飞书主体为 `fs_<user id>`。

响应为 `{ admins, adminEntries }`：`admins` 原样保留，`adminEntries` 用一次查询把每个身份解析为 `{ principal, userId, displayName, email }`；只有恰好一名本地用户推导出该身份时才解析，否则各字段为 `null`，避免张冠李戴。页面列出姓名、邮箱与身份，通过用户选择器添加根管理员，二次确认后移除，最后一名根管理员不可移除。代码门拒绝或 mega2 不可达时，服务端组件渲染提示而不是 500；其它错误照常抛出。

## Cedar 访问控制（取代 mega_group）

`mega_group` 运行时 API 已退役：ADM-09、ADM-22、ADM-10、ADM-23、ADM-11、ADM-24 的 BFF 路由、适配器、页面与测试都已移除（历史迁移保留在 mega2）。用户组与目录权限的唯一事实源是 mega2 的 `/.mega_cedar.json`，由 `apps/web/lib/adapter/mega2/cedar-admin.ts` 对接 `/api/v1/admin/cedar*`（只转发操作者 Cookie）。

BFF 路由均先过 `requireSystemCodeAdmin`，再校验输入（组名为字母、数字、`.`、`_`、`-`，至多 64 位；身份不能为空、含空白或引号，也不能是 `__anonymous__`；目录必须以 `/` 开头并规范化），校验失败不打 Cedar 接口：

- `GET /api/mega/system-admin/cedar`：快照（`revision`、`enforcement`、`dirty`、`rootAdmins`、`users`、`userGroups`、`repos`）加 `resolvedUsers`（规则同代码管理员名单）。
- `POST …/cedar/root-admins`（`userId` 或 `principal` 二选一）、`DELETE …/cedar/root-admins/{username}`。
- `PUT …/cedar/groups/{name}`（`parents`、`members`，按成员全量覆盖）、`DELETE …/cedar/groups/{name}`。
- `PUT …/cedar/repos`（`path`、`isPrivate`、`admins`、`maintainers`、`readers`）、`DELETE …/cedar/repos`（`path` 可放在查询串或 JSON body；根规则 `/` 本地拒绝）。

每个变更都可携带 `expectedRevision`，页面总是带上；版本过期由 mega2 返回 409。mega2 的 409（移除最后一名根管理员、组仍被引用、版本过期）映射为 `MEGA2_CEDAR_CONFLICT`，400 / 422 映射为 `MEGA2_CEDAR_REJECTED`，响应消息在本地化摘要后保留 mega2 的原因；503 映射为 `MEGA2_UNAVAILABLE`。每次变更尝试写一行 `mega2.cedar.*` 审计：成功 `success`，mega2 拒绝 `rejected`，不可用或失败 `upstream_failed`；审计写入失败只记稳定日志键，不改变响应。

`/{lang}/workspace/admin/groups` 显示执行模式、`dirty` 警告与版本，分「Cedar 用户组」与「目录权限」两个标签页。

## 列出通知事件类型（ADM-25）

`GET /api/v1/admin/notification-event-types` 只读列出。系统门失败时请求数为 0，代码门失败时业务 GET 数为 0。渲染 code、category、description、system_required、default_enabled。页面没有保存按钮。

## 更新已有通知事件类型（ADM-12）

`PUT /api/v1/admin/notification-event-types/{code}` 只更新已存在的 code。code 不在列表中时 404，PUT 数为 0。category 和 description trim 后为空则 400，不打 mega2。成功前保存旧的四个字段到 recovery_json，补偿用新 operationId PUT 回去。审计只存 code 和两个布尔值，不存 description。未知结果不自动重放。

## 查看 push queue（ADM-13）

`GET /api/v1/push-queue/snapshot` 与 `/metrics` 只读。成功时 1 次探测加 2 次业务 GET。任一业务读取失败时不保留另一个的旧页面状态。代码门失败时业务 GET 数为 0。页面没有 pause、resume、clear 或 cancel。

## 暂停和恢复 push queue（ADM-26）

`POST /api/v1/push-queue/pause` 与 `/resume`。操作前读取队列是否已经暂停。原本已暂停时，pause 不发反向 resume。原本在运行时，pause 的补偿才是 resume。resume 只在操作前确实是暂停时才把补偿定为 pause。确认文案写明这是全局动作，服务端不信任确认字段。非代码管理员业务 POST 数为 0。未知结果不自动再发。

## 解除 hard stop（ADM-27）

`POST /api/v1/push-queue/clear-hard-stop`。确认文案写明动作不可自动撤销。成功写 success 审计。非代码管理员 POST 数为 0。未知结果不自动重放。没有反向 API，已解除的 hard stop 保持解除。

## 取消一条 Queued 记录（ADM-14）

`POST /api/v1/push-queue/cancel/{id}`。BFF 路径为 `POST /api/mega/system-admin/push-queue/cancel/{id}`（也接受 `…/push-queue/{id}/cancel`）；此前的匹配器要求五段路径，任何调用都无法命中。id 不是十进制整数时 400，不打 mega2。404 与 400 都写 failed 审计，不写 success。非代码管理员 POST 数为 0。确认文案包含 id，并写明不能恢复。未知结果不自动再取消。

## 按 id 读取 Orion 任务（ADM-15）

`GET /v1/tasks/{task_id}` 的系统管理员 BFF。未配置时 503，JWT 签发数为 0。非系统管理员 403，`getTask` 调用数为 0，且不调用 `authorizeClRead`。系统管理员读取使用 `task.read`。响应不含 Authorization 或 secret。

## 跟随 Orion 日志（ADM-28）

BFF 转发 `GET /v1/attempts/{attempt_id}/logs`，使用 `log.read`。未配置或非系统管理员时签发数为 0。`after` 原样转发。客户端断开时中止上游。流建立后角色被撤销时，20 秒内中止上游，即使浏览器 cookie 还在。响应不含 service JWT。不把日志写入审计或磁盘。

## 创建 Orion 任务（ADM-16）

`POST /v1/tasks` 创建 Orion 任务。请求体多一个字段、空 targets 或环境 id 不匹配时 400，JWT 签发数为 0。第一次发送的 `Idempotency-Key` 等于 operationId。同一 id 的成功重放不第二次 POST。超时记 `unknown`，返回 504，页面不自动再创建。普通 CL trigger 路由仍走 `authorizeClWrite`。

## 重试 Orion 任务（ADM-29）

`POST /v1/tasks/{task_id}/retry`。非法 task id 返回 400，签发数为 0。明确 4xx 写 failed 审计。超时写 unknown 并返回 504，不自动再重试。成功审计只记录 task id 和动作。普通 CL retry 路由仍走 `authorizeTaskAccess` 的写授权。

## Bot 审计表防物理删除与 GC-15 运行角色授权例外（BOT-31）

为保证 Bot、Token 与 Grant 归因及审计链不可断链，迁移 `0034_bot_delete_triggers.sql`（纯触发器前滚迁移，不硬编码任何部署角色名）在 PostgreSQL 层追加：

- `mega_bots`、`mega_bot_tokens`、`mega_bot_grants`：`BEFORE DELETE` 与 `BEFORE TRUNCATE` 触发器，无条件拒绝物理删除与清空（仅允许软停用与写 `revoked_at`）。
- `mega_bot_grant_resources`：`BEFORE TRUNCATE` 触发器，拒绝清空（物理删除由部署侧按表授权禁止）。

遵循 [飞书登录实现说明 › 数据库角色](./feishu-login.md#数据库角色) 的 GC-15 部署级非 owner 运行角色模型，运维为 Web 运行角色授权时对上述 4 张 Bot 表**仅授 `SELECT` / `INSERT` / `UPDATE`，不授 `DELETE` / `TRUNCATE`**。非表所有者运行角色无法执行 `ALTER TABLE mega_bots DISABLE TRIGGER ALL`；`assertRuntimeRoleScope` 启动强拒绝仅在飞书模式 `NODE_ENV=production` 下生效，`legacy` / 自托管部署须由运维按上述规范配置非 owner 运行角色。

### Bot 生命周期管理 BFF 与审计事件（BOT-04）

系统管理员后台通过纯人类 Cookie 会话与 `requireSystemAdmin` 守卫暴露以下 Bot 管理路由（任意携带 `Authorization`、`X-Mega-Bot-Grant` 或 `X-Mega-Service-Assertion` 非人类凭据头的请求均直接返回 `401`；非系统管理员登录用户返回 `403`）：

- `GET /api/mega/system-admin/bots`：返回脱敏 Bot 列表（按创建时间倒序，不含任何密钥字段）。
- `POST /api/mega/system-admin/bots`：注册新 Bot（`slug` 严格遵循 `^[a-z0-9][a-z0-9._-]{1,62}$`、6 类首期 scope 白名单与规范路径前缀），写入 `system_admin_audit` 事件 `bot.created`。
- `PATCH /api/mega/system-admin/bots/:id`：更新 Bot 名称、描述、允许作用域与路径前缀（既有 Grant 保留，运行时按 `grant ∩ bot` 实时收紧），写入审计事件 `bot.updated`。
- `POST /api/mega/system-admin/bots/:id/deactivate`：单事务软停用 Bot 并级联吊销该 Bot 全部未吊销 Token 与 Grant，写入审计事件 `bot.deactivated`。
- `POST /api/mega/system-admin/bots/:id/reactivate`：恢复 Bot 为 `active`（不复活历史已吊销凭据），写入审计事件 `bot.reactivated`。

### Bot Token 2 槽轮换与零明文审计（BOT-27）

- `GET /api/mega/system-admin/bots/:id/tokens`：返回该 Bot 的脱敏 Token 元数据列表（仅含 `id`、`label`、`tokenPrefix`、`lastUsedAt`、`revokedAt`、`createdAt`，绝不包含 `tokenHash` 与 `mbot_` 明文）。
- `POST /api/mega/system-admin/bots/:id/tokens`：通过 PG `pg_advisory_xact_lock` 保证每 Bot 至多 2 个未吊销活跃槽位（满 2 槽返回 `409 BOT_TOKEN_LIMIT_REACHED`，停用 Bot 返回 `409 BOT_DISABLED`）；签发当次响应一次性返回 `plaintextToken`（`mbot_*`）并强制携带响应头 `Cache-Control: no-store`，同时写入审计事件 `bot.token.issued`（`target_ref = "<botId>:<tokenId>"`，审计与日志严禁出现 `mbot_` 明文或 SHA-256 `tokenHash`）。
- `POST /api/mega/system-admin/bots/:id/tokens/:tokenId/revoke`：立即写入 `revoked_at` 释放活跃槽位，写入审计事件 `bot.token.revoked`。
