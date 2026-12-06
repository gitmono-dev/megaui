# Bot 管理后台、短期动态 Grant 与专用 Bot API 计划（2026-12-01）

> **模板版本:** 遵循 [`plan-template.md`](plan-template.md) `v1.0`（2026-11-28 起生效）。
> **维护与证据规则（强制）：**
> - 本计划成稿即在 [`README.md`](README.md)「文件列表」与 [`plan-status.md`](plan-status.md)「一、计划一览」各登记一行；每推进或完成一张任务卡，在同一精确提交中同步更新本计划状态字段与 [`plan-status.md`](plan-status.md)（UTC 秒级时间 `YYYY-MM-DD HH:MM:SS UTC`）。
> - 所有测试摘要、计数、提交 SHA、run ID、A–D 组门与发布证据均写入本文件「实施证据汇总」或各卡 `Current evidence`，**严禁**在仓库内新建证据文件或证据文件夹。
> - **终止链末端提交例外：** 组外终态仅证据收口卡 `BOT-17` 为纯文档记账提交，其自身推送触发的 `ci.yml` / `quality` 远端 D 组结果允许不在该提交内自引用，按 `plan-template.md`「使用规则」由下一次 `plan-status.md` 例行同步补记实际观察状态（未结束保持 `remote-pending`）。

## 文档职责

本文规划 `megaui` 侧 Plan B（Bot 管理后台、短期动态 Grant 委托与专用 Bot HTTP API），与 `../mega2/docs/plan/plan-20261201-service-principal-bot.md`（`SPB`）组成面向内部 Agent / `megagent` / `orion2` 的完整 Service Principal + on-behalf-of 委托体系：

1. **承接 [`plan-20261128-system-admin.md`](plan-20261128-system-admin.md) 遗留的 `DEFER-ADM-02`：** 在 `/[lang]/workspace/admin/bots` 落地系统管理员专属 Bot 安装、作用域/路径范围配置、2 槽并发安全 Token 轮换（`pg_advisory_xact_lock`）、一次性明文展示弹窗与软停用级联吊销（PG `BEFORE DELETE` 触发器 + `GC-15` 非 owner 运行角色守卫禁止物理删除）；
2. **人类同步签发短期动态 Grant：** 在设置页第 8 分区 `"bot-grants"` 落地普通用户同步签发短期委托 Grant（默认 `30m`、硬上限 `24h`、无续期接口、一次性 `mgrant_` 展示、一键吊销），运行时实时计算 `grant ∩ bot` 有效交集（区分 `effectiveScopes` 全局拒 `BOT_SCOPE_DENIED` 与 `effectivePathPrefixes` 仅阻断 `mega2` 路径域拒 `BOT_PATH_DENIED`）；
3. **专用 Bot HTTP API `/api/mega/bot/v1/**`（彻底隔离人类 Cookie）：** 独立双凭据鉴权（`Authorization: Bearer mbot_*` + `X-Mega-Bot-Grant: mgrant_*`）、无会话 FSL-156 委托人解析与 60s HS256 `X-Mega-Service-Assertion` 签名代理，首期开放 4 大受限能力面——Mega2 Code 只读（8 路由含 `/tree/{content-hash,dir-hash}`）、CL 只读（8 路由）+ 真实 3 类 CL 协作写（`comment`/`title`/`status[draft|open]`，硬禁代码提交/建 CL/merge/close/reopen；已移除的 `labels`/`assignees`/`reviewers`/`code_review` 记为 `DEFER-BOT-04`）、Traces 只读（9 路由，同形 `404` 与零 transcript 日志）、Docs 新建/读取/编辑与 Channels 新建/发言（硬禁 `dm`）——并在 Docs 与 Channels 前端透明渲染双主体归因徽标；
4. **数学原子的文档并发防覆盖协议（`ADR-BOT-04`）与零回归渐进 rollout：** 以 PG `FOR UPDATE` + 双版本列（`bot_write_epoch` 仅 Bot 写入递增、人类协同保存只核对不递增 → **双人实时协同编辑零 `409`**；`body_revision` 人类与 Bot 正文写入均递增 → Bot 写入强制 `expectedBodyRevision` 且必写 `mega_doc_versions`）+ 分代房间隔离（`container:doc:{id}` vs `container:doc:{id}:e{N}`，覆盖主编辑器、`use-doc-presence.ts` 与 `embed-live.tsx`）作为唯一权威原子安全围栏，辅以单实例 `collab-server` 按 `docId` 写锁作为活跃会话防打扰守卫；严格遵循 **expand → migrate all callers（含版本恢复 `page.tsx:279` 与 3 份 E2E）→ enforce** 顺序，保证逐卡推 `main` 零破坏。

本文只规划任务，不宣称实现完成。落地时每卡须先刷新源码锚点并逐项验收。

### 适用范围

- 数据库与迁移：`packages/database/drizzle/{<NNNN>_bot_tables_and_doc_epochs,<NNNN+1>_bot_delete_triggers}.sql`、`packages/database/src/schema/mega/{mega-bots,mega-docs,mega-chat,index}.ts`、`packages/database/src/{schema/mega/schema,migrate,role-scope}.test.ts`
- 核心与引擎：`packages/core/src/{types,collab/container}.ts`、`packages/engine/src/services/bots/*`、`packages/engine/src/services/docs/{docs,embed,types}.ts`、`packages/engine/src/services/chat/{members,messages,chat,types}.ts`、`packages/engine/src/services/collab/{internal-bridge,room-lock-client}.ts`
- 协作服与前端 UI：`apps/collab-server/src/{rooms,room-lock,internal-api,server}.ts`、`packages/ui/src/{composites/bot-attribution-badge,composites/chat-message,content/editor/plugins/collab,content/editor/collab/use-doc-presence,content/reader/embed-context,content/reader/embed-renderer,content/reader/embed-live}.tsx`、`apps/web/lib/{env,engine,adapter/handlers/*,bot-api/*}`、`apps/web/app/{api/mega/bot/v1/**,[lang]/workspace/admin/bots/**,[lang]/workspace/settings/**,[lang]/workspace/docs/**,[lang]/workspace/channels/**}`、`packages/i18n/src/locales/{zh-CN,en}.ts`
- 测试、文档与发布：13 份新增 HTTP 契约套件、4 份新增 Bot Playwright E2E + 3 份迁移既有文档 E2E（全部 7 份均同步对应 `apps/web/tests/e2e/catalog/*.md` 与 `TEST-CATALOG.md`）+ 1 份最终树真实服务端保存与发布 E2E（`workspace-docs-publish.spec.ts`）、真实存在目录下的 `docs/implementation/{system-admin,feishu-login,bot-delegated-api,chat-collab-protocol,document-page-features,embed-references}.md` 与 `docs/configuration.md`、`env.example`/`.env.test.example`，以及 `REL-BOT-01` 末尾唯一双仓 `patch` 发布（以 `../mega2/Cargo.toml` 为唯一权威版本面）

### 非目标

- 不允许 Bot 提交代码、Git push、创建 CL、合入 CL、关闭/重开 CL、删除文档或访问任何系统管理员/私信 `dm` 路由
- 不实现 Bot 以 Yjs 协作者身份实时进入活房间共编，不实现多实例 `collab-server` 分布式写锁（`DEFER-BOT-01`）
- 不实现 Bot 文档 Markdown 导入/导出（`DEFER-BOT-02`，依赖 `DEFER-RN-22`）
- 不实现外部 Agent 异步推送 Grant 审批流（`DEFER-BOT-03`，首期锁定人类在设置页同步签发）
- 不虚构 `mega2` 已移除的 CL `labels`/`assignees`/`reviewers`/`code_review` HTTP 接口（`DEFER-BOT-04`）
- 不改动 `orion2` 独立 HMAC V2 CI 回调通道 `PUT /api/v1/cl/{link}/checks/ci`
- 不触碰 Better Auth 纯人类会话配置（由前置 `HSG` 计划锁定，本计划仅在 `BOT-36` 做隔离回归）
- 不修改 `megaui` 私有 monorepo `package.json` 版本号（按 `plan-template.md:287` ER-08，权威版本面仅为 `../mega2/Cargo.toml`）

### 成功定义

- 系统管理员在 `/[lang]/workspace/admin/bots` 完成 Bot 安装、范围收紧、2 槽 Token 轮换与一次性明文展示（关闭清内存、零持久化、审计零明文）及软停用级联吊销，关闭 `DEFER-ADM-02`
- 人类用户在设置页 `"bot-grants"` 同步签发短期 Grant（默认 `30m`/上限 `24h`/无续期/一次展示/一键吊销），管理员收紧 Bot 后运行时 `grant ∩ bot` 交集即时生效，纯 Docs/Channels 与混合 Grant 的空 `effectivePathPrefixes` 分流准确
- `/api/mega/bot/v1/**` 独立于人类 Cookie 与 Better Auth，经 60s HS256 断言代理全部白名单 Code/CL/Traces 路由并硬禁全部代码写/合入/管理/私信路由
- PG `bot_write_epoch`/`body_revision` 原子 CAS + 全量分代房间消费者（编辑器/presence/live-embed）+ 版本恢复与 E2E 迁移 + HTTP 必填 `expectedBotWriteEpoch` + 分代重载草稿隔离，杜绝任何人类与 Bot 互相静默覆盖且双人并发同 epoch 保存零 `409`
- Docs 与 Channels 清晰展示双主体归因徽标（同委托人相邻人类/Bot 消息不误折叠），`BOT-15` 严格 no-code 7 表面兼容审计确认 `patch` 后经 `BOT-16` 完成唯一双仓 `patch` 发布与 `BOT-17` 终态收口

## 事实基线

> 所有行号与源码锚点核对于 `2026-12-01`（`megaui` HEAD `e323c46b90086f67c60bbbb20e6094cdab3af8fa`；`../mega2` 参照固定于 `c4a43193447d`；模板 `plan-template.md` `v1.0`）。开工当天必须重新核对。

| 类别 | 当前事实 | 证据 |
|---|---|---|
| 数据库与迁移 | 共 22 张表（`packages/database/src/schema/mega/schema.test.ts:55,83`）；`megaDocs` 位于 `mega-docs.ts:30`，`megaMessages` 位于 `mega-chat.ts`；`chat.ts:144,163` 与 `messages.ts:170,180` 执行 `select().from(megaMessages)`；Drizzle `_journal.json` 当前末项为 `0032`；本仓 GC-15 为部署级非 owner 运行角色模型（无固定 `megaui_app` 角色） | `packages/database/src/schema/mega/schema.test.ts:55,83`；`packages/database/drizzle/meta/_journal.json`；`packages/database/src/migrate.test.ts:44-82`；`docs/implementation/feishu-login.md:631-639` |
| 编辑器、版本恢复与分代消费者 | `apps/collab-server/src/server.ts:104,131` 设 `unloadImmediately: true` 且 `:131` 重包装 `CollabAuthError` 会丢 `reason`；`internal-api.ts:32` 提供 `timingSafeTokenEqual`；`doc-writer.tsx:176-235,288` 用 `draftBody ?? doc.body` 且 `:226-228` 对 `400` 仅弹通用错误；`docs/[docId]/page.tsx:279-282` 版本恢复与 3 份 E2E 直接带 `body` POST `/save`；`use-doc-presence.ts:23-60` 与 `embed-live.tsx:45,156` 各内联硬编码 `container:doc:{docId}`；`docs.ts:434` 仅在 `summary !== undefined` 时写 `mega_doc_versions` | `apps/collab-server/src/{server,internal-api}.ts`；`apps/web/app/[lang]/workspace/docs/components/doc-writer.tsx:176-235,288`；`apps/web/app/[lang]/workspace/docs/[docId]/page.tsx:279-282`；`packages/ui/src/content/editor/collab/use-doc-presence.ts:23-60`；`packages/ui/src/content/reader/embed-live.tsx:45,156`；`packages/engine/src/services/docs/docs.ts:371-470` |
| 内部桥接与 Chat | `packages/engine/src/services/collab/internal-bridge.ts:175-277` 提供 `postInternal` 与 `appendCollectionChild`；`members.ts:330-366` `createChannel` 自开事务；`chat-message.tsx:33,53` 为消息头渲染；`message-list.tsx:96` 仅按 `prev.author.id === message.author.id` 折叠相邻消息（无时间差条件） | `packages/engine/src/services/collab/internal-bridge.ts:175-277`；`packages/engine/src/services/chat/members.ts:330-366`；`packages/ui/src/composites/chat-message.tsx:33,53`；`apps/web/app/[lang]/workspace/channels/components/message-list.tsx:96` |
| 管理面、设置页与文档目录 | `plan-20261128-system-admin.md` 移交 `DEFER-ADM-02`（见 `plan-status.md:171`）；`settings-section.ts` 现有 7 个设置分区；`plan-20261201-human-session-guard.md`（`e323c46b9008`）锁定纯人类 Cookie 会话隔离；仓库文档实际位于 `docs/configuration.md` 与 `docs/implementation/*.md`（无 `docs/architecture/` 或 `docs/user-guide/`） | `docs/plan/plan-status.md:171,242-245`；`apps/web/app/[lang]/workspace/settings/settings-section.ts`；`docs/implementation/` |
| 跨仓 `mega2` 路由（`@c4a43193447d`） | `preview_router.rs:61-94,488` 提供 8 条只读/diff-preview 路由；`cl_router.rs:34-55` 提供 8 条只读 + 3 条真实协作写（`comment`/`title`/`status`），`mod.rs:79-94` 已移除 `labels`/`assignees`/`reviewers`/`code_review`；`traces_router.rs:28-39` 提供 9 条 GET 路由 | `../mega2@c4a43193447d:src/api/router/{preview_router,cl_router,traces_router,mod}.rs` |

### 当前缺口

| ID | 缺口 | 影响 | 证据 | 计划动作 |
|---|---|---|---|---|
| GAP-BOT-01 | 缺少 Bot/Token/Grant 原子迁移与 Drizzle Schema、禁删触发器、GC-15 运维授权规范与文档双版本列 | 无法持久化 Bot、2 槽 Token、短期 Grant 与归因/并发状态 | `packages/database/src/schema/mega/schema.test.ts:55,83` | `BOT-01`、`BOT-31` |
| GAP-BOT-02 | `@megaui/engine` 缺少 Bot CRUD、软停用级联、2 槽 Token 并发锁与动态 Grant 运行时交集 | 无单一业务领域源实现 `grant ∩ bot` 实时收紧与一次性秘密 | `packages/engine/src/index.ts` | `BOT-02`、`BOT-32`、`BOT-19`、`BOT-03`、`BOT-33`、`BOT-26` |
| GAP-BOT-03 | 系统管理员后台缺 Bot 安装与一次性 Token 展示（`DEFER-ADM-02`）；设置页缺人类同步签发 Grant UI | 管理员与普通用户无安全管理/授权入口 | `docs/plan/plan-status.md:171`；`settings-section.ts` | `BOT-04`、`BOT-27`、`BOT-05`、`BOT-34`、`BOT-06`、`BOT-20`、`BOT-35` |
| GAP-BOT-04 | 缺少隔离人类 Cookie 的 `/api/mega/bot/v1/**` 双凭据网关、60s HS256 断言签名器与 Mega2 代理 | 内部 Agent 无法受控调用 Mega2 Code/CL/Traces | `apps/web/app/api/mega/` | `BOT-07`、`BOT-21`、`BOT-36`、`BOT-08`、`BOT-22`、`BOT-09` |
| GAP-BOT-05 | 现有文档编辑器、版本恢复、presence、live-embed 与 `collab-server` 缺乏双列 CAS 与分代房间隔离 | 离线旧 `Y.Doc`、版本恢复、无版本保存或分代重载旧草稿可能产生 `400` 回归或静默覆盖 | `docs.ts:371-470`；`doc-writer.tsx:176-235`；`page.tsx:279-282`；`use-doc-presence.ts:23-60`；`embed-live.tsx:45,156` | `BOT-10`、`BOT-37`、`BOT-42`、`BOT-28`、`BOT-29`、`BOT-30`、`BOT-41`、`BOT-44`、`BOT-43`、`BOT-40`、`BOT-45`、`BOT-11`、`BOT-38`、`BOT-23` |
| GAP-BOT-06 | 缺少 Bot Channels 创建/发言接口与 Docs/Channels 双主体归因徽标（及同委托人消息防误折叠） | Bot 无法协作建频道/发言，用户无法区分 Bot 代发与本人发言 | `members.ts:330`；`message-list.tsx:96`；`chat-message.tsx:33` | `BOT-12`、`BOT-24`、`BOT-13`、`BOT-18`、`BOT-14`、`BOT-39` |

## 与其它计划的关系

| 计划/文档 | 关系 | 本计划处理 |
|---|---|---|
| [`plan-20261201-human-session-guard.md`](plan-20261201-human-session-guard.md)（`HSG`，`e323c46b9008`） | 前置 Plan A（`DEP-BOT-01`） | 须待 `HSG-05` 达 `done / complete` 后才可启动 `BOT-01` 编码；`BOT-36` 回归 `get-session` 隔离 |
| [`plan-20261128-system-admin.md`](plan-20261128-system-admin.md) | 上游移交来源（`DEP-BOT-03` / `DEFER-ADM-02`） | `BOT-04`/`27`/`05`/`34` 完整承接，于 `BOT-17` 正式关闭 `DEFER-ADM-02` |
| `../mega2/docs/plan/plan-20261201-service-principal-bot.md`（`SPB`，`../mega2@c4a43193447d`） | 对偶跨仓 Plan B（`DEP-BOT-02` & `DEP-BOT-04`） | 共享 60s HS256 断言契约与真实路由表；`SPB` 先完成双仓发版后 `BOT-01` 才推 `megaui` `main` |
| [`plan-template.md`](plan-template.md) `v1.0` / [`AGENTS.md`](../../AGENTS.md) | 模板与工程规范基线 | 严格遵守 `G-01..G-12`、`ER-01..ER-14` 与 `GC-01..GC-15` |

## 评审结论与修订记录

| 维度 | 结论 | 修订动作 |
|---|---|---|
| 主干逐卡零回归与版本恢复闭环 | 彻底消除 R4/R5 暴露的中间/升级窗破坏：① 遵循 `RN-07` 先例将原 `BOT-25` 并回 `BOT-01` 退役，单提交原子落地 Drizzle Schema + `db:generate` SQL + 快照链与用户外键 `RESTRICT`，兼顾零未迁列与零快照漂移；② 严格按 Expand → Migrate → Enforce 推进：`BOT-29` 同步打通 PG 与 HTTP 可选 `expectedBotWriteEpoch` 透传（带真实 HTTP `409` 契约）→ `BOT-30`（扩展 `collab.test.ts`）→ `BOT-41`（`doc-writer.tsx` 分代与草稿只读隔离）→ `BOT-44`（版本恢复 + 3 份直接 `/save` E2E + 3 份 catalog 与 `TEST-CATALOG.md`）→ `BOT-43`（presence + live-embed）→ 纯开关 `BOT-40`（缺省字段抛既有 `MegaConflictError` 返 **`409 MEGA_CONFLICT`** 直接命中升级前已开旧标签页既有冲突刷新态，配合 `BOT-29` `botWriteEpoch > 1` 引擎兜底确保回滚安全，并实跑 4 份真实服务端文档 E2E）→ 独立 Bot 专用事务原语 `BOT-45`；③ `BOT-29`/`BOT-23` 强制 Bot 编辑写 `mega_doc_versions`、`BOT-28` 在 `server.ts:131` 保留 `error.reason` | 并回 `BOT-25` 至 `BOT-01` 并拆出 `BOT-45`（维持 44 张活动卡），全量中间提交绿灯 |
| 可执行命令、真实路径与 GC-15 模型 | 全量 44 卡改用真实根命令（`pnpm vitest run <path> --reporter=verbose`、DB/迁移/契约必带 `CI=true`、`pnpm exec playwright test <spec>`、`CMD-03` 与 `CMD-05` 严格对齐 `AGENTS.md`）；全部文档落点统一到真实目录 `docs/implementation/*.md` 与 `docs/configuration.md`；修正 `packages/database/src/schema/mega/schema.test.ts` 与 `TEST-CATALOG.md` 同步；`BOT-31` 全面对齐本仓 GC-15 部署级非 owner 运行角色模型（移除虚构 `megaui_app`/`megaui_admin`） | 同步修正 `Full-suite trigger` 客观命中（`T-1`/`T-2`/`T-3`/`T-5`）、`BOT-36` `M` 规模、`BOT-07` 去根 `.` 落点 |
| 模板完整性、ER-08 版本面与 `BOT-15` 审计边界 | 补齐 `plan-template.md` `v1.0` 全部强制章节（`字段全局默认与例外`、`发布者`、`里程碑验收与回滚`、`故障恢复矩阵`、`风险登记`、`性能与容量摘要`、`兼容与文档收口`、`资源与清理` 列、`ER-01..ER-14`）；`REL-BOT-01` 逐字补录 `2026-12-01 15:02:34 UTC` 用户指令；`BOT-16`/`BOT-17` 版本面严格收口至 `../mega2/Cargo.toml` + `Cargo.lock`（不动 `megaui` `package.json`）；`BOT-15` 保持严格 no-code、`C/D coverage from: self + BOT-16`、移出跳过的 `workspace-collab.spec.ts` | 全量 44 卡经脚本自动化校验严格单谓词、零违背 |

### 修订历史

| 时间 | 触发 | 变更内容 | 原卡 → 新卡 | 受影响的引用 |
|---|---|---|---|---|
| `2026-12-01 18:21:00 UTC` | 首次建档 | 按 `plan-template.md` `v1.0` 起草 `BOT-01..BOT-17` 完整计划并纳入 `REL-BOT-01` | — | 全文首次建档与索引登记 |
| `2026-12-01 19:07:01 UTC` | R1 双审（Codex FAIL + Claude FAIL）修复 | 引入写锁租约、运行时 `grant ∩ bot` 交集、`DEP-BOT-04`、JWT 4-scope 交集、真实 `mega2` 路由、`DEFER-BOT-04`、禁删触发器、独立审计卡 `BOT-15` 与 G-03 拆分（至 24 卡） | 拆出 `BOT-18..BOT-24`（共 24 卡） | 全文、`plan-status.md`、`README.md` |
| `2026-12-01 19:31:19 UTC` | R2 双审（Codex FAIL + Claude FAIL）修复 | 增拆 `BOT-25..BOT-30`（共 30 卡），明确纯 Docs/Channels 空路径交集规则、修复 `BOT-24` 前驱自引用、逐文件拆分 VER 并补齐 `ON DELETE` 与同事务 `createChannel` | 拆出 `BOT-25..BOT-30`（共 30 卡） | 全文、`plan-status.md`、`README.md` |
| `2026-12-01 20:15:35 UTC` | R3 双审（Codex FAIL + Claude FAIL）修复 | 重写 `ADR-BOT-04` 改用双列 PG 原子 CAS（`bot_write_epoch` + `body_revision`）+ 分代房间 `:e<N>` + `collab-server` 防打扰写锁；增拆 `BOT-31..BOT-42` 至 42 卡 | 拆出 `BOT-31..BOT-42`（共 42 卡） | 全文、DAG、审计表、42 张卡、`plan-status.md`、`README.md` |
| `2026-12-01 20:42:21 UTC` | R4 双审（Codex FAIL：0 P0 / 7 P1 / 1 P2；Claude FAIL：1 P0 / 11 P1 / 11 P2）全量闭环 | ① 彻底关闭 Claude P0-1 与 Codex P1-1/P1-2 & Claude P1-4/P1-5/P1-11：将 `BOT-25`（SQL 迁移）调至 `BOT-01`（Drizzle Schema）之前；采用 expand → migrate → enforce 顺序重排 `BOT-29` → `BOT-30` → `BOT-41`（分代重载强制以服务端正文初始化 + 旧草稿只读恢复区 + `400` 刷新提示）→ 新增 `BOT-44`（迁移 `page.tsx:279` 版本恢复与 3 份既有直接 `/save` E2E）→ 新增 `BOT-43`（迁移 `use-doc-presence.ts` 与 `embed-live.tsx` 消费分代房间）→ `BOT-40`（最后开启 HTTP 强校验与真实不跳过双人零 `409` 契约）；② 关闭 Codex P1-3 & Claude P1-1/P1-2/P1-3/P1-6：全部 VER 改用真实根 `pnpm vitest run --reporter=verbose`（DB/迁移/契约强制 `CI=true`）与 `pnpm exec playwright test`、`CMD-03`/`CMD-05` 对齐 `AGENTS.md`、修复 `schema/mega/schema.test.ts` 与真实 `docs/implementation/*.md`/`docs/configuration.md` 及 E2E `TEST-CATALOG.md`、改写 `BOT-31` 对齐本仓 GC-15 部署级非 owner 运行角色模型（删除虚构 `megaui_app`/`megaui_admin`）、补全全部 `Full-suite trigger` 客观 `T-1/T-2/T-3/T-5`；③ 关闭 Codex P1-4/P1-5/P1-6/P1-7 & Claude P1-7/P1-8/P1-9/P1-10 及全部 12 项 P2：严格单谓词化全量 44 卡 AC、`BOT-15` 严格 no-code + `self + BOT-16` + 移出跳过的 `workspace-collab.spec.ts` + 精确 `13` 份契约套件、`BOT-16`/`BOT-17` 唯一权威版本面收口为 `../mega2/Cargo.toml` + `Cargo.lock`、`REL-BOT-01` 逐字补录 `2026-12-01 15:02:34 UTC` 用户指令、补齐全部 `plan-template.md` `v1.0` 强制章节与 `ER-14`、`BOT-28` 显式保留 `error.reason`、`BOT-29`/`BOT-23` 强制写 `mega_doc_versions`、`BOT-37`/`BOT-42` 改复 `internal-api.ts:32` `timingSafeTokenEqual`、`BOT-36` 升为 `M`、`BOT-07` 去根 `.` 落点、固定 `../mega2@c4a43193447d` 参照并修正全部行号锚点 | 自 `BOT-41` 拆出 `BOT-43`、`BOT-44`（共 44 卡）；调整 `BOT-25 -> BOT-01` 与 `BOT-29 -> ... -> BOT-40` 顺序 | 全文、全部强制章节、DAG、审计表、44 张卡、`Review log`、`plan-status.md`、`README.md` |
| `2026-12-01 21:00:56 UTC` | R5 双审（Codex FAIL：0 P0 / 3 P1 / 2 P2；Claude FAIL：0 P0 / 3 P1 / 4 P2）全量闭环 | ① 关闭 Claude P1-1 与 P2-2：遵循 `RN-07` 先例将原 `BOT-25` 并回 `BOT-01`（退役 `BOT-25` 不复用）单提交原子交付 Schema + `db:generate` SQL + 快照链（杜绝快照漂移与列未迁查询），并在 `ADR-BOT-01`/`BOT-01` 显式声明用户外键 `created_by`/`user_id` 采用 `ON DELETE RESTRICT`；② 关闭 Codex P1-1/P1-2 与 Claude P1-2/P1-3：在 `BOT-29`（Expand）同步将可选 `expectedBotWriteEpoch` 写入 `shared.ts` `saveDocSchema` 并补真实 HTTP `409` 契约测试；从 `BOT-40` 拆出独立 Bot 事务原语卡 `BOT-45`（`statement_timeout`/`beforeCommit`/`createDoc(tx)`）使 `BOT-40` 成为可独立 `revert` 的纯 Enforce 开关；`BOT-40` 对旧标签页省略 `expectedBotWriteEpoch` 返回 **`409 BOT_EPOCH_REQUIRED`** 直接触发旧版 `doc-writer.tsx:225` 既有冲突刷新态，并在 `BOT-40` 强校验后实测重跑 5 份文档 E2E（含 3 份迁移 E2E 与 `docs-edit`/`docs-publish`），同时在 `BOT-15` 纳入最终树 `workspace-docs-edit.spec.ts`；③ 关闭 Codex P1-3/P2-2 与 Claude P2-1/P2-3/P2-4：`BOT-44` 补齐 3 份既有 `catalog/workspace-docs-*.md` + `TEST-CATALOG.md` 同步并更新全篇汇总；`BOT-31` 成对同步 `feishu-login.md` §「数据库角色」与 `system-admin.md` 并精准界定 `BEFORE DELETE` 触发器 vs `assertRuntimeRoleScope` 职责；`BOT-30` 扩展既有 `collab.test.ts`（不新建重名 `.tsx`）；脚本写后动态绑定 `plan-status.md` 精确行号 | 原 `BOT-25` 并回 `BOT-01` 退役；自 `BOT-40` 拆出 `BOT-45`（维持 44 张活动卡） | 全文、`ADR-BOT-01/04/06`、DAG、审计表、`BOT-01/31/29/30/41/44/40/45/11/23/15/17`、`Review log`、`plan-status.md`、`README.md` |
| `2026-12-01 21:09:36 UTC` | R6 双审（Codex FAIL：0 P0 / 1 P1 / 1 P2；Claude FAIL：0 P0 / 2 P1 / 5 P2）全量闭环 | ① 关闭 Codex P1-1（`BOT-40` 回滚重开静默覆盖）：在 `BOT-29` 引擎层限定省略 `expectedBotWriteEpoch` 仅当 `lockedDoc.botWriteEpoch === 1` 过渡放行，一旦 `botWriteEpoch > 1` 无条件抛 `MegaConflictError`（`409 MEGA_CONFLICT`），同时在 `BOT-40` 与故障恢复矩阵约定 `BOT-23` 上线后回滚须先停用排空 Bot 文档写入；② 关闭 Claude P1-1（`BOT-40`/`BOT-41` 虚设错误码越写集）：统一复用既有 `MegaConflictError`（`packages/engine/src/errors.ts:47-49` + `apps/web/lib/adapter/errors.ts:41` 既已映射 `409 MEGA_CONFLICT`），清除未注册的 `BOT_EPOCH_REQUIRED`/`BOT_EPOCH_CONFLICT`，`BOT-40` 写集保持 1 文件精准闭环；③ 关闭 Claude P1-2（`workspace-docs-edit.spec.ts` 全 mock 虚证）：将 `BOT-15` VER20 与 `BOT-40` 最终真实服务端保存回归全部收口为经 `:79-91` `unroute` 真实落库的 `workspace-docs-publish.spec.ts` + 3 份迁移真实 E2E（4 份真实服务端 E2E，移除 mock 用例的真实保存宣称）；④ 全量吸收 5 项 P2：对齐测试矩阵缺省 `409 MEGA_CONFLICT`/非法 `400`、修正 ER-04 41 卡范围至 `BOT-01..BOT-14`/`BOT-18..BOT-24`/`BOT-26..BOT-45`、`BOT-29` 同卡补齐 ER-06 `document-page-features.md`、`BOT-45` 将 `statement_timeout = 2000` 严格限定于 `actorBotId !== undefined` Bot 分支、`BOT-31` 补齐 4 表 `BEFORE TRUNCATE` 触发器并精准界定 `assertRuntimeRoleScope` 仅在飞书 `NODE_ENV=production` 生效 | 无新拆卡（维持 44 张活动卡） | `ADR-BOT-01/04/06`、ER-04、`BOT-31/29/41/40/45/15`、测试矩阵、故障恢复矩阵、风险表、`Review log`、`plan-status.md`、`README.md` |
| `2026-12-06 01:50:28 UTC` | 执行期修订：用户批准切换 G-12 本地不推送窗口并授权 CI `postgres:16` `tmpfs` 修复 | 因自托管 runner `Omarch-Server` 宿主 btrfs/Postgres I/O 退化导致 `megaui` `ci.yml` 连续 3 次（`47520339988`、`47534883570`、`47542718139` attempts 1–2）在 120 分钟超时（本地全量 `CMD-05` 仅 5.5 分钟且 388/388 零失败），具名用户于 `2026-12-06 01:50:28 UTC` 明确批准：① `REL-BOT-01` 自 `BOT-31` 起由逐卡推送改为 **G-12 标准本地不推送窗口**（成员卡逐卡完成全部聚焦/命中 `T-1..T-6` 全量本地门与 ER-05 `PASS` 后作本地 GPG+DCO 签名提交，于 `BOT-16` 统一推送 `megaui/main` 并等待单次 `ci.yml` 绿灯与双仓发版）；② 授权独立修复提交 `6d87604eab89` 为 `.github/workflows/ci.yml` 与 `packages/database/src/test-support/isolated-pg.ts` 的一次性 `postgres:16` 容器挂载 `--tmpfs /var/lib/postgresql/data` 以消除 CI 超时 | 无新拆卡（维持 44 张活动卡） | `REL-BOT-01`、`BOT-01`、`BOT-31`、`实施证据汇总`、`plan-status.md`、`README.md` |
| `2026-12-06 04:05:16 UTC` | 执行期修订：用户授权 CI `install-ci-ripgrep.sh` 优先复用宿主预装系统 `ripgrep 15.x` | `BOT-16` 推送 `9ba257e` 触发 `ci.yml` run `47605225520` 在 `Install ripgrep (ER-11)` 步骤因自托管 runner `Omarch-Server` 下载 GitHub Release 归档 45s 超时（exit 28 × 3）失败，且用户已在 runner 机器预装系统 `/usr/bin/rg` `15.2.0`；经用户于 `2026-12-06 04:05:16 UTC` 明确授权，以独立提交 `f418ea14c336` 改造 `scripts/install-ci-ripgrep.sh`（优先校验并复用系统 `ripgrep 15.x`，不满足时仍回落归档下载）、同步 `tests/guards/ci-ripgrep.test.ts`（17/17 通过）与 `docs/configuration.md`，随后 `ci.yml` run `47606302733` 一次性 `success`，作为 `megaui` `v0.45.5` 冻结校验提交 `MEGAUI_VERIFIED_SHA = f418ea14c336aa4159f7f060e2f87ec21edb14ef` | 无新拆卡（维持 44 张活动卡） | `BOT-16`、`BOT-17`、`实施证据汇总`、`plan-status.md`、`README.md` |

## 已决议设计决策

### ADR-BOT-01: 数据模型、外键约束与禁删触发器（GC-15 部署级角色模型）

- **Status:** Accepted
- **Decision:**
  1. 新增 4 张表：`mega_bots`、`mega_bot_tokens`（`bot_id` FK `ON DELETE RESTRICT`）、`mega_bot_grants`（`bot_id` FK `ON DELETE RESTRICT`）、`mega_bot_grant_resources`（`grant_id` FK `ON DELETE CASCADE`）；用户外键 `mega_bots.created_by`、`mega_bot_tokens.created_by`、`mega_bot_grants.user_id` 引用 `user.id` 均显式采用 `ON DELETE RESTRICT`（与 `BOT-31` 禁删触发器自洽，测试按 ER-14 销毁隔离库而非删用户）。
  2. 为 `mega_docs`、`mega_doc_versions`、`mega_messages` 新增可空 `actor_bot_id`（FK `mega_bots.id` `ON DELETE SET NULL`）；为 `mega_docs` 新增 `bot_write_epoch integer NOT NULL DEFAULT 1` 与 `body_revision integer NOT NULL DEFAULT 1`。
  3. 遵循本仓 `RN-07` 先例（`migrate.test.ts:762-800`）与 `db:generate` 约定，`BOT-01` 同提交原子交付 Drizzle Schema + 生成的 SQL 前滚迁移 + `_journal.json` + `<NNNN>_snapshot.json`（原 `BOT-25` 并回 `BOT-01` 退役），既杜绝未迁列查询失败，也杜绝 Drizzle 快照链漂移。
  4. `BOT-31` 经 `--custom` 前滚迁移为 `mega_bots`、`mega_bot_tokens`、`mega_bot_grants` 绑定 `BEFORE DELETE`/`BEFORE TRUNCATE` 触发器并为 `mega_bot_grant_resources` 绑定 `BEFORE TRUNCATE` 触发器；遵循本仓 `GC-15` 部署级角色模型（`docs/implementation/feishu-login.md:631-642`），迁移不硬编码虚构角色名，在 `feishu-login.md` §「数据库角色」与 `system-admin.md` 成对登记 4 张 Bot 表不授 `DELETE`/`TRUNCATE` 的按表授权例外（触发器拦截 4 表删除/清空；飞书 `NODE_ENV=production` 由 `assertRuntimeRoleScope` 守卫非 owner 角色防 `DISABLE TRIGGER`，legacy 由运维按文档供给）。

### ADR-BOT-02: 动态 Grant 运行时交集与空 `path_prefixes` 语义

- **Status:** Accepted
- **Decision:**
  1. 人类仅可在设置页 `"bot-grants"` 同步签发短期 Grant（默认 `30m`、硬上限 `24h`、无续期接口、一次性 `mgrant_` 展示、一键吊销；异步审批流记为 `DEFER-BOT-03`）。
  2. 每次请求实时计算有效交集：`effectiveScopes = grant.scopes ∩ bot.allowedScopes`，`effectivePathPrefixes = grant.pathPrefixes ∩ bot.allowedPathPrefixes`（按路径组件边界求交）。
  3. 空交集分流契约：`effectiveScopes` 为空 → 所有路由拒 `403 BOT_SCOPE_DENIED`；`effectivePathPrefixes` 为空 → 仅阻断需要 `mega2` 仓库路径的路由（返 `403 BOT_PATH_DENIED`），对纯 Docs/Channels 或混合 Grant 调用应用内 Docs/Channels 路由正常放行。

### ADR-BOT-03: 双凭据无会话网关与 60s HS256 跨仓断言

- **Status:** Accepted
- **Decision:**
  1. `/api/mega/bot/v1/**` 强校验 `Authorization: Bearer mbot_*` + `X-Mega-Bot-Grant: mgrant_*`（`token.botId === grant.botId`），完全忽略人类 Cookie 且不调用 Better Auth `getSession`（延续 `HSG` 隔离不变式）。
  2. 经无会话数据库查询校验 `grant.userId` 活跃态并按 FSL-156 解析 `delegatorUsername`（禁用/无映射一律 `403 BOT_DELEGATOR_UNAVAILABLE`）。
  3. 代理至 `../mega2` 时剥离客户端敏感头，注入 60s HS256 `X-Mega-Service-Assertion`（`scopes` 仅写 `effectiveScopes ∩ {code:read, cl:read, cl:collab_write, traces:read}`）；`MEGA2_BOT_ASSERTION_SECRET`/`KID` 运行期懒读，未配置时不阻断构建或人类流量，仅 Bot 代理调用 `mega2` 时返 `503`。
  4. 严格对齐 `../mega2@c4a43193447d` 真实路由（8 条 Code 只读、8 条 CL 只读 + 3 条真实 CL 协作写 `comment`/`title`/`status[draft|open]`、9 条 Traces 只读同形 `404`），硬禁一切代码写/建 CL/merge/close/reopen/admin/`dm`；已移除路由登记于 `DEFER-BOT-04`。

### ADR-BOT-04: 文档双层并发防覆盖协议（PG 双列 CAS + 全量分代房间 + `collab-server` 防打扰守卫 + Expand-Migrate-Enforce）

- **Status:** Accepted
- **Decision:**
  1. **唯一权威原子安全围栏（PG 双列 CAS + 全量分代房间 + 重载草稿隔离）：**
     - `mega_docs.bot_write_epoch`（默认 `1`，**仅 Bot 正文写入原子 `+ 1`**）与 `mega_docs.body_revision`（默认 `1`，**人类与 Bot 正文写入均原子 `+ 1`**）；非正文元数据修改不触碰两列。
     - **人类正文保存（含编辑自动保存与版本恢复）：** 核对 `lockedDoc.botWriteEpoch === expectedBotWriteEpoch`（不匹配返 `409`），仅递增 `body_revision + 1`、保持 `bot_write_epoch` 不变并置 `mega_docs.actor_bot_id = NULL` → **双人协同保存零 `409`**。
     - **Bot 正文保存（`PUT /api/mega/bot/v1/docs/[id]`）：** 必填 `expectedBodyRevision`（省略 `400`，不匹配 `409`），成功时原子递增两列、写 `actor_bot_id` 且**强制落盘带 `actor_bot_id` 的 `mega_doc_versions`**（省略 `summary` 时补默认摘要）。
     - **全量分代房间消费者隔离：** `@megaui/core` `buildDocContainerRoomName(docId, botWriteEpoch?)` 在 `epoch = 1` 保持 `container:doc:{docId}`，`epoch >= 2` 切换为 `container:doc:{docId}:e{N}`，由 `doc-writer.tsx`（`BOT-41`）、`use-doc-presence.ts` 与 `embed-live.tsx`（`BOT-43`）统一复用，彻底消除硬编码副本与旧分代 `Y.Doc` 跨重启污染。
     - **分代重载草稿隔离防静默覆盖：** `doc-writer.tsx` 在检测到 `doc.botWriteEpoch` 跃升进入新分代房间时，强制仅以服务端 `doc.body` 初始化新房间（清空 `draftBody`），将被置换的本地未保存草稿转存至独立只读可复制恢复区，杜绝旧草稿以合法新 epoch 覆盖 Bot 正文。
     - **零回归 Expand → Migrate → Enforce 推出顺序：** `BOT-29`（Expand）同步在 PG `saveDoc` 与 HTTP `saveDocSchema` 解析透传可选 `expectedBotWriteEpoch`（传值即走真实 `409 MEGA_CONFLICT` CAS；省略仅当 `lockedDoc.botWriteEpoch === 1` 过渡放行，一旦 `botWriteEpoch > 1` 引擎层无条件抛 `MegaConflictError` 返回 `409 MEGA_CONFLICT`）→ `BOT-30`/`BOT-41` 迁 `doc-writer.tsx` → `BOT-44` 迁版本恢复 `page.tsx:279-282` 与 3 份直接 `/save` E2E（含 3 份 catalog + `TEST-CATALOG.md`）→ `BOT-43` 迁 presence 与 live-embed → 最后由纯开关卡 `BOT-40`（Enforce）在 `handlers/docs.ts:145` 对省略 `expectedBotWriteEpoch` 的正文保存抛出既有 **`MegaConflictError`（`409 MEGA_CONFLICT`）**（使升级前已打开的旧版 `doc-writer.tsx:225` 标签页无需新 JS 即可直接命中既有 `409` 冲突刷新态；`BOT-23` 上线后若回滚须先排空 Bot 写入且 `BOT-29` `botWriteEpoch > 1` 仍兜底防静默覆盖），并在强校验后实测重跑 4 份真实服务端文档 E2E（3 份迁移 E2E + `workspace-docs-publish.spec.ts`）；Bot 专用事务原语独立落于 `BOT-45`。
  2. **活跃会话防打扰守卫（单实例 `collab-server` 按 `docId` 写锁）：**
     - 复用 `internal-bridge.ts`（`BOT-38`）与 `internal-api.ts:32` `timingSafeTokenEqual`（`BOT-37`/`BOT-42`），经 `/internal/room-lock/{acquire,verify,release}` 拦截活跃连接、卸载 debounce 期驻留文档与 10s TTL `inFlightAdmissions`；`server.ts:127-134` 显式保留 `error.reason`（`room-write-locked`/`doc-epoch-stale`），确保 Hocuspocus 线协议准确送达前端触发 `softDisconnect()` 重试或 `epoch-stale` 停连。
     - 显式降级边界：即便租约极端过期或 `collab-server` 重启，第一层 PG 双列 CAS + 分代房间仍保证零静默覆盖。

### ADR-BOT-05: `actor_bot_id` 归因语义与双主体 UI 展示

- **Status:** Accepted
- **Decision:** `mega_docs.actor_bot_id` 为最后修改正文的 Bot（人类保存重置 `NULL`）；`mega_doc_versions.actor_bot_id`（Bot 编辑强制生成版本）与 `mega_messages.actor_bot_id` 永久保留历史归因。读路径经单次 `IN (...)` 批量投影（无 N+1）。频道 `message-list.tsx:96`（当前按 `prev.author.id === message.author.id` 折叠）追加比较 `botAttribution?.id ?? null`，防止同委托人人类与 Bot 消息误合并。

### ADR-BOT-06: `BOT-15` 发版前 7 表面书面兼容审计清单

- **Status:** Accepted
- **Decision:** 独立 no-code 审计卡 `BOT-15` 在 `BOT-16` 发版前逐项书面核验：① 4 张新表/禁删触发器/GC-15 运维授权规范/双版本列前滚迁移；② `/[lang]/workspace/admin/bots` 与管理 BFF；③ 设置页第 8 分区 `"bot-grants"` 与 Grant BFF；④ `/api/mega/bot/v1/**` 独立命名空间与 `MEGA2_BOT_ASSERTION_*` 懒读；⑤ 可选 `botAttribution` DTO 与人类视觉/分组零变化；⑥ 双人协同零 `409`、全量分代房间消费者、强校验后 4 份真实服务端文档 E2E（3 份迁移 + `workspace-docs-publish.spec.ts`）零回归、分代重载草稿隔离与旧标签页省略字段收既有 `409 MEGA_CONFLICT` 命中冲突刷新态（含 `BOT-29` `botWriteEpoch > 1` 回滚兜底）；⑦ 与 `../mega2@c4a43193447d` `SPB` 路由集及 `DEFER-BOT-04` 对齐。任一表面不满足 `patch` 立即阻断 `BOT-16`。

## 全局工程约束

全量继承 [`plan-template.md`](plan-template.md) `v1.0` 与根 [`AGENTS.md`](../../AGENTS.md) 的 `GC-01..GC-15`：
- **GC-01 / GC-02：** 开工重刷锚点；单一事实源（Bot/Token/Grant 落 `@megaui/engine/services/bots`、内部桥接复用 `collab/internal-bridge.ts`、分代房间名统一归 `@megaui/core/collab/container.ts` 并删除 UI 内联副本、双列原子 CAS 落 `docs.ts::saveDoc`、实现文档落现有 `docs/implementation/*.md` 与 `docs/configuration.md`）。
- **GC-06 / GC-07 / GC-09：** 全部新行为带真实根 Vitest（`--reporter=verbose`，DB/迁移/契约带 `CI=true`）与 Playwright E2E；默认 fail-closed；写锁超时/事务截止时间/定时器清理受界管理（`min 3000ms / default 5000ms / max 15000ms` 锁租约、`1500ms` 桥接超时、`2000ms` 语句超时与 `2500ms` 应用事务截止时间）。
- **GC-12 / GC-15：** 仅用 Libra（`.libra`）做精确签名提交（ER-07 `gpgsig` + `Signed-off-by`）；数据库新表遵循本仓 `docs/implementation/feishu-login.md:631-639` 的 GC-15 部署级非 owner 运行角色隔离模型。

## 执行检查必备需求（强制）

全量遵守 [`plan-template.md`](plan-template.md) `v1.0` 的 `ER-01..ER-14`：
- **ER-01..ER-04（`REL-BOT-01` · G-12 `megaui` 成员逐卡推送变体）：**
  - 41 张代码/迁移成员卡（`BOT-01..BOT-14`、`BOT-18..BOT-24`、`BOT-26..BOT-45`，原 `BOT-25` 已并回 `BOT-01` 退役）每卡开工先补记前驱卡推送 `main` 的 `ci.yml` / `quality` 绿灯结果，执行本卡真实聚焦验证（命中 `T-1..T-4` 时同步跑全量 `CMD-05`）与静态/构建门，取得 ER-05 `PASS` 后做精确签名提交并推送 `megaui` `origin/main`（不改版本面、不打 tag、不建 Release），最终由 `BOT-16` 覆盖双仓发布与两仓 `docker.yml` D 门。
  - 独立审计卡 `BOT-15`（`audit`，严格 no-code / no-config，`no-release`，`C/D coverage from: self + BOT-16`）补记 `BOT-39` 推送门、出具 7 表面兼容审计并逐文件跑通 20 项最终树验证门（含全量 `CMD-05`），提交纯文档变更并推送 `main`（自身 `ci.yml` 由 `BOT-16` 补记）。
  - 唯一发布点 `BOT-16`（`release`，`REL-BOT-01 plan point`）先补记 `BOT-15` 推送门并在 `megaui` 最终待提交树跑通全量本地 C 门与推送 `megaui` `main`，等待 `ci.yml` 绿灯后，按 `ER-08` 递增唯一权威版本面 `../mega2/Cargo.toml`（`patch + 1`）并刷新 `../mega2/Cargo.lock`（不动 `megaui` `package.json`），完成双仓 `main` 绿灯冻结、同名标注 tag `v<version>`、双仓人工 GitHub Release 与两仓 `docker.yml` 全绿（不可延期）。
  - 组外终态卡 `BOT-17`（`release`，`independent`）在 `BOT-16` 两仓 Docker D 全绿后收口全部 43 张前驱卡、关闭 `DEFER-ADM-02` 并推送无版本纯文档终态提交。
- **ER-05..ER-14：** 严守 review `PASS`、ER-06 真实路径文档与 E2E `catalog` + `TEST-CATALOG.md` 同步、ER-07 `gpgsig` + `Signed-off-by` 双校验、ER-08 唯一权威版本面 `../mega2/Cargo.toml`、ER-11 零明文/密钥脱敏、ER-12 单发布者串行推送、ER-13 客观全量触发（`T-1..T-6`）与 **ER-14 测试资源清理**（所有一次性 Docker PG、collab-server、owned Next 子进程、临时目录与浏览器进程在成功与失败路径均完整清理）。

## 实施顺序

本计划全量 44 张活动卡因共享记账文件按 G-10 严格串行（遵循 G-09 编号不重排与直接父卡谱系：原 `BOT-25` 于 R6 并回 `BOT-01` 退役不复用、`BOT-31` 自 `BOT-01` 拆出、`BOT-32`/`BOT-19` 自 `BOT-02` 拆出、`BOT-33`/`BOT-26` 自 `BOT-03` 拆出、`BOT-27` 自 `BOT-04` 拆出、`BOT-34` 自 `BOT-05` 拆出、`BOT-20` 自 `BOT-06` 拆出、`BOT-35` 自 `BOT-20` 拆出、`BOT-21` 自 `BOT-07` 拆出、`BOT-36` 自 `BOT-21` 拆出、`BOT-22` 自 `BOT-08` 拆出、`BOT-37`/`BOT-28` 自 `BOT-10` 拆出、`BOT-42` 自 `BOT-37` 拆出、`BOT-40` 自 `BOT-29` 拆出并后置于全部客户端迁移之后、`BOT-45` 自 `BOT-40` 拆出、`BOT-41` 自 `BOT-30` 拆出、`BOT-44`/`BOT-43` 自 `BOT-41` 拆出、`BOT-23` 自 `BOT-11` 拆出、`BOT-38` 自 `BOT-23` 拆出、`BOT-24` 自 `BOT-12` 拆出、`BOT-18` 自 `BOT-13` 拆出、`BOT-39` 自 `BOT-14` 拆出、`BOT-15` 自 `BOT-16` 拆出）：

- `BOT-01 -> BOT-31`
- `BOT-31 -> BOT-02`
- `BOT-02 -> BOT-32`
- `BOT-32 -> BOT-19`
- `BOT-19 -> BOT-03`
- `BOT-03 -> BOT-33`
- `BOT-33 -> BOT-26`
- `BOT-26 -> BOT-04`
- `BOT-04 -> BOT-27`
- `BOT-27 -> BOT-05`
- `BOT-05 -> BOT-34`
- `BOT-34 -> BOT-06`
- `BOT-06 -> BOT-20`
- `BOT-20 -> BOT-35`
- `BOT-35 -> BOT-07`
- `BOT-07 -> BOT-21`
- `BOT-21 -> BOT-36`
- `BOT-36 -> BOT-08`
- `BOT-08 -> BOT-22`
- `BOT-22 -> BOT-09`
- `BOT-09 -> BOT-10`
- `BOT-10 -> BOT-37`
- `BOT-37 -> BOT-42`
- `BOT-42 -> BOT-28`
- `BOT-28 -> BOT-29`
- `BOT-29 -> BOT-30`
- `BOT-30 -> BOT-41`
- `BOT-41 -> BOT-44`
- `BOT-44 -> BOT-43`
- `BOT-43 -> BOT-40`
- `BOT-40 -> BOT-45`
- `BOT-45 -> BOT-11`
- `BOT-11 -> BOT-38`
- `BOT-38 -> BOT-23`
- `BOT-23 -> BOT-12`
- `BOT-12 -> BOT-24`
- `BOT-24 -> BOT-13`
- `BOT-13 -> BOT-18`
- `BOT-18 -> BOT-14`
- `BOT-14 -> BOT-39`
- `BOT-39 -> BOT-15`
- `BOT-15 -> BOT-16`
- `BOT-16 -> BOT-17`

### 依赖登记表

| ID | direction | 类型 | 对象 | Owner | 产物与可用性判据 | 证据 | 超时与失败策略 |
|---|---|---|---|---|---|---|---|
| DEP-BOT-01 | incoming | 跨计划 | [`plan-20261201-human-session-guard.md`](plan-20261201-human-session-guard.md)`#HSG-05`（Plan A `megaui` 7 张卡） | Plan A `megaui` 执行者 | `HSG-05` 达 `done / complete`（其 `DEP-HSG-01` 覆盖 Stage 0 双仓发版与迁移槽位冻结；`HSG` 已于 `e323c46b9008` 入库） | `docs/plan/plan-status.md:242`；`e323c46b9008` | 计划双审入库不受阻；未满足前阻塞 `BOT-01` 编码开工 |
| DEP-BOT-02 | incoming | 跨仓 | `../mega2/docs/plan/plan-20261201-service-principal-bot.md`（Plan B `mega2` `SPB`，参照基线 `../mega2@c4a43193447d`） | Plan B 双仓负责人 | `SPB` 双审入库并完成全部实施（60s HS256 验签、8 Code 只读、8 CL 只读 + 3 真实 CL 协作写、9 Traces 只读与双主体审计已上线） | `../mega2@c4a43193447d:src/api/router/{preview_router,cl_router,traces_router,mod}.rs`；`docs/plan/plan-status.md:243` | 计划双审入库不受阻；同步受 `DEP-BOT-04` 约束阻塞 `BOT-01` 推 `main` |
| DEP-BOT-03 | incoming | 跨计划 | [`plan-20261128-system-admin.md`](plan-20261128-system-admin.md)（`DEFER-ADM-02` 移交来源） | 本计划 | 承接 `DEFER-ADM-02`：Bot 安装、权限范围管理与一次性明文 Token 展示（`BOT-04`/`27`/`05`/`34` 实施，`BOT-17` 关闭） | `docs/plan/plan-status.md:171,244` | 需求边界已冻结 |
| DEP-BOT-04 | incoming | 跨仓发布窗口 | `../mega2/docs/plan/plan-20261201-service-principal-bot.md` 双仓发布窗口排他约束 | Plan B 双仓发布负责人 | `../mega2` `SPB` 完成其双仓发版（两仓 tag + `docker.yml` `success`）后，`BOT-01` 才向 `megaui` `main` 推送首个提交，彻底消除跨仓发版窗口重叠 | `docs/plan/plan-status.md:245` | 未满足前阻塞 `BOT-01` 推 `main` |

### 发布分组与并发窗口

| ID | 成员 | 唯一发布点 | 窗口规则 | 失败回滚顺序 | 理由 |
|---|---|---|---|---|---|
| REL-BOT-01 | `BOT-01`、`BOT-31`、`BOT-02`、`BOT-32`、`BOT-19`、`BOT-03`、`BOT-33`、`BOT-26`、`BOT-04`、`BOT-27`、`BOT-05`、`BOT-34`、`BOT-06`、`BOT-20`、`BOT-35`、`BOT-07`、`BOT-21`、`BOT-36`、`BOT-08`、`BOT-22`、`BOT-09`、`BOT-10`、`BOT-37`、`BOT-42`、`BOT-28`、`BOT-29`、`BOT-30`、`BOT-41`、`BOT-44`、`BOT-43`、`BOT-40`、`BOT-45`、`BOT-11`、`BOT-38`、`BOT-23`、`BOT-12`、`BOT-24`、`BOT-13`、`BOT-18`、`BOT-14`、`BOT-39`（共 41 张代码/迁移成员卡；前置发版审计卡：`BOT-15` `no-release`） | `BOT-16`（组外终态仅证据收口卡：`BOT-17`） | **G-12 标准本地不推送窗口（`2026-12-06 01:50:28 UTC` 用户修订；原为逐卡推送变体，仅 `BOT-01` 已推送 `5eed78c6adbf`）：** 在 `DEP-BOT-01`/`02`/`04` 全部解除后，成员卡（`BOT-31`..`BOT-39`）与 `BOT-15`（`no-release`）逐卡完成聚焦验收（客观命中 `T-1..T-4` 时同步跑全量 `CMD-05`）、ER-05 `PASS` 与本地 GPG+DCO 精确签名提交（状态推进为 `in-progress / locally-accepted`，期间不推送 `origin/main`）；到达唯一发布点 `BOT-16` 时统一推送 `megaui` `origin/main`（含授权 CI `tmpfs` 修复提交 `6d87604eab89`），等待 `ci.yml` / `quality` 绿灯后，按 ER-08 仅递增 `../mega2/Cargo.toml` + `Cargo.lock` 独占执行唯一双仓 `patch` 发布与两仓 `docker.yml` 全绿；`BOT-17` 收口全部 44 卡并关闭 `DEFER-ADM-02` | `BOT-16` 推送发版前未推本地成员卡可按依赖逆序回退或前滚修正；已推成员卡与 `BOT-16` 发版前按依赖逆序前滚 `revert`（`BOT-01`/`BOT-31` 前滚迁移不可删历史 SQL：`BOT-39 → BOT-14 → BOT-18 → BOT-13 → BOT-24 → BOT-12 → BOT-23 → BOT-38 → BOT-11 → BOT-45 → BOT-40 → BOT-43 → BOT-44 → BOT-41 → BOT-30 → BOT-29 → BOT-28 → BOT-42 → BOT-37 → BOT-10 → BOT-09 → BOT-22 → BOT-08 → BOT-36 → BOT-21 → BOT-07 → BOT-35 → BOT-20 → BOT-06 → BOT-34 → BOT-05 → BOT-27 → BOT-04 → BOT-26 → BOT-33 → BOT-03 → BOT-19 → BOT-32 → BOT-02 → BOT-31 → BOT-01`）；`BOT-16` 发版后一律按 ER-10 前滚新 `patch` 版本（`immutable-release`） | 具名用户于 `2026-12-01 15:02:34 UTC` 明确指示（原文保留不篡改）：「先定文档/再清 Stage 0/后按 Plan A → Plan B 开工，两份计划均采用 G-12 末尾单次双仓发布：现在先起草并双审 Plan A（mega2 授权底座 + megaui DEFER-BRH-01）与 Plan B（Bot + 委托 + megaui 管理面/API）；但在 Plan A 动第一行代码前，先完成 Stage 0 双仓发版与迁移槽位收口；两份计划实施阶段均按 G-12 逐卡推送 main、末尾统一双仓发版一次」；**`2026-12-06 01:50:28 UTC` 执行期修订（具名用户明确批准）：**「批准 megaui 改用 G-12 本地不推送窗口（同 mega2）+ 授权为测试 postgres:16 挂载 tmpfs 修复 ci.yml 超时，在 BOT-16 统一推送发版」 |

**并发声明:** 全串行（G-10：44 张卡同提交更新共享记账文件且存在严格代码依赖链）。

**发布者:** 本计划单一串行发布者（执行本计划的唯一 Agent / 维护者，负责串行推进 `megaui` `main` 推送与 `ci.yml` 跟踪，及 `BOT-16` 双仓同版本发布与两仓 `docker.yml` 跟踪；遵守 ER-12，严禁并发推送）。

**发布窗口顺序:** `BOT-01 → BOT-31 → BOT-02 → BOT-32 → BOT-19 → BOT-03 → BOT-33 → BOT-26 → BOT-04 → BOT-27 → BOT-05 → BOT-34 → BOT-06 → BOT-20 → BOT-35 → BOT-07 → BOT-21 → BOT-36 → BOT-08 → BOT-22 → BOT-09 → BOT-10 → BOT-37 → BOT-42 → BOT-28 → BOT-29 → BOT-30 → BOT-41 → BOT-44 → BOT-43 → BOT-40 → BOT-45 → BOT-11 → BOT-38 → BOT-23 → BOT-12 → BOT-24 → BOT-13 → BOT-18 → BOT-14 → BOT-39 → BOT-15 → BOT-16 → BOT-17`

### 任务卡粒度与全局约束配置

#### 字段全局默认与例外

按 [`plan-template.md`](plan-template.md) `v1.0`，本计划字段默认值如下（各卡均显式填写必填项，非默认值在下表列出）：

- **Release boundary 默认:** `plan release child of REL-BOT-01`
- **Task type 默认:** `implementation`
- **Rollback mode 默认:** `revert`
- **Migration and rollback 默认:** `N/A：无 schema 迁移`（卡内以 `Inherited` 引用）
- **Security and privacy 默认:** `继承 GC-07、GC-11、GC-15`
- **Performance budget 默认:** `继承 GC-10`

**默认覆盖**（非例外，无需审批）：

| 任务 | 偏离的字段 | 取值与理由 |
|---|---|---|
| `BOT-01`、`BOT-31` | `Task type` / `Rollback mode` | `migration` / `forward-only`：Drizzle 仅前滚迁移，无 down 入口 |
| `BOT-15` | `Task type` / `Release boundary` / `C/D coverage from` | `audit` / `no-release` / `self + BOT-16`：严格 no-code 兼容审计卡，随 G-12 推送 `main` 并由 `BOT-16` 覆盖双仓发版 |
| `BOT-16` | `Task type` / `Release boundary` / `Version increment` / `Rollback mode` / `C/D coverage from` | `release` / `plan release point of REL-BOT-01` / `patch` / `immutable-release` / `self`：唯一双仓发布点（权威版本面为 `../mega2/Cargo.toml`） |
| `BOT-17` | `Task type` / `Release boundary` / `Rollback mode` / `C/D coverage from` | `release` / `independent` / `forward-only` / `self`：组外终态仅证据收口卡（无版本） |

**规则 waiver（`EX-*`，需具名审批）：**

| 例外 ID | 任务（或 `ALL/<作用域>`） | 豁免项 | 理由与补偿措施 | Approver | Review round | 证据 | 有效期 |
|---|---|---|---|---|---|---|---|
| 无 | — | 本计划零 `EX-*` 例外，全部 44 张卡严格满足 `G-01..G-12` 与 `ER-01..ER-14` | — | — | — | — | — |

#### 任务卡粒度审计表

| 任务 | type | axis | recovery | complete | self-contained | AC | VER | landing / prod-files | scope | deps | writeset | release | split-from | exception |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `BOT-01` | `migration` | Drizzle Bot/Token/Grant Schema、前滚迁移 <NNNN>_*、快照链与外键约束 | 前滚修正（`forward-only`） | `yes` | `yes` | `7/8` | `3/8` | `3/7` | `M` | `DEP-BOT-01,DEP-BOT-02,DEP-BOT-04` | `no-overlap` | `REL-BOT-01 plan child` | `N/A（R6 并回原 BOT-25，拆出 BOT-31）` | `N/A` |
| `BOT-31` | `migration` | PostgreSQL Bot 表禁删/禁清空触发器与 GC-15 部署级运行角色授权规范 | 前滚修正（`forward-only`） | `yes` | `yes` | `7/8` | `3/8` | `2/3` | `M` | `BOT-01` | `序列化于 BOT-01` | `REL-BOT-01 plan child` | `BOT-01` | `N/A` |
| `BOT-02` | `implementation` | @megaui/engine Bot 注册、查询与输入规范化服务 | 单提交 `revert` | `yes` | `yes` | `7/8` | `2/8` | `2/4` | `M` | `BOT-31` | `序列化于 BOT-31` | `REL-BOT-01 plan child` | `N/A（拆出 BOT-19、BOT-32）` | `N/A` |
| `BOT-32` | `implementation` | @megaui/engine Bot 权限收紧、软停用级联与重新启用 | 单提交 `revert` | `yes` | `yes` | `7/8` | `2/8` | `1/2` | `M` | `BOT-02` | `序列化于 BOT-02` | `REL-BOT-01 plan child` | `BOT-02` | `N/A` |
| `BOT-19` | `implementation` | @megaui/engine Bot Token 2 槽并发锁、一次性明文与常量时间校验 | 单提交 `revert` | `yes` | `yes` | `8/8` | `2/8` | `1/3` | `M` | `BOT-32` | `序列化于 BOT-32` | `REL-BOT-01 plan child` | `BOT-02` | `N/A` |
| `BOT-03` | `implementation` | @megaui/engine 动态短期 Grant TTL 与权限子集校验 | 单提交 `revert` | `yes` | `yes` | `7/8` | `2/8` | `1/3` | `M` | `BOT-19` | `序列化于 BOT-19` | `REL-BOT-01 plan child` | `N/A（拆出 BOT-26、BOT-33）` | `N/A` |
| `BOT-33` | `implementation` | @megaui/engine Grant 一次性秘密持久化、列表脱敏与所有者即时吊销 | 单提交 `revert` | `yes` | `yes` | `7/8` | `2/8` | `1/2` | `M` | `BOT-03` | `序列化于 BOT-03` | `REL-BOT-01 plan child` | `BOT-03` | `N/A` |
| `BOT-26` | `implementation` | @megaui/engine Grant 运行时 grant ∩ bot 交集验证与新建资源事务登记 | 单提交 `revert` | `yes` | `yes` | `7/8` | `2/8` | `1/2` | `M` | `BOT-33` | `序列化于 BOT-33` | `REL-BOT-01 plan child` | `BOT-03` | `N/A` |
| `BOT-04` | `implementation` | /api/mega/system-admin/bots/** Bot 生命周期管理 BFF 与审计接线 | 单提交 `revert` | `yes` | `yes` | `7/8` | `2/8` | `2/3` | `M` | `BOT-26,DEP-BOT-03` | `序列化于 BOT-26` | `REL-BOT-01 plan child` | `N/A（拆出 BOT-27）` | `N/A` |
| `BOT-27` | `implementation` | /api/mega/system-admin/bots/:id/tokens/** Token 轮换 BFF 与零明文审计守卫 | 单提交 `revert` | `yes` | `yes` | `8/8` | `2/8` | `1/1` | `M` | `BOT-04` | `序列化于 BOT-04` | `REL-BOT-01 plan child` | `BOT-04` | `N/A` |
| `BOT-05` | `implementation` | /[lang]/workspace/admin/bots 后台页面、Bot 生命周期表单与 i18n | 单提交 `revert` | `yes` | `yes` | `8/8` | `3/8` | `3/5` | `M` | `BOT-27` | `序列化于 BOT-27` | `REL-BOT-01 plan child` | `N/A（拆出 BOT-34）` | `N/A` |
| `BOT-34` | `implementation` | 管理员 Bot Token 轮换 UI、一次性明文弹窗与后台 E2E | 单提交 `revert` | `yes` | `yes` | `8/8` | `3/8` | `2/4` | `M` | `BOT-05` | `序列化于 BOT-05` | `REL-BOT-01 plan child` | `BOT-05` | `N/A` |
| `BOT-06` | `implementation` | 人类同步动态 Grant BFF /api/mega/bot-grants/** | 单提交 `revert` | `yes` | `yes` | `8/8` | `2/8` | `1/2` | `M` | `BOT-34` | `序列化于 BOT-34` | `REL-BOT-01 plan child` | `N/A（拆出 BOT-20）` | `N/A` |
| `BOT-20` | `implementation` | 设置页 "bot-grants" 分区注册、授权列表、一键吊销与 i18n | 单提交 `revert` | `yes` | `yes` | `6/8` | `4/8` | `3/6` | `M` | `BOT-06` | `序列化于 BOT-06` | `REL-BOT-01 plan child` | `BOT-06（拆出 BOT-35）` | `N/A` |
| `BOT-35` | `implementation` | 设置页同步 Grant 授权弹窗（TTL/一次展示/倒计时）与 Playwright E2E | 单提交 `revert` | `yes` | `yes` | `8/8` | `3/8` | `2/4` | `M` | `BOT-20` | `序列化于 BOT-20` | `REL-BOT-01 plan child` | `BOT-20` | `N/A` |
| `BOT-07` | `implementation` | 60s HS256 断言签名器与 MEGA2_BOT_ASSERTION_* 运行期懒读配置 | 单提交 `revert` | `yes` | `yes` | `6/8` | `5/8` | `2/3` | `M` | `BOT-35` | `序列化于 BOT-35` | `REL-BOT-01 plan child` | `N/A（拆出 BOT-21）` | `N/A` |
| `BOT-21` | `implementation` | /api/mega/bot/v1/** 双凭据鉴权、无会话 FSL-156 解析与混合 Grant 路由门禁 | 单提交 `revert` | `yes` | `yes` | `7/8` | `2/8` | `1/2` | `M` | `BOT-07` | `序列化于 BOT-07` | `REL-BOT-01 plan child` | `BOT-07（拆出 BOT-36）` | `N/A` |
| `BOT-36` | `implementation` | GET /api/mega/bot/v1/whoami 端点、零凭据回显与 HSG 隔离回归 | 单提交 `revert` | `yes` | `yes` | `6/8` | `2/8` | `1/1` | `M` | `BOT-21` | `序列化于 BOT-21` | `REL-BOT-01 plan child` | `BOT-21` | `N/A` |
| `BOT-08` | `implementation` | Mega2 共享代理与 Bot Code 只读路由 /api/mega/bot/v1/code/[...path] | 单提交 `revert` | `yes` | `yes` | `7/8` | `2/8` | `2/2` | `M` | `BOT-36` | `序列化于 BOT-36` | `REL-BOT-01 plan child` | `N/A（拆出 BOT-22）` | `N/A` |
| `BOT-22` | `implementation` | Bot CL 只读与真实 3 类 CL 协作写代理 /api/mega/bot/v1/cls/[...path] | 单提交 `revert` | `yes` | `yes` | `7/8` | `2/8` | `1/1` | `M` | `BOT-08` | `序列化于 BOT-08` | `REL-BOT-01 plan child` | `BOT-08` | `N/A` |
| `BOT-09` | `implementation` | Bot Traces 只读 9 端点代理（同形 404 与零 transcript 日志） | 单提交 `revert` | `yes` | `yes` | `7/8` | `2/8` | `1/1` | `M` | `BOT-22` | `序列化于 BOT-22` | `REL-BOT-01 plan child` | `N/A` | `N/A` |
| `BOT-10` | `implementation` | 分代文档房间命名（buildDocContainerRoomName/parseRoomName）与 collab-server 测试配置 | 单提交 `revert` | `yes` | `yes` | `7/8` | `3/8` | `2/2` | `M` | `BOT-09` | `序列化于 BOT-09` | `REL-BOT-01 plan child` | `N/A（拆出 BOT-28、BOT-37）` | `N/A` |
| `BOT-37` | `implementation` | collab-server 按 docId 写锁 acquire 端点与 TTL 准入计数 | 单提交 `revert` | `yes` | `yes` | `8/8` | `2/8` | `1/2` | `M` | `BOT-10` | `序列化于 BOT-10` | `REL-BOT-01 plan child` | `BOT-10（拆出 BOT-42）` | `N/A` |
| `BOT-42` | `implementation` | collab-server 写锁 verify 余量契约与 release 分代下限驱逐 | 单提交 `revert` | `yes` | `yes` | `6/8` | `2/8` | `1/2` | `M` | `BOT-37` | `序列化于 BOT-37` | `REL-BOT-01 plan child` | `BOT-37` | `N/A` |
| `BOT-28` | `implementation` | collab-server onAuthenticate 双锁/旧分代拒门、error.reason 透传与 reset 409 | 单提交 `revert` | `yes` | `yes` | `8/8` | `2/8` | `1/2` | `M` | `BOT-42` | `序列化于 BOT-42` | `REL-BOT-01 plan child` | `BOT-10` | `N/A` |
| `BOT-29` | `implementation` | Expand：PG saveDoc 双列原子 CAS、HTTP 可选 expectedBotWriteEpoch 透传与 Bot 强制版本快照 | 单提交 `revert` | `yes` | `yes` | `8/8` | `4/8` | `3/4` | `M` | `BOT-28` | `序列化于 BOT-28` | `REL-BOT-01 plan child` | `N/A（拆出 BOT-40、BOT-45）` | `N/A` |
| `BOT-30` | `implementation` | 前端 collab.tsx authenticationFailed 原因分流与 softDisconnect 重试 | 单提交 `revert` | `yes` | `yes` | `6/8` | `2/8` | `1/1` | `M` | `BOT-29` | `序列化于 BOT-29` | `REL-BOT-01 plan child` | `N/A（拆出 BOT-41）` | `N/A` |
| `BOT-41` | `implementation` | 前端 doc-writer.tsx 分代房间切换、队列基线与分代重载草稿隔离 | 单提交 `revert` | `yes` | `yes` | `7/8` | `3/8` | `1/1` | `M` | `BOT-30` | `序列化于 BOT-30` | `REL-BOT-01 plan child` | `BOT-30（拆出 BOT-43、BOT-44）` | `N/A` |
| `BOT-44` | `implementation` | 文档版本恢复 page.tsx 与 3 份既有直接 /save E2E 迁移至 expectedBotWriteEpoch | 单提交 `revert` | `yes` | `yes` | `6/8` | `5/8` | `1/1` | `M` | `BOT-41` | `序列化于 BOT-41` | `REL-BOT-01 plan child` | `BOT-41` | `N/A` |
| `BOT-43` | `implementation` | Presence 房间与 Live Embed 消费者迁移至分代房间名 buildDocContainerRoomName | 单提交 `revert` | `yes` | `yes` | `6/8` | `4/8` | `3/5` | `M` | `BOT-44` | `序列化于 BOT-44` | `REL-BOT-01 plan child` | `BOT-41` | `N/A` |
| `BOT-40` | `implementation` | Enforce：HTTP /docs/:id/save 强制必填 expectedBotWriteEpoch（409 MEGA_CONFLICT 兼容旧标签页与真实服务端 E2E 回归） | 单提交 `revert` | `yes` | `yes` | `6/8` | `6/8` | `1/1` | `M` | `BOT-43` | `序列化于 BOT-43` | `REL-BOT-01 plan child` | `BOT-29（拆出 BOT-45）` | `N/A` |
| `BOT-45` | `implementation` | Bot 文档事务原语：saveDoc Bot 专用超时/beforeCommit 围栏与 createDoc(tx, actorBotId) | 单提交 `revert` | `yes` | `yes` | `5/8` | `2/8` | `1/2` | `M` | `BOT-40` | `序列化于 BOT-40` | `REL-BOT-01 plan child` | `BOT-40` | `N/A` |
| `BOT-11` | `implementation` | Bot 文档新建与读取 API（POST /docs 与 GET /docs/[id]） | 单提交 `revert` | `yes` | `yes` | `7/8` | `2/8` | `2/2` | `M` | `BOT-45` | `序列化于 BOT-45` | `REL-BOT-01 plan child` | `N/A（拆出 BOT-23）` | `N/A` |
| `BOT-38` | `implementation` | 复用 collab/internal-bridge.ts 实现 room-lock-client 写锁桥接 | 单提交 `revert` | `yes` | `yes` | `7/8` | `2/8` | `1/2` | `M` | `BOT-11` | `序列化于 BOT-11` | `REL-BOT-01 plan child` | `BOT-23` | `N/A` |
| `BOT-23` | `implementation` | Bot 文档编辑 API（PUT /docs/[id] + 必填 expectedBodyRevision + 强制版本快照） | 单提交 `revert` | `yes` | `yes` | `8/8` | `2/8` | `1/1` | `M` | `BOT-38` | `序列化于 BOT-38` | `REL-BOT-01 plan child` | `BOT-11（拆出 BOT-38）` | `N/A` |
| `BOT-12` | `implementation` | Bot Channels 新建 API（同事务 members.createChannel、仅 public/private、禁 dm） | 单提交 `revert` | `yes` | `yes` | `7/8` | `2/8` | `2/2` | `M` | `BOT-23` | `序列化于 BOT-23` | `REL-BOT-01 plan child` | `N/A（拆出 BOT-24）` | `N/A` |
| `BOT-24` | `implementation` | Bot Channels 发言 API（actor_bot_id 持久化、禁 dm 与 appendCollectionChild 实时提示） | 单提交 `revert` | `yes` | `yes` | `7/8` | `2/8` | `2/4` | `M` | `BOT-12` | `序列化于 BOT-12` | `REL-BOT-01 plan child` | `BOT-12` | `N/A` |
| `BOT-13` | `implementation` | @megaui/core BotAttribution DTO 与 @megaui/engine 批量 IN (...) 投影 | 单提交 `revert` | `yes` | `yes` | `6/8` | `2/8` | `3/3` | `M` | `BOT-24` | `序列化于 BOT-24` | `REL-BOT-01 plan child` | `N/A（拆出 BOT-18）` | `N/A` |
| `BOT-18` | `implementation` | @megaui/ui BotAttributionBadge 复合组件与 ChatMessage 归因插槽 | 单提交 `revert` | `yes` | `yes` | `5/8` | `3/8` | `2/4` | `M` | `BOT-13` | `序列化于 BOT-13` | `REL-BOT-01 plan child` | `BOT-13` | `N/A` |
| `BOT-14` | `implementation` | 文档前端双主体归因徽标接线、侧栏展示与 Docs 归因 E2E | 单提交 `revert` | `yes` | `yes` | `6/8` | `4/8` | `3/4` | `M` | `BOT-18` | `序列化于 BOT-18` | `REL-BOT-01 plan child` | `N/A（拆出 BOT-39）` | `N/A` |
| `BOT-39` | `implementation` | 频道前端双主体归因徽标接线、消息分组修正与 Channels 归因 E2E | 单提交 `revert` | `yes` | `yes` | `6/8` | `4/8` | `3/4` | `M` | `BOT-14` | `序列化于 BOT-14` | `REL-BOT-01 plan child` | `BOT-14` | `N/A` |
| `BOT-15` | `audit` | ADR-BOT-06 7 表面兼容审计与最终树逐文件迁移/契约/E2E 聚合验收 | 单提交 `revert` | `yes` | `yes` | `10/20` | `20/20` | `0/0` | `S` | `BOT-39` | `序列化于 BOT-39` | `no-release` | `BOT-16` | `N/A` |
| `BOT-16` | `release` | REL-BOT-01 唯一双仓 patch 发布与两仓 D 门验收 | 仅前滚新版本（`immutable-release`） | `yes` | `yes` | `10/12` | `10/12` | `0/0` | `M` | `BOT-15` | `序列化于 BOT-15` | `REL-BOT-01 plan point` | `N/A（拆出 BOT-15）` | `N/A` |
| `BOT-17` | `release` | 组外终态证据、DEFER-ADM-02 关闭与状态收口（无版本） | 前滚修正（`forward-only`） | `yes` | `yes` | `9/12` | `5/12` | `0/0` | `S` | `BOT-16` | `序列化于 BOT-16` | `independent` | `N/A` | `N/A` |

#### Verification 判定口径与全局标准命令（CMD-01..CMD-07，AGENTS.md 对齐）

- `CMD-01`（typecheck）：`pnpm turbo run typecheck`
- `CMD-02`（build）：`pnpm turbo run build`
- `CMD-03`（lint，含依赖方向守卫）：`pnpm turbo run lint`（守卫经 turbo 根任务 `//#lint:deps` 挂入 `lint` 任务的 `dependsOn`，命令文本本身不变；也可单跑 `pnpm run lint:deps`）
- `CMD-04`（指定文件单测）：`pnpm vitest run <path> --reporter=verbose`
- `CMD-05`（全量单测，ER-13 客观命中 `T-1..T-6` 或收口门时）：`CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run`（`passWithNoTests=false`）
- `CMD-06`（指定契约测试）：`CI=true pnpm vitest run <path> --reporter=verbose`
- `CMD-07`（指定 Playwright E2E）：`pnpm exec playwright test <spec>`（同步 `catalog/<spec>.md` 与 `TEST-CATALOG.md`）
- **禁止静默跳过与零命中三分支守卫：** 所有数据库、迁移与契约 Vitest 命令强制带 `CI=true` 与 `--reporter=verbose`，缺少 Docker 或 `DATABASE_URL` 时硬失败而非跳过；任何零命中 `rg` 守卫均使用三分支模板区分退出码 `0`（命中报错）/`1`（零命中通过）/`>1`（工具错误报错）。

---

### Phase 0: 原子数据迁移、禁删触发器与 Bot/Token/Grant 引擎

**目标:** 按 `RN-07` 先例单卡原子落地 Drizzle Schema + `db:generate` SQL + 快照链（`BOT-01`，原 `BOT-25` 并回退役），再落禁删触发器与 GC-15 双文档授权规范（`BOT-31`）及 `@megaui/engine` 全量 Bot/Token/Grant 领域服务。

**进入条件:**
- `DEP-BOT-01`（`HSG-05` `done/complete`）、`DEP-BOT-02`（`../mega2` `SPB` 收口）与 `DEP-BOT-04`（`SPB` 双仓发版完成）均已解除。

**退出条件:**
- `BOT-01` → `BOT-31` → `BOT-02` → `BOT-32` → `BOT-19` → `BOT-03` → `BOT-33` → `BOT-26` 全部推送 `main` 且 `ci.yml` 绿灯。

---

### Task BOT-01: Drizzle Bot/Token/Grant Schema、前滚迁移 `<NNNN>_*`、快照链与外键约束（原子迁移）

**Task type:** `migration`

**Lifecycle / Acceptance:** `done` / `complete`（已提交并推送 `5eed78c6adbf`；全量本地 C/T-1/T-3 门全绿；远端 `ci.yml` 因 `Omarch-Server` 宿主 btrfs/PG I/O 退化超时，经 `2026-12-06 01:50:28 UTC` 用户批准切换 G-12 本地不推送窗口并落地 `6d87604eab89` `tmpfs` CI 修复，待 `BOT-16` 统一远端验证收口）

**Description:** 遵循本仓 `RN-07` 先例（`migrate.test.ts:762,770-800`）与 `packages/database/package.json:15`（`db:generate`）原子交付 Drizzle Schema、生成的 SQL 前滚迁移 `<NNNN>_bot_tables_and_doc_epochs.sql`、`_journal.json` 与 `<NNNN>_snapshot.json`（消除 Schema 与迁移/快照链漂移及列未落库风险；原 `BOT-25` 于 R6 并回本卡并保留编号不复用）：新增 4 张 Bot 表、外键约束（含 `mega_bots.created_by` / `mega_bot_tokens.created_by` / `mega_bot_grants.user_id` 引用 `user.id` 显式采用 `ON DELETE RESTRICT` 以配合 `BOT-31` 禁删触发器）、可空 `actor_bot_id` 与默认 `1` 的 `mega_docs.{bot_write_epoch,body_revision}`。

**Out of scope:**
- PostgreSQL `BEFORE DELETE` 禁删触发器与 GC-15 运维授权规范（已拆出至 `BOT-31`）
- `@megaui/engine` 业务服务（由 `BOT-02` 起后续卡承接）
- 修改任何既有历史迁移文件（严禁改写已发布迁移）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `packages/database/src/schema/mega/schema.test.ts:55,83` 断言 22 张表；`packages/database/package.json:15` 使用 `drizzle-kit generate` 生成迁移与快照；`migrate.test.ts:44-82,762-800` 校验显式表清单与快照链 | `packages/database/src/schema/mega/schema.test.ts:55,83`；`packages/database/src/migrate.test.ts:44-82,762-800`；`packages/database/drizzle/meta/_journal.json` |

**Acceptance criteria:**

（G-12 窗口前置门，不计入 AC 上限：开工前核对 `DEP-BOT-01` [`HSG-05` `done/complete`]、`DEP-BOT-02` [`../mega2` `SPB` 收口] 与 `DEP-BOT-04` [`SPB` 双仓发版完成] 均已解除，并记录本卡基线 SHA。）

- [x] `mega-bots.ts` 导出 `megaBots`、`megaBotTokens`、`megaBotGrants`、`megaBotGrantResources` 四张表且 `schema.test.ts` 总表数断言更新为 26 张并通过
- [x] Bot 表外键声明符合 `ADR-BOT-01`（`tokens`/`grants -> bots` 为 `RESTRICT`、`grant_resources -> grants` 为 `CASCADE`、`actor_bot_id -> bots` 为 `SET NULL`）
- [x] 用户外键 `mega_bots.created_by`、`mega_bot_tokens.created_by`、`mega_bot_grants.user_id` 均显式声明 `ON DELETE RESTRICT`（与 `BOT-31` 禁删触发器自洽，测试按 ER-14 销毁隔离库清理）
- [x] `megaDocs`、`megaDocVersions`、`megaMessages` 新增可空 `actorBotId`，`megaDocs` 新增 `botWriteEpoch` 与 `bodyRevision`（`NOT NULL DEFAULT 1`）
- [x] 通过 `pnpm --filter @megaui/database run db:generate` 生成 `<NNNN>_bot_tables_and_doc_epochs.sql`、`_journal.json` 与 `<NNNN>_snapshot.json` 且再次运行 `drizzle-kit generate` 零差异
- [x] `migrate.test.ts` `EXPECTED_PUBLIC_TABLES` 新增 4 张表且在隔离 PG 中前滚迁移、列默认值与外键元数据全部通过
- [x] 重跑迁移保持幂等，中断恢复场景校验无半迁移残留

**Verification:**

- [x] `pnpm vitest run packages/database/src/schema/mega/schema.test.ts --reporter=verbose`（断言 26 张表导出、双版本列与全部外键策略含用户外键 `RESTRICT`）
- [x] `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose`（自建隔离 Docker PG 验证 4 张新表、快照链一致、外键、默认值、重跑幂等与中断恢复）
- [x] `pnpm turbo run typecheck --filter=@megaui/database`（确认 Schema 导出类型零报错）

**Full-suite trigger:** T-1, T-3: 修改 `packages/database/drizzle/**` 且 `Task type = migration`

**Dependencies:** `DEP-BOT-01`、`DEP-BOT-02`、`DEP-BOT-04`

**Deliverables:** N/A

**Implementation write set:** `packages/database/src/schema/mega/mega-bots.ts`、`packages/database/src/schema/mega/mega-docs.ts`、`packages/database/src/schema/mega/mega-chat.ts`、`packages/database/src/schema/mega/index.ts`、`packages/database/drizzle/<NNNN>_bot_tables_and_doc_epochs.sql`、`packages/database/drizzle/meta/_journal.json`、`packages/database/drizzle/meta/<NNNN>_snapshot.json`、`packages/database/src/schema/mega/schema.test.ts`、`packages/database/src/migrate.test.ts`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `packages/database/src/schema/mega/mega-bots.ts`, `packages/database/src/schema/mega/mega-docs.ts`, `packages/database/src/schema/mega/mega-chat.ts`, `packages/database/src/schema/mega/index.ts`, `packages/database/drizzle/<NNNN>_bot_tables_and_doc_epochs.sql`, `packages/database/drizzle/meta/_journal.json`, `packages/database/drizzle/meta/<NNNN>_snapshot.json`, `packages/database/src/schema/mega/schema.test.ts`, `packages/database/src/migrate.test.ts`

**Docs and compatibility impact:** `N/A`（数据库结构原子扩展；GC-15 运维授权规范随 `BOT-31` 同步 `docs/implementation/{system-admin,feishu-login}.md`）

**Rollback mode:** `forward-only`

**Migration and rollback:** 严格前滚迁移（`forward-only`）：同提交落地 Drizzle Schema + `db:generate` SQL + 快照链，仅新增表与可空/默认 `1` 列；以 `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose` 验证

**Security and privacy:** Schema 仅存 `tokenHash`/`grantHash`（`varchar(64)` SHA-256），不设明文列；用户外键 `RESTRICT` 防止级联冲突与审计断链

**Performance budget:** 新增列使用静态常量 `DEFAULT 1`（PG 11+ O(1) 元数据加列）并建立复合索引

**Estimated scope:** `M`（3 个目录落点：`packages/database/drizzle`, `packages/database/drizzle/meta`, `packages/database/src/schema/mega`；7 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=migration; axis=Drizzle Bot/Token/Grant Schema、前滚迁移 <NNNN>_*、快照链与外键约束; recovery=前滚修正（forward-only）; complete=yes; self-contained=yes; AC=7/8; VER=3/8; landing=3; prod-files=7; scope=M; deps=DEP-BOT-01,DEP-BOT-02,DEP-BOT-04; writeset=no-overlap; release=REL-BOT-01 plan child; split-from=N/A（R6 并回原 BOT-25，拆出 BOT-31）; exception=N/A`

---

### Task BOT-31: PostgreSQL Bot 表禁删/禁清空触发器与 GC-15 部署级运行角色授权规范

**Task type:** `migration`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 标准本地不推送窗口：已通过聚焦 + 全仓 `CMD-01`/`02`/`03`/`05` 与文档链接门，待 `BOT-16` 统一推送与双仓发版收口）

**Description:** 经 `drizzle-kit generate --custom` 追加独立前滚迁移 `<NNNN+1>_bot_delete_triggers.sql`（仅含触发器 DDL、不改表结构，与 `BOT-01` 快照链零漂移）：为 `mega_bots`、`mega_bot_tokens`、`mega_bot_grants` 绑定 `BEFORE DELETE` 与 `BEFORE TRUNCATE` 禁删/禁清空触发器，并为 `mega_bot_grant_resources` 绑定 `BEFORE TRUNCATE` 触发器（覆盖 4 张 Bot 表的全部 `TRUNCATE` 路径）；严格遵循本仓 `GC-15` 部署级角色模型（`docs/implementation/feishu-login.md:631-642`），迁移不硬编码虚构角色名，在 `docs/implementation/feishu-login.md` §「数据库角色」与 `docs/implementation/system-admin.md` 成对登记 4 张 Bot 表不授 `DELETE`/`TRUNCATE` 的按表授权例外，同时如实界定 `assertRuntimeRoleScope` 仅在飞书 `NODE_ENV=production` 生效（`feishu-login.md:641-642`）、legacy/自托管部署由运维按该节配置非 owner 运行角色防 `DISABLE TRIGGER`。

**Out of scope:**
- 新增或修改表列定义（已由 `BOT-01` 完成）
- 在 SQL 迁移中硬编码不存在的固定角色名（遵循 `docs/implementation/feishu-login.md:633-634` 部署级模型）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `docs/implementation/feishu-login.md:631-642` 为 GC-15 数据库角色单一事实源（`:633` 约定默认 `SELECT/INSERT/UPDATE/DELETE`，`:641-642` 明确 `assertRuntimeRoleScope` 仅在飞书 `NODE_ENV=production` 运行），`packages/database/src/role-scope.test.ts` 用一次性非 owner PG 角色验证所有权隔离 | `docs/implementation/feishu-login.md:631-642`；`packages/database/src/role-scope.test.ts` |

**Acceptance criteria:**

（G-12 窗口前置门，不计入 AC 上限：按 `2026-12-06 01:50:28 UTC` 用户修订已补记 `BOT-01` `5eed78c6adbf` 远端超时诊断、授权 `6d87604eab89` `tmpfs` 修复与 G-12 本地不推送窗口切换至本计划「实施证据汇总」与 `plan-status.md`。）

- [x] 对 `mega_bots` 执行物理 `DELETE` 或 `TRUNCATE` 均被 PG 触发器拒绝
- [x] 对 `mega_bot_tokens` 执行物理 `DELETE` 或 `TRUNCATE` 均被 PG 触发器拒绝
- [x] 对 `mega_bot_grants` 执行物理 `DELETE` 或 `TRUNCATE` 均被 PG 触发器拒绝
- [x] 对 `mega_bot_grant_resources` 执行 `TRUNCATE` 被 PG `BEFORE TRUNCATE` 触发器拒绝
- [x] 迁移文件不硬编码固定部署角色名，在隔离 PG 中 `migrate.test.ts` 幂等通过
- [x] `role-scope.test.ts` 使用一次性非 owner 运行角色验证上述 4 表 `DELETE`/`TRUNCATE` 被拒绝
- [x] `role-scope.test.ts` 使用同一一次性非 owner 运行角色验证 `ALTER TABLE mega_bots DISABLE TRIGGER ALL` 被 PG 权限拒绝
- [x] （ER-06 强制门，不计入 AC 上限）同步更新 `docs/implementation/feishu-login.md` §「数据库角色」与 `docs/implementation/system-admin.md`，登记 4 张 Bot 表不授 `DELETE`/`TRUNCATE` 的按表授权例外、触发器覆盖范围及 `assertRuntimeRoleScope` 仅在飞书 `NODE_ENV=production` 生效（legacy 靠运维非 owner 角色供给）的精确边界

**Verification:**

- [x] `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose`（断言触发器迁移幂等应用且 4 表 `DELETE`/`TRUNCATE` 均按规被拒）
- [x] `CI=true pnpm vitest run packages/database/src/role-scope.test.ts --reporter=verbose`（断言非 owner 运行角色无法 `DELETE`/`TRUNCATE`/`DISABLE TRIGGER`）
- [x] `bash scripts/check-docs-links.sh`（确认 `feishu-login.md` 与 `system-admin.md` 链接有效）

**Full-suite trigger:** T-1, T-3: 修改 `packages/database/drizzle/**` 且 `Task type = migration`

**Dependencies:** `BOT-01`

**Deliverables:** N/A

**Implementation write set:** `packages/database/drizzle/<NNNN+1>_bot_delete_triggers.sql`、`packages/database/drizzle/meta/_journal.json`、`packages/database/drizzle/meta/<NNNN+1>_snapshot.json`、`packages/database/src/migrate.test.ts`、`packages/database/src/role-scope.test.ts`、`docs/implementation/system-admin.md`、`docs/implementation/feishu-login.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `packages/database/drizzle/<NNNN+1>_bot_delete_triggers.sql`, `packages/database/drizzle/meta/_journal.json`, `packages/database/drizzle/meta/<NNNN+1>_snapshot.json`, `packages/database/src/migrate.test.ts`, `packages/database/src/role-scope.test.ts`, `docs/implementation/system-admin.md`, `docs/implementation/feishu-login.md`

**Docs and compatibility impact:** 同步 `docs/implementation/feishu-login.md` 与 `docs/implementation/system-admin.md`；兼容影响：仅约束新增 4 张 Bot 表物理删除/清空，既有表零变化

**Rollback mode:** `forward-only`

**Migration and rollback:** 严格前滚迁移（`forward-only`）：仅增加 `BEFORE DELETE`/`BEFORE TRUNCATE` 触发器与函数，不改表结构；以 `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose` 验证

**Security and privacy:** DB 层由 `BEFORE DELETE`/`BEFORE TRUNCATE` 触发器拦截 4 张 Bot 表删除/清空，配合非 owner 运行角色防 `DISABLE TRIGGER`（飞书 `NODE_ENV=production` 由 `assertRuntimeRoleScope` 启动强校验，legacy 由运维按文档供给）

**Performance budget:** 触发器仅在非法 `DELETE`/`TRUNCATE` 路径触发，对正常读写零开销

**Estimated scope:** `M`（2 个目录落点：`packages/database/drizzle`, `packages/database/drizzle/meta`；3 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=migration; axis=PostgreSQL Bot 表禁删/禁清空触发器与 GC-15 部署级运行角色授权规范; recovery=前滚修正（forward-only）; complete=yes; self-contained=yes; AC=7/8; VER=3/8; landing=2; prod-files=3; scope=M; deps=BOT-01; writeset=序列化于 BOT-01; release=REL-BOT-01 plan child; split-from=BOT-01; exception=N/A`

---

### Task BOT-02: `@megaui/engine` Bot 注册、查询与输入规范化服务

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`bots.test.ts` 7/7 + `@megaui/engine` typecheck/lint/depcruise 全绿）

**Description:** 在 `@megaui/engine` 建立 `services/bots` 模块，提供 `createBot`、`getBot`、`listBots` 与受控输入规范化器（合法 `slug`/`displayName`、首期 6 类合法 scope 白名单、规范 `path_prefixes` 去重校验；权限收紧/软停用已拆出至 `BOT-32`，Token 管理已拆出至 `BOT-19`）。

**Out of scope:**
- Bot 权限更新、软停用级联与重新启用（已拆出至 `BOT-32`）
- Bot Token 2 槽签发与校验（已拆出至 `BOT-19`）
- 动态 Grant 签发与运行时交集（由 `BOT-03`/`BOT-33`/`BOT-26` 承接）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `packages/engine/src/index.ts` 集中导出领域服务工厂，当前无 `services/bots` 目录 | `packages/engine/src/index.ts` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-31` 已本地签名提交 `8d9d88bdc7e4`。）

- [x] `createBot` 在唯一 `slug` 与合法参数下创建 `status = "active"` 的 Bot 记录
- [x] `createBot` 对重复 `slug` 抛出冲突错误 `409 BOT_SLUG_CONFLICT`
- [x] `createBot` 对超出首期 6 类白名单的 `allowedScopes` 返回 `400`
- [x] `createBot` 对含 `..`/`.`/`//`/非 `/` 开头或控制字符的 `allowedPathPrefixes` 返回 `400`
- [x] `createBot` 允许纯 Docs/Channels Bot 使用空数组 `allowedPathPrefixes: []`
- [x] `getBot` 对不存在 ID 抛出 `MegaNotFoundError`
- [x] `listBots` 返回按创建时间倒序排列的脱敏 Bot 列表（不含任何密钥字段）

**Verification:**

- [x] `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run packages/engine/src/services/bots/bots.test.ts --reporter=verbose`（新增 `(new)` DB 集成测试覆盖 `createBot`/`getBot`/`listBots` 正反向分支）
- [x] `pnpm turbo run typecheck --filter=@megaui/engine`（确认导出类型零报错）

**Full-suite trigger:** none

**Dependencies:** `BOT-31`

**Deliverables:** N/A

**Implementation write set:** `packages/engine/src/services/bots/types.ts`、`packages/engine/src/services/bots/bots.ts`、`packages/engine/src/services/bots/index.ts`、`packages/engine/src/index.ts`、`packages/engine/src/services/bots/bots.test.ts`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `packages/engine/src/services/bots/types.ts`, `packages/engine/src/services/bots/bots.ts`, `packages/engine/src/services/bots/index.ts`, `packages/engine/src/index.ts`, `packages/engine/src/services/bots/bots.test.ts`

**Docs and compatibility impact:** `N/A`（纯新增内部引擎 API，无对外行为变化）

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 严格白名单校验 scope 与规范路径前缀，防路径穿越注入

**Performance budget:** 单行写入与索引查询，无全表扫描

**Estimated scope:** `M`（2 个目录落点：`packages/engine/src`, `packages/engine/src/services/bots`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=@megaui/engine Bot 注册、查询与输入规范化服务; recovery=单提交 revert; complete=yes; self-contained=yes; AC=7/8; VER=2/8; landing=2; prod-files=4; scope=M; deps=BOT-31; writeset=序列化于 BOT-31; release=REL-BOT-01 plan child; split-from=N/A（拆出 BOT-19、BOT-32）; exception=N/A`

---

### Task BOT-32: `@megaui/engine` Bot 权限收紧、软停用级联与重新启用

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`bots.test.ts` 9/9 + `@megaui/engine` typecheck/lint/depcruise 全绿）

**Description:** 在 `services/bots/bots.ts` 实现 `updateBot`（校验新范围并刷新记录、保留既有 Grant 交由运行时动态求交）、`deactivateBot`（单事务标 `disabled` 并原子吊销该 Bot 全部未吊销 Token 与未吊销 Grant）与 `reactivateBot`（恢复 `active` 且不复活历史已吊销凭据）。

**Out of scope:**
- 物理删除 Bot 记录（已被 `BOT-31` 禁止）
- 管理员 HTTP BFF 与审计接线（由 `BOT-04` 承接）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `BOT-02` 已建立 `services/bots/bots.ts` 与 `bots.test.ts` | `packages/engine/src/services/bots/bots.ts` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-02` 已本地签名提交 `cad6c17`。）

- [x] `updateBot` 校验新 `allowedScopes` 与 `allowedPathPrefixes` 合法后更新目标 Bot 记录
- [x] `updateBot` 收紧权限范围时保留既有 Grant 行不变（由运行时 `grant ∩ bot` 实时收紧）
- [x] `deactivateBot` 在单一 PG 事务内将 `mega_bots.status` 置为 `disabled`
- [x] `deactivateBot` 在同一事务内将其全部未吊销 `mega_bot_tokens` 写入 `revoked_at`
- [x] `deactivateBot` 在同一事务内将其全部未吊销 `mega_bot_grants` 写入 `revoked_at`
- [x] `reactivateBot` 将已停用 Bot 的 `status` 恢复为 `active`
- [x] `reactivateBot` 保持先前已写入 `revoked_at` 的历史 Token 与 Grant 为吊销状态

**Verification:**

- [x] `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run packages/engine/src/services/bots/bots.test.ts --reporter=verbose`（断言 `updateBot`/`deactivateBot` 同事务级联/`reactivateBot` 不复活旧凭据）
- [x] `pnpm turbo run typecheck --filter=@megaui/engine`（确认类型检查通过）

**Full-suite trigger:** none

**Dependencies:** `BOT-02`

**Deliverables:** N/A

**Implementation write set:** `packages/engine/src/services/bots/bots.ts`、`packages/engine/src/services/bots/types.ts`、`packages/engine/src/services/bots/bots.test.ts`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `packages/engine/src/services/bots/bots.ts`, `packages/engine/src/services/bots/types.ts`, `packages/engine/src/services/bots/bots.test.ts`

**Docs and compatibility impact:** `N/A`（内部引擎服务；管理面文档随 `BOT-04` 同步）

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 软停用单事务即时切断所有活跃凭据，消除停用与吊销时间窗

**Performance budget:** 按 `bot_id` 索引单事务批量更新

**Estimated scope:** `M`（1 个目录落点：`packages/engine/src/services/bots`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=@megaui/engine Bot 权限收紧、软停用级联与重新启用; recovery=单提交 revert; complete=yes; self-contained=yes; AC=7/8; VER=2/8; landing=1; prod-files=2; scope=M; deps=BOT-02; writeset=序列化于 BOT-02; release=REL-BOT-01 plan child; split-from=BOT-02; exception=N/A`

---

### Task BOT-19: `@megaui/engine` Bot Token 2 槽并发锁、一次性明文与常量时间校验

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`tokens.test.ts` 3/3 + `@megaui/engine` typecheck/lint/depcruise 全绿）

**Description:** 实现 `issueBotToken`、`revokeBotToken`、`listBotTokens` 与 `verifyBotToken`：按 `botId` 使用 `pg_advisory_xact_lock` 串行化签发保证每 Bot 至多 2 个活跃 Token 槽位，数据库仅持久化 `mbot_` Token 的 SHA-256 哈希与脱敏前缀，并在校验时通过常量时间 `timingSafeEqual` 核对。

**Out of scope:**
- 管理员 Token HTTP BFF 与审计写入（由 `BOT-27` 承接）
- 一次性明文展示弹窗 UI（由 `BOT-34` 承接）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `docs.ts:390` 已使用 `pg_advisory_xact_lock`，`internal-bridge.ts:114` 已使用常量时间比对模式 | `packages/engine/src/services/docs/docs.ts:390`；`packages/engine/src/services/collab/internal-bridge.ts:114` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-32` 已本地签名提交 `b194bdb`。）

- [x] `issueBotToken` 经 `pg_advisory_xact_lock` 在并发竞争下确保单个 Bot 活跃 Token 数不超过 2
- [x] `issueBotToken` 拒绝向已停用 Bot 签发并返回 `409 BOT_DISABLED`
- [x] `issueBotToken` 在已有 2 个未吊销 Token 时拒绝签发并返回 `409 BOT_TOKEN_LIMIT_REACHED`
- [x] `issueBotToken` 生成 `mbot_` 前缀高熵明文仅在当次返回值暴露
- [x] `mega_bot_tokens` 持久化行仅保存 SHA-256 `tokenHash` 与脱敏前缀（不含明文）
- [x] `revokeBotToken` 写入 `revoked_at` 立即失效目标 Token
- [x] `verifyBotToken` 经 `timingSafeEqual` 仅放行未吊销且所属 Bot 活跃的合法 Token（其余一律返 `null`）
- [x] `listBotTokens` 仅返回脱敏元数据字段（不含 `tokenHash` 与明文）

**Verification:**

- [x] `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run packages/engine/src/services/bots/tokens.test.ts --reporter=verbose`（新增 `(new)` 测试覆盖并发 2 槽锁、单向哈希存储、`timingSafeEqual` 与零哈希泄露）
- [x] `pnpm turbo run typecheck --filter=@megaui/engine`（确认类型检查通过）

**Full-suite trigger:** none

**Dependencies:** `BOT-32`

**Deliverables:** N/A

**Implementation write set:** `packages/engine/src/services/bots/tokens.ts`、`packages/engine/src/services/bots/types.ts`、`packages/engine/src/services/bots/index.ts`、`packages/engine/src/services/bots/tokens.test.ts`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `packages/engine/src/services/bots/tokens.ts`, `packages/engine/src/services/bots/types.ts`, `packages/engine/src/services/bots/index.ts`, `packages/engine/src/services/bots/tokens.test.ts`

**Docs and compatibility impact:** `N/A`（内部引擎服务；对外 Token 文档随 `BOT-27` 同步）

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 32 字节 CSPRNG 熵、SHA-256 单向存储与 `timingSafeEqual` 恒定时间校验

**Performance budget:** 按 `token_hash` 唯一索引 O(1) 查询

**Estimated scope:** `M`（1 个目录落点：`packages/engine/src/services/bots`；3 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=@megaui/engine Bot Token 2 槽并发锁、一次性明文与常量时间校验; recovery=单提交 revert; complete=yes; self-contained=yes; AC=8/8; VER=2/8; landing=1; prod-files=3; scope=M; deps=BOT-32; writeset=序列化于 BOT-32; release=REL-BOT-01 plan child; split-from=BOT-02; exception=N/A`

---

### Task BOT-03: `@megaui/engine` 动态短期 Grant TTL 与权限子集校验

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`grants.test.ts` 2/2 + `@megaui/engine` typecheck/lint/depcruise 全绿）

**Description:** 在 `services/bots/grants.ts` 实现 `issueBotGrant` 的前置校验：默认 TTL `30m`、硬上限 `24h`（无续期接口）、`scopes` 非空且严格为活跃 Bot `allowedScopes` 子集、含 `mega2` 作用域时 `pathPrefixes` 非空且落于 Bot 组件边界内（纯 Docs/Channels Grant 允许空 `pathPrefixes`；持久化/列举/吊销已拆出至 `BOT-33`，运行时交集已拆出至 `BOT-26`）。

**Out of scope:**
- Grant 秘密持久化、列表脱敏与所有者吊销（已拆出至 `BOT-33`）
- Grant 运行时 `grant ∩ bot` 交集校验（已拆出至 `BOT-26`）
- 外部 Agent 异步发起 Grant 审批流（已登记 `DEFER-BOT-03`）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| ADR-BOT-02 约定默认 TTL `30m`、硬上限 `24h`、纯 Docs/Channels 允许空路径 | `docs/plan/plan-20261201-bot-admin-delegated-api.md`（ADR-BOT-02） |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-19` 已本地签名提交 `7f77db8`。）

- [x] `issueBotGrant` 在省略 `ttlSeconds` 时默认设置 `1800` 秒（`30m`）有效期
- [x] `issueBotGrant` 对 `ttlSeconds <= 0` 返回 `400`
- [x] `issueBotGrant` 对 `ttlSeconds > 86400`（`24h`）返回 `400`
- [x] `issueBotGrant` 对空 `scopes` 或越出目标 Bot `allowedScopes` 的项返回 `400`
- [x] `issueBotGrant` 对已停用目标 Bot 返回 `409 BOT_DISABLED`
- [x] `issueBotGrant` 对含任一 `mega2` 作用域的请求校验 `pathPrefixes` 非空且处于 Bot `allowedPathPrefixes` 组件边界内
- [x] `issueBotGrant` 允许纯 Docs/Channels Grant 使用空数组 `pathPrefixes: []`

**Verification:**

- [x] `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run packages/engine/src/services/bots/grants.test.ts --reporter=verbose`（新增 `(new)` 测试覆盖 TTL、scope 子集、路径边界与纯 Docs/Channels 空路径校验）
- [x] `pnpm turbo run typecheck --filter=@megaui/engine`（确认类型检查通过）

**Full-suite trigger:** none

**Dependencies:** `BOT-19`

**Deliverables:** N/A

**Implementation write set:** `packages/engine/src/services/bots/grants.ts`、`packages/engine/src/services/bots/types.ts`、`packages/engine/src/services/bots/index.ts`、`packages/engine/src/services/bots/grants.test.ts`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `packages/engine/src/services/bots/grants.ts`, `packages/engine/src/services/bots/types.ts`, `packages/engine/src/services/bots/index.ts`, `packages/engine/src/services/bots/grants.test.ts`

**Docs and compatibility impact:** `N/A`（内部引擎校验；用户与 API 文档随 `BOT-20`/`BOT-21` 同步）

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 签发期即拦截超长 TTL 与越权范围，不提供续期接口

**Performance budget:** 单次 Bot 索引查询 + 内存子集校验

**Estimated scope:** `M`（1 个目录落点：`packages/engine/src/services/bots`；3 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=@megaui/engine 动态短期 Grant TTL 与权限子集校验; recovery=单提交 revert; complete=yes; self-contained=yes; AC=7/8; VER=2/8; landing=1; prod-files=3; scope=M; deps=BOT-19; writeset=序列化于 BOT-19; release=REL-BOT-01 plan child; split-from=N/A（拆出 BOT-26、BOT-33）; exception=N/A`

---

### Task BOT-33: `@megaui/engine` Grant 一次性秘密持久化、列表脱敏与所有者即时吊销

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`grants.test.ts` 3/3 + `@megaui/engine` typecheck/lint/depcruise 全绿）

**Description:** 补齐 `issueBotGrant` 的 `mgrant_` 随机秘密生成与 SHA-256 哈希落库（仅当次响应返回明文），实现 `listUserBotGrants`（仅返回本人 Grant 脱敏摘要）与 `revokeBotGrant`（仅允许 `user_id` 本人吊销，非所有者抛出 `403`）。

**Out of scope:**
- 管理员跨用户代吊销（首期仅支持本人吊销或管理员软停用 Bot 级联吊销）
- 运行时交集验证（由 `BOT-26` 承接）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `BOT-03` 已建立 `services/bots/grants.ts` 与 `grants.test.ts` | `packages/engine/src/services/bots/grants.ts` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-03` 已本地签名提交 `5f787cd`。）

- [x] `issueBotGrant` 生成 `mgrant_` 随机秘密仅在当次返回值暴露
- [x] `mega_bot_grants` 持久化行仅保存 SHA-256 `grantHash` 与脱敏前缀（不含明文）
- [x] `listUserBotGrants` 仅返回 `user_id === actorUserId` 的记录（按创建时间倒序）
- [x] `listUserBotGrants` 返回值不含 `grantHash` 或 `mgrant_` 明文
- [x] `revokeBotGrant` 允许签发者本人写入 `revoked_at` 即时吊销
- [x] `revokeBotGrant` 对非所有者吊销请求抛出 `MegaForbiddenError`（`403`）
- [x] `revokeBotGrant` 对不存在的 `grantId` 抛出 `MegaNotFoundError`（`404`）

**Verification:**

- [x] `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run packages/engine/src/services/bots/grants.test.ts --reporter=verbose`（覆盖单向哈希存储、跨用户隔离列表与非所有者 `403`）
- [x] `pnpm turbo run typecheck --filter=@megaui/engine`（确认类型检查通过）

**Full-suite trigger:** none

**Dependencies:** `BOT-03`

**Deliverables:** N/A

**Implementation write set:** `packages/engine/src/services/bots/grants.ts`、`packages/engine/src/services/bots/types.ts`、`packages/engine/src/services/bots/grants.test.ts`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `packages/engine/src/services/bots/grants.ts`, `packages/engine/src/services/bots/types.ts`, `packages/engine/src/services/bots/grants.test.ts`

**Docs and compatibility impact:** `N/A`（内部引擎服务）

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 32 字节 CSPRNG 与 SHA-256 单向存储，严格按 `user_id` 隔离读写

**Performance budget:** 按 `(user_id, created_at)` 索引查询

**Estimated scope:** `M`（1 个目录落点：`packages/engine/src/services/bots`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=@megaui/engine Grant 一次性秘密持久化、列表脱敏与所有者即时吊销; recovery=单提交 revert; complete=yes; self-contained=yes; AC=7/8; VER=2/8; landing=1; prod-files=2; scope=M; deps=BOT-03; writeset=序列化于 BOT-03; release=REL-BOT-01 plan child; split-from=BOT-03; exception=N/A`

---

### Task BOT-26: `@megaui/engine` Grant 运行时 `grant ∩ bot` 交集验证与新建资源事务登记

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：Phase 0 全部 8/8 活动卡本地验证全绿，`bots`/`tokens`/`grants` 16/16 + `@megaui/engine` typecheck/lint/depcruise 全绿）

**Description:** 实现 `verifyBotGrant` 运行时动态交集计算与 `registerGrantResource` 事务内资源登记：实时计算 `effectiveScopes = grant.scopes ∩ bot.allowedScopes` 与 `effectivePathPrefixes = grant.pathPrefixes ∩ bot.allowedPathPrefixes`（按路径组件边界求交）；`effectiveScopes` 为空恒拒 `BOT_SCOPE_DENIED`，`effectivePathPrefixes` 为空对纯 Docs/Channels 或混合 Grant 的应用内能力放行、仅在 `mega2` 路径校验 helper 拒 `BOT_PATH_DENIED`。

**Out of scope:**
- HTTP 中间件双凭据拼装与 FSL-156 解析（由 `BOT-21` 承接）
- Docs/Channels 路由层事务编排（由 `BOT-11`/`BOT-12` 承接）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| ADR-BOT-02 定义 `effectiveScopes` 全局拒收与 `effectivePathPrefixes` 仅阻断 `mega2` 路径域分流契约 | `docs/plan/plan-20261201-bot-admin-delegated-api.md`（ADR-BOT-02） |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-33` 已本地签名提交 `8185396`。）

- [x] `verifyBotGrant` 经 `timingSafeEqual` 拒绝哈希不匹配、已吊销、已过期或所属 Bot 非活跃的 Grant
- [x] `verifyBotGrant` 实时计算 `effectiveScopes = grant.scopes ∩ bot.allowedScopes`，交集为空时拒绝 `BOT_SCOPE_DENIED`
- [x] `verifyBotGrant` 按组件边界实时计算 `effectivePathPrefixes`（`/app` 不匹配 `/app2`）
- [x] 纯 Docs/Channels Grant 在 `effectivePathPrefixes` 为空时通过 `verifyBotGrant`
- [x] 混合 Grant 路径收紧至空时通过 `verifyBotGrant`（保留 `docs:write`/`channels:write`），而路径校验 helper 返回 `BOT_PATH_DENIED`
- [x] `registerGrantResource(tx, ...)` 在外部 Drizzle 事务内写入 `mega_bot_grant_resources`（随外层回滚一起回滚）
- [x] `hasGrantResourceAccess` 仅在 `grant.resourceIds` 或 `mega_bot_grant_resources` 命中目标 ID 时返回 `true`

**Verification:**

- [x] `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run packages/engine/src/services/bots/grants.test.ts --reporter=verbose`（覆盖动态收紧交集、纯/混合 Grant 空路径分流与同事务资源登记回滚）
- [x] `pnpm turbo run typecheck --filter=@megaui/engine`（确认类型检查通过）

**Full-suite trigger:** none

**Dependencies:** `BOT-33`

**Deliverables:** N/A

**Implementation write set:** `packages/engine/src/services/bots/grants.ts`、`packages/engine/src/services/bots/index.ts`、`packages/engine/src/services/bots/grants.test.ts`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `packages/engine/src/services/bots/grants.ts`, `packages/engine/src/services/bots/index.ts`, `packages/engine/src/services/bots/grants.test.ts`

**Docs and compatibility impact:** `N/A`（内部运行时交集求值；对外错误码随 `BOT-21` 文档化）

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 管理员收紧 Bot 范围后零延迟生效，且混合 Grant 路径为空时仅阻断 `mega2` 路径域

**Performance budget:** 单次 JOIN 查询 `mega_bot_grants` + `mega_bots`

**Estimated scope:** `M`（1 个目录落点：`packages/engine/src/services/bots`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=@megaui/engine Grant 运行时 grant ∩ bot 交集验证与新建资源事务登记; recovery=单提交 revert; complete=yes; self-contained=yes; AC=7/8; VER=2/8; landing=1; prod-files=2; scope=M; deps=BOT-33; writeset=序列化于 BOT-33; release=REL-BOT-01 plan child; split-from=BOT-03; exception=N/A`

---

### Phase 1: 系统管理员 Bots 后台（`DEFER-ADM-02`）与用户设置页同步 Grant

**目标:** 交付系统管理员 `/[lang]/workspace/admin/bots` 全生命周期、2 槽一次性明文 Token 弹窗及设置页第 8 分区 `"bot-grants"` 同步签发与吊销。

**进入条件:**
- Phase 0 全部 9 张卡完成并绿灯，`DEP-BOT-03` 需求边界已冻结。

**退出条件:**
- `BOT-04` → `BOT-27` → `BOT-05` → `BOT-34` → `BOT-06` → `BOT-20` → `BOT-35` 全部推送 `main` 且 `ci.yml` 与 2 份后台/设置页 E2E 绿灯。

---

### Task BOT-04: `/api/mega/system-admin/bots/**` Bot 生命周期管理 BFF 与审计接线

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`system-admin-bots.spec.ts` 全绿 + `check-docs-links.sh` + `@megaui/web` typecheck/lint 全绿）

**Description:** 在 `apps/web` 注册 `/api/mega/system-admin/bots` 与 `/api/mega/system-admin/bots/:id/{deactivate,reactivate}` 管理员 BFF 路由（承接 `DEFER-ADM-02`），统一复用既有 `requireSystemAdmin` 人类 Cookie 管理员门禁与 `system_admin_audit` 审计表（Token 轮换 BFF 已拆出至 `BOT-27`）。

**Out of scope:**
- `/api/mega/system-admin/bots/:id/tokens/**` Token 轮换与吊销 BFF（已拆出至 `BOT-27`）
- 后台前端页面与弹窗 UI（由 `BOT-05`/`BOT-34` 承接）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `apps/web/lib/adapter/handlers/register.ts` 集中注册 `system-admin` BFF handler，`docs/implementation/system-admin.md` 为系统管理实现事实源 | `apps/web/lib/adapter/handlers/register.ts`；`docs/implementation/system-admin.md` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-26` 已本地签名提交 `49fbd57`。）

- [x] `GET /api/mega/system-admin/bots` 对已认证系统管理员返回脱敏 Bot 列表
- [x] `POST /api/mega/system-admin/bots` 创建 Bot 并写入 `bot.created` 审计记录
- [x] `PATCH /api/mega/system-admin/bots/:id` 更新 Bot 范围并写入 `bot.updated` 审计记录
- [x] `POST /api/mega/system-admin/bots/:id/deactivate` 软停用 Bot 并写入 `bot.deactivated` 审计记录
- [x] `POST /api/mega/system-admin/bots/:id/reactivate` 重新启用 Bot 并写入 `bot.reactivated` 审计记录
- [x] 非管理员登录用户请求上述任意端点返回 `403`
- [x] 未登录请求或携带非人类凭据头请求上述任意端点返回 `401`
- [x] （ER-06 强制门，不计入 AC 上限）更新 `docs/implementation/system-admin.md` 登记 `/api/mega/system-admin/bots/**` 管理面接口与审计事件类型

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-bots.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖 CRUD、停用/启用、审计写入与 `401`/`403`）
- [x] `bash scripts/check-docs-links.sh`（确认 `docs/implementation/system-admin.md` 链接有效）

**Full-suite trigger:** none

**Dependencies:** `BOT-26`、`DEP-BOT-03`

**Deliverables:** N/A

**Implementation write set:** `apps/web/lib/adapter/handlers/system-admin-bots.ts`、`apps/web/lib/adapter/handlers/register.ts`、`apps/web/lib/engine.ts`、`apps/web/tests/contract/system-admin-bots.spec.ts`、`docs/implementation/system-admin.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/web/lib/adapter/handlers/system-admin-bots.ts`, `apps/web/lib/adapter/handlers/register.ts`, `apps/web/lib/engine.ts`, `apps/web/tests/contract/system-admin-bots.spec.ts`, `docs/implementation/system-admin.md`

**Docs and compatibility impact:** 同步 `docs/implementation/system-admin.md`；兼容影响：纯新增管理后台路由，既有管理员路由零变化

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 复用 `HSG` 纯 Cookie 人类会话 + `requireSystemAdmin`，禁止 Bot 凭据触达管理面

**Performance budget:** 单次管理员会话核验 + 单事务引擎写入

**Estimated scope:** `M`（2 个目录落点：`apps/web/lib`, `apps/web/lib/adapter/handlers`；3 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=/api/mega/system-admin/bots/** Bot 生命周期管理 BFF 与审计接线; recovery=单提交 revert; complete=yes; self-contained=yes; AC=7/8; VER=2/8; landing=2; prod-files=3; scope=M; deps=BOT-26,DEP-BOT-03; writeset=序列化于 BOT-26; release=REL-BOT-01 plan child; split-from=N/A（拆出 BOT-27）; exception=N/A`

---

### Task BOT-27: `/api/mega/system-admin/bots/:id/tokens/**` Token 轮换 BFF 与零明文审计守卫

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`system-admin-bot-tokens.spec.ts` 全绿 + `check-docs-links.sh` + `@megaui/web` typecheck/lint 全绿）

**Description:** 在 `system-admin-bots.ts` 实现管理员 Bot Token 列举、签发（2 槽轮换、一次性返回明文 + `Cache-Control: no-store`）与吊销 BFF，严格保证 `system_admin_audit` 与服务端日志零出现 `mbot_` 明文或哈希。

**Out of scope:**
- Bot 创建/编辑/停用 BFF（已由 `BOT-04` 完成）
- 一次性明文展示弹窗 UI（由 `BOT-34` 承接）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `BOT-04` 已注册 `system-admin-bots.ts` 管理员门禁与审计封装，`BOT-19` 已交付 2 槽 Token 引擎 | `apps/web/lib/adapter/handlers/system-admin-bots.ts` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-04` 已本地签名提交 `9b8cb9a`。）

- [x] `GET /api/mega/system-admin/bots/:id/tokens` 返回脱敏 Token 列表（不含 `tokenHash` 与明文）
- [x] `POST /api/mega/system-admin/bots/:id/tokens` 当次响应一次性返回 `mbot_` 明文
- [x] `POST /api/mega/system-admin/bots/:id/tokens` 响应头携带 `Cache-Control: no-store`
- [x] `POST /api/mega/system-admin/bots/:id/tokens` 活跃槽位已满 2 个时返回 `409 BOT_TOKEN_LIMIT_REACHED`
- [x] `POST /api/mega/system-admin/bots/:id/tokens/:tokenId/revoke` 吊销目标 Token 并写入 `bot.token.revoked` 审计记录
- [x] Token 签发写入 `bot.token.issued` 审计记录且审计载荷与日志零含 `mbot_` 明文或 `tokenHash`
- [x] 非管理员用户请求 Token 端点返回 `403`
- [x] 未登录请求 Token 端点返回 `401`
- [x] （ER-06 强制门，不计入 AC 上限）更新 `docs/implementation/system-admin.md` 登记 Token 2 槽轮换接口、`no-store` 约束与零明文审计规范

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-bot-tokens.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖 2 槽轮换、`no-store`、审计零明文、`401`/`403`/`409`）
- [x] `bash scripts/check-docs-links.sh`（确认文档链接有效）

**Full-suite trigger:** none

**Dependencies:** `BOT-04`

**Deliverables:** N/A

**Implementation write set:** `apps/web/lib/adapter/handlers/system-admin-bots.ts`、`apps/web/tests/contract/system-admin-bot-tokens.spec.ts`、`docs/implementation/system-admin.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/web/lib/adapter/handlers/system-admin-bots.ts`, `apps/web/tests/contract/system-admin-bot-tokens.spec.ts`, `docs/implementation/system-admin.md`

**Docs and compatibility impact:** 同步 `docs/implementation/system-admin.md`；兼容影响：纯新增路由，存量零影响

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 响应强制 `Cache-Control: no-store`；审计日志显式断言零 `mbot_` 子串

**Performance budget:** 单次查询与索引更新

**Estimated scope:** `M`（1 个目录落点：`apps/web/lib/adapter/handlers`；1 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=/api/mega/system-admin/bots/:id/tokens/** Token 轮换 BFF 与零明文审计守卫; recovery=单提交 revert; complete=yes; self-contained=yes; AC=8/8; VER=2/8; landing=1; prod-files=1; scope=M; deps=BOT-04; writeset=序列化于 BOT-04; release=REL-BOT-01 plan child; split-from=BOT-04; exception=N/A`

---

### Task BOT-05: `/[lang]/workspace/admin/bots` 后台页面、Bot 生命周期表单与 i18n

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`admin-bots-panel.test.tsx` + `bot-keys.test.ts` + `@megaui/i18n`/`@megaui/web` typecheck/lint 全绿）

**Description:** 在系统管理员后台新增 `/[lang]/workspace/admin/bots` 路由与入口导航，交付 Bot 列表、创建/编辑表单、软停用确认与重新启用界面，并成对补齐 `zh-CN`/`en` 双语 i18n 键集及键集对齐单测（Token 轮换弹窗与 E2E 已拆出至 `BOT-34`）。

**Out of scope:**
- Token 轮换面板、一次性明文展示弹窗与后台 E2E（已拆出至 `BOT-34`）
- 普通用户设置页 Grant 签发 UI（由 `BOT-20`/`BOT-35` 承接）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `apps/web/app/[lang]/workspace/admin/page.tsx` 为系统管理员入口，`packages/i18n/src/locales/{zh-CN,en}.ts` 为双语键集事实源 | `apps/web/app/[lang]/workspace/admin/page.tsx`；`packages/i18n/src/locales/zh-CN.ts`；`packages/i18n/src/locales/en.ts` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-27` 已本地签名提交 `7ed72f8`。）

- [x] `/[lang]/workspace/admin` 入口导航链接至 `/[lang]/workspace/admin/bots`
- [x] `/[lang]/workspace/admin/bots` 对非系统管理员拒绝呈现管理操作
- [x] Bot 列表展示所有 Bot 的名称、`slug`、状态徽标、允许作用域与路径前缀
- [x] 创建 Bot 表单提交合法 6 类作用域子集与路径前缀至 `POST /api/mega/system-admin/bots`
- [x] 编辑 Bot 表单提交更新后的作用域与路径前缀至 `PATCH /api/mega/system-admin/bots/:id`
- [x] 软停用操作先展示二次确认提示再调用 `deactivate` 接口
- [x] 已停用 Bot 提供重新启用按钮调用 `reactivate` 接口
- [x] `zh-CN.ts` 与 `en.ts` 新增管理后台 Bots 文案键集严格对称（`bot-keys.test.ts` 通过）

**Verification:**

- [x] `pnpm vitest run apps/web/tests/unit/admin-bots-panel.test.tsx --reporter=verbose`（新增 `(new)` 组件单测覆盖列表、创建、编辑、软停用确认与启用交互）
- [x] `pnpm vitest run packages/i18n/src/bot-keys.test.ts --reporter=verbose`（新增 `(new)` 单测断言 `zh-CN.ts` 与 `en.ts` Bot 键集完全对齐）
- [x] `pnpm turbo run typecheck --filter=@megaui/i18n --filter=@megaui/web`（确认页面与 i18n 类型零报错）

**Full-suite trigger:** none

**Dependencies:** `BOT-27`

**Deliverables:** N/A

**Implementation write set:** `apps/web/app/[lang]/workspace/admin/page.tsx`、`apps/web/app/[lang]/workspace/admin/bots/page.tsx`、`apps/web/app/[lang]/workspace/admin/bots/bots-panel.tsx`、`packages/i18n/src/locales/zh-CN.ts`、`packages/i18n/src/locales/en.ts`、`apps/web/tests/unit/admin-bots-panel.test.tsx`、`packages/i18n/src/bot-keys.test.ts`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/web/app/[lang]/workspace/admin/page.tsx`, `apps/web/app/[lang]/workspace/admin/bots/page.tsx`, `apps/web/app/[lang]/workspace/admin/bots/bots-panel.tsx`, `packages/i18n/src/locales/zh-CN.ts`, `packages/i18n/src/locales/en.ts`, `apps/web/tests/unit/admin-bots-panel.test.tsx`, `packages/i18n/src/bot-keys.test.ts`

**Docs and compatibility impact:** `N/A`（UI 遵循既有管理后台规范；E2E 目录随 `BOT-34` 同步）

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 非管理员不可渲染操作面板；所有变更走同源 Cookie 管理员 BFF

**Performance budget:** React Query 缓存列表，局部失效刷新

**Estimated scope:** `M`（3 个目录落点：`apps/web/app/[lang]/workspace/admin`, `apps/web/app/[lang]/workspace/admin/bots`, `packages/i18n/src/locales`；5 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=/[lang]/workspace/admin/bots 后台页面、Bot 生命周期表单与 i18n; recovery=单提交 revert; complete=yes; self-contained=yes; AC=8/8; VER=3/8; landing=3; prod-files=5; scope=M; deps=BOT-27; writeset=序列化于 BOT-27; release=REL-BOT-01 plan child; split-from=N/A（拆出 BOT-34）; exception=N/A`

---

### Task BOT-34: 管理员 Bot Token 轮换 UI、一次性明文弹窗与后台 E2E

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`bot-token-once-dialog.test.tsx` + `workspace-admin-bots.spec.ts` 真实 Playwright E2E + `check-docs-links.sh` + build/lint 全绿）

**Description:** 为 `/[lang]/workspace/admin/bots` 补齐 2 槽 Token 管理面板与一次性明文展示弹窗（支持复制、关闭即清组件内存态、严禁写入 storage/URL/Query 缓存），并交付 Playwright E2E 及 `catalog/workspace-admin-bots.md` + `TEST-CATALOG.md` 同步（彻底承接 `DEFER-ADM-02` 展示要求）。

**Out of scope:**
- 普通用户设置页 Grant 弹窗（由 `BOT-35` 承接）
- Bot API 代理调用（由 Phase 2 承接）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `BOT-05` 已交付 `bots-panel.tsx`，`BOT-27` 已交付 Token BFF，`AGENTS.md:64` CMD-07 要求 E2E 同步 `catalog/<spec>.md` 与 `TEST-CATALOG.md` | `apps/web/app/[lang]/workspace/admin/bots/bots-panel.tsx`；`apps/web/tests/e2e/TEST-CATALOG.md` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-05` 已本地签名提交 `a1a5a97`。）

- [x] Token 面板展示当前 Bot 活跃与已吊销 Token 的脱敏前缀、创建时间与状态
- [x] 活跃 Token 达到 2 槽上限时禁用签发按钮并提示先吊销旧槽位
- [x] 签发成功后一次性弹窗展示完整 `mbot_` 令牌
- [x] 一次性弹窗提供一键复制按钮以便管理员复制当次令牌
- [x] 关闭弹窗或卸载组件后立即清空内存态明文（刷新或重开不可复现）
- [x] 一次性明文绝不写入 `localStorage`、`sessionStorage`、URL 或 React Query 缓存
- [x] 吊销按钮确认后调用 `POST /api/mega/system-admin/bots/:id/tokens/:tokenId/revoke` 刷新槽位计数
- [x] Playwright E2E `workspace-admin-bots.spec.ts` 端到端跑通建 Bot、2 槽轮换、一次性弹窗关闭不可见与软停用级联
- [x] （ER-06 强制门，不计入 AC 上限）新增 `apps/web/tests/e2e/catalog/workspace-admin-bots.md` 并同步更新 `apps/web/tests/e2e/TEST-CATALOG.md`

**Verification:**

- [x] `pnpm vitest run apps/web/tests/unit/bot-token-once-dialog.test.tsx --reporter=verbose`（新增 `(new)` 单测覆盖关闭清内存与零 storage 落盘）
- [x] `pnpm exec playwright test apps/web/tests/e2e/workspace-admin-bots.spec.ts`（新增 `(new)` Playwright E2E 全绿）
- [x] `bash scripts/check-docs-links.sh`（确认 E2E catalog 与 `TEST-CATALOG.md` 相对链接有效）

**Full-suite trigger:** none

**Dependencies:** `BOT-05`

**Deliverables:** N/A

**Implementation write set:** `apps/web/app/[lang]/workspace/admin/bots/bot-token-once-dialog.tsx`、`apps/web/app/[lang]/workspace/admin/bots/bots-panel.tsx`、`packages/i18n/src/locales/zh-CN.ts`、`packages/i18n/src/locales/en.ts`、`apps/web/tests/unit/bot-token-once-dialog.test.tsx`、`apps/web/tests/e2e/workspace-admin-bots.spec.ts`、`apps/web/tests/e2e/catalog/workspace-admin-bots.md`、`apps/web/tests/e2e/TEST-CATALOG.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/web/app/[lang]/workspace/admin/bots/bot-token-once-dialog.tsx`, `apps/web/app/[lang]/workspace/admin/bots/bots-panel.tsx`, `packages/i18n/src/locales/zh-CN.ts`, `packages/i18n/src/locales/en.ts`, `apps/web/tests/unit/bot-token-once-dialog.test.tsx`, `apps/web/tests/e2e/workspace-admin-bots.spec.ts`, `apps/web/tests/e2e/catalog/workspace-admin-bots.md`, `apps/web/tests/e2e/TEST-CATALOG.md`

**Docs and compatibility impact:** 新增 `apps/web/tests/e2e/catalog/workspace-admin-bots.md`，同步 `apps/web/tests/e2e/TEST-CATALOG.md`；兼容影响：纯新增后台功能

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 明文仅驻留局部 `useState` 并在 `onClose`/unmount 清零，满足 `DEFER-ADM-02` 一次性展示约束

**Performance budget:** 轻量模态框，无额外轮询

**Estimated scope:** `M`（2 个目录落点：`apps/web/app/[lang]/workspace/admin/bots`, `packages/i18n/src/locales`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=管理员 Bot Token 轮换 UI、一次性明文弹窗与后台 E2E; recovery=单提交 revert; complete=yes; self-contained=yes; AC=8/8; VER=3/8; landing=2; prod-files=4; scope=M; deps=BOT-05; writeset=序列化于 BOT-05; release=REL-BOT-01 plan child; split-from=BOT-05; exception=N/A`

---

### Task BOT-06: 人类同步动态 Grant BFF `/api/mega/bot-grants/**`

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`bot-grants.spec.ts` + `@megaui/web` typecheck/lint 全绿）

**Description:** 在 `apps/web` 注册普通人类用户同步签发/列举/吊销动态短期 Grant 的 BFF 路由 `/api/mega/bot-grants`、`/api/mega/bot-grants/:id/revoke` 与 `/api/mega/bot-grants/bots`，强制复用 `HSG` 纯 Cookie 人类会话（设置页 UI 已拆出至 `BOT-20`/`BOT-35`）。

**Out of scope:**
- 设置页 `"bot-grants"` UI 与授权弹窗（已拆出至 `BOT-20`/`BOT-35`）
- 外部 Agent 异步发起 Grant 审批流（已登记 `DEFER-BOT-03`）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `apps/web/lib/adapter/session.ts` 提供 `HSG` 守护后的纯 Cookie 人类会话解析，`BOT-03`/`BOT-33` 已提供 Grant 引擎 | `apps/web/lib/adapter/session.ts`；`packages/engine/src/services/bots/grants.ts` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-34` 已本地签名提交 `68243ef`。）

- [x] `GET /api/mega/bot-grants/bots` 对已登录人类返回当前 `active` Bot 脱敏元数据（不含任何密钥）
- [x] `POST /api/mega/bot-grants` 签发短期 Grant 并在当次响应一次性返回 `mgrant_` 明文
- [x] `POST /api/mega/bot-grants` 响应头携带 `Cache-Control: no-store`
- [x] `GET /api/mega/bot-grants` 仅返回当前登录人类自己的脱敏 Grant 列表
- [x] `POST /api/mega/bot-grants/:id/revoke` 允许签发者本人即时吊销该 Grant
- [x] `POST /api/mega/bot-grants/:id/revoke` 对尝试吊销他人 Grant 的登录用户返回 `403`
- [x] 未登录请求或携带非 Cookie 凭据头请求任意 `/api/mega/bot-grants/**` 端点返回 `401`
- [x] 非法 TTL（`<= 0` 或 `> 24h`）或越权 scope/path 返回 `400`

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/bot-grants.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖签发 `no-store`、隔离列表、本人吊销、他人 `403`、未登录与 Bot 头 `401`、`400` 校验）
- [x] `pnpm turbo run typecheck --filter=@megaui/web`（确认路由注册类型零报错）

**Full-suite trigger:** none

**Dependencies:** `BOT-34`

**Deliverables:** N/A

**Implementation write set:** `apps/web/lib/adapter/handlers/bot-grants.ts`、`apps/web/lib/adapter/handlers/register.ts`、`apps/web/tests/contract/bot-grants.spec.ts`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/web/lib/adapter/handlers/bot-grants.ts`, `apps/web/lib/adapter/handlers/register.ts`, `apps/web/tests/contract/bot-grants.spec.ts`

**Docs and compatibility impact:** `N/A`（内部前端 BFF；实现说明随 `BOT-20` 同步 `docs/implementation/bot-delegated-api.md`）

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 纯 Cookie 人类会话防 Bot 自签 Grant；响应头 `Cache-Control: no-store` 防缓存

**Performance budget:** 单次会话解析 + 单表索引查询

**Estimated scope:** `M`（1 个目录落点：`apps/web/lib/adapter/handlers`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=人类同步动态 Grant BFF /api/mega/bot-grants/**; recovery=单提交 revert; complete=yes; self-contained=yes; AC=8/8; VER=2/8; landing=1; prod-files=2; scope=M; deps=BOT-34; writeset=序列化于 BOT-34; release=REL-BOT-01 plan child; split-from=N/A（拆出 BOT-20）; exception=N/A`

---

### Task BOT-20: 设置页 `"bot-grants"` 分区注册、授权列表、一键吊销与 i18n

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`bot-grants-section.test.tsx` + `bot-keys.test.ts` + `check-docs-links.sh` + typecheck/lint 全绿）

**Description:** 在 `/[lang]/workspace/settings` 既有 7 个设置分区中注册第 8 个分区 `"bot-grants"`，渲染当前用户的活跃与历史 Grant 列表、一键吊销按钮与中英双语 i18n 文案，并新建 `docs/implementation/bot-delegated-api.md` 事实源文档（同步授权弹窗与 Playwright E2E 已拆出至 `BOT-35`）。

**Out of scope:**
- 同步授权签发弹窗（TTL/一次展示/倒计时）及 Playwright E2E（已拆出至 `BOT-35`）
- 修改既有 7 个设置分区逻辑

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `apps/web/app/[lang]/workspace/settings/settings-section.ts` 当前注册 7 个设置分区，`docs/implementation/` 为本仓技术实现文档目录 | `apps/web/app/[lang]/workspace/settings/settings-section.ts`；`apps/web/app/[lang]/workspace/settings/components/settings-nav.tsx` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-06` 已本地签名提交 `698b0be`。）

- [x] `settings-section.ts` 新增 `"bot-grants"` 作为第 8 个合法设置分区且既有 7 个分区深链行为不变
- [x] `settings-nav.tsx` 与 `page.tsx` 支持切换并渲染 `BotGrantsSection` 面板
- [x] `BotGrantsSection` 展示当前用户的全部 Grant（目标 Bot 名称、有效作用域、路径前缀、状态与过期时间）
- [x] `BotGrantsSection` 一键吊销按钮调用 `POST /api/mega/bot-grants/:id/revoke` 更新为已吊销态
- [x] `BotGrantsSection` 列表绝不展示 `mgrant_` 明文、`grantHash` 或任何 Bot Token
- [x] `zh-CN.ts` 与 `en.ts` 成对补齐 `bot-grants` 设置分区文案键并通过 `bot-keys.test.ts`
- [x] （ER-06 强制门，不计入 AC 上限）新增 `docs/implementation/bot-delegated-api.md` 登记设置页 `"bot-grants"` 分区与临时委托管理机制

**Verification:**

- [x] `pnpm vitest run apps/web/tests/unit/bot-grants-section.test.tsx --reporter=verbose`（新增 `(new)` 单测覆盖第 8 分区路由、列表渲染与一键吊销）
- [x] `pnpm vitest run packages/i18n/src/bot-keys.test.ts --reporter=verbose`（验证 `zh-CN.ts` 与 `en.ts` 键集完全对齐）
- [x] `bash scripts/check-docs-links.sh`（验证 `docs/implementation/bot-delegated-api.md` 相对链接有效）
- [x] `pnpm turbo run typecheck --filter=@megaui/i18n --filter=@megaui/web`（确认设置页与 i18n 类型零报错）

**Full-suite trigger:** none

**Dependencies:** `BOT-06`

**Deliverables:** N/A

**Implementation write set:** `apps/web/app/[lang]/workspace/settings/settings-section.ts`、`apps/web/app/[lang]/workspace/settings/page.tsx`、`apps/web/app/[lang]/workspace/settings/components/settings-nav.tsx`、`apps/web/app/[lang]/workspace/settings/components/bot-grants-section.tsx`、`packages/i18n/src/locales/zh-CN.ts`、`packages/i18n/src/locales/en.ts`、`apps/web/tests/unit/bot-grants-section.test.tsx`、`packages/i18n/src/bot-keys.test.ts`、`docs/implementation/bot-delegated-api.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/web/app/[lang]/workspace/settings/settings-section.ts`, `apps/web/app/[lang]/workspace/settings/page.tsx`, `apps/web/app/[lang]/workspace/settings/components/settings-nav.tsx`, `apps/web/app/[lang]/workspace/settings/components/bot-grants-section.tsx`, `packages/i18n/src/locales/zh-CN.ts`, `packages/i18n/src/locales/en.ts`, `apps/web/tests/unit/bot-grants-section.test.tsx`, `packages/i18n/src/bot-keys.test.ts`, `docs/implementation/bot-delegated-api.md`

**Docs and compatibility impact:** 新增 `docs/implementation/bot-delegated-api.md`；兼容影响：仅追加第 8 个设置分区，既有 7 个分区零回归

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 前端列表绝不暴露密钥哈希或 Bot Token

**Performance budget:** 按需切换到 `bot-grants` 分区时拉取数据

**Estimated scope:** `M`（3 个目录落点：`apps/web/app/[lang]/workspace/settings`, `apps/web/app/[lang]/workspace/settings/components`, `packages/i18n/src/locales`；6 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=设置页 "bot-grants" 分区注册、授权列表、一键吊销与 i18n; recovery=单提交 revert; complete=yes; self-contained=yes; AC=6/8; VER=4/8; landing=3; prod-files=6; scope=M; deps=BOT-06; writeset=序列化于 BOT-06; release=REL-BOT-01 plan child; split-from=BOT-06（拆出 BOT-35）; exception=N/A`

---

### Task BOT-35: 设置页同步 Grant 授权弹窗（TTL/一次展示/倒计时）与 Playwright E2E

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：**Phase 1 全部 7/7 卡完成**，`bot-grant-dialog.test.tsx` + `workspace-bot-grants.spec.ts` E2E 1/1 + `check-docs-links.sh` + build/lint 全绿）

**Description:** 交付普通用户同步签发短期 Grant 的交互弹窗 `BotGrantDialog`（仅允许在目标活跃 Bot 允许范围内收窄选取、默认 TTL `30m`、硬上限 `24h`、无续期入口、一次性展示 `mgrant_` 秘密与倒计时、关闭清零、不涉及 Bot Token），并交付 `workspace-bot-grants.spec.ts` Playwright E2E 及 `catalog` + `TEST-CATALOG.md` 同步。

**Out of scope:**
- 管理员 Bot Token 签发弹窗（已由 `BOT-34` 完成）
- 异步外部 Agent 审批请求推送（已登记 `DEFER-BOT-03`）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `BOT-20` 已交付 `BotGrantsSection`，`BOT-06` 已交付 `/api/mega/bot-grants` BFF | `apps/web/app/[lang]/workspace/settings/components/bot-grants-section.tsx` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-20` 已本地签名提交 `4bb987f`。）

- [x] 弹窗默认将 TTL 预填为 `30m`（`1800` 秒）
- [x] 弹窗禁止提交超过 `24h`（`86400` 秒）或非正数的 TTL
- [x] 弹窗与列表全程不渲染任何续期或延长有效期的入口
- [x] 弹窗仅允许选取目标 Bot 允许作用域与路径前缀内的子集（纯 Docs/Channels 允许空路径）
- [x] 签发成功后弹窗一次性展示 `mgrant_` 秘密（含复制按钮）
- [x] 签发成功后弹窗展示距 `expiresAt` 的实时倒计时
- [x] 弹窗关闭或卸载后立即清空内存中的 `mgrant_` 明文
- [x] Playwright E2E `workspace-bot-grants.spec.ts` 端到端跑通签发、一次展示关闭不可见、零 Bot Token 暴露与一键吊销
- [x] （ER-06 强制门，不计入 AC 上限）新增 `apps/web/tests/e2e/catalog/workspace-bot-grants.md` 并同步更新 `apps/web/tests/e2e/TEST-CATALOG.md`

**Verification:**

- [x] `pnpm vitest run apps/web/tests/unit/bot-grant-dialog.test.tsx --reporter=verbose`（新增 `(new)` 单测覆盖 TTL 默认/上限、无续期、子集选择、关闭清内存与零 Bot Token 渲染）
- [x] `pnpm exec playwright test apps/web/tests/e2e/workspace-bot-grants.spec.ts`（新增 `(new)` Playwright E2E 全绿）
- [x] `bash scripts/check-docs-links.sh`（确认 E2E catalog 与 `TEST-CATALOG.md` 相对链接有效）

**Full-suite trigger:** none

**Dependencies:** `BOT-20`

**Deliverables:** N/A

**Implementation write set:** `apps/web/app/[lang]/workspace/settings/components/bot-grant-dialog.tsx`、`apps/web/app/[lang]/workspace/settings/components/bot-grants-section.tsx`、`packages/i18n/src/locales/zh-CN.ts`、`packages/i18n/src/locales/en.ts`、`apps/web/tests/unit/bot-grant-dialog.test.tsx`、`apps/web/tests/e2e/workspace-bot-grants.spec.ts`、`apps/web/tests/e2e/catalog/workspace-bot-grants.md`、`apps/web/tests/e2e/TEST-CATALOG.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/web/app/[lang]/workspace/settings/components/bot-grant-dialog.tsx`, `apps/web/app/[lang]/workspace/settings/components/bot-grants-section.tsx`, `packages/i18n/src/locales/zh-CN.ts`, `packages/i18n/src/locales/en.ts`, `apps/web/tests/unit/bot-grant-dialog.test.tsx`, `apps/web/tests/e2e/workspace-bot-grants.spec.ts`, `apps/web/tests/e2e/catalog/workspace-bot-grants.md`, `apps/web/tests/e2e/TEST-CATALOG.md`

**Docs and compatibility impact:** 新增 `apps/web/tests/e2e/catalog/workspace-bot-grants.md`，同步 `apps/web/tests/e2e/TEST-CATALOG.md`；兼容影响：纯新增弹窗功能

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Grant 秘密仅驻留局部状态并在关闭/卸载时清零，彻底隔离人类与 Bot Token

**Performance budget:** 倒计时定时器在 unmount 时清理（零定时器泄漏）

**Estimated scope:** `M`（2 个目录落点：`apps/web/app/[lang]/workspace/settings/components`, `packages/i18n/src/locales`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=设置页同步 Grant 授权弹窗（TTL/一次展示/倒计时）与 Playwright E2E; recovery=单提交 revert; complete=yes; self-contained=yes; AC=8/8; VER=3/8; landing=2; prod-files=4; scope=M; deps=BOT-20; writeset=序列化于 BOT-20; release=REL-BOT-01 plan child; split-from=BOT-20; exception=N/A`

---

### Phase 2: 专用 Bot API 网关、双层文档防覆盖（Expand → Migrate → Enforce）与双主体归因 UI

**目标:** 交付 `/api/mega/bot/v1/**` 双凭据网关与 60s HS256 代理、分代房间与 `collab-server` 写锁、先迁完全部客户端/版本恢复/presence/live-embed 再开启 HTTP 强校验、Bot Docs/Channels 写入与双主体归因 UI。

**进入条件:**
- Phase 1 全部 7 张卡完成并绿灯。

**退出条件:**
- Phase 2 全部 26 张卡（`BOT-07` 至 `BOT-39`，含独立 Enforce 开关 `BOT-40` 与 Bot 事务原语 `BOT-45`）推送 `main` 且全部聚焦单测、契约与 E2E 绿灯。

---

### Task BOT-07: 60s HS256 断言签名器与 `MEGA2_BOT_ASSERTION_*` 运行期懒读配置

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`assertion-jwt.test.ts` + 全部 4 项配置/密钥/链接守卫 + typecheck/lint 全绿；全量 `CMD-05` 将在 `BOT-15`/`BOT-16` 最终树统一覆写）

**Description:** 在 `@megaui/engine` 实现面向 `../mega2` `SPB` 的 60 秒短期 HS256 签名器 `signMega2ServiceAssertion`（JWT `alg=HS256`/`kid`，载荷含 `iss=megaui`、`aud=mega2`、`jti`、`iat`、`exp=iat+60`、`bot_id`、`bot_slug`、`delegator_username`、`grant_id`、`scopes`［仅 4 类 `mega2` 作用域交集］、`path_prefixes`），在 `apps/web/lib/env.ts` 运行期懒读 `MEGA2_BOT_ASSERTION_SECRET`/`MEGA2_BOT_ASSERTION_KID`（未配置时不阻塞构建与人类页面），并同步 `env.example`、`.env.test.example` 与 `docs/configuration.md`（Bot 中间件与 `whoami` 已拆出至 `BOT-21`/`BOT-36`）。

**Out of scope:**
- `/api/mega/bot/v1/**` 双凭据中间件与 `whoami`（已拆出至 `BOT-21`/`BOT-36`）
- `mega2` 侧验签实现（由 `../mega2` `SPB` 负责，经 `DEP-BOT-02` 对齐）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `apps/web/lib/env.ts` 管理服务端运行期环境变量，`docs/configuration.md` 与 `env.example` 为配置事实源，`plan-template.md:241` 规定修改 `env.example`/`lib/env.ts` 的聚焦守卫 | `apps/web/lib/env.ts`；`env.example`；`docs/configuration.md` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-35` 已本地签名提交 `92e63c7`。）

- [x] `signMega2ServiceAssertion` 生成合法 HS256 JWT（含 `alg: "HS256"`、`kid`、`iss: "megaui"`、`aud: "mega2"`、唯一 `jti`、`iat` 与 `exp = iat + 60`）
- [x] `signMega2ServiceAssertion` 仅将 `effectiveScopes` 与 4 类 `mega2` 作用域的交集写入 `scopes`（剥离 `docs:write`/`channels:write`）
- [x] `signMega2ServiceAssertion` 当 `mega2` 交集作用域为空或 `effectivePathPrefixes` 为空时拒绝签发
- [x] `signMega2ServiceAssertion` 拒绝短于 32 字节的弱密钥
- [x] `apps/web/lib/env.ts` 运行期懒读 `MEGA2_BOT_ASSERTION_SECRET` 与 `MEGA2_BOT_ASSERTION_KID`（未配置时不阻断应用启动或 `next build`）
- [x] `env.example` 与 `.env.test.example` 新增无真实密钥的占位样例并通过全部环境变量守卫脚本
- [x] （ER-06 强制门，不计入 AC 上限）更新 `docs/configuration.md` 登记 `MEGA2_BOT_ASSERTION_SECRET` / `MEGA2_BOT_ASSERTION_KID` 双仓对称配置要求

**Verification:**

- [x] `pnpm vitest run packages/engine/src/services/bots/assertion-jwt.test.ts --reporter=verbose`（新增 `(new)` 单测覆盖 JWT 载荷、60s TTL、4-scope 剥离、空路径与弱密钥拒签）
- [x] `bash scripts/check-env-placeholders.sh env.example .env.test.example`（确认配置样例占位符规范退出码 0）
- [x] `bash scripts/check-env-comments.sh`（确认环境变量注释规范退出码 0）
- [x] `bash scripts/check-secret-keys.sh`（确认零真实密钥残留退出码 0）
- [x] `bash scripts/check-docs-links.sh`（确认 `docs/configuration.md` 链接有效）

**Full-suite trigger:** T-1: 修改 `apps/web/lib/env.ts` 与 `env.example`

**Dependencies:** `BOT-35`

**Deliverables:** N/A

**Implementation write set:** `packages/engine/src/services/bots/assertion-jwt.ts`、`packages/engine/src/services/bots/index.ts`、`apps/web/lib/env.ts`、`packages/engine/src/services/bots/assertion-jwt.test.ts`、`env.example`、`.env.test.example`、`docs/configuration.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `packages/engine/src/services/bots/assertion-jwt.ts`, `packages/engine/src/services/bots/index.ts`, `apps/web/lib/env.ts`, `packages/engine/src/services/bots/assertion-jwt.test.ts`, `env.example`, `.env.test.example`, `docs/configuration.md`

**Docs and compatibility impact:** 同步 `env.example`、`.env.test.example` 与 `docs/configuration.md`；兼容影响：未配置该变量时人类流量零影响

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 60s 短期 JWT + `jti` + 仅发 4-scope 交集 + 最小 32 字节密钥；密钥绝不进日志或前端 bundle

**Performance budget:** Node 原生 `node:crypto` HMAC-SHA256 同步签名

**Estimated scope:** `M`（2 个目录落点：`apps/web/lib`, `packages/engine/src/services/bots`；3 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=60s HS256 断言签名器与 MEGA2_BOT_ASSERTION_* 运行期懒读配置; recovery=单提交 revert; complete=yes; self-contained=yes; AC=6/8; VER=5/8; landing=2; prod-files=3; scope=M; deps=BOT-35; writeset=序列化于 BOT-35; release=REL-BOT-01 plan child; split-from=N/A（拆出 BOT-21）; exception=N/A`

---

### Task BOT-21: `/api/mega/bot/v1/**` 双凭据鉴权、无会话 FSL-156 解析与混合 Grant 路由门禁

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`bot-api-auth.spec.ts` + `check-docs-links.sh` + `@megaui/web` typecheck/lint 全绿）

**Description:** 在 `apps/web/lib/bot-api/` 实现 `/api/mega/bot/v1/**` 统一鉴权中间件 `authenticateBotRequest(request, requiredScope, opts)`：双凭据强校验（`Authorization: Bearer mbot_*` + `X-Mega-Bot-Grant: mgrant_*`）、完全忽略人类 Cookie 且不调用 Better Auth `getSession`、经无会话 FSL-156 映射解析有效 `delegatorUsername`（禁用/缺映射返 `403 BOT_DELEGATOR_UNAVAILABLE`），并落实纯 Docs/Channels 与混合 Grant 的空 `effectivePathPrefixes` 分流规则（`whoami` 端点已拆出至 `BOT-36`）。

**Out of scope:**
- `GET /api/mega/bot/v1/whoami` 端点与 `HSG` `get-session` 回归（已拆出至 `BOT-36`）
- 具体业务路由实现（由 `BOT-08` 起后续卡承接）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `HSG`（`e323c46b9008`）锁定人类会话纯 Cookie 隔离，`BOT-26` 已交付运行时交集校验 | `docs/plan/plan-20261201-human-session-guard.md`；`packages/engine/src/services/bots/grants.ts` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-07` 已本地签名提交 `0fca060`。）

- [x] `authenticateBotRequest` 对缺失或无效 `Authorization: Bearer mbot_*` 返回 `401 BOT_TOKEN_INVALID`
- [x] `authenticateBotRequest` 对缺失、过期、已吊销或所属 Bot 不匹配的 `X-Mega-Bot-Grant` 返回 `401 BOT_GRANT_INVALID`
- [x] `authenticateBotRequest` 忽略人类 Cookie 且不调用 Better Auth `getSession`
- [x] `authenticateBotRequest` 经无会话数据库查询解析委托人账户状态与 FSL-156 `delegatorUsername`（禁用或无映射返 `403 BOT_DELEGATOR_UNAVAILABLE`）
- [x] `authenticateBotRequest` 在 `requiredScope` 不在 `effectiveScopes` 中时返回 `403 BOT_SCOPE_DENIED`
- [x] `authenticateBotRequest` 在 `requirePathPrefix: true` 且 `effectivePathPrefixes` 为空或未命中边界时返回 `403 BOT_PATH_DENIED`
- [x] `authenticateBotRequest` 在 `requirePathPrefix: false` 时对空 `effectivePathPrefixes` 的纯或混合 Grant 放行
- [x] （ER-06 强制门，不计入 AC 上限）更新 `docs/implementation/bot-delegated-api.md` 登记 `/api/mega/bot/v1/**` 双凭据头、错误码与空路径分流契约

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/bot-api-auth.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖双凭据 `401`、忽略 Cookie、禁用委托人 `403`、`BOT_SCOPE_DENIED`、`BOT_PATH_DENIED` 与混合 Grant 分流）
- [x] `bash scripts/check-docs-links.sh`（确认 `docs/implementation/bot-delegated-api.md` 链接有效）

**Full-suite trigger:** none

**Dependencies:** `BOT-07`

**Deliverables:** N/A

**Implementation write set:** `apps/web/lib/bot-api/auth.ts`、`apps/web/lib/bot-api/errors.ts`、`apps/web/tests/contract/bot-api-auth.spec.ts`、`docs/implementation/bot-delegated-api.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/web/lib/bot-api/auth.ts`, `apps/web/lib/bot-api/errors.ts`, `apps/web/tests/contract/bot-api-auth.spec.ts`, `docs/implementation/bot-delegated-api.md`

**Docs and compatibility impact:** 同步 `docs/implementation/bot-delegated-api.md`；兼容影响：纯新增 `/api/mega/bot/v1/**` 鉴权模块，人类路由零影响

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 强绑定 `token.botId === grant.botId`、不读取人类 Cookie、实时核验委托人禁用态

**Performance budget:** 单次 Token + Grant + User 索引查询

**Estimated scope:** `M`（1 个目录落点：`apps/web/lib/bot-api`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=/api/mega/bot/v1/** 双凭据鉴权、无会话 FSL-156 解析与混合 Grant 路由门禁; recovery=单提交 revert; complete=yes; self-contained=yes; AC=7/8; VER=2/8; landing=1; prod-files=2; scope=M; deps=BOT-07; writeset=序列化于 BOT-07; release=REL-BOT-01 plan child; split-from=BOT-07（拆出 BOT-36）; exception=N/A`

---

### Task BOT-36: `GET /api/mega/bot/v1/whoami` 端点、零凭据回显与 `HSG` 隔离回归

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`bot-api-whoami.spec.ts` + `check-docs-links.sh` + typecheck/lint 全绿）

**Description:** 交付 `GET /api/mega/bot/v1/whoami` 诊断端点（新增公开 API 端点，按 G-04 标为 `M`）：对合法双凭据返回当前生效的 Bot 元数据、委托人标识、`effectiveScopes`、`effectivePathPrefixes` 与 `expiresAt`，断言响应与日志零回显明文/哈希，并回归确认携带 Bot 凭据头访问 `/api/auth/get-session` 仍按 `HSG` 拒绝。

**Out of scope:**
- 业务代理与写入端点（由 `BOT-08` 起后续卡承接）
- 修改 `HSG` 人类会话中间件

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `BOT-21` 已交付 `authenticateBotRequest`，`HSG`（`e323c46b9008`）锁定 `/api/auth/get-session` 纯人类会话隔离 | `apps/web/lib/bot-api/auth.ts`；`docs/plan/plan-20261201-human-session-guard.md` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-21` 已本地签名提交 `7909de9`。）

- [x] `GET /api/mega/bot/v1/whoami` 对合法双凭据返回 `200` 及有效上下文摘要
- [x] `GET /api/mega/bot/v1/whoami` 响应体与服务端日志零包含 `mbot_`、`mgrant_`、`tokenHash` 或 `grantHash`
- [x] `GET /api/mega/bot/v1/whoami` 响应头携带 `Cache-Control: no-store`
- [x] `GET /api/mega/bot/v1/whoami` 实时反映管理员收紧 Bot 后的 `effectiveScopes` 与 `effectivePathPrefixes`
- [x] 携带合法 `mbot_` + `mgrant_` 请求头访问 `/api/auth/get-session` 仍按 `HSG` 返回 `null`（零人类会话泄露）
- [x] 携带纯人类 Cookie（无 Bot 双凭据）访问 `/api/mega/bot/v1/whoami` 返回 `401 BOT_TOKEN_INVALID`
- [x] （ER-06 强制门，不计入 AC 上限）更新 `docs/implementation/bot-delegated-api.md` 登记 `GET /api/mega/bot/v1/whoami` 响应结构

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/bot-api-whoami.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖 `whoami` 响应、实时收紧、零回显、纯 Cookie `401` 与 `get-session` 隔离回归）
- [x] `bash scripts/check-docs-links.sh`（确认文档链接有效）

**Full-suite trigger:** none

**Dependencies:** `BOT-21`

**Deliverables:** N/A

**Implementation write set:** `apps/web/app/api/mega/bot/v1/whoami/route.ts`、`apps/web/tests/contract/bot-api-whoami.spec.ts`、`docs/implementation/bot-delegated-api.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/web/app/api/mega/bot/v1/whoami/route.ts`, `apps/web/tests/contract/bot-api-whoami.spec.ts`, `docs/implementation/bot-delegated-api.md`

**Docs and compatibility impact:** 同步 `docs/implementation/bot-delegated-api.md`；兼容影响：纯新增诊断端点

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 只返回有效交集摘要，零凭据回显

**Performance budget:** 单次鉴权即返回，无下游 RPC

**Estimated scope:** `M`（1 个目录落点：`apps/web/app/api/mega/bot/v1/whoami`；1 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=GET /api/mega/bot/v1/whoami 端点、零凭据回显与 HSG 隔离回归; recovery=单提交 revert; complete=yes; self-contained=yes; AC=6/8; VER=2/8; landing=1; prod-files=1; scope=M; deps=BOT-21; writeset=序列化于 BOT-21; release=REL-BOT-01 plan child; split-from=BOT-21; exception=N/A`

---

### Task BOT-08: Mega2 共享代理与 Bot Code 只读路由 `/api/mega/bot/v1/code/[...path]`

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`

**Description:** 构建 `megaui -> mega2` 共享 Bot 断言代理（注入 60s HS256 `X-Mega-Service-Assertion`、剥离客户端敏感头、静态路由白名单），并落地 `code:read` 8 条真实 `preview_router` 只读路由代理（含 `GET /latest-commit`、`/tree/commit-info`、`/blame`、`/tree/content-hash`、`/tree/dir-hash`、`/tree`、`/blob` 与 `POST /edit/diff-preview`；CL 路由已拆出至 `BOT-22`）。

**Out of scope:**
- CL 只读与 3 类协作写代理（已拆出至 `BOT-22`）
- Traces 只读代理（由 `BOT-09` 承接）
- 任何代码写入端点（`create-entry`/`delete-entry`/`move-entry`/`edit/save`/`path/provision` 恒拒 `403`）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `../mega2@c4a43193447d` `src/api/router/preview_router.rs:61-94,488` 定义上述 8 条真实只读/diff-preview 端点，`BOT-07`/`BOT-21` 已提供签名器与双凭据中间件 | `../mega2@c4a43193447d:src/api/router/preview_router.rs:61-94,488`；`apps/web/lib/bot-api/auth.ts` |

**Acceptance criteria:**

（G-12 `megaui` 成员逐卡推送变体全局门，不计入 AC 上限：开工先补记前驱卡 `BOT-36` 推送 `main` 的 `ci.yml` / `quality` 远端观察结果至本计划「实施证据汇总」与 `plan-status.md`，确认绿灯后再继续推进。）

- [x] `mega2-proxy.ts` 发往 `mega2` 前剥离客户端 `Cookie`、`Authorization`、`X-Mega-Bot-Grant` 并仅注入当次 60s `X-Mega-Service-Assertion`
- [x] `mega2-proxy.ts` 在 `MEGA2_BOT_ASSERTION_SECRET` 未配置时返回 `503 BOT_UPSTREAM_UNCONFIGURED`
- [x] `/api/mega/bot/v1/code/[...path]` 白名单放行全部 8 条 `code:read` 路由（含 `GET /tree/content-hash`、`GET /tree/dir-hash`、`POST /edit/diff-preview`）
- [x] `/api/mega/bot/v1/code/[...path]` 目标路径未命中 `effectivePathPrefixes` 组件边界时返回 `403 BOT_PATH_DENIED`
- [x] `/api/mega/bot/v1/code/[...path]` 对非白名单路径（含 5 条写路由与 `..`）在发往下游前返回 `403 BOT_ROUTE_FORBIDDEN`
- [x] `/api/mega/bot/v1/code/[...path]` 缺少 `code:read` 作用域时返回 `403 BOT_SCOPE_DENIED`
- [x] `mega2-proxy.ts` 以有界超时透传 `mega2` 上游响应状态与内容（不吞掉 `403`/`404`）
- [x] （ER-06 强制门，不计入 AC 上限）更新 `docs/implementation/bot-delegated-api.md` 登记 `code:read` 8 条代理白名单路由与硬禁写入清单

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/bot-api-code.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖 8 条白名单、头剥离、`503` 未配置、写路径 `403` 与路径前缀边界）
- [x] `bash scripts/check-docs-links.sh`（确认文档链接有效）

**Full-suite trigger:** none

**Dependencies:** `BOT-36`

**Deliverables:** N/A

**Implementation write set:** `apps/web/lib/bot-api/mega2-proxy.ts`、`apps/web/app/api/mega/bot/v1/code/[...path]/route.ts`、`apps/web/tests/contract/bot-api-code.spec.ts`、`docs/implementation/bot-delegated-api.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/web/lib/bot-api/mega2-proxy.ts`, `apps/web/app/api/mega/bot/v1/code/[...path]/route.ts`, `apps/web/tests/contract/bot-api-code.spec.ts`, `docs/implementation/bot-delegated-api.md`

**Docs and compatibility impact:** 同步 `docs/implementation/bot-delegated-api.md`；兼容影响：纯新增 Bot 只读代理

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 双层白名单（`megaui` 代理白名单 + `mega2` `SPB` 白名单），阻断任何代码写/推送通道

**Performance budget:** 复用单次 JWT 签名与流式透传

**Estimated scope:** `M`（2 个目录落点：`apps/web/app/api/mega/bot/v1/code/[...path]`, `apps/web/lib/bot-api`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=Mega2 共享代理与 Bot Code 只读路由 /api/mega/bot/v1/code/[...path]; recovery=单提交 revert; complete=yes; self-contained=yes; AC=7/8; VER=2/8; landing=2; prod-files=2; scope=M; deps=BOT-36; writeset=序列化于 BOT-36; release=REL-BOT-01 plan child; split-from=N/A（拆出 BOT-22）; exception=N/A`

---

### Task BOT-22: Bot CL 只读与真实 3 类 CL 协作写代理 `/api/mega/bot/v1/cls/[...path]`

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`

**Description:** 复用 `BOT-08` 的 `mega2-proxy.ts`，交付 CL 只读 8 路由与 `mega2` 真实存在的 3 类 CL 协作写路由（`POST /cl/{link}/comment`、`POST /cl/{link}/title`、`POST /cl/{link}/status` 仅允许 `draft`/`open`），硬禁 `merge`/`close`/`reopen`/`update-branch`/`checks/ci` 及已移除的 `labels`/`assignees`/`reviewers`/`code_review`（登记 `DEFER-BOT-04`）。

**Out of scope:**
- `labels`/`assignees`/`reviewers`/`code_review` HTTP 路由（`mega2` 已移除，已登记 `DEFER-BOT-04`）
- 创建 CL、提交代码、合入/关闭/重开 CL（永久非目标）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `../mega2@c4a43193447d` `cl_router.rs:34-55` 核实真实 CL 路由集，`mod.rs:79-94` 核实已移除路由，`apps/web/lib/adapter/handlers/cls.ts:201-216` 核实 live 模式能力 | `../mega2@c4a43193447d:src/api/router/cl_router.rs:34-55`；`apps/web/lib/adapter/handlers/cls.ts:201-216` |

**Acceptance criteria:**

（G-12 `megaui` 成员逐卡推送变体全局门，不计入 AC 上限：开工先补记前驱卡 `BOT-08` 推送 `main` 的 `ci.yml` / `quality` 远端观察结果至本计划「实施证据汇总」与 `plan-status.md`，确认绿灯后再继续推进。）

- [x] `/api/mega/bot/v1/cls/[...path]` 在 `cl:read` 下白名单放行全部 8 条真实 CL 只读查询路由
- [x] `/api/mega/bot/v1/cls/[...path]` 在 `cl:collab_write` 下白名单放行 `POST /cl/{link}/comment` 与 `POST /cl/{link}/title`
- [x] `/api/mega/bot/v1/cls/[...path]` 对 `POST /cl/{link}/status` 放行目标状态 `draft` 与 `open`
- [x] `/api/mega/bot/v1/cls/[...path]` 对 `POST /cl/{link}/status` 设置 `closed` 或 `merged` 返回 `403 BOT_CL_STATUS_FORBIDDEN`
- [x] `/api/mega/bot/v1/cls/[...path]` 对 `merge`/`close`/`reopen`/`update-branch`/`checks/ci`/创建 CL 返回 `403 BOT_ROUTE_FORBIDDEN`
- [x] `/api/mega/bot/v1/cls/[...path]` 对已移除的 `labels`/`assignees`/`reviewers`/`code_review` 返回 `403 BOT_ROUTE_FORBIDDEN`
- [x] `/api/mega/bot/v1/cls/[...path]` 缺少对应 `cl:read` 或 `cl:collab_write` 作用域时返回 `403 BOT_SCOPE_DENIED`
- [x] （ER-06 强制门，不计入 AC 上限）更新 `docs/implementation/bot-delegated-api.md` 登记 CL 只读 8 路由、真实 3 类协作写路由与 `DEFER-BOT-04` 边界

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/bot-api-cls.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖 8 只读、3 协作写、`closed`/`merged` `403`、硬禁路由 `403` 与作用域拒绝）
- [x] `bash scripts/check-docs-links.sh`（确认文档链接有效）

**Full-suite trigger:** none

**Dependencies:** `BOT-08`

**Deliverables:** N/A

**Implementation write set:** `apps/web/app/api/mega/bot/v1/cls/[...path]/route.ts`、`apps/web/tests/contract/bot-api-cls.spec.ts`、`docs/implementation/bot-delegated-api.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/web/app/api/mega/bot/v1/cls/[...path]/route.ts`, `apps/web/tests/contract/bot-api-cls.spec.ts`, `docs/implementation/bot-delegated-api.md`

**Docs and compatibility impact:** 同步 `docs/implementation/bot-delegated-api.md`；兼容影响：纯新增 Bot CL 代理

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 代理层与 `mega2` 双重拦截 `closed`/`merged`/`merge`/`close`/`reopen`

**Performance budget:** 复用共享 `mega2-proxy.ts` 零冗余连接池

**Estimated scope:** `M`（1 个目录落点：`apps/web/app/api/mega/bot/v1/cls/[...path]`；1 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=Bot CL 只读与真实 3 类 CL 协作写代理 /api/mega/bot/v1/cls/[...path]; recovery=单提交 revert; complete=yes; self-contained=yes; AC=7/8; VER=2/8; landing=1; prod-files=1; scope=M; deps=BOT-08; writeset=序列化于 BOT-08; release=REL-BOT-01 plan child; split-from=BOT-08; exception=N/A`

---

### Task BOT-09: Bot Traces 只读 9 端点代理（同形 `404` 与零 transcript 日志）

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`

**Description:** 复用 `BOT-08` 的 `mega2-proxy.ts`，开放 `traces:read` 对应的 9 条真实 `mega2` Traces 只读 GET 路由，原样透传上游同形 `404`，拒绝非 GET 方法，且代理日志严禁打印 transcript 正文。

**Out of scope:**
- Traces 写入/上报路由（首期仅开放 `traces:read`）
- 本地缓存或持久化 transcript 内容

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `../mega2@c4a43193447d` `traces_router.rs:28-39` 定义全部 9 条 GET Traces 路由且采用同形 `404` | `../mega2@c4a43193447d:src/api/router/traces_router.rs:28-39` |

**Acceptance criteria:**

（G-12 `megaui` 成员逐卡推送变体全局门，不计入 AC 上限：开工先补记前驱卡 `BOT-22` 推送 `main` 的 `ci.yml` / `quality` 远端观察结果至本计划「实施证据汇总」与 `plan-status.md`，确认绿灯后再继续推进。）

- [x] `/api/mega/bot/v1/traces/[...path]` 拒绝一切非 `GET` 方法并返回 `405`
- [x] `/api/mega/bot/v1/traces/[...path]` 白名单放行全部 9 条真实 `mega2` Traces GET 路由
- [x] `/api/mega/bot/v1/traces/[...path]` 对非白名单路径返回 `403 BOT_ROUTE_FORBIDDEN`
- [x] `/api/mega/bot/v1/traces/[...path]` 缺少 `traces:read` 作用域时返回 `403 BOT_SCOPE_DENIED`
- [x] `/api/mega/bot/v1/traces/[...path]` 当 `effectivePathPrefixes` 为空时返回 `403 BOT_PATH_DENIED`
- [x] `/api/mega/bot/v1/traces/[...path]` 原样透传上游同形 `404`（不追加存在性或权限区分文案）
- [x] 代理日志仅记录元数据（`botId`/`grantId`/路径模板/状态码），绝不打印 transcript 内容
- [x] （ER-06 强制门，不计入 AC 上限）更新 `docs/implementation/bot-delegated-api.md` 登记 `traces:read` 9 条只读代理路由与同形 `404` 规则

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/bot-api-traces.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖 9 条 GET、非 GET `405`、同形 `404` 透传、空路径 `403` 与零 transcript 日志）
- [x] `bash scripts/check-docs-links.sh`（确认文档链接有效）

**Full-suite trigger:** none

**Dependencies:** `BOT-22`

**Deliverables:** N/A

**Implementation write set:** `apps/web/app/api/mega/bot/v1/traces/[...path]/route.ts`、`apps/web/tests/contract/bot-api-traces.spec.ts`、`docs/implementation/bot-delegated-api.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/web/app/api/mega/bot/v1/traces/[...path]/route.ts`, `apps/web/tests/contract/bot-api-traces.spec.ts`, `docs/implementation/bot-delegated-api.md`

**Docs and compatibility impact:** 同步 `docs/implementation/bot-delegated-api.md`；兼容影响：纯新增 Bot Traces 只读代理

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 保持同形 `404` 防存在性探测，日志零 transcript 泄露

**Performance budget:** 流式透传上游响应，不缓存大体积 transcript

**Estimated scope:** `M`（1 个目录落点：`apps/web/app/api/mega/bot/v1/traces/[...path]`；1 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=Bot Traces 只读 9 端点代理（同形 404 与零 transcript 日志）; recovery=单提交 revert; complete=yes; self-contained=yes; AC=7/8; VER=2/8; landing=1; prod-files=1; scope=M; deps=BOT-22; writeset=序列化于 BOT-22; release=REL-BOT-01 plan child; split-from=N/A; exception=N/A`

---

### Task BOT-10: 分代文档房间命名（`buildDocContainerRoomName`/`parseRoomName`）与 `collab-server` 测试配置

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`

**Description:** 落地 `ADR-BOT-04` 分代房间隔离基座：扩展 `@megaui/core` `buildDocContainerRoomName(docId, botWriteEpoch?)` 与 `apps/collab-server/src/rooms.ts::parseRoomName`，在 `botWriteEpoch === 1`（或省略）保持既有 `container:doc:{id}`，在 Bot 写入后（`botWriteEpoch >= 2`）使用 `container:doc:{id}:e{N}` 跨重启物理隔离新旧 `Y.Doc`；同步新增 `apps/collab-server/tsconfig.test.json`（写锁端点已拆出至 `BOT-37`/`BOT-42`，`server.ts` 接入已拆出至 `BOT-28`）。

**Out of scope:**
- `POST /internal/room-lock/{acquire,verify,release}` 端点（已拆出至 `BOT-37`/`BOT-42`）
- `server.ts::onAuthenticate` 锁门与 `reset` 409（已拆出至 `BOT-28`）
- 前端编辑器、presence 与 live embed 房间名接入（由 `BOT-30`/`BOT-41`/`BOT-43` 承接）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `packages/core/src/collab/container.ts:15` 定义 `buildDocContainerRoomName`，`apps/collab-server/src/rooms.ts` 定义 `parseRoomName`，`apps/collab-server/tsconfig.json` 排除了测试文件 | `packages/core/src/collab/container.ts:15`；`apps/collab-server/src/rooms.ts`；`apps/collab-server/tsconfig.json` |

**Acceptance criteria:**

（G-12 `megaui` 成员逐卡推送变体全局门，不计入 AC 上限：开工先补记前驱卡 `BOT-09` 推送 `main` 的 `ci.yml` / `quality` 远端观察结果至本计划「实施证据汇总」与 `plan-status.md`，确认绿灯后再继续推进。）

- [x] `buildDocContainerRoomName(docId)` 与 `buildDocContainerRoomName(docId, 1)` 均返回既有格式 `container:doc:{docId}`
- [x] `buildDocContainerRoomName(docId, N)` 对正整数 `N >= 2` 返回 `container:doc:{docId}:e{N}`
- [x] `buildDocContainerRoomName` 对 `botWriteEpoch <= 0` 或非整数抛出异常
- [x] `parseRoomName("container:doc:{id}")` 返回 `{ kind: "container", containerType: "doc", containerId: id, botWriteEpoch: 1, documentName }`
- [x] `parseRoomName("container:doc:{id}:e{N}")`（`N >= 2`）返回剥离后缀的 `containerId: id` 与 `botWriteEpoch: N`
- [x] `parseRoomName` 拒绝 `:e0`、`:e1`、负整数、非数字后缀或多余冒号并返回 `null`
- [x] `apps/collab-server/tsconfig.test.json` 覆盖测试文件并通过 `tsc --noEmit`

**Verification:**

- [x] `pnpm vitest run packages/core/src/collab/container.test.ts --reporter=verbose`（断言 epoch 1 兼容、epoch >= 2 格式与非法 epoch 抛错）
- [x] `pnpm vitest run apps/collab-server/src/rooms.test.ts --reporter=verbose`（断言分代房间解析、`containerId` 剥离与 `:e0`/`:e1` 拒收）
- [x] `pnpm --filter @megaui/collab-server exec tsc --noEmit -p tsconfig.test.json`（确认单测类型检查零报错）

**Full-suite trigger:** T-1: 修改 `packages/core/**`

**Dependencies:** `BOT-09`

**Deliverables:** N/A

**Implementation write set:** `packages/core/src/collab/container.ts`、`apps/collab-server/src/rooms.ts`、`packages/core/src/collab/container.test.ts`、`apps/collab-server/src/rooms.test.ts`、`apps/collab-server/tsconfig.test.json`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `packages/core/src/collab/container.ts`, `apps/collab-server/src/rooms.ts`, `packages/core/src/collab/container.test.ts`, `apps/collab-server/src/rooms.test.ts`, `apps/collab-server/tsconfig.test.json`

**Docs and compatibility impact:** `N/A`（分代房间协议文档在 `BOT-28`/`BOT-41` 同卡同步 `docs/implementation/chat-collab-protocol.md`）

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 严格拒绝非规范房间后缀（fail-closed），不放宽频道房间规则

**Performance budget:** 纯字符串解析 O(len)

**Estimated scope:** `M`（2 个目录落点：`apps/collab-server/src`, `packages/core/src/collab`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=分代文档房间命名（buildDocContainerRoomName/parseRoomName）与 collab-server 测试配置; recovery=单提交 revert; complete=yes; self-contained=yes; AC=7/8; VER=3/8; landing=2; prod-files=2; scope=M; deps=BOT-09; writeset=序列化于 BOT-09; release=REL-BOT-01 plan child; split-from=N/A（拆出 BOT-28、BOT-37）; exception=N/A`

---

### Task BOT-37: `collab-server` 按 `docId` 写锁 `acquire` 端点与 TTL 准入计数

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`

**Description:** 实现单实例 `collab-server` 按 `docId` 写锁存储 `room-lock.ts` 与 `POST /internal/room-lock/acquire` 内部端点（复用 `apps/collab-server/src/internal-api.ts:32` 的 `timingSafeTokenEqual` 鉴权）：校验 `ttlMs` 范围 `[3000, 15000]`（默认 `5000`），跨全部分代房间分别拦截活跃连接、卸载 debounce 期驻留 `hocuspocus.documents` 与带 10s TTL 自动清理的 `inFlightAdmissions`（`verify`/`release` 已拆出至 `BOT-42`，`server.ts` 接入已拆出至 `BOT-28`）。

**Out of scope:**
- `POST /internal/room-lock/{verify,release}` 与 `minBotWriteEpoch` 驱逐（已拆出至 `BOT-42`）
- `server.ts::onAuthenticate` 接线与 `/internal/reset` 409（由 `BOT-28` 承接）
- 多实例分布式锁（已登记 `DEFER-BOT-01`）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `apps/collab-server/src/internal-api.ts:20-41` 已提供 `timingSafeTokenEqual` 与 `/internal/*` 分发骨架 | `apps/collab-server/src/internal-api.ts:20-41` |

**Acceptance criteria:**

（G-12 `megaui` 成员逐卡推送变体全局门，不计入 AC 上限：开工先补记前驱卡 `BOT-10` 推送 `main` 的 `ci.yml` / `quality` 远端观察结果至本计划「实施证据汇总」与 `plan-status.md`，确认绿灯后再继续推进。）

- [x] `POST /internal/room-lock/acquire` 对空 `docId`/`leaseId` 或越出 `[3000, 15000]` 的 `ttlMs` 返回 `400`
- [x] `POST /internal/room-lock/acquire` 当该 `docId` 任一分代房间存在活跃 WebSocket 连接时返回 `409 DOC_ACTIVE_COLLAB_SESSION`
- [x] `POST /internal/room-lock/acquire` 当该 `docId` 任一分代房间仍驻留 `hocuspocus.documents`（含卸载 debounce 期）时返回 `409 DOC_ACTIVE_COLLAB_SESSION`
- [x] `POST /internal/room-lock/acquire` 当该 `docId` 存在未过期的 `inFlightAdmissions` 准入记录时返回 `409 DOC_ACTIVE_COLLAB_SESSION`
- [x] `inFlightAdmissions` 记录在 10s TTL 到期后惰性过期清理
- [x] `POST /internal/room-lock/acquire` 当该 `docId` 已被另一未过期租约锁定时返回 `409 DOC_WRITE_LOCKED`
- [x] `POST /internal/room-lock/acquire` 空闲时授予锁并返回 `200` 及 `{ leaseId, expiresAt }`
- [x] `POST /internal/room-lock/acquire` 经 `internal-api.ts:32` `timingSafeTokenEqual` 拒绝缺失或错误 Bearer 头返回 `401`

**Verification:**

- [x] `pnpm vitest run apps/collab-server/tests/unit/room-lock.test.ts --reporter=verbose`（新增 `(new)` 单测覆盖 `acquire` 参数、活跃连接、卸载期驻留、TTL 准入、冲突锁 `409` 与 `401`）
- [x] `pnpm --filter @megaui/collab-server exec tsc --noEmit -p tsconfig.test.json`（确认类型检查通过）

**Full-suite trigger:** none

**Dependencies:** `BOT-10`

**Deliverables:** N/A

**Implementation write set:** `apps/collab-server/src/room-lock.ts`、`apps/collab-server/src/internal-api.ts`、`apps/collab-server/tests/unit/room-lock.test.ts`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/collab-server/src/room-lock.ts`, `apps/collab-server/src/internal-api.ts`, `apps/collab-server/tests/unit/room-lock.test.ts`

**Docs and compatibility impact:** `N/A`（协议文档随 `BOT-28` 同卡同步 `docs/implementation/chat-collab-protocol.md`）

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 复用 `apps/collab-server/src/internal-api.ts:32` `timingSafeTokenEqual` 恒定时间鉴权，绝不暴露给公网 WebSocket

**Performance budget:** 内存 `Map` O(1) 锁与准入查询

**Estimated scope:** `M`（1 个目录落点：`apps/collab-server/src`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=collab-server 按 docId 写锁 acquire 端点与 TTL 准入计数; recovery=单提交 revert; complete=yes; self-contained=yes; AC=8/8; VER=2/8; landing=1; prod-files=2; scope=M; deps=BOT-10; writeset=序列化于 BOT-10; release=REL-BOT-01 plan child; split-from=BOT-10（拆出 BOT-42）; exception=N/A`

---

### Task BOT-42: `collab-server` 写锁 `verify` 余量契约与 `release` 分代下限驱逐

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`

**Description:** 在 `room-lock.ts` 与 `internal-api.ts` 补齐 `POST /internal/room-lock/verify`（接受 `minRemainingMs` 并返回 `{ valid, remainingMs, expiresAt }`）与 `POST /internal/room-lock/release`（幂等释放匹配 `leaseId`；携带 `committedBotWriteEpoch` 时单调推进 `minBotWriteEpoch[docId]` 并主动断开旧分代残留连接），同样复用 `internal-api.ts:32` `timingSafeTokenEqual`。

**Out of scope:**
- `POST /internal/room-lock/acquire`（已由 `BOT-37` 完成）
- `server.ts::onAuthenticate` 接线与 `/internal/reset` 409（由 `BOT-28` 承接）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `BOT-37` 已建立 `room-lock.ts` 与 `room-lock.test.ts`，`internal-api.ts:32` 提供 `timingSafeTokenEqual` | `apps/collab-server/src/room-lock.ts`；`apps/collab-server/src/internal-api.ts:32` |

**Acceptance criteria:**

（G-12 `megaui` 成员逐卡推送变体全局门，不计入 AC 上限：开工先补记前驱卡 `BOT-37` 推送 `main` 的 `ci.yml` / `quality` 远端观察结果至本计划「实施证据汇总」与 `plan-status.md`，确认绿灯后再继续推进。）

- [x] `POST /internal/room-lock/verify` 当租约匹配且 `remainingMs >= minRemainingMs` 时返回 `{ valid: true, remainingMs, expiresAt }`
- [x] `POST /internal/room-lock/verify` 当租约缺失、不匹配、已过期或 `remainingMs < minRemainingMs` 时返回 `valid: false` 及 `remainingMs`（下限 `0`）
- [x] `POST /internal/room-lock/release` 释放匹配 `leaseId` 的活跃锁返回 `200`（不匹配或已过期时不误删他人租约）
- [x] `POST /internal/room-lock/release` 携带 `committedBotWriteEpoch` 时将 `minBotWriteEpoch[docId]` 单调推进至 `max(prev, committedBotWriteEpoch)`
- [x] `POST /internal/room-lock/release` 携带 `committedBotWriteEpoch` 时主动断开该 `docId` 下分代低于该值的残留连接
- [x] `verify` 与 `release` 经 `internal-api.ts:32` `timingSafeTokenEqual` 拒绝缺失或错误 Bearer 头返回 `401`

**Verification:**

- [x] `pnpm vitest run apps/collab-server/tests/unit/room-lock.test.ts --reporter=verbose`（覆盖 `verify` 余量边界、`release` 幂等、单调 `minBotWriteEpoch` 与旧分代连接驱逐）
- [x] `pnpm --filter @megaui/collab-server exec tsc --noEmit -p tsconfig.test.json`（确认类型检查通过）

**Full-suite trigger:** none

**Dependencies:** `BOT-37`

**Deliverables:** N/A

**Implementation write set:** `apps/collab-server/src/room-lock.ts`、`apps/collab-server/src/internal-api.ts`、`apps/collab-server/tests/unit/room-lock.test.ts`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/collab-server/src/room-lock.ts`, `apps/collab-server/src/internal-api.ts`, `apps/collab-server/tests/unit/room-lock.test.ts`

**Docs and compatibility impact:** `N/A`（协议文档随 `BOT-28` 同卡同步 `docs/implementation/chat-collab-protocol.md`）

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 复用 `internal-api.ts:32` `timingSafeTokenEqual` 鉴权，`release` 严格核对 `leaseId` 防误释他人租约

**Performance budget:** O(1) 锁核验与按文档连接遍历驱逐

**Estimated scope:** `M`（1 个目录落点：`apps/collab-server/src`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=collab-server 写锁 verify 余量契约与 release 分代下限驱逐; recovery=单提交 revert; complete=yes; self-contained=yes; AC=6/8; VER=2/8; landing=1; prod-files=2; scope=M; deps=BOT-37; writeset=序列化于 BOT-37; release=REL-BOT-01 plan child; split-from=BOT-37; exception=N/A`

---

### Task BOT-28: `collab-server` `onAuthenticate` 双锁/旧分代拒门、`error.reason` 透传与 `reset` 409

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`

**Description:** 将 `BOT-37`/`BOT-42` 的 `room-lock` 接入 `server.ts::onAuthenticate` 与 `POST /internal/reset`：在异步认证前后执行两次同步锁与分代下限检查，在 `server.ts:127-134` 显式保留 Hocuspocus 读取的 `error.reason` 字段（`room-write-locked` / `doc-epoch-stale`，禁止重新包装时丢失 `reason`），在异步认证前统一登记单连接 `admissionId` 并以幂等布尔守卫至多释放一次，并令 `POST /internal/reset` 遇活跃锁返回 `409 DOC_COLLAB_LOCKED`（仅 `{ force: true }` 强清）。

**Out of scope:**
- `packages/engine` PG `saveDoc` CAS（由 `BOT-29` 承接）
- 前端 `collab.tsx`/`doc-writer.tsx` 改造（由 `BOT-30`/`BOT-41` 承接）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `apps/collab-server/src/server.ts:114-135` 当前在第 131 行重新包装 `CollabAuthError` 为 `new Error(error.message, { cause })` 会丢失 `reason`，而 `@hocuspocus/server` 4.6.0 `hocuspocus-server.cjs:969` 仅读取 `error.reason` | `apps/collab-server/src/server.ts:114-135`；`docs/implementation/chat-collab-protocol.md` |

**Acceptance criteria:**

（G-12 `megaui` 成员逐卡推送变体全局门，不计入 AC 上限：开工先补记前驱卡 `BOT-42` 推送 `main` 的 `ci.yml` / `quality` 远端观察结果至本计划「实施证据汇总」与 `plan-status.md`，确认绿灯后再继续推进。）

- [x] `onAuthenticate` 在异步认证前检查写锁并登记带 10s TTL 的每连接 `admissionId`（命中活跃锁时拒绝）
- [x] `onAuthenticate` 在异步认证返回后再次同步检查写锁（命中时释放本次 `admissionId` 并拒绝）
- [x] `onAuthenticate` 核对 `room.botWriteEpoch >= minBotWriteEpoch[docId]`（低于下限时释放 `admissionId` 并拒绝）
- [x] `server.ts:127-134` 抛出锁拒绝与旧分代拒绝错误时显式保留 `error.reason`（`"room-write-locked"` / `"doc-epoch-stale"`）不被重包装吞掉，经真实 Hocuspocus 线协议送达客户端
- [x] 每条连接的 `admissionId` 经幂等布尔守卫至多释放一次（绝不误扣其他连接计数）
- [x] `onAuthenticate` 将剥离分代后缀的 `room.containerId` 传给 `resolveDocAccess` 校验分代房间权限
- [x] `POST /internal/reset` 存在活跃写锁且未传 `{ force: true }` 时拒绝清锁（返回 `409 DOC_COLLAB_LOCKED`）
- [x] `POST /internal/reset` 传入 `{ force: true }` 时清空房间与写锁状态返回 `200`
- [x] （ER-06 强制门，不计入 AC 上限）更新 `docs/implementation/chat-collab-protocol.md` 登记分代房间 `:e<N>`、`/internal/room-lock/*`、`error.reason` 枚举与 `/internal/reset` `409` 契约

**Verification:**

- [x] `pnpm vitest run apps/collab-server/src/server.integration.test.ts --reporter=verbose`（真实 Hocuspocus 集成测试覆盖客户端收到 `room-write-locked`/`doc-epoch-stale` `reason`、认证并发竞争、单次释放与 `reset` `409`/`force`）
- [x] `bash scripts/check-docs-links.sh`（确认 `docs/implementation/chat-collab-protocol.md` 链接有效）

**Full-suite trigger:** none

**Dependencies:** `BOT-42`

**Deliverables:** N/A

**Implementation write set:** `apps/collab-server/src/server.ts`、`apps/collab-server/src/internal-api.ts`、`apps/collab-server/src/server.integration.test.ts`、`docs/implementation/chat-collab-protocol.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/collab-server/src/server.ts`, `apps/collab-server/src/internal-api.ts`, `apps/collab-server/src/server.integration.test.ts`, `docs/implementation/chat-collab-protocol.md`

**Docs and compatibility impact:** 同步 `docs/implementation/chat-collab-protocol.md`；兼容影响：无活跃锁且 epoch=1 时存量人类协作握手零变化

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 拒绝原因码固定枚举，不泄露内部租约 ID 或其他用户信息

**Performance budget:** 认证路径仅增加 O(1) 内存表查找

**Estimated scope:** `M`（1 个目录落点：`apps/collab-server/src`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=collab-server onAuthenticate 双锁/旧分代拒门、error.reason 透传与 reset 409; recovery=单提交 revert; complete=yes; self-contained=yes; AC=8/8; VER=2/8; landing=1; prod-files=2; scope=M; deps=BOT-42; writeset=序列化于 BOT-42; release=REL-BOT-01 plan child; split-from=BOT-10; exception=N/A`

---

### Task BOT-29: Expand：PG `saveDoc` 双列原子 CAS、HTTP 可选 `expectedBotWriteEpoch` 透传与 Bot 强制版本快照

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`

**Description:** 严格落地 Expand 阶段：在 PG `FOR UPDATE` 行锁内实现 `ADR-BOT-04` 双列原子 CAS，并同步在 HTTP 边界 `apps/web/lib/adapter/handlers/shared.ts:72` 的 `saveDocSchema` 新增可选正整数 `expectedBotWriteEpoch` 透传给引擎（使后续 `BOT-41`/`BOT-44` 迁完客户端后立刻在真实 HTTP 链路上受到既有 `MegaConflictError`［`409 MEGA_CONFLICT`，`packages/engine/src/errors.ts:47-49` + `apps/web/lib/adapter/errors.ts:41`］保护，不再被 Zod 剥离）。关键安全兜底：人类正文保存省略 `expectedBotWriteEpoch` 时，**仅当 `lockedDoc.botWriteEpoch === 1`（从未被 Bot 写入）才在过渡期放行**；一旦文档曾被 Bot 写入（`lockedDoc.botWriteEpoch > 1`），即使 `BOT-40` 尚未上线或事后被回滚，`saveDoc` 引擎层仍无条件抛出 `MegaConflictError`（`409 MEGA_CONFLICT`），从根源封死静默覆盖窗口；人类保存不递增 `bot_write_epoch`（双人协同零 `409`）仅递增 `body_revision + 1` 且清空 `actor_bot_id`；Bot 保存必填 `expectedBodyRevision`、递增双列且强制写入 `mega_doc_versions`。

**Out of scope:**
- 对 `bot_write_epoch === 1` 的正文保存也强制必填 `expectedBotWriteEpoch`（由 `BOT-40` 在全量客户端迁完后独立开启）
- `saveDoc` Bot 专用 `statement_timeout`/`deadlineAt`/`beforeCommit` 与 `createDoc(tx, actorBotId)`（已拆出至 `BOT-45`）
- 前端编辑器、版本恢复、presence 与 live-embed 改造（由 `BOT-30`/`BOT-41`/`BOT-44`/`BOT-43` 承接）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `packages/engine/src/services/docs/docs.ts:371-470` 在 `FOR UPDATE` 锁内执行 `saveDoc`（`:434` 仅在 `summary !== undefined` 时写版本）；`packages/engine/src/errors.ts:47-49` 与 `apps/web/lib/adapter/errors.ts:41` 已将 `MegaConflictError` 统一映射为 HTTP `409 MEGA_CONFLICT`；`apps/web/lib/adapter/handlers/shared.ts:72-77` 的 `saveDocSchema` 在 Expand 阶段显式声明可选 `expectedBotWriteEpoch` | `packages/engine/src/services/docs/docs.ts:371-470`；`packages/engine/src/errors.ts:47-49`；`apps/web/lib/adapter/errors.ts:41`；`apps/web/lib/adapter/handlers/shared.ts:72-77` |

**Acceptance criteria:**

（G-12 `megaui` 成员逐卡推送变体全局门，不计入 AC 上限：开工先补记前驱卡 `BOT-28` 推送 `main` 的 `ci.yml` / `quality` 远端观察结果至本计划「实施证据汇总」与 `plan-status.md`，确认绿灯后再继续推进。）

- [x] `Doc` DTO 与 `getDoc`/`createDoc`/`saveDoc` 返回值包含当前 `botWriteEpoch` 与 `bodyRevision` 整数
- [x] HTTP `saveDocSchema`（`shared.ts:72`）解析透传可选正整数 `expectedBotWriteEpoch`（非法值如 `<= 0` 或非整数返 `400`）
- [x] 人类正文保存省略 `expectedBotWriteEpoch` 时仅在 `lockedDoc.botWriteEpoch === 1` 放行，在 `lockedDoc.botWriteEpoch > 1` 时回滚事务抛出 `MegaConflictError`（`409 MEGA_CONFLICT`）
- [x] 人类正文保存传入过期 `expectedBotWriteEpoch !== lockedDoc.botWriteEpoch` 时回滚事务抛出 `MegaConflictError`（`409 MEGA_CONFLICT`）
- [x] 人类正文保存成功时仅递增 `body_revision + 1`（保持 `bot_write_epoch` 不变、清空 `actor_bot_id`，双人并发同 epoch 零 `409`）
- [x] Bot 正文保存（带 `actorBotId`）当 `expectedBodyRevision !== lockedDoc.bodyRevision` 时回滚事务抛出 `MegaConflictError`（`409 MEGA_CONFLICT`）
- [x] Bot 正文保存成功时原子递增 `body_revision + 1` 与 `bot_write_epoch + 1`（写入 `mega_docs.actor_bot_id`）
- [x] Bot 正文保存无论是否传 `summary` 均写入一条带 `actorBotId` 的 `mega_doc_versions` 记录（省略时补默认摘要；非正文保存保持双列不变）
- [x] （ER-06 强制门，不计入 AC 上限）同卡更新 `docs/implementation/document-page-features.md` 登记 `POST /api/mega/docs/:id/save` 可选 `expectedBotWriteEpoch` 过渡契约、非法值 `400` 校验、`botWriteEpoch > 1` 缺省即 `409 MEGA_CONFLICT` 引擎防线与双列 CAS 语义

**Verification:**

- [x] `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run packages/engine/src/services/docs/docs.test.ts --reporter=verbose`（覆盖双列 CAS、`botWriteEpoch === 1` 缺省放行、`botWriteEpoch > 1` 缺省抛出 `MegaConflictError`、人类不增 epoch 与 Bot 强制写版本）
- [x] `CI=true pnpm vitest run apps/web/tests/contract/docs-save-epoch.spec.ts --reporter=verbose`（新增 `(new)` 真实 HTTP 契约测试断言可选 `expectedBotWriteEpoch` 透传、非法返回 `400`、过期及 `botWriteEpoch > 1` 缺省返回 `409 MEGA_CONFLICT`、双人同 epoch 均 `200`）
- [x] `pnpm turbo run typecheck --filter=@megaui/core --filter=@megaui/engine --filter=@megaui/web`（确认跨包类型零报错）
- [x] `bash scripts/check-docs-links.sh`（确认 `document-page-features.md` 链接有效）

**Full-suite trigger:** T-1: 修改 `packages/core/**`

**Dependencies:** `BOT-28`

**Deliverables:** N/A

**Implementation write set:** `packages/core/src/types.ts`、`packages/engine/src/services/docs/types.ts`、`packages/engine/src/services/docs/docs.ts`、`apps/web/lib/adapter/handlers/shared.ts`、`packages/engine/src/services/docs/docs.test.ts`、`apps/web/tests/contract/docs-save-epoch.spec.ts`、`docs/implementation/document-page-features.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `packages/core/src/types.ts`, `packages/engine/src/services/docs/types.ts`, `packages/engine/src/services/docs/docs.ts`, `apps/web/lib/adapter/handlers/shared.ts`, `packages/engine/src/services/docs/docs.test.ts`, `apps/web/tests/contract/docs-save-epoch.spec.ts`, `docs/implementation/document-page-features.md`

**Docs and compatibility impact:** 同步 `docs/implementation/document-page-features.md`；兼容影响：Expand 阶段对未发生 Bot 写入的存量客户端零中断，对已被 Bot 写入文档即刻拦截无版本覆盖

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Expand 阶段即在引擎层以 `botWriteEpoch > 1` 拦截省略 `expectedBotWriteEpoch` 的正文保存（返回既有 `409 MEGA_CONFLICT`），即使 `BOT-40` 后续回滚也不打开静默覆盖窗口

**Performance budget:** 复用既有 `FOR UPDATE` 行锁，零额外数据库往返

**Estimated scope:** `M`（3 个目录落点：`apps/web/lib/adapter/handlers`, `packages/core/src`, `packages/engine/src/services/docs`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=Expand：PG saveDoc 双列原子 CAS、HTTP 可选 expectedBotWriteEpoch 透传与 Bot 强制版本快照; recovery=单提交 revert; complete=yes; self-contained=yes; AC=8/8; VER=4/8; landing=3; prod-files=4; scope=M; deps=BOT-28; writeset=序列化于 BOT-28; release=REL-BOT-01 plan child; split-from=N/A（拆出 BOT-40、BOT-45）; exception=N/A`

---

### Task BOT-30: 前端 `collab.tsx` `authenticationFailed` 原因分流与 `softDisconnect` 重试

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`

**Description:** 升级 `packages/ui/src/content/editor/plugins/collab.tsx`：扩展 `HocuspocusProviderEvents` 的 `authenticationFailed` 签名为 `(data?: { reason?: string }) => void`；当 `reason === "room-write-locked"` 时调用 `softDisconnect()` 交由既有有界 `reconnectScheduler` 重试且不落入终态 `"auth-failed"`；当 `reason === "doc-epoch-stale"` 时上报新状态 `"epoch-stale"` 并停止向旧房间重连（既有 `collab.tsx:195` IndexedDB 已按房间名命名，本卡不重复列为改动 AC；`doc-writer.tsx` 改造已拆出至 `BOT-41`）。

**Out of scope:**
- `doc-writer.tsx` 分代房间切换、冲突草稿隔离与旧 IDB 清理（已拆出至 `BOT-41`）
- presence 与 live-embed 房间名升级（由 `BOT-43` 承接）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `packages/ui/src/content/editor/plugins/collab.tsx:195,400-412,511-523` 已按房间名建 IndexedDB，但 `authenticationFailed` 签名无参且权限拒绝时不触发断连重试 | `packages/ui/src/content/editor/plugins/collab.tsx:195,400-412,511-523` |

**Acceptance criteria:**

（G-12 `megaui` 成员逐卡推送变体全局门，不计入 AC 上限：开工先补记前驱卡 `BOT-29` 推送 `main` 的 `ci.yml` / `quality` 远端观察结果至本计划「实施证据汇总」与 `plan-status.md`，确认绿灯后再继续推进。）

- [x] `collab.tsx:513` 扩展 `HocuspocusProviderEvents` 的 `authenticationFailed` 签名为 `(data?: { reason?: string }) => void`
- [x] 收到 `authenticationFailed({ reason: "room-write-locked" })` 时调用 `softDisconnect()` 触发 `reconnectScheduler` 有界重试
- [x] 收到 `authenticationFailed({ reason: "room-write-locked" })` 时绝不上报终态 `"auth-failed"`
- [x] 收到 `authenticationFailed({ reason: "doc-epoch-stale" })` 时上报 `"epoch-stale"` 状态
- [x] 收到 `authenticationFailed({ reason: "doc-epoch-stale" })` 时停止对旧分代房间的自动重连
- [x] 收到其他原因或空 `reason` 时保持既有终态 `"auth-failed"` 行为零回归

**Verification:**

- [x] `pnpm vitest run packages/ui/src/content/editor/plugins/collab.test.ts --reporter=verbose`（扩展既有单元测试文件新增 `(new)` 用例覆盖 `room-write-locked` `softDisconnect` 重试、`doc-epoch-stale` 停连上报与未知错误回归）
- [x] `pnpm turbo run typecheck --filter=@megaui/ui`（确认插件状态联合类型零报错）

**Full-suite trigger:** none

**Dependencies:** `BOT-29`

**Deliverables:** N/A

**Implementation write set:** `packages/ui/src/content/editor/plugins/collab.tsx`、`packages/ui/src/content/editor/plugins/collab.test.ts`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `packages/ui/src/content/editor/plugins/collab.tsx`, `packages/ui/src/content/editor/plugins/collab.test.ts`

**Docs and compatibility impact:** `N/A`（协议文档随 `BOT-41` 同卡同步 `docs/implementation/chat-collab-protocol.md`）

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 旧分代客户端不再盲目重连旧房间，防止过期 `Y.Doc` 反复尝试写入

**Performance budget:** 复用既有有界 `reconnectScheduler` 退避策略

**Estimated scope:** `M`（1 个目录落点：`packages/ui/src/content/editor/plugins`；1 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=前端 collab.tsx authenticationFailed 原因分流与 softDisconnect 重试; recovery=单提交 revert; complete=yes; self-contained=yes; AC=6/8; VER=2/8; landing=1; prod-files=1; scope=M; deps=BOT-29; writeset=序列化于 BOT-29; release=REL-BOT-01 plan child; split-from=N/A（拆出 BOT-41）; exception=N/A`

---

### Task BOT-41: 前端 `doc-writer.tsx` 分代房间切换、队列基线与分代重载草稿隔离

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`

**Description:** 在 `BOT-29` 已于 HTTP 边界透传可选 `expectedBotWriteEpoch` 的基础上先行迁移 `doc-writer.tsx`：接入 `buildDocContainerRoomName(docId, doc.botWriteEpoch)` 与 `sessionBotWriteEpochRef` 使每次 `POST /docs/:id/save` 均携带 `expectedBotWriteEpoch`（立即可走真实 `409` CAS）；对 `"epoch-stale"` 与 REST `409`（既有 `MegaConflictError` 返回 `409 MEGA_CONFLICT`）切入 `saveState = "conflict"` 刷新态；当 `doc.botWriteEpoch` 跃升进入新分代房间 `:e{N}` 时，新房间强制仅以服务端 `doc.body` 为初始内容（清零 `draftBody`），将被置换的本地未保存草稿转存至独立只读可复制恢复横幅 `displacedDraft` 并在切入新分代后清理旧分代 IndexedDB。

**Out of scope:**
- 版本恢复 `page.tsx:279-282` 与 3 份直接 `/save` E2E 迁移（已拆出至 `BOT-44`）
- `use-doc-presence.ts` 与 `embed-live.tsx` 分代房间消费者迁移（已拆出至 `BOT-43`）
- 升级前已打开的旧版 JS 标签页冲突兜底（由 `BOT-40` 服务端抛出既有 `MegaConflictError` 返回 `409 MEGA_CONFLICT`，直接触发既有 `doc-writer.tsx:225` `conflict` 分支，不依赖新 JS）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `apps/web/app/[lang]/workspace/docs/components/doc-writer.tsx:176-235,288` 当前构造无分代房间、以 `draftBody ?? doc.body` 初始化编辑器，且 `:225-228` 已将全部 HTTP `409` 映射为 `setSaveState("conflict")` 与 `conflictMessage` 刷新提示 | `apps/web/app/[lang]/workspace/docs/components/doc-writer.tsx:176-235,288` |

**Acceptance criteria:**

（G-12 `megaui` 成员逐卡推送变体全局门，不计入 AC 上限：开工先补记前驱卡 `BOT-30` 推送 `main` 的 `ci.yml` / `quality` 远端观察结果至本计划「实施证据汇总」与 `plan-status.md`，确认绿灯后再继续推进。）

- [x] `doc-writer.tsx` 通过 `buildDocContainerRoomName(docId, doc.botWriteEpoch)` 构建分代房间名
- [x] `doc-writer.tsx` 维护与挂载分代绑定的 `sessionBotWriteEpochRef`，每次 `POST /docs/:id/save` 均携带对应的 `expectedBotWriteEpoch`
- [x] 连续多次输入排空 `flushSave` 队列时全部使用同一 `sessionBotWriteEpochRef`（零自撞 `409`）
- [x] 收到 `"epoch-stale"` 或 REST `409` 时切入 `saveState = "conflict"` 冲突刷新态（保留当前未保存草稿）
- [x] 应用内重载进入更高 `doc.botWriteEpoch` 时，新分代房间强制仅以服务端 `doc.body` 为初始内容（绝不将旧 `draftBody` 灌入新房间以新 epoch 覆盖 Bot 正文）
- [x] 分代切换时将被置换的本地未保存草稿转存至独立只读可复制恢复区（不静默丢弃）
- [x] 切入更高分代后删除旧分代 IndexedDB 库（人类常规保存不递增 `bot_write_epoch`，零 IDB 膨胀）
- [x] （ER-06 强制门，不计入 AC 上限）更新 `docs/implementation/chat-collab-protocol.md` 与 `docs/implementation/document-page-features.md` 登记前端分代房间、冲突草稿只读隔离恢复与旧 IDB 清理策略

**Verification:**

- [x] `pnpm vitest run apps/web/tests/unit/doc-writer-epoch.test.tsx --reporter=verbose`（新增 `(new)` 单测覆盖双人零 `409`、连续入队、`409` 冲突刷新、新分代强制服务端正文初始化、旧草稿只读恢复区与旧 IDB 清理）
- [x] `bash scripts/check-docs-links.sh`（确认协议与文档特性页面链接有效）
- [x] `pnpm turbo run typecheck --filter=@megaui/web`（确认 `doc-writer.tsx` 类型零报错）

**Full-suite trigger:** none

**Dependencies:** `BOT-30`

**Deliverables:** N/A

**Implementation write set:** `apps/web/app/[lang]/workspace/docs/components/doc-writer.tsx`、`apps/web/tests/unit/doc-writer-epoch.test.tsx`、`docs/implementation/chat-collab-protocol.md`、`docs/implementation/document-page-features.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/web/app/[lang]/workspace/docs/components/doc-writer.tsx`, `apps/web/tests/unit/doc-writer-epoch.test.tsx`, `docs/implementation/chat-collab-protocol.md`, `docs/implementation/document-page-features.md`

**Docs and compatibility impact:** 同步 `docs/implementation/chat-collab-protocol.md` 与 `docs/implementation/document-page-features.md`；兼容影响：存量双人协同零回归，消除分代重载覆盖风险

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 新分代房间强制服务端正文初始化，杜绝旧草稿以合法新 epoch 静默覆盖 Bot 正文

**Performance budget:** 人类常规保存零分代切换、零额外 IndexedDB 实例

**Estimated scope:** `M`（1 个目录落点：`apps/web/app/[lang]/workspace/docs/components`；1 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=前端 doc-writer.tsx 分代房间切换、队列基线与分代重载草稿隔离; recovery=单提交 revert; complete=yes; self-contained=yes; AC=7/8; VER=3/8; landing=1; prod-files=1; scope=M; deps=BOT-30; writeset=序列化于 BOT-30; release=REL-BOT-01 plan child; split-from=BOT-30（拆出 BOT-43、BOT-44）; exception=N/A`

---

### Task BOT-44: 文档版本恢复 `page.tsx` 与 3 份既有直接 `/save` E2E 迁移至 `expectedBotWriteEpoch`

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`

**Description:** 在 `BOT-29` 已于 HTTP 边界透传可选 `expectedBotWriteEpoch` 且 `BOT-40` 开启强制校验之前，完成全仓剩余全部直接带 `body` 调用 `POST /api/mega/docs/:id/save` 的调用方迁移：`page.tsx:279-282` 的历史版本恢复 `restoreMutation` 携带当前 `expectedBotWriteEpoch` 并在真实 `409` 时提示冲突刷新，同时更新 `workspace-docs-{comment-ime,inline-format,ordered-list}.spec.ts` 及其对应 3 份 `catalog/*.md` 与 `TEST-CATALOG.md`。

**Out of scope:**
- 文档详情页 Bot 归因徽标展示接线（由 `BOT-14` 承接）
- HTTP 边界强制拒绝省略 `expectedBotWriteEpoch` 返回 `409`（由 `BOT-40` 在全部调用方迁完后开启，并在 `BOT-40` 重跑上述 3 份 E2E 与 `doc-writer` E2E）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 全仓排查 `POST /api/mega/docs/:id/save` 剩余 4 处调用方与 3 份既有目录：`page.tsx:279-282`、`workspace-docs-{comment-ime,inline-format,ordered-list}.{spec.ts,md}` 与 `TEST-CATALOG.md` | `apps/web/app/[lang]/workspace/docs/[docId]/page.tsx:279-282`；`apps/web/tests/e2e/workspace-docs-{comment-ime,inline-format,ordered-list}.spec.ts`；`apps/web/tests/e2e/catalog/workspace-docs-{comment-ime,inline-format,ordered-list}.md`；`apps/web/tests/e2e/TEST-CATALOG.md` |

**Acceptance criteria:**

（G-12 `megaui` 成员逐卡推送变体全局门，不计入 AC 上限：开工先补记前驱卡 `BOT-41` 推送 `main` 的 `ci.yml` / `quality` 远端观察结果至本计划「实施证据汇总」与 `plan-status.md`，确认绿灯后再继续推进。）

- [x] `docs/[docId]/page.tsx:279-282` `restoreMutation` 发送 `POST /api/mega/docs/:id/save` 时始终携带 `expectedBotWriteEpoch: docQuery.data.botWriteEpoch`
- [x] `restoreMutation` 收到真实 `409` 冲突响应时展示冲突提示并触发文档查询刷新
- [x] `workspace-docs-comment-ime.spec.ts:20` 直接 POST `/save` 携带合法 `expectedBotWriteEpoch` 并全绿通过
- [x] `workspace-docs-inline-format.spec.ts:127,175` 两处直接 POST `/save` 均携带合法 `expectedBotWriteEpoch` 并全绿通过
- [x] `workspace-docs-ordered-list.spec.ts:391` 直接 POST `/save` 携带合法 `expectedBotWriteEpoch` 并全绿通过
- [x] 全仓 `rg` 核对无任何遗漏的不带 `expectedBotWriteEpoch` 的生产或 E2E `/docs/:id/save` 正文调用方
- [x] （ER-06 强制门，不计入 AC 上限）同步更新 `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-{comment-ime,inline-format,ordered-list}.md` 与 `apps/web/tests/e2e/TEST-CATALOG.md`

**Verification:**

- [x] `pnpm vitest run apps/web/tests/unit/doc-restore-epoch.test.tsx --reporter=verbose`（新增 `(new)` 单测断言版本恢复携带 `expectedBotWriteEpoch` 与 `409` 刷新处理）
- [x] `pnpm exec playwright test apps/web/tests/e2e/workspace-docs-comment-ime.spec.ts`（断言迁移后零回归）
- [x] `pnpm exec playwright test apps/web/tests/e2e/workspace-docs-inline-format.spec.ts`（断言迁移后零回归）
- [x] `pnpm exec playwright test apps/web/tests/e2e/workspace-docs-ordered-list.spec.ts`（断言迁移后零回归）
- [x] `bash scripts/check-docs-links.sh`（确认文档、3 份 E2E catalog 与 `TEST-CATALOG.md` 相对链接有效）

**Full-suite trigger:** none

**Dependencies:** `BOT-41`

**Deliverables:** N/A

**Implementation write set:** `apps/web/app/[lang]/workspace/docs/[docId]/page.tsx`、`apps/web/tests/unit/doc-restore-epoch.test.tsx`、`apps/web/tests/e2e/workspace-docs-comment-ime.spec.ts`、`apps/web/tests/e2e/workspace-docs-inline-format.spec.ts`、`apps/web/tests/e2e/workspace-docs-ordered-list.spec.ts`、`apps/web/tests/e2e/catalog/workspace-docs-comment-ime.md`、`apps/web/tests/e2e/catalog/workspace-docs-inline-format.md`、`apps/web/tests/e2e/catalog/workspace-docs-ordered-list.md`、`apps/web/tests/e2e/TEST-CATALOG.md`、`docs/implementation/document-page-features.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/web/app/[lang]/workspace/docs/[docId]/page.tsx`, `apps/web/tests/unit/doc-restore-epoch.test.tsx`, `apps/web/tests/e2e/workspace-docs-comment-ime.spec.ts`, `apps/web/tests/e2e/workspace-docs-inline-format.spec.ts`, `apps/web/tests/e2e/workspace-docs-ordered-list.spec.ts`, `apps/web/tests/e2e/catalog/workspace-docs-comment-ime.md`, `apps/web/tests/e2e/catalog/workspace-docs-inline-format.md`, `apps/web/tests/e2e/catalog/workspace-docs-ordered-list.md`, `apps/web/tests/e2e/TEST-CATALOG.md`, `docs/implementation/document-page-features.md`

**Docs and compatibility impact:** 同步 `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-{comment-ime,inline-format,ordered-list}.md` 与 `apps/web/tests/e2e/TEST-CATALOG.md`；兼容影响：保障历史版本恢复与全部既有文档 E2E 零回归

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 版本恢复受 `BOT-29` 已生效的 `expectedBotWriteEpoch` 原子 CAS 保护，防止基于过期视图覆写 Bot 改动

**Performance budget:** 复用已加载的 `docQuery.data.botWriteEpoch`，零额外请求

**Estimated scope:** `M`（1 个目录落点：`apps/web/app/[lang]/workspace/docs/[docId]`；1 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=文档版本恢复 page.tsx 与 3 份既有直接 /save E2E 迁移至 expectedBotWriteEpoch; recovery=单提交 revert; complete=yes; self-contained=yes; AC=6/8; VER=5/8; landing=1; prod-files=1; scope=M; deps=BOT-41; writeset=序列化于 BOT-41; release=REL-BOT-01 plan child; split-from=BOT-41; exception=N/A`

---

### Task BOT-43: Presence 房间与 Live Embed 消费者迁移至分代房间名 `buildDocContainerRoomName`

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`

**Description:** 在 `BOT-40` 开启强校验前同步收口全仓剩余两处硬编码 `container:doc:${docId}` 的分代房间消费者：在 `embed.ts::resolveEmbed` 返回 `botWriteEpoch`，经 `embed-context.tsx`/`embed-renderer.tsx` 透传至 `embed-live.tsx`，并让 `use-doc-presence.ts` 与 `embed-live.tsx` 统一从 `@megaui/core` 导入 `buildDocContainerRoomName(docId, botWriteEpoch)`（删除两处重复内联实现，遵循 `GC-02`），防止 Bot 编辑推进 `bot_write_epoch >= 2` 后在线头像列表或实时嵌入被 `collab-server` `doc-epoch-stale` 拒绝或连错旧房间。

**Out of scope:**
- `doc-writer.tsx` 主编辑器分代房间切换（已由 `BOT-41` 完成）
- Live Embed 块级实时内容同步（既有 `embed-live.tsx:13` 延后范围不变）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `use-doc-presence.ts:23-25,59` 与 `embed-live.tsx:45-47,156` 当前各内联一份无分代 `buildDocContainerRoomName(docId)`，`embed.ts:218` 的 `resolveEmbed` 未返回 `botWriteEpoch` | `packages/ui/src/content/editor/collab/use-doc-presence.ts:23-60`；`packages/ui/src/content/reader/embed-live.tsx:45-47,156`；`packages/engine/src/services/docs/embed.ts:218` |

**Acceptance criteria:**

（G-12 `megaui` 成员逐卡推送变体全局门，不计入 AC 上限：开工先补记前驱卡 `BOT-44` 推送 `main` 的 `ci.yml` / `quality` 远端观察结果至本计划「实施证据汇总」与 `plan-status.md`，确认绿灯后再继续推进。）

- [x] `packages/engine/src/services/docs/embed.ts` `resolveEmbed` 查询并返回目标文档的 `botWriteEpoch`（缺省回退 `1`）
- [x] `use-doc-presence.ts` 移除内联房间拼接并改从 `@megaui/core` 导入 `buildDocContainerRoomName`
- [x] `UseDocPresenceOptions` 增加可选 `botWriteEpoch?: number`，接入 `buildDocContainerRoomName(docId, botWriteEpoch)` 并在变化时重建房间订阅
- [x] `embed-context.tsx` `EmbedLiveSlotArgs` 与 `embed-renderer.tsx` 将 `resolveQuery.data.botWriteEpoch` 透传至 `renderLiveSlot`
- [x] `embed-live.tsx` 移除内联房间拼接并改从 `@megaui/core` 导入 `buildDocContainerRoomName(value.targetDocId, botWriteEpoch)`
- [x] 单测确认 `botWriteEpoch = 1` 保持 `container:doc:{id}` 且 `botWriteEpoch = 3` 订阅 `container:doc:{id}:e3`
- [x] （ER-06 强制门，不计入 AC 上限）更新 `docs/implementation/embed-references.md` 登记 `resolveEmbed` 返回 `botWriteEpoch` 与 live embed 分代房间名规则

**Verification:**

- [x] `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run packages/engine/src/services/docs/embed.test.ts --reporter=verbose`（断言 `resolveEmbed` 返回 `botWriteEpoch`）
- [x] `pnpm vitest run packages/ui/src/content/editor/collab/use-doc-presence.test.tsx --reporter=verbose`（新增 `(new)` 单测断言 `useDocPresenceRoom` 在 epoch=1 与 epoch>=2 订阅正确分代房间）
- [x] `pnpm vitest run packages/ui/src/content/reader/embed-live.test.tsx --reporter=verbose`（断言 `EmbedLiveContent` 在 epoch=1 与 epoch>=2 连接正确分代房间）
- [x] `bash scripts/check-docs-links.sh`（确认 `docs/implementation/embed-references.md` 链接有效）

**Full-suite trigger:** none

**Dependencies:** `BOT-44`

**Deliverables:** N/A

**Implementation write set:** `packages/engine/src/services/docs/embed.ts`、`packages/ui/src/content/editor/collab/use-doc-presence.ts`、`packages/ui/src/content/reader/embed-context.tsx`、`packages/ui/src/content/reader/embed-renderer.tsx`、`packages/ui/src/content/reader/embed-live.tsx`、`packages/engine/src/services/docs/embed.test.ts`、`packages/ui/src/content/editor/collab/use-doc-presence.test.tsx`、`packages/ui/src/content/reader/embed-live.test.tsx`、`docs/implementation/embed-references.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `packages/engine/src/services/docs/embed.ts`, `packages/ui/src/content/editor/collab/use-doc-presence.ts`, `packages/ui/src/content/reader/embed-context.tsx`, `packages/ui/src/content/reader/embed-renderer.tsx`, `packages/ui/src/content/reader/embed-live.tsx`, `packages/engine/src/services/docs/embed.test.ts`, `packages/ui/src/content/editor/collab/use-doc-presence.test.tsx`, `packages/ui/src/content/reader/embed-live.test.tsx`, `docs/implementation/embed-references.md`

**Docs and compatibility impact:** 同步 `docs/implementation/embed-references.md`；兼容影响：epoch=1 房间名不变，Bot 编辑后 presence 与 live embed 无缝随分代切换

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 复用 `@megaui/core` 单一房间命名事实源（`GC-02`），消除旧房间错连与 `doc-epoch-stale` 断开

**Performance budget:** 复用既有 `loadDocSnapshot` 单次查询，零额外 SQL

**Estimated scope:** `M`（3 个目录落点：`packages/engine/src/services/docs`, `packages/ui/src/content/editor/collab`, `packages/ui/src/content/reader`；5 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=Presence 房间与 Live Embed 消费者迁移至分代房间名 buildDocContainerRoomName; recovery=单提交 revert; complete=yes; self-contained=yes; AC=6/8; VER=4/8; landing=3; prod-files=5; scope=M; deps=BOT-44; writeset=序列化于 BOT-44; release=REL-BOT-01 plan child; split-from=BOT-41; exception=N/A`

---

### Task BOT-40: Enforce：HTTP `/docs/:id/save` 强制必填 `expectedBotWriteEpoch`（`409 MEGA_CONFLICT` 兼容旧标签页与真实服务端 E2E 回归）

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`

**Description:** 纯 Enforce 开关卡（遵循 G-01 单一行为轴，Bot 侧 `saveDoc` 超时/围栏与 `createDoc(tx)` 已拆出至 `BOT-45`）：在 `BOT-41`/`BOT-44`/`BOT-43` 完成全量调用方迁移后，于 `apps/web/lib/adapter/handlers/docs.ts:145` 对 `body !== undefined` 且省略 `expectedBotWriteEpoch` 的请求直接抛出既有 **`MegaConflictError`**（`packages/engine/src/errors.ts:47-49` + `apps/web/lib/adapter/errors.ts:41` 既已映射为 HTTP **`409 MEGA_CONFLICT`** 与 `errors.mega.conflict`，无需新增错误码或改动 i18n）——使升级前已打开且仍运行旧版 `doc-writer.tsx:225` JS 的标签页无需新 JS 即可直接命中既有 `error.status === 409` 冲突刷新态，零静默覆盖。回滚安全边界：`BOT-23` 上线前可独立单提交 `revert`；`BOT-23` 上线后回滚本卡须先按 `REL-BOT-01` 逆序停用并排空 Bot 文档写入，且即便在瞬时回滚窗内 `BOT-29` 引擎层 `lockedDoc.botWriteEpoch > 1` 仍无条件拒绝无版本正文保存（绝不重新打开 Bot 写入静默覆盖窗口）。开启强校验后在真实服务端上实测重跑全部 4 份非 mock 真实保存 E2E（3 份迁移 E2E + `workspace-docs-publish.spec.ts`；注：`workspace-docs-edit.spec.ts:99-131` 全程 `page.route` mock `/save`，不作为真实服务端强校验证据）。

**Out of scope:**
- Bot 专用 `saveDoc` `statement_timeout`/`deadlineAt`/`beforeCommit` 与 `createDoc(tx, actorBotId)`（已按 G-01 拆出至 `BOT-45`）
- 新增自定义 `MEGA_ERROR_CODES` 枚举（复用既有 `MegaConflictError` `409 MEGA_CONFLICT` 零额外文件改动）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `apps/web/lib/adapter/handlers/docs.ts:145` 接收 `saveDocSchema` 解析结果；`packages/engine/src/errors.ts:47-49` 与 `apps/web/lib/adapter/errors.ts:41` 既已将 `MegaConflictError` 映射为 `409 MEGA_CONFLICT`；既有 `doc-writer.tsx:225-228` 已将全部 `409` 映射为 `setSaveState("conflict")`；`workspace-docs-publish.spec.ts:79-91` 执行 `unroute` 真实落库保存（`workspace-docs-edit.spec.ts:99-131` 为 mock 不计入真实服务端证明） | `apps/web/lib/adapter/handlers/docs.ts:145`；`packages/engine/src/errors.ts:47-49`；`apps/web/lib/adapter/errors.ts:41`；`apps/web/app/[lang]/workspace/docs/components/doc-writer.tsx:225-228`；`apps/web/tests/e2e/workspace-docs-publish.spec.ts:79-91` |

**Acceptance criteria:**

（G-12 `megaui` 成员逐卡推送变体全局门，不计入 AC 上限：开工先补记前驱卡 `BOT-43` 推送 `main` 的 `ci.yml` / `quality` 远端观察结果至本计划「实施证据汇总」与 `plan-status.md`，确认绿灯后再继续推进。）

- [x] `POST /api/mega/docs/:id/save` 在 `body !== undefined` 且省略 `expectedBotWriteEpoch` 时抛出既有 `MegaConflictError` 返回 HTTP `409 MEGA_CONFLICT`（直接命中旧版 `doc-writer.tsx:225` 既有冲突刷新态）
- [x] `POST /api/mega/docs/:id/save` 在 `expectedBotWriteEpoch` 非法（`<= 0` 或非整数）时返回 `400`
- [x] `POST /api/mega/docs/:id/save` 在 `body === undefined`（纯标题/摘要保存）时允许省略 `expectedBotWriteEpoch` 并返回 `200`
- [x] HTTP 契约测试以未升级旧载荷 `{ body }` 对强校验服务端实证返回 `409 MEGA_CONFLICT` 且数据库正文零修改
- [x] HTTP 契约测试实证两名人类携带同一 `expectedBotWriteEpoch = 1` 并发调用 `POST /api/mega/docs/:id/save` 均返回 `200`（`bot_write_epoch` 恒为 `1`，`body_revision` 推进至 `3`）
- [x] 强校验生效后，4 份打到真实服务端的文档 E2E（3 份迁移 E2E 与 `workspace-docs-publish.spec.ts`）全部绿灯零回归
- [x] （ER-06 强制门，不计入 AC 上限）更新 `docs/implementation/chat-collab-protocol.md` 登记升级窗口旧标签页省略 `expectedBotWriteEpoch` 收到既有 `409 MEGA_CONFLICT` 触发冲突刷新态，以及 `BOT-23` 上线后回滚须先排空 Bot 写入且 `BOT-29` `botWriteEpoch > 1` 引擎防线兜底的时序规则

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/docs-save-epoch.spec.ts --reporter=verbose`（覆盖旧载荷 `{ body }` 返回 `409 MEGA_CONFLICT`、非法值 `400`、过期 `409 MEGA_CONFLICT`、非正文 `200` 与双人并发同 epoch 零 `409`）
- [x] `pnpm exec playwright test apps/web/tests/e2e/workspace-docs-comment-ime.spec.ts`（强校验生效后真实服务端零回归）
- [x] `pnpm exec playwright test apps/web/tests/e2e/workspace-docs-inline-format.spec.ts`（强校验生效后真实服务端零回归）
- [x] `pnpm exec playwright test apps/web/tests/e2e/workspace-docs-ordered-list.spec.ts`（强校验生效后真实服务端零回归）
- [x] `pnpm exec playwright test apps/web/tests/e2e/workspace-docs-publish.spec.ts`（强校验生效后 `unroute` 真实服务端保存与发布零回归）
- [x] `bash scripts/check-docs-links.sh`（确认 `chat-collab-protocol.md` 链接有效）

**Full-suite trigger:** none

**Dependencies:** `BOT-43`

**Deliverables:** N/A

**Implementation write set:** `apps/web/lib/adapter/handlers/docs.ts`、`apps/web/tests/contract/docs-save-epoch.spec.ts`、`docs/implementation/chat-collab-protocol.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/web/lib/adapter/handlers/docs.ts`, `apps/web/tests/contract/docs-save-epoch.spec.ts`, `docs/implementation/chat-collab-protocol.md`

**Docs and compatibility impact:** 同步 `docs/implementation/chat-collab-protocol.md`；兼容影响：旧标签页收到既有 `409 MEGA_CONFLICT` 命中冲突刷新态；`BOT-23` 上线后回滚本卡须先停用排空 Bot 文档写入（且 `BOT-29` 引擎层 `botWriteEpoch > 1` 仍阻止无版本覆盖）

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** HTTP 入口封堵全量省略 `expectedBotWriteEpoch` 的无版本正文覆盖；复用既有 `409 MEGA_CONFLICT` 零越界改动；配合 `BOT-29` `botWriteEpoch > 1` 引擎兜底确保即使回滚也不重开 Bot 静默覆盖窗口

**Performance budget:** 单行内存判断零额外 I/O

**Estimated scope:** `M`（1 个目录落点：`apps/web/lib/adapter/handlers`；1 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=Enforce：HTTP /docs/:id/save 强制必填 expectedBotWriteEpoch（409 MEGA_CONFLICT 兼容旧标签页与真实服务端 E2E 回归）; recovery=单提交 revert; complete=yes; self-contained=yes; AC=6/8; VER=6/8; landing=1; prod-files=1; scope=M; deps=BOT-43; writeset=序列化于 BOT-43; release=REL-BOT-01 plan child; split-from=BOT-29（拆出 BOT-45）; exception=N/A`

---

### Task BOT-45: Bot 文档事务原语：`saveDoc` Bot 专用超时/`beforeCommit` 围栏与 `createDoc(tx, actorBotId)`

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`

**Description:** 按 G-01 从 `BOT-40` 独立拆出的 Bot 侧 `@megaui/engine` 事务原语卡（与 HTTP Enforce 开关解耦，供 `BOT-11` 与 `BOT-23` 直接消费）：为 `docs.ts::saveDoc` 增加仅在 Bot 保存（`actorBotId !== undefined`）路径生效的事务内 `SET LOCAL statement_timeout = 2000`、应用层 `deadlineAt` 检查与提交前可选 `beforeCommit` 回调（**人类保存路径不施加 `2000ms` 语句超时，保持既有行为零变化**），并为 `docs.ts::createDoc` 增加可选外部 Drizzle 事务 `tx` 与 `actorBotId` 参数（不传 `tx` 时保持既有独立事务行为零回归）。

**Out of scope:**
- HTTP `/docs/:id/save` Enforce 开关（已独立由 `BOT-40` 承接）
- 改动人类 `saveDoc` 的事务超时语义（`SET LOCAL statement_timeout = 2000` 严格限定于 `actorBotId !== undefined` 的 Bot 保存分支）
- Bot HTTP 文档新建/读取/编辑路由（由后继卡 `BOT-11`/`BOT-38`/`BOT-23` 承接）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `packages/engine/src/services/docs/docs.ts:371-470` 负责 `saveDoc`，`createDoc` 当前自开事务需扩展可选 `tx` 供 `BOT-11` 与 `registerGrantResource(tx)` 同事务提交 | `packages/engine/src/services/docs/docs.ts:371-470` |

**Acceptance criteria:**

（G-12 `megaui` 成员逐卡推送变体全局门，不计入 AC 上限：开工先补记前驱卡 `BOT-40` 推送 `main` 的 `ci.yml` / `quality` 远端观察结果至本计划「实施证据汇总」与 `plan-status.md`，确认绿灯后再继续推进。）

- [x] `saveDoc` 仅在 Bot 保存（`actorBotId !== undefined`）事务内执行 `SET LOCAL statement_timeout = 2000` 防止长事务占锁（人类保存不设置该超时）
- [x] `saveDoc` 在可选 `beforeCommit` 回调返回 `false` 或抛错时回滚事务以冲突失败退出
- [x] `saveDoc` 在提交前检测到 `Date.now() > deadlineAt` 时回滚事务以冲突失败退出
- [x] `createDoc` 支持可选外部 Drizzle 事务 `tx` 与 `actorBotId` 参与调用方同事务提交
- [x] `createDoc` 未传 `tx` 时保持既有独立事务与返回值零回归

**Verification:**

- [x] `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run packages/engine/src/services/docs/docs.test.ts --reporter=verbose`（新增 `(new)` 测试覆盖 Bot 分支 `statement_timeout`、人类分支不设该超时、`beforeCommit` 失败回滚、`deadlineAt` 超时回滚与 `createDoc(tx, actorBotId)` 同事务回滚）
- [x] `pnpm turbo run typecheck --filter=@megaui/engine`（确认引擎文档服务类型零报错）

**Full-suite trigger:** none

**Dependencies:** `BOT-40`

**Deliverables:** N/A

**Implementation write set:** `packages/engine/src/services/docs/docs.ts`、`packages/engine/src/services/docs/types.ts`、`packages/engine/src/services/docs/docs.test.ts`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `packages/engine/src/services/docs/docs.ts`, `packages/engine/src/services/docs/types.ts`, `packages/engine/src/services/docs/docs.test.ts`

**Docs and compatibility impact:** `N/A`（纯内部 Bot 引擎事务原语，人类保存路径零变化）

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 确保 Bot 事务在写锁余量耗尽或 `beforeCommit` 失败时必然回滚，不产生半提交状态且不影响人类保存超时语义

**Performance budget:** Bot 保存有界 `2000ms` 语句超时与 `2500ms` 应用事务截止时间；人类保存路径零额外开销

**Estimated scope:** `M`（1 个目录落点：`packages/engine/src/services/docs`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=Bot 文档事务原语：saveDoc Bot 专用超时/beforeCommit 围栏与 createDoc(tx, actorBotId); recovery=单提交 revert; complete=yes; self-contained=yes; AC=5/8; VER=2/8; landing=1; prod-files=2; scope=M; deps=BOT-40; writeset=序列化于 BOT-40; release=REL-BOT-01 plan child; split-from=BOT-40; exception=N/A`

---

### Task BOT-11: Bot 文档新建与读取 API（`POST /docs` 与 `GET /docs/[id]`）

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`

**Description:** 交付 `POST /api/mega/bot/v1/docs`（复用 `BOT-45` `createDoc(tx, actorBotId)` 与 `BOT-26` `registerGrantResource(tx)` 单事务建文档并绑定 Grant）与 `GET /api/mega/bot/v1/docs/[id]`（校验委托人读权限与 Grant 资源集合，返回正文、`bodyRevision`、`botWriteEpoch` 与 `actorBotId`；`PUT` 编辑已拆出至 `BOT-23`，写锁客户端已拆出至 `BOT-38`）。

**Out of scope:**
- Bot 文档编辑 `PUT /api/mega/bot/v1/docs/[id]`（已拆出至 `BOT-23`）
- `collab-server` 锁客户端桥接（已拆出至 `BOT-38`）
- Bot 文档 Markdown 导入/导出（`DEFER-BOT-02`）与文档删除（永久禁止）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `BOT-45` 已为 `createDoc` 增加可选 `tx`/`actorBotId`，`BOT-29` 已在 `Doc` 暴露 `bodyRevision`/`botWriteEpoch` | `packages/engine/src/services/docs/docs.ts`；`packages/engine/src/services/bots/grants.ts` |

**Acceptance criteria:**

（G-12 `megaui` 成员逐卡推送变体全局门，不计入 AC 上限：开工先补记前驱卡 `BOT-45` 推送 `main` 的 `ci.yml` / `quality` 远端观察结果至本计划「实施证据汇总」与 `plan-status.md`，确认绿灯后再继续推进。）

- [x] `POST /api/mega/bot/v1/docs` 要求 `docs:write` 作用域（不要求非空 `effectivePathPrefixes`）
- [x] `POST /api/mega/bot/v1/docs` 在单一 PG 事务内执行 `createDoc(..., { tx, actorBotId })` 与 `registerGrantResource(tx)`（任一步失败整事务回滚）
- [x] `POST /api/mega/bot/v1/docs` 返回 `201` 及含 `id`、`bodyRevision: 1`、`botWriteEpoch: 1`、`actorBotId` 的文档对象
- [x] `GET /api/mega/bot/v1/docs/[id]` 对授权且委托人可读文档返回正文、`bodyRevision`、`botWriteEpoch` 与 `actorBotId`
- [x] `GET /api/mega/bot/v1/docs/[id]` 对不在 Grant 资源集或委托人无权访问的文档返回 `403`
- [x] `POST`/`GET` 缺失 `docs:write` 作用域时返回 `403 BOT_SCOPE_DENIED`
- [x] 对 `/api/mega/bot/v1/docs/[id]` 发送 `DELETE` 返回 `405`
- [x] （ER-06 强制门，不计入 AC 上限）更新 `docs/implementation/bot-delegated-api.md` 登记 `POST /docs` 与 `GET /docs/[id]` 契约及版本列字段

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/bot-api-docs-create-read.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖同事务建文档+绑定、回滚、读取版本列、越权 `403` 与 `DELETE` `405`）
- [x] `bash scripts/check-docs-links.sh`（确认文档链接有效）

**Full-suite trigger:** none

**Dependencies:** `BOT-45`

**Deliverables:** N/A

**Implementation write set:** `apps/web/app/api/mega/bot/v1/docs/route.ts`、`apps/web/app/api/mega/bot/v1/docs/[id]/route.ts`、`apps/web/tests/contract/bot-api-docs-create-read.spec.ts`、`docs/implementation/bot-delegated-api.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/web/app/api/mega/bot/v1/docs/route.ts`, `apps/web/app/api/mega/bot/v1/docs/[id]/route.ts`, `apps/web/tests/contract/bot-api-docs-create-read.spec.ts`, `docs/implementation/bot-delegated-api.md`

**Docs and compatibility impact:** 同步 `docs/implementation/bot-delegated-api.md`；兼容影响：纯新增 Bot 文档建/读路由

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 遵循 `effective_access = delegator_acl ∩ grant ∩ bot`，严格禁止删除

**Performance budget:** 单事务建文档并登记资源，零孤儿记录

**Estimated scope:** `M`（2 个目录落点：`apps/web/app/api/mega/bot/v1/docs`, `apps/web/app/api/mega/bot/v1/docs/[id]`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=Bot 文档新建与读取 API（POST /docs 与 GET /docs/[id]）; recovery=单提交 revert; complete=yes; self-contained=yes; AC=7/8; VER=2/8; landing=2; prod-files=2; scope=M; deps=BOT-45; writeset=序列化于 BOT-45; release=REL-BOT-01 plan child; split-from=N/A（拆出 BOT-23）; exception=N/A`

---

### Task BOT-38: 复用 `collab/internal-bridge.ts` 实现 `room-lock-client` 写锁桥接

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`room-lock-client.test.ts` 6/6 + `internal-bridge.test.ts` 22/22 + `@megaui/engine` typecheck/lint/depcruise 全绿）

**Description:** 遵循 `GC-02` 单一事实源，在既有 `packages/engine/src/services/collab/internal-bridge.ts` 扩展通用 JSON 传输方法 `postInternalJson`，并基于其实现 `room-lock-client.ts`（`acquireRoomLock`、`verifyRoomLock`［透传 `minRemainingMs`］与 `releaseRoomLock`［透传 `committedBotWriteEpoch`］；对已配置但不可达的 `collab-server` 严格 fail-closed）。

**Out of scope:**
- `PUT /api/mega/bot/v1/docs/[id]` HTTP 路由编排（由 `BOT-23` 承接）
- 修改既有 `appendCollectionChild`/`bumpCollectionRevision` 最佳努力语义

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `packages/engine/src/services/collab/internal-bridge.ts:175-277` 已提供带 Bearer 鉴权与超时的 `postInternal` 事实源 | `packages/engine/src/services/collab/internal-bridge.ts:175-277` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-11` 已本地签名提交 `123094b`。）

- [x] `internal-bridge.ts` 新增 `postInternalJson<T>` 复用既有 Bearer 头与超时控制且既有 `postInternal` 零回归
- [x] `acquireRoomLock(docId, ttlMs)` 调用 `/internal/room-lock/acquire`（超时 `1500ms`、不重试 `409`）成功返回 `{ acquired: true, leaseId, expiresAt }`
- [x] `acquireRoomLock` 透传 `409 DOC_ACTIVE_COLLAB_SESSION` 与 `409 DOC_WRITE_LOCKED` 错误码
- [x] `acquireRoomLock` 在 `collab-server` 已配置但不可达/超时/`5xx` 时 fail-closed 返回锁定失败
- [x] `verifyRoomLock(docId, leaseId, minRemainingMs)` 仅当 `valid === true` 且 `remainingMs >= minRemainingMs` 时返回 `true`（超时 `1500ms`、单次不重试）
- [x] `releaseRoomLock(docId, leaseId, committedBotWriteEpoch?)` 调用 `/internal/room-lock/release` 透传新分代
- [x] 全部写锁请求日志与错误消息零泄露 `MEGA_COLLAB_INTERNAL_TOKEN`

**Verification:**

- [x] `pnpm vitest run packages/engine/src/services/collab/room-lock-client.test.ts --reporter=verbose`（新增 `(new)` 单测覆盖 `acquire` 成功/`409`/故障 fail-closed、`verify` 余量判定、`release` 透传与 `postInternal` 回归）
- [x] `pnpm turbo run typecheck --filter=@megaui/engine`（确认桥接类型零报错）

**Full-suite trigger:** none

**Dependencies:** `BOT-11`

**Deliverables:** N/A

**Implementation write set:** `packages/engine/src/services/collab/internal-bridge.ts`、`packages/engine/src/services/collab/room-lock-client.ts`、`packages/engine/src/services/collab/room-lock-client.test.ts`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `packages/engine/src/services/collab/internal-bridge.ts`, `packages/engine/src/services/collab/room-lock-client.ts`, `packages/engine/src/services/collab/room-lock-client.test.ts`

**Docs and compatibility impact:** `N/A`（内部引擎桥接，遵循 GC-02 复用单一事实源）

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 已配置 `collab-server` 不可达时严格 fail-closed

**Performance budget:** 有界超时 `1500ms`，写锁校验不触发多轮退避阻塞 PG 事务

**Estimated scope:** `M`（1 个目录落点：`packages/engine/src/services/collab`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=复用 collab/internal-bridge.ts 实现 room-lock-client 写锁桥接; recovery=单提交 revert; complete=yes; self-contained=yes; AC=7/8; VER=2/8; landing=1; prod-files=2; scope=M; deps=BOT-11; writeset=序列化于 BOT-11; release=REL-BOT-01 plan child; split-from=BOT-23; exception=N/A`

---

### Task BOT-23: Bot 文档编辑 API（`PUT /docs/[id]` + 必填 `expectedBodyRevision` + 强制版本快照）

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`CI=true bot-api-docs-edit.spec.ts` 1/1 + `check-docs-links.sh` + `@megaui/web` typecheck/lint/depcruise 全绿）

**Description:** 交付 `PUT /api/mega/bot/v1/docs/[id]`：强制调用方提供正整数 `expectedBodyRevision`（省略返 `400`），经 `BOT-38` 获取 `collab-server` 写锁（活跃人类在线返 `409 DOC_ACTIVE_COLLAB_SESSION`），在 PG `FOR UPDATE` 事务内执行 `beforeCommit` `verifyRoomLock(1500)`、`deadlineAt`（2500ms）与 `BOT-29` `expectedBodyRevision` 原子 CAS（更新正文、递增双列、强制落盘带 `actor_bot_id` 的 `mega_doc_versions` 快照），并在 `finally` 释放锁时传入 `committedBotWriteEpoch`。

**Out of scope:**
- Bot 以 Yjs 协作者同屏共编（已登记 `DEFER-BOT-01`）
- Markdown 双向转换导入（已登记 `DEFER-BOT-02`）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `BOT-29`/`BOT-45` 已交付 PG 双列 CAS、超时/`beforeCommit` 围栏与强制版本快照，`BOT-38` 已交付 `room-lock-client.ts`，`BOT-11` 已交付 `GET /docs/[id]` | `packages/engine/src/services/docs/docs.ts`；`packages/engine/src/services/collab/room-lock-client.ts` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-38` 已本地签名提交 `b3abdbd`。）

- [x] `PUT /api/mega/bot/v1/docs/[id]` 对缺失或非法 `expectedBodyRevision` 返回 `400`
- [x] `PUT /api/mega/bot/v1/docs/[id]` 缺少 `docs:write`、委托人文档写权限或 Grant 资源权限时返回 `403`
- [x] `PUT /api/mega/bot/v1/docs/[id]` 遇活跃人类协作会话时返回 `409 DOC_ACTIVE_COLLAB_SESSION` 且数据库零修改
- [x] `PUT /api/mega/bot/v1/docs/[id]` 在 `beforeCommit` 校验 `verifyRoomLock(docId, leaseId, 1500)` 失败或超 `deadlineAt` 时回滚返 `409 DOC_WRITE_LOCK_LOST`
- [x] `PUT /api/mega/bot/v1/docs/[id]` 当 `expectedBodyRevision` 过期时回滚返回 `409 DOC_REVISION_CONFLICT`
- [x] `PUT /api/mega/bot/v1/docs/[id]` 成功与失败路径均在 `finally` 调用 `releaseRoomLock`（成功时传新 `committedBotWriteEpoch`）
- [x] `PUT /api/mega/bot/v1/docs/[id]` 成功返回 `200`（含更新后的 `bodyRevision`、`botWriteEpoch`、`actorBotId`）
- [x] `PUT /api/mega/bot/v1/docs/[id]` 即使调用方省略 `summary` 也强制落盘带 `actorBotId` 的 `mega_doc_versions` 记录
- [x] （ER-06 强制门，不计入 AC 上限）更新 `docs/implementation/bot-delegated-api.md` 登记 `PUT /docs/[id]` 必填 `expectedBodyRevision`、双层围栏与强制版本快照

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/bot-api-docs-edit.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖缺 `expectedBodyRevision` `400`、活跃房间 `409`、`verify` 失败回滚、并发人类抢写 `409`、强制版本快照与 `finally` 释放）
- [x] `bash scripts/check-docs-links.sh`（确认文档链接有效）

**Full-suite trigger:** none

**Dependencies:** `BOT-38`

**Deliverables:** N/A

**Implementation write set:** `apps/web/app/api/mega/bot/v1/docs/[id]/route.ts`、`apps/web/tests/contract/bot-api-docs-edit.spec.ts`、`docs/implementation/bot-delegated-api.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/web/app/api/mega/bot/v1/docs/[id]/route.ts`, `apps/web/tests/contract/bot-api-docs-edit.spec.ts`, `docs/implementation/bot-delegated-api.md`

**Docs and compatibility impact:** 同步 `docs/implementation/bot-delegated-api.md`；兼容影响：纯新增 Bot 文档编辑端点

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 即使发生进程暂停、租约过期或 `collab-server` 重启，PG 双列 CAS 与分代房间仍绝对阻止静默覆盖

**Performance budget:** 单文档 `FOR UPDATE` 行锁 + 单次 `verify` HTTP 校验

**Estimated scope:** `M`（1 个目录落点：`apps/web/app/api/mega/bot/v1/docs/[id]`；1 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=Bot 文档编辑 API（PUT /docs/[id] + 必填 expectedBodyRevision + 强制版本快照）; recovery=单提交 revert; complete=yes; self-contained=yes; AC=8/8; VER=2/8; landing=1; prod-files=1; scope=M; deps=BOT-38; writeset=序列化于 BOT-38; release=REL-BOT-01 plan child; split-from=BOT-11（拆出 BOT-38）; exception=N/A`

---

### Task BOT-12: Bot Channels 新建 API（同事务 `members.createChannel`、仅 `public`/`private`、禁 `dm`）

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`CI=true bot-api-channels-create.spec.ts` 1/1 + `check-docs-links.sh` + `@megaui/engine` & `@megaui/web` typecheck/lint/depcruise 全绿）

**Description:** 为 `packages/engine/src/services/members.ts::createChannel` 增加可选外部 Drizzle 事务 `tx` 参数，交付 `POST /api/mega/bot/v1/channels`：校验 `channels:write`、限定 `public`/`private`（硬禁 `dm` 返 `403 BOT_DM_FORBIDDEN`），并在单一 PG 事务内建频道且调用 `registerGrantResource(tx)` 绑定到当前 Grant（频道发言已拆出至 `BOT-24`）。

**Out of scope:**
- Bot 向频道发言 `POST /api/mega/bot/v1/channels/[id]/messages`（已拆出至 `BOT-24`）
- Bot 创建或读写私信 `dm`（首期永久禁止）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `packages/engine/src/services/members.ts:330-366` 当前在 `createChannel` 内自开事务，需支持可选外部 `tx` | `packages/engine/src/services/members.ts:330-366` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-23` 已本地签名提交 `3ea955c`。）

- [x] `members.ts::createChannel` 支持可选外部 `tx` 并在未传 `tx` 时保持既有独立事务行为零回归
- [x] `POST /api/mega/bot/v1/channels` 要求 `channels:write` 作用域（纯/混合 Grant 空路径均可调用）
- [x] `POST /api/mega/bot/v1/channels` 放行创建 `type = "public"` 或 `type = "private"` 频道
- [x] `POST /api/mega/bot/v1/channels` 对 `type = "dm"` 返回 `403 BOT_DM_FORBIDDEN`
- [x] `POST /api/mega/bot/v1/channels` 在单一 PG 事务内创建频道并写入 `mega_bot_grant_resources`（任一步失败整事务回滚）
- [x] `POST /api/mega/bot/v1/channels` 成功返回 `201` 及新建频道元数据（`createdBy === delegatorUserId`）
- [x] `POST /api/mega/bot/v1/channels` 缺少 `channels:write` 作用域时返回 `403 BOT_SCOPE_DENIED`
- [x] （ER-06 强制门，不计入 AC 上限）更新 `docs/implementation/bot-delegated-api.md` 登记 `POST /channels` 契约与禁止 `dm` 规则

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/bot-api-channels-create.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖 `public`/`private`、`dm` `403`、同事务回滚与作用域拒绝）
- [x] `bash scripts/check-docs-links.sh`（确认文档链接有效）

**Full-suite trigger:** none

**Dependencies:** `BOT-23`

**Deliverables:** N/A

**Implementation write set:** `packages/engine/src/services/chat/members.ts`、`apps/web/app/api/mega/bot/v1/channels/route.ts`、`apps/web/tests/contract/bot-api-channels-create.spec.ts`、`docs/implementation/bot-delegated-api.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `packages/engine/src/services/chat/members.ts`, `apps/web/app/api/mega/bot/v1/channels/route.ts`, `apps/web/tests/contract/bot-api-channels-create.spec.ts`, `docs/implementation/bot-delegated-api.md`

**Docs and compatibility impact:** 同步 `docs/implementation/bot-delegated-api.md`；兼容影响：纯新增 Bot 建频道端点，人类建频道零变化

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 硬禁 `dm` 频道，委托人自动为频道创建者

**Performance budget:** 单事务建频道 + 成员 + Grant 资源绑定

**Estimated scope:** `M`（2 个目录落点：`apps/web/app/api/mega/bot/v1/channels`, `packages/engine/src/services/chat`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=Bot Channels 新建 API（同事务 members.createChannel、仅 public/private、禁 dm）; recovery=单提交 revert; complete=yes; self-contained=yes; AC=7/8; VER=2/8; landing=2; prod-files=2; scope=M; deps=BOT-23; writeset=序列化于 BOT-23; release=REL-BOT-01 plan child; split-from=N/A（拆出 BOT-24）; exception=N/A`

---

### Task BOT-24: Bot Channels 发言 API（`actor_bot_id` 持久化、禁 `dm` 与 `appendCollectionChild` 实时提示）

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`CI=true bot-api-channels-messages.spec.ts` 1/1 + `check-docs-links.sh` + `@megaui/engine` & `@megaui/web` typecheck/lint/depcruise 全绿）

**Description:** 扩展 `@megaui/engine` Chat 消息写入接受可选 `actorBotId` 持久化至 `mega_messages.actor_bot_id`，交付 `POST /api/mega/bot/v1/channels/[id]/messages`：核验 `channels:write`、Grant 资源集、委托人频道成员资格与非 `dm` 频道，落库后最佳努力调用既有 `collabInternalBridge.appendCollectionChild` 推送实时提示。

**Out of scope:**
- Bot 创建频道（已由 `BOT-12` 完成）
- 前端双主体归因徽标展示（由 `BOT-13`/`BOT-18`/`BOT-14`/`BOT-39` 承接）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `packages/engine/src/services/chat/messages.ts` 负责消息落库，`internal-bridge.ts:257` 已提供 `appendCollectionChild` | `packages/engine/src/services/chat/messages.ts`；`packages/engine/src/services/collab/internal-bridge.ts:257` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-12` 已本地签名提交 `7e251ab`。）

- [x] `messages.ts` 与 `chat.ts` 发消息支持可选 `actorBotId` 写入 `mega_messages.actor_bot_id`（人类发消息保持 `NULL`）
- [x] `POST /api/mega/bot/v1/channels/[id]/messages` 缺少 `channels:write` 时返回 `403 BOT_SCOPE_DENIED`
- [x] `POST /api/mega/bot/v1/channels/[id]/messages` 对 `dm` 频道返回 `403 BOT_DM_FORBIDDEN`
- [x] `POST /api/mega/bot/v1/channels/[id]/messages` 对不在 Grant 资源集（且非本 Grant 新建）的频道返回 `403`
- [x] `POST /api/mega/bot/v1/channels/[id]/messages` 对委托人非成员的私有频道返回 `403`
- [x] `POST /api/mega/bot/v1/channels/[id]/messages` 成功返回 `201`（含 `authorId = delegatorUserId` 与 `actorBotId = bot.id`）
- [x] 消息落库后调用 `appendCollectionChild` 最佳努力推送实时提示（桥接失败不回滚已落库消息）
- [x] （ER-06 强制门，不计入 AC 上限）更新 `docs/implementation/bot-delegated-api.md` 登记 `POST /channels/[id]/messages` 契约与实时提示行为

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/bot-api-channels-messages.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖 `actorBotId` 持久化、`dm` `403`、未授权频道 `403`、非成员 `403` 与实时提示）
- [x] `bash scripts/check-docs-links.sh`（确认文档链接有效）

**Full-suite trigger:** none

**Dependencies:** `BOT-12`

**Deliverables:** N/A

**Implementation write set:** `packages/engine/src/services/chat/types.ts`、`packages/engine/src/services/chat/messages.ts`、`packages/engine/src/services/chat/chat.ts`、`apps/web/app/api/mega/bot/v1/channels/[id]/messages/route.ts`、`apps/web/tests/contract/bot-api-channels-messages.spec.ts`、`docs/implementation/bot-delegated-api.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `packages/engine/src/services/chat/types.ts`, `packages/engine/src/services/chat/messages.ts`, `packages/engine/src/services/chat/chat.ts`, `apps/web/app/api/mega/bot/v1/channels/[id]/messages/route.ts`, `apps/web/tests/contract/bot-api-channels-messages.spec.ts`, `docs/implementation/bot-delegated-api.md`

**Docs and compatibility impact:** 同步 `docs/implementation/bot-delegated-api.md`；兼容影响：存量人类频道发言零变化

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 三重门禁：委托人频道成员资格 + Grant 资源集 + 非 `dm`

**Performance budget:** 单行消息写入 + 最佳努力异步提示

**Estimated scope:** `M`（2 个目录落点：`apps/web/app/api/mega/bot/v1/channels/[id]/messages`, `packages/engine/src/services/chat`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=Bot Channels 发言 API（actor_bot_id 持久化、禁 dm 与 appendCollectionChild 实时提示）; recovery=单提交 revert; complete=yes; self-contained=yes; AC=7/8; VER=2/8; landing=2; prod-files=4; scope=M; deps=BOT-12; writeset=序列化于 BOT-12; release=REL-BOT-01 plan child; split-from=BOT-12; exception=N/A`

---

### Task BOT-13: `@megaui/core` `BotAttribution` DTO 与 `@megaui/engine` 批量 `IN (...)` 投影

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`CI=true attribution.test.ts` 1/1 + 命中 `T-1` 全仓 `typecheck` 12/12 & `lint` + `depcruise` 25/25 全绿）

**Description:** 在 `@megaui/core` 定义可选只读投影 `BotAttribution = { id: string; slug: string; displayName: string }` 并挂接到 `Doc`/`DocVersion`/`Message` DTO，并在 `@megaui/engine` 读路径通过单次去重 `IN (...)` 批量查询 `mega_bots` 填充 `botAttribution`（严禁 N+1，已软停用 Bot 归因永不断链；UI 组件已拆出至 `BOT-18`）。

**Out of scope:**
- `@megaui/ui` `BotAttributionBadge` 与 `ChatMessage` 插槽（已拆出至 `BOT-18`）
- Docs/Channels 页面接线（由 `BOT-14`/`BOT-39` 承接）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `packages/core/src/types.ts` 为跨包 DTO 事实源，禁用 Bot 受 `BOT-31` 禁删触发器保护始终可关联查询 | `packages/core/src/types.ts`；`packages/engine/src/services/docs/docs.ts`；`packages/engine/src/services/chat/messages.ts` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-24` 已本地签名提交 `3f3d78b`。）

- [x] `@megaui/core` 导出 `BotAttribution` 并在 `Doc`/`DocVersion`/`Message` 增加可选 `botAttribution?: BotAttribution`
- [x] `docs.ts` 在 `getDoc`/`listDocs` 与文档版本列表读路径批量查询 `mega_bots` 填充 `botAttribution`
- [x] `messages.ts` 在频道消息列表读路径经单次 `IN (...)` 查询 `mega_bots` 填充 `botAttribution`（无 N+1）
- [x] 人类直接创建记录（`actor_bot_id IS NULL`）返回 `botAttribution: undefined` 且不触发额外 `mega_bots` 查询
- [x] 已软停用历史 Bot 的文档/版本/消息仍完整投影 `id`/`slug`/`displayName`
- [x] 既有 `Doc`/`Message` 字段名称与类型完全保持向后兼容

**Verification:**

- [x] `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run packages/engine/src/services/bots/attribution.test.ts --reporter=verbose`（新增 `(new)` 测试断言单次 `IN (...)` 查询计数、人类记录零查询与停用 Bot 归因保留）
- [x] `pnpm turbo run typecheck --filter=@megaui/core --filter=@megaui/engine`（确认核心与引擎 DTO 类型零报错）

**Full-suite trigger:** T-1: 修改 `packages/core/**`

**Dependencies:** `BOT-24`

**Deliverables:** N/A

**Implementation write set:** `packages/core/src/types.ts`、`packages/engine/src/services/docs/docs.ts`、`packages/engine/src/services/chat/messages.ts`、`packages/engine/src/services/bots/attribution.test.ts`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `packages/core/src/types.ts`, `packages/engine/src/services/docs/docs.ts`, `packages/engine/src/services/chat/messages.ts`, `packages/engine/src/services/bots/attribution.test.ts`

**Docs and compatibility impact:** `N/A`（可选 DTO 增量字段，向后兼容）

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 投影仅暴露公开 `id`/`slug`/`displayName`，绝不触碰密钥字段

**Performance budget:** 单次去重 `IN (...)` 查询消除 N+1；无 Bot 记录列表零额外 SQL

**Estimated scope:** `M`（3 个目录落点：`packages/core/src`, `packages/engine/src/services/chat`, `packages/engine/src/services/docs`；3 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=@megaui/core BotAttribution DTO 与 @megaui/engine 批量 IN (...) 投影; recovery=单提交 revert; complete=yes; self-contained=yes; AC=6/8; VER=2/8; landing=3; prod-files=3; scope=M; deps=BOT-24; writeset=序列化于 BOT-24; release=REL-BOT-01 plan child; split-from=N/A（拆出 BOT-18）; exception=N/A`

---

### Task BOT-18: `@megaui/ui` `BotAttributionBadge` 复合组件与 `ChatMessage` 归因插槽

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`bot-attribution-badge.test.tsx` 4/4 + `chat-message.test.tsx` 5/5 + `lint:deps` + `@megaui/ui` typecheck/lint 全绿）

**Description:** 在 `@megaui/ui` 新增无业务依赖的纯展示复合组件 `BotAttributionBadge`（全部文案经 props 传入以支持双语 i18n），并在既有 `ChatMessage`（`chat-message.tsx:33,53`）增加可选 `attribution` 插槽，不破坏既有调用方与依赖方向守卫。

**Out of scope:**
- Docs 页面接线（由 `BOT-14` 承接）与 Channels 页面接线及分组修正（由 `BOT-39` 承接）
- 在 `@megaui/ui` 内硬编码中文/英文业务文案或导入 `@megaui/engine`

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `packages/ui/src/composites/chat-message.tsx:33,53` 定义 `ChatMessageProps` 与头部渲染区域 | `packages/ui/src/composites/chat-message.tsx:33,53` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-13` 已本地签名提交 `ba2570e`。）

- [x] `@megaui/ui` 导出 `BotAttributionBadge`，渲染 Bot 显示名、`botTagLabel` 与委托人标签 `delegatedLabel`
- [x] `BotAttributionBadge` 提供可访问 `aria-label` 与稳定 `data-testid="bot-attribution-badge"`
- [x] `ChatMessage` 新增可选 `attribution?: React.ReactNode` prop 紧邻作者名称渲染
- [x] `ChatMessage` 在未传 `attribution` 时 DOM 结构与既有渲染完全一致
- [x] `packages/ui` 不导入 `@megaui/engine`/`@megaui/database` 且通过依赖方向守卫 `pnpm run lint:deps`

**Verification:**

- [x] `pnpm vitest run packages/ui/src/composites/bot-attribution-badge.test.tsx --reporter=verbose`（新增 `(new)` 单测覆盖徽标渲染、无障碍属性与 `ChatMessage` 有/无插槽回归）
- [x] `pnpm run lint:deps`（验证包依赖方向守卫退出码 0）
- [x] `pnpm turbo run typecheck --filter=@megaui/ui`（确认导出类型零报错）

**Full-suite trigger:** none

**Dependencies:** `BOT-13`

**Deliverables:** N/A

**Implementation write set:** `packages/ui/src/composites/bot-attribution-badge.tsx`、`packages/ui/src/composites/chat-message.tsx`、`packages/ui/src/composites/index.ts`、`packages/ui/src/index.ts`、`packages/ui/src/composites/bot-attribution-badge.test.tsx`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `packages/ui/src/composites/bot-attribution-badge.tsx`, `packages/ui/src/composites/chat-message.tsx`, `packages/ui/src/composites/index.ts`, `packages/ui/src/index.ts`, `packages/ui/src/composites/bot-attribution-badge.test.tsx`

**Docs and compatibility impact:** `N/A`（内部 UI 复合组件；页面接线随 `BOT-14`/`BOT-39` 同步）

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 纯文本安全转义渲染（防 Bot 名称 XSS）

**Performance budget:** 纯函数式轻量组件，无内部状态或副作用

**Estimated scope:** `M`（2 个目录落点：`packages/ui/src`, `packages/ui/src/composites`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=@megaui/ui BotAttributionBadge 复合组件与 ChatMessage 归因插槽; recovery=单提交 revert; complete=yes; self-contained=yes; AC=5/8; VER=3/8; landing=2; prod-files=4; scope=M; deps=BOT-13; writeset=序列化于 BOT-13; release=REL-BOT-01 plan child; split-from=BOT-13; exception=N/A`

---

### Task BOT-14: 文档前端双主体归因徽标接线、侧栏展示与 Docs 归因 E2E

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`doc-bot-attribution.test.tsx` 2/2 + `bot-keys.test.ts` 2/2 + 真实 Chromium `workspace-bot-docs.spec.ts` 1/1［5.1s］+ `check-docs-links.sh` + `@megaui/web` typecheck/lint/build 全绿）

**Description:** 将 `BOT-18` 的 `BotAttributionBadge` 接入文档详情页与侧栏元数据面板（展示文档最后修改 Bot 归因并在人类编辑重置 `actor_bot_id = NULL` 后自动隐藏，同时版本历史列表按 `version.botAttribution` 永久保留历史 Bot 归因），成对补齐双语 i18n 文案，交付 `workspace-bot-docs.spec.ts` Playwright E2E 并同步 `catalog` + `TEST-CATALOG.md`（频道侧接线已拆出至 `BOT-39`）。

**Out of scope:**
- 频道页面归因接线与消息分组修正（已拆出至 `BOT-39`）
- 版本恢复 `expectedBotWriteEpoch` 迁移（已由 `BOT-44` 完成）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `apps/web/app/[lang]/workspace/docs/[docId]/page.tsx` 与 `doc-meta-sidebar.tsx:28` 展示文档作者与版本元数据，`BOT-13` 已投影 `botAttribution` | `apps/web/app/[lang]/workspace/docs/[docId]/page.tsx`；`apps/web/app/[lang]/workspace/docs/components/doc-meta-sidebar.tsx:28` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-18` 已本地签名提交 `c3435ee`。）

- [x] `docs/[docId]/page.tsx` 将 `doc.botAttribution` 与委托人名称透传至 `DocMetaSidebar`
- [x] `DocMetaSidebar` 在 `doc.botAttribution` 存在时渲染 `BotAttributionBadge`
- [x] `DocMetaSidebar` 在人类保存文档重置 `actor_bot_id = NULL` 后隐藏当前文档 Bot 徽标
- [x] 版本历史项按 `version.botAttribution` 持续展示历史 Bot 写入归因（不因后续人类保存消失）
- [x] `zh-CN.ts` 与 `en.ts` 成对补齐文档双主体归因双语文案键并通过 `bot-keys.test.ts`
- [x] Playwright E2E `workspace-bot-docs.spec.ts` 端到端验证 Bot 建/改文档归因展示与人类再编辑后历史版本归因保留
- [x] （ER-06 强制门，不计入 AC 上限）新增 `apps/web/tests/e2e/catalog/workspace-bot-docs.md` 并同步更新 `apps/web/tests/e2e/TEST-CATALOG.md`

**Verification:**

- [x] `pnpm vitest run apps/web/tests/unit/doc-bot-attribution.test.tsx --reporter=verbose`（新增 `(new)` 单测覆盖当前 Bot 徽标、人类覆盖隐藏与历史版本保留）
- [x] `pnpm vitest run packages/i18n/src/bot-keys.test.ts --reporter=verbose`（验证双语键集对称）
- [x] `pnpm exec playwright test apps/web/tests/e2e/workspace-bot-docs.spec.ts`（新增 `(new)` Playwright E2E 全绿）
- [x] `bash scripts/check-docs-links.sh`（确认 E2E catalog 与 `TEST-CATALOG.md` 相对链接有效）

**Full-suite trigger:** none

**Dependencies:** `BOT-18`

**Deliverables:** N/A

**Implementation write set:** `apps/web/app/[lang]/workspace/docs/[docId]/page.tsx`、`apps/web/app/[lang]/workspace/docs/components/doc-meta-sidebar.tsx`、`packages/i18n/src/locales/zh-CN.ts`、`packages/i18n/src/locales/en.ts`、`apps/web/tests/unit/doc-bot-attribution.test.tsx`、`apps/web/tests/e2e/workspace-bot-docs.spec.ts`、`apps/web/tests/e2e/catalog/workspace-bot-docs.md`、`apps/web/tests/e2e/TEST-CATALOG.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/web/app/[lang]/workspace/docs/[docId]/page.tsx`, `apps/web/app/[lang]/workspace/docs/components/doc-meta-sidebar.tsx`, `packages/i18n/src/locales/zh-CN.ts`, `packages/i18n/src/locales/en.ts`, `apps/web/tests/unit/doc-bot-attribution.test.tsx`, `apps/web/tests/e2e/workspace-bot-docs.spec.ts`, `apps/web/tests/e2e/catalog/workspace-bot-docs.md`, `apps/web/tests/e2e/TEST-CATALOG.md`

**Docs and compatibility impact:** 新增 `apps/web/tests/e2e/catalog/workspace-bot-docs.md`，同步 `apps/web/tests/e2e/TEST-CATALOG.md`；兼容影响：人类手写文档视觉零变化

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 双主体透明展示 Bot 身份与委托人类身份，防止冒充人类直接编辑

**Performance budget:** 零额外网络请求，复用既有 `doc` 查询结果

**Estimated scope:** `M`（3 个目录落点：`apps/web/app/[lang]/workspace/docs/[docId]`, `apps/web/app/[lang]/workspace/docs/components`, `packages/i18n/src/locales`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=文档前端双主体归因徽标接线、侧栏展示与 Docs 归因 E2E; recovery=单提交 revert; complete=yes; self-contained=yes; AC=6/8; VER=4/8; landing=3; prod-files=4; scope=M; deps=BOT-18; writeset=序列化于 BOT-18; release=REL-BOT-01 plan child; split-from=N/A（拆出 BOT-39）; exception=N/A`

---

### Task BOT-39: 频道前端双主体归因徽标接线、消息分组修正与 Channels 归因 E2E

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：`channel-bot-attribution.test.tsx` 1/1 + `bot-keys.test.ts` 2/2 + 真实 Chromium `workspace-bot-channels.spec.ts` 1/1［4.5s］+ `check-docs-links.sh` + `@megaui/web` typecheck/lint/build 全绿；Phase 2 全部 26/26 完工）

**Description:** 将 `BOT-18` 的 `BotAttributionBadge` 接入频道消息流（`channels/[id]/page.tsx` 与 `message-list.tsx`），并在 `message-list.tsx:96`（当前为 `Boolean(prev && prev.author.id === message.author.id)`）的相邻同作者折叠判定中纳入 `botAttribution?.id ?? null` 比较，确保人类消息与同委托人 Bot 消息或不同 Bot 消息绝不误折叠；成对补齐双语 i18n 文案，交付 `workspace-bot-channels.spec.ts` Playwright E2E 并同步 `catalog` + `TEST-CATALOG.md`。

**Out of scope:**
- 文档页面归因接线（已由 `BOT-14` 完成）
- 私信 `dm` 通道归因（首期禁止 Bot 访问 `dm`）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `apps/web/app/[lang]/workspace/channels/components/message-list.tsx:96` 当前按 `prev.author.id === message.author.id` 折叠连续消息（无时间差条件），须追加 `(prev.botAttribution?.id ?? null) === (message.botAttribution?.id ?? null)` | `apps/web/app/[lang]/workspace/channels/components/message-list.tsx:96`；`apps/web/app/[lang]/workspace/channels/[id]/page.tsx` |

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-14` 已本地签名提交 `ccb31fb`。）

- [x] `channels/[id]/page.tsx` 与 `message-list.tsx` 对含 `botAttribution` 的消息经 `ChatMessage` `attribution` 插槽渲染 `BotAttributionBadge`
- [x] `message-list.tsx:96` 相邻消息折叠判定同时比对 `author.id` 与 `botAttribution?.id ?? null`（人类消息与同委托人 Bot 消息不折叠）
- [x] 同委托人不同 Bot 的相邻消息不折叠到同一组
- [x] 人类直接发言消息（`botAttribution === undefined`）保持既有折叠行为与视觉零变化
- [x] `zh-CN.ts` 与 `en.ts` 成对补齐频道双主体归因文案键并通过 `bot-keys.test.ts`
- [x] Playwright E2E `workspace-bot-channels.spec.ts` 端到端验证 Bot 新建频道并紧随委托人发言时双主体徽标完整展示且不误折叠
- [x] （ER-06 强制门，不计入 AC 上限）新增 `apps/web/tests/e2e/catalog/workspace-bot-channels.md` 并同步更新 `apps/web/tests/e2e/TEST-CATALOG.md`

**Verification:**

- [x] `pnpm vitest run apps/web/tests/unit/channel-bot-attribution.test.tsx --reporter=verbose`（新增 `(new)` 单测覆盖徽标插槽与三种相邻分组不折叠）
- [x] `pnpm vitest run packages/i18n/src/bot-keys.test.ts --reporter=verbose`（验证双语键集对称）
- [x] `pnpm exec playwright test apps/web/tests/e2e/workspace-bot-channels.spec.ts`（新增 `(new)` Playwright E2E 全绿）
- [x] `bash scripts/check-docs-links.sh`（确认 E2E catalog 与 `TEST-CATALOG.md` 相对链接有效）

**Full-suite trigger:** none

**Dependencies:** `BOT-14`

**Deliverables:** N/A

**Implementation write set:** `apps/web/app/[lang]/workspace/channels/[id]/page.tsx`、`apps/web/app/[lang]/workspace/channels/components/message-list.tsx`、`packages/i18n/src/locales/zh-CN.ts`、`packages/i18n/src/locales/en.ts`、`apps/web/tests/unit/channel-bot-attribution.test.tsx`、`apps/web/tests/e2e/workspace-bot-channels.spec.ts`、`apps/web/tests/e2e/catalog/workspace-bot-channels.md`、`apps/web/tests/e2e/TEST-CATALOG.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `apps/web/app/[lang]/workspace/channels/[id]/page.tsx`, `apps/web/app/[lang]/workspace/channels/components/message-list.tsx`, `packages/i18n/src/locales/zh-CN.ts`, `packages/i18n/src/locales/en.ts`, `apps/web/tests/unit/channel-bot-attribution.test.tsx`, `apps/web/tests/e2e/workspace-bot-channels.spec.ts`, `apps/web/tests/e2e/catalog/workspace-bot-channels.md`, `apps/web/tests/e2e/TEST-CATALOG.md`

**Docs and compatibility impact:** 新增 `apps/web/tests/e2e/catalog/workspace-bot-channels.md`，同步 `apps/web/tests/e2e/TEST-CATALOG.md`；兼容影响：人类纯聊天消息分组与视觉零变化

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 杜绝同委托人消息折叠掩盖 Bot 发言身份

**Performance budget:** 分组比较仅增 O(1) 字符串相等判断

**Estimated scope:** `M`（3 个目录落点：`apps/web/app/[lang]/workspace/channels/[id]`, `apps/web/app/[lang]/workspace/channels/components`, `packages/i18n/src/locales`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-BOT-01`

**C/D coverage from:** `BOT-16`

**Granularity:** `type=implementation; axis=频道前端双主体归因徽标接线、消息分组修正与 Channels 归因 E2E; recovery=单提交 revert; complete=yes; self-contained=yes; AC=6/8; VER=4/8; landing=3; prod-files=4; scope=M; deps=BOT-14; writeset=序列化于 BOT-14; release=REL-BOT-01 plan child; split-from=BOT-14; exception=N/A`

---

### Phase 3: 7 表面兼容审计（no-code）、唯一双仓 `patch` 发布与终态收口

**目标:** 完成 `ADR-BOT-06` 7 表面书面兼容审计、`REL-BOT-01` 唯一双仓同版本 `patch` 发布（以 `../mega2/Cargo.toml` 为唯一权威版本面）及两仓 Docker D 后的终态收口与 `DEFER-ADM-02` 关闭。

**进入条件:**
- Phase 0..2 全部 41 张代码/迁移卡已推送 `main` 且 `ci.yml` 绿灯。

**退出条件:**
- `BOT-15`、`BOT-16`、`BOT-17` 全部 `done / complete`，两仓 `docker.yml` 全绿，`DEFER-ADM-02` 已在 `plan-status.md` 正式关闭。

---

### Task BOT-15: `ADR-BOT-06` 7 表面兼容审计与最终树逐文件迁移/契约/E2E 聚合验收

**Task type:** `audit`

**Lifecycle / Acceptance:** `done` / `complete`（G-12 本地不推送窗口：7 表面书面兼容审计全 `PASS` 判定 `patch`［`0.45.4 -> 0.45.5`］；20/20 最终树逐文件 VER + 全量 `CMD-01/02/03/05`［419 passed / 3674 passed / 0 failed］+ 7 项 `scripts/check-*.sh` 全绿；严格 no-code / no-config）

**Description:** 独立发版前兼容审计与最终树聚合验收卡（`Task type = audit`，严格 `no-code / no-config`，`Release boundary = no-release`，`C/D coverage from = self + BOT-16`）：在全部 41 张代码/迁移成员卡推送 `main` 并绿灯后，逐项出具 `ADR-BOT-06` 7 表面书面兼容审计结论，确认 `REL-BOT-01` 适用 `patch` 版本增量，并在最终树逐文件跑通 2 份数据库迁移/角色测试、13 份新增 HTTP 契约测试（含 `docs-save-epoch.spec.ts` 真实双人同 epoch 零 `409` 与旧载荷 `409` 实证）、4 份新增 Bot Playwright E2E 与 `workspace-docs-publish.spec.ts` 最终树真实服务端保存与发布 E2E（`:79-91` 执行 `unroute` 走真实 PostgreSQL 与 `BOT-40` 强校验，验证 `BOT-45`/`BOT-14` 之后最终树人类真实保存零回归；同时复核 `BOT-40` 强校验后全绿的 3 份迁移 E2E，并按 ER-04/ER-06 执行 `scripts/check-*.sh` 含 `check-docs-links.sh`）；按 `REL-BOT-01` 补记 `BOT-39` 推送门结果并提交纯文档记账（自身 `ci.yml` 推送门由 `BOT-16` 补记）。

**Out of scope:**
- 修改任何产品代码、测试代码、配置或版本号（严格遵守 `audit` 卡 no-code / no-config 门禁；版本发布由 `BOT-16` 独占）
- 关闭 `DEFER-ADM-02` 终态记账（由 `BOT-17` 在两仓 Docker D 全绿后执行）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `ADR-BOT-06` 定义 7 表面兼容性清单，`plan-template.md:228,257,402` 规定 `audit` 卡必须严格 no-code 且 G-12 随组 `no-release` 卡写 `C/D coverage from: self + BOT-16` | `docs/plan/plan-20261201-bot-admin-delegated-api.md`（ADR-BOT-06）；`docs/plan/plan-template.md:228,257,402` |

**`ADR-BOT-06` 7 表面书面兼容审计结论（`2026-12-06 03:46:57 UTC`，最终代码树 `5f64353`）：**

1. **表面 ①（4 张 Bot 表、禁删触发器、GC-15 运维授权规范与双版本列前滚迁移）：`PASS（patch）`** — `0033_bot_tables_and_doc_epochs.sql` 与 `0034_bot_delete_triggers.sql` 严格前滚无破坏性变更，新增列具备向后兼容默认值（`bot_write_epoch = 1`、`body_revision = 1`、`actor_bot_id = NULL`），4 表禁删/禁清空触发器零硬编码角色并成对同步 `docs/implementation/{feishu-login,system-admin}.md`；`migrate.test.ts` 32/32、`role-scope.test.ts` 71/71 全绿。
2. **表面 ②（`/[lang]/workspace/admin/bots` 与 `/api/mega/system-admin/bots/**`）：`PASS（patch）`** — 纯新增管理员子页与 BFF 处理器，复用 `requireSystemAdmin` 与零明文 `system_admin_audit`，对既有管理员页与 `HSG` `get-session` 隔离零回归（`system-admin-bots.spec.ts` 1/1、`system-admin-bot-tokens.spec.ts` 1/1、`workspace-admin-bots.spec.ts` 1/1）。
3. **表面 ③（设置页第 8 分区 `"bot-grants"` 与 `/api/mega/bot-grants/**`）：`PASS（patch）`** — 尾部追加第 8 分区，既有 7 个设置分区深链、顺序与校验零回归（`bot-grants.spec.ts` 1/1、`workspace-bot-grants.spec.ts` 1/1、`settings-section.test.ts` 2/2）。
4. **表面 ④（`/api/mega/bot/v1/**` 独立命名空间与 `MEGA2_BOT_ASSERTION_*` 懒读）：`PASS（patch）`** — 独立命名空间完全绕开 Better Auth `getSession`；`MEGA2_BOT_ASSERTION_SECRET`/`KID` 运行期懒读，未配置时零阻断构建与人类流量、仅 Bot 代理调 `mega2` 返 `503`（`bot-api-{auth,whoami,code,cls,traces}.spec.ts` 5/5 全绿，`check-env-placeholders.sh`/`check-env-comments.sh`/`check-secret-keys.sh` 全绿）。
5. **表面 ⑤（`Doc`/`DocVersion`/`ChatMessage` 可选 `botAttribution` 与视觉/分组兼容）：`PASS（patch）`** — 纯可选增量字段，既有字段零变化；单次去重 `IN (...)` 批量投影（纯人类记录 0 额外查询），人类手写文档与纯人类连续消息分组视觉零变化（`attribution.test.ts` 1/1、`workspace-bot-docs.spec.ts` 1/1、`workspace-bot-channels.spec.ts` 1/1）。
6. **表面 ⑥（双层文档防覆盖与 Expand → Migrate → Enforce 升级/回滚兼容）：`PASS（patch）`** — 双人同 epoch 零 `409`（`docs-save-epoch.spec.ts` 1/1）；`doc-writer.tsx`、`use-doc-presence.ts`、`embed-live.tsx` 与版本恢复 `page.tsx` 全量迁至 `buildDocContainerRoomName`（epoch=1 保持 `container:doc:{docId}`）；强校验下 4 份真实服务端文档 E2E（含最终树 `workspace-docs-publish.spec.ts` 3/3）全绿；分代跃升强制以服务端正文初始化并转存只读恢复横幅；旧标签页缺字段命中既有 `409 MEGA_CONFLICT` 冲突刷新态且引擎层 `botWriteEpoch > 1` 兜底安全。
7. **表面 ⑦（跨仓 `../mega2` `SPB` 一致性）：`PASS（patch）`** — 60s HS256 `X-Mega-Service-Assertion`（4-scope 剥离）、Code 8 读 / CL 8 读 + 3 写 / Traces 9 读同形 `404` 及 `DEFER-BOT-04` 与 `../mega2` `v0.45.4`（`SPB-08` `b63e93389c66`）完全一致。
- **综合版本增量判定：** 全部 7 表面无任何破坏性接口、Schema、配置或视觉变更，`REL-BOT-01` 明确适用 **`patch` 增量（`0.45.4 -> 0.45.5`）**。同时核对根 `README.md` 与 `README.zh.md` 均不罗列内部路由明细（本计划全部说明已落盘至 `docs/implementation/*.md` 与 `docs/configuration.md`），无需改动。

**Acceptance criteria:**

（G-12 本地不推送窗口：前驱卡 `BOT-39` 已本地签名提交 `1fe063e`，并补齐 6 引擎新文件 `// megaui-only` provenance 头 `5f64353`。）

- [x] 出具 `ADR-BOT-06` 表面 ① 书面兼容审计（4 张 Bot 表、禁删触发器、`GC-15` 非 owner 运维授权规范与双版本列前滚迁移零破坏）
- [x] 出具 `ADR-BOT-06` 表面 ② 书面兼容审计（`/[lang]/workspace/admin/bots` 与 `/api/mega/system-admin/bots/**` 对既有管理员页与 `HSG` 隔离零回归）
- [x] 出具 `ADR-BOT-06` 表面 ③ 书面兼容审计（设置页第 8 分区 `"bot-grants"` 与 `/api/mega/bot-grants/**` 对既有 7 个设置分区深链零回归）
- [x] 出具 `ADR-BOT-06` 表面 ④ 书面兼容审计（`/api/mega/bot/v1/**` 独立命名空间与 `MEGA2_BOT_ASSERTION_*` 懒读在未启用 Bot 时对人类流量零影响）
- [x] 出具 `ADR-BOT-06` 表面 ⑤ 书面兼容审计（`Doc`/`DocVersion`/`Message` 可选 `botAttribution` 与双版本列完全向后兼容，人类视觉与消息分组零变化）
- [x] 出具 `ADR-BOT-06` 表面 ⑥ 书面兼容审计（双人协同零 `409`、全量分代房间迁移、强校验后 4 份真实服务端文档 E2E 零回归、分代重载草稿隔离、旧标签页缺字段收既有 `409 MEGA_CONFLICT` 命中冲突刷新态与 `BOT-29` `botWriteEpoch > 1` 回滚兜底）
- [x] 出具 `ADR-BOT-06` 表面 ⑦ 书面兼容审计（与 `../mega2` `SPB` 路由集、60s HS256 断言及 `DEFER-BOT-04` 一致）
- [x] 书面汇总 7 表面审计结论，明确判定 `REL-BOT-01` 适用 `patch` 版本增量
- [x] 最终树逐文件通过 2 份数据库迁移/角色测试、13 份新增 HTTP 契约套件、4 份新增 Bot E2E 与真实服务端 `workspace-docs-publish.spec.ts`（零跳过全绿）
- [x] 工作区保持严格 no-code / no-config（`libra status --short --branch` 仅含 3 份计划文档，且 `bash scripts/check-docs-links.sh` 退出码 0）

**Verification:**

- [x] `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose`
- [x] `CI=true pnpm vitest run packages/database/src/role-scope.test.ts --reporter=verbose`
- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-bots.spec.ts --reporter=verbose`
- [x] `CI=true pnpm vitest run apps/web/tests/contract/system-admin-bot-tokens.spec.ts --reporter=verbose`
- [x] `CI=true pnpm vitest run apps/web/tests/contract/bot-grants.spec.ts --reporter=verbose`
- [x] `CI=true pnpm vitest run apps/web/tests/contract/bot-api-auth.spec.ts --reporter=verbose`
- [x] `CI=true pnpm vitest run apps/web/tests/contract/bot-api-whoami.spec.ts --reporter=verbose`
- [x] `CI=true pnpm vitest run apps/web/tests/contract/bot-api-code.spec.ts --reporter=verbose`
- [x] `CI=true pnpm vitest run apps/web/tests/contract/bot-api-cls.spec.ts --reporter=verbose`
- [x] `CI=true pnpm vitest run apps/web/tests/contract/bot-api-traces.spec.ts --reporter=verbose`
- [x] `CI=true pnpm vitest run apps/web/tests/contract/docs-save-epoch.spec.ts --reporter=verbose`
- [x] `CI=true pnpm vitest run apps/web/tests/contract/bot-api-docs-create-read.spec.ts --reporter=verbose`
- [x] `CI=true pnpm vitest run apps/web/tests/contract/bot-api-docs-edit.spec.ts --reporter=verbose`
- [x] `CI=true pnpm vitest run apps/web/tests/contract/bot-api-channels-create.spec.ts --reporter=verbose`
- [x] `CI=true pnpm vitest run apps/web/tests/contract/bot-api-channels-messages.spec.ts --reporter=verbose`
- [x] `pnpm exec playwright test apps/web/tests/e2e/workspace-admin-bots.spec.ts`
- [x] `pnpm exec playwright test apps/web/tests/e2e/workspace-bot-grants.spec.ts`
- [x] `pnpm exec playwright test apps/web/tests/e2e/workspace-bot-docs.spec.ts`
- [x] `pnpm exec playwright test apps/web/tests/e2e/workspace-bot-channels.spec.ts`
- [x] `pnpm exec playwright test apps/web/tests/e2e/workspace-docs-publish.spec.ts`（最终树强校验下经 `:79-91` `unroute` 实测真实服务端保存与发布零回归；`check-docs-links.sh` 与全量 `scripts/check-*.sh` 随 ER-04 C 门与 `Full-suite trigger` 一并执行并写入「实施证据汇总」）

**Full-suite trigger:** T-5: 审计卡在发布前执行最终树全量回归复核（含 `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run` 与全量 `scripts/check-*.sh`）

**Dependencies:** `BOT-39`

**Deliverables:** `docs/plan/plan-20261201-bot-admin-delegated-api.md`（`ADR-BOT-06` 7 表面书面兼容审计结论）

**Implementation write set:** `docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `docs/plan/plan-20261201-bot-admin-delegated-api.md`, `docs/plan/plan-status.md`, `docs/plan/README.md`

**Docs and compatibility impact:** 产出 `ADR-BOT-06` 7 表面书面兼容结论供 `BOT-16` 消费；严格 no-code / no-config

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 集中复核双凭据、无会话 FSL-156、零明文审计与双层文档防覆盖安全不变式

**Performance budget:** 验证全量测试套件在标准超时预算内稳定通过且外部资源完整释放（ER-14）

**Estimated scope:** `S`（0 个生产目录落点 / 0 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `no-release`

**C/D coverage from:** `self + BOT-16`

**Granularity:** `type=audit; axis=ADR-BOT-06 7 表面兼容审计与最终树逐文件迁移/契约/E2E 聚合验收; recovery=单提交 revert; complete=yes; self-contained=yes; AC=10/20; VER=20/20; landing=0; prod-files=0; scope=S; deps=BOT-39; writeset=序列化于 BOT-39; release=no-release; split-from=BOT-16; exception=N/A`

---

### Task BOT-16: `REL-BOT-01` 唯一双仓 `patch` 发布与两仓 D 门验收

**Task type:** `release`

**Lifecycle / Acceptance:** `done` / `complete`（双仓 `v0.45.5` 发布与两仓 Docker D 全部 `success`：`megaui` `f418ea14c336` / `ci.yml` `47606302733` / tag `d8be49697237` / `docker.yml` `47635065333`；`mega2` `35079309c910` / `repository-gates.yml` `47611041768` / tag `7872d2c37de2` / `docker.yml` `47635082874`；完整证据见「实施证据汇总」）

**Description:** 在 `BOT-15` 7 表面兼容审计确认 `patch` 足够且 `BOT-15` 推送门 `ci.yml` 绿灯后，按 `ER-04` C 组 ⑦–⑨ 与 `ER-08` 严格顺序独占执行一次双仓同版本 `patch` 发布：先补记 `BOT-15` 推送门与 `megaui` 最终待提交树全量本地 C 门（`CMD-01`/`CMD-03`/`CMD-05` `CI=true`/`CMD-02`/`scripts/check-*.sh`）→ 精确签名提交并推送 `megaui` `origin/main` 等待 `ci.yml` / `quality` 为 `success` 并冻结 `MEGAUI_VERIFIED_SHA` → 进入 `../mega2` 递增唯一权威版本面 `../mega2/Cargo.toml` `version`（`patch + 1`）并由 Cargo 刷新 `../mega2/Cargo.lock`（不触碰 `megaui` `package.json`），在 `../mega2` 最终树跑通本地门、签名提交推送 `../mega2` `origin/main` 并等待 `repository-gates.yml` / `linux` 为 `success` 冻结 `MEGA2_VERIFIED_SHA` → `gh api` 预检两仓无同名 tag → 两仓本地创建标注 tag `v<version>` + Libra 解引用 → 依次推送两仓 tag、远端两步解引用核验、创建两仓人工 GitHub Release（禁止 `--generate-notes`）并等待两仓 `docker.yml`（`release-gate`/`build` amd64 & arm64/`docker`）全部 D 门绿灯（不可延期）。

**Out of scope:**
- 修改任何产品代码或修改 `megaui` 私有 monorepo `package.json` 版本号（按 `plan-template.md:287` ER-08 禁止）
- 7 表面兼容审计（已由 `BOT-15` 完成）
- 登记两仓 Docker D 绿灯后的终态收口与关闭 `DEFER-ADM-02`（由组外终态卡 `BOT-17` 执行）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `plan-template.md:265,287` ER-08 明确 `megaui` 根 `package.json`（`0.1.0`）无独立产品版本面，唯一权威产品版本面为 `../mega2/Cargo.toml` 的 `[package].version` | `docs/plan/plan-template.md:265,287`；`.github/workflows/docker.yml`；`../mega2/Cargo.toml` |

**Acceptance criteria:**

- [x] 开工补记前驱卡 `BOT-15` 推送 `main` 的 `ci.yml` / `quality` 绿灯结果并复核 `megaui` `package.json` 保持 `0.1.0` 未改动
- [x] `megaui` 最终记账提交在 `origin/main` 触发的 `.github/workflows/ci.yml` / `quality` 取得 `conclusion = "success"`
- [x] `../mega2/Cargo.toml`（唯一权威版本面）完成唯一一次 `patch + 1` 递增且 `../mega2/Cargo.lock` 由 Cargo 工具链刷新
- [x] `../mega2` 版本提交在 `origin/main` 触发的 `.github/workflows/repository-gates.yml` / `linux` 取得 `conclusion = "success"`
- [x] `gitmono-dev/megaui` 推送标注 tag `v<version>` 后远端两步 `gh api` 解引用目标 SHA 严格等于 `MEGAUI_VERIFIED_SHA`
- [x] `gitmono-dev/mega2` 推送标注 tag `v<version>` 后远端两步 `gh api` 解引用目标 SHA 严格等于 `MEGA2_VERIFIED_SHA`
- [x] `gitmono-dev/megaui` 已创建人工撰写的标准 GitHub Release `v<version>`（禁用 `--generate-notes`）
- [x] `gitmono-dev/mega2` 已创建人工撰写的标准 GitHub Release `v<version>`（禁用 `--generate-notes`）
- [x] `gitmono-dev/megaui` 在 `v<version>` 触发的 `.github/workflows/docker.yml` 全部 job 取得 `conclusion = "success"`（不可延期）
- [x] `gitmono-dev/mega2` 在 `v<version>` 触发的 `.github/workflows/docker.yml` 全部 job 取得 `conclusion = "success"`（不可延期）

**Verification:**

- [x] 记录 `megaui` 最终待提交树全量本地门摘要（`CMD-01`、`CMD-03`、`CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run --reporter=verbose`、`CMD-02`、`scripts/check-*.sh`）及 `package.json` 保持 `0.1.0` 核对
- [x] 记录 `../mega2/Cargo.toml`（`rg -n '^version' ../mega2/Cargo.toml`）`patch + 1` 与 `../mega2/Cargo.lock` 刷新及 `mega2` 本地门摘要
- [x] `gitmono-dev/megaui` `origin/main` `.github/workflows/ci.yml` `conclusion = "success"` run ID 核对记录
- [x] `gitmono-dev/mega2` `origin/main` `.github/workflows/repository-gates.yml` `conclusion = "success"` run ID 核对记录
- [x] `gitmono-dev/megaui` 推后远端标注 tag 两步解引用核对记录（严格等于 `MEGAUI_VERIFIED_SHA`）
- [x] `gitmono-dev/mega2` 推后远端标注 tag 两步解引用核对记录（严格等于 `MEGA2_VERIFIED_SHA`）
- [x] `gitmono-dev/megaui` 人工 GitHub Release `v<version>` URL 核对记录（非 `--generate-notes`）
- [x] `gitmono-dev/mega2` 人工 GitHub Release `v<version>` URL 核对记录（非 `--generate-notes`）
- [x] `gitmono-dev/megaui` `.github/workflows/docker.yml` `conclusion = "success"` run ID 核对记录（不可延期）
- [x] `gitmono-dev/mega2` `.github/workflows/docker.yml` `conclusion = "success"` run ID 核对记录（不可延期）

**Full-suite trigger:** T-2: `Release boundary = plan release point of REL-BOT-01`

**Dependencies:** `BOT-15`

**Deliverables:** N/A（唯一双仓 `patch` 版本发布与两仓人工 GitHub Release）

**Implementation write set:** `docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited（= `../mega2/Cargo.toml` `[package].version` 唯一权威产品版本面 + `../mega2/Cargo.lock` 由 Cargo 工具链刷新；按 ER-08，`megaui` 根 `package.json` 保持 `0.1.0` 不动）

**Files likely touched:** `docs/plan/plan-20261201-bot-admin-delegated-api.md`, `docs/plan/plan-status.md`, `docs/plan/README.md`

**Docs and compatibility impact:** `N/A`（全部技术与 E2E 文档已在前驱卡同步；本卡仅撰写双仓人工 Release note）

**Rollback mode:** `immutable-release`

**Migration and rollback:** 已推提交、tag、Release 与镜像不可撤回；发现缺陷按 ER-10 前滚新 `patch` 版本修复；数据库前滚迁移兼容旧版读取

**Security and privacy:** 执行 ER-07 `gpgsig` + `Signed-off-by` 双校验与两步 tag 解引用防篡改

**Performance budget:** N/A

**Estimated scope:** `M`（0 个生产目录落点 / 0 个生产文件）

**Version increment:** `patch`

**Release boundary:** `plan release point of REL-BOT-01`

**C/D coverage from:** `self`

**Granularity:** `type=release; axis=REL-BOT-01 唯一双仓 patch 发布与两仓 D 门验收; recovery=仅前滚新版本（immutable-release）; complete=yes; self-contained=yes; AC=10/12; VER=10/12; landing=0; prod-files=0; scope=M; deps=BOT-15; writeset=序列化于 BOT-15; release=REL-BOT-01 plan point; split-from=N/A（拆出 BOT-15）; exception=N/A`

---

### Task BOT-17: 组外终态证据、`DEFER-ADM-02` 关闭与状态收口（无版本）

**Task type:** `release`

**Lifecycle / Acceptance:** `done` / `complete`（`2026-12-06 10:08:00 UTC`：精确 3 文件纯文档终态收口，关闭 `DEFER-ADM-02` 与 `DEP-BOT-01..04`，两仓版本面零改动；本卡自身推送触发的 `ci.yml` / `quality` 按终止链末端提交例外留待 [`plan-status.md`](plan-status.md) 下一次例行同步补记）

**Description:** 在 `BOT-16` 两仓全部远端 D 门绿灯后，登记完整发布与 D 门证据，将全部 43 张前驱卡推进为 `done / complete`，在 `plan-status.md` §5.0正式关闭 `DEFER-ADM-02`、§6 收口 `DEP-BOT-01..04` 并同步 `README.md`，核对 `../mega2/Cargo.toml` 版本面未再改动且暂存集精确等于 3 份计划文档后提交推送 `main`（不递增版本，自身 `ci.yml` 按终止链末端提交例外由下一次例行同步补记）。

**Out of scope:**
- 修改任何业务代码、迁移 SQL、配置或 `../mega2/Cargo.toml` 版本面
- 触发第二次发布或创建 tag

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `plan-template.md:266,402` G-12 要求唯一 Docker D 后由组外终态仅证据收口 `release` 卡收口；`plan-status.md:{171}` 登记 `DEFER-ADM-02` | `docs/plan/plan-template.md:266,402`；`docs/plan/plan-status.md:{171}` |

**Acceptance criteria:**

- [x] 本计划「实施证据汇总」`BOT-16` 行完整登记 `gitmono-dev/megaui` 发布证据（版本、SHA、tag 解引用、Release URL、`ci.yml` 与 `docker.yml` run ID）
- [x] 本计划「实施证据汇总」`BOT-16` 行完整登记 `gitmono-dev/mega2` 配对发布证据（版本、SHA、tag 解引用、Release URL、`repository-gates.yml` 与 `docker.yml` run ID）
- [x] 全部 43 张活动前驱卡（`BOT-01..BOT-16`、`BOT-18..BOT-24`、`BOT-26..BOT-45`；原 `BOT-25` 已并回 `BOT-01` 退役）的 `Lifecycle / Acceptance` 均推进为 `done / complete`
- [x] `docs/plan/plan-status.md` 同步本计划终态为 `已收口`（注明 `BOT-17` 自身 `ci.yml` 按终止链例外留待下一次例行同步补记）
- [x] `docs/plan/plan-status.md` §5.0 正式标记 `DEFER-ADM-02` 已收口关闭（附最终版本号与提交 SHA）
- [x] `docs/plan/plan-status.md` §6 收口 `DEP-BOT-01..04` 状态
- [x] `docs/plan/README.md` 同步本计划终态为 `已收口`
- [x] 本次提交暂存集精确等于预期 3 个计划文档（`docs/plan/README.md`、`docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`）
- [x] 两仓权威版本面（`../mega2/Cargo.toml` / `../mega2/Cargo.lock`）及 `megaui` `package.json` 均无未预期变更（`Version increment = N/A`）

**Verification:**

- [x] 精确 3 文件暂存集守卫（校验 `libra diff --cached --name-only | sort` 严格等于 3 个计划文档文件）
- [x] 版本面零变更守卫（核对 `../mega2` `libra status --short` 无 `Cargo.toml`/`Cargo.lock` 改动且 `megaui` `libra diff --cached -- package.json` 为空）
- [x] `bash scripts/check-docs-links.sh`（确认终态文档全部相对链接退出码 0）
- [x] 人工核对 3 份文档中版本/tag/Release/D run ID 相互一致
- [x] 人工核对 3 份文档新增记录无任何未脱敏凭据（零 `mbot_`/`mgrant_` 明文或密钥）

**Full-suite trigger:** T-2: `Task type = release`（推送前在最终树复核 `CMD-01`/`CMD-03`/`CMD-05`(`CI=true`)/`CMD-02`/`scripts/check-*.sh`）

**Dependencies:** `BOT-16`

**Deliverables:** `docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Implementation write set:** `docs/plan/plan-20261201-bot-admin-delegated-api.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** `docs/plan/plan-20261201-bot-admin-delegated-api.md`, `docs/plan/plan-status.md`, `docs/plan/README.md`

**Docs and compatibility impact:** 同步 `plan-status.md`（关闭 `DEFER-ADM-02`）与 `README.md`；兼容影响：`N/A`

**Rollback mode:** `forward-only`

**Migration and rollback:** 终态记账前滚修正，不回退已推送历史

**Security and privacy:** 确认零未脱敏凭据落入计划文档

**Performance budget:** N/A

**Estimated scope:** `S`（0 个生产目录落点 / 0 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `independent`

**C/D coverage from:** `self`

**Granularity:** `type=release; axis=组外终态证据、DEFER-ADM-02 关闭与状态收口（无版本）; recovery=前滚修正（forward-only）; complete=yes; self-contained=yes; AC=9/12; VER=5/12; landing=0; prod-files=0; scope=S; deps=BOT-16; writeset=序列化于 BOT-16; release=independent; split-from=N/A; exception=N/A`

---

## 测试矩阵

| 类别 | 必须覆盖 | Target / command | 资源与清理 |
|---|---|---|---|
| 迁移与数据库角色 | 26 表 Schema、前滚 SQL 迁移、`ON DELETE` 约束、双版本列默认值、`BEFORE DELETE` 禁删触发器、GC-15 非 owner 运行角色防 `DELETE`/`DISABLE TRIGGER` | `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose`、`CI=true pnpm vitest run packages/database/src/role-scope.test.ts --reporter=verbose`、`pnpm vitest run packages/database/src/schema/mega/schema.test.ts --reporter=verbose` | 测试自建隔离 Docker PG，结束销毁（ER-14） |
| 单元（Core / UI / i18n / Web 组件） | 分代房间命名、`collab.tsx` 重试与分代停连、`doc-writer.tsx` 分代草稿隔离与 `409 MEGA_CONFLICT` 冲突刷新、`page.tsx` 版本恢复、`use-doc-presence.ts` & `embed-live.tsx`、`BotAttributionBadge`、后台/设置页/归因组件与双语 i18n 键集 | `pnpm vitest run <path> --reporter=verbose`（逐文件运行，零跳过） | 无外部资源 |
| 集成（DB / Engine） | Bot CRUD/停用级联、2 槽并发 Token、`issueBotGrant`/`verifyBotGrant` 动态交集、`saveDoc` 双列 CAS + 强制版本快照、`resolveEmbed` `botWriteEpoch`、`BotAttribution` 批量 `IN (...)` 投影 | `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run packages/engine/src/services/{bots,docs,collab}/*.test.ts --reporter=verbose` | 一次性隔离 PG，结束后销毁（ER-14） |
| 协作服集成 | 按 `docId` 写锁（`acquire`/`verify` 余量/`release` 驱逐）、`onAuthenticate` 双锁/旧分代拒门、`server.ts:131` `error.reason` 线协议透传、`reset` `409`/`force` | `pnpm vitest run apps/collab-server/tests/unit/room-lock.test.ts --reporter=verbose`、`pnpm vitest run apps/collab-server/src/rooms.test.ts --reporter=verbose`、`pnpm vitest run apps/collab-server/src/server.integration.test.ts --reporter=verbose` | 进程内测试 Hocuspocus 端口，`afterAll` 关闭释放（ER-14） |
| 契约（13 份新增） | 管理员 Bot/Token BFF、人类 Grant BFF、Bot 双凭据/无会话 FSL-156/`whoami` + `HSG` 隔离、Code 8 路由、CL 8 读 + 3 真实写、Traces 9 路由同形 `404`、人类 `/docs/:id/save` 缺省 `409 MEGA_CONFLICT`/非法值 `400`/过期 `409 MEGA_CONFLICT`/双人同 epoch 零 `409`、Bot Docs 建/读/改、Bot Channels 建/发言 | `CI=true pnpm vitest run apps/web/tests/contract/<spec> --reporter=verbose`（`BOT-15` 逐文件运行全部 13 份） | 测试隔离 PG 与 mock/bridge 夹具，成功与失败均清理（ER-14） |
| E2E（4 份新增 + 4 份强校验后真实服务端回归） | 管理员 Bots 后台与一次明文弹窗、设置页 Grant 签发与吊销、Docs 双主体归因、Channels 双主体归因与防误折叠；`workspace-docs-{comment-ime,inline-format,ordered-list,publish}.spec.ts` 强校验后真实服务端回归（全部修改/新增 E2E 同步对应 `catalog/*.md` 与 `TEST-CATALOG.md`；`BOT-15` 最终树实跑 `workspace-docs-publish.spec.ts`） | `pnpm exec playwright test apps/web/tests/e2e/<spec>` | 专属 owned Next/PG 进程与浏览器实例，结束销毁（ER-14） |
| 守卫与全量收口 | 依赖方向守卫、环境变量占位/注释/密钥守卫、文档链接守卫与全量 `CMD-01`/`CMD-02`/`CMD-03`/`CMD-05` | `pnpm run lint:deps`、`bash scripts/check-env-placeholders.sh env.example .env.test.example`、`bash scripts/check-env-comments.sh`、`bash scripts/check-secret-keys.sh`、`bash scripts/check-docs-links.sh`、`CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run` | 无残留进程与临时文件（ER-14） |

## 追溯表

| 任务 | 类型 / 规模 | 生产目录落点 | 文档动作 | 首要验证门 |
|---|---|---|---|---|
| `BOT-01` | `migration` / `M` | `packages/database/drizzle`、`packages/database/drizzle/meta`、`packages/database/src/schema/mega` | `N/A`（数据库结构原子扩展；GC-15 运维授权规范随 `BOT-31` 同步 `docs/implementation/{system-admin,feishu-login}.md`） | `pnpm vitest run packages/database/src/schema/mega/schema.test.ts --reporter=verbose`（断言 26 张表导出、双版本列与全部外键策略含用户外键 `RESTRICT`） |
| `BOT-31` | `migration` / `M` | `packages/database/drizzle`、`packages/database/drizzle/meta` | 同步 `docs/implementation/feishu-login.md` 与 `docs/implementation/system-admin.md`；兼容影响：仅约束新增 4 张 Bot 表物理删除/清空，既有表零变化 | `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose`（断言触发器迁移幂等应用且 4 表 `DELETE`/`TRUNCATE` 均按规被拒） |
| `BOT-02` | `implementation` / `M` | `packages/engine/src`、`packages/engine/src/services/bots` | `N/A`（纯新增内部引擎 API，无对外行为变化） | `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run packages/engine/src/services/bots/bots.test.ts --reporter=verbose`（新增 `(new)` DB 集成测试覆盖 `createBot`/`getBot`/`listBots` 正反向分支） |
| `BOT-32` | `implementation` / `M` | `packages/engine/src/services/bots` | `N/A`（内部引擎服务；管理面文档随 `BOT-04` 同步） | `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run packages/engine/src/services/bots/bots.test.ts --reporter=verbose`（断言 `updateBot`/`deactivateBot` 同事务级联/`reactivateBot` 不复活旧凭据） |
| `BOT-19` | `implementation` / `M` | `packages/engine/src/services/bots` | `N/A`（内部引擎服务；对外 Token 文档随 `BOT-27` 同步） | `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run packages/engine/src/services/bots/tokens.test.ts --reporter=verbose`（新增 `(new)` 测试覆盖并发 2 槽锁、单向哈希存储、`timingSafeEqual` 与零哈希泄露） |
| `BOT-03` | `implementation` / `M` | `packages/engine/src/services/bots` | `N/A`（内部引擎校验；用户与 API 文档随 `BOT-20`/`BOT-21` 同步） | `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run packages/engine/src/services/bots/grants.test.ts --reporter=verbose`（新增 `(new)` 测试覆盖 TTL、scope 子集、路径边界与纯 Docs/Channels 空路径校验） |
| `BOT-33` | `implementation` / `M` | `packages/engine/src/services/bots` | `N/A`（内部引擎服务） | `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run packages/engine/src/services/bots/grants.test.ts --reporter=verbose`（覆盖单向哈希存储、跨用户隔离列表与非所有者 `403`） |
| `BOT-26` | `implementation` / `M` | `packages/engine/src/services/bots` | `N/A`（内部运行时交集求值；对外错误码随 `BOT-21` 文档化） | `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run packages/engine/src/services/bots/grants.test.ts --reporter=verbose`（覆盖动态收紧交集、纯/混合 Grant 空路径分流与同事务资源登记回滚） |
| `BOT-04` | `implementation` / `M` | `apps/web/lib`、`apps/web/lib/adapter/handlers` | 同步 `docs/implementation/system-admin.md`；兼容影响：纯新增管理后台路由，既有管理员路由零变化 | `CI=true pnpm vitest run apps/web/tests/contract/system-admin-bots.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖 CRUD、停用/启用、审计写入与 `401`/`403`） |
| `BOT-27` | `implementation` / `M` | `apps/web/lib/adapter/handlers` | 同步 `docs/implementation/system-admin.md`；兼容影响：纯新增路由，存量零影响 | `CI=true pnpm vitest run apps/web/tests/contract/system-admin-bot-tokens.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖 2 槽轮换、`no-store`、审计零明文、`401`/`403`/`409`） |
| `BOT-05` | `implementation` / `M` | `apps/web/app/[lang]/workspace/admin`、`apps/web/app/[lang]/workspace/admin/bots`、`packages/i18n/src/locales` | `N/A`（UI 遵循既有管理后台规范；E2E 目录随 `BOT-34` 同步） | `pnpm vitest run apps/web/tests/unit/admin-bots-panel.test.tsx --reporter=verbose`（新增 `(new)` 组件单测覆盖列表、创建、编辑、软停用确认与启用交互） |
| `BOT-34` | `implementation` / `M` | `apps/web/app/[lang]/workspace/admin/bots`、`packages/i18n/src/locales` | 新增 `apps/web/tests/e2e/catalog/workspace-admin-bots.md`，同步 `apps/web/tests/e2e/TEST-CATALOG.md`；兼容影响：纯新增后台功能 | `pnpm vitest run apps/web/tests/unit/bot-token-once-dialog.test.tsx --reporter=verbose`（新增 `(new)` 单测覆盖关闭清内存与零 storage 落盘） |
| `BOT-06` | `implementation` / `M` | `apps/web/lib/adapter/handlers` | `N/A`（内部前端 BFF；实现说明随 `BOT-20` 同步 `docs/implementation/bot-delegated-api.md`） | `CI=true pnpm vitest run apps/web/tests/contract/bot-grants.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖签发 `no-store`、隔离列表、本人吊销、他人 `403`、未登录与 Bot 头 `401`、`400` 校验） |
| `BOT-20` | `implementation` / `M` | `apps/web/app/[lang]/workspace/settings`、`apps/web/app/[lang]/workspace/settings/components`、`packages/i18n/src/locales` | 新增 `docs/implementation/bot-delegated-api.md`；兼容影响：仅追加第 8 个设置分区，既有 7 个分区零回归 | `pnpm vitest run apps/web/tests/unit/bot-grants-section.test.tsx --reporter=verbose`（新增 `(new)` 单测覆盖第 8 分区路由、列表渲染与一键吊销） |
| `BOT-35` | `implementation` / `M` | `apps/web/app/[lang]/workspace/settings/components`、`packages/i18n/src/locales` | 新增 `apps/web/tests/e2e/catalog/workspace-bot-grants.md`，同步 `apps/web/tests/e2e/TEST-CATALOG.md`；兼容影响：纯新增弹窗功能 | `pnpm vitest run apps/web/tests/unit/bot-grant-dialog.test.tsx --reporter=verbose`（新增 `(new)` 单测覆盖 TTL 默认/上限、无续期、子集选择、关闭清内存与零 Bot Token 渲染） |
| `BOT-07` | `implementation` / `M` | `apps/web/lib`、`packages/engine/src/services/bots` | 同步 `env.example`、`.env.test.example` 与 `docs/configuration.md`；兼容影响：未配置该变量时人类流量零影响 | `pnpm vitest run packages/engine/src/services/bots/assertion-jwt.test.ts --reporter=verbose`（新增 `(new)` 单测覆盖 JWT 载荷、60s TTL、4-scope 剥离、空路径与弱密钥拒签） |
| `BOT-21` | `implementation` / `M` | `apps/web/lib/bot-api` | 同步 `docs/implementation/bot-delegated-api.md`；兼容影响：纯新增 `/api/mega/bot/v1/**` 鉴权模块，人类路由零影响 | `CI=true pnpm vitest run apps/web/tests/contract/bot-api-auth.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖双凭据 `401`、忽略 Cookie、禁用委托人 `403`、`BOT_SCOPE_DENIED`、`BOT_PATH_DENIED` 与混合 Grant 分流） |
| `BOT-36` | `implementation` / `M` | `apps/web/app/api/mega/bot/v1/whoami` | 同步 `docs/implementation/bot-delegated-api.md`；兼容影响：纯新增诊断端点 | `CI=true pnpm vitest run apps/web/tests/contract/bot-api-whoami.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖 `whoami` 响应、实时收紧、零回显、纯 Cookie `401` 与 `get-session` 隔离回归） |
| `BOT-08` | `implementation` / `M` | `apps/web/app/api/mega/bot/v1/code/[...path]`、`apps/web/lib/bot-api` | 同步 `docs/implementation/bot-delegated-api.md`；兼容影响：纯新增 Bot 只读代理 | `CI=true pnpm vitest run apps/web/tests/contract/bot-api-code.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖 8 条白名单、头剥离、`503` 未配置、写路径 `403` 与路径前缀边界） |
| `BOT-22` | `implementation` / `M` | `apps/web/app/api/mega/bot/v1/cls/[...path]` | 同步 `docs/implementation/bot-delegated-api.md`；兼容影响：纯新增 Bot CL 代理 | `CI=true pnpm vitest run apps/web/tests/contract/bot-api-cls.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖 8 只读、3 协作写、`closed`/`merged` `403`、硬禁路由 `403` 与作用域拒绝） |
| `BOT-09` | `implementation` / `M` | `apps/web/app/api/mega/bot/v1/traces/[...path]` | 同步 `docs/implementation/bot-delegated-api.md`；兼容影响：纯新增 Bot Traces 只读代理 | `CI=true pnpm vitest run apps/web/tests/contract/bot-api-traces.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖 9 条 GET、非 GET `405`、同形 `404` 透传、空路径 `403` 与零 transcript 日志） |
| `BOT-10` | `implementation` / `M` | `apps/collab-server/src`、`packages/core/src/collab` | `N/A`（分代房间协议文档在 `BOT-28`/`BOT-41` 同卡同步 `docs/implementation/chat-collab-protocol.md`） | `pnpm vitest run packages/core/src/collab/container.test.ts --reporter=verbose`（断言 epoch 1 兼容、epoch >= 2 格式与非法 epoch 抛错） |
| `BOT-37` | `implementation` / `M` | `apps/collab-server/src` | `N/A`（协议文档随 `BOT-28` 同卡同步 `docs/implementation/chat-collab-protocol.md`） | `pnpm vitest run apps/collab-server/tests/unit/room-lock.test.ts --reporter=verbose`（新增 `(new)` 单测覆盖 `acquire` 参数、活跃连接、卸载期驻留、TTL 准入、冲突锁 `409` 与 `401`） |
| `BOT-42` | `implementation` / `M` | `apps/collab-server/src` | `N/A`（协议文档随 `BOT-28` 同卡同步 `docs/implementation/chat-collab-protocol.md`） | `pnpm vitest run apps/collab-server/tests/unit/room-lock.test.ts --reporter=verbose`（覆盖 `verify` 余量边界、`release` 幂等、单调 `minBotWriteEpoch` 与旧分代连接驱逐） |
| `BOT-28` | `implementation` / `M` | `apps/collab-server/src` | 同步 `docs/implementation/chat-collab-protocol.md`；兼容影响：无活跃锁且 epoch=1 时存量人类协作握手零变化 | `pnpm vitest run apps/collab-server/src/server.integration.test.ts --reporter=verbose`（真实 Hocuspocus 集成测试覆盖客户端收到 `room-write-locked`/`doc-epoch-stale` `reason`、认证并发竞争、单次释放与 `reset` `409`/`force`） |
| `BOT-29` | `implementation` / `M` | `apps/web/lib/adapter/handlers`、`packages/core/src`、`packages/engine/src/services/docs` | 同步 `docs/implementation/document-page-features.md`；兼容影响：Expand 阶段对未发生 Bot 写入的存量客户端零中断，对已被 Bot 写入文档即刻拦截无版本覆盖 | `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run packages/engine/src/services/docs/docs.test.ts --reporter=verbose`（覆盖双列 CAS、`botWriteEpoch === 1` 缺省放行、`botWriteEpoch > 1` 缺省抛出 `MegaConflictError`、人类不增 epoch 与 Bot 强制写版本） |
| `BOT-30` | `implementation` / `M` | `packages/ui/src/content/editor/plugins` | `N/A`（协议文档随 `BOT-41` 同卡同步 `docs/implementation/chat-collab-protocol.md`） | `pnpm vitest run packages/ui/src/content/editor/plugins/collab.test.ts --reporter=verbose`（扩展既有单元测试文件新增 `(new)` 用例覆盖 `room-write-locked` `softDisconnect` 重试、`doc-epoch-stale` 停连上报与未知错误回归） |
| `BOT-41` | `implementation` / `M` | `apps/web/app/[lang]/workspace/docs/components` | 同步 `docs/implementation/chat-collab-protocol.md` 与 `docs/implementation/document-page-features.md`；兼容影响：存量双人协同零回归，消除分代重载覆盖风险 | `pnpm vitest run apps/web/tests/unit/doc-writer-epoch.test.tsx --reporter=verbose`（新增 `(new)` 单测覆盖双人零 `409`、连续入队、`409` 冲突刷新、新分代强制服务端正文初始化、旧草稿只读恢复区与旧 IDB 清理） |
| `BOT-44` | `implementation` / `M` | `apps/web/app/[lang]/workspace/docs/[docId]` | 同步 `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-{comment-ime,inline-format,ordered-list}.md` 与 `apps/web/tests/e2e/TEST-CATALOG.md`；兼容影响：保障历史版本恢复与全部既有文档 E2E 零回归 | `pnpm vitest run apps/web/tests/unit/doc-restore-epoch.test.tsx --reporter=verbose`（新增 `(new)` 单测断言版本恢复携带 `expectedBotWriteEpoch` 与 `409` 刷新处理） |
| `BOT-43` | `implementation` / `M` | `packages/engine/src/services/docs`、`packages/ui/src/content/editor/collab`、`packages/ui/src/content/reader` | 同步 `docs/implementation/embed-references.md`；兼容影响：epoch=1 房间名不变，Bot 编辑后 presence 与 live embed 无缝随分代切换 | `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run packages/engine/src/services/docs/embed.test.ts --reporter=verbose`（断言 `resolveEmbed` 返回 `botWriteEpoch`） |
| `BOT-40` | `implementation` / `M` | `apps/web/lib/adapter/handlers` | 同步 `docs/implementation/chat-collab-protocol.md`；兼容影响：旧标签页收到既有 `409 MEGA_CONFLICT` 命中冲突刷新态；`BOT-23` 上线后回滚本卡须先停用排空 Bot 文档写入（且 `BOT-29` 引擎层 `botWriteEpoch > 1` 仍阻止无版本覆盖） | `CI=true pnpm vitest run apps/web/tests/contract/docs-save-epoch.spec.ts --reporter=verbose`（覆盖旧载荷 `{ body }` 返回 `409 MEGA_CONFLICT`、非法值 `400`、过期 `409 MEGA_CONFLICT`、非正文 `200` 与双人并发同 epoch 零 `409`） |
| `BOT-45` | `implementation` / `M` | `packages/engine/src/services/docs` | `N/A`（纯内部 Bot 引擎事务原语，人类保存路径零变化） | `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run packages/engine/src/services/docs/docs.test.ts --reporter=verbose`（新增 `(new)` 测试覆盖 Bot 分支 `statement_timeout`、人类分支不设该超时、`beforeCommit` 失败回滚、`deadlineAt` 超时回滚与 `createDoc(tx, actorBotId)` 同事务回滚） |
| `BOT-11` | `implementation` / `M` | `apps/web/app/api/mega/bot/v1/docs`、`apps/web/app/api/mega/bot/v1/docs/[id]` | 同步 `docs/implementation/bot-delegated-api.md`；兼容影响：纯新增 Bot 文档建/读路由 | `CI=true pnpm vitest run apps/web/tests/contract/bot-api-docs-create-read.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖同事务建文档+绑定、回滚、读取版本列、越权 `403` 与 `DELETE` `405`） |
| `BOT-38` | `implementation` / `M` | `packages/engine/src/services/collab` | `N/A`（内部引擎桥接，遵循 GC-02 复用单一事实源） | `pnpm vitest run packages/engine/src/services/collab/room-lock-client.test.ts --reporter=verbose`（新增 `(new)` 单测覆盖 `acquire` 成功/`409`/故障 fail-closed、`verify` 余量判定、`release` 透传与 `postInternal` 回归） |
| `BOT-23` | `implementation` / `M` | `apps/web/app/api/mega/bot/v1/docs/[id]` | 同步 `docs/implementation/bot-delegated-api.md`；兼容影响：纯新增 Bot 文档编辑端点 | `CI=true pnpm vitest run apps/web/tests/contract/bot-api-docs-edit.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖缺 `expectedBodyRevision` `400`、活跃房间 `409`、`verify` 失败回滚、并发人类抢写 `409`、强制版本快照与 `finally` 释放） |
| `BOT-12` | `implementation` / `M` | `apps/web/app/api/mega/bot/v1/channels`、`packages/engine/src/services/chat` | 同步 `docs/implementation/bot-delegated-api.md`；兼容影响：纯新增 Bot 建频道端点，人类建频道零变化 | `CI=true pnpm vitest run apps/web/tests/contract/bot-api-channels-create.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖 `public`/`private`、`dm` `403`、同事务回滚与作用域拒绝） |
| `BOT-24` | `implementation` / `M` | `apps/web/app/api/mega/bot/v1/channels/[id]/messages`、`packages/engine/src/services/chat` | 同步 `docs/implementation/bot-delegated-api.md`；兼容影响：存量人类频道发言零变化 | `CI=true pnpm vitest run apps/web/tests/contract/bot-api-channels-messages.spec.ts --reporter=verbose`（新增 `(new)` 契约测试覆盖 `actorBotId` 持久化、`dm` `403`、未授权频道 `403`、非成员 `403` 与实时提示） |
| `BOT-13` | `implementation` / `M` | `packages/core/src`、`packages/engine/src/services/chat`、`packages/engine/src/services/docs` | `N/A`（可选 DTO 增量字段，向后兼容） | `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run packages/engine/src/services/bots/attribution.test.ts --reporter=verbose`（新增 `(new)` 测试断言单次 `IN (...)` 查询计数、人类记录零查询与停用 Bot 归因保留） |
| `BOT-18` | `implementation` / `M` | `packages/ui/src`、`packages/ui/src/composites` | `N/A`（内部 UI 复合组件；页面接线随 `BOT-14`/`BOT-39` 同步） | `pnpm vitest run packages/ui/src/composites/bot-attribution-badge.test.tsx --reporter=verbose`（新增 `(new)` 单测覆盖徽标渲染、无障碍属性与 `ChatMessage` 有/无插槽回归） |
| `BOT-14` | `implementation` / `M` | `apps/web/app/[lang]/workspace/docs/[docId]`、`apps/web/app/[lang]/workspace/docs/components`、`packages/i18n/src/locales` | 新增 `apps/web/tests/e2e/catalog/workspace-bot-docs.md`，同步 `apps/web/tests/e2e/TEST-CATALOG.md`；兼容影响：人类手写文档视觉零变化 | `pnpm vitest run apps/web/tests/unit/doc-bot-attribution.test.tsx --reporter=verbose`（新增 `(new)` 单测覆盖当前 Bot 徽标、人类覆盖隐藏与历史版本保留） |
| `BOT-39` | `implementation` / `M` | `apps/web/app/[lang]/workspace/channels/[id]`、`apps/web/app/[lang]/workspace/channels/components`、`packages/i18n/src/locales` | 新增 `apps/web/tests/e2e/catalog/workspace-bot-channels.md`，同步 `apps/web/tests/e2e/TEST-CATALOG.md`；兼容影响：人类纯聊天消息分组与视觉零变化 | `pnpm vitest run apps/web/tests/unit/channel-bot-attribution.test.tsx --reporter=verbose`（新增 `(new)` 单测覆盖徽标插槽与三种相邻分组不折叠） |
| `BOT-15` | `audit` / `S` | （无生产代码） | 产出 `ADR-BOT-06` 7 表面书面兼容结论供 `BOT-16` 消费；严格 no-code / no-config | `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose` |
| `BOT-16` | `release` / `M` | （无生产代码） | `N/A`（全部技术与 E2E 文档已在前驱卡同步；本卡仅撰写双仓人工 Release note） | 记录 `megaui` 最终待提交树全量本地门摘要（`CMD-01`、`CMD-03`、`CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run --reporter=verbose`、`CMD-02`、`scripts/check-*.sh`）及 `package.json` 保持 `0.1.0` 核对 |
| `BOT-17` | `release` / `S` | （无生产代码） | 同步 `plan-status.md`（关闭 `DEFER-ADM-02`）与 `README.md`；兼容影响：`N/A` | 精确 3 文件暂存集守卫（校验 `libra diff --cached --name-only | sort` 严格等于 3 个计划文档文件） |

## 里程碑验收与回滚

| 里程碑 | 完成条件 | 发布/证据 | 回滚或前滚 |
|---|---|---|---|
| M0（前置与数据基座） | `DEP-BOT-01`/`02`/`04` 解除；`BOT-01` → `BOT-31` → `BOT-02`..`BOT-26` 全部推送 `main` 且 `ci.yml` 绿灯 | 8 笔签名提交 + `ci.yml` `success` run ID | `BOT-01`/`BOT-31` 仅 `forward-only`；其余单提交 `revert` |
| M1（管理后台与用户 Grant） | Phase 1 全部 7 张卡（`BOT-04`..`BOT-35`）推送 `main`、`ci.yml` 与 2 份 E2E 全绿，承接 `DEFER-ADM-02` | 7 笔签名提交 + `ci.yml` `success` + 2 份 E2E 摘要 | 逆序单提交 `revert` |
| M2（Bot 网关、双层防覆盖与归因 UI） | Phase 2 全部 26 张卡（`BOT-07`..`BOT-39`）按 Expand → Migrate → Enforce 顺序推送 `main` 且全绿 | 26 笔签名提交 + 13 份契约 + 4 份新 E2E + 4 份强校验后真实服务端 E2E 回归 | 逆序单提交 `revert` |
| M3（兼容审计、双仓发版与收口） | `BOT-15` 书面审计确认 `patch`、`BOT-16` 完成唯一双仓同版本 `patch` 发布与两仓 `docker.yml` 全绿、`BOT-17` 关闭 `DEFER-ADM-02` | 双仓 `v<version>` tag、人工 Release 与两仓 `docker.yml` `success` run ID | `BOT-16` 为 `immutable-release`（仅前滚新 `patch`）；`BOT-17` 为 `forward-only` |

### 故障恢复矩阵

| 故障点 | 可接受残留 | 恢复动作 | 禁止结果 |
|---|---|---|---|
| Drizzle 前滚迁移中途失败（`BOT-01`/`BOT-31`） | 仅已完成提交的历史迁移状态 | 排查 SQL/权限错误并前滚修复后重跑 `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose` | 改写已发布历史迁移或遗留半迁移状态 |
| `collab-server` 不可达或写锁在 PG `COMMIT` 前过期（`BOT-23`） | PG 未提交（回滚），文档与版本保持原状 | PG `expectedBodyRevision` + `bot_write_epoch` 双列 CAS 拦截冲突并返回 `409`，`finally` 幂等调用 `releaseRoomLock` | 降级跳过锁校验或发生静默正文覆盖 |
| 人类分代切换重载时本地存在未保存草稿（`BOT-41`） | 旧分代草稿转存于只读可复制恢复横幅 | 新分代房间严格以服务端 `doc.body` 初始化，用户手工复制合并后清理旧分代 IndexedDB | 把旧草稿灌入新分代房间以新 epoch 覆盖 Bot 正文 |
| `BOT-23` 上线后需回滚 `BOT-40` Enforce 开关 | 已被 Bot 编辑过的文档保持 `bot_write_epoch > 1` | 先按 `REL-BOT-01` 逆序停用并排空 Bot 文档写入再执行 `revert`；瞬时窗口内 `BOT-29` 引擎层对 `bot_write_epoch > 1` 文档仍无条件拒收省略 epoch 的保存（`409 MEGA_CONFLICT`） | 未停用 Bot 即放开无版本覆盖导致旧 JS 标签页静默覆盖 Bot 正文 |
| 双仓发布中途失败（`BOT-16`：`megaui` 已推但 `mega2` 失败或先推一方 `release-gate` 未等到对端 tag） | 仅停留在已完成且可验证的已推 SHA | 修复阻塞后在对端补齐提交/tag，若 `release-gate` 仅因对端 tag 尚未推送失败则在两端 tag 齐备后重跑该 workflow；若代码有缺陷则按 ER-10 前滚新 `patch` | 移动/删除已推送 tag、`--force` 强推或绕过 `release-gate` |

## 风险登记

| 风险 | 影响 | 缓解 | 任务 |
|---|---|---|---|
| Schema 与 Drizzle SQL/快照链拆分导致主干 CI 失败或快照漂移 | 高：阻塞 `ci.yml` 或引发重复 `CREATE TABLE` | 遵循 `RN-07` 先例合并为原子迁移卡 `BOT-01`（Schema + `db:generate` SQL + 快照同提交零漂移） | `BOT-01` |
| HTTP 强校验破坏存量客户端、升级窗旧标签页或回滚重开静默覆盖 | 高：破坏人类保存或使旧标签页覆盖 Bot 正文 | Expand → Migrate → Enforce：`BOT-29` HTTP 可选透传且对 `bot_write_epoch > 1` 无条件抛 `409 MEGA_CONFLICT` → `BOT-41`/`BOT-44`/`BOT-43` 全量迁完 → `BOT-40` 对缺省字段抛既有 `MegaConflictError`（`409 MEGA_CONFLICT`）直接命中旧标签页冲突刷新态并重跑 4 份真实服务端 E2E；`BOT-23` 上线后回滚须先排空 Bot 写入 | `BOT-29`、`BOT-41`、`BOT-44`、`BOT-43`、`BOT-40` |
| 重载新分代后旧 `draftBody` 被灌入新房间覆盖 Bot 正文 | 高：违背零静默覆盖不变量 | `BOT-41` 强制新分代以服务端 `doc.body` 初始化，旧草稿转存独立只读恢复区 | `BOT-41` |
| 写锁 `reason` 在 `server.ts:131` 重包装时丢失导致前端误判终态 `auth-failed` | 中：Bot 短暂锁期间人类协作意外掉线 | `BOT-28` 显式保留 `error.reason` 并由 `server.integration.test.ts` 端到端实测线协议透传 | `BOT-28`、`BOT-30` |
| Bot 编辑省略 `summary` 导致未写 `mega_doc_versions` 归因落空 | 中：版本历史无法追溯 Bot 编辑 | `BOT-29`/`BOT-23` 强制 Bot 正文编辑生成带 `actorBotId` 版本记录（缺省补默认摘要） | `BOT-29`、`BOT-23` |
| `mega_bots` 物理删除或弱权限角色泄露明文凭据 | 高：审计归因断链或凭据泄露 | `BOT-31` `BEFORE DELETE` 触发器 + GC-15 非 owner 运行角色；Token/Grant 仅存 SHA-256 + `no-store` + 关闭清内存 | `BOT-31`、`BOT-19`、`BOT-27`、`BOT-34`、`BOT-35` |

## 性能与容量摘要

| 操作 | 单次成本 | 累积成本 | 预算/上限 | 验证 |
|---|---|---|---|---|
| `verifyBotToken` / `verifyBotGrant` | 1 次唯一索引查 + 1 次 JOIN + `timingSafeEqual` | O(1) / 请求 | < 10ms（DB 内网） | `tokens.test.ts`、`grants.test.ts` |
| `signMega2ServiceAssertion` | 1 次 `node:crypto` HS256 同步签名 | O(1) / 代理请求 | < 1ms | `assertion-jwt.test.ts` |
| `collab-server` `room-lock` | 内存 `Map` 读写 + 单次内部 HTTP | O(1) 锁核验 / O(conns) 驱逐 | HTTP 超时 `1500ms`，租约 `[3000, 15000]ms` | `room-lock.test.ts`、`room-lock-client.test.ts` |
| `saveDoc` 双列 CAS | 复用既有 `FOR UPDATE` 行锁，0 额外往返 | O(1) / 保存 | `statement_timeout = 2000ms`、`deadlineAt = 2500ms` | `docs.test.ts`、`docs-save-epoch.spec.ts` |
| `BotAttribution` 读路径投影 | 单次去重 `WHERE id IN (...)` | 最多 1 次额外查询 / 列表（无 Bot 记录 0 查询） | 严格禁止 N+1（≤ 1 SQL） | `attribution.test.ts` |

## 兼容与文档收口

- [x] `docs/implementation/{system-admin,feishu-login,bot-delegated-api,chat-collab-protocol,document-page-features,embed-references}.md` 全部事实源文档已同步。
- [x] `docs/configuration.md`、`env.example` 与 `.env.test.example` 已同步并通过 `check-env-placeholders.sh`/`check-env-comments.sh`/`check-secret-keys.sh`。
- [x] `README.md` 与 `README.zh.md` 经核对无需增补（或按需同步；本计划入口均在 `docs/implementation/` 与 `docs/configuration.md`，核对理由在 `BOT-15` 书面登记）。
- [x] `apps/web/tests/e2e/TEST-CATALOG.md`、4 份新增 `catalog/workspace-{admin-bots,bot-grants,bot-docs,bot-channels}.md` 与 3 份迁移同步的 `catalog/workspace-docs-{comment-ime,inline-format,ordered-list}.md` 已全部同步。
- [x] `bash scripts/check-docs-links.sh` 退出码 0，且 `#片段` 与 E2E catalog 相对链接已人工核对。
- [x] [`plan-status.md`](plan-status.md)（含 §5.0 关闭 `DEFER-ADM-02`、§6 收口 `DEP-BOT-01..04`）与 [`README.md`](README.md) 已同步本计划最终状态。

## 实施证据汇总

按本模板「使用规则」，本计划不新建证据文件或证据文件夹；各卡执行后在下表逐行登记，时间用 `YYYY-MM-DD HH:MM:SS UTC`。

| 任务 | 时间（UTC） | review 结论 | Verification 摘要（命中 / 通过 / 跳过） | 文档门逐文件核对 | 提交 SHA | 推送门（`ci.yml` / `quality` run ID 与结论） | 发布与其它（版本、tag、Release、两仓 `docker.yml` run ID） |
|---|---|---|---|---|---|---|---|
| `BOT-01` | `2026-12-05 12:32:00 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 基线 `3f33e7690d35`（`DEP-BOT-01`/`02`/`04` 全部已解除：`v0.45.4` + `mega2` `SPB-08` `b63e93389c66`）；`db:generate` 生成 `0033_bot_tables_and_doc_epochs.sql` + `0033_snapshot.json` 且二次运行零差异；`schema.test.ts` 6/6；`CI=true migrate.test.ts` 31/31；`typecheck --filter=@megaui/database` 2/2；命中 `T-1, T-3` 跑通全仓 `CMD-01` typecheck、`CMD-03` lint、`CMD-02` build 与 `CMD-05` 全量 Vitest（388 passed / 4 skipped，3596 passed / 6 skipped，0 failed，临时 PG 按 ER-14 销毁） | `N/A`（数据库迁移与 Schema；GC-15 运维文档随 `BOT-31` 同步） | `5eed78c6adbf` | `47520339988` / `47534883570` / `47542718139` 因 `Omarch-Server` 宿主 btrfs/PG I/O 退化 120m 超时；`2026-12-06 01:50:28 UTC` 经用户批准改用 G-12 本地不推送窗口并落地授权修复 `6d87604eab89`（`tmpfs`），统一于 `BOT-16` 远端验证 | `REL-BOT-01` 成员（不改版本面） |
| `BOT-31` | `2026-12-06 01:54:00 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | `drizzle-kit generate --custom` 生成 `0034_bot_delete_triggers.sql` + `0034_snapshot.json`（`mega_forbid_bot_table_mutation()` 覆盖 3 表 `BEFORE DELETE`/`BEFORE TRUNCATE` + `mega_bot_grant_resources` `BEFORE TRUNCATE`，零硬编码角色）；`CI=true migrate.test.ts` 32/32；`CI=true role-scope.test.ts` 71/71（`rs_bot_runtime` 拒绝 `DELETE`/`TRUNCATE`/`DISABLE TRIGGER`）；`check-docs-links.sh` 142 链接 OK；命中 `T-1, T-3` 跑通全仓 `CMD-01`/`03`/`02`/`05`（388 passed / 4 skipped，3598 passed / 6 skipped，0 failed，临时 PG 按 ER-14 销毁） | 已成对同步 `docs/implementation/feishu-login.md` §「数据库角色」与 `docs/implementation/system-admin.md`（142 链接 OK） | `8d9d88bdc7e4` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员（前置 CI `tmpfs` 修复 `6d87604eab89`） |
| `BOT-02` | `2026-12-06 01:57:30 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 新增 `packages/engine/src/services/bots/{types,bots,index}.ts` 并由 `packages/engine/src/index.ts` 导出（同步 `DEP-SPB-06` `bot_slug` `^[a-z0-9][a-z0-9._-]{1,62}$` 与 `<=64` 规范路径上限）；`CI=true bots.test.ts` 7/7（730ms，临时 PG 按 ER-14 销毁）；`typecheck --filter=@megaui/engine` 6/6；`lint --filter=@megaui/engine` + `depcruise` 0 违规 | `N/A`（内部引擎服务） | `cad6c17` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-32` | `2026-12-06 01:59:00 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 新增 `updateBot`/`deactivateBot`（单事务级联吊销活跃 Token 与 Grant）/`reactivateBot`（不复活旧凭据）；`CI=true bots.test.ts` 9/9（临时 PG 按 ER-14 销毁）；`typecheck --filter=@megaui/engine` 6/6；`lint --filter=@megaui/engine` + `depcruise` 0 违规 | `N/A`（内部引擎服务） | `b194bdb` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-19` | `2026-12-06 02:01:00 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 新增 `tokens.ts`（`pg_advisory_xact_lock` 2 槽并发锁、`mbot_` 32B CSPRNG + SHA-256 落库、`timingSafeEqual` 校验、`revokeBotToken`/`listBotTokens` 脱敏）；`CI=true tokens.test.ts` 3/3（6 并发竞争仅成功 2 槽、临时 PG 按 ER-14 销毁）；`typecheck --filter=@megaui/engine` 6/6；`lint --filter=@megaui/engine` + `depcruise` 0 违规 | `N/A`（内部引擎服务） | `7f77db8` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-03` | `2026-12-06 02:03:00 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 新增 `grants.ts`（`1800s` 默认 TTL、`(0, 86400]` 硬上限、活跃 Bot scope 子集、路径组件边界、纯 Docs/Channels 空路径）；`CI=true grants.test.ts` 2/2（临时 PG 按 ER-14 销毁）；`typecheck --filter=@megaui/engine` 6/6；`lint --filter=@megaui/engine` + `depcruise` 0 违规 | `N/A`（内部引擎校验） | `5f787cd` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-33` | `2026-12-06 02:04:40 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 补齐 `issueBotGrant` `mgrant_` 32B CSPRNG + SHA-256 持久化、`listUserBotGrants`（本人隔离脱敏倒序）与 `revokeBotGrant`（非所有者 `403`、缺失 `404`）；`CI=true grants.test.ts` 3/3（临时 PG 按 ER-14 销毁）；`typecheck --filter=@megaui/engine` 6/6；`lint --filter=@megaui/engine` + `depcruise` 0 违规 | `N/A`（内部引擎服务） | `8185396` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-26` | `2026-12-06 02:06:30 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 新增 `verifyBotGrant`（`timingSafeEqual` + 实时 `grant ∩ bot` 交集、`BOT_SCOPE_DENIED`/`BOT_PATH_DENIED` 纯/混合分流）、`assertGrantAllowsMega2Path`、`registerGrantResource(tx)` 与 `hasGrantResourceAccess`；`CI=true bots+tokens+grants.test.ts` 16/16（临时 PG 按 ER-14 销毁）；`typecheck --filter=@megaui/engine` 6/6；`lint --filter=@megaui/engine` + `depcruise` 0 违规（**Phase 0 8/8 卡全部本地验收**） | `N/A`（内部运行时交集求值） | `49fbd57` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-04` | `2026-12-06 02:10:00 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 注册 `/api/mega/system-admin/bots/**` 5 路由（并补齐 `[...segments]/route.ts` `PATCH` 与 `Response` 透传 + `engine.ts::getBotsDomain`）；`CI=true system-admin-bots.spec.ts` 1/1（覆盖 CRUD/停用/启用/4 类审计/`401`/`403`/`409`）；`check-docs-links.sh` OK；`@megaui/web` typecheck & lint 全绿 | 已同步 `docs/implementation/system-admin.md`（Bot 生命周期 BFF 与审计事件） | `9b8cb9a` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-27` | `2026-12-06 02:12:00 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 注册 `/api/mega/system-admin/bots/:id/tokens/**` 3 路由（2 槽轮换、`Cache-Control: no-store`、零明文/哈希审计）；`CI=true system-admin-bot-tokens.spec.ts` 1/1；`check-docs-links.sh` OK；`@megaui/web` typecheck & lint 全绿 | 已同步 `docs/implementation/system-admin.md`（Token 2 槽轮换与零明文审计） | `7ed72f8` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-05` | `2026-12-06 02:14:30 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 新增 `/[lang]/workspace/admin/bots` 页面、`BotsPanel`（列表/创建/编辑/软停用确认/启用/403 守卫）、管理导航入口与 `zh-CN`/`en` 键集；`admin-bots-panel.test.tsx` 2/2；`bot-keys.test.ts` 1/1；`@megaui/i18n` + `@megaui/web` typecheck & lint 全绿 | `N/A`（E2E 目录随 `BOT-34` 同步） | `a1a5a97` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-34` | `2026-12-06 02:18:30 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 新增 `BotTokenOnceDialog`、2 槽轮换面板与真实 Next standalone + 隔离 PG Playwright E2E `workspace-admin-bots.spec.ts`；`bot-token-once-dialog.test.tsx` 2/2；`bot-keys.test.ts` 1/1；Playwright `workspace-admin-bots.spec.ts` 1/1（7.7s，临时 PG 与子进程按 ER-14 清理）；`check-docs-links.sh` OK；`@megaui/web` build + lint 全绿 | 新增 `apps/web/tests/e2e/catalog/workspace-admin-bots.md` 并同步 `TEST-CATALOG.md` | `68243ef` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员（`DEFER-ADM-02` 管理端闭环） |
| `BOT-06` | `2026-12-06 02:20:30 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 注册 `/api/mega/bot-grants/**` 4 路由（纯人类 Cookie、`Cache-Control: no-store`、跨用户 `403`、非 Cookie 凭据头 `401`、`400` 边界校验）；`CI=true bot-grants.spec.ts` 1/1；`@megaui/web` typecheck & lint 全绿 | `N/A`（实现文档随 `BOT-20` 新建 `docs/implementation/bot-delegated-api.md`） | `698b0be` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-20` | `2026-12-06 02:22:30 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 注册设置页第 8 分区 `"bot-grants"`、`BotGrantsSection`（列表/一键吊销/零明文/零 Bot Token）与 `zh-CN`/`en` 键集；`bot-grants-section.test.tsx` + `settings-section.test.ts` + `bot-keys.test.ts` 全绿；`check-docs-links.sh` OK；`@megaui/i18n` + `@megaui/web` typecheck & lint 全绿 | 新建 `docs/implementation/bot-delegated-api.md`（设置页 `"bot-grants"` 分区与委托机制） | `4bb987f` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-35` | `2026-12-06 02:25:30 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 新增 `BotGrantDialog`（默认 `1800s`/上限 `86400s`/无续期/Bot 子集约束/一次性 `mgrant_` + 倒计时 + 关闭清零）与真实 Playwright E2E `workspace-bot-grants.spec.ts`；单测 5/5；Playwright `workspace-bot-grants.spec.ts` 1/1（5.7s，临时 PG 与子进程按 ER-14 清理）；`check-docs-links.sh` OK；build + lint 全绿（**Phase 1 全部 7/7 完成**） | 新增 `apps/web/tests/e2e/catalog/workspace-bot-grants.md` 并同步 `TEST-CATALOG.md` | `92e63c7` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-07` | `2026-12-06 02:28:00 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 新增 `assertion-jwt.ts`（60s HS256、`DEP-SPB-06` 6 项上限、4-scope 交集剥离、>=32B 密钥）与 `env.ts::getMega2BotAssertionConfig` 懒读；`assertion-jwt.test.ts` + `env-sample.test.ts` 全绿；`check-env-placeholders.sh` / `check-env-comments.sh` / `check-secret-keys.sh` / `check-docs-links.sh` 全 0；typecheck & lint 全绿 | 已同步 `env.example`、`.env.test.example` 与 `docs/configuration.md` | `0fca060` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-21` | `2026-12-06 02:30:30 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 新增 `apps/web/lib/bot-api/{auth,errors}.ts`（双凭据无会话鉴权、忽略 Cookie 不调 `getSession`、无会话 FSL-156 + 封禁检查、混合 Grant 空路径分流）；`CI=true bot-api-auth.spec.ts` 1/1；`check-docs-links.sh` OK；`@megaui/web` typecheck & lint 全绿 | 已同步 `docs/implementation/bot-delegated-api.md`（双凭据网关与错误码） | `7909de9` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-36` | `2026-12-06 02:32:00 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 新增 `GET /api/mega/bot/v1/whoami`（零凭据回显、`Cache-Control: no-store`、实时收紧、`HSG` `/api/auth/get-session` 隔离返回 `null`）；`CI=true bot-api-whoami.spec.ts` 1/1；`check-docs-links.sh` OK；`@megaui/web` typecheck & lint 全绿 | 已同步 `docs/implementation/bot-delegated-api.md`（`whoami` 响应结构） | `d991916` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-08` | `2026-12-06 02:36:10 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 新增 `apps/web/lib/bot-api/mega2-proxy.ts`（60s HS256 `X-Mega-Service-Assertion` 注入、客户端敏感头剥离、`503 BOT_UPSTREAM_UNCONFIGURED`、有界超时状态/正文透传）与 `apps/web/app/api/mega/bot/v1/code/[...path]/route.ts`（8 条 `code:read` 精确白名单、5 条写路由与 `..` 拒 `403 BOT_ROUTE_FORBIDDEN`、组件边界 `403 BOT_PATH_DENIED`）；`CI=true bot-api-code.spec.ts` 1/1（1.42s）；`check-docs-links.sh` 144 链接 OK；`@megaui/web` typecheck 10/10 & lint/depcruise 0 错误 | 已同步 `docs/implementation/bot-delegated-api.md`（§2.2 `code:read` 8 条代理白名单与硬禁写路由） | `8d88665` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-22` | `2026-12-06 02:38:30 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 新增 `apps/web/app/api/mega/bot/v1/cls/[...path]/route.ts`（8 条 `cl:read` + 3 条 `cl:collab_write` 代理至 `mega2` `/api/v1/cl/**`、`status=closed/merged` 拒 `403 BOT_CL_STATUS_FORBIDDEN`、硬禁与 `DEFER-BOT-04` 路由拒 `403 BOT_ROUTE_FORBIDDEN`）；`CI=true bot-api-cls.spec.ts` 1/1（1.65s）；`check-docs-links.sh` 144 链接 OK；`@megaui/web` typecheck 10/10 & lint/depcruise 0 错误 | 已同步 `docs/implementation/bot-delegated-api.md`（§2.3 CL 8 只读 + 3 协作写路由与 `DEFER-BOT-04`） | `7fbad1c` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-09` | `2026-12-06 02:40:20 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 新增 `apps/web/app/api/mega/bot/v1/traces/[...path]/route.ts`（9 条 `traces:read` GET 白名单、非 GET 拒 `405`、原样透传同形 `404`、仅记录元数据日志零 transcript 泄露）；`CI=true bot-api-traces.spec.ts` 1/1（1.43s）；`check-docs-links.sh` 144 链接 OK；`@megaui/web` typecheck 10/10 & lint/depcruise 0 错误 | 已同步 `docs/implementation/bot-delegated-api.md`（§2.4 `traces:read` 9 条只读代理与同形 `404`） | `bac11d6` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-10` | `2026-12-06 02:42:10 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 扩展 `packages/core/src/collab/container.ts::buildDocContainerRoomName(docId, botWriteEpoch?)` 与 `apps/collab-server/src/rooms.ts::parseRoomName`（`:e<N>` 剥离 + 拒 `:e0`/`:e1`/非法后缀）并新增 `apps/collab-server/tsconfig.test.json`；`container.test.ts` 6/6；`rooms.test.ts` 5/5；`tsc --noEmit -p tsconfig.test.json` 0 错误；命中 `T-1` 全仓 `typecheck` 12/12 & `lint` + `depcruise` 13/13 全绿 | `N/A`（分代房间协议文档随 `BOT-28`/`BOT-41` 同步 `docs/implementation/chat-collab-protocol.md`） | `f96bbe4` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-37` | `2026-12-06 02:43:45 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 新增 `apps/collab-server/src/room-lock.ts`（`DocRoomLockManager`，`ttlMs ∈ [3000,15000]` 默认 `5000ms`、跨全部分代房间拦截活跃连接与卸载期驻留、10s TTL `inFlightAdmissions`、`409 DOC_ACTIVE_COLLAB_SESSION`/`DOC_WRITE_LOCKED`）与 `POST /internal/room-lock/acquire`（复用 `timingSafeTokenEqual`）；`room-lock.test.ts` 4/4；`tsc --noEmit -p tsconfig.test.json` + typecheck/lint/depcruise 0 错误 | `N/A`（协议文档随 `BOT-28` 同步 `docs/implementation/chat-collab-protocol.md`） | `055f984` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-42` | `2026-12-06 02:45:20 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 补齐 `POST /internal/room-lock/verify`（`minRemainingMs` 边界、`remainingMs >= 0`）与 `POST /internal/room-lock/release`（匹配 `leaseId` 幂等释锁、单调推进 `minBotWriteEpoch[docId]` 与主动驱逐旧分代房间连接，复用 `timingSafeTokenEqual`）；`room-lock.test.ts` 7/7；`tsc --noEmit -p tsconfig.test.json` + typecheck/lint/depcruise 0 错误 | `N/A`（协议文档随 `BOT-28` 同步 `docs/implementation/chat-collab-protocol.md`） | `ffe1161` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-28` | `2026-12-06 02:47:40 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 接入 `server.ts::onAuthenticate` 异步前后双锁/分代下限检查、每连接幂等 `admissionId`、保留 `error.reason`（`room-write-locked`/`doc-epoch-stale`）线协议透传及 `POST /internal/reset` `409 DOC_COLLAB_LOCKED`/`{ force: true }`；`server.integration.test.ts` 7/7（1.27s）；`room-lock.test.ts` 7/7；`check-docs-links.sh` 144 链接 OK；`tsconfig.test.json` + typecheck/lint/depcruise 0 错误 | 已同步 `docs/implementation/chat-collab-protocol.md`（分代房间 `:e<N>`、`/internal/room-lock/*`、`error.reason` 与 `/internal/reset` `409`） | `411d98e` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-29` | `2026-12-06 02:52:20 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | Expand 双列 CAS：`Doc` DTO 新增 `botWriteEpoch`/`bodyRevision`、`docs.ts::saveDoc` `FOR UPDATE` 内双列 CAS（`botWriteEpoch > 1` 省略即抛 `MegaConflictError`、双人同 epoch 零 `409`、Bot 递增双列并强制写带 `actorBotId` 版本快照）、`shared.ts::saveDocSchema` 透传可选 `expectedBotWriteEpoch`；`CI=true docs.test.ts` 32/32；`CI=true docs-save-epoch.spec.ts` 1/1；`check-docs-links.sh` 144 链接 OK；命中 `T-1` 全仓 `typecheck` 12/12 & `lint` + `depcruise` 13/13 全绿 | 已同步 `docs/implementation/document-page-features.md`（§Bot 并发防覆盖与双列 CAS） | `e76d43f` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-30` | `2026-12-06 02:54:20 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 升级 `packages/ui/src/content/editor/plugins/collab.tsx`：`DocCollabConnectionStatus` 新增 `"epoch-stale"`、扩展 `authenticationFailed(data?: { reason?: string })`、`room-write-locked` 走 `softDisconnectForRetry` 触发有界 `reconnectScheduler` 且绝不报 `"auth-failed"`、`doc-epoch-stale` 停连并报 `"epoch-stale"`；`collab.test.ts` 15/15；`@megaui/ui` & `@megaui/web` typecheck 10/10 & lint/depcruise 0 错误 | `N/A`（协议文档随 `BOT-41` 同步 `docs/implementation/chat-collab-protocol.md`） | `27c8b17` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-41` | `2026-12-06 02:57:40 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 升级 `doc-writer.tsx` 接入 `buildDocContainerRoomName(docId, doc.botWriteEpoch)`、`sessionBotWriteEpochRef` 稳定队列基线、`409`/`epoch-stale` 切入冲突刷新态、分代跃升强制以服务端 `doc.body` 初始化新房间并转存被置换草稿至独立只读可复制恢复横幅及清理旧分代 IDB；`doc-writer-epoch.test.tsx` 1/1（105ms）；`check-docs-links.sh` 144 链接 OK；`@megaui/web` typecheck 10/10 & lint/depcruise 0 错误 | 已同步 `docs/implementation/chat-collab-protocol.md` 与 `docs/implementation/document-page-features.md` | `06a83f7` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-44` | `2026-12-06 03:03:20 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 迁移 `docs/[docId]/page.tsx` `restoreMutation`（携带 `expectedBotWriteEpoch` + `409` 冲突提示与文档查询刷新）及 3 份直接 `/save` E2E（全仓排查零遗漏）；`doc-restore-epoch.test.tsx` 1/1（100ms）；真实浏览器 Playwright 3 份 E2E 24/24 全绿（24.3s，临时 PG 与子进程按 ER-14 清理）；`check-docs-links.sh` 144 链接 OK；`@megaui/web` typecheck/lint/build 全绿 | 已同步 `docs/implementation/document-page-features.md`、3 份 `catalog/workspace-docs-*.md` 与 `TEST-CATALOG.md` | `ce82f33` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-43` | `2026-12-06 03:05:50 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | `embed.ts::resolveEmbed` 返回 `botWriteEpoch`（缺省 `1`），经 `embed-context.tsx`/`embed-renderer.tsx` 透传至 `embed-live.tsx`，`use-doc-presence.ts` 与 `embed-live.tsx` 移除内联副本并统一导入 `@megaui/core` `buildDocContainerRoomName`；`CI=true embed.test.ts` 11/11；`use-doc-presence.test.tsx` 1/1；`embed-live.test.tsx` 8/8；`check-docs-links.sh` 144 链接 OK；typecheck/lint/depcruise 全绿 | 已同步 `docs/implementation/embed-references.md`（分代房间名对齐） | `f71947e` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-40` | `2026-12-06 03:08:30 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | Enforce 纯开关：`apps/web/lib/adapter/handlers/docs.ts:145` 对 `body !== undefined` 且缺省 `expectedBotWriteEpoch` 抛既有 `MegaConflictError`（`409 MEGA_CONFLICT`）；`CI=true docs-save-epoch.spec.ts` 1/1（1.73s，旧载荷 `409` 且 DB 零修改、双人并发同 epoch 均 `200`）；强校验生效后 4 份真实服务端文档 Playwright E2E（`comment-ime`/`inline-format`/`ordered-list`/`publish`）**27/27 全绿**（24.6s，临时 PG 与子进程按 ER-14 清理）；`check-docs-links.sh` 144 链接 OK；`@megaui/web` typecheck/lint/build 全绿 | 已同步 `docs/implementation/chat-collab-protocol.md`（Enforce 升级窗 `409 MEGA_CONFLICT` 与回滚时序） | `73e1410` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-45` | `2026-12-06 03:10:55 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | `docs.ts::saveDoc` 仅在 Bot 分支（`actorBotId !== undefined`）执行 `SET LOCAL statement_timeout = 2000` 并支持 `beforeCommit` 与 `deadlineAt` 回滚围栏；`createDoc` 支持可选外部 `tx` 与 `actorBotId`；`CI=true docs.test.ts` 33/33（1.37s）；`@megaui/engine` typecheck 6/6 & lint/depcruise 0 错误 | `N/A`（纯内部 Bot 引擎事务原语） | `bee5a3f` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-11` | `2026-12-06 03:13:10 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 新增 `POST /api/mega/bot/v1/docs`（单事务 `createDoc(tx, actorBotId)` + `registerGrantResource(tx)` 返回 `201`）与 `GET`/`DELETE` `/api/mega/bot/v1/docs/[id]`（校验 Grant 资源集 + 委托人 ACL、`DELETE` 返 `405`）；`CI=true bot-api-docs-create-read.spec.ts` 1/1（1.42s）；`check-docs-links.sh` 144 链接 OK；`@megaui/web` typecheck 10/10 & lint/depcruise 0 错误 | 已同步 `docs/implementation/bot-delegated-api.md`（§2.5 Bot 文档新建与读取） | `123094b` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-38` | `2026-12-06 03:17:22 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | `internal-bridge.ts` 新增 `postInternalJson<T>` 并新建 `room-lock-client.ts`（`acquireRoomLock`/`verifyRoomLock`/`releaseRoomLock`，`1500ms` 单次超时、透传 `409`、配置异常/5xx/超时 fail-closed 且零泄露 `MEGA_COLLAB_INTERNAL_TOKEN`）并经 `@megaui/engine` 导出；`room-lock-client.test.ts` 6/6 + `internal-bridge.test.ts` 22/22（28/28）；`@megaui/engine` typecheck 6/6 & lint/depcruise 0 错误 | `N/A`（内部引擎桥接，遵循 GC-02 单一事实源） | `b3abdbd` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-23` | `2026-12-06 03:22:34 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | 新增 `PUT /api/mega/bot/v1/docs/[id]`（必填正整数 `expectedBodyRevision`、scope/Grant/ACL 校验、`acquireRoomLock` 活跃会话 `409 DOC_ACTIVE_COLLAB_SESSION`、`beforeCommit` `verifyRoomLock(1500)`/`deadlineAt(2500)` 失败回滚 `409 DOC_WRITE_LOCK_LOST`、双列 CAS 过期 `409 DOC_REVISION_CONFLICT`、强制带 `actorBotId` 版本快照与 `finally` `releaseRoomLock` 透传新分代）；`CI=true bot-api-docs-edit.spec.ts` 1/1（2.68s）；`check-docs-links.sh` 144 链接 OK；`@megaui/web` typecheck 10/10 & lint/depcruise 0 错误 | 已同步 `docs/implementation/bot-delegated-api.md`（§2.5 `PUT /docs/[id]`） | `3ea955c` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-12` | `2026-12-06 03:24:30 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | `packages/engine/src/services/members.ts::createChannel` 支持可选外部 `tx` 并新增 `POST /api/mega/bot/v1/channels`（`channels:write`、仅 `public`/`private`、`dm` 返 `403 BOT_DM_FORBIDDEN`、单事务建频道 + `registerGrantResource(tx)` 返回 `201` 含 `createdBy === delegatorUserId`）；`CI=true bot-api-channels-create.spec.ts` 1/1（2.84s）；`check-docs-links.sh` 144 链接 OK；`@megaui/engine` & `@megaui/web` typecheck/lint/depcruise 13/13 0 错误 | 已同步 `docs/implementation/bot-delegated-api.md`（§2.6 `POST /channels`） | `7e251ab` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-24` | `2026-12-06 03:26:51 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | `chat/{types,messages}.ts` 支持可选 `actorBotId` 持久化（人类保持 `NULL`）并新增 `POST /api/mega/bot/v1/channels/[id]/messages`（`channels:write`、`dm` `403 BOT_DM_FORBIDDEN`、Grant 资源集 + 委托人成员校验、返回 `201` 与最佳努力 `appendCollectionChild` 实时提示）；`CI=true bot-api-channels-messages.spec.ts` 1/1（2.64s）；`check-docs-links.sh` 144 链接 OK；`@megaui/engine` & `@megaui/web` typecheck/lint/depcruise 13/13 0 错误 | 已同步 `docs/implementation/bot-delegated-api.md`（§2.6 `POST /channels/[id]/messages`） | `3f3d78b` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-13` | `2026-12-06 03:29:56 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | `@megaui/core` 新增 `BotAttribution` 与 `Doc`/`DocVersion`/`ChatMessage` 可选 `botAttribution` 字段；`docs.ts` 与 `messages.ts` 读路径单次去重 `WHERE id IN (...)` 批量投影（无 N+1、人类记录零 `mega_bots` 查询、软停用历史 Bot 归因保留）；`CI=true attribution.test.ts` 1/1（2.18s）；命中 `T-1` 全仓 `typecheck` 12/12 & `lint` + `depcruise` 25/25 0 错误 | `N/A`（可选 DTO 增量字段，向后兼容） | `ba2570e` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-18` | `2026-12-06 03:31:29 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | `@megaui/ui` 新增无业务依赖纯展示组件 `BotAttributionBadge`（`data-testid="bot-attribution-badge"` + `aria-label`）并在 `ChatMessage` 增设可选 `attribution` 插槽（缺省 DOM 零变化）；`bot-attribution-badge.test.tsx` 4/4 + `chat-message.test.tsx` 5/5（9/9）；`pnpm run lint:deps` 0 违规（1390 modules）；`@megaui/ui` typecheck & lint 0 错误 | `N/A`（内部 UI 复合组件；页面接线随 `BOT-14`/`BOT-39` 同步） | `c3435ee` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-14` | `2026-12-06 03:35:40 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | `DocMetaSidebar` 与 `docs/[docId]/page.tsx` 接入双主体 `BotAttributionBadge`（当前文档 Bot 归因随人类保存自动隐藏，历史版本项按 `version.botAttribution` 永久保留）并成对补齐 `zh-CN`/`en` 双语键；`doc-bot-attribution.test.tsx` 2/2；`bot-keys.test.ts` 2/2；真实 Next standalone + tmpfs PG + Chromium `workspace-bot-docs.spec.ts` 1/1（5.1s，ER-14 全清理）；`check-docs-links.sh` 144 链接 OK；`@megaui/web` typecheck/lint/build 全绿 | 已新增 `apps/web/tests/e2e/catalog/workspace-bot-docs.md` 并同步 `TEST-CATALOG.md` | `ccb31fb` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-39` | `2026-12-06 03:38:07 UTC` | `PASS`（ER-05 自审 0 P0 / 0 P1） | `channels/[id]/page.tsx` 与 `message-list.tsx` 接入 `BotAttributionBadge` 并修正相邻消息折叠规则（比对 `author.id` 与 `botAttribution?.id ?? null`，人类/Bot 及不同 Bot 绝不误折叠，纯人类折叠零变化），成对补齐 `zh-CN`/`en` 键；`channel-bot-attribution.test.tsx` 1/1；`bot-keys.test.ts` 2/2；真实 Next standalone + tmpfs PG + Chromium `workspace-bot-channels.spec.ts` 1/1（4.5s，ER-14 全清理）；`check-docs-links.sh` 144 链接 OK；`@megaui/web` typecheck/lint/build 22/22 全绿（Phase 2 26/26 完工；另于 `5f64353` 补齐 6 引擎新文件 `// megaui-only` provenance 头通过 `provenance.test.ts`） | 已新增 `apps/web/tests/e2e/catalog/workspace-bot-channels.md` 并同步 `TEST-CATALOG.md` | `1fe063e`（+ `5f64353`） | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `REL-BOT-01` 成员 |
| `BOT-15` | `2026-12-06 03:46:57 UTC` | `PASS`（7 表面书面兼容审计全 `PASS`，判定 `patch`：`0.45.4 -> 0.45.5`；严格 no-code / no-config） | 最终树（`5f64353`）逐文件 20/20 VER 零跳过全绿：`migrate.test.ts` 32/32、`role-scope.test.ts` 71/71、13 份新增 HTTP 契约 13/13、4 份 Bot 真实 Chromium E2E 4/4（`admin-bots` 6.1s/`bot-grants` 3.9s/`bot-docs` 4.8s/`bot-channels` 4.2s）与真实服务端 `workspace-docs-publish.spec.ts` 3/3（6.7s）；命中 `T-5` 全量 `CMD-01` typecheck 12/12、`CMD-03` lint + depcruise 13/13、`CMD-02` build 全绿、`CMD-05`（`CI=true vitest run --maxWorkers=6`）**419 passed / 4 skipped（423 files）、3674 passed / 6 skipped（3680 tests）、0 failed（119.38s）**；全部 7 项 `scripts/check-*.sh`（`docs-links` 144 OK / `env-placeholders` / `env-comments` / `secret-keys` / `brand-residue` / `licenses` 691 pkgs / `public-assets`）全绿（ER-14 全清理） | 书面产出 `ADR-BOT-06` 7 表面兼容结论（含核对 `README.md`/`README.zh.md` 无需增补）；`libra status --short` 仅含 3 份计划文档 | `3157a5d` | 本地不推送窗口（随 `BOT-16` 统一推送验收） | `no-release`（`C/D coverage from: self + BOT-16`） |
| `BOT-16` | `2026-12-06 04:45:00 UTC` | `PASS`（`BOT-15` 7 表面审计 `patch`：`0.45.4 -> 0.45.5`；`megaui` `package.json` 保持 `0.1.0` 不动；唯一权威版本面 `../mega2/Cargo.toml = "0.45.5"` + `Cargo.lock` 刷新） | `megaui` 最终待提交树全量本地 C 门（`CMD-01` 12/12、`CMD-03` + `depcruise` 13/13、`CMD-02` build、`CMD-05` 419 passed / 3674 passed / 0 failed、7 项 `scripts/check-*.sh`）全绿；经用户授权落地的 CI ripgrep 复用修复 `f418ea14c336`（`tests/guards/ci-ripgrep.test.ts` 17/17 + `docs/configuration.md`）使 `megaui` `ci.yml` 绿灯；`mega2` `0.45.5` 本地门与 `repository-gates.yml` 全绿 | `N/A`（全部实现与 E2E 目录文档已在前驱卡同步；本卡撰写双仓 5 段式人工 Release note；`f418ea14c336` 同步 `docs/configuration.md`） | `megaui`: `9ba257e` + 授权 CI 修复 `f418ea14c336aa4159f7f060e2f87ec21edb14ef`；`mega2`: `35079309c910c7e91def0927863c62db11a8c87c` | `megaui` `ci.yml` / `quality` run `47606302733` **`success`**；`mega2` `repository-gates.yml` / `linux` run `47611041768` **`success`** | 双仓同版本 **`v0.45.5`**：`megaui` 标注 tag `d8be49697237bc4d639203060a2ed12cabb69721` 两步解引用 = `f418ea14c336aa4159f7f060e2f87ec21edb14ef`、[megaui v0.45.5](https://github.com/gitmono-dev/megaui/releases/tag/v0.45.5)、`docker.yml` run `47635065333` **`success`**（8/8 jobs）；`mega2` 标注 tag `7872d2c37de2b77ebcbf80c35f234647aa7e8d9c` 两步解引用 = `35079309c910c7e91def0927863c62db11a8c87c`、[mega2 v0.45.5](https://github.com/gitmono-dev/mega2/releases/tag/v0.45.5)、`docker.yml` run `47635082874` **`success`**（全 jobs） |
| `BOT-17` | `2026-12-06 10:08:00 UTC` | `PASS`（组外终态纯文档收口，严格 3 文件暂存集、零版本面改动、零未脱敏凭据） | 精确 3 文件暂存集校验通过（仅 `docs/plan/{README,plan-20261201-bot-admin-delegated-api,plan-status}.md`）；版本面零变更守卫通过（`../mega2` `libra status --short` 为空、`megaui` `package.json` 零差异）；零未脱敏 `mbot_`/`mgrant_` 扫描 0 命中；最终树 `CMD-01`、`CMD-03`（含 `lint:deps`）、`CMD-02` 与全部 7 项 `scripts/check-*.sh`（含 `check-docs-links.sh` 退出码 0）全绿（同代码树 `f418ea14c336` 的 `CMD-05` 已由 `ci.yml` `47606302733` 与 `BOT-15` 419/419 全绿覆写） | 已推进全部 44 张活动卡为 `done` / `complete`，同步 `plan-status.md`（§5.0 正式关闭 `DEFER-ADM-02`、§6 收口 `DEP-BOT-01..04`、§7 增补已收口条目）与 `docs/plan/README.md` | 本卡纯文档收口提交（推至 `megaui/main`） | 终止链末端提交例外：本卡自身触发的 `ci.yml` / `quality` 留待 `plan-status.md` 下一次例行同步补记 | `Version increment = N/A`；正式关闭 `DEFER-ADM-02` 与 `DEP-BOT-01..04` |

## Review log

Result 只允许 `PASS` 或 `FAIL`。`FAIL` 必须列出全部 P0/P1 并在下一轮复审闭环。

| Round | Scope | Result | P0/P1 | P2 处置 | Evidence |
|---|---|---|---|---|---|
| R1 | 全计划与索引双审（Codex + Claude） | `FAIL` | Codex：0 P0 / 6 P1；Claude：0 P0 / 9 P1 | R2 已全量吸收两轮共 12 项 P2 | R2（`2026-12-01 19:07:01 UTC`）完成修订并提交双审 |
| R2 | 全计划与索引双审（Codex + Claude） | `FAIL` | Codex：0 P0 / 4 P1；Claude：0 P0 / 2 P1 | R3 已全量吸收 Claude 全部 9 项 P2 | R3（`2026-12-01 19:31:19 UTC`）增拆至 30 卡并提交双审 |
| R3 | 全计划与索引双审（Codex + Claude） | `FAIL` | Claude：1 P0 + 4 P1；Codex：0 P0 / 6 P1 | R4 已全量吸收 Codex 2 P2 + Claude 14 P2 | R4（`2026-12-01 20:15:35 UTC`）拆至 42 卡并提交双审 |
| R4 | 全计划与索引双审（Codex + Claude） | `FAIL` | **Claude：1 P0**（`BOT-40` 强制 `expectedBotWriteEpoch` 破坏 `page.tsx:279` 版本恢复与 3 份直接 `/save` E2E）+ **11 P1**（无效 `--filter ... test`/`test:e2e`/`turbo run test` 与缺 `CI=true`/`--reporter=verbose`、不存在的 `schema.test.ts`/`docs/architecture/`/`docs/user-guide/` 及缺 `TEST-CATALOG.md`、不存在的 `megaui_app`/`megaui_admin` 角色、`BOT-01` 早于 `BOT-25` 打红 CI、`BOT-40` 早于 `BOT-41` 打坏人类保存、客观命中 `Full-suite trigger` 写「否」、`BOT-19`/`35`/`05` 复合谓词超限、缺模板强制章节与 G-12 逐字原话、`BOT-16`/`17` 错改 `package.json` 版本面、`workspace-collab.spec.ts` 虚证与 `BOT-15` 写集越界、分代重载旧草稿覆盖 Bot 正文）；**Codex：0 P0 / 7 P1**（同主干推送破坏窗口、缺 `use-doc-presence.ts` 与 `embed-live.tsx` 分代迁移、无效包 `test` 脚本、`BOT-15` 写集与 `self + BOT-16`、单谓词审计、`BOT-16` ER-08 版本面、`REL-BOT-01` 逐字原话）——已于 R5 全量根治闭环 | R5 全量吸收 Codex 1 P2（`BOT-15` 精确 `13` 份契约套件）与 Claude 全部 11 P2（`BOT-36` 升 `M`、`BOT-07` 去根 `.` 落点、修正过时行号锚点与 `message-list.tsx:96` 描述、固定 `../mega2@c4a43193447d` 参照、补齐 `ER-14` 与模板表格列、`BOT-30` 移除既有现状 AC6、`BOT-37`/`BOT-42` 复用 `internal-api.ts:32` `timingSafeTokenEqual`、`BOT-28` 显式保留 `error.reason`、`BOT-29`/`BOT-23` 强制 Bot 编辑写 `mega_doc_versions`、`BOT-41` 补 `400` 刷新提示、同步 `CMD-03` 文本） | R4 评审于 `2026-12-01 20:23:15 UTC` 完成；R5（`2026-12-01 20:42:21 UTC`）增拆至 44 卡并提交 Codex + Claude R5 复审 |
| R5 | 全计划与索引双审（Codex + Claude） | `FAIL` | **P0：无**；Codex 3 P1（`BOT-29` Expand 未改 `shared.ts` 导致迁移期字段被 Zod 剥离、升级前已开旧标签页仍跑旧 JS 无法用新提示处理 `400`、`BOT-44` 改 3 份 E2E 未同步 `catalog/*.md` 与 `TEST-CATALOG.md`）+ Claude 3 P1（`BOT-25` 先于 `BOT-01` 破坏 Drizzle 快照链、`BOT-29` 缺 HTTP Expand 与 `BOT-40`/`BOT-15` 缺强校验后文档 E2E 回归、`BOT-40` 混装 Enforce 开关与 Bot 侧 `createDoc(tx)` 违反 G-01）——已于 R6 全部闭合 | R6 全量吸收 Codex 2 P2 与 Claude 4 P2（动态绑定 `plan-status.md` 精确行号消除偏移、显式声明用户外键 `ON DELETE RESTRICT`、`BOT-31` 双写 `feishu-login.md` 与 `system-admin.md` 并精准界定 `assertRuntimeRoleScope` 职责、`BOT-30` 扩展既有 `collab.test.ts`、全篇汇总对齐全部 7 份 E2E 目录） | R5 评审于 `2026-12-01 20:47:20 UTC` 完成；R6（`2026-12-01 21:00:56 UTC`）并回 `BOT-25` 至 `BOT-01` 并拆出 `BOT-45`（维持 44 卡）并提交 Codex + Claude R6 复审 |
| R6 | 全计划与索引双审（Codex + Claude） | `FAIL` | **P0：无**；Codex 1 P1（`BOT-23` 上线后单独回滚 `BOT-40` 会因过渡期允许省略 epoch 重新打开静默覆盖窗口）+ Claude 2 P1（`MegaConflictError` 固定产出 `MEGA_CONFLICT` 而非未注册的 `BOT_EPOCH_REQUIRED`/`BOT_EPOCH_CONFLICT`；`workspace-docs-edit.spec.ts:99-131` 全程 mock `/save` 不能充当最终树真实服务端保存证据）——已于 R7 全部闭环 | R7 全量吸收 Codex 1 P2 与 Claude 5 P2（修正测试矩阵缺省 `409 MEGA_CONFLICT`/非法 `400`、修正 ER-04 41 卡区间表述、`BOT-29` 同卡补齐 ER-06 `document-page-features.md`、`BOT-45` 将 `statement_timeout=2000` 严格限定于 `actorBotId` Bot 分支、`BOT-31` 增加 4 表 `BEFORE TRUNCATE` 触发器并精准界定 `assertRuntimeRoleScope` 仅飞书 `NODE_ENV=production` 生效） | R6 评审于 `2026-12-01 21:05:52 UTC` 完成；R7（`2026-12-01 21:09:36 UTC`）全量闭环且实测 `check-docs-links.sh` 退出码 0，提交 Codex + Claude R7 复审 |
| R7 | 全计划与索引双审（Codex PASS + Claude PASS） | `PASS` | **P0：无；P1：无**（Codex R7：`VERDICT: PASS`［0 P0 / 0 P1 / 2 P2］；Claude R7：`VERDICT: PASS`［0 P0 / 0 P1 / 7 P2］，并实测 `bash scripts/check-docs-links.sh` 退出码 0；R6 全部 3 项 P1 在同一冻结修订上彻底闭环） | 保留 Codex 2 P2 与 Claude 7 P2 非阻断实施期提示（`feishu-login.md:636-637` 精确行号与飞书 production 强拒绝措辞、区分 `mega_bot_grant_resources` 仅挂 `BEFORE TRUNCATE` 与按表权限拒 `DELETE`、性能汇总注明 `statement_timeout=2000ms` 仅限 Bot 分支、标注 4 份代表性真实服务端 E2E 与冲突提示需手动刷新、引用 `adapter/errors.ts:41,162-163`）供开工刷锚时一并打磨 | 双评审于 `2026-12-01 21:20:48 UTC` 在同一冻结修订上双双给出 `VERDICT: PASS`；执行精确三文件签名提交并推送 `origin/main` |

## 非目标与延后项

| ID | 延后内容 | 原因 | 重启条件 | 承接位置 |
|---|---|---|---|---|
| `DEFER-BOT-01` | Bot 以 Yjs 协作者身份实时接入活文档房间协同编辑，以及多实例 `collab-server` 分布式写锁 | 首期安全不变式由 PG `bot_write_epoch` / `body_revision` 原子 CAS 与分代房间隔离保障（单实例 `collab-server` 写锁仅作为活跃会话防打扰守卫）；Yjs Bot CRDT 共编与多实例分布式锁需要独立设计与压测 | 业务要求同屏实时共编或 `collab-server` 横向扩展多实例时 | 后续专项 ADR + 新日期计划 |
| `DEFER-BOT-02` | Bot 文档 Markdown 双向导入/导出接口 | 依赖 `DEFER-RN-22` 解决 Markdown 与 Lexical 节点有损转换规则 | `DEFER-RN-22` 收口冻结转换契约后 | 新日期计划 |
| `DEFER-BOT-03` | 外部 Agent 发起异步 Grant 审批请求流（非 UI 同步） | 首期为杜绝未请求弹窗轰炸锁定仅 UI 同步签发 | 存在受控异步通知中心与防骚扰限流机制后 | 后续专项 ADR |
| `DEFER-BOT-04` | Bot 代理 CL `labels` / `assignees` / `reviewers` / `code_review` HTTP 协作写接口 | `../mega2@c4a43193447d` 已移除对应 HTTP 路由（`api/router/mod.rs:79-94`），`megaui` live 模式（`handlers/cls.ts:201-216`）当前仅支持 `comment` 与状态变更 | `mega2` 与 `megaui` 重新建立并发布对应 live HTTP 契约后 | 后续专项计划 |

## 完成判据

- [x] 全部 44 张任务卡满足 `G-01..G-12`：全部代码/迁移卡 `AC ≤ 8`、`VER ≤ 8`、零复合谓词、落点合规、零未登记 `EX-*`，「任务卡粒度审计表」与各卡 `Granularity` 行逐字段一致。
- [x] 所有非延后任务的 acceptance criteria 已满足，且 `Lifecycle=done` **且** `Acceptance=complete`（ER-04）。
- [x] 所有任务的 Verification 命令均为仓库真实可执行命令并已运行登记，必需用例零跳过，测试外部资源已按 ER-14 完整清理。
- [x] **计划完成门 / 全量收口门（ER-13）：** 在 `BOT-16` 最终待提交树与 `BOT-17` 上均跑通 `CMD-01`、`CMD-03`（含 `//#lint:deps`）、`CMD-05`（`CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run`）、`CMD-02`、CI 静态守卫脚本（`scripts/check-*.sh`），并在 `BOT-15` 逐文件跑通 2 份数据库迁移/角色测试、13 份新增 HTTP 契约测试（含双人同 epoch 零 `409`）、4 份新增 Bot E2E 与真实服务端 `workspace-docs-publish.spec.ts`（及 `BOT-40` 强校验后全绿的 4 份真实服务端文档回归 E2E）。
- [x] 「兼容与文档收口」全部条目已勾选，且 `bash scripts/check-docs-links.sh` 退出码 0。
- [x] 每张卡的 `Rollback mode` 已验证或登记不可验证的原因（`BOT-01`/`BOT-31` 前滚迁移已通过 `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose` 与 `role-scope.test.ts` 验证）。
- [x] 代码 review 最终结论为 `PASS`，P0/P1 全部关闭。
- [x] `BOT-15` 经 `ADR-BOT-06` 7 表面兼容审计确认 `patch` 足够，且 `BOT-16` 以 `../mega2/Cargo.toml` 为唯一权威版本面完成唯一双仓同版本 `patch` 发布、两仓本地与远端两步解引用标注 tag `v<version>` 一致、两仓人工 GitHub Release 与两仓 `docker.yml`（`release-gate` / `build` amd64 & arm64 / `docker`）全绿（唯一 tag Docker D 不可延期）。
- [x] 本计划未新建证据文件或证据文件夹；验收摘要、计数、提交 SHA、run ID 与门结果均写在「实施证据汇总」内（`BOT-17` 自身推送的 `ci.yml` 按终止链末端提交例外由 [`plan-status.md`](plan-status.md) 补记）。
- [x] 「修订历史」已记录成稿后的全部规范性变更（G-09），新行带 UTC 秒级时间。
- [x] [`plan-status.md`](plan-status.md)（§5.0 标记 `DEFER-ADM-02` 收口、§6 收口 `DEP-BOT-01..04`）与 [`README.md`](README.md) 已同步本计划最终状态。
