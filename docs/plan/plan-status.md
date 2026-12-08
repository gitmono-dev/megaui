# megaui 计划执行状况总表（plan-status.md）

> **最后快照：** `2026-12-06 10:08:00 UTC`（仓库基线 `megaui` `origin/main` `f418ea14c336`、`mega2` `origin/main` `35079309c910`；最新已发布双仓稳定版本 **`v0.45.5`**［`plan-20261201-bot-admin-delegated-api.md` `BOT-16`/`BOT-17` 已收口，`DEFER-ADM-02` 已正式关闭］；模板 [`plan-template.md`](plan-template.md) `v1.0`）
>
> **本文件是 `megaui` 全仓计划的单一执行状况视图**，按任务卡粒度汇总每一份计划的执行状态，并登记计划内的延后决策/实施项（`DEFER-*`）与跨计划/外部依赖（`DEP-*`）。**任何执行计划的 Agent 在完成或推进一张任务卡时，必须在同一精确提交中同步更新本文件**；新建计划时必须在「一、计划一览」与 [`README.md`](README.md) 各登记一行，并把本文件的更新义务写入新计划的「使用规则」或修订历史。
>
> **维护规则（强制）**
>
> 1. 每张卡的状态推进（`pending` → `in-progress` → `blocked` → `done`，`Acceptance` 随 ER-04 在空 / `locally-accepted` / `remote-pending` / `complete` 间转移）都在「一、计划一览」对应行及对应展开小节同步更新，并附提交 SHA / 版本 / 时间（`YYYY-MM-DD HH:MM:SS UTC`）。
> 2. 计划收口、拆卡、合并发布、新增或关闭 `DEFER-*`、`DEP-*` 状态变化，同步更新「五、延后决策或实施项」与「六、跨计划依赖」两节。
> 3. 新建计划：在「一、计划一览」加一行（类别、状态、一句话进度），并在「二、未启动的计划与卡」或「三、实施中的计划与当前卡」落位。
> 4. 以「一、计划一览」表为权威，其余小节是它的展开视图；冲突时以各计划文件内任务卡自身的 `Lifecycle / Acceptance` 及 [`README.md`](README.md) 交叉核对后修正。
> 5. 状态快照时间见本文件头，格式为 `YYYY-MM-DD HH:MM:SS UTC`（24 小时制、UTC、精确到秒）。每次更新必须把快照时间改为本次写入时的 UTC 时钟时间，便于多个 Agent 区分先后；已写下的纯日期历史记录保持原样，不补写时间。
> 6. 证据只写入对应计划文件，不新建证据文件或证据文件夹；采用终止链末端提交例外的纯文档记账提交，其推送后的 `ci.yml` / `quality` 远端观察结果由本文件下一次例行同步补记。

---

## 一、计划一览

状态列取值：`未启动` / `实施中` / `已收口` / `已排期`（设计计划，尚未执行）；历史被替代计划记为 `已取代`。`megaui` 无 `issues/` 目录；长期能力路线图见 [`plan-long.md`](plan-long.md)，全部可执行任务均拆入本目录下的日期计划（`plan-YYYYMMDD[-<words>].md`）。

| 计划 | 类别 | 状态 | 一句话进度（卡片状态） |
|---|---|---|---|
| [`plan-20261201-bot-admin-delegated-api.md`](plan-20261201-bot-admin-delegated-api.md) | Bot 管理后台、短期动态 Grant 与专用 Bot API（Plan B · 承接并关闭 `DEFER-ADM-02`） | 已收口 | **已收口（44 / 44 张活动卡 `done` / `complete`）**。完成双仓协同 `patch` 发布 **`v0.45.5`**（`megaui` `f418ea14c336`［`BOT-16` `9ba257e` + 用户授权 CI ripgrep 修复 `f418ea14c336`］/ `ci.yml` `47606302733` `success` / tag `d8be49697237` / [megaui v0.45.5](https://github.com/gitmono-dev/megaui/releases/tag/v0.45.5) / `docker.yml` `47635065333` `success`；`mega2` `35079309c910` / `repository-gates.yml` `47611041768` `success` / tag `7872d2c37de2` / [mega2 v0.45.5](https://github.com/gitmono-dev/mega2/releases/tag/v0.45.5) / `docker.yml` `47635082874` `success`）；已正式关闭 §5.0 `DEFER-ADM-02` 与 §6 `DEP-BOT-01..04`；`BOT-17` 自身 `ci.yml` / `quality` 按终止链末端提交例外留待本文件下一次例行同步补记。最近更新：`2026-12-06 10:08:00 UTC`。 |
| [`plan-20261201-human-session-guard.md`](plan-20261201-human-session-guard.md) | 认证安全（人类会话守卫与 `get-session` 隔离） | 已收口 | **已收口（7 / 7 张活动卡 `done` / `complete`）**。完成双仓协同 `patch` 发布 **`v0.45.2`**（`megaui` `50ef3a3268d4` / `ci.yml` `46957150897` `success` / tag `2439c459ab9d` / [megaui v0.45.2](https://github.com/gitmono-dev/megaui/releases/tag/v0.45.2) / `docker.yml` `46966543354` `success`；`mega2` `3d836c2a21fe` / `repository-gates.yml` `46911002763` `success` / `mono-engine-deploy.yml` `46908226587` `success` / tag `bcbd22f93ec8` / [mega2 v0.45.2](https://github.com/gitmono-dev/mega2/releases/tag/v0.45.2) / `docker.yml` `46966515526` `success`）；已交付 `DEP-HSG-03`（解除 `DEP-BOT-01`）与 `DEP-HSG-04` 跨仓移交证据；`HSG-05` 自身 `quality` 按终止链例外留待下一次例行同步补记。最近更新：`2026-12-02 21:03:54 UTC`。 |
| [`plan-20261128-system-admin.md`](plan-20261128-system-admin.md) | 系统管理员后台 | 已收口 | **已收口（36 / 36 张活动卡 `done` / `complete`）**。随 Stage 0 双仓协同发布 **`v0.45.1`** 收口（`megaui` `79428c1` / `ci.yml` `46747875907` `success` / `docker.yml` `46850346556` `success` / [megaui v0.45.1](https://github.com/gitmono-dev/megaui/releases/tag/v0.45.1)；`mega2` `a9091f0` / `repository-gates.yml` `46776248406` `success` / `docker.yml` `46850325190` `success` / [mega2 v0.45.1](https://github.com/gitmono-dev/mega2/releases/tag/v0.45.1)）。`DEFER-ADM-02` 已由 `plan-20261201-bot-admin-delegated-api.md` 承接。最近更新：`2026-12-02 09:42:00 UTC`。 |
| [`plan-20261126-docs-editor-input-backlinks.md`](plan-20261126-docs-editor-input-backlinks.md) | 文档模块（编辑器基础输入与反向链接） | 已收口 | **已收口（23 / 23 张活动卡 `done` / `complete`）**。全部 21 张前置卡及 `RN-23`/`RN-24` 随 Stage 0 双仓协同发布 **`v0.45.1`** 收口（`megaui` `79428c1` / `ci.yml` `46747875907` `success` / `docker.yml` `46850346556` `success` / [megaui v0.45.1](https://github.com/gitmono-dev/megaui/releases/tag/v0.45.1)；`mega2` `a9091f0` / `repository-gates.yml` `46776248406` `success` / `docker.yml` `46850325190` `success` / [mega2 v0.45.1](https://github.com/gitmono-dev/mega2/releases/tag/v0.45.1)；含 `RN-46` 一期升级与止损说明原文及 `0022..0032` 迁移清单）。最近更新：`2026-12-02 09:42:00 UTC`。 |
| [`plan-20261118.md`](plan-20261118.md) | 认证与企业登录（飞书邮箱验证码最小登录） | 已收口 | **65 / 65 张非延后卡全部 `done` / `complete`**（含 2026-11-22 新增 `FSL-181..184`）。全计划完成 3 次双仓协同发布：`v0.43.1`（`FSL-66`，`REL-01`）、`v0.43.2`（`FSL-39`）、最终版本 **`v0.44.0`**（`FSL-144`，`REL-02` 唯一末尾发布点，megaui `7adb75d` / mega2 `c8b49fc`；[megaui Release](https://github.com/gitmono-dev/megaui/releases/tag/v0.44.0)、[mega2 Release](https://github.com/gitmono-dev/mega2/releases/tag/v0.44.0)；megaui `docker.yml` run `45077896393` 与 mega2 `docker.yml` run `45077919909` 全 `success`；终态状态提交 `d5513a9`）。旧企业模式代码与表已清零并经真实租户手工验证（`FSL-143`）。 |
| [`plan-20261117.md`](plan-20261117.md) | 认证与企业登录（飞书真实租户端到端登录） | 已取代 | **已被 [`plan-20261118.md`](plan-20261118.md) 取代**；门禁引导卡 `FSL-38`、`FSL-22`、`FSL-29`、`FSL-71`、`FSL-72`、`FSL-43`、`FSL-66`、`FSL-39`（8 张）迁入新计划沿用编号并全部完成，其余卡作废、不执行；原文保留作历史记录。 |

---

## 二、未启动的计划与卡

### `plan-20261201-bot-admin-delegated-api.md`（Bot 管理后台、短期动态 Grant 与专用 Bot API，44 张活动卡全串行；原 `BOT-25` 已并回 `BOT-01` 退役）

执行顺序：`BOT-01 → BOT-31 → BOT-02 → BOT-32 → BOT-19 → BOT-03 → BOT-33 → BOT-26 → BOT-04 → BOT-27 → BOT-05 → BOT-34 → BOT-06 → BOT-20 → BOT-35 → BOT-07 → BOT-21 → BOT-36 → BOT-08 → BOT-22 → BOT-09 → BOT-10 → BOT-37 → BOT-42 → BOT-28 → BOT-29 → BOT-30 → BOT-41 → BOT-44 → BOT-43 → BOT-40 → BOT-45 → BOT-11 → BOT-38 → BOT-23 → BOT-12 → BOT-24 → BOT-13 → BOT-18 → BOT-14 → BOT-39 → BOT-15 → BOT-16 → BOT-17`（`REL-BOT-01`：G-12 megaui 成员逐卡推送变体，独立 no-code 7 表面兼容审计卡 `BOT-15` 补记 `BOT-39`，唯一双仓 `patch` 发布点 `BOT-16` 补记 `BOT-15` 并仅递增 `../mega2/Cargo.toml`，组外终态仅证据收口 `BOT-17` 并关闭 `DEFER-ADM-02`）。开工前置：`DEP-BOT-01`（`HSG-05` 收口）、`DEP-BOT-02`（`../mega2` `SPB` 契约对齐与收口）与 `DEP-BOT-04`（`SPB` 双仓发版完成）。R7 双审 PASS 已入库（`2026-12-01 21:20:48 UTC`）。

| Phase | 卡 | 简述 | 类型 | Lifecycle / Acceptance | 说明 |
|---|---|---|---|---|---|
| Phase 0 | `BOT-01` | Drizzle Bot/Token/Grant Schema + `drizzle-kit generate` 前滚迁移 `0033_bot_tables_and_doc_epochs.sql` 与快照链 | `migration` | `done` / `complete` | `5eed78c6adbf`（`2026-12-05 12:32:00 UTC`）：全仓门全绿；远端超时后 `2026-12-06 01:50:28 UTC` 批准转 G-12 本地窗口 + `6d87604eab89` `tmpfs` 修复，统一于 `BOT-16` 验证 |
| Phase 0 | `BOT-31` | PG `BEFORE DELETE`/`BEFORE TRUNCATE` 触发器与 GC-15 非 owner 授权规范（双文档同步） | `migration` | `done` / `complete` | `8d9d88bdc7e4`（`2026-12-06 01:54:00 UTC`）：`0034_bot_delete_triggers.sql` + 双文档，全仓 `CMD-01`/`02`/`03`/`05` 全绿，G-12 本地签名提交 |
| Phase 0 | `BOT-02` | `@megaui/engine` Bot `createBot`/`getBot`/`listBots` 与输入校验 | `implementation` | `done` / `complete` | `cad6c17`（`2026-12-06 01:57:30 UTC`）：`bots.test.ts` 7/7 + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 0 | `BOT-32` | `@megaui/engine` Bot `updateBot`、软停用级联与 `reactivateBot` | `implementation` | `done` / `complete` | `b194bdb`（`2026-12-06 01:59:00 UTC`）：`bots.test.ts` 9/9 + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 0 | `BOT-19` | `@megaui/engine` Bot Token 2 槽并发锁、一次性明文与 `timingSafeEqual` | `implementation` | `done` / `complete` | `7f77db8`（`2026-12-06 02:01:00 UTC`）：`tokens.test.ts` 3/3 + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 0 | `BOT-03` | `@megaui/engine` Grant `issueBotGrant` TTL 与 scope/path 子集校验 | `implementation` | `done` / `complete` | `5f787cd`（`2026-12-06 02:03:00 UTC`）：`grants.test.ts` 2/2 + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 0 | `BOT-33` | `@megaui/engine` Grant `mgrant_` 一次性秘密、`listUserBotGrants` 与 `revokeBotGrant` | `implementation` | `done` / `complete` | `8185396`（`2026-12-06 02:04:40 UTC`）：`grants.test.ts` 3/3 + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 0 | `BOT-26` | `@megaui/engine` Grant 运行时 `grant ∩ bot` 交集（含混合 Grant）与事务登记 | `implementation` | `done` / `complete` | `49fbd57`（`2026-12-06 02:06:30 UTC`）：`bots+tokens+grants` 16/16 + typecheck/lint 全绿（Phase 0 完成），G-12 本地签名提交 |
| Phase 1 | `BOT-04` | `/api/mega/system-admin/bots/**` Bot CRUD/停用/启用 BFF 与审计 | `implementation` | `done` / `complete` | `9b8cb9a`（`2026-12-06 02:10:00 UTC`）：`system-admin-bots.spec.ts` + docs + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 1 | `BOT-27` | `/api/mega/system-admin/bots/:id/tokens/**` 轮换/吊销 BFF 与零明文审计 | `implementation` | `done` / `complete` | `7ed72f8`（`2026-12-06 02:12:00 UTC`）：`system-admin-bot-tokens.spec.ts` + docs + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 1 | `BOT-05` | `/[lang]/workspace/admin/bots` 后台页、Bot CRUD 表单与双语 i18n | `implementation` | `done` / `complete` | `a1a5a97`（`2026-12-06 02:14:30 UTC`）：`admin-bots-panel.test.tsx` + `bot-keys.test.ts` + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 1 | `BOT-34` | Admin Bot Token 轮换 UI、一次性明文弹窗与 Playwright E2E | `implementation` | `done` / `complete` | `68243ef`（`2026-12-06 02:18:30 UTC`）：`bot-token-once-dialog.test.tsx` + `workspace-admin-bots.spec.ts` E2E 1/1（7.7s）+ catalog/lint 全绿，G-12 本地签名提交 |
| Phase 1 | `BOT-06` | 人类同步动态 Grant BFF `/api/mega/bot-grants/**` | `implementation` | `done` / `complete` | `698b0be`（`2026-12-06 02:20:30 UTC`）：`bot-grants.spec.ts` + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 1 | `BOT-20` | 设置页 `"bot-grants"` 分区、Grant 列表、一键吊销与双语 i18n | `implementation` | `done` / `complete` | `4bb987f`（`2026-12-06 02:22:30 UTC`）：`bot-grants-section.test.tsx` + `bot-keys.test.ts` + `bot-delegated-api.md` + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 1 | `BOT-35` | 同步 Grant 授权弹窗（TTL/一次展示/倒计时/零 Token）与 E2E | `implementation` | `done` / `complete` | `92e63c7`（`2026-12-06 02:25:30 UTC`）：`bot-grant-dialog.test.tsx` + `workspace-bot-grants.spec.ts` E2E 1/1（5.7s）+ catalog/lint 全绿（Phase 1 完成），G-12 本地签名提交 |
| Phase 2 | `BOT-07` | 60s HS256 `X-Mega-Service-Assertion` 签名器与运行期懒读配置 | `implementation` | `done` / `complete` | `0fca060`（`2026-12-06 02:28:00 UTC`）：`assertion-jwt.test.ts` + 4 项 env/secret/docs 守卫 + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-21` | `/api/mega/bot/v1/**` 双凭据中间件、无会话 FSL-156 解析与空路径分流 | `implementation` | `done` / `complete` | `7909de9`（`2026-12-06 02:30:30 UTC`）：`bot-api-auth.spec.ts` + docs + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-36` | `GET /api/mega/bot/v1/whoami`、零凭据回显与 `HSG` `get-session` 回归 | `implementation` | `done` / `complete` | `d991916`（`2026-12-06 02:32:00 UTC`）：`bot-api-whoami.spec.ts` + docs + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-08` | Mega2 共享代理与 Bot Code 只读路由（含 `/tree/{content-hash,dir-hash}`） | `implementation` | `done` / `complete` | `8d88665`（`2026-12-06 02:36:10 UTC`）：`bot-api-code.spec.ts` + docs + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-22` | Bot CL 只读与真实 3 类 CL 协作写代理（禁 `merge`/`close`/`reopen`） | `implementation` | `done` / `complete` | `7fbad1c`（`2026-12-06 02:38:30 UTC`）：`bot-api-cls.spec.ts` + docs + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-09` | Bot Traces 只读 9 端点代理（同形 `404` 与零 transcript 日志） | `implementation` | `done` / `complete` | `bac11d6`（`2026-12-06 02:40:20 UTC`）：`bot-api-traces.spec.ts` + docs + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-10` | 分代文档房间命名（`:e<N>`）与 `apps/collab-server/tsconfig.test.json` | `implementation` | `done` / `complete` | `f96bbe4`（`2026-12-06 02:42:10 UTC`）：`container.test.ts` 6/6 + `rooms.test.ts` 5/5 + `tsconfig.test.json` + T-1 全仓 typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-37` | `collab-server` `room-lock.ts` 与 `POST /internal/room-lock/acquire` | `implementation` | `done` / `complete` | `055f984`（`2026-12-06 02:43:45 UTC`）：`room-lock.test.ts` 4/4 + `tsconfig.test.json` + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-42` | `collab-server` `POST /internal/room-lock/{verify,release}` 与分代下限驱逐 | `implementation` | `done` / `complete` | `ffe1161`（`2026-12-06 02:45:20 UTC`）：`room-lock.test.ts` 7/7 + `tsconfig.test.json` + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-28` | `collab-server` `onAuthenticate` 锁门、`error.reason` 透传与 `reset` `409` | `implementation` | `done` / `complete` | `411d98e`（`2026-12-06 02:47:40 UTC`）：`server.integration.test.ts` 7/7 + `chat-collab-protocol.md` + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-29` | Expand：PG `saveDoc` 双列 CAS（`epoch>1` 缺省即 `409`）+ HTTP 可选透传 + Bot 强制版本快照 | `implementation` | `done` / `complete` | `e76d43f`（`2026-12-06 02:52:20 UTC`）：`docs.test.ts` 32/32 + `docs-save-epoch.spec.ts` 1/1 + docs + T-1 全仓 typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-30` | 前端 `collab.tsx` `room-write-locked` 重试与 `doc-epoch-stale` 上报 | `implementation` | `done` / `complete` | `27c8b17`（`2026-12-06 02:54:20 UTC`）：`collab.test.ts` 15/15 + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-41` | 前端 `doc-writer.tsx` 分代房间、队列基线与分代重载草稿只读隔离 | `implementation` | `done` / `complete` | `06a83f7`（`2026-12-06 02:57:40 UTC`）：`doc-writer-epoch.test.tsx` 1/1 + 双文档 + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-44` | 文档版本恢复 `page.tsx:279` 与 3 份 E2E（含 catalog）迁移至 `expectedBotWriteEpoch` | `implementation` | `done` / `complete` | `ce82f33`（`2026-12-06 03:03:20 UTC`）：`doc-restore-epoch.test.tsx` 1/1 + 3 份真实 E2E 24/24（24.3s）+ catalog/docs + build/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-43` | Presence (`use-doc-presence.ts`) 与 Live Embed (`embed-live.tsx`) 迁移至分代房间名 | `implementation` | `done` / `complete` | `f71947e`（`2026-12-06 03:05:50 UTC`）：`embed.test.ts` 11/11 + `use-doc-presence.test.tsx` 1/1 + `embed-live.test.tsx` 8/8 + docs + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-40` | Enforce：HTTP `/docs/:id/save` 强制必填（抛既有 `409 MEGA_CONFLICT` 兼容旧标签页）与真实 E2E 回归 | `implementation` | `done` / `complete` | `73e1410`（`2026-12-06 03:08:30 UTC`）：`docs-save-epoch.spec.ts` 1/1 + 4 份真实文档 E2E 27/27（24.6s）+ docs + build/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-45` | Bot 文档事务原语：`saveDoc` Bot 专用超时/`beforeCommit` 与 `createDoc(tx, actorBotId)` | `implementation` | `done` / `complete` | `bee5a3f`（`2026-12-06 03:10:55 UTC`）：`docs.test.ts` 33/33 + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-11` | Bot 文档新建（同事务登记 Grant 资源）与读取 API | `implementation` | `done` / `complete` | `123094b`（`2026-12-06 03:13:10 UTC`）：`bot-api-docs-create-read.spec.ts` 1/1 + docs + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-38` | 复用 `internal-bridge.ts` 实现 `room-lock-client.ts` 写锁客户端 | `implementation` | `done` / `complete` | `b3abdbd`（`2026-12-06 03:17:22 UTC`）：`room-lock-client.test.ts` 6/6 + `internal-bridge.test.ts` 22/22 + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-23` | Bot 文档编辑 `PUT /docs/[id]`（必填 `expectedBodyRevision` + 双层围栏 + 版本快照） | `implementation` | `done` / `complete` | `3ea955c`（`2026-12-06 03:22:34 UTC`）：`bot-api-docs-edit.spec.ts` 1/1 + docs + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-12` | Bot Channels 新建 `POST /channels`（同事务登记 Grant 资源、禁 `dm`） | `implementation` | `done` / `complete` | `7e251ab`（`2026-12-06 03:24:30 UTC`）：`bot-api-channels-create.spec.ts` 1/1 + docs + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-24` | Bot Channels 发言 `POST /channels/[id]/messages`（`actorBotId` + 实时提示） | `implementation` | `done` / `complete` | `3f3d78b`（`2026-12-06 03:26:51 UTC`）：`bot-api-channels-messages.spec.ts` 1/1 + docs + typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-13` | `@megaui/core` `BotAttribution` DTO 与 `@megaui/engine` 批量投影（无 N+1） | `implementation` | `done` / `complete` | `ba2570e`（`2026-12-06 03:29:56 UTC`）：`attribution.test.ts` 1/1 + T-1 全仓 typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-18` | `@megaui/ui` `BotAttributionBadge` 与 `ChatMessage` 归因插槽 | `implementation` | `done` / `complete` | `c3435ee`（`2026-12-06 03:31:29 UTC`）：`bot-attribution-badge.test.tsx` 4/4 + `lint:deps` + `@megaui/ui` typecheck/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-14` | Docs 前端双主体归因徽标接线、i18n 与 Docs 归因 E2E | `implementation` | `done` / `complete` | `ccb31fb`（`2026-12-06 03:35:40 UTC`）：`doc-bot-attribution.test.tsx` 2/2 + `bot-keys.test.ts` + 真实 E2E `workspace-bot-docs.spec.ts` 1/1（5.1s）+ catalog/build/lint 全绿，G-12 本地签名提交 |
| Phase 2 | `BOT-39` | Channels 前端双主体归因徽标、`message-list.tsx` 分组修正与 E2E | `implementation` | `done` / `complete` | `1fe063e`（+ `5f64353` provenance 修复，`2026-12-06 03:38:07 UTC`）：`channel-bot-attribution.test.tsx` 1/1 + 真实 E2E 1/1 + build/lint 全绿（Phase 2 完工），G-12 本地签名提交 |
| Phase 3 | `BOT-15` | `ADR-BOT-06` 7 表面兼容审计与最终树 20 项逐文件聚合验收（no-code） | `audit` | `done` / `complete` | `3157a5d`（`2026-12-06 03:46:57 UTC`）：7 表面兼容审计全 `PASS`（判定 `patch`：`0.45.4 -> 0.45.5`）；20/20 VER + 全量 `CMD-01/02/03/05`（419 passed / 3674 passed / 0 failed）+ 7 项 `scripts/check-*.sh` 全绿；严格 no-code 3 文件签名提交 |
| Phase 3 | `BOT-16` | `REL-BOT-01` 唯一双仓 `patch` 发布（`../mega2/Cargo.toml` 权威版本面）与两仓 D 门 | `release` | `done` / `complete` | 双仓 **`v0.45.5`** 发布与 D 门全绿：`megaui` `f418ea14c336`（`9ba257e` + 授权 CI ripgrep 修复 `f418ea14c336`；`package.json` 保持 `0.1.0`）/ `ci.yml` `47606302733` `success` / tag `d8be49697237` / [megaui v0.45.5](https://github.com/gitmono-dev/megaui/releases/tag/v0.45.5) / `docker.yml` `47635065333` `success`；`mega2` `35079309c910` / `repository-gates.yml` `47611041768` `success` / tag `7872d2c37de2` / [mega2 v0.45.5](https://github.com/gitmono-dev/mega2/releases/tag/v0.45.5) / `docker.yml` `47635082874` `success` |
| Phase 3 | `BOT-17` | 组外终态证据与状态收口（无版本，关闭 `DEFER-ADM-02`） | `release` | `done` / `complete` | `2026-12-06 10:08:00 UTC` 精确 3 文件纯文档终态收口提交（无版本面变更；正式关闭 §5.0 `DEFER-ADM-02` 与 §6 `DEP-BOT-01..04`；本卡自身 `ci.yml` / `quality` 按终止链末端提交例外留待下一次例行同步补记） |

### `plan-20261201-human-session-guard.md`（人类会话守卫与 `get-session` 隔离，7 张活动卡全串行）

执行顺序：`HSG-01 → HSG-06 → HSG-07 → HSG-02 → HSG-03 → HSG-04 → HSG-05`（`REL-HSG-01`：G-12 megaui 成员逐卡推送变体，唯一双仓 `patch` 发布点 `HSG-04`，组外终态仅证据收口 `HSG-05`）。开工前置：`DEP-HSG-01`（Stage 0 双仓发版收口）。

| Phase | 卡 | 简述 | 类型 | Lifecycle / Acceptance | 说明 |
|---|---|---|---|---|---|
| Phase 0 | `HSG-01` | Better Auth 运行期纯人类插件白名单 | `implementation` | `done` / `complete` | `2026-12-02 09:50:18 UTC` 提交 `b1507afdf4b4c8d945cb74039e4447566d48ec95`；推送门 `ci.yml`/`quality` run `46855290333` `success`；随 `v0.45.2` 收口 |
| Phase 0 | `HSG-06` | Better Auth 禁用插件 AST 静态守卫与 `cookieCache: false` 守卫 | `implementation` | `done` / `complete` | `2026-12-02 10:32:30 UTC` 提交 `6c7f96124169e99208859f109fc94c5eba79c9f0`；推送门 `ci.yml`/`quality` run `46862461443` `success`；随 `v0.45.2` 收口 |
| Phase 0 | `HSG-07` | `@megaui/auth` 共享纯 Cookie 请求头消毒与禁止头判断工具 | `implementation` | `done` / `complete` | `2026-12-02 12:26:39 UTC` 提交 `6489aab31cd6127855109032bc486e86398cd758`；推送门 `ci.yml`/`quality` run `46869079068` `success`；随 `v0.45.2` 收口 |
| Phase 0 | `HSG-02` | `/api/auth/get-session` 纯 Cookie 人类会话隔离 | `implementation` | `done` / `complete` | `2026-12-02 13:05:19 UTC` 提交 `2b7545c33be26d96ec7bb831f3785d80d5ceb8cf`；推送门 `ci.yml`/`quality` run `46881745506` `success`；随 `v0.45.2` 收口 |
| Phase 0 | `HSG-03` | `enterprise-session` 非 Cookie 凭据头同口径隔离 | `implementation` | `done` / `complete` | `2026-12-02 13:47:07 UTC` 提交 `84db2f422e378442e71ffc346c273d22c59c66e6`；推送门 `ci.yml`/`quality` run `46888890535` `success`；随 `v0.45.2` 收口 |
| Phase 1 | `HSG-04` | `REL-HSG-01` 聚合验收与唯一双仓 `patch` 发布 | `release` | `done` / `complete` | 双仓 `v0.45.2` 发布完成：`megaui` `50ef3a3268d4` / `ci.yml` `46957150897` `success` / tag `2439c459ab9d` / [megaui v0.45.2](https://github.com/gitmono-dev/megaui/releases/tag/v0.45.2) / `docker.yml` `46966543354` `success`；`mega2` `3d836c2a21fe` / `repository-gates.yml` `46911002763` `success` / `mono-engine-deploy.yml` `46908226587` `success` / tag `bcbd22f93ec8` / [mega2 v0.45.2](https://github.com/gitmono-dev/mega2/releases/tag/v0.45.2) / `docker.yml` `46966515526` `success` |
| Phase 1 | `HSG-05` | 组外终态证据与状态收口（无版本） | `release` | `done` / `complete` | `2026-12-02 21:03:54 UTC` 精确 3 文件终态收口提交（交付 `DEP-HSG-03`/`DEP-HSG-04`，自身 `quality` 按终止链例外留待下一次例行同步补记） |

### `plan-20261128-system-admin.md`（系统管理员后台，36 张活动卡全串行）

执行顺序：`ADM-18 → ADM-01 → ADM-17 → ADM-19 → ADM-33 → ADM-35 → ADM-31 → ADM-02 → ADM-36 → ADM-03 → ADM-34 → ADM-20 → ADM-04 → ADM-21 → ADM-05 → ADM-06 → ADM-07 → ADM-32 → ADM-08 → ADM-09 → ADM-22 → ADM-10 → ADM-23 → ADM-11 → ADM-24 → ADM-25 → ADM-12 → ADM-13 → ADM-26 → ADM-27 → ADM-14 → ADM-15 → ADM-28 → ADM-16 → ADM-29 → ADM-30`。

`ADM-16` 提交 `ac96800` 已推送。`ADM-29` 重试 Orion 任务。用户已于 2026-11-30 书面裁定等待 `RN-23` 完成后再进入本计划双仓发布窗口。下一张卡是 `ADM-30`。

### `plan-20261126-docs-editor-input-backlinks.md`（文档模块编辑器基础输入与反向链接，23 卡全串行；原 `RN-01` 已因 `2e2100716e12` 作废）

执行顺序：`RN-45 → RN-25 → RN-02 → RN-33 → RN-03 → RN-40 → RN-34 → RN-35 → RN-26 → RN-36 → RN-04 → RN-05 → RN-41 → RN-07 → RN-42 → RN-08 → RN-44 → RN-43 → RN-06 → RN-37 → RN-46 → RN-23 → RN-24`。

开工前置：`DEP-02`（Codex 与 Claude 全范围评审 `PASS` 并以只含计划、状态总表与索引的精确签名提交进入 megaui `origin/main`）与 `DEP-03`（`../mega2/docs/plan/plan-template.md` v2.6 进入 `mega2` `origin/main` 且 SHA-256 匹配；若改迁本仓 v1.0 须先规范性修订并复审 `PASS` 后再替换）；`RN-23` 开工前另需满足 `DEP-05`。

| Phase | 卡 | 简述 | 类型 | Lifecycle / Acceptance | 说明 |
|---|---|---|---|---|---|
| Phase 0 | `RN-45` | E2E 联调栈的运行脚本 | `implementation` | `in-progress` / `locally-accepted` | `revert`（RN-02 推送前，RN-25 不消费脚本；其后只前滚）；链首入口卡，交付 `scripts/e2e-live-stack.sh` 与守卫测试；`EX-19`（AC 251/8，2026-11-28 04:49:59 UTC 用户具名批准）；2026-11-29 01:39:52 UTC 本地 8 命中 / 8 通过 / 0 跳过；提交 `2a874acbeb9b9d8696e8933177ad22a8a4fdefeb`；推送门 `run 46212650230 / attempt 1 / success`（2026-11-29 02:15:17 UTC） |
| Phase 1 | `RN-25` | 文档编辑器 Enter 拆分块保持行内内容 | `implementation` | `in-progress` / `locally-accepted` | `revert`（RN-26 交付前；自 RN-26 交付起只前滚、不整卡撤回）；`EX-01`（AC 46/8）；2026-11-29 02:12:00 UTC 四条整文件命令 76 命中 / 76 通过 / 0 跳过，RN-25-01 至 RN-25-28 均出现；推送门待后继卡补记 |
| Phase 1 | `RN-02` | 文档编辑器 Roam 行内格式标记转换 | `implementation` | `in-progress` / `locally-accepted` | `revert`（RN-26 交付前；自 RN-26 交付起只前滚、不整卡撤回）；`EX-02`（AC 50/8）；2026-11-29 03:20:45 UTC 四条整文件命令全部通过、0 跳过，RN-02-01 至 RN-02-27 均出现；提交 `fe3ba834b7d6537f53763989e3fc903a5205712e`；推送门 `run 46220341357 / attempt 1 / cancelled` |
| Phase 1 | `RN-33` | 行内格式的保存与阅读视图显示 | `implementation` | `in-progress` / `locally-accepted` | `EX-03`（AC 26/8）；2026-11-29 03:42:33 UTC 五条整文件命令全部通过、0 跳过，RN-33-01 至 RN-33-18 均出现；提交 `ad4b86f92c643e141a5b507dc6ba13d7c90321a1`；推送门 `run 46221725510 / attempt 1 / cancelled` |
| Phase 1 | `RN-03` | `/` 菜单：标题与引用 | `implementation` | `in-progress` / `locally-accepted` | `EX-04`（AC 35/8）；2026-11-29 04:17:10 UTC 两条整文件命令全部通过、0 跳过，RN-03-01 至 RN-03-10 均出现；提交 `c8867d51ace7874d06fa36cabc9b5fbd49ca6910`；推送门 `run 46224195610 / attempt 1 / cancelled` |
| Phase 1 | `RN-40` | 叶子块随大纲折叠与聚焦显示 | `implementation` | `in-progress` / `locally-accepted` | `revert`（RN-26 交付前；自 RN-26 交付起只前滚、不整卡撤回）；`EX-05`（AC 53/8）；2026-11-29 04:41:40 UTC 两条整文件命令全部通过、0 跳过，RN-40-01 至 RN-40-11 均出现；提交 `876c37c62154c53611d8179d1fcd9204222bf219`；推送门 `run 46226065425 / attempt 1 / success` |
| Phase 1 | `RN-34` | `/` 菜单：分割线 | `implementation` | `in-progress` / `locally-accepted` | `EX-06`（AC 61/8）；2026-11-29 05:29:10 UTC 四条整文件命令全部通过、0 跳过，RN-34-01 至 RN-34-16 均出现；提交 `b87d5df377eda71832d0baf394d328fbb8ed6126`；推送门 `run 46229595834 / attempt 1 / success`（2026-11-29 06:03:44 UTC） |
| Phase 1 | `RN-35` | 代码块内的按键行为 | `implementation` | `in-progress` / `locally-accepted` | `revert`（RN-26 交付前；自 RN-26 交付起只前滚、不整卡撤回）；`EX-07`（AC 65/8）；2026-11-29 06:02:30 UTC 四条整文件命令全部通过、0 跳过，RN-35-01 至 RN-35-14 均出现；提交 `2621bc0983ebea186eb9bceb9d413652fecbd736`；推送门 `run 46231958276 / attempt 1 / success`（2026-11-29 06:43:38 UTC） |
| Phase 1 | `RN-26` | 代码内的字面量不被自动转换 | `implementation` | `in-progress` / `locally-accepted` | `forward-only`；`EX-08`（AC 106/8）；2026-11-30 04:49:30 UTC 六条整文件命令全部通过、0 跳过，RN-26-01 至 RN-26-17 均出现；提交 `6b1ef2f0063785d718d9fcdc0d0ffeb000199368`；推送门 `run 46358176545 / attempt 1 / failure`（`dep-direction.test.ts` 30s 超时）；`RN-26（修复）` 提交 `9edee53ac44c97f271fc6e1ae2313e01115d1765` 推送门 `run 46368601048 / attempt 2 / cancelled`（runner `/tmp` inodes 不足超时；`dep-direction.test.ts` 89/89 通过） |
| Phase 1 | `RN-36` | 代码块内不弹出候选菜单 | `implementation` | `in-progress` / `locally-accepted` | `EX-15`（AC 98/8）；2026-11-30 09:59:57 UTC 三条整文件命令全部通过、0 跳过，RN-36-01 至 RN-36-05 均出现；`RN-36-03` 基线录制自 `6b1ef2f0063785d718d9fcdc0d0ffeb000199368`；提交 `fa51f710459c33ba5a03206064089803002445c9`；推送门 `run 46396808533 / attempt 1 / cancelled`（2026-11-30 10:33:24 UTC，被后继推送取消） |
| Phase 1 | `RN-04` | `/` 菜单：插入代码块 | `implementation` | `in-progress` / `locally-accepted` | `EX-16`（AC 33/8）；2026-11-30 10:27:54 UTC 四条整文件命令全部通过、0 跳过，RN-04-01 至 RN-04-11 均出现；夹具 `code-block-doc.json` 为手写期望正文；提交 `db0080f5aeef0c9a3b9e4cc27841ac2c561513d1`；推送门 `run 46401039940 / attempt 1 / cancelled`（2026-11-30 11:04:20 UTC，被后继推送取消） |
| Phase 1 | `RN-05` | 已保存编号项的显示 | `implementation` | `in-progress` / `locally-accepted` | `EX-09`（AC 67/8）；2026-11-30 10:59:18 UTC 四条整文件命令全部通过、0 跳过，RN-05-01 至 RN-05-09 均出现；提交 `4bac841585287cc041f10b3ca69619f68a32dc19`；推送门 `run 46405789891 / attempt 1 / cancelled`（2026-11-30 11:29:24 UTC，被后继推送取消） |
| Phase 1 | `RN-41` | 编号项的输入与键盘编辑 | `implementation` | `in-progress` / `locally-accepted` | `EX-17`（AC 37/8）；2026-11-30 11:22:02 UTC 四条整文件命令全部通过、0 跳过，RN-41-01 至 RN-41-11 均出现；`RN-41-07` ② 与 `RN-41-10/11` 基线录自 `4bac841585287cc041f10b3ca69619f68a32dc19`；提交 `ecb44eff832220174b26239faf57c49590b3c18f`；推送门 `run 46409732793 / attempt 1 / cancelled`（2026-11-30 11:50:02 UTC，被后继推送取消） |
| Phase 2 | `RN-07` | 迁移：链接索引增加来源块列 | `migration` | `in-progress` / `locally-accepted` | `forward-only`；`EX-10`（AC 26/8）；2026-11-30 11:42:42 UTC 规范性占号修订为实际迁移 `0032_content_link_source_block`（前项 `0031_system_admin_audit`），`migrate.test.ts` 28 命中 / 28 通过 / 0 跳过（RN-07-01 至 RN-07-14 全出现），`CMD-01` 编译通过；提交 `7bb2174e770abcdc0666704bf2b7dc4994be3812`；推送门 `run 46412843926 / attempt 1 / cancelled`（2026-11-30 12:05:45 UTC，被后继推送取消） |
| Phase 2 | `RN-42` | 保存时提取并写入链接的来源块 | `implementation` | `in-progress` / `locally-accepted` | `EX-11`（AC 29/8）；2026-11-30 12:00:21 UTC 两条整文件命令全部通过、0 跳过（`links.test.ts` 22、`docs.test.ts` 31，RN-42-01 至 RN-42-13 全出现）；单次遍历经 ER-05 核对确认；提交 `d275fef6d0c6dd022cc54a23e97175aa35297c89`；推送门 `run 46415237036 / attempt 1 / cancelled`（2026-11-30 12:21:36 UTC，被后继推送取消） |
| Phase 2 | `RN-08` | 按来源批量读取块的祖先路径 | `implementation` | `in-progress` / `locally-accepted` | `EX-12`（AC 25/8）；2026-11-30 12:15:54 UTC `blocks.test.ts` 20 命中 / 20 通过 / 0 跳过（RN-08-01 至 RN-08-12 全出现）；单条无显式事务递归 CTE，200 键上限、64 层深度上限、无关兄弟不增结果大小；提交 `338baeb11f6bffdcec7c0e0fbdbea327bc664578`；推送门 `run 46417805007 / attempt 1 / cancelled`（2026-11-30 12:36:31 UTC，被后继推送取消） |
| Phase 2 | `RN-44` | 反向链接的来源资格过滤 | `implementation` | `in-progress` / `locally-accepted` | `forward-only`（先于摘要展示交付）；AC `5/8`；2026-11-30 12:31:17 UTC `links.test.ts` 27 命中 / 27 通过 / 0 跳过（RN-44-01 至 RN-44-05 全出现）；提交 `78a27e765729720b4e610c5c92a87bb8ef78230e`；推送门 `run 46420208282 / attempt 1 / cancelled`（2026-11-30 13:03:15 UTC，被后继推送取消） |
| Phase 2 | `RN-43` | 反向链接接口返回来源块定位 | `implementation` | `in-progress` / `locally-accepted` | `EX-13`（AC 62/8）；2026-11-30 12:56:27 UTC 两条整文件命令全部通过、0 跳过（`links.test.ts` 45、`mega-content.spec.ts` 26，`RN-43-01` 至 `RN-43-20` 全出现），`CMD-01` 编译通过；单次 SQL + 模块私有 `WeakMap` 绑定与过滤后 ≤ 200 键分批读取；提交 `2c794cdd4bbe884f3c939aada9190c232eaca551`；推送门 `run 46424444696 / attempt 1 / cancelled`（2026-11-30 13:19:49 UTC，被后继推送取消） |
| Phase 2 | `RN-06` | 反向链接显示引用上下文 | `implementation` | `in-progress` / `locally-accepted` | `EX-18`（AC 13/8）；2026-11-30 13:14:05 UTC 两条整文件命令全部通过、0 跳过（`doc-references.test.tsx` 7、`workspace-docs.spec.ts` 22，`RN-06-01` 至 `RN-06-08` 全出现）；标题链接加 `linked-ref-title` 且文档来源固定指向文档首页，逐条渲染 `linked-ref-item` 与 `linked-ref-summary`；提交 `bdd51539cbc436cd401acafc5ac30d7f9547668d`；推送门 `run 46427232963 / attempt 1 / cancelled`（2026-11-30 13:49:04 UTC，被后继推送取消） |
| Phase 2 | `RN-37` | 反向链接页面展示来源块路径并跳转 | `implementation` | `in-progress` / `locally-accepted` | `EX-14`（AC 57/8）；2026-11-30 13:41:37 UTC 四条整文件命令全部通过、0 跳过（`doc-references.test.tsx` 10、`use-block-deep-link.test.tsx` 8、`workspace-docs-backlinks.spec.ts` 7、`workspace-docs.spec.ts` 22，`RN-37-01` 至 `RN-37-12` 全出现）；逐条 `linked-ref-path` 与 `linked-ref-item-link`、编辑聚焦解折叠与只读深链临时展开高亮；提交 `cc2e175fe2a5f2816a1d4996bb2e81c6701e45d4`；推送门 `run 46432175921 / attempt 1 / in_progress`（截至 2026-11-30 13:58:27 UTC） |
| Phase 3 | `RN-46` | 编写一期升级与止损操作说明 | `docs` | `in-progress` / `locally-accepted` | `revert`（`RN-23` 记账提交 R 推送前；其后只前滚保留文档）；自 `RN-23` 拆出（G-09）；随组 `no-release`（`self + RN-23`）；AC `19/20`，VER `19/20`；2026-11-30 13:58:27 UTC 于 `docs/implementation/document-page-features.md` 末尾新增「一期升级与止损说明」纯便携 Markdown 小节，17 项人工语义核对 + `RN-46-11`（`check-docs-links: OK`）+ `RN-46-19`（`NO_REL_LINKS_OK`）+ `CMD-01/02/03/05` 全部通过；推送门待后继卡补记 |
| Phase 3 | `RN-23` | 计划末尾的双仓版本发布 | `release` | `pending` / 空 | `immutable-release`；`REL-01` 唯一发布点（拆出 `RN-46`；A 门 AC `11/12`，VER `11/12` [3 自动化/机械门 + 8 人工核对]，C② 与确切 R/M 复验见发布步骤）；受 `DEP-05` 兼容审计前置约束 |
| Phase 3 | `RN-24` | 计划终态证据收口 | `release` | `pending` / 空 | `forward-only`；`REL-01` 组外终态仅证据收口（`Version increment=N/A`，AC `10/12`，VER `9/12`，ER-05 后按模板第 295 行执行 C①/③/④） |

---

## 三、实施中的计划与当前卡

### `plan-20261126-docs-editor-input-backlinks.md`

当前卡 `RN-46`：`in-progress` / `locally-accepted`（2026-11-30 13:58:27 UTC）。已于 `docs/implementation/document-page-features.md` 末尾新增纯便携 Markdown「一期升级与止损说明」小节，17 项人工语义核对（`RN-46-01..10`、`12..18`）、`RN-46-11`（`check-docs-links: OK (83 relative links)`）、`RN-46-19`（`NO_REL_LINKS_OK`）及 `CMD-01`/`02`/`03`/`05` 全量完成契约均已通过；全部 21 张发版前置卡（Phase 0、Phase 1、Phase 2 与 Phase 3 `RN-46`）均已通过本地门；推送门待后继卡补记。`RN-37` 提交 `cc2e175fe2a5f2816a1d4996bb2e81c6701e45d4` 的远端 `quality` 截至 `2026-11-30 13:58:27 UTC` 为 `run 46432175921 / attempt 1 / in_progress`。`RN-06` 提交 `bdd51539cbc436cd401acafc5ac30d7f9547668d` 的远端 `quality` 为 `run 46427232963 / attempt 1 / cancelled`（2026-11-30 13:49:04 UTC，被后继推送取消）。`RN-43` 提交 `2c794cdd4bbe884f3c939aada9190c232eaca551` 的远端 `quality` 为 `run 46424444696 / attempt 1 / cancelled`（2026-11-30 13:19:49 UTC，被后继推送取消）。`RN-44` 提交 `78a27e765729720b4e610c5c92a87bb8ef78230e` 的远端 `quality` 为 `run 46420208282 / attempt 1 / cancelled`（2026-11-30 13:03:15 UTC，被后继推送取消）。`RN-08` 提交 `338baeb11f6bffdcec7c0e0fbdbea327bc664578` 的远端 `quality` 为 `run 46417805007 / attempt 1 / cancelled`（2026-11-30 12:36:31 UTC，被后继推送取消）。`RN-42` 提交 `d275fef6d0c6dd022cc54a23e97175aa35297c89` 的远端 `quality` 为 `run 46415237036 / attempt 1 / cancelled`（2026-11-30 12:21:36 UTC，被后继推送取消）。`RN-07` 提交 `7bb2174e770abcdc0666704bf2b7dc4994be3812` 的远端 `quality` 为 `run 46412843926 / attempt 1 / cancelled`（2026-11-30 12:05:45 UTC，被后继推送取消）。`RN-41` 提交 `ecb44eff832220174b26239faf57c49590b3c18f` 的远端 `quality` 为 `run 46409732793 / attempt 1 / cancelled`（2026-11-30 11:50:02 UTC，被后继推送取消）。`RN-05` 提交 `4bac841585287cc041f10b3ca69619f68a32dc19` 的远端 `quality` 为 `run 46405789891 / attempt 1 / cancelled`（2026-11-30 11:29:24 UTC，被后继推送取消）。`RN-04` 提交 `db0080f5aeef0c9a3b9e4cc27841ac2c561513d1` 的远端 `quality` 为 `run 46401039940 / attempt 1 / cancelled`（2026-11-30 11:04:20 UTC，被后继推送取消）。`RN-36` 提交 `fa51f710459c33ba5a03206064089803002445c9` 的远端 `quality` 为 `run 46396808533 / attempt 1 / cancelled`（2026-11-30 10:33:24 UTC，被后继推送取消）。`RN-26（修复）` 提交 `9edee53ac44c97f271fc6e1ae2313e01115d1765` 的远端 `quality` 为 `run 46368601048 / attempt 2 / cancelled`（runner `/tmp` inodes 不足超时；`attempt 1` 中 `dep-direction.test.ts` 89/89 通过但 PG 容器中断），用户于 `2026-11-30 09:59:31 UTC` 书面授权跳过逐卡等待 `Omarch-Server` 绿灯。原 `RN-26` 提交 `6b1ef2f0063785d718d9fcdc0d0ffeb000199368` 的推送门 `run 46358176545 / attempt 1 / failure`（`dep-direction.test.ts` 30s 超时）。`RN-35` 提交 `2621bc0983ebea186eb9bceb9d413652fecbd736` 的推送门 `run 46231958276 / attempt 1 / success`（2026-11-29 06:43:38 UTC）。`RN-34` 提交 `b87d5df377eda71832d0baf394d328fbb8ed6126` 的推送门 `run 46229595834 / attempt 1 / success`（2026-11-29 06:03:44 UTC）。`RN-40` 提交 `876c37c62154c53611d8179d1fcd9204222bf219` 的推送门 `run 46226065425 / attempt 1 / success`。`RN-03` 提交 `c8867d51ace7874d06fa36cabc9b5fbd49ca6910` 的推送门 `run 46224195610 / attempt 1 / cancelled`。`RN-33` 提交 `ad4b86f92c643e141a5b507dc6ba13d7c90321a1` 的推送门 `run 46221725510 / attempt 1 / cancelled`。`RN-02` 提交 `fe3ba834b7d6537f53763989e3fc903a5205712e` 的推送门 `run 46220341357 / attempt 1 / cancelled`。`RN-25` 提交 `e5c511439d4a686651e9f43e54ec3aafa2776b82` 的推送门 `run 46215120007 / attempt 1 / failure`（Lint）。`RN-25（修复）` 提交 `c4e1d7b6534ef2cce0e3b8c11a1ad28adb8ce7c1` 的 `quality` 为 `run 46215695792 / attempt 1 / cancelled`。`RN-45` 提交 `2a874acbeb9b9d8696e8933177ad22a8a4fdefeb`，推送门 `run 46212650230 / attempt 1 / success`。`DEP-03` 仍未解除。`RN-23` 与 `RN-24` 不执行，保持 `pending` / 空。

---

## 四、当前执行指针（next action）

- **当前已发布基线：** 双仓最新稳定版本为 **`v0.44.0`**（[`plan-20261118.md`](plan-20261118.md) 已收口，终态提交 `d5513a9`）；当前 `megaui` `main` HEAD 为 `8ca228f1bf8d`（已领先 `v0.44.0` 若干与既有计划无关的 workspace/issues 提交）。
- **下一步计划推进：** [`plan-20261126-docs-editor-input-backlinks.md`](plan-20261126-docs-editor-input-backlinks.md) 已于 2026-11-29 01:39:52 UTC 按用户指示开工（`DEP-03` 仍未解除，不把该依赖标成已解除；2026-11-30 09:59:31 UTC 用户授权跳过逐卡等待 `Omarch-Server` 绿灯）。全部 21 张发版前置卡（`RN-45` 至 `RN-46`）本地门均已通过；按用户指示停于 `RN-46` 之后，不执行 `RN-23` 与 `RN-24`，不发版（待用户清理 `Omarch-Server` `/tmp` 节点、确认远端 `quality` 绿灯并解除 `DEP-03`/`DEP-05` 后另行决定发版窗口）。
- **工作区提醒（ER-01 / GC-12）：** `2026-11-28 16:07:35 UTC` 时点 `megaui` 工作区存在未提交的 `workspace/code` / `workspace/issues` 与 `plan-20261128-system-admin.md` 目录 README 与图片渲染 WIP 改动（非本计划范围），提交计划或模板治理文档时必须精确 `libra add`，严禁混入无关改动。

### 四·零、零依赖可立即启动的任务卡（入度为零）

判据：`开工许可 = 内部无前置 ∧ 计划级 review 门已 PASS ∧ 外部/跨计划 DEP 已满足`。

| 计划 | 入口卡 | 卡要做什么（简述） | 内部前置 | 计划级 review 门 | 外部/跨计划门控 | 可立即开工 |
|---|---|---|---|---|---|---|
| [`plan-20261126-docs-editor-input-backlinks.md`](plan-20261126-docs-editor-input-backlinks.md) | `RN-45` | 交付 `scripts/e2e-live-stack.sh` 专属联调栈运行脚本与守卫测试（原 `RN-01` 已因 `2e2100716e12` 作废） | 无 | **已 `PASS`**（R26 12/12 全范围双评审 `PASS`，0 P0 / 0 P1：Codex 6/6 `PASS`、Claude 6/6 `PASS`） | `DEP-03` 仍未解除；2026-11-29 用户指示开工 | 进行中（`DEP-03` 未解除） |

---

## 五、延后决策或实施项（`DEFER-*` 汇总）

### 5.0 [`plan-20261128-system-admin.md`](plan-20261128-system-admin.md)（草稿 · 未开工）

| ID | 延后内容 | 原因 | 重启条件 | 承接位置 |
|---|---|---|---|---|
| `DEFER-ADM-01` | Orion 列表、取消、targets、worker 状态和 WebSocket 管理页 | pin 的 `router()` 没有这些 JSON 路由 | 新 revision 注册路径并更新 pin | 新日期计划 |
| `DEFER-ADM-02` | bot 安装和 token | 一次性明文不进本期 | 用户明确要求并规定展示方式 | **已收口关闭**（随 [`plan-20261201-bot-admin-delegated-api.md`](plan-20261201-bot-admin-delegated-api.md) **`v0.45.5`** 与 `BOT-17` 正式关闭：`megaui` `f418ea14c336` / `mega2` `35079309c910`，由 `BOT-04`/`BOT-27`/`BOT-05`/`BOT-34` 交付并经 `BOT-16` 双仓 `docker.yml` `47635065333`/`47635082874` 全绿验收；`2026-12-06 10:08:00 UTC`） |
| `DEFER-ADM-03` | image、presign、VM、terminal、scheduler | 没有已发布的管理契约 | orion2 对应契约发布 | 新日期计划 |
| `DEFER-ADM-04` | 第三种系统角色 | 用户要求暂时只有两种角色 | 用户要求新增 | 新日期计划 |
| `DEFER-ADM-05` | 回填升级前的历史登录证明 | 旧会话不能证明邮箱所有权 | 不回填。用户重新合格登录 | 无 |
| `DEFER-ADM-06` | 禁用时撤销 mega2 SSH key、access token 和已发出的 collab ticket | 删除 megaui session 不能撤销这些凭据 | 用户要求禁用同时切断 git 与协作连接 | 新日期计划 |

### 5.1 [`plan-20261126-docs-editor-input-backlinks.md`](plan-20261126-docs-editor-input-backlinks.md)（已评审 `PASS` · 待开工）

**已移出第一期、待后续计划承接（经 `DEP-04` 向外移交）：**

| ID | 延后内容 | 原因 | 重启条件 | 承接位置 |
|---|---|---|---|---|
| `DEFER-RN-21` | 文档删除（入口、删除前排空保存、已删除文档协作终止、被删目标引用显示） | R2 指出联调栈协作鉴权不读取删除状态、标题索引加载成本与失败处理尚未解决（原 `RN-10`/`27`/`28`/`39`） | 用户决定启动第二期 | 新计划（`DEP-04`，待认领） |
| `DEFER-RN-22` | Markdown 导出与导入 | R2 指出节点导出有损规则、导入再转换与结果未知对账尚未定义（原 `RN-12..15`/`29`） | 同上 | 新计划（`DEP-04`，待认领） |
| `DEFER-RN-23` | 每日页（路由与入口、日期导航、`/` 日期引用） | R2 指出「上下文变化时不写入」保证过强，需重新表述与验证（原 `RN-16..18`） | 同上 | 新计划（`DEP-04`，待认领） |
| `DEFER-RN-24` | 块选择、被选块的删除与复制 | R2 指出协作判据与可见范围需真实协作环境验证设计（原 `RN-19`/`31`） | 同上 | 新计划（`DEP-04`，待认领） |
| `DEFER-RN-25` | 入向未链接提及（Unlinked References）方案验证 | 现有索引不足以正确、有界地匹配（原 `RN-09`） | 同上 | 新计划（`DEP-04`，待认领） |
| `DEFER-RN-26` | 并发移动同一块的收敛方案验证 | Codex R1 实测两端出现重复块 ID（原 `RN-21`） | 同上 | 新计划（`DEP-04`，待认领） |

**P1 / P2 与局部技术延后项（未移交、按重启条件另立计划）：**

- `DEFER-RN-01..05`：查询与动态视图、属性与属性表、模板、别名与命名空间页面、可编辑嵌入 / 多项侧栏 / Shift+点击在侧栏打开。
- `DEFER-RN-06..08`：页面端反向链接筛选与原地编辑（服务端过滤由本期 `RN-44` 负责）、未链接提及一键转链接、升级前历史链接行回填 `source_block_id`。
- `DEFER-RN-09..14`：多日连续流与自然语言日期、已有块转代码块 / ` ``` ` / 语言选择与编辑态高亮、永久清除与回收站自动过期、Roam JSON/EDN 与批量/PDF 导出、图谱/看板/公式/Mermaid/扩展/间隔重复、折叠/聚焦/TODO 快捷键与块级评论/版本。
- `DEFER-RN-15..20`：回收站与恢复、弃用并删除公开导出 `$insertNestedMegaListItem`、入向 Unlinked References 实现、选中块批量缩进/提升/移动、块拖拽排序、`?v=` 无正文快照不再回落当前正文。
- `DEFER-RN-27..32`：协作模式与侧栏镜像中行内格式转换与块拆分的撤销粒度；嵌入内容与只读侧栏中被裁剪块保留原位置序号；格式工具栏与高亮快捷键（`DEFER-RN-29`）；粗斜以外的多重行内格式叠加显示（`DEFER-RN-30`）；行首 `---` 自动转分割线（`DEFER-RN-31`）；向代码块粘贴图片文件（`DEFER-RN-32`）。

### 5.2 [`plan-20261118.md`](plan-20261118.md)（已收口计划的现行延后项）

| ID | 延后内容 | 原因 | 重启条件 | 承接位置 |
|---|---|---|---|---|
| `DEFER-FSL-11` | 文档、评论中 `@` 提及时调用飞书接口选择用户 | 用户决策另立计划 | `plan-20261118` 已完成，待排期 | 新日期计划 |
| `DEFER-FSL-12` | production / canary 部署飞书登录（含部署前核对 Mega2 `/.mega_cedar.json` 无异常 `fs_` 条目） | `plan-20261118` 只做 dev/test 与真实测试租户验证 | 有生产部署窗口时 | 新日期计划 |
| `DEFER-FSL-13` | 共享测试基座（`isolated-pg.ts`、`feishu-mock.ts`、`owned-web.ts`）启动阶段端到端截止时间与取消 | 属全仓共用测试代码，经用户批准 `EX-17`（2026-11-22）延后 | 出现启动挂住残留或专项测试基建计划时 | 新日期计划 |

### 5.3 [`plan-20261117.md`](plan-20261117.md)（已取代历史计划）

- 原 `DEFER-FSL-01..06`（Contact 事件 / 登录通知 / collab 撤销 worker 接线、production/canary 激活、飞书长连接、配对模式退场、provision 按邮箱/手机号开通、其它企业用户来源）随计划被 [`plan-20261118.md`](plan-20261118.md) 取代且旧企业模式已由 `FSL-132..141`/`FSL-168` 物理删除，不再有原架构重启义务（生产/灰度上线延后项由 `DEFER-FSL-12` 承接）。

### 5.4 [`plan-20261201-human-session-guard.md`](plan-20261201-human-session-guard.md)（未启动计划的现行延后项）

| ID | 延后内容 | 原因 | 重启条件 | 承接位置 |
|---|---|---|---|---|
| `DEFER-HSG-01` | 反向代理侧自动剥离网关 Basic Auth 与业务 `Authorization` 的可配置白名单 | 本期严格默认 fail-closed 拒绝所有携带非人类凭据头的请求（含混合 Cookie 请求），避免放宽规则引入伪造面 | 真实企业部署出现反向代理强制注入 `Authorization` 且无法在网关注销时 | 后续专项 ADR + 新日期计划 |

### 5.5 [`plan-20261201-bot-admin-delegated-api.md`](plan-20261201-bot-admin-delegated-api.md)（已收口计划的现行延后项）

| ID | 延后内容 | 原因 | 重启条件 | 承接位置 |
|---|---|---|---|---|
| `DEFER-BOT-01` | Bot 以 Yjs 协作者身份实时接入活文档房间协同编辑，以及多实例 `collab-server` 分布式写锁 | 首期安全不变式由 PG `bot_write_epoch` / `body_revision` 原子 CAS 与分代房间隔离保障（单实例 `collab-server` 写锁仅作为活跃会话防打扰守卫）；Yjs Bot CRDT 共编与多实例分布式锁需要独立设计与压测 | 业务要求同屏实时共编或 `collab-server` 横向扩展多实例时 | 后续专项 ADR + 新日期计划 |
| `DEFER-BOT-02` | Bot 文档 Markdown 双向导入/导出接口 | 依赖 `DEFER-RN-22` 解决 Markdown 与 Lexical 节点有损转换规则 | `DEFER-RN-22` 收口冻结转换契约后 | 新日期计划 |
| `DEFER-BOT-03` | 外部 Agent 发起异步 Grant 审批请求流（非 UI 同步） | 首期为杜绝未请求弹窗轰炸锁定仅 UI 同步签发 | 存在受控异步通知中心与防骚扰限流机制后 | 后续专项 ADR |
| `DEFER-BOT-04` | Bot 代理 CL `labels` / `assignees` / `reviewers` / `code_review` HTTP 协作写接口 | `../mega2` 已移除对应 HTTP 路由（`api/router/mod.rs:79-94`），`megaui` live 模式（`handlers/cls.ts:201-216`）当前仅支持 `comment` 与状态变更 | `mega2` 与 `megaui` 重新建立并发布对应 live HTTP 契约后 | 后续专项计划 |

---

## 六、跨计划依赖（`DEP-*` 现行生效项）

| DEP-ID | 方向 | 所属计划 / 类型 | 对象与判据 | 现状 |
|---|---|---|---|---|
| `DEP-02` | `incoming` | [`plan-20261126-docs-editor-input-backlinks.md`](plan-20261126-docs-editor-input-backlinks.md)（审批） | Codex 与 Claude 全范围评审 `PASS`（P0/P1 全清），并以只含计划、状态总表与索引的精确签名提交进入 megaui `origin/main` | **R26 12/12 `PASS`，随本次精确签名提交推送解除**（Codex 6/6 `PASS`、Claude 6/6 `PASS`，0 P0 / 0 P1；入库提交 SHA 与远端确认由链首 `RN-45` 开工按 ER-01 核验补记） |
| `DEP-03` | `incoming` | [`plan-20261126-docs-editor-input-backlinks.md`](plan-20261126-docs-editor-input-backlinks.md)（上游 revision） | 唯一现行判据：`../mega2/docs/plan/plan-template.md` v2.6 进入 `mega2` `origin/main` 且 SHA-256 等于 `361cde966151a46273c7477b6664495bc01d0d5923bf3569816fc910cf8ae7cd`（若改迁本仓 v1.0 须先规范性修订并复审 `PASS` 后再替换） | **未解除**（2026-11-28 核对：`../mega2` 工作区模板摘要匹配但尚未提交） |
| `DEP-04` | `outgoing` | [`plan-20261126-docs-editor-input-backlinks.md`](plan-20261126-docs-editor-input-backlinks.md)（跨计划移交） | 向后续计划移交 `DEFER-RN-21..26`（文档删除、Markdown 导出导入、每日页、块选择、入向未链接提及与并发块移动方案验证）；不阻塞第一期 | **待认领**（尚无后续承接计划） |
| `DEP-05` | `incoming` | [`plan-20261126-docs-editor-input-backlinks.md`](plan-20261126-docs-editor-input-backlinks.md)（审批 / 兼容凭据） | `megaui` `main` 相对 `v0.44.0` 删除 `/{lang}/workspace/agent` 及 `[threadId]` 两条路由的发布凭据（三选一可核验凭据：恢复兼容入口并实测旧深链 / 新双仓发布更新审计基线 / 用户书面裁定）；只阻断 `RN-23` 兼容审计，不阻断前置卡 | **未解除**（2026-11-28 14:43:05 UTC 复核 `8ca228f1bf8d` 路由仍缺席且 `home.ts:202-207` 仍引用旧路径，尚无凭据） |
| `DEP-ADM-01` | `incoming` | [`plan-20261128-system-admin.md`](plan-20261128-system-admin.md)（审批） | Codex 与 Claude 都对同一份计划 `PASS`，且入库提交只含该计划、`plan-status.md`、`docs/plan/README.md` | **评审已满足**（R13 双 `PASS`，0 P0 / 0 P1）。路径条件由本提交满足；远端 SHA 未核验 |
| `DEP-ADM-06` | `incoming` | [`plan-20261128-system-admin.md`](plan-20261128-system-admin.md)（跨计划发布窗口） | 本计划任一双仓发布窗口不得与 `plan-20261126` 的 `REL-01` 排他期重叠；开工前由用户书面裁定先后 | **已裁定，窗口未开放**（2026-11-30 用户选择等待 `RN-23` 完成；在此之前不进入本计划发布窗口） |
| `DEP-08` | `incoming` | [`plan-20261126-docs-editor-input-backlinks.md`](plan-20261126-docs-editor-input-backlinks.md)（跨计划审批 / 排他期串行） | 若并行草稿 `plan-20261128-system-admin.md` 入库并拟与本计划同时进入发布期，进入前须由用户书面裁定双方窗口先后顺序（默认本计划自链首 `RN-45` 推送起进入 `REL-01` 跨计划排他期至 `RN-23` 版本发布点完成止），`RN-45` 与 `RN-23` 开工时只读核对，共写记账文件逐 hunk 暂存 | **当前无冲突**（对方尚在草稿阶段未入库，不阻断 `RN-45` 开工；即将并行发版时升级由用户裁定） |
| `DEP-HSG-01` | `incoming` | [`plan-20261201-human-session-guard.md`](plan-20261201-human-session-guard.md)（跨计划 / 跨仓） | Stage 0 双仓发版收口（`RN-23/24`、`ADM-30`、`../mega2` `v0.45.0` 配对发版与迁移槽位收口）完成且两仓 `main` 最新质量门为 `success` | **已解除**（`2026-12-02 09:42:00 UTC`：双仓配对发版 `v0.45.1` 已完成，`megaui` `docker.yml` `46850346556` `success`、`mega2` `docker.yml` `46850325190` `success`，两仓人工 Release 已发布） |
| `DEP-HSG-02` | `incoming` | [`plan-20261201-human-session-guard.md`](plan-20261201-human-session-guard.md)（跨仓） | `../mega2` `plan-20261128-bot-removal-hardening.md` 移交的 `DEFER-BRH-01` / `DEP-BRH-02`（`get-session` 仅返回人类会话、禁止 token 类插件） | **需求边界已冻结**（核对基线 `../mega2@c4a43193447d` `docs/plan/plan-status.md:1955`；随 `HSG-05` 产出移交证据移交 `DEP-HSG-04`） |
| `DEP-HSG-03` | `outgoing` | [`plan-20261201-human-session-guard.md`](plan-20261201-human-session-guard.md)（跨计划移交） | 向 Plan B（`plan-20261201-bot-admin-delegated-api.md`）交付 `@megaui/auth` 纯人类插件白名单与全站纯 Cookie 会话隔离不变式（`HSG-05` 达 `done / complete`） | **已交付（可消费）**（`2026-12-02 21:03:54 UTC`：双仓 `v0.45.2` 已发布且 `HSG-05` 收口） |
| `DEP-HSG-04` | `outgoing` | [`plan-20261201-human-session-guard.md`](plan-20261201-human-session-guard.md)（跨仓移交） | 向 `../mega2` 维护者交付 `HSG-04`/`HSG-05` 移交证据（双仓版本、tag、人工 Release 与两仓 `docker.yml` 绿灯 run ID），用于在 `../mega2/docs/plan/plan-status.md` 关闭 §5.4 `DEFER-BRH-01`（本计划终态卡不直接修改 `../mega2` 记账文件） | **已交付**（`2026-12-02 21:03:54 UTC`：双仓版本 **`v0.45.2`**；`megaui` 提交 `50ef3a3268d412f339f7783d29d067867b3ed20f` / tag `2439c459ab9d19340f494a61cda397c90e928431` / [megaui v0.45.2](https://github.com/gitmono-dev/megaui/releases/tag/v0.45.2) / `ci.yml` `46957150897` `success` / `docker.yml` `46966543354` `success`；`mega2` 提交 `3d836c2a21fe17a5244f62e8032e6b2bde2d0d56` / tag `bcbd22f93ec839971b2c0062358d4a3ca7176d90` / [mega2 v0.45.2](https://github.com/gitmono-dev/mega2/releases/tag/v0.45.2) / `repository-gates.yml` `46911002763` `success` / `docker.yml` `46966515526` `success`） |
| `DEP-BOT-01` | `incoming` | [`plan-20261201-bot-admin-delegated-api.md`](plan-20261201-bot-admin-delegated-api.md)（跨计划） | [`plan-20261201-human-session-guard.md`](plan-20261201-human-session-guard.md) `HSG-05` 达 `done / complete`（7 张卡 `HSG-01`、`HSG-06`、`HSG-07`、`HSG-02..HSG-05`；其 `DEP-HSG-01` 已覆盖 Stage 0 双仓发版与迁移槽位冻结；`HSG` 计划已于 `e323c46b9008` 双审入库） | **已收口关闭**（`2026-12-02 21:03:54 UTC`：`HSG-05` 达 `done / complete`，`DEP-HSG-03` 已消费并随 `v0.45.5` 收口） |
| `DEP-BOT-02` | `incoming` | [`plan-20261201-bot-admin-delegated-api.md`](plan-20261201-bot-admin-delegated-api.md)（跨仓） | `../mega2/docs/plan/plan-20261201-service-principal-bot.md` `SPB` 全部卡片实施收口（60s HS256 `X-Mega-Service-Assertion`、Bot 只读/真实 3 类 CL 协作写/Traces 只读与双主体审计已发布） | **已收口关闭**（`2026-12-05 12:21:57 UTC`：`../mega2` `SPB-07` `v0.45.4` 双仓发版全绿 + `SPB-08` `b63e93389c66` 终态收口，`DEP-SPB-03` 与 `DEP-SPB-06` 已在 `v0.45.5` 完整对接收口） |
| `DEP-BOT-03` | `incoming` | [`plan-20261201-bot-admin-delegated-api.md`](plan-20261201-bot-admin-delegated-api.md)（跨计划） | [`plan-20261128-system-admin.md`](plan-20261128-system-admin.md) 移交的 `DEFER-ADM-02`（Bot 安装、权限范围管理与一次性明文 Token 展示） | **已收口关闭**（`2026-12-06 10:08:00 UTC`：随双仓 `v0.45.5`［`megaui` `f418ea14c336` / `mega2` `35079309c910`］与 `BOT-17` 在 §5.0 正式关闭 `DEFER-ADM-02`） |
| `DEP-BOT-04` | `incoming` | [`plan-20261201-bot-admin-delegated-api.md`](plan-20261201-bot-admin-delegated-api.md)（跨仓发布窗口） | `../mega2/docs/plan/plan-20261201-service-principal-bot.md` 完成双仓发版（两仓 tag + `docker.yml` `success`）后，`BOT-01` 才向 `megaui` `main` 推送首个提交，彻底消除跨仓发版窗口重叠 | **已收口关闭**（`2026-12-05 11:30:41 UTC`：双仓 `v0.45.4` 标注 tag `d74532786b4c` / `2888c9b747cc`、双仓人工 Release 与双仓 `docker.yml` `47513436401` / `47513447456` 全部 `success`；`v0.45.5` 无重叠完成） |

> 已关闭的历史依赖：`plan-20261118.md` 的 `DEP-FSL-01`（真实飞书测试应用与测试账号）与 `DEP-FSL-05`（ER-08 修订确认）均已随计划收口满足；`plan-20261126-docs-editor-input-backlinks.md` 原 `DEP-01`（发布方式待定）与 `DEP-06`（分支保护）已撤销；原 `DEP-07`（向 `plan-20261128-system-admin.md` 交付 `RN-01` 断链修复）已因独立提交 `2e2100716e12` 先行修复 `document-page-features.md:33` 而关闭（原 `RN-01` 作废，不复用编号）。

---

## 七、完成计划清单（已收口）

| 计划 | 类型 | 最终状态 | 最终版本与核心证据 |
|---|---|---|---|
| [`plan-20261201-bot-admin-delegated-api.md`](plan-20261201-bot-admin-delegated-api.md) | Bot 管理后台、短期动态 Grant 与专用 Bot API | **已收口（44/44 `done`/`complete`）** | 双仓协同 `patch` 发布 **`v0.45.5`**（`BOT-16`：`megaui` `f418ea14c336`［含 `BOT-16` `9ba257e` + 用户授权 CI ripgrep 修复 `f418ea14c336`］/ `ci.yml` `47606302733` `success` / tag `d8be49697237` / [megaui v0.45.5](https://github.com/gitmono-dev/megaui/releases/tag/v0.45.5) / `docker.yml` `47635065333` `success`；`mega2` `35079309c910` / `repository-gates.yml` `47611041768` `success` / tag `7872d2c37de2` / [mega2 v0.45.5](https://github.com/gitmono-dev/mega2/releases/tag/v0.45.5) / `docker.yml` `47635082874` `success`；`BOT-17` 终态收口并正式关闭 `DEFER-ADM-02` 与 `DEP-BOT-01..04`）。 |
| [`plan-20261201-human-session-guard.md`](plan-20261201-human-session-guard.md) | 认证安全（人类会话守卫与 `get-session` 隔离） | **已收口（7/7 `done`/`complete`）** | 双仓协同 `patch` 发布 **`v0.45.2`**（`HSG-04`：`megaui` `50ef3a3268d4` / `ci.yml` `46957150897` `success` / tag `2439c459ab9d` / [megaui v0.45.2](https://github.com/gitmono-dev/megaui/releases/tag/v0.45.2) / `docker.yml` `46966543354` `success`；`mega2` `3d836c2a21fe` / `repository-gates.yml` `46911002763` `success` / tag `bcbd22f93ec8` / [mega2 v0.45.2](https://github.com/gitmono-dev/mega2/releases/tag/v0.45.2) / `docker.yml` `46966515526` `success`；`HSG-05` 终态收口交付 `DEP-HSG-03`/`DEP-HSG-04`）。 |
| [`plan-20261118.md`](plan-20261118.md) | 飞书邮箱验证码最小登录 | **已收口（65/65 `done`/`complete`）** | 双仓发布 `v0.43.1`（`FSL-66`）、`v0.43.2`（`FSL-39`）、最终版本 **`v0.44.0`**（`FSL-144`：megaui `7adb75d` / `ci.yml` `45049305066` `success`，mega2 `c8b49fc` / `repository-gates.yml` `45060810500` `success`，[megaui v0.44.0](https://github.com/gitmono-dev/megaui/releases/tag/v0.44.0)、[mega2 v0.44.0](https://github.com/gitmono-dev/mega2/releases/tag/v0.44.0)，megaui `docker.yml` `45077896393` & mega2 `docker.yml` `45077919909` 全 `success`；终态状态提交 `d5513a9`）。完整证据见计划正文与 `FSL-144`。 |
| [`plan-20261117.md`](plan-20261117.md) | 飞书真实租户端到端登录（旧方案） | **已取代** | 门禁引导卡 8 张迁入 [`plan-20261118.md`](plan-20261118.md) 并全部完成，其余作废，原文封存。 |
