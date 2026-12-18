# megaui 长期功能规划

## 文档职责与维护协议

本文是 `megaui` 不绑定具体发布日期的长期能力路线图。它回答「在既有已交付 Workspace 能力之外，哪些产品缺口值得投入、为何投入、依赖哪些上游服务契约、何时可以拆入日期计划」，不是实施任务卡、发布承诺或 `mega2` / `orion2` 后端计划的副本。与本目录下 [`plan-status.md`](plan-status.md) 的职责分工如下：

- **本文（`plan-long.md`）**：维护长期能力编号（`WF-*`、`OP-*`）、长期边界、跨服务接口交接、竞品审计演进判据与不做清单。
- **[`plan-status.md`](plan-status.md)**：全仓日期计划的单任务卡级执行状况总表（`pending` / `in-progress` / `done`、`DEFER-*`、`DEP-*`）。
- **日期计划（`plan-YYYYMMDD[-<words>].md`）**：具体设计、接口 pin、迁移、测试、发布与回滚，统一按 [`plan-template.md`](plan-template.md)（现 `v1.0`）落盘，并在 [`README.md`](README.md) 登记。

**首次建立与重建说明：** 原文首建于 `2026-09-12`（承接早期 Workspace 第一版延后项，并曾确立 `WF-01..05` 与 `OP-01..07`）；`2026-11` 仓库基线重置后一度仅保留 [`plan-status.md`](plan-status.md)；**`2026-12-09` 依全栈五服务竞品审计（`GM-X-01` / `GM-X-02` 等）与兄弟仓路线图对齐重建本文**，完整保留既有 12 个编号（编号一经引用绝不重排）并按当前 checkout（`v0.45.8`、`8a04080`）校准状态与证据。

状态定义：

| 状态 | 含义 |
|---|---|
| 候选 | 需求方向存在，但用户价值、上游契约或最小产品范围尚未确认。 |
| 已验证 | 当前源码/测试与状态清单均证实存在完整能力缺口。 |
| 已排期 | 已有明确日期计划和任务卡承接。 |
| 实施中 | 日期计划已有已合入切片，但长期完成判据仍未全部满足。 |
| 部分实现 | 核心子集已在生产代码与测试中交付，但该长期编号的完整判据尚有明确残余轴待续接。 |
| 已实现 | 当前可发布代码、测试、双语文档和端到端证据共同证明全部完成判据。 |
| 已替代 | 原问题由更合适的能力或上游架构变更承接。 |
| 不采纳 | 经产品或架构决策确认不进入 `megaui`。 |

> **核验铁律：** 只有当前 checkout 的代码、测试、文档与必要联调证据共同成立，才可标记「已实现」或「部分实现」。仅存在设计草案、上游 API 或数据库表都不构成实现证明；任何 `done` / 完成态不得回退伪造为完成。

## 规划原则

1. **Workspace 闭环优先。** 优先补齐 Sessions / Agent Traces、Docs 剩余协作与检索、Issues 富文本/索引、生产邮件等既有入口中的核心产品断链，再扩展新的管理面。
2. **`megaui` 只消费上游服务契约。** `mega2` 是 monorepo Git、CL、Webhook、AuthZ、LFS/OCI 与 Agent Traces 真相源；`orion2` 是构建任务控制面与 SSE 日志上游（`mega2` 已物理删除 Bellatrix 构建表与代理，`[orion_server]` / `[build]` 设为 fail-closed，严禁把构建调度退回 `mega2`）。`megaui` 不在前端伪造后端能力或以静态 mock 冒充真实数据。
3. **写路径与 BFF 错误语义先冻结、严分层。** 每个上游能力经 `apps/web/lib/adapter/**` 与 `apps/web/app/api/mega/**` 单一出口接入；严格区分下游鉴权/服务不可用（`503`，如 `ci_authz_unavailable`、`ORION_UPSTREAM_UNAVAILABLE`）与权限拒绝/资源隐藏（`403` / 恒等 `404`），严禁把上游不可用压平为权限拒绝（与现有 `apps/web/lib/adapter/orion-authz.ts` 保持一致；竞品参鉴 `EpicGames/lore@f2013946`）。
4. **安全默认 fail-closed 与反序列化护栏。** 保持纯 Cookie 人类会话隔离（[`plan-20261201-human-session-guard.md`](plan-20261201-human-session-guard.md)）与独立 Bot 委托 API（[`plan-20261201-bot-admin-delegated-api.md`](plan-20261201-bot-admin-delegated-api.md)）；不将 Orion Service JWT、上游凭据或一次性明文 token 下发浏览器或写入日志；TypeScript 侧处理外部 JSON 字典、配置键或嵌套对象查找时优先使用 `Object.hasOwn` / `Map` 阻断原型链键名污染（竞品参鉴 `deepseek-harness@cec1c39a`）。
5. **实时能力有明确边界。** Docs 正文协作继续由 Hocuspocus 分代房间 `container:doc:<id>:e<N>` 与单实例房间写锁围栏负责；Chat 实时提示复用 `collection:channel` 房（正文与未读计数真源留在 PostgreSQL）。
6. **完整产品流而非页面陈列。** 新页面与管理流至少覆盖加载态、空态、失败重试态、未授权/不可访问态、`zh-CN` / `en` 双语键集一致（`DIR-04`）、契约测试与 Playwright E2E，不得长期停留于原始 JSON `<pre>` 调试视图。
7. **状态随代码更新。** 每次创建或收口日期计划前，重新核对当前 `megaui` checkout、测试与同层仓库上游 OpenAPI；上游进度不自动等于 `megaui` 已完成。

## GitMono 五服务来源基线与接口边界

| 同层仓库 | 在 GitMono 中的职责 | `megaui` 消费或协作边界 | 路线图/契约参考路径（只读同层引用） |
|---|---|---|---|
| Mega2 | monorepo Git、CL、Cedar 路径 ACL、`ServicePrincipal`、Webhook/Bot、LFS/OCI、MST/2、Traces 仓库 | 认证会话、Git 浏览、CL 读写与合并门禁、Cedar `ci-authz`、未来 `GET /api/v1/traces/**` 消费 | `../mega2/docs/plan/plan-long.md` |
| Orion2 | `orion-server` 任务/队列/attempt 控制面、S3+GCS 日志 SSE、容器化 `orion-worker`（未来接管 Image/Scheduler） | 服务端 60s HS256 JWT 对接 `/v1/tasks`、`/v1/workers`、retry/cancel 与 attempt SSE；未来 `PT-06/07/08` 管理面 | `../orion2/docs/plan/plan-long.md`、`../orion2/docs/plan/plan-20261124-cl-build-pipeline.md` |
| Libra | 本地 VCS、Agent session 采集、`libra agent push --mega2` 写入 `refs/libra/traces` | `megaui` 不直连 `libra`；通过 `mega2` 间接消费 Libra 推送的 Agent Traces 与未来行级 `ai_edit_trace` | `../libra/docs/development/plan/plan-long.md` |
| ScorpioFS | 远程 MST/2 FUSE 工作区挂载守护进程 | 无直接交互；ScorpioFS 为 `orion-worker` 提供构建工作区挂载后端 | `../scorpiofs/docs/plan/plan-long.md` |

---

## 当前能力快照（2026-12-09）

核对基线：`megaui` `main` @ `8a0408046f71807f416328ef21867bc6b216d8b0`（最新双仓稳定发布 `v0.45.8`）。相较 `2026-09-12` 初版，已通过 [`plan-20261118.md`](plan-20261118.md)（`v0.44.0`）、[`plan-20261126-docs-editor-input-backlinks.md`](plan-20261126-docs-editor-input-backlinks.md)（`v0.45.1`）、[`plan-20261128-system-admin.md`](plan-20261128-system-admin.md)（`v0.45.1`）、[`plan-20261201-human-session-guard.md`](plan-20261201-human-session-guard.md)（`v0.45.2`）、[`plan-20261201-bot-admin-delegated-api.md`](plan-20261201-bot-admin-delegated-api.md)（`v0.45.5`）及跨仓 `../orion2/docs/plan/plan-20261124-cl-build-pipeline.md` 完成大量主干交付，但仍存在以下经过实证的长期缺口：

| 能力域 | 当前已交付基础（2026-12-09 实证） | 剩余长期缺口 | 源码/文档证据 |
|---|---|---|---|
| 认证与会话隔离 | 飞书邮箱验证码最小登录（`v0.44.0`）、纯 Cookie 人类会话白名单与 `get-session` 隔离（`v0.45.2`） | 仅剩 `DEFER-HSG-01`（网关 Basic Auth 自动剥离白名单）与 `DEFER-FSL-11/12/13` | [`plan-20261118.md`](plan-20261118.md)、[`plan-20261201-human-session-guard.md`](plan-20261201-human-session-guard.md) |
| Docs | Roam 读写合一页、Hocuspocus 分代房间 `:e<N>`、Lexical 基础输入（Enter 拆分/行内标记/`/` 菜单/折叠与代码块）、反向链接来源块提取/祖先路径/跳链（`v0.45.1`）、Bot 文档建改与双主体归因（`v0.45.5`） | 评论 edit/delete/reactions、协作者管理 UI、block search，以及 `DEFER-RN-21..26`（删除/Markdown 导出导入/Daily Notes/块选择等） | [`plan-20261126-docs-editor-input-backlinks.md`](plan-20261126-docs-editor-input-backlinks.md)、[`../implementation/document-page-features.md`](../implementation/document-page-features.md) |
| Issues | 列表、独立全宽新建页、详情、纯文本编辑、评论与详情 reaction、经办/标签/类型/项目/里程碑关联、admin issue metadata | 列表页 reaction 胶囊、Lexical 富文本正文与 link/block 派生索引仍缺 | [`../implementation/megaui-inventory.md`](../implementation/megaui-inventory.md)、`apps/web/lib/adapter/handlers/issues.ts` |
| Sessions / Agent Traces | 存在占位路由 `/{lang}/workspace/sessions/[threadId]` 与提案草案（2026-11-29）；Bot 端已有只读 traces 代理（`BOT-09`，仅供 Bot API） | **核心断裂（`GM-X-02` Top-3）：** `apps/web/lib/adapter/handlers/sessions.ts:9-42` 仍硬编码静态 `sess_demo` fixture；人类可见 Traces 页面为 `0`；`/{lang}/workspace/agent` 历史路径已删但首页引用仍需收口（`DEP-05`） | `apps/web/lib/adapter/handlers/sessions.ts:9-58`、[`../implementation/traces-ui-design.md`](../implementation/traces-ui-design.md) |
| Chat & Notifications | Channels/DM实时提示房、`BOT-12/24/39` Bot 发言与双主体归因、内部通知邮件幂等/防重保护 | 内部邮件已有管理端 SMTP 覆盖及环境回退，持久幂等与错误脱敏待补；消息删除延后 | [`../implementation/chat-collab-protocol.md`](../implementation/chat-collab-protocol.md)、`apps/web/lib/internal/notifications-email.ts:55-60` |
| CL / Code Review & Admin / Bot | 系统管理员后台（users/groups/audit/issues/notifications/code-admins，`v0.45.1`）、`/workspace/admin/bots` 与动态 Grant/Bot API（`v0.45.5`，关闭 `DEFER-ADM-02`）、CL 列表/详情/Checks/MergeBox UI | Bot 暂仅支持 CL `comment` 与状态变更（`DEFER-BOT-04`）；独立 Webhook/外部通知管理后台仍缺 | [`../implementation/bot-delegated-api.md`](../implementation/bot-delegated-api.md)、[`../implementation/system-admin.md`](../implementation/system-admin.md) |
| 构建（Orion2）与制品 / Git 写入 | 8 个 `/api/mega/orion/*` BFF、60s HS256 JWT、PG+Cedar `orion-authz` 复核（<=18s 收口）与 CL Checks/Builds SSE 日志已落地 | 仍缺独立全局 `/workspace/builds`（`DEFER-CLB-03`）、`home.ts:149` 将 `mainCI` 硬编码 `"unavailable"`、`admin/orion/page.tsx:26` 为原始 `<pre>` JSON；缺 `DEFER-ADM-01/03` 管理页、LFS/OCI Web UI 与受控 Git 写工作流 | `apps/web/lib/adapter/home.ts:149`、`apps/web/app/[lang]/workspace/admin/orion/page.tsx:26`、`apps/web/lib/adapter/handlers/code.ts` |

---

## 长期能力总览

| ID | 长期能力 | 优先级 | 状态 | 全栈映射（2026-12-09 审计） | 一句话缺口与当前进展 |
|---|---|---|---|---|---|
| **WF-01** | Docs 协作与发现闭环 | P0 | 部分实现 | `megaui:WF-01` | Roam 输入基础与反向链接祖先路径已随 `v0.45.1` 交付；评论 edit/delete、协作者管理 UI、block search 与 `DEFER-RN-21..26` 仍未闭合。 |
| **WF-02** | Issues 完整编辑与反馈 | P0 | 已验证 | `megaui:WF-02` | 纯文本正文与详情页 reaction 已可用；列表页 reaction 胶囊、Lexical 富文本正文与 link/block 派生索引仍缺。 |
| **WF-03** | 持久化 Sessions、Agent Traces 展示与对象图 | P0 | 已验证 | **`GM-X-02`（Top-3）** / `megaui:WF-03` | **`sessions.ts:9-42` 仍返回静态 `sess_demo`**、人类 Traces 页面为 `0`；上游 `mega2` `/api/v1/traces/**` 9 路由与 `libra agent push --mega2` 已就绪。 |
| **WF-04** | Chat 实时订阅 | P1 | 已实现 | `megaui:WF-04` | 已落地 `megaui-collab` collection 提示房 + 断线轮询回退 + Bot 频道双主体归因（`v0.45.5`）；消息删除仍为历史延后项。 |
| **WF-05** | Docs Roam 读写页契约 | P0 | 已实现 | `megaui:WF-05` | 已交付并在 `v0.45.1`（`plan-20261126`）增强块内行内格式、代码块语法与页底反向链接来源块定位。 |
| **OP-01** | 生产邮件投递 | P0 | 已验证 | `megaui:OP-01` | 已在本地实现内部邮件错误脱敏、PG 持久幂等、Resend 请求幂等键及 SMTP 歧义阻断。后台轮转已通过本地验收，联合发布待验。 |
| **OP-02** | CL 写操作产品化 | P1 | 部分实现 | `megaui:OP-02` | 已交付 CL 详情/Files Diffs/Checks/MergeBox 与评论/状态变更；其余写操作（reviewer/approval/labels 等）受制于上游 `mega2` 路由契约（`DEFER-BOT-04`）。 |
| **OP-03** | Webhook、Bot 与外部通知管理 | P1 | 部分实现 | `megaui:OP-03` | **`admin/bots`、Token 轮换、动态 Grant 与 Bot 委托 API 已随 `v0.45.5` 全量交付（关闭 `DEFER-ADM-02`）**；Webhook、path filter 与 Slack/generic 通知管理 UI 仍缺。 |
| **OP-04** | LFS、OCI 与 Artifact 可见性/管理 | P2 | 已验证 | `megaui:OP-04` | `mega2` 后端对象与 Registry 能力尚未进入 Workspace 产品界面。 |
| **OP-05** | Build 可见性与全局构建总览 | P1 | 部分实现 | **`GM-X-01`（Top-5 残余收口）** / `megaui:OP-05` | CL Checks 与 attempt SSE 已通；**仍缺全局 `/workspace/builds`（`DEFER-CLB-03`）、`home.ts:149` `mainCI` 硬编码 `"unavailable"`、`admin/orion/page.tsx` 为 `<pre>` JSON**。仅消费 `orion2`，不依赖已删除的 `mega2` Bellatrix。 |
| **OP-06** | Git 写入工作流 | P2 | 候选 | `megaui:OP-06` | Code 页面保持只读浏览；进入日期计划前需限定首个受控单文件写场景与 `mega2` 权限/冲突契约。 |
| **OP-07** | MegaUI 完整构建管理与 Orion 接管 | P1 | 部分实现 | **`GM-X-01`（Top-5 残余收口）** / `megaui:OP-07` | 已交付 8 个 `/api/mega/orion/*` BFF、60s HS256 JWT、PG+Cedar 复核 SSE（<=18s 收口）；仍缺 `DEFER-ADM-01/03`（Orion 队列/取消/Worker/Image/Presign/VM/Terminal）及全站 `503` vs `403` 一致性扩展。 |

---

## A. Workspace 完整性（`WF-01..05`）

### `WF-01`：Docs 协作与发现闭环（状态：部分实现 | 优先级：P0）

- **已交付子集：** Roam 读写合一页、Hocuspocus 分代房间 `:e<N>` 协同与单实例写锁围栏、Lexical 块输入基础与 `0032` 来源块反向链接 ancestors 查询（[`plan-20261126-docs-editor-input-backlinks.md`](plan-20261126-docs-editor-input-backlinks.md)，`v0.45.1`）、Bot 文档新建/编辑 CAS 与双主体归因（`v0.45.5`）。
- **剩余缺口与完成判据：**
  1. 文档评论支持受权限保护的编辑与删除，以及一致的衍生计数投影。
  2. 文档协作者可列出、授权变更与移除，并在协作鉴权中实时反映文档删除状态（关联 `DEFER-RN-21`）。
  3. 块级全文检索具备有界结果与锚点定位；协同失败与权限错误有稳定双语反馈（`zh-CN`/`en`）。
  4. 按产品优先级逐步承接 `DEFER-RN-21..26`（文档删除、Markdown 导出/导入、Daily Notes、跨块选择编辑与入向 Unlinked References 索引）。

### `WF-02`：Issues 完整编辑与反馈（状态：已验证 | 优先级：P0）

- **完成判据：** 有权限用户可通过 Lexical 富文本编辑器保存 Issue 正文并具备并发/失败反馈；list 与详情页 reaction 胶囊及计数实时同步且幂等；link/block 派生索引覆盖 Issue；admin 与 workspace 侧共享规范化的 label / assignee / milestone 目录与筛选。

### `WF-03`：持久化 Sessions、Agent Traces 展示与对象图（状态：已验证 | 优先级：P0 | **2026-12-09 全栈审计 `GM-X-02` Top-3**）

- **用户问题与全栈断点实证：**
  - 上游存储与采集链路已贯通：`mega2`（`v0.43.0`）已上线 `/api/v1/traces/**` 9 条只读路由，`libra` 已交付 `libra agent push --mega2` 写入 `refs/libra/traces`。
  - 但消费端在 `megaui` 最后一公里完全断裂：`apps/web/lib/adapter/handlers/sessions.ts:9-42` 仍硬编码并返回静态 `sess_demo` fixture（`"Investigate flaky CI"`、`usage: { totalTokens: 1680 }` 等假字段）；工作区尚无任何面向人类用户的 Traces 列表/详情页面（`BOT-09` 仅服务机器 Bot `/api/mega/bot/v1/traces/**`）；且需收口 `DEP-05` 关于历史 `/{lang}/workspace/agent` 路径在 `home.ts` 引用的兼容决策。
- **最小切入点与设计参考：** 以 [`../implementation/traces-ui-design.md`](../implementation/traces-ui-design.md)（2026-11-29 草案）为设计起点，**首版先接入人类只读 Traces 浏览竖切**（`GET /api/mega/traces/{capabilities, targets/resolve, targets/{id}/streams, streams/{id}/sessions...}` + `/workspace/traces` UI），彻底下线 `sess_demo` 对真实工作区入口的冒充；后续再结合持久化 Session/Object Graph 需求补齐对象时间线。
- **完成判据（纳入 2026-12-09 审计要求）：**
  1. 彻底移除或隔离 `sess_demo` 硬编码假数据，任何生产/真实会话与 Traces 页面不得把静态 `usage`、伪造 `decisions` 或假引用渲染为真实数据。
  2. 先经实测验证逐用户 `megaui ↔ mega2` Traces 目标授权传递（撤权生效、禁跨用户读、对未知与无权返回不可区分 `404`、禁共享高权限管理员 token）；未通过逐用户鉴权验证前，真实 Traces 数据面保持 fail-closed。
  3. 上线 `/[lang]/workspace/traces` 只读 UI 与 BFF：覆盖 `target → stream → session → checkpoint → transcript` 分页（opaque cursor 禁跨筛选复用、正文字节严格有界、UTF-8 截断/脱敏/`index_pending` 诚实呈现、禁拼装未去重全量对话、禁执行 transcript 中 HTML）。
  4. 为上游 `libra:AG-ATTR` 计划交付的行级 `ai_edit_trace` 归因预留只读消费字段与展示槽位（兼容新增 JSON 字段、仅展示经 `libra` 过滤非 `Temporary` 且预清洗脱敏的真实轨迹）。
  5. BFF 与客户端零明文上游凭据、transcript 原文或 cursor 日志；查询缓存按登录主体及 stream scope 隔离并在登出/切换账户时清空。
- **不做：** 不把 Agent 模型推理线程与用户 Sessions 混为一张未经 ADR 固化的表；首版 Traces 不做删除、导入、编辑、自动推送或跨 stream 伪造统计。

### `WF-04`：Chat 实时订阅（状态：已实现 | 优先级：P1）

- 已完成 `megaui-collab` `collection:channel` 实时提示房、断线轮询回退与连接回收，并随 `v0.45.5` 完成 Bot 创建频道及双主体归因徽标（`BOT-12/24/39`）；消息删除保持独立延后项。

### `WF-05`：Docs Roam 读写页契约（状态：已实现 | 优先级：P0）

- 已完成读写合一 `/docs/[docId]` 与页底反向链接，并在 `v0.45.1`（`plan-20261126`）交付编辑器基础输入与来源块祖先路径深链；TS 层处理外部字典继续遵守 `Object.hasOwn` / `Map` 规则。

---

## B. 生产可靠性与协作运营（`OP-01..03`）

### `OP-01`：生产邮件投递（状态：已验证 | 优先级：P0）

- [Kubernetes 就绪计划](plan-20261212-kubernetes-readiness.md) 的 `KUI-10/11/23/17/35` 已在本地实现管理端 SMTP 优先、环境回退、错误脱敏、共享 PG 租约、幂等键、23 小时阻断与 SMTP 人工核对。详见[配置与操作步骤](../configuration.md)。
- `KUI-36` 无请求轮转和 `KUI-28` 交接已本地验收并签名。尚需 `KUI-38` 审计 OP-01 与 `KUI-12` 合并复核及双仓联合发布验证。
- **完成判据：** 验证管理端 SMTP 优先、环境回退、配置异常脱敏与持久化幂等。覆盖渲染、指纹冲突、租约接管、真实 sender 同键重发、Resend 满 23 小时阻断、SMTP 人工对账及崩溃恢复。

### `OP-02`：CL 写操作产品化（状态：部分实现 | 优先级：P1）

- **已交付：** CL 列表、概览、Files Diff（支持修订范围与查看进度）、Checks/Merge Box 状态及基础评论/状态流，并支持 Bot 对受限 CL 进行评论与状态协同（`BOT-22`）。
- **剩余缺口与边界：** 上游 `mega2` 尚无已发布的 CL `labels` / `assignees` / `reviewers` / `code_review` 对应 HTTP 路由（`DEFER-BOT-04`）；后续每个 CL mutation 必须先依据 `mega2` 当期 OpenAPI re-pin、绑定 Cedar 权限与补偿/重试策略后方可排期，不得在 UI 伪造本地成功态。

### `OP-03`：Webhook、Bot 与外部通知管理（状态：部分实现 | 优先级：P1）

- **已交付：** 系统管理员 `/[lang]/workspace/admin/bots` 后台（CRUD/停用/启用）、双槽位 Bot Token 轮换（仅创建/轮换弹窗展示一次明文）、设置页人类同步动态 `mgrant_` Grant 签发/吊销与专用 `/api/mega/bot/v1/**` API（[`plan-20261201-bot-admin-delegated-api.md`](plan-20261201-bot-admin-delegated-api.md)，`v0.45.5` 关闭 `DEFER-ADM-02`）。
- **剩余缺口：** 为 `mega2` 后端 Webhook 订阅、路径过滤、secret 创建时单次展示与 Slack/generic webhook 通知渠道提供管理员管理 BFF 与 UI（注：`mega2` 出口 webhook 自身须配合 `mega2:SB-02` 实现私网/环回 SSRF 默认拒绝，前端管理流须处理相应 URL 校验失败错误）。

---

## C. 工件、构建与 Git 管理面（`OP-04..07`）

### `OP-04`：LFS、OCI 与 Artifact 可见性/管理（状态：已验证 | 优先级：P2）

- **完成判据：** 在受 Cedar 权限控制的授权仓库下，支持查看受 `mega2` 后端支持的 artifact set、OCI tags/manifests 及 LFS 对象/锁；大列表与下载保持严格有界且 404/403 不泄漏对象存在性。不承诺 `mega2` 尚未提供的 OCI `_catalog`、referrers、GC 或独立 token service。

### `OP-05`：Build 可见性与全局构建总览（状态：部分实现 | 优先级：P1 | **2026-12-09 全栈审计 `GM-X-01` Top-5 残余收口**）

- **架构铁律（替代已删除的 Bellatrix）：** `../mega2` 已在 `8fac3c98` 前物理删除 `src/bellatrix/` 与 `build_triggers` / `orion_tasks` 表，`[build]` / `[orion_server]` 设 fail-closed。`megaui` 构建可见性与触发只消费 `../orion2`（`/v1/tasks` 等）与 `mega2` CL CI 状态契约，严禁要求 `mega2` 加回 Bellatrix。
- **已交付子集（`plan-20261124-cl-build-pipeline`）：** CL Checks Tab、单卡任务触发/重试/取消、与实时 SSE attempt 日志控制台。
- **剩余缺口与完成判据：**
  1. 落地独立全局 `/{lang}/workspace/builds` 列表与筛选总览页（承接 `DEFER-CLB-03`），支持按仓库/CL/状态/attempt 分页检索，并区分「工作区全局构建视图」与「完整 VM 宿主调度控制」。
  2. 替换 `apps/web/lib/adapter/home.ts:149` 硬编码的 `mainCI: isOrion2Configured(...) ? "unavailable" : "unconfigured"`，对接经 `mega2`/`orion2` 授权校验的真实主干 CI 状态真相。
  3. 改造 `apps/web/app/[lang]/workspace/admin/orion/page.tsx:26` 的原始 `<pre>{JSON.stringify(task)}</pre>`，交付结构化详情、目标状态、错误原因、空态/失败态与双语展示。

### `OP-06`：Git 写入工作流（状态：候选 | 优先级：P2）

- **现状与界限：** 当前 `apps/web/lib/adapter/handlers/code.ts` 保持严格只读浏览；进入日期计划前必须先在 `mega2` 确定首个安全、受 Cedar 权限约束且具明确冲突语义的受控单文件写接口；不在浏览器端重做 Git smart HTTP / SSH / LFS 协议。

### `OP-07`：MegaUI 完整构建管理与 Orion 接管（状态：部分实现 | 优先级：P1 | **2026-12-09 全栈审计 `GM-X-01` Top-5 残余收口**）

- **已交付子集（`plan-20261124-cl-build-pipeline` → `v0.45.1`）：** 纯服务端 `@megaui/engine/services/orion2`（60s 短效 HS256 JWT、禁止前端持有长效密钥）、全站规范来源 CSRF 守卫、8 个 `/api/mega/orion/*` 代理路由与 `orion-authz.ts` PG+Cedar 复核逻辑，以及背压解耦的 attempt SSE 日志代理（`<= 18s` 撤权终止）。
- **剩余缺口与完成判据：**
  1. 待 `orion2:PT-06/07/08` 在上游正式发布控制面契约后，承接 `DEFER-ADM-01`（Orion 全量任务列表、按范围取消、targets、worker/scheduler 状态管理）与 `DEFER-ADM-03`（受限 Image catalog 注册、digest 校验、presign GET/PUT 编排与受权限控制的交互式 Terminal / VM 生命周期管理）。
  2. 全站推广并测试与 `orion-authz.ts` / `shared.ts` 一致的 `503`（上游鉴权/服务不可用）vs `403`/`404`（权限拒绝/越界隐藏）错误语义分层守卫，保证未来新增 `/api/mega/orion/**`、`admin` 与 `traces` 路由不在上游瞬断时误返回 `403`（参照 `EpicGames/lore@f2013946`）。
  3. Browser Origin 校验、session 过期或管理员撤权必须在已打开 SSE / 未来 WebSocket Terminal 连接上界内自动终止并清理上游会话；完成 Orion mock、鉴权越界、限流与 Playwright E2E 证据。

---

## 横切验收门禁与工程红线

- **标准检查与守卫：** 日期计划继续严格遵守 `../../AGENTS.md` 中的 `CMD-00..10` 与 `scripts/check-*.sh`（含 `check-docs-links.sh`、`check-brand-residue.sh`、`check-secret-keys.sh`、依赖方向守卫 `lint:deps` 与禁止非人类 Better Auth 插件 AST 守卫）。
- **契约、错误与数据隔离：** 所有上游调用只走 `apps/web/lib/adapter/**` 与 `packages/engine/src/services/**`；严格区分未授权/拒绝（`403`/`404`）与上游不可用（`503`）；TS 层操作外部输入键名避免原型链污染（`Object.hasOwn` / `Map`）；严禁将敏感令牌、transcript 原文或 cursor 写入日志或浏览器持久存储。
- **许可与架构红线：** 不复制外部强传染/非开源许可代码（`GPL-2.0`/`BSL-1.1`/`FSL-1.1-MIT`/`AGPL-3.0`/`CTX Source-Available`）；不复制桌面 CUA / IM 产品壳（2026-12-09 审计不做 Top-3 #2）；不要求 `mega2` 恢复已废弃的 Bellatrix 或企业组织架构旧模式。

## 不进入本长期优先队列的项

- **已永久关闭或长期延后的产品范围：** 手机登录、第三方多余社交登录与第三语言（需独立产品决策）、D1/Workers 边缘运行时、`megaui` 自身独立通知 webhook 渠道（不与 `OP-03` 管理 `mega2` webhook 混淆）、浏览器端完整 Git smart HTTP/LFS 协议实现。
- **上游后端自有域：** `mega2` 服务端 Traces 仓储、Git/SSH 协议兼容矩阵、`orion2` `PT-05..08` runner/KVM/image 存储实现、`libra` 本地采集/记忆/`ai_edit_trace` 计算与 `scorpiofs` FUSE 守护进程，均由对应仓库路线图拥有，`megaui` 仅在上游契约就绪后评估消费面。

## 日期计划索引

| 日期计划 | 主要归属 | 当前状态 | 说明 |
|---|---|---|---|
| [`plan-20261201-bot-admin-delegated-api.md`](plan-20261201-bot-admin-delegated-api.md) | `OP-03`、`WF-01`、`WF-04`、`OP-02`（Bot 协同） | 已收口（44/44 `done` / `complete`，`v0.45.5`） | 交付 Bot 后台、`mgrant_` 授权、专用 Bot API、文档双主体归因与频道 Bot 发言；关闭 `DEFER-ADM-02` 与 `DEP-BOT-01..04` |
| [`plan-20261201-human-session-guard.md`](plan-20261201-human-session-guard.md) | 认证与会话隔离基础 | 已收口（7/7 `done` / `complete`，`v0.45.2`） | 交付纯人类 Better Auth 插件白名单、AST 守卫与 `/api/auth/get-session` 纯 Cookie 隔离 |
| [`plan-20261128-system-admin.md`](plan-20261128-system-admin.md) | 系统管理后台（`admin/*`） | 已收口（36/36 `done` / `complete`，`v0.45.1`） | 交付用户/组/审计/Issue/通知/Code Admin 后台；遗留 `DEFER-ADM-01/03..06` |
| [`plan-20261126-docs-editor-input-backlinks.md`](plan-20261126-docs-editor-input-backlinks.md) | `WF-01` / `WF-05`（部分切片） | 已收口（23/23 `done` / `complete`，`v0.45.1`） | 交付文档编辑器基础输入与反向链接祖先路径定位；遗留 `DEFER-RN-01..32` |
| [`plan-20261118.md`](plan-20261118.md) | 企业登录最小闭环 | 已收口（65/65 `done` / `complete`，`v0.44.0`） | 交付飞书邮箱验证码最小登录并清理旧企业表；取代 [`plan-20261117.md`](plan-20261117.md) |
| 跨仓 `../orion2/docs/plan/plan-20261124-cl-build-pipeline.md` | `OP-02`、`OP-05`、`OP-07`（CL 子集） | 已收口（`v0.45.1` 关联交付） | 交付 CL Checks/Builds UI、8 个 `/api/mega/orion/*` BFF 与 SSE 日志代理；遗留 `DEFER-CLB-03` |
| 历史前期计划（基线重置前归档，不作当前文件链接）：`plan-20260902.md` 至 `plan-20260918.md` | `WF-04`、`WF-05` 等首版基础 | 历史已实现并归入基线 | 对应 Workspace 首版、Roam 读写页与 Chat 提示房已并入当前代码基线 |
| （待建）Agent Traces 人类只读界面与持久化 Sessions 计划 | `WF-03`（`GM-X-02` Top-3） | 待立项（设计草案见 [`../implementation/traces-ui-design.md`](../implementation/traces-ui-design.md)） | 先完成逐用户 Traces 授权验通，下线 `sess_demo`，落地 `/workspace/traces` 与行归因展示 |
| （待建）Orion 全局构建与管理面收口计划 | `OP-05`、`OP-07`（`GM-X-01` Top-5） | 待立项（部分依赖 `orion2:PT-06/07/08`） | 落地 `/workspace/builds`（`DEFER-CLB-03`）、真实 `mainCI`、`admin/orion` 结构化与 `DEFER-ADM-01/03` |
| [`plan-20261212-kubernetes-readiness.md`](plan-20261212-kubernetes-readiness.md) | `OP-01`（内部产品通知邮件生产化与 PG 幂等，`KUI-35` → `KUI-36` 后台轮转 → `KUI-28` 交接）及 K8s 部署 P0–P2 切片 | **`v0.73` R73 双审通过，待签名，邮件进度见 OP-01，逐卡状态见配套计划** | `2026-12-18 00:56:56 UTC` 已按 v0.45.12 现行基线修订为 `v0.73`（38 卡 `KUI-01..KUI-38`，迁移 `0039..0044`，127 节点 DAG）：`0039..0044` 分属 `KUI-07`/`KUI-21`/`KUI-22`/`KUI-31`/`KUI-26`/`KUI-24`；`KUI-09`/`27`/`33` 异步 PG `user_presence` 迁移；`KUI-03` 维护锁+`$1`/`escapeIdentifier`/`>=30s`、`KUI-30`（`7/8, 8/8`）+ `KUI-34`（`7/8, 8/8`）严格 `type(v) is int` 与非空 `str`（`U19-01`）；`KUI-11`/`23`（`8/8, 4/8`）、`KUI-35`（`7/8, 4/8`）、`KUI-17`/`36`（`8/8, 5/8`）与 `KUI-28 VER4` 线性有序核 34 笔签名链（含可选 `governance_commit`）原子封签 `DEP_KUI_05_HANDOFF_FILE`；`KUI-12` 块 `--!?>`/行内 `-->` 与表行 `<!--` 禁令、`:?-+:?`+全容器 HTML 禁令、封闭文法+`check_er06_cd_cell`（统一同形词/`NFKC`/全角斜杠、阻 `Ν/Α`/纯标点/`percent`/`pct`/小数/`zero`/中文 N/A［放行 `无需推送`］、16 项无文档 `N/A` 与正像文档标记）、证据尾去重+`SURFACE_PILLARS["⑥"]`、semver 掩码前检原始 `.sql`/`migrations=`、精确 3 文件 `set(ptouched)==docs_set` 与升级 `verify_mega2_producer_history`（78 卡完整头/行、`KRD-71..78、KRD-16/17/18` `pending`、66 前序 `all_commits[cid]`、`KRD-36` `self-commit` 与 67 张前置/产方卡精确路径+肯定式 C/D 证据、`X20-03..06`）；`KUI-13 VER3`（Setext+HTML T1–T6+同栈 GFM 表 `_iter_block_lines`+`_gfm_split_cells`+容器感知 `collect_ref_defs`+块 `--!?>`/行内 `-->`+§6.6 标签+实体不二次剥除+`~~~`/缩进/表后代码保留单遍 `render_md_visible`+`CONFUSABLES`/`_JOIN`+`normalize_report_lines`/`normalize_report_doc`、`Review log` 锁定 `Scope == frozen v0.73`+合计 `P2`+`<owner>` ASCII+`R73`+raw `_`→空格双检+扩 `REV_CONFLICT_RE`）与 `KUI-14 VER8/VER9`（`12/12, 11/12`，37 前序与终态 `remote-pending` 例外封闭证据，零 `assert`）。配对 `../mega2` `KRD-01..KRD-78`（`KRD-29`..`KRD-36` 协调），KUI-37 纳入真实查询回归，本行经独立 Commit 2 落地 |
| （待建）Docs 评论编辑/协作者与块级检索 / Webhook / LFS-OCI 计划 | `WF-01`、`WF-02`、`OP-03`、`OP-04` | 未建 | 按优先级分别拆立日期计划 |

## 竞品审计历史

| 日期 | 范围与基线 | 结果摘要 |
|---|---|---|
| 2026-12-09 | 第二轮全栈竞品审计（五服务对齐；`megaui` @ `8a04080`，`v0.45.8`；36 归一化产品） | **重建 `megaui/docs/plan/plan-long.md`**，保留 `WF-01..05` 与 `OP-01..07` 编号并依据实证刷新状态；写入 `GM-X-02`（`WF-03` 下线 `sess_demo` 与 Traces UI）、`GM-X-01`（`OP-05/07` `/workspace/builds`、`mainCI`、`admin/orion` 与 `DEFER-ADM-01/03`）、`503`/`403` 错误分层与 TS `Object.hasOwn`/`Map` 护栏。 |
| 2026-11-02 | 首轮全栈竞品审计（旧基线 `b31bc97f`） | 增补 `OP-07`（Orion 接管）并更正 `mega2` Bellatrix 已删除事实。 |
| 2026-09-12 | 首次建立 `plan-long.md` | 确立 `WF-01..05`（`WF-05` 随后增补）与 `OP-01..06` 长期框架。 |
