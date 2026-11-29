# megaui 系统管理后台计划（2026-11-28）

## 文档职责

本文规划 megaui 自己的系统管理后台。它把「谁可以管理系统」从 mega2 的代码管理员组里拆出来，并给系统管理员一组只经 BFF 访问的管理页面。

本文只规划任务，不宣称实现完成。落地时每个任务都必须先刷新源码锚点，再按任务卡验收。

### 适用范围

- megaui 模块与路由：`apps/web/app/[lang]/workspace/admin/`、`apps/web/app/[lang]/workspace/settings/`、`apps/web/lib/system-admin/`、`apps/web/lib/adapter/`、`apps/web/instrumentation.ts`
- 接口与数据：`/api/mega/system-admin/**`、`PUT /api/mega/admin/code-readme` 的授权变更、登录证明、引导、审计和操作表、`MEGAUI_SYSTEM_ADMIN_EMAILS`
- 测试、文档与发布：对应 Vitest 契约/迁移测试、隔离的 Playwright 配置、`docs/implementation/system-admin.md`、`docs/configuration.md`、`env.example`、`.env.test.example`。每张代码卡按 G-07 独立双仓发布。`ADM-18` 与 `ADM-07` 为 minor，迁移卡为 patch，不可逆上游副作用的卡为 `forward-only`

### 非目标

- 不把 `system_admin` 加进 Better Auth `adminRoles`，不把 `/admin/*` 加入飞书登录 allowlist，不调用 Better Auth 的 admin HTTP/API。
- 不创建用户、不邀请、不开放注册，也不按尚未登录的邮箱直接建号。
- 不增加 `user` / `system_admin` 以外的角色，不做自定义权限矩阵。
- 不修改 mega2 `.mega_cedar.json`，不在 megaui 保存第二份代码管理员名单。
- 不实现 bot 安装与 bot token。
- 不实现 orion image、presign、VM、terminal、scheduler。
- 不调用当前 orion2 没有的路由：任务列表、取消任务、attempt targets、worker 状态列表。megaui client 里已有对应函数，但 `../orion2` `bf47e308f5b25056ccf6f526793dfc01976f08b6` 的 `router()` 没有这些路径。
- 不启用 G-12。2026-11-28 用户只要求编写、评审并提交本计划，没有给出「末尾只发布一次」的指令。

### 成功定义

- 部署可以用邮箱把持有合格登录证明的用户一次性提升为系统管理员。未验证注册、GitHub 关联改写 `email_verified`、飞书换邮箱后的旧证明，都不能授予。
- 系统管理员可以授予有证明的用户，也可以撤销或禁用已有用户。撤销和禁用不要求对方仍有证明。不能移除最后一名有效系统管理员。
- 代码域页面仍然要求当前会话通过 mega2 `GET /api/v1/admin/me`。只有系统管理员、但不是代码管理员时，这些写请求不会发往 mega2。
- Code README 的写权限改为系统管理员。普通成员的 CL checks 授权不变。
- Orion 页面只包已存在的创建、按 id 读取、重试和日志 SSE。
- 全部非延后卡 `Lifecycle=done` 且 `Acceptance=complete`，Review log 为 `PASS`，每张代码卡完成自己的双仓发布。

## 事实基线

> 所有行号和源码锚点必须在开工当天刷新。过期锚点只能作为历史线索。核对日期：2026-11-28。

| 类别 | 当前事实 | 证据 |
|---|---|---|
| 页面与路由 | 工作区没有 `/admin`。设置页把 `code-readme` 放在 `ADMIN_SETTINGS_SECTIONS`。壳层只有设置链接 | `apps/web/app/[lang]/workspace/settings/settings-section.ts:12`；`apps/web/app/[lang]/workspace/workspace-shell-client.tsx:327` |
| BFF 与适配器 | Code README 的 PUT 调用 `requireMega2Admin`。管理员判断只转发 cookie 到 `GET /api/v1/admin/me`，401/403 视为非代码管理员 | `apps/web/lib/adapter/handlers/site-settings.ts:39-45`；`apps/web/lib/adapter/mega2/admin.ts:12-47` |
| 会话 | `resolveWebActor` 只产出 `legacy` 或 `feishu`。飞书模式不读 cookie cache | `apps/web/lib/enterprise-session.ts:145-168` |
| 数据与迁移 | `user.role` / `banned` / `ban_reason` / `ban_expires` 已存在。journal 末项是 `0028_issue_workflow_status`（idx 28）。`feishu_login_sessions.session_id` 级联删除 | `packages/database/src/schema/auth/user.ts:42-46`；`packages/database/drizzle/meta/_journal.json` idx 28；`packages/database/drizzle/0019_mature_ozymandias.sql:6` |
| 认证插件 | Better Auth `adminRoles` 只有 `admin`。`user.deleteUser.enabled` 为 true。legacy 模式的 `allowedAuthOperations()` 返回 undefined，因此 `/api/auth/admin/*` 仍可达。飞书模式只允许四条操作。mega2 投影把 `banned` 写成常量 `false` | `packages/auth/src/create-auth.ts:180-182`、`:282-284`；`apps/web/middlewares/auth.ts:97-104`；`apps/web/lib/mega2-session.ts:99` |
| Orion client | client 有 list/cancel/targets/worker status，但本计划不调用它们 | `packages/engine/src/services/orion2/client.ts:327`、`:447`、`:463`、`:484`、`:510` |
| Orion server | 已注册路由只有 health、ready、`POST /v1/tasks`、`GET /v1/tasks/{task_id}`、`POST /v1/tasks/{task_id}/retry`、`GET /v1/attempts/{attempt_id}/logs`、`GET /v1/workers`（WebSocket） | `../orion2@bf47e308f5b25056ccf6f526793dfc01976f08b6` `crates/orion-server/src/http.rs:240-247` |
| mega2 代码域 | 这些路由只挂在 review 的完整 `routers()`。trunk 的 `storage_only_routers()` 不含 admin、group、push-queue。`GET /admin/me` 的 200 且 `is_admin=false` 是明确的非代码管理员 | `../mega2@7f4e820285ad2c67b6b2aeba0dfdd734b84c51e4` `src/api/api_router.rs:45-97` |
| 配置与环境 | 构建期 `envSchema` 不包含系统管理员邮箱。未知业务键不是这个 schema 的拒绝对象 | `apps/web/lib/env.ts:9-22` |
| CI 与发布面 | megaui 无独立产品版本。mega2 `[package].version` 为 `0.44.0` | `../mega2@7f4e820285ad2c67b6b2aeba0dfdd734b84c51e4` `Cargo.toml:3` |
| 工作区 | 2026-11-28 04:23 UTC，`main` 为 `956993339fc58c25bfc9efa50a87401d8c477365`，含与本计划无关的 code/docs WIP。提交时不得混入 | `libra status --short --branch` |

### 当前缺口

| ID | 缺口 | 影响 | 证据 | 计划动作 |
|---|---|---|---|---|
| GAP-01 | 没有 megaui 系统角色门，Code README 写权限等于 mega2 代码管理员 | 代码管理员被当成整个系统的管理员 | `site-settings.ts:45` | `ADM-03`、`ADM-07` |
| GAP-02 | 没有合格登录证明，也没有一次性邮箱引导 | 不能把最高权限只给已证明的登录者 | 无 login proof 表 | `ADM-01`、`ADM-19`、`ADM-02`、`ADM-04` |
| GAP-05 | legacy 仍能通过 Better Auth admin 插件改角色、禁用、删除和代登录 | 系统门和最后管理员保护可以被绕过 | `create-auth.ts:180`；`middlewares/auth.ts:97-104` | `ADM-18` |
| GAP-03 | mega2 已有的代码域管理 API 没有 megaui 页面，也没有「系统管理员且代码管理员」双门 | 操作要么没有入口，要么可能被错误地只按一种身份放行 | mega2 三个 router | `ADM-08` 至 `ADM-14` |
| GAP-04 | Orion 管理面没有 BFF。client 的部分函数没有对应 server 路由 | 直接接 client 会得到 404，或让普通 CL 读者被抬成运维者 | orion `http.rs:240-247` | `ADM-15`、`ADM-16`；其余见 `DEFER-ADM-01` |

## 与其它计划的关系

| 计划/文档 | 关系 | 本计划处理 |
|---|---|---|
| `plan-status.md` 与 `docs/plan/README.md` | 成稿登记是 `DEP-ADM-01` 的一部分 | 评审 `PASS` 后的入库提交必须同时包含本计划、总表中的本计划行、目录索引中的本计划行，并用 `libra diff --cached --name-only` 证明没有其它路径。当前工作区里这两份索引含无关 WIP，不能混入 |
| `plan-20261118.md` | 已收口的飞书登录事实 | 不放宽四条 allowlist |
| `plan-20261126-docs-editor-input-backlinks.md` | 并行计划，与本计划共享迁移 journal 和三份记账文件 | 不改它的任务。发布窗口由 `DEP-ADM-06` 约束 |
| `docs/implementation/code-readme-settings.md` | 现用 mega2 admin | `ADM-07` 改授权 |
| `AGENTS.md` | 工程约束 | 沿用本仓编号，不启用 G-12 |
| `../mega2` | review 形态的管理 API 与版本面 | 只消费 pin 上 review router 已有的路径 |
| `../orion2` | 四条已注册业务路由 | 不改 orion2，不发送 `source` |

## 评审结论与修订记录

| 维度 | 结论 | 修订动作 |
|---|---|---|
| 安全性 | Codex R1 P0：用户行存在不等于登录或邮箱所有权；legacy admin 插件能绕过系统门 | `ADR-ADM-02`、`ADR-ADM-05`，新增 `ADM-18`、`ADM-19` |
| 功能正确性 | R1 P1：seal 规则冲突，拒绝审计会被回滚，上游结果未知被写成可重试 500 | 状态表、`ADR-ADM-03`、`ADR-ADM-06` |
| 任务卡粒度 | R1 P1：原 16 张卡多轴且计数不实 | 原号保留主轴，按 G-09 追加 `ADM-17` 至 `ADM-30` |
| 可行性 | Orion 路径选择保留；创建体去掉 server 不接受的 `source` | `ADR-ADM-04` |
| 发布 | 独立双仓发布保留。没有反向 API 的卡改为 `forward-only`。最后一张产品卡之后由 `ADM-30` 只做证据收口 | 里程碑与 `ADM-30` |

### 修订历史

| 时间 | 触发 | 变更内容 | 原卡 → 新卡 | 受影响的引用 |
|---|---|---|---|---|
| 2026-11-28 04:23:04 UTC | 成稿 | 初稿 16 张卡 | 无 → `ADM-01`…`ADM-16` | 初稿各表 |
| 2026-11-28 04:52:20 UTC | Codex R1 `FAIL` | 收紧登录证明与 legacy 入口；拆开角色/禁用、队列控制、Orion 读写；冻结 seal 状态表、双门调用次数和操作幂等 | `ADM-04` 保留角色轴，禁用拆为 `ADM-21`；`ADM-10` 保留更新，创建/删除拆为 `ADM-22`/`ADM-23`；`ADM-14` 保留 cancel，pause/resume 与 clear-hard-stop 拆为 `ADM-26`/`ADM-27`；`ADM-15` 保留按 id 读取，日志拆为 `ADM-28`；`ADM-16` 保留创建，重试拆为 `ADM-29`；另增 `ADM-17`、`ADM-18`、`ADM-19`、`ADM-20`、`ADM-24`、`ADM-25`、`ADM-30` | 实施顺序、依赖表、粒度审计表、追溯表、测试矩阵、里程碑、Review log |
| 2026-11-28 05:05:00 UTC | Codex R2 `FAIL` | 飞书证明绑定本次验证邮箱；补偿改为带 token 的脚本；登录成功后立即消费；admin 插件写路径全部拒绝；互撤改为 403；操作 id 绑定指纹；i64 用十进制字符串；README 改为 forward-only；验证命令改到真实测试文件；`ADM-18` 改为 minor；`ADM-30` 改为 release | 无新卡 | ADR-ADM-02、ADR-ADM-05、ADR-ADM-06、ADM-02、ADM-04、ADM-07、ADM-10、ADM-16、ADM-17、ADM-18、ADM-19、ADM-26、ADM-29、ADM-30 |
| 2026-11-28 05:10:00 UTC | Codex R3 `FAIL` | GitHub 不写 proof；飞书旧 proof 失效；seal 状态表归 `ADM-31`；禁用不要求 proof；README 页面拆为 `ADM-32` | `ADM-02` 拆出 seal 为 `ADM-31`；`ADM-07` 拆出页面为 `ADM-32` | 实施顺序、粒度审计表、追溯表、Review log |
| 2026-11-28 05:15:00 UTC | Codex R4 `FAIL` | GitHub 关联与 `legacy_verified` 的污染改由 `ADM-33` 关闭；撤销不看 proof；替换和消费共锁；operation 增加 `result_json` | `ADM-19` 拆出 `ADM-33` | ADR-ADM-02、ADR-ADM-06、ADM-02、ADM-04、ADM-07、ADM-17、ADM-19、ADM-33 |
| 2026-11-28 05:20:00 UTC | Codex R5 `FAIL` | 升权前旧会话和 GitHub 历史关联不能进入后台；Google 移出可信列表；legacy/OAuth 正向证明归 `ADM-33`；新增会话级系统管理员凭证；错误映射拆为 `ADM-34` | `ADM-22` 拆出 `ADM-34` | ADR-ADM-08、ADM-01、ADM-03、ADM-31、ADM-33、ADM-34 |
| 2026-11-28 05:25:00 UTC | Codex R6 `FAIL` | 凭证只在 role=system_admin 时签发；飞书签发归 ADM-19；GitHub 历史关联归 ADM-31 且 forward-only；legacy 代码主体改为 usr_<id>；ADM-34 提前到 ADM-03 后；result_json 增加 http_status/error_code；ADM-02 触发 T-1 | 无新卡 | ADR-ADM-08、ADR-ADM-09、ADM-01、ADM-02、ADM-03、ADM-04、ADM-17、ADM-19、ADM-31、ADM-33、ADM-34 |
| 2026-11-28 05:35:00 UTC | R7–R9 双评审 `FAIL` | 代码域改为只接受飞书主体；不删除 GitHub 关联；GitHub 不写或消费 proof，也不签发凭证；legacy/OAuth 会话签发拆为 `ADM-35`；`ADM-02` 不验收后续 `me`；各卡写集与规模同步修正 | `ADM-33` 拆出 `ADM-35`；`ADM-07` 拆出 `ADM-32`；`ADM-22` 拆出 `ADM-34` | ADR-ADM-02、ADR-ADM-08、ADR-ADM-09、实施顺序、粒度审计表、追溯表、Review log |
| 2026-11-28 13:05:51 UTC | R10 双评审 `FAIL` | GitHub 条款统一为不写 proof、不消费、不签发；legacy 与 Google 的消费接线从 `ADM-02` 拆出；`ADM-35` 规模与写集对齐；新增与并行计划发布窗口互斥的 `DEP-ADM-06` | `ADM-02` 拆出 `ADM-36` | 实施顺序、依赖登记表、粒度审计表、追溯表、Review log |
| 2026-11-29 00:52:11 UTC | R11 双评审 `FAIL` | `packages/auth` 不导入 `apps/web`；登录后的 proof、消费和凭证签发改由 `apps/web/lib/auth.ts` 注入回调；`ADM-36` 同时覆盖 Google 登录和 legacy 邮箱验证后的即时消费 | 无新卡 | ADR-ADM-10、ADM-02、ADM-35、ADM-36、粒度审计表、追溯表 |
| 2026-11-29 08:16:00 UTC | R12 双评审 `FAIL` | legacy / Google 在消费成功后于同一事务重读角色并为本次新会话签发凭证；凭证失败则回滚消费；`ADM-03` 依赖改为 `ADM-36`；Phase 0 与 M0 退出条件包含 `ADM-36`；补齐 `ADM-35` 规模、追溯表与 ADR-ADM-10 的 `Revisit when` | 无新卡 | ADR-ADM-10、ADM-35、ADM-36、ADM-03、Phase 0、M0、粒度审计表、追溯表、Review log、`docs/plan/README.md`、`plan-status.md` |

## 已决议设计决策

实现时若需偏离本节，必须先修改计划并说明原因。

### ADR-ADM-01: 两套身份

- **Status:** Accepted
- **Decision:** 只有数据库里精确的 `user.role = system_admin` 且当前会话有 `system_admin_session` 凭证，才是系统管理员。`null`、`user`、Better Auth 的 `admin` 都不是。代码域在系统门之后仍调用 `requireMega2Admin`。两个结果分开返回。代登录会话不能充当其中任何一个。
- **Revisit when:** 需要第三种角色时。

### ADR-ADM-02: 邮箱引导只消费一次，且只消费合格登录证明

- **Status:** Accepted
- **Decision:** 环境变量 `MEGAUI_SYSTEM_ADMIN_EMAILS` 的语法：未设置或只含空白表示「没有提供名单」。其它值按逗号拆分，丢弃空白项，trim 后小写。只接受 ASCII。每一项必须匹配 `^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$` 且长度不超过 320。比较使用 `lower(email COLLATE "C")`。非 ASCII 或同形字符不匹配。空项以外的非法项或重复项是「非法名单」。错误文本不包含原值。

合格登录证明是 `system_admin_login_proof` 的一行，而不是 `user` 行或当前 `session` 行：

- `feishu`：只在本次验证码消费事务读到的邮箱写入。这个邮箱必须是 ASCII，并且与本地 `user.email` 做 `lower(email COLLATE "C")` 后完全相同。飞书侧后来改了邮箱、本地仍是旧地址时，不为旧地址写证明，也不消费旧地址的 pending。会话标记没提交成功时没有证明。
- `legacy_verified`：只在本系统自己的邮箱验证 token 被消费时写入。不因为 `email_verified` 列已经是 true 就写入。GitHub 关联把该列改成 true 之后的密码登录也不写 proof。
- `oauth_verified`：只接受 Google。本次 Google 资料必须明确声明该邮箱已验证，且该邮箱与本地 `user.email` 按 `COLLATE "C"` 相同。GitHub 不写 proof、不消费 pending、不签发系统管理员会话凭证。`ADM-33` 把 GitHub 和 Google 都移出 `trustedProviders`。

不回填历史。没有证明的既有用户保持 pending，直到下一次合格登录。消费还要求该用户当前 `lower(email)` 仍等于证明里的邮箱，且这个规范化邮箱只对应一个 `user_id`。多人命中时不授予，并写 `rejected` 审计。`impersonatedBy` 非空的会话不消费、也不能通过系统门。

Seal 状态表：

| seal | 已消费行 | 本次环境变量 | 启动行为 |
|---|---|---|---|
| 无 | 不适用 | 未提供 | 不写库 |
| 无 | 不适用 | 非法 | 启动失败，不写库 |
| 无 | 不适用 | 合法非空 | 一个事务写入 pending 和 `id=1` 的 seal |
| 有 | 零 | 未提供 | 不改 pending，不因该变量失败；有证明时仍可消费 |
| 有 | 零 | 非法 | 启动失败，pending 不变 |
| 有 | 零 | 合法非空 | 一个事务替换尚未消费的 pending。这是唯一的拼写纠正窗口 |
| 有 | 至少一 | 任意，包括非法或未提供 | 完全忽略环境变量，启动不因它失败。已消费邮箱不再授予 |

ADM-31 的替换和 ADM-02 的消费共用 `pg_advisory_xact_lock(814021)`，锁内重读消费计数。消费已提交时，替换不再改 pending。正确性不依赖进程内存。飞书 proof 只在写入它的同一次登录请求里消费，启动扫描不消费 `method=feishu` 的历史行。若本次飞书邮箱与已有 proof 或本地邮箱不一致，同一事务删除该用户全部 feishu proof，不授予。legacy 与 oauth 的 proof 可以在登录请求或启动扫描里消费。消费使用 `pg_advisory_xact_lock(814021)` 和 `UPDATE ... WHERE consumed_at IS NULL`。更新 0 行就不再写角色。消费失败只记日志码，不让 `resolveWebActor` 变成未登录。

- **补偿:** `ADM-02` 交付 `scripts/system-admin-replace-bootstrap.mjs`。它只接受 `MEGAUI_BOOTSTRAP_REPLACE_TOKEN` 与进程环境常量时间比较通过，并且 body 含 `operationId`、`fromUserId`、`toUserId`。错误或缺少 token 时两个人的角色都不变。它在同一事务里把仍由未补偿 `bootstrap.grant` 持有的 `from` 降为 `user`，并把已有合格证明的 `to` 升为 `system_admin`。不能把人数降到 0。同一 operationId 重放不第二次改角色。这不是环境变量重授，也不等待 `ADM-03` 的系统门。

### ADR-ADM-10: 登录回调由 Web 注入

- **Status:** Accepted
- **Decision:** `packages/auth` 不导入 `apps/web`。`CreateAuthConfig` 和飞书插件选项增加可选回调。`apps/web/lib/auth.ts` 在创建认证实例时注入 proof、消费和凭证签发回调。回调实现位于 `apps/web/lib/system-admin/`。
- **Revisit when:** 认证包需要在不经过 Web 回调的进程里自行消费引导时。

### ADR-ADM-08: 系统管理员凭证绑定到会话

- **Status:** Accepted
- **Decision:** `requireSystemAdmin` 不只看当前 `user.role`，还要求当前 `session.id` 在 `system_admin_session` 表中。凭证只在同一次请求验证了合格邮箱、且此时 `role=system_admin` 才签发。GitHub 永不签发。普通用户先验证邮箱、之后才被授予时，旧会话仍然没有凭证。ADM-04 授予后，目标必须重新合格登录才有凭证。角色被撤销或禁用时删除该用户全部凭证。代登录永远不签发。飞书在 `recordFeishuLoginSession` 成功后写凭证；凭证写失败则删除刚建会话并返回 503。

### ADR-ADM-03: 最后管理员、禁用和审计提交

- **Status:** Accepted
- **Decision:** 有效系统管理员是 `role = system_admin`，且 `banned` 不为真或 `ban_expires < clock_timestamp()`。角色和禁用事务先取 `pg_advisory_xact_lock(814021)`，再按 `user.id` 排序对操作者和目标 `FOR UPDATE`，锁后重读操作者仍是有效系统管理员。若变更会让有效人数变成 0，不改用户和会话，插入 `rejected` / `LAST_SYSTEM_ADMIN` 审计并提交，返回 409。成功时同一事务提交业务变更和 `success` 审计。禁用是无期限的，并删除该用户全部 `session`。新会话插入也取同一把锁，并在锁内拒绝仍有效的禁用。解禁清空三个禁用字段，不恢复会话。`projectMega2Session` 不再把 `banned` 常量写成 `false`；有效禁用的用户投影为 `null`，旧 cookie 不能继续成为 mega2 主体。

### ADR-ADM-04: Orion 只使用四条已注册路由，创建体不含 source

- **Status:** Accepted
- **Decision:** 只用 `POST /v1/tasks`、`GET /v1/tasks/{task_id}`、`POST /v1/tasks/{task_id}/retry`、`GET /v1/attempts/{attempt_id}/logs`。创建 JSON 只有 `namespace`、`version`、`environment_id`、`targets`。`environment_id` 必须等于服务端配置的环境。`source` 不在本期请求里。创建的 `Idempotency-Key` 等于本卡操作 id，只随第一次发送。重试不发送这个头，因为 pin 的 server 不读它。未配置时 503 且签发次数为 0。系统管理员路径不调用 `authorizeClRead` 或 `authorizeTaskAccess`。普通 CL 的既有 trigger/retry 路由保持原授权。

### ADR-ADM-05: 先关掉遗留的身份变更入口

- **Status:** Accepted
- **Decision:** 在任何引导或人工授予之前，HTTP 和 `auth.api` 共用同一路径守卫，拒绝当前 admin 插件的全部身份写操作：`/admin/create-user`、`/admin/update-user`、`/admin/set-role`、`/admin/set-user-password`、`/admin/ban-user`、`/admin/unban-user`、`/admin/impersonate-user`、`/admin/stop-impersonating`、`/admin/remove-user`、`/admin/revoke-user-sessions`、`/admin/revoke-user-session` 和 `/delete-user`。HTTP 回答 404，`cache-control: no-store`。直接调用在改数据库之前拒绝。`deleteUser.enabled` 改为 false。飞书原四条 allowlist 不增加操作。`resolveWebActor` 读到 `impersonatedBy` 时不产生可进入系统后台的 actor。

### ADR-ADM-06: 上游操作有稳定 id，未知结果不自动重试

- **Status:** Accepted
- **Decision:** 每个上游写使用客户端提供的 `operationId`。表上唯一约束是 `(id)`，并保存 `actor_user_id`、`action`、`target_ref` 和请求指纹。同一 id 配不同指纹返回 409 `OPERATION_MISMATCH`，不打上游。同一 id 已成功或已确定失败则返回保存的结果，不打上游。`reserved` 未超过 60 秒返回 409 `IN_PROGRESS`。更老的 `reserved` 或 `unknown` 返回 409 `UNKNOWN_OUTCOME`，不自动重试。明确 2xx 且业务发生变更时记 `succeeded`。明确 2xx 但业务无变更（例如移除成员返回 `removed=false`）记 `failed`，reason `UPSTREAM_NO_CHANGE`，不算 success。明确 4xx 记 `failed`。超时、网络和 5xx 记 `unknown`，HTTP 504。mega2 的 i64 标识在 BFF 边界保持十进制字符串，不用 JavaScript `number`。审计列表只返回 id、actor、action、target_ref、result、reason_code、request_id、created_at。

### ADR-ADM-09: 代码域管理只接受飞书主体

- **Status:** Accepted
- **Context:** legacy 的 mega2 用户名由可编辑的 `user.name` 推导。改成 `usr_<id>` 会破坏既有 Cedar 名单。
- **Decision:** 系统后台的代码域管理只接受飞书会话，主体为 `fs_<user id>`。legacy 和 OAuth 的系统管理员仍可使用系统用户、审计、README 和 Orion，但代码域返回 `MEGA2_CODE_ADMIN_UNAVAILABLE`。不改全局 legacy 投影，不改 `.mega_cedar.json`。

### ADR-ADM-07: mega2 双门只在 review 形态发业务请求

- **Status:** Accepted
- **Decision:** 系统门失败时，mega2 请求数为 0。代码门先 `GET /api/v1/admin/me` 一次。200 且 `is_admin=false`、401、403 都是明确的非代码管理员，业务请求数为 0，BFF 403 `MEGA2_CODE_ADMIN_REQUIRED`。超时、5xx、坏 JSON，或路由不存在，返回 503 `CODE_ADMIN_API_UNAVAILABLE`，业务请求数为 0，不显示空数据。trunk `storage_only_routers` 属于路由不存在。cookie 只按现有 `admin.ts` 转发。成功读取代码管理员名单是 1 次探测加 1 次 list。成功打开队列页是 1 次探测加 snapshot 加 metrics，共 3 次 GET。

## 全局工程约束

采纳 `AGENTS.md` 与 `plan-template.md` v1.0 的 `GC-01` 至 `GC-15`。系统角色只读 `user.role`，代码角色只走 `requireMega2Admin`。新文件不写上游来源头。BFF 注册在 `apps/web/lib/adapter/handlers/register.ts`。

**共享记账文件：** 本计划、`plan-status.md`、`docs/plan/README.md` 列入每张卡的实现写集，全计划串行。上一张卡推送后的 SHA 和 `quality` run 由下一张卡补记。`ADM-29` 的产品发布 D 组由 `ADM-30` 登记。`ADM-30` 自身推送后的 `quality` 才使用终止链末端例外。

## 执行检查必备需求（强制）

以 `AGENTS.md` 与模板 v1.0 的 `ER-01` 至 `ER-14` 为准。不登记签名或 D 组豁免。

- 开工记录 `libra status --short --branch`。无关 WIP 不清理、不混入。
- 新增测试文件在 `Verification` 标注 `(new)`。
- UI 卡使用 `ADM-20` 交付的 `playwright.system-admin.config.ts`。它启动本次专属的 Web 和 Postgres，不读取仓库 `.env`，成功和失败都关闭进程与容器。
- `DEP-ADM-04` 未解除时，全库 `check-docs-links.sh` 的既有断链不作为本卡失败的修复对象，也不把本卡标成通过。

## 实施顺序

`A -> B` 表示 A 先于 B。相邻边同时串行化记账文件。

- `ADM-18 -> ADM-01 -> ADM-17 -> ADM-19 -> ADM-33 -> ADM-35 -> ADM-31 -> ADM-02 -> ADM-36 -> ADM-03 -> ADM-34 -> ADM-20 -> ADM-04 -> ADM-21 -> ADM-05 -> ADM-06 -> ADM-07 -> ADM-32 -> ADM-08 -> ADM-09 -> ADM-22 -> ADM-10 -> ADM-23 -> ADM-11 -> ADM-24 -> ADM-25 -> ADM-12 -> ADM-13 -> ADM-26 -> ADM-27 -> ADM-14 -> ADM-15 -> ADM-28 -> ADM-16 -> ADM-29 -> ADM-30`

### 依赖登记表

| ID | direction | 类型 | 对象 | Owner | 产物与可用性判据 | 证据 | 超时与失败策略 |
|---|---|---|---|---|---|---|---|
| DEP-ADM-01 | incoming | 审批 | Codex 与 Claude 都对同一份计划 `PASS`，且入库提交只含本计划、`plan-status.md`、`docs/plan/README.md` | 评审者 | `libra diff --cached --name-only` 恰好这三路径；两份 Review log 为 `PASS` | Review log | 未满足则不得把卡标为 `in-progress` |
| DEP-ADM-02 | incoming | 上游 revision | mega2 `7f4e820285ad2c67b6b2aeba0dfdd734b84c51e4` 的 review router | mega2 | 开工时路径和方法仍与各卡契约一致 | `api_router.rs:45-97`，2026-11-28 | 不一致先改计划 |
| DEP-ADM-03 | incoming | 上游 revision | orion2 `bf47e308f5b25056ccf6f526793dfc01976f08b6` | orion2 | 四条业务路由仍在，创建体仍拒绝未知字段 | `http.rs:240-247`，`orion-contracts/src/http.rs:11-20` | 不一致先改计划 |
| DEP-ADM-04 | incoming | 跨计划 | `docs/implementation/document-page-features.md` 不再使 `bash scripts/check-docs-links.sh` 失败 | `plan-20261126` 的 `RN-01` 或同等修复 | 脚本退出码 0，且不是由本计划改那份文档达成 | 2026-11-28 只读执行仍报该文件的 `地址` | 未解除则本计划停在开工门，不把断链修复夹进 admin 卡 |
| DEP-ADM-06 | incoming | 跨计划发布窗口 | `plan-20261126` 的 `REL-01` 排他期 | 两份计划的发布者 | 本计划任一双仓发布窗口不得与对方 `RN-45` 推送后到 `RN-23` 发布完成的排他期重叠。开工前由用户书面裁定先后 | 2026-11-28 核对对方计划的 `REL-01` | 没有书面裁定时，不进入本计划发布窗口 |
| DEP-ADM-05 | incoming | 共享迁移号 | 执行时 journal 末项 | 执行者 | `ADM-01` 使用末项的下一个 idx。2026-11-29 末项是 `0029_issue_public_id`，本卡使用 `0030`，`ADM-17` 再下一个 | `_journal.json` idx 29 | 号码被占用就改计划中的号码，不覆盖别人的迁移 |

### 发布分组与并发窗口

没有 `REL-*`。用户没有要求 G-12。代码卡各自独立双仓发布。`ADM-30` 是 `no-release` 证据卡。

**并发声明：** 无。

**发布者：** 执行该卡的唯一 Agent。前一张卡的两仓当次 `main` 质量门、同名 tag 指向、Release 和两仓 `docker.yml` D 全部成功后，才进入下一张卡的发布窗口。进入窗口前还要满足 `DEP-ADM-06`。

**发布窗口顺序：** 实施顺序中的代码卡，最后是 `ADM-30`。

### Phase 0: 身份入口与证明

**目标:** 遗留管理入口关闭，表和登录证明就绪，引导可以安全消费。

**进入条件:** `DEP-ADM-01` 与 `DEP-ADM-04` 已满足。

**退出条件:** 实施顺序中的 `ADM-18`、`ADM-01`、`ADM-17`、`ADM-19`、`ADM-33`、`ADM-35`、`ADM-31`、`ADM-02`、`ADM-36` 均为 `complete`。

### Phase 1: 系统用户与 README

**目标:** 有入口、角色、禁用、审计和 README 的系统管理员能力。

**进入条件:** Phase 0 退出。

**退出条件:** `ADM-03` 至 `ADM-07` 为 `complete`。

### Phase 2: 代码域与 Orion

**目标:** review 形态的 mega2 管理面和四条 Orion 路由可用。

**进入条件:** Phase 1 退出，且 `DEP-ADM-02`、`DEP-ADM-03` 仍与 pin 一致。

**退出条件:** `ADM-08` 至 `ADM-30` 为 `complete`。

## 任务卡

### 任务卡粒度规则（强制）

采纳 `G-01` 至 `G-12`。没有 `EX-*`。原 `ADM-01` 至 `ADM-16` 保留为主轴或按修订历史拆分。编号顺序不是执行顺序。

#### 字段全局默认与例外

- **Release boundary 默认:** `independent`
- **Task type 默认:** `implementation`
- **Rollback mode 默认:** `revert`
- **Migration and rollback 默认:** `N/A：无 schema 迁移`
- **Security and privacy 默认:** 响应、日志和审计投影不含环境变量原值、cookie、JWT、secret、README 正文或构建日志正文。成功的 README GET 和 SSE 正文不受此限。
- **Performance budget 默认:** 列表默认 50、最大 100。

**默认覆盖：**

| 任务 | 偏离的字段 | 取值与理由 |
|---|---|---|
| `ADM-01`、`ADM-17` | `Rollback mode` | `forward-only`：Drizzle 无 down |
| `ADM-02`、`ADM-04`、`ADM-10`、`ADM-12`、`ADM-21`、`ADM-26` | `Rollback mode` | `compensating`：本卡已经发布的反向动作能补偿，副作用不靠 git revert 消失 |
| `ADM-07` | `Rollback mode` | `forward-only`：本卡发布时没有反向授权开关 |
| `ADM-11`、`ADM-14`、`ADM-16`、`ADM-22`、`ADM-23`、`ADM-24`、`ADM-27`、`ADM-29` | `Rollback mode` | `forward-only`：本卡发布时没有反向 API |
| `ADM-18` | `Version increment` | `minor`：此前可达的 `/api/auth/admin/*` 与 `/delete-user` 改为 404 |
| `ADM-07` | `Version increment` | `minor`：收紧既有 PUT 的授权 |
| `ADM-30` | `Release boundary`、`Version increment` | `no-release`、`N/A`：只登记已发生的发布证据 |

#### 任务卡粒度审计表

| 任务 | type | axis | recovery | complete | self-contained | AC | VER | landing / prod-files | scope | deps | writeset | release | split-from | exception |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ADM-18 | implementation | 关闭遗留身份变更入口 | revert | yes | yes | 4/8 | 2/8 | 3/3 | M | DEP-ADM-01 | 序列化于记账文件 | independent | N/A | N/A |
| ADM-01 | migration | 登录证明与引导表 | forward-only | yes | yes | 5/8 | 2/8 | 2/4 | M | ADM-18,DEP-ADM-05 | 序列化于 ADM-18 | independent | N/A | N/A |
| ADM-17 | migration | 审计与操作表 | forward-only | yes | yes | 5/8 | 2/8 | 2/4 | M | ADM-01 | 序列化于 ADM-01 | independent | ADM-01 | N/A |
| ADM-19 | implementation | 写入飞书登录证明 | forward-only | yes | yes | 4/8 | 2/8 | 4/5 | M | ADM-17 | 序列化于 ADM-17 | independent | N/A | N/A |
| ADM-33 | implementation | 拦住未证明的邮箱关联 | revert | yes | yes | 3/8 | 1/8 | 1/2 | M | ADM-19 | 序列化于 ADM-19 | independent | ADM-19 | N/A |
| ADM-35 | implementation | 签发 legacy / OAuth 系统管理员会话 | revert | yes | yes | 5/8 | 2/8 | 4/6 | M | ADM-33 | 序列化于 ADM-33 | independent | ADM-33 | N/A |
| ADM-31 | implementation | 引导名单的 seal 与替换 | revert | yes | yes | 7/8 | 1/8 | 3/4 | M | ADM-35 | 序列化于 ADM-35 | independent | N/A | N/A |
| ADM-02 | implementation | 按证明一次性引导 | compensating | yes | yes | 6/8 | 1/8 | 4/6 | M | ADM-31 | 序列化于 ADM-31 | independent | N/A | N/A |
| ADM-36 | implementation | 接入 legacy / Google 的引导消费 | revert | yes | yes | 5/8 | 1/8 | 4/4 | M | ADM-02 | 序列化于 ADM-02 | independent | ADM-02 | N/A |
| ADM-03 | implementation | 系统门与 me 接口 | revert | yes | yes | 5/8 | 2/8 | 3/5 | M | ADM-36 | 序列化于 ADM-36 | independent | N/A | N/A |
| ADM-20 | implementation | 后台入口页面 | revert | yes | yes | 4/8 | 2/8 | 4/5 | M | ADM-34 | 序列化于 ADM-34 | independent | ADM-03 | N/A |
| ADM-04 | implementation | 授予和撤销系统角色 | compensating | yes | yes | 6/8 | 2/8 | 3/4 | M | ADM-20 | 序列化于 ADM-20 | independent | N/A | N/A |
| ADM-21 | implementation | 禁用和解禁 | compensating | yes | yes | 6/8 | 2/8 | 3/4 | M | ADM-04 | 序列化于 ADM-04 | independent | ADM-04 | N/A |
| ADM-05 | implementation | 用户列表页 | revert | yes | yes | 4/8 | 2/8 | 3/4 | M | ADM-21 | 序列化于 ADM-21 | independent | N/A | N/A |
| ADM-06 | implementation | 审计列表 | revert | yes | yes | 4/8 | 2/8 | 3/4 | M | ADM-05 | 序列化于 ADM-05 | independent | N/A | N/A |
| ADM-07 | implementation | README 改由系统管理员写入 | forward-only | yes | yes | 4/8 | 1/8 | 2/2 | M | ADM-06 | 序列化于 ADM-06 | independent | N/A | N/A |
| ADM-32 | implementation | 把 Code README 编辑页移入后台 | revert | yes | yes | 3/8 | 2/8 | 4/7 | M | ADM-07 | 序列化于 ADM-07 | independent | ADM-07 | N/A |
| ADM-08 | implementation | 查看代码管理员名单 | revert | yes | yes | 4/8 | 2/8 | 3/4 | M | ADM-32,DEP-ADM-02 | 序列化于 ADM-32 | independent | N/A | N/A |
| ADM-09 | implementation | 查看用户组 | revert | yes | yes | 4/8 | 2/8 | 3/5 | M | ADM-08 | 序列化于 ADM-08 | independent | N/A | N/A |
| ADM-34 | implementation | 统一上游错误映射 | revert | yes | yes | 3/8 | 1/8 | 2/2 | M | ADM-03 | 序列化于 ADM-03 | independent | ADM-22 | N/A |
| ADM-22 | implementation | 创建用户组 | forward-only | yes | yes | 4/8 | 2/8 | 4/5 | M | ADM-09 | 序列化于 ADM-09 | independent | ADM-10 | N/A |
| ADM-10 | implementation | 更新用户组 | compensating | yes | yes | 4/8 | 2/8 | 3/3 | M | ADM-22 | 序列化于 ADM-22 | independent | N/A | N/A |
| ADM-23 | implementation | 删除用户组 | forward-only | yes | yes | 4/8 | 2/8 | 3/3 | M | ADM-10 | 序列化于 ADM-10 | independent | ADM-10 | N/A |
| ADM-11 | implementation | 添加组成员 | forward-only | yes | yes | 4/8 | 2/8 | 3/3 | M | ADM-23 | 序列化于 ADM-23 | independent | N/A | N/A |
| ADM-24 | implementation | 移除一名组成员 | forward-only | yes | yes | 4/8 | 2/8 | 3/3 | M | ADM-11 | 序列化于 ADM-11 | independent | ADM-11 | N/A |
| ADM-25 | implementation | 列出通知事件类型 | revert | yes | yes | 3/8 | 2/8 | 3/3 | M | ADM-24 | 序列化于 ADM-24 | independent | ADM-12 | N/A |
| ADM-12 | implementation | 更新已有通知事件类型 | compensating | yes | yes | 4/8 | 2/8 | 3/3 | M | ADM-25 | 序列化于 ADM-25 | independent | N/A | N/A |
| ADM-13 | implementation | 查看 push queue | revert | yes | yes | 4/8 | 2/8 | 3/4 | M | ADM-12 | 序列化于 ADM-12 | independent | N/A | N/A |
| ADM-26 | implementation | 暂停和恢复 push queue | compensating | yes | yes | 4/8 | 2/8 | 3/3 | M | ADM-13 | 序列化于 ADM-13 | independent | ADM-14 | N/A |
| ADM-27 | implementation | 解除 hard stop | forward-only | yes | yes | 3/8 | 2/8 | 3/3 | M | ADM-26 | 序列化于 ADM-26 | independent | ADM-14 | N/A |
| ADM-14 | implementation | 取消一条 Queued 记录 | forward-only | yes | yes | 4/8 | 2/8 | 3/3 | M | ADM-27 | 序列化于 ADM-27 | independent | N/A | N/A |
| ADM-15 | implementation | 按 id 读取 Orion 任务 | revert | yes | yes | 4/8 | 2/8 | 3/4 | M | ADM-14,DEP-ADM-03 | 序列化于 ADM-14 | independent | N/A | N/A |
| ADM-28 | implementation | 跟随 Orion 日志 | revert | yes | yes | 4/8 | 2/8 | 3/3 | M | ADM-15 | 序列化于 ADM-15 | independent | ADM-15 | N/A |
| ADM-16 | implementation | 创建 Orion 任务 | forward-only | yes | yes | 4/8 | 2/8 | 3/3 | M | ADM-28 | 序列化于 ADM-28 | independent | N/A | N/A |
| ADM-29 | implementation | 重试 Orion 任务 | forward-only | yes | yes | 4/8 | 2/8 | 3/3 | M | ADM-16 | 序列化于 ADM-16 | independent | ADM-16 | N/A |
| ADM-30 | release | 登记最后一次发布证据 | forward-only | yes | yes | 4/12 | 2/12 | 0/0 | S | ADM-29 | 序列化于 ADM-29 | no-release | N/A | N/A |

下面每张卡的 `Release write set` 在代码卡写 `Inherited`，表示 `../mega2/Cargo.toml` 的 version 与工具链刷新的 `Cargo.lock`。`Files likely touched` 同实现写集。`Deliverables` 对代码卡为 `N/A`。`Lifecycle / Acceptance` 都是 `pending` / 空。

### Task ADM-18: 关闭遗留身份变更入口

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** 在授予任何系统角色之前，让 legacy 和飞书都不能通过 Better Auth 的 admin 或删用户入口改角色、禁用、删除或代登录。唯一行为轴：关闭遗留身份变更入口。

**Out of scope:** 不删除 `user.role` 等既有列。不增加飞书 allowlist。

**Current evidence:** `create-auth.ts:180-182` 启用删用户；`middlewares/auth.ts:97-104` 在 legacy 模式不限制操作。

**Acceptance criteria:**

- [x] 契约断言表与 ADR-ADM-05 的 12 条路径完全一致。每一条在 legacy 和飞书都返回 HTTP 404，`cache-control: no-store`，并且对应的 `auth.api` 调用不改 `user` 或 `session`。漏一条路径则本卡失败。
- [x] `deleteUser.enabled` 为 false。飞书仍只放行原来的 request、verify、get-session、sign-out。
- [x] `impersonatedBy` 非空的会话不能成为 `resolveWebActor` 的系统后台 actor。
- [x] 现有普通登录、get-session 和 sign-out 测试仍通过。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/legacy-auth-admin-closed.spec.ts apps/web/tests/contract/feishu-login-request.spec.ts --reporter=verbose`（前一个文件 `(new)`）
- [x] `CI=true pnpm vitest run apps/web/tests/contract/legacy-auth-admin-closed.spec.ts --reporter=verbose` 中的直接 `auth.api` 用例（`(new)`，与上一条同一文件，不另计一门）

**Full-suite trigger:** `T-3: 把此前可达的 /api/auth/admin/* 与 /delete-user 改为 404`

**Dependencies:** `DEP-ADM-01`

**Implementation write set:** `packages/auth/src/create-auth.ts`、`apps/web/middlewares/auth.ts`、`apps/web/lib/enterprise-session.ts`、`apps/web/tests/contract/legacy-auth-admin-closed.spec.ts`、`docs/implementation/system-admin.md`、三份记账文件

**Docs and compatibility impact:** `docs/implementation/system-admin.md`（新建）。配置、README、E2E catalog 为 N/A：没有新环境变量和新页面。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `M`（3 个目录：`packages/auth/src`、`apps/web/middlewares`、`apps/web/lib`；3 个生产文件）

**Version increment:** `minor`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=关闭遗留身份变更入口; recovery=revert; complete=yes; self-contained=yes; AC=4/8; VER=2/8; landing=3; prod-files=3; scope=M; deps=DEP-ADM-01; writeset=序列化于记账文件; release=independent; split-from=N/A; exception=N/A`

### Task ADM-01: 登录证明与引导表

**Task type:** `migration`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** 增加 `system_admin_login_proof`、`system_admin_bootstrap`、`system_admin_bootstrap_seal`、`system_admin_session`、`system_admin_email_token`。唯一行为轴：登录证明与引导状态的表。

**Out of scope:** 审计表由 `ADM-17` 承接。不写证明，不消费名单。

**Current evidence:** 2026-11-29 开工时 journal 末项是 idx 29 / `0029_issue_public_id`。用户表已有 role 和 banned 列。

**Acceptance criteria:**

- [x] proof 含 `id`、`user_id`、`email_normalized`、`method`、`created_at`。`method` 只允许 `feishu`、`legacy_verified`、`oauth_verified`。`user_id` 外键级联删除。另有 `system_admin_session`：`session_id` 主键、`user_id`、`issued_at`，外键到 `session` 并级联删除。`system_admin_email_token` 含 token hash、user_id、email_normalized、expires_at、consumed_at。
- [x] bootstrap 以 `email_normalized` 为主键，含可空的 `consumed_at` 和 `consumed_user_id`。seal 只能有 `id=1`。
- [x] 索引覆盖 `(email_normalized, user_id)`。没有 down migration。
- [x] 从当时的 journal 末项升级、中断后再次前滚，结果都是这五张表约束完整，或者仍停在升级前的末项。不允许缺约束的半张表。
- [x] 运行角色可以 DML 这五张表，不能执行这段 DDL。旧 Web 不读这些表也能启动。

**Verification:**

- [x] `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose`
- [x] `CI=true pnpm vitest run packages/database/src/role-scope.test.ts --reporter=verbose`

**Full-suite trigger:** `T-1: packages/database/drizzle/**`

**Dependencies:** `ADM-18`；`DEP-ADM-05`

**Implementation write set:** `packages/database/src/schema/mega/system-admin-bootstrap.ts`、schema 出口、`drizzle/0030_system_admin_bootstrap`、journal、snapshot、`migrate.test.ts`、`docs/implementation/system-admin.md`、三份记账文件

**Docs and compatibility impact:** `docs/implementation/system-admin.md`。其余 N/A。

**Rollback mode:** `forward-only`

**Migration and rollback:** 实际号 `0030`。已发布后的列缺陷用新迁移前滚，不改已发布 SQL。

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `M`（`packages/database/src/schema/mega` 与 `packages/database/drizzle`；schema、SQL、journal、snapshot 四个生产文件）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=migration; axis=登录证明与引导表; recovery=forward-only; complete=yes; self-contained=yes; AC=5/8; VER=2/8; landing=2; prod-files=4; scope=M; deps=ADM-18,DEP-ADM-05; writeset=序列化于 ADM-18; release=independent; split-from=N/A; exception=N/A`

### Task ADM-17: 审计与操作表

**Task type:** `migration`

**Split:** 自 `ADM-01` 拆出（G-09）。

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** 增加 `system_admin_audit` 与 `system_admin_operation`。唯一行为轴：审计和上游操作状态的表。

**Out of scope:** 不写入业务审计。

**Current evidence:** `ADM-01` 不包含这两张表。

**Acceptance criteria:**

- [x] audit 列只有 id、actor_user_id、actor_kind、action、target_user_id、target_ref、result、reason_code、request_id、created_at。`result` 含 `success`、`rejected`、`upstream_failed`、`unknown`。审计读取不返回 `recovery_json`。
- [x] operation 以 `id` 为主键，另有 actor_user_id、action、target_ref、request_fingerprint、state、recovery_json、result_json、created_at、updated_at。`state` 只允许 `reserved`、`succeeded`、`failed`、`unknown`。`result_json` 保存重放需要的非秘密标识，例如 `task_id` 与 `attempt_id`，并额外保存 `http_status` 与 `error_code`。重放时返回原 HTTP 状态和稳定错误码，不重新调用上游。`recovery_json` 只给补偿使用。这两列都不进审计列表。
- [x] `created_at,id` 索引支持稳定倒序分页。
- [x] 前滚、中断重跑和运行角色 DML 的判据与 `ADM-01` 相同，对象换成这两张表。
- [x] 旧 Web 不读这两张表也能启动。

**Verification:**

- [x] `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose`
- [x] `CI=true pnpm vitest run packages/database/src/schema/mega/schema.test.ts --reporter=verbose`

**Full-suite trigger:** `T-1: packages/database/drizzle/**`

**Dependencies:** `ADM-01`

**Implementation write set:** `packages/database/src/schema/mega/system-admin-audit.ts`、出口、下一次迁移 SQL、journal、snapshot、`packages/database/src/migrate.test.ts`、`schema.test.ts`、`docs/implementation/system-admin.md`、三份记账文件

**Docs and compatibility impact:** `docs/implementation/system-admin.md`。其余 N/A。

**Rollback mode:** `forward-only`

**Migration and rollback:** 预期紧跟 `ADM-01` 的下一个号。缺陷只再前滚。

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `M`（2 个目录，4 个生产文件）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=migration; axis=审计与操作表; recovery=forward-only; complete=yes; self-contained=yes; AC=5/8; VER=2/8; landing=2; prod-files=4; scope=M; deps=ADM-01; writeset=序列化于 ADM-01; release=independent; split-from=ADM-01; exception=N/A`

### Task ADM-19: 写入飞书登录证明

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** 只在飞书合格登录成功后写 proof 和会话凭证。唯一行为轴：写入飞书登录证明。

**Out of scope:** 不授予角色。不回填旧用户。

**Current evidence:** 飞书成功路径在 `verify.ts` 写入 `feishu_login_sessions` 之后才算登录成功。legacy 未验证注册仍会建会话。

**Acceptance criteria:**

- [x] 飞书证明使用本次验证码里的邮箱，并由 `feishu-login-store` 把该邮箱传出消费事务。同一身份的本次邮箱与本地旧邮箱不同时，不写新 proof，并删除该用户已有的 feishu proof。之后重启也不授予旧地址。
- [x] 本卡只写飞书 proof 和飞书会话凭证。只有当时 `role=system_admin` 才签发；普通用户不签发。凭证写失败时删除刚建会话并返回 503。正式 `me` 的验收由 `ADM-03` 负责。Google 证明由 `ADM-35` 写入。GitHub 不写 proof。
- [x] 代登录不写 proof。
- [x] 重复合格登录可以新增多行，但不会修改 `user.role`。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-login-proof.spec.ts --reporter=verbose`（`(new)`）
- [x] `pnpm vitest run packages/auth/src/feishu-login/signup.test.ts --reporter=verbose`

**Full-suite trigger:** `none`

**Dependencies:** `ADM-17`

**Implementation write set:** `apps/web/lib/system-admin/login-proof.ts`、`packages/auth/src/feishu-login/verify.ts`、`packages/auth/src/feishu-login/plugin.ts`、`packages/database/src/feishu-login-store.ts`、`apps/web/lib/auth.ts`、新契约、`docs/implementation/system-admin.md`、三份记账文件

**Docs and compatibility impact:** `docs/implementation/system-admin.md`。其余 N/A。

**Rollback mode:** `forward-only`

**Migration and rollback:** revert 代码会停止新证明，已写入的 proof 保留且无害。不删除历史证明。

**Security and privacy:** Inherited

**Performance budget:** 每次合格登录最多插入一行。

**Estimated scope:** `M`（4 个落点：`apps/web/lib/system-admin`、`packages/auth/src/feishu-login`、`packages/database/src`、`apps/web/lib`；5 个生产文件）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=写入飞书登录证明; recovery=forward-only; complete=yes; self-contained=yes; AC=4/8; VER=2/8; landing=4; prod-files=5; scope=M; deps=ADM-17; writeset=序列化于 ADM-17; release=independent; split-from=N/A; exception=N/A`

### Task ADM-33: 拦住未证明的邮箱关联

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Split:** 自 `ADM-19` 拆出。

**Description:** GitHub 和 Google 都不再是可信关联方。未证明同一邮箱的登录不能关联到已有用户。唯一行为轴：拦住未证明的邮箱关联。

**Out of scope:** 不写飞书 proof。那是 `ADM-19`。不消费 pending。

**Current evidence:** `social-providers.ts` 对 GitHub 固定返回 `emailVerified: true`。`create-auth.ts` 把 GitHub 放在 `trustedProviders`。

**Acceptance criteria:**

- [x] GitHub 与 Google 都不在 `trustedProviders` 里。
- [x] 提供方未声明同一邮箱已验证时，不关联、不改 `email_verified`、不创建会话。
- [x] `social-providers.test.ts` 覆盖 GitHub 不再无条件已验证。

**Verification:**

- [x] `pnpm vitest run packages/auth/src/social-providers.test.ts apps/web/tests/contract/system-admin-login-proof.spec.ts --reporter=verbose`

**Full-suite trigger:** `none`

**Dependencies:** `ADM-19`

**Deliverables:** N/A

**Implementation write set:** `packages/auth/src/social-providers.ts`、`packages/auth/src/social-providers.test.ts`、`packages/auth/src/create-auth.ts`、`apps/web/tests/contract/system-admin-login-proof.spec.ts`、`docs/implementation/system-admin.md`、三份记账文件

**Release write set:** Inherited

**Files likely touched:** 同实现写集

**Docs and compatibility impact:** `docs/implementation/system-admin.md`。其余 N/A。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited。不删除历史 GitHub 关联；它们不会获得系统管理员会话凭证。

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `M`（1 个落点 `packages/auth/src`；2 个生产文件，不含测试）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=拦住未证明的邮箱关联; recovery=revert; complete=yes; self-contained=yes; AC=3/8; VER=1/8; landing=1; prod-files=2; scope=M; deps=ADM-19; writeset=序列化于 ADM-19; release=independent; split-from=ADM-19; exception=N/A`

### Task ADM-35: 签发 legacy / OAuth 系统管理员会话

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Split:** 自 `ADM-33` 拆出。

**Description:** legacy 只在本系统邮箱 token 消费时写 proof；OAuth 只在提供方明确验证同邮箱时写 proof。验证通过时创建新会话并给新会话签发凭证。唯一行为轴：签发 legacy / OAuth 系统管理员会话。

**Out of scope:** 飞书签发归 `ADM-19`。提供方信任边界归 `ADM-33`。

**Current evidence:** Better Auth 的验证 token 是无状态 JWT，不能作为一次性凭证。需要服务端一次性 token 表。

**Acceptance criteria:**

- [x] `POST /api/mega/system-admin/verify-email/request` 只允许当前会话用户请求自己的邮箱，使用现有邮件 provider，限流每分钟 1 次。
- [x] `POST /api/mega/system-admin/verify-email/consume` 只接受服务端保存的 token hash，15 分钟内有效，原子标记 `consumed_at`，不可重放。
- [x] 消费成功时写 `legacy_verified`，创建新会话。只有此时 `role=system_admin` 才给新会话签发凭证；普通用户不签发。尚不是 `system_admin` 的首次引导不在本卡签发，消费成功后的签发由 `ADM-36` 在同一请求内完成。
- [x] 只有 Google 明确验证同一邮箱时才写 `oauth_verified`。GitHub 不写 proof、不消费 pending、不签发凭证。Google 只有在此时 `role=system_admin` 才给新会话签发凭证。首次升权后的签发由 `ADM-36` 负责。
- [x] 普通用户先验证、之后被授管理员，旧会话没有 `system_admin_session` 行；重新合格登录的新会话才有该行。正式 403 验收由 `ADM-03` 与 `ADM-04` 负责。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-login-proof.spec.ts --reporter=verbose`
- [x] `pnpm vitest run packages/auth/src/social-providers.test.ts --reporter=verbose`

**Full-suite trigger:** `none`

**Dependencies:** `ADM-33`

**Deliverables:** N/A

**Implementation write set:** `apps/web/lib/system-admin/login-proof.ts`、`apps/web/lib/enterprise-session.ts`、`apps/web/lib/adapter/handlers/system-admin-verify-email.ts`、`apps/web/lib/adapter/handlers/register.ts`、`packages/auth/src/create-auth.ts`、`apps/web/lib/auth.ts`、`apps/web/tests/contract/system-admin-login-proof.spec.ts`、`docs/implementation/system-admin.md`、三份记账文件

**Release write set:** Inherited

**Files likely touched:** 同实现写集

**Docs and compatibility impact:** `docs/implementation/system-admin.md`。其余 N/A。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `M`（4 个落点：`apps/web/lib/system-admin`、`apps/web/lib`、`apps/web/lib/adapter/handlers`、`packages/auth/src`；6 个生产文件：login-proof、enterprise-session、verify-email handler、register、create-auth、`apps/web/lib/auth.ts`）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=签发 legacy / OAuth 系统管理员会话; recovery=revert; complete=yes; self-contained=yes; AC=5/8; VER=2/8; landing=4; prod-files=6; scope=M; deps=ADM-33; writeset=序列化于 ADM-33; release=independent; split-from=ADM-33; exception=N/A`

### Task ADM-31: 引导名单的 seal 与替换

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** 只按 ADR-ADM-02 的状态表写入或替换 pending 与 seal。不授予角色，不消费 proof。唯一行为轴：引导名单的 seal 与替换。

**Out of scope:** 消费和替换脚本由 `ADM-02` 承接。

**Current evidence:** 环境变量尚无解析器。引导表由 `ADM-01` 交付。

**Acceptance criteria:**

- [x] 还没有 seal 且变量未提供时不写库。
- [x] 还没有任何消费时，非法名单使启动失败，错误不含原值，pending 不变。
- [x] 第一次看到合法非空名单时，一个事务写入 pending 和 `id=1` 的 seal。两个进程同时启动只留下一个 seal。
- [x] 已有 seal、尚无消费、变量未提供时，不改 pending，启动不失败。
- [x] 已有 seal、尚无消费、名单合法时，一个事务替换未消费的 pending。
- [x] 已有消费后，变量无论是否合法都被忽略，启动不因它失败，已消费邮箱不会回到 pending。
- [x] 非 ASCII 邮箱不进入 pending。


**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-bootstrap-seal.spec.ts --reporter=verbose`（`(new)`）

**Full-suite trigger:** `T-1: env.example`

**Dependencies:** `ADM-35`

**Deliverables:** N/A

**Implementation write set:** `apps/web/lib/system-admin/emails.ts`、`apps/web/lib/system-admin/bootstrap-seal.ts`、`apps/web/instrumentation.ts`、`env.example`、`.env.test.example`、`docs/configuration.md`、新契约、`docs/implementation/system-admin.md`、三份记账文件

**Release write set:** Inherited

**Files likely touched:** 同实现写集

**Docs and compatibility impact:** `docs/configuration.md`、`env.example`、`.env.test.example`、`docs/implementation/system-admin.md`。README 与 E2E 为 N/A。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited。历史 GitHub 关联不删除。

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `M`（4 个生产文件：emails.ts、bootstrap-seal.ts、instrumentation.ts、env.example；3 个落点）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=引导名单的 seal 与替换; recovery=revert; complete=yes; self-contained=yes; AC=7/8; VER=1/8; landing=3; prod-files=4; scope=M; deps=ADM-35; writeset=序列化于 ADM-35; release=independent; split-from=N/A; exception=N/A`

### Task ADM-02: 按证明一次性引导

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** 按 ADR-ADM-02 的状态表消费 pending。唯一行为轴：按合格证明一次性引导系统管理员。

**Out of scope:** 人工授予由 `ADM-04` 承接。补偿只替换引导产生的管理员，不作为通用降权接口。

**Current evidence:** 环境变量尚无解析器。`instrumentation.ts` 是启动钩子。

**Acceptance criteria:**

- [x] 没有 proof、本次验证邮箱与本地邮箱不同、或同一邮箱对应多个用户时不改角色。多人命中写 `rejected`。
- [x] 飞书登录在本卡内于返回成功前完成「proof → 消费 → system_admin_session 行」。GitHub 不写 proof、不消费、不签发。legacy token 与 Google 的消费接线由 `ADM-36` 交付。正式 `me` 的验收由 `ADM-03` 负责。
- [x] 两个进程同时消费，角色、`consumed_at` 和 success 审计只提交一次。
- [x] 替换脚本在 token 缺失或错误时不改任何人的角色。`from` 不是未补偿的 `bootstrap.grant` 持有者时也不改。
- [x] 替换不能把有效管理员人数降到 0。没有合格的 `to` 时返回 409，原角色不变。
- [x] 同一 operationId 重放不第二次改角色。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-bootstrap.spec.ts --reporter=verbose`（`(new)`）

**Full-suite trigger:** `T-1: env.example`

**Dependencies:** `ADM-31`

**Implementation write set:** `apps/web/lib/system-admin/bootstrap.ts`、`apps/web/lib/system-admin/login-proof.ts`、`packages/auth/src/feishu-login/verify.ts`、`packages/auth/src/feishu-login/plugin.ts`、`apps/web/lib/auth.ts`、`scripts/system-admin-replace-bootstrap.mjs`、新契约、`docs/implementation/system-admin.md`、`env.example`、`.env.test.example`、`docs/configuration.md`、三份记账文件

**Docs and compatibility impact:** `docs/implementation/system-admin.md`、`docs/configuration.md`、`env.example`、`.env.test.example`（新增 `MEGAUI_BOOTSTRAP_REPLACE_TOKEN` 的占位与说明）。README 与 E2E 为 N/A。

**Rollback mode:** `compensating`

**Migration and rollback:** 补偿动作是本卡的替换脚本，操作 id 幂等。git revert 不收回已授予角色。

**Security and privacy:** Inherited

**Performance budget:** 每次合格登录最多一笔消费事务。内存提示不是正确性条件。

**Estimated scope:** `M`（4 个落点：`apps/web/lib/system-admin`、`packages/auth/src/feishu-login`、`apps/web/lib`、`scripts`；6 个生产文件：bootstrap、login-proof、verify、plugin、auth、替换脚本）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=按证明一次性引导; recovery=compensating; complete=yes; self-contained=yes; AC=6/8; VER=1/8; landing=4; prod-files=6; scope=M; deps=ADM-31; writeset=序列化于 ADM-31; release=independent; split-from=N/A; exception=N/A`

### Task ADM-36: 接入 legacy / Google 的引导消费

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Split:** 自 `ADM-02` 拆出。

**Description:** 在已有的登录回调和启动钩子上调用 `ADM-02` 的消费函数，并在消费成功后为本次新会话签发凭证。唯一行为轴：接入 legacy / Google 的引导消费。

**Out of scope:** 不改变 proof 的写入规则，不实现正式系统门。正式 HTTP 系统门由 `ADM-03` 验收。

**Current evidence:** `ADM-02` 交付消费函数。`ADM-35` 交付 Google proof。`ADM-31` 交付启动 seal。

**Acceptance criteria:**

- [x] `createAuth` 增加可选的登录后回调。`apps/web/lib/auth.ts` 注入它。Google 登录返回成功前调用消费函数；GitHub 回调不调用它。
- [x] legacy 邮箱 token 消费成功后，在同一请求里调用消费函数，不等待重启。
- [x] 启动扫描只消费已有的 legacy 或 Google proof，不消费飞书历史 proof，也不消费 GitHub。消费规则仍以 `ADM-02` 为准。启动扫描没有本次新会话，不签发凭证。
- [x] legacy 与 Google 在返回成功前于同一事务中按「已有 proof → 消费 → 锁内重读角色 → 仅为本次新会话插入 `system_admin_session`」执行。首次引导升权后，这一行的 `session_id` 就是本次新会话，供后续系统门读取。已经是 `system_admin` 时不重复插入，消费前签发仍由 `ADM-35` 负责。不在本卡调用尚未交付的 `requireSystemAdmin`。
- [x] 消费未授予角色时不插入凭证。凭证插入失败则回滚本次消费和角色变更，删除本次新会话并返回 503。不留下「已是管理员但本次会话没有凭证」的结果。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-bootstrap-wire.spec.ts --reporter=verbose`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-02`

**Deliverables:** N/A

**Implementation write set:** `packages/auth/src/create-auth.ts`、`apps/web/lib/auth.ts`、`apps/web/lib/adapter/handlers/system-admin-verify-email.ts`、`apps/web/instrumentation.ts`、`apps/web/tests/contract/system-admin-bootstrap-wire.spec.ts`、`docs/implementation/system-admin.md`、三份记账文件

**Release write set:** Inherited

**Files likely touched:** 同实现写集

**Docs and compatibility impact:** `docs/implementation/system-admin.md`。其余 N/A。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `M`（4 个落点：`packages/auth/src`、`apps/web/lib`、`apps/web/lib/adapter/handlers`、`apps/web`；4 个生产文件）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=接入 legacy / Google 的引导消费; recovery=revert; complete=yes; self-contained=yes; AC=5/8; VER=1/8; landing=4; prod-files=4; scope=M; deps=ADM-02; writeset=序列化于 ADM-02; release=independent; split-from=ADM-02; exception=N/A`

### Task ADM-03: 系统门与 me 接口

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** 提供 `requireSystemAdmin` 和任何已登录用户都可调用的 `GET /api/mega/system-admin/me`。唯一行为轴：系统门与身份读接口。

**Out of scope:** 页面和壳层由 `ADM-20` 承接。

**Current evidence:** handler 必须在 `register.ts` 里副作用导入才会进入正式路由。

**Acceptance criteria:**

- [x] `me` 对已登录非管理员返回 200：`systemAdmin=false`。角色是系统管理员但当前会话无凭证时返回 `systemAdminCredential=missing`。mega2 探测明确否定时 `mega2CodeAdmin=false`。探测不可用时该字段省略且 `mega2CodeAdminStatus=unavailable`，HTTP 仍是 200。
- [x] `requireSystemAdmin` 先 `resolveWebActor`，再要求当前 `session.id` 有 `system_admin_session` 凭证，并重读角色和禁用状态。升权前旧会话被拒绝。缺会话 401；角色不符、无凭证、有效禁用或代登录为 403；会话读取或数据库失败为 503，不授予。正式 URL 分别验收无 cookie 为 401、会话库故障为 503。
- [x] 正式 catch-all `apps/web/app/api/mega/[...segments]/route.ts` 能分发该 GET。契约不直接调用未注册的 handler。
- [x] `role=admin`、`user` 和 `null` 的 `systemAdmin` 都是 false。
- [x] 响应不含 cookie 或上游 secret。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-me.spec.ts --reporter=verbose`（`(new)`）
- [x] `pnpm vitest run apps/web/tests/unit/system-admin-gate.test.ts --reporter=verbose`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-36`

**Implementation write set:** `apps/web/lib/system-admin/gate.ts`、`apps/web/lib/enterprise-session.ts`、`apps/web/lib/adapter/handlers/system-admin.ts`、`apps/web/lib/adapter/handlers/register.ts`、`apps/web/app/api/mega/[...segments]/route.ts`、两个新测试、`docs/implementation/system-admin.md`、三份记账文件

**Docs and compatibility impact:** `docs/implementation/system-admin.md`。其余 N/A。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited

**Performance budget:** `me` 最多一次数据库读加一次 mega2 `admin/me`。

**Estimated scope:** `M`（3 个落点：`apps/web/lib/system-admin`、`apps/web/lib/adapter/handlers`、`apps/web/app/api/mega`；5 个生产文件：gate、enterprise-session、system-admin handler、register、route）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=系统门与 me 接口; recovery=revert; complete=yes; self-contained=yes; AC=5/8; VER=2/8; landing=3; prod-files=5; scope=M; deps=ADM-36; writeset=序列化于 ADM-36; release=independent; split-from=N/A; exception=N/A`

### Task ADM-20: 后台入口页面

**Task type:** `implementation`

**Split:** 自 `ADM-03` 拆出。

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** 壳层只给系统管理员显示入口，直接打开后台布局时非管理员得到 403。唯一行为轴：后台入口页面。

**Out of scope:** 不读取子页面数据。

**Current evidence:** 壳层只有设置链接，`workspace-shell-client.tsx:327`。

**Acceptance criteria:**

- [x] 壳层用 `me.systemAdmin` 决定链接。探测不可用不隐藏系统入口。
- [x] 非管理员直接请求 `/{lang}/workspace/admin` 得到 403，子页面数据请求数为 0。
- [x] 系统管理员看到空的概览壳，不在本卡加载队列或 Orion。
- [x] 中英文键成对。隔离 Playwright 不读取仓库 `.env`。

**Verification:**

- [x] `pnpm exec playwright test --config playwright.system-admin.config.ts apps/web/tests/e2e/system-admin-entry.spec.ts`（config 与 spec `(new)`）
- [x] `pnpm vitest run apps/web/tests/unit/system-admin-entry.test.tsx --reporter=verbose`（`(new)`）

**Full-suite trigger:** `T-4: playwright.system-admin.config.ts 是新的共享 E2E 运行配置`

**Dependencies:** `ADM-34`

**Implementation write set:** `playwright.system-admin.config.ts`、`apps/web/app/[lang]/workspace/admin/layout.tsx`、`apps/web/app/[lang]/workspace/admin/page.tsx`、`apps/web/app/[lang]/workspace/workspace-shell-client.tsx`、`packages/i18n/src/locales/zh-CN.ts`、`packages/i18n/src/locales/en.ts`、E2E spec、`apps/web/tests/e2e/catalog/system-admin-entry.md`、`TEST-CATALOG.md`、单测、`docs/implementation/system-admin.md`、三份记账文件

**Docs and compatibility impact:** 实现文档、`catalog/system-admin-entry.md`、`TEST-CATALOG.md`。配置样例与 README 为 N/A。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `M`（admin 页面目录、workspace 壳目录、i18n 目录、playwright 配置文件所在根；生产文件：layout、page、shell、一份词典按键变更计 zh-CN 与 en 共 5。若超过 12 则开工前再拆壳层。当前 5 个生产文件、4 个落点）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=后台入口页面; recovery=revert; complete=yes; self-contained=yes; AC=4/8; VER=2/8; landing=4; prod-files=5; scope=M; deps=ADM-34; writeset=序列化于 ADM-34; release=independent; split-from=ADM-03; exception=N/A`

### Task ADM-04: 授予和撤销系统角色

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** `POST /api/mega/system-admin/users/{userId}/role`，body 严格为 `{ "role": "system_admin" | "user", "operationId": "<uuid>" }`。唯一行为轴：授予和撤销系统角色。

**Out of scope:** 禁用由 `ADM-21` 承接。不接受邮箱代替 user id。

**Current evidence:** 没有该路由。最后管理员规则见 ADR-ADM-03。

**Acceptance criteria:**

- [x] 授予没有合格 proof 的用户返回 404，不创建用户。撤销不看 proof：另一名有效管理员可以撤销已经失去 proof 的系统管理员。最后一名有效管理员仍不能被撤销。
- [x] 授予和撤销成功时同一事务提交角色与 success 审计。撤销删除目标全部 `system_admin_session` 凭证。授予不给目标已有会话签发凭证。普通用户先验证邮箱、之后被授予，旧会话仍为 403；重新合格登录的新会话才放行。
- [x] 会降到 0 名有效管理员时不改角色，提交 rejected 审计，返回 409 `LAST_SYSTEM_ADMIN`。
- [x] 同一 operationId 重放不第二次改角色。
- [x] 锁后操作者已失去系统角色时返回 403，不改目标。
- [x] 两名管理员互撤时，先拿到锁的一方成功，后拿到锁的一方 403，最终仍剩一名。最后一名管理员自己降权时返回 409，并已提交 rejected 审计。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-role.spec.ts --reporter=verbose`（`(new)`）
- [x] `pnpm vitest run apps/web/tests/unit/system-admin-role.test.ts --reporter=verbose`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-20`

**Implementation write set:** `apps/web/lib/system-admin/role.ts`、`handlers/system-admin.ts`、`register.ts`、两个新测试、`docs/implementation/system-admin.md`、三份记账文件

**Docs and compatibility impact:** `docs/implementation/system-admin.md`。其余 N/A。

**Rollback mode:** `compensating`

**Migration and rollback:** 撤销的补偿只在目标重新取得合格 proof 后执行。没有 proof 时不能自动加回，属于已登记的前滚限制。授予的补偿是撤销。revert 代码不回放已提交角色。

**Security and privacy:** Inherited

**Performance budget:** 一笔事务，锁管理员集合和目标行。

**Estimated scope:** `M`（3 个生产文件：role.ts、system-admin.ts、register.ts；3 个落点）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=授予和撤销系统角色; recovery=compensating; complete=yes; self-contained=yes; AC=6/8; VER=2/8; landing=3; prod-files=3; scope=M; deps=ADM-20; writeset=序列化于 ADM-20; release=independent; split-from=N/A; exception=N/A`

### Task ADM-21: 禁用和解禁

**Task type:** `implementation`

**Split:** 自 `ADM-04` 拆出。

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** `POST /api/mega/system-admin/users/{userId}/ban`，body `{ "banned": true|false, "operationId": "<uuid>" }`。唯一行为轴：禁用和解禁。

**Out of scope:** 不改 role 列。

**Current evidence:** `mega2-session.ts` 把 `banned` 常量写成 false。飞书已拒绝被禁用用户的新会话，但旧会话仍在。

**Acceptance criteria:**

- [x] 禁用提交 `banned=true`、空 `ban_expires`、删除该用户 session 和全部 `system_admin_session` 凭证，并写 success 审计。
- [x] 禁用最后一名有效系统管理员时不改用户、不删会话，提交 rejected 审计，返回 409。
- [x] 解禁清空三个字段，不恢复 session。补偿就是解禁。
- [x] 禁用事务与新会话插入使用同一把 advisory lock。交错测试里，禁用提交后的新会话数为 0。
- [x] 禁用后的旧 cookie 调用 `projectMega2Session` 得到 null。解禁后必须重新登录。
- [x] 禁用不要求登录证明。任何已有 `user.id` 都可以被禁用，最后一名有效系统管理员除外。不存在的 id 返回 404，不创建用户。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-ban.spec.ts --reporter=verbose`（`(new)`）
- [x] `pnpm vitest run apps/web/tests/unit/mega2-session.test.ts --reporter=verbose`

**Full-suite trigger:** `none`

**Dependencies:** `ADM-04`

**Implementation write set:** `apps/web/lib/system-admin/ban.ts`、`apps/web/lib/mega2-session.ts`、会话创建钩子、`handlers/system-admin.ts`、新契约、`docs/implementation/system-admin.md`、三份记账文件

**Docs and compatibility impact:** `docs/implementation/system-admin.md`。其余 N/A。

**Rollback mode:** `compensating`

**Migration and rollback:** 解禁不恢复被删会话。用户影响写在实现文档。

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `M`（4 个生产文件：ban.ts、mega2-session.ts、会话钩子、handler）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=禁用和解禁; recovery=compensating; complete=yes; self-contained=yes; AC=6/8; VER=2/8; landing=3; prod-files=4; scope=M; deps=ADM-04; writeset=序列化于 ADM-04; release=independent; split-from=ADM-04; exception=N/A`

### Task ADM-05: 用户列表页

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** `GET /api/mega/system-admin/users` 和 `/{lang}/workspace/admin/users`。唯一行为轴：列出已有用户并调用已发布的角色和禁用接口。

**Out of scope:** 不在页面里重算最后管理员。

**Current evidence:** 写接口由 `ADM-04` 与 `ADM-21` 交付。

**Acceptance criteria:**

- [x] 列表只含已有用户，按 `id` 稳定分页，默认 50，最大 100。没有邮箱新建框。
- [x] 页面把 role 和 ban 提交到已发布路径，并展示 404、409、403。
- [x] 非管理员直接打开页面得到 403，列表请求数为 0。
- [x] 中英文键成对。正式 catch-all 分发 GET。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-users-list.spec.ts --reporter=verbose`（`(new)`）
- [x] `pnpm exec playwright test --config playwright.system-admin.config.ts apps/web/tests/e2e/system-admin-users.spec.ts`（spec `(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-21`

**Implementation write set:** `handlers/system-admin.ts`、`register.ts`、`admin/users/page.tsx`、`admin/users/users-panel.tsx`、两份词典、契约、E2E spec、`catalog/system-admin-users.md`、`TEST-CATALOG.md`、`docs/implementation/system-admin.md`、三份记账文件

**Docs and compatibility impact:** 实现文档、catalog、`TEST-CATALOG.md`。其余 N/A。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited

**Performance budget:** 单页最多 100 行。

**Estimated scope:** `M`（handler 目录、users 页面目录、i18n；生产文件 4 个）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=用户列表页; recovery=revert; complete=yes; self-contained=yes; AC=4/8; VER=2/8; landing=3; prod-files=4; scope=M; deps=ADM-21; writeset=序列化于 ADM-21; release=independent; split-from=N/A; exception=N/A`

### Task ADM-06: 审计列表

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** `GET /api/mega/system-admin/audit` 按 `created_at desc, id desc` 分页。唯一行为轴：审计可读。

**Out of scope:** 不增加新的写入种类。

**Current evidence:** 表由 `ADM-17` 定义，写入由前面的卡产生。

**Acceptance criteria:**

- [x] 只返回 ADR-ADM-06 列出的列。相同时间戳的翻页不重复、不漏行。
- [x] 非管理员 403，且不查询审计表。
- [x] 页面能区分 success、rejected、upstream_failed、unknown。
- [x] 正式路由已在 `register.ts` 注册。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-audit.spec.ts --reporter=verbose`（`(new)`）
- [x] `pnpm exec playwright test --config playwright.system-admin.config.ts apps/web/tests/e2e/system-admin-audit.spec.ts`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-05`

**Implementation write set:** `apps/web/lib/system-admin/audit-read.ts`、handler、`register.ts`、`admin/audit/page.tsx`、词典、契约、E2E、catalog、`TEST-CATALOG.md`、实现文档、三份记账文件

**Docs and compatibility impact:** 实现文档、`catalog/system-admin-audit.md`、`TEST-CATALOG.md`。其余 N/A。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited

**Performance budget:** 使用 `created_at,id` 索引。

**Estimated scope:** `M`（4 个生产文件）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=审计可读; recovery=revert; complete=yes; self-contained=yes; AC=4/8; VER=2/8; landing=3; prod-files=4; scope=M; deps=ADM-05; writeset=序列化于 ADM-05; release=independent; split-from=N/A; exception=N/A`

### Task ADM-07: Code README 改由系统管理员写入

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** PUT 改为系统管理员，并与审计共用一个事务。唯一行为轴：Code README 的系统管理员写入。

**Out of scope:** GET 的读者范围和存储表不变。

**Current evidence:** `site-settings.ts:45` 调用 `requireMega2Admin`。编辑器使用 `admin/me` 决定是否显示表单。`site-settings.ts` 服务自己 upsert。

**Acceptance criteria:**

- [x] 只有系统角色可以 PUT 成功。只有代码角色、两者都没有、未登录分别是 403、403、401。403 不调用 mega2，不写 `mega_site_settings`，只提交 rejected 审计。
- [x] 成功保存和清空在同一事务写内容和 success 审计。审计失败时内容回滚。
- [x] GET 对普通登录用户仍可用。本卡不改编辑页。`ADM-32` 发布前，旧页面仍可能按 mega2 `admin/me` 显示表单，代码管理员保存会得到 403。这个窗口已接受，不在本卡验收编辑页。
- [x] body 仍是严格 `{ markdown }`。审计不保存 markdown。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/mega-site-settings.spec.ts --reporter=verbose`

**Full-suite trigger:** `none`。授权收紧不是 T-3 的删除或重命名。

**Dependencies:** `ADM-06`

**Implementation write set:** `apps/web/lib/adapter/handlers/site-settings.ts`、`packages/engine/src/services/site-settings/site-settings.ts`、`apps/web/tests/contract/mega-site-settings.spec.ts`、`docs/implementation/code-readme-settings.md`、`docs/implementation/system-admin.md`、三份记账文件

**Docs and compatibility impact:** `docs/implementation/code-readme-settings.md`、`docs/implementation/system-admin.md`。页面 catalog 与 TEST-CATALOG 由 `ADM-32` 负责。

**Rollback mode:** `forward-only`

**Migration and rollback:** 本卡发布时没有已发布的反向授权开关。git revert 不是恢复承诺。已经保存的 README 保留。若授权改错，用后续发布前滚，不在本卡假装可以补偿。

**Security and privacy:** Inherited。成功 GET 仍返回 README 正文。

**Performance budget:** Inherited

**Estimated scope:** `M`（2 个落点：`apps/web/lib/adapter/handlers` 与 `packages/engine/src/services/site-settings`；2 个生产文件）。设置页搬迁由 `ADM-32` 承接。

**Version increment:** `minor`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=README 改由系统管理员写入; recovery=forward-only; complete=yes; self-contained=yes; AC=4/8; VER=1/8; landing=2; prod-files=2; scope=M; deps=ADM-06; writeset=序列化于 ADM-06; release=independent; split-from=N/A; exception=N/A`

### Task ADM-32: 把 Code README 编辑页移入后台

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Split:** 自 `ADM-07` 拆出。

**Description:** 设置页不再编辑 README。后台页使用系统角色，而不是 mega2 `admin/me`。唯一行为轴：移动 Code README 编辑页。

**Out of scope:** 不改 PUT 的授权。那是 `ADM-07`。

**Current evidence:** 编辑器目前用 `admin/me` 决定是否显示表单。

**Acceptance criteria:**

- [x] 设置页没有 Code README 分区。`?section=code-readme` 转到后台页。
- [x] 后台编辑页只看 `system-admin/me` 的 `systemAdmin`。
- [x] 中英文键成对。隔离 Playwright 能打开后台页。

**Verification:**

- [x] `pnpm vitest run apps/web/tests/unit/settings-section.test.ts --reporter=verbose`
- [x] `pnpm exec playwright test --config playwright.system-admin.config.ts apps/web/tests/e2e/system-admin-code-readme.spec.ts`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-07`

**Deliverables:** N/A

**Implementation write set:** `apps/web/app/[lang]/workspace/settings/settings-section.ts`、`apps/web/app/[lang]/workspace/settings/page.tsx`、`apps/web/app/[lang]/workspace/settings/components/settings-nav.tsx`、`apps/web/app/[lang]/workspace/admin/code-readme/page.tsx`、搬迁后的编辑组件、`packages/i18n/src/locales/zh-CN.ts`、`packages/i18n/src/locales/en.ts`、E2E spec、`apps/web/tests/e2e/catalog/system-admin-code-readme.md`、`TEST-CATALOG.md`、`docs/implementation/code-readme-settings.md`、三份记账文件

**Release write set:** Inherited

**Files likely touched:** 同实现写集

**Docs and compatibility impact:** `docs/implementation/code-readme-settings.md`、`catalog/system-admin-code-readme.md`、`TEST-CATALOG.md`。其余 N/A。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `M`（4 个落点：settings、settings/components、admin/code-readme、i18n；7 个生产文件）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=把 Code README 编辑页移入后台; recovery=revert; complete=yes; self-contained=yes; AC=3/8; VER=2/8; landing=4; prod-files=7; scope=M; deps=ADM-07; writeset=序列化于 ADM-07; release=independent; split-from=ADM-07; exception=N/A`

### Task ADM-08: 查看代码管理员名单

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** 双门只读 `GET /api/v1/admin/list`，并交付后续卡复用的代码门 helper。唯一行为轴：查看代码管理员名单。

**Out of scope:** 不编辑 Cedar。

**Current evidence:** review router 才有该路径。200 且 `is_admin=false` 是明确否定。

**Acceptance criteria:**

- [x] 系统门失败时 mega2 请求数为 0。
- [x] 明确非代码管理员时探测 1 次，list 0 次，BFF 403 `MEGA2_CODE_ADMIN_REQUIRED`。
- [x] 探测超时、5xx、坏包或路由不存在时 503，list 0 次，不渲染空名单。
- [x] 成功时恰好 2 次 GET，页面只渲染 `admins` 字符串。legacy 会话的代码域返回 `MEGA2_CODE_ADMIN_UNAVAILABLE`，不发起业务写入。飞书主体为 `fs_<user id>`。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-code-admins.spec.ts --reporter=verbose`（`(new)`）
- [x] `pnpm exec playwright test --config playwright.system-admin.config.ts apps/web/tests/e2e/system-admin-code-admins.spec.ts`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-32`；`DEP-ADM-02`

**Implementation write set:** `apps/web/lib/adapter/mega2/code-gate.ts`、`handlers/system-admin-code.ts`、`register.ts`、`admin/code-admins/page.tsx`、契约、E2E、catalog、`TEST-CATALOG.md`、实现文档、三份记账文件

**Docs and compatibility impact:** 实现文档、catalog、`TEST-CATALOG.md`。其余 N/A。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited

**Performance budget:** 成功路径 2 次 GET。

**Estimated scope:** `M`（4 个生产文件）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=查看代码管理员名单; recovery=revert; complete=yes; self-contained=yes; AC=4/8; VER=2/8; landing=3; prod-files=4; scope=M; deps=ADM-32,DEP-ADM-02; writeset=序列化于 ADM-32; release=independent; split-from=N/A; exception=N/A`

### Task ADM-09: 查看用户组

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** 只读组列表、组详情、成员列表和用户所属组。唯一行为轴：查看 mega2 用户组。

**Out of scope:** 不提交变更。

**Current evidence:** pin 上 `POST /api/v1/admin/groups/list`、`GET /api/v1/admin/groups/{group_id}`、`POST /api/v1/admin/groups/{group_id}/members/list`、`GET /api/v1/admin/users/{username}/groups`。

**Acceptance criteria:**

- [x] 四个读取都先过系统门和代码门。代码门失败时业务请求数为 0。
- [x] BFF 保持 mega2 的 POST 列表方法，不改成 GET。
- [x] 分页 body 非法时 400，不转发。
- [x] 页面能打开组详情和成员，并能按用户名查看所属组。没有提交按钮。组 id `9007199254740992` 与 `9007199254740993` 在列表、路由和后续写操作里保持两个不同的十进制字符串。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-groups-read.spec.ts --reporter=verbose`（`(new)`）
- [x] `pnpm exec playwright test --config playwright.system-admin.config.ts apps/web/tests/e2e/system-admin-groups.spec.ts`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-08`

**Implementation write set:** `apps/web/lib/adapter/mega2/groups-read.ts`、handler、`register.ts`、`admin/groups/page.tsx`、`admin/groups/[groupId]/page.tsx`、契约、E2E、catalog、`TEST-CATALOG.md`、实现文档、三份记账文件

**Docs and compatibility impact:** 实现文档、`catalog/system-admin-groups.md`、`TEST-CATALOG.md`。其余 N/A。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited

**Performance budget:** 每页最多 100。每次业务读取另加已规定的 1 次探测。

**Estimated scope:** `M`（5 个生产文件，3 个落点）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=查看用户组; recovery=revert; complete=yes; self-contained=yes; AC=4/8; VER=2/8; landing=3; prod-files=5; scope=M; deps=ADM-08; writeset=序列化于 ADM-08; release=independent; split-from=N/A; exception=N/A`

### Task ADM-34: 统一上游错误映射

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** 为系统后台新增统一错误码和 504 分支。唯一行为轴：统一上游错误映射。

**Out of scope:** 不创建组，不调用 mega2。

**Current evidence:** `apps/web/lib/adapter/errors.ts` 没有 504 分支，默认会把新错误映射成 500。

**Acceptance criteria:**

- [x] `MEGA_ERROR_CODES` 包含本计划使用的稳定 code。
- [x] 统一映射器能把上游未知结果映射为 504，而不是 500。
- [x] 中英文 messageKey 成对。

**Verification:**

- [x] `pnpm vitest run apps/web/tests/unit/adapter-errors.test.ts --reporter=verbose`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-03`

**Deliverables:** N/A

**Implementation write set:** `packages/engine/src/errors.ts`、`apps/web/lib/adapter/errors.ts`、`apps/web/tests/unit/adapter-errors.test.ts`、两份词典、`docs/implementation/system-admin.md`、三份记账文件

**Release write set:** Inherited

**Files likely touched:** 同实现写集

**Docs and compatibility impact:** `docs/implementation/system-admin.md`。其余 N/A。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `M`（2 个生产文件：engine/errors.ts 与 adapter/errors.ts；2 个落点）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=统一上游错误映射; recovery=revert; complete=yes; self-contained=yes; AC=3/8; VER=1/8; landing=2; prod-files=2; scope=M; deps=ADM-03; writeset=序列化于 ADM-03; release=independent; split-from=ADM-22; exception=N/A`

### Task ADM-22: 创建用户组

**Task type:** `implementation`

**Split:** 自原 `ADM-10` 拆出。原 `ADM-10` 保留为更新。

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** `POST /api/v1/admin/groups`。唯一行为轴：创建 mega2 用户组。

**Out of scope:** 更新和删除。

**Current evidence:** 名称按 trim 后的 UTF-8 字节计，空或超过 255 字节为 400。重名 409。现有 `write-client.ts` 把 409 映射成内部错误。

**Acceptance criteria:**

- [x] BFF 按 UTF-8 字节拒绝空名和超长名，不打 mega2。
- [x] 409 映射为冲突而不是 500。首次上游超时经正式 catch-all 返回 504，重放返回 409 `UNKNOWN_OUTCOME`。成功写 success 审计。
- [x] 非代码管理员的业务 POST 数为 0。
- [x] 同一 operationId 不第二次创建。未知结果返回 409 `UNKNOWN_OUTCOME`，页面不自动重试。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-group-create.spec.ts --reporter=verbose`（`(new)`）
- [x] `pnpm exec playwright test --config playwright.system-admin.config.ts apps/web/tests/e2e/system-admin-group-create.spec.ts`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-09`

**Implementation write set:** `apps/web/lib/adapter/mega2/write-client.ts`、`apps/web/lib/adapter/mega2/groups-create.ts`、组创建 handler、`apps/web/lib/adapter/handlers/register.ts`、组列表页的创建控件、契约、E2E、catalog 段落、实现文档、三份记账文件

**Docs and compatibility impact:** 实现文档、`catalog/system-admin-groups.md`。其余 N/A。

**Rollback mode:** `forward-only`

**Migration and rollback:** 本卡发布时删除接口尚未发布，不能把后续卡写成补偿。已创建的组保留。`ADM-23` 只是后续能力，不是本卡的恢复承诺。

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `M`（4 个落点；5 个生产文件：write-client、groups-create、handler、register、创建控件）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=创建用户组; recovery=forward-only; complete=yes; self-contained=yes; AC=4/8; VER=2/8; landing=4; prod-files=5; scope=M; deps=ADM-09; writeset=序列化于 ADM-09; release=independent; split-from=ADM-10; exception=N/A`

### Task ADM-10: 更新用户组

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** `PUT /api/v1/admin/groups/{group_id}`。唯一行为轴：更新 mega2 用户组。

**Out of scope:** 创建、删除和成员。

**Current evidence:** pin 的 PUT 使用更新体，重名 409，缺少组 404。

**Acceptance criteria:**

- [x] 名称校验与创建相同。404 与 409 分别映射，不落到 500。
- [x] 成功前保存旧的 name 和 description。补偿用新 operationId 把这两个字段一起 PUT 回去。只恢复名称不算补偿。
- [x] 非代码管理员业务请求数为 0。
- [x] 未知结果不自动重放。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-group-update.spec.ts --reporter=verbose`（`(new)`）
- [x] `pnpm exec playwright test --config playwright.system-admin.config.ts apps/web/tests/e2e/system-admin-group-update.spec.ts`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-22`

**Implementation write set:** `groups-update.ts`、组详情页更新控件、handler、契约、E2E、catalog 段落、实现文档、三份记账文件

**Docs and compatibility impact:** 实现文档、catalog。其余 N/A。

**Rollback mode:** `compensating`

**Migration and rollback:** 补偿 PUT 使用保存的旧名称。不保存 description 以外的秘密；description 若存在，只放在 operation 的服务端恢复字段，不进审计列表。

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `M`（3 个生产文件）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=更新用户组; recovery=compensating; complete=yes; self-contained=yes; AC=4/8; VER=2/8; landing=3; prod-files=3; scope=M; deps=ADM-22; writeset=序列化于 ADM-22; release=independent; split-from=N/A; exception=N/A`

### Task ADM-23: 删除用户组

**Task type:** `implementation`

**Split:** 自 `ADM-10` 拆出。

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** `DELETE /api/v1/admin/groups/{group_id}`。唯一行为轴：删除 mega2 用户组。

**Out of scope:** 不提供恢复已删组和其成员关系的 API。

**Current evidence:** pin 的删除响应包含删除的成员和权限计数。

**Acceptance criteria:**

- [x] 页面二次确认只是浏览器行为。服务端不看确认字段。
- [x] 成功审计记录 group id 和删除计数。404 映射为失败审计。
- [x] 非代码管理员业务 DELETE 数为 0。
- [x] 未知结果不自动再删。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-group-delete.spec.ts --reporter=verbose`（`(new)`）
- [x] `pnpm exec playwright test --config playwright.system-admin.config.ts apps/web/tests/e2e/system-admin-group-delete.spec.ts`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-10`

**Implementation write set:** `groups-delete.ts`、删除控件、handler、契约、E2E、catalog、实现文档、三份记账文件

**Docs and compatibility impact:** 实现文档、catalog。其余 N/A。

**Rollback mode:** `forward-only`

**Migration and rollback:** 已删除的组、成员和权限不能由 megaui revert 恢复。用户影响写入实现文档。

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `M`（3 个生产文件）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=删除用户组; recovery=forward-only; complete=yes; self-contained=yes; AC=4/8; VER=2/8; landing=3; prod-files=3; scope=M; deps=ADM-10; writeset=序列化于 ADM-10; release=independent; split-from=ADM-10; exception=N/A`

### Task ADM-11: 添加组成员

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** `POST /api/v1/admin/groups/{group_id}/members`。唯一行为轴：添加 mega2 组成员。

**Out of scope:** 移除由 `ADM-24` 承接。用户名是 mega2 登录名。

**Current evidence:** pin 接受用户名列表。

**Acceptance criteria:**

- [x] 名单去重、拒绝空字符串，单次最多 100 个。非法时不打 mega2。
- [x] 成功审计记录 group id 和用户名数量，不记录 cookie。
- [x] 非代码管理员业务请求数为 0。
- [x] 未知结果不自动重放。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-group-members-add.spec.ts --reporter=verbose`（`(new)`）
- [x] `pnpm exec playwright test --config playwright.system-admin.config.ts apps/web/tests/e2e/system-admin-group-members.spec.ts`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-23`

**Implementation write set:** `group-members-add.ts`、详情页添加控件、handler、契约、E2E、catalog、实现文档、三份记账文件

**Docs and compatibility impact:** 实现文档、catalog。其余 N/A。

**Rollback mode:** `forward-only`

**Migration and rollback:** 本卡发布时移除 API 尚未发布，不能把 `ADM-24` 写成已经可用的补偿。已添加的成员保留到 `ADM-24`。

**Security and privacy:** Inherited

**Performance budget:** 最多 100 个用户名。

**Estimated scope:** `M`（3 个生产文件）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=添加组成员; recovery=forward-only; complete=yes; self-contained=yes; AC=4/8; VER=2/8; landing=3; prod-files=3; scope=M; deps=ADM-23; writeset=序列化于 ADM-23; release=independent; split-from=N/A; exception=N/A`

### Task ADM-24: 移除一名组成员

**Task type:** `implementation`

**Split:** 自 `ADM-11` 拆出。

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** `DELETE /api/v1/admin/groups/{group_id}/members/{username}`。唯一行为轴：移除一名组成员。

**Out of scope:** 不批量移除。

**Current evidence:** pin 的成功体含 `removed` 布尔值。组不存在为 404。

**Acceptance criteria:**

- [x] 只移除路径中的一个用户名。`removed=false` 不算 success 审计。
- [x] 404 写 failed 审计。
- [x] 非代码管理员业务 DELETE 数为 0。
- [x] 未知结果不自动再删。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-group-member-remove.spec.ts --reporter=verbose`（`(new)`）
- [x] `pnpm exec playwright test --config playwright.system-admin.config.ts apps/web/tests/e2e/system-admin-group-member-remove.spec.ts`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-11`

**Implementation write set:** `group-member-remove.ts`、移除控件、handler、契约、E2E、catalog、实现文档、三份记账文件

**Docs and compatibility impact:** 实现文档、catalog。其余 N/A。

**Rollback mode:** `forward-only`

**Migration and rollback:** 没有强制的加回动作。已移除成员保持移除。

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `M`（3 个生产文件）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=移除一名组成员; recovery=forward-only; complete=yes; self-contained=yes; AC=4/8; VER=2/8; landing=3; prod-files=3; scope=M; deps=ADM-11; writeset=序列化于 ADM-11; release=independent; split-from=ADM-11; exception=N/A`

### Task ADM-25: 列出通知事件类型

**Task type:** `implementation`

**Split:** 自 `ADM-12` 拆出。

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** `GET /api/v1/admin/notification-event-types`。唯一行为轴：列出通知事件类型。

**Out of scope:** 不更新。

**Current evidence:** pin 的 GET 要求代码管理员。

**Acceptance criteria:**

- [x] 系统门失败时请求数为 0。代码门失败时业务 GET 数为 0。
- [x] 成功渲染 code、category、description、两个布尔值。
- [x] 页面没有保存按钮。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-notification-list.spec.ts --reporter=verbose`（`(new)`）
- [x] `pnpm exec playwright test --config playwright.system-admin.config.ts apps/web/tests/e2e/system-admin-notifications.spec.ts`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-24`

**Implementation write set:** `notification-event-types-read.ts`、handler、`admin/notifications/page.tsx`、契约、E2E、catalog、`TEST-CATALOG.md`、实现文档、三份记账文件

**Docs and compatibility impact:** 实现文档、catalog、`TEST-CATALOG.md`。其余 N/A。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited

**Performance budget:** 1 次探测加 1 次 GET。

**Estimated scope:** `M`（3 个生产文件）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=列出通知事件类型; recovery=revert; complete=yes; self-contained=yes; AC=3/8; VER=2/8; landing=3; prod-files=3; scope=M; deps=ADM-24; writeset=序列化于 ADM-24; release=independent; split-from=ADM-12; exception=N/A`

### Task ADM-12: 更新已有通知事件类型

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** 只更新列表里已经存在的 code。唯一行为轴：更新已有通知事件类型。

**Out of scope:** 不利用 mega2 的 upsert 创建新 code。不改普通用户的偏好页。

**Current evidence:** pin 的 PUT 会 `upsert_event_type`，因此未知 code 会新建。category 和 description trim 后必须非空。

**Acceptance criteria:**

- [x] code 不在刚刚读到的列表中时 BFF 返回 404，PUT 数为 0。
- [x] category 和 description trim 后为空则 400，不打 mega2。
- [x] 成功前保存旧的四个字段。补偿用新 operationId PUT 回去。审计只存 code 和两个布尔值，不存 description。
- [x] 未知结果不自动重放。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-notification-update.spec.ts --reporter=verbose`（`(new)`）
- [x] `pnpm exec playwright test --config playwright.system-admin.config.ts apps/web/tests/e2e/system-admin-notification-update.spec.ts`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-25`

**Implementation write set:** `notification-event-types-update.ts`、更新控件、handler、契约、E2E、catalog、实现文档、三份记账文件

**Docs and compatibility impact:** 实现文档、catalog。其余 N/A。

**Rollback mode:** `compensating`

**Migration and rollback:** 补偿 PUT 恢复保存的四个字段。description 只留在 operation 恢复字段。

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `M`（3 个生产文件）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=更新已有通知事件类型; recovery=compensating; complete=yes; self-contained=yes; AC=4/8; VER=2/8; landing=3; prod-files=3; scope=M; deps=ADM-25; writeset=序列化于 ADM-25; release=independent; split-from=N/A; exception=N/A`

### Task ADM-13: 查看 push queue

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** 读取 snapshot 和 metrics。唯一行为轴：查看 push queue。

**Out of scope:** 没有控制按钮。

**Current evidence:** `GET /api/v1/push-queue/snapshot` 与 `/metrics` 只在 review router。

**Acceptance criteria:**

- [x] 成功时 1 次探测加 2 次业务 GET。
- [x] 任一业务读取失败时不保留另一个的旧页面状态。
- [x] 代码门失败时业务 GET 数为 0。
- [x] 页面没有 pause、resume、clear 或 cancel。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-push-queue-read.spec.ts --reporter=verbose`（`(new)`）
- [x] `pnpm exec playwright test --config playwright.system-admin.config.ts apps/web/tests/e2e/system-admin-push-queue.spec.ts`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-12`

**Implementation write set:** `push-queue-read.ts`、handler、`admin/push-queue/page.tsx`、契约、E2E、catalog、`TEST-CATALOG.md`、实现文档、三份记账文件

**Docs and compatibility impact:** 实现文档、catalog、`TEST-CATALOG.md`。其余 N/A。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited

**Performance budget:** 成功路径 3 次 GET。

**Estimated scope:** `M`（4 个生产文件：read client、handler、page、register 若尚未列入则本卡不改 register 以外的第 4 个。计 read、handler、page、register 四个）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=查看 push queue; recovery=revert; complete=yes; self-contained=yes; AC=4/8; VER=2/8; landing=3; prod-files=4; scope=M; deps=ADM-12; writeset=序列化于 ADM-12; release=independent; split-from=N/A; exception=N/A`

### Task ADM-26: 暂停和恢复 push queue

**Task type:** `implementation`

**Split:** 自 `ADM-14` 拆出。

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** `POST /api/v1/push-queue/pause` 与 `/resume`。唯一行为轴：切换队列运行状态。

**Out of scope:** hard stop 与 cancel。

**Current evidence:** 两个 POST 都没有 body，返回新的 snapshot。

**Acceptance criteria:**

- [x] 操作前读取队列是否已经暂停。原本已暂停时，pause 不发反向 resume。原本在运行时，pause 的补偿才是 resume。resume 只在操作前确实是暂停时才把补偿定为 pause。
- [x] 确认文案写明这是全局动作。服务端不信任确认字段。
- [x] 非代码管理员业务 POST 数为 0。
- [x] 未知结果不自动再发。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-push-queue-run.spec.ts --reporter=verbose`（`(new)`）
- [x] `pnpm exec playwright test --config playwright.system-admin.config.ts apps/web/tests/e2e/system-admin-push-queue-run.spec.ts`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-13`

**Implementation write set:** `push-queue-run.ts`、两个按钮、handler、契约、E2E、catalog、实现文档、三份记账文件

**Docs and compatibility impact:** 实现文档、catalog。其余 N/A。

**Rollback mode:** `compensating`

**Migration and rollback:** 补偿是本卡的另一个全局 POST。

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `M`（3 个生产文件）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=暂停和恢复 push queue; recovery=compensating; complete=yes; self-contained=yes; AC=4/8; VER=2/8; landing=3; prod-files=3; scope=M; deps=ADM-13; writeset=序列化于 ADM-13; release=independent; split-from=ADM-14; exception=N/A`

### Task ADM-27: 解除 hard stop

**Task type:** `implementation`

**Split:** 自 `ADM-14` 拆出。

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** `POST /api/v1/push-queue/clear-hard-stop`。唯一行为轴：解除 hard stop。

**Out of scope:** 没有重新设置 hard stop 的 API，本卡不发明一个。

**Current evidence:** pin 的该 POST 没有业务 body。

**Acceptance criteria:**

- [x] 确认文案写明动作不可自动撤销。
- [x] 成功写 success 审计。非代码管理员 POST 数为 0。
- [x] 未知结果不自动重放。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-push-queue-hard-stop.spec.ts --reporter=verbose`（`(new)`）
- [x] `pnpm exec playwright test --config playwright.system-admin.config.ts apps/web/tests/e2e/system-admin-push-queue-hard-stop.spec.ts`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-26`

**Implementation write set:** `push-queue-hard-stop.ts`、按钮、handler、契约、E2E、catalog、实现文档、三份记账文件

**Docs and compatibility impact:** 实现文档、catalog。其余 N/A。

**Rollback mode:** `forward-only`

**Migration and rollback:** 没有反向 API。已解除的 hard stop 保持解除。

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `M`（3 个生产文件）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=解除 hard stop; recovery=forward-only; complete=yes; self-contained=yes; AC=3/8; VER=2/8; landing=3; prod-files=3; scope=M; deps=ADM-26; writeset=序列化于 ADM-26; release=independent; split-from=ADM-14; exception=N/A`

### Task ADM-14: 取消一条 Queued 记录

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** `POST /api/v1/push-queue/cancel/{id}`。唯一行为轴：取消一条 Queued 记录。

**Out of scope:** 不取消其它状态。没有恢复已取消项的 API。

**Current evidence:** id 是 i64。不存在为 404。非 Queued 为 400。

**Acceptance criteria:**

- [x] id 不是十进制整数时 400，不打 mega2。
- [x] 404 与 400 都写 failed 审计，不写 success。
- [x] 非代码管理员 POST 数为 0。确认文案包含 id，并写明不能恢复。
- [x] 未知结果不自动再取消。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-push-queue-cancel.spec.ts --reporter=verbose`（`(new)`）
- [x] `pnpm exec playwright test --config playwright.system-admin.config.ts apps/web/tests/e2e/system-admin-push-queue-cancel.spec.ts`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-27`

**Implementation write set:** `push-queue-cancel.ts`、取消控件、handler、契约、E2E、catalog、实现文档、三份记账文件

**Docs and compatibility impact:** 实现文档、catalog。其余 N/A。

**Rollback mode:** `forward-only`

**Migration and rollback:** 已取消的队列项不能由 megaui 恢复。

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `M`（3 个生产文件）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=取消一条 Queued 记录; recovery=forward-only; complete=yes; self-contained=yes; AC=4/8; VER=2/8; landing=3; prod-files=3; scope=M; deps=ADM-27; writeset=序列化于 ADM-27; release=independent; split-from=N/A; exception=N/A`

### Task ADM-15: 按 id 读取 Orion 任务

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** `GET /v1/tasks/{task_id}` 的系统管理员 BFF。唯一行为轴：按 id 读取 Orion 任务。

**Out of scope:** 日志、创建、重试。不调用 list、cancel、targets 或 worker status。

**Current evidence:** pin 的 router 有该 GET。client 的 list 函数没有对应路由。

**Acceptance criteria:**

- [x] 未配置时 503，JWT 签发数为 0。
- [x] 非系统管理员 403，`getTask` 调用数为 0，且不调用 `authorizeClRead`。
- [x] 系统管理员读取使用 `task.read`。响应不含 Authorization 或 secret。
- [x] 普通 CL checks 的既有路由测试仍要求原来的 CL 授权。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-orion-get.spec.ts apps/web/lib/adapter/orion-authz.test.ts --reporter=verbose`（前一个 `(new)`）
- [x] `pnpm exec playwright test --config playwright.system-admin.config.ts apps/web/tests/e2e/system-admin-orion-get.spec.ts`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-14`；`DEP-ADM-03`

**Implementation write set:** `apps/web/lib/adapter/orion-admin-get.ts`、handler、`register.ts`、`admin/orion/page.tsx`、契约、E2E、catalog、`TEST-CATALOG.md`、实现文档、三份记账文件

**Docs and compatibility impact:** 实现文档、catalog、`TEST-CATALOG.md`。其余 N/A。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited

**Performance budget:** 一次读取一个 JWT。

**Estimated scope:** `M`（4 个生产文件）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=按 id 读取 Orion 任务; recovery=revert; complete=yes; self-contained=yes; AC=4/8; VER=2/8; landing=3; prod-files=4; scope=M; deps=ADM-14,DEP-ADM-03; writeset=序列化于 ADM-14; release=independent; split-from=N/A; exception=N/A`

### Task ADM-28: 跟随 Orion 日志

**Task type:** `implementation`

**Split:** 自 `ADM-15` 拆出。

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** BFF 转发 `GET /v1/attempts/{attempt_id}/logs`。唯一行为轴：跟随 Orion 日志。

**Out of scope:** 不把日志写入审计或磁盘。

**Current evidence:** pin 有该 SSE 路由。client 已支持 `after`。

**Acceptance criteria:**

- [x] 使用 `log.read`。未配置或非系统管理员时签发数为 0。
- [x] `after` 原样转发。客户端断开时中止上游。
- [x] 流建立后角色被撤销时，20 秒内中止上游，即使浏览器 cookie 还在。
- [x] 响应不含 service JWT。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-orion-logs.spec.ts --reporter=verbose`（`(new)`）
- [x] `pnpm exec playwright test --config playwright.system-admin.config.ts apps/web/tests/e2e/system-admin-orion-logs.spec.ts`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-15`

**Implementation write set:** `orion-admin-logs.ts`、日志 route、Orion 页的跟随控件、契约、E2E、catalog、实现文档、三份记账文件

**Docs and compatibility impact:** 实现文档、catalog。其余 N/A。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited。中止上游是资源清理，不是数据回滚。

**Security and privacy:** Inherited。成功的 SSE 可以包含构建日志正文。

**Performance budget:** 一个请求一个上游流，不在 BFF 累积全量正文。

**Estimated scope:** `M`（3 个生产文件）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=跟随 Orion 日志; recovery=revert; complete=yes; self-contained=yes; AC=4/8; VER=2/8; landing=3; prod-files=3; scope=M; deps=ADM-15; writeset=序列化于 ADM-15; release=independent; split-from=ADM-15; exception=N/A`

### Task ADM-16: 创建 Orion 任务

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** `POST /v1/tasks`。唯一行为轴：创建 Orion 任务。

**Out of scope:** 重试由 `ADM-29` 承接。不发送 `source`。

**Current evidence:** `TaskCreateRequest` 使用 `deny_unknown_fields`，字段只有 namespace、version、environment_id、targets。

**Acceptance criteria:**

- [x] 请求体多一个字段、空 targets 或环境 id 不匹配时 400，JWT 签发数为 0。
- [x] 第一次发送的 `Idempotency-Key` 等于 operationId。同一 id 的成功重放不第二次 POST。
- [x] 超时记 `unknown`，返回 504，页面不自动再创建。
- [x] 普通 CL trigger 路由仍走 `authorizeClWrite`。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-orion-create.spec.ts 'apps/web/app/api/mega/cls/[n]/checks/trigger/route.test.ts' --reporter=verbose`（前一个 `(new)`）
- [x] `pnpm exec playwright test --config playwright.system-admin.config.ts apps/web/tests/e2e/system-admin-orion-create.spec.ts`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-28`

**Implementation write set:** `orion-admin-create.ts`、创建控件、handler、契约、E2E、catalog、实现文档、三份记账文件

**Docs and compatibility impact:** 实现文档、catalog。其余 N/A。

**Rollback mode:** `forward-only`

**Migration and rollback:** pin 没有删除任务的路由。已创建任务保留。

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `M`（3 个生产文件）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=创建 Orion 任务; recovery=forward-only; complete=yes; self-contained=yes; AC=4/8; VER=2/8; landing=3; prod-files=3; scope=M; deps=ADM-28; writeset=序列化于 ADM-28; release=independent; split-from=N/A; exception=N/A`

### Task ADM-29: 重试 Orion 任务

**Task type:** `implementation`

**Split:** 自 `ADM-16` 拆出。

**Lifecycle / Acceptance:** `done` / `locally-accepted`

**Description:** `POST /v1/tasks/{task_id}/retry`。唯一行为轴：重试 Orion 任务。

**Out of scope:** 不发送 `Idempotency-Key`，因为 pin 的 server 不读它。不把它伪装成创建的幂等。

**Current evidence:** retry 有自己的 JSON 体，字段是 namespace 和 version。

**Acceptance criteria:**

- [x] 非法 task id 返回 400，签发数为 0。
- [x] 明确 4xx 写 failed 审计。超时写 unknown 并返回 504，不自动再重试。
- [x] 成功审计只记录 task id 和动作。
- [x] 普通 CL retry 路由仍走 `authorizeTaskAccess` 的写授权。

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-orion-retry.spec.ts 'apps/web/app/api/mega/orion/tasks/[taskId]/retry/route.test.ts' --reporter=verbose`（前一个 `(new)`）
- [x] `pnpm exec playwright test --config playwright.system-admin.config.ts apps/web/tests/e2e/system-admin-orion-retry.spec.ts`（`(new)`）

**Full-suite trigger:** `none`

**Dependencies:** `ADM-16`

**Implementation write set:** `orion-admin-retry.ts`、重试控件、handler、契约、E2E、catalog、实现文档、三份记账文件

**Docs and compatibility impact:** 实现文档、catalog。其余 N/A。

**Rollback mode:** `forward-only`

**Migration and rollback:** 已开始的新 attempt 不能由 megaui 撤回。

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `M`（3 个生产文件）

**Version increment:** `patch`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=implementation; axis=重试 Orion 任务; recovery=forward-only; complete=yes; self-contained=yes; AC=4/8; VER=2/8; landing=3; prod-files=3; scope=M; deps=ADM-16; writeset=序列化于 ADM-16; release=independent; split-from=ADM-16; exception=N/A`

### Task ADM-30: 登记最后一次发布证据

**Task type:** `release`

**Lifecycle / Acceptance:** `pending` / 空

**Description:** 在 `ADM-29` 的两仓 tag、Release 和 `docker.yml` D 已经实际成功之后，只把这些结果写进三份记账文件。唯一行为轴：登记最后一次产品发布的证据。

**Out of scope:** 不改版本，不打 tag，不改产品代码。

**Current evidence:** 模板把纯文档末端提交的自身 `quality` 留到 `plan-status.md` 下一次例行同步。产品发布的 D 组不能用这个例外。

**Acceptance criteria:**

- [ ] 记账提交的暂存路径恰好是本计划、`plan-status.md`、`docs/plan/README.md`。
- [ ] `ADM-29` 的版本、两仓 tag 指向、Release URL 和 `docker.yml` run 都已写入「实施证据汇总」，且结论是实际观察到的 `success`。
- [ ] 本卡 `Version increment` 为 `N/A`，没有新的 Cargo version diff。
- [ ] 本卡自身推送后的 `quality` 不在本提交里写成 success；按终止链例外留给下一次 `plan-status.md` 例行同步。

**Verification:**

- [ ] `libra diff --cached --name-only` 与三份记账文件一致。
- [ ] `bash scripts/check-docs-links.sh` 退出码 0。该命令只有在 `DEP-ADM-04` 已解除时才算本卡验证。

**Full-suite trigger:** `T-2: Task type = release`

**Dependencies:** `ADM-29` 的 D 组已全绿

**Deliverables:** 三份记账文件中的证据行

**Implementation write set:** 三份记账文件

**Release write set:** `N/A`

**Docs and compatibility impact:** N/A：不改产品文档。

**Rollback mode:** `forward-only`

**Migration and rollback:** 证据写错时用下一笔记账提交改正，不移动 tag。

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `S`

**Version increment:** `N/A`

**Release boundary:** `no-release`

**C/D coverage from:** `self`

**Granularity:** `type=release; axis=登记最后一次发布证据; recovery=forward-only; complete=yes; self-contained=yes; AC=4/12; VER=2/12; landing=0; prod-files=0; scope=S; deps=ADM-29; writeset=序列化于 ADM-29; release=no-release; split-from=N/A; exception=N/A`

## 测试矩阵

| 类别 | 必须覆盖 | Target / command | 资源与清理 |
|---|---|---|---|
| 单元 | 邮箱语法、锁顺序、页面状态 | 各卡列出的 `pnpm vitest run` | 无外部资源 |
| 迁移 | 两个前滚、中断重跑、角色 DML | `ADM-01`、`ADM-17` | 测试自建 Postgres，结束销毁 |
| 契约 | 正式 catch-all、双门调用次数、操作 id | 各卡 `CI=true` 契约命令 | 一次性 Postgres 和本地 HTTP 桩，成功失败都关闭 |
| E2E | 入口、用户、审计、README、代码域、队列、Orion | `playwright.system-admin.config.ts` | 本次专属 Web 与 Postgres，不读仓库 `.env`，结束关闭 |
| 守卫 | 环境样例 | `bash scripts/check-env-placeholders.sh env.example .env.test.example && bash scripts/check-env-comments.sh && bash scripts/check-secret-keys.sh` | 无 |
| 链接 | 本计划新增文档 | `check-docs-links.sh` | 依赖 `DEP-ADM-04`，不在本计划里改既有断链 |

## 追溯表

| 任务 | 来源 | 落点 | 文档 | 测试 |
|---|---|---|---|---|
| ADM-18 | GAP-05 | `packages/auth/src/create-auth.ts`、`apps/web/middlewares/auth.ts` | `system-admin.md` | `legacy-auth-admin-closed.spec.ts` `(new)` |
| ADM-01 | GAP-02 | `packages/database/drizzle` | `system-admin.md` | `migrate.test.ts` |
| ADM-17 | R1 P1-02 | 同上 | 同上 | `schema.test.ts` |
| ADM-19 | R1 P0-01 | `login-proof.ts` | `system-admin.md` | `system-admin-login-proof.spec.ts` `(new)` |
| ADM-33 | R4/R5 P0 | `social-providers.ts`、`create-auth.ts` | `system-admin.md` | `social-providers.test.ts` |
| ADM-35 | R7/R8 | `login-proof.ts`、`create-auth.ts` | `system-admin.md` | `system-admin-login-proof.spec.ts` |
| ADM-36 | R10 | `create-auth.ts`、`apps/web/lib/auth.ts`、`system-admin-verify-email.ts`、`instrumentation.ts` | `system-admin.md` | `system-admin-bootstrap-wire.spec.ts` `(new)` |
| ADM-31 | R3 P1 | `bootstrap-seal.ts` | `configuration.md`、`env.example` | `system-admin-bootstrap-seal.spec.ts` `(new)` |
| ADM-02 | ADR-ADM-02 | `bootstrap.ts` | `configuration.md` | `system-admin-bootstrap.spec.ts` `(new)` |
| ADM-32 | R3 P1 | `admin/code-readme` | `code-readme-settings.md` | `system-admin-code-readme.spec.ts` `(new)` |
| ADM-34 | R5 P1 | `adapter/errors.ts`、`engine/errors.ts` | `system-admin.md` | `adapter-errors.test.ts` `(new)` |
| ADM-03 | GAP-01 | `gate.ts` | `system-admin.md` | `system-admin-me.spec.ts` `(new)` |
| ADM-20 | R1 P1-04 | `workspace/admin` | E2E catalog | `system-admin-entry.spec.ts` `(new)` |
| ADM-04 | ADR-ADM-03 | `role.ts` | `system-admin.md` | `system-admin-role.spec.ts` `(new)` |
| ADM-21 | R1 P0/P1 | `ban.ts`、`mega2-session.ts` | 同上 | `system-admin-ban.spec.ts` `(new)` |
| ADM-05 至 ADM-07 | 用户确认的界面和 README | 对应页面 | 对应 catalog | 各卡 Verification |
| ADM-08 至 ADM-14、ADM-22 至 ADM-27 | GAP-03 与 pin 路由 | `adapter/mega2` | `system-admin.md` | 各卡契约 `(new)` |
| ADM-15、ADM-16、ADM-28、ADM-29 | GAP-04 | `orion-admin-*.ts` | 同上 | 各卡契约 `(new)` |
| ADM-30 | R1 P1-11 | 记账文件 | N/A | 暂存路径核对 |

## 里程碑验收与回滚

| 里程碑 | 完成条件 | 发布 | 回滚 |
|---|---|---|---|
| M0 | 实施顺序中的 `ADM-18`、`ADM-01`、`ADM-17`、`ADM-19`、`ADM-33`、`ADM-35`、`ADM-31`、`ADM-02`、`ADM-36` complete | `ADM-18` 为 minor，其余为 patch，并完成各自的 Docker D | `ADM-18` revert。两张迁移只前滚。引导用替换补偿 |
| M1 | `ADM-03` 至 `ADM-07` complete | `ADM-07` minor，其余 patch | 角色用反向授予补偿。README 内容保留 |
| M2 | `ADM-08` 至 `ADM-29` complete | 各自 patch | 没有反向 API 的删除、取消、创建和重试保持 `forward-only` |
| M3 | `ADM-30` complete | 无新版本 | 证据写错则再记账 |

### 故障恢复矩阵

| 故障点 | 可接受残留 | 恢复动作 | 禁止结果 |
|---|---|---|---|
| 迁移事务未提交 | 仍停在上一 journal 项 | 再次前滚 | 手写 down，或留下缺约束的表 |
| 迁移已提交但列错 | 已发布 SQL 不变 | 新迁移前滚 | 修改已发布的迁移文件 |
| 引导并发 | 一名用户、一条 success 审计 | 锁和条件更新 | 因环境变量仍在而再次授予 |
| 最后管理员拒绝 | 用户和会话不变，rejected 审计已提交 | 无需恢复 | 连审计一起回滚 |
| 上游未知 | operation 为 unknown | 人工核对上游，不自动重试 | 返回成功或自动再发 cancel/retry |
| 双仓发布中断 | 已推提交保留 | 前滚新版本 | 移动或删除已推 tag |

## 风险登记

| 风险 | 影响 | 缓解 | 任务 |
|---|---|---|---|
| 首位引导对象选错且没有替换证明 | 中。错误管理员会留到出现合格替换者 | 替换补偿和 409 | ADM-02 |
| 独立发布次数多 | 中。周期长 | 保持 G-07，不擅自改 G-12 | 全部代码卡 |
| 无关 WIP 和既有断链 | 高。会混提交或挡住文档门 | `DEP-ADM-01`、`DEP-ADM-04` | ADM-30 |
| trunk mega2 没有管理路由 | 高。空页面会被误认成没有管理员 | 503，不渲染空数据 | ADM-08 起 |
| client 比 Orion server 宽 | 高。多发字段会 400 | 创建体不含 source | ADM-16 |

## 性能与容量摘要

| 操作 | 单次成本 | 上限 | 验证 |
|---|---|---|---|
| 合格登录后的引导消费 | 一笔锁定事务 | 不依赖内存提示 | bootstrap 契约 |
| 列表 | 一页 | 最大 100 | 用户和审计契约 |
| 代码域成功读取 | 1 次探测加业务调用 | 名单 2，队列页 3 | 对应契约计数 |
| Orion 日志 | 一个上游流 | 不累积全量正文 | logs 契约 |

## 兼容与文档收口

- [ ] `docs/implementation/system-admin.md` 与 `code-readme-settings.md` 随对应卡更新。
- [ ] `docs/configuration.md`、`env.example`、`.env.test.example` 在 `ADM-02` 更新。
- [ ] `README.md` 与 `README.zh.md` 为 N/A：产品一句话定位不变。
- [ ] 各卡 E2E catalog 与 `TEST-CATALOG.md` 随卡更新。
- [ ] 全库链接守卫只在 `DEP-ADM-04` 解除后作为通过标准。
- [ ] 三份记账文件随每张卡更新，入库时不得夹带无关 WIP。

## 实施证据汇总

| 任务 | 时间（UTC） | review 结论 | Verification 摘要 | 文档门 | 提交 SHA | 推送门 | 发布 |
|---|---|---|---|---|---|---|---|
| ADM-18 | 2026-11-29 08:42:00 UTC | 本地 Verification 通过；双仓发布未做（`DEP-ADM-06` 仍未书面裁定，且用户要求不等待质量门再开下一卡） | `legacy-auth-admin-closed.spec.ts` 1 passed；`feishu-login-request.spec.ts` 5 passed | `system-admin.md` 已建 | `77888a810d78a066806f29fb09007d7ab047c03d` | 推送 `d73ccaa..77888a8`；`quality` 由后续卡补记 | 未发布 |
| ADM-01 | 2026-11-29 08:46:00 UTC | 本地 Verification 通过；双仓发布未做 | `migrate.test.ts` 14 passed；`role-scope.test.ts` 70 passed | `system-admin.md` 补了表说明 | `f312105b43ea915a2c4927ef95e63e8dad15224c` | 推送 `77888a8..f312105`；`quality` 由后续卡补记 | 未发布 |
| ADM-17 | 2026-11-29 08:48:00 UTC | 本地 Verification 通过；双仓发布未做 | `migrate.test.ts` 与 `schema.test.ts` 共 17 passed | `system-admin.md` 补了审计表 | `0234f93` | 推送 `f312105..0234f93`；`quality` 由后续卡补记 | 未发布 |
| ADM-19 | 2026-11-29 08:52:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-login-proof.spec.ts` 1 passed；`signup.test.ts` 32 passed | `system-admin.md` 补了飞书证明 | `dcc063a` | 推送 `0234f93..dcc063a`；`quality` 由后续卡补记 | 未发布 |
| ADM-33 | 2026-11-29 08:54:00 UTC | 本地 Verification 通过；双仓发布未做 | `social-providers.test.ts` 3 passed；`system-admin-login-proof.spec.ts` 1 passed | `system-admin.md` 补了关联边界 | `1dd4fa1` | 推送 `dcc063a..1dd4fa1`；`quality` 由后续卡补记 | 未发布 |
| ADM-35 | 2026-11-29 08:58:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-login-proof.spec.ts` 2 passed；`social-providers.test.ts` 3 passed | `system-admin.md` 补了 legacy/Google 凭证 | `3a9e515` | 推送 `1dd4fa1..3a9e515`；`quality` 由后续卡补记 | 未发布 |
| ADM-31 | 2026-11-29 09:01:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-bootstrap-seal.spec.ts` 1 passed | `system-admin.md` 与 `configuration.md` 补了引导名单 | `8666fb6` | 推送 `3a9e515..8666fb6`；`quality` 由后续卡补记 | 未发布 |
| ADM-02 | 2026-11-29 09:44:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-bootstrap.spec.ts` 1 passed | `system-admin.md` 补了消费与补偿脚本 | `055f77f` | 推送 `8666fb6..055f77f`；`quality` 由后续卡补记 | 未发布 |
| ADM-36 | 2026-11-29 09:48:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-bootstrap-wire.spec.ts` 1 passed | `system-admin.md` 补了 legacy/Google 接线 | `a0df6b7` | 推送 `055f77f..a0df6b7`；`quality` 由后续卡补记 | 未发布 |
| ADM-03 | 2026-11-29 09:52:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-me.spec.ts` 1 passed；`system-admin-gate.test.ts` 3 passed | `system-admin.md` 补了系统门 | `fba8ff1` | 推送 `a0df6b7..fba8ff1`；`quality` 由后续卡补记 | 未发布 |
| ADM-34 | 2026-11-29 09:54:00 UTC | 本地 Verification 通过；双仓发布未做 | `adapter-errors.test.ts` 2 passed；`errors.test.ts` 2 passed | `system-admin.md` 补了错误码 | `2dda9b8` | 推送 `fba8ff1..2dda9b8`；`quality` 由后续卡补记 | 未发布 |
| ADM-20 | 2026-11-29 09:58:00 UTC | 本地 Verification 通过；双仓发布未做 | Playwright `system-admin-entry.spec.ts` 1 passed；`system-admin-entry.test.tsx` 1 passed | `system-admin.md` 补了入口 | `f2fd143` | 推送 `2dda9b8..f2fd143`；`quality` 由后续卡补记 | 未发布 |
| ADM-04 | 2026-11-29 10:02:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-role.spec.ts` 1 passed；`system-admin-role.test.ts` 1 passed | `system-admin.md` 补了角色变更 | `41e18d0` | 推送 `f2fd143..41e18d0`；`quality` 由后续卡补记 | 未发布 |
| ADM-21 | 2026-11-29 10:11:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-ban.spec.ts` 1 passed；`mega2-session.test.ts` 23 passed | `system-admin.md` 补了禁用 | `415784e` | 推送 `41e18d0..415784e`；`quality` 由后续卡补记 | 未发布 |
| ADM-05 | 2026-11-29 10:15:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-users-list.spec.ts` 1 passed；Playwright `system-admin-users.spec.ts` 1 passed | `system-admin.md` 补了用户列表 | `c19ef88` | 推送 `415784e..c19ef88`；`quality` 由后续卡补记 | 未发布 |
| ADM-06 | 2026-11-29 10:18:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-audit.spec.ts` 1 passed；Playwright `system-admin-audit.spec.ts` 1 passed | `system-admin.md` 补了审计读取 | `f2c2b01` | 推送 `c19ef88..f2c2b01`；`quality` 由后续卡补记 | 未发布 |
| ADM-07 | 2026-11-29 10:26:00 UTC | 本地 Verification 通过；双仓发布未做 | `mega-site-settings.spec.ts` 9 passed | `code-readme-settings.md` 与 `system-admin.md` 补了授权 | `9b531ba` | 推送 `f2c2b01..9b531ba`；`quality` 由后续卡补记 | 未发布 |
| ADM-32 | 2026-11-29 10:31:00 UTC | 本地 Verification 通过；双仓发布未做 | `settings-section.test.ts` 2 passed；Playwright `system-admin-code-readme.spec.ts` 1 passed | `code-readme-settings.md` 补了后台编辑页 | `e916938` | 推送 `9b531ba..e916938`；`quality` 由后续卡补记 | 未发布 |
| ADM-08 | 2026-11-29 10:37:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-code-admins.spec.ts` 4 passed；Playwright 1 passed | `system-admin.md` 补了代码门 | `9dc74a5` | 推送 `e916938..9dc74a5`；`quality` 由后续卡补记 | 未发布 |
| ADM-09 | 2026-11-29 10:44:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-groups-read.spec.ts` 2 passed；Playwright 1 passed | `system-admin.md` 补了组读取 | `fb8af65` | 推送 `9dc74a5..fb8af65`；`quality` 由后续卡补记 | 未发布 |
| ADM-22 | 2026-11-29 10:51:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-group-create.spec.ts` 3 passed；Playwright 1 passed | `system-admin.md` 补了创建组 | `98d0963` | 推送 `fb8af65..98d0963`；`quality` 由后续卡补记 | 未发布 |
| ADM-10 | 2026-11-29 11:08:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-group-update.spec.ts` 4 passed；Playwright 1 passed | `system-admin.md` 补了更新组 | `04b07a9` | 推送 `98d0963..04b07a9`；`quality` 由后续卡补记 | 未发布 |
| ADM-23 | 2026-11-29 11:24:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-group-delete.spec.ts` 3 passed；Playwright 1 passed | `system-admin.md` 补了删除组 | `108073a` | 推送 `04b07a9..108073a`；`quality` 由后续卡补记 | 未发布 |
| ADM-11 | 2026-11-29 11:50:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-group-members-add.spec.ts` 3 passed；Playwright 1 passed | `system-admin.md` 补了添加成员 | `cc8d88c` | 推送 `108073a..cc8d88c`；`quality` 由后续卡补记 | 未发布 |
| ADM-24 | 2026-11-29 12:12:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-group-member-remove.spec.ts` 4 passed；Playwright 1 passed | `system-admin.md` 补了移除成员 | `aa1d467` | 推送 `cc8d88c..aa1d467`；`quality` 由后续卡补记 | 未发布 |
| ADM-25 | 2026-11-29 12:47:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-notification-list.spec.ts` 2 passed；Playwright 1 passed | `system-admin.md` 补了通知事件类型 | `c7cffab` | 推送 `aa1d467..c7cffab`；`quality` 由后续卡补记 | 未发布 |
| ADM-12 | 2026-11-29 13:18:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-notification-update.spec.ts` 4 passed；Playwright 1 passed | `system-admin.md` 补了通知更新 | `2f8c54e` | 推送 `c7cffab..2f8c54e`；`quality` 由后续卡补记 | 未发布 |
| ADM-13 | 2026-11-29 13:59:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-push-queue-read.spec.ts` 2 passed；Playwright 1 passed | `system-admin.md` 补了 push queue 读取 | `f0fb591` | 推送 `2f8c54e..f0fb591`；`quality` 由后续卡补记 | 未发布 |
| ADM-26 | 2026-11-29 14:08:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-push-queue-run.spec.ts` 3 passed；Playwright 1 passed | `system-admin.md` 补了暂停和恢复 | `05ca0e3` | 推送 `f0fb591..05ca0e3`；`quality` 由后续卡补记 | 未发布 |
| ADM-27 | 2026-11-29 14:12:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-push-queue-hard-stop.spec.ts` 2 passed；Playwright 1 passed | `system-admin.md` 补了解除 hard stop | `92cb800` | 推送 `05ca0e3..92cb800`；`quality` 由后续卡补记 | 未发布 |
| ADM-14 | 2026-11-29 14:16:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-push-queue-cancel.spec.ts` 3 passed；Playwright 1 passed | `system-admin.md` 补了取消队列项 | `510735f` | 推送 `92cb800..510735f`；`quality` 由后续卡补记 | 未发布 |
| ADM-15 | 2026-11-29 14:25:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-orion-get.spec.ts` 2 passed；`orion-authz.test.ts` 6 passed；Playwright 1 passed | `system-admin.md` 补了 Orion 读取 | `169f159` | 推送 `510735f..169f159`；`quality` 由后续卡补记 | 未发布 |
| ADM-28 | 2026-11-29 14:30:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-orion-logs.spec.ts` 2 passed；Playwright 1 passed | `system-admin.md` 补了日志跟随 | `407ab2b` | 推送 `169f159..407ab2b`；`quality` 由后续卡补记 | 未发布 |
| ADM-16 | 2026-11-29 14:46:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-orion-create.spec.ts` 3 passed；Playwright 1 passed | `system-admin.md` 补了创建任务 | `ac96800` | 推送 `407ab2b..ac96800`；`quality` 由后续卡补记 | 未发布 |
| ADM-29 | 2026-11-29 14:51:00 UTC | 本地 Verification 通过；双仓发布未做 | `system-admin-orion-retry.spec.ts` 3 passed；Playwright 1 passed | `system-admin.md` 补了重试任务 | 本提交 | 推送后由 ADM-30 补记 | 未发布 |

## Review log

| Round | Scope | Result | P0/P1 | P2 处置 | Evidence |
|---|---|---|---|---|---|
| R1 | Codex 对初稿 16 卡的只读评审 | FAIL | P0-01 登录证明、P0-02 遗留 admin 入口；P1-01 至 P1-13 见本次修订历史 | P2-01：自审不再占用 Result 列。新增测试在各卡 Verification 标注 `(new)` | 2026-11-28 Codex 输出。本表登记后已按 P0/P1 修订，待 R2 |
| R2 | Codex 对修订稿的只读复审 | FAIL | P0-01 飞书本次邮箱；P1-01 至 P1-10 见 2026-11-28 05:05:00 UTC 修订行 | 无新的未处理 P2 | 计划 SHA-256 `f8c86c8b5730afcaab4c132a41416ff73aafe36bd1097d193dbc45c606c7a25d`。修订后待 R3 |
| R3 | Claude 对 R2 修订稿的只读复审 | FAIL | P1-1 至 P1-7：补上 `ADM-31`、补偿脚本验收、登录路径写集、12 条路径验收、`ADM-18` minor 的其余口径、`recovery_json`、禁用不再要求 proof | 见 Claude 输出的 P2 | 2026-11-28 Claude R3。修订后待 R4 |
| R4 | Codex 与 Claude 对 R3 修订稿的只读复审 | FAIL | P0：GitHub 隐式关联；P1：撤销不能依赖 proof、替换/消费共锁、重放结果、504 映射、ADM-07 页面验收、ADM-19/02 规模 | 见本轮 P2 | 2026-11-28 输出。已新增 `ADM-33` 并修订 |
| R5 | Codex 与 Claude 对 R4 修订稿的只读复审 | FAIL | P0：历史 GitHub 关联、升权前旧会话；P1：Google 可信提供方、legacy/OAuth 正向 proof、撤销补偿、依赖与规模 | 见本轮 P2 | 2026-11-28 输出。已新增会话级凭证和 `ADM-34` |
| R6 | Codex 与 Claude 对 R5 修订稿的只读复审 | FAIL | P0：升权前旧会话、legacy 显示名主体；P1：飞书签发、历史关联处置、会话故障 503、错误映射顺序、重放错误码、T-1、粒度 | 见本轮 P2 | 2026-11-28 输出。已补凭证签发条件、usr_<id> 主体和错误映射顺序 |
| R7 | Codex 与 Claude 对 R6 修订稿的只读复审 | FAIL | P0：legacy 主体未落地、legacy 旧会话；P1：依赖环、历史 GitHub 删除、首位路径、503 入口、粒度 | 见本轮 P2 | 2026-11-28 输出。已改为飞书代码主体、ADM-35 拆分 |
| R8 | Codex 与 Claude 对 R7 修订稿的只读复审 | FAIL | P1：ADM-02 依赖后续 me、GitHub 持续拦截、ADM-35 凭证条件、ADM-31 计数 | 见本轮 P2 | 2026-11-28 输出。已把 me 验收归 ADM-03，GitHub 永不签发凭证 |
| R9 | Codex 与 Claude 对 R8 修订稿的只读复审 | FAIL | P1：ADM-19 误验收 me、OAuth 与 GitHub 规则、ADM-35 验收后续门、ADM-02/35 写集与规模 | 见本轮 P2 | 2026-11-28 输出。已统一 GitHub 为不写、不消费、不签发，并修正写集 |
| R10 | Codex 对 R9 修订稿的只读复审 | FAIL | P1：GitHub proof 条款仍冲突、ADM-02 缺 Google/启动接线、ADM-35 规模摘要不一致 | 见本轮 P2 | 2026-11-28 输出。已新增 `ADM-36` 并统一 GitHub 条款 |
| R11 | Codex 与 Claude 对 R10 修订稿的只读复审 | FAIL | P1：legacy 消费接线、`packages/auth` 不能导入 `apps/web` | 见本轮 P2 | 2026-11-28 输出。已新增 ADR-ADM-10，并由 `apps/web/lib/auth.ts` 注入回调 |
| R12 | Codex 与 Claude 对 R11 修订稿的只读复审 | FAIL | P1：`ADM-36` 消费后未给本次会话签发凭证；`ADM-03` 依赖写成 `ADM-02`；`ADM-36` 拆分未写入修订历史、Split 和 Phase 0/M0 | P2：`ADM-35` 规模漏列 `auth.ts`；追溯表落点不全；ADR-ADM-10 缺 `Revisit when`；README 仍停在 R10。均已在本轮修订 | 2026-11-29 Codex 与 Claude 输出。修订后待 R13 |
| R13 | Codex 与 Claude 对 R12 修订稿的只读复审 | PASS | 无未关闭 P0/P1 | P2 不阻断：`ADM-03` 落点未列 `apps/web/lib`；`DEP-ADM-04` 证据过时且 `check-docs-links.sh` 现为退出码 0；`ADM-36` 的 rollback 仍为 `revert`；回调措辞可能与 `ADM-35` 重复；`ADM-32`/`ADM-34` 未逐项写入 Phase 1/2。留待开工前按需修订，不改变本轮已通过的任务语义 | 2026-11-29 08:16:12 UTC Codex 与 Claude 输出 |

## 非目标与延后项

| ID | 延后内容 | 原因 | 重启条件 | 承接位置 |
|---|---|---|---|---|
| DEFER-ADM-01 | Orion 列表、取消、targets、worker 状态和 WebSocket 管理页 | pin 的 `router()` 没有这些 JSON 路由 | 新 revision 注册路径并更新 pin | 新日期计划 |
| DEFER-ADM-02 | bot 安装和 token | 一次性明文不进本期 | 用户明确要求并规定展示方式 | 新日期计划 |
| DEFER-ADM-03 | image、presign、VM、terminal、scheduler | 没有已发布的管理契约 | orion2 对应契约发布 | 新日期计划 |
| DEFER-ADM-04 | 第三种系统角色 | 用户要求暂时只有两种角色 | 用户要求新增 | 新日期计划 |
| DEFER-ADM-05 | 回填升级前的历史登录证明 | 旧会话不能证明邮箱所有权 | 不回填。用户重新合格登录 | 无 |
| DEFER-ADM-06 | 禁用时撤销 mega2 SSH key、access token 和已发出的 collab ticket | 删除 megaui session 不能撤销这些凭据 | 用户要求禁用同时切断 git 与协作连接 | 新日期计划 |

## 完成判据

- [ ] 粒度审计表与各卡 `Granularity` 一致，没有未登记的 L 卡。
- [ ] `ADM-18` 至 `ADM-30` 都是 `done` / `complete`。延后项仍在 `DEFER-ADM-*`。
- [ ] 每张卡的 Verification 已运行，必需用例零跳过。
- [ ] 收口时 `CMD-01`、`CMD-03`、`CMD-05`、`CMD-02` 与适用守卫全绿。
- [ ] 文档、i18n 和 E2E catalog 已按卡同步。
- [ ] 两张迁移的前滚和中断恢复已验证。其它卡按自己的 `Rollback mode` 核对，不把 git revert 写成万能恢复。
- [ ] 代码 review 为 `PASS`，P0/P1 已关闭。
- [ ] 每张代码卡完成自己的双仓发布。`ADM-18` 与 `ADM-07` 是 minor。`ADM-30` 不发新版本。
- [ ] 没有新建证据目录。`ADM-29` 的 D 组写在 `ADM-30`。`ADM-30` 自身的 `quality` 由下一次 `plan-status.md` 例行同步补记。
- [ ] 修订历史包含成稿后的规范性变更。
- [ ] `plan-status.md` 与 `docs/plan/README.md` 已同步最终状态。
