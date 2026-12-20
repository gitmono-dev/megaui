# megaui Kubernetes 部署 P0–P2 就绪计划（2026-12-12）

**仓库基线:** `megaui` `origin/main` `db76577bf90e7bc13c420adc63e6d2ab8e80e214` · **配对基线:** `../mega2` `origin/main` `08a318516585bcca3d99fdccc74b9ce88b0f22d6`（`Cargo.toml` 当前 `version = "0.45.12"`；最新已发布双仓稳定版本 `v0.45.12`，`2026-12-14`） · **版本策略:** `G-12` 计划级单次双仓协调 `patch` 发布（`v${NEXT_PATCH}`，由 `../mega2` `KRD-17` 独占递增；当前状态与修订记录见「评审结论与修订记录」）

> **模板版本对照说明（`v1.0`）：** 本计划严格遵循 [`plan-template.md`](plan-template.md) `v1.0` 与根 [AGENTS.md](../../AGENTS.md) 编写，全文沿用 `GC-01..GC-15`、`ADR-ARCH-01`、`ER-01..ER-14`（含 `ER-13` `T-1..T-6` 与 `ER-14` 测试资源清理）、`CMD-00..10` 与 `G-01..G-12`；计划特有补充约束另行编号为 `GC-KUI-*`。按 `ER-06` 与 `scripts/check-docs-links.sh` 规范，`docs/` 内指向跨仓 `../mega2` 或尚未创建 `(new)` 文件的引用统一使用反引号路径而非 Markdown 相对链接。

## 文档职责

本文面向 Kubernetes（自托管 K8s 与云托管集群）上线前收敛 `megaui` 的 **P0–P2 容器镜像构建安全与可读性、加锁数据库迁移初始化、无状态健康探针与平滑停机、多副本一致的 PostgreSQL 共享限流与在线状态、以及 `OP-01` 内部产品通知邮件生产化与崩溃栅栏幂等** 全部工程任务（`KUI-01..KUI-40`，共 40 张任务卡），与 `../mega2/docs/plan/plan-20261212-kubernetes-readiness.md` 成对协同并在全部成员卡完工后协调执行一次 `patch` 双仓发布（`v${NEXT_PATCH}`）。

本文只规划任务与验收标准，不宣称任何代码或迁移已实现；每张卡片开工前必须按 `ER-01` 与 `ER-02` 重刷源码锚点与 `_journal.json` 末项，并确保所有前置条件与依赖均已满足。

### 适用范围

- 构建、镜像与 CI 发布面：`.dockerignore`、`.github/workflows/docker.yml`、`apps/web/Dockerfile`（`db-init` 与 `runner`）、`apps/collab-server/Dockerfile`、`apps/collab-server/package.json`
- 运行时应用与探针：`apps/collab-server/src/{server.ts,internal-api.ts,index.ts}`、`apps/web/app/api/livez/route.ts` `(new)`、`apps/web/app/api/health/route.ts`、`apps/web/middlewares/auth.ts`（KUI-06/37/32 保持 `apps/web/instrumentation.ts` 不变，仅 KUI-36 可在既有启动检查后挂接对账）
- 数据层、认证与共享状态：`packages/database/src/migrate-locked.ts` `(new)`、`packages/database/package.json`、`packages/database/drizzle/0039..0044_*.sql` `(new)`、`packages/database/src/schema/{auth/auth.ts,mega/*}`、`packages/database/src/migrate.test.ts`、`packages/auth/src/create-auth.ts`、`apps/web/lib/presence/store.ts`、`apps/web/lib/adapter/handlers/users.ts`
- `OP-01` 内部邮件与扩展：`packages/email/src/{types.ts,providers/resend.ts}`、`apps/web/lib/internal/{notifications-email.ts,idempotency-store.ts}`、`apps/web/tests/contract/mega-agg.spec.ts`
- 文档与测试落点：`docs/configuration.md`、`docs/implementation/feishu-login.md`、`docs/plan/{plan-20261212-kubernetes-readiness,plan-status,README,plan-long}.md`、`tests/guards/`、`packages/**/src/*.test.ts`、`apps/collab-server/src/*.test.ts`、`apps/web/tests/{unit,contract}/`

### 非目标

- **不**在本计划内将 `apps/collab-server`（Yjs Hocuspocus 内存文档房）改为 Redis Pub/Sub 多副本协同集群；本计划仍维持单副本 `replicas: 1` + `strategy.type: Recreate`（已登记 `DEFER-KUI-01`）。
- **不**在本计划内改造 `megaui` 对象存储公私双桶 / `Presign` 分流（已登记 `DEFER-KUI-02`）。
- **不**引入 Redis/Valkey 外部缓存作为 Better Auth `secondaryStorage`；当前采用 Better Auth `1.7.30` 内建 PostgreSQL `rateLimit.storage: "database"` 解决多副本一致性（扩展迁出已登记 `DEFER-KUI-03`）。
- **不**修改 `../deployment2` 目录、不越仓修改 `../mega2`（由 `../mega2` `KRD-28`/`35`/`30`/`36` 自行对齐 Compose 集成与房间拒绝联调并在 `KUI-13` 前经 `DEP-KUI-04` 交接），且不修改 `apps/web/instrumentation.ts` 既定信号与启动角色校验语义。

### 成功定义

- **零敏感泄露与可靠制品**：`.dockerignore` 递归排除全仓 `.env*`（仅保留两个样本文件）；`docker.yml` 移除环回构建期 `ws://127.0.0.1:7002`、导出三镜像 `megaui-manifest-digests.txt` 并经 `docker buildx imagetools inspect` 核验双架构（`linux/amd64` + `linux/arm64`）。
- **非 root 且并发安全的数据库初始化**：`packages/database/src/migrate-locked.ts` 先在 maintenance DB 序列化冷库建库，再以单条固定目标库 `pg.Client` 持有 PG Advisory Lock 运行 Drizzle 迁移；两处锁等待均在 DDL 前恢复无限等待语义。`apps/web/Dockerfile` `db-init` 移除在线安装、配置 UID `1001` 可读 `COREPACK_HOME=/usr/local/share/corepack`，两个完整并发进程与两个完整并发容器均从目标库不存在的状态干净退出 `0`。
- **生产级探针与安全运行时**：`megaui-collab` 在 `NODE_ENV=production` 启动即 fail-closed 拒绝 `MEGA_COLLAB_DEV_ALLOW_AUTHENTICATED=1`，暴露 `/readyz` 并响应 PID 1 `SIGINT`/`SIGTERM`；`megaui-collab` 与 `megaui-next` 镜像实测 UID `1001`、`TSX_TSCONFIG_PATH`、`tsx` 依赖保留、`/api/livez`（`200` 无 DB）与 `/api/health`（PG 中断 `503`）分层准确，探针卡不改 `apps/web/instrumentation.ts`，KUI-36 保持角色校验顺序和信号语义。
- **多副本共享 PG 状态与 `OP-01` 闭环**：前滚迁移 `0039..0044`（`KUI-07` `0039`、`KUI-21` `0040`、`KUI-22` `0041`、`KUI-31` `0042`、`KUI-26` `0043`、`KUI-24` `0044`）在升级、重跑、中断恢复、真实 **DML-only 非 owner 角色 CRUD**（`rate_limit` / `user_presence` / `internal_email_idempotency`）与 `assertRuntimeRoleScope` 全过；`user_presence.user_id` 外键正确指向 `user.id`；Better Auth `1.7.30` PostgreSQL 限流通过跨实例并发竞态 `429` 验证；在线状态由 `KUI-09` 新增 4 枚异步 PG 导出（保留旧同步导出保编译，`U9-P1-1`）、`KUI-27` 切换 `handleUsersGet` 批量 `SELECT` 与 UI 单测同步、`KUI-33` 切换 `handlePresencePost` `heartbeat`/`offline` 异步 `await`、补延迟/拒绝单测并删除旧同步导出；`OP-01` 实现懒加载配置、脱敏 `503`、崩溃栅栏租约认领、严格 `Z` UTC/`5m` 偏斜 `400` 与超龄 `422` 校验、Resend `< 23h` 保守重放边界与 SMTP 投递歧义对账（拆为 `KUI-17` + `KUI-35`）。 `KUI-36` 交付邮件超窗对账的有界后台轮转。
- **完整门禁与协调发布收口**：40 张卡片全部满足 `G-*` 粒度与 `ER-*` 闭环（零 Python `assert`，零 `AC` 复合谓词超限，容器/日志脚本全 `fail-closed`），34 张实现/迁移卡与 2 张交接卡的本地候选镜像经 `KUI-40 VER4..81` 与 `DEP-KUI-05` 产出封签 `DEP_KUI_05_HANDOFF_FILE`（绑定 `MEGAUI_PLAN_BASE..KUI-40` 36 笔 `-s -S` + `<KUI-xx>` 主题提交、`handoff_bundle_sha256` 与三镜像 ID）交付 `../mega2` `KRD-28`/`45`/`48`/`35`/`30`/`36`，待 `KRD-36` 完成共存联调并产出封签 `DEP_KRD_05_HANDOFF_FILE` 交付 `DEP-KUI-04` 后，由 `KUI-12`（逐表面多支柱独立项与 `0039..0044`、双向封签交接与 36 笔签名链、前序 36 卡封闭 VER/ER-05/`check_er06_cd_cell`）审计确认适用 `patch`。`KUI-13` 作为协调发布开启阶段单次推送并交付 `DEP-KUI-02`，`../mega2` `KRD-17` 完成 `v${NEXT_PATCH}` 双仓协调发布后，由 `KUI-14` 完成单 `runs` 查询 + immediate attempt jobs、不可变证据与暂存 39 前序非零互异签名 SHA 核对并闭合全部文档索引。

---

## 事实基线

> 所有行号与源码锚点须在每张任务卡开工前重新核实刷新（`ER-02`）。

| 类别 | 当前事实 | 证据 |
|---|---|---|
| 构建忽略与 CI 镜像 | 原远端缺少递归规则，本地已补根规则，仍需守卫 Dockerfile 专属覆盖；`.github/workflows/docker.yml` 第 50、58 行硬编码 `build_args: "NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL=ws://127.0.0.1:7002"`，第 248–282 行未导出统一 `megaui-manifest-digests.txt` | `.dockerignore:17-25`、`.github/workflows/docker.yml:50,58,248-282` |
| 容器镜像定义 | `apps/web/Dockerfile` `db-init` 阶段以 root 安装临时 `drizzle-kit@0.31.11`、未设置 UID `1001` 可读 `COREPACK_HOME`；`apps/collab-server/Dockerfile` 以 root 运行 `pnpm --filter @megaui/collab-server start`、`apps/collab-server/package.json` 把 `tsx@^4.23.15` 置于 `devDependencies`；`apps/web/app/[lang]/layout.tsx:41` 已支持运行时 `MEGA_COLLAB_BROWSER_URL` | `apps/web/Dockerfile:59-72`、`apps/collab-server/Dockerfile:36-46`、`apps/collab-server/package.json:9-23`、`apps/web/app/[lang]/layout.tsx:41` |
| 协作与 Web 探针/生命周期 | `apps/collab-server/src/server.ts:82` 允许 `MEGA_COLLAB_DEV_ALLOW_AUTHENTICATED === "1"` 无视 `NODE_ENV=production`；`internal-api.ts` 只有 `/health` 无 `/readyz`；基线 `apps/web/app/api/health/route.ts:30,58` 仅构造查询，断库仍返回 200，KUI-37 修复。原基线尚无 `/api/livez`；`middlewares/auth.ts:50` 仅放行 `/api/health`；`instrumentation.ts:1-37` 无信号处理器（受 `feishu-login-shutdown.spec.ts:46-50` 守卫） | `apps/collab-server/src/server.ts:82`、`apps/collab-server/src/index.ts:11-28`、`apps/web/app/api/health/route.ts:1-63`、`apps/web/middlewares/auth.ts:50`、`apps/web/instrumentation.ts:1-37` |
| 数据库迁移与角色隔离 | `packages/database/drizzle/meta/_journal.json` 末项为 `idx=38`（`0038_doc_workspace`）；无 `migrate-locked.ts`；`migrate.test.ts:44` 维护 `EXPECTED_PUBLIC_TABLES`；`role-scope.ts` 仅拦截过高 DDL/owner 权限，不替代运行期 DML 授权与实测 | `packages/database/drizzle/meta/_journal.json`、`packages/database/package.json:15-17`、`packages/database/src/migrate.test.ts:44`、`packages/database/src/role-scope.ts:1-125` |
| 认证、限流与在线状态 | `package.json` 与 `pnpm-lock.yaml` 锁定 `better-auth` **`1.7.30`**，当前 checkout 的 `node_modules` 实际解析也为 **`1.7.30`**；`KUI-07`/`KUI-08` 运行测试前必须执行 `pnpm install --frozen-lockfile` 并核验实际解析版本为 `1.7.30`。`create-auth.ts:231-236` `drizzleAdapter` `schema` 尚缺 `rateLimit`，`:403-416` 未设 `storage: "database"`；`apps/web/lib/presence/store.ts:1-56` 用进程内存 `Map` | `packages/auth/package.json:21`、`pnpm-lock.yaml:2794,6648`、`packages/auth/node_modules/better-auth/package.json`、`packages/auth/src/create-auth.ts:229-237,403-416`、`apps/web/lib/presence/store.ts:1-56` |
| `OP-01` 邮件与幂等 | `apps/web/lib/internal/notifications-email.ts:55-74` 优先读取管理端邮件配置并回退到环境配置，发送失败路径仍可透传 provider 报错文本；`apps/web/lib/email-runtime.ts:54-73` 已实现 `EMAIL_PROVIDER` + `EMAIL_DEFAULT_FROM` 校验（无 `EMAIL_FROM`）；`idempotency-store.ts:23-79` 仅进程内 `Map`；`packages/email/src/providers/resend.ts` 尚未透传 `Idempotency-Key`；`apps/web/tests/contract/mega-agg.spec.ts` 依赖内部邮件开关语义 | `apps/web/lib/internal/notifications-email.ts:55-160`、`apps/web/lib/internal/idempotency-store.ts:1-97`、`apps/web/lib/email-runtime.ts:54-73`、`packages/email/src/types.ts`、`packages/email/src/providers/resend.ts`、`apps/web/tests/contract/mega-agg.spec.ts:14-77,439` |
| 仓库基线命令与文档检查 | `AGENTS.md` `CMD-01..03` 为 `pnpm turbo run typecheck` / `pnpm turbo run build` / `pnpm turbo run lint`（含 `//#lint:deps`）；`bash scripts/check-docs-links.sh` 须逐树验证，当前 HEAD 内未入库的 pi-agent-service 仅将 12 个失效链接（README 1 个，plan-status 11 个）改为原样文件名，其他计划的状态与文本保持不变；双仓最新发布 tag 为 `v0.45.12` | `AGENTS.md:57-60`、`scripts/check-docs-links.sh`、`packages/database/package.json` |
| 配对 `../mega2` Compose 影响面 | `../mega2` Compose 家族（`linux-megaui-compose.yml`、`macos-orbstack-megaui-compose.yml`、`docker/docker-compose.test.yml`）仍含 `MEGA_COLLAB_DEV_ALLOW_AUTHENTICATED: "1"`、`pnpm exec drizzle-kit migrate` 与 `NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL`；由 `../mega2` `KRD-19`/`44`/`28`/`45`/`48`/`35`/`30` 改造并经 `KRD-36`（`DEP-KUI-04`）在 `KUI-13` 推送前对齐验收 | `../mega2` Compose 文件（见 `DEP-KUI-04`）。正式消费者另含 `scripts/e2e-live-stack.sh` 与 `apps/web/tests/e2e/TEST-CATALOG.md`，测试栈数据迁移使用既有 Redis 工具镜像，不增加构建服务或依赖残留应用镜像。 |

### 当前缺口

| GAP ID | 严重度 | 现状与源码证据 | 承接任务 |
|---|---|---|---|
| `GAP-KUI-01` | **P0** | 根递归规则已在 R59 落地，仍需守卫发布 Dockerfile 的专用覆盖规则 | `KUI-01` |
| `GAP-KUI-02` | **P1** | `docker.yml:50,58` 注入构建期 `ws://127.0.0.1:7002` 并缺少三镜像标准 manifest digest 导出校验 | `KUI-02`, `KUI-15`, `KUI-29`, `KUI-25` |
| `GAP-KUI-03` | **P0** | 缺 PG Advisory Lock 并发迁移入口；`apps/web/Dockerfile` `db-init` root 安装 `drizzle-kit` 且缺非 root 可读 `COREPACK_HOME` | `KUI-03`, `KUI-16`, `KUI-30`, `KUI-34` |
| `GAP-KUI-04` | **P0** | `apps/collab-server` 生产态可开启 `MEGA_COLLAB_DEV_ALLOW_AUTHENTICATED=1` 绕过鉴权、无 `/readyz`、停机与信号覆盖不足 | `KUI-04` |
| `GAP-KUI-05` | **P1** | `apps/collab-server/Dockerfile` 以 root 启动、`tsx` 在 `devDependencies` 易被裁剪且缺 `TSX_TSCONFIG_PATH` 与真实容器 smoke | `KUI-05` |
| `GAP-KUI-06` | **P0** | Web 无仅进程存活 `/api/livez`（数据库闪断触发 kubelet 误重启）；需在不改 `instrumentation.ts` 前提下完成 standalone 构建后 `/api/livez` vs `/api/health` 与 `SIGTERM` 实测 | `KUI-06`, `KUI-37`, `KUI-32` |
| `GAP-KUI-07` | **P1** | 迁移止步 `0038`，缺少 `rate_limit`/`user_presence`/`internal_email_idempotency`（拆分为 `0039..0044`），且缺运行期 DML-only 角色 `GRANT` 文档与真实 CRUD 测试 | `KUI-07`, `KUI-21`, `KUI-22`, `KUI-31`, `KUI-26`, `KUI-24`, `KUI-19` |
| `GAP-KUI-08` | **P1** | `create-auth.ts` 在 Better Auth `1.7.30` 下未传 `drizzleAdapter` `rateLimit` 表与 `rateLimit.storage: "database"` | `KUI-08` |
| `GAP-KUI-09` | **P2** | `apps/web/lib/presence/store.ts` 使用单机内存 `Map`，多副本 Pod 在线状态分裂；`handlePresencePost` 未 `await` 写入 | `KUI-09`, `KUI-27`, `KUI-33` |
| `GAP-KUI-10` | **P1** | `notifications-email.ts:55-74` 已支持配置覆盖，`OP-01` 仍需统一脱敏配置与 provider 报错 | `KUI-10` |
| `GAP-KUI-11` | **P1** | 进程内存幂等缺少崩溃回收、指纹/provider 绑定、Resend `>= 23h` 阻断与 SMTP 对账 | `KUI-11`, `KUI-23`, `KUI-17`, `KUI-35`, `KUI-36` |

---

## 与其它计划的关系

| 计划 / 文档 | 关系 | 本计划处理 |
|---|---|---|
| [`plan-status.md`](plan-status.md) 与 [`README.md`](README.md) | 全仓任务卡级执行状况唯一权威视图与索引 | 成稿及 R2 修订后即登记；每张卡在各自精确提交内按 `AGENTS.md`「计划维护」同步推进，并登记 `DEP-KUI-*` / `DEFER-KUI-*` |
| [`plan-long.md`](plan-long.md) | `OP-01` 长期功能指标所属（L125–L128） | 跟踪行更新为 `KUI-01..KUI-40` / `v0.77`（R77 独立双审门）；完成判据保留至 `KUI-10`/`KUI-11`/`KUI-23`/`KUI-17`/`KUI-35` 实证交付 |
| `../mega2/docs/plan/plan-20261212-kubernetes-readiness.md` | 配对计划（`KRD-01..KRD-78`） | 通过 `DEP-KUI-02..05` 与对应 `DEP-KRD-*` 形成无环协同；`KRD-29`/`32`/`25`/`43`/`47`/`33`/`53`/`54`/`60`/`27`/`34`/`46`/`50`/`51`/`52`/`59`/`19`/`44`/`28`/`45`/`48`/`35`/`30`/`36`（24 张产方卡）参与 Compose、双语部署文档与跨计划协调，`DEP-KUI-05` ↔ `DEP-KRD-06` 在推送前交付 36 笔签名提交对应的三枚本地候选镜像至 `KRD-28`/`45`/`48`/`35`/`30`/`36`，`KRD-17` 独占版本发布 |
| `plan-20261213-pi-agent-service.md` 等并行计划 | 迁移编号与发布窗共享 | `KUI-07` 开工前强制核验 journal 末项为 idx 38、`0038_doc_workspace`，`0039..0044` 均空闲；后续逐卡核对前驱和空槽。若冲突，停止、重排六槽和审计脚本后重走双审，禁止覆盖并行迁移。 |
| `../mega2/docs/plan/plan-20261212-deploy-local.md` | `../mega2` 同仓并发 Compose/部署计划 | 通过 `../mega2` `DEP-KRD-04` 与 `KRD-19` 协调串行窗口及动态 `v${NEXT_PATCH}`，避免争抢版本槽或 Compose 配置 |
| [`plan-20261201-bot-admin-delegated-api.md`](plan-20261201-bot-admin-delegated-api.md) | 先行计划参考（`v0.45.10` / `v0.45.5` 前置实践） | 沿用其 `GC-15` 非 owner 角色核对与 `mega2` 联调契约，不重复改动其已收口资产 |
| [`plan-20261201-human-session-guard.md`](plan-20261201-human-session-guard.md) | 先行认证边界守卫参考 | 保持其会话守卫与 `@better-auth/*` 静态守卫（`tests/guards/human-session-plugins.test.ts`）零破坏 |
| `docs/implementation/*.md` 与 `docs/configuration.md` | 产品与实现事实源 | `ER-06` 同卡必需同步更新并纳入每卡 `Implementation write set` |
| [AGENTS.md](../../AGENTS.md) 与 [`plan-template.md`](plan-template.md) | 工程约束基线（`v1.0`） | 全文严格对齐其 `CMD-*`、`DIR-*`、`GC-01..15`、`ER-01..14` 与 `G-01..12` |

---

## 评审结论与修订记录

- **当前阶段**：**KUI-38 已本地验收，待 KUI-12 审计**。

| 维度 | 结论 | 修订动作 |
|---|---|---|
| 合理性 | 覆盖 K8s 上线 P0–P2 运行、构建、状态共享与 `OP-01` 缺口 | 维持单副本 collab 与非对象分流边界并清晰登记 `DEFER-KUI-01..03` |
| 可行性 | 40 卡全 `S/M`（0 张 `L/XL`、3 项原批准及 2 项修复窗口 G-03 `EX-*`） | `KUI-21`/`22`/`31`/`26`/`24` 划分 `0040`..`0044` 迁移；`KUI-25`/`27`/`28`/`29`/`30`/`32`/`33` 各自收敛单一行为轴 |
| 任务卡粒度 | R8/R11 严格核对 `KUI-15`/`16`/`22`/`06`/`04`/`30` 原子性/配额问题 | 拆立 `KUI-29..36` 并收纯 `KUI-04`/`KUI-30`/`KUI-34`，交接卡 `9/20 AC, 4/20 VER`，除 `KUI-16` 8/25、`KUI-18` 9/24、`KUI-20` 6/12（AC/VER）外，impl/mig 均为 `AC <= 8`/`VER <= 8`，逐项独立判定 |
| 依赖与顺序 | 跨仓 129 节点 DAG 与 `../mega2` `KRD-28`/`45`/`48`/`35`/`30`/`36` 无环 | 更新 `DEP-KUI-04` 对齐 `../mega2` `KRD-36`（24 产方卡，含 `DEP_KRD_05_HANDOFF_FILE`）并接入 `KUI-12`/`KUI-13`、`DEP-KUI-05`（`KUI-40 VER4..81`）涵盖 `36` 张本地候选卡（含两次交接）与封签 `DEP_KUI_05_HANDOFF_FILE` |
| 完整性 | `U12-03`/`04` 消除四次分离 SQL 假同时等待与独立拷贝 `VER8` 失灵 | `KUI-30` 与 `KUI-34` 改用单条 `AS MATERIALIZED` 快照 SQL（`distinct_wait_pids >= 2`）；`KUI-34 VER8` 直接驱动计划真实 `VER1` 验证首次 `inspect` 前删序 |
| 安全性 | `0039..0044` DML `GRANT`；`U13-01..03`、`X13-01..05`、`U14-01..03`、`X14-01..04`、`U15-02..03`、`X15-01..06`、`X15-P2-1..2` 与 `N-1..4` | `KUI-40 VER4..81` 封签 `DEP_KUI_05_HANDOFF_FILE`、`KUI-12` 去 HTML 注释+首尾 `\|` 唯一四子表、无 `VER_TOK_PAT4` 封闭文法+`check_er06_cd_cell`、先 `;` 分项防 `uid=1001;migrations=0049` 吞噬、独立多支柱 `SURFACE_PILLARS` 及双向 `DEP_KUI_05`/`DEP_KRD_05` 封签连续性与 36 笔 `-s -S`+`<KUI-xx>` 签名链核验；`KUI-13 VER3` 含反斜杠反转义+循环 `MD_LINK_RE`+`[]` 剥离/`normalize_report_doc`/`[\s_.\-/]*` 无值唯一计数、`verify_review_log` 去注释与首尾 `\|` 全 6 列双检 `R16` 及交接连续性复核；`KUI-14 VER8/9` 校 40 卡头一致性、去注释+首尾 `\|` 表、39 前序与终态行封闭 VER/ER-05/`check_er06_cd_cell`（`remote-pending` 例外）、`PLAN_BASE..MEGAUI_VERIFIED_SHA` 与绑定 `MEGAUI_VERIFIED_SHA` 兼容条款收口 |
| 功能正确性 | `U9-P1-1` 修复 `KUI-09` 每卡 `tsc` 断编与 `handlePresencePost` 未 `await` 竞态 | `KUI-09` 新增 4 异步导出、`KUI-27` 切换读/`tsx`、`KUI-33` 切换 `await` 写入并清除旧同步导出 |
| 接口兼容 | `KUI-12` 7 表面审计对齐 AC7–9；`KUI-13` 与 `KRD-17` 双向互证 | `KUI-13` 成员态覆盖 36 卡+CommonMark `0..3` 空格双仓保护投影校验（含 `## 兼容与文档收口` 锁定），`KUI-14` 闭合 40 卡头一致性、39 前序非零互异签名 SHA + 3x2 job 矩阵与绑定 `MEGAUI_VERIFIED_SHA` 兼容条款收口 |
| 数据流与控制流 | `migrate-locked` 单 pinned PG 会话解锁关闭；`idempotency-store` 租约状态机无永驻死锁 | 通过 isolated-PG 故障注入（杀持锁进程、provider 受理前后崩溃、旧 owner 滞后回写）逐一验证 |
| 性能与容量 | PG `user_presence` 批量 `SELECT`；`internal_email_idempotency` TTL 清理防无界增长 | 测试断言列表用户走单一 `SELECT` 而非 `O(N)` 查询；清理阈值留痕 |
| 可靠性与容错 | `KUI-06` 严格 `/api/livez` 路由 + `KUI-32` 先 build 后 standalone 实测 | `ER-14` 统一保障测试容器/子进程/临时目录双路径释放与 `U8-03` precheck |
| 可维护性 | 严格守卫 `ADR-ARCH-01` 包依赖方向与唯一事实源 | 复用 `resolveAuthMailRuntime` 统一 `OP-01` 与 auth 邮件解析，全表 40 行 `axis` 严格字符对齐 |

### 修订历史

| 时间 | 触发 | 变更内容 | 原卡 → 新卡 | 受影响的引用 |
|---|---|---|---|---|
| `2026-12-20 04:09:29 UTC` | KUI-38 本地验收 | 核实双仓原始回执与 KRD-16 签名，完成②至⑤的 17 项核验。 | KUI-38 | 实施证据、兼容审计表与状态索引 |
| `2026-12-19 17:15:12 UTC` | KUI-40 本地验收 | 仅记录提交前 VER1..3。签名后再核对候选及交接。 | KUI-40 | 实施证据与状态索引 |
| `2026-12-19 16:52:58 UTC` | KUI-39 本地验收 | 验证文档缺失拒绝响应与异常边界，复核 R75 三笔签名。 | KUI-39 | 实施证据与状态索引 |
| `2026-12-19 17:59:12 UTC` | R77 独立双审（`v0.77`） | 新候选双审均通过，已复核 102 个成员与 12 笔治理提交。 | 78 + 40 卡 | 配对计划及五账本 |
| `2026-12-19 17:44:58 UTC` | R77 候选交接复审 | R76 双审未放行，修正锚点、七字段准入、逐项证据与计数。 | 78 + 40 卡 | 配对计划及五账本 |
| `2026-12-19 17:28:13 UTC` | R76 候选交接复审 | 核对 KUI-39 与 KUI-40，更新候选、签名链和五卡重放约束。 | 78 + 40 卡 | 配对计划及五账本 |
| `2026-12-19 16:04:51 UTC` | R75 独立双审（`v0.75`） | 修复窗口双审均通过，已复核原 100 个成员与 9 笔治理提交。 | 78 + 40 卡 | 配对计划及五账本 |
| `2026-12-19 15:50:23 UTC` | R75 修复窗口（`v0.75`） | 记录缺失文档 500 的阻塞、修复和新候选约束 | KRD-36、KUI-39、KUI-40 | 78 + 40 卡与五账本 |
| `2026-12-18 01:18:20 UTC` | R73 独立双审（`v0.73`） | 两份报告均通过，绑定双仓冻结字节、报告摘要与处置记录，准备签名落地。 | 78 + 38 卡不变 | 双仓 M0 和五份账本 |
| `2026-12-18 00:56:56 UTC` | R72 双审修订（`v0.73`） | 演练脚本独立输入、交接前置核验和运行目录隔离 | KRD-36、71..78、16..18，KUI-38、12..14 | 78 + 38 卡及五账本 |
| `2026-12-18 00:31:38 UTC` | R71 双审修订（`v0.72`） | 区分写者重核与信号屏障、隔离演练异常处理、交接命令原文提取与终态核验 | KRD-36、71..78、16..18，KUI-38、12..14 | 78 + 38 卡及五账本 |
| `2026-12-18 00:11:39 UTC` | R70 双审修订（`v0.71`） | 锁内重核阶段登记、隔离副本启动与资源复扫、签名审计在消费者入场执行、冻结 E2E 源树 | KRD-36、71..78、16..18，KUI-38、12..14 | 78 + 38 卡及五账本 |
| `2026-12-17 23:50:46 UTC` | R69 双审修订（`v0.70`） | 改为登记阶段文件归属、唯一发布路径和精确字节摘要，实测锁内 TERM，按签名绑定审计结论，联调前后分开核验 | KRD-31、61..78、36、16、17，KUI-38、12..14 | 78 + 38 卡及五账本 |
| `2026-12-17 23:24:41 UTC` | R68 双审修订（`v0.69`） | 分拆行为与兼容清单，核对每个 Python 入口、封签归属、产方独立锚点和两仓冻结链。 | KRD-31 → 68，66 → 69，63 → 70，36 → 71..75，16 → 76..78，KUI-12 → 38 | 78 + 38 卡，序列、依赖、分组、测试、追溯、风险与五账本 |
| `2026-12-17 22:56:59 UTC` | R67 双审修订（`v0.68`） | KRD-31 拆出 KRD-65 配置校验，KRD-61、62 分别拆出 KRD-66、67 命令行。修正交接与发布复核、测试矩阵、依赖、分组、风险、手册及账本。 | KRD-31 → 65，61 → 66，62 → 67 | 双仓计划与五份账本 |
| `2026-12-17 22:36:15 UTC` | R66 双审修订（`v0.67`） | KRD-31 分拆为自动登记、显式确认、停机恢复、同代加入、操作手册。KRD-17 校验封签后治理链和真实 KUI-12，三方对照原外部摘要。 | KRD-31 → 61..64 | 两计划与五账本，保留已签名成员 |
| `2026-12-17 22:16:38 UTC` | KRD-56 后 ER-03 复核修订（`v0.66`） | KRD-31 同一命令的参数与配置传递补入分发文件，核对已封签 KUI-28 之后的纯计划签名续接。 | 60 + 37 卡不变 | 双仓 M0 和五份账本 |
| `2026-12-17 20:12:23 UTC` | KUI-28 本地验收 | 登记提交前条件，VER4 封签待签名提交后执行。 | KUI-28 | 实施证据、状态与索引 |
| `2026-12-17 19:22:15 UTC` | KUI-36 本地验收 | 邮件超窗对账的有界轮转。 | KUI-36 | 实施证据、状态与索引 |
| `2026-12-17 17:40:57 UTC` | KUI-35 本地验收 | Resend `>= 23h` 阻断、`blocked` 零调用、SMTP 对账与 `OP-01` 文档交付。 | KUI-35 | 实施证据、状态与索引 |
| `2026-12-17 16:15:01 UTC` | KUI-17 本地验收 | Provider 幂等头、`first_submitted_at` 不可变写入与旧 Owner 隔离。 | KUI-17 | 实施证据、状态与索引 |
| `2026-12-17 15:37:22 UTC` | KUI-23 本地验收 | `X-First-Attempt-At` 校验与有界 TTL 清理策略。 | KUI-23 | 实施证据、状态与索引 |
| `2026-12-17 14:59:28 UTC` | KUI-11 本地验收 | `PostgresIdempotencyStore` 核心原子状态机与租约接管。 | KUI-11 | 实施证据、状态与索引 |
| `2026-12-17 13:30:23 UTC` | KUI-10 本地验收 | `OP-01` 内部邮件懒加载配置（`EMAIL_PROVIDER`/`EMAIL_DEFAULT_FROM`）与脱敏 `503`。 | KUI-10 | 实施证据、状态与索引 |
| `2026-12-17 12:50:51 UTC` | KUI-33 本地验收 | `handlePresencePost` 异步 `await` DB 写入与双路由延迟/拒绝单测。 | KUI-33 | 实施证据、状态与索引 |
| `2026-12-17 12:44:21 UTC` | KUI-27 本地验收 | `handleUsersGet` 批量 `SELECT` 接入与 UI 在线状态单测同步。 | KUI-27 | 实施证据、状态与索引 |
| `2026-12-17 12:28:40 UTC` | KUI-09 本地验收 | `apps/web/lib/presence/store.ts` 迁至 PG `user_presence` 与多账号隔离验证。 | KUI-09 | 实施证据、状态与索引 |
| `2026-12-17 12:19:29 UTC` | KUI-08 本地验收 | Better Auth `1.7.30` PostgreSQL 共享限流与跨实例 `429` 验证。 | KUI-08 | 实施证据、状态与索引 |
| `2026-12-17 10:45:46 UTC` | KUI-19 本地验收 | 角色范围与三张新表非 owner DML 授权实证。 | KUI-19 | 实施证据、状态与索引 |
| `2026-12-17 10:11:45 UTC` | KUI-24 本地验收 | `internalEmailIdempotency` 过期时间列与 partial sweep index 迁移 `0044`。 | KUI-24 | 实施证据、状态与索引 |
| `2026-12-17 09:12:15 UTC` | KUI-26 本地验收 | `internalEmailIdempotency` 租约与 `created_at` 列前滚迁移 `0043`。 | KUI-26 | 实施证据、状态与索引 |
| `2026-12-17 08:38:28 UTC` | KUI-31 本地验收 | `internalEmailIdempotency` 指纹、通道与尝试计数列前滚迁移 `0042`。 | KUI-31 | 实施证据、状态与索引 |
| `2026-12-17 08:02:42 UTC` | KUI-22 本地验收 | `internalEmailIdempotency` 主键状态列、表清单与前滚迁移 `0041`。 | KUI-22 | 实施证据、状态与索引 |
| `2026-12-17 07:28:52 UTC` | KUI-21 本地验收 | `userPresence` Schema 与前滚迁移 `0040`。 | KUI-21 | 实施证据、状态与索引 |
| `2026-12-17 06:56:31 UTC` | KUI-07 本地验收 | `rateLimit` Schema 与前滚迁移 `0039`。 | KUI-07 | 实施证据、状态与索引 |
| `2026-12-17 06:18:40 UTC` | KUI-32 本地验收 | Web standalone 断库与停机契约。 | KUI-32 | 实施证据、状态与索引 |
| `2026-12-17 05:42:53 UTC` | KUI-37 本地验收 | Web 就绪路由的数据库查询与响应契约。 | KUI-37 | 实施证据、状态与索引 |
| `2026-12-17 03:59:34 UTC` | KUI-06 本地验收 | Web `/api/livez`（保持 `instrumentation.ts` 零变动）与无库响应契约。 | KUI-06 | 实施证据、状态与索引 |
| `2026-12-17 03:46:19 UTC` | KUI-20 本地验收 | `apps/collab-server` Direct Node PID 1 与信号生命周期。 | KUI-20 | 实施证据、状态与索引 |
| `2026-12-17 03:41:17 UTC` | KUI-18 本地验收 | `apps/collab-server` Dockerfile 非 Root 配置与严格 HTTP 探针。 | KUI-18 | 实施证据、状态与索引 |
| `2026-12-17 03:27:49 UTC` | KUI-05 本地验收 | `apps/collab-server` `tsx` 运行时依赖与根 lockfile 同步。 | KUI-05 | 实施证据、状态与索引 |
| `2026-12-17 02:10:05 UTC` | KUI-04 本地验收 | `apps/collab-server` 生产禁用 dev 开关、`/readyz` 与平滑停机。 | KUI-04 | 实施证据、状态与索引 |
| `2026-12-17 01:51:48 UTC` | KUI-34 本地验收 | `megaui-db-init` 维护锁双初始化器精确归属、PG17 tmpfs 零匿名卷与清理后原子发布。 | KUI-34 | 实施证据、状态与索引 |
| `2026-12-17 01:47:01 UTC` | KUI-30 本地验收 | `megaui-db-init` 双并发冷库初始化退出码、无 OOM、迁移计数与运行重叠。 | KUI-30 | 实施证据、状态与索引 |
| `2026-12-17 01:42:38 UTC` | KUI-16 本地验收 | `apps/web/Dockerfile` `db-init` 阶段非 Root UID `1001`、离线 Corepack 与 admin DSN 负控。 | KUI-16 | 实施证据、状态与索引 |
| `2026-12-17 01:23:47 UTC` | KUI-03 本地验收 | `packages/database/src/migrate-locked.ts` 冷库建库串行化与目标库加锁迁移入口。 | KUI-03 | 实施证据、状态与索引 |
| `2026-12-16 23:50:41 UTC` | KUI-25 本地验收 | `docker-workflow-contract.test.ts` 三镜像 Digest 与负控制守卫。 | KUI-25 | 实施证据、状态与索引 |
| `2026-12-16 22:26:44 UTC` | KUI-29 本地验收 | `docker.yml` attempt 产物上传与 `@sha256` 部署文档同步。 | KUI-29 | 实施证据、状态与索引 |
| `2026-12-16 21:53:10 UTC` | KUI-15 本地验收 | `docker.yml` 三镜像多架构 Digest 与 Metadata 生成。 | KUI-15 | 实施证据、状态与索引 |
| `2026-12-16 20:39:21 UTC` | KUI-02 本地验收 | `.github/workflows/docker.yml` 移除环回构建期 WS 地址。 | KUI-02 | 实施证据、状态与索引 |
| `2026-12-16 20:06:35 UTC` | KUI-01 本地验收 | 核验两个发布 Dockerfile 的专用忽略规则及实际构建上下文。 | KUI-01 | 实施证据、状态与索引 |
| `2026-12-17 11:28:06 UTC` | R65 独立双审（`v0.65`） | 两份报告均通过，绑定双仓冻结字节、报告摘要与处置记录，准备签名落地。 | 60 + 37 卡不变 | 双仓 M0 和五份账本 |
| `2026-12-17 11:15:02 UTC` | R64 双审修订（`v0.65`） | 纠正历史轮次，飞书两份回归单独计数，KUI-08 VER 5，补齐测试矩阵与追溯表。 | 60 + 37 卡不变 | 双仓 M0 和五份账本 |
| `2026-12-17 11:04:18 UTC` | R63 后修订（`v0.64`） | KUI-08 在同一限流行为轴内补齐现有飞书生产模式测试夹具，新增一条验证。续接全部已签名成员，保留历史治理提交。 | 60 + 37 卡不变 | 双仓 M0 和五份账本 |
| `2026-12-17 04:42:36 UTC` | R63 独立双审（`v0.63`） | 两份报告均通过，绑定双仓冻结字节、报告摘要与处置记录，准备签名落地。 | 60 + 37 卡不变 | 双仓 M0 和五份账本 |
| `2026-12-17 04:33:47 UTC` | R62 双审修订（`v0.63`） | KRD-38 明确使用受所有权保护的恢复事务，VER 4。KUI-32 对齐 Next 的 SIGTERM 主动退出码，KUI-37 逐分支留证，VER 5。修正两仓摘要与活动依赖。 | 60 + 37 卡 | 双仓 M0 和五份账本 |
| `2026-12-17 04:21:27 UTC` | R61 双审修订（`v0.62`） | U61-P1-01 和 U61-01 拆出 KUI-37（7/8、1/8），KUI-32（8/8、5/8）独立保留原进程演练。19 项检查均具名计数，无新增例外。修正签名基线、续接状态和变基口径。 | 60 + 37 卡 | 双仓 M0 和五份账本 |
| `2026-12-17 04:06:50 UTC` | R60 双审修订（`v0.61`） | 断库实测触发 ER-03。KUI-32 纳入实际查询、回归与双语说明，AC 7 / VER 4。以原始链和新增签名基线完整回放，冻结 19 卡既有成果。 | 60 + 36 卡不变 | 双仓 M0 和五份账本 |
| `2026-12-16 19:29:22 UTC` | R60 独立双审（`v0.60`） | 两份报告均通过，绑定双仓冻结字节、报告摘要与处置记录，准备签名落地。 | 60 + 36 卡不变 | 双仓 M0 和五份账本 |
| `2026-12-16 19:19:23 UTC` | R59 双审修订（`v0.60`） | KUI-02 评审发现发布镜像说明还在根目录双语 README 中。补齐写集和三处 ER-06 契约。保留 R59 已签名 KUI-01 的递归排除，新增两个发布 Dockerfile 专用忽略规则的覆盖检查，AC 7 / VER 4。两仓重新冻结并签名落地。 | 60 + 36 卡不变 | KUI-01、02、12、13、14 与五份账本 |
| `2026-12-16 16:05:44 UTC` | R59 独立双审（`v0.59`） | 两份报告均通过，绑定双仓冻结字节、报告摘要与处置记录，准备签名落地。 | 60 + 36 卡不变 | 双仓 M0 和五份账本 |
| `2026-12-16 15:55:45 UTC` | R58 双审修订（`v0.59`） | R58 计划通过后 KRD-01 首次代码评审发现监听前等待未覆盖。补充 HTTP 行锁、SSH 与 multi 启动取消、集成负控及 storage-events 文档。KRD-01 仍为同一轴，4 落点 7 生产文件，AC 8 / VER 4。更新两仓四处文档契约并重做双审与 M0。 | 60 + 36 卡不变 | KRD-01、KRD-36、18、KUI-12、13 与五份账本 |
| `2026-12-16 15:19:21 UTC` | R58 独立双审（`v0.58`） | 两份报告均通过，绑定双仓冻结字节、报告摘要与处置记录，准备签名落地。 | 60 + 36 卡不变 | 双仓 M0 和五份账本 |
| `2026-12-16 15:07:34 UTC` | R57 双审修订（`v0.58`） | 终态提交自身 SHA 与 C/D 只接受固定占位和未决记录，拒绝提前宣称成功。限定实施证据父章节，绑定 KUI-13 远端结果，统一 KUI-14 编号、交接表顺序与文档归属。 | 60 + 36 卡 | KRD-03、10、23、24、27、16、17、18，KUI-12、13、14，五份账本 |
| `2026-12-16 14:53:18 UTC` | R56 双审修订（`v0.57`） | 两仓签名审计覆盖交接表全部七行，KUI-13 推送前补核自身证据。同步修正章节识别、ER-06 预填、终态归属、工具与计数说明、回滚例外和 KUI-14 版本核验，保留全部已批准数量。 | 60 + 36 卡 | KRD-17、18、27、33、34、KUI-12、13、14、共用检查与账本 |
| `2026-12-16 14:37:02 UTC` | R56 冻结前审批（`v0.56`） | 用户明确回复「批准两项增量，继续双审与实施」。KRD-25 的验证项从 82 增至 84，KRD-27 从 76 增至 78，分别独立核验镜像和拉取策略，保留全部检查。 | 60 + 36 卡 | mega2 EX-04、EX-06 和配套计划 |
| `2026-12-15 23:56:33 UTC` | R55 评审修订（`v0.56`） | M55-01 排除 HTML 注释中隐藏的平台标题和升级命令。U55-01 修正带成功前缀的终态文档核对。明确两项计数增量尚待批准。 | 60 + 36 卡 | KRD-33/34、KUI-12/13/14、EX-04/06、共用夹具及账本 |
| `2026-12-15 23:44:13 UTC` | R54 评审修订（`v0.55`） | 按卡校验文档交付清单与 C/D 继承归属，拒绝否定记录、错误模板和自继承。平台命令按完整行核验，KRD-25、27 将镜像与拉取策略各自列为独立验证项，更正 KUI-12 在跨仓交接后的顺序。 | 60 + 36 卡 | KRD-25/33/27/34/36/18、KUI-12/13/14、EX-04/06、共用夹具及账本 |
| `2026-12-15 23:36:00 UTC` | R53 评审修订（`v0.54`） | 修正升级检查的函数作用域和双语平台章节识别，加载时核对全部函数，正反测按字段核验失败原因。对齐跨仓文档交付用语检查。 | 60 + 36 卡 | KRD-25/33/27/34/36、KUI-12/13、共用夹具及账本 |
| `2026-12-15 23:22:47 UTC` | R52 评审修订（`v0.53`） | 绑定主服务和迁移卷、成功依赖及平台双语章节，核对默认值与显式覆盖，明确逐次镜像核验和编号归属，指定交接后证据承载提交。 | 60 + 36 卡 | KRD-11/16/25/27/33/34/36、KUI-01/16/18/20 |
| `2026-12-15 23:09:36 UTC` | R51 评审修订（`v0.52`） | 修正两种 OrbStack 模板的 AC 与读回留证，首位消费者从 KRD-11 起核对夹具准入，固定双仓记录位置。 拒绝期并行采样、密钥错误绑定阶段，碰撞实测正式入口与指定状态，观测在目录释放后发布。 | 60 + 36 卡 | KRD-11/27/34、双仓证据规范、KRD-29/32/36/47、KUI-30/34 |
| `2026-12-15 22:54:31 UTC` | R50 评审修订（`v0.51`） | 错配诊断固定脱敏，数据库和保留卷碰撞复用正式入口，旧租约查询失败关闭升级，例外卡分项留证并同步夹具准入与收尾位置。 | 60 + 36 卡 | KRD-11/29/32/25/33/27/34/46/47/51、KUI-16/18/20/28 |
| `2026-12-15 22:36:02 UTC` | R49 评审修订（`v0.50`） | 在 macOS Bash 3.2 上实测短任务与归档探针，修正 EXIT 清理的变量生存期。 KRD-59 保持纯文档，改为卡内逐份验证四篇指南。明确夹具负控和释放证据的归属，校准对端账本。 隔离业务拒绝与清理失败，收紧探针总时限，OrbStack 静态门按只读审计登记并分别测试数据库与 Redis 错配。 拆开两仓共 10 张卡的独立判据，按用户本次会话批准的 G-03 数量例外逐卡登记。独立双审、每项检查、双仓发布门禁与原定 v0.45.13 目标不变。 | 60 + 36 卡 | 共用短任务、KUI-28、KRD-59、夹具验收归属与台账、升级短任务、KRD-50/51、KUI-18、G-03 门族清单 |
| `2026-12-15 19:47:59 UTC` | R48 评审修订（`v0.49`） | 统一专属项目与子进程加载，改正默认分支读回、短任务与哨兵的归属和故障注入、超时及释放，按独立验收条件划分审核范围。 | 60 + 36 卡 | 共用约定、KRD-11/25/27/29/32/33/34/36/43/46/47、共存测试与 KUI-03/12/28/34/35 |
| `2026-12-15 19:29:11 UTC` | R47 评审修订（`v0.48`） | 补足锁内最终取消检测、HTTP 传输判定、卷迁移不跟随链接、临时资源失败恢复、候选标签释放、升级基线和跨仓验收约束。 | 60 + 36 卡 | KRD-11/25/27/29/32/33/34/35/36、KUI-16/18/20/28/30/34、共用约定与账本 |
| `2026-12-15 19:08:42 UTC` | R46 评审修订（`v0.47`） | 补全 Web 启动归属标签与登记，收紧 UID 文件模式和离线 Corepack 验收，固定非默认镜像渲染负控，同步独占范围及粒度。 阶段观察、收尾与同 PID 原子生效分离，补上归档权限、构建记录留存及不完整响应负控。 | 60 + 36 卡 | KRD-28/32/35/36/40/53/57、KUI-18 及账本、KRD-11、KUI-20/28 |
| `2026-12-15 18:53:00 UTC` | R45 评审修订（`v0.46`） | 更正持久存储初始化等待、冷构建时限、配置投影、原始镜像绑定与独占清理，补强管理库负控并同步计数。 | 60 + 36 卡 | KRD-11/29/32/33/53/54/48/35/30/36/52/59、KUI-03/16/18/12/14、共享镜像约定及账本 |
| `2026-12-15 18:30:40 UTC` | R44 评审修订（`v0.45`） | 拆出双语持久化指南与旧栈切换，逐卡绑定文档证据。补齐服务启动及迁移负控、候选镜像不可变身份、卷归属、运行脚本适配、Rust 接口兼容与粒度计数。 | 60 + 36 卡 | KRD-05/06/12/13/16/25/27/28/30/32/33/34/35/36/39/43/45/48/52/54/59/60，KUI-01/07/09/12/13/14/15/16/18/20/23/27/30/34/36 等及账本 |
| `2026-12-15 18:00:03 UTC` | R43 评审修订（`v0.44`） | 在两次隔离实启中核验本项目迁移身份与成功退出后再启动 Web。按行为重新核算 MST2、依赖移除、限流升级，补入双语持久化、重启恢复与实测，收紧文档证据、测试镜像和镜像清单检查。 | 58 + 36 卡 | KRD-12/13/15/35/39/43/52/36/18，KUI-07/10/12/13/16/23/35/36 和账本 |
| `2026-12-15 17:40:25 UTC` | R42 评审修订（`v0.43`） | 拆分准入与拒绝日志，按模板划清割接 profile、网络、锚点和默认命令验收。校正迁移与邮件卡全量门和零发送验收，补齐交接负控、清理、依赖、双语约定和本地 CI 复现。 | 58 + 36 卡 | KRD-01/10/11/26/25/47/33/27/34/52/45/48/16/17，KUI-01/02/03/23/12/13 及账本 |
| `2026-12-15 17:19:42 UTC` | R41 评审修订（`v0.42`） | 按 HEAD 隔离本计划账本改动，修复合法错误文档路径判定。按部署入口分配五份 Redis 验收，校准签发日志、升级清理、审计说明及 UI 用例与交接范围。 | 58 + 36 卡 | KRD-26/29/32/25/33/54/27/34/35/44/58/36/16/17/18，KUI-06/08/12/13/14/25/35/36 与交接账本 |
| `2026-12-15 17:01:41 UTC` | R40 评审修订（`v0.41`） | 同步旧库恢复命令、历史上界负控、双基线镜像、锁取消及首启归属，补齐交接守卫和索引。 | 58 + 36 卡 | KRD-31/29/32/25/33/27/34/37/04/38，KUI-28/08/36 及双仓索引 |
| `2026-12-15 16:42:03 UTC` | R39 评审修订（`v0.40`） | 闭合安装器新旧模板识别、Redis 数据耐久性及割接恢复、签发时钟回拨、邮件拒连与后台启动。补齐预推送校验、交接写集和账本。 | 58 + 36 卡，新增 KRD-57、KRD-58 | KRD-55/31/57/58/53/54/36、KUI-35/36/28/13 与配对账本 |
| `2026-12-15 16:22:07 UTC` | R38 评审修订（`v0.39`） | 分离进程级预留时间窗、一次性命令回收与邮件对账扫描。明确 Redis 持久性及恢复、锁争用下取页上限、SMTP 歧义边界、镜像来源、签名链与逐项验收状态核对。 | 56 + 36 卡，新增 KRD-55、KRD-56 和 KUI-36 | KRD-55/56/31/48/36/17、KUI-08/35/36/28/12/13、关联 Compose 与配对账本 |
| `2026-12-15 15:56:30 UTC` | R37 评审修订（`v0.38`） | 拆分安装器、独立存储模板和候选镜像交接，补齐 Vault 预迁移与 Redis 割接的既有集成入口，明确租约收尾、清理命令中断和安装权限，校准限流、PG 双连接与同卡文档验收。 | 54 + 35 卡，新增 KRD-53、KRD-54、KUI-35 | KRD-01/07/10/24/31/33/53/54，KUI-07/11/17/35/28，部署与审计账本 |
| `2026-12-15 15:33:41 UTC` | R36 评审修订（`v0.37`） | 收敛独占测试库的迁移、准入与停机割接，验证非 root 存储部署、租约和退出预算，区分发送回写与人工核对，校准清扫、限流和文档审计。 | 52 + 34 卡与依赖顺序不变 | KRD-08/10/24/26/31/33、KUI 限流和投递、双仓文档覆盖核对 |
| `2026-12-15 15:17:17 UTC` | R35 评审修订（`v0.36`） | 为割接前置集成测试补专库准备，按真实类型区分 Vault 解析与入口接线，拆清探针与排空，补全 Worker 迁移文档及变量校验、两笔交接历史、在线主键和投递歧义重试约束，校准文档与账本。 | 52 + 34 卡与依赖顺序不变 | 运行期接线、过渡夹具、配对发布、0040 与 OP-01 |
| `2026-12-15 14:59:28 UTC` | R34 评审修订（`v0.35`） | 限定 0.45.13 并校验不可变版本、隔离平行账本、校正追溯和终态文档数、补齐迁移槽冲突处理和邮件失败、接管及发送端幂等键测试。补齐 exact 测试落点、双语指南、预排空变量、rateLimit 导出、23h 边界、前滚编号、最新质量门、标注 tag 与实际发布链的联调证据绑定。 | 52 + 34 卡与依赖顺序不变 | 配对发布、迁移、OP-01 与五账本 |
| `2026-12-15 14:42:17 UTC` | ER-02 现行基线校正（`v0.34`） | 保留已发布的 `0036_remove_document_status`、`0037_release_attribution` 和 `0038_doc_workspace`，六项迁移从 `0039` 递增到 `0044`，兼容已启用的邮件服务器配置。 | 52 + 34 卡与依赖顺序不变 | 配对发布、迁移验收、双审及五份账本 |
| `2026-12-15 05:11:12 UTC` | R32 发现全部闭环修订（`v0.33`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`，对端 52 卡） | 基于冻结 `v0.32`（`cd2990dd...` / `1f515ac0...`）与 R32 报告（Codex `FAIL`：`mega2 0/1/0`、`megaui 0/1/0`；Claude Code `PASS`：`mega2 0/0/3`、`megaui 0/0/2`；报告 SHA-256 `676a1764...` / `fddaaec9...`）全量闭环：`X29-04` 隔开与紧邻使用同一套结果词，补上 `green` 与 `synced`，并把 `ok` 移出结果词。卡片保持 `pending` / `空`。下一门是 R33。 | `KUI-12`/`13`/`14`、`Review log` | 全计划、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-15 04:53:14 UTC` | R31 发现全部闭环修订（`v0.32`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`，对端 52 卡） | 基于冻结 `v0.31`（`75908ef3...` / `f67b92f3...`）与 R31 报告（Codex `FAIL`：`mega2 0/1/0`、`megaui 0/1/0`；Claude Code `PASS`：`mega2 0/0/3`、`megaui 0/0/2`；报告 SHA-256 `dcf494b2...` / `c5de301d...`）全量闭环：`X29-04` 逗号不再改变零次执行的结果，紧邻总数时算数的 `passing` 与 `checked` 隔开后同样算数，种类词不限死名单。卡片保持 `pending` / `空`。下一门是 R32。 | `KUI-12`/`13`/`14`、`Review log` | 全计划、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-15 04:30:21 UTC` | R30 发现与 P2 全部闭环修订（`v0.31`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`，对端 52 卡） | 基于冻结 `v0.30`（`b9135b21...` / `0e048ea7...`）与 R30 报告（Codex `FAIL`：`mega2 0/1/0`、`megaui 0/1/1`；Claude Code `FAIL`：`mega2 0/1/5`，`PASS`：`megaui 0/0/7`；报告 SHA-256 `45ad612c...` / `037cd2cd...`）全量闭环：① `X26-02` 先取第一段平衡括注再剥对，逗号后的子句不打断，箭头和 `==` 扫完整段签名处置，`false alarm` 不再挡住后面的否认；② `X30-P2-1` 否认只看剥尽后的整段记号，`(n files checked)` 与 `(n of n)` 放行，`(n)` 仍失败；③ `X29-04` 测试、规格或用例的零总数只要同格还有执行或结果词就失败，`ok` 不算，`zero tests` 仍放行。卡片保持 `pending` / `空`。下一门是 R31。 | `KUI-12`/`13`/`14`、`Review log` | 全计划、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-15 04:08:02 UTC` | R29 发现与 P2 全部闭环修订（`v0.30`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`，对端 52 卡） | 基于冻结 `v0.29`（`c8c467bd...` / `8f74229f...`）与 R29 报告（Codex `FAIL`：`mega2 0/3/3`、`megaui 0/5/0`；Claude Code `PASS`：`mega2 0/0/11`、`megaui 0/0/9`；报告 SHA-256 `49707d90...` / `1eb0bc3d...`）全量闭环：① `X26-02` 成对剥开 `()`、`[]`、`（）`，剥尽后整段 `n` 与 `f` 同为否认；② `X28-01` 跨行注释累积到结束符再校验，藏结论、标签或表头即失败；③ `X29-01` 引号内 CSS 字符串按一个记号，转义引号不收束，串内 `;` 与 `:` 不切声明；④ `X27-P2-3` 行内祖先不压制隐含段落，`<span>X<div style="display:inline">H` 计为两次；⑤ `X29-02` 隐藏 `br` 不插入空隙。卡片保持 `pending` / `空`。下一门是 R30。 | `KUI-12`/`13`/`14`、`Review log` | 全计划、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-14 23:43:16 UTC` | R28 发现与 P2 全部闭环修订（`v0.29`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`，对端 52 卡） | 基于冻结 `v0.28`（`e1dcbb4e...` / `faff5a7d...`）与 R28 报告（Codex `FAIL`：`mega2 0/5/0`、`megaui 0/5/1`；Claude Code `PASS`：`mega2 0/0/6`、`megaui 0/0/8`；报告 SHA-256 `4d5066fb...` / `cbaaa32c...`）全量闭环：① 整段样式先分词，注释里的分号不再切开声明，转义分号和行尾反斜杠会前进并判无效；② `!\69mportant` 仍是 important，`\49nline` 折叠成 `inline`，`\!` 与 `inline?` 不是优先级；③ 外层与内层关键字可换序，`math` 在非 MathML 元素上保持行内；④ 隐含段落和 `display:inline` 的 `p` 在闭合前断开，`inherit` 用父级盒子；⑤ `optgroup` 移出 `p` 闭合集；⑥ 签名括注先剥平衡括号，箭头后的 `0` 仍是否认；⑦ 藏有标签、结论或表头的注释在剥离前失败。卡片保持 `pending` / `空`。下一门是 R29。 | `KUI-12`/`13`/`14`、`Review log` | 全计划、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-14 23:04:13 UTC` | R27 发现与 P2 全部闭环修订（`v0.28`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`，对端 52 卡） | 基于冻结 `v0.27`（`0f1d4b9b...` / `54f9320c...`）与 R27 报告（Codex `FAIL`：`mega2 0/3/3`、`megaui 0/3/3`；Claude Code `PASS`：`mega2 0/0/5`、`megaui 0/0/5`；报告 SHA-256 `6e5a846c...` / `6975a1fa...`）全量闭环：① `X27-01` CSS 转义留在标识符内，`inline\!important` 与 `inline\20 flow-root` 不再覆盖 `none`；② `X27-02` 按外层盒子决定边界，`block flow` 与 `table-cell` 等与 `block` 一样分开计数；③ `X27-P2-1` `inline-grid`/`inline-table` 保持行内，`revert` 按元素默认盒子；④ `X27-P2-3` 打开的 `p` 在闭合集标签前先断开；⑤ `X26-02` 只把否认签名的括注当否定，不再扫描裸 `0`；⑥ `X26-03` 逗号副词后的零次执行仍失败。卡片保持 `pending` / `空`。下一门是 R28。 | `KUI-12`/`13`/`14`、`Review log` | 全计划、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-14 19:33:25 UTC` | R26 发现与 P2 全部闭环修订（`v0.27`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`，对端 52 卡） | 基于冻结 `v0.26`（`76b300a8...` / `0483800b...`）与 R26 报告（Codex `FAIL`：`mega2 0/2/1`、`megaui 0/2/1`；Claude Code `PASS`：`mega2 0/0/3`、`megaui 0/0/4`；报告 SHA-256 `6b4e49df...` / `2f331a25...`）全量闭环：① `X26-01` 删除 CSS 注释时插入空白，`in/**/line` 不再当成 `inline`，先前的 `display:none` 保持隐藏；② `X26-02` 拒绝 `signing unsuccessful` 与 `actually untrue`，签名格里的 `(0 failed)` 不再被当成否定签名；③ `X26-03` 恢复动词在前的零执行计数，覆盖 API、integration、e2e、smoke、browser、checks、cases、specs、suites、jobs、`unit-tests`、裸 `ran 0` 与 `executed zero`；④ `X26-P2-2` 接受 `table-cell`、`initial`、`unset`、`revert`、`inline-grid`、`ruby`、`run-in`、`-webkit-box`、多关键字与 CSS 转义，`bogus` 仍无效；⑤ `X23-P2-2` 同时去掉 `Cf` 与 Default_Ignorable，覆盖 U+180F、U+2065、U+FFF9、U+0600、U+13430。卡片保持 `pending` / `空`。下一门是 R27。 | `KUI-12`/`13`/`14`、`Review log` | 全计划、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-14 19:14:48 UTC` | R25 发现与 P2 全部闭环修订（`v0.26`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`，对端 52 卡） | 基于冻结 `v0.25`（`6ed452a3...` / `9a90e91c...`）与 R25 报告（Codex `FAIL`：`mega2 0/2/1`、`megaui 0/2/1`；Claude Code `PASS`：`mega2 0/0/3`、`megaui 0/0/4`；报告 SHA-256 `696e966e...` / `a9d28f6a...`）全量闭环：① `X25-01` 样式先做一次完整 HTML 实体解码，再去 `/* ... */` 注释；只接受真实 `display` 关键字，无效值不覆盖，`!\\s*important` 允许空白；② `X25-02` 在剔除 `false alarm`/`false positive` 后仍含整词 `false`/`nope`/`nah` 或独立 `0` 的限定语拒绝，补 Unicode 箭头、`!true`、`(n)` 等形态，保留 `(see log)`、`(ok)`、`(commit abc1234)` 与 `false alarm cleared`；③ `X25-03` 拒绝长引导零测试、`0x0`、裸 `0 tests`、`跑了 0 个用例`、`0 項測試`，并给中文零计数加左边界，放行 `12 tests (0 failed)`、`0 failures` 与 `10 个测试`；④ `X23-P2-1` 补齐 `li`/`dd`/`dt` 等 `p` 关闭标签，`inline-block`/`inline-flex` 不拆词，`rp`/`rt` 相互隐式关闭；⑤ `X23-P2-2` 继承判断前去除全部 Default_Ignorable_Code_Point；⑥ `X25-P2-1` 恢复 0–3 前导空格注释行，并允许引用标记后多个空白。卡片保持 `pending` / `空`。下一门是 R26。 | `KUI-12`/`13`/`14`、`Review log` | 全计划、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-14 18:34:40 UTC` | R24 发现与 P2 全部闭环修订（`v0.25`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`，对端 52 卡） | 基于冻结 `v0.24`（`52314c1b...` / `9144b6c2...`）与 R24 报告（Codex `FAIL`：`mega2 0/3/2`、`megaui 0/2/1`；Claude Code `PASS`：`mega2 0/0/3`、`megaui 0/0/4`；报告 SHA-256 `617e9ef3...` / `cd2a5628...`）全量闭环：① `X24-01` 样式先解码一次数字字符引用，`!important` 优先于普通 `display`，否则取最后一条；② `X24-02` 拒绝 `signed [false]`、`signed (false, see log)`、`signed (0)`、`signed -> false`、`signed => false`、`signed == false` 与 `本地签名提交 undone`；③ `X24-03` 拒绝 `ran exactly 0 tests`、`(0 tests)`、`ran 00 tests`、`零个测试运行`、`运行 0 个测试` 与 `0 个测试通过`；④ `X23-P2-1` 扩大 `p` 的隐式关闭集合，隐藏 void 不造词边界，作者 `display` 覆盖 `hidden`，表外表格片段标签不隐藏，补 `h1`–`h6`/`a`/`nobr`/`rb` 关闭，`display:inline`/`contents` 不拆词，`template`/`noscript` 丢弃内容；⑤ `X23-P2-2` 继承判断前去掉 `Cf`；⑥ `X22-P2-2` 列表、有序列表与嵌套引用容器里的注释整行按原始 HTML；⑦ `X21-P2-2` 恢复 `as-is`，并拒绝 `same as last time`、`原样`、`照抄`、`保留旧版`、`以后再改`、`改天`、`回头补`、`待会儿`。对端计划关闭 `M24-01`、`M24-02`。卡片保持 `pending` / `空`。下一门是 R25。 | `KUI-12`/`13`/`14`、`Review log` | 全计划、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-14 17:57:32 UTC` | R23 发现与 P2 全部闭环修订（`v0.24`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`，对端 52 卡） | 基于冻结 `v0.23`（`641620a5...` / `c85484d0...`）与 R23 报告（Codex `FAIL`：`mega2 0/4/2`、`megaui 0/3/1`；Claude Code `FAIL`：`mega2 0/1/4`，`PASS`：`megaui 0/0/4`；报告 SHA-256 `912c542e...` / `998c8e3a...`）全量闭环：① `X23-01`+`X23-P2-1` 隐藏子树只丢实际内容：void/自闭合不藏后续文字，按属性名解析 `hidden` 与首个 `style`，`display` 取最后声明；祖先结束标签和 `p`/`li`/`td`/`th`/`dt`/`dd`/`option` 隐式关闭处停止丢弃；行内丢弃不插空格；② `X23-02` `display:block` 等块级显示产生词边界，`display:none` 只隐藏不造边界；③ `X23-03` 拒绝 `signed (false)`、`signed was false`、`signed is 0`、`signed: nope`、`signed=nah`、`updated was false`、`pushed=false`；④ `X23-04` 拒绝 `ran 0 tests`、`executed zero tests`、`0 e2e tests ran`、`tests ran: 0`、`0 test(s) ran`、`0 browser tests ran`、`0 of the tests ran`；⑤ `X23-P2-2` 三份模板按 `strip()` 后的原始整格比较，其他含 `继承`/`繼承`/`交付` 的非模板格拒绝；⑥ `X22-P2-2` 列表/引用注释整行原始 HTML；⑦ `X21-P2-2` 新增 `same as previous`、`kept as before`、`as is`、`to do`、`still old`、`unrevised`、`will update`、`update next card`、`was rolled back`、`rolled back`、`backed out`、`原封不动`、`未作修改`、`依旧`、`老样子`、`暂缓`、`稍后`、`回頭補`、`不 ok`、`n o t ok`、`已签名？否`、`签名提交（作废）`、`本地签名提交被撤回`、`本地签名提交 dropped`。对端计划关闭 `M23-01`、`M23-02`。卡片保持 `pending` / `空`。下一门是 R24。 | `KUI-12`/`13`/`14`、`Review log` | 全计划、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-14 16:27:09 UTC` | R22 发现与 P2 全部闭环修订（`v0.23`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`，对端 52 卡） | 基于冻结 `v0.22`（`6cf40cc0...` / `4555dce7...`）与 R22 报告（Codex `FAIL`：`mega2 0/4/4`、`megaui 0/3/2`；Claude Code `FAIL`：`mega2 0/1/5`，`PASS`：`megaui 0/0/3`）全量闭环：① `X22-01` 丢弃带 `hidden` 或 `display:none` 的子树，可见空 `<span>` 仍拼接，`<b title>` 仍隐藏属性；② `X22-02`+`X22-P2-1` 块边界补 `search`/`hgroup`/`menu`/`listing`/`legend`/`center`/`dir`/`plaintext`/`xmp`/`optgroup`/`frameset`；③ 收尾 tagfilter 九个名字的闭合标签保持可见；④ `X22-03` 拒绝 `signed is false`、`updated is false`、`verified=false`；⑤ `X22-04` 拒绝 `0 tests ran` 与 `0 end-to-end tests run`；⑥ `X22-05`+`X22-P2-2` 注释块一直覆盖含 `-->` 的那一行，其后反引号里的 `<div hidden>` 仍是标签；⑦ 三份精确模板 `继承 KRD-17`、`继承 ../mega2 KRD-17`、`交付 DEP-KUI-02 + ../mega2 KRD-17` 继续只按整格相等放行；⑧ `X21-P2-2` 残余否决表进入全部 `check_er06_cd_cell` 与 `_k36_check_er06_cd`。对端计划关闭 Codex `M22-01` 与 Claude `M22-01`、`M22-02`、`M22-03`。卡片保持 `pending` / `空`。下一门是 R23。 | `KUI-12`/`13`/`14`、`Review log` | 全计划、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-14 15:24:10 UTC` | R21 发现与 P2 全部闭环修订（`v0.22`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`，对端 52 卡） | 基于冻结 `v0.21`（`6a15e768...` / `9231f727...`）与 R21 报告（Codex `FAIL`：`mega2 0/4/5`、`megaui 0/3/4`；Claude Code `PASS`：`mega2 0/0/4`、`megaui 0/0/3`）全量闭环：① `X21-01` 可见投影把 `<br>`、`</p><p>`、`<hr>` 与其它 HTML 块边界当成空白，`<em>`/`<span>` 仍拼接；② `X21-02`+`X21-P2-1` 在剥标签前对 `textarea`/`title`/`xmp`/`iframe`/`noembed`/`noframes`/`plaintext`/`script`/`style` 做 GFM tagfilter，块内三者按普通 HTML；③ `X21-03`+`X21-P2-2` 解析 `signed`/`committed`/`updated` 的值并拒绝 `false`/`0`、`文档缺失`、`未能提交，已签名`、`保持原样`、`to be updated later`、`isn't updated`/`isn’t updated`、`will be committed`、`计划本地签名提交`、`committed then reverted`；④ `X21-P2-3` 仅放行精确模板 `继承 KRD-17`、`继承 ../mega2 KRD-17`、`交付 DEP-KUI-02 + ../mega2 KRD-17`，自由形式继承仍失败；⑤ `X21-04` 拒绝 `0 unit tests run`、`.5%`、`0 tests were run`；⑥ `X21-05` 行首 HTML 注释直到行尾都是原始 HTML，反引号不再当成代码跨度；⑦ `X21-06` `终态 3 文档闭合` 只属于 `KRD-18`，`终态 4 文件` 只属于 `KUI-14`；⑧ `U21-01` `KUI-30` VER2–VER8 复核 `distinct_wait_pids` 为 `int` 且 `>= 2`，且 `single_snapshot_observation is True`；⑨ `U21-02` 两个初始化 ID 在比较前必须是完整 64 位小写十六进制。对端计划关闭 `M21-01`、`M21-02`、`M21-03`、`M21-P2-1`。卡片保持 `pending` / `空`。下一门是 R22。 | `KUI-12`/`13`/`14`、`KUI-30`、`Review log` | 全计划、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-12 06:51:58 UTC` | 初稿（`v0.1`） | 按 `plan-template.md` `v1.0` 起草 `KUI-01..KUI-14`（11 代码/迁移卡 + `KUI-12` 审计 + `KUI-13` 交接 + `KUI-14` 收口）与 `plan-status.md`、`README.md` | `N/A` | 全计划初版、`plan-status.md`、`README.md` |
| `2026-12-12 07:35:54 UTC` | review R1（`FAIL`：`U01..U10`、`U-P1-1..4`、`U-P2-1..10`） | ① 恢复 `GC-01..15`（含 `GC-11`/`GC-14`/`GC-15`）、`ER-13` `T-1..T-6` 与 `AGENTS.md` `CMD-01..03` 原文，增设 `GC-KUI-01..04`；② 采用标准 G-12 不推送窗口 + 先行纯计划落地提交，修复 `KUI-13` 记录 `in-progress / remote-pending`、`KUI-14` 为组外 `independent`/`forward-only`（只读 `MEGA2_RELEASE_SHA:Cargo.toml`），新增 `DEP-KUI-04` 绑定 `../mega2` `KRD-19`；③ 拆出 `KUI-15`（三镜像 digest 导出与 `imagetools` 校验）与 `KUI-16`（`db-init` UID `1001` + `COREPACK_HOME` + 真实镜像实测）；④ 补齐 `KUI-04` 测试 write set、`KUI-05` 保留 `tsx` + `TSX_TSCONFIG_PATH` + 真实容器实测、`KUI-06` 先 standalone build 再停机实测、`KUI-07` `rateLimit` `{ id, key, count, lastRequest }` + `GRANT` 文档与 DML CRUD 测试、`KUI-08` Better Auth `1.7.30` + 跨实例 429、`KUI-09` `presence-panel.test.tsx`、`KUI-10` `P1` 严重度 + `EMAIL_DEFAULT_FROM` + `mega-agg.spec.ts`、`KUI-11` 崩溃栅栏租约 + Resend `Idempotency-Key` + SMTP 策略 + `mega-agg.spec.ts`；⑤ 拆解全部复合 AC/VER 并清理继承门计数，同步刷新 `264` 链接实测基线、`v0.45.10` 快照与 `plan-long.md` | `KUI-02` → `KUI-02, KUI-15`；`KUI-03` → `KUI-03, KUI-16` | `事实基线`、`实施顺序`、`依赖登记表`、`发布分组与并发窗口`、`任务卡粒度审计表`、`测试矩阵`、`追溯表`、`里程碑`、`风险登记`、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-12 11:41:13 UTC` | R2 剩余项修订（`v0.3`） | 串行化冷库建库并限定两处 `lock_timeout`；补齐 Resend `< 23h`、指纹/provider 与 TTL；修复真实测试路径、包版本前置、容器退出证据与 lockfile ownership；将 `KUI-13` 改为协调发布开启 release 卡；精确化 8/4 jobs 与 predecessor SHA；新增 `DEP-KUI-05`；分离 `plan-long.md` 治理提交；拆分全部复合 AC 并移动继承门 | `KUI-11` → `KUI-11, KUI-17` | 全计划、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-12 14:17:20 UTC` | R3 全部发现修订（`v0.4`） | 强化容器 fail-closed 与负控制；加入邮件 client retry horizon 和 blocked 永久对账保留；修复 4-job selector 与 repo-bound digest；拆分单文件 VER 并移出继承 C 步；非空候选交接验证；17 个前序卡闭合与终卡后续观察；Commit 1 精确 3 文件落地、Commit 2 独立 `plan-long.md` | `KUI-05` → `KUI-05, KUI-18` | 全计划、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-12 15:28:19 UTC` | R4 全部发现修订（`v0.5`） | 使用隔离 Docker context 保护 checkout；拆分 `KUI-19` 角色/表授权与 `KUI-20` PID 1 生命周期；为 HTTP 加严格超时和负控制；定义 `X-First-Attempt-At` 与 `COALESCE` 终态过期；绑定 OCI role/revision 和 GHCR namespace；候选审计拒绝失败/复用/错角色；19 前序卡终态；全部 verifier fence 置于 column 0 | `KUI-07` → `KUI-07, KUI-19`；`KUI-18` → `KUI-18, KUI-20` | 全计划、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-12 16:56:57 UTC` | R5 全部发现修订（`v0.6`） | 将 `0036..0038` 拆为 `KUI-07`/`KUI-21`/`KUI-22`，每卡自更新表清单并独立验证升级/重跑/中断恢复；`KUI-19` 仅保留角色授权；负控制要求真实 listener 与超时/302；header 严格 UTC；结构化 `RELEASE_INCREMENT=patch`；attempt-bound artifacts 与 metadata；21 前序卡终态 | `KUI-07` → `KUI-07, KUI-21, KUI-22` | 全计划、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-12 19:18:41 UTC` | R6 全部发现修订（`v0.7`，24 卡 `KUI-01..KUI-24`） | ① `U6-01` 修正 `user_presence.user_id` 指向 `user.id` 并补充同用户双 provider 登录共享、解绑单 provider 保留与删除 `user` 级联清除测试；② `U6-02` 将 `0038` 拆分为 `KUI-22`（`0038` 核心表）与 `KUI-24`（`0039` 可空 `first_submitted_at`/`expires_at` + partial sweep index）；③ `U6-03` 更正 `KUI-09` 引用为 `KUI-21（迁移 0037）` 并收缩 `KUI-19` 标题为三表非 owner DML 授权；④ `U6-P1-1` 从 `KUI-11` 拆出 `KUI-23`（`X-First-Attempt-At` 与 bounded TTL 清理），消纯全卡 `AC<=8` 零复合谓词；⑤ `X6-01` 合并 `KUI-14` 为每仓单次 `runs` 查询 + immediate attempt `jobs` 校验（8/4 jobs + 全 4 镜像 `imagetools`）；⑥ `X6-02` 全域移除 Python `assert`（`KUI-12`/`KUI-14`），并在 `DEP-KUI-01`/`04`/`05` 对齐 `../mega2` `KRD-28`/`35`/`30`/`36` 与 24 卡证据闭包 | `KUI-22` → `KUI-22, KUI-24`；`KUI-11` → `KUI-11, KUI-23` | 全计划、24 卡粒度表与证据表、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-12 20:35:22 UTC` | R7 全部发现修订（`v0.8`，28 卡 `KUI-01..KUI-28`） | ① `U7-01`：将 `KUI-15` VER2 与 `KUI-03` VER4 的单行 `python3 -c '...; if not ...'` `SyntaxError` 改写为多行 `python3 - <<'PY'`；② `U7-02`/`O-1`：将 `KUI-16` VER3/4 改为唯一 `RUN_ID`、创建前 `! docker network inspect`/`! docker container inspect` 与取得 ID 后置清理（`NET_ID`/`PG_ID`/`INIT_*`），并将 `KUI-18`/`KUI-20` 就绪环补齐 `test "$CODE" = "200"`；③ `U7-P1-1`/`U7-03`：新增 `KUI-25`（拆自 `KUI-15` workflow 守卫契约测）、`KUI-26`（拆自 `KUI-22` `created_at` 与 `0039`，`KUI-24` 迁为 `0040`）、`KUI-27`（拆自 `KUI-09` `handleUsersGet` 批量 `SELECT` 与 UI 单测）、`KUI-28`（拆自 `KUI-17` Resend `< 23h` `blocked_reconciliation`/TTL/`SMTP` warning/文档），清零全卡 `AC` 复合谓词与重复条目；④ `U7-04`：加固 `KUI-12` Python 核验器，在 `### 发布版本增量判定`（限定 1 行且无重复键）与 `### DEP-KUI-05 候选镜像交接记录`（限定 5 行且无重复键）发现重复键立即 fail-closed | `KUI-15` → `KUI-15, KUI-25`；`KUI-22` → `KUI-22, KUI-26, KUI-24`；`KUI-09` → `KUI-09, KUI-27`；`KUI-17` → `KUI-17, KUI-28` | 全计划、28 卡粒度表与证据表、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-12 23:13:26 UTC` | R10 `FAIL` 全部发现修订（`v0.11`，33 卡 `KUI-01..KUI-33`，迁移 `0036..0041`） | 基于冻结 `v0.10`（`793041fd...` / `3f616e95...`）与 R10 报告（Codex `d11441ab...` `FAIL`、`X10-01..03`/`U10-01..05`；Claude Code `9ee86614...` `PASS`、`X10-P2-1`/`N1`）全量闭环：① `U10-02` 明确 `KUI-03` 维护锁键 `pg_advisory_lock(730194, hashtext(targetDb) & 2147483647)`，并在 `KUI-30` 加入 FIFO `psql` 栅栏验证并发停等/未建库/锁排队与起止时间重叠；② `U10-04`/`05` 为 `KUI-30` PG17 启用 tmpfs + `docker rm -f -v` + 三资源盘点，前置 `rm -f "$KUI30_OBS"`，清理全绿后才原子写入含 `KUI30_RUN_ID` 与 `cleanup_ok: true` 的 `${KUI30_OBS:?}`，VER2..8 强制校验两者（`8/8 AC, 8/8 VER`）；③ `U10-01`/`03` 加固 `KUI-12 VER1` 拒重复前序行、`NOT PASSED (exit=1)` 与 `0036..0100`/`0042+` 越界迁移（同时支持 `0036_rate_limit.sql`）；④ `X10-01`/`02`/`03` 升级 `KUI-13 VER3` 单射标签化 `canonicalize_protected_plan`、全报告 5 项唯一声明及前置绝对/双仓外路径收据；⑤ `N1` 补充 `KUI-27` 兼容性注记并对齐 `../mega2` `KRD-01..52`（96 节点 DAG / `DEP-KUI-04` 20 卡） | `KUI-03`、`KUI-27`、`KUI-30`（`8/8, 8/8`）、`KUI-12`、`KUI-13` 修订（总数保持 33 卡） | 全计划、33 卡粒度表与证据表、`DEP-KUI-01/04`、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-12 22:24:00 UTC` | R9 `FAIL` 全部发现修订（`v0.10`，33 卡 `KUI-01..KUI-33`，迁移 `0036..0041`） | 基于冻结 `v0.9`（`bad409b7...` / `e6ea5046...`）与 R9 报告（Claude Code `ce223498...` `mega2 PASS` / `megaui 0/1/1`、`U9-P1-1`/`U9-P2-1`；Codex `2e748e2f...` `FAIL`、`X9-01`/`X9-02`/`U9-01..03`）全面闭环：① `U9-P1-1` 重构 `KUI-09`/`27`/`33` 使每卡 `tsc` 全绿（`KUI-09` 新增 4 异步 PG 导出并暂留旧同步导出，`KUI-27` 迁 `handleUsersGet`+UI 单测，`KUI-33` 切 `handlePresencePost` `await` 并删旧同步 `Map` 导出）；② `U9-01` `KUI-30` 重构为 VER1 单次共享冷库运行写 `${KUI30_OBS:?}` + VER2..VER6 共消费核验 5 AC；③ `U9-03` `KUI-16`/`KUI-30` 采用 `assert_docker_absent` 拒绝 missing socket 等传输错误；④ `U9-02` 修复 `KUI-12` AC7–9 与 VER1 逐表面特定证据、拒超界 `0042+` 与 30 卡前提校验；⑤ `X9-01`+`U9-P2-1`+`X9-02` 清理第 3 行可变前缀并在 `KUI-13`（`AC=8/12, VER=3/12`）启用与 `KRD-17` 同一嵌套双仓收据/5 行哈希互证及 `canonicalize_protected_plan` | `KUI-09`/`27`/`33`、`KUI-30`、`KUI-12`、`KUI-13` 修订（总数保持 33 卡） | 全计划、33 卡粒度表与证据表、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-13 18:47:15 UTC` | R20 发现与 P2/Note 全部闭环修订（`v0.21`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`） | 基于冻结 `v0.20`（`23b888eb...` / `2e09b246...`）与 R20 报告（Codex `ef92b906...` `FAIL`；Claude Code `60dabe7f...` `PASS`）全量闭环：① `X20-01`+`X20-P2-1` `KUI-13`/全剥离器行内 `<!--` 首 `--!?>` 与 `<?` 首 `>` 收束；② `X20-02`+`X20-05`+`N-5` `KUI-13` 增 HTML Type 7 与独立 `render_html_visible` 态、`KUI-12..14` 全计划非围栏行禁全类 HTML 标签/PI/声明（`ACTIVE_REVIEW_ROUND="R21"` / `v0.21`）；③ `X20-03`+`X20-P2-2`+`X20-04`+`X20-P2-3`+`X20-06` `KUI-12`/`13`/`14` 修句点比率正则、强拒否决措辞、强制 `_DOC_EVIDENCE_RE` 路径+`_CD_AFFIRM_RE` 及 `KRD-36` `self-commit`；④ `U20-01`+`N-7` `KUI-30 VER7` 无空白互异 ID 与 `KUI-34 VER4` 精确 `app_a`；同步对端 `M20-01..03`/`M20-P2-1`/`N-3` | `DEP-KUI-01`/`04`、`KUI-30`/`34`/`12`/`13`/`14`、`Review log` | 全计划、`KUI-30`/`34`/`12`/`13`/`14`、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-13 16:19:03 UTC` | R19 发现与 P2/Note 全部闭环修订（`v0.20`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`） | 基于冻结 `v0.19`（`11607a08...` / `10a7db15...`）与 R19 报告（Codex `7d3d724f...` `FAIL`；Claude Code `6686f6c1...` `PASS`）全量闭环：① `X19-01`+`X19-02`+`X19-P2-2`+`N-1` `KUI-13` 启用 Setext/HTML T1–T6/同栈 1 行前瞻 GFM 表 `_iter_block_lines` + `_gfm_split_cells`、区分块 `--!?>`/行内 `-->`、保留表后缩进码、`verify_review_log`（`ACTIVE_REVIEW_ROUND="R20"` / `v0.20`）+ raw `_`→空格双检 + 禁容器 HTML 标签；② `X19-03`+`X19-04`+`X19-05` `KUI-12`/`13` `verify_mega2_producer_history` 严锁 52 卡头/行、`KRD-16/17/18` `pending`、48 前序 `all_commits[cid]` 与 49 张前置/产方卡封闭 VER/ER-05/ER-06/C-D 校验、`:?-+:?` 与全量 HTML 容器标签禁令；③ `X19-06`+`X19-P2-1` `KUI-12`/`14` `check_er06_cd_cell`（与 `_k36_*`）统一样式/同形词、`percent`/`pct`/小数/`zero`、中文 `不涉及`/`不需要`/`无改动`（放行 `无需推送`）及正像文档标记；④ `U19-01` `KUI-30`/`KUI-34` 消费端严格 `type(v) is int` 与非空 `str`；同步对端 `M19-01..04`、`M19-P2-1..2`、`N-3` 与 `DEP-KUI-04` 语义 | `DEP-KUI-01`/`04`、`KUI-30`/`34`/`12`/`13`/`14`、`Review log` | 全计划、`KUI-30`/`34`/`12`/`13`/`14`、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-13 12:59:32 UTC` | R18 发现与 Note 全部闭环修订（`v0.19`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`） | 基于冻结 `v0.18`（`accbc724...` / `0ca3b7de...`）与 R18 报告（Codex `a1e17d6c...` `FAIL`；Claude Code `b141d8bd...` `PASS`）全量闭环：① `X18-01`+`X18-02`+`N-1`+`N-2` `KUI-13` 启用容器感知 `collect_ref_defs`（列表/引用/多段续行与围栏/4 空格缩进隔离）、HTML `--!?>`、表行 `<!--` 禁令及报告侧 `~~~`/缩进/`normalize_report_lines`/GFM 跨 `|` 保留，`verify_review_log`（`ACTIVE_REVIEW_ROUND="R19"` / `v0.19`）+ 扩 `REV_CONFLICT_RE` + `<owner>` ASCII 约束同步至引言；② `X18-03` `KUI-12`/`13` `verify_mega2_producer_history` 严锁唯一 `### 任务卡推进证据表`、禁 `<template>`、唯一反引号 ID 及无 `FAIL` 前序与 `KRD-36` 肯定式证据；③ `X18-04`+`X18-P2-1`+`N-4` `KUI-12`/`14` `check_er06_cd_cell` 先归一化 `NFKC`/全角斜杠，阻断全角/中文 N/A 别名（放行 `无需推送`）、`<100%` 百分比、`0 tests run` 与词数/链式比率；④ 同步对端 `M18-01`..`05`、`M18-P2-1..2`、`N-5`、`N-6` 与 `DEP-KUI-04` 语义 | `DEP-KUI-01`/`04`、`KUI-12`/`13`/`14`、`Review log` | 全计划、`KUI-12`/`13`/`14`、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-13 09:23:53 UTC` | R17 发现与 Note 全部闭环修订（`v0.18`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`） | 基于冻结 `v0.17`（`56957400...` / `c5aa82e1...`）与 R17 报告（Codex `513a9139...` `FAIL`；Claude Code `d0434de4...` `PASS`）全量闭环：① `X17-01`+`X17-02`+`N-1` `KUI-13` 启用 `collect_ref_defs` 区分已/未定义引用链接、HTML5 `<!-->` / `<!--->`、§6.6 标签、实体不二次剥除与扩 `CONFUSABLES`/`_JOIN`，`KUI-12`/`13`/`14` 升级防表行吞行 `strip_unfenced_html_comments` 与 `unicodedata`；② `X17-03`+`X17-06` 共用 `verify_mega2_producer_history` 先去注释再严限 `## 任务卡` 唯一可见 `KRD-36` + 单条 `Lifecycle` + 证据表一致行，澄清 `DEP-KUI-04` 49 笔链为 `KRD-01..15`+`KRD-19..52`；③ `X17-04`+`X17-P2-1` `verify_review_log`（`ACTIVE_REVIEW_ROUND="R18"`, `ACTIVE_PLAN_VERSION="v0.18"`）严锁 `Scope == frozen v0.18` 与报告 `L1+L2` 合计 `P2`，并在 `## Review log` 引言补充单行模板；④ `X17-05` `KUI-12`/`14` `check_er06_cd_cell` 归零检测全角/分数斜杠与 `out of`/`of`；⑤ `U17-01` `KUI-12`/`13` Compose 后置提交收紧为 `set(...) != docs_set`/`DOCS` 精确 3 文件校验 | `DEP-KUI-01`/`04`、`KUI-12`/`13`/`14`、`Review log` | 全计划、`KUI-12`/`13`/`14`、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-13 07:04:01 UTC` | R16 发现与 Note 全部闭环修订（`v0.17`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`） | 基于冻结 `v0.16`（`668b70db...` / `0e0c01bf...`）与 R16 报告（Codex `d2d14f02...` `FAIL`；Claude Code `0ecb6a9e...` `PASS`）全量闭环：① `X16-01`+`X16-06`+`N-1` `KUI-13` 启用单遍 `render_md_visible`（代码段/`\<!--` 保护/平衡深度括号/换行链接/`CONFUSABLES` NFKC 前后双映+扩连接符/冒号）与三处反引号隔离 `strip_unfenced_html_comments`；② `X16-02`+`X16-07`+`N-3` `verify_review_log`（`ACTIVE_REVIEW_ROUND="R17"`）全 6 列封闭强类型文法、扩 `REV_CONFLICT_RE` 并清零 L306/L4748/L4761 `R15` 残留；③ `X16-03`+`X16-08`+`U16-P2-1`+`U16-P2-2` `check_er06_cd_cell` 先剥 `PASS (exit=0):` 拒句末 `.` 旁路、补全 21 项无文档 `N/A`（含 `KUI-27`/`33`）、同步 `plan-status.md` L54/75/76 与风险表；④ `X16-04`+`X16-05`+`U16-01` `KUI-28`/`12`/`13` 线性有序签名链（含 `governance_commit` 与 `c_base..HEAD`）及共用 `load_and_verify_dep_krd_05_handoff` 校验 `KRD-36` 后置原子封签与 `MEGAUI_PULL_POLICY`；⑤ `U16-02`+`U16-04`+`N-7` `KUI-12 VER1` 证据尾去重与锚定 `SURFACE_PILLARS["⑥"]`、semver 掩码前先检原始 `.sql`/`migrations=` 与清零死分支 | `DEP-KUI-01`/`04`/`05`、`KUI-28`/`12`/`13`/`14`、风险表 | 全计划、`KUI-28`/`12`/`13`/`14`、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-13 04:56:17 UTC` | R15 发现与 Note 全部闭环修订（`v0.16`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`） | 基于冻结 `v0.15`（`89f72dc8...` / `00a37485...`）与 R15 报告（Codex `b75637ee...` `FAIL`；Claude Code `76ff0498...` `PASS`）全量闭环：① `U15-02`+`U15-03` 重构 `KUI-12 VER1` 先 `;` 分项校验防元数据吞噬、以仅检证据尾的多支柱独立匹配 `SURFACE_PILLARS` 拒泛泛术语；② `X15-04`+`N-4` 新增 `KUI-28 VER4`（`8/8, 4/8`）封签 `DEP_KUI_05_HANDOFF_FILE`、扩 7 行交接表并在 `KUI-12`/`13` 接入 `DEP-KUI-04` 续验 `DEP_KRD_05_HANDOFF_FILE` 与 31 笔 `-s -S`+`<KUI-xx>` 主题签名链；③ `X15-01`+`N-1` 对称升级 `KUI-13 VER3`（先去转义、循环 `MD_LINK_RE` 与 `[]` 剥离、`[\s_.\-/]*`、扩同形、`R16`）；④ `X15-02`+`X15-05`+`X15-06`+`X15-P2-1`+`N-3` 在 `Review log`/`KUI-12`/`KUI-14` 启用 `strip_unfenced_html_comments`、强制表行首尾 `|` 拒无前导 `|` 行与 4 空格假表、扩充 `REV_CONFLICT_RE` 与下划线拆词双检、并合并 R13/R14 空行；⑤ `X15-03`+`X15-P2-2` 增设 `check_er06_cd_cell` 拒 `0/4`/`0/12` 与非豁免 `N/A` 并保留 `KUI-14` `remote-pending` 例外 | `KUI-28`（`8/8, 4/8`）、`KUI-12`（增 `DEP-KUI-04`）、`KUI-13`、`KUI-14` | 全计划、`KUI-28`/`12`/`13`/`14`、`DEP-KUI-01`/`04`/`05`、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-13 03:28:35 UTC` | R14 发现与 Note 全部闭环修订（`v0.15`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`） | 基于冻结 `v0.14`（`eca79c3b...` / `50e69148...`）与 R14 报告（Codex `d1cb3be8...` `FAIL`；Claude Code `ded6c63b...` `PASS`）全量闭环：① `U14-01` 重构 `KUI-12 VER1` 为 CommonMark `0..3` 空格围栏感知唯一四子表解析器并规范化去重复；② `U14-02`+`U14-03`+`N-2` 删除 `VER_TOK_PAT4`、强制非空 `PASS (exit=0): <item; ...>` 与 `ER-06`/`C/D` 无冲突、收敛 Surface `④` 为真实迁移引用（先清洗 `run=`/`uid=`）且回退检查禁回填覆盖集；③ `X14-04` 新增仓外 `DEP_KUI_05_HANDOFF_FILE`（绑定 `KUI-28 == MEGAUI_COMPOSE_BASE_SHA`、3 镜像与 31 笔可达链）；④ `X14-01`+`N-1`+`X14-02` 对称升级 `KUI-13 VER3`（`normalize_report_doc`、`ACTIVE_REVIEW_ROUND="R15"`、`verify_review_log` 全 6 列无冲突）；⑤ `X14-03` 升级 `KUI-14 VER7` 33 前序封闭 VER/ER-05 与后两列校验 | `KUI-28`、`KUI-12`、`KUI-13`、`KUI-14` | 全计划、`KUI-28`/`12`/`13`/`14`、`DEP-KUI-01`/`05`、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-13 02:23:56 UTC` | R13 发现与改进建议全部闭环修订（`v0.14`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`） | 基于冻结 `v0.13`（`d25fcd11...` / `3aec797f...`）与 R13 报告（Codex `b7b5a9b1...` `FAIL`；Claude Code `bada6e47...` `PASS`）全量闭环：① `U13-01` `KUI-12 VER1` 改读暂存索引 `:docs/plan/plan-20261212-kubernetes-readiness.md`；② `U13-02`+`N-C` `KUI-12` 采用封闭 `;` 分隔结构化令牌文法校验卡内 VER、ER-05 与 7 表面结论/证据（掩码 `non-owner` 等合法术语，拒自然语言失败声明）；③ `U13-03` 强制 Surface `④` 覆盖完整 `0036..0041` 迁移集合；④ `X13-01..03`+`N-A..B` 对称升级 `KUI-13 VER3`（`normalize_report_line` 无值唯一计数、CommonMark `0..3` 空格围栏/列表边界、`verify_review_log` 唯一非围栏 6 列表+按句反证拒收、`R14`）；⑤ `X13-04`+`X13-05` `KUI-14 VER7/8` 校验暂存 34 卡头与证据表一致及 `## 兼容与文档收口` 绑定 `MEGAUI_VERIFIED_SHA` 原文顺序 | `KUI-12`、`KUI-13`、`KUI-14` | 全计划、`KUI-12`/`13`/`14`、`DEP-KUI-01`、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-13 01:02:11 UTC` | R12 发现全部闭环修订（`v0.13`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`） | 基于冻结 `v0.12`（`c01dd6a9...` / `335469f6...`）与 R12 报告（Codex `44a692b9...` `FAIL`；Claude Code `c03f024f...` `PASS`）全量闭环：① `U12-03` `KUI-30`/`34` 改用单条 `AS MATERIALIZED` 快照 SQL（`distinct_wait_pids >= 2`）；② `U12-04` `KUI-34 VER8` 直接提取并运行真实 `VER1`（shim 验证首次 `inspect` 时 `STALE_OBS` 已删）；③ `U12-01`+`U12-02` `KUI-12 VER1` 拒 `{}`/`"`/`'` 引号键值与无限位迁移越界（`0036..1000000`）；④ `X12-01..04`+`N-1` 加固 `KUI-13 VER3`（`R13`/首表/CommonMark 围栏/`CHECKBOX_RE` 空白定界/`ZW_RE`）与 `KUI-14 VER7`（`MEGAUI_VERIFIED_SHA` 祖先链+末尾 `Signed-off-by`）；⑤ `X12-P2-1` `## 兼容与文档收口` 明确时机与 `KUI-14 VER8`（`12/12, 8/12`） | `KUI-30`、`KUI-34`、`KUI-12`、`KUI-13`、`KUI-14`（`12/12, 8/12`） | 全计划、`## 兼容与文档收口`、`DEP-KUI-01`、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-12 23:45:07 UTC` | R11 发现全部闭环修订（`v0.12`，34 卡 `KUI-01..KUI-34`，迁移 `0036..0041`） | 基于冻结 `v0.11`（`453f0a50...` / `99de73d8...`）与 R11 报告（Codex `80fa4c55...` `FAIL`；Claude Code `112c730e...` `PASS`）全量闭环：① `U11-02`+`U11-05` 拆出 `KUI-34` 并以 `pg_locks JOIN pg_stat_activity` + `objsubid = 2` + `pg_blocking_pids` 验证互异 `APP_A`/`APP_B` 阻断；② `U11-04`+`N-C/D` 在 `ADR-KUI-01` 与 `KUI-03` 明确 `$1` 参数化、`escapeIdentifier` 与 `>= 30s` `lock_timeout`；③ `U11-01`+`U11-03` `KUI-12` 强制肯定式 VER/ER-05 与全表面迁移范围/`.sql`/`migration NNNN` 越界校验；④ `X11-01..03`+`X11-P2-1`+`M11-01` 升级 `KUI-13 VER3` 与新增 `KUI-14 VER7`；⑤ `U11-06` 同步 Phase 2 `KUI-09`/`KUI-33` 摘要 | `KUI-30` → `KUI-30, KUI-34` | 全计划（34 卡/`97` 节点）、`KUI-03`/`30`/`34`/`04`/`09`/`33`/`12`/`13`/`14`、`DEP-KUI-01`/`05`、`plan-status.md`、`README.md`、`plan-long.md` |
| `2026-12-12 21:44:14 UTC` | R8 `FAIL` 全部发现修订（`v0.9`，33 卡 `KUI-01..KUI-33`，迁移 `0036..0041`） | 基于冻结 `v0.8`（`88c4c01f...` / `a906b494...`）与 R8 报告（Codex `3c5fc64f...` `FAIL`、`U8-01..03`/`X8-01`；Claude Code `a77d6a26...` `FAIL`/`megaui PASS`、`U8-P2-1..2`）全面闭环：① `U8-01` 拆出 `KUI-33`，为 `users.ts:41-55` `handlePresencePost` 的 `heartbeat`/`offline` 加上 `await markUserOnline`/`markUserOffline` 与 deferred/rejected DB 测试；② `U8-02`/`U8-P2-2` 拆出 `KUI-29`（`upload-artifact` + `docs/configuration.md`）、`KUI-30`（双并发 `db-init` 冷库 5 AC/VER）、`KUI-31`（均匀拆分 `0038..0041` 至 `KUI-22/31/26/24`）与 `KUI-32`（clean standalone 实启/断库/`SIGTERM`），收纯 `KUI-04` AC2；③ `U8-03`/`U8-P2-1` 将 `KUI-16`/`30` 全部 `! docker ... inspect` 改显式退出码+`No such\|not found` 检查、`KUI-18` `! docker logs ... | grep -q` 改 `$LOGS` 捕获判错；④ 更新 `KUI-12` 正则 `003\d|004\d`、`30` 实现/迁移卡、`DEP-KUI-04/05`（`KRD-48`）与全表 33 行 `axis` 对齐 | `KUI-15` → `KUI-15, KUI-29`；`KUI-16` → `KUI-16, KUI-30`；`KUI-06` → `KUI-06, KUI-32`；`KUI-22` → `KUI-22, KUI-31, KUI-26, KUI-24`；`KUI-27` → `KUI-27, KUI-33` | 全计划、`0036..0041`、33 卡粒度表与证据表、`plan-status.md`、`README.md`、`plan-long.md` |

---

## 已决议设计决策

### ADR-KUI-01: 加锁 DDL 隔离与 `db-init` 非 Root 最小容器边界（`KUI-03`、`KUI-16`、`KUI-30`、`KUI-34`）

- **Status:** Accepted
- **Context:** Kubernetes InitContainer 多副本同时启动可能并发运行迁移；现行 `apps/web/Dockerfile` `db-init` 目标每次运行时 `pnpm add -Dw drizzle-kit@0.31.11`、以 root 运行且未暴露非 root 可读 `COREPACK_HOME`，导致安全扫描不过及 `USER 1001` 下 Compose 覆盖调用失败。
- **Decision:** 在 `@megaui/database` 内核提供 `migrate-locked.ts`。在建立连接前校验非空目标库名（禁 `\0` 且 UTF-8 字节长 `<= 63`）；全部连接沿用 DSN 查询参数 `application_name`（回退 `process.env.PGAPPNAME`）便于 `pg_stat_activity` 精确追踪。当 `DATABASE_ADMIN_URL` 已配置或目标库尚不存在时，先连接 maintenance DB `postgres`，以确定性参数化 SQL（`SELECT 1 FROM pg_database WHERE datname = $1` 与 `SELECT pg_advisory_lock(730194, hashtext($1) & 2147483647)`）串行化建库；`CREATE DATABASE` 强制经 `client.escapeIdentifier(targetDb)` 转义标识符（零拼接）。锁获取前设置默认 `60s` 的 `lock_timeout`（`MEGAUI_MIGRATE_LOCK_TIMEOUT_MS`，校验下限 `>= 30000` 毫秒防止 `KUI-30`/`KUI-34` `30s` 栅栏误超时），获取后立即 `RESET lock_timeout`。建库幂等处理 `42P04`/`23505`，并重新验证目标库连通性，随后释放 maintenance 锁并关闭 admin 连接。之后使用唯一固定目标库 `pg.Client` 执行 `SET lock_timeout` → `pg_advisory_lock(730194, hashtext($1) & 2147483647)` → `RESET lock_timeout`，确保 Drizzle DDL 不受锁获取超时限制，再运行 `drizzle-orm/node-postgres/migrator`；所有路径均在 `finally` 解锁并关闭连接。`db-init` Dockerfile 改造与 fail-closed 负控拆入 `KUI-16`，双并发退出码/OOM/迁移计数/生命周期重叠归 `KUI-30`（`7/8 AC, 8/8 VER`），双初始化器互异 `application_name` + `pg_blocking_pids` 锁归属、PG17 tmpfs 零匿名卷与入口前删/清理后原子发布拆入 `KUI-34`（`7/8 AC, 8/8 VER`）。
- **Alternatives considered:** 使用静态 K8s 单例外部脚本加锁 —— 缺乏应用内连接生命周期清理与孤儿锁杀进程测试覆盖；继续在 `db-init` 内安装 `drizzle-kit` —— 破坏离线确定性与不可变镜像安全基线。
- **Consequences:** 测试与本地开发仍可通过显式 `db:migrate` 保留兼容性，生产 Kubernetes InitContainer 与 `../mega2` `KRD-28` Compose `website-db-init` 均安全调用 `db:migrate:locked` 消除迁移竞态。
- **Revisit when:** 未来迁移拆分为独立 Go/Rust 二进制迁移器时。

### ADR-KUI-02: 无状态 HTTP 存活探针与 Collab 生产安全边界（`KUI-04`、`KUI-05`、`KUI-18`、`KUI-20`、`KUI-06`、`KUI-37`、`KUI-32`）

- **Status:** Accepted
- **Context:** 原 `/api/health` 仅构造查询，断库误报就绪。真正执行 PG `SELECT 1` 后若混用作存活探针，PG 短暂主从切换可能触发 kubelet `livenessProbe` 级联杀容器；`apps/collab-server` 当前可携带 `MEGA_COLLAB_DEV_ALLOW_AUTHENTICATED=1` 启动生产容器、缺 `/readyz` 且把 `tsx` 置于 `devDependencies`；`apps/web/instrumentation.ts` 受 `feishu-login-shutdown.spec.ts` 保护不得添加信号处理器。
- **Decision:** 由 `KUI-06` 新增零 DB 依赖的 `/api/livez` 并在 `middlewares/auth.ts` 公开（保持 `/api/health` 作 `readinessProbe` 且 `instrumentation.ts` 字节零变化），由 `KUI-37` 修复 GET 和 HEAD 未执行 SQL 的就绪误判，`KUI-32` 单独承担 clean `.next/standalone` 构建、PG 断连 `/api/livez 200` vs `/api/health 503` 及真实 `SIGTERM` 实测（`U8-02`）；在 `collab-server` 增加生产态拒用 dev 跳过开关检查、`GET /readyz`（区分 listening vs shuttingDown）与有界信号销毁，`KUI-05` 将 `tsx` 保留在运行环境，`KUI-18` 设置 `TSX_TSCONFIG_PATH` 与 UID `1001`（先完整捕获 `$LOGS` 再检查 `ERR_MODULE_NOT_FOUND` 关闭 `U8-P2-1`），`KUI-20` 固定 direct Node PID 1 并分别核验 `SIGTERM` 状态、退出码、OOM 与耗时。
- **Alternatives considered:** 修改 `instrumentation.ts` 自定义停机逻辑 —— 违反 `FSL-150` `feishu-login-shutdown.spec.ts` 不变量且增加双信号竞争风险；为 collab-server 改写 tsc-alias 打包器 —— 破坏当前 monorepo `.ts` 包导出契约（`packages/core/package.json:8`）。
- **Consequences:** 两服务探针语义清晰（存活无 DB、就绪含依赖/排空），与 `../mega2` `KRD-28` 联合联调后彻底关闭开发态免鉴权漏洞。
- **Revisit when:** 引入全包 JS 编译产物构建流（不再经 `tsx` 直接加载 workspace `.ts` 源码）时。

### ADR-KUI-03: 多副本共享限流、Presence 与 `0039..0044` DML 非 Owner 角色隔离（`KUI-07`、`KUI-21`、`KUI-22`、`KUI-31`、`KUI-26`、`KUI-24`、`KUI-19`、`KUI-08`、`KUI-09`、`KUI-27`、`KUI-33`）

- **Status:** Accepted
- **Context:** Better Auth 默认限流表、Web 在线状态 `Map` 与邮箱幂等 `Map` 均停留在单机内存，无法支撑 K8s 多副本水平扩展；已有 `role-scope.ts` 仅拦截越权 `CREATE`/owner 权限，未验证非 owner 服务角色对新表的日常 `SELECT/INSERT/UPDATE/DELETE` 授权（`U-P1-2`）。
- **Decision:** 将共享状态拆为六个独立前滚迁移：`KUI-07` 交付 `rate_limit`（`rateLimit` 字段 `{ id, key, count, lastRequest }`，`last_request bigint({ mode: "number" })`，`key` 唯一）与 `0039`；`KUI-21` 交付 `user_presence`（`user_id` 为非空主键，指向 `user.id` 的 `ON DELETE CASCADE` 外键与 `last_seen_at` 索引）与 `0040`；`KUI-22` 交付 `internal_email_idempotency` 主键/状态列（`idempotency_key`、`state`）与 `0041`；`KUI-31`（自 `KUI-22` 拆出）交付 `request_fingerprint`、`provider`、`attempt_count` 与 `0042`；`KUI-26`（自 `KUI-22` 拆出）交付 `owner_id`、`lease_expires_at`、`created_at timestamptz NOT NULL DEFAULT now()` 与 `0043`；`KUI-24`（自 `KUI-22` 拆出）交付可空 `first_submitted_at`、可空 `expires_at`、partial sweep index 与 `0044`。前三张建表卡（`KUI-07`/`21`/`22`）在 `packages/database/src/migrate.test.ts` 更新对应 `EXPECTED_PUBLIC_TABLES`，`KUI-31`/`26`/`24` 不改表清单。`KUI-19` 统一规范非 owner `GRANT`/`ALTER DEFAULT PRIVILEGES` 并实测三表 CRUD；`KUI-09` 在 `presence/store.ts` 新增 4 枚异步 PG 导出 `upsertUserPresence`/`deleteUserPresence`/`listOnlineUserIds`/`isUsersOnlineMap`（暂留旧同步 API 确保每卡 `tsc` 全绿，`U9-P1-1`），`KUI-27` 切换 `handleUsersGet` 批量 `SELECT` 与 UI 单测，`KUI-33`（自 `KUI-27` 拆出）将 `handlePresencePost` 切换为 `await upsertUserPresence`/`await deleteUserPresence` 补充双路由 deferred/rejected DB Promise 单测并清除旧同步 `Map` 导出。
- **Alternatives considered:** 在迁移 `0039..0044` SQL 中写死固定数据库角色名 `GRANT TO megaui_app` —— 部署环境角色名随外部 PostgreSQL 实例配置不同而异，硬编码角色名会在真实环境与一次性隔离实例直接失败，故遵循既有迁移模型，由运维文档规定显式/默认授权并由集成测试实证非 owner DML 角色可执行全部 DML。
- **Consequences:** 多副本 Pod 可安全水平扩展；超高 QPS 登录限流后续迁移 Redis 时沿 `DEFER-KUI-03` 重启。
- **Revisit when:** 多副本 auth 限流写入 QPS 接近 PostgreSQL 瓶颈需启用 `DEFER-KUI-03` 或实施 `DEFER-KUI-01` 时。

### ADR-KUI-04: `OP-01` 内部邮件懒加载、崩溃栅栏租约与供应商幂等边界（`KUI-10`、`KUI-11`、`KUI-23`、`KUI-17`、`KUI-35`、`KUI-36`）

- **Status:** Accepted
- **Context:** 进程内存 `MemoryIdempotencyStore` 在多副本下失效；Pod 在已发请求途中被 `SIGKILL` 会遗留 `in_progress`，而盲目重试可能重复投递。Resend 幂等键只有 24 小时重放窗口，过期租约接管还必须绑定原始请求指纹和 provider。
- **Decision:** ① 复用唯一配置源实现懒构造与脱敏 `503`。② `KUI-11` 实现原子状态机。可选 `X-First-Attempt-At` 必须严格匹配 RFC 3339 的 `Z` UTC 形式，且不得晚于 `now + 5 minutes`；畸形、非 UTC offset 或未来超偏斜值返回 `400 invalid_first_attempt_at`（provider calls = `0`），超龄有效值返回 `422 retry_horizon_expired` 且零 provider 调用，即使无 DB row 也成立；无 header 时终态行 TTL 删除后允许 fresh send。终态 expiry 取以下基础值、终态时刻加重试窗和 5 分钟、既有有效期三者中最晚值。基础值为 `COALESCE(first_submitted_at, created_at) + make_interval(hours => GREATEST(168, retry_horizon_hours), mins => 5)`，自动清理由 `(state='succeeded' OR (state='failed' AND first_submitted_at IS NULL)) AND expires_at IS NOT NULL AND expires_at <= now()` 限定。③ `KUI-17` 透传 Resend `Idempotency-Key`、锁定 `first_submitted_at` 仅首次写入并阻止迟到旧 owner 回写；`KUI-35`（自 `KUI-17` 拆出）承载 Resend `>= 23h` 转为 `blocked_reconciliation`（永久 `expires_at = NULL` 且同 key 永零重发）、post-TTL 按 `X-First-Attempt-At` 放行、SMTP 人工对账 warning 与 `docs/configuration.md`/`plan-long.md` 同步。 上述 expiry 仅适用于成功及提交前失败。`AUTH_MODE=legacy` 执行邮件契约，其他模式保留 410。所有再次发送入口共用同一重试判定，包括租约过期和提交后 `failed`，原供应商变更或 Resend 首次提交满 23h 均永久阻断。 发送 owner 仅从其 `in_progress` 回写完成结果。转 `blocked_reconciliation` 使用独立原子条件更新，匹配键、原状态、原 owner、原指纹、原 provider 和 `first_submitted_at IS NOT DISTINCT FROM` 原值，仅允许 `failed` 或租约已过期的 `in_progress`，在 SQL 中复核阻断原因（供应商变更、Resend 已提交满 23h 或 SMTP 提交后结果不明），清空 expiry。并发更新零行必须重读，禁止覆盖成功、新 owner 或因冲突重发。 SMTP 在 DATA 前可证实未交付的拒绝才允许同键重试。限结构化 EmailResponse.error 的 command=CONN 且 originalCode=ECONNREFUSED（仅根据 nodemailer 结构化 originalCode 透传确认，ESOCKET 或 CONN 本身不充分），或 command 明确为 AUTH、MAIL FROM、RCPT TO 阶段且 responseCode 为 4xx/5xx，必须为本次单收件人会话，无先前歧义。由匹配 owner 原子改 failed，保留不可变首投时间。SMTP 的提交后 failed 仅表达此类明确失败。DATA 期间或之后出错、字段不足、超时或带首投时间的过期 in_progress 均为未知，直接阻断或按租约过期转永久人工核对，记录脱敏 warning，TTL 不清理，禁止自动重投。明确失败若回写未成功也按歧义处理。 Resend 认领后在最终 dispatch 复核时若已满 23h，当前有效 owner 可直接将本次 in_progress 转为 blocked_reconciliation。SQL 同时匹配键、指纹、provider、状态、owner、未到期租约、原非空首投时间与数据库时钟阈值，清空 expiry。零行重读不发，不得覆盖新的 owner 或成功行。
- **Alternatives considered:** 崩溃遗留 `in_progress` 永久拒绝重试会静默丢信；无指纹/provider 绑定的接管会错误重放不同请求；超过 Resend 窗口仍使用同 key 会制造重复投递。
- **Consequences:** 进程崩溃与慢旧 owner 不会破坏新持有人状态；Resend 超过保守窗口的请求显式转入人工恢复，SMTP 的重复投递歧义可观测、可对账。
- **Revisit when:** 引入持久化异步队列与专职 DLQ 人工补偿面时。

---

## 全局工程约束

以下约束（`GC-01..GC-15`）与根 [AGENTS.md](../../AGENTS.md) 与 [`plan-template.md`](plan-template.md) 编号完全对齐，对本文所有任务生效；本计划特有补充条款以 `GC-KUI-*` 编号附后。任务条目不再逐条重复，违反任一项即视为任务未完成。

- **GC-01 现状核实前置:** 每个任务开工前重新核对计划、相关 `docs/implementation/*.md`、当前源码、迁移 journal 和测试。如果已实现，则任务改为补测试、补文档、更新状态或关闭，不重复实现。
- **GC-02 单一事实源:** 数据结构、Zod/类型契约、配置解析（`apps/web/lib/env.ts`）、权限策略、错误映射、序号/投影算法和共享 UI helper 必须有单一事实源。禁止 Web、collab-server、engine 或测试 fixture 各自复制等价逻辑。
- **GC-03 参照源标注:** 移植自上游的代码文件保留头部的来源路径、基线 SHA 与差异说明，修改时同步差异表；megaui 自有新建文件不标注上游来源。
- **GC-04 输出与错误契约:** `apps/web/lib/adapter/**` 与 `apps/web/app/api/mega/**`（`DIR-03`）是与 `mega2` 对接的唯一出口，错误映射集中于此；HTTP 状态码、JSON 响应结构与页面错误态必须分别验收。
- **GC-05 文档同步:** `docs/` 为中文单语（`DIR-07`）。公开行为、路由、配置、schema 或 E2E 变更必须同卡同步对应 `docs/implementation/*.md`、`docs/configuration.md`、`env.example`、`.env.test.example`、`README.md` / `README.zh.md`，以及 `apps/web/tests/e2e/catalog/<spec>.md` 与 `apps/web/tests/e2e/TEST-CATALOG.md`。
- **GC-06 测试覆盖:** 测试按 `DIR-06` 落点：单元位于 `apps/**/tests/unit/`、`packages/**/*.{test,spec}.{ts,tsx}` 与 `tests/guards/`；契约位于 `apps/web/tests/contract/` 与 `packages/**/*.contract.test.ts`；E2E 位于 `apps/web/tests/e2e/`；数据库迁移覆盖 `packages/database/src/migrate.test.ts`。Vitest 配置 `passWithNoTests=false`（`vitest.config.ts`）。
- **GC-07 安全默认值:** 认证、授权、输入校验、环境变量解析、数据库连接（`@megaui/database` 懒加载无隐式 fallback）和 secret 校验默认 fail-closed。任何 fail-open 必须有显式配置、日志和测试；生产表面不得出现凭据赋值（由 `ci.yml` 与 `scripts/check-secret-keys.sh` 守卫）。
- **GC-08 原子性与恢复:** 数据库写入定义 PG 事务边界与幂等键；`@megaui/database` 仅支持前滚迁移（`up`-only，无 down 入口，`db:push` 已硬禁用，见 `packages/database/README.md`），迁移变更必须定义前滚修复、重跑幂等与中断恢复验证。
- **GC-09 并发与资源生命周期:** PG 连接池受有界超时约束并经 `closeDatabaseClient()` 优雅关闭；后台定时器须 `unref()` 不阻断 `SIGTERM` 退出；子进程、临时目录、Docker 容器与测试状态必须具备释放与隔离语义。
- **GC-10 性能预算:** Web 渲染、编辑器输入热路径、BFF 请求、SQL 查询与协作同步不得引入无界扫描、无界内存或 N+1 调用；涉及数据量敏感路径时写出规模上限与测试断言。
- **GC-11 生产异常禁止:** 生产路径不得新增未处理的异常抛出；不可预期状态须按错误契约降级或返回可操作错误（含受控边界的显式拒绝响应，绝不因未捕获异常崩掉共享请求线程或泄露内部细节）。
- **GC-12 精确提交:** 本仓使用 Libra 原生工作流（`VCS-01`：`.libra`、无 `.git`）。提交前只 `libra add <相关路径>`，禁止 `commit -a` 与 `git`；发现无关脏状态时保留并报告，不得清理、重置或混入提交。
- **GC-13 参照债务不夹带:** 不在本计划任务卡中顺带修改无关的历史移植债务或其它模块代码。
- **GC-14 i18n 双语:** 用户可见文案必须成对维护 `packages/i18n/src/locales/zh-CN.ts` 与 `packages/i18n/src/locales/en.ts`（`DIR-04`），并保持键集同步。
- **GC-15 数据库角色隔离:** 生产的迁移角色与运行角色必须隔离（运行角色不具备建库、DDL 或对象所有权权限，见 `docs/configuration.md`）；测试所需的建库权限账号仅限一次性隔离 Postgres 实例。
- **包依赖方向（ADR-ARCH-01，强制守卫）：** 遵守 `AGENTS.md` 中的依赖方向（`packages/core` 为叶子包；`packages/ui` 仅依赖 `{core, content, i18n}`；`apps/web` 与 `apps/collab-server` 不通过源码 import 耦合），由 `.dependency-cruiser.cjs` 经 `CMD-03`（`//#lint:deps`）强制拦截。

### 本计划补充全局工程约束（`GC-KUI-*`）

- **GC-KUI-01 禁止未使用导出与残留引用守卫:** 代码与迁移卡不得留存未消费模块/过时测试引用；删除或切换公开边界（如移除默认 `WS` build-arg、删除 `drizzle-kit` runtime 依赖）须使用三分支 `rg` 守卫或包守卫确认零残留（允许已登记测试 fixture/测试开关保留时在卡内写明排除路径）。
- **GC-KUI-02 镜像实际产物与原生信号验收边界:** 所有 Docker 构建阶段或进程生命周期变更（`KUI-16`、`KUI-30`、`KUI-34`、`KUI-18`、`KUI-20`、`KUI-06`、`KUI-32`）不得仅以宿主源代码单测替代，必须实测构建目标 Docker 镜像（或 clean `.next/standalone` 产物）跑通 UID、模块解析、探针区分与真实 `SIGTERM` 退出。
- **GC-KUI-03 单卡序列化与 UTC 真实时间:** 按 `G-10` ① 规则，每卡均须在其精确提交内同步更新本计划、`plan-status.md`、`README.md`（及适用时 `plan-long.md`），因此 40 张卡严格线性串行；所有修订时间、快照时间与证据时间采自 `date -u '+%Y-%m-%d %H:%M:%S UTC'` 实测值。
- **GC-KUI-04 独立验证门计数口径（ER-04 / G-03）:** 本仓强制静态与构建门 `pnpm turbo run typecheck`（`CMD-01`）、`pnpm turbo run lint`（`CMD-03`，含 `//#lint:deps`）、`pnpm turbo run build`（`CMD-02`）、全量测试 `CMD-05`（在 `ER-13` 命中或收口时）、CI 静态脚本与 `ER-06` 必需同卡文档同步门，依 `G-03` 与 `plan-template.md:213` **不计入** 任务卡 `Verification` 的计数上限，全部在「实施证据汇总」作为每卡继承基线统一追踪记录。

**共用夹具准入与留证。** 共用候选镜像契约中的故障注入、碰撞、清理及复扫属于每张消费卡继承的执行环境准入门，不另计业务 AC/VER。卡内已逐项列出的判据保留原计数。KUI-01 起由各类首位消费者执行，含 KUI-16 的数据库夹具。KUI-28 签发前汇总逐类核对并加入归档负控，KUI-13 在提交后推送前完成冻结复验，随后释放归档标签并核对回收结果，仓外记录交由 KUI-14 回填。 缺项或复扫失败即阻断接受、交接或收口。固定在「实施证据汇总」二级标题与其第一个三级标题之间写普通段落，不新增标题、不插入任何表格或分隔线。按卡号记录注入位置、退出状态、前后资源比对和释放复扫结果，不写入评审表。

---

## 执行检查必备需求（强制）

以下条款（`ER-01..ER-14`）严格对齐根 [AGENTS.md](../../AGENTS.md) 与 [`plan-template.md`](plan-template.md#L204-L308) 原文，任意一项未满足则对应任务不得标记完成：

1. **ER-01 开工前安全检查:** 在 `megaui` 根目录执行 `libra status --short --branch`，确认 `main` 分支、无意外脏状态；禁止使用 `git`。涉及 Docker 迁移/契约测试或建镜像时，另核对 `docker context inspect --format '{{.Endpoints.docker.Host}}'`（如有 `.env.test` 则仅读取并遵循 `ER-11` 脱敏，严禁入库）。
2. **ER-02 先核对后实现:** 开工前重刷本卡涉及源码行号、文档行号、测试路径、`packages/database/drizzle/meta/_journal.json` 末项，以及配对 `../mega2` 基线（必要时核对 `DEP-KUI-04` 进展）。
3. **ER-03 粒度门禁:** 开工前逐条复核 `G-*` 与 `Granularity` 摘要行；发现轴数、AC/VER 或 scope 越界时，先更新计划拆卡再动手改代码。
4. **ER-04 每卡验收门:** 四组门累加——**A 表面 focused 门**（指定 Vitest `--reporter=verbose`、`CI=true`、构建验证）+ **B 类型门**（`audit`/`release` 对应结构/链接/提交校验）+ **C 发布收口门**（`KUI-01..12, 15..40` 采用 **标准 `G-12` 不推送窗口**：执行本地门、`ER-05` `PASS` 与精确签名本地提交；`KUI-13` 作为 `REL-KUI-01` 协调发布开启阶段执行最终树复核、唯一推送 `megaui` `origin/main` 并等待 `ci.yml`/`quality` `success`；`../mega2` `KRD-17` 执行唯一版本递增、双仓 tag 与人工 Release；`KUI-14` 执行组外独立终态证据收口）+ **D 远端后置门**（`KUI-13` `ci.yml`/`quality` `success`，`megaui` `docker.yml` 8 jobs 与 `mega2` `docker.yml` 4 jobs 全绿；D 门只按 `ER-10` 前滚）。
5. **ER-05 代码 review 闭环:** 每张卡实现与本地门通过后必须独立 review `PASS`（0 P0 / 0 P1），修订后重跑相关验收门；`KUI-01..40` 中任何卡无 `PASS` 不得提交。
6. **ER-06 文档与兼容同步:** 每卡 `Docs and compatibility impact` 逐文件列出受影响 `docs/implementation/*.md`、`docs/configuration.md`、`env.example`、`.env.test.example`、`README.md` / `README.zh.md`、`catalog/<spec>.md` 与 `TEST-CATALOG.md` 并列入 `Implementation write set`，同卡交付并通过 `bash scripts/check-docs-links.sh`。
7. **ER-07 提交工作流与提交签名:** 仅使用 `libra add <写集>` → 核对 `libra diff --cached --name-only` 与卡内 `Implementation write set` 一致 → `libra commit -s -m "<type>(<scope>): <summary>"` → 冻结 `COMMIT_SHA=$(libra rev-parse HEAD)` 并双检 `libra log -1 --pretty=raw "$COMMIT_SHA" | rg -q '^gpgsig '` 与 `libra log -1 --only-trailers --trailer Signed-off-by "$COMMIT_SHA" | rg -q '^    Signed-off-by: '`（遵守 `commit.gpgSign` / `vault.signing`，绝不使用 `--no-gpg-sign` 或 `commit -a`）。
8. **ER-08 版本与发布（双仓同版本发布）:** `megaui` 根 `package.json` 仅为私有工作区描述（`version: "0.1.0"`），唯一产品版本号在 `../mega2/Cargo.toml` `[package].version`（当前 `0.45.12`）。除 `../mega2` `KRD-17` 外本计划各卡均填 `Version increment: N/A`、`Release write set: N/A`；`KUI-13` 只开启协调发布，不递增版本；`KUI-14` 只校验不可变 `MEGA2_RELEASE_SHA` 上的版本号、`megaui` `docker.yml` 8 jobs 与 `mega2` `docker.yml` 4 jobs 全绿。
9. **ER-09 push 失败策略:** 推送遇非 fast-forward 需整合重验；遇网络/认证/服务端失败记录脱敏状态停止 blind retry。
10. **ER-10 内部服务错误（有界重试）:** Postgres/Docker/GitHub/provider 确定性失败在卡内修复或立 `FIX-*` 置 `blocked`；瞬时错误最多指数退避 5 次、总计 ≤ 30 分钟；发布动作不自动盲试。
11. **ER-11 证据卫生:** 计划、账本与证据表严格零凭据、零 API Key、零连接串口令、零真实私有绝对路径或敏感 payload，须通过 `scripts/check-secret-keys.sh` 与 `scripts/check-env-placeholders.sh`。
12. **ER-12 并发边界与串行发布:** `KUI-01..40` 写集均含 `docs/plan/` 记账文件故全串行；仅允许**单一发布者**依次推进 `KUI-13` 协调发布开启推送、交接 `../mega2` `KRD-17` 发版窗口与 `KUI-14` 终态收口推送，避免远端质量门相互取消。
13. **ER-13 测试执行分层（严格沿用模板 `T-1..T-6` 原文定义）:**
    - 任何会提交推送的卡恒定必跑静态与构建门：`pnpm turbo run typecheck`（`CMD-01`）、`pnpm turbo run lint`（`CMD-03`，含 `//#lint:deps`）、`pnpm turbo run build`（`CMD-02`）；测试门依下述 **`T-1..T-6` 原文规则** 决定跑 A 组 focused 还是全量 `CMD-05`（`CI=true pnpm vitest run --reporter=verbose`；`createIsolatedPostgres` 自行管理隔离实例并忽略 `DATABASE_URL`）：
      - `T-1` **跨切面表面：** `packages/core/**`、`packages/database/drizzle/**`、`apps/web/lib/env.ts`、`env.example`、`.dependency-cruiser.cjs`、`turbo.json`、`vitest.config.ts`、根 `package.json`、`pnpm-lock.yaml`、`.github/workflows/**`、`scripts/check-*.sh`。
      - `T-2` **发布点与聚合卡：** `Task type = release`，或 `Release boundary` 为 `family release point` / `plan release point`。
      - `T-3` **删除或重命名公开 surface：** 页面路由、BFF 路由、包公开导出或迁移/schema 破坏性变更（含 `Task type = removal` / `migration`）。
      - `T-4` **共享测试基建：** `packages/database/src/test-support/**`、`apps/web/tests/helpers/**`、`apps/web/tests/e2e/helpers/**`、`tests/setup-localstorage.ts` 或 `tests/guards/**`。
      - `T-5` **显式要求：** 计划正文、任务卡或用户明确要求本卡跑全量（`KUI-37`、`KUI-32`、`KUI-08`、`KUI-10`、`KUI-11`、`KUI-23`、`KUI-38`、`KUI-12`、`KUI-17`、`KUI-19`、`KUI-35`、`KUI-36`、`KUI-28`、`KUI-39`、`KUI-40`）。
      - `T-6` **信号不足：** focused 门出现无法归因的失败，或改动影响面无法用 A 组命令圈定。
    - 每张卡在 `Full-suite trigger` 必须如实填写 `none` 或 `T-<n>: <依据>`，客观命中 `T-1..T-4` 却写 `none` 视为验收无效。
**ER-06 逐卡路径契约。** 本计划非 N/A 卡按实施写集逐项填写文档和配置示例的准确仓内路径。仓外交接与本仓验收使用同一必需表，禁止以共享账本替代实际文档。纯计划交接、审计和开推卡列出本卡所交付的计划文件。终态卡沿用原终态专用证据。每个已核对的条目都须通过正面状态、路径全集及逐项缺失、无关文件、仅 README 的负控。路径声明不代替 ER-05 对提交内容的逐件核实。ER-06 普通行使用 `PASS (exit=0): ` 加完整路径清单，各路径用 `; ` 分隔且不重复，可在单项末尾加 ` 已交付` 或 ` 已更新`。说明、命令和证据细节写在表外。无文档卡仅填 `N/A`，终态卡按本表专用短语填写。KRD-36 快照中 67 行 C/D 均须精确填写本仓继承模板。其余 C/D 如使用继承或交付模板，只接受本卡对应的原文，KRD-17 和两仓终态卡不得使用继承或交付模板。


14. **ER-14 测试资源清理:** 全部测试/验收创建的一次性 Docker Postgres 容器、临时卷、Docker 镜像测试实例（如 `megaui-db-init`、`megaui-collab` 验证容器）、owned Next / collab 子进程及临时目录必须在成功与失败双路径显式清理释放；禁止盲目执行 `docker volume prune` 误删非本运行创建且无法唯一证明归属的卷。 跨卡使用的镜像在所有者记录中注明消费者，末位消费者完成或本轮中断时核验并释放，自有临时镜像、容器与目录不得遗留。

---

#### 共用审计入口

在仓根启动专用 Bash 会话，以下围栏在该会话内执行，后续调用留在同一会话，不将提取块作为子进程单独运行。若切换会话则从已核验 HEAD 再次提取并核对摘要。KUI-38 执行 `bash "$KUI_CHECK" admit`，KUI-12 先执行 `bash "$KUI_CHECK" preflight`，联调回填后执行 `bash "$KUI_CHECK"`。各阶段记录来源提交、仓外路径代号与脚本摘要，结束后清理本次创建的临时脚本。

KUI-38、KUI-12 共用下列提取命令，从签名 HEAD 取得冻结脚本，第一种模式只准入，第二种锁定正式联调前后的候选，默认模式才是正式验收。先导入交接字段 `MEGAUI_COMPOSE_BASE_SHA`、`MEGAUI_PULL_POLICY`、`MEGAUI_IMAGE`、`MEGAUI_COLLAB_IMAGE`、`MEGAUI_DB_INIT_IMAGE`、`DEP_KUI_05_BUNDLE_SHA256`，第七字段 `DEP_KRD_05_HANDOFF_SHA256` 取原 `DEP_KRD_05_SHA256`，原 `KRD36_COMMIT_SHA`、`KRD36_RUN_ID`、`KRD32_IMAGE_ID` 同步导入。仓外文件沿用 `DEP_KUI_05_HANDOFF_FILE`、`DEP_KRD_05_HANDOFF_FILE`。全程不得从待核验文件填锚点。

```bash
set -euo pipefail
export KUI_CHECK="$(mktemp)"
python3 - "$KUI_CHECK" <<'EXTRACT'
import subprocess,sys
from pathlib import Path
text=subprocess.check_output(["libra","--no-pager","show","HEAD:docs/plan/plan-20261212-kubernetes-readiness.md"],text=True)
cmd=text.split("\n### Task "+"KUI-12:",1)[1].split("```bash\n",1)[1].split("\n```",1)[0]
if 'KUI-38 entry: OK' not in cmd:
    sys.exit("wrong entry script")
Path(sys.argv[1]).write_text(cmd+"\n")
EXTRACT
bash -n "$KUI_CHECK"
last=$(tail -n 1 "$KUI_CHECK")
test "$last" = PY
```

#### 签名审计原始记录

适用于 KUI-38。每张卡按 AC 顺序取证，逐条在 `## 实施证据汇总` 后的首个三级标题之前写独立普通段落。每条包含实际命令、对照位置、输出与判定理由，同一项再写单独一行 `AUDIT <本卡ID> <两位序号> <来源卡ID> PASS (exit=0) sha256:<64位小写十六进制>`，摘要为逐项原始无敏感输出文件的 `shasum -a 256 "$LOG"` 结果。各卡来源 ID 依次见下列固定序列，缺证或存在未解决的不兼容项时禁止写 PASS。签名提交自身推进证据行 SHA 取 `self`，紧接的一卡回填实际提交。VER 严格为 `PASS (exit=0): checks N/N; AUDIT_OK; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK`，N 为本卡 AC 项数，ER-05 使用 `PASS (P0=0, P1=0, P2=数字): sha256:报告摘要`。文档字段为 `PASS (exit=0): docs/plan/plan-20261212-kubernetes-readiness.md; docs/plan/README.md; docs/plan/plan-status.md`，C/D 保持原继承值。

- KUI-38 来源依次为 `KUI-03 KUI-03 KUI-16 KUI-03 KUI-04 KUI-06 KUI-20 KUI-24 KUI-08 KUI-33 KUI-19 KUI-11 KUI-23 KUI-23 KUI-35 KUI-35 KUI-35`。

KUI-38 签名时同时填七表面表②至⑤，结论 `PASS`，实测字段依次严格为下列四项。①、⑥、⑦由 KUI-12 填写。KUI-12、KUI-13、KRD-17 均比对签名原文和推进 SHA，缺项、改写结论或来源不匹配即失败。

- `PASS (exit=0): drizzle; KUI-30; db-init; 1001; KUI-03; DEPS_PG_DRIZZLE_ORM_OK`
- `PASS (exit=0): collab-server; readyz; livez; PID1`
- `PASS (exit=0): migrations=0039..0044; rate_limit; user_presence; await; DML`
- `PASS (exit=0): OP-01; EMAIL_DEFAULT_FROM; X-First-Attempt-At; blocked_reconciliation; SMTP; HTTP_409_OK`

## 实施顺序

### 配对交接复审与重放（ER-03，v0.77）

R76 双审未放行，无 R76 提交。本轮按 KRD-28、45、48、35、30 的顺序，在实施证据汇总与 KRD-36 同一提交内逐 VER 写一行 `REPLAY KRD-xx VERn run=<唯一批次> exit=0 log=<64 位小写 SHA256> cleanup=<64 位小写 SHA256>`，每卡使用一个独立批次，覆盖 8、6、4、7、6 个 VER。仓外逐项保存命令、UTC 起止、KUI-40 原摘要和各检查输出，清理日志包括前后资源清单及差异解释，静态检查亦核实无新增资源。反例另在相关批次记录。KRD-71 入场逐行核对签名 KRD-36 中的 31 个唯一编号、顺序、退出码、原日志和清理摘要，缺漏、重复、错配均停止。作为继承的准入要求，不更改独立任务检查数量。

以下是当前执行条件。R73、R75 章节以及较早的验收记录仅说明当时的决定。保留同一审批和不推送窗口，两仓仅在 KRD-17 进行一次 `0.45.12` 到 `0.45.13` 的 patch 协调发布。禁止提前修改版本、推送或单仓发布。上轮旧封签停用，旧 KRD-36 在 VER4 收到两次 500，故障证据保留。KUI-39 已修复类型化的缺失文档响应，仍须用空库在四镜像联调实测。

1. 配对计划与五份账本共七文件重开 M0，同一冻结稿经独立隔离的 Claude Code 和 Codex 分别明确通过，回填真实结果及时间，保护投影不变。核验 R75 收据、签名基线、对照前次留存逐笔复核已签名的两仓 66 + 36 成员及 4 + 8 治理提交。仅依次在 mega2 `d966006ba2c304617a1274a524e526138a6d4485` 和 megaui `082bcf77e34a6ff4aa4125bdc03ff3d3a975a49e` 后各签 `docs(plan): freeze R77 paired readiness review`，仅本计划、同目录 plan-status.md 和 README.md。前端再紧接 `docs(plan): synchronize R77 long plan index`，仅 plan-long.md。前端两次归档各运行链接检查。复核父链、签名头、DCO、精确写集、两仓保护投影和冻结字节，按 R77 在两仓外建立只读 APPROVED_REVIEW_RECEIPT，review_base 为两笔三文件提交，plan_base 仍为 R60。PLAN_AMENDMENT_SHA 与 MEGAUI_GOVERNANCE_COMMIT 保持空值。
2. 新 DEP-KUI-05 由 KUI-39 `4593dac9b57a2c1fc70908cca25bf6625fd85005` 和 KUI-40 `082bcf77e34a6ff4aa4125bdc03ff3d3a975a49e` 收尾，36 个成员与 R63、R65、R73、R75 各两笔治理共 44 笔。仅接受首次独立留存摘要 `f50f38a7ad6d4fcb0533c117050bca8d860590b8c16210f4321b562950380466` 与原签发的私有只读 JSON。前端两笔 R77 落地在候选之后，不进入候选，不重建镜像。保持新标签至双方最后消费者，保留原守护进程和根目录，结束后核对归属再释放并复扫。KUI-38 入场从两方独立实签回执取值，七字段表到 KUI-12 才登记。
3. 双审、落地、验签和候选复读缺一不可。DEP-KRD-06 统一承接前端依赖。使用新凭据及同一 KRD-32 受控镜像，在 R77 计划树按 KRD-28、45、48、35、30 顺序重放每卡全部 VER，含原有反例及清理核对。原勾选和旧证据行不得替代本轮结果，不重签原成员。分别记录输入、命令、时间、结果和清理证据，随 KRD-36 精确三文档提交登记。任一失败立即停止消费并按 ER-03/ER-10 处理。
4. KRD-36 恢复为待执行，须等五卡全部通过，从 VER1 重跑，使用新的运行 ID、私有目录和输出文件，不能沿用原失败运行。KRD36_UI_INDEX_SHA 为紧接 R77 三文件签名的独立索引 SHA。KRD-36 唯一父为 mega2 的 R77 三文件签名，至该卡 67 个成员与 R63、R65、R73、R75、R77 各一笔治理共 72 笔。签名后完成 VER6 才能移交原始回执，须再经 KRD-71..78、KRD-16 验收，方可进入 KUI-38。双仓发布门、镜像门、D 门及终态观察均照原规定执行。每次测试后立即按运行归属清理并复扫。

### 历史配对修复窗口（ER-03、ER-10，v0.75）

本轮仅恢复 `FIX-KUI-01`（`KUI-39`）和 `KUI-40` 的串行本地验收，不重写旧历史。`KRD-36` 自 2026-12-19 15:03:19 UTC 起为 `blocked / 空`。原四镜像联调在专用空库上完成碰撞、镜像身份、就绪和 401 核验，VER4 两次返回 500，Web 日志为 `Document not found`、`MEGA_NOT_FOUND`。脱敏前日志保存在仓外，SHA-256 `679c1528c627880f9fe350b3efea831714c9a96b32eec6620edfc0ed557f397c`。未签发通过回执，旧运行目录保持失效并隔离，测试资源已清空。

1. `FIX-KUI-01 → KUI-40 → DEP-KUI-05 → DEP-KRD-06 → KRD-36`。两个新成员串行进入原 `REL-KUI-01` 不推送窗口，版本均为 N/A，仅新增前端 G-03 门族与清单两项，用户已明确批准这两项例外及同范围计数调整，见前端 EX-04、EX-05。保持 `0.45.13` 一次双仓协调发布目标。mega2 已验收 66 张，megaui 已验收 34 张。两仓各保留 R60 原基线、全部成员签名及 R63、R65、R73 落地历史。验收前逐笔核对父链、主题、签名头、DCO、实际写集、A/B、ER-05 及原收据。
2. 本轮重开 M0，Claude Code 和 Codex 独立双审必须在相同七文件冻结稿上均明确通过。签名前回填双审结果、时间、原文和冻结摘要、处置及状态，保护投影不变。两仓在 `KRD-30` 的 `24268b9462359b23b54ffcad8f73385c24f1b487` 和 R73 前端索引 `31af420169305f20d1da57c9bf3b904d70974baa` 后分别仅提交三份计划文档，主题 `docs(plan): freeze R75 paired readiness review`。megaui 紧接独立签名提交 `docs(plan): synchronize R75 long plan index`，只改 `docs/plan/plan-long.md`。沿用签名、两次独立树链接核验、外部双审收据及受保护投影全检。无额外治理提交。
3. 保留原 `KUI-28` 封签与实测作为历史，旧摘要 `72350dbd1e60b880035284cbe56320524cc24a30abf5b3b4671e1b3cd7c08175` 永久停用，不得沿用旧镜像或旧阶段回执作为修复验收。新候选产出后，完成新旧记录、标签与 ID 互斥检查，确认旧候选无消费者，按原归属核验释放旧候选。新窗口独立执行归档来源、默认用户、最小启动、负控、同一守护进程和三镜像身份核对。沿用 KUI-28 的同源重建、失败恢复与保留至最后消费者的约束，独立目录与进程。签发前以本轮原始双审收据核对两仓 review_base、签名及投影。新交接绑定 `KUI-40` 已签名 HEAD、36 成员、8 治理提交，`governance_commit` 保持空。完整 SHA 取自签名提交，镜像 ID 取自构建记录，封签摘要取自首次成功输出，独立只读保存。
4. 本节对窗口、计数和状态的规定优先于 R73 说明。未更新的 R73 下游脚本和映射仅保留为上轮基线，禁止用来放行。`KUI-40` 签名前只记录 VER1..3，提交后各项与交付条件暂空。新摘要产生后，必须另行对七文件做完整独立双审与签名，回填候选验收、绑定新原始摘要和提交、更新所有下游验签器、写集、证据及消费者映射。重放 `KRD-28/45/48/35/30` 全部受影响的验证，通过后方可从 VER1 重跑 `KRD-36`。保留 200 且 `allow=false`、401、WS 拒绝、清理负控、签名与原子交接的全部门。禁止给缺失文档预置特殊测试权限。未通过前两仓后续联调、审计、推送、标签、镜像发布及 Release 均不放行。`KUI-38` 仍等待 `KRD-16` 的签名交付。失败时隔离未交付候选，按 ER-03 和 ER-10 复审，不改版本、不重置历史、不复用旧结果。


#### 修复窗口核验与证据归属

- M0 关闭前，发布者从 R73 只读收据逐一重算两份报告、冻结计划和签名计划字节的 SHA-256。自 R60 双基线按 `libra rev-list --reverse` 枚举至本轮两个指定父提交，对 66 + 34 个成员和 3 + 6 笔治理提交逐笔用 `libra log -1 --pretty=raw` 检查唯一父、非空签名与末尾 DCO，按主题 ID 顺序及 `libra diff --name-only` 对照写集与推进表的 A/B、ER-05、ER-06 和 C/D 来源。两份计划在「实施证据汇总」登记回放，mega2 本轮回填 KRD-30 的 self。三笔签名落地的实际提交、父、写集、DCO、签名头与收据校验由 KUI-39 在该节回填，mega2 于下一次配对复审回填本仓同名记录，避免自指。落地后立即完成验签和收据核验才可开工，任何一步失败停止。
- KUI-40 使用独立受控进程及新私有根，旧进程延续原根，两者各自从初始化到释放不得换根。新候选准备后核实新旧 ID、标签和路径互斥，逐一查 `docker ps -a --filter ancestor=<旧 ID>` 成功且为空。仅通知旧进程在原根分别调用 `archive_tags verify` 和 `archive_tags release`，逐标签复扫记录。未成功则隔离并停止所有交付。继续保留原始摘要、交接文件、签名及归属证据。
- 后续双审逐条重写 KRD-36 的父提交、`KRD36_UI_INDEX_SHA`、原 70 笔链、KUI-28 旧摘要与全部消费者、成员计数、写集、哈希、终态及发布命令。KRD-28/45/48/35/30 本地状态仅表示原历史通过，证据待新候选重放。旧 127 节点 DAG 描述只作历史，当前执行顺序以本窗口及既有 78 + 40 卡拓扑为准。

### 历史配对复审与签名链续接（ER-03，v0.73）

R60、R63、R65 已独立双审并签名，R64 只通过双审，R66 至 R72 未放行。KRD-56 后原 KRD-31 按下列逐卡顺序承接。全量门由修改夹具的 KRD-66 和最后实现卡 KRD-70 执行。KRD-36 之后的清理及兼容审计保留全部实测。KRD-31 和 KUI-38 前重开 M0，双审签名及完整回放前禁止继续。

- 两仓 `PLAN_BASE` 与交接 `plan_base` 保持 R60 起点。逐笔回放已有 23 + 34 个成员的唯一父链、主题、签名头、末尾 DCO、实际写集、评审文件摘要、ER-05 报告与 A/B 证据，保留已验收状态和原顺序。此前 R63、R65 的签名治理提交位置和核验保持不变。
- mega2 在 `KRD-56`（`a1c69d0e7546e086e050c28ffda2d4537c3ed687`）之后、megaui 在 `KUI-28`（`00834e5a0e6563f31f64247cbf12d400f7b4f482`）之后，各紧接一笔 `docs(plan): freeze R73 paired readiness review`，只改本计划、同目录 `plan-status.md` 和 `README.md` 三份文件。megaui 随即独立签名提交 `docs(plan): synchronize R73 long plan index`，只改 `docs/plan/plan-long.md`。两棵树分别检查链接。治理提交禁止替换成员、挪位或省略，禁止提前推送。
- 到 KRD-36 的 67 个成员加三个治理提交共 70 笔。到 KUI-28 仍是 34 个成员加四个治理提交共 38 笔，`governance_commit` 为空。R73 两笔纯计划提交在封签之后，不能加入候选区间或重建镜像。KUI-12、KUI-13 与 KRD-17 均先逐笔验证这两笔的父链、签名、DCO、主题和精确写集，再对其余提交执行原有严格验证。禁止额外提交。KRD-17 只以实际 KUI-12 提交核验审计投影。三处都须核对外部原摘要、表格、文件与重算结果，单改环境摘要也须拒绝。已完成 KUI-28 VER4，结果仍由 KUI-12 回填。续接前后均须按原始外部摘要复核签名链、镜像、私有记录及封签，确认 KUI-28 交接脚本字节不变，任一不符即停。 新顺序为 KRD-36 封签后依次 KRD-71..78、KRD-16，只有这些单父签名三文档审计提交可以跟随产方。随后 KUI-38、KUI-12、KUI-13。KUI-38 在两笔 R73 治理提交之后，不进入原 34 个成员的候选链。消费前从独立生产记录导入 `DEP_KRD_05_SHA256`、`KRD36_RUN_ID`、`KRD32_IMAGE_ID`、`KRD36_COMMIT_SHA`，绝不由输入文件或表格反填。
- 新仓外 `APPROVED_REVIEW_RECEIPT` 两个仓库子记录均必填 `review_base`（本次三文件提交 SHA）、`plan_blob_sha256`（该提交的计划字节摘要），另按活动轮重建双审原文、冻结稿与保护投影摘要。两个发布入口均核对两仓原基线与新签名落地，`PLAN_AMENDMENT_SHA` 必须为空。重锚或变基会使固定父链失效，必须重新双审并完整回放，禁止复用旧交接或只改收据。


> **准入前提（R60 双审与两次独立提交）：** 本计划与配对 `../mega2` 计划取得 R60 双审 `PASS`（预批注双仓冻结字节与外部嵌套收据/互异双审报告、暂存索引及统一保护投影 `canonicalize_protected_plan` 完成互证）后，**Commit 1** 以精确 3 文件 `docs/plan/{plan-20261212-kubernetes-readiness,plan-status,README}.md` 落地计划，**Commit 2** 单独提交 `docs/plan/plan-long.md` 治理更新。两笔提交各自冻结的独立树均须通过 `bash scripts/check-docs-links.sh` 与 `ER-07` 双检，避免中间树断链；随后冻结 `PLAN_BASE`，再开启 `KUI-01`。

```text
DEP-KUI-01 (R60 dual review PASS + Commit 1 exact 3-file plan landing + Commit 2 standalone plan-long.md)
  -> KUI-01 -> KUI-02 -> KUI-15 -> KUI-29 -> KUI-25 -> KUI-03 -> KUI-16 -> KUI-30 -> KUI-34
  -> KUI-04 -> KUI-05 -> KUI-18 -> KUI-20 -> KUI-06 -> KUI-37 -> KUI-32
  -> KUI-07 -> KUI-21 -> KUI-22 -> KUI-31 -> KUI-26 -> KUI-24 -> KUI-19 -> KUI-08 -> KUI-09 -> KUI-27 -> KUI-33 -> KUI-10 -> KUI-11 -> KUI-23 -> KUI-17 -> KUI-35 -> KUI-36 -> KUI-28 -> R73 paired review + index -> R75 paired review + index -> KUI-39 -> KUI-40 -> R77 paired review + index
  -> (-> DEP-KUI-05 [to ../mega2 KRD-28, KRD-45, KRD-48, KRD-35, KRD-30, KRD-36])
  -> (+ DEP-KUI-04 [from ../mega2 KRD-36 -> KRD-71..78 -> KRD-16]) -> KUI-38 -> KUI-12 -> KUI-13
  -> (-> DEP-KUI-02 -> ../mega2 KRD-17 -> + DEP-KUI-03) -> KUI-14
```

### 依赖登记表

| ID | direction | 类型 | 对象 | Owner | 产物与可用性判据 | 证据 | 超时与失败策略 |
|---|---|---|---|---|---|---|---|
| `DEP-KUI-01` | `incoming` | 内部双审与落地前置 | 配对双计划 R77 独立隔离双审 + 两次独立提交 | 评审双模型 / `megaui` 维护者 | 双计划同获 Claude Code + Codex R77 `PASS`（0 P0 / 0 P1）；Commit 1 精确 3 文件计划落地须进入 `main`，Commit 2 独立 `plan-long.md` 治理提交随后入库；两棵提交树链接检查均为 `0` 断链 | `Review log`、仓外互异全声明报告/完整双仓嵌套收据、两笔提交 SHA、各自链接检查与 `plan-status.md` | 任一 R77 P0/P1 未关闭、写集不精确或中间树断链则暂停后续卡 |
| `DEP-KUI-02` | `outgoing` | 跨仓交接 | `KUI-12` + `KUI-13` → `../mega2/docs/plan/plan-20261212-kubernetes-readiness.md`（`KRD-17`，对应 `DEP-KRD-01`） | `ER-12` 单一发布者 | `KUI-12` 确认 `patch`；`KUI-13` 终止不推送窗口，推送 `megaui` `origin/main` 并在 `MEGAUI_VERIFIED_SHA` 上取得 `ci.yml`/`quality` `success`  KRD-17 核验封签后两笔治理提交、KUI-38、KUI-12、KUI-13。 | 本计划 `KUI-12`/`KUI-13` 与 `plan-status.md` | `ci.yml` 失败则按 `ER-10` 前滚至全绿后再交接 |
| `DEP-KUI-03` | `incoming` | 跨仓协调发布 | `../mega2/docs/plan/plan-20261212-kubernetes-readiness.md`（`KRD-17`，对应 `DEP-KRD-02`） | `../mega2` 发布者 | `KRD-17` 完成唯一 `v${NEXT_PATCH}` 递增、双仓 tag/Release；`megaui` 8 个与 `mega2` 4 个 `docker.yml` jobs 全绿；4 镜像摘要齐备  KRD-17 核验封签后两笔治理提交、KUI-38、KUI-12、KUI-13。 | `../mega2` `KRD-17` 与 `plan-status.md` | 发布失败按 `ER-10` 重跑或前滚，绝不改写 tag |
| `DEP-KUI-04` | `incoming` | 跨仓 Compose 前置 | `../mega2/docs/plan/plan-20261212-kubernetes-readiness.md`（`KRD-36`，对应 `DEP-KRD-05`） | `../mega2` 协作者 | `KRD-29`/`32`/`25`/`43`/`47`/`33`/`53`/`54`/`60`/`27`/`34`/`46`/`50`/`51`/`52`/`59`/`19`/`44`/`28`/`45`/`48`/`35`/`30`/`36`（24 张产方卡）均 `locally-accepted`；`KRD-36` 启动前即核验 `DEP_KUI_05_HANDOFF_FILE`、`DEP_KUI_05_BUNDLE_SHA256`、`governance_commit` 与同胞 36 笔线性单父有序签名提交链，使用冻结 `MEGAUI_PULL_POLICY=never` 候选镜像在共存栈完成 `VER2..VER5` 容器身份绑定与 `/readyz`/401/200/WS 暂存实测，且全 67 个成员加五笔治理提交共 72 笔 `MEGA2_PLAN_BASE..KRD-36` 线性签名提交（`EXPECTED_MEGA2_PREFIX_ORDER` 43 卡 + `EXPECTED_MEGA2_PRODUCER_ORDER` 24 卡，即 `KRD-01..15` 与 `KRD-19..70`，不含下游 `KRD-71..78、KRD-16/17/18`；`KRD-36 VER2..6` 入口先判安全路径/拒符号链接/输入别名、`lstat`+`O_NONBLOCK\|O_NOFOLLOW` 拒 FIFO+单调 `.krd36-run-dir.json` 先持久化失效再吊销旧封签与历史阶段后再校 `KRD36_RUN_ID`、`VER6` 校验 `handoff_revoked is False`，`verify_mega2_producer_history` 先经 `_k36_strip_unfenced_html_comments`［行内首 `--!?>` 与表行 `<!--` 禁令］再全节严限 78 卡唯一可见头与证据行、`KRD-71..78、KRD-16/17/18` 保持 `pending`、66 前序 `all_commits[cid]`、`KRD-36` 唯一 `self-commit`、禁全类 HTML 标签/PI/声明并对全部 66 前序与 `KRD-36` 执行封闭 `_k36_validate_ver`/`_k36_validate_er05`/`_k36_check_er06_cd`（精确路径+肯定式 C/D）校验）后经 `VER6`（入口先核安路径吊销旧封签再校 `KRD36_RUN_ID`、`type+==` 严格判等）原子产出封签双仓外 `DEP_KRD_05_HANDOFF_FILE`（`dep_krd_05_sha256`，含 `run_id`、`checks` 与 24 笔产方签名提交）供 `KUI-38`/`KUI-12`/`KUI-13` 核验 | `../mega2` `KRD-36`、双仓外 `DEP_KRD_05_HANDOFF_FILE` 与 `plan-status.md`。交付分两步。KRD-36 VER6 只产出原始封签，KRD-71..78、KRD-16 全部本地验收且依次签名提交、mega2 干净 HEAD 为 KRD-16 才解除 KUI-38、KUI-12、KUI-13 的阻塞。KRD-16 之前严禁消费。 | 未就绪或缺少封签 `DEP_KRD_05_HANDOFF_FILE` 则暂缓 `KUI-38`/`KUI-12`/`KUI-13`，禁止使用 registry `latest` 替代候选 ID。实际启动消费方覆盖 `scripts/e2e-live-stack.sh`。 |
| `DEP-KUI-05` | `outgoing` | 跨仓本地候选镜像交接 | 全部 34 张实现/迁移卡与 2 张交接卡 `KUI-01..11,15..37,39..40` → `../mega2` `KRD-28`、`KRD-45`、`KRD-48`、`KRD-35`、`KRD-30`、`KRD-36`（镜像为 `DEP-KRD-06`） | `megaui` 执行者 | 全部 34 张实现/迁移卡与 2 张交接卡均 `locally-accepted` 后，由 `KUI-40 VER4..81` 按 `EXPECTED_KUI_PREREQ_ORDER` 线性单父逐笔校验 `MEGAUI_PLAN_BASE..KUI-40` 36 笔有序签名提交（另有 R63、R65、R73、R75 各两笔固定位置的治理提交，`governance_commit` 必须为空）并冻结为 `MEGAUI_COMPOSE_BASE_SHA`，构建三个互异不可变 image ID（带 `org.opencontainers.image.revision=${MEGAUI_COMPOSE_BASE_SHA}` 与角色对应 `ai.gitmega.image.role`）、`MEGAUI_PULL_POLICY=never` 并原子产出封签双仓外 `DEP_KUI_05_HANDOFF_FILE` JSON（含 `megaui_plan_base`、`megaui_compose_base_sha`、`governance_commit`、`handoff_bundle_sha256`、36 笔前置提交与三镜像 ID），供 `KRD-28`/`45`/`48`/`35`/`30`/`36` 强绑定消费。从首次成功输出独立只读保存 `DEP_KUI_05_BUNDLE_SHA256`，不得从 JSON 回填 | `KUI-40 VER4..81` 本地 36 笔有序签名提交、三个不同 image ID、OCI role/revision、`KUI-12` 交接表与封签 `DEP_KUI_05_HANDOFF_FILE` | 缺字段、签名/主题不符、标签错配、复用 ID、祖先断链或摘要漂移均不交付；重建后须刷新全部值并重跑 `KRD-36` |

### 发布分组与并发窗口

> **说明：** `KUI-01..12,15..40`（38 张）属于标准 `G-12` 不推送窗口。`KUI-13` 不属于该子集，而是 `REL-KUI-01` 的协调发布开启阶段，由 `ER-12` 单一发布者终止不推送窗口；唯一版本递增点仍为 `../mega2` `KRD-17`。

| ID | 成员 | 唯一发布点 | 窗口规则 | 失败回滚顺序 | 理由 |
|---|---|---|---|---|---|
| `REL-KUI-01` | 不推送成员：`KUI-01..12,15..40`（38 卡）；协调发布开启：`KUI-13`（`Task type: release`）；版本发布：`../mega2` `KRD-17`；组外终态：`KUI-14` | `../mega2` `KRD-17` | ① R77 `PASS` 后，Commit 1 提交精确 3 文件计划落地，Commit 2 独立提交 `plan-long.md`，两棵独立树均通过链接检查；② 不推送成员逐卡本地验收、签名提交；③ `KUI-40 VER4..81` 与后续配对复审签名后交付封签 `DEP-KUI-05`（36 张候选卡），经 `../mega2` `KRD-36` 完成联调且 `KRD-71..78`、`KRD-16` 全部依次验收签名，干净 HEAD 为 KRD-16 后交付 `DEP-KUI-04`（含 `DEP_KRD_05_HANDOFF_FILE`）后再执行 `KUI-38`、`KUI-12` 审计；④ `KUI-13` 将 `KUI-01..12,15..40`（38 张）记为 `in-progress / locally-accepted` 并复核双交接连续性，最终树复核后推送 `origin/main` 并取得 `quality` `success`；⑤ `KRD-17` 独占版本发布；⑥ `KUI-14` 终态收口（闭合 39 张前序卡，第 40 张卡观察 `quality = success` 后闭合） | 推送前按拓扑逆序本地 `revert`；进入远端发布阶段后一律 `ER-10` 前滚 | 用户 `2026-12-12 06:31:47 UTC` 授权计划级单次双仓协调发布 用户于 2026-12-15 指定「请完成 mega2 下的 plan-20261212-kubernetes-readiness.md 和 plan-20261212-kubernetes-readiness.md 两个计划，直到计划完成，进行双门发布，版本为 0.45.13」。配对范围为 mega2 与 megaui 的同名计划。冻结时须满足 `NEXT_PATCH=0.45.13`，如有冲突先停止发布。 |

本组恢复规则优先于一般前滚说明。仅允许从 `0.45.12` 到 `0.45.13`，任何需要新版本的情形立即停止本轮并另取书面授权。仅非代码故障允许原 SHA 重跑。发布链若需要增加修复提交，停止使用原收据与候选，按 ER-03/10 登记修复提交与原发布卡关系、修订精确链并重做双审、重建候选与交接、重验全部适用门，禁强推和移动 tag。

- **并发声明:** `KUI-01..40` 均修改计划记账文件，按 DAG 严格串行。
- **发布者:** `ER-12` 单一发布者独占 `KUI-13` 开启推送、`KRD-17` 协调与 `KUI-14` 终态收口。
- **发布窗口顺序:** `R60 Commit 1 exact 3-file plan landing -> R60 Commit 2 standalone plan-long.md governance -> [34 members through KUI-28 plus 4 R63/R65 governance commits] -> retired handoff -> R73 three-file landing -> R73 standalone plan-long.md -> R75 repair review + index -> KUI-39 -> KUI-40 -> R77 paired review + index -> DEP-KUI-05 -> replay KRD-28/45/48/35/30 -> ../mega2 KRD-36 -> KRD-71..78 -> KRD-16 -> DEP-KUI-04 -> KUI-38 -> KUI-12 -> KUI-13 coordinated release opening -> DEP-KUI-02 -> ../mega2 KRD-17 -> DEP-KUI-03 -> KUI-14`。

### Phase 0: 构建隔离、CI 摘要对齐与并发加锁 `db-init`（`KUI-01, KUI-02, KUI-15, KUI-29, KUI-25, KUI-03, KUI-16, KUI-30, KUI-34`）

- `KUI-01`：`.dockerignore` 递归排除 `**/.env*` 并建立真实 Docker 构建上下文排除守卫。
- `KUI-02`：`.github/workflows/docker.yml` 清除硬编码 `NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL=ws://127.0.0.1:7002` 并增加 workflow 静态回归守卫。
- `KUI-15`（自 `KUI-02` 拆出）：`.github/workflows/docker.yml` `docker` 发布任务导出三镜像多架构 `megaui-manifest-digests.txt`（3 物理行、零空白格式）、`megaui-manifest-metadata.json`（6 字段）与 `imagetools inspect` 双架构验证（多行 `python3 - <<'PY'`，零 `assert`）。
- `KUI-29`（自 `KUI-15` 拆出，`U8-02`）：`.github/workflows/docker.yml` 使用 `actions/upload-artifact@v4` 上传 `megaui-manifest-digests-attempt-${{ github.run_attempt }}`（`retention-days: 90`、`if-no-files-found: error`、同时包含 `megaui-manifest-digests.txt` 与 `megaui-manifest-metadata.json`）并同步 `docs/configuration.md` `@sha256:` 用法。
- `KUI-25`（自 `KUI-15` 拆出）：扩展 `tests/guards/docker-workflow-contract.test.ts` 验证 digest 导出、attempt-scoped metadata、错误 namespace、额外行、stale-attempt 与单行多 digest 引用负控制（依赖 `KUI-29`）。
- `KUI-03`：`packages/database/src/migrate-locked.ts` `(new)` 以唯一固定 `pg.Client` 会话持有 PG Advisory Lock 运行 Drizzle 迁移（故障必解锁关闭）、隔离 PG 测试与多行 `python3 - <<'PY'` 验证。
- `KUI-16`（自 `KUI-03` 拆出）：改造 `apps/web/Dockerfile` `db-init` 阶段移除 `pnpm add -Dw drizzle-kit@0.31.11`、设 UID `1001` 可读 `COREPACK_HOME=/usr/local/share/corepack`、`USER 1001:1001`、默认 `CMD`，并以 `assert_docker_absent`（`U9-03`）完成离线 `drizzle-kit --version` 与不可达 admin DSN 负控。
- `KUI-30`（自 `KUI-16` 拆出，`U11-05`/`U12-03`）：单条 `AS MATERIALIZED` PG 快照 SQL 核验双并发 `megaui-db-init` 容器冷库初始化退出码、无 OOM、迁移计数、互异实例 ID 与时间重叠（`distinct_wait_pids >= 2`，`7/8 AC, 8/8 VER`）。
- `KUI-34`（自 `KUI-30` 拆出，`U11-02`/`U11-05`/`U12-03`/`U12-04`）：单条 `AS MATERIALIZED` 快照 `megaui-db-init` 维护锁双初始化器同时阻塞归属（互异 `APP_A`/`APP_B` + `objsubid = 2` + `pg_blocking_pids` + `distinct_wait_pids >= 2`）、PG17 tmpfs 零匿名卷与直驱真实 `VER1` 的入口预删 `VER8` 负控（`7/8 AC, 8/8 VER`）。

### Phase 1: 运行时安全边界、依赖分类、镜像配置/生命周期与 `/api/livez`（`KUI-04,KUI-05,KUI-18,KUI-20,KUI-06,KUI-37,KUI-32`）

- `KUI-04`：生产禁用 collab dev 开关，提供 `/readyz` 与有界停机（依赖 `KUI-34`；AC2 收纯为单谓词）。
- `KUI-05`：负责 `tsx` 运行时依赖分类、根 lockfile 同步与模块解析。
- `KUI-18`：负责 Dockerfile 非 root、tsconfig、严格 HTTP 探针（含 `test "$CODE" = "200"`）、先完整捕获 `$LOGS` 再判错（`U8-P2-1`）与负控制。
- `KUI-20`（自 `KUI-18` 拆出）：负责 direct Node PID 1、独立 `SIGTERM` 状态谓词与 `SIGKILL` 负控制。
- `KUI-06`：新增零 DB `/api/livez`（GET/HEAD `200` + `no-store`）、放行 `middlewares/auth.ts` 匿名访问并保持 `instrumentation.ts` 字节零变动（`livez-route.test.ts` + 3 分支 `rg` + `libra diff --exit-code`）。
- `KUI-37`（自 `KUI-32` 拆出）：修复 Web 就绪路由的实际查询，覆盖两个方法的单测和双语说明。
- `KUI-32`（自 `KUI-06` 拆出，`U8-02`）：执行 `pnpm turbo run build --filter=@megaui/web` 产出 clean `.next/standalone` 后独立启动子进程，分别实测断库 `/api/livez 200`、断库 `/api/health 503`、优雅 `SIGTERM` 退出与 `feishu-login-shutdown.spec.ts` 非回归。

### Phase 2: 前滚迁移 `0039..0044`、角色授权、共享限流/在线状态与 `OP-01`（`KUI-07,KUI-21,KUI-22,KUI-31,KUI-26,KUI-24,KUI-19,KUI-08,KUI-09,KUI-27,KUI-33,KUI-10,KUI-11,KUI-23,KUI-17,KUI-35,KUI-36,KUI-28,KUI-39,KUI-40`）

- `KUI-07`：负责 `rateLimit` schema、`0039` 与 `rate_limit` 表清单（依赖 `KUI-32`）。
- `KUI-21`（自 `KUI-07` 拆出）：负责 `userPresence` schema（外键指向 `user.id`）、`0040` 与 `user_presence` 表清单。
- `KUI-22`（自 `KUI-07` 拆出，`U8-02`）：负责 `internalEmailIdempotency` 主键/状态列（`idempotency_key`、`state`）、`0041` 与 `internal_email_idempotency` 表清单。
- `KUI-31`（自 `KUI-22` 拆出，`U8-02`，`type=migration`）：负责 `internalEmailIdempotency` `request_fingerprint`、`provider`、`attempt_count` 与前滚迁移 `0042`（`0041 -> 0042`）。
- `KUI-26`（自 `KUI-22` 拆出，`U8-02`，`type=migration`）：负责 `internalEmailIdempotency` `owner_id`、`lease_expires_at`、`created_at`（`timestamptz NOT NULL DEFAULT now()`）与前滚迁移 `0043`（`0042 -> 0043`）。
- `KUI-24`（自 `KUI-22` 拆出，`deps=KUI-26`）：负责 `internalEmailIdempotency` 可空 `first_submitted_at`/`expires_at`、partial sweep index 与前滚迁移 `0044`（`0043 -> 0044`）。
- `KUI-19`：负责角色范围、三张新表（`0039..0044`）非 owner DML CRUD 与授权文档，依赖 `KUI-24`。
- `KUI-08`：映射 `rateLimit` 并开启 PostgreSQL 共享限流，通过跨实例并发 `429` 验证。
- `KUI-09`：在 `apps/web/lib/presence/store.ts` 新增基于 `user.id`（45s TTL、多 provider 共享、单解绑保留、删用户级联）的 4 枚异步 PG 导出 `upsertUserPresence`/`deleteUserPresence`/`listOnlineUserIds`/`isUsersOnlineMap`，同时原封保留 `markUserOnline`/`markUserOffline` 等 5 枚旧同步导出确保 `KUI-27`/`33` 前中间提交 `tsc` 全绿。
- `KUI-27`（自 `KUI-09` 拆出）：将 `handleUsersGet` 迁至单次批量 `SELECT`（`isUsersOnlineMap`）并同步 `presence-panel.test.tsx` 等 UI 单测。
- `KUI-33`（自 `KUI-27` 拆出，`U8-01`/`U9-P1-1`/`U11-06`）：更新 `apps/web/lib/adapter/handlers/users.ts:41-55` `handlePresencePost` 对 `/api/mega/presence/heartbeat` `await upsertUserPresence(actorUserId, getDb())` 与对 `/api/mega/presence/offline` `await deleteUserPresence(actorUserId, getDb())`，删除 `store.ts` 全部旧同步内存 `Map` 导出（三分支 `rg` 守卫），并新增 `apps/web/tests/unit/users-presence-post.test.ts` `(new)` 验证双路由 deferred DB Promise 挂起保持与 DB rejection 拒绝。
- `KUI-10`：实现 `OP-01` 请求期懒加载配置与脱敏 `503`（依赖 `KUI-33`）。
- `KUI-11`：实现 `PostgresIdempotencyStore` 核心原子状态机、owner fence 与指纹/provider 绑定过期接管。
- `KUI-23`（自 `KUI-11` 拆出）：实现 `X-First-Attempt-At` 严格 UTC/5m 偏斜 `400`、超龄 `422` 与有界 TTL 自动清理（`blocked_reconciliation` 永久 `expires_at = NULL`）。
- `KUI-17`（自 `KUI-11` 拆出）：实现 `EmailOptions.idempotencyKey`、Resend 幂等头转发、`first_submitted_at` 不可变首次写入与迟到旧 owner 回写保护。
- `KUI-35`（自 `KUI-17` 拆出）：实现 Resend `< 23h` 且满足其余接管条件时用原键重试，`>= 23h` 转为 `blocked_reconciliation`（`expires_at = NULL` 且永零重发）、post-TTL 按 `X-First-Attempt-At` 放行、SMTP 人工对账 warning、文档/`plan-long.md` 同步。
- `KUI-36`：Web 启动时挂接 PG 对账扫描并验证公平推进。
- `KUI-28`（handoff）：独立交接三枚本地候选与签名链。
- `KUI-39`（FIX-KUI-01）修复文档缺失时的内部拒绝结果。`KUI-40`（handoff）重新构建和封签三镜像。

### Phase 3: 发版前兼容审计、协调发布开启与终态证据闭合（`KUI-38`、`KUI-12..KUI-14`）

- `KUI-12`：发版前 `no-code` 7 表面兼容审计，直读暂存索引 `:docs/plan/plan-20261212-kubernetes-readiness.md`（`U13-01`），以 CommonMark `0..3` 空格围栏感知唯一四子表解析（`U14-01`）校验封闭结构化 `;` 分隔 VER/ER-05/7 表面（无 `VER_TOK_PAT4`，含 `ER-06`/`C/D` 非空无冲突与 `error-free` 掩码，`U13-02`/`N-C`/`U14-02`/`N-2`）、Surface `④` 防 `run=0039` 注入的完整 `0039..0044` 覆盖（`U13-03`/`U14-03`）、`KUI-40 == MEGAUI_COMPOSE_BASE_SHA`、36 笔祖先可达链及双仓外 `DEP_KUI_05_HANDOFF_FILE`（`X14-04`）并确认 `RELEASE_INCREMENT=patch`（零 Python `assert`）。
- `KUI-13`：作为 `REL-KUI-01` 协调发布开启阶段，将 38 张不推送成员（`KUI-01..12,15..40`）记为 `in-progress / locally-accepted`，推动 CommonMark `0..3` 空格围栏与列表边界长度定界六段保护投影（`X12-03`/`X13-03`/`X12-P2-1`）/绝对路径+防旁路覆盖/`verify_review_log` `--!?>`/表行 `<!--` 禁令 `strip_unfenced_html_comments` 文档级围栏感知唯一非围栏 6 列表、活动轮全 6 列锁定 `Scope == frozen v0.77`、合计 `P2` 与 `<owner>` ASCII 约束封闭强类型文法与扩 `REV_CONFLICT_RE`、`ACTIVE_REVIEW_ROUND="R77"`（`X13-02`..`X18-02`/`X17-P2-1`/`N-2`）/单遍 `render_md_visible`（容器感知 `collect_ref_defs` 区分列表/引用/续行与 4 空格缩进/围栏、HTML5 `--!?>` 与短注释、§6.6 标签、实体不再二次剥除、代码段与 `\<!--` 及 GFM 跨 `|` 表格注释保护、平衡深层括号与跨行链接、`CONFUSABLES` 前移至 `NFKC` 之前与扩充字符/`_JOIN`）+ `normalize_report_lines`/`normalize_report_doc`（`_norm_literal_code` 保留 `~~~`/缩进代码块可见，`X13-01`..`X18-02`/`N-1`）后推送 `origin/main`，冻结质量绿灯 SHA 并交付 `DEP-KUI-02`。
- `KUI-14`：组外终态收口，对每仓执行**单次** `runs` 查询并在同一 `RUN_ATTEMPT` 下核验 `8`/`4` jobs（含 3x2 build job 矩阵）、metadata-bound digest artifacts 与暂存 `40` 卡头 `Lifecycle / Acceptance` 一致性、39 前序封闭结构化 VER/ER-05 与后两列无冲突（`X14-03`）+ `39` 个 `PLAN_BASE..MEGAUI_VERIFIED_SHA` 祖先链内非零互异签名与末尾 `Signed-off-by` 提交 SHA（`VER8`/`X13-05`），并在收口提交内绑定 `MEGAUI_VERIFIED_SHA` 勾选 `## 兼容与文档收口` 前 3 项（`VER9`/`X13-04` 校验，零 Python `assert`）；闭合 `39` 个前序卡，第 `40` 张卡自身等待后续 CI 观察。

---

## 任务卡

### 任务卡粒度规则（强制）

1. 每卡严格单行为轴（`G-01`），全部 40 张卡 `Estimated scope` 为 `S` 或 `M`（0 张 `L`/`XL`、5 项 `EX-*` 已获具名批准）。
2. `landing` 仅计承载行为变更的生产子目录，`prod-files` 仅计生产修改文件（不含测试文件、`docs/`、`plan-*` 记账文件）；按 `G-03` 上限：`implementation`/`migration` `AC <= 8, VER <= 8`；`audit` `AC <= 20, VER <= 20`；`release` `AC <= 12, VER <= 12`。 `G-03` 超限逐项见本仓门族及清单型例外登记，原上限不变。
3. **原子单谓词铁律**：每条 `- [ ]` 仅检验 1 个独立谓词或执行 1 条独立命令（`AC` 不得用「并/且/并且/以及/同时/；」串联双断言，`VER` 不得用 `&&` 串联双独立验收门；环境准备前缀如 `CI=true pnpm vitest run ...` 计 1 门）。`ER-04` 全局继承门与 `ER-06` 同卡必需文档同步门 **不计入** `VER` 上限。
4. 全部 40 张卡初始状态统一为 `pending / 空`。

### 字段全局默认与例外

除卡内显式覆写字段外，默认值如下（卡内写 `Inherited`）：
- `Out of scope`：除本卡 `Description` 约定改动外的其它 P0–P2 卡与 `DEFER-KUI-*`。
- `Deliverables`：代码/迁移卡随精确提交生效的生产代码、测试与必需文档；`audit`/`release` 卡在卡内具体列明。
- `Release write set`：`N/A`（依据 `ER-08`，`megaui` 无独立产品版本面，包含终态收口卡 `KUI-14`）。
- `Migration and rollback`：`N/A：无 schema 迁移`（除 `KUI-07`、`KUI-21`、`KUI-22`、`KUI-31`、`KUI-26`、`KUI-24` 外均无 Drizzle 迁移）。
- `Security and privacy`：`继承 GC-07、GC-11、GC-15`。
- `Performance budget`：`继承 GC-10`。
- `Rollback mode`：除 `KUI-07`、`KUI-21`、`KUI-22`、`KUI-31`、`KUI-26`、`KUI-24`（`forward-only`）与 `KUI-13`、`KUI-14`（`forward-only`）外均为 `revert`。

#### G-03 门族及清单型例外登记

以下 `EX-*` 编号仅在本仓本计划内使用。表中及任务卡中的 `@EX-xx` 对应同号例外。用户在本次会话明确指示「批准 G-03 检查数量例外，请继续完成两个计划，直到双门发布 0.45.13」。原批准范围为 Mega2 表中 7 张卡及 MegaUI 对应表 3 张卡，限原登记数量。本次计划请求者于 `2026-12-16 14:37:02 UTC` 明确批准 Mega2 的 KRD-25（EX-04，82 → 84）和 KRD-27（EX-06，76 → 78）两项增量。KUI-37 与 KUI-32 各自符合常规上限，不申请新例外。新增 KUI-39、KUI-40 已按下表两项另行核准，其余卡沿用原批准范围，所有检查均须通过，保留同卡实现、验证及单次回滚。任何增减必须同步修订本表、卡内清单及粒度审计表，重新核实审批范围。

| 例外 ID | 任务 | 豁免项 | 理由与补偿措施 | Approver | Review round | 证据 | 有效期 |
|---|---|---|---|---|---|---|---|
| EX-01 | `KUI-16` | G-03 条目上限（门族型验收） | 同一 db-init 镜像的重跑与失败对照需连续采集同一目标库的连接记录。按门拆分使验收脱离同一恢复轴，违反 G-01/G-02。逐项保留结果，任一失败即整卡失败。 | 本次计划请求者（用户，2026-12-15 22:35:29 UTC 登记，会话明确批准 G-03 检查数量例外） | R73 | KUI-16 判据规范，AC `8/8`、VER `25/8@EX-01` | 仅本计划内 |
| EX-02 | `KUI-18` | G-03 条目上限（门族型验收） | 协作镜像的离线启动与就绪正负控需共用同一构建及限时协议。按门拆分使验收脱离同一恢复轴，违反 G-01/G-02。逐项保留结果，任一失败即整卡失败。 | 本次计划请求者（用户，2026-12-15 22:35:29 UTC 登记，会话明确批准 G-03 检查数量例外） | R73 | KUI-18 判据规范，AC `9/8@EX-02`、VER `24/8@EX-02` | 仅本计划内 |
| EX-03 | `KUI-20` | G-03 条目上限（门族型验收） | 同一直接入口镜像的信号正负控需共用启动约束，每次退出只有一组状态与计时样本。按门拆分使验收脱离同一恢复轴，违反 G-01/G-02。逐项保留结果，任一失败即整卡失败。 | 本次计划请求者（用户，2026-12-15 22:35:29 UTC 登记，会话明确批准 G-03 检查数量例外） | R73 | KUI-20 判据规范，AC `6/8`、VER `12/8@EX-03` | 仅本计划内 |
| EX-04 | `KUI-39` | G-03 条目上限（门族型验收） | 单一内部路由修复。状态码、ACL 次数、响应体与异常传播可各自失败，必须同卡回归并一次回滚，任一不通过即失败。 | 本次计划请求者（用户，2026-12-19 15:50:23 UTC 登记，会话明确批准 MegaUI 的两项 G-03 例外及同范围计数调整） | R75 | AC `12/8@EX-04`、VER `3/8` | 仅本计划内 |
| EX-05 | `KUI-40` | G-03 条目上限（清单型产物） | 单一签名候选交接，拆卡会改变构建来源。产物为卡内列出的三份计划文件、仓外交接 JSON、单独只读摘要与三个角色的 .tag、.id、公共 owner 文件。逐项留证，任一失败整卡失败。 | 本次计划请求者（用户，2026-12-19 15:50:23 UTC 登记，会话明确批准 MegaUI 的两项 G-03 例外及同范围计数调整） | R75 | AC `22/20@EX-05`、VER `81/20@EX-05` | 仅本计划内 |

#### 任务卡粒度审计表

| 任务 | type | axis | recovery | complete | self-contained | AC | VER | landing / prod-files | scope | deps | writeset | release | split-from | exception |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `KUI-01` | `implementation` | .dockerignore 递归 .env* 排除与守卫 | `revert` | yes | yes | `7/8` | `4/8` | `1/1` | `S` | `DEP-KUI-01` | 序列化首卡 | `REL-KUI-01 plan child` | `N/A` | `N/A` |
| `KUI-02` | `implementation` | docker.yml 移除环回构建期 WS 地址 | `revert` | yes | yes | `4/8` | `2/8` | `1/1` | `S` | `KUI-01` | 序列化于 KUI-01 | `REL-KUI-01 plan child` | `N/A` | `N/A` |
| `KUI-15` | `implementation` | docker.yml 三镜像多架构 Digest 与 Metadata 生成 | `revert` | yes | yes | `6/8` | `2/8` | `1/1` | `S` | `KUI-02` | 序列化于 KUI-02 | `REL-KUI-01 plan child` | `KUI-02` | `N/A` |
| `KUI-29` | `implementation` | docker.yml attempt 产物上传与 @sha256 部署文档同步 | `revert` | yes | yes | `5/8` | `2/8` | `1/1` | `S` | `KUI-15` | 序列化于 KUI-15 | `REL-KUI-01 plan child` | `KUI-15` | `N/A` |
| `KUI-25` | `implementation` | docker-workflow-contract.test.ts 三镜像 Digest 与负控守卫 | `revert` | yes | yes | `7/8` | `1/8` | `0/0` | `S` | `KUI-29` | 序列化于 KUI-29 | `REL-KUI-01 plan child` | `KUI-15` | `N/A` |
| `KUI-03` | `implementation` | migrate-locked.ts 冷库建库与目标库加锁迁移 | `revert` | yes | yes | `8/8` | `4/8` | `1/2` | `M` | `KUI-25` | 序列化于 KUI-25 | `REL-KUI-01 plan child` | `N/A` | `N/A` |
| `KUI-16` | `implementation` | db-init 非 root 镜像、离线 Corepack 与 admin DSN 负控 | `revert` | yes | yes | `8/8` | `25/8@EX-01` | `1/1` | `S` | `KUI-03` | 序列化于 KUI-03 | `REL-KUI-01 plan child` | `KUI-03` | `EX-01` |
| `KUI-30` | `implementation` | db-init 双并发冷库初始化退出码、无 OOM、迁移计数与运行重叠 | `revert` | yes | yes | `7/8` | `8/8` | `0/0` | `S` | `KUI-16` | 序列化于 KUI-16 | `REL-KUI-01 plan child` | `KUI-16` | `N/A` |
| `KUI-34` | `implementation` | db-init 维护锁双初始化器精确归属、PG17 tmpfs 零匿名卷与清理后原子发布 | `revert` | yes | yes | `7/8` | `8/8` | `0/0` | `S` | `KUI-30` | 序列化于 KUI-30 | `REL-KUI-01 plan child` | `KUI-30` | `N/A` |
| `KUI-04` | `implementation` | collab-server 生产禁用 dev 开关、/readyz 与停机 | `revert` | yes | yes | `8/8` | `4/8` | `1/3` | `M` | `KUI-34` | 序列化于 KUI-34 | `REL-KUI-01 plan child` | `N/A` | `N/A` |
| `KUI-05` | `implementation` | collab-server tsx 运行时依赖与 lockfile | `revert` | yes | yes | `4/8` | `3/8` | `2/2` | `S` | `KUI-04` | 序列化于 KUI-04 | `REL-KUI-01 plan child` | `N/A` | `N/A` |
| `KUI-18` | `implementation` | collab-server Dockerfile 配置与严格 HTTP 探针 | `revert` | yes | yes | `9/8@EX-02` | `24/8@EX-02` | `1/1` | `S` | `KUI-05` | 序列化于 KUI-05 | `REL-KUI-01 plan child` | `KUI-05` | `EX-02` |
| `KUI-20` | `implementation` | collab-server direct Node PID 1 与信号生命周期 | `revert` | yes | yes | `6/8` | `12/8@EX-03` | `1/1` | `S` | `KUI-18` | 序列化于 KUI-18 | `REL-KUI-01 plan child` | `KUI-18` | `EX-03` |
| `KUI-06` | `implementation` | Web /api/livez（不改 instrumentation.ts）与无库响应契约 | `revert` | yes | yes | `5/8` | `4/8` | `2/2` | `M` | `KUI-20` | 序列化于 KUI-20 | `REL-KUI-01 plan child` | `N/A` | `N/A` |
| `KUI-37` | `implementation` | Web 就绪路由的数据库查询与响应契约 | `revert` | yes | yes | `7/8` | `5/8` | `1/1` | `M` | `KUI-06` | 序列化于 KUI-06 | `REL-KUI-01 plan child` | `KUI-32` | `N/A` |
| `KUI-32` | `implementation` | Web standalone 断库与停机契约 | `revert` | yes | yes | `8/8` | `5/8` | `0/0` | `S` | `KUI-37` | 序列化于 KUI-37 | `REL-KUI-01 plan child` | `KUI-06` | `N/A` |
| `KUI-07` | `migration` | rateLimit schema 与前滚迁移 0039 | `forward-only` | yes | yes | `8/8` | `4/8` | `3/5` | `M` | `KUI-32` | 序列化于 KUI-32 | `REL-KUI-01 plan child` | `N/A` | `N/A` |
| `KUI-21` | `migration` | userPresence schema（指向 user.id）与前滚迁移 0040 | `forward-only` | yes | yes | `8/8` | `4/8` | `3/4` | `M` | `KUI-07` | 序列化于 KUI-07 | `REL-KUI-01 plan child` | `KUI-07` | `N/A` |
| `KUI-22` | `migration` | internalEmailIdempotency 主键状态列、表清单与前滚迁移 0041 | `forward-only` | yes | yes | `8/8` | `4/8` | `3/4` | `M` | `KUI-21` | 序列化于 KUI-21 | `REL-KUI-01 plan child` | `KUI-07` | `N/A` |
| `KUI-31` | `migration` | internalEmailIdempotency 指纹/通道/计数列与前滚迁移 0042 | `forward-only` | yes | yes | `8/8` | `4/8` | `3/4` | `M` | `KUI-22` | 序列化于 KUI-22 | `REL-KUI-01 plan child` | `KUI-22` | `N/A` |
| `KUI-26` | `migration` | internalEmailIdempotency 租约与 created_at 列前滚迁移 0043 | `forward-only` | yes | yes | `8/8` | `4/8` | `3/4` | `M` | `KUI-31` | 序列化于 KUI-31 | `REL-KUI-01 plan child` | `KUI-22` | `N/A` |
| `KUI-24` | `migration` | internalEmailIdempotency 过期时间列与 partial sweep index 迁移 0044 | `forward-only` | yes | yes | `8/8` | `4/8` | `3/4` | `M` | `KUI-26` | 序列化于 KUI-26 | `REL-KUI-01 plan child` | `KUI-22` | `N/A` |
| `KUI-19` | `implementation` | 角色范围与三张新表（0039..0044）非 owner DML 授权实证 | `revert` | yes | yes | `5/8` | `3/8` | `1/1` | `S` | `KUI-24` | 序列化于 KUI-24 | `REL-KUI-01 plan child` | `KUI-07` | `N/A` |
| `KUI-08` | `implementation` | Better Auth 1.7.30 PG 共享限流与并发 429 | `revert` | yes | yes | `8/8` | `5/8` | `1/1` | `S` | `KUI-19` | 序列化于 KUI-19 | `REL-KUI-01 plan child` | `N/A` | `N/A` |
| `KUI-09` | `implementation` | presence/store.ts 新增异步 PG user_presence API（保留同步导出保编译） | `revert` | yes | yes | `7/8` | `2/8` | `1/1` | `S` | `KUI-08` | 序列化于 KUI-08 | `REL-KUI-01 plan child` | `N/A` | `N/A` |
| `KUI-27` | `implementation` | handleUsersGet 批量 SELECT 接入与 UI 在线状态单测同步 | `revert` | yes | yes | `4/8` | `4/8` | `1/1` | `S` | `KUI-09` | 序列化于 KUI-09 | `REL-KUI-01 plan child` | `KUI-09` | `N/A` |
| `KUI-33` | `implementation` | handlePresencePost await 写入、延迟/拒绝单测与移除旧同步 Map | `revert` | yes | yes | `7/8` | `3/8` | `2/2` | `S` | `KUI-27` | 序列化于 KUI-27 | `REL-KUI-01 plan child` | `KUI-27` | `N/A` |
| `KUI-10` | `implementation` | OP-01 懒加载 EMAIL_PROVIDER/EMAIL_DEFAULT_FROM 与脱敏 503 | `revert` | yes | yes | `7/8` | `5/8` | `1/1` | `S` | `KUI-33` | 序列化于 KUI-33 | `REL-KUI-01 plan child` | `N/A` | `N/A` |
| `KUI-11` | `implementation` | PostgresIdempotencyStore 核心原子状态机与租约接管 | `revert` | yes | yes | `8/8` | `4/8` | `1/2` | `M` | `KUI-10` | 序列化于 KUI-10 | `REL-KUI-01 plan child` | `N/A` | `N/A` |
| `KUI-23` | `implementation` | X-First-Attempt-At 校验与有界 TTL 清理策略 | `revert` | yes | yes | `8/8` | `4/8` | `1/2` | `M` | `KUI-11` | 序列化于 KUI-11 | `REL-KUI-01 plan child` | `KUI-11` | `N/A` |
| `KUI-17` | `implementation` | Provider 幂等头、first_submitted_at 不可变写入与旧 owner 隔离 | `revert` | yes | yes | `8/8` | `5/8` | `2/4` | `M` | `KUI-23` | 序列化于 KUI-23 | `REL-KUI-01 plan child` | `KUI-11` | `N/A` |
| `KUI-35` | `implementation` | Resend >=23h 阻断、blocked 零调用、SMTP 对账与 OP-01 文档交付 | `revert` | yes | yes | `7/8` | `4/8` | `3/4` | `M` | `KUI-17` | 序列化于 KUI-17 | `REL-KUI-01 plan child` | `KUI-17` | `N/A` |
| `KUI-36` | `implementation` | 邮件超窗对账的有界轮转 | `revert` | yes | yes | `8/8` | `5/8` | `2/2` | `M` | `KUI-35` | 序列化于 KUI-35 | `REL-KUI-01 plan child` | `KUI-35` | `N/A` |
| `KUI-28` | `handoff` | 候选镜像签名链与跨仓封签交付 | `revert` | yes | yes | `9/20` | `4/20` | `0/0` | `S` | `KUI-36` | 序列化于 KUI-36 | `no-release` | `KUI-17` | `N/A` |
| `KUI-39` | `implementation` | 协作文档不存在时返回拒绝结果 | `revert` | yes | yes | `12/8@EX-04` | `3/8` | `1/1` | `M` | `KUI-28,DEP-KUI-01` | 序列化于 KUI-28 | `REL-KUI-01 plan child` | `N/A` | `EX-04` |
| `KUI-40` | `handoff` | 修复后候选重建与重新封签 | `revert` | yes | yes | `22/20@EX-05` | `81/20@EX-05` | `0/0` | `S` | `KUI-39` | 序列化于 KUI-39 | `no-release` | `N/A` | `EX-05` |
| `KUI-38` | `audit` | 迁移、运行期状态与产品邮件兼容审计 | `revert` | yes | yes | `17/20` | `17/20` | `0/0` | `S` | `KUI-40,DEP-KUI-05,DEP-KUI-04` | 序列化于 KUI-40 | `no-release` | `KUI-12` | `N/A` |
| `KUI-12` | `audit` | 发布前七表面合并与 patch 判定 | `revert` | yes | yes | `19/20` | `5/20` | `0/0` | `S` | `KUI-38,DEP-KUI-05,DEP-KUI-04` | 序列化于 KUI-38 | `no-release` | `N/A` | `N/A` |
| `KUI-13` | `release` | 协调发布开启推送、双仓收据互证与 ci.yml 冻结 | `forward-only` | yes | yes | `8/12` | `3/12` | `0/0` | `S` | `KUI-12,DEP-KUI-04` | 序列化于 KUI-12 | `coordinated release opening phase of REL-KUI-01 (paired with ../mega2 KRD-17)` | `N/A` | `N/A` |
| `KUI-14` | `release` | 组外终态仅证据收口、镜像核验与状态闭合 | `forward-only` | yes | yes | `12/12` | `11/12` | `0/0` | `S` | `KUI-13,DEP-KUI-03` | 序列化于 KUI-13 | `independent` | `N/A` | `N/A` |

#### Verification 判定口径（强制）

1. **`PLAN_BASE` 与 `CARD_BASE`**: 纯计划落地提交完成后冻结 `PLAN_BASE=$(libra rev-parse HEAD)`；每张卡开工前冻结 `CARD_BASE=$(libra rev-parse HEAD)`。
2. **Vitest 与 `CI=true` 硬规则**: 所有代码/迁移卡的 Vitest 命令必须加 `--reporter=verbose`（禁止使用 `-t` 对验收交差；多目标命令须断言所有预期测试文件均在输出中被执行且 `failed == 0, skipped == 0`）；涉及 Docker/Postgres 的迁移/契约用例必须加 `CI=true` 禁止静默跳过。
3. **三分支 `rg` 零命中守卫模板（区分 `rg` exit 0 / 1 / >1）**:
```bash
   if rg -n "FORBIDDEN_PATTERN" apps packages .github --glob '!**/node_modules/**' --glob '!**/.next/**' --glob '!**/dist/**' --glob '!**/coverage/**' --glob '!**/.turbo/**'; then
     echo "FAIL: forbidden pattern found"; exit 1
   else
     rc=$?
     if [ "$rc" -ne 1 ]; then echo "ERROR: rg failed with exit $rc"; exit "$rc"; fi
     echo "OK: zero hits"
   fi
```

---

#### 本计划共用的候选镜像契约

验收脚本使用 Python 3.11 及以上版本。先执行 `python3 -c 'import sys,tomllib; sys.exit(sys.version_info < (3, 11))'`。宿主在计时检查前执行 `command -v timeout` 和 `timeout 2 true`，另以 `timeout 1 sleep 2` 核对超时退出码 124。不符则先补齐工具。

KUI-40 另启独立构建进程，独占新根，KUI-28 执行进程持有的旧根只用于验属和销毁。各进程始终固定自身根。各卡可直接使用本节，不需打开其他卡。两仓共用同一专属 Docker 守护进程和上下文（分仓私有记录目录，交接前复核守护进程 ID）并在同一独占窗口和同一个受控 Bash 环境中执行，`umask 077`，`export PIN_ROOT="$(mktemp -d)"`，保持此目录直到交接完成。将下面的函数块原样存为 `$PIN_ROOT/pins.sh`，每个独立脚本开头执行 `source "$PIN_ROOT/pins.sh"`。在父 shell 执行 `build_pin`，成功后仅传出不可变 ID 和唯一标签。每个消费者从该只读记录核对两项，任一丢失或偏移即中止，不通过另一个标签重取。未登记所有权的半成品只报告，不删除。最后一次消费后按键执行 `drop_pin`，禁止按 ID 或强制删镜像。若无法保证窗口独占则停止，避免校验与删除之间出现并发替换。所有使用分项证据的入口（含 `pin_controls`）由调用方以 `3>checks` 打开独立私有结果文件，每个入口单独存放，最后按卡汇总。`pin_controls` 在隔离子 shell 中检验预占、构建失败与标签漂移，必须返回零。 `PIN_ROOT` 仅当前操作者可访问，初始化后不允许换根或改写记录。逐次以明确的构建键调用 `check_pin KEY TAG ID` 后方可消费，包括独立命令与清理。禁止从待核变量推导键。记录消失、权限改变、标签和 ID 同时替换也须由 `pin_controls` 拒绝。完成全部消费且成功释放标签后才可恢复本次目录的属主写权限并清理。 对 KUI-16/18/20/28/30/34 以独占窗口内预查为空的随机 128 位标签作为本轮 Docker 创建记录，清理时按该标签重新发现，核对完整 ID 与归属后删除并复扫。每类注入创建成功后客户端返回空且失败、创建后立即 TERM 及启动失败（含端口占用），须验证非零退出且自有资源清零、预存哨兵不变。 这是共用夹具的准入条件。用独立子进程内的 docker 包装器在实际创建后丢弃结果并返回非零或向受测 shell 发 TERM，启动失败用预占端口或目标 start 返回非零。每类实现首个消费者在其 Verification 结果中登记注入位置、退出状态、前后资源清单比对与清理结果，改动后重验。KUI-28 汇总这些记录与本卡归档构建负控，任一缺失不得签发。 KUI-16、18、20 的所有独立命令（含检查环境与入口点的 inspect 命令）在消费前逐次以该卡固定键、标签与 ID 执行 `check_pin`。

```bash
set -euo pipefail
check_resolved() {
  local tag=$1 want=$2 seen
  [[ "$want" =~ ^sha256:[0-9a-f]{64}$ ]] || return 1
  seen=$(docker image inspect --format '{{.Id}}' "$tag") || return 1
  test "$seen" = "$want"
}
check_pin() {
  local key=$1 tag=$2 iid=$3
  [[ "$key" =~ ^[A-Z0-9_]+$ ]] || return 1
  python3 - "$PIN_ROOT/$key" "$tag" "$iid" <<'PY' || return 1
import os, stat, sys
from pathlib import Path
d = Path(sys.argv[1])
for path, mode, want in ((d, stat.S_IFDIR | 0o500, None),
                         (d/"tag", stat.S_IFREG | 0o400, sys.argv[2]),
                         (d/"iid", stat.S_IFREG | 0o400, sys.argv[3])):
    info = path.lstat()
    if info.st_mode != mode or info.st_uid != os.geteuid():
        sys.exit("pin mode or owner changed")
    if want is not None and (info.st_nlink != 1 or path.read_bytes() != (want+"\n").encode()):
        sys.exit("pin mismatch")
PY
  check_resolved "$tag" "$iid"
}
build_pin() {
  local prefix=$1 tag iid refs key=$2
  shift 2
  [[ "$key" =~ ^[A-Z0-9_]+$ ]] || return 1
  mkdir "$PIN_ROOT/$key" || return 1
  tag="$prefix:$(openssl rand -hex 16)" || return 1
  refs=$(docker image ls --format '{{.Repository}}:{{.Tag}}' --filter "reference=$tag") || return 1
  test -z "$refs" || return 1
  docker build --iidfile "$PIN_ROOT/$key/iid" -t "$tag" "$@" || return 1
  iid=$(cat "$PIN_ROOT/$key/iid") || return 1
  check_resolved "$tag" "$iid" || return 1
  printf '%s\n' "$iid" > "$PIN_ROOT/$key/iid" || return 1
  printf '%s\n' "$tag" > "$PIN_ROOT/$key/tag" || return 1
  chmod 0400 "$PIN_ROOT/$key/tag" "$PIN_ROOT/$key/iid" || return 1
  chmod 0500 "$PIN_ROOT/$key" || return 1
  check_pin "$key" "$tag" "$iid" || return 1
  export "${key}_TAG=$tag" "${key}_IMAGE_ID=$iid"
}
drop_pin() {
  local tag iid
  tag=$(cat "$PIN_ROOT/$1/tag") || return 1
  iid=$(cat "$PIN_ROOT/$1/iid") || return 1
  check_pin "$1" "$tag" "$iid" || return 1
  docker image rm "$tag"
}
archive_tags() (
  set -euo pipefail
  local op=$1 d=$2 nonce=$3 rev=$4 role file tag actual id recorded list
  [[ "$nonce" =~ ^[0-9a-f]{32}$ && "$rev" =~ ^[0-9a-f]{40}$ ]] || exit 1
  [[ "$d" = "$PIN_ROOT"/kui28.* && -d "$d" && ! -L "$d" ]] || exit 1
  local failed=0
  if [ "$op" = release ]; then archive_tags verify "$d" "$nonce" "$rev" || exit 1; fi
  for role in megaui megaui-db-init megaui-collab; do
    (
      file="$d/$role.tag"
      if [ "$op" = abort ] && [ ! -e "$file" ]; then exit 0; fi
      test -f "$file" && test ! -L "$file" || exit 1
      tag=$(cat "$file") || exit 1
      test "$tag" = "kui28-$role:$nonce" || exit 1
      list=$(docker image ls --no-trunc --filter "reference=$tag" -q) || exit 1
      if [ "$op" = abort ] && [ -z "$list" ]; then exit 0; fi
      [[ "$list" =~ ^sha256:[a-f0-9]{64}$ ]] || exit 1
      actual=$(docker image inspect -f '{{.Id}} {{index .Config.Labels "kui28.owner"}} {{index .Config.Labels "org.opencontainers.image.revision"}} {{index .Config.Labels "ai.gitmega.image.role"}}' "$tag") || exit 1
      test "$actual" = "$list $nonce $rev $role" || exit 1
      if [ "$op" != abort ] || [ -s "$d/$role.id" ]; then
        test -f "$d/$role.id" && test ! -L "$d/$role.id" || exit 1
        recorded=$(cat "$d/$role.id") || exit 1
        test "$recorded" = "$list" || exit 1
      fi
      case "$op" in
        verify) exit 0 ;;
        release|abort)
          docker image rm "$tag" >/dev/null || exit 1
          list=$(docker image ls --no-trunc --filter "reference=$tag" -q) || exit 1
          test -z "$list" || exit 1 ;;
        *) exit 1 ;;
      esac
    ) || failed=1
  done
  exit "$failed"
)
fixture_nonce() {
  local key fresh list kind
  fresh=$(openssl rand -hex 16) || return 1
  [[ "$fresh" =~ ^[a-f0-9]{32}$ ]] || return 1
  key="kui.fixture=$fresh"
  for kind in network; do
    list=$(docker "$kind" ls -q --no-trunc --filter "label=$key") || return 1
    test -z "$list" || return 1
  done
  list=$(docker container ls -aq --no-trunc --filter "label=$key") || return 1
  test -z "$list" || return 1
  echo "$fresh"
}
fixture_cleanup() {
  local nonce=$1 ids id kind actual failed=0
  [[ "$nonce" =~ ^[a-f0-9]{32}$ ]] || return 1
  for kind in container network; do
    if test "$kind" = container; then
      ids=$(docker container ls -aq --no-trunc --filter "label=kui.fixture=$nonce") || return 1
    else
      ids=$(docker network ls -q --no-trunc --filter "label=kui.fixture=$nonce") || return 1
    fi
    for id in $ids; do
      [[ "$id" =~ ^[0-9a-f]{64}$ ]] || return 1
      if test "$kind" = container; then
        actual=$(docker container inspect -f '{{.Id}} {{index .Config.Labels "kui.fixture"}}' "$id") || return 1
        test "$actual" = "$id $nonce" || return 1
        docker rm -fv "$id" >/dev/null || failed=1
      else
        actual=$(docker network inspect -f '{{.Id}} {{index .Labels "kui.fixture"}}' "$id") || return 1
        test "$actual" = "$id $nonce" || return 1
        docker network rm "$id" >/dev/null || failed=1
      fi
    done
  done
  ids=$(docker container ls -aq --no-trunc --filter "label=kui.fixture=$nonce") || return 1
  test -z "$ids" || failed=1
  ids=$(docker network ls -q --no-trunc --filter "label=kui.fixture=$nonce") || return 1
  test -z "$ids" || failed=1
  return "$failed"
}
fixture_start() {
  local image=$1 id actual
  shift
  [[ "$image" =~ ^sha256:[0-9a-f]{64}$ ]] || return 1
  id=$(docker create --label "kui.fixture=$RUN_NONCE" "$@" "$image") || return 1
  [[ "$id" =~ ^[a-f0-9]{64}$ ]] || return 1
  actual=$(docker container inspect -f '{{.Id}} {{.Image}} {{index .Config.Labels "kui.fixture"}}' "$id") || return 1
  test "$actual" = "$id $image $RUN_NONCE" || return 1
  docker start "$id" >/dev/null || return 1
  echo "$id"
}
pin_controls() (
  set -eu
  PIN_ROOT=$(mktemp -d)
  trap 'chmod -R u+w "$PIN_ROOT" && rm -rf "$PIN_ROOT"' EXIT
  docker() {
    case "$1 $2" in
      "image ls") if [ "$mode" = occupied ]; then echo existing; fi ;;
      "build --iidfile") touch "$PIN_ROOT/built"; return 1 ;;
      "image inspect") printf 'sha256:%064d\n' 2 ;;
      *) touch "$PIN_ROOT/unexpected"; return 1 ;;
    esac
  }
  mode=occupied
  if build_pin probe EXISTING .; then exit 1; fi
  test ! -e "$PIN_ROOT/built"
  echo "PASS V18" >&3
  mode=failed
  if build_pin probe FAILED .; then exit 1; fi
  test -e "$PIN_ROOT/built" && test ! -e "$PIN_ROOT/FAILED/tag" || exit 1
  echo "PASS V19" >&3
  printf 'sha256:%064d\n' 1 > "$PIN_ROOT/EXISTING/iid"
  echo probe:existing > "$PIN_ROOT/EXISTING/tag"
  chmod 0400 "$PIN_ROOT/EXISTING/"*
  chmod 0500 "$PIN_ROOT/EXISTING"
  replacement=$(printf 'sha256:%064d' 2)
  if check_pin EXISTING probe:replacement "$replacement"; then exit 1; fi
  echo "PASS V20" >&3
  if check_pin ABSENT probe:replacement "$replacement" 2>/dev/null; then exit 1; fi
  echo "PASS V21" >&3
  mkdir "$PIN_ROOT/MATCHED"
  echo probe:replacement > "$PIN_ROOT/MATCHED/tag"
  echo "$replacement" > "$PIN_ROOT/MATCHED/iid"
  chmod 0400 "$PIN_ROOT/MATCHED/"*
  if check_pin MATCHED probe:replacement "$replacement"; then exit 1; fi
  echo "PASS V22" >&3
  chmod 0500 "$PIN_ROOT/MATCHED"
  check_pin MATCHED probe:replacement "$replacement"
  if check_pin EXISTING probe:existing "$(cat "$PIN_ROOT/EXISTING/iid")"; then exit 1; fi
  echo "PASS V23" >&3
  if drop_pin EXISTING; then exit 1; fi
  echo "PASS V24" >&3
  test ! -e "$PIN_ROOT/unexpected"
)
```

`KUI01` 是临时探针，检查后释放。`KUI16` 的镜像记录在 `KUI-30` 和 `KUI-34` 两次并发验证完成后才可释放。`KUI18` 用于初次探针，`KUI-20` 改变入口点，必须以 `KUI20` 另建并冻结新镜像，重验基线后释放两者。KUI-28 从签名提交重新构建最终交接物，每次在 `$PIN_ROOT` 下新建私有子目录。构建前核验本轮随机临时标签为空并逐角色预登记。保留原始 iidfile、标签、随机值、签名 SHA 及目录路径至 KUI-13 及全部消费者核验结束。交接时在外层独占窗口的 EXIT/中断收尾登记 `archive_tags abort "$KUI28_RECORDS" "$KUI28_NONCE" "$MEGAUI_COMPOSE_BASE_SHA"`，失去现场则以同一组记录恢复。末次消费后先以相同参数执行 `archive_tags verify`，再执行 `archive_tags release` 并记录复扫结果，成功后撤销收尾。中断时仅对已预登记、随机所有权标签和 revision、role 全部相符的对象按标签释放，即使构建未返回 iidfile 也须核验归属。测试第二角色失败、缓存复用、标签漂移和中断，未知对象原样保留并报错。其余带标签构建各自最后一次消费后执行 `drop_pin KEY` 并记录结果。 在实施证据汇总末次消费者说明中记录释放与复扫，归档镜像在 KUI-13 提交后的 VER3 末次身份复核完成后、推送前执行释放与独立复扫。此时本地镜像消费者已全部完成，KRD-17 只核验原始签名与回执。以仓外只读记录保存标签、ID、核验结论、释放结果与复扫结果，KUI-14 同次回填。不得修改冻结树。

### Task KUI-01: `.dockerignore` 递归 `.env*` 排除与构建上下文保密守卫

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** 保留根目录 `.dockerignore` 的递归 `.env*` 排除与两个样本，在规则旁说明 Dockerfile 专用规则的优先级。对 apps/web 与 apps/collab-server 的 Dockerfile.dockerignore 若存在则分别验证等效尾部排除规则，以临时目录模拟不安全的覆盖文件。`tests/guards/dockerignore-env.test.ts` 验证嵌套排除，并在临时 mock checkout 已存在 `.env.local` 与 `apps/web/.env.production` 时，强制 verifier 失败后仍逐字节保留这些本地文件。真实 Docker 探针只复制 `.dockerignore`、两个样本与 synthetic dummy 到 `mktemp -d` 的隔离 context，绝不读取、创建或删除 checkout 内的 env 文件。

**Out of scope:** Inherited；不修改 Dockerfiles 本身或 `apps/web/tests/unit/env-sample.test.ts` 既定测试契约。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 根规则已覆盖子目录，但现有测试只读根规则，尚未约束 Web 与协作服务 Dockerfile 的专属忽略文件 | `.dockerignore:50-53`、`tests/guards/dockerignore-env.test.ts` |

**Acceptance criteria:**

- [x] `.dockerignore` 使用 `**/.env`、`**/.env.local`（或等价 `**/.env*` 家族规则）递归排除根及所有子目录下的敏感 `.env*` 文件
- [x] `.dockerignore` 显式保留根目录样本 `!env.example` 与 `!.env.test.example`
- [x] `apps/web/.env.production` 与 `packages/auth/.env.local` 等嵌套模拟文件在上下文排除校验中被阻断
- [x] 根目录 `env.example` 与 `.env.test.example` 在构建上下文中保持可访问
- [x] 已有守卫测试落点 `tests/guards/dockerignore-env.test.ts` 已接入全量守护运行集合
- [x] 单测证明 mock checkout 既有 env 文件在 verifier 失败后逐字节保持不变
- [x] 守卫拒绝覆盖根规则且放行敏感文件的发布 Dockerfile 专属忽略文件

**Verification:**

- [x] `pnpm vitest run tests/guards/dockerignore-env.test.ts --reporter=verbose`（验证 嵌套 `.env*` 排除与样本保留用例）
- [x] `pnpm vitest run apps/web/tests/unit/env-sample.test.ts --reporter=verbose`
- [x] 执行隔离 Docker 构建上下文探针，断言样本保留、嵌套 dummy 排除且 checkout 文件不被触碰：

```bash
set -euo pipefail
CTX_DIR=$(mktemp -d)
source "$PIN_ROOT/pins.sh"
trap 'rm -rf "$CTX_DIR"; if test -f "$PIN_ROOT/KUI01/tag"; then drop_pin KUI01 || exit 1; fi' EXIT
cp .dockerignore env.example .env.test.example "$CTX_DIR/"
mkdir -p "$CTX_DIR/apps/web" "$CTX_DIR/packages/auth"
printf 'dummy=not-a-secret\n' > "$CTX_DIR/.env.local"
printf 'dummy=not-a-secret\n' > "$CTX_DIR/apps/web/.env.production"
printf 'dummy=not-a-secret\n' > "$CTX_DIR/packages/auth/.env.local"
printf 'FROM busybox:1.37\nCOPY . /ctx\n' > "$CTX_DIR/Dockerfile"
build_pin kui01-context KUI01 -f "$CTX_DIR/Dockerfile" "$CTX_DIR"
check_pin KUI01 "$KUI01_TAG" "$KUI01_IMAGE_ID"
LISTING=$(docker run --rm --entrypoint find "$KUI01_IMAGE_ID" /ctx \( -name '.env*' -o -name 'env.example' \))
grep -Fxq '/ctx/env.example' <<<"$LISTING"
grep -Fxq '/ctx/.env.test.example' <<<"$LISTING"
if grep -Eq '^/ctx/(\.env\.local|apps/web/\.env\.production|packages/auth/\.env\.local)$' <<<"$LISTING"; then
  echo 'FAIL: nested env file entered build context'; exit 1
fi
```

- [x] `pin_controls` 覆盖预占、构建失败、标签漂移与拒清理。 此处第 4 项仅核对夹具准入结果，七条明细单独存放，不计入 KUI-01 的业务编号。V18 至 V24 只在 KUI-16 逐条计数并于该卡重跑。

**Dependencies:** `DEP-KUI-01`

**Deliverables:** Inherited

**Implementation write set:** `.dockerignore`、`tests/guards/dockerignore-env.test.ts`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** .dockerignore, tests/guards/dockerignore-env.test.ts

**Docs and compatibility impact:** `N/A`（`.dockerignore` 本身为内部容器上下文过滤边界，不改变用户配置变量名与文档契约）。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited；消除子目录 `.env.production` / `.env.*.local` 被 `COPY . .` 打入镜像层的泄密风险。

**Performance budget:** Inherited

**Estimated scope:** `S`（1 个生产落点：根 `.dockerignore`；1 个生产配置文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-4: 改动共享测试守卫目录 tests/guards/**`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=.dockerignore 递归 .env* 排除与守卫; recovery=revert; complete=yes; self-contained=yes; AC=7/8; VER=4/8; landing=1; prod-files=1; scope=S; deps=DEP-KUI-01; writeset=序列化首卡; release=REL-KUI-01 plan child; split-from=N/A; exception=N/A`

---

### Task KUI-02: `.github/workflows/docker.yml` 移除环回构建期 WS 地址

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** 移除 [`.github/workflows/docker.yml`](../../.github/workflows/docker.yml#L50) 与 [`#L58`](../../.github/workflows/docker.yml#L58) 中为 `megaui`（`linux/amd64` 与 `linux/arm64`）注入的 `build_args: "NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL=ws://127.0.0.1:7002"`（设为空串 `""`），避免公网部署在未覆盖时向浏览器暴露失效的环回 `127.0.0.1:7002` 地址；同步更新 `docs/configuration.md` 澄清已发布镜像未配置运行时 `MEGA_COLLAB_BROWSER_URL` 时的默认值及与 `../mega2` Compose 栈的对齐说明（镜像多架构 digest 导出校验已拆入 `KUI-15`）。新建 `tests/guards/docker-workflow-contract.test.ts` `(new)` 断言 `docker.yml` 对 `127.0.0.1:7002` / `localhost:7002` build-args 零命中。

**Out of scope:** Inherited；多架构 Digest 导出归 `KUI-15`；`../mega2` Compose 修复归 `../mega2` `KRD-19`/`KRD-28`/`KRD-35`（经 `KRD-36` `DEP-KUI-04` 交接）。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `docker.yml:50,58` 固定传入 `NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL=ws://127.0.0.1:7002`；`apps/web/app/[lang]/layout.tsx:41` 运行时优先读 `MEGA_COLLAB_BROWSER_URL`；`packages/ui/src/content/editor/collab/public-url.ts:14` 在两者皆空时返回 null | `.github/workflows/docker.yml:50,58`、`apps/web/app/[lang]/layout.tsx:41`、`packages/ui/src/content/editor/collab/public-url.ts:14` |

**Acceptance criteria:**

- [x] `.github/workflows/docker.yml` 的 amd64 与 arm64 构建矩阵均已移除 `NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL=ws://127.0.0.1:7002`
- [x] `.github/workflows/` 下对 `127\.0\.0\.1:7002|localhost:7002` 环回 collab 构建参数实现零命中
- [x] `docs/configuration.md` 同步说明生产镜像须通过运行时 `MEGA_COLLAB_BROWSER_URL`（如 `/collab`）注入协作 WS 地址
- [x] `tests/guards/docker-workflow-contract.test.ts` `(new)` 覆盖上述静态契约与零环回回归守卫

**Verification:**

- [x] `pnpm vitest run tests/guards/docker-workflow-contract.test.ts --reporter=verbose`（验证 `(new)` 无环回 `build_args` 守卫）
- [x] 执行三分支 `rg` 守卫验证 `.github/workflows/docker.yml` 中 `127\.0\.0\.1:7002|localhost:7002` 严格返回退出码 `1`

**Dependencies:** `KUI-01`

**Deliverables:** Inherited

**Implementation write set:** `.github/workflows/docker.yml`、`tests/guards/docker-workflow-contract.test.ts`、`docs/configuration.md`、`README.zh.md`、`README.md`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** .github/workflows/docker.yml, tests/guards/docker-workflow-contract.test.ts, docs/configuration.md, README.zh.md, README.md

**Docs and compatibility impact:** 同步 `README.zh.md`、`README.md` 第 117 行发布镜像说明，保留源码运行和自建镜像的构建期选项。更新 [`docs/configuration.md`](../configuration.md) 说明生产镜像已移除 `127.0.0.1:7002` 默认值、`MEGA_COLLAB_BROWSER_URL` 为标准运行时配置面，且须与 `../mega2` `KRD-19`/`KRD-35`（测试栈与根模板）同步生效。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `S`（1 个生产落点：`.github/workflows/`；1 个 CI 工作流文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-1, T-4: 修改跨切面 .github/workflows/** 与共享守卫 tests/guards/**`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=docker.yml 移除环回构建期 WS 地址; recovery=revert; complete=yes; self-contained=yes; AC=4/8; VER=2/8; landing=1; prod-files=1; scope=S; deps=KUI-01; writeset=序列化于 KUI-01; release=REL-KUI-01 plan child; split-from=N/A; exception=N/A`

---

### Task KUI-15: `docker.yml` 三镜像多架构 Digest 与 Metadata 生成

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** **自 `KUI-02` 拆出（此前已拆出 `KUI-25` 契约守卫，`v0.9` 将 `actions/upload-artifact@v4` 步骤与 `docs/configuration.md` `@sha256:` 同步拆入下一卡 `KUI-29` 以闭合 `U8-02`）。** 在 `.github/workflows/docker.yml` 的 `docker` 任务中，为 `megaui`、`megaui-db-init`、`megaui-collab` 3 个镜像核验双架构（`linux/amd64` + `linux/arm64`）、写出恰好 3 个物理行且无内部空白的 `megaui-manifest-digests.txt`，并生成含 `repo`、`workflow`、`ref`、`head_sha`、`run_id`、`run_attempt` 六字段的 `megaui-manifest-metadata.json`。VER 使用多行 `python3 - <<'PY'`（`U7-01`，零 `assert`）。

**Out of scope:** Inherited；环回 build-arg 清理归 `KUI-02`；`actions/upload-artifact@v4` 步骤配置与 `docs/configuration.md` 说明归 `KUI-29`；`tests/guards/docker-workflow-contract.test.ts` 契约测试扩展归 `KUI-25`；`megaui` 自身在本地不推送真 tag 或登录 Docker Hub。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `docker.yml:240-282` 遍历 `images=(megaui megaui-db-init megaui-collab)` 创建 manifest，但未输出标准 `megaui-manifest-digests.txt` / `megaui-manifest-metadata.json` 制品，现有 274–281 行已经逐项排序核对两个 Linux 架构，必须保留其结构化检查 | `.github/workflows/docker.yml:239-282` |

**Acceptance criteria:**

- [x] `docker.yml` 的 `docker` 任务针对 `megaui`、`megaui-db-init`、`megaui-collab` 3 个镜像执行 `imagetools inspect` 平台校验
- [x] `docker.yml` 强制校验每个发布索引均包含 `linux/amd64` 清单（缺失则失败退出）
- [x] `docker.yml` 强制校验每个发布索引均包含 `linux/arm64` 清单（缺失则失败退出）
- [x] `docker.yml` 生成的 `megaui-manifest-digests.txt` 恰好包含 3 个物理行
- [x] `docker.yml` 生成的 `megaui-manifest-digests.txt` 全部 3 行严格匹配 `<registry>/<image>@sha256:[0-9a-f]{64}` 无内部空白格式
- [x] `docker.yml` 生成包含 `repo`、`workflow`、`ref`、`head_sha`、`run_id`、`run_attempt` 六字段的 `megaui-manifest-metadata.json`

**Verification:**

- [x] 验证 `.github/workflows/docker.yml` 的 `docker` 任务包含 `megaui-manifest-metadata.json` 全部 6 字段与三镜像 digest 生成步骤（多行 Python，零 `assert`）：

```bash
set -euo pipefail
python3 - <<'PY'
import pathlib, sys, yaml

d = yaml.safe_load(pathlib.Path(".github/workflows/docker.yml").read_text(encoding="utf-8"))
steps = d["jobs"]["docker"]["steps"]
joined = "\n".join(str(x.get("run", "")) for x in steps)
for tok in (
    "megaui-manifest-metadata.json",
    "megaui-manifest-digests.txt",
    "repo",
    "workflow",
    "ref",
    "head_sha",
    "run_id",
    "run_attempt",
):
    if tok not in joined:
        sys.exit(f"missing token in docker.yml docker job: {tok}")
print("KUI15_METADATA_GENERATION_OK")
PY
```

- [x] 本地运行多行 Python 检查 `.github/workflows/docker.yml` YAML 合法性及三镜像 `imagetools inspect` 双架构摘要校验（零 `assert`）：

```bash
set -euo pipefail
python3 - <<'PY'
import pathlib, sys, yaml

d = yaml.safe_load(pathlib.Path(".github/workflows/docker.yml").read_text(encoding="utf-8"))
s = "".join(str(x.get("run", "")) for x in d["jobs"]["docker"]["steps"])
for tok in ("megaui-manifest-digests.txt", "imagetools inspect", "linux/amd64", "linux/arm64"):
    if tok not in s:
        sys.exit(f"docker.yml digest/imagetools check failed: missing {tok}")
print("KUI15_DIGEST_IMAGETOOLS_OK")
PY
```

**Dependencies:** `KUI-02`

**Deliverables:** Inherited

**Implementation write set:** `.github/workflows/docker.yml`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** .github/workflows/docker.yml

**Docs and compatibility impact:** `N/A`（`actions/upload-artifact` 与 `docs/configuration.md` `@sha256:` 说明由下一卡 `KUI-29` 交付，workflow 守卫测试扩充归 `KUI-25`）。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `S`（1 个落点：`.github/workflows/`；1 个 CI 工作流文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-1: 修改跨切面 .github/workflows/**`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=docker.yml 三镜像多架构 Digest 与 Metadata 生成; recovery=revert; complete=yes; self-contained=yes; AC=6/8; VER=2/8; landing=1; prod-files=1; scope=S; deps=KUI-02; writeset=序列化于 KUI-02; release=REL-KUI-01 plan child; split-from=KUI-02; exception=N/A`

---

### Task KUI-29: `docker.yml` attempt 产物上传与 `@sha256` 部署文档同步

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** **自 `KUI-15` 拆出（`v0.9` 闭环 `U8-02`）。** 在 `.github/workflows/docker.yml` 的 `docker` 任务中添加并配置 `actions/upload-artifact@v4` 上传步骤：使用 `name: megaui-manifest-digests-attempt-${{ github.run_attempt }}`、`retention-days: 90`、`if-no-files-found: error`，且 `path` 同时包含 `megaui-manifest-digests.txt` 与 `megaui-manifest-metadata.json`；同步更新 [`docs/configuration.md`](../configuration.md) 说明 K8s 生产部署引用 `megaui-manifest-digests` 中的 `@sha256:` 不可变摘要。

**Out of scope:** Inherited；digest 与 metadata 文件生成及 `imagetools inspect` 双架构校验归 `KUI-15`；workflow 守卫单测扩展归下一卡 `KUI-25`。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 原 `KUI-15` 在生成 digest/metadata 与校验 `imagetools` 之外同时包含 `actions/upload-artifact@v4` 3 项配置及 `docs/configuration.md` 同步；拆出后单卡 `AC <= 8` 纯单谓词收敛 | `.github/workflows/docker.yml:240-285`、`docs/configuration.md` |

**Acceptance criteria:**

- [x] `.github/workflows/docker.yml` 的 `docker` 任务使用 `actions/upload-artifact@v4` 上传 `megaui-manifest-digests-attempt-${{ github.run_attempt }}`
- [x] 该 `actions/upload-artifact@v4` 步骤配置 `retention-days: 90`
- [x] 该 `actions/upload-artifact@v4` 步骤配置 `if-no-files-found: error`
- [x] 该 `actions/upload-artifact@v4` 步骤的 `path` 清单包含 `megaui-manifest-digests.txt` 与 `megaui-manifest-metadata.json`
- [x] [`docs/configuration.md`](../configuration.md) 同步说明 K8s 生产部署引用 `megaui-manifest-digests` `@sha256:` 摘要

**Verification:**

- [x] 验证 `.github/workflows/docker.yml` 中 `actions/upload-artifact@v4` 上传步骤字段完整性（多行 Python，零 `assert`）：

```bash
set -euo pipefail
python3 - <<'PY'
import pathlib, sys, yaml

d = yaml.safe_load(pathlib.Path(".github/workflows/docker.yml").read_text(encoding="utf-8"))
steps = d["jobs"]["docker"]["steps"]
uploads = [s for s in steps if str(s.get("uses", "")).startswith("actions/upload-artifact@v4")]
matched = None
for s in uploads:
    w = s.get("with") or {}
    if w.get("name") == "megaui-manifest-digests-attempt-${{ github.run_attempt }}":
        matched = w
        break
if not matched:
    sys.exit("missing upload-artifact@v4 step for megaui-manifest-digests-attempt-${{ github.run_attempt }}")
if str(matched.get("retention-days")) != "90":
    sys.exit(f"unexpected retention-days: {matched.get('retention-days')!r}")
if matched.get("if-no-files-found") != "error":
    sys.exit(f"unexpected if-no-files-found: {matched.get('if-no-files-found')!r}")
path_text = str(matched.get("path", ""))
for fname in ("megaui-manifest-digests.txt", "megaui-manifest-metadata.json"):
    if fname not in path_text:
        sys.exit(f"upload-artifact path missing {fname}: {path_text!r}")
print("KUI29_UPLOAD_ARTIFACT_OK")
PY
```

- [x] `rg -n 'megaui-manifest-digests|@sha256:' docs/configuration.md`

**Dependencies:** `KUI-15`

**Deliverables:** Inherited

**Implementation write set:** `.github/workflows/docker.yml`、`docs/configuration.md`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** .github/workflows/docker.yml, docs/configuration.md

**Docs and compatibility impact:** 更新 [`docs/configuration.md`](../configuration.md) 补充 K8s 生产部署推荐引用 `megaui-manifest-digests` 中的 `@sha256:` 不可变镜像摘要；workflow 守卫测试扩充归下一卡 `KUI-25`。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited

**Performance budget:** Inherited

**Estimated scope:** `S`（1 个落点：`.github/workflows/`；1 个 CI 工作流文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-1: 修改跨切面 .github/workflows/**`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=docker.yml attempt 产物上传与 @sha256 部署文档同步; recovery=revert; complete=yes; self-contained=yes; AC=5/8; VER=2/8; landing=1; prod-files=1; scope=S; deps=KUI-15; writeset=序列化于 KUI-15; release=REL-KUI-01 plan child; split-from=KUI-15; exception=N/A`

---

### Task KUI-25: `docker-workflow-contract.test.ts` 三镜像 Digest 与负控制守卫

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** **自 `KUI-15` 拆出（G-01 / G-03 单谓词拆分）。** 扩展 `tests/guards/docker-workflow-contract.test.ts`（沿用 `KUI-02` 创建的静态契约文件），新增 7 项独立原子守卫用例：三镜像 digest 导出正控、`attempt-scoped` artifact 名称与完整 6 字段 metadata 校验、错误 registry namespace 拒绝、额外意外 digest 行拒绝、`stale-attempt` 元数据拒绝与单行多 digest 引用拒绝，保障多架构摘要契约在后续维护中零退化。

**Out of scope:** Inherited；工作流改动归 `KUI-15` 与 `KUI-29`，`docs/configuration.md` 改动归 `KUI-29`；本卡仅增补 `tests/guards/` 测试守卫，无生产代码改动。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `KUI-15` 原卡把 `docker.yml` 实现与 `tests/guards/docker-workflow-contract.test.ts` 多项负控合并；拆分后单卡聚焦且全 AC 无复合谓词 | `.github/workflows/docker.yml:239-282` |

**Acceptance criteria:**

- [x] `tests/guards/docker-workflow-contract.test.ts` 验证 `megaui-manifest-digests.txt` 三镜像 digest 导出正控逻辑
- [x] `tests/guards/docker-workflow-contract.test.ts` 校验 `megaui-manifest-digests-attempt-${{ github.run_attempt }}` 与 metadata 全部六字段
- [x] `tests/guards/docker-workflow-contract.test.ts` 拒绝非目标 registry namespace 的 digest 行
- [x] `tests/guards/docker-workflow-contract.test.ts` 拒绝包含额外意外行的 digest 输出
- [x] `tests/guards/docker-workflow-contract.test.ts` 拒绝 `run_attempt` 不匹配的 `stale-attempt` 元数据
- [x] `tests/guards/docker-workflow-contract.test.ts` 拒绝单行出现多个 `@sha256:` 引用的伪造 digest 输入
- [x] 现行平台结构化判定对缺失架构、重复架构及残缺索引的变异集全部返回失败。

**Verification:**

- [x] `pnpm vitest run tests/guards/docker-workflow-contract.test.ts --reporter=verbose`（验证三镜像 digest/metadata/负控制全部守卫通过） 从真实 workflow 提取 jq 表达式对完整索引正例与三类变异执行，禁止用关键词存在代替行为验证。

**Dependencies:** `KUI-29`

**Deliverables:** Inherited

**Implementation write set:** `tests/guards/docker-workflow-contract.test.ts`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** tests/guards/docker-workflow-contract.test.ts

**Docs and compatibility impact:** `N/A`（仅新增静态工作流守卫用例）。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 阻断误签或错误命名空间镜像摘要流入发布阶段。

**Performance budget:** 单测毫秒级静态解析执行。

**Estimated scope:** `S`（0 个生产落点，`tests/guards/` 纯测试卡；0 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-4: 改动共享测试守卫目录 tests/guards/**`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=docker-workflow-contract.test.ts 三镜像 Digest 与负控守卫; recovery=revert; complete=yes; self-contained=yes; AC=7/8; VER=1/8; landing=0; prod-files=0; scope=S; deps=KUI-29; writeset=序列化于 KUI-29; release=REL-KUI-01 plan child; split-from=KUI-15; exception=N/A`

---

### Task KUI-03: `packages/database/src/migrate-locked.ts` 冷库建库串行化与目标库加锁迁移入口

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** 新建 `packages/database/src/migrate-locked.ts` `(new)` 并新增 `db:migrate:locked` 脚本，保留原 `db:migrate`（`v0.12` 闭环 `U11-04` 与 `N-C`/`N-D`）。连接前强制校验非空目标库名 `targetDb`（拒绝包含空字符 `\0` 或 UTF-8 字节长 `> 63` 的非法名称），并从 DSN 查询参数 `application_name`（回退 `process.env.PGAPPNAME`）向 admin 与目标 `pg.Client` 透传连接身份。当 `DATABASE_ADMIN_URL` 已配置或目标数据库不存在时，连接 maintenance DB `postgres`，一律使用参数化 `$1` 查询 `SELECT 1 FROM pg_database WHERE datname = $1` 与 `SELECT pg_advisory_lock(730194, hashtext($1) & 2147483647)` / `pg_advisory_unlock(...)` 在锁内幂等创建目标库，其中 `CREATE DATABASE` 强制通过 `client.escapeIdentifier(targetDb)` 转义标识符（禁止直接拼接 SQL 字符串）。锁获取前设置默认 `60s` 的 `lock_timeout`（支持 `MEGAUI_MIGRATE_LOCK_TIMEOUT_MS`，校验下限 `>= 30000` 毫秒防止短超时误杀 `30s` 并发栅栏），获取锁后立即 `RESET lock_timeout`。并发 `CREATE DATABASE` 返回 `42P04` 或 `23505` 时按安全竞争结果处理，随后重新连接目标库验证可用性，释放 maintenance 锁并关闭 admin 连接。随后以单条 pinned `pg.Client` 连接目标库，依次执行 `SET lock_timeout`、参数化 `pg_advisory_lock(730194, hashtext($1) & 2147483647)` 与 `RESET lock_timeout`，确认重置发生在任何 Drizzle DDL 之前，再执行 `migrate()`。目标连接在 `finally` 中解锁并关闭；一次性信号处理器负责有界清理。测试必须覆盖两个完整并发进程从目标库不存在的状态启动、含嵌入式双引号与连字符需转义标识符的目标库（`megaui-kui03-"q"`，`DATABASE_URL` 经 `%22` URL 编码传递）创建与校验、持锁者 `SIGKILL` 后恢复、`application_name` 透传和 DSN 脱敏。 显式提供管理 DSN 时一律先进入管理阶段，包括已有目标库。管理连接限制 10 秒，失败在 stderr 只写固定诊断 `migration_admin_connect_failed` 加一个 LF，stdout 为空， 后退出 1，不打印驱动异常或连接内容，不尝试目标库。 运行时依赖限于既有 pg 与 drizzle-orm，最终依赖清单的独立审计归 KUI-12 表面 ②。

**Out of scope:** Inherited；不修改已有 `.sql` 迁移历史文件或 `drizzle-kit`；`apps/web/Dockerfile` 改写归 `KUI-16`。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `packages/database/package.json:16` 仅有 `"db:migrate": "drizzle-kit migrate"`（`drizzle-kit` 位于 `devDependencies`），缺生产并发锁跑批器；`test-support/isolated-pg.ts:17-18` 已证明 `drizzle-orm/node-postgres/migrator` 可独立完成迁移 | `packages/database/package.json:16-26`、`packages/database/src/test-support/isolated-pg.ts:17-18` |

**Acceptance criteria:**


- [x] 缺失或空白 `DATABASE_URL` 时进程以脱敏错误 fail-closed 退出
- [x] maintenance-DB 持有 `pg_advisory_lock(730194, hashtext($1) & 2147483647)` 后立即执行 `RESET lock_timeout`
- [x] 目标库创建幂等处理 `42P04`/`23505` 竞争结果
- [x] 建库流程在释放 maintenance 连接前重新验证目标库连通性
- [x] 目标库 pinned `pg.Client` 在 Drizzle DDL 前执行 `RESET lock_timeout`
- [x] 目标连接的 `finally` 路径调用 `client.end()`
- [x] 并发冷库初始化的完整 `migrate-locked.ts` 进程 A 退出码为 0。
- [x] 同轮完整进程 B 退出码为 0。

**Verification:**

- [x] `CI=true pnpm vitest run packages/database/src/migrate-locked.integration.test.ts --reporter=verbose`（验证 `(new)` 两个完整进程冷库并发、参数化 `$1` 与 `escapeIdentifier` 引号/连字符库名 `megaui-kui03-"q"`［`%22` 编码］夹具、重复建库错误处理、`>=30s` 超时与锁后 `RESET`、`application_name` 透传、持锁强杀恢复与 DSN 脱敏） 同一整文件套件须在已有库核对 `explicit-admin` 阶段诊断，同时用跳过管理阶段的变异体证明该路径不会被接受。
- [x] `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose`
- [x] `pnpm vitest run packages/database/src/exports.test.ts --reporter=verbose`
- [x] 验证 `packages/database/package.json` 的 `db:migrate` 与 `db:migrate:locked` 脚本定义（`U7-01` 多行 Python）：

```bash
set -euo pipefail
python3 - <<'PY'
import json, pathlib, sys

s = json.loads(pathlib.Path("packages/database/package.json").read_text(encoding="utf-8"))["scripts"]
if s.get("db:migrate") != "drizzle-kit migrate" or "migrate-locked.ts" not in str(s.get("db:migrate:locked", "")):
    sys.exit("package.json migrate scripts mismatch")
print("KUI03_SCRIPTS_OK")
PY
```



**Dependencies:** `KUI-25`

**Deliverables:** Inherited

**Implementation write set:** `packages/database/src/migrate-locked.ts`、`packages/database/src/migrate-locked.integration.test.ts`、`packages/database/package.json`、`packages/database/README.md`、`env.example`、`docs/configuration.md`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** packages/database/src/migrate-locked.ts, packages/database/src/migrate-locked.integration.test.ts, packages/database/package.json

**Docs and compatibility impact:** 同步 `packages/database/README.md` 脚本表、`docs/configuration.md` 与 `env.example`，说明 `db:migrate:locked` 和 `MEGAUI_MIGRATE_LOCK_TIMEOUT_MS` 的用法、缺省值与超时退出，保留原迁移入口。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited；新迁移文件本身不变，仅可按单个提交撤销运行入口。

**Security and privacy:** Inherited；确保错误路径零口令/DSN 泄露。

**Performance budget:** Inherited；迁移期额外 PG Advisory Lock 往返开销 `< 5ms`。

**Estimated scope:** `M`（1 个落点：`packages/database/src`；2 个生产文件，包含 maintenance 与目标库两阶段连接协议）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-1: env.example`，全量 `CMD-05` 必跑并在推进表登记。

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=migrate-locked.ts 冷库建库与目标库加锁迁移; recovery=revert; complete=yes; self-contained=yes; AC=8/8; VER=4/8; landing=1; prod-files=2; scope=M; deps=KUI-25; writeset=序列化于 KUI-25; release=REL-KUI-01 plan child; split-from=N/A; exception=N/A`

---

### Task KUI-16: `apps/web/Dockerfile` `db-init` 阶段非 Root UID `1001`、离线 Corepack 与 admin DSN 负控

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** **自 `KUI-03` 拆出（`v0.9` 将双并发冷库 `megaui-db-init` 容器实测拆入下一卡 `KUI-30` 以闭合 `U8-02`，并按 `U8-03` 加固显式 `docker inspect` 失败即停）。** 改造 `apps/web/Dockerfile` 的 `db-init` 阶段：设置全局可读 `COREPACK_HOME=/usr/local/share/corepack`，删除动态 `pnpm add`，切换 `USER 1001:1001`，默认执行 `node --import tsx /app/packages/database/src/migrate-locked.ts`；本地验证镜像 UID `1001`、离线 `drizzle-kit --version` 与不可达 maintenance DB 负控制（含 `U8-03` `docker network inspect` 显式错误码与 `No such|not found` 校验）。

**Out of scope:** Inherited；加锁跑批实现归 `KUI-03`；双并发 `megaui-db-init` 冷库容器退出状态与迁移计数实测归下一卡 `KUI-30`；`../mega2` 根与测试 Compose 更新由 `../mega2` `KRD-19`/`KRD-28` 承接。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `apps/web/Dockerfile:59-72` `db-init` 以 root 运行并执行 `pnpm add -Dw drizzle-kit@0.31.11`；`base` 阶段将 corepack 缓存在 `/root`，UID `1001` 无法读取（`U-P2-6`）；原 VER 静默吞错 `! docker network inspect`（`U8-03`） | `apps/web/Dockerfile:1-90` |

**Acceptance criteria:**

- [x] A01 `apps/web/Dockerfile` 删除 `pnpm add -Dw drizzle-kit@0.31.11` 动态装包步骤
- [x] A02 `apps/web/Dockerfile` 设置全局可读 `ENV COREPACK_HOME=/usr/local/share/corepack`
- [x] A03 `apps/web/Dockerfile` `db-init` 阶段配置 `USER 1001:1001`
- [x] A04 构建产物 `KUI16_IMAGE_ID` 执行 `id -u` 输出为 `1001`
- [x] A05 `apps/web/Dockerfile` `db-init` 默认 `CMD` 为 `["node", "--import", "tsx", "/app/packages/database/src/migrate-locked.ts"]`
- [x] A06 目标库已经初始化且可达时，同一候选仅将显式管理 DSN 改为不可达必须产生指定的管理阶段失败。
- [x] A07 失败尝试没有目标库迁移副作用。
- [x] A08 输出不含 DSN 或凭据。

**Verification:**

- [x] V01 `build_pin megaui-db-init KUI16 -f apps/web/Dockerfile --target db-init .`
- [x] V02 `test "$(docker run --rm --entrypoint id "$KUI16_IMAGE_ID" -u)" = "1001"`
- [x] V03 `docker image inspect --format '{{.Config.User}}' "$KUI16_IMAGE_ID" | grep -Fxq '1001:1001'`
- [x] V04 `docker image inspect --format '{{json .Config.Cmd}}' "$KUI16_IMAGE_ID" | jq -e '. == ["node","--import","tsx","/app/packages/database/src/migrate-locked.ts"]'`
- [x] V05 `docker run --rm --network none --entrypoint sh "$KUI16_IMAGE_ID" -ec 'test "$COREPACK_HOME" = /usr/local/share/corepack'`
- [x] V06 `docker run --rm --network none --entrypoint sh "$KUI16_IMAGE_ID" -ec 'test -r "$COREPACK_HOME"'`
- [x] V07 `python3 -c 'import re,sys,pathlib;sys.exit(bool(re.search(r"pnpm\s+add\s+-Dw\s+drizzle-kit@",pathlib.Path("apps/web/Dockerfile").read_text())))'`
- [x] V08 DB16 第一次 `invoke "$admin" 180` 退出 0。
- [x] V09 DB16 第二次 `invoke "$admin" 180` 退出 0。
- [x] V10 DB16 正常重跑不能命中 `require_failure`。
- [x] V11 DB16 负控前目标库 `SELECT 1` 返回 1。
- [x] V12 DB16 显式不可达管理地址时 `test "$rc" = 1`。

`DB16` 共用入口

```bash
set -euo pipefail
assert_docker_absent() {
  local kind="$1" name="$2" out rc
  set +e
  out=$(docker "$kind" inspect "$name" 2>&1)
  rc=$?
  set -e
  if [ "$rc" -eq 0 ]; then
    echo "FAIL: pre-existing ${kind} ${name}" >&2
    exit 1
  fi
  if grep -Eiq 'Cannot connect to the Docker daemon|Is the docker daemon running|dial unix|connection refused|permission denied|error during connect' <<<"$out"; then
    echo "FAIL: docker transport/daemon error inspecting ${kind} ${name} (rc=${rc}): ${out}" >&2
    exit 1
  fi
  if ! grep -Eiq "(No such ${kind}|${kind} .* not found|Error: No such object:)" <<<"$out"; then
    echo "FAIL: unexpected docker ${kind} inspect error for ${name} (rc=${rc}): ${out}" >&2
    exit 1
  fi
}
RUN_ID=$(openssl rand -hex 16)
NET_NAME="kui16-negative-net-$RUN_ID"
NET_ID=""
out=""
RUN_NONCE=$(fixture_nonce)

cleanup() {
  local rc=$?
  trap - EXIT
  trap '' INT TERM HUP
  fixture_cleanup "$RUN_NONCE" || rc=1
  if test -n "$out"; then rm -rf "$out" || rc=1; fi
  exit "$rc"







}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP
out=$(mktemp -d)
printf 'migration_admin_connect_failed\n' > "$out/expected"
assert_docker_absent network "$NET_NAME"
NET_ID=$(docker network create --label "kui.fixture=$RUN_NONCE" --internal "$NET_NAME")
test -n "$NET_ID"
args=(--network "$NET_ID" --label "kui16.run=$RUN_ID")
pg=$(docker run -d --label "kui.fixture=$RUN_NONCE" "${args[@]}" --network-alias pg --mount type=tmpfs,destination=/var/lib/postgresql/data -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine -c log_connections=on)
for _ in $(seq 1 45); do
  if docker exec "$pg" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep 1
done
docker exec "$pg" pg_isready -h 127.0.0.1 -U postgres
app="kui16_target_$RUN_ID"
target="postgresql://postgres@pg:5432/megaui_kui16?application_name=$app"
admin=postgresql://postgres@pg:5432/postgres
invoke() {
  check_pin KUI16 "$KUI16_TAG" "$KUI16_IMAGE_ID"
  job=$(fixture_start "$KUI16_IMAGE_ID" "${args[@]}" -e PGAPPNAME="$app" -e DATABASE_URL="$target" -e DATABASE_ADMIN_URL="$1")
  test "$(docker inspect -f '{{.Image}}' "$job")" = "$KUI16_IMAGE_ID"
  rc=$(timeout "$2" docker wait "$job")
  test "$(docker inspect -f '{{.State.OOMKilled}}' "$job")" = false
  docker logs "$job" >"$out/stdout" 2>"$out/stderr"
}
state() {
  docker exec "$pg" pg_dump -U postgres --no-owner --no-comments megaui_kui16 | sed -E '/^\\(un)?restrict /d' | shasum -a 256
}
require_failure() {
  test "$1" = 1 || return 1
  echo "PASS V12" >&3 || return 1
  test ! -s "$out/stdout" || return 1
  echo "PASS V14" >&3 || return 1
  cmp -s "$out/expected" "$out/stderr" || return 1
  echo "PASS V15" >&3
}
invoke "$admin" 180
test "$rc" = 0
invoke "$admin" 180
test "$rc" = 0
# Same initialized target and image. Ignoring the admin DSN would reproduce this success.
if require_failure "$rc"; then exit 1; fi
test "$(docker exec "$pg" psql -h pg -U postgres -d megaui_kui16 -XAtc 'SELECT 1')" = 1
prior=$(state)
authorized="connection authorized: user=postgres database=megaui_kui16 application_name=$app"
docker logs "$pg" >"$out/before" 2>&1
positive=$(grep -Fc "$authorized" "$out/before")
test "$positive" -ge 2
invoke postgresql://postgres@pg:1/postgres 30
require_failure "$rc"
test "$prior" = "$(state)"
docker logs "$pg" >"$out/after" 2>&1
after=$(grep -Fc "$authorized" "$out/after")
test "$after" -eq "$positive"
echo KUI16_NEGATIVE_ADMIN_DSN_OK























```

- [x] V13 上述同轮 `prior` 与后置逻辑备份摘要相同。
- [x] V14 DB16 `test ! -s "$out/stdout"` 确认标准输出为空。
- [x] V15 DB16 `cmp -s "$out/expected" "$out/stderr"` 确认标准错误逐字节仅含固定阶段诊断。
- [x] V16 DB16 两次正控的 PG17 同名授权连接日志计数至少为 2。
- [x] V17 DB16 负控后 PG17 同名授权连接日志计数不增加。
- [x] V18 `pin_controls`：预占标签阻断构建。
- [x] V19 `pin_controls`：构建失败不签发 tag 文件。
- [x] V20 `pin_controls`：替换 tag/ID 被拒绝。
- [x] V21 `pin_controls`：缺失记录被拒绝。
- [x] V22 `pin_controls`：记录权限漂移被拒绝。
- [x] V23 `pin_controls`：实际镜像漂移被拒绝。
- [x] V24 `pin_controls`：拒绝删除已漂移的镜像。
- [x] V25 `docker run --rm --network none --entrypoint sh "$KUI16_IMAGE_ID" -c 'pnpm --filter @megaui/database exec drizzle-kit --version'`

**判据规范（非计数正文）:**

`EX-01` 对应 `DB16`、`pin_controls`。下列编号分别引用本卡上方同号验收条件和验证命令。标有共用入口的项目按对应脚本内的版本、情景和断言分别判定，保留同一次运行的逐项结果。其余项目使用同号命令。禁止用脚本总体退出码代替单项结果。 执行前按下表建立仓外逐项副本，在共用脚本内每个成功断言之后插入 `printf "PASS Vnn\n" >&3`（循环按版本与场景换为本表对应编号，已有同号输出不重复）。复用断言须分别记录各判据，保留原命令及失败传播，不开启 xtrace。用 `bash -euo pipefail runner.sh 3>checks`，收集器只接收同卡固定编号行，按编号排序与本表全部 V 编号逐行 cmp，缺失、重复、意外编号或任一入口失败均拒绝。

- AC　`A01`、`A02`、`A03`、`A04`、`A05`、`A06`、`A07`、`A08`
- VER　`V01`、`V02`、`V03`、`V04`、`V05`、`V06`、`V07`、`V08`、`V09`、`V10`
- VER　`V11`、`V12`、`V13`、`V14`、`V15`、`V16`、`V17`、`V18`、`V19`、`V20`
- VER　`V21`、`V22`、`V23`、`V24`、`V25`

**Dependencies:** `KUI-03`

**Deliverables:** Inherited

**Implementation write set:** `apps/web/Dockerfile`、`docs/configuration.md`、`docs/implementation/document-page-features.md`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** apps/web/Dockerfile, docs/configuration.md

**Docs and compatibility impact:** 更新 [`docs/configuration.md`](../configuration.md) 说明 `megaui-db-init` 镜像已切换 UID `1001` 与加锁默认入口，并登记 Compose 兼容要求关联至 `../mega2` `KRD-19`/`KRD-28`。 同步 `docs/implementation/document-page-features.md` 的初始化镜像入口。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited；遵循 `ER-14` 及时销毁临时验证容器与私有测试镜像，无真实密钥写入镜像环境变量。

**Performance budget:** Inherited；消除容器启动在线装包耗时与网络依赖。

**Estimated scope:** `S`（1 个落点：`apps/web` Dockerfile；1 个生产/构建文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `none`（仅修改 `apps/web/Dockerfile` 、`docs/configuration.md` 与 `docs/implementation/document-page-features.md`，未触及 `T-1..T-4` 表面）

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=db-init 非 root 镜像、离线 Corepack 与 admin DSN 负控; recovery=revert; complete=yes; self-contained=yes; AC=8/8; VER=25/8@EX-01; landing=1; prod-files=1; scope=S; deps=KUI-03; writeset=序列化于 KUI-03; release=REL-KUI-01 plan child; split-from=KUI-03; exception=EX-01`

---

### Task KUI-30: `megaui-db-init` 双并发冷库初始化退出码、无 OOM、迁移计数与运行重叠

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** **自 `KUI-16` 拆出（`v0.12` 按 `U11-05` 将锁归属/tmpfs/清理后发布拆入 `KUI-34`，并将 `U11-02` 升级为 `pg_locks JOIN pg_stat_activity` + `pg_blocking_pids` 分别验证互异 `application_name`）。** 针对 `KUI-16` 构建的 `KUI16_IMAGE_ID` 镜像执行单次共享双并发完整冷库容器实测（`7 AC / 8 VER`，仅验证并发启动与迁移业务状态；maintenance 锁身份归属、PG17 tmpfs 无匿名卷与清理后原子发布见独立子卡 `KUI-34`）：VER1 校验 `${KUI30_RUN_ID:?}` 匹配 `^[A-Za-z0-9_-]{1,40}$`、前删旧 `${KUI30_OBS:?}`、`PG17 tmpfs`、FIFO `psql`（`-e PGAPPNAME="kui30-barrier-${RUN_ID}"`）持有 `(730194, hashtext('megaui_kui30') & 2147483647)` 后同时拉起带互异 `application_name` 参数的 `INIT_A` 与 `INIT_B`，由单条 `WITH ... AS MATERIALIZED` 事务快照 SQL 同时确认 `DB_CNT == 0`、`HOLD_CNT == 1`、`WAIT_A_CNT >= 1`、`WAIT_B_CNT >= 1` 且 `DISTINCT_WAIT_PIDS >= 2`（拒绝先停 A 后起 B 假并发，`U12-03`）后放行并核验生命周期区间重叠（`interval_overlap == true`），仅在三类资源 `inv_nonempty_or_err` 清零后原子发布 `${KUI30_OBS:?}`；VER2..VER8 共消费同一 `${KUI30_OBS:?}` 分别断言 `exit_a == 0`、`exit_b == 0`、`oom_a == false`、`oom_b == false`、`applied_count == journal_count >= 39`、`init_a_id != init_b_id` 与 `interval_overlap == true`。

**Out of scope:** Inherited；`apps/web/Dockerfile` `db-init` 改造与 admin DSN 负控归 `KUI-16`；维护锁双初始化器归属、tmpfs 零卷与清理前删/后发布负控归独立子卡 `KUI-34`；`apps/collab-server` 改造归 `KUI-04`。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| R10 `U10-02` 指出异步启动两个 `db-init` 不能排除假并发；R11 `U11-02`/`U11-05` 指出需区分 `INIT_A`/`INIT_B` 身份归属并拆出独立卡以保持 `AC <= 8` | `apps/web/Dockerfile`、`packages/database/src/migrate-locked.ts` |

**Acceptance criteria:**

- [x] 并发冷库初始化容器 `INIT_A` 退出码严格为 `0`（基于同一双并发共享观测）
- [x] 并发冷库初始化容器 `INIT_B` 退出码严格为 `0`（基于同一双并发共享观测）
- [x] 并发冷库初始化容器 `INIT_A` 未触发内存溢出（`OOMKilled == false`）
- [x] 并发冷库初始化容器 `INIT_B` 未触发内存溢出（`OOMKilled == false`）
- [x] 并发初始化完成后的 `drizzle.__drizzle_migrations` 记录数等于 `_journal.json` 条目总数（`>= 39`）
- [x] 并发冷库初始化启动两个互异初始化容器实例（`init_a_id != init_b_id`）
- [x] `INIT_A` 与 `INIT_B` 容器生命周期时间区间严格重叠（`interval_overlap == true`）

**Verification:**

- [x] 运行单次共享双并发冷库初始化夹具，前删旧观测、`assert_docker_absent`、PG17 tmpfs、FIFO `psql`（`BARRIER_PG_PID`）与互异 `application_name` + `pg_blocking_pids` 阻断确认后放行重叠，并在三类盘点归零后原子发布 `${KUI30_OBS:?}`：

```bash
set -euo pipefail
: "${KUI30_OBS:?set KUI30_OBS to a writable temp path before running VER1..VER8}"
: "${KUI30_RUN_ID:?set KUI30_RUN_ID to a unique run ID before running VER1..VER8}"
if ! printf '%s' "$KUI30_RUN_ID" | grep -Eq '^[A-Za-z0-9_-]{1,40}$'; then
  echo "FAIL: KUI30_RUN_ID must match ^[A-Za-z0-9_-]{1,40}$ (PG 63-byte application_name limit)" >&2
  exit 1
fi
rm -f -- "$KUI30_OBS"
assert_docker_absent() {
  local kind="$1" name="$2" out rc
  set +e
  out=$(docker "$kind" inspect "$name" 2>&1)
  rc=$?
  set -e
  if [ "$rc" -eq 0 ]; then
    echo "FAIL: pre-existing ${kind} ${name}" >&2
    exit 1
  fi
  if grep -Eiq 'Cannot connect to the Docker daemon|Is the docker daemon running|dial unix|connection refused|permission denied|error during connect' <<<"$out"; then
    echo "FAIL: docker transport/daemon error inspecting ${kind} ${name} (rc=${rc}): ${out}" >&2
    exit 1
  fi
  if ! grep -Eiq "(No such ${kind}|${kind} .* not found|Error: No such object:)" <<<"$out"; then
    echo "FAIL: unexpected docker ${kind} inspect error for ${name} (rc=${rc}): ${out}" >&2
    exit 1
  fi
}
inv_nonempty_or_err() {
  local out rc
  set +e
  out=$("$@" 2>&1)
  rc=$?
  set -e
  if [ "$rc" -ne 0 ] || [ -n "$out" ]; then
    return 0
  fi
  return 1
}
RUN_ID="$KUI30_RUN_ID"
NET_NAME="kui30-shared-net-${RUN_ID}"
PG_NAME="kui30-shared-pg-${RUN_ID}"
APP_BARRIER="kui30-barrier-${RUN_ID}"
APP_A="kui30-init-a-${RUN_ID}"
APP_B="kui30-init-b-${RUN_ID}"
RUN_NONCE=$(fixture_nonce)
WORKDIR="" STAGE_OBS=""



NET_ID=""
PG_ID=""
INIT_A=""
INIT_B=""
BARRIER_PID=""
BARRIER_PG_PID=""
BARRIER_FD_OPEN=0
cleanup() {
  local orig_rc=$?
  trap - EXIT
  trap '' INT TERM HUP
  local clean_rc=0
  if [ "${BARRIER_FD_OPEN:-0}" -eq 1 ]; then
    exec 3>&- || true
    BARRIER_FD_OPEN=0
  fi
  if [ -n "${BARRIER_PID:-}" ]; then
    kill "$BARRIER_PID" >/dev/null 2>&1 || true
    wait "$BARRIER_PID" >/dev/null 2>&1 || true
  fi
  fixture_cleanup "$RUN_NONCE" || clean_rc=1



  if inv_nonempty_or_err docker container ls -aq --filter "label=kui30.run=${RUN_ID}" \
     || inv_nonempty_or_err docker network ls -q --filter "label=kui30.run=${RUN_ID}" \
     || inv_nonempty_or_err docker volume ls -q --filter "label=kui30.run=${RUN_ID}"; then
    echo "FAIL: leftover KUI-30 test resources or inventory failure" >&2
    clean_rc=1
  fi
  if [ "$orig_rc" -eq 0 ] && [ "$clean_rc" -eq 0 ] && [ -f "${STAGE_OBS:-}" ]; then
    if ! python3 - "$STAGE_OBS" "$KUI30_OBS" "$WORKDIR" <<'PY'
import json, os, pathlib, shutil, sys, tempfile
src, dst, workdir = map(pathlib.Path, sys.argv[1:])
data = json.loads(src.read_text(encoding="utf-8"))
data["cleanup_ok"] = True
with tempfile.NamedTemporaryFile(mode="w", dir=dst.parent, delete=False, encoding="utf-8") as f:
    tmp = pathlib.Path(f.name)
    try:
        json.dump(data, f, indent=2)
        f.close()
        shutil.rmtree(workdir)
        os.replace(tmp, dst)
    finally:
        tmp.unlink(missing_ok=True)
PY
    then
      clean_rc=1
    fi
  else
    clean_rc=1
  fi
  if [ "$clean_rc" -ne 0 ]; then
    rm -f -- "$KUI30_OBS" || clean_rc=1
    if [ -n "$WORKDIR" ]; then rm -rf "$WORKDIR" || clean_rc=1; fi
  fi
  if [ "$orig_rc" -ne 0 ]; then exit "$orig_rc"; fi
  if [ "$clean_rc" -ne 0 ]; then exit "$clean_rc"; fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP
WORKDIR="$(mktemp -d)"
STAGE_OBS="${WORKDIR}/obs.stage.json"
BARRIER_FIFO="${WORKDIR}/barrier.fifo"
BARRIER_LOG="${WORKDIR}/barrier.log"
assert_docker_absent network "$NET_NAME"
NET_ID=$(docker network create --label "kui.fixture=$RUN_NONCE" --label "kui30.run=${RUN_ID}" "$NET_NAME")
test -n "$NET_ID"
assert_docker_absent container "$PG_NAME"
PG_ID=$(docker run -d --label "kui.fixture=$RUN_NONCE" --name "$PG_NAME" --label "kui30.run=${RUN_ID}" --network "$NET_ID" --network-alias pg --mount type=tmpfs,destination=/var/lib/postgresql/data -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine)
test -n "$PG_ID"
PG_MOUNTS_JSON=$(docker inspect -f '{{json .Mounts}}' "$PG_ID")
PG_HAS_ANON_VOL=$(python3 - "$PG_MOUNTS_JSON" <<'PY'
import json, sys
mounts = json.loads(sys.argv[1] or "[]")
if not any(m.get("Type") == "tmpfs" and m.get("Destination") == "/var/lib/postgresql/data" for m in mounts):
    sys.exit("PG container missing tmpfs mount on /var/lib/postgresql/data: " + repr(mounts))
if any(m.get("Type") == "volume" for m in mounts):
    sys.exit("PG container unexpectedly attached volume mount: " + repr(mounts))
print("false")
PY
)
test "$PG_HAS_ANON_VOL" = "false"
PG_TMPFS_OK="true"
READY=0
for _ in $(seq 1 30); do
  if docker exec "$PG_ID" pg_isready -h 127.0.0.1 -p 5432 -U postgres -d postgres >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 1
done
test "$READY" -eq 1
mkfifo "$BARRIER_FIFO"
docker exec -i -e PGAPPNAME="$APP_BARRIER" "$PG_ID" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -Atq <"$BARRIER_FIFO" >"$BARRIER_LOG" 2>&1 &
BARRIER_PID=$!
exec 3>"$BARRIER_FIFO"
BARRIER_FD_OPEN=1
printf "SELECT pg_advisory_lock(730194, hashtext('megaui_kui30') & 2147483647);
SELECT 'BARRIER_LOCKED:' || pg_backend_pid();
" >&3
BARRIER_LOCKED=0
for _ in $(seq 1 75); do
  BARRIER_LINE=$(grep -Ex 'BARRIER_LOCKED:[0-9]+' "$BARRIER_LOG" 2>/dev/null | head -n1 || true)
  if [ -n "$BARRIER_LINE" ]; then
    BARRIER_PG_PID="${BARRIER_LINE#BARRIER_LOCKED:}"
    if printf '%s' "$BARRIER_PG_PID" | grep -Eq '^[1-9][0-9]*$'; then
      BARRIER_LOCKED=1
      break
    fi
  fi
  python3 -c 'import time; time.sleep(0.2)'
done
test "$BARRIER_LOCKED" -eq 1
DB_URL_A="postgresql://postgres@pg:5432/megaui_kui30?application_name=${APP_A}"
ADMIN_URL_A="postgresql://postgres@pg:5432/postgres?application_name=${APP_A}"
DB_URL_B="postgresql://postgres@pg:5432/megaui_kui30?application_name=${APP_B}"
ADMIN_URL_B="postgresql://postgres@pg:5432/postgres?application_name=${APP_B}"
check_pin KUI16 "$KUI16_TAG" "$KUI16_IMAGE_ID"
INIT_A=$(fixture_start "$KUI16_IMAGE_ID" --label "kui30.run=${RUN_ID}" --network "$NET_ID" -e PGAPPNAME="$APP_A" -e DATABASE_URL="$DB_URL_A" -e DATABASE_ADMIN_URL="$ADMIN_URL_A")
test "$(docker inspect -f '{{.Image}}' "$INIT_A")" = "$KUI16_IMAGE_ID"
test -n "$INIT_A"
check_pin KUI16 "$KUI16_TAG" "$KUI16_IMAGE_ID"
INIT_B=$(fixture_start "$KUI16_IMAGE_ID" --label "kui30.run=${RUN_ID}" --network "$NET_ID" -e PGAPPNAME="$APP_B" -e DATABASE_URL="$DB_URL_B" -e DATABASE_ADMIN_URL="$ADMIN_URL_B")
test "$(docker inspect -f '{{.Image}}' "$INIT_B")" = "$KUI16_IMAGE_ID"
test -n "$INIT_B"
test "$INIT_A" != "$INIT_B"
BARRIER_OBSERVED=0
HOLD_LOCK_COUNT=0
WAIT_A_COUNT=0
WAIT_B_COUNT=0
DISTINCT_WAIT_PIDS=0
for _ in $(seq 1 150); do
  STATUS_A=$(docker inspect -f '{{.State.Status}}' "$INIT_A")
  STATUS_B=$(docker inspect -f '{{.State.Status}}' "$INIT_B")
  SNAP_ROW=$(docker exec "$PG_ID" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -AtF '|' -c "
    WITH snap_db AS MATERIALIZED (
      SELECT oid, datname FROM pg_database
    ),
    snap_act AS MATERIALIZED (
      SELECT pid, datname, application_name FROM pg_stat_activity WHERE datname = 'postgres'
    ),
    snap_locks AS MATERIALIZED (
      SELECT l.pid, l.granted,
             CASE WHEN NOT l.granted THEN pg_blocking_pids(l.pid) ELSE ARRAY[]::integer[] END AS blockers
      FROM pg_locks l
      WHERE l.locktype = 'advisory'
        AND l.objsubid = 2
        AND l.database = (SELECT oid FROM snap_db WHERE datname = 'postgres')
        AND l.classid = (730194)::oid
        AND l.objid = (hashtext('megaui_kui30') & 2147483647)::oid
    ),
    waiters AS MATERIALIZED (
      SELECT l.pid, a.application_name
      FROM snap_locks l
      JOIN snap_act a ON a.pid = l.pid
      WHERE l.granted = false
        AND l.pid <> ${BARRIER_PG_PID}
        AND (${BARRIER_PG_PID})::integer = ANY(l.blockers)
        AND a.application_name IN ('${APP_A}', '${APP_B}')
    )
    SELECT
      (SELECT count(*) FROM snap_db WHERE datname = 'megaui_kui30'),
      (SELECT count(*) FROM snap_locks l JOIN snap_act a ON a.pid = l.pid
        WHERE l.granted = true AND l.pid = ${BARRIER_PG_PID} AND a.application_name = '${APP_BARRIER}'),
      (SELECT count(DISTINCT pid) FROM waiters WHERE application_name = '${APP_A}'),
      (SELECT count(DISTINCT pid) FROM waiters WHERE application_name = '${APP_B}'),
      (SELECT count(DISTINCT pid) FROM waiters);
  ")
  IFS='|' read -r DB_CNT HOLD_CNT WAIT_A_CNT WAIT_B_CNT DISTINCT_WAIT_CNT <<<"$SNAP_ROW"
  if ! printf '%s|%s|%s|%s|%s' "${DB_CNT:-}" "${HOLD_CNT:-}" "${WAIT_A_CNT:-}" "${WAIT_B_CNT:-}" "${DISTINCT_WAIT_CNT:-}" | grep -Eq '^[0-9]+\|[0-9]+\|[0-9]+\|[0-9]+\|[0-9]+$'; then
    echo "FAIL: invalid materialized barrier snapshot row: $SNAP_ROW" >&2
    break
  fi
  if [ "$STATUS_A" = "running" ] && [ "$STATUS_B" = "running" ] && [ "$DB_CNT" -eq 0 ] && [ "$HOLD_CNT" -eq 1 ] && [ "$WAIT_A_CNT" -ge 1 ] && [ "$WAIT_B_CNT" -ge 1 ] && [ "$DISTINCT_WAIT_CNT" -ge 2 ]; then
    BARRIER_OBSERVED=1
    HOLD_LOCK_COUNT="$HOLD_CNT"
    WAIT_A_COUNT="$WAIT_A_CNT"
    WAIT_B_COUNT="$WAIT_B_CNT"
    DISTINCT_WAIT_PIDS="$DISTINCT_WAIT_CNT"
    break
  fi
  if [ "$STATUS_A" = "exited" ] || [ "$STATUS_B" = "exited" ]; then
    echo "FAIL: initializer exited before barrier release (non-overlapping/serialized)" >&2
    break
  fi
  python3 -c 'import time; time.sleep(0.2)'
done
printf "SELECT pg_advisory_unlock(730194, hashtext('megaui_kui30') & 2147483647);
\q
" >&3
exec 3>&-
BARRIER_FD_OPEN=0
wait "$BARRIER_PID" || true
BARRIER_PID=""
test "$BARRIER_OBSERVED" -eq 1
DONE=0
for _ in $(seq 1 120); do
  STATUS_A=$(docker inspect -f '{{.State.Status}}' "$INIT_A")
  STATUS_B=$(docker inspect -f '{{.State.Status}}' "$INIT_B")
  if [ "$STATUS_A" = "exited" ] && [ "$STATUS_B" = "exited" ]; then DONE=1; break; fi
  sleep 1
done
test "$DONE" -eq 1
EXIT_A=$(docker inspect -f '{{.State.ExitCode}}' "$INIT_A")
EXIT_B=$(docker inspect -f '{{.State.ExitCode}}' "$INIT_B")
OOM_A=$(docker inspect -f '{{.State.OOMKilled}}' "$INIT_A")
OOM_B=$(docker inspect -f '{{.State.OOMKilled}}' "$INIT_B")
STARTED_A=$(docker inspect -f '{{.State.StartedAt}}' "$INIT_A")
FINISHED_A=$(docker inspect -f '{{.State.FinishedAt}}' "$INIT_A")
STARTED_B=$(docker inspect -f '{{.State.StartedAt}}' "$INIT_B")
FINISHED_B=$(docker inspect -f '{{.State.FinishedAt}}' "$INIT_B")
MIG_COUNT=$(docker exec "$PG_ID" psql -U postgres -d megaui_kui30 -tAc 'SELECT count(*) FROM drizzle.__drizzle_migrations')
EXPECTED_COUNT=$(node -p 'require("./packages/database/drizzle/meta/_journal.json").entries.length')
export RUN_ID NET_ID PG_ID INIT_A INIT_B EXIT_A EXIT_B OOM_A OOM_B STARTED_A FINISHED_A STARTED_B FINISHED_B BARRIER_PG_PID APP_BARRIER APP_A APP_B HOLD_LOCK_COUNT WAIT_A_COUNT WAIT_B_COUNT DISTINCT_WAIT_PIDS MIG_COUNT EXPECTED_COUNT PG_TMPFS_OK PG_HAS_ANON_VOL STAGE_OBS
python3 - <<'PY'
from datetime import datetime
import json, os, pathlib, sys

def parse_ts(raw):
    s = raw.strip()
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    if "." in s:
        head, tail = s.split(".", 1)
        tz = ""
        for idx, ch in enumerate(tail):
            if ch in "+-":
                tz = tail[idx:]
                tail = tail[:idx]
                break
        s = f"{head}.{tail[:6]}{tz}"
    return datetime.fromisoformat(s)

sa = parse_ts(os.environ["STARTED_A"])
fa = parse_ts(os.environ["FINISHED_A"])
sb = parse_ts(os.environ["STARTED_B"])
fb = parse_ts(os.environ["FINISHED_B"])
overlap = (sa < fa) and (sb < fb) and (max(sa, sb) < min(fa, fb))
if not overlap:
    sys.exit(f"serialized container execution detected: A=[{sa},{fa}] B=[{sb},{fb}]")

oom_map = {"true": True, "false": False}
oa = os.environ["OOM_A"].strip().lower()
ob = os.environ["OOM_B"].strip().lower()
if oa not in oom_map or ob not in oom_map:
    sys.exit("invalid OOM flags: " + oa + "/" + ob)
payload = {
    "run_id": os.environ["RUN_ID"],
    "net_id": os.environ["NET_ID"].strip(),
    "pg_id": os.environ["PG_ID"].strip(),
    "init_a_id": os.environ["INIT_A"].strip(),
    "init_b_id": os.environ["INIT_B"].strip(),
    "exit_a": int(os.environ["EXIT_A"].strip()),
    "exit_b": int(os.environ["EXIT_B"].strip()),
    "oom_a": oom_map[oa],
    "oom_b": oom_map[ob],
    "applied_count": int(os.environ["MIG_COUNT"].strip()),
    "journal_count": int(os.environ["EXPECTED_COUNT"].strip()),
    "barrier_pg_pid": int(os.environ["BARRIER_PG_PID"].strip()),
    "app_barrier": os.environ["APP_BARRIER"],
    "app_a": os.environ["APP_A"],
    "app_b": os.environ["APP_B"],
    "holder_lock_count": int(os.environ["HOLD_LOCK_COUNT"].strip()),
    "waiting_a_count": int(os.environ["WAIT_A_COUNT"].strip()),
    "waiting_b_count": int(os.environ["WAIT_B_COUNT"].strip()),
    "distinct_wait_pids": int(os.environ["DISTINCT_WAIT_PIDS"].strip()),
    "single_snapshot_observation": True,
    "blocked_a": int(os.environ["WAIT_A_COUNT"].strip()) >= 1,
    "blocked_b": int(os.environ["WAIT_B_COUNT"].strip()) >= 1,
    "both_running_at_barrier": True,
    "db_absent_at_barrier": True,
    "interval_overlap": overlap,
    "pg_tmpfs_ok": os.environ["PG_TMPFS_OK"].strip().lower() == "true",
    "pg_has_anon_volume": os.environ["PG_HAS_ANON_VOL"].strip().lower() == "true",
    "predeleted_before_precheck": True,
    "cleanup_ok": False,
}
def _kui30_canon_id(raw):
    if type(raw) is not str or len(raw) != 64:
        return False
    for ch in raw:
        if ch not in "0123456789abcdef":
            return False
    return True
_dwp = payload["distinct_wait_pids"]
_ia, _ib = payload["init_a_id"], payload["init_b_id"]
if type(_dwp) is not int or _dwp < 2 or payload.get("single_snapshot_observation") is not True:
    sys.exit(f"expected >= 2 distinct concurrently blocked PIDs, got {payload['distinct_wait_pids']!r}")
if (not _kui30_canon_id(_ia)) or (not _kui30_canon_id(_ib)) or _ia == _ib:
    sys.exit("distinct canonical 64-hex init container IDs required")
if payload["app_a"] == payload["app_b"]:
    sys.exit("distinct initializer application_name identities required")
pathlib.Path(os.environ["STAGE_OBS"]).write_text(json.dumps(payload, indent=2), encoding="utf-8")
print("KUI30_SHARED_RUN_STAGED")
PY
```

- [x] 核验共享观测 `${KUI30_OBS:?}` 中 `run_id`、`cleanup_ok` 与 `EXIT_A == 0`：

```bash
set -euo pipefail
python3 - "${KUI30_OBS:?}" "${KUI30_RUN_ID:?}" <<'PY'
import json, pathlib, sys
d = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
def _kui30_canon_id(raw):
    if type(raw) is not str or len(raw) != 64:
        return False
    for ch in raw:
        if ch not in "0123456789abcdef":
            return False
    return True
_ia, _ib = d.get("init_a_id"), d.get("init_b_id")
_dwp = d.get("distinct_wait_pids")
if (not _kui30_canon_id(_ia)) or (not _kui30_canon_id(_ib)) or _ia == _ib or type(_dwp) is not int or _dwp < 2 or d.get("single_snapshot_observation") is not True:
    sys.exit(f"KUI-30 observation failed canonical id or waiter recheck: {d}")
if d.get("run_id") != sys.argv[2] or d.get("cleanup_ok") is not True or type(d.get("exit_a")) is not int or d.get("exit_a") != 0:
    sys.exit(f"INIT_A failed or stale/uncleaned obs in KUI-30 run: {d}")
print("KUI30_EXIT_A_OK")
PY
```

- [x] 核验共享观测 `${KUI30_OBS:?}` 中 `run_id`、`cleanup_ok` 与 `EXIT_B == 0`：

```bash
set -euo pipefail
python3 - "${KUI30_OBS:?}" "${KUI30_RUN_ID:?}" <<'PY'
import json, pathlib, sys
d = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
def _kui30_canon_id(raw):
    if type(raw) is not str or len(raw) != 64:
        return False
    for ch in raw:
        if ch not in "0123456789abcdef":
            return False
    return True
_ia, _ib = d.get("init_a_id"), d.get("init_b_id")
_dwp = d.get("distinct_wait_pids")
if (not _kui30_canon_id(_ia)) or (not _kui30_canon_id(_ib)) or _ia == _ib or type(_dwp) is not int or _dwp < 2 or d.get("single_snapshot_observation") is not True:
    sys.exit(f"KUI-30 observation failed canonical id or waiter recheck: {d}")
if d.get("run_id") != sys.argv[2] or d.get("cleanup_ok") is not True or type(d.get("exit_b")) is not int or d.get("exit_b") != 0:
    sys.exit(f"INIT_B failed or stale/uncleaned obs in KUI-30 run: {d}")
print("KUI30_EXIT_B_OK")
PY
```

- [x] 核验共享观测 `${KUI30_OBS:?}` 中 `run_id`、`cleanup_ok` 与 `oom_a == false`：

```bash
set -euo pipefail
python3 - "${KUI30_OBS:?}" "${KUI30_RUN_ID:?}" <<'PY'
import json, pathlib, sys
d = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
def _kui30_canon_id(raw):
    if type(raw) is not str or len(raw) != 64:
        return False
    for ch in raw:
        if ch not in "0123456789abcdef":
            return False
    return True
_ia, _ib = d.get("init_a_id"), d.get("init_b_id")
_dwp = d.get("distinct_wait_pids")
if (not _kui30_canon_id(_ia)) or (not _kui30_canon_id(_ib)) or _ia == _ib or type(_dwp) is not int or _dwp < 2 or d.get("single_snapshot_observation") is not True:
    sys.exit(f"KUI-30 observation failed canonical id or waiter recheck: {d}")
if d.get("run_id") != sys.argv[2] or d.get("cleanup_ok") is not True or d.get("oom_a") is not False:
    sys.exit(f"INIT_A OOMKilled or stale/uncleaned obs in KUI-30 run: {d}")
print("KUI30_OOM_A_OK")
PY
```

- [x] 核验共享观测 `${KUI30_OBS:?}` 中 `run_id`、`cleanup_ok` 与 `oom_b == false`：

```bash
set -euo pipefail
python3 - "${KUI30_OBS:?}" "${KUI30_RUN_ID:?}" <<'PY'
import json, pathlib, sys
d = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
def _kui30_canon_id(raw):
    if type(raw) is not str or len(raw) != 64:
        return False
    for ch in raw:
        if ch not in "0123456789abcdef":
            return False
    return True
_ia, _ib = d.get("init_a_id"), d.get("init_b_id")
_dwp = d.get("distinct_wait_pids")
if (not _kui30_canon_id(_ia)) or (not _kui30_canon_id(_ib)) or _ia == _ib or type(_dwp) is not int or _dwp < 2 or d.get("single_snapshot_observation") is not True:
    sys.exit(f"KUI-30 observation failed canonical id or waiter recheck: {d}")
if d.get("run_id") != sys.argv[2] or d.get("cleanup_ok") is not True or d.get("oom_b") is not False:
    sys.exit(f"INIT_B OOMKilled or stale/uncleaned obs in KUI-30 run: {d}")
print("KUI30_OOM_B_OK")
PY
```

- [x] 核验共享观测 `${KUI30_OBS:?}` 中 `run_id`、`cleanup_ok` 与 `applied_count == journal_count >= 39`：

```bash
set -euo pipefail
python3 - "${KUI30_OBS:?}" "${KUI30_RUN_ID:?}" <<'PY'
import json, pathlib, sys
d = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
def _kui30_canon_id(raw):
    if type(raw) is not str or len(raw) != 64:
        return False
    for ch in raw:
        if ch not in "0123456789abcdef":
            return False
    return True
_ia, _ib = d.get("init_a_id"), d.get("init_b_id")
_dwp = d.get("distinct_wait_pids")
if (not _kui30_canon_id(_ia)) or (not _kui30_canon_id(_ib)) or _ia == _ib or type(_dwp) is not int or _dwp < 2 or d.get("single_snapshot_observation") is not True:
    sys.exit(f"KUI-30 observation failed canonical id or waiter recheck: {d}")
ac, jc = d.get("applied_count"), d.get("journal_count")
if d.get("run_id") != sys.argv[2] or d.get("cleanup_ok") is not True or type(ac) is not int or type(jc) is not int or ac != jc or jc < 39:
    sys.exit(f"migration count mismatch or stale/uncleaned obs in KUI-30 run: {d}")
print("KUI30_MIG_COUNT_OK")
PY
```

- [x] 核验共享观测 `${KUI30_OBS:?}` 中两初始化容器实例 ID 互异（`init_a_id != init_b_id`）：

```bash
set -euo pipefail
python3 - "${KUI30_OBS:?}" "${KUI30_RUN_ID:?}" <<'PY'
import json, pathlib, sys
d = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
def _kui30_canon_id(raw):
    if type(raw) is not str or len(raw) != 64:
        return False
    for ch in raw:
        if ch not in "0123456789abcdef":
            return False
    return True
_ia, _ib = d.get("init_a_id"), d.get("init_b_id")
_dwp = d.get("distinct_wait_pids")
if (not _kui30_canon_id(_ia)) or (not _kui30_canon_id(_ib)) or _ia == _ib or type(_dwp) is not int or _dwp < 2 or d.get("single_snapshot_observation") is not True:
    sys.exit(f"KUI-30 observation failed canonical id or waiter recheck: {d}")
ia, ib = d.get("init_a_id"), d.get("init_b_id")
if d.get("run_id") != sys.argv[2] or d.get("cleanup_ok") is not True or type(ia) is not str or type(ib) is not str or (not ia) or (not ib) or any(c.isspace() for c in ia) or any(c.isspace() for c in ib) or ia == ib:
    sys.exit(f"distinct initializer IDs check failed in KUI-30 run: {d}")
print("KUI30_DISTINCT_CONTAINERS_OK")
PY
```

- [x] 核验共享观测 `${KUI30_OBS:?}` 中容器生命周期时间区间严格重叠（`interval_overlap == true`）：

```bash
set -euo pipefail
python3 - "${KUI30_OBS:?}" "${KUI30_RUN_ID:?}" <<'PY'
import json, pathlib, sys
d = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
def _kui30_canon_id(raw):
    if type(raw) is not str or len(raw) != 64:
        return False
    for ch in raw:
        if ch not in "0123456789abcdef":
            return False
    return True
_ia, _ib = d.get("init_a_id"), d.get("init_b_id")
_dwp = d.get("distinct_wait_pids")
if (not _kui30_canon_id(_ia)) or (not _kui30_canon_id(_ib)) or _ia == _ib or type(_dwp) is not int or _dwp < 2 or d.get("single_snapshot_observation") is not True:
    sys.exit(f"KUI-30 observation failed canonical id or waiter recheck: {d}")
if d.get("run_id") != sys.argv[2] or d.get("cleanup_ok") is not True or d.get("interval_overlap") is not True:
    sys.exit(f"KUI-30 container interval overlap check failed: {d}")
print("KUI30_INTERVAL_OVERLAP_OK")
PY
```

**Dependencies:** `KUI-16`

**Deliverables:** Inherited

**Implementation write set:** `docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** docs/plan/plan-20261212-kubernetes-readiness.md, docs/plan/plan-status.md, docs/plan/README.md

**Docs and compatibility impact:** `N/A`（容器并发初始化实测验证卡，无源码或文档结构变更）。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited；遵守 `ER-14` 双路径清理全部临时网络、PG 容器（`--mount type=tmpfs` + `-v`）、init 容器与 FIFO，并在清理与三类资源盘点均通过后才原子发布观测文件。

**Performance budget:** 两个 `megaui-db-init` 容器在 `120s` 预算内全部完成退出；栅栏锁停等上限 `30s`。

**Estimated scope:** `S`（0 个生产落点，0 个生产文件；容器并发验证卡）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `none`（仅容器验收验证，无源码改动）

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=db-init 双并发冷库初始化退出码、无 OOM、迁移计数与运行重叠; recovery=revert; complete=yes; self-contained=yes; AC=7/8; VER=8/8; landing=0; prod-files=0; scope=S; deps=KUI-16; writeset=序列化于 KUI-16; release=REL-KUI-01 plan child; split-from=KUI-16; exception=N/A`

---

### Task KUI-34: `megaui-db-init` 维护锁双初始化器精确归属、PG17 tmpfs 零匿名卷与清理后原子发布

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** **自 `KUI-30` 拆出（`v0.12` 闭环 `U11-02` 与 `U11-05`）。** 对 `megaui-db-init` 冷库并发栅栏的锁身份归属、存储与发布卫生进行逐项独立实证（`7 AC / 8 VER`，彻底满足 `G-03 <= 8 AC` 单谓词铁律）：① `VER1` 以 `${KUI34_OBS:?}` 与 `${KUI34_RUN_ID:?}` 启动独立的冷库会合夹具（先 `rm -f -- "$KUI34_OBS"`），PG17 使用 `--mount type=tmpfs,destination=/var/lib/postgresql/data`（零卷），由 `APP_BARRIER="kui34-barrier-${RUN_ID}"` 的 `psql` 会话在 `postgres` maintenance DB 持有 `pg_advisory_lock(730194, hashtext('megaui_kui34') & 2147483647)` 并打印 `BARRIER_LOCKED:<pid>`，拉起 `INIT_A`（`application_name=kui34-init-a-${RUN_ID}`）与 `INIT_B`（`application_name=kui34-init-b-${RUN_ID}`）后，在**单条 `WITH ... AS MATERIALIZED` 事务快照查询**中同时基于 `pg_locks JOIN pg_stat_activity`（`l.objsubid = 2 AND l.database = postgres.oid AND l.classid = 730194 AND l.objid = masked_hash AND (${BARRIER_PG_PID})::integer = ANY(pg_blocking_pids(l.pid))`）确证同一时刻 **`APP_A`** 与 **`APP_B`** 各自被 `BARRIER_PG_PID` 阻塞、`DISTINCT_WAIT_PIDS >= 2` 且冷库尚未创建（`db_absent_at_barrier == true`，彻底拒绝先停 A 后起 B 假同时，`U12-03`），并在容器/网络/卷三路盘点均归零后原子发布含 `distinct_wait_pids` 与 `single_snapshot_observation: true` 的观测文件；② `VER2..VER7` 逐一验证 6 项独立观测字段（`VER4` 同时要求 `distinct_wait_pids >= 2` 与 `single_snapshot_observation == true`）；③ `VER8` 直接提取并执行本计划内真实 `KUI-34 VER1` 入口（以 `PATH` docker shim 在**首次** `docker network inspect` 现场校验 `${KUI34_OBS:?}` 已被预删且退出非零后不残留，`U12-04`）。

**Out of scope:** Inherited；双并发退出码/OOM/迁移计数/生命周期重叠见 `KUI-30`；`apps/web/Dockerfile` 改造归 `KUI-16`；`apps/collab-server` 改造归下一卡 `KUI-04`。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| R11 `U11-02` 指出仅测 `waiting_lock_count >= 2` 无法区分同一初始化器两条连接与两容器各自等锁；`U11-05` 指出原 `KUI-30` AC6/AC8 打包超 8 谓词 | `packages/database/src/migrate-locked.ts`、`apps/web/Dockerfile` |

**Acceptance criteria:**

- [x] FIFO `psql` 维护锁持有期间目标冷库尚不存在（`db_absent_at_barrier == true`）
- [x] 初始化容器 `INIT_A`（`application_name=kui34-init-a-${RUN_ID}`）在 `postgres` maintenance DB 被 `BARRIER_PG_PID` 阻塞于 `pg_advisory_lock(730194, hashtext('megaui_kui34') & 2147483647)`
- [x] 初始化容器 `INIT_B`（`application_name=kui34-init-b-${RUN_ID}`）在 `postgres` maintenance DB 被 `BARRIER_PG_PID` 阻塞于 `pg_advisory_lock(730194, hashtext('megaui_kui34') & 2147483647)`
- [x] 临时 PostgreSQL 17 容器在 `/var/lib/postgresql/data` 使用 `tmpfs` 挂载运行（`pg_tmpfs_ok == true`）
- [x] 临时 PostgreSQL 17 容器运行期间 `.Mounts` 零 `volume` 类型匿名卷挂出（`pg_has_anon_volume == false`）
- [x] 夹具在任意 Docker precheck 执行之前即删除预设路径 `${KUI34_OBS:?}`（precheck 失败后不残留旧观测）
- [x] 夹具仅在主路径退出 `0`、`docker rm -f -v`/网络移除及三路盘点全部归零后方才原子发布绑定 `${KUI34_RUN_ID:?}` 与 `cleanup_ok == true` 的观测文件

**Verification:**

- [x] 运行独立冷库锁归属与卫生夹具，核对 `APP_A`、`APP_B` 分别被 `BARRIER_PG_PID` 阻塞于 `objsubid = 2`、tmpfs 零卷、入口前删与清理后原子发布 `${KUI34_OBS:?}`：

```bash
set -euo pipefail
source "$PIN_ROOT/pins.sh"
: "${KUI34_OBS:?set KUI34_OBS to a writable temp path before running VER1..VER8}"
: "${KUI34_RUN_ID:?set KUI34_RUN_ID to a unique run ID before running VER1..VER8}"
if ! printf '%s' "$KUI34_RUN_ID" | grep -Eq '^[A-Za-z0-9_-]{1,40}$'; then
  echo "FAIL: KUI34_RUN_ID must match ^[A-Za-z0-9_-]{1,40}$ (PG 63-byte application_name limit)" >&2
  exit 1
fi
rm -f -- "$KUI34_OBS"
assert_docker_absent() {
  local kind="$1" name="$2" out rc
  set +e
  out=$(docker "$kind" inspect "$name" 2>&1)
  rc=$?
  set -e
  if [ "$rc" -eq 0 ]; then
    echo "FAIL: pre-existing ${kind} ${name}" >&2
    exit 1
  fi
  if grep -Eiq 'Cannot connect to the Docker daemon|Is the docker daemon running|dial unix|connection refused|permission denied|error during connect' <<<"$out"; then
    echo "FAIL: docker transport/daemon error inspecting ${kind} ${name} (rc=${rc}): ${out}" >&2
    exit 1
  fi
  if ! grep -Eiq "(No such ${kind}|${kind} .* not found|Error: No such object:)" <<<"$out"; then
    echo "FAIL: unexpected docker ${kind} inspect error for ${name} (rc=${rc}): ${out}" >&2
    exit 1
  fi
}
inv_nonempty_or_err() {
  local out rc
  set +e
  out=$("$@" 2>&1)
  rc=$?
  set -e
  if [ "$rc" -ne 0 ] || [ -n "$out" ]; then
    return 0
  fi
  return 1
}
RUN_ID="$KUI34_RUN_ID"
NET_NAME="kui34-shared-net-${RUN_ID}"
PG_NAME="kui34-shared-pg-${RUN_ID}"
APP_BARRIER="kui34-barrier-${RUN_ID}"
APP_A="kui34-init-a-${RUN_ID}"
APP_B="kui34-init-b-${RUN_ID}"
RUN_NONCE=$(fixture_nonce)
WORKDIR="" STAGE_OBS=""



NET_ID=""
PG_ID=""
INIT_A=""
INIT_B=""
BARRIER_PID=""
BARRIER_PG_PID=""
BARRIER_FD_OPEN=0
cleanup() {
  local orig_rc=$?
  trap - EXIT
  trap '' INT TERM HUP
  local clean_rc=0
  if [ "${BARRIER_FD_OPEN:-0}" -eq 1 ]; then
    exec 3>&- || true
    BARRIER_FD_OPEN=0
  fi
  if [ -n "${BARRIER_PID:-}" ]; then
    kill "$BARRIER_PID" >/dev/null 2>&1 || true
    wait "$BARRIER_PID" >/dev/null 2>&1 || true
  fi
  fixture_cleanup "$RUN_NONCE" || clean_rc=1



  if inv_nonempty_or_err docker container ls -aq --filter "label=kui34.run=${RUN_ID}" \
     || inv_nonempty_or_err docker network ls -q --filter "label=kui34.run=${RUN_ID}" \
     || inv_nonempty_or_err docker volume ls -q --filter "label=kui34.run=${RUN_ID}"; then
    echo "FAIL: leftover KUI-34 test resources or inventory failure" >&2
    clean_rc=1
  fi
  if [ "$orig_rc" -eq 0 ] && [ "$clean_rc" -eq 0 ] && [ -f "${STAGE_OBS:-}" ]; then
    if ! python3 - "$STAGE_OBS" "$KUI34_OBS" "$WORKDIR" <<'PY'
import json, os, pathlib, shutil, sys, tempfile
src, dst, workdir = map(pathlib.Path, sys.argv[1:])
data = json.loads(src.read_text(encoding="utf-8"))
data["cleanup_ok"] = True
with tempfile.NamedTemporaryFile(mode="w", dir=dst.parent, delete=False, encoding="utf-8") as f:
    tmp = pathlib.Path(f.name)
    try:
        json.dump(data, f, indent=2)
        f.close()
        shutil.rmtree(workdir)
        os.replace(tmp, dst)
    finally:
        tmp.unlink(missing_ok=True)
PY
    then
      clean_rc=1
    fi
  else
    clean_rc=1
  fi
  if [ "$clean_rc" -ne 0 ]; then
    rm -f -- "$KUI34_OBS" || clean_rc=1
    if [ -n "$WORKDIR" ]; then rm -rf "$WORKDIR" || clean_rc=1; fi
  fi
  if [ "$orig_rc" -ne 0 ]; then exit "$orig_rc"; fi
  if [ "$clean_rc" -ne 0 ]; then exit "$clean_rc"; fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP
WORKDIR="$(mktemp -d)"
STAGE_OBS="${WORKDIR}/obs.stage.json"
BARRIER_FIFO="${WORKDIR}/barrier.fifo"
BARRIER_LOG="${WORKDIR}/barrier.log"
assert_docker_absent network "$NET_NAME"
NET_ID=$(docker network create --label "kui.fixture=$RUN_NONCE" --label "kui34.run=${RUN_ID}" "$NET_NAME")
test -n "$NET_ID"
assert_docker_absent container "$PG_NAME"
PG_ID=$(docker run -d --label "kui.fixture=$RUN_NONCE" --name "$PG_NAME" --label "kui34.run=${RUN_ID}" --network "$NET_ID" --network-alias pg --mount type=tmpfs,destination=/var/lib/postgresql/data -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine)
test -n "$PG_ID"
PG_MOUNTS_JSON=$(docker inspect -f '{{json .Mounts}}' "$PG_ID")
PG_HAS_ANON_VOL=$(python3 - "$PG_MOUNTS_JSON" <<'PY'
import json, sys
mounts = json.loads(sys.argv[1] or "[]")
if not any(m.get("Type") == "tmpfs" and m.get("Destination") == "/var/lib/postgresql/data" for m in mounts):
    sys.exit("PG container missing tmpfs mount on /var/lib/postgresql/data: " + repr(mounts))
if any(m.get("Type") == "volume" for m in mounts):
    sys.exit("PG container unexpectedly attached volume mount: " + repr(mounts))
print("false")
PY
)
test "$PG_HAS_ANON_VOL" = "false"
PG_TMPFS_OK="true"
READY=0
for _ in $(seq 1 30); do
  if docker exec "$PG_ID" pg_isready -h 127.0.0.1 -p 5432 -U postgres -d postgres >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 1
done
test "$READY" -eq 1
mkfifo "$BARRIER_FIFO"
docker exec -i -e PGAPPNAME="$APP_BARRIER" "$PG_ID" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -Atq <"$BARRIER_FIFO" >"$BARRIER_LOG" 2>&1 &
BARRIER_PID=$!
exec 3>"$BARRIER_FIFO"
BARRIER_FD_OPEN=1
printf "SELECT pg_advisory_lock(730194, hashtext('megaui_kui34') & 2147483647);
SELECT 'BARRIER_LOCKED:' || pg_backend_pid();
" >&3
BARRIER_LOCKED=0
for _ in $(seq 1 75); do
  BARRIER_LINE=$(grep -Ex 'BARRIER_LOCKED:[0-9]+' "$BARRIER_LOG" 2>/dev/null | head -n1 || true)
  if [ -n "$BARRIER_LINE" ]; then
    BARRIER_PG_PID="${BARRIER_LINE#BARRIER_LOCKED:}"
    if printf '%s' "$BARRIER_PG_PID" | grep -Eq '^[1-9][0-9]*$'; then
      BARRIER_LOCKED=1
      break
    fi
  fi
  python3 -c 'import time; time.sleep(0.2)'
done
test "$BARRIER_LOCKED" -eq 1
DB_URL_A="postgresql://postgres@pg:5432/megaui_kui34?application_name=${APP_A}"
ADMIN_URL_A="postgresql://postgres@pg:5432/postgres?application_name=${APP_A}"
DB_URL_B="postgresql://postgres@pg:5432/megaui_kui34?application_name=${APP_B}"
ADMIN_URL_B="postgresql://postgres@pg:5432/postgres?application_name=${APP_B}"
check_pin KUI16 "$KUI16_TAG" "$KUI16_IMAGE_ID"
INIT_A=$(fixture_start "$KUI16_IMAGE_ID" --label "kui34.run=${RUN_ID}" --network "$NET_ID" -e PGAPPNAME="$APP_A" -e DATABASE_URL="$DB_URL_A" -e DATABASE_ADMIN_URL="$ADMIN_URL_A")
test "$(docker inspect -f '{{.Image}}' "$INIT_A")" = "$KUI16_IMAGE_ID"
test -n "$INIT_A"
check_pin KUI16 "$KUI16_TAG" "$KUI16_IMAGE_ID"
INIT_B=$(fixture_start "$KUI16_IMAGE_ID" --label "kui34.run=${RUN_ID}" --network "$NET_ID" -e PGAPPNAME="$APP_B" -e DATABASE_URL="$DB_URL_B" -e DATABASE_ADMIN_URL="$ADMIN_URL_B")
test "$(docker inspect -f '{{.Image}}' "$INIT_B")" = "$KUI16_IMAGE_ID"
test -n "$INIT_B"
test "$INIT_A" != "$INIT_B"
BARRIER_OBSERVED=0
HOLD_LOCK_COUNT=0
WAIT_A_COUNT=0
WAIT_B_COUNT=0
DISTINCT_WAIT_PIDS=0
for _ in $(seq 1 150); do
  STATUS_A=$(docker inspect -f '{{.State.Status}}' "$INIT_A")
  STATUS_B=$(docker inspect -f '{{.State.Status}}' "$INIT_B")
  SNAP_ROW=$(docker exec "$PG_ID" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -AtF '|' -c "
    WITH snap_db AS MATERIALIZED (
      SELECT oid, datname FROM pg_database
    ),
    snap_act AS MATERIALIZED (
      SELECT pid, datname, application_name FROM pg_stat_activity WHERE datname = 'postgres'
    ),
    snap_locks AS MATERIALIZED (
      SELECT l.pid, l.granted,
             CASE WHEN NOT l.granted THEN pg_blocking_pids(l.pid) ELSE ARRAY[]::integer[] END AS blockers
      FROM pg_locks l
      WHERE l.locktype = 'advisory'
        AND l.objsubid = 2
        AND l.database = (SELECT oid FROM snap_db WHERE datname = 'postgres')
        AND l.classid = (730194)::oid
        AND l.objid = (hashtext('megaui_kui34') & 2147483647)::oid
    ),
    waiters AS MATERIALIZED (
      SELECT l.pid, a.application_name
      FROM snap_locks l
      JOIN snap_act a ON a.pid = l.pid
      WHERE l.granted = false
        AND l.pid <> ${BARRIER_PG_PID}
        AND (${BARRIER_PG_PID})::integer = ANY(l.blockers)
        AND a.application_name IN ('${APP_A}', '${APP_B}')
    )
    SELECT
      (SELECT count(*) FROM snap_db WHERE datname = 'megaui_kui34'),
      (SELECT count(*) FROM snap_locks l JOIN snap_act a ON a.pid = l.pid
        WHERE l.granted = true AND l.pid = ${BARRIER_PG_PID} AND a.application_name = '${APP_BARRIER}'),
      (SELECT count(DISTINCT pid) FROM waiters WHERE application_name = '${APP_A}'),
      (SELECT count(DISTINCT pid) FROM waiters WHERE application_name = '${APP_B}'),
      (SELECT count(DISTINCT pid) FROM waiters);
  ")
  IFS='|' read -r DB_CNT HOLD_CNT WAIT_A_CNT WAIT_B_CNT DISTINCT_WAIT_CNT <<<"$SNAP_ROW"
  if ! printf '%s|%s|%s|%s|%s' "${DB_CNT:-}" "${HOLD_CNT:-}" "${WAIT_A_CNT:-}" "${WAIT_B_CNT:-}" "${DISTINCT_WAIT_CNT:-}" | grep -Eq '^[0-9]+\|[0-9]+\|[0-9]+\|[0-9]+\|[0-9]+$'; then
    echo "FAIL: invalid materialized barrier snapshot row: $SNAP_ROW" >&2
    break
  fi
  if [ "$STATUS_A" = "running" ] && [ "$STATUS_B" = "running" ] && [ "$DB_CNT" -eq 0 ] && [ "$HOLD_CNT" -eq 1 ] && [ "$WAIT_A_CNT" -ge 1 ] && [ "$WAIT_B_CNT" -ge 1 ] && [ "$DISTINCT_WAIT_CNT" -ge 2 ]; then
    BARRIER_OBSERVED=1
    HOLD_LOCK_COUNT="$HOLD_CNT"
    WAIT_A_COUNT="$WAIT_A_CNT"
    WAIT_B_COUNT="$WAIT_B_CNT"
    DISTINCT_WAIT_PIDS="$DISTINCT_WAIT_CNT"
    break
  fi
  if [ "$STATUS_A" = "exited" ] || [ "$STATUS_B" = "exited" ]; then
    echo "FAIL: initializer exited before barrier release (non-overlapping/serialized)" >&2
    break
  fi
  python3 -c 'import time; time.sleep(0.2)'
done
printf "SELECT pg_advisory_unlock(730194, hashtext('megaui_kui34') & 2147483647);
\q
" >&3
exec 3>&-
BARRIER_FD_OPEN=0
wait "$BARRIER_PID" || true
BARRIER_PID=""
test "$BARRIER_OBSERVED" -eq 1
DONE=0
for _ in $(seq 1 120); do
  STATUS_A=$(docker inspect -f '{{.State.Status}}' "$INIT_A")
  STATUS_B=$(docker inspect -f '{{.State.Status}}' "$INIT_B")
  if [ "$STATUS_A" = "exited" ] && [ "$STATUS_B" = "exited" ]; then DONE=1; break; fi
  sleep 1
done
test "$DONE" -eq 1
EXIT_A=$(docker inspect -f '{{.State.ExitCode}}' "$INIT_A")
EXIT_B=$(docker inspect -f '{{.State.ExitCode}}' "$INIT_B")
OOM_A=$(docker inspect -f '{{.State.OOMKilled}}' "$INIT_A")
OOM_B=$(docker inspect -f '{{.State.OOMKilled}}' "$INIT_B")
STARTED_A=$(docker inspect -f '{{.State.StartedAt}}' "$INIT_A")
FINISHED_A=$(docker inspect -f '{{.State.FinishedAt}}' "$INIT_A")
STARTED_B=$(docker inspect -f '{{.State.StartedAt}}' "$INIT_B")
FINISHED_B=$(docker inspect -f '{{.State.FinishedAt}}' "$INIT_B")
MIG_COUNT=$(docker exec "$PG_ID" psql -U postgres -d megaui_kui34 -tAc 'SELECT count(*) FROM drizzle.__drizzle_migrations')
EXPECTED_COUNT=$(node -p 'require("./packages/database/drizzle/meta/_journal.json").entries.length')
export RUN_ID NET_ID PG_ID INIT_A INIT_B EXIT_A EXIT_B OOM_A OOM_B STARTED_A FINISHED_A STARTED_B FINISHED_B BARRIER_PG_PID APP_BARRIER APP_A APP_B HOLD_LOCK_COUNT WAIT_A_COUNT WAIT_B_COUNT DISTINCT_WAIT_PIDS MIG_COUNT EXPECTED_COUNT PG_TMPFS_OK PG_HAS_ANON_VOL STAGE_OBS
python3 - <<'PY'
from datetime import datetime
import json, os, pathlib, sys

def parse_ts(raw):
    s = raw.strip()
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    if "." in s:
        head, tail = s.split(".", 1)
        tz = ""
        for idx, ch in enumerate(tail):
            if ch in "+-":
                tz = tail[idx:]
                tail = tail[:idx]
                break
        s = f"{head}.{tail[:6]}{tz}"
    return datetime.fromisoformat(s)

sa = parse_ts(os.environ["STARTED_A"])
fa = parse_ts(os.environ["FINISHED_A"])
sb = parse_ts(os.environ["STARTED_B"])
fb = parse_ts(os.environ["FINISHED_B"])
overlap = (sa < fa) and (sb < fb) and (max(sa, sb) < min(fa, fb))
if not overlap:
    sys.exit(f"serialized container execution detected: A=[{sa},{fa}] B=[{sb},{fb}]")

oom_map = {"true": True, "false": False}
oa = os.environ["OOM_A"].strip().lower()
ob = os.environ["OOM_B"].strip().lower()
if oa not in oom_map or ob not in oom_map:
    sys.exit("invalid OOM flags: " + oa + "/" + ob)
payload = {
    "run_id": os.environ["RUN_ID"],
    "net_id": os.environ["NET_ID"].strip(),
    "pg_id": os.environ["PG_ID"].strip(),
    "init_a_id": os.environ["INIT_A"].strip(),
    "init_b_id": os.environ["INIT_B"].strip(),
    "exit_a": int(os.environ["EXIT_A"].strip()),
    "exit_b": int(os.environ["EXIT_B"].strip()),
    "oom_a": oom_map[oa],
    "oom_b": oom_map[ob],
    "applied_count": int(os.environ["MIG_COUNT"].strip()),
    "journal_count": int(os.environ["EXPECTED_COUNT"].strip()),
    "barrier_pg_pid": int(os.environ["BARRIER_PG_PID"].strip()),
    "app_barrier": os.environ["APP_BARRIER"],
    "app_a": os.environ["APP_A"],
    "app_b": os.environ["APP_B"],
    "holder_lock_count": int(os.environ["HOLD_LOCK_COUNT"].strip()),
    "waiting_a_count": int(os.environ["WAIT_A_COUNT"].strip()),
    "waiting_b_count": int(os.environ["WAIT_B_COUNT"].strip()),
    "distinct_wait_pids": int(os.environ["DISTINCT_WAIT_PIDS"].strip()),
    "single_snapshot_observation": True,
    "blocked_a": int(os.environ["WAIT_A_COUNT"].strip()) >= 1,
    "blocked_b": int(os.environ["WAIT_B_COUNT"].strip()) >= 1,
    "both_running_at_barrier": True,
    "db_absent_at_barrier": True,
    "interval_overlap": overlap,
    "pg_tmpfs_ok": os.environ["PG_TMPFS_OK"].strip().lower() == "true",
    "pg_has_anon_volume": os.environ["PG_HAS_ANON_VOL"].strip().lower() == "true",
    "predeleted_before_precheck": True,
    "cleanup_ok": False,
}
if payload["distinct_wait_pids"] < 2:
    sys.exit(f"expected >= 2 distinct concurrently blocked PIDs, got {payload['distinct_wait_pids']}")
if (not payload["init_a_id"]) or (not payload["init_b_id"]) or payload["init_a_id"] == payload["init_b_id"]:
    sys.exit("distinct init container IDs required")
if payload["app_a"] == payload["app_b"]:
    sys.exit("distinct initializer application_name identities required")
pathlib.Path(os.environ["STAGE_OBS"]).write_text(json.dumps(payload, indent=2), encoding="utf-8")
print("KUI34_SHARED_RUN_STAGED")
PY
```

- [x] 核验共享观测 `${KUI34_OBS:?}` 中 `run_id`、`cleanup_ok` 与持锁期间冷库未创建（`db_absent_at_barrier == true`）：

```bash
set -euo pipefail
python3 - "${KUI34_OBS:?}" "${KUI34_RUN_ID:?}" <<'PY'
import json, pathlib, sys
d = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
if d.get("run_id") != sys.argv[2] or d.get("cleanup_ok") is not True or d.get("db_absent_at_barrier") is not True:
    sys.exit(f"KUI-34 db_absent_at_barrier failed: {d}")
print("KUI34_DB_ABSENT_OK")
PY
```

- [x] 核验共享观测 `${KUI34_OBS:?}` 中 `INIT_A` 精确归属等待（`app_a == "kui34-init-a-${KUI34_RUN_ID}"`, `blocked_a == true`, `holder_lock_count == 1`, `waiting_a_count >= 1`, 正 `barrier_pg_pid`）：

```bash
set -euo pipefail
python3 - "${KUI34_OBS:?}" "${KUI34_RUN_ID:?}" <<'PY'
import json, pathlib, sys
d = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
exp_a = f"kui34-init-a-{sys.argv[2]}"
bpid, hlc, wac = d.get("barrier_pg_pid"), d.get("holder_lock_count"), d.get("waiting_a_count")
if (d.get("run_id") != sys.argv[2] or d.get("cleanup_ok") is not True
    or type(bpid) is not int or bpid <= 0
    or type(hlc) is not int or hlc != 1
    or type(d.get("app_a")) is not str or d.get("app_a") != exp_a
    or d.get("blocked_a") is not True
    or type(wac) is not int or wac < 1):
    sys.exit(f"KUI-34 INIT_A lock-wait attribution failed: {d}")
print("KUI34_WAIT_A_OK")
PY
```

- [x] 核验共享观测 `${KUI34_OBS:?}` 中 `INIT_B` 互异精确归属与同快照双并发等待（`app_b == "kui34-init-b-${KUI34_RUN_ID}"`, `app_a != app_b`, `distinct_wait_pids >= 2`, `single_snapshot_observation == true`）：

```bash
set -euo pipefail
python3 - "${KUI34_OBS:?}" "${KUI34_RUN_ID:?}" <<'PY'
import json, pathlib, sys
d = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
exp_a = f"kui34-init-a-{sys.argv[2]}"
exp_b = f"kui34-init-b-{sys.argv[2]}"
wbc, dwp = d.get("waiting_b_count"), d.get("distinct_wait_pids")
if (d.get("run_id") != sys.argv[2] or d.get("cleanup_ok") is not True
    or type(d.get("app_a")) is not str or type(d.get("app_b")) is not str
    or d.get("app_a") != exp_a or d.get("app_b") != exp_b or d.get("app_a") == d.get("app_b")
    or d.get("blocked_b") is not True
    or type(wbc) is not int or wbc < 1
    or type(dwp) is not int or dwp < 2
    or d.get("single_snapshot_observation") is not True):
    sys.exit(f"KUI-34 INIT_B / simultaneous distinct_wait_pids attribution failed: {d}")
print("KUI34_WAIT_B_OK")
PY
```

- [x] 核验共享观测 `${KUI34_OBS:?}` 中 PG17 `/var/lib/postgresql/data` 使用 `tmpfs` 挂载（`pg_tmpfs_ok == true`）：

```bash
set -euo pipefail
python3 - "${KUI34_OBS:?}" "${KUI34_RUN_ID:?}" <<'PY'
import json, pathlib, sys
d = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
if d.get("run_id") != sys.argv[2] or d.get("cleanup_ok") is not True or d.get("pg_tmpfs_ok") is not True:
    sys.exit(f"KUI-34 PG tmpfs proof failed: {d}")
print("KUI34_PG_TMPFS_OK")
PY
```

- [x] 核验共享观测 `${KUI34_OBS:?}` 中 PG17 运行期无匿名卷挂出（`pg_has_anon_volume == false`）：

```bash
set -euo pipefail
python3 - "${KUI34_OBS:?}" "${KUI34_RUN_ID:?}" <<'PY'
import json, pathlib, sys
d = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
if d.get("run_id") != sys.argv[2] or d.get("cleanup_ok") is not True or d.get("pg_has_anon_volume") is not False:
    sys.exit(f"KUI-34 PG no-anon-volume proof failed: {d}")
print("KUI34_NO_ANON_VOLUME_OK")
PY
```

- [x] 核验共享观测 `${KUI34_OBS:?}` 已绑定当前 `${KUI34_RUN_ID:?}` 且于三路资源盘点清零后原子写入 `cleanup_ok == true`：

```bash
set -euo pipefail
python3 - "${KUI34_OBS:?}" "${KUI34_RUN_ID:?}" <<'PY'
import json, pathlib, sys
d = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding="utf-8"))
if (d.get("run_id") != sys.argv[2] or d.get("cleanup_ok") is not True
    or d.get("predeleted_before_precheck") is not True):
    sys.exit(f"KUI-34 post-cleanup publication metadata check failed: {d}")
print("KUI34_POST_CLEANUP_PUBLISH_OK")
PY
```

- [x] 负控（直驱 `VER1` 预删先于 precheck，`U12-04`）：预设旧 `STALE_OBS` 并提取执行本计划真实 `KUI-34 VER1` 入口，通过 `PATH` docker shim 在**首次** `docker network inspect` 即现场记录 `STALE_OBS` 已被删除后返回传输错误，确认 `VER1` 退出非零且前后均不残留旧文件：

```bash
set -euo pipefail
TMPDIR_NEG="$(mktemp -d)"
trap 'rm -rf "$TMPDIR_NEG"' EXIT
PLAN_PATH="${KUI34_PLAN_FILE:-docs/plan/plan-20261212-kubernetes-readiness.md}"
test -f "$PLAN_PATH"
python3 - "$PLAN_PATH" "$TMPDIR_NEG/ver1.sh" <<'PY'
import pathlib, re, sys
text = pathlib.Path(sys.argv[1]).read_text(encoding="utf-8")
m_k34 = re.search(r"^### Task KUI-34:.*?(?=^### Task |\Z)", text, re.M | re.S)
if not m_k34:
    sys.exit("missing Task KUI-34 section")
blocks = re.findall(r"^```bash\n(.*?)^```", m_k34.group(0), re.M | re.S)
ver1 = next((b for b in blocks if "KUI34_SHARED_RUN_STAGED" in b and "assert_docker_absent" in b), None)
if not ver1:
    sys.exit("missing KUI-34 VER1 bash block")
pathlib.Path(sys.argv[2]).write_text(ver1, encoding="utf-8")
PY
STALE_OBS="${TMPDIR_NEG}/stale.obs.json"
PROBE_LOG="${TMPDIR_NEG}/first_inspect.log"
printf '{"run_id":"old","cleanup_ok":true}\n' > "$STALE_OBS"
mkdir -p "${TMPDIR_NEG}/bin"
cat > "${TMPDIR_NEG}/bin/docker" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
if [ "${1:-}" = "network" ] && [ "${2:-}" = "inspect" ]; then
  if [ ! -e "${PROBE_LOG:?}" ]; then
    if [ -e "${KUI34_OBS:?}" ]; then
      printf 'STALE_EXISTED_AT_FIRST_INSPECT=1\n' > "$PROBE_LOG"
    else
      printf 'STALE_EXISTED_AT_FIRST_INSPECT=0\n' > "$PROBE_LOG"
    fi
  fi
  echo "Cannot connect to the Docker daemon at unix:///tmp/kui34-shim.sock. Is the docker daemon running?" >&2
  exit 1
fi
if [ "${1:-}" = "container" ] || [ "${1:-}" = "network" ] || [ "${1:-}" = "volume" ]; then
  if [ "${2:-}" = "ls" ]; then
    exit 0
  fi
fi
echo "unexpected docker invocation in VER8 precheck probe: $*" >&2
exit 2
SH
chmod +x "${TMPDIR_NEG}/bin/docker"
set +e
PATH="${TMPDIR_NEG}/bin:${PATH}" KUI34_OBS="$STALE_OBS" KUI34_RUN_ID="kui34neg-$$" PROBE_LOG="$PROBE_LOG" /bin/bash "$TMPDIR_NEG/ver1.sh" 2>"${TMPDIR_NEG}/err.log"
neg_rc=$?
set -e
test "$neg_rc" -ne 0
grep -q "FAIL: docker transport/daemon error" "${TMPDIR_NEG}/err.log"
test -f "$PROBE_LOG"
grep -Fxq "STALE_EXISTED_AT_FIRST_INSPECT=0" "$PROBE_LOG"
test ! -e "$STALE_OBS"
echo "KUI34_PRECHECK_DELETE_NEG_OK"
```

**Dependencies:** `KUI-30`

**Deliverables:** Inherited

**Implementation write set:** `docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** docs/plan/plan-20261212-kubernetes-readiness.md, docs/plan/plan-status.md, docs/plan/README.md

**Docs and compatibility impact:** `N/A`（维护锁身份归属、PG17 tmpfs 与清理发布原子性验证卡，无源码或文档结构变更）。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited；遵守 `ER-14` 双路径清理全部临时网络、PG 容器（`--mount type=tmpfs` + `-v`）、init 容器与 FIFO。

**Performance budget:** 两个 `megaui-db-init` 容器在 `120s` 预算内全部完成退出；栅栏锁停等上限 `30s`。

**Estimated scope:** `S`（0 个生产落点，0 个生产文件；维护锁归属与卫生验证卡）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `none`（仅容器验收验证，无源码改动）

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=db-init 维护锁双初始化器精确归属、PG17 tmpfs 零匿名卷与清理后原子发布; recovery=revert; complete=yes; self-contained=yes; AC=7/8; VER=8/8; landing=0; prod-files=0; scope=S; deps=KUI-30; writeset=序列化于 KUI-30; release=REL-KUI-01 plan child; split-from=KUI-30; exception=N/A`

---

### Task KUI-04: `apps/collab-server` 生产禁用 dev 开关、`/readyz` 与平滑停机

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** 加固 `apps/collab-server` 运行时安全与生命周期边界：① 在 [`apps/collab-server/src/server.ts`](../../apps/collab-server/src/server.ts#L80-L90) 启动配置解析阶段显式检验：当 `process.env.NODE_ENV === "production"` 且 `process.env.MEGA_COLLAB_DEV_ALLOW_AUTHENTICATED === "1"` 时立即抛出具名可识别错误 **`COLLAB_DEV_AUTH_FORBIDDEN_IN_PRODUCTION`**（拒绝启动；仅在非 production 且需测试开发放行时允许原行为；配对 Compose 同步在 `../mega2` `KRD-19`/`KRD-30` 切换、并由 `KRD-36` 完成 `DEP-KUI-04` 联调交接）；② 在 [`apps/collab-server/src/internal-api.ts`](../../apps/collab-server/src/internal-api.ts) 与 `server.ts` 维护明确的生命周期状态并新增公开 **`GET /readyz`**：listening 就绪返回 `200 { status: "ready" }`，未 listen 或已进入 shutting-down 排空期返回 `503 { status: "draining" }`（保持 `/health` 返回存活）；③ 在 [`apps/collab-server/src/index.ts`](../../apps/collab-server/src/index.ts#L11-L28) 加固信号处理器防重入（重复 `SIGINT`/`SIGTERM` 只触发一次 `destroy()` 并带 `MEGA_COLLAB_SHUTDOWN_TIMEOUT_MS` 有界超时兜底退出，避免连接挂死卡死 Pod `terminationGracePeriodSeconds`）；④ 在 `apps/collab-server/src/k8s-lifecycle.test.ts` `(new)`（显式列入写集与预期文件表）完整覆盖生产拒绝、`/readyz` 状态切换、幂等重复信号与超时退出测试。

**Out of scope:** Inherited；Dockerfile 非 root 改造归 `KUI-18`；Collab 多副本 Redis HA 已登记 `DEFER-KUI-01`。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `collab-server/src/server.ts:82` 无条件信任 `MEGA_COLLAB_DEV_ALLOW_AUTHENTICATED === "1"`；`internal-api.ts` 无 `/readyz`；`index.ts:11-28` 多次收到 `SIGTERM` 会并发重入 `destroy()` 且无兜底超时 | `apps/collab-server/src/server.ts:80-120`、`apps/collab-server/src/internal-api.ts`、`apps/collab-server/src/index.ts:11-28` |

**Acceptance criteria:**

- [x] 在 `NODE_ENV=production` 环境下若设置 `MEGA_COLLAB_DEV_ALLOW_AUTHENTICATED=1` 则 `createCollabServer()` 启动即 fail-closed 报错 `COLLAB_DEV_AUTH_FORBIDDEN_IN_PRODUCTION`
- [x] 非生产环境下显式设置 `MEGA_COLLAB_DEV_ALLOW_AUTHENTICATED=1` 保持既有放行行为
- [x] `GET /readyz` 在服务启动完成 listen 后返回 HTTP `200`
- [x] 进入 `destroy()` 排空状态后 `GET /readyz` 立即返回 HTTP `503`
- [x] 连续发送两次终止信号仅执行一次幂等 `destroy()`
- [x] 进程在停机预算内以退出码 `0` 退出
- [x] 当连接清理超过停机有界超时上限时进程强制安全收尾退出而非无限挂死
- [x] 新增生命周期单测 `apps/collab-server/src/k8s-lifecycle.test.ts` `(new)` 全过

**Verification:**

- [x] `pnpm vitest run apps/collab-server/src/k8s-lifecycle.test.ts --reporter=verbose`（验证 `(new)` 生产禁用开关、`/readyz` 200/503、双信号幂等与超时退场）
- [x] `pnpm vitest run apps/collab-server/src/feishu-mode.test.ts --reporter=verbose`
- [x] `pnpm vitest run apps/collab-server/src/server.integration.test.ts --reporter=verbose`
- [x] `pnpm vitest run apps/collab-server/src/internal-api.test.ts --reporter=verbose`

**Dependencies:** `KUI-34`

**Deliverables:** Inherited

**Implementation write set:** `apps/collab-server/src/server.ts`、`apps/collab-server/src/internal-api.ts`、`apps/collab-server/src/index.ts`、`apps/collab-server/src/k8s-lifecycle.test.ts`、`docs/configuration.md`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** apps/collab-server/src/server.ts, apps/collab-server/src/internal-api.ts, apps/collab-server/src/index.ts, apps/collab-server/src/k8s-lifecycle.test.ts, docs/configuration.md

**Docs and compatibility impact:** 更新 [`docs/configuration.md`](../configuration.md) 说明 `MEGA_COLLAB_DEV_ALLOW_AUTHENTICATED=1` 在 `NODE_ENV=production` 已被阻断、推荐接入 `MEGA_COLLAB_AUTHZ_URL`、`GET /readyz` 用法及对应 Compose 调整需先于 `KUI-13` 在 `../mega2` `KRD-19`/`KRD-30`（及 `KRD-36`）完成。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 消除生产环境仅因环境变量配置错误导致的文档协作零鉴权高危风险（保持 `GC-11` 受控拒绝）。

**Performance budget:** 停机超时上限有界可配；`/readyz` `O(1)` 内存标志读无额外 IO。

**Estimated scope:** `M`（1 个落点：`apps/collab-server/src`；3 个生产文件 + 新增 1 个公开 `/readyz` 探针契约）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `none`（纯属 `apps/collab-server` 独立应用边界，遵循 `ADR-ARCH-01` 未被 `apps/web` 或共享包源码引用）

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=collab-server 生产禁用 dev 开关、/readyz 与停机; recovery=revert; complete=yes; self-contained=yes; AC=8/8; VER=4/8; landing=1; prod-files=3; scope=M; deps=KUI-34; writeset=序列化于 KUI-34; release=REL-KUI-01 plan child; split-from=N/A; exception=N/A`

---

### Task KUI-05: `apps/collab-server` `tsx` 运行时依赖与根 lockfile 同步

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** 仅处理运行时依赖分类：将 `tsx` 从 `apps/collab-server/package.json` 的 `devDependencies` 移入 `dependencies`，通过 CMD-10 同步根 `pnpm-lock.yaml` importer，以 frozen lockfile 安装验证可复现性，并从 `@megaui/collab-server` 运行时上下文实际加载 `tsx` 与 `@megaui/core`。Dockerfile 与容器生命周期验收拆入 `KUI-18`。

**Out of scope:** Inherited；`apps/collab-server/Dockerfile` 归 `KUI-18`，Yjs 房间持久协议保持不变。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `apps/collab-server/Dockerfile:37-46` 以 root 执行 `pnpm --filter @megaui/collab-server start`；`apps/collab-server/package.json:23` 将 `tsx@^4.23.15` 放在 `devDependencies`；`packages/core/package.json:8` 导出 `.ts` 源码 | `apps/collab-server/Dockerfile:1-46`、`apps/collab-server/package.json:9-29`、`packages/core/package.json:8` |

**Acceptance criteria:**

- [x] `apps/collab-server/package.json` 的 `tsx` 仅位于 `dependencies`（不在 `devDependencies`）
- [x] 根 `pnpm-lock.yaml` 通过 CMD-10 同步该依赖分类
- [x] `pnpm install --frozen-lockfile` 通过
- [x] `@megaui/collab-server` 运行时解析成功加载 `tsx` 与 `@megaui/core`

**Verification:**

- [x] `pnpm install --frozen-lockfile`
- [x] `node -e 'const p=require("./apps/collab-server/package.json"); if(!p.dependencies?.tsx || p.devDependencies?.tsx) process.exit(1)'`
- [x] `pnpm --filter @megaui/collab-server exec tsx -e "import '@megaui/core'; console.log('OK')"`

**Dependencies:** `KUI-04`

**Deliverables:** Inherited

**Implementation write set:** `apps/collab-server/package.json`、`pnpm-lock.yaml`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** apps/collab-server/package.json, pnpm-lock.yaml

**Docs and compatibility impact:** `N/A`（仅调整包内运行时依赖分类，不改变配置或 HTTP 契约）。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited；消除 root 容器运行风险及包裹进程信号吞吐缺陷。

**Performance budget:** Inherited

**Estimated scope:** `S`（2 个落点：`apps/collab-server` 与根 lockfile；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-1: pnpm-lock.yaml importer updated by moving tsx to dependencies`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=collab-server tsx 运行时依赖与 lockfile; recovery=revert; complete=yes; self-contained=yes; AC=4/8; VER=3/8; landing=2; prod-files=2; scope=S; deps=KUI-04; writeset=序列化于 KUI-04; release=REL-KUI-01 plan child; split-from=N/A; exception=N/A`

---

### Task KUI-18: `apps/collab-server` Dockerfile 非 Root 配置与严格 HTTP 探针

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** **自 `KUI-05` 拆出（G-09）**。仅负责 Dockerfile 的非 root UID 与 `TSX_TSCONFIG_PATH`，以及真实镜像的模块解析和严格 HTTP 探针。所有 curl 均使用 `--connect-timeout 2 --max-time 3` 并比较精确 HTTP `200`；silent listener 与 `302` redirect 必须在 wall-clock budget 内失败。Direct Node PID 1 与信号生命周期拆入 `KUI-20`。 root 执行 `corepack prepare` 前设 `ENV COREPACK_HOME=/usr/local/share/corepack`，运行阶段继承此路径及完整缓存。确认 UID 1001 可读不可写且禁网执行 `pnpm --version` 成功，无需写入用户目录。

**Out of scope:** Inherited；direct `CMD` 与信号状态归 `KUI-20`，依赖分类归 `KUI-05`。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 当前 Dockerfile 以 root 经 pnpm 间接启动，模块解析依赖 tsconfig；无超时的 curl 可被 silent listener 挂住，redirect 不能证明精确 `200` | `apps/collab-server/Dockerfile:30-46`、`packages/core/package.json:8` |

**Acceptance criteria:**

- [x] A01 Dockerfile 设置 `ENV TSX_TSCONFIG_PATH=/app/apps/collab-server/tsconfig.json`
- [x] A02 Dockerfile 运行阶段使用 `USER 1001:1001`
- [x] A03 容器导入 `@megaui/core` 时日志无 `ERR_MODULE_NOT_FOUND`
- [x] A04 `/health` 在请求超时内返回精确 HTTP `200`
- [x] A05 `/readyz` 在请求超时内返回精确 HTTP `200`
- [x] A06 静默 TCP 连接在限时内被判失败。
- [x] A07 HTTP 200 响应体挂起在限时内被判失败。
- [x] A08 不跟随 HTTP 302。

- [x] A09 UID 1001 可在禁网下从只读的全局 Corepack 缓存启动 pnpm。

**Verification:**

- [x] V01 `build_pin megaui-collab-kui18 KUI18 -f apps/collab-server/Dockerfile .`
- [x] V02 `test "$(docker run --rm --entrypoint id "$KUI18_IMAGE_ID" -u)" = "1001"`
- [x] V03 `docker image inspect --format '{{.Config.User}}' "$KUI18_IMAGE_ID" | grep -Fxq '1001:1001'`
- [x] V04 `docker image inspect --format '{{json .Config.Env}}' "$KUI18_IMAGE_ID" | jq -e 'index("TSX_TSCONFIG_PATH=/app/apps/collab-server/tsconfig.json") != null'`
- [x] V05 HTTP18 初始 `/readyz` 在截止前返回 200。
- [x] V06 HTTP18 `/health` 在余量内返回 200。
- [x] V07 HTTP18 最终 `/readyz` 在余量内返回 200。
- [x] V08 HTTP18 无 `ERR_MODULE_NOT_FOUND` 日志。

`HTTP18` 共用入口

```bash
set -euo pipefail
check_pin KUI18 "$KUI18_TAG" "$KUI18_IMAGE_ID"
RUN_NONCE=$(fixture_nonce)
trap 'trap "" INT HUP TERM; fixture_cleanup "$RUN_NONCE" || exit 1' EXIT
trap 'exit 130' INT TERM HUP
CID=$(fixture_start "$KUI18_IMAGE_ID" -p 127.0.0.1::7002 -e MEGA_COLLAB_INTERNAL_TOKEN=test-token -e MEGA_COLLAB_AUTHZ_URL=http://127.0.0.1:7001/api/internal/collab/access)
ADDR=$(docker port "$CID" 7002/tcp)
[[ "$ADDR" =~ ^127\.0\.0\.1:[0-9]+$ ]]











test "$(docker inspect -f '{{.Image}}' "$CID")" = "$KUI18_IMAGE_ID"
READY=0
CODE=000
DEADLINE=$(( $(date +%s) + 30 ))
while [ "$(date +%s)" -lt "$DEADLINE" ]; do
  remaining=$((DEADLINE - $(date +%s)))
  if [ "$remaining" -le 0 ]; then break; fi
  if [ "$remaining" -gt 3 ]; then remaining=3; fi
  if CODE=$(curl -sS --connect-timeout 2 --max-time "$remaining" -o /dev/null -w '%{http_code}' http://${ADDR}/readyz) && [ "$CODE" = 200 ] && [ "$(date +%s)" -le "$DEADLINE" ]; then
    READY=1; break
  fi
  if [ "$(date +%s)" -lt "$DEADLINE" ]; then sleep 1; fi


done
test "$READY" -eq 1
test "$CODE" = "200"
for endpoint in health readyz; do
  remaining=$((DEADLINE - $(date +%s)))
  test "$remaining" -gt 0
  if [ "$remaining" -gt 3 ]; then remaining=3; fi
  CODE=$(curl -sS --connect-timeout 2 --max-time "$remaining" -o /dev/null -w '%{http_code}' "http://${ADDR}/$endpoint")
  test "$CODE" = "200"
  test "$(date +%s)" -lt "$DEADLINE"
done



LOGS=$(docker logs "$CID" 2>&1)
if grep -q 'ERR_MODULE_NOT_FOUND' <<<"$LOGS"; then
  echo "FAIL: ERR_MODULE_NOT_FOUND in container logs" >&2
  exit 1
fi
```

- [x] V09 TCP18 静默连接：curl 退出 28。
- [x] V10 TCP18 静默连接：状态码符合预期。
- [x] V11 TCP18 静默连接：耗时不低于 2 秒。
- [x] V12 TCP18 静默连接：耗时不超过 10 秒。
- [x] V13 TCP18 静默连接：收到 ACCEPTED 标志。
- [x] V14 TCP18 只收到 200 响应头：curl 退出 28。
- [x] V15 TCP18 只收到 200 响应头：状态码符合预期。
- [x] V16 TCP18 只收到 200 响应头：耗时不低于 2 秒。
- [x] V17 TCP18 只收到 200 响应头：耗时不超过 10 秒。
- [x] V18 TCP18 只收到 200 响应头：收到 ACCEPTED 标志。

`TCP18` 共用入口

```bash
set -euo pipefail
for expected in 000 200; do (
export expected
WORKDIR=$(mktemp -d)
READY="$WORKDIR/ready"
ACCEPTED="$WORKDIR/accepted"
LISTENER_PID=""
trap 'kill "$LISTENER_PID" >/dev/null 2>&1 || true; rm -rf "$WORKDIR"' EXIT
export READY ACCEPTED
python3 - <<'PY' &
import os
import socket
from pathlib import Path
s = socket.socket()
s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
s.bind(("127.0.0.1", 0))
s.listen(1)
ready = Path(os.environ["READY"])
tmp = ready.with_suffix(".tmp")
tmp.write_text(str(s.getsockname()[1]))
os.replace(tmp, ready)
s.settimeout(15)
conn, _ = s.accept()
Path(os.environ["ACCEPTED"]).write_text("accepted")
if os.environ["expected"] == "200":
    conn.recv(8192)
    conn.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: 4\r\nConnection: close\r\n\r\n")
import time
time.sleep(5)
conn.close()
s.close()
PY
LISTENER_PID=$!
for _ in $(seq 1 5); do
  [ -s "$READY" ] && break
  sleep 1
done
test -s "$READY"
PORT=$(cat "$READY")
START=$(date +%s)
set +e
CODE=$(curl -sS --connect-timeout 2 --max-time 3 -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PORT}/health")
RC=$?
set -e
test "$RC" -eq 28
test "$CODE" = "$expected"
END=$(date +%s)
ELAPSED=$((END - START))
test "$ELAPSED" -ge 2
test "$ELAPSED" -le 10
for _ in $(seq 1 2); do
  [ -f "$ACCEPTED" ] && break
  sleep 1
done
test -f "$ACCEPTED"
); done
```

- [x] V19 Redirect18 不跟随重定向，精确返回 302。
- [x] V20 Redirect18 服务端产生 SERVED 标志。

`Redirect18` 共用入口

```bash
set -euo pipefail
WORKDIR=$(mktemp -d)
READY="$WORKDIR/ready"
SERVED="$WORKDIR/served"
LISTENER_PID=""
trap 'kill "$LISTENER_PID" >/dev/null 2>&1 || true; rm -rf "$WORKDIR"' EXIT
export READY SERVED
python3 - <<'PY' &
import os
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        Path(os.environ["SERVED"]).write_text("302")
        self.send_response(302)
        self.send_header("Location", "/health")
        self.end_headers()
server = HTTPServer(("127.0.0.1", 0), H)
ready = Path(os.environ["READY"])
tmp = ready.with_suffix(".tmp")
tmp.write_text(str(server.server_address[1]))
os.replace(tmp, ready)
server.serve_forever()
PY
LISTENER_PID=$!
for _ in $(seq 1 5); do
  [ -s "$READY" ] && break
  sleep 1
done
test -s "$READY"
PORT=$(cat "$READY")
CODE=$(curl -sS --connect-timeout 2 --max-time 3 -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PORT}/readyz" )
test "$CODE" = "302"
test "$CODE" != "200"
test -f "$SERVED"
```

`Offline18` 共用准备命令为 `check_pin KUI18 "$KUI18_TAG" "$KUI18_IMAGE_ID"`，失败立即中止。

- [x] V21 Offline18 `COREPACK_HOME` 路径正确。 `docker run --rm --network none --user 1001:1001 --entrypoint sh "$KUI18_IMAGE_ID" -ec 'test "$COREPACK_HOME" = /usr/local/share/corepack'`
- [x] V22 Offline18 缓存目录可读。 `docker run --rm --network none --user 1001:1001 --entrypoint sh "$KUI18_IMAGE_ID" -ec 'test -r "$COREPACK_HOME"'`
- [x] V23 Offline18 缓存目录不可写。 `docker run --rm --network none --user 1001:1001 --entrypoint sh "$KUI18_IMAGE_ID" -ec 'test ! -w "$COREPACK_HOME"'`
- [x] V24 Offline18 断网执行 `pnpm --version` 成功。 `docker run --rm --network none --user 1001:1001 --entrypoint sh "$KUI18_IMAGE_ID" -ec 'pnpm --version'`

**判据规范（非计数正文）:**

`EX-02` 对应 `HTTP18`、`TCP18`、`Redirect18`、`Offline18`。下列编号分别引用本卡上方同号验收条件和验证命令。标有共用入口的项目按对应脚本内的版本、情景和断言分别判定，保留同一次运行的逐项结果。其余项目使用同号命令。禁止用脚本总体退出码代替单项结果。 执行前按下表建立仓外逐项副本，在共用脚本内每个成功断言之后插入 `printf "PASS Vnn\n" >&3`（循环按版本与场景换为本表对应编号，已有同号输出不重复）。复用断言须分别记录各判据，保留原命令及失败传播，不开启 xtrace。用 `bash -euo pipefail runner.sh 3>checks`，收集器只接收同卡固定编号行，按编号排序与本表全部 V 编号逐行 cmp，缺失、重复、意外编号或任一入口失败均拒绝。

- AC　`A01`、`A02`、`A03`、`A04`、`A05`、`A06`、`A07`、`A08`、`A09`
- VER　`V01`、`V02`、`V03`、`V04`、`V05`、`V06`、`V07`、`V08`、`V09`、`V10`
- VER　`V11`、`V12`、`V13`、`V14`、`V15`、`V16`、`V17`、`V18`、`V19`、`V20`
- VER　`V21`、`V22`、`V23`、`V24`

**Dependencies:** `KUI-05`

**Deliverables:** Inherited

**Implementation write set:** `apps/collab-server/Dockerfile`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** apps/collab-server/Dockerfile

**Docs and compatibility impact:** `N/A`（运行配置说明由 `KUI-20` 汇总）。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 容器以非 root 运行，测试 token 仅为非敏感 dummy 值。

**Performance budget:** 单次 curl 连接/总时长上限为 `2s`/`3s`，总探针 wall-clock 上限为 `30s`。

**Estimated scope:** `S`（1 个落点：`apps/collab-server`；1 个生产 Dockerfile）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `none`（仅修改独立应用 Dockerfile）

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=collab-server Dockerfile 配置与严格 HTTP 探针; recovery=revert; complete=yes; self-contained=yes; AC=9/8@EX-02; VER=24/8@EX-02; landing=1; prod-files=1; scope=S; deps=KUI-05; writeset=序列化于 KUI-05; release=REL-KUI-01 plan child; split-from=KUI-05; exception=EX-02`

---

### Task KUI-20: `apps/collab-server` Direct Node PID 1 与信号生命周期

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** **自 `KUI-18` 拆出（G-09）**。负责 Dockerfile 的 direct Node PID 1 `CMD`、独立 `SIGTERM` 状态谓词与 `SIGKILL` 负控制。`docs/configuration.md` 同步非 root/direct Node 启动和停止语义。探针沿用 `KUI-18` 的严格 curl 超时，所有退出检查均在清理前完成。以本次新建 KUI20 候选重测上次入口变更前的 UID、TSX 与就绪探针基线。

**Out of scope:** Inherited；UID、tsconfig 与 HTTP 探针归 `KUI-18`，应用源码生命周期归 `KUI-04`。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 当前 pnpm 包裹进程会遮蔽 PID 1 信号；退出码、OOM、状态与耗时是独立可失败谓词 | `apps/collab-server/Dockerfile:36-46` |

**Acceptance criteria:**

- [x] A01 默认 `CMD` 为 `["node", "--import", "tsx", "src/index.ts"]`
- [x] A02 `SIGTERM` 驱动 `State.Status = "exited"`
- [x] A03 `SIGTERM` `ExitCode = 0`
- [x] A04 `SIGTERM` `OOMKilled = false`
- [x] A05 `SIGTERM` 退出在 `elapsed < 10s` 内完成
- [x] A06 `SIGKILL` 返回非零退出码

**Verification:**

- [x] V01 `build_pin megaui-collab-kui20 KUI20 -f apps/collab-server/Dockerfile .`
- [x] V02 `docker image inspect --format '{{json .Config.Cmd}}' "$KUI20_IMAGE_ID" | jq -e '. == ["node","--import","tsx","src/index.ts"]'`
- [x] V03 TERM20 信号前服务已通过就绪检查。
- [x] V04 TERM20 `test "$STATUS" = "exited"`。
- [x] V05 TERM20 `test "$EXIT_CODE" -eq 0`。
- [x] V06 TERM20 `test "$OOM_KILLED" = "false"`。
- [x] V07 TERM20 `test "$ELAPSED" -lt 10`。

`TERM20` 共用入口

```bash
set -euo pipefail
check_pin KUI20 "$KUI20_TAG" "$KUI20_IMAGE_ID"
RUN_NONCE=$(fixture_nonce)
trap 'trap "" INT HUP TERM; fixture_cleanup "$RUN_NONCE" || exit 1' EXIT
trap 'exit 130' INT TERM HUP
CID=$(fixture_start "$KUI20_IMAGE_ID" -p 127.0.0.1::7002 -e MEGA_COLLAB_INTERNAL_TOKEN=test-token -e MEGA_COLLAB_AUTHZ_URL=http://127.0.0.1:7001/api/internal/collab/access)
ADDR=$(docker port "$CID" 7002/tcp)
[[ "$ADDR" =~ ^127\.0\.0\.1:[0-9]+$ ]]











test "$(docker inspect -f '{{.Image}}' "$CID")" = "$KUI20_IMAGE_ID"
READY=0
CODE=000
DEADLINE=$(( $(date +%s) + 30 ))
while [ "$(date +%s)" -lt "$DEADLINE" ]; do
  remaining=$((DEADLINE - $(date +%s)))
  if [ "$remaining" -le 0 ]; then break; fi
  if [ "$remaining" -gt 3 ]; then remaining=3; fi
  if CODE=$(curl -sS --connect-timeout 2 --max-time "$remaining" -o /dev/null -w '%{http_code}' http://${ADDR}/readyz) && [ "$CODE" = 200 ] && [ "$(date +%s)" -le "$DEADLINE" ]; then
    READY=1; break
  fi
  if [ "$(date +%s)" -lt "$DEADLINE" ]; then sleep 1; fi


done
test "$READY" -eq 1
test "$CODE" = "200"
T0=$(date +%s)
docker kill --signal=TERM "$CID"
DONE=0
for _ in $(seq 1 15); do
  STATUS=$(docker inspect -f '{{.State.Status}}' "$CID")
  if [ "$STATUS" = "exited" ]; then DONE=1; break; fi
  sleep 1
done
test "$DONE" -eq 1
EXIT_CODE=$(docker inspect -f '{{.State.ExitCode}}' "$CID")
OOM_KILLED=$(docker inspect -f '{{.State.OOMKilled}}' "$CID")
ELAPSED=$(( $(date +%s) - T0 ))
test "$STATUS" = "exited"
test "$EXIT_CODE" -eq 0
test "$OOM_KILLED" = "false"
test "$ELAPSED" -lt 10
```

- [x] V08 KILL20 信号前 `test "$STATUS" = "running"`。
- [x] V09 KILL20 在有界轮询内进入 exited。
- [x] V10 KILL20 `test "$EXIT_CODE" -ne 0`。

`KILL20` 共用入口

```bash
set -euo pipefail
check_pin KUI20 "$KUI20_TAG" "$KUI20_IMAGE_ID"
RUN_NONCE=$(fixture_nonce)
trap 'trap "" INT HUP TERM; fixture_cleanup "$RUN_NONCE" || exit 1' EXIT
trap 'exit 130' INT TERM HUP
CID=$(fixture_start "$KUI20_IMAGE_ID" -e MEGA_COLLAB_INTERNAL_TOKEN=test-token -e MEGA_COLLAB_AUTHZ_URL=http://127.0.0.1:7001/api/internal/collab/access)











test "$(docker inspect -f '{{.Image}}' "$CID")" = "$KUI20_IMAGE_ID"
STATUS=$(docker inspect -f '{{.State.Status}}' "$CID")
test "$STATUS" = "running"
docker kill --signal=KILL "$CID"
DONE=0
for _ in $(seq 1 15); do
  STATUS=$(docker inspect -f '{{.State.Status}}' "$CID")
  if [ "$STATUS" = "exited" ]; then DONE=1; break; fi
  sleep 1
done
test "$DONE" -eq 1
EXIT_CODE=$(docker inspect -f '{{.State.ExitCode}}' "$CID")
test "$EXIT_CODE" -ne 0
```

- [x] V11 `test "$(docker run --rm --entrypoint id "$KUI20_IMAGE_ID" -u)" = 1001`
- [x] V12 `docker image inspect --format '{{json .Config.Env}}' "$KUI20_IMAGE_ID" | jq -e 'index("TSX_TSCONFIG_PATH=/app/apps/collab-server/tsconfig.json") != null'`

**判据规范（非计数正文）:**

`EX-03` 对应 `TERM20`、`KILL20`。下列编号分别引用本卡上方同号验收条件和验证命令。标有共用入口的项目按对应脚本内的版本、情景和断言分别判定，保留同一次运行的逐项结果。其余项目使用同号命令。禁止用脚本总体退出码代替单项结果。 执行前按下表建立仓外逐项副本，在共用脚本内每个成功断言之后插入 `printf "PASS Vnn\n" >&3`（循环按版本与场景换为本表对应编号，已有同号输出不重复）。复用断言须分别记录各判据，保留原命令及失败传播，不开启 xtrace。用 `bash -euo pipefail runner.sh 3>checks`，收集器只接收同卡固定编号行，按编号排序与本表全部 V 编号逐行 cmp，缺失、重复、意外编号或任一入口失败均拒绝。

- AC　`A01`、`A02`、`A03`、`A04`、`A05`、`A06`
- VER　`V01`、`V02`、`V03`、`V04`、`V05`、`V06`、`V07`、`V08`、`V09`、`V10`
- VER　`V11`、`V12`

**Dependencies:** `KUI-18`

**Deliverables:** Inherited

**Implementation write set:** `apps/collab-server/Dockerfile`、`docs/configuration.md`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** apps/collab-server/Dockerfile, docs/configuration.md

**Docs and compatibility impact:** 更新 `docs/configuration.md` 的 direct Node PID 1、探针与信号停止语义。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 异常退出不会被记为成功，测试 token 仅为 dummy 值。

**Performance budget:** `SIGTERM` 退出上限 `< 10s`，轮询上限 `15s`。

**Estimated scope:** `S`（1 个落点：`apps/collab-server`；1 个生产 Dockerfile）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `none`（仅修改独立应用 Dockerfile）

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=collab-server direct Node PID 1 与信号生命周期; recovery=revert; complete=yes; self-contained=yes; AC=6/8; VER=12/8@EX-03; landing=1; prod-files=1; scope=S; deps=KUI-18; writeset=序列化于 KUI-18; release=REL-KUI-01 plan child; split-from=KUI-18; exception=EX-03`

---

### Task KUI-06: Web `/api/livez`（保持 `instrumentation.ts` 零变动）与无库响应契约

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** **实现 `/api/livez` 存活路由与匿名白名单，并保持 `apps/web/instrumentation.ts` 字节零变动（`v0.9` 将 `.next/standalone` 构建与实际进程断库/停机验证拆入后续卡 `KUI-32` 以闭合 `U8-02`）。** ① 新增 `apps/web/app/api/livez/route.ts` `(new)`，实现 `GET` 与 `HEAD`：零 `@megaui/database`、零 PG 查询、零外部 IO，固定返回 HTTP `200`（`Cache-Control: no-cache, no-store, must-revalidate`）；② 在 [`apps/web/middlewares/auth.ts`](../../apps/web/middlewares/auth.ts#L50) 将 `{ pattern: /^\/api\/livez$/i }` 加入公开路由白名单；③ **严格保持 `apps/web/instrumentation.ts` 字节完全零改动**；④ 新增 `apps/web/tests/unit/livez-route.test.ts` `(new)` 验证 `/api/livez` 返回 `200`、防缓存头与无 DB 失败时仍 `200`。

**Out of scope:** Inherited；绝不修改 `apps/web/instrumentation.ts`；不更改 `/api/health` 既定 DB 校验语义；clean `.next/standalone` 构建启动与真实 `SIGTERM` 实测归后续卡 `KUI-32`。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `apps/web/app/api/health/route.ts` 原意是 PG 查询失败返回 `503`，实际只构造查询，断库仍回 200（见本卡证据，由 KUI-37 修复）；`middlewares/auth.ts:50` 仅公开 `/api/health`；`instrumentation.ts:12-13` 受 `feishu-login-shutdown.spec.ts:46-50` 守卫 | `apps/web/app/api/health/route.ts:14-63`、`apps/web/middlewares/auth.ts:50`、`apps/web/instrumentation.ts:1-37` |

**Acceptance criteria:**

- [x] `apps/web/app/api/livez/route.ts` `(new)` 的 `GET` 与 `HEAD` 请求均返回 HTTP `200`
- [x] `apps/web/app/api/livez/route.ts` 响应包含 `Cache-Control: no-cache, no-store, must-revalidate` 防缓存头
- [x] `apps/web/app/api/livez/route.ts` 源码零 `@megaui/database` / PG 查询调用
- [x] `apps/web/middlewares/auth.ts` 放行匿名访问 `/api/livez`
- [x] `apps/web/instrumentation.ts` 相对于 `$CARD_BASE` 保持字节零改动

**Verification:**

- [x] `pnpm vitest run apps/web/tests/unit/livez-route.test.ts --reporter=verbose`（验证 `/api/livez` 200 与 `no-store`）
- [x] `pnpm vitest run apps/web/tests/unit/auth-middleware-feishu.test.ts --reporter=verbose`（验证中间件匿名放行）
- [x] 使用三分支 `rg` 守卫确认 `apps/web/app/api/livez/route.ts` 零数据库依赖引用：

```bash
set -euo pipefail
if rg -n "@megaui/database|getDb|SELECT 1" apps/web/app/api/livez/route.ts; then
  echo "FAIL: /api/livez references database"; exit 1
else
  rc=$?
  if [ "$rc" -ne 1 ]; then echo "ERROR: rg failed with exit $rc"; exit "$rc"; fi
  echo "OK: /api/livez is database-free"
fi
```

- [x] `libra diff --no-pager --exit-code "$CARD_BASE" -- apps/web/instrumentation.ts`

**Dependencies:** `KUI-20`

**Deliverables:** Inherited

**Implementation write set:** `apps/web/app/api/livez/route.ts`、`apps/web/middlewares/auth.ts`、`apps/web/tests/unit/livez-route.test.ts`、`docs/configuration.md`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** apps/web/app/api/livez/route.ts, apps/web/middlewares/auth.ts, apps/web/tests/unit/livez-route.test.ts, docs/configuration.md

**Docs and compatibility impact:** 记录 /api/livez 匿名 GET/HEAD 及无库契约，KUI-32 补充真实进程验证。 同卡同步 `docs/configuration.md`。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** `/api/livez` 仅输出应用名与状态字面量，禁止泄露主机名、PID、内存细节或连接参数（承袭 `WA-01`）。

**Performance budget:** `/api/livez` 单次 O(1) 内存响应 `< 1ms`。

**Estimated scope:** `M`（2 个落点：`apps/web/app/api/livez`、`apps/web/middlewares`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `none`（纯存活路由与公开白名单，standalone 实测与 `T-5` 全量门在后续卡 `KUI-32` 触发）

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=Web /api/livez（不改 instrumentation.ts）与无库响应契约; recovery=revert; complete=yes; self-contained=yes; AC=5/8; VER=4/8; landing=2; prod-files=2; scope=M; deps=KUI-20; writeset=序列化于 KUI-20; release=REL-KUI-01 plan child; split-from=N/A; exception=N/A`

---

### Task KUI-37: Web 就绪路由的数据库查询与响应契约

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** 修复 `/api/health`，GET 和 HEAD 每次 await Drizzle execute 执行只读 `SELECT 1`。保持公开访问，执行成功 200，拒绝 503。新增路由单测覆盖两个分支。就绪行为、路由回归与产品文档同卡交付，一次 revert 恢复。

**Out of scope:** Inherited。严禁修改 `apps/web/instrumentation.ts`。不变更存活路由、身份策略及连接池配置。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `KUI-06` 实测 GET 和 HEAD 在 PG 拒绝连接时误报 200 | `apps/web/app/api/health/route.ts` 的 select 对象没有 then，未执行查询 |

**Acceptance criteria:**

- [x] A01 `/api/health` GET 每次实际调用数据库执行 `SELECT 1`
- [x] A02 `/api/health` HEAD 每次实际调用数据库执行 `SELECT 1`
- [x] A03 GET 的 JSON 结构与既有契约一致
- [x] A04 GET 的失败响应不泄露底层错误详情
- [x] A05 GET 保持既有禁缓存响应头
- [x] A06 HEAD 保持既有禁缓存响应头
- [x] A07 HEAD 响应体为空

**Verification:**

- [x] V01 `CI=true pnpm vitest run apps/web/tests/unit/health-route.test.ts --reporter=verbose`
- [x] V02 在 V01 内独立核验 GET 查询成功返回 HTTP 200
- [x] V03 在 V01 内独立核验 GET 查询拒绝返回 HTTP 503
- [x] V04 在 V01 内独立核验 HEAD 查询成功返回 HTTP 200
- [x] V05 在 V01 内独立核验 HEAD 查询拒绝返回 HTTP 503

**Dependencies:** `KUI-06`

**Deliverables:** Inherited

**Implementation write set:** `apps/web/app/api/health/route.ts`、`apps/web/tests/unit/health-route.test.ts`、`docs/configuration.md`、`README.md`、`README.zh.md`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** apps/web/app/api/health/route.ts, apps/web/tests/unit/health-route.test.ts, docs/configuration.md, README.md, README.zh.md

**Docs and compatibility impact:** 同步 `README.zh.md`、`README.md` 与 [`docs/configuration.md`](../configuration.md)，纠正 liveness 指引，说明现有 readiness 的断库修复、探针超时与连接释放的区别。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 错误仅返回现有脱敏结构。

**Performance budget:** 单次只读查询，沿用连接池时限。网络黑洞下 kubelet 超时不代表服务端请求取消。

**Estimated scope:** `M`（1 个生产落点，1 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-5: 显式要求跑全量 CMD-05，覆盖公开探针及其调用方`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=Web 就绪路由的数据库查询与响应契约; recovery=revert; complete=yes; self-contained=yes; AC=7/8; VER=5/8; landing=1; prod-files=1; scope=M; deps=KUI-06; writeset=序列化于 KUI-06; release=REL-KUI-01 plan child; split-from=KUI-32; exception=N/A`

---

### Task KUI-32: Web standalone 断库与停机契约

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** 新增 `apps/web/tests/contract/standalone-shutdown.spec.ts`，以独占的干净构建输出和临时 Docker PostgreSQL 在同一真实进程上做断库对照和 SIGTERM 演练。V01 前隔离旧构建并禁用构建缓存。V03、V04 是 V02 内独立计数的强制检查，任一失败即拒绝通过，分别记录。该进程演练与飞书停机非回归同卡验证，恢复只撤销演练及对应文档。

**Out of scope:** Inherited。严禁修改 `apps/web/instrumentation.ts`。不修改产品代码，健康查询和对应单测由 KUI-37 完整交付。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 现有真实进程停机回归覆盖飞书模式，仍需验证断库时的探针和停机 | `apps/web/tests/contract/feishu-login-shutdown.spec.ts` |

**Acceptance criteria:**

- [x] A01 隔离 PG 在线时 GET `/api/health` 返回 200
- [x] A02 隔离 PG 在线时 HEAD `/api/health` 返回 200
- [x] A03 断开该 PG 后 GET `/api/health` 返回 503
- [x] A04 断开该 PG 后 HEAD `/api/health` 返回 503
- [x] A05 同一断库期间 GET `/api/livez` 持续返回 200
- [x] A06 同一断库期间 HEAD `/api/livez` 持续返回 200
- [x] A07 standalone 收到 SIGTERM 后在 10 秒内退出
- [x] A08 standalone 的 Node 子进程 exit 事件精确匹配 `{code: 143, signal: null}`（Next 16.5.1 完成清理后的主动退出，拒绝直接被信号杀死）

**Verification:**

- [x] V01 `pnpm turbo run build --filter=@megaui/web`
- [x] V02 `CI=true pnpm vitest run apps/web/tests/contract/standalone-shutdown.spec.ts --reporter=verbose`
- [x] V03 在 V02 对应测试中单独核对实际启动的子进程为 `node apps/web/.next/standalone/apps/web/server.js`，留存 PID。
- [x] V04 在 V02 自然退出后独立检查进程组不存在（向负 PGID 发信号 0 只接受 ESRCH），在兜底清理前取证。
- [x] V05 `CI=true pnpm vitest run apps/web/tests/contract/feishu-login-shutdown.spec.ts --reporter=verbose`

**Dependencies:** `KUI-37`

**Deliverables:** Inherited

**Implementation write set:** `apps/web/tests/contract/standalone-shutdown.spec.ts`、`docs/configuration.md`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** apps/web/tests/contract/standalone-shutdown.spec.ts, docs/configuration.md

**Docs and compatibility impact:** 在 [`docs/configuration.md`](../configuration.md) 补充 standalone 演练步骤和 Next 16.5.1 清理后主动退出 143 的判据，分别验证 livenessProbe 的 `/api/livez` 和 readinessProbe 的 `/api/health`。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 按 ER-14 在成功与失败路径清理隔离 PG、进程组和临时目录，不记录连接串。

**Performance budget:** SIGTERM 停机预算 10 秒。

**Estimated scope:** `S`（0 个生产落点，0 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-5: 显式要求跑全量 CMD-05，覆盖公开探针及其调用方`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=Web standalone 断库与停机契约; recovery=revert; complete=yes; self-contained=yes; AC=8/8; VER=5/8; landing=0; prod-files=0; scope=S; deps=KUI-37; writeset=序列化于 KUI-37; release=REL-KUI-01 plan child; split-from=KUI-06; exception=N/A`

---

### Task KUI-07: `rateLimit` Schema 与前滚迁移 `0039`

**Task type:** `migration`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** 仅负责 `packages/database/src/schema/auth/auth.ts` 的 `rateLimit` 及其经 `auth/index.ts` 的包根公开导出、前滚 `0039_*.sql`、snapshot、journal 与 `packages/database/src/migrate.test.ts` 中的 `"rate_limit"` 清单项。迁移分别验证 `0038 -> 0039` 升级、幂等重跑和中断前滚恢复。`userPresence` 与 `internalEmailIdempotency` 分别拆入 `KUI-21`、`KUI-22`、`KUI-24`，角色授权归 `KUI-19`。 本表在 0039 一次定义 `last_request` 的独立 B-tree 索引，同步 schema 与 snapshot。

**Preconditions（运行测试前强制完成，不计入 VER 数）：** 必须先运行 `pnpm install --frozen-lockfile`，再运行 `node -p "require('./packages/auth/node_modules/better-auth/package.json').version"` 并断言输出严格为 `1.7.30`；未满足时不得执行本卡运行测试。

**Out of scope:** Inherited；`userPresence` 归 `KUI-21`，`internalEmailIdempotency` 归 `KUI-22`/`KUI-24`，角色授权归 `KUI-19`，Auth 与 Presence 接入分归 `KUI-08` 与 `KUI-09`。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `packages/database/drizzle/meta/_journal.json` 末项为 `idx=38`；`better-auth@1.7.30` `@better-auth/core` 要求 `rateLimit` 含 JS 属性 `key`/`count`/`lastRequest`（见 R1 `U04`/`U-P2-1`）；`role-scope.ts` 仅检验禁止过高权限，不核验 DML-only 角色具备实际读写授权 | `packages/database/drizzle/meta/_journal.json`、`packages/database/src/migrate.test.ts:44`、`packages/database/src/role-scope.ts:14-120` |

**Acceptance criteria:**

- [x] `rateLimit` 匹配 `better-auth@1.7.30` 的 `{ id, key, count, lastRequest }`（`lastRequest` 对应 `bigint` 的 number 模式）
- [x] `rate_limit.last_request` 有按过期时间取页的 B-tree 索引
- [x] `0039_*.sql` 不含 `CREATE EXTENSION`
- [x] `0039_*.sql` 不含硬编码角色 `GRANT`
- [x] `EXPECTED_PUBLIC_TABLES` 在 `packages/database/src/migrate.test.ts` 中新增 `"rate_limit"`
- [x] 隔离 PG 从 `0038` 升级到 `0039` 后真实插入重复的 `rate_limit.key` 得到唯一约束错误 `23505`
- [x] `0039` 幂等重跑通过
- [x] `0039` 中断前滚恢复通过

**Verification:**

- [x] `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose`（验证 `0038->0039` 升级、幂等重跑与中断恢复） 验证 snapshot 和 pg_indexes 一致，在大量有效记录及少量过期记录下通过 EXPLAIN 检查选择性清理使用 `last_request` 索引。
- [x] `CI=true pnpm vitest run packages/database/src/client.test.ts --reporter=verbose`
- [x] `pnpm vitest run packages/database/src/schema/auth/schema.test.ts --reporter=verbose`
- [x] `pnpm vitest run packages/database/src/exports.test.ts --reporter=verbose`（验证包根公开导入）

**Dependencies:** `KUI-32`

**Deliverables:** Inherited

**Implementation write set:** `packages/database/drizzle/0039_*.sql`（`db:generate` 实际生成名）、`packages/database/drizzle/meta/0039_snapshot.json`、`packages/database/drizzle/meta/_journal.json`、`packages/database/src/schema/auth/auth.ts`、`packages/database/src/schema/auth/index.ts`、`packages/database/src/exports.test.ts`、`packages/database/src/migrate.test.ts`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** packages/database/drizzle/*, packages/database/src/schema/auth/auth.ts, packages/database/src/migrate.test.ts

**Docs and compatibility impact:** `N/A`（授权文档由 `KUI-19` 负责）。

**Rollback mode:** `forward-only`

**Migration and rollback:** 遵守 `GC-08`，无 `down`，禁止 `db:push`。未发布可修订本卡资产。合入 `origin/main` 后仅可在核验实际 journal 末项和 snapshot 前驱链后追加 `max(idx)+1`（本批完成且无其他迁移时为 `0045`），绝不复用 `0039..0044`。

**Security and privacy:** 遵循 `GC-15` 不在迁移内写死全局授权、只赋予最小 DML 集合，避免运行角色获得建表权。

**Performance budget:** 三张新表均以主键与索引覆盖写入/清理查询（避免全表扫）；`last_request` 使用精确 `bigint(number)`。

**Estimated scope:** `M`（3 个落点：`packages/database/src/schema/auth`、`packages/database/drizzle`、`packages/database/drizzle/meta`；5 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-1, T-3: 命中 packages/database/drizzle/** 跨切面表面且 Task type = migration`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=migration; axis=rateLimit schema 与前滚迁移 0039; recovery=forward-only; complete=yes; self-contained=yes; AC=8/8; VER=4/8; landing=3; prod-files=5; scope=M; deps=KUI-32; writeset=序列化于 KUI-32; release=REL-KUI-01 plan child; split-from=N/A; exception=N/A`

---

### Task KUI-21: `userPresence` Schema 与前滚迁移 `0040`

**Task type:** `migration`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** **自 `KUI-07` 拆出（G-09）**。负责 `packages/database/src/schema/mega/*` 的 `userPresence`、前滚 `0040_*.sql`、snapshot、journal 与 `packages/database/src/migrate.test.ts` 中的 `"user_presence"` 清单项。依 `U6-01` 修正：`user_presence.user_id` 外键必须指向 [`packages/database/src/schema/auth/user.ts`](../../packages/database/src/schema/auth/user.ts#L28-L30) 的 **`user.id`**（与 [`resolveActorUserId`](../../apps/web/lib/adapter/session.ts#L11-L13) 返回的 `snapshot.user.id` 同一主体，而非单一 OAuth provider 行 `account.id`）并定义 `ON DELETE CASCADE`；`last_seen_at` 带查询索引。分别验证 `0039 -> 0040` 升级、幂等重跑、中断前滚恢复，以及单用户多 provider `account` 共享与删 `user` 级联清理 schema 契约。 `user_id` 是非空单列主键，为后续 `ON CONFLICT (user_id)` 提供唯一约束。

**Out of scope:** Inherited；`rateLimit` 归 `KUI-07`，`internalEmailIdempotency` 归 `KUI-22`/`KUI-24`，角色授权归 `KUI-19`。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 当前在线状态仍为进程内存 `Map`；`resolveActorUserId` 返回 `user.id`，而 `account` 按 `(providerId, accountId)` 建行且通过 `account.userId -> user.id` 关联 | `apps/web/lib/presence/store.ts:1-56`、`packages/database/src/schema/auth/user.ts:28-30`、`packages/database/src/schema/auth/auth.ts:23-30`、`apps/web/lib/adapter/session.ts:11-13` |

**Acceptance criteria:**

- [x] `userPresence.userId` 定义指向 `user.id`（`packages/database/src/schema/auth/user.ts`）的 `ON DELETE CASCADE` 外键约束
- [x] `userPresence` 定义 `last_seen_at` 查询索引
- [x] `0040_*.sql` 不含 `CREATE EXTENSION`
- [x] `0040_*.sql` 不含硬编码角色 `GRANT`
- [x] `EXPECTED_PUBLIC_TABLES` 在 `packages/database/src/migrate.test.ts` 中新增 `"user_presence"`
- [x] 隔离 PG 的 `0039 -> 0040` 升级后的 `user_presence.user_id` 满足单列非空主键契约
- [x] `0040` 幂等重跑通过
- [x] `0040` 中断前滚恢复通过

**Verification:**

- [x] `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose`（验证 `0039 -> 0040` 升级、幂等重跑、中断恢复与精确表清单） 核实 Drizzle schema、生成 SQL、snapshot 与 PG catalog 一致，连续两次对同用户 UPSERT 后只有一行且时间已更新，另测 user 级联删除与多账号绑定。
- [x] `CI=true pnpm vitest run packages/database/src/client.test.ts --reporter=verbose`
- [x] `pnpm vitest run packages/database/src/schema/mega/schema.test.ts --reporter=verbose`
- [x] `pnpm vitest run packages/database/src/exports.test.ts --reporter=verbose`

**Dependencies:** `KUI-07`

**Deliverables:** Inherited

**Implementation write set:** `packages/database/drizzle/0040_*.sql`（`db:generate` 实际生成名）、`packages/database/drizzle/meta/0040_snapshot.json`、`packages/database/drizzle/meta/_journal.json`、`packages/database/src/schema/mega/*`、`packages/database/src/migrate.test.ts`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** packages/database/drizzle/*, packages/database/src/schema/mega/*, packages/database/src/migrate.test.ts

**Docs and compatibility impact:** `N/A`（授权文档由 `KUI-19` 负责）。

**Rollback mode:** `forward-only`

**Migration and rollback:** 遵守 `GC-08`，无 `down`，禁止 `db:push`。未发布可修订本卡资产。合入 `origin/main` 后仅可在核验实际 journal 末项和 snapshot 前驱链后追加 `max(idx)+1`（本批完成且无其他迁移时为 `0045`），绝不复用 `0039..0044`。

**Security and privacy:** 不在迁移内写死角色授权，遵守 `GC-15`。

**Performance budget:** `last_seen_at` 索引支持单批次在线状态查询，避免 N+1。

**Estimated scope:** `M`（3 个落点：`packages/database/src/schema/mega`、`packages/database/drizzle`、`packages/database/drizzle/meta`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-1, T-3: 命中 packages/database/drizzle/** 且 Task type = migration`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=migration; axis=userPresence schema（指向 user.id）与前滚迁移 0040; recovery=forward-only; complete=yes; self-contained=yes; AC=8/8; VER=4/8; landing=3; prod-files=4; scope=M; deps=KUI-07; writeset=序列化于 KUI-07; release=REL-KUI-01 plan child; split-from=KUI-07; exception=N/A`

---

### Task KUI-22: `internalEmailIdempotency` 主键状态列、表清单与前滚迁移 `0041`

**Task type:** `migration`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** **自 `KUI-07` 拆出（`v0.9` 按 `U8-02` 将原 7 列均匀分布于 `0041..0044`：`KUI-22` 负责 `idempotency_key` PK、`state`、`0041` 与 `EXPECTED_PUBLIC_TABLES` `"internal_email_idempotency"`；`KUI-31` 负责 `request_fingerprint`/`provider`/`attempt_count` 与 `0042`；`KUI-26` 负责 `owner_id`/`lease_expires_at`/`created_at` 与 `0043`；`KUI-24` 负责 `first_submitted_at`/`expires_at`/partial sweep index 与 `0044`）。** 本卡仅负责建立 `internalEmailIdempotency` 表与 `idempotency_key`、`state` 两列、生成前滚 `0041_*.sql`、snapshot、journal 及更新 `packages/database/src/migrate.test.ts` 中的 `"internal_email_idempotency"` 表清单，并验证 `0040 -> 0041` 升级、幂等重跑与中断前滚恢复。

**Out of scope:** Inherited；`rateLimit` 归 `KUI-07`，`userPresence` 归 `KUI-21`，`request_fingerprint`/`provider`/`attempt_count` 归 `KUI-31`（`0042`），`owner_id`/`lease_expires_at`/`created_at` 归 `KUI-26`（`0043`），`first_submitted_at`/`expires_at`/partial sweep index 归 `KUI-24`（`0044`），角色授权归 `KUI-19`。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 当前幂等仍为进程内存 `Map`；拆分至 `0041..0044` 后每张迁移卡只交付 ≤ 3 新增列/索引与标准 5 门（`AC=8/8` 零复合） | `apps/web/lib/internal/idempotency-store.ts:1-97` |

**Acceptance criteria:**

- [x] `internalEmailIdempotency` 定义主键列 `idempotency_key`（PK）
- [x] `internalEmailIdempotency` 定义非空状态列 `state`
- [x] `EXPECTED_PUBLIC_TABLES` 在 `packages/database/src/migrate.test.ts` 中新增 `"internal_email_idempotency"`
- [x] `0041_*.sql` 不含 `CREATE EXTENSION`
- [x] `0041_*.sql` 不含硬编码角色 `GRANT`
- [x] 隔离 PG 的 `0040 -> 0041` 升级通过
- [x] `0041` 幂等重跑通过
- [x] `0041` 中断前滚恢复通过

**Verification:**

- [x] `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose`（验证 `0040 -> 0041` 升级、幂等重跑、中断恢复与精确表清单）
- [x] `CI=true pnpm vitest run packages/database/src/client.test.ts --reporter=verbose`
- [x] `pnpm vitest run packages/database/src/schema/mega/schema.test.ts --reporter=verbose`
- [x] `pnpm vitest run packages/database/src/exports.test.ts --reporter=verbose`

**Dependencies:** `KUI-21`

**Deliverables:** Inherited

**Implementation write set:** `packages/database/drizzle/0041_*.sql`（`db:generate` 实际生成名）、`packages/database/drizzle/meta/0041_snapshot.json`、`packages/database/drizzle/meta/_journal.json`、`packages/database/src/schema/mega/*`、`packages/database/src/migrate.test.ts`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** packages/database/drizzle/*, packages/database/src/schema/mega/*, packages/database/src/migrate.test.ts

**Docs and compatibility impact:** `N/A`（授权文档由 `KUI-19` 负责）。

**Rollback mode:** `forward-only`

**Migration and rollback:** 遵守 `GC-08`，无 `down`，禁止 `db:push`。未发布可修订本卡资产。合入 `origin/main` 后仅可在核验实际 journal 末项和 snapshot 前驱链后追加 `max(idx)+1`（本批完成且无其他迁移时为 `0045`），绝不复用 `0039..0044`。

**Security and privacy:** 不在迁移内写死角色授权，遵守 `GC-15`。

**Performance budget:** 主键索引覆写 `idempotency_key`，其余字段与清理索引由 `KUI-31`/`26`/`24` 补充。

**Estimated scope:** `M`（3 个落点：`packages/database/src/schema/mega`、`packages/database/drizzle`、`packages/database/drizzle/meta`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-1, T-3: 命中 packages/database/drizzle/** 且 Task type = migration`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=migration; axis=internalEmailIdempotency 主键状态列、表清单与前滚迁移 0041; recovery=forward-only; complete=yes; self-contained=yes; AC=8/8; VER=4/8; landing=3; prod-files=4; scope=M; deps=KUI-21; writeset=序列化于 KUI-21; release=REL-KUI-01 plan child; split-from=KUI-07; exception=N/A`

---

### Task KUI-31: `internalEmailIdempotency` 指纹、通道与尝试计数列前滚迁移 `0042`

**Task type:** `migration`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** **自 `KUI-22` 拆出（`v0.9` 闭环 `U8-02`）。** 负责向 `internalEmailIdempotency` 追加 `request_fingerprint`、`provider` 与 `attempt_count` 三列并生成前滚迁移 `0042_*.sql`、snapshot 与 journal（不新增表名，不改动 `EXPECTED_PUBLIC_TABLES`），分别验证 `0041 -> 0042` 升级、幂等重跑与中断前滚恢复。

**Out of scope:** Inherited；建表与主键/状态 `0041` 归 `KUI-22`，租约/创建时间 `0043` 归下一卡 `KUI-26`，TTL 列与 partial sweep index `0044` 归 `KUI-24`，角色授权归 `KUI-19`。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `request_fingerprint`、`provider`、`attempt_count` 自 `0041` 拆出至独立迁移 `0042` 后每列均为独立 AC，满足 `G-03` 单谓词 `AC=8/8` | `apps/web/lib/internal/idempotency-store.ts:1-97`、`packages/database/drizzle/meta/_journal.json` |

**Acceptance criteria:**

- [x] `internalEmailIdempotency` 新增非空 `request_fingerprint` 列
- [x] `internalEmailIdempotency` 新增非空 `provider` 列
- [x] `internalEmailIdempotency` 新增非空 `attempt_count` 列
- [x] `0042_*.sql` 不含 `CREATE EXTENSION`
- [x] `0042_*.sql` 不含硬编码角色 `GRANT`
- [x] 隔离 PG 的 `0041 -> 0042` 升级通过
- [x] `0042` 幂等重跑通过
- [x] `0042` 中断前滚恢复通过

**Verification:**

- [x] `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose`（验证 `0041 -> 0042` 升级、幂等重跑与中断恢复）
- [x] `CI=true pnpm vitest run packages/database/src/client.test.ts --reporter=verbose`
- [x] `pnpm vitest run packages/database/src/schema/mega/schema.test.ts --reporter=verbose`
- [x] `pnpm vitest run packages/database/src/exports.test.ts --reporter=verbose`

**Dependencies:** `KUI-22`

**Deliverables:** Inherited

**Implementation write set:** `packages/database/drizzle/0042_*.sql`（`db:generate` 实际生成名）、`packages/database/drizzle/meta/0042_snapshot.json`、`packages/database/drizzle/meta/_journal.json`、`packages/database/src/schema/mega/*`、`packages/database/src/migrate.test.ts`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** packages/database/drizzle/*, packages/database/src/schema/mega/*, packages/database/src/migrate.test.ts

**Docs and compatibility impact:** `N/A`（授权文档由 `KUI-19` 负责）。

**Rollback mode:** `forward-only`

**Migration and rollback:** 遵守 `GC-08`，无 `down`，禁止 `db:push`。未发布可修订本卡资产。合入 `origin/main` 后仅可在核验实际 journal 末项和 snapshot 前驱链后追加 `max(idx)+1`（本批完成且无其他迁移时为 `0045`），绝不复用 `0039..0044`。

**Security and privacy:** 不在迁移内写死角色授权，遵守 `GC-15`。

**Performance budget:** 恒定时间列追加操作。

**Estimated scope:** `M`（3 个落点：`packages/database/src/schema/mega`、`packages/database/drizzle`、`packages/database/drizzle/meta`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-1, T-3: 命中 packages/database/drizzle/** 且 Task type = migration`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=migration; axis=internalEmailIdempotency 指纹/通道/计数列与前滚迁移 0042; recovery=forward-only; complete=yes; self-contained=yes; AC=8/8; VER=4/8; landing=3; prod-files=4; scope=M; deps=KUI-22; writeset=序列化于 KUI-22; release=REL-KUI-01 plan child; split-from=KUI-22; exception=N/A`

---

### Task KUI-26: `internalEmailIdempotency` 租约与 `created_at` 列前滚迁移 `0043`

**Task type:** `migration`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** **自 `KUI-22` 拆出（`v0.9` 由 `U8-02` 承接租约字段并顺移为迁移 `0043`）。** 负责向 `internalEmailIdempotency` 追加 `owner_id`、`lease_expires_at` 与 `created_at`（`timestamptz NOT NULL DEFAULT now()`）三列并生成前滚迁移 `0043_*.sql`、snapshot 与 journal（不新增表名，不改动 `EXPECTED_PUBLIC_TABLES`），分别验证 `0042 -> 0043` 升级、幂等重跑与中断前滚恢复。

**Out of scope:** Inherited；建表与主键 `0041` 归 `KUI-22`，指纹/通道/计数 `0042` 归 `KUI-31`，`first_submitted_at`/`expires_at` 与 partial sweep index `0044` 归下一卡 `KUI-24`，角色授权归 `KUI-19`。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `owner_id`、`lease_expires_at` 与 `created_at timestamptz NOT NULL DEFAULT now()` 集中于 `0043` 后满足每列独立 AC（`8/8`） | `apps/web/lib/internal/idempotency-store.ts:1-97`、`packages/database/drizzle/meta/_journal.json` |

**Acceptance criteria:**

- [x] `internalEmailIdempotency` 新增 `owner_id` 列
- [x] `internalEmailIdempotency` 新增 `lease_expires_at` 列
- [x] `internalEmailIdempotency` 新增非空默认 `now()` 的 `created_at timestamptz` 列
- [x] `0043_*.sql` 不含 `CREATE EXTENSION`
- [x] `0043_*.sql` 不含硬编码角色 `GRANT`
- [x] 隔离 PG 的 `0042 -> 0043` 升级通过
- [x] `0043` 幂等重跑通过
- [x] `0043` 中断前滚恢复通过

**Verification:**

- [x] `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose`（验证 `0042 -> 0043` 升级、幂等重跑与中断恢复）
- [x] `CI=true pnpm vitest run packages/database/src/client.test.ts --reporter=verbose`
- [x] `pnpm vitest run packages/database/src/schema/mega/schema.test.ts --reporter=verbose`
- [x] `pnpm vitest run packages/database/src/exports.test.ts --reporter=verbose`

**Dependencies:** `KUI-31`

**Deliverables:** Inherited

**Implementation write set:** `packages/database/drizzle/0043_*.sql`（`db:generate` 实际生成名）、`packages/database/drizzle/meta/0043_snapshot.json`、`packages/database/drizzle/meta/_journal.json`、`packages/database/src/schema/mega/*`、`packages/database/src/migrate.test.ts`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** packages/database/drizzle/*, packages/database/src/schema/mega/*, packages/database/src/migrate.test.ts

**Docs and compatibility impact:** `N/A`（授权文档由 `KUI-19` 负责）。

**Rollback mode:** `forward-only`

**Migration and rollback:** 遵守 `GC-08`，无 `down`，禁止 `db:push`。未发布可修订本卡资产。合入 `origin/main` 后仅可在核验实际 journal 末项和 snapshot 前驱链后追加 `max(idx)+1`（本批完成且无其他迁移时为 `0045`），绝不复用 `0039..0044`。

**Security and privacy:** 不在迁移内写死角色授权，遵守 `GC-15`。

**Performance budget:** `DEFAULT now()` 对空表/增量表为元数据恒定时间追加。

**Estimated scope:** `M`（3 个落点：`packages/database/src/schema/mega`、`packages/database/drizzle`、`packages/database/drizzle/meta`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-1, T-3: 命中 packages/database/drizzle/** 且 Task type = migration`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=migration; axis=internalEmailIdempotency 租约与 created_at 列前滚迁移 0043; recovery=forward-only; complete=yes; self-contained=yes; AC=8/8; VER=4/8; landing=3; prod-files=4; scope=M; deps=KUI-31; writeset=序列化于 KUI-31; release=REL-KUI-01 plan child; split-from=KUI-22; exception=N/A`

---

### Task KUI-24: `internalEmailIdempotency` 过期时间列与 partial sweep index 迁移 `0044`

**Task type:** `migration`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** **自 `KUI-22` 拆出（`v0.9` 随 `KUI-31` 顺移为前滚迁移 `0044`）。** 负责向 `internalEmailIdempotency` 追加可空 `first_submitted_at timestamptz`、可空 `expires_at timestamptz` 与 partial cleanup index（`state IN ('succeeded','failed') AND expires_at IS NOT NULL`），并生成前滚 `0044_*.sql`、snapshot 与 journal（不新增表名，不改动 `EXPECTED_PUBLIC_TABLES`）。分别验证 `0043 -> 0044` 升级、幂等重跑与中断前滚恢复。

**Out of scope:** Inherited；基础建表 `0041` 归 `KUI-22`，指纹/通道 `0042` 归 `KUI-31`，租约与 `created_at` `0043` 归 `KUI-26`，角色授权归 `KUI-19`，运行时状态机与 TTL 逻辑分归 `KUI-11`/`KUI-23`/`KUI-17`/`KUI-35`。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 将 `internal_email_idempotency` 拆分为 `0041..0044` 四步前滚迁移后，各卡均满足 `G-03` 单谓词 `AC <= 8` | `apps/web/lib/internal/idempotency-store.ts:1-97`、`packages/database/drizzle/meta/_journal.json` |

**Acceptance criteria:**

- [x] `internalEmailIdempotency` 新增可空 `first_submitted_at timestamptz` 列
- [x] `internalEmailIdempotency` 新增可空 `expires_at timestamptz` 列
- [x] `internalEmailIdempotency` 新增 `state IN ('succeeded','failed') AND expires_at IS NOT NULL` 的 partial sweep index
- [x] `0044_*.sql` 不含 `CREATE EXTENSION`
- [x] `0044_*.sql` 不含硬编码角色 `GRANT`
- [x] 隔离 PG 的 `0043 -> 0044` 升级通过
- [x] `0044` 幂等重跑通过
- [x] `0044` 中断前滚恢复通过

**Verification:**

- [x] `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose`（验证 `0043 -> 0044` 升级、幂等重跑与中断恢复）
- [x] `CI=true pnpm vitest run packages/database/src/client.test.ts --reporter=verbose`
- [x] `pnpm vitest run packages/database/src/schema/mega/schema.test.ts --reporter=verbose`
- [x] `pnpm vitest run packages/database/src/exports.test.ts --reporter=verbose`

**Dependencies:** `KUI-26`

**Deliverables:** Inherited

**Implementation write set:** `packages/database/drizzle/0044_*.sql`（`db:generate` 实际生成名）、`packages/database/drizzle/meta/0044_snapshot.json`、`packages/database/drizzle/meta/_journal.json`、`packages/database/src/schema/mega/*`、`packages/database/src/migrate.test.ts`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** packages/database/drizzle/*, packages/database/src/schema/mega/*, packages/database/src/migrate.test.ts

**Docs and compatibility impact:** `N/A`（授权文档由 `KUI-19` 负责）。

**Rollback mode:** `forward-only`

**Migration and rollback:** 遵守 `GC-08`，无 `down`，禁止 `db:push`。未发布可修订本卡资产。合入 `origin/main` 后仅可在核验实际 journal 末项和 snapshot 前驱链后追加 `max(idx)+1`（本批完成且无其他迁移时为 `0045`），绝不复用 `0039..0044`。

**Security and privacy:** 不在迁移内写死角色授权，遵守 `GC-15`。

**Performance budget:** partial sweep index 只覆盖可清理终态行，`blocked_reconciliation` 永不命中。

**Estimated scope:** `M`（3 个落点：`packages/database/src/schema/mega`、`packages/database/drizzle`、`packages/database/drizzle/meta`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-1, T-3: 命中 packages/database/drizzle/** 且 Task type = migration`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=migration; axis=internalEmailIdempotency 过期时间列与 partial sweep index 迁移 0044; recovery=forward-only; complete=yes; self-contained=yes; AC=8/8; VER=4/8; landing=3; prod-files=4; scope=M; deps=KUI-26; writeset=序列化于 KUI-26; release=REL-KUI-01 plan child; split-from=KUI-22; exception=N/A`

---

### Task KUI-19: 角色范围与三张新表非 owner DML 授权实证

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** **自 `KUI-07` 拆出（G-09 / U6-03）**。仅负责 `packages/database/src/role-scope.ts` 与新表最小权限边界（表清单校验已归属各建表迁移卡）。真实非 owner DML-only 角色在 `packages/database/src/migrate.test.ts` 中对 `rate_limit`、`user_presence`、`internal_email_idempotency` 执行 CRUD，并在 `docs/configuration.md` 与 `docs/implementation/feishu-login.md` 同步最小 DML `GRANT` 和 `ALTER DEFAULT PRIVILEGES` 指引。

**Out of scope:** Inherited；Drizzle schema 与 `0039..0044` 生成/恢复/表清单分归 `KUI-07`、`KUI-21`、`KUI-22`、`KUI-31`、`KUI-26`、`KUI-24`，Better Auth 接入归 `KUI-08`。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `role-scope.ts` 只拦截过高 DDL/owner 权限，不能替代实际 DML 授权；非 owner 运行角色 CRUD 与授权文档必须覆盖全部三张新表 | `packages/database/src/role-scope.ts`、`packages/database/src/migrate.test.ts`、`packages/database/src/role-scope.test.ts` |

**Acceptance criteria:**

- [x] `role-scope.ts` 的 DDL/over-privilege 检查覆盖新 schema/table 对象
- [x] 非 owner DML-only 角色对 `rate_limit` 的 CRUD 通过
- [x] 非 owner DML-only 角色对 `user_presence` 的 CRUD 通过
- [x] 非 owner DML-only 角色对 `internal_email_idempotency` 的 CRUD 通过
- [x] `role-scope` 与两个授权文档共同拒绝新表 DDL/over-privilege

**Verification:**

- [x] `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose`（验证三表非 owner DML CRUD）
- [x] `CI=true pnpm vitest run packages/database/src/role-scope.test.ts --reporter=verbose`
- [x] `rg -n 'ALTER DEFAULT PRIVILEGES|GRANT SELECT, INSERT, UPDATE, DELETE' docs/configuration.md docs/implementation/feishu-login.md`

**Dependencies:** `KUI-24`

**Deliverables:** Inherited

**Implementation write set:** `packages/database/src/role-scope.ts`、`packages/database/src/migrate.test.ts`、`packages/database/src/role-scope.test.ts`、`docs/configuration.md`、`docs/implementation/feishu-login.md`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** packages/database/src/{role-scope,migrate.test,role-scope.test}.ts, docs/configuration.md, docs/implementation/feishu-login.md

**Docs and compatibility impact:** 同步 `docs/configuration.md` 与 `docs/implementation/feishu-login.md` 的三表非 owner 最小 DML 授权指引。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited；使用 `0039..0044` 已建表，角色守卫与测试可单提交回退。

**Security and privacy:** 运行角色只获得必要 DML，不获得 DDL、建库或对象所有权。

**Performance budget:** 三表 CRUD 均使用主键/索引路径，禁止全表扫描。

**Estimated scope:** `S`（1 个落点：`packages/database/src`；1 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-5: 三表运行角色与授权面，显式要求全量 CMD-05`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=角色范围与三张新表（0039..0044）非 owner DML 授权实证; recovery=revert; complete=yes; self-contained=yes; AC=5/8; VER=3/8; landing=1; prod-files=1; scope=S; deps=KUI-24; writeset=序列化于 KUI-24; release=REL-KUI-01 plan child; split-from=KUI-07; exception=N/A`

---

### Task KUI-08: Better Auth `1.7.30` PostgreSQL 共享限流与跨实例 `429` 验证

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** 在 [`packages/auth/src/create-auth.ts`](../../packages/auth/src/create-auth.ts#L229-L237)（及 [`#L403-L416`](../../packages/auth/src/create-auth.ts#L403-L416)）切换认证限流至持久化 PostgreSQL 共享表：① 依据仓内锁定版本 **`better-auth@1.7.30`**（[`packages/auth/package.json`](../../packages/auth/package.json#L21) 与 `pnpm-lock.yaml:2794,6648`），在 `drizzleAdapter(config.db, { provider: "pg", schema: { user, account, session, verification, rateLimit } })` 中注册 `KUI-07` 导出的 `rateLimit` 表对象；② 在 `rateLimit` 配置 block 显式增加 `storage: "database"`（保持既有 `enabled: nodeEnv === "production"` 与 `customRules` 不变，保持生产边界 fail-closed）；③ 在 `packages/auth/src/create-auth.rate-limit.integration.test.ts` `(new)`（或整合进隔离 PG 测试套件）于一次性隔离 Docker PG 下构造 **两个完全独立的 `createAuth()` 实例** 模拟双 Pod 副本，以真实 DML-only 角色连接连续竞态请求直至触发限流阈值，断言跨实例精准汇总并均返回 HTTP `429`（随后等待或清理后恢复放行），同时同步 `packages/auth/README.md` 与 `docs/configuration.md`。 使用 `@megaui/database` 包根导出的 `rateLimit`。 Better Auth 1.7.30 常规路径按 key 唯一索引读取后创建或条件递增，争用时允许重读与重试。成功重置窗口另触发 `lastRequest < now - longestObservedWindow` 过期清理，按实际窗口单位换算，单独记录频率与耗时。 禁止直接放行依赖的无限制 deleteMany。封装本卡 Drizzle adapter，仅截获 rateLimit 实体的 lastRequest 过期清理分支，保持 Better Auth 1.7.30 的条件与返回类型。其余模型及限流读取、创建、条件计数照常委托。未知清理形态须报错，绝不退化为无界删除。每实例最多每分钟执行一次，跨实例用事务级 PG advisory try-lock 避免竞争，先用 MATERIALIZED CTE 按 last_request 索引排序，原阈值过滤后 LIMIT 128 只取主键，不加行锁。只在这个物化页内以主键逐行锁定候选（相关 LATERAL 子查询，FOR UPDATE SKIP LOCKED），复核同一阈值，按命中主键删并返回实际数量。锁冲突时不得向页外补行。独立短事务 SET LOCAL lock_timeout='20ms' 与 statement_timeout='100ms'，无互斥锁或清理超时则回滚、记录脱敏计数、下轮重试，不影响已完成的限流判定。未知请求形态在进入 SQL 前拒绝。冷却自尝试时计，实例内单飞。

**测试夹具修订（ER-03）**：`packages/auth/src/feishu-login/request.test.ts` 既有 production limit 以 `db: {} as never` 构造生产模式实例，数据库存储下实测首次访问失败。本卡只为该路径注入一次性隔离 PG，保留各项原有断言及失败顺序，清理连接与容器。不在生产逻辑按测试环境或空对象回退到内存。

**Preconditions（运行测试前强制完成，不计入 VER 数）：** 先运行 `pnpm install --frozen-lockfile`，再运行 `node -p "require('./packages/auth/node_modules/better-auth/package.json').version"` 并断言输出严格为 `1.7.30`。禁止用其它版本产生本卡运行测试证据。

**Out of scope:** Inherited；暂不引入外部 Redis `secondaryStorage`（已登记 `DEFER-KUI-03`）。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `packages/auth/package.json:21` 锁定 `better-auth@1.7.30`；`create-auth.ts:231-236` `schema` 仅有 `user`/`account`/`session`/`verification`；`:403-416` `rateLimit` 未配置 `storage: "database"` | `packages/auth/package.json:21`、`pnpm-lock.yaml:2794,6648`、`packages/auth/src/create-auth.ts:229-237,403-416` |

**Acceptance criteria:**

- [x] `packages/auth/src/create-auth.ts` 在 `drizzleAdapter` `schema` 对象中传入 `KUI-07` `rateLimit` 表定义
- [x] `createAuth` `rateLimit` 配置显式设置 `storage: "database"`（对齐 `better-auth@1.7.30`）
- [x] 在隔离 Docker PG 下启用 `createAuth()` 双实例共享 PG 限流计数触发阈值时均返回 HTTP `429`
- [x] 现有限流定制规则（`/send-verification-email`、`/request-password-reset`、飞书发送路径）与单测保持零回归
- [x] 通过 `@megaui/database` 公共入口导入的 `rateLimit` 与认证 schema 对象相同
- [x] 过期清理即使发生锁冲突，每批也至多检查 128 个候选主键
- [x] 每实例每分钟至多尝试一次清理
- [x] 未识别的限流清理条件在执行 SQL 前拒绝

**Verification:**

- [x] `CI=true pnpm vitest run packages/auth/src/create-auth.rate-limit.integration.test.ts --reporter=verbose`（验证 `(new)` 双独立实例跨副本阈值 `429` 与真实 DML 角色读写） 记录常规与竞争 DML 次数、重试峰值、延时 p95、窗口重置后清理路径的调用次数与耗时，仍须验证两实例聚合阈值及限流恢复。 真实双实例对万条过期记录验证索引执行计划、单批上限、并发清理互斥、每实例限频和后续轮次推进，未过期记录保持，其他实体原样委托。 另一事务锁住最早 1024 行，实测 EXPLAIN (ANALYZE, BUFFERS) 物化页返回 128，主键查锁 loops ≤128，删除 0，无页外补行。解锁后下一批推进，改变阈值的行存活。记录超时与锁定时 p95、冷却后重试和未知形态拒绝。 万行积压时通过有界第 128 条之前的最老过期时间与饱和轮数发出滞后告警。 在本集成测试文件增加运维清理 SQL 的边界与锁冲突用例。
- [x] `pnpm vitest run packages/auth/src/create-auth.test.ts --reporter=verbose`
- [x] `pnpm vitest run tests/guards/human-session-plugins.test.ts --reporter=verbose` 仅回归既有守卫。
- [x] `CI=true pnpm vitest run packages/auth/src/feishu-login/request.test.ts --reporter=verbose` 保留真实 PG 下无效输入 400 优先于 429 及限流响应一致性。
- [x] `CI=true pnpm vitest run packages/auth/src/feishu-login/key-check.test.ts --reporter=verbose` 仅回归既有密钥校验与生产限流用例。

**Dependencies:** `KUI-19`

**Deliverables:** Inherited

**Implementation write set:** `packages/auth/src/create-auth.ts`、`packages/auth/src/create-auth.rate-limit.integration.test.ts`、`packages/auth/src/feishu-login/request.test.ts`、`packages/auth/README.md`、`docs/configuration.md`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** packages/auth/src/feishu-login/request.test.ts, packages/auth/src/create-auth.ts, packages/auth/src/create-auth.rate-limit.integration.test.ts, packages/auth/README.md, docs/configuration.md

**Docs and compatibility impact:** 更新 [`docs/configuration.md`](../configuration.md) 与 `packages/auth/README.md` 说明 `rateLimit` 默认以 PostgreSQL 多副本共享限流（无需外接 Redis）。 在 `docs/configuration.md` 明确单实例自动回收上限 128 行/分钟、多实例互斥时按成功批次计。按入口新增键速率、最长窗口、单行连索引大小、磁盘配额和剩余水位估算容量与可用时长，给出监测、限制上游新增来源和人工追赶 SQL。人工命令逐批用同一 advisory try-lock、最长有效窗口（未知则拒绝执行）、索引只取 128 主键、锁后复核、同样超时，每次显式确认且一事务一页，零行或超时停止。补充仍在限流窗口的行与锁定行不被删除的实测。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited；`0039` 新增 `rate_limit` 表允许代码按单提交撤回回退，不破坏原表结构。

**Security and privacy:** Inherited；使用真 DML-only 角色实测，保障未开高权限即可正常工作。

**Performance budget:** Better Auth 1.7.30 常规路径按 key 唯一索引读取后创建或条件递增，争用时允许重读与重试。成功重置窗口另触发 `lastRequest < now - longestObservedWindow` 过期清理，按实际窗口单位换算，单独记录频率与耗时。 无冲突读写按两次索引操作计，PG 单次点操作目标 < 3ms。竞争路径单列每请求语句数、重试峰值及 p95 延迟，清理按每实例每分钟至多一批 128 行计。 候选页 ≤128，后续查锁 ≤128，语句超时 100ms，锁等待上限 20ms。 记录已取页内最老过期时间与连续满页次数，连续 3 次满页或最老过期超 1h 脱敏告警。无清理流量时另由运维只读索引最老一行监测，不执行全表计数或自动扩批。

**Estimated scope:** `S`（1 个落点：`packages/auth/src`；1 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-5: 认证核心限流与 adapter schema 改造，显式要求全量 CMD-05 回归`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=Better Auth 1.7.30 PG 共享限流与并发 429; recovery=revert; complete=yes; self-contained=yes; AC=8/8; VER=5/8; landing=1; prod-files=1; scope=S; deps=KUI-19; writeset=序列化于 KUI-19; release=REL-KUI-01 plan child; split-from=N/A; exception=N/A`

---

### Task KUI-09: `apps/web/lib/presence/store.ts` 迁至 PG `user_presence` 与多账号隔离验证

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** **自原 `KUI-09` 聚焦 `store.ts` 与隔离 PG 契约（`v0.10` 闭环 `U9-P1-1`，确保本卡中间提交通过 `pnpm turbo run typecheck` 全仓编译）。** 在 [`apps/web/lib/presence/store.ts`](../../apps/web/lib/presence/store.ts#L1-L56) 中基于 `KUI-21`（迁移 `0040`）`user_presence` 表**新增独立命名的异步 PostgreSQL 存储导出**，同时保留现有同步导出（`markUserOnline`、`markUserOffline`、`isUserOnline`、`getOnlineUserIds`、`resetPresenceStoreForTest`）原封不动，直到 `KUI-27`/`KUI-33` 依次迁完调用方后由 `KUI-33` 清理删除（从而避免破坏尚不在本卡写集内的 `apps/web/lib/adapter/handlers/users.ts:35,47,51` 与 `apps/web/tests/unit/presence-panel.test.tsx:38,42`）：① 新增 `upsertUserPresence(userId, db = getDb())` 以 `user.id` 为外键主体执行 `INSERT ... ON CONFLICT (user_id) DO UPDATE SET last_seen_at = EXCLUDED.last_seen_at`；② 新增 `deleteUserPresence(userId, db = getDb())` 执行 `DELETE FROM user_presence WHERE user_id = $1`；③ 新增批量查询接口 `listOnlineUserIds(userIds, db = getDb())` / `isUsersOnlineMap(userIds, db = getDb())` 返回 `now - last_seen_at <= PRESENCE_TTL_MS`（`45_000`）集合；④ 未知/空白 `userId` 时安全降级不泄漏外键未捕获异常（遵守 `GC-11`）；⑤ 在 `apps/web/tests/contract/presence-pg.spec.ts` `(new)` 断言两实例跨库互通、多 provider 登录共享行、单解绑保留、删 `user` 级联清除、离线即删与 45s TTL 过期。

**Out of scope:** Inherited；`handleUsersGet` 切换到 `isUsersOnlineMap` 及 `presence-panel.test.tsx` 同步归下一卡 `KUI-27`；`handlePresencePost` 切换为 `await upsertUserPresence`/`await deleteUserPresence` 并删去旧同步内存 `Map` 导出归 `KUI-33`；不改动 Websocket 文档协作内的实时房间光标在线状态（归 Collab）。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `apps/web/lib/presence/store.ts:3-56` 使用同步 `globalThis` `Map` 且被 `users.ts:35,47,51` 与 `presence-panel.test.tsx:38,42` 同步调用（R9 `U9-P1-1`）；`resolveActorUserId` 取自 `snapshot.user.id`（`user.id`） | `apps/web/lib/presence/store.ts:1-56`、`apps/web/lib/adapter/handlers/users.ts:5,35,47,51`、`apps/web/tests/unit/presence-panel.test.tsx:24-45` |

**Acceptance criteria:**

- [x] `apps/web/lib/presence/store.ts` 新增导出 4 个基于 PG `user_presence` 的异步函数 `upsertUserPresence`/`deleteUserPresence`/`listOnlineUserIds`/`isUsersOnlineMap`（暂留旧同步导出令全仓 `tsc` 通过）
- [x] `upsertUserPresence` 基于 `user.id` 通过单语句 `UPSERT` 更新在线时间戳
- [x] 同用户两个不同 provider `account` 登录心跳共享同一 `user_presence` 行不报外键错误
- [x] 解绑单个 `account` 后同一用户的 `user_presence` 行继续保持存在
- [x] 删除实际 `user` 记录后级联清除对应的 `user_presence` 行
- [x] 未知或空白 `userId` 在 store 边界安全降级不抛未捕获外键异常
- [x] `deleteUserPresence` 显式删除记录使所有副本立即视该用户为离线

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/presence-pg.spec.ts --reporter=verbose`（验证 `(new)` 隔离 PG 跨实例、多 provider `account` 共享、单解绑保留、删 `user` 级联删除、45s TTL、离线删除与缺失 user 防崩用例）
- [x] 检查全部异步函数及过渡期同步导出。

```bash
set -euo pipefail
python3 - <<'PY'
from pathlib import Path
import re
text=Path("apps/web/lib/presence/store.ts").read_text()
for mode,expected in [("async ",{"upsertUserPresence","deleteUserPresence","listOnlineUserIds","isUsersOnlineMap"}),("",{"markUserOnline","markUserOffline","isUserOnline","getOnlineUserIds","resetPresenceStoreForTest"})]:
    names=re.findall(r"(?m)^export\s+"+mode+r"function\s+(\w+)\s*\(",text)
    if any(names.count(name)!=1 for name in expected):
        raise SystemExit("presence contract mismatch")
PY
```

**Dependencies:** `KUI-08`

**Deliverables:** Inherited

**Implementation write set:** `apps/web/lib/presence/store.ts`、`apps/web/tests/contract/presence-pg.spec.ts`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** apps/web/lib/presence/store.ts, apps/web/tests/contract/presence-pg.spec.ts

**Docs and compatibility impact:** `N/A`（在线状态由内存收敛至共享 PG；`users.ts` 批量接入与 UI 单测同步于紧接的下一卡 `KUI-27`）。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited；使用 DML-only 角色执行增删改查。

**Performance budget:** 批量查询支持单次带 `last_seen_at >= cutoff` 条件索引查询（`< 5ms`）。

**Estimated scope:** `S`（1 个落点：`apps/web/lib/presence`；1 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `none`（仅内部 presence 存储改造，UI 与 BFF 接入在下一卡 `KUI-27`）

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=presence/store.ts 新增异步 PG user_presence API（保留同步导出保编译）; recovery=revert; complete=yes; self-contained=yes; AC=7/8; VER=2/8; landing=1; prod-files=1; scope=S; deps=KUI-08; writeset=序列化于 KUI-08; release=REL-KUI-01 plan child; split-from=N/A; exception=N/A`

---

### Task KUI-27: `handleUsersGet` 批量 `SELECT` 接入与 UI 在线状态单测同步

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** **自 `KUI-09` 拆出（`v0.10` 对齐 `U9-P1-1` 编译无缝切换）。** 更新 [`apps/web/lib/adapter/handlers/users.ts`](../../apps/web/lib/adapter/handlers/users.ts#L5-L53) 中的 `handleUsersGet` 改为 `await isUsersOnlineMap(profiles.map((p) => p.id), getDb())`（严格每次列表请求仅发 `1` 次批量 `SELECT`，遵守 `GC-10` 零 N+1），并同步 [`apps/web/tests/unit/presence-panel.test.tsx`](../../apps/web/tests/unit/presence-panel.test.tsx) 迁离旧同步内存 API 至新异步契约与相关用户显示单测（`workspace-self-display.test.tsx`、`doc-writer-self-name.test.tsx`）；旧同步 `markUserOnline`/`markUserOffline` 仍由 `handlePresencePost` 保持同步消费，直至下一卡 `KUI-33` 统一切换并清理。

**Out of scope:** Inherited；`presence/store.ts` PG 存储与多账号外键契约已归前一卡 `KUI-09`；`handlePresencePost` 的 `heartbeat`/`offline` 异步 `await` 与写库竞态验证拆入下一卡 `KUI-33`；`OP-01` 内部邮件懒加载归 `KUI-10`。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `lib/adapter/handlers/users.ts:5,35,47,51` 与 `presence-panel.test.tsx:24-45` 消费 `presence/store`；与存储实现拆分后两卡各自清晰聚焦且全单谓词 | `apps/web/lib/adapter/handlers/users.ts:5-55`、`apps/web/tests/unit/presence-panel.test.tsx:1-60` |

**Acceptance criteria:**

- [x] `handleUsersGet` 切换为调用 `isUsersOnlineMap` 执行单次批量 `SELECT`（零 N+1 查询）
- [x] [`apps/web/tests/unit/presence-panel.test.tsx`](../../apps/web/tests/unit/presence-panel.test.tsx) 同步异步契约后全部通过
- [x] [`apps/web/tests/unit/workspace-self-display.test.tsx`](../../apps/web/tests/unit/workspace-self-display.test.tsx) 在更新后全部通过
- [x] [`apps/web/tests/unit/doc-writer-self-name.test.tsx`](../../apps/web/tests/unit/doc-writer-self-name.test.tsx) 在更新后全部通过

**Verification:**

- [x] `pnpm vitest run apps/web/tests/unit/presence-panel.test.tsx --reporter=verbose`（确认命中 `.tsx` 并全部通过）
- [x] `pnpm vitest run apps/web/tests/unit/workspace-self-display.test.tsx --reporter=verbose`
- [x] `pnpm vitest run apps/web/tests/unit/doc-writer-self-name.test.tsx --reporter=verbose`
- [x] `pnpm vitest run apps/web/tests/unit/users-presence-query.test.ts --reporter=verbose` 调用真实 handleUsersGet 和真实批量 store，在 SQL 边界计数，对非空单人及多人样本断言 user_presence 查询恰为一次，排除每行单查。

**Dependencies:** `KUI-09`

**Deliverables:** Inherited

**Implementation write set:** `apps/web/lib/adapter/handlers/users.ts`、`apps/web/tests/unit/presence-panel.test.tsx`、`apps/web/tests/unit/workspace-self-display.test.tsx`、`apps/web/tests/unit/doc-writer-self-name.test.tsx`、`apps/web/tests/unit/users-presence-query.test.ts`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** apps/web/lib/adapter/handlers/users.ts, apps/web/tests/unit/{presence-panel,workspace-self-display,doc-writer-self-name}.test.tsx, apps/web/tests/unit/users-presence-query.test.ts

**Docs and compatibility impact:** `N/A`（HTTP 响应形状、TTL 与排序行为保持不变；本卡在切换 `handleUsersGet` 读 PG 后、`KUI-33` 切换 `handlePresencePost` 写 PG 前的本地不推送中间态期间，写入仍经旧内存 `Map`，与 `KUI-33` 共同在推送前闭环，不独立发布）。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited；严格保持无额外个人信息字段外泄。

**Performance budget:** 用户列表接口无论用户数规模仅执行 `1` 次批量 `SELECT`（`< 5ms`）。

**Estimated scope:** `S`（1 个落点：`apps/web/lib/adapter/handlers`；1 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `none`（单个 BFF handler 与单测适配，无公共契约改变）

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=handleUsersGet 批量 SELECT 接入与 UI 在线状态单测同步; recovery=revert; complete=yes; self-contained=yes; AC=4/8; VER=4/8; landing=1; prod-files=1; scope=S; deps=KUI-09; writeset=序列化于 KUI-09; release=REL-KUI-01 plan child; split-from=KUI-09; exception=N/A`

---

### Task KUI-33: `handlePresencePost` 异步 `await` DB 写入与双路由延迟/拒绝单测

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** **自 `KUI-27` 拆出（`v0.10` 闭环 `U8-01` + `U9-P1-1`）。** 更新 [`apps/web/lib/adapter/handlers/users.ts`](../../apps/web/lib/adapter/handlers/users.ts#L41-L55) 中 `handlePresencePost`：对 `POST /api/mega/presence/heartbeat` 切换为 `await upsertUserPresence(actorUserId, getDb())` 后再返回 `{ ok: true, userId: actorUserId, online: true }`，对 `POST /api/mega/presence/offline` 切换为 `await deleteUserPresence(actorUserId, getDb())` 后再返回 `{ ok: true, userId: actorUserId, online: false }`；同步从 [`apps/web/lib/presence/store.ts`](../../apps/web/lib/presence/store.ts#L1-L56) 删除全部不再被消费的旧同步内存 `Map` 状态与导出（`STORE_KEY`、`presenceMap`、`pruneExpired`、`markUserOnline`、`markUserOffline`、`isUserOnline`、`getOnlineUserIds`、`resetPresenceStoreForTest`），并新增 `apps/web/tests/unit/users-presence-post.test.ts` `(new)` 以可控 deferred DB Promise 与 rejected DB Promise 分别验证两条路由。

**Out of scope:** Inherited；`store.ts` 新异步 PG 实现归 `KUI-09`；`handleUsersGet` 批量 `SELECT` 与 UI 单测迁移归 `KUI-27`；`OP-01` 内部邮件懒加载归下一卡 `KUI-10`。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `apps/web/lib/adapter/handlers/users.ts:41-55` 的 `handlePresencePost` 缺失异步写库 `await`；且 `KUI-09` 为保证每卡 `tsc` 绿灯暂留了旧同步 `Map` 导出（`U8-01`、`U9-P1-1`） | `apps/web/lib/adapter/handlers/users.ts:41-55`、`apps/web/lib/presence/store.ts:3-56` |

**Acceptance criteria:**

- [x] [`apps/web/lib/adapter/handlers/users.ts`](../../apps/web/lib/adapter/handlers/users.ts#L41-L55) 在 `POST /api/mega/presence/heartbeat` 路径 `await upsertUserPresence(actorUserId, getDb())` 后返回 `{ ok: true, userId: actorUserId, online: true }`
- [x] [`apps/web/lib/adapter/handlers/users.ts`](../../apps/web/lib/adapter/handlers/users.ts#L41-L55) 在 `POST /api/mega/presence/offline` 路径 `await deleteUserPresence(actorUserId, getDb())` 后返回 `{ ok: true, userId: actorUserId, online: false }`
- [x] `apps/web/tests/unit/users-presence-post.test.ts` 验证 `/api/mega/presence/heartbeat` 在 deferred DB Promise 兑现前响应 Promise 保持挂起
- [x] `apps/web/tests/unit/users-presence-post.test.ts` 验证 `/api/mega/presence/offline` 在 deferred DB Promise 兑现前响应 Promise 保持挂起
- [x] `apps/web/tests/unit/users-presence-post.test.ts` 验证 `/api/mega/presence/heartbeat` 在 DB Promise 拒绝时拒绝错误而非返回 `{ ok: true }`
- [x] `apps/web/tests/unit/users-presence-post.test.ts` 验证 `/api/mega/presence/offline` 在 DB Promise 拒绝时拒绝错误而非返回 `{ ok: true }`
- [x] [`apps/web/lib/presence/store.ts`](../../apps/web/lib/presence/store.ts) 移除全部旧同步内存 `Map` 导出与 `globalThis` 存储（无残留同步导出）

**Verification:**

- [x] `pnpm vitest run apps/web/tests/unit/users-presence-post.test.ts --reporter=verbose`（验证 `(new)` 双路由 await、deferred DB 挂起与 DB rejection 拒绝全过）
- [x] `CI=true pnpm vitest run apps/web/tests/contract/presence-pg.spec.ts --reporter=verbose`
- [x] 执行三分支 `rg` 守卫确认 `store.ts` 已清除旧同步内存 `Map` 与导出（`GC-KUI-01`）：

```bash
set -euo pipefail
if rg -n 'globalThis|STORE_KEY|markUserOnline|markUserOffline|isUserOnline|getOnlineUserIds|resetPresenceStoreForTest' apps/web/lib/presence/store.ts; then
  echo "FAIL: legacy sync presence store symbols still present" >&2
  exit 1
else
  rc=$?
  if [ "$rc" -ne 1 ]; then
    echo "ERROR: rg failed with exit $rc" >&2
    exit "$rc"
  fi
  echo "KUI33_LEGACY_SYNC_REMOVED_OK"
fi
```

**Dependencies:** `KUI-27`

**Deliverables:** Inherited

**Implementation write set:** `apps/web/lib/adapter/handlers/users.ts`、`apps/web/lib/presence/store.ts`、`apps/web/tests/unit/users-presence-post.test.ts`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** apps/web/lib/adapter/handlers/users.ts, apps/web/lib/presence/store.ts, apps/web/tests/unit/users-presence-post.test.ts

**Docs and compatibility impact:** `N/A`（在线状态 HTTP 响应字段不变，仅修复服务端等待数据库落盘语义）。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** Inherited；DB 拒绝按适配层既有错误边界处理，不吞错假成功。

**Performance budget:** 仅等待单行 PG `UPSERT` / `DELETE` 主键写落盘（`< 5ms`）。

**Estimated scope:** `S`（2 个落点：`apps/web/lib/adapter/handlers` 与 `apps/web/lib/presence`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `none`（仅 `users.ts` handler 补 `await` 与配套单测）

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=handlePresencePost await 写入、延迟/拒绝单测与移除旧同步 Map; recovery=revert; complete=yes; self-contained=yes; AC=7/8; VER=3/8; landing=2; prod-files=2; scope=S; deps=KUI-27; writeset=序列化于 KUI-27; release=REL-KUI-01 plan child; split-from=KUI-27; exception=N/A`

---

### Task KUI-10: `OP-01` 内部邮件懒加载配置（`EMAIL_PROVIDER`/`EMAIL_DEFAULT_FROM`）与脱敏 `503`

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** 解决 `OP-01` 长期缺口（[`apps/web/lib/internal/notifications-email.ts`](../../apps/web/lib/internal/notifications-email.ts#L55-L160)）：① 保留管理端 `readMailOverride()` 的优先级，无覆盖值时在内部邮件发送阶段（**请求期懒构造，绝不阻塞 `next build`**）直接复用统一配置事实源 [`resolveAuthMailRuntime()`](../../apps/web/lib/email-runtime.ts#L54)（严格读取 `EMAIL_PROVIDER` 与 **`EMAIL_DEFAULT_FROM`**——注意仓内无 `EMAIL_FROM` 变量，配置无效或缺省时 fail-closed）；② 在发送失败分支修复供应商返回失败的处理逻辑：统一向外返回脱敏 HTTP `503` `{ code: "upstream_unavailable", message: "email delivery failed" }`（只记录脱敏错误分类于服务端 stderr，绝不将可能含连接串/Key/邮件网关隐私信息的原始 `result.error.message` 透传给 HTTP 响应方）；③ 保留测试 seam `setInternalEmailSenderForTests`，保留 `null` 重置为 `createProductionSender()` 的现有行为，显式隔离外部投递并核验 [`apps/web/tests/contract/mega-agg.spec.ts`](../../apps/web/tests/contract/mega-agg.spec.ts#L14-L77)（`U-P1-3`）。新增单元/契约用例验证 `test` / `smtp` / `resend` 配置解析、无管理端覆盖且缺 `EMAIL_PROVIDER` 或缺 `EMAIL_DEFAULT_FROM` 的请求期 fail-closed `503`、脱敏报错响应（不泄露真实报错/API Key）及 `next build` 在无邮件 env 下绿灯通过。

**Out of scope:** Inherited；核心 PG 状态机归 `KUI-11`，重试窗口 header/TTL 清理归 `KUI-23`，供应商幂等与重放边界归 `KUI-17`；不改动面向终端用户的 `packages/i18n` 文案。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `notifications-email.ts:55-74` 已按请求选择管理端或环境配置，发送失败可将 `result.error?.message` 返回 JSON；`email-runtime.ts:54` 已以单一事实源校验 `EMAIL_PROVIDER` + `EMAIL_DEFAULT_FROM`；`mega-agg.spec.ts:14-77,439` 测试重设 `setInternalEmailSenderForTests(null)` 后假定发送成功 | `apps/web/lib/internal/notifications-email.ts:55-160`、`apps/web/lib/email-runtime.ts:54-73`、`apps/web/tests/contract/mega-agg.spec.ts:14-77,439` |

**Acceptance criteria:**

- [x] `notifications-email.ts` 按请求懒加载复用 `resolveAuthMailRuntime()` 支持 `EMAIL_PROVIDER=test|smtp|resend` 与 `EMAIL_DEFAULT_FROM`
- [x] `next build` 在未配置 `EMAIL_PROVIDER` / `EMAIL_DEFAULT_FROM` / SMTP / Resend 环境变量时不因内部邮件模块而阻塞失败
- [x] 在认领前解析配置，管理端读取、解析、解密或无覆盖时的环境配置校验失败统一返回脱敏 `503 upstream_unavailable`
- [x] 配置获取失败不写入 `in_progress` 记录
- [x] 邮件发送返回上游错误时 `notifications-email.ts` 仅向 HTTP 响应方回传固定脱敏错误信息而不泄露 `result.error.message` 原文或秘钥
- [x] [`apps/web/tests/contract/mega-agg.spec.ts`](../../apps/web/tests/contract/mega-agg.spec.ts) 清理时以 `null` 重置后，通过测试 provider 验证未触发真实外部发送
- [x] `docs/configuration.md` 同步说明内部邮件沿用 `EMAIL_PROVIDER`/`EMAIL_DEFAULT_FROM`

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/mega-agg.spec.ts --reporter=verbose`（显式检验 `mega-agg.spec.ts` 在保留原有重置语义、显式注入测试 provider 后全部通过）
- [x] `pnpm vitest run apps/web/tests/unit/email-runtime.test.ts --reporter=verbose`
- [x] `pnpm vitest run apps/web/tests/unit/email-runtime-provider.test.ts --reporter=verbose`
- [x] `pnpm vitest run apps/web/tests/unit/notifications-email.test.ts --reporter=verbose`（`(new)`），覆盖管理端读取、解析和解密失败的无残留验证
- [x] `env -u EMAIL_PROVIDER -u EMAIL_DEFAULT_FROM pnpm --filter @megaui/web run build`（实证缺少邮件变量时不阻塞 `next build`）

**Dependencies:** `KUI-33`

**Deliverables:** Inherited

**Implementation write set:** `apps/web/lib/internal/notifications-email.ts`、`apps/web/tests/unit/notifications-email.test.ts` `(new)`、`apps/web/tests/contract/mega-agg.spec.ts`、`docs/configuration.md`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** apps/web/lib/internal/notifications-email.ts, apps/web/tests/unit/notifications-email.test.ts, apps/web/tests/contract/mega-agg.spec.ts, docs/configuration.md

**Docs and compatibility impact:** 更新 [`docs/configuration.md`](../configuration.md) 说明 `POST /api/internal/notifications/email` 运行时按需读取 `EMAIL_PROVIDER` / `EMAIL_DEFAULT_FROM`（非 `EMAIL_FROM`）且在未配置或故障时脱敏 `503` fail-closed。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 彻底阻断 provider SDK 原始异常详情回传导致凭证或底层网络拓扑信息泄露的风险（`GC-07`, `GC-11`）。

**Performance budget:** 请求期单次配置对象构造耗时 `< 0.1ms`（或按配置指纹安全缓存且不影响测试注入重置）。

**Estimated scope:** `S`（1 个落点：`apps/web/lib/internal`；1 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-5: 变更 internal email runtime 与测试重置默认值影响 contract 套件（mega-agg.spec.ts），显式要求跑全量 CMD-05`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=OP-01 懒加载 EMAIL_PROVIDER/EMAIL_DEFAULT_FROM 与脱敏 503; recovery=revert; complete=yes; self-contained=yes; AC=7/8; VER=5/8; landing=1; prod-files=1; scope=S; deps=KUI-33; writeset=序列化于 KUI-33; release=REL-KUI-01 plan child; split-from=N/A; exception=N/A`

---

### Task KUI-11: `PostgresIdempotencyStore` 核心原子状态机与租约接管

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** 默认存储升级为异步 `PostgresIdempotencyStore` 核心原子状态机：实现 fresh claim 原子落库（`owner_id`、`lease_expires_at`、`request_fingerprint`、`provider`）、任意状态（含过期 `in_progress`）的指纹不匹配 `409`、既有 `succeeded` 重放（`202` 与 `duplicate: true`）、活跃 `in_progress` `425`、带 `owner_id` + `state='in_progress'` 围栏的发送结果回写 `UPDATE`，以及绑定 `idempotency_key`/`request_fingerprint`/`provider`/`state='in_progress'`/`lease_expires_at <= now()` 的过期认领 `UPDATE` 与 `attempt_count` 递增。依 `U6-P1-1` 将 Caller `X-First-Attempt-At`（`400`/`422`）与 `COALESCE` 有界 TTL 自动清理拆入 `KUI-23`。 同指纹、租约已过期但 provider 已切换时，以原 owner、provider 与过期条件原子转为 `blocked_reconciliation`，不跨 provider 重发，更新零行则重读状态。 同一记录的 `delivery_id` 以固定 UUIDv5 规则由稳定命名空间和幂等键派生，使用内置 crypto，无新依赖。首次与重复接受、进程重启、跨实例及接管一律按同一算法产生。重复成功先返回既有结果。提交前失败和允许重试的已提交失败均须比较原指纹及 provider 后原子认领，条件包含原状态与 owner，禁止覆盖首投时间。所有 blocked 路径固定返回 HTTP `409` 及 `code=blocked_reconciliation`，不触发发送。 发送 owner 仅从其 `in_progress` 回写完成结果。转 `blocked_reconciliation` 使用独立原子条件更新，匹配键、原状态、原 owner、原指纹、原 provider 和 `first_submitted_at IS NOT DISTINCT FROM` 原值，仅允许 `failed` 或租约已过期的 `in_progress`，在 SQL 中复核阻断原因（供应商变更、Resend 已提交满 23h 或 SMTP 提交后结果不明），清空 expiry。并发更新零行必须重读，禁止覆盖成功、新 owner 或因冲突重发。 核心提供上述条件更新，派发判定和超窗处理分别由 KUI-17、KUI-35 接入。

**Out of scope:** Inherited；不修改 `packages/email`；`X-First-Attempt-At`（`400`/`422`）与有界 TTL 自动清理归 `KUI-23`；供应商幂等头归 `KUI-17`，`>= 23h` 阻断与 SMTP 对账归 `KUI-35`。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 当前同步 `Map` 无法跨 Pod 共享；仅允许 `failed` 重试会使崩溃遗留的 `in_progress` 永久返回 `425`；旧 owner 回写缺少持久化栅栏 | `apps/web/lib/internal/idempotency-store.ts:1-97`、`apps/web/lib/internal/notifications-email.ts:262-316` |

**Acceptance criteria:**

- [x] fresh claim 原子插入含 `owner_id`、`lease_expires_at`、`request_fingerprint`、`provider` 的初始记录
- [x] 任意状态的 `request_fingerprint` 不匹配均返回 `409`（包含过期 `in_progress`）
- [x] `succeeded` 重放返回 HTTP `202` 状态码
- [x] `succeeded` 重放响应体标记 `duplicate: true`
- [x] 活跃 `in_progress` 冲突返回 HTTP `425`
- [x] 发送 owner 的完成结果回写严格使用 `WHERE idempotency_key=$1 AND owner_id=$2 AND state='in_progress'` 围栏
- [x] 过期认领 `UPDATE` 在 SQL 条件中绑定 `idempotency_key=$1 AND request_fingerprint=$2 AND provider=$3 AND state='in_progress' AND lease_expires_at <= now()`
- [x] 过期认领成功接管时在原子 `UPDATE` 中递增 `attempt_count`

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/notifications-email-pg.spec.ts --reporter=verbose`（验证核心原子状态机、指纹冲突 `409`、重放 `202`/`duplicate: true`、活跃 `425` 与过期租约接管递增 `attempt_count`），覆盖切换 provider 阻断和并发接管。通过生产 handler 断言首次与重复接受、跨实例、进程重启和接管后 delivery_id 相同。以相同 key、不同指纹核实冲突无发送，已阻断重放分别断言 HTTP 与错误码。
- [x] `CI=true pnpm vitest run apps/web/tests/contract/mega-agg.spec.ts --reporter=verbose`
- [x] `pnpm vitest run apps/web/tests/unit/idempotency-store.test.ts --reporter=verbose`（验证 `(new)` 状态转换单元用例）
- [x] `pnpm vitest run apps/web/tests/unit/notifications-email.test.ts --reporter=verbose`

**Dependencies:** `KUI-10`

**Deliverables:** Inherited

**Implementation write set:** `apps/web/lib/internal/idempotency-store.ts`、`apps/web/lib/internal/notifications-email.ts`、`apps/web/tests/unit/idempotency-store.test.ts` `(new)`、`apps/web/tests/unit/notifications-email.test.ts`、`apps/web/tests/contract/notifications-email-pg.spec.ts` `(new)`、`apps/web/tests/contract/mega-agg.spec.ts`、`docs/configuration.md`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** apps/web/lib/internal/{idempotency-store,notifications-email}.ts, apps/web/tests/{unit,contract}/, docs/configuration.md

**Docs and compatibility impact:** 同卡交付 `docs/configuration.md` 中的核心持久化、认领与 202/409/425 重放响应。KUI-23 补充 header 和 TTL，KUI-17 说明首次提交与供应商切换，KUI-35 补充人工核对。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited；使用 `0041..0043` 已建表与列，代码可单提交回退。

**Security and privacy:** 仅存 SHA-256 指纹与脱敏错误分类，使用 DML-only 角色。

**Performance budget:** 主键条件更新遵守 `GC-10`。

**Estimated scope:** `M`（1 个落点：`apps/web/lib/internal`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-5: 默认幂等存储语义变更，显式要求全量 CMD-05`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=PostgresIdempotencyStore 核心原子状态机与租约接管; recovery=revert; complete=yes; self-contained=yes; AC=8/8; VER=4/8; landing=1; prod-files=2; scope=M; deps=KUI-10; writeset=序列化于 KUI-10; release=REL-KUI-01 plan child; split-from=N/A; exception=N/A`

---

### Task KUI-23: `X-First-Attempt-At` 校验与有界 TTL 清理策略

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** **自 `KUI-11` 拆出（G-09 / U6-P1-1）**。负责内部邮件入口 `X-First-Attempt-At` 校验与基于 `COALESCE` 的有界 TTL 清理边界：可选 `X-First-Attempt-At` 必须严格匹配 RFC 3339 `Z` UTC 形式且不晚于 `now + 5 minutes`；畸形、非 UTC offset 或未来超偏斜返回 `400 invalid_first_attempt_at`（零 provider 调用），不得静默忽略；当 `now - X-First-Attempt-At >= retry_horizon`（`INTERNAL_EMAIL_MAX_RETRY_AGE_HOURS`，默认 `72` 且严格 `> 24`）时返回 `422 retry_horizon_expired`（即使无 DB row 也零 provider 调用）；`succeeded` 与提交前 `failed` 终态 expiry 使用 `COALESCE(first_submitted_at, created_at) + make_interval(hours => GREATEST(168, retry_horizon_hours), mins => 5)`（保证 pre-dispatch `failed` 行亦有非空 expiry）；有界 TTL 自动清理仅匹配 `(state='succeeded' OR (state='failed' AND first_submitted_at IS NULL)) AND expires_at IS NOT NULL AND expires_at <= now()`，永远保留 `blocked_reconciliation`（`expires_at = NULL`）。 提交后 `failed` 是结果未知，严禁因过期删除，`expires_at = NULL`。既有 partial index 保留为可清理集合的上界，扫描同时写明索引条件与安全子集条件。 所有判断统一数据库时钟。另取写入终态时间加重试窗和五分钟正偏斜与上式的较晚值（不可缩短原 expiry）。运行中与滚动部署禁止直接扩大已使用的重试窗口。变更窗口前先暂停新旧入口及清理，按新窗延长仍在库可清理记录的过期下界；已删除记录无法回填，须先核实所有发送方已停止重试旧请求，或完全排空并等待新窗加 5 分钟后再恢复。将这一前提与回退步骤列入配置文档。相同重试链沿用原始首次尝试时间，不得刷新该时间规避窗口。

**Out of scope:** Inherited；核心认领/409/425 状态机归 `KUI-11`；Resend 幂等头归 `KUI-17`，`>= 23h` 阻断与 SMTP 人工对账归 `KUI-35`；不修改 `packages/email`。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `U6-P1-1` 指出 `KUI-11` 把 `400`/`422` 入口校验与核心状态机合并导致独立谓词超过 8 条，拆出本卡独立收敛入口边界与有界清理 | `apps/web/lib/internal/idempotency-store.ts:1-97`、`apps/web/lib/internal/notifications-email.ts:262-316` |

**Acceptance criteria:**

- [x] `X-First-Attempt-At` 畸形或使用非 `Z` UTC offset 时返回 `400 invalid_first_attempt_at`
- [x] `X-First-Attempt-At` 晚于 `now + 5 minutes` 时返回 `400 invalid_first_attempt_at`
- [x] `now - X-First-Attempt-At >= retry_horizon` 时即使无 DB row 也返回 `422 retry_horizon_expired`
- [x] `succeeded` 与提交前 `failed` 行以 `COALESCE(first_submitted_at, created_at) + make_interval(hours => GREATEST(168, retry_horizon_hours), mins => 5)` 计算非 NULL expiry（含 pre-dispatch `failed` 行），如终态时间加重试窗和 5 分钟或已有有效期更晚则取较晚者。
- [x] 有界自动 TTL 批删仅清理 `(state='succeeded' OR (state='failed' AND first_submitted_at IS NULL)) AND expires_at IS NOT NULL AND expires_at <= now()` 的行
- [x] `X-First-Attempt-At` 畸形或使用非 `Z` UTC offset时 provider 调用次数为 `0`
- [x] `X-First-Attempt-At` 晚于 `now + 5 minutes`时 provider 调用次数为 `0`
- [x] `X-First-Attempt-At` 已达到或越过 `retry_horizon`（含无 DB row）时 provider 调用次数为 `0`

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/notifications-email-pg.spec.ts --reporter=verbose`（验证 `400`/`422` 零调用、pre-dispatch `failed` 非 NULL expiry 清理、`blocked_reconciliation` 永久保留与清理后无 header fresh send） 覆盖已提交未知失败越过 168h 的清理负控。 以 168h 和 240h 两个窗口叠加合法的 +5min 首次时间，覆盖旧阈值后 1 分钟、实际边界前后清理与重复投递，原请求始终零新增发送。覆盖窗口扩大前后未过期记录的保留。 分别重置 provider spy 并独立断言三类拒绝的调用次数。对第 5 项清理选择谓词，除正样本外，须以 `blocked_reconciliation` 和提交后 `failed` 作为独立反例验证均未被删除。永久阻断行的 `expires_at = NULL` 归 `KUI-35` 验收，本卡一并回归。
- [x] `CI=true pnpm vitest run apps/web/tests/contract/mega-agg.spec.ts --reporter=verbose`
- [x] `pnpm vitest run apps/web/tests/unit/idempotency-store.test.ts --reporter=verbose`
- [x] `pnpm vitest run apps/web/tests/unit/notifications-email.test.ts --reporter=verbose`

**Dependencies:** `KUI-11`

**Deliverables:** Inherited

**Implementation write set:** `apps/web/lib/internal/idempotency-store.ts`、`apps/web/lib/internal/notifications-email.ts`、`apps/web/tests/unit/idempotency-store.test.ts`、`apps/web/tests/unit/notifications-email.test.ts`、`apps/web/tests/contract/notifications-email-pg.spec.ts`、`apps/web/tests/contract/mega-agg.spec.ts`、`env.example`、`docs/configuration.md`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** apps/web/lib/internal/{idempotency-store,notifications-email}.ts, apps/web/tests/{unit,contract}/

**Docs and compatibility impact:** 同步 `env.example`、`docs/configuration.md` 的 `INTERNAL_EMAIL_MAX_RETRY_AGE_HOURS` 默认值 72、严格大于 24、header 与清理条件，最终对账说明见 `KUI-35`。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited；使用 `0041..0044` 列，代码可单提交回退。

**Security and privacy:** 超偏斜/超龄输入严格 fail-closed，日志零凭据或正文原文。

**Performance budget:** TTL 清理使用 `0044` partial sweep index（有界批量删除，遵守 `GC-10`）。

**Estimated scope:** `M`（1 个落点：`apps/web/lib/internal`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-1: env.example；T-5: OP-01 入口 header 校验与 TTL 清理边界变更，显式要求全量 CMD-05`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=X-First-Attempt-At 校验与有界 TTL 清理策略; recovery=revert; complete=yes; self-contained=yes; AC=8/8; VER=4/8; landing=1; prod-files=2; scope=M; deps=KUI-11; writeset=序列化于 KUI-11; release=REL-KUI-01 plan child; split-from=KUI-11; exception=N/A`

---

### Task KUI-17: Provider 幂等头、`first_submitted_at` 不可变写入与旧 Owner 隔离

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** **自 `KUI-11` 拆出（G-09），并按 `U7-P1-1`/`U7-03` 去掉与 `KUI-23` 重复的 `400 invalid_first_attempt_at` 条目，同时将 Resend `>= 23h` `blocked_reconciliation` 永久保留、post-TTL 重放边界、SMTP 人工对账 warning 与 `docs/configuration.md` / `plan-long.md` 同步拆入下一卡 `KUI-35`。** 扩展 `EmailOptions` 与 `packages/email/src/providers/resend.ts` 转发 `Idempotency-Key`，首次 dispatch 写入不可变 `first_submitted_at`（后续认领永不覆盖），并通过 owner token / fence 约束保证迟到旧 owner 回写影响 `0 rows` 且不破坏新持有人状态。 生产 sender 先在当前 owner 围栏内持久化首次提交时间，影响零行不得 dispatch；将入站幂等键原样作为选项传入 `sendEmail`。 生产 sender 在请求前仅对有效 owner 原子记录首次提交时间，发送超时及不能证明未投递的异常按结果未知处理，SMTP 明确的 DATA 前失败由 KUI-35 细化。切换 provider 时不得重发。

**Out of scope:** Inherited；核心状态机归 `KUI-11`；`X-First-Attempt-At`（`400`/`422`）与有界 TTL 清理归 `KUI-23`；Resend `>= 23h` 阻断、post-TTL fresh send、SMTP warning、`docs/configuration.md` / `plan-long.md` 归下一卡 `KUI-35`；`DEP-KUI-05` 候选交付归 `KUI-28`。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `resend.ts` 未转发幂等键；原 `KUI-17` 同时承担 `400` 校验复用与多项复合谓词，拆分后各卡均满足 `G-03` 单谓词上限 | `packages/email/src/types.ts:10-34`、`packages/email/src/providers/resend.ts:52-89`、`apps/web/lib/internal/notifications-email.ts:262-316` |

**Acceptance criteria:**

- [x] `EmailOptions` 增加向后兼容的可选 `idempotencyKey` 字段
- [x] `resend.ts` 将 `idempotencyKey` 转发为 Resend `Idempotency-Key` 请求头
- [x] `first_submitted_at` 在首次 provider dispatch 时写入一次
- [x] `first_submitted_at` 在后续任何过期认领中保持首次写入时间戳不可覆盖
- [x] 迟到旧 owner 的完成更新条件影响行数为 `0 rows`
- [x] 迟到旧 owner 写入被拒绝后新持有人行状态保持原样不变
- [x] 内部通知邮件从首次发送到租约接管重发的每次实际 Resend 请求均携带相同的入站幂等键
- [x] 原 provider 已变更的同指纹重试原子转为 `blocked_reconciliation`

**Verification:**

- [x] `pnpm vitest run packages/email/src/providers/resend.test.ts --reporter=verbose`
- [x] `pnpm vitest run packages/email/src/email-sender.test.ts --reporter=verbose`
- [x] `pnpm vitest run apps/web/tests/unit/idempotency-store.test.ts --reporter=verbose`（验证 `first_submitted_at` 单次写入与迟到旧 owner `0 rows` 隔离）
- [x] `pnpm vitest run apps/web/tests/unit/notifications-email.test.ts --reporter=verbose`（通过真实生产 sender 与注入 Resend client 观测首次 dispatch、接管重发时请求的相同幂等键，以及失去 owner 时零发送）。同时覆盖管理端 SMTP 优先与无覆盖回退环境配置。 对过期认领与提交后失败分别切换 provider，断言原子阻断、零发送。
- [x] `CI=true pnpm vitest run apps/web/tests/contract/notifications-email-pg.spec.ts --reporter=verbose`（真实 PG 两条独立连接竞争，验证首次提交时间只写一次和接管后旧 owner 迟到回写零行）

**Dependencies:** `KUI-23`

**Deliverables:** Inherited

**Implementation write set:** `packages/email/src/types.ts`、`packages/email/src/providers/resend.ts`、`packages/email/src/providers/resend.test.ts`、`apps/web/lib/internal/idempotency-store.ts`、`apps/web/lib/internal/notifications-email.ts`、`apps/web/tests/unit/notifications-email.test.ts`、`apps/web/tests/unit/idempotency-store.test.ts`、`apps/web/tests/contract/notifications-email-pg.spec.ts`、`docs/configuration.md`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** packages/email/src/{types,providers/resend,providers/resend.test}.ts, apps/web/lib/internal/idempotency-store.ts, apps/web/tests/unit/idempotency-store.test.ts, apps/web/tests/contract/notifications-email-pg.spec.ts, docs/configuration.md

**Docs and compatibility impact:** 记录首次提交时间写入、原供应商切换和迟到回写语义。 同卡同步 `docs/configuration.md`。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited；使用 `KUI-22`/`KUI-26`/`KUI-24` 字段，代码可单提交回退。

**Security and privacy:** 不在幂等头或存储错误中泄露邮箱正文或 API key。

**Performance budget:** 首次提交时间按主键条件更新，额外开销为 O(1)。

**Estimated scope:** `M`（2 个落点：`packages/email/src`、`apps/web/lib/internal`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-5: @megaui/email 公共类型与 provider 幂等头边界变更，显式要求全量 CMD-05`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=Provider 幂等头、first_submitted_at 不可变写入与旧 owner 隔离; recovery=revert; complete=yes; self-contained=yes; AC=8/8; VER=5/8; landing=2; prod-files=4; scope=M; deps=KUI-23; writeset=序列化于 KUI-23; release=REL-KUI-01 plan child; split-from=KUI-11; exception=N/A`

---

### Task KUI-35: Resend `>= 23h` 阻断、`blocked` 零调用、SMTP 对账与 `OP-01` 文档交付

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** **自 `KUI-17` 拆出（G-03 / U7-P1-1）。** 完成 `OP-01` 供应商超时重放安全边界：当 Resend 所有重试（含过期认领及提交后 `failed`）满足 `now() - first_submitted_at >= 23h` 时转入终态 `blocked_reconciliation`（`expires_at = NULL`，永不自动清理，同 key 重放或 TTL 扫描后始终保持 `0` 次 provider 调用）；完成行被 TTL 删除后同 key 重放仅依据 `X-First-Attempt-At` 决定是否允许 fresh send；SMTP 重投歧义记录包含人工对账 hints 的结构化 warning。同步更新 [`docs/configuration.md`](../configuration.md) 与 [`docs/plan/plan-long.md`](plan-long.md) 。 使用数据库时间对首次提交时间非空的所有可能再次 dispatch 的分支执行相同条件，在最终发送前复核 owner、有效租约、指纹、原 provider 和窗口。仅 pre-dispatch 失败无首投时间。提交后 `failed` 或过期 `in_progress` 行达到 23h，在同键访问或有界扫描中以状态、原 owner 和原 provider 为条件原子转永久阻断，清空 expiry，竞争失败读回最新状态。成功行不可改为 blocked。 发送 owner 仅从其 `in_progress` 回写完成结果。转 `blocked_reconciliation` 使用独立原子条件更新，匹配键、原状态、原 owner、原指纹、原 provider 和 `first_submitted_at IS NOT DISTINCT FROM` 原值，仅允许 `failed` 或租约已过期的 `in_progress`，在 SQL 中复核阻断原因（供应商变更、Resend 已提交满 23h 或 SMTP 提交后结果不明），清空 expiry。并发更新零行必须重读，禁止覆盖成功、新 owner 或因冲突重发。 SMTP 在 DATA 前可证实未交付的拒绝才允许同键重试。限结构化 EmailResponse.error 的 command=CONN 且 originalCode=ECONNREFUSED（仅根据 nodemailer 结构化 originalCode 透传确认，ESOCKET 或 CONN 本身不充分），或 command 明确为 AUTH、MAIL FROM、RCPT TO 阶段且 responseCode 为 4xx/5xx，必须为本次单收件人会话，无先前歧义。由匹配 owner 原子改 failed，保留不可变首投时间。SMTP 的提交后 failed 仅表达此类明确失败。DATA 期间或之后出错、字段不足、超时或带首投时间的过期 in_progress 均为未知，直接阻断或按租约过期转永久人工核对，记录脱敏 warning，TTL 不清理，禁止自动重投。明确失败若回写未成功也按歧义处理。 SMTP 当次异常可由当前 owner 在有效期内直接从 in_progress 原子转为 blocked_reconciliation，其他 owner 不得抢写。无后续请求时的后台扫描由 KUI-36 交付。 Resend 认领后在最终 dispatch 复核时若已满 23h，当前有效 owner 可直接将本次 in_progress 转为 blocked_reconciliation。SQL 同时匹配键、指纹、provider、状态、owner、未到期租约、原非空首投时间与数据库时钟阈值，清空 expiry。零行重读不发，不得覆盖新的 owner 或成功行。 `packages/email` 只向内部 EmailResponse.error 增加可选 originalCode，在 SMTP provider 只透传明确的拒连枚举，不透传原异常、不改公开 API 与脱敏规则。 继承 KUI-23 含正偏斜的保留下界，已过期且无首次尝试头的重放才按既定无头新请求规则处理。 交付未提交孤立记录的运维恢复规程。考虑同键接管，自动清理不触碰 `in_progress`。先停全部接受请求的副本及清理任务并确认无在途发送，再按键排序每批最多 128 行，以事务锁定并复查 `in_progress`、`first_submitted_at IS NULL`、租约已过期、创建和最后租约到期均早于当前时间减去 `max(168h, retry_horizon) + 5min`。仅对确认从未发出的行按原 owner 条件转为提交前 `failed`，按 KUI-23 从当前时刻重新计算保留下界；任何无法证明未发送的记录保留人工核查。重复至无符合条件行并复核，再恢复入口。禁止直接删除、重新发送或输出键与载荷。 本卡实现并在 PG 合约测试中验证已阻断同指纹返回 HTTP 409 和 code=blocked_reconciliation。面向调用方的独立状态码及响应体验收移交 KUI-12 表面 ⑤，交接前不得跳过相关测试。

**Out of scope:** Inherited；`Idempotency-Key` 转发与 `first_submitted_at` 不可变写入已归 `KUI-17`；`no-code` 7 表面发版前审计归后续 `KUI-12`。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 超时后重试存在重复投递风险 | `apps/web/lib/internal/idempotency-store.ts`、`apps/web/lib/internal/notifications-email.ts` |

**Acceptance criteria:**

- [x] Resend 所有重试（含过期认领及提交后 `failed`）在 `now() - first_submitted_at >= 23h` 时转入 `blocked_reconciliation` 状态
- [x] `blocked_reconciliation` 行的 `expires_at` 永久保持为 `NULL`
- [x] `blocked_reconciliation` 行在同键直接重试时 provider 调用为 0。
- [x] TTL 清理后重试同一阻断行时 provider 调用为 0。
- [x] 完成行被 TTL 删除后的同 key 重放严格依据 `X-First-Attempt-At` 决定是否放行 fresh send
- [x] SMTP 结果不明时进入永久阻断状态。
- [x] SMTP 结果不明时记录脱敏人工核对 warning。



**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/notifications-email-pg.spec.ts --reporter=verbose`（验证 completed send 后无 header fresh send +1、超龄 header `422` +0、pre-dispatch `failed` expiry/清理、send → crash → `>23h` blocked → TTL → same-key retry +0）。使用同一数据库时钟固定边界前 1ms、恰好 23h、边界后 1ms，依次断言其余接管条件均满足时同键调用增量 1/0/0，状态分别 succeeded/blocked_reconciliation/blocked_reconciliation。 使用真实生产 sender 与可控 Resend client，模拟供应商已受理后客户端超时并记录 failed，与过期 in_progress 分别执行同一组边界及更换 provider 的零调用负控。另验并发仅一名 owner 发送，超窗同键重试触发阻断。核对 HTTP 409 与 blocked_reconciliation。实际覆盖 SMTP 拒连、认证、MAIL、RCPT 明确失败后重试及受理后断开、字段不全、崩溃、原 owner 竞争和成功行不可覆盖。 真实双连接控制在阈值前 1ms 接管、发送前跨窗，断言零发送与持久阻断，另验竞争成功不可覆盖。 对同卡配置文档中的离线处置在隔离 PG 回放一轮和重跑，核对仅命中超期未提交孤立行，活跃租约、已提交和未知状态不变。
- [x] `CI=true pnpm vitest run apps/web/tests/contract/mega-agg.spec.ts --reporter=verbose`
- [x] `pnpm vitest run packages/email/src/providers/smtp.test.ts --reporter=verbose` 使用项目实际 nodemailer 连接本机无人监听端口，确认拒连原码、模拟 SMTP 服务器 DATA 后断连仍不判为可重试，不对外发信。
- [x] `pnpm vitest run apps/web/tests/unit/notifications-email.test.ts --reporter=verbose`

**Dependencies:** `KUI-17`

**Deliverables:** OP-01 供应商超时重放边界及操作说明。

**Implementation write set:** `apps/web/lib/internal/idempotency-store.ts`、`apps/web/lib/internal/notifications-email.ts`、`apps/web/tests/unit/notifications-email.test.ts`、`apps/web/tests/contract/notifications-email-pg.spec.ts`、`apps/web/tests/contract/mega-agg.spec.ts`、`docs/configuration.md`、`docs/plan/plan-long.md`、`packages/email/src/types.ts`、`packages/email/src/providers/smtp.ts`、`packages/email/src/providers/smtp.test.ts`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** apps/web/lib/internal/{idempotency-store,notifications-email}.ts, apps/web/tests/{unit,contract}/, docs/configuration.md, docs/plan/plan-long.md, packages/email/src/types.ts, packages/email/src/providers/{smtp,smtp.test}.ts

**Docs and compatibility impact:** 更新 `docs/configuration.md` 的 client retry horizon、终态保留、Resend `>= 23h` blocked 状态、SMTP warning 与 operator reconciliation；更新 `plan-long.md` 的 `OP-01` 切片进度。 ER-06 同卡必验 `docs/configuration.md` 的 HTTP 409、错误码、provider 变更与发送后失败语义，并核实 `docs/plan/plan-long.md` OP-01 进度。 SMTP 在 DATA 前可证实未交付的拒绝才允许同键重试。限结构化 EmailResponse.error 的 command=CONN 且 originalCode=ECONNREFUSED（仅根据 nodemailer 结构化 originalCode 透传确认，ESOCKET 或 CONN 本身不充分），或 command 明确为 AUTH、MAIL FROM、RCPT TO 阶段且 responseCode 为 4xx/5xx，必须为本次单收件人会话，无先前歧义。由匹配 owner 原子改 failed，保留不可变首投时间。SMTP 的提交后 failed 仅表达此类明确失败。DATA 期间或之后出错、字段不足、超时或带首投时间的过期 in_progress 均为未知，直接阻断或按租约过期转永久人工核对，记录脱敏 warning，TTL 不清理，禁止自动重投。明确失败若回写未成功也按歧义处理。 Resend 认领后在最终 dispatch 复核时若已满 23h，当前有效 owner 可直接将本次 in_progress 转为 blocked_reconciliation。SQL 同时匹配键、指纹、provider、状态、owner、未到期租约、原非空首投时间与数据库时钟阈值，清空 expiry。零行重读不发，不得覆盖新的 owner 或成功行。 单独说明提交前进程崩溃且无人重试的孤立 `in_progress` 记录，不能当作已提交失败或自动删除。每日至少一次核对超窗且过租约的未提交积压，操作阈值为 128 行，达到阈值暂停入口并执行下述有界对账。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited；使用 `0041..0044` 列，代码可单提交回退。

**Security and privacy:** 超时与 `>= 23h` 窗口严格 fail-closed，日志零凭据/正文原文。

**Performance budget:** 同键重放以主键点查，TTL 清理另用 expiry 部分索引；对账调度预算见 KUI-36。

**Estimated scope:** `M`（3 个落点，4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-5: OP-01 供应商超时重放与文档卡，显式要求全量 CMD-05`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=Resend >=23h 阻断、blocked 零调用、SMTP 对账与 OP-01 文档交付; recovery=revert; complete=yes; self-contained=yes; AC=7/8; VER=4/8; landing=3; prod-files=4; scope=M; deps=KUI-17; writeset=序列化于 KUI-17; release=REL-KUI-01 plan child; split-from=KUI-17; exception=N/A`

---

### Task KUI-36: 邮件超窗对账的有界轮转

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** 继承 KUI-35 的同键阻断条件与原子更新。在 `apps/web/instrumentation.ts` 的 Node.js register() 既有角色检查与 bootstrap 之后，仅在 legacy 且有 DATABASE_URL 的服务运行时动态导入 PG 对账函数，启动时主动执行第一页，独立于任何邮件请求，不加载 provider 配置或发送器；构建、Edge 和 retired 模式不得启动。使用进程全局幂等单例，数据库暂不可用时脱敏报告后限频重试，禁止挂起 Web 启动或安装信号处理器。启动单飞定时器，间隔至少 60s，unref，关闭时取消。每次只处理一页。每轮开始用主键索引倒序 LIMIT 1 锁定本轮最高键 H 与数据库时间 T，保存内存游标。物化页按主键升序查询 `cursor < idempotency_key AND idempotency_key <= H LIMIT 128`，首批无下界。再对页内记录按 DB 当前时间与所有原条件复核，禁止 OFFSET，不能先筛符合条件记录再取页。处理成功才推进到本页最后一键，取满到 H 或不足一页就结束本轮，下一次重新取上界，从最小键开始。若 H 已删除，空页同样结束。新写入高键不能拉长本轮。小键和经过后才到期的记录下一轮覆盖。重启从最小键重新扫描，条件更新保证可重入，不用新表。超时或错误保留游标，下一分钟重试。每页单一有界语句，只复用阻断条件，无发送操作。
在定时器正常调度、每页预算 1s、无失败且每轮范围内可访问键累计不超过 N（含插入）时，一轮最多 B=ceil(N/128)+1 次触发，经过后才到期最迟在随后完整一轮结束前处理，即不超过 2B×61s，另计每次失败、调度延迟与重启开销。记录本轮起始 T、耗时和页数，禁止记录键。对无限范围内新增、持续锁竞争或反复重启不承诺固定延迟。

**Out of scope:** Inherited

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 仅按同键访问处理无法覆盖不再重试的超窗行 | `apps/web/lib/internal/idempotency-store.ts` |

**Acceptance criteria:**

- [x] 无同键后续访问也将达到阈值的失败行转入永久阻断
- [x] 每次物化候选不超过 128 行
- [x] 每实例每分钟至多扫描一页
- [x] 持续新增更高键时仍在声明的时限内处理游标后方已越过的旧记录
- [x] 扫描重启后重新覆盖低键
- [x] 并发成功行不被覆盖
- [x] 失败时保留进度
- [x] 关闭 store 后不再调度

**Verification:**

- [x] `CI=true pnpm vitest run apps/web/tests/contract/notifications-email-pg.spec.ts --reporter=verbose`（真实 PG 万条无关行，EXPLAIN ANALYZE，连续追加超过单页的高键、删除 H、低键追加、已越过行跨 23h、无后续请求、重启和双实例竞争，按可控时钟验证页数与推进时限以及供应商零调用）
- [x] `CI=true pnpm vitest run apps/web/tests/unit/notifications-email.test.ts --reporter=verbose`（单飞、失败、冷却和关闭）
- [x] `CI=true pnpm vitest run apps/web/tests/contract/email-reconciliation-startup.spec.ts --reporter=verbose`（实启生产 Node 服务两次，不触发邮件请求，验证已有超窗记录转终态、重复 register 去重、缺少 provider 也不阻断启动）
- [x] `CI=true pnpm vitest run apps/web/tests/contract/feishu-login-shutdown.spec.ts --reporter=verbose`
- [x] `CI=true pnpm vitest run apps/web/tests/unit/feishu-login-wiring.test.ts --reporter=verbose`

全量 `CMD-05` 仍按继承门独立必跑。

**Dependencies:** `KUI-35`

**Deliverables:** 邮件超窗对账的有界轮转与回归验证。

**Implementation write set:** `apps/web/lib/internal/idempotency-store.ts`、`apps/web/tests/contract/notifications-email-pg.spec.ts`、`apps/web/tests/unit/notifications-email.test.ts`、`docs/configuration.md`、`apps/web/instrumentation.ts`、`apps/web/tests/contract/email-reconciliation-startup.spec.ts`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** apps/web/lib/internal/idempotency-store.ts, apps/web/tests/contract/notifications-email-pg.spec.ts, apps/web/tests/unit/notifications-email.test.ts, docs/configuration.md, apps/web/instrumentation.ts, apps/web/tests/contract/email-reconciliation-startup.spec.ts

**Docs and compatibility impact:** `docs/configuration.md` 同卡说明对账运行条件、推进延迟与重启恢复。

**Rollback mode:** `revert`

**Migration and rollback:** 本地窗口内回退本卡时同步停用下游消费者，已发布后只做前滚修复。不删除历史邮件幂等记录。

**Security and privacy:** 日志不记录凭据、原始标识符或消息正文。

**Performance budget:** 每实例 60s 一页，每页最多 128 个主键，超时 1s。

**Estimated scope:** `M`（2 个生产落点，2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-5: OP-01 对账扫描，显式要求全量 CMD-05`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=邮件超窗对账的有界轮转; recovery=revert; complete=yes; self-contained=yes; AC=8/8; VER=5/8; landing=2; prod-files=2; scope=M; deps=KUI-35; writeset=序列化于 KUI-35; release=REL-KUI-01 plan child; split-from=KUI-35; exception=N/A`

---

### Task KUI-28: 候选镜像签名链与跨仓封签交付

**Task type:** `handoff`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** 完成 KUI-36 后，在本卡仅复核交付前状态与候选构建条件，提交三个账本文件，在同一签名提交上构建并执行 VER4。VER4 为不可自指的提交后交接门，未经核验不得推进任何消费者或报告交接完成。 仅以本次 `libra archive` 导出的 KUI-28 树作为三个上下文源，拒绝继承外部候选 ID。VER4 做 HEAD 超前、脏文件、空 gpgsig 和错误源镜像负控，分别要求在构建或封签前失败。 封签与每处消费者核验 KUI-28 对 KUI-36 的精确三文档差异；验证有效签名与主题但夹入白名单产品文件时也拒绝。 私有工作根保持 `0700`，只在归档解包的子进程中恢复常规读和目录执行权限。封签前以三个最终镜像的默认用户复核工作目录、入口和运行文件，执行最小启动检查并确认收尾。

**Out of scope:** 应用、镜像定义和邮件重放逻辑变更。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| KRD-28 等联调需要同一提交的三个镜像 | `DEP-KUI-05`、`DEP-KRD-06` |

**Acceptance criteria:**

- [x] 冻结 `MEGAUI_COMPOSE_BASE_SHA` 为 KUI-28 提交。
- [x] 精确匹配前置有序单父提交链。
- [x] 每笔前置提交的 gpgsig 非空。
- [x] 每笔前置提交含末尾 Signed-off-by。
- [x] 每笔任务主题与对应 ID 一致。
- [x] 三个候选镜像 ID 互异。
- [x] 各镜像的 revision 标签与冻结 SHA 相同。
- [x] 各镜像的 role 标签与角色匹配。
- [x] 仓外原子生成 `DEP_KUI_05_HANDOFF_FILE`。
**Verification:**

- [x] `docker buildx version`（核实本地候选构建器）
- [x] `docker info --format "{{.OSType}}"`（要求 Linux 引擎）
- [x] `libra diff --no-pager --cached --name-only`（应精确等于以下三个账本文件）
- [x] `KUI-28` 提交后组装并封签双仓外 `DEP_KUI_05_HANDOFF_FILE`（遍历 `MEGAUI_PLAN_BASE..MEGAUI_COMPOSE_BASE_SHA` 全部 34 张前置及交接卡签名、`Signed-off-by` 与 `<KUI-xx>` 提交主题并绑定三枚互异候选镜像 `.Id` 与 OCI 标签，生成 `handoff_bundle_sha256`）：

```bash
set -euo pipefail
export MEGAUI_PULL_POLICY=never
: "${MEGAUI_COMPOSE_BASE_SHA:?KUI-28 signed commit required}"
check_candidate() {
  test "$(libra rev-parse --no-pager --verify 'HEAD^{commit}')" = "$MEGAUI_COMPOSE_BASE_SHA"
  test -z "$(libra status --short)"
}
check_candidate
dir="" KUI28_RECORDS="" KUI28_NONCE=$(openssl rand -hex 16)
[[ "$KUI28_NONCE" =~ ^[a-f0-9]{32}$ ]]
export KUI28_NONCE KUI28_RECORDS
archive_cleanup() {
  local rc=$?
  trap - EXIT
  trap '' INT HUP TERM
  if [ -n "$dir" ]; then rm -rf "$dir" || rc=1; fi
  if [ "$rc" -ne 0 ] && [ -n "$KUI28_RECORDS" ]; then
    archive_tags abort "$KUI28_RECORDS" "$KUI28_NONCE" "$MEGAUI_COMPOSE_BASE_SHA" || rc=1
  fi
  exit "$rc"
}
trap archive_cleanup EXIT
trap 'exit 130' INT HUP TERM
dir=$(mktemp -d)
ctx="$dir/tree"
mkdir "$ctx"
KUI28_RECORDS=$(mktemp -d "$PIN_ROOT/kui28.XXXXXXXX")
printf '%s\n' "$KUI28_NONCE" "$MEGAUI_COMPOSE_BASE_SHA" >"$KUI28_RECORDS/owner"





libra archive --format=tar "$MEGAUI_COMPOSE_BASE_SHA" | (umask 022; tar -xf - -C "$ctx")
chmod 0755 "$ctx"
build_role() {
  local role=$1 path_in_repo=$2 target=$3
  check_candidate
  local tag="kui28-$role:$KUI28_NONCE" list
  list=$(docker image ls --no-trunc --filter "reference=$tag" -q)
  test -z "$list"
  printf '%s\n' "$tag" >"$KUI28_RECORDS/$role.tag"
  docker build --pull=false -t "$tag" --label "kui28.owner=$KUI28_NONCE" -f "$ctx/$path_in_repo" --target "$target" \
    --label "org.opencontainers.image.revision=$MEGAUI_COMPOSE_BASE_SHA" \
    --label "ai.gitmega.image.role=$role" --iidfile "$KUI28_RECORDS/$role.id" "$ctx"
  check_resolved "$tag" "$(cat "$KUI28_RECORDS/$role.id")"
}
for role in megaui megaui-db-init megaui-collab; do
  case "$role" in
    megaui) build_role "$role" apps/web/Dockerfile runner ;;
    megaui-db-init) build_role "$role" apps/web/Dockerfile db-init ;;
    megaui-collab) build_role "$role" apps/collab-server/Dockerfile runner ;;
  esac
done
chmod 0400 "$KUI28_RECORDS/"*.id "$KUI28_RECORDS/"*.tag "$KUI28_RECORDS/owner"
chmod 0500 "$KUI28_RECORDS"
archive_tags verify "$KUI28_RECORDS" "$KUI28_NONCE" "$MEGAUI_COMPOSE_BASE_SHA"
MEGAUI_IMAGE=$(cat "$KUI28_RECORDS/megaui.id")
MEGAUI_DB_INIT_IMAGE=$(cat "$KUI28_RECORDS/megaui-db-init.id")
MEGAUI_COLLAB_IMAGE=$(cat "$KUI28_RECORDS/megaui-collab.id")
export MEGAUI_IMAGE MEGAUI_DB_INIT_IMAGE MEGAUI_COLLAB_IMAGE
for id in "$MEGAUI_IMAGE" "$MEGAUI_DB_INIT_IMAGE" "$MEGAUI_COLLAB_IMAGE"; do
  [[ "$id" =~ ^sha256:[0-9a-f]{64}$ ]]
  test "$(docker run --rm --network none --entrypoint id "$id" -u)" = 1001
done
docker run --rm --network none --entrypoint sh "$MEGAUI_IMAGE" -ec 'test -r /app/apps/web/server.js && node --check /app/apps/web/server.js'
docker run --rm --network none --entrypoint sh "$MEGAUI_DB_INIT_IMAGE" -ec '
  cd /app/packages/database
  test -r src/migrate-locked.ts; test -r package.json; test -r drizzle/meta/_journal.json
  node -e "require(\"./drizzle/meta/_journal.json\").entries.forEach(e=>require(\"fs\").readFileSync(\"drizzle/\"+e.tag+\".sql\"))"'
docker run --rm --network none --entrypoint sh "$MEGAUI_COLLAB_IMAGE" -ec '
  cd /app/apps/collab-server
  test -r src/index.ts && test -r package.json && test -r tsconfig.json && test -r /app/packages/core/package.json'
smoke_archive() (
  set -euo pipefail
  local cid status
  local env_args=()
  if [ "$2" = db ]; then
    env_args=(-e DATABASE_URL=postgresql://postgres@127.0.0.1:1/megaui_test -e DATABASE_ADMIN_URL=postgresql://postgres@127.0.0.1:1/postgres)
  fi

  RUN_NONCE=$(fixture_nonce)
  trap 'trap "" INT HUP TERM; fixture_cleanup "$RUN_NONCE" || exit 1' EXIT
  trap 'exit 130' INT TERM HUP
  cid=$(fixture_start "$1" --network none -e HOSTNAME=0.0.0.0 \
    -e MEGA_COLLAB_INTERNAL_TOKEN=test-token -e MEGA_COLLAB_AUTHZ_URL=http://127.0.0.1:7001/api/internal/collab/access \
    ${env_args[@]+"${env_args[@]}"})




  test "$(docker inspect --format "{{.Image}}" "$cid")" = "$1"
  if [ "$2" = db ]; then
    status=$(timeout 30 docker wait "$cid")
    test "$status" = 1
    docker logs "$cid" >"$dir/stdout" 2>"$dir/stderr"
    test ! -s "$dir/stdout"
    printf 'migration_admin_connect_failed\n' | cmp - "$dir/stderr"
  else
    timeout 50 docker exec "$cid" node -e '
      const url=process.argv[1]
      async function run() {
        for (let i=0; i<30; i++) {
          try {
            const r=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(1500)})
            await r.arrayBuffer()
            if (r.status===200) return
          } catch {}
          await new Promise(resolve=>setTimeout(resolve,500))
        }
        process.exitCode=1
      }
      run()' "$2"
  fi
)
smoke_archive "$MEGAUI_DB_INIT_IMAGE" db
smoke_archive "$MEGAUI_COLLAB_IMAGE" http://127.0.0.1:7002/readyz
smoke_archive "$MEGAUI_IMAGE" http://127.0.0.1:7001/api/livez
check_candidate
archive_tags verify "$KUI28_RECORDS" "$KUI28_NONCE" "$MEGAUI_COMPOSE_BASE_SHA"
python3 - <<'PY'
import hashlib, json, os, re, subprocess, sys
from pathlib import Path

EXPECTED_KUI_PREREQ_ORDER = (
    "KUI-01", "KUI-02", "KUI-15", "KUI-29", "KUI-25", "KUI-03", "KUI-16", "KUI-30", "KUI-34",
    "KUI-04", "KUI-05", "KUI-18", "KUI-20", "KUI-06", "KUI-37", "KUI-32",
    "KUI-07", "KUI-21", "KUI-22", "KUI-31", "KUI-26", "KUI-24", "KUI-19", "KUI-08", "KUI-09", "KUI-27", "KUI-33", "KUI-10", "KUI-11", "KUI-23", "KUI-17", "KUI-35", "KUI-36", "KUI-28",
)
EXPECTED_KUI_PREREQS = set(EXPECTED_KUI_PREREQ_ORDER)

def outside_file_raw(raw_path, label, root, *, must_exist=True):
    if not isinstance(raw_path, str) or not raw_path.strip():
        sys.exit(label + " path is required")
    p_in = Path(raw_path.strip())
    if not p_in.is_absolute():
        sys.exit(label + " must be absolute path: " + raw_path)
    p = p_in.resolve()
    if p.is_relative_to(root):
        sys.exit(label + " must reside outside repo cwd")
    peer_repo = root.parent / ("megaui" if root.name == "mega2" else "mega2")
    if peer_repo.is_dir() and p.is_relative_to(peer_repo.resolve()):
        sys.exit(label + " must reside outside peer repo")
    if must_exist and not p.is_file():
        sys.exit(label + " file not found: " + str(p))
    return p

def has_valid_final_sob(msg_body):
    raw_lines = msg_body.splitlines()
    if raw_lines and all(ln == "" or ln.startswith("    ") for ln in raw_lines):
        lines = [ln[4:] if ln.startswith("    ") else "" for ln in raw_lines]
    else:
        lines = raw_lines
    paras = []
    cur = []
    for ln in lines:
        if not ln.strip():
            if cur:
                paras.append(cur)
                cur = []
        else:
            cur.append(ln.rstrip())
    if cur:
        paras.append(cur)
    if len(paras) < 2:
        return False
    last_para = paras[-1]
    trailer_re = re.compile(r"^[A-Za-z0-9-]+:[ \t]+\S")
    cont_re = re.compile(r"^[ \t]+\S")
    if not trailer_re.match(last_para[0]):
        return False
    trailers = []
    for ln in last_para:
        if trailer_re.match(ln):
            trailers.append(ln)
        elif cont_re.match(ln) and trailers:
            trailers[-1] = trailers[-1] + " " + ln.strip()
        else:
            return False
    sob_re = re.compile(r"^Signed-off-by:[ \t]+\S(?:.*\S)?[ \t]+<[^<>\s@]+@[^<>\s@]+>$")
    return any(sob_re.fullmatch(t) for t in trailers)

def compute_dep_kui_05_bundle_sha(plan_base, bsha, imgs, pcommits, gov_sha=""):
    core = {
        "handoff_id": "DEP-KUI-05",
        "megaui_plan_base": plan_base,
        "megaui_compose_base_sha": bsha,
        "megaui_pull_policy": "never",
        "governance_commit": gov_sha,
        "images": {
            "megaui": imgs["megaui"],
            "megaui-collab": imgs["megaui-collab"],
            "megaui-db-init": imgs["megaui-db-init"],
        },
        "prereq_commits": {pid: pcommits[pid] for pid in sorted(pcommits)},
    }
    return hashlib.sha256(json.dumps(core, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()

def load_and_verify_dep_kui_05_handoff(root):
    if os.environ.get("MEGAUI_PULL_POLICY", "").strip() != "never":
        sys.exit("MEGAUI_PULL_POLICY must equal never")
    env_bsha = os.environ.get("DEP_KUI_05_BUNDLE_SHA256", "").strip()
    if re.fullmatch(r"[0-9a-f]{64}", env_bsha) is None:
        sys.exit(f"DEP_KUI_05_BUNDLE_SHA256 missing or invalid 64-hex: {env_bsha!r}")
    hp = outside_file_raw(os.environ.get("DEP_KUI_05_HANDOFF_FILE", ""), "DEP_KUI_05_HANDOFF_FILE", root)
    data = json.loads(hp.read_text(encoding="utf-8"))
    if data.get("handoff_id") != "DEP-KUI-05":
        sys.exit("handoff_id must equal DEP-KUI-05")
    if data.get("megaui_pull_policy") != "never":
        sys.exit("handoff megaui_pull_policy must equal never")
    pbase = str(data.get("megaui_plan_base", "")).strip()
    if re.fullmatch(r"[0-9a-f]{40}", pbase) is None or pbase == "0" * 40:
        sys.exit(f"invalid handoff megaui_plan_base: {pbase!r}")
    bsha = str(data.get("megaui_compose_base_sha", "")).strip()
    if re.fullmatch(r"[0-9a-f]{40}", bsha) is None or bsha == "0" * 40 or bsha == pbase:
        sys.exit(f"invalid handoff megaui_compose_base_sha: {bsha!r}")
    gov_sha = str(data.get("governance_commit", "")).strip()
    if gov_sha and (re.fullmatch(r"[0-9a-f]{40}", gov_sha) is None or gov_sha == "0" * 40 or gov_sha in (pbase, bsha)):
        sys.exit(f"invalid handoff governance_commit: {gov_sha!r}")
    imgs = data.get("images")
    if not isinstance(imgs, dict) or set(imgs) != {"megaui", "megaui-collab", "megaui-db-init"}:
        sys.exit("handoff images must contain exact 3 megaui roles")
    if len(set(imgs.values())) != 3:
        sys.exit("handoff images must be pairwise distinct")
    for role, img_id in imgs.items():
        if not isinstance(img_id, str) or re.fullmatch(r"sha256:[0-9a-f]{64}", img_id) is None:
            sys.exit(f"invalid handoff image ID for {role}: {img_id!r}")
    pcommits = data.get("prereq_commits")
    if not isinstance(pcommits, dict) or set(pcommits) != EXPECTED_KUI_PREREQS:
        sys.exit("handoff prereq_commits must cover exact 34 KUI prereqs")
    seen_p = set()
    for pid, csha in pcommits.items():
        if not isinstance(csha, str) or re.fullmatch(r"[0-9a-f]{40}", csha) is None or csha == "0" * 40 or csha == pbase or (gov_sha and csha == gov_sha) or csha in seen_p:
            sys.exit(f"invalid/duplicate handoff prereq commit for {pid}: {csha!r}")
        seen_p.add(csha)
    if pcommits["KUI-28"] != bsha:
        sys.exit("handoff prereq_commits['KUI-28'] must equal megaui_compose_base_sha")
    want_bundle = compute_dep_kui_05_bundle_sha(pbase, bsha, imgs, pcommits, gov_sha)
    if str(data.get("handoff_bundle_sha256", "")).strip() != want_bundle:
        sys.exit("DEP_KUI_05_HANDOFF_FILE handoff_bundle_sha256 digest mismatch")
    if want_bundle != env_bsha:
        sys.exit(f"DEP_KUI_05_BUNDLE_SHA256 mismatch: env={env_bsha} file={want_bundle}")
    return data, pbase, bsha, imgs, pcommits, want_bundle

def verify_megaui_prereq_history(megaui_repo, pbase, bsha, pcommits, gov_sha=""):
    def check_landing(commit, files):
        def vcs(*args):
            return subprocess.check_output(["libra", "--no-pager", *args], cwd=str(megaui_repo), text=True)
        hdr, sep, body = vcs("log", "-n", "1", "--pretty=raw", commit).partition("\n\n")
        pp = re.findall(r"(?m)^parent ([0-9a-f]{40})$", hdr)
        if len(pp) != 1 or not sep or not re.search(r"(?m)^gpgsig \S", hdr) or not has_valid_final_sob(body):
            sys.exit("megaui landing signature, parent or DCO mismatch")
        if set(vcs("diff", "--name-only", pp[0], commit).splitlines()) != files:
            sys.exit("megaui landing write set mismatch")
        return pp[0]
    docs = {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md", "docs/plan/README.md"}
    landing = pbase if gov_sha else check_landing(pbase, {"docs/plan/plan-long.md"})
    if gov_sha:
        if check_landing(gov_sha, {"docs/plan/plan-long.md"}) != pbase:
            sys.exit("plan-long commit does not follow landing")
    check_landing(landing, docs)
    if not megaui_repo.is_dir():
        sys.exit(f"missing sibling megaui repo: {megaui_repo}")
    if subprocess.check_output(["libra", "rev-parse", "--no-pager", "--verify", pbase + "^{commit}"], cwd=str(megaui_repo), text=True).strip() != pbase:
        sys.exit(f"megaui plan_base {pbase} unresolvable in sibling repo")
    if subprocess.check_output(["libra", "rev-parse", "--no-pager", "--verify", bsha + "^{commit}"], cwd=str(megaui_repo), text=True).strip() != bsha:
        sys.exit(f"megaui base {bsha} unresolvable in sibling repo")
    if subprocess.check_output(["libra", "merge-base", "--no-pager", pbase, bsha], cwd=str(megaui_repo), text=True).strip() != pbase:
        sys.exit(f"megaui plan_base {pbase} is not an ancestor of {bsha}")
    revs = [ln.strip() for ln in subprocess.check_output(["libra", "rev-list", "--no-pager", "--reverse", f"{pbase}..{bsha}"], cwd=str(megaui_repo), text=True).splitlines() if ln.strip()]
    exp_cnt = len(EXPECTED_KUI_PREREQ_ORDER) + 4 + (1 if gov_sha else 0)
    if len(revs) != exp_cnt or revs[-1] != bsha:
        sys.exit(f"megaui {pbase}..{bsha} commit count/tail mismatch: count={len(revs)} expected={exp_cnt}")
    found = {}
    for idx, csha in enumerate(revs):
        raw_log = subprocess.check_output(["libra", "log", "-n", "1", "--no-pager", "--pretty=raw", csha], cwd=str(megaui_repo), text=True)
        if "\n\n" not in raw_log:
            sys.exit(f"megaui commit {csha} missing message body")
        header, msg_body = raw_log.split("\n\n", 1)
        parents = [ln.split()[1] for ln in header.splitlines() if ln.startswith("parent ") and len(ln.split()) == 2]
        want_parent = pbase if idx == 0 else revs[idx - 1]
        if parents != [want_parent]:
            sys.exit(f"megaui commit {csha} parent mismatch: got={parents} want={[want_parent]}")
        if not re.search(r"(?m)^gpgsig \S", header):
            sys.exit(f"megaui commit {csha} missing gpgsig")
        if not has_valid_final_sob(msg_body):
            sys.exit(f"megaui commit {csha} missing valid final Signed-off-by trailer")
        body_lines = [ln[4:] if ln.startswith("    ") else "" for ln in msg_body.splitlines()] if msg_body.splitlines() and all(ln == "" or ln.startswith("    ") for ln in msg_body.splitlines()) else msg_body.splitlines()
        subj = next((ln.strip() for ln in body_lines if ln.strip()), "")
        hits = re.findall(r"(?<![A-Z0-9-])KUI-\d{2}(?![A-Z0-9-])", subj)
        if gov_sha and idx == 0:
            if csha != gov_sha:
                sys.exit(f"megaui governance commit mismatch: got={csha} want={gov_sha}")
            if hits:
                sys.exit(f"megaui governance commit {csha} must not carry KUI task ID: {hits}")
            touched = [n.strip() for n in subprocess.check_output(["libra", "diff", "--no-pager", "--name-only", want_parent, csha], cwd=str(megaui_repo), text=True).splitlines() if n.strip()]
            if touched != ["docs/plan/plan-long.md"]:
                sys.exit(f"megaui governance commit {csha} must touch exact docs/plan/plan-long.md: {touched}")
            continue
        offset = idx - (1 if gov_sha else 0)
        split = EXPECTED_KUI_PREREQ_ORDER.index("KUI-06") + 1
        if offset in (split, split + 1):
            if offset == split:
                if want_parent != "50044fe90b17638a758e099af3c691e5c3a85657" or subj != "docs(plan): freeze R63 paired readiness review":
                    sys.exit("unexpected paired review landing")
                check_landing(csha, docs)
            else:
                if subj != "docs(plan): synchronize R63 long plan index":
                    sys.exit("unexpected paired review index")
                check_landing(csha, {"docs/plan/plan-long.md"})
            continue
        offset = offset if offset < split else offset - 2
        latest = EXPECTED_KUI_PREREQ_ORDER.index("KUI-19") + 1
        if offset in (latest, latest + 1):
            if offset == latest:
                if want_parent != "19c317eb9774114fda9281011f3479b6acd0622e" or subj != "docs(plan): freeze R65 paired readiness review":
                    sys.exit("unexpected R65 paired review landing")
                check_landing(csha, docs)
            else:
                if subj != "docs(plan): synchronize R65 long plan index":
                    sys.exit("unexpected R65 paired review index")
                check_landing(csha, {"docs/plan/plan-long.md"})
            continue
        want_pid = EXPECTED_KUI_PREREQ_ORDER[offset if offset < latest else offset - 2]
        if hits != [want_pid]:
            sys.exit(f"megaui commit {csha} order/subject mismatch: want={[want_pid]} found={hits} ({subj!r})")
        if want_pid == "KUI-28":
            handoff_docs = {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md", "docs/plan/README.md"}
            handoff_diff = subprocess.check_output(["libra", "diff", "--no-pager", "--name-only", want_parent, csha], cwd=str(megaui_repo), text=True).splitlines()
            if len(handoff_diff) != 3 or set(handoff_diff) != handoff_docs:
                sys.exit("KUI-28 must only change the exact three plan documents")
        if pcommits is not None and pcommits.get(want_pid) != csha:
            sys.exit(f"megaui prereq {want_pid} commit mismatch: handoff={pcommits.get(want_pid)} history={csha}")
        found[want_pid] = csha
    if len(set(found.values())) != len(EXPECTED_KUI_PREREQ_ORDER) or found.get("KUI-28") != bsha:
        sys.exit("megaui prereq history incomplete")
    return found

def inspect_megaui_image_identity(env_key, role, imgs, bsha):
    env_val = os.environ.get(env_key, "").strip()
    if env_val != imgs[role]:
        sys.exit(f"{env_key} ({env_val!r}) != frozen handoff image for {role} ({imgs[role]!r})")
    want_str = f"{imgs[role]}|{role}|{bsha}"
    img_info = subprocess.check_output(
        ["docker", "image", "inspect", "-f", '{{.Id}}|{{index .Config.Labels "ai.gitmega.image.role"}}|{{index .Config.Labels "org.opencontainers.image.revision"}}', env_val],
        text=True,
    ).strip()
    if img_info != want_str:
        sys.exit(f"{env_key} image identity mismatch: {img_info!r} != {want_str!r}")
    return want_str

if os.environ.get("MEGAUI_PULL_POLICY", "").strip() != "never":
    sys.exit("MEGAUI_PULL_POLICY must equal never")
repo_root = Path.cwd().resolve()
plan_base = (os.environ.get("MEGAUI_PLAN_BASE") or os.environ.get("PLAN_BASE") or "").strip()
bsha = os.environ.get("MEGAUI_COMPOSE_BASE_SHA", "").strip()
for nm, sv in (("MEGAUI_PLAN_BASE", plan_base), ("MEGAUI_COMPOSE_BASE_SHA", bsha)):
    if re.fullmatch(r"[0-9a-f]{40}", sv) is None or sv == "0" * 40:
        sys.exit(f"{nm} must be non-null 40-hex commit SHA: {sv!r}")
if plan_base == bsha:
    sys.exit("MEGAUI_COMPOSE_BASE_SHA must differ from MEGAUI_PLAN_BASE")
def verify_candidate_state(actual, status, expected):
    if re.fullmatch(r"[0-9a-f]{40}", actual) is None or actual == "0" * 40:
        sys.exit("HEAD invalid")
    if actual != expected or status.strip():
        sys.exit("candidate HEAD or worktree drift")

def verify_live_state():
    current = subprocess.check_output(["libra", "merge-base", "--no-pager", "HEAD", "HEAD"], cwd=str(repo_root), text=True).strip()
    verify_candidate_state(current, subprocess.check_output(["libra", "status", "--short"], cwd=str(repo_root), text=True), bsha)

verify_live_state()




for nm, sv in (("MEGAUI_PLAN_BASE", plan_base), ("MEGAUI_COMPOSE_BASE_SHA", bsha)):
    if subprocess.check_output(["libra", "rev-parse", "--no-pager", "--verify", sv + "^{commit}"], cwd=str(repo_root), text=True).strip() != sv:
        sys.exit(f"{nm} does not resolve: {sv}")
if subprocess.check_output(["libra", "merge-base", "--no-pager", plan_base, bsha], cwd=str(repo_root), text=True).strip() != plan_base:
    sys.exit("MEGAUI_PLAN_BASE is not an ancestor of MEGAUI_COMPOSE_BASE_SHA")
if subprocess.check_output(["libra", "merge-base", "--no-pager", bsha, "HEAD"], cwd=str(repo_root), text=True).strip() != bsha:
    sys.exit("MEGAUI_COMPOSE_BASE_SHA is not an ancestor of HEAD")
gov_sha = os.environ.get("MEGAUI_GOVERNANCE_COMMIT", "").strip()
if gov_sha and (re.fullmatch(r"[0-9a-f]{40}", gov_sha) is None or gov_sha == "0" * 40 or gov_sha in (plan_base, bsha)):
    sys.exit(f"invalid MEGAUI_GOVERNANCE_COMMIT: {gov_sha!r}")
pcommits = verify_megaui_prereq_history(repo_root, plan_base, bsha, None, gov_sha)
imgs = {}
for env_k, role in (("MEGAUI_IMAGE", "megaui"), ("MEGAUI_COLLAB_IMAGE", "megaui-collab"), ("MEGAUI_DB_INIT_IMAGE", "megaui-db-init")):
    img_id = os.environ.get(env_k, "").strip()
    if re.fullmatch(r"sha256:[0-9a-f]{64}", img_id) is None:
        sys.exit(f"{env_k} must be immutable sha256 digest: {img_id!r}")
    imgs[role] = img_id
if len(set(imgs.values())) != 3:
    sys.exit("candidate image IDs must be pairwise distinct")
for env_k, role in (("MEGAUI_IMAGE", "megaui"), ("MEGAUI_COLLAB_IMAGE", "megaui-collab"), ("MEGAUI_DB_INIT_IMAGE", "megaui-db-init")):
    inspect_megaui_image_identity(env_k, role, imgs, bsha)
# Replay the real successful inputs with one change at a time, without mutating refs, files or images.
from unittest.mock import patch
def must_reject(expected, action):
    try:
        action()
    except SystemExit as err:
        if expected not in str(err):
            raise
        return
    sys.exit("negative handoff control did not fail: " + expected)

other = ("1" if bsha[0] != "1" else "2") + bsha[1:]
must_reject("worktree drift", lambda: verify_candidate_state(other, "", bsha))
must_reject("worktree drift", lambda: verify_candidate_state(bsha, " M apps/web/Dockerfile\n", bsha))
must_reject("image identity mismatch", lambda: inspect_megaui_image_identity("MEGAUI_IMAGE", "megaui", imgs, other))
real_output = subprocess.check_output
def mutated_history(case):
    def output(argv, *args, **kwargs):
        raw = real_output(argv, *args, **kwargs)
        if argv[-1] == bsha and argv[1] == "log" and case == "signature":
            return re.sub(r"(?m)^gpgsig [^\n]+", "gpgsig ", raw)
        if argv[-1] == bsha and argv[1] == "diff" and case == "write-set":
            return raw.rstrip("\n") + "\napps/web/Dockerfile\n"
        return raw
    with patch.object(subprocess, "check_output", output):
        verify_megaui_prereq_history(repo_root, plan_base, bsha, pcommits, gov_sha)
must_reject("missing gpgsig", lambda: mutated_history("signature"))
must_reject("exact three plan documents", lambda: mutated_history("write-set"))
verify_live_state()
records = Path(os.environ["KUI28_RECORDS"])
if records.parent != Path(os.environ["PIN_ROOT"]) or records.is_symlink() or records.stat().st_mode & 0o777 != 0o500:
    sys.exit("private candidate records required")
for role, expected in imgs.items():
    file = records / (role + ".id")
    if file.is_symlink() or not file.is_file() or file.stat().st_mode & 0o777 != 0o400 or file.read_text().strip() != expected:
        sys.exit(f"archive build ID drift: {role}")
hp = outside_file_raw(os.environ.get("DEP_KUI_05_HANDOFF_FILE", ""), "DEP_KUI_05_HANDOFF_FILE", repo_root, must_exist=False)
hp.parent.mkdir(parents=True, exist_ok=True)
bundle_sha = compute_dep_kui_05_bundle_sha(plan_base, bsha, imgs, pcommits, gov_sha)
payload = {
    "handoff_id": "DEP-KUI-05",
    "megaui_plan_base": plan_base,
    "megaui_compose_base_sha": bsha,
    "megaui_pull_policy": "never",
    "governance_commit": gov_sha,
    "images": imgs,
    "prereq_commits": {pid: pcommits[pid] for pid in sorted(pcommits)},
    "handoff_bundle_sha256": bundle_sha,
}
tmp_hp = hp.parent / f".{hp.name}.tmp.{os.getpid()}"
tmp_hp.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")
os.replace(tmp_hp, hp)
print(f"DEP_KUI_05_BUNDLE_SHA256={bundle_sha}")
print("KUI28_HANDOFF_FREEZE_OK")
PY
```

**Dependencies:** `KUI-36`

**Deliverables:** `docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md` 与双仓外 `DEP_KUI_05_HANDOFF_FILE`。以 `KUI-28` 提交冻结 `MEGAUI_COMPOSE_BASE_SHA` 并三个本地候选镜像分别以 `--label "org.opencontainers.image.revision=${MEGAUI_COMPOSE_BASE_SHA}"` 和角色专属 `--label "ai.gitmega.image.role=megaui|megaui-collab|megaui-db-init"` 构建，将绑定 `megaui_compose_base_sha`、三镜像 ID 与 34 笔前置提交的 JSON 写入双仓外 `DEP_KUI_05_HANDOFF_FILE`，正式交付 `DEP-KUI-05`

**Implementation write set:** `docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** docs/plan/plan-20261212-kubernetes-readiness.md, docs/plan/plan-status.md, docs/plan/README.md

**Docs and compatibility impact:** 精确同步 `docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md` 中的交接条件，VER4 结果由下一卡回填。

**Rollback mode:** `revert`

**Migration and rollback:** 交接失败停止消费，隔离未封签或不匹配的候选，核验后再交付。

**Security and privacy:** 禁止读取工作区私有配置或向远端推送。

**Performance budget:** `N/A`（一次性交接）

**Estimated scope:** `S`（0 个生产落点，0 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `no-release`

**Full-suite trigger:** `T-5: 候选交付前显式执行全量 CMD-05`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=handoff; axis=候选镜像签名链与跨仓封签交付; recovery=revert; complete=yes; self-contained=yes; AC=9/20; VER=4/20; landing=0; prod-files=0; scope=S; deps=KUI-36; writeset=序列化于 KUI-36; release=no-release; split-from=KUI-17; exception=N/A`

---

### Task KUI-39: 协作文档不存在时返回拒绝结果

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** `FIX-KUI-01`（ER-10 的唯一任务 ID 为 `KUI-39`）。仅在内部协作权限路由把查找不到所请求文档的类型化异常映射为现有的拒绝响应。使用引擎公开错误类型与协作结果契约。沿用请求鉴权和校验顺序，保持已存在文档的权限结果与其余失败语义。

**Out of scope:** 不改引擎 ACL、凭据、数据库、票据、客户端、迁移或 Compose。不添加与测试 ID 绑定的分支，只捕获 resolveDocAccess 调用抛出的 MegaNotFoundError 实例，不按消息或字符串错误码匹配。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 配套测试 `KRD-36 VER4` 在全新数据库两次收到 500 | `apps/web/app/api/internal/collab/access/route.ts` 直接调用 `resolveDocAccess`。`packages/engine/src/services/acl.ts` 的 `resolveDocRole` 对缺失的文档抛出 `MegaNotFoundError`，日志含 `MEGA_NOT_FOUND`。 |

**Acceptance criteria:**

- [x] AC1 未认证请求返回 401。
- [x] AC2 未认证请求不调用 ACL。
- [x] AC3 已认证但结构无效的请求返回 400。
- [x] AC4 无效请求不调用 ACL。
- [x] AC5 已知文档的有效请求返回 200。
- [x] AC6 已知文档的权限响应体保持原值。
- [x] AC7 缺失文档 A 返回 200。
- [x] AC8 缺失文档 A 的响应体精确等于 `{allow:false, readOnly:true, role:"none", reason:"no_access"}`。
- [x] AC9 缺失文档 B 返回 200。
- [x] AC10 缺失文档 B 的响应体精确等于 `{allow:false, readOnly:true, role:"none", reason:"no_access"}`。
- [x] AC11 仅带相同错误码的非实例异常原样抛出。
- [x] AC12 数据库故障原样抛出。

**Verification:**

- [x] VER1 仅添加回归测试后执行 `CI=true pnpm vitest run apps/web/tests/unit/collab-internal-access.test.ts --reporter=verbose`，确认因缺失文档的类型化异常而失败。
- [x] VER2 路由修复后再执行 `CI=true pnpm vitest run apps/web/tests/unit/collab-internal-access.test.ts --reporter=verbose`，覆盖 AC1..12，A、B 为两个不同文档 ID。
- [x] VER3 `CI=true pnpm vitest run packages/engine/src/services/collab/authz.test.ts --reporter=verbose` 验证授权服务契约。

另执行继承的 CMD-01、CMD-02、CMD-03、CMD-05 和 `bash scripts/check-docs-links.sh`，逐门记录，不计入本卡 VER 数。以上命令失败即整卡不通过。拒绝体不携带输入或错误详情。

**Dependencies:** `KUI-28`、`DEP-KUI-01`（本轮 M0）

**Deliverables:** 内部路由、回归测试和配置指南。

**Implementation write set:** `apps/web/app/api/internal/collab/access/route.ts`、`apps/web/tests/unit/collab-internal-access.test.ts`、`docs/configuration.md`、`docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** `N/A`

**Files likely touched:** 同 Implementation write set。

**Docs and compatibility impact:** 在 `docs/configuration.md` 说明内部请求状态与拒绝体的边界。已认证的缺失文档从非预期 500 改为 200 与显式拒绝，既有文档和未认证行为不变，不扩大权限。

**Rollback mode:** `revert`

**Migration and rollback:** 无迁移。回退时停止消费新候选，保持 `KRD-36` 阻塞，不回用旧交接。

**Security and privacy:** 不回显凭据、用户或文档标识，不向客户端披露文档存在性细节。

**Performance budget:** 零额外数据库查询，零额外网络调用。

**Estimated scope:** `M`（单路由、单生产文件，一处内部 HTTP 失败响应变化）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-KUI-01`

**Full-suite trigger:** `T-5: 明确要求运行完整 CMD-05`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=implementation; axis=协作文档不存在时返回拒绝结果; recovery=revert; complete=yes; self-contained=yes; AC=12/8@EX-04; VER=3/8; landing=1; prod-files=1; scope=M; deps=KUI-28,DEP-KUI-01; writeset=序列化于 KUI-28; release=REL-KUI-01 plan child; split-from=N/A; exception=EX-04`

---


### Task KUI-40: 修复后候选重建与重新封签

**Task type:** `handoff`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** 沿用原归档函数接口的 KUI28 名称，使用全新私有 PIN_ROOT 与新交接输出路径，旧候选及记录隔离。复核 36 个成员、8 个治理提交和 KUI-39 六文件边界。完成 KUI-39 后，在本卡仅复核交付前状态与候选构建条件，提交三个账本文件，在同一签名提交上构建并执行 VER4..81。这些检查为不可自指的提交后交接门，未经核验不得推进任何消费者或报告交接完成。 仅以本次 `libra archive` 导出的 KUI-40 树作为三个上下文源，拒绝继承外部候选 ID。其中包括 HEAD 超前、脏文件、空 gpgsig 和错误源镜像负控，分别要求在构建或封签前失败。 封签与每处消费者核验 KUI-40 对 KUI-39 的精确三文档差异；验证有效签名与主题但夹入白名单产品文件时也拒绝。 私有工作根保持 `0700`，只在归档解包的子进程中恢复常规读和目录执行权限。封签前以三个最终镜像的默认用户复核工作目录、入口和运行文件，执行最小启动检查并确认收尾。

**Out of scope:** 应用、镜像定义和邮件重放逻辑变更。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| KRD-28 等联调需要同一提交的三个镜像 | `DEP-KUI-05`、`DEP-KRD-06` |

**Acceptance criteria:**

- [x] AC1 `MEGAUI_COMPOSE_BASE_SHA` 为 KUI-40 签名提交。
- [x] AC2 候选区间为唯一规定顺序。
- [x] AC3 每笔提交的父节点唯一。
- [x] AC4 每笔提交的 gpgsig 非空。
- [x] AC5 每笔提交有末尾 Signed-off-by。
- [x] AC6 每笔任务主题标识唯一对应任务 ID。
- [x] AC7 KUI-39 写集精确为六文件。
- [x] AC8 KUI-40 写集精确为三文件。
- [x] AC9 `governance_commit` 为空。
- [x] AC10 三枚镜像 ID 互异。
- [x] AC11 `megaui` 的 revision 为冻结提交。
- [x] AC12 `megaui` 的 role 与角色名一致。
- [x] AC13 `megaui-db-init` 的 revision 为冻结提交。
- [x] AC14 `megaui-db-init` 的 role 与角色名一致。
- [x] AC15 `megaui-collab` 的 revision 为冻结提交。
- [x] AC16 `megaui-collab` 的 role 与角色名一致。
- [x] AC17 新旧镜像 ID 集合不相交。
- [x] AC18 新旧候选标签集合不相交。
- [x] AC19 外部交接 JSON 原子创建。
- [x] AC20 交接摘要与独立留存的首次输出一致。
- [x] AC21 两仓签名复核与 R75 收据一致。
- [x] AC22 候选全程使用原指定 Docker 引擎。

**Verification:**

- [x] VER1 `docker buildx version` 核实候选构建器。
- [x] VER2 `docker info --format "{{.OSType}}"` 要求 Linux。
- [x] VER3 `libra diff --no-pager --cached --name-only` 暂存仅限指定三文件。
- [x] VER4 构建前引擎 ID 匹配。
- [x] VER5 构建前双仓收据检查通过。
- [x] VER6 输出前引擎 ID 匹配。
- [x] VER7 输出前双仓收据检查通过。
- [x] VER8 空输出且状态命令失败的负控必须拒绝。
- [x] VER9 签名 HEAD 等于目标。
- [x] VER10 工作树状态为空。
- [x] VER11 `libra archive` 从签名 SHA 导出快照。
- [x] VER12 `megaui` 从快照构建。
- [x] VER13 `megaui` 解析标签到构建记录。
- [x] VER14 `megaui-db-init` 从快照构建。
- [x] VER15 `megaui-db-init` 解析标签到构建记录。
- [x] VER16 `megaui-collab` 从快照构建。
- [x] VER17 `megaui-collab` 解析标签到构建记录。
- [x] VER18 `megaui` 默认 UID 为 1001。
- [x] VER19 `megaui-db-init` 默认 UID 为 1001。
- [x] VER20 `megaui-collab` 默认 UID 为 1001。
- [x] VER21 Web server.js 可读。
- [x] VER22 Web server.js 通过 node --check。
- [x] VER23 db-init 工作目录可进入。
- [x] VER24 db-init 的 migrate-locked.ts 可读。
- [x] VER25 db-init 的 package.json 可读。
- [x] VER26 db-init 的迁移日志文件可读。
- [x] VER27 db-init 日志引用的全部 SQL 可读。
- [x] VER28 协作服务工作目录可进入。
- [x] VER29 协作服务的 `src/index.ts` 可读。
- [x] VER30 协作服务的 `package.json` 可读。
- [x] VER31 协作服务的 `tsconfig.json` 可读。
- [x] VER32 协作服务的 `/app/packages/core/package.json` 可读。
- [x] VER33 `megaui` 最小启动容器使用对应镜像 ID。
- [x] VER34 `megaui-db-init` 最小启动容器使用对应镜像 ID。
- [x] VER35 `megaui-collab` 最小启动容器使用对应镜像 ID。
- [x] VER36 db-init 在指定不可达管理库上以 1 退出。
- [x] VER37 db-init 标准输出为空。
- [x] VER38 db-init 标准错误精确匹配脱敏连接失败码。
- [x] VER39 协作服务 /readyz 返回 200。
- [x] VER40 Web /api/livez 返回 200。
- [x] VER41 候选基线与 R60 签名索引一致。
- [x] VER42 治理字段为空。
- [x] VER43 候选区间共 44 笔。
- [x] VER44 线性单父链逐笔连续。
- [x] VER45 非空签名头逐笔存在。
- [x] VER46 末尾 DCO 逐笔有效。
- [x] VER47 36 个有序任务主题匹配。
- [x] VER48 八个治理位置逐一匹配清单。
- [x] VER49 所有治理提交仅变更指定文档集。
- [x] VER50 KUI-28 原签名 SHA 不变。
- [x] VER51 KUI-28 的交接差异限定三文件。
- [x] VER52 KUI-39 差异精确六文件。
- [x] VER53 KUI-40 差异精确三文件。
- [x] VER54 三镜像 ID 互异。
- [x] VER55 `megaui` 的私有记录与交付 ID 相符。
- [x] VER56 `megaui` 镜像实际 ID 等于交付值。
- [x] VER57 `megaui` 角色标签匹配。
- [x] VER58 `megaui` revision 匹配。
- [x] VER59 `megaui-db-init` 的私有记录与交付 ID 相符。
- [x] VER60 `megaui-db-init` 镜像实际 ID 等于交付值。
- [x] VER61 `megaui-db-init` 角色标签匹配。
- [x] VER62 `megaui-db-init` revision 匹配。
- [x] VER63 `megaui-collab` 的私有记录与交付 ID 相符。
- [x] VER64 `megaui-collab` 镜像实际 ID 等于交付值。
- [x] VER65 `megaui-collab` 角色标签匹配。
- [x] VER66 `megaui-collab` revision 匹配。
- [x] VER67 HEAD 超前负控应拒绝。
- [x] VER68 脏树负控应拒绝。
- [x] VER69 错误源镜像负控应拒绝。
- [x] VER70 空签名负控应拒绝。
- [x] VER71 越界写集负控应拒绝。
- [x] VER72 新旧记录目录互异。
- [x] VER73 新旧输出路径互异。
- [x] VER74 新旧镜像 ID 无交集。
- [x] VER75 新旧标签无交集。
- [x] VER76 新输出目录为私有目录。
- [x] VER77 目标首次以排他方式原子创建。
- [x] VER78 双仓外只读 JSON 按签发格式原样复读通过。
- [x] VER79 独立首次摘要与重算值相同。
- [x] VER80 旧镜像无现存消费者。
- [x] VER81 核对归属后释放旧候选并复扫。

VER1..3 在签名前完成。VER4..81 均为签名后交接门，逐项记录，任一失败整卡不通过。以下脚本在 megaui 根目录执行。`KUI40_DAEMON_ID` 从历史只读引擎记录独立导出。`KUI40_RECEIPT` 固定为本轮 M0 原始只读收据路径，`KUI40_RECEIPT_CHECK` 为发布者在落地后验签时封存的只读 Python 检查器绝对路径，首次执行前核对独立记录的两份文件摘要。检查器必须先比对本轮 M0 留存的收据摘要，逐一重算报告和冻结字节，复用两仓 `verify_review_base`（本轮指定父、签名、DCO、写集、计划 blob、祖先）、`canonicalize_protected_plan`（两仓冻结、落地、当前签名计划的保护摘要均等于收据值）与 `verify_review_log`，核对前端独立索引及两仓 review_base 与三笔实签记录相同。任一不符即非零退出，分别记录构建前和输出前的检查结果。仅复用上述只读函数，不运行发布或下游命令。按计划固定 `PIN_ROOT` 与已核验的公共函数，使用全新专属私有目录，导出 `KUI28_ORIGINAL_RECORDS`、`KUI28_ORIGINAL_HANDOFF` 指向历史只读路径。签名之前不得勾选提交后检查。配套脚本另在同一签名源上运行原第二次构建失败、中断、标签漂移与缓存重建清理对照。首次输出单独保存，复读时用本脚本定义的 `load_and_verify_dep_kui_05_handoff`、`verify_megaui_prereq_history`、`inspect_megaui_image_identity` 核对。按窗口条款核实无旧消费者后由旧进程核对归属、释放并复扫旧标签。不得释放新标签。

```bash
set -euo pipefail
export MEGAUI_PULL_POLICY=never
: "${MEGAUI_COMPOSE_BASE_SHA:?KUI-40 signed commit required}"
check_window() {
  local engine
  engine=$(docker info --format '{{.ID}}') || return 1
  test -n "$engine" || return 1
  test "$engine" = "${KUI40_DAEMON_ID:?}" || return 1
  python3 "${KUI40_RECEIPT_CHECK:?}" "${KUI40_RECEIPT:?}" || return 1
}
check_window
check_candidate() {
  local current state
  current=$(libra rev-parse --no-pager --verify 'HEAD^{commit}') || return 1
  test "$current" = "$MEGAUI_COMPOSE_BASE_SHA" || return 1
  state=$(libra status --short) || return 1
  test -z "$state"
}
if (
  libra() {
    if [ "$1" = status ]; then return 73; fi
    command libra "$@"
  }
  check_candidate
); then exit 1; fi
check_candidate
dir="" KUI28_RECORDS="" KUI28_NONCE=$(openssl rand -hex 16)
[[ "$KUI28_NONCE" =~ ^[a-f0-9]{32}$ ]]
export KUI28_NONCE KUI28_RECORDS
archive_cleanup() {
  local rc=$?
  trap - EXIT
  trap '' INT HUP TERM
  if [ -n "$dir" ]; then rm -rf "$dir" || rc=1; fi
  if [ "$rc" -ne 0 ] && [ -n "$KUI28_RECORDS" ]; then
    archive_tags abort "$KUI28_RECORDS" "$KUI28_NONCE" "$MEGAUI_COMPOSE_BASE_SHA" || rc=1
  fi
  exit "$rc"
}
trap archive_cleanup EXIT
trap 'exit 130' INT HUP TERM
dir=$(mktemp -d)
ctx="$dir/tree"
mkdir "$ctx"
KUI28_RECORDS=$(mktemp -d "$PIN_ROOT/kui28.XXXXXXXX")
printf '%s\n' "$KUI28_NONCE" "$MEGAUI_COMPOSE_BASE_SHA" >"$KUI28_RECORDS/owner"





libra archive --format=tar "$MEGAUI_COMPOSE_BASE_SHA" | (umask 022; tar -xf - -C "$ctx")
chmod 0755 "$ctx"
build_role() {
  local role=$1 path_in_repo=$2 target=$3
  check_candidate
  local tag="kui28-$role:$KUI28_NONCE" list
  list=$(docker image ls --no-trunc --filter "reference=$tag" -q)
  test -z "$list"
  printf '%s\n' "$tag" >"$KUI28_RECORDS/$role.tag"
  docker build --pull=false -t "$tag" --label "kui28.owner=$KUI28_NONCE" -f "$ctx/$path_in_repo" --target "$target" \
    --label "org.opencontainers.image.revision=$MEGAUI_COMPOSE_BASE_SHA" \
    --label "ai.gitmega.image.role=$role" --iidfile "$KUI28_RECORDS/$role.id" "$ctx"
  check_resolved "$tag" "$(cat "$KUI28_RECORDS/$role.id")"
}
for role in megaui megaui-db-init megaui-collab; do
  case "$role" in
    megaui) build_role "$role" apps/web/Dockerfile runner ;;
    megaui-db-init) build_role "$role" apps/web/Dockerfile db-init ;;
    megaui-collab) build_role "$role" apps/collab-server/Dockerfile runner ;;
  esac
done
chmod 0400 "$KUI28_RECORDS/"*.id "$KUI28_RECORDS/"*.tag "$KUI28_RECORDS/owner"
chmod 0500 "$KUI28_RECORDS"
archive_tags verify "$KUI28_RECORDS" "$KUI28_NONCE" "$MEGAUI_COMPOSE_BASE_SHA"
MEGAUI_IMAGE=$(cat "$KUI28_RECORDS/megaui.id")
MEGAUI_DB_INIT_IMAGE=$(cat "$KUI28_RECORDS/megaui-db-init.id")
MEGAUI_COLLAB_IMAGE=$(cat "$KUI28_RECORDS/megaui-collab.id")
export MEGAUI_IMAGE MEGAUI_DB_INIT_IMAGE MEGAUI_COLLAB_IMAGE
for id in "$MEGAUI_IMAGE" "$MEGAUI_DB_INIT_IMAGE" "$MEGAUI_COLLAB_IMAGE"; do
  [[ "$id" =~ ^sha256:[0-9a-f]{64}$ ]]
  test "$(docker run --rm --network none --entrypoint id "$id" -u)" = 1001
done
docker run --rm --network none --entrypoint sh "$MEGAUI_IMAGE" -ec 'test -r /app/apps/web/server.js && node --check /app/apps/web/server.js'
docker run --rm --network none --entrypoint sh "$MEGAUI_DB_INIT_IMAGE" -ec '
  cd /app/packages/database
  test -r src/migrate-locked.ts; test -r package.json; test -r drizzle/meta/_journal.json
  node -e "require(\"./drizzle/meta/_journal.json\").entries.forEach(e=>require(\"fs\").readFileSync(\"drizzle/\"+e.tag+\".sql\"))"'
docker run --rm --network none --entrypoint sh "$MEGAUI_COLLAB_IMAGE" -ec '
  cd /app/apps/collab-server
  test -r src/index.ts && test -r package.json && test -r tsconfig.json && test -r /app/packages/core/package.json'
smoke_archive() (
  set -euo pipefail
  local cid status
  local env_args=()
  if [ "$2" = db ]; then
    env_args=(-e DATABASE_URL=postgresql://postgres@127.0.0.1:1/megaui_test -e DATABASE_ADMIN_URL=postgresql://postgres@127.0.0.1:1/postgres)
  fi

  RUN_NONCE=$(fixture_nonce)
  trap 'trap "" INT HUP TERM; fixture_cleanup "$RUN_NONCE" || exit 1' EXIT
  trap 'exit 130' INT TERM HUP
  cid=$(fixture_start "$1" --network none -e HOSTNAME=0.0.0.0 \
    -e MEGA_COLLAB_INTERNAL_TOKEN=test-token -e MEGA_COLLAB_AUTHZ_URL=http://127.0.0.1:7001/api/internal/collab/access \
    ${env_args[@]+"${env_args[@]}"})




  test "$(docker inspect --format "{{.Image}}" "$cid")" = "$1"
  if [ "$2" = db ]; then
    status=$(timeout 30 docker wait "$cid")
    test "$status" = 1
    docker logs "$cid" >"$dir/stdout" 2>"$dir/stderr"
    test ! -s "$dir/stdout"
    printf 'migration_admin_connect_failed\n' | cmp - "$dir/stderr"
  else
    timeout 50 docker exec "$cid" node -e '
      const url=process.argv[1]
      async function run() {
        for (let i=0; i<30; i++) {
          try {
            const r=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(1500)})
            await r.arrayBuffer()
            if (r.status===200) return
          } catch {}
          await new Promise(resolve=>setTimeout(resolve,500))
        }
        process.exitCode=1
      }
      run()' "$2"
  fi
)
smoke_archive "$MEGAUI_DB_INIT_IMAGE" db
smoke_archive "$MEGAUI_COLLAB_IMAGE" http://127.0.0.1:7002/readyz
smoke_archive "$MEGAUI_IMAGE" http://127.0.0.1:7001/api/livez
check_candidate
check_window
archive_tags verify "$KUI28_RECORDS" "$KUI28_NONCE" "$MEGAUI_COMPOSE_BASE_SHA"
python3 - <<'PY'
import hashlib, json, os, re, subprocess, sys
from pathlib import Path

EXPECTED_KUI_PREREQ_ORDER = (
    "KUI-01", "KUI-02", "KUI-15", "KUI-29", "KUI-25", "KUI-03", "KUI-16", "KUI-30", "KUI-34",
    "KUI-04", "KUI-05", "KUI-18", "KUI-20", "KUI-06", "KUI-37", "KUI-32",
    "KUI-07", "KUI-21", "KUI-22", "KUI-31", "KUI-26", "KUI-24", "KUI-19", "KUI-08", "KUI-09", "KUI-27", "KUI-33", "KUI-10", "KUI-11", "KUI-23", "KUI-17", "KUI-35", "KUI-36", "KUI-28", "KUI-39", "KUI-40",
)
EXPECTED_KUI_PREREQS = set(EXPECTED_KUI_PREREQ_ORDER)

def outside_file_raw(raw_path, label, root, *, must_exist=True):
    if not isinstance(raw_path, str) or not raw_path.strip():
        sys.exit(label + " path is required")
    p_in = Path(raw_path.strip())
    if not p_in.is_absolute():
        sys.exit(label + " must be absolute path: " + raw_path)
    if p_in.is_symlink():
        sys.exit(label + " must not be a symbolic link")
    p = p_in.resolve()
    if p.is_relative_to(root):
        sys.exit(label + " must reside outside repo cwd")
    peer_repo = root.parent / ("megaui" if root.name == "mega2" else "mega2")
    if peer_repo.is_dir() and p.is_relative_to(peer_repo.resolve()):
        sys.exit(label + " must reside outside peer repo")
    if must_exist and not p.is_file():
        sys.exit(label + " file not found: " + str(p))
    return p

def has_valid_final_sob(msg_body):
    raw_lines = msg_body.splitlines()
    if raw_lines and all(ln == "" or ln.startswith("    ") for ln in raw_lines):
        lines = [ln[4:] if ln.startswith("    ") else "" for ln in raw_lines]
    else:
        lines = raw_lines
    paras = []
    cur = []
    for ln in lines:
        if not ln.strip():
            if cur:
                paras.append(cur)
                cur = []
        else:
            cur.append(ln.rstrip())
    if cur:
        paras.append(cur)
    if len(paras) < 2:
        return False
    last_para = paras[-1]
    trailer_re = re.compile(r"^[A-Za-z0-9-]+:[ \t]+\S")
    cont_re = re.compile(r"^[ \t]+\S")
    if not trailer_re.match(last_para[0]):
        return False
    trailers = []
    for ln in last_para:
        if trailer_re.match(ln):
            trailers.append(ln)
        elif cont_re.match(ln) and trailers:
            trailers[-1] = trailers[-1] + " " + ln.strip()
        else:
            return False
    sob_re = re.compile(r"^Signed-off-by:[ \t]+\S(?:.*\S)?[ \t]+<[^<>\s@]+@[^<>\s@]+>$")
    return any(sob_re.fullmatch(t) for t in trailers)

def compute_dep_kui_05_bundle_sha(plan_base, bsha, imgs, pcommits, gov_sha=""):
    core = {
        "handoff_id": "DEP-KUI-05",
        "megaui_plan_base": plan_base,
        "megaui_compose_base_sha": bsha,
        "megaui_pull_policy": "never",
        "governance_commit": gov_sha,
        "images": {
            "megaui": imgs["megaui"],
            "megaui-collab": imgs["megaui-collab"],
            "megaui-db-init": imgs["megaui-db-init"],
        },
        "prereq_commits": {pid: pcommits[pid] for pid in sorted(pcommits)},
    }
    return hashlib.sha256(json.dumps(core, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()

def load_and_verify_dep_kui_05_handoff(root):
    if os.environ.get("MEGAUI_PULL_POLICY", "").strip() != "never":
        sys.exit("MEGAUI_PULL_POLICY must equal never")
    env_bsha = os.environ.get("DEP_KUI_05_BUNDLE_SHA256", "").strip()
    if re.fullmatch(r"[0-9a-f]{64}", env_bsha) is None:
        sys.exit(f"DEP_KUI_05_BUNDLE_SHA256 missing or invalid 64-hex: {env_bsha!r}")
    hp = outside_file_raw(os.environ.get("DEP_KUI_05_HANDOFF_FILE", ""), "DEP_KUI_05_HANDOFF_FILE", root)
    if hp.stat().st_mode & 0o777 != 0o400 or hp.parent.stat().st_mode & 0o077:
        sys.exit("expected private read-only handoff")
    raw = hp.read_bytes()
    data = json.loads(raw)
    fields = {"handoff_id", "megaui_plan_base", "megaui_compose_base_sha", "megaui_pull_policy",
              "governance_commit", "images", "prereq_commits", "handoff_bundle_sha256"}
    if not isinstance(data, dict) or set(data) != fields or data["governance_commit"] != "":
        sys.exit("invalid candidate handoff fields")
    if raw != (json.dumps(data, indent=2, sort_keys=True) + "\n").encode("utf-8"):
        sys.exit("candidate handoff does not match the sealed JSON format")
    if data.get("handoff_id") != "DEP-KUI-05":
        sys.exit("handoff_id must equal DEP-KUI-05")
    if data.get("megaui_pull_policy") != "never":
        sys.exit("handoff megaui_pull_policy must equal never")
    pbase = data["megaui_plan_base"]
    if not isinstance(pbase, str):
        sys.exit("invalid megaui_plan_base type")
    if re.fullmatch(r"[0-9a-f]{40}", pbase) is None or pbase == "0" * 40:
        sys.exit(f"invalid handoff megaui_plan_base: {pbase!r}")
    bsha = data["megaui_compose_base_sha"]
    if not isinstance(bsha, str):
        sys.exit("invalid megaui_compose_base_sha type")
    if re.fullmatch(r"[0-9a-f]{40}", bsha) is None or bsha == "0" * 40 or bsha == pbase:
        sys.exit(f"invalid handoff megaui_compose_base_sha: {bsha!r}")
    gov_sha = data["governance_commit"]
    imgs = data.get("images")
    if not isinstance(imgs, dict) or set(imgs) != {"megaui", "megaui-collab", "megaui-db-init"}:
        sys.exit("handoff images must contain exact 3 megaui roles")
    if len(set(imgs.values())) != 3:
        sys.exit("handoff images must be pairwise distinct")
    for role, img_id in imgs.items():
        if not isinstance(img_id, str) or re.fullmatch(r"sha256:[0-9a-f]{64}", img_id) is None:
            sys.exit(f"invalid handoff image ID for {role}: {img_id!r}")
    pcommits = data.get("prereq_commits")
    if not isinstance(pcommits, dict) or set(pcommits) != EXPECTED_KUI_PREREQS:
        sys.exit("handoff prereq_commits must cover exact 36 KUI prereqs")
    seen_p = set()
    for pid, csha in pcommits.items():
        if not isinstance(csha, str) or re.fullmatch(r"[0-9a-f]{40}", csha) is None or csha == "0" * 40 or csha == pbase or (gov_sha and csha == gov_sha) or csha in seen_p:
            sys.exit(f"invalid/duplicate handoff prereq commit for {pid}: {csha!r}")
        seen_p.add(csha)
    if pcommits["KUI-40"] != bsha:
        sys.exit("handoff prereq_commits['KUI-40'] must equal megaui_compose_base_sha")
    want_bundle = compute_dep_kui_05_bundle_sha(pbase, bsha, imgs, pcommits, gov_sha)
    if data["handoff_bundle_sha256"] != want_bundle:
        sys.exit("DEP_KUI_05_HANDOFF_FILE handoff_bundle_sha256 digest mismatch")
    if want_bundle != env_bsha:
        sys.exit(f"DEP_KUI_05_BUNDLE_SHA256 mismatch: env={env_bsha} file={want_bundle}")
    return data, pbase, bsha, imgs, pcommits, want_bundle

def verify_megaui_prereq_history(megaui_repo, pbase, bsha, pcommits, gov_sha=""):
    def check_landing(commit, files):
        def vcs(*args):
            return subprocess.check_output(["libra", "--no-pager", *args], cwd=str(megaui_repo), text=True)
        hdr, sep, body = vcs("log", "-n", "1", "--pretty=raw", commit).partition("\n\n")
        pp = re.findall(r"(?m)^parent ([0-9a-f]{40})$", hdr)
        if len(pp) != 1 or not sep or not re.search(r"(?m)^gpgsig \S", hdr) or not has_valid_final_sob(body):
            sys.exit("megaui landing signature, parent or DCO mismatch")
        if set(vcs("diff", "--name-only", pp[0], commit).splitlines()) != files:
            sys.exit("megaui landing write set mismatch")
        return pp[0]
    docs = {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md", "docs/plan/README.md"}
    if gov_sha or pbase != "c554ad5f0580013973133568e9c1f1170f444a34":
        sys.exit("unexpected candidate chain base or governance_commit")
    landing = pbase if gov_sha else check_landing(pbase, {"docs/plan/plan-long.md"})
    if gov_sha:
        if check_landing(gov_sha, {"docs/plan/plan-long.md"}) != pbase:
            sys.exit("plan-long commit does not follow landing")
    check_landing(landing, docs)
    if not megaui_repo.is_dir():
        sys.exit(f"missing sibling megaui repo: {megaui_repo}")
    if subprocess.check_output(["libra", "rev-parse", "--no-pager", "--verify", pbase + "^{commit}"], cwd=str(megaui_repo), text=True).strip() != pbase:
        sys.exit(f"megaui plan_base {pbase} unresolvable in sibling repo")
    if subprocess.check_output(["libra", "rev-parse", "--no-pager", "--verify", bsha + "^{commit}"], cwd=str(megaui_repo), text=True).strip() != bsha:
        sys.exit(f"megaui base {bsha} unresolvable in sibling repo")
    if subprocess.check_output(["libra", "merge-base", "--no-pager", pbase, bsha], cwd=str(megaui_repo), text=True).strip() != pbase:
        sys.exit(f"megaui plan_base {pbase} is not an ancestor of {bsha}")
    revs = [ln.strip() for ln in subprocess.check_output(["libra", "rev-list", "--no-pager", "--reverse", f"{pbase}..{bsha}"], cwd=str(megaui_repo), text=True).splitlines() if ln.strip()]
    exp_cnt = len(EXPECTED_KUI_PREREQ_ORDER) + 8
    if len(revs) != exp_cnt or revs[-1] != bsha:
        sys.exit(f"megaui {pbase}..{bsha} commit count/tail mismatch: count={len(revs)} expected={exp_cnt}")
    found = {}
    for idx, csha in enumerate(revs):
        raw_log = subprocess.check_output(["libra", "log", "-n", "1", "--no-pager", "--pretty=raw", csha], cwd=str(megaui_repo), text=True)
        if "\n\n" not in raw_log:
            sys.exit(f"megaui commit {csha} missing message body")
        header, msg_body = raw_log.split("\n\n", 1)
        parents = [ln.split()[1] for ln in header.splitlines() if ln.startswith("parent ") and len(ln.split()) == 2]
        want_parent = pbase if idx == 0 else revs[idx - 1]
        if parents != [want_parent]:
            sys.exit(f"megaui commit {csha} parent mismatch: got={parents} want={[want_parent]}")
        if not re.search(r"(?m)^gpgsig \S", header):
            sys.exit(f"megaui commit {csha} missing gpgsig")
        if not has_valid_final_sob(msg_body):
            sys.exit(f"megaui commit {csha} missing valid final Signed-off-by trailer")
        body_lines = [ln[4:] if ln.startswith("    ") else "" for ln in msg_body.splitlines()] if msg_body.splitlines() and all(ln == "" or ln.startswith("    ") for ln in msg_body.splitlines()) else msg_body.splitlines()
        subj = next((ln.strip() for ln in body_lines if ln.strip()), "")
        hits = re.findall(r"(?<![A-Z0-9-])KUI-\d{2}(?![A-Z0-9-])", subj)
        if gov_sha and idx == 0:
            if csha != gov_sha:
                sys.exit(f"megaui governance commit mismatch: got={csha} want={gov_sha}")
            if hits:
                sys.exit(f"megaui governance commit {csha} must not carry KUI task ID: {hits}")
            touched = [n.strip() for n in subprocess.check_output(["libra", "diff", "--no-pager", "--name-only", want_parent, csha], cwd=str(megaui_repo), text=True).splitlines() if n.strip()]
            if touched != ["docs/plan/plan-long.md"]:
                sys.exit(f"megaui governance commit {csha} must touch exact docs/plan/plan-long.md: {touched}")
            continue
        offset = idx - (1 if gov_sha else 0)
        split = EXPECTED_KUI_PREREQ_ORDER.index("KUI-06") + 1
        if offset in (split, split + 1):
            if offset == split:
                if want_parent != "50044fe90b17638a758e099af3c691e5c3a85657" or subj != "docs(plan): freeze R63 paired readiness review":
                    sys.exit("unexpected paired review landing")
                check_landing(csha, docs)
            else:
                if subj != "docs(plan): synchronize R63 long plan index":
                    sys.exit("unexpected paired review index")
                check_landing(csha, {"docs/plan/plan-long.md"})
            continue
        offset = offset if offset < split else offset - 2
        latest = EXPECTED_KUI_PREREQ_ORDER.index("KUI-19") + 1
        if offset in (latest, latest + 1):
            if offset == latest:
                if want_parent != "19c317eb9774114fda9281011f3479b6acd0622e" or subj != "docs(plan): freeze R65 paired readiness review":
                    sys.exit("unexpected R65 paired review landing")
                check_landing(csha, docs)
            else:
                if subj != "docs(plan): synchronize R65 long plan index":
                    sys.exit("unexpected R65 paired review index")
                check_landing(csha, {"docs/plan/plan-long.md"})
            continue
        offset = offset if offset < latest else offset - 2
        resume = EXPECTED_KUI_PREREQ_ORDER.index("KUI-28") + 1
        if resume <= offset < resume + 4:
            expected = (
                ("docs(plan): freeze R73 paired readiness review", docs, "c536d3429f09f439f2afd4bf67949ef384eb817a"),
                ("docs(plan): synchronize R73 long plan index", {"docs/plan/plan-long.md"}, "31af420169305f20d1da57c9bf3b904d70974baa"),
                ("docs(plan): freeze R75 paired readiness review", docs, None),
                ("docs(plan): synchronize R75 long plan index", {"docs/plan/plan-long.md"}, None),
            )[offset - resume]
            if subj != expected[0] or (expected[2] and csha != expected[2]):
                sys.exit("unexpected repair governance history")
            check_landing(csha, expected[1])
            continue
        want_pid = EXPECTED_KUI_PREREQ_ORDER[offset if offset < resume else offset - 4]
        if want_pid == "KUI-28" and csha != "00834e5a0e6563f31f64247cbf12d400f7b4f482":
            sys.exit("original KUI-28 changed")
        if want_pid == "KUI-39":
            check_landing(csha, docs | {"apps/web/app/api/internal/collab/access/route.ts",
                          "apps/web/tests/unit/collab-internal-access.test.ts", "docs/configuration.md"})
        if hits != [want_pid]:
            sys.exit(f"megaui commit {csha} order/subject mismatch: want={[want_pid]} found={hits} ({subj!r})")
        if want_pid in ("KUI-28", "KUI-40"):
            handoff_docs = {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md", "docs/plan/README.md"}
            handoff_diff = subprocess.check_output(["libra", "diff", "--no-pager", "--name-only", want_parent, csha], cwd=str(megaui_repo), text=True).splitlines()
            if len(handoff_diff) != 3 or set(handoff_diff) != handoff_docs:
                sys.exit("candidate must only change the exact three plan documents")
        if pcommits is not None and pcommits.get(want_pid) != csha:
            sys.exit(f"megaui prereq {want_pid} commit mismatch: handoff={pcommits.get(want_pid)} history={csha}")
        found[want_pid] = csha
    if len(set(found.values())) != len(EXPECTED_KUI_PREREQ_ORDER) or found.get("KUI-40") != bsha:
        sys.exit("megaui prereq history incomplete")
    return found

def inspect_megaui_image_identity(env_key, role, imgs, bsha):
    env_val = os.environ.get(env_key, "").strip()
    if env_val != imgs[role]:
        sys.exit(f"{env_key} ({env_val!r}) != frozen handoff image for {role} ({imgs[role]!r})")
    want_str = f"{imgs[role]}|{role}|{bsha}"
    img_info = subprocess.check_output(
        ["docker", "image", "inspect", "-f", '{{.Id}}|{{index .Config.Labels "ai.gitmega.image.role"}}|{{index .Config.Labels "org.opencontainers.image.revision"}}', env_val],
        text=True,
    ).strip()
    if img_info != want_str:
        sys.exit(f"{env_key} image identity mismatch: {img_info!r} != {want_str!r}")
    return want_str

if os.environ.get("MEGAUI_PULL_POLICY", "").strip() != "never":
    sys.exit("MEGAUI_PULL_POLICY must equal never")
repo_root = Path.cwd().resolve()
plan_base = (os.environ.get("MEGAUI_PLAN_BASE") or os.environ.get("PLAN_BASE") or "").strip()
bsha = os.environ.get("MEGAUI_COMPOSE_BASE_SHA", "").strip()
for nm, sv in (("MEGAUI_PLAN_BASE", plan_base), ("MEGAUI_COMPOSE_BASE_SHA", bsha)):
    if re.fullmatch(r"[0-9a-f]{40}", sv) is None or sv == "0" * 40:
        sys.exit(f"{nm} must be non-null 40-hex commit SHA: {sv!r}")
if plan_base == bsha:
    sys.exit("MEGAUI_COMPOSE_BASE_SHA must differ from MEGAUI_PLAN_BASE")
def verify_candidate_state(actual, status, expected):
    if re.fullmatch(r"[0-9a-f]{40}", actual) is None or actual == "0" * 40:
        sys.exit("HEAD invalid")
    if actual != expected or status.strip():
        sys.exit("candidate HEAD or worktree drift")

def verify_live_state():
    current = subprocess.check_output(["libra", "merge-base", "--no-pager", "HEAD", "HEAD"], cwd=str(repo_root), text=True).strip()
    verify_candidate_state(current, subprocess.check_output(["libra", "status", "--short"], cwd=str(repo_root), text=True), bsha)

verify_live_state()




for nm, sv in (("MEGAUI_PLAN_BASE", plan_base), ("MEGAUI_COMPOSE_BASE_SHA", bsha)):
    if subprocess.check_output(["libra", "rev-parse", "--no-pager", "--verify", sv + "^{commit}"], cwd=str(repo_root), text=True).strip() != sv:
        sys.exit(f"{nm} does not resolve: {sv}")
if subprocess.check_output(["libra", "merge-base", "--no-pager", plan_base, bsha], cwd=str(repo_root), text=True).strip() != plan_base:
    sys.exit("MEGAUI_PLAN_BASE is not an ancestor of MEGAUI_COMPOSE_BASE_SHA")
if subprocess.check_output(["libra", "merge-base", "--no-pager", bsha, "HEAD"], cwd=str(repo_root), text=True).strip() != bsha:
    sys.exit("MEGAUI_COMPOSE_BASE_SHA is not an ancestor of HEAD")
gov_sha = os.environ.get("MEGAUI_GOVERNANCE_COMMIT", "").strip()
if gov_sha and (re.fullmatch(r"[0-9a-f]{40}", gov_sha) is None or gov_sha == "0" * 40 or gov_sha in (plan_base, bsha)):
    sys.exit(f"invalid MEGAUI_GOVERNANCE_COMMIT: {gov_sha!r}")
pcommits = verify_megaui_prereq_history(repo_root, plan_base, bsha, None, gov_sha)
imgs = {}
for env_k, role in (("MEGAUI_IMAGE", "megaui"), ("MEGAUI_COLLAB_IMAGE", "megaui-collab"), ("MEGAUI_DB_INIT_IMAGE", "megaui-db-init")):
    img_id = os.environ.get(env_k, "").strip()
    if re.fullmatch(r"sha256:[0-9a-f]{64}", img_id) is None:
        sys.exit(f"{env_k} must be immutable sha256 digest: {img_id!r}")
    imgs[role] = img_id
if len(set(imgs.values())) != 3:
    sys.exit("candidate image IDs must be pairwise distinct")
for env_k, role in (("MEGAUI_IMAGE", "megaui"), ("MEGAUI_COLLAB_IMAGE", "megaui-collab"), ("MEGAUI_DB_INIT_IMAGE", "megaui-db-init")):
    inspect_megaui_image_identity(env_k, role, imgs, bsha)
# Replay the real successful inputs with one change at a time, without mutating refs, files or images.
from unittest.mock import patch
def must_reject(expected, action):
    try:
        action()
    except SystemExit as err:
        if expected not in str(err):
            raise
        return
    sys.exit("negative handoff control did not fail: " + expected)

other = ("1" if bsha[0] != "1" else "2") + bsha[1:]
must_reject("worktree drift", lambda: verify_candidate_state(other, "", bsha))
must_reject("worktree drift", lambda: verify_candidate_state(bsha, " M apps/web/Dockerfile\n", bsha))
must_reject("image identity mismatch", lambda: inspect_megaui_image_identity("MEGAUI_IMAGE", "megaui", imgs, other))
real_output = subprocess.check_output
def mutated_history(case):
    def output(argv, *args, **kwargs):
        raw = real_output(argv, *args, **kwargs)
        if argv[-1] == bsha and argv[1] == "log" and case == "signature":
            return re.sub(r"(?m)^gpgsig [^\n]+", "gpgsig ", raw)
        if argv[-1] == bsha and argv[1] == "diff" and case == "write-set":
            return raw.rstrip("\n") + "\napps/web/Dockerfile\n"
        return raw
    with patch.object(subprocess, "check_output", output):
        verify_megaui_prereq_history(repo_root, plan_base, bsha, pcommits, gov_sha)
must_reject("missing gpgsig", lambda: mutated_history("signature"))
must_reject("exact three plan documents", lambda: mutated_history("write-set"))
verify_live_state()
records = Path(os.environ["KUI28_RECORDS"])
if records.parent != Path(os.environ["PIN_ROOT"]) or records.is_symlink() or records.stat().st_mode & 0o777 != 0o500:
    sys.exit("private candidate records required")
for role, expected in imgs.items():
    file = records / (role + ".id")
    if file.is_symlink() or not file.is_file() or file.stat().st_mode & 0o777 != 0o400 or file.read_text().strip() != expected:
        sys.exit(f"archive build ID drift: {role}")
hp = outside_file_raw(os.environ.get("DEP_KUI_05_HANDOFF_FILE", ""), "DEP_KUI_05_HANDOFF_FILE", repo_root, must_exist=False)
old_records = Path(os.environ["KUI28_ORIGINAL_RECORDS"]).resolve(strict=True)
old_handoff = Path(os.environ["KUI28_ORIGINAL_HANDOFF"]).resolve(strict=True)
if records.samefile(old_records) or hp.resolve() == old_handoff:
    sys.exit("old candidate path reused")
for suffix in (".id", ".tag"):
    before = {(old_records / (role + suffix)).read_text().strip() for role in imgs}
    after = {(records / (role + suffix)).read_text().strip() for role in imgs}
    if len(before) != 3 or len(after) != 3 or before & after:
        sys.exit("candidate collision " + suffix)
hp.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
if hp.exists() or hp.is_symlink() or hp.parent.stat().st_mode & 0o077:
    sys.exit("new private output required")
bundle_sha = compute_dep_kui_05_bundle_sha(plan_base, bsha, imgs, pcommits, gov_sha)
payload = {
    "handoff_id": "DEP-KUI-05",
    "megaui_plan_base": plan_base,
    "megaui_compose_base_sha": bsha,
    "megaui_pull_policy": "never",
    "governance_commit": gov_sha,
    "images": imgs,
    "prereq_commits": {pid: pcommits[pid] for pid in sorted(pcommits)},
    "handoff_bundle_sha256": bundle_sha,
}
tmp_hp = hp.parent / f".{hp.name}.tmp.{os.getpid()}"
with tmp_hp.open("x", encoding="utf-8") as f:
    f.write(json.dumps(payload, indent=2, sort_keys=True) + "\n")
try:
    tmp_hp.chmod(0o400)
    os.link(tmp_hp, hp)
finally:
    tmp_hp.unlink()
print(f"DEP_KUI_05_BUNDLE_SHA256={bundle_sha}")
print("KUI40_HANDOFF_FREEZE_OK")
PY
```

**Dependencies:** `KUI-39`

**Deliverables:** `docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md` 与双仓外 `DEP_KUI_05_HANDOFF_FILE`。以 `KUI-40` 提交冻结 `MEGAUI_COMPOSE_BASE_SHA` 并三个本地候选镜像分别以 `--label "org.opencontainers.image.revision=${MEGAUI_COMPOSE_BASE_SHA}"` 和角色专属 `--label "ai.gitmega.image.role=megaui|megaui-collab|megaui-db-init"` 构建，将绑定 `megaui_compose_base_sha`、三镜像 ID 与 36 笔前置提交的 JSON 写入双仓外 `DEP_KUI_05_HANDOFF_FILE`，仅准备 `DEP-KUI-05` 新候选，待再次配对双审放行

**Implementation write set:** `docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** docs/plan/plan-20261212-kubernetes-readiness.md, docs/plan/plan-status.md, docs/plan/README.md

**Docs and compatibility impact:** 精确同步 `docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md` 中的交接条件，VER4..81 结果由后续配对冻结提交回填。

**Rollback mode:** `revert`

**Migration and rollback:** 交接失败停止消费，隔离未封签或不匹配的候选，核验后再交付。

**Security and privacy:** 禁止读取工作区私有配置或向远端推送。

**Performance budget:** `N/A`（一次性交接）

**Estimated scope:** `S`（0 个生产落点，0 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `no-release`

**Full-suite trigger:** `T-5: 候选交付前显式执行全量 CMD-05`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=handoff; axis=修复后候选重建与重新封签; recovery=revert; complete=yes; self-contained=yes; AC=22/20@EX-05; VER=81/20@EX-05; landing=0; prod-files=0; scope=S; deps=KUI-39; writeset=序列化于 KUI-39; release=no-release; split-from=N/A; exception=EX-05`

---

### Task KUI-38: 迁移、运行期状态与产品邮件兼容审计

> 准入受 R77 配对复审与新候选重放约束，原缺失文档联调失败的运行记录不得复用。

**Task type:** `audit`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`

**Description:** 自 `KUI-12` 拆出。在 R77 两笔提交后，以 `docs(plan): KUI-38 audit storage and mail compatibility` 为唯一提交主题。对照 KUI-03/16/30/34 冷库并发证据与迁移入口、KUI-09/27/33 异步 presence、KUI-07/21/22/31/26/24 迁移和 KUI-10/11/23/17/35/36 邮件测试，核验七表面中②到⑤。逐项核对源文件与真实命令输出，登记到实施证据汇总，KUI-12 原样引用审计结论。运行 KUI-12 所列全部继承检查及 T-5。禁止修改交接表、版本或产品。此卡不参与 KUI-28 封签。

**Out of scope:** Inherited；严禁改动任何源码、配置、Dockerfile、workflow 或 Drizzle schema；不执行 `origin/main` 推送或建 tag。

入场先从两份独立产方回执加载七字段和四项锚点，`PLAN_BASE` 使用 megaui 既定基线。执行全局审计入口 `bash "$KUI_CHECK" admit`，唯一成功输出结尾必须为 `KUI-38 entry: OK`。此时两仓干净，KUI-38 还未落地，七表面与增量均待填，直接按两份交接、KUI-40 新候选、两笔治理和 KRD-36 至 KRD-16 的签名树核验。失败即 DEP-KUI-04 未解除。随后按全局签名审计原始记录生成 17 项和七表面中②至⑤的实测结论。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 入场候选的 36 个成员已封签 | 本计划 KUI-40 VER4..81、`packages/database/src/migrate-locked.ts`、`packages/database/package.json` |

**Acceptance criteria:**

- [x] 冷库创建在维护锁内串行
- [x] 迁移在目标库锁内执行
- [x] db-init 以 UID 1001 执行既有迁移入口
- [x] migrate-locked.ts 外部运行依赖精确为 pg 和 drizzle-orm
- [x] collab 的 /readyz 不允许开发旁路
- [x] Web 无库 /api/livez 为 200
- [x] PID 1 响应停机信号
- [x] 迁移 0039..0044 连号无缺
- [x] 跨实例共享限流达到 429
- [x] PG presence 写入被 await
- [x] 非 owner 三表 DML 成功
- [x] OP-01 重试不重复提交
- [x] 首次尝试时间无效时拒绝
- [x] 过期行清理有界
- [x] Resend 超过 23h 不重放
- [x] 阻断后 HTTP 409
- [x] 响应体 code=blocked_reconciliation

**Verification:**

- [x] `libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-03"`（仅定位来源，命中不算通过）。逐项核对签名来源的原始实测与候选，缺证或不符即失败，须满足“冷库创建在维护锁内串行”。
- [x] `libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-03"`（仅定位来源，命中不算通过）。逐项核对签名来源的原始实测与候选，缺证或不符即失败，须满足“迁移在目标库锁内执行”。
- [x] `libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-16"`（仅定位来源，命中不算通过）。逐项核对签名来源的原始实测与候选，缺证或不符即失败，须满足“db-init 以 UID 1001 执行既有迁移入口”。
- [x] `libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-03"`（仅定位来源，命中不算通过）。逐项核对签名来源的原始实测与候选，缺证或不符即失败，须满足“migrate-locked.ts 外部运行依赖精确为 pg 和 drizzle-orm”。
- [x] `libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-04"`（仅定位来源，命中不算通过）。逐项核对签名来源的原始实测与候选，缺证或不符即失败，须满足“collab 的 /readyz 不允许开发旁路”。
- [x] `libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-06"`（仅定位来源，命中不算通过）。逐项核对签名来源的原始实测与候选，缺证或不符即失败，须满足“Web 无库 /api/livez 为 200”。
- [x] `libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-20"`（仅定位来源，命中不算通过）。逐项核对签名来源的原始实测与候选，缺证或不符即失败，须满足“PID 1 响应停机信号”。
- [x] `libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-24"`（仅定位来源，命中不算通过）。逐项核对签名来源的原始实测与候选，缺证或不符即失败，须满足“迁移 0039..0044 连号无缺”。
- [x] `libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-08"`（仅定位来源，命中不算通过）。逐项核对签名来源的原始实测与候选，缺证或不符即失败，须满足“跨实例共享限流达到 429”。
- [x] `libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-33"`（仅定位来源，命中不算通过）。逐项核对签名来源的原始实测与候选，缺证或不符即失败，须满足“PG presence 写入被 await”。
- [x] `libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-19"`（仅定位来源，命中不算通过）。逐项核对签名来源的原始实测与候选，缺证或不符即失败，须满足“非 owner 三表 DML 成功”。
- [x] `libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-11"`（仅定位来源，命中不算通过）。逐项核对签名来源的原始实测与候选，缺证或不符即失败，须满足“OP-01 重试不重复提交”。
- [x] `libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-23"`（仅定位来源，命中不算通过）。逐项核对签名来源的原始实测与候选，缺证或不符即失败，须满足“首次尝试时间无效时拒绝”。
- [x] `libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-23"`（仅定位来源，命中不算通过）。逐项核对签名来源的原始实测与候选，缺证或不符即失败，须满足“过期行清理有界”。
- [x] `libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-35"`（仅定位来源，命中不算通过）。逐项核对签名来源的原始实测与候选，缺证或不符即失败，须满足“Resend 超过 23h 不重放”。
- [x] `libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-35"`（仅定位来源，命中不算通过）。逐项核对签名来源的原始实测与候选，缺证或不符即失败，须满足“阻断后 HTTP 409”。
- [x] `libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-35"`（仅定位来源，命中不算通过）。逐项核对签名来源的原始实测与候选，缺证或不符即失败，须满足“响应体 code=blocked_reconciliation”。

逐项在来源卡的推进证据行和带 CARD_BASE 的实测记录核对精确退出码与判据，再从该行提取实际提交号置为 S，执行 `libra log -1 --pretty=raw "$S"` 核验签名与 DCO，`libra diff --name-only "$S" HEAD` 复核后续改动，若影响判据必须在当前候选重跑原命令。日志缺失、结论不符或无依据即失败。

**Dependencies:** `KUI-40`、`DEP-KUI-05`、`DEP-KUI-04`

**Deliverables:** `docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/README.md`、`docs/plan/plan-status.md`。本卡在实施证据汇总逐项记录迁移、运行期状态与产品邮件兼容审计。

**Implementation write set:** `docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/README.md`、`docs/plan/plan-status.md`

**Release write set:** Inherited

**Files likely touched:** docs/plan/plan-20261212-kubernetes-readiness.md, docs/plan/README.md, docs/plan/plan-status.md

**Docs and compatibility impact:** `docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/README.md`、`docs/plan/plan-status.md` 逐文件验收并记录迁移、运行期状态与产品邮件兼容审计。只交付计划审计证据，禁止产品修改。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 只登记脱敏证据、命令结果和摘要，禁止记录凭据。

**Performance budget:** `N/A`（审计）

**Estimated scope:** `S`（3 份交付文件）

**Version increment:** `N/A`

**Release boundary:** `no-release`

**Full-suite trigger:** `T-5: 发布前数据库与邮件审计显式执行全量 CMD-05`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=audit; axis=迁移、运行期状态与产品邮件兼容审计; recovery=revert; complete=yes; self-contained=yes; AC=17/20; VER=17/20; landing=0; prod-files=0; scope=S; deps=KUI-40,DEP-KUI-05,DEP-KUI-04; writeset=序列化于 KUI-40; release=no-release; split-from=KUI-12; exception=N/A`

---

### Task KUI-12: 发布前七表面合并与 patch 判定

> 准入受 R77 配对复审与新候选重放约束，原缺失文档联调失败的运行记录不得复用。

**Task type:** `audit`

**Lifecycle / Acceptance:** `pending` / `空`

**Description:** 在 34 张实现/迁移卡与 2 张交接卡（`KUI-01..11,15..37,39..40`）本地验收完成并经 `KUI-40 VER4..81` 交付 `DEP-KUI-05` 且 `../mega2` `KRD-36` 完成联调且 `KRD-71..78`、`KRD-16` 全部依次验收签名，干净 HEAD 为 KRD-16 后交付 `DEP-KUI-04`（含 `VER6` 后置原子封签 `DEP_KRD_05_HANDOFF_FILE`）后，直读暂存索引 `:docs/plan/plan-20261212-kubernetes-readiness.md`（`U13-01`），先经反引号+HTML5 `--!?>`/`<!-->` / `<!--->`+表行 `<!--` 禁令 `strip_unfenced_html_comments`（`X16-06`/`X17-02`/`X18-02`）后以 CommonMark `0..3` 空格围栏感知唯一四子表解析（`U14-01`/`X15-06`）执行严格 `no-code / no-config` 的 7 表面兼容审计（`U15-02`/`U16-02`：对解析后证据尾强制归一化唯一去重，并将 `SURFACE_PILLARS["⑥"]` 锚定为完整命令/脚本标识防单文件名多匹配）：① Docker；② `migrate-locked.ts`/冷库/UID `1001`/`KUI-03`；③ `collab-server`/探针/`SIGTERM`；④ `0039..0044`（`U15-03`/`U16-04`/`N-7`：semver 掩码前先严检原始 `.sql` 与 `migrations=` 赋值，捕获 `0049.0.0.sql` / `migrations=0049.0.0`，清理 `④`/`META_ITEM_RE` 死分支）、`rate_limit`/PG `user_presence`/DML `GRANT`；⑤ `OP-01`；⑥ `typecheck`/`lint`/`build`/`vitest`/`check-secret-keys`/`check-env-*`；⑦ 文档与交接。以无 catch-all 的封闭 `;` 结构化令牌文法及 `check_er06_cd_cell`（`X16-03`..`X18-04`/`X18-P2-1`/`N-4`：入口先做 `NFKC`+全角/分数斜杠归约、阻断全角/不适用/无别名［放行 `无需推送`］、`<100%` 百分比、`0 tests run`、英文词数/前缀后缀/链式比率与先剥 `PASS (exit=0):`，放行 16 项含 `KUI-27`/`33` 无文档 `N/A`）校验 36 前序与 7 表面；核验 7 行交接记录、`PLAN_BASE..KUI-40` 36 笔有序线性签名链（另有八笔固定治理提交，`governance_commit` 为空）、`KUI-40..HEAD`（先验 R77 两笔精确治理提交和 KUI-38 签名审计提交，余下为空或单笔精确 3 文件 `set(ptouched)==docs_set` 的 `KUI-12` 计划提交，`U17-01`），并调用统一 `load_and_verify_dep_krd_05_handoff` 与先去注释 `verify_mega2_producer_history`（`X17-03`/`06`/`X18-03`：禁非代码容器标签、严核全节唯一 `### 任务卡推进证据表` 7 列表头与唯一反引号 ID、无 `FAIL` 前序行与 `KRD-36` 肯定式四列一致）校验 `DEP_KRD_05_HANDOFF_FILE` 全字段、`checks`、`krd36_locally_accepted` 与同胞 `../mega2` 67 个成员加 5 笔治理提交（成员 `KRD-01..15,19..70`）线性提交链，并在 `### 发布版本增量判定` 中明确 `RELEASE_INCREMENT = patch`。严格零 `assert`。 交接负控须仅将 `KRD-39` 的 ER-06 单元改成 `N/A` 并确认拒绝（对端仅允许 11 张无文档卡，`KRD-12` 与 `KRD-39` 均要求文档。还须用无关文档替代 `KRD-39` 的必需路径做拒绝负控）。 拆出 `KUI-38` 交付②至⑤，复核其唯一签名与结论后填齐七行审计表。①另列独立条目 `E2E_LIVE_OK`、`E2E_CLEAN_OK`、`UI_<KUI-40 大写 SHA>_OK`、`ENGINE_<KRD-36 大写 SHA>_OK`，②另列 `DEPS_PG_DRIZZLE_ORM_OK`，⑤另列 `HTTP_409_OK` 与 `blocked_reconciliation`。

**Out of scope:** Inherited；严禁改动任何源码、配置、Dockerfile、workflow 或 Drizzle schema；不执行 `origin/main` 推送或建 tag。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 前置 34 张实现/迁移卡与 2 张交接卡（`KUI-01..11,15..37,39..40`）已完成本地签名提交；`DEP-KUI-05` 已交付冻结 SHA 与候选镜像；`../mega2` `KRD-28`/`45`/`48`/`35`/`30`/`36` 列为联查表面 | 本计划「实施证据汇总」 |

**Acceptance criteria:**

- [ ] ① 容器上下文
- [ ] ① 镜像摘要
- [ ] ① Compose 地址
- [ ] ① 正式冷启动 E2E 用例通过
- [ ] ① 清理后无残留
- [ ] ②至⑤与签名 KUI-38 结论一致
- [ ] ⑥ 静态门
- [ ] ⑥ 全量测试
- [ ] ⑥ 安全门
- [ ] ⑦ 中文文档
- [ ] ⑦ 链接
- [ ] ⑦ 长期计划对齐
- [ ] ⑦ 依赖登记对齐
- [ ] 全部前置卡签名与实证有效
- [ ] 原始产方回执与回传文件一致
- [ ] 对仓代码冻结至联调版本
- [ ] 七表面行顺序完整
- [ ] 唯一 RELEASE_INCREMENT=patch
- [ ] 暂存区精确三文件

**Verification:**

VER1 与联调共用同一脚本。`admit` 只在 KUI-38 入场执行，不能作本卡预检或正式结果。按“共用审计入口”的提取命令从签名 HEAD 将本卡第一段 Bash 围栏内容原样保存至仓外 `$KUI_CHECK`。保留 R77 的 KUI-28 历史、KUI-40 验收与两组交接证据，首次同时回填 KUI-38 实签 SHA 和七字段交接表。先独立复读两份产方回执及原始摘要，按表内顺序填写 KUI-40 签名 SHA、never、Web、协作、数据库初始化镜像的三个 ID、DEP_KUI_05_BUNDLE_SHA256、DEP_KRD_05_HANDOFF_SHA256（来自 DEP_KRD_05_SHA256），逐一核对后，在两份配套账本同步登记入场时间，保留签名②至⑤，①⑥⑦及增量保留原待填状态，精确暂存计划三文件。三个文件均须显示为已暂存修改。在 megaui 根定义 `snapshot() { libra rev-parse HEAD && libra write-tree && (cd ../mega2 && libra rev-parse HEAD && libra write-tree); }`。执行 `frozen=$(snapshot) && bash "$KUI_CHECK" preflight`，只有这一交接检查通过才执行本卡正式 E2E。实测及清场成功后立即执行 `bash "$KUI_CHECK" preflight && test "$(snapshot)" = "$frozen"`，再填写①⑥⑦、patch 和最终结论，重新精确暂存，执行 `bash "$KUI_CHECK"`。仅最终无参数模式的成功计作 VER1。失败禁止填写成功标记。



- [ ] 直读暂存索引 `:docs/plan/plan-20261212-kubernetes-readiness.md` 执行围栏感知唯一分节、封闭结构化非空审计、完整 `0039..0044` 覆盖、双仓外 `DEP_KUI_05_HANDOFF_FILE` 与 36 笔祖先可达链校验（零 Python `assert`，当前 pending 计划必须失败）：

```bash
set -euo pipefail
python3 - "$@" <<'PY'
import hashlib
import json
import os
import re
import subprocess
import sys
import unicodedata
from pathlib import Path

def fail(msg):
    sys.exit(msg)

FENCE_OPEN_RE = re.compile(r"^[ ]{0,3}(`{3,}|~{3,})(.*)$")
def is_fence_open(ln):
    mf = FENCE_OPEN_RE.match(ln)
    if mf and not (mf.group(1)[0] == "`" and "`" in mf.group(2)):
        return mf.group(1)[0], len(mf.group(1))
    return None

def is_fence_close(ln, ch, n):
    return bool(re.fullmatch(rf"[ ]{{0,3}}{re.escape(ch)}{{{n},}}[ \t]*", ln))

def _find_close_bt(s, start, n):
    j = start
    L = len(s)
    while j < L:
        if s[j] == "`":
            k = j
            while k < L and s[k] == "`":
                k += 1
            if k - j == n:
                return j, k
            j = k
        else:
            j += 1
    return -1, -1

_CMT_END_RE = re.compile(r"--!?>")
_INLINE_CMT_END_RE = re.compile(r"-->")
_TERM_BAD_HTML_TAG_RE = re.compile(r"</?[A-Za-z][A-Za-z0-9-]*(?:[\s/>]|$)|<\?|<![A-Za-z\[]")
_TERM_EXTRA_INVIS = frozenset("\u034f\u180e\u3164\uffa0\u115f\u1160\u2800\u200b\u200c\u200d\ufeff\ufffc\u17b4\u17b5")
_TERM_CONFUSABLES = str.maketrans({
    "а":"a","е":"e","о":"o","р":"p","с":"c","х":"x","і":"i","ѕ":"s","ԁ":"d","ѵ":"v","у":"y","к":"k","м":"m","т":"t","н":"h","в":"b","г":"r",
    "А":"A","Е":"E","О":"O","Р":"P","С":"C","Х":"X","І":"I","Ѕ":"S","Ԁ":"D","Ѵ":"V","У":"Y","К":"K","М":"M","Т":"T","Н":"H","В":"B",
    "α":"a","β":"b","ε":"e","ο":"o","ρ":"p","ν":"v","χ":"x","ι":"i","ϲ":"c","υ":"u","τ":"t","κ":"k","μ":"m","η":"n",
    "Α":"A","Β":"B","Ε":"E","Ζ":"Z","Η":"H","Ι":"I","Κ":"K","Μ":"M","Ν":"N","Ο":"O","Ρ":"P","Τ":"T","Υ":"Y","Χ":"X","Ϲ":"C",
    "\u0131":"i","\u1d00":"a","\u0274":"n",
    "\u2044":"/","\u2215":"/","\uff0f":"/","\u29f8":"/","\u2571":"/",
})

def _term_norm_cell(raw_s, *, strip_md=True):
    s = "".join(ch for ch in raw_s if unicodedata.category(ch) not in ("Cf", "Mn") and ch not in _TERM_EXTRA_INVIS)
    if strip_md:
        s = re.sub(r"[`*]", "", s)
    s = unicodedata.normalize("NFKC", s).translate(_TERM_CONFUSABLES)
    s = "".join(ch for ch in s if unicodedata.category(ch) not in ("Cf", "Mn") and ch not in _TERM_EXTRA_INVIS)
    return " ".join(s.split())

def _term_strip_inline_code(ln):
    out = []
    i = 0
    L = len(ln)
    while i < L:
        if ln[i] == "\\" and i + 1 < L:
            i += 2
            continue
        if ln[i] == "`":
            bt = i
            while bt < L and ln[bt] == "`":
                bt += 1
            _, cend = _find_close_bt(ln, bt, bt - i)
            if cend != -1:
                i = cend
                continue
            out.append(ln[i:bt])
            i = bt
            continue
        out.append(ln[i])
        i += 1
    return "".join(out)

def _opens_container_comment(line):
    rest = re.sub(r"^[ ]{0,3}", "", line)
    while True:
        m = re.match(r"^[ ]{0,3}>[ \t]*", rest)
        if m:
            rest = rest[m.end():]
            continue
        m = re.match(r"^[ ]{0,3}(?:[-+*]|\d{1,9}[.)])[ \t]+", rest)
        if m:
            rest = rest[m.end():]
            continue
        break
    return rest.startswith("<!--")

def strip_unfenced_html_comments(raw_lines):
    out = []
    in_fence = False
    fence_ch = ""
    fence_len = 0
    in_comment = False
    cmt_payload = []
    for ln in raw_lines:
        pos = 0
        comment_close_line = False
        if in_comment:
            me = _CMT_END_RE.search(ln)
            if not me:
                cmt_payload.append(ln)
                out.append("")
                continue
            if me.group(0) == "--!>":
                sys.exit(f"HTML5 bang comment terminator forbidden in unfenced plan line: {ln}")
            cmt_payload.append(ln[:me.start()])
            payload = "\n".join(cmt_payload)
            if re.search(r"(?i)<[A-Za-z/]|\b(?:PASS|FAIL)\b|Verdict:|reviewed_plan_blob_sha256:", payload):
                sys.exit(f"comment hides protected text: {payload[:48]}")
            cmt_payload = []
            pos = me.end()
            in_comment = False
            comment_close_line = True
        if not in_fence:
            fo = is_fence_open(ln)
            if fo:
                in_fence = True
                fence_ch, fence_len = fo
                out.append(ln)
                continue
        else:
            out.append(ln)
            if is_fence_close(ln, fence_ch, fence_len):
                in_fence = False
                fence_ch = ""
                fence_len = 0
            continue
        is_tbl = ln[pos:].lstrip().startswith("|")
        buf = []
        L = len(ln)
        raw_html_line = comment_close_line or _opens_container_comment(ln)
        while pos < L:
            ch = ln[pos]
            if ch == "\\" and pos + 1 < L and ln[pos + 1] in ("<", "`", "\\"):
                buf.append(ln[pos : pos + 2])
                pos += 2
                continue
            if ch == "`" and not raw_html_line:
                bt = pos
                while bt < L and ln[bt] == "`":
                    bt += 1
                _, cend = _find_close_bt(ln, bt, bt - pos)
                if cend != -1:
                    buf.append(ln[pos:cend])
                    pos = cend
                else:
                    buf.append(ln[pos:bt])
                    pos = bt
                continue
            if ln.startswith("<!--", pos):
                if is_tbl:
                    sys.exit(f"HTML comment syntax forbidden in table row: {ln}")
                if ln.startswith("<!-->", pos):
                    pos += 5
                    continue
                if ln.startswith("<!--->", pos):
                    pos += 6
                    continue
                is_blk_open = _opens_container_comment(ln[:pos] + "<!--")
                end_re = _CMT_END_RE if is_blk_open else _INLINE_CMT_END_RE
                me = end_re.search(ln, pos + 4)
                if me:
                    payload = ln[pos + 4:me.start()]
                    if re.search(r"(?i)<[A-Za-z/]|\b(?:PASS|FAIL)\b|Verdict:|reviewed_plan_blob_sha256:", payload):
                        sys.exit(f"comment hides protected text: {payload[:48]}")
                    if is_blk_open:
                        if me.group(0) == "--!>":
                            sys.exit(f"HTML5 bang comment terminator forbidden in unfenced plan line: {ln}")
                        pos = me.end()
                    else:
                        m_h5 = _CMT_END_RE.search(ln, pos + 4, me.end())
                        if m_h5 and m_h5.group(0) == "--!>":
                            sys.exit(f"ambiguous HTML5 bang comment terminator forbidden in unfenced plan line: {ln}")
                        pos = me.end()
                    continue
                if is_blk_open:
                    in_comment = True
                    cmt_payload = [ln[pos + 4:]]
                    break
                if _CMT_END_RE.search(ln, pos + 4):
                    sys.exit(f"ambiguous HTML5 bang comment terminator forbidden in unfenced plan line: {ln}")
                buf.append(ln[pos : pos + 4])
                pos += 4
                continue
            buf.append(ch)
            pos += 1
        piece = "".join(buf)
        if raw_html_line:
            piece = piece.replace("`", "")
        out.append(piece)
    if in_comment:
        sys.exit("unclosed unfenced HTML comment in plan")
    return out

SAFE_PHRASE_RE = re.compile(
    r"(?<![A-Za-z0-9_-])(?:non-(?:owner|root|loopback|null|empty|privileged)|error-free|blocked_reconciliation)(?![A-Za-z0-9_-])",
    re.I,
)
NEG_TOK_RE = re.compile(
    r"(?<![A-Za-z0-9])(?:NOT|NO|NON|FAIL(?:ED|URE|S|ING)?|ERROR(?:S)?|ERR|REJECT(?:ED)?|BLOCKED|PENDING|TODO|TBD|CANCEL(?:LED)?|SKIP(?:PED)?|OMIT(?:TED)?|TIMEOUT|TIMED\s*OUT|ABORT(?:ED)?|PANIC|CRASH(?:ED)?|NON-?ZERO|UNVERIFIED|UNRESOLVED|BROKEN"
    r"|MISMATCH(?:ED)?|INVALID|DENIED|REFUSED|INCOMPATIBLE|VIOLATION|REGRESSION|OUTSTANDING|REMAINS?\s+OPEN|DEFERRED|NO[\s-]+GO|MISSING|ABSENT|UNPERFORMED|UNEXECUTED|UNCOMMITTED|UNSIGNED|UNRELEASED|UNPUSHED|UNCHANGED|UNTOUCHED|UNMODIFIED|UNUPDATED|UNSYNCED|UNCHECKED|UNPUBLISHED|UNTESTED|UNSUBMITTED"
    r"|INCOMPLETE|PARTIAL(?:LY)?|NEVER|FORGOT(?:TEN)?|DID\s+NOT|NOT\s+(?:APPROVED|PASSED|DONE|RUN|EXECUTED|COMMITTED|SIGNED|SYNCED|UPDATED|CHANGED|MODIFIED|VERIFIED|CHECKED|PERFORMED|SUBMITTED|PUBLISHED|RELEASED|COMPLETE(?:D)?|SUCCESS(?:FUL)?)"
    r"|NO\s+(?:COMMIT|SIGN(?:ATURE)?|SUBMISSION|RELEASE|SYNC)|WITHOUT\s+(?:COMMIT(?:TING)?|SIGN(?:ING|ATURE)?|SYNC(?:ING)?|UPDAT(?:E|ING)|DOC(?:S|UMENT(?:ATION)?)?)"
    r"|(?:exit(?:ed)?(?:\s+with)?(?:\s+(?:status|code))?|return(?:ed)?(?:\s+(?:status|code))?|rc|exit_code|status_code)\s*[:：=_]?\s*[1-9]\d*|P[01]\s*(?:[:：=_]\s*(?!0(?![0-9]))\d+|finding|issue|blocker|defect|bug))(?![A-Za-z0-9])"
    r"|未(?:通过|不|兼容|审查|验证|解决|完成|批准|关闭|修复|检查|核对|提交|签名|签署|推送|成功|执行|发布|同步|更新|修改|改动|变更|更改|变|改|补|写|含|列|动|运行|落实|落地|合入|涉及|启动|生成|写出|产出|闭合)"
    r"|不(?:通过|兼容|同步|更新|修改|改动|变更|变|改|成功|完整|适用|涉及|需要|必|执行|提交|签名)|没(?:有|改|动|提交|签名|执行|同步|更新|完成|通过|发布)"
    r"|无(?:改动|变更|变化|文档(?:改动|变更|更新|修改|变化)?|关|影响|实测|证据|提交|签名|更新|修改|同步|发布|效|内容)"
    r"|(?:(?:docs?|config|apps|packages|scripts|docker|\.github)/[A-Za-z0-9._/@-]+|[A-Za-z0-9._/-]+\.(?:md|toml|yaml|yml|json|sql|sh|example)|文档|文件|说明|账本|README|plan-status)(?:[：:\s]+[-—/]+|[：:\s]*(?:略|免改?|空|没有|不变|未改|未动|无)|[：:])[ \t]*(?=$|[,，;；)）])"
    r"|(?<![\u4e00-\u9fffA-Za-z0-9_])(?:略|免|免改|缺|缺失|缺少|遗漏|空白)(?![\u4e00-\u9fffA-Za-z0-9_])"
    r"|否决|拒绝|不予批准|裁决为否|待(?:定|执行|修|修复|更新|修改|补充|补|写|提交|签名|推送|同步|核对|确认|处理|完善|落实|验证|检查)|失败|报错|异常|跳过|超时|阻断|驳回",
    re.I,
)
FORBIDDEN_TAIL_CHARS_RE = re.compile(r'[{}"\x27]')
KV_RE = re.compile(r'(?<![A-Za-z0-9_])["\x27]?([A-Za-z_][A-Za-z0-9_-]{0,24})["\x27]?\s*[:：=]\s*["\x27]?([A-Za-z0-9_.-]+)["\x27]?')
VER_TOK_PAT1 = re.compile(r"^(?:sha256:[0-9a-f]{64}|[0-9a-f]{40})$", re.I)
VER_TOK_PAT2 = re.compile(r"^(?:vitest|tests?|specs?|links?|checks?|cases?|jobs?|migrations?|targets?|suites?|files?)\s+(\d+)/(\d+)$", re.I)
VER_TOK_PAT3 = re.compile(r"^(?:run=[1-9]\d*(?:/[1-9]\d*)?|attempt=[1-9]\d*|uid=\d+|port=[1-9]\d*|http=\d{3}|window=[1-9]\d*[smhd]|migrations=[0-9.,/-]+|image=sha256:[0-9a-f]{64})$", re.I)
VER_TOK_MARKER_RE = re.compile(r"^[A-Z][A-Z0-9_-]{1,63}_OK$")
VER_TOK_ID_RE = re.compile(r"^(?:KUI|KRD|DEP-KUI|DEP-KRD|DEFER-KUI|DEFER-KRD|CMD|OP|ER|GC|ADR|REL-KUI|REL-KRD)-[A-Z0-9-]+$")
VER_TOK_FILE_RE = re.compile(r"^(?:(?:\.[A-Za-z0-9._-]+)|(?:(?:@[A-Za-z0-9_-]+/)?(?:[A-Za-z0-9._-]+/)*[A-Za-z0-9._-]+\.(?:ts|tsx|js|mjs|cjs|json|yml|yaml|sql|sh|md|rs|toml|py|example|lock))|(?:(?:apps|packages|docs|scripts|docker|src|crates|tests|\.github)/[A-Za-z0-9._/@-]+))$")
VER_TOK_TERM_RE = re.compile(
    r"^(?:vitest|typecheck|lint|build|tsc|cargo|fmt|clippy|check|test|build-tests|docker|compose|psql|drizzle|standalone|artifact|migration|rate_limit|user_presence|internal_email_idempotency|notifications-email|PostgresIdempotencyStore|EMAIL_DEFAULT_FROM|MEGA_COLLAB_BROWSER_URL|X-First-Attempt-At|blocked_reconciliation|check-secret-keys|check-docs-links|check-env-placeholders|check-env-comments|check-public-assets|check-brand-residue|dockerignore|cold-db|db-init|collab-server|megaui-next|megaui-collab|megaui-db-init|mega2|mega2-snowflake-cutover|website-db-init|readyz|livez|healthz|openapi|ws|authz|vault|redis|postgres|rustfs|snowflake|cgroup|cutover|orbstack|linux|systemd|SIGTERM|SIGKILL|PID1|DML|GRANT|COALESCE|SMTP|Resend|upsertUserPresence|handlePresencePost|handleUsersGet|isUsersOnlineMap|await|non-owner|non-root|non-null|non-loopback|non-empty|non-privileged|error-free|23h|400|401|404|422|429|503|200|0440|1001|10001)$",
    re.I,
)
ER05_TOK_EXACT_RE = re.compile(r"^(?:sha256:[0-9a-f]{64}|[0-9a-f]{40,64}|report=[A-Za-z0-9_./-]+\.md|[A-Za-z0-9_./-]+\.md|(?:KUI|KRD)-\d{2}|ER-05|[A-Z][A-Z0-9_-]{1,63}_OK)$")
ER05_TOK_KV_RE = re.compile(r"^(?:reviewer=(?:claude|codex|claude-code|dual)|round=r[1-9]\d*|p2=(?:0|fixed|closed))$", re.I)

def check_kv_and_neg(raw_str, *, label="cell"):
    if FORBIDDEN_TAIL_CHARS_RE.search(raw_str):
        sys.exit(f"forbidden structured/quoted syntax in {label}: {raw_str}")
    doc_safe = re.sub(r"(?<![A-Za-z0-9_./-])docs/errors(?:\.en)?\.md(?![A-Za-z0-9_./-])", "docs/guide.md", raw_str)
    masked = re.sub(r"(?<![A-Za-z0-9_])(?:0|zero)\s+(?:failed|failures?)\b", " ", SAFE_PHRASE_RE.sub(" ", doc_safe), flags=re.I)
    if NEG_TOK_RE.search(masked):
        sys.exit(f"non-passing/negative token in {label}: {raw_str}")
    for m_kv in KV_RE.finditer(raw_str):
        k = "_".join(m_kv.group(1).strip().lower().split())
        v = m_kv.group(2).strip().lower()
        if re.search(r"(?:exit|rc|code|status|result|verdict|fail|err|skip|omit|warn|ok|pass|success)", k) or k in ("p0", "p1"):
            sys.exit(f"forbidden status/exit/P0-P1 field {k}={v} in {label}: {raw_str}")

_WORD_NUMS = {"zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10}
_NA_EN_RE = re.compile(
    r"(?<![A-Za-z0-9_])(?:N\s*/\s*A|N\.A\.?|NA|not\s+applicable|nothing|none|nil|no[\s-]+(?:docs?|changes?|updates?|modifications?|impact)|waiv(?:ed|er)|exempt(?:ed|ion)?)(?![A-Za-z0-9_])",
    re.I,
)
_NA_ZH_RE = re.compile(
    r"不适用|不涉及|不需要|豁免|无(?:文档(?:改动|变更|变化|更新|修改)|改动|变更|变化|关|影响|实测|证据)|(?<![\u4e00-\u9fffA-Za-z0-9_])(?:无|无需|无须)(?![\u4e00-\u9fffA-Za-z0-9_])|无(?:需|须)(?:更新|修改|同步|改动|变更|文档|核对|检查|要)"
)
_DOC_EVIDENCE_RE = re.compile(
    r"(?<![A-Za-z0-9_./-])(?:(?:docs|config|apps|packages|scripts|docker|\.github)/[A-Za-z0-9._/@-]+|[A-Za-z0-9._/-]+\.(?:md|toml|yaml|yml|json|sql|sh|example)|README\.md|CHANGELOG\.md|plan-status\.md|plan-long\.md|plan-20261212-kubernetes-readiness\.md)(?![A-Za-z0-9_/-])",
    re.I,
)
_CD_AFFIRM_RE = re.compile(
    r"^PASS\s*\(\s*exit=0\s*\)\s*:\s*\S"
    r"|(?<![A-Za-z0-9_-])(?:ok|pass(?:ed)?|verified|signed|committed|pushed|released|published|locally-accepted|complete(?:d)?|done|synced|v\d+\.\d+\.\d+|[0-9a-f]{40}|sha256:[0-9a-f]{64})(?![A-Za-z0-9_-])"
    r"|本地签名提交|签名提交|已签名|已提交|已推送|已发布|已验证|已通过|已核验|已闭合|已完成|无需推送|无须推送",
    re.I,
)
_OF_QUAL_RE = r"(?:[\s-]+(?:passed|succeeded|verified|checked|synced|completed|passing|green|ok|jobs?|tests?|checks?|docs?|files?|runs?|suites?|cases?|specs?|migrations?|links?)){0,2}"
_WORD_PAT_RE = r"(?:zero|one|two|three|four|five|six|seven|eight|nine|ten)"

_EXACT_CD_TEMPLATES = frozenset((
    "继承 `KRD-17`",
    "继承 `../mega2` `KRD-17`",
    "交付 `DEP-KUI-02` + `../mega2` `KRD-17`",
))
_CONTRA_RE = re.compile(
    r"(?i)(?<![A-Za-z0-9_])(?:signed|committed|updated|verified|pushed)\s*(?:[=:：]\s*(?:false|0|no|none|null|off|n|否|nope|nah)\b|\b(?:is|was)\s+(?:false|0)\b|[\[(]\s*(?:false|0|nope|nah)\b|(?:=>|->|==)\s*false\b)"
    r"|will\s+be\s+(?:committed|signed)|to\s+be\s+committed|committed\s+later|committed\s+then\s+reverted|committed\s+and\s+then\s+reverted"
    r"|isn['\u2019]t\s+(?:updated|pushed)|wasn['\u2019]t\s+updated|to\s+be\s+updated\s+later|yet\s+to\s+be\s+updated"
    r"|same\s+as\s+(?:before|previous|last\s+time)|kept\s+as\s+before|\bas\s+is\b|\bas-is\b|\bidentical\b|\bstale\b|\boutdated\b|\blater\b|\breverted\b|\bWIP\b|\bdraft\b|\bpostponed\b|\bto\s+do\b|\bstill\s+old\b|\bunrevised\b"
    r"|0\s+lines\s+changed|diff\s+empty|\bunaffected\b|should\s+be\s+updated|needs\s+update|force-reverted|reset\s+--hard|commit\s+reverted"
    r"|will\s+update|update\s+next\s+card|was\s+rolled\s+back|rolled\s+back|backed\s+out|(?:ran|executed|executing)(?:[\s,]+[A-Za-z][A-Za-z-]*){0,8}[\s,]+(?:0+|0x0|zero)(?:\s+[A-Za-z][A-Za-z0-9-]*){0,2}\s*(?:tests?|checks?|cases?|specs?|suites?|jobs?|unit-tests?)\b|(?:ran|executed|executing)(?:[\s,]+[A-Za-z][A-Za-z-]*){0,8}[\s,]+(?:0+|0x0|zero)\b(?!\s+(?:failed|failures)\b)|\b0\s+tests?\b|(?<![0-9])(?:0+|零)\s*(?:个|個|項)\s*(?:测试|測試|用例)"
    r"|\btests?\s+(?:ran|run|executed)\s*[:：]\s*(?:0|zero)\b"
    r"|\b0\s+test\(s\)\s+(?:ran|run|executed)\b"
    r"|未能提交|计划本地签名提交|本地签名提交\s+undone|文档缺失|保持原样|原样保留|沿用旧版|照旧|维持现状|后续更新|留待后续|稍后补|下一卡更新|已回滚|回滚|零改动|忘了改|漏改|不用改|免于修改|需更新|应更新|未變更|不變|原封不动|未作修改|依旧|老样子|暂缓|稍后|回頭補|原样|照抄|保留旧版|以后再改|改天|回头补|待会儿"
    r"|不\s*ok|n\s+o\s+t\s+ok|ok\?|是否已提交|已撤销|拟签名提交|准备签名提交|签名提交中|将签名提交|稍后签名提交"
    r"|已签名\?否|签名提交\(作废\)|本地签名提交被撤回|本地签名提交\s+dropped"
    r"|v0\.0\.0|0{40}"
)
_TERMINAL_DOC = {"KRD-18": "终态 3 文档闭合", "KUI-14": "终态 4 文件"}

_QUALIFIER_NEG_RE = re.compile(
    r"(?i)(?<![A-Za-z0-9_])(?:signed|committed|updated|verified|pushed)\b"
    r"(?:(?:(?!false\s+(?:alarm|positive)).)*?(?:(?!false\s+(?:alarm|positive))\b(?:false|nope|nah|unsuccessful|untrue|lie|fake|forged)\b|(?:=>|->|==|\u2192|\u21d2)\s*(?:false|0|no|nope)\b)|\s*!\s*true\b|\s*(?:\(\s*){1,4}(?:f|✗|×|否)\s*(?:\)\s*){1,4}|\s*[\[（]\s*(?:✗|×|否|f)\s*[\]）]|\s*[✗×])"
)

def _nested_sign_denial(text):
    pairs = {"(": ")", "[": "]", "（": "）"}
    marks = {"n", "f", "false", "0", "nope", "nah"}
    syms = {"否", "✗", "×"}
    verb_re = re.compile(r"(?i)(?<![A-Za-z0-9_])(?:signed|committed|updated|verified|pushed)\b")
    arrow_re = re.compile(r"(?:=>|->|==|\u2192|\u21d2)\s*(?:false|0|no|nope)\b", re.I)
    for m in verb_re.finditer(text):
        rest = text[m.end():]
        if arrow_re.search(rest):
            return True
        rest = rest.lstrip()
        if not rest or rest[0] not in pairs:
            continue
        stack = [pairs[rest[0]]]
        end = -1
        i = 1
        while i < len(rest):
            ch = rest[i]
            if ch in pairs:
                stack.append(pairs[ch])
            elif ch == stack[-1]:
                stack.pop()
                if not stack:
                    end = i
                    break
            i += 1
        if end < 0:
            continue
        cur = rest[:end + 1].strip()
        while len(cur) >= 2 and cur[0] in pairs and cur[-1] == pairs[cur[0]]:
            nxt = cur[1:-1].strip()
            if not nxt:
                break
            cur = nxt
        if cur.lower() in marks or cur in syms:
            return True
    return False

_DEFAULT_IGNORABLE_RE = re.compile(
    "[\u00ad\u034f\u0600\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f"
    "\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufff9"
    "\U00013430\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0000-\U000e0fff]"
)

def check_er06_cd_cell(cv_raw, label, *, allow_remote_pending=False, allow_na=True, require_doc_evidence=False, require_cd_evidence=False, card_id=None):
    raw_cell = cv_raw.strip()
    if require_cd_evidence and raw_cell in _EXACT_CD_TEMPLATES:
        expected = "继承 `../mega2` `KRD-17`"
        if card_id == "KUI-13":
            expected = "交付 `DEP-KUI-02` + `../mega2` `KRD-17`"
        elif card_id == "KUI-14":
            expected = None
        if raw_cell != expected:
            sys.exit(f"{label} C/D disposition does not match {card_id}")
    elif allow_na and not require_doc_evidence and raw_cell not in {"N/A", "`N/A`"}:
        sys.exit(f"{label} requires explicit N/A")
    cv = _term_norm_cell(cv_raw, strip_md=True)
    if not cv:
        sys.exit(f"empty {label}: {cv_raw!r}")
    if raw_cell not in _EXACT_CD_TEMPLATES:
        cleaned = re.sub(r"[`*_~\\]+", "", cv)
        compact = re.sub(r"\s+", "", unicodedata.normalize("NFKC", _DEFAULT_IGNORABLE_RE.sub("", cleaned)))
        if "继承" in compact or "繼承" in compact or (require_cd_evidence and "交付" in compact):
            sys.exit(f"non-canonical inheritance template in {label}: {cv_raw!r}")
    if not re.search(r"[0-9A-Za-z\u4e00-\u9fff]", cv):
        sys.exit(f"punctuation-only or non-affirmative {label}: {cv_raw!r}")
    if _CONTRA_RE.search(cv) or _QUALIFIER_NEG_RE.search(cv) or _nested_sign_denial(cv):
        sys.exit(f"contradictory or deferred outcome in {label}: {cv_raw!r}")
    chk = re.sub(r"(?<![A-Za-z0-9_-])remote-pending(?![A-Za-z0-9_-])", " ", cv, flags=re.I) if allow_remote_pending else cv
    if re.search(r"待(?:定|执行|修|修复|更新|修改|补充|补|写|提交|签名|推送|同步|核对|确认|处理|完善|落实|验证|检查)|未检查|未核对|未同步|pending|TODO|TBD", chk, re.I):
        sys.exit(f"pending or unchecked placeholder in {label}: {cv_raw!r}")
    if allow_remote_pending and "remote-pending" in cv.lower():
        if re.search(r"(?:待|FAIL|ERR|TODO|TBD|blocker|0/\d+)", chk, re.I):
            sys.exit(f"invalid text paired with remote-pending in {label}: {cv_raw!r}")
    m_pass = re.match(r"^PASS\s*\(\s*exit=0\s*\)\s*:\s*(.*)$", chk, re.I)
    body_for_kv = m_pass.group(1).strip() if m_pass else chk
    if m_pass and not body_for_kv:
        sys.exit(f"empty PASS (exit=0) payload in {label}: {cv_raw!r}")
    if not allow_na:
        if _NA_EN_RE.search(cv) or _NA_EN_RE.search(body_for_kv) or _NA_ZH_RE.search(cv) or _NA_ZH_RE.search(body_for_kv):
            sys.exit(f"disallowed N/A or exemption in {label}: {cv_raw!r}")
    check_kv_and_neg(body_for_kv, label=label)
    masked_cnt = re.sub(r"\b(?:19|20)\d{2}[-/]\d{2}[-/]\d{2}\b", " ", cv)
    masked_cnt = re.sub(r"\bv?\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?\b", " ", masked_cnt)
    masked_cnt = re.sub(r"\brun=[1-9]\d*/[1-9]\d*\b", " ", masked_cnt, flags=re.I)
    for m_pct in re.finditer(r"(?<![0-9.])(\d+(?:\.\d+)?)\s*(?:%|percent(?:age)?\b|pct\b)", masked_cnt, re.I):
        if float(m_pct.group(1)) < 100.0:
            sys.exit(f"zero or partial percentage {m_pct.group(0)!r} in {label}: {cv_raw!r}")
    for m_rat in re.finditer(r"(?<![0-9])(?<!\d\.)(?=(\d+(?:\.\d+)?)\s*/\s*(\d+(?:\.\d+)?)(?![0-9]|\.\d))", masked_cnt):
        a, b = float(m_rat.group(1)), float(m_rat.group(2))
        if b <= 0 or a != b:
            sys.exit(f"zero or partial count ratio {m_rat.group(1)}/{m_rat.group(2)} in {label}: {cv_raw!r}")
    for m_of in re.finditer(rf"(?<![A-Za-z0-9])(\d+|{_WORD_PAT_RE}){_OF_QUAL_RE}[\s-]+(?:out[\s-]+of|of)[\s-]+(?:the[\s-]+)?(\d+|{_WORD_PAT_RE})(?![A-Za-z0-9])", masked_cnt, re.I):
        a_raw, b_raw = m_of.group(1).lower(), m_of.group(2).lower()
        a = _WORD_NUMS[a_raw] if a_raw in _WORD_NUMS else int(a_raw)
        b = _WORD_NUMS[b_raw] if b_raw in _WORD_NUMS else int(b_raw)
        if b <= 0 or a != b:
            sys.exit(f"zero or partial 'of' count ratio {m_of.group(0)!r} in {label}: {cv_raw!r}")
    if re.search(
        r"(?i)(?<![A-Za-z0-9_])(?:pass(?:ed)?|succ(?:eeded|ess)?|ok|checked|synced|verified|run|running|executed|applied|found|jobs?|tests?|checks?|docs?|files?|runs?|suites?|cases?|specs?|migrations?|links?)\s*(?:[:=]|count\s*[:=]?)\s*(?:0|zero)(?![0-9A-Za-z])"
        r"|\b(?:0|zero)\s+(?:(?:jobs?|tests?|checks?|docs?|files?|runs?|suites?|cases?|specs?|migrations?|links?)\s+)?(?:passed|succeeded|verified|checked|synced|completed|passing|green|run|running|executed|applied|found)\b",
        masked_cnt,
    ):
        sys.exit(f"zero-success count in {label}: {cv_raw!r}")
    if re.search(r"(?<![0-9])\.\d+\s*(?:%|percent(?:age)?\b|pct\b)", masked_cnt, re.I):
        sys.exit(f"incomplete percentage token in {label}: {cv_raw!r}")
    if re.search(
        r"(?i)(?<![A-Za-z0-9_])(?:0+|zero)(?:\s+[A-Za-z][A-Za-z0-9-]*)?\s+(?:tests?|specs?|cases?)\b",
        masked_cnt,
    ) and re.search(
        r"(?i)(?<![A-Za-z0-9_])(?:running|ran|run|executed|executing|passed|passing|verified|checked|synced|completed|succeeded|applied|found|green)\b",
        masked_cnt,
    ):
        sys.exit(f"zero-work count in {label}: {cv_raw!r}")
    if re.search(
        r"(?i)\b(?:0|zero)\b(?:\s+[A-Za-z][A-Za-z0-9-]*){1,6}\s+(?:ran|run|running|executed|passed|succeeded|verified|completed|applied|found)\b",
        masked_cnt,
    ):
        sys.exit(f"zero-work count in {label}: {cv_raw!r}")
    if require_doc_evidence:
        required_paths = {
            "KUI-02": ('docs/configuration.md', 'README.zh.md', 'README.md'),
            "KUI-29": ('docs/configuration.md',),
            "KUI-03": ('packages/database/README.md', 'env.example', 'docs/configuration.md'),
            "KUI-16": ('docs/configuration.md', 'docs/implementation/document-page-features.md'),
            "KUI-04": ('docs/configuration.md',),
            "KUI-20": ('docs/configuration.md',),
            "KUI-06": ('docs/configuration.md',),
            "KUI-37": ('docs/configuration.md', 'README.md', 'README.zh.md'),
            "KUI-32": ('docs/configuration.md',),
            "KUI-19": ('docs/configuration.md', 'docs/implementation/feishu-login.md'),
            "KUI-08": ('packages/auth/README.md', 'docs/configuration.md'),
            "KUI-10": ('docs/configuration.md',),
            "KUI-11": ('docs/configuration.md',),
            "KUI-23": ('env.example', 'docs/configuration.md'),
            "KUI-17": ('docs/configuration.md',),
            "KUI-35": ('docs/configuration.md', 'docs/plan/plan-long.md'),
            "KUI-36": ('docs/configuration.md',),
            "KUI-28": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/plan-status.md', 'docs/plan/README.md'),
            "KUI-39": ('docs/configuration.md',),
            "KUI-40": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/plan-status.md', 'docs/plan/README.md'),
            "KUI-38": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KUI-12": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KUI-13": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/plan-status.md', 'docs/plan/README.md'),
        }
        evidence_id = card_id
        if evidence_id == "KUI-14":
            if raw_cell not in {"终态 4 文件", "PASS (exit=0): 终态 4 文件"}:
                sys.exit(f"{label} invalid terminal documentation")
        elif evidence_id not in required_paths:
            sys.exit(f"{label} missing documentation contract")
        else:
            prefix = "PASS (exit=0): "
            if not raw_cell.startswith(prefix):
                sys.exit(f"{label} requires positive documentation evidence")
            entries = raw_cell[len(prefix):].split("; ")
            submitted = [re.sub(r" (?:已交付|已更新)$", "", item) for item in entries]
        if evidence_id in required_paths:
            paths = required_paths[evidence_id]
            def missing_path(value):
                return next((path for path in paths if not re.search(r"(?<![A-Za-z0-9_./-])"+re.escape(path)+r"(?![A-Za-z0-9_./-])",value)), None)
            missing = missing_path(cv_raw)
            if missing:
                sys.exit(f"{label} requires {missing}")
            if sorted(submitted) != sorted(required_paths[evidence_id]):
                sys.exit(f"{label} expected each required document exactly once")
            unrelated = "docs/deployment.md" if "docs/deployment.md" not in paths else "docs/errors.md"
            if unrelated in paths:
                unrelated = "docs/quick-start.md"
            mutations = ["docs/plan/README.md", unrelated]
            mutations.extend("; ".join(p for p in paths if p != drop) for drop in paths)
            for negative in mutations:
                if missing_path("PASS (exit=0): " + negative) is None:
                    sys.exit(f"{label} accepted incomplete document evidence")
    doc_ok = bool(_DOC_EVIDENCE_RE.search(cv))
    if card_id in _TERMINAL_DOC and body_for_kv == _TERMINAL_DOC[card_id]:
        doc_ok = True
    if require_doc_evidence and not doc_ok:
        sys.exit(f"missing concrete doc/evidence marker in {label}: {cv_raw!r}")
    if require_cd_evidence:
        has_rp = allow_remote_pending and bool(re.search(r"(?<![A-Za-z0-9_-])remote-pending(?![A-Za-z0-9_-])", cv, re.I))
        if not (has_rp or raw_cell in _EXACT_CD_TEMPLATES or _CD_AFFIRM_RE.search(cv)):
            sys.exit(f"missing affirmative C/D disposition in {label}: {cv_raw!r}")

def validate_structured_tail(tail, *, label="cell", allow_patch_kv=False):
    parts = [p.strip() for p in tail.split(";")]
    if any(not p for p in parts):
        sys.exit(f"empty semicolon-delimited item in {label}: {tail}")
    for p in parts:
        tok = _term_norm_cell(p, strip_md=False)
        check_kv_and_neg(tok, label=label)
        if re.search(r"(?<![A-Za-z0-9._-])\d+/\d+(?![A-Za-z0-9._-])", tok):
            if (m2 := VER_TOK_PAT2.fullmatch(tok)):
                if int(m2.group(1)) == int(m2.group(2)) and int(m2.group(2)) > 0:
                    continue
                sys.exit(f"partial or zero count ratio {tok!r} in {label}")
            if re.fullmatch(r"run=[1-9]\d*/[1-9]\d*", tok, re.I):
                continue
            sys.exit(f"unlabeled, zero, or partial count ratio {tok!r} in {label}")
        if allow_patch_kv and re.fullmatch(r"release_increment=patch", tok, re.I):
            continue
        if VER_TOK_PAT1.fullmatch(tok) or VER_TOK_PAT3.fullmatch(tok) or VER_TOK_MARKER_RE.fullmatch(tok) or VER_TOK_ID_RE.fullmatch(tok) or VER_TOK_FILE_RE.fullmatch(tok) or VER_TOK_TERM_RE.fullmatch(tok):
            continue
        sys.exit(f"unrecognized or non-structured evidence token {tok!r} in {label}: {tail}")

def validate_ver(ver_raw):
    norm = _term_norm_cell(ver_raw, strip_md=True)
    if not norm or re.search(r"待定|待执行|pending|TODO|TBD", norm, re.I):
        sys.exit(f"pending or empty VER cell: {ver_raw}")
    m = re.fullmatch(r"PASS\s*\(\s*exit=0\s*\)\s*:\s*(\S.*)", norm)
    if not m:
        sys.exit(f"VER cell must match 'PASS (exit=0): <item; ...>': {ver_raw}")
    validate_structured_tail(m.group(1), label="VER cell")

def validate_er05(er05_raw):
    norm = _term_norm_cell(er05_raw, strip_md=True)
    if not norm:
        sys.exit(f"empty ER-05 cell: {er05_raw}")
    m = re.fullmatch(r"PASS\s*\(\s*P0=0\s*,\s*P1=0(?:\s*,\s*P2=\d+)?\s*\)(?:\s*:\s*(\S.*))?", norm)
    if not m:
        sys.exit(f"ER-05 cell must match 'PASS (P0=0, P1=0[, P2=<n>])[: <item; ...>]': {er05_raw}")
    if m.group(1):
        parts = [p.strip() for p in m.group(1).split(";")]
        if any(not p for p in parts):
            sys.exit(f"empty semicolon-delimited item in ER-05 note: {er05_raw}")
        for tok in parts:
            tok_n = _term_norm_cell(tok, strip_md=False)
            check_kv_and_neg(tok_n, label="ER-05 note")
            if ER05_TOK_EXACT_RE.fullmatch(tok_n) or ER05_TOK_KV_RE.fullmatch(tok_n):
                continue
            sys.exit(f"unrecognized ER-05 note token {tok!r}: {er05_raw}")

EXPECTED_KUI_PREREQ_ORDER = (
    "KUI-01", "KUI-02", "KUI-15", "KUI-29", "KUI-25", "KUI-03", "KUI-16", "KUI-30", "KUI-34",
    "KUI-04", "KUI-05", "KUI-18", "KUI-20", "KUI-06", "KUI-37", "KUI-32",
    "KUI-07", "KUI-21", "KUI-22", "KUI-31", "KUI-26", "KUI-24", "KUI-19", "KUI-08", "KUI-09", "KUI-27", "KUI-33", "KUI-10", "KUI-11", "KUI-23", "KUI-17", "KUI-35", "KUI-36", "KUI-28", "KUI-39", "KUI-40",
)
EXPECTED_KUI_PREREQS = set(EXPECTED_KUI_PREREQ_ORDER)

def outside_file_raw(raw_path, label, root, *, must_exist=True):
    if not isinstance(raw_path, str) or not raw_path.strip():
        sys.exit(label + " path is required")
    p_in = Path(raw_path.strip())
    if not p_in.is_absolute():
        sys.exit(label + " must be absolute path: " + raw_path)
    if p_in.is_symlink():
        sys.exit(label + " must not be a symbolic link")
    p = p_in.resolve()
    if p.is_relative_to(root):
        sys.exit(label + " must reside outside repo cwd")
    peer_repo = root.parent / ("megaui" if root.name == "mega2" else "mega2")
    if peer_repo.is_dir() and p.is_relative_to(peer_repo.resolve()):
        sys.exit(label + " must reside outside peer repo")
    if must_exist and not p.is_file():
        sys.exit(label + " file not found: " + str(p))
    return p

def has_valid_final_sob(msg_body):
    raw_lines = msg_body.splitlines()
    if raw_lines and all(ln == "" or ln.startswith("    ") for ln in raw_lines):
        lines = [ln[4:] if ln.startswith("    ") else "" for ln in raw_lines]
    else:
        lines = raw_lines
    paras = []
    cur = []
    for ln in lines:
        if not ln.strip():
            if cur:
                paras.append(cur)
                cur = []
        else:
            cur.append(ln.rstrip())
    if cur:
        paras.append(cur)
    if len(paras) < 2:
        return False
    last_para = paras[-1]
    trailer_re = re.compile(r"^[A-Za-z0-9-]+:[ \t]+\S")
    cont_re = re.compile(r"^[ \t]+\S")
    if not trailer_re.match(last_para[0]):
        return False
    trailers = []
    for ln in last_para:
        if trailer_re.match(ln):
            trailers.append(ln)
        elif cont_re.match(ln) and trailers:
            trailers[-1] = trailers[-1] + " " + ln.strip()
        else:
            return False
    sob_re = re.compile(r"^Signed-off-by:[ \t]+\S(?:.*\S)?[ \t]+<[^<>\s@]+@[^<>\s@]+>$")
    return any(sob_re.fullmatch(t) for t in trailers)

def compute_dep_kui_05_bundle_sha(plan_base, bsha, imgs, pcommits, gov_sha=""):
    core = {
        "handoff_id": "DEP-KUI-05",
        "megaui_plan_base": plan_base,
        "megaui_compose_base_sha": bsha,
        "megaui_pull_policy": "never",
        "governance_commit": gov_sha,
        "images": {
            "megaui": imgs["megaui"],
            "megaui-collab": imgs["megaui-collab"],
            "megaui-db-init": imgs["megaui-db-init"],
        },
        "prereq_commits": {pid: pcommits[pid] for pid in sorted(pcommits)},
    }
    return hashlib.sha256(json.dumps(core, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()

def exact_handoff(raw, digest_key):
    def pairs(items):
        if len(items) != len(dict(items)):
            sys.exit("duplicate handoff field")
        return dict(items)
    data = json.loads(raw, object_pairs_hook=pairs)
    candidate = digest_key == "handoff_bundle_sha256"
    fields = {"handoff_id", "megaui_plan_base", "megaui_compose_base_sha", "images", digest_key}
    if candidate:
        fields.update({"governance_commit", "megaui_pull_policy", "prereq_commits"})
    else:
        fields.update({"dep_kui_05_bundle_sha256", "krd36_commit_sha", "mega2_plan_base", "mega2_producer_commits",
                       "mega2_image_id", "run_id", "krd36_locally_accepted", "checks"})
    if type(data) is not dict or set(data) != fields:
        sys.exit("unexpected handoff fields")
    commits = "prereq_commits" if candidate else "mega2_producer_commits"
    for key in fields - {"images", commits, "checks", "krd36_locally_accepted"}:
        if type(data[key]) is not str or data[key] != data[key].strip():
            sys.exit("invalid handoff string: " + key)
    for key in ("megaui_plan_base", "megaui_compose_base_sha"):
        if not re.fullmatch(r"[0-9a-f]{40}", data[key]):
            sys.exit("invalid handoff commit")
    images = data["images"]
    if type(images) is not dict or set(images) != {"megaui", "megaui-collab", "megaui-db-init"} or any(
            type(v) is not str or not re.fullmatch(r"sha256:[0-9a-f]{64}", v) for v in images.values()) or len(set(images.values())) != 3:
        sys.exit("invalid handoff images")
    entries = data[commits]
    if type(entries) is not dict or len(entries) != (36 if candidate else 24) or any(
            type(v) is not str or not re.fullmatch(r"[0-9a-f]{40}", v) for v in entries.values()) or len(set(entries.values())) != len(entries):
        sys.exit("invalid handoff commits")
    if candidate:
        if data["governance_commit"] != "" or data["megaui_pull_policy"] != "never" or data["handoff_id"] != "DEP-KUI-05":
            sys.exit("invalid sealed candidate")
    else:
        keys = {"ver2_stack_and_env_ok", "ver3_authz_401_ok", "ver4_authz_deny_200_ok", "ver5_ws_reject_ok"}
        checks = data["checks"]
        if data["handoff_id"] != "DEP-KRD-05" or data["krd36_locally_accepted"] is not True or type(checks) is not dict or set(checks) != keys or any(v is not True for v in checks.values()):
            sys.exit("invalid integration checks")
        if not re.fullmatch(r"[A-Za-z0-9._-]{8,128}", data["run_id"]) or not re.fullmatch(r"sha256:[0-9a-f]{64}", data["mega2_image_id"]):
            sys.exit("invalid integration run")
    body = {k: v for k, v in data.items() if k != digest_key}
    if data[digest_key] != hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest():
        sys.exit("handoff checksum mismatch")
    return data

def load_and_verify_dep_kui_05_handoff(root):
    if os.environ.get("MEGAUI_PULL_POLICY", "").strip() != "never":
        sys.exit("MEGAUI_PULL_POLICY must equal never")
    env_bsha = os.environ.get("DEP_KUI_05_BUNDLE_SHA256", "").strip()
    if re.fullmatch(r"[0-9a-f]{64}", env_bsha) is None:
        sys.exit(f"DEP_KUI_05_BUNDLE_SHA256 missing or invalid 64-hex: {env_bsha!r}")
    hp = outside_file_raw(os.environ.get("DEP_KUI_05_HANDOFF_FILE", ""), "DEP_KUI_05_HANDOFF_FILE", root)
    if hp.stat().st_mode & 0o777 != 0o400 or hp.parent.stat().st_mode & 0o077:
        sys.exit("expected private read-only handoff")
    if env_bsha != "f50f38a7ad6d4fcb0533c117050bca8d860590b8c16210f4321b562950380466":
        sys.exit("KUI-40 candidate seal changed")
    raw = hp.read_bytes()
    data = exact_handoff(raw, "handoff_bundle_sha256")
    fields = {"handoff_id", "megaui_plan_base", "megaui_compose_base_sha", "megaui_pull_policy",
              "governance_commit", "images", "prereq_commits", "handoff_bundle_sha256"}
    if not isinstance(data, dict) or set(data) != fields or data["governance_commit"] != "":
        sys.exit("invalid candidate handoff fields")
    if raw != (json.dumps(data, indent=2, sort_keys=True) + "\n").encode("utf-8"):
        sys.exit("candidate handoff does not match the sealed JSON format")
    if data.get("handoff_id") != "DEP-KUI-05":
        sys.exit("handoff_id must equal DEP-KUI-05")
    if data.get("megaui_pull_policy") != "never":
        sys.exit("handoff megaui_pull_policy must equal never")
    pbase = data["megaui_plan_base"]
    if not isinstance(pbase, str):
        sys.exit("invalid megaui_plan_base type")
    if re.fullmatch(r"[0-9a-f]{40}", pbase) is None or pbase == "0" * 40:
        sys.exit(f"invalid handoff megaui_plan_base: {pbase!r}")
    bsha = data["megaui_compose_base_sha"]
    if not isinstance(bsha, str):
        sys.exit("invalid megaui_compose_base_sha type")
    if re.fullmatch(r"[0-9a-f]{40}", bsha) is None or bsha == "0" * 40 or bsha == pbase:
        sys.exit(f"invalid handoff megaui_compose_base_sha: {bsha!r}")
    gov_sha = data["governance_commit"]
    imgs = data.get("images")
    if not isinstance(imgs, dict) or set(imgs) != {"megaui", "megaui-collab", "megaui-db-init"}:
        sys.exit("handoff images must contain exact 3 megaui roles")
    if len(set(imgs.values())) != 3:
        sys.exit("handoff images must be pairwise distinct")
    for role, img_id in imgs.items():
        if not isinstance(img_id, str) or re.fullmatch(r"sha256:[0-9a-f]{64}", img_id) is None:
            sys.exit(f"invalid handoff image ID for {role}: {img_id!r}")
    pcommits = data.get("prereq_commits")
    if not isinstance(pcommits, dict) or set(pcommits) != EXPECTED_KUI_PREREQS:
        sys.exit("handoff prereq_commits must cover exact 36 KUI prereqs")
    seen_p = set()
    for pid, csha in pcommits.items():
        if not isinstance(csha, str) or re.fullmatch(r"[0-9a-f]{40}", csha) is None or csha == "0" * 40 or csha == pbase or (gov_sha and csha == gov_sha) or csha in seen_p:
            sys.exit(f"invalid/duplicate handoff prereq commit for {pid}: {csha!r}")
        seen_p.add(csha)
    if bsha != "082bcf77e34a6ff4aa4125bdc03ff3d3a975a49e":
        sys.exit("unexpected KUI-40 source")
    if pcommits["KUI-40"] != bsha:
        sys.exit("handoff prereq_commits['KUI-40'] must equal megaui_compose_base_sha")
    want_bundle = compute_dep_kui_05_bundle_sha(pbase, bsha, imgs, pcommits, gov_sha)
    if data["handoff_bundle_sha256"] != want_bundle:
        sys.exit("DEP_KUI_05_HANDOFF_FILE handoff_bundle_sha256 digest mismatch")
    if want_bundle != env_bsha:
        sys.exit(f"DEP_KUI_05_BUNDLE_SHA256 mismatch: env={env_bsha} file={want_bundle}")
    return data, pbase, bsha, imgs, pcommits, want_bundle

def verify_megaui_prereq_history(megaui_repo, pbase, bsha, pcommits, gov_sha=""):
    def check_landing(commit, files):
        def vcs(*args):
            return subprocess.check_output(["libra", "--no-pager", *args], cwd=str(megaui_repo), text=True)
        hdr, sep, body = vcs("log", "-n", "1", "--pretty=raw", commit).partition("\n\n")
        pp = re.findall(r"(?m)^parent ([0-9a-f]{40})$", hdr)
        if len(pp) != 1 or not sep or not re.search(r"(?m)^gpgsig \S", hdr) or not has_valid_final_sob(body):
            sys.exit("megaui landing signature, parent or DCO mismatch")
        if set(vcs("diff", "--name-only", pp[0], commit).splitlines()) != files:
            sys.exit("megaui landing write set mismatch")
        return pp[0]
    docs = {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md", "docs/plan/README.md"}
    if gov_sha or pbase != "c554ad5f0580013973133568e9c1f1170f444a34":
        sys.exit("unexpected candidate chain base or governance_commit")
    landing = pbase if gov_sha else check_landing(pbase, {"docs/plan/plan-long.md"})
    if gov_sha:
        if check_landing(gov_sha, {"docs/plan/plan-long.md"}) != pbase:
            sys.exit("plan-long commit does not follow landing")
    check_landing(landing, docs)
    if not megaui_repo.is_dir():
        sys.exit(f"missing sibling megaui repo: {megaui_repo}")
    if subprocess.check_output(["libra", "rev-parse", "--no-pager", "--verify", pbase + "^{commit}"], cwd=str(megaui_repo), text=True).strip() != pbase:
        sys.exit(f"megaui plan_base {pbase} unresolvable in sibling repo")
    if subprocess.check_output(["libra", "rev-parse", "--no-pager", "--verify", bsha + "^{commit}"], cwd=str(megaui_repo), text=True).strip() != bsha:
        sys.exit(f"megaui base {bsha} unresolvable in sibling repo")
    if subprocess.check_output(["libra", "merge-base", "--no-pager", pbase, bsha], cwd=str(megaui_repo), text=True).strip() != pbase:
        sys.exit(f"megaui plan_base {pbase} is not an ancestor of {bsha}")
    revs = [ln.strip() for ln in subprocess.check_output(["libra", "rev-list", "--no-pager", "--reverse", f"{pbase}..{bsha}"], cwd=str(megaui_repo), text=True).splitlines() if ln.strip()]
    exp_cnt = len(EXPECTED_KUI_PREREQ_ORDER) + 8
    if len(revs) != exp_cnt or revs[-1] != bsha:
        sys.exit(f"megaui {pbase}..{bsha} commit count/tail mismatch: count={len(revs)} expected={exp_cnt}")
    found = {}
    for idx, csha in enumerate(revs):
        raw_log = subprocess.check_output(["libra", "log", "-n", "1", "--no-pager", "--pretty=raw", csha], cwd=str(megaui_repo), text=True)
        if "\n\n" not in raw_log:
            sys.exit(f"megaui commit {csha} missing message body")
        header, msg_body = raw_log.split("\n\n", 1)
        parents = [ln.split()[1] for ln in header.splitlines() if ln.startswith("parent ") and len(ln.split()) == 2]
        want_parent = pbase if idx == 0 else revs[idx - 1]
        if parents != [want_parent]:
            sys.exit(f"megaui commit {csha} parent mismatch: got={parents} want={[want_parent]}")
        if not re.search(r"(?m)^gpgsig \S", header):
            sys.exit(f"megaui commit {csha} missing gpgsig")
        if not has_valid_final_sob(msg_body):
            sys.exit(f"megaui commit {csha} missing valid final Signed-off-by trailer")
        body_lines = [ln[4:] if ln.startswith("    ") else "" for ln in msg_body.splitlines()] if msg_body.splitlines() and all(ln == "" or ln.startswith("    ") for ln in msg_body.splitlines()) else msg_body.splitlines()
        subj = next((ln.strip() for ln in body_lines if ln.strip()), "")
        hits = re.findall(r"(?<![A-Z0-9-])KUI-\d{2}(?![A-Z0-9-])", subj)
        if gov_sha and idx == 0:
            if csha != gov_sha:
                sys.exit(f"megaui governance commit mismatch: got={csha} want={gov_sha}")
            if hits:
                sys.exit(f"megaui governance commit {csha} must not carry KUI task ID: {hits}")
            touched = [n.strip() for n in subprocess.check_output(["libra", "diff", "--no-pager", "--name-only", want_parent, csha], cwd=str(megaui_repo), text=True).splitlines() if n.strip()]
            if touched != ["docs/plan/plan-long.md"]:
                sys.exit(f"megaui governance commit {csha} must touch exact docs/plan/plan-long.md: {touched}")
            continue
        offset = idx - (1 if gov_sha else 0)
        split = EXPECTED_KUI_PREREQ_ORDER.index("KUI-06") + 1
        if offset in (split, split + 1):
            if offset == split:
                if want_parent != "50044fe90b17638a758e099af3c691e5c3a85657" or subj != "docs(plan): freeze R63 paired readiness review":
                    sys.exit("unexpected paired review landing")
                check_landing(csha, docs)
            else:
                if subj != "docs(plan): synchronize R63 long plan index":
                    sys.exit("unexpected paired review index")
                check_landing(csha, {"docs/plan/plan-long.md"})
            continue
        offset = offset if offset < split else offset - 2
        latest = EXPECTED_KUI_PREREQ_ORDER.index("KUI-19") + 1
        if offset in (latest, latest + 1):
            if offset == latest:
                if want_parent != "19c317eb9774114fda9281011f3479b6acd0622e" or subj != "docs(plan): freeze R65 paired readiness review":
                    sys.exit("unexpected R65 paired review landing")
                check_landing(csha, docs)
            else:
                if subj != "docs(plan): synchronize R65 long plan index":
                    sys.exit("unexpected R65 paired review index")
                check_landing(csha, {"docs/plan/plan-long.md"})
            continue
        offset = offset if offset < latest else offset - 2
        resume = EXPECTED_KUI_PREREQ_ORDER.index("KUI-28") + 1
        if resume <= offset < resume + 4:
            expected = (
                ("docs(plan): freeze R73 paired readiness review", docs, "c536d3429f09f439f2afd4bf67949ef384eb817a"),
                ("docs(plan): synchronize R73 long plan index", {"docs/plan/plan-long.md"}, "31af420169305f20d1da57c9bf3b904d70974baa"),
                ("docs(plan): freeze R75 paired readiness review", docs, "fa237825bfc2bcc14bcae17243098267d12fde92"),
                ("docs(plan): synchronize R75 long plan index", {"docs/plan/plan-long.md"}, "0135c2d0b542ed35bdddbaec5ddb4ea511297904"),
            )[offset - resume]
            if subj != expected[0] or (expected[2] and csha != expected[2]):
                sys.exit("unexpected repair governance history")
            check_landing(csha, expected[1])
            continue
        want_pid = EXPECTED_KUI_PREREQ_ORDER[offset if offset < resume else offset - 4]
        if want_pid == "KUI-39" and (subj != "fix(web): KUI-39 deny collaboration access for missing documents" or csha != "4593dac9b57a2c1fc70908cca25bf6625fd85005"):
            sys.exit("unexpected KUI-39 commit")
        if want_pid == "KUI-40" and (subj != "docs(plan): KUI-40 seal rebuilt readiness candidates" or csha != "082bcf77e34a6ff4aa4125bdc03ff3d3a975a49e"):
            sys.exit("unexpected KUI-40 commit")
        if want_pid == "KUI-28" and csha != "00834e5a0e6563f31f64247cbf12d400f7b4f482":
            sys.exit("original KUI-28 changed")
        if want_pid == "KUI-39":
            check_landing(csha, docs | {"apps/web/app/api/internal/collab/access/route.ts",
                          "apps/web/tests/unit/collab-internal-access.test.ts", "docs/configuration.md"})
        if hits != [want_pid]:
            sys.exit(f"megaui commit {csha} order/subject mismatch: want={[want_pid]} found={hits} ({subj!r})")
        if want_pid in ("KUI-28", "KUI-40"):
            handoff_docs = {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md", "docs/plan/README.md"}
            handoff_diff = subprocess.check_output(["libra", "diff", "--no-pager", "--name-only", want_parent, csha], cwd=str(megaui_repo), text=True).splitlines()
            if len(handoff_diff) != 3 or set(handoff_diff) != handoff_docs:
                sys.exit("candidate must only change the exact three plan documents")
        if pcommits is not None and pcommits.get(want_pid) != csha:
            sys.exit(f"megaui prereq {want_pid} commit mismatch: handoff={pcommits.get(want_pid)} history={csha}")
        found[want_pid] = csha
    if len(set(found.values())) != len(EXPECTED_KUI_PREREQ_ORDER) or found.get("KUI-40") != bsha:
        sys.exit("megaui prereq history incomplete")
    return found

def inspect_megaui_image_identity(env_key, role, imgs, bsha):
    env_val = os.environ.get(env_key, "").strip()
    if env_val != imgs[role]:
        sys.exit(f"{env_key} ({env_val!r}) != frozen handoff image for {role} ({imgs[role]!r})")
    want_str = f"{imgs[role]}|{role}|{bsha}"
    img_info = subprocess.check_output(
        ["docker", "image", "inspect", "-f", '{{.Id}}|{{index .Config.Labels "ai.gitmega.image.role"}}|{{index .Config.Labels "org.opencontainers.image.revision"}}', env_val],
        text=True,
    ).strip()
    if img_info != want_str:
        sys.exit(f"{env_key} image identity mismatch: {img_info!r} != {want_str!r}")
    return want_str

raw_lines = subprocess.check_output(
    ["libra", "show", "--no-pager", ":docs/plan/plan-20261212-kubernetes-readiness.md"],
    text=True,
).splitlines()
text = "\n".join(strip_unfenced_html_comments(raw_lines))

SUB_HEADS = (
    "### 任务卡推进与继承门证据表",
    "### DEP-KUI-05 候选镜像交接记录",
    "### 发布版本增量判定",
    "### 七表面兼容审计表",
)
ev_heads = []
in_ev = False
sub_counts = {h: 0 for h in SUB_HEADS}
sub_outside = {h: 0 for h in SUB_HEADS}
sub_lines = {h: [] for h in SUB_HEADS}
cur_sub = None
in_fence = False
fence_ch = ""
fence_len = 0

for i, ln in enumerate(text.splitlines()):
    if not in_fence:
        fo = is_fence_open(ln)
        if fo:
            in_fence = True
            fence_ch, fence_len = fo
            if cur_sub is not None:
                sub_lines[cur_sub].append((True, ln))
            continue
    else:
        if cur_sub is not None:
            sub_lines[cur_sub].append((True, ln))
        if is_fence_close(ln, fence_ch, fence_len):
            in_fence = False
            fence_ch = ""
            fence_len = 0
        continue
    if re.fullmatch(r"[ ]{0,3}##[ \t]+实施证据汇总[ \t]*", ln):
        ev_heads.append(i)
        in_ev = True
        cur_sub = None
        continue
    if re.match(r"^[ ]{0,3}##[ \t]+", ln):
        in_ev = False
        cur_sub = None
        continue
    matched_sub = next((h for h in SUB_HEADS if re.fullmatch(rf"[ ]{{0,3}}{re.escape(h)}[ \t]*", ln)), None)
    if matched_sub is not None:
        if in_ev:
            sub_counts[matched_sub] += 1
            cur_sub = matched_sub
        else:
            sub_outside[matched_sub] += 1
            cur_sub = None
        continue
    if _TERM_BAD_HTML_TAG_RE.search(_term_strip_inline_code(ln)):
        fail(f"forbidden raw HTML container tag in staged megaui plan: {ln}")
    if cur_sub is not None:
        if re.match(r"^[ ]{0,3}###[ \t]+", ln) or re.match(r"^[ ]{0,3}(?:---+|===+|\*\*\*+)[ \t]*$", ln):
            cur_sub = None
        else:
            sub_lines[cur_sub].append((False, ln))

if len(ev_heads) != 1:
    fail(f"expected exact 1 unfenced '## 实施证据汇总' heading, got {len(ev_heads)}")
for h in SUB_HEADS:
    if sub_outside[h] != 0:
        fail(f"sub-heading {h!r} found outside '## 实施证据汇总': {sub_outside[h]}")
    if sub_counts[h] != 1:
        fail(f"expected exact 1 unfenced {h!r} inside '## 实施证据汇总', got {sub_counts[h]}")

def parse_single_table(sec_lines, expected_cols, label):
    tables = []
    cur = []
    for fenced, ln in sec_lines:
        if fenced:
            if cur:
                tables.append(cur)
                cur = []
            continue
        if re.match(r"^[ ]{4,}", ln) and "|" in ln:
            fail(f"4-space indented fake table in {label}: {ln}")
        if re.match(r"^[ ]{0,3}\|.*\|[ \t]*$", ln):
            cur.append(ln)
        else:
            if cur:
                tables.append(cur)
                cur = []
            if ln.strip():
                fail(f"non-table or pipe-omitted row in {label}: {ln}")
    if cur:
        tables.append(cur)
    if len(tables) != 1:
        fail(f"expected exact 1 unfenced table in {label}, got {len(tables)}")
    tbl = tables[0]
    if len(tbl) < 2:
        fail(f"missing header/separator rows in {label}")
    hdr = [c.strip() for c in tbl[0].strip().strip("|").split("|")]
    sep = [c.strip() for c in tbl[1].strip().strip("|").split("|")]
    if len(hdr) != expected_cols or any(not c for c in hdr):
        fail(f"malformed header in {label}: {hdr}")
    if len(sep) != expected_cols or not all(re.fullmatch(r":?-+:?", c) for c in sep):
        fail(f"malformed separator row in {label}: {tbl[1]}")
    parsed_rows = []
    for rln in tbl[2:]:
        cells = [c.strip() for c in rln.strip().strip("|").split("|")]
        if len(cells) != expected_cols:
            fail(f"malformed row (expected {expected_cols} cols) in {label}: {rln}")
        parsed_rows.append((rln, cells))
    return parsed_rows

audit_rows = parse_single_table(sub_lines["### 七表面兼容审计表"], 3, "### 七表面兼容审计表")
if len(audit_rows) != 7:
    fail(f"expected 7 audit rows, got {len(audit_rows)}")
if {cells[0][0] for _, cells in audit_rows if cells[0]} != set("①②③④⑤⑥⑦"):
    fail("audit surface IDs incomplete")
SURFACE_PILLARS = {
    "①": (
        r"dockerignore|MEGA_COLLAB_BROWSER_URL",
        r"docker\.yml|Compose",
        r"sha256:|artifact|docker-workflow-contract\.test\.ts|vitest",
    ),
    "②": (
        r"migrate-locked\.ts|drizzle",
        r"cold[- ]?db|KUI-(?:16|30|34)",
        r"db-init|1001",
        r"KUI-03|tests\s+[1-9]\d*/[1-9]\d*|vitest\s+[1-9]\d*/[1-9]\d*",
    ),
    "③": (
        r"collab-server",
        r"readyz",
        r"livez",
        r"standalone|SIGTERM|PID1|instrumentation\.ts",
    ),
    "④": (
        r"(?:migrations=\s*00(?:39|4[0-4])|(?<![0-9a-zA-Z])00(?:39|4[0-4])(?:_[A-Za-z0-9_.-]+)?\.sql\b)",
        r"rate_limit",
        r"user_presence|isUsersOnlineMap",
        r"upsertUserPresence|handlePresencePost|await",
        r"GRANT|DML|non-owner",
    ),
    "⑤": (
        r"OP-01|PostgresIdempotencyStore|notifications-email",
        r"EMAIL_DEFAULT_FROM|503",
        r"X-First-Attempt-At|400|422",
        r"Resend|23h|blocked_reconciliation",
        r"SMTP|COALESCE",
    ),
    "⑥": (
        r"^typecheck$",
        r"^lint$",
        r"^build$",
        r"^(?:vitest(?:\s+[1-9]\d*/[1-9]\d*)?|CMD-05)$",
        r"^(?:check-secret-keys|scripts/check-secret-keys\.sh)$",
        r"^(?:check-env-placeholders|check-env-comments|check-public-assets|check-brand-residue|scripts/check-(?:env-placeholders|env-comments|public-assets|brand-residue)\.sh)$",
    ),
    "⑦": (
        r"check-docs-links\.sh|links\s+[1-9]\d*/[1-9]\d*",
        r"docs/(?!plan/plan-long\.md$|plan-long\.md$)",
        r"plan-long\.md",
        r"DEP-KUI-0[1-5]",
    ),
}

def check_surface_pillars(tail_items, pillars):
    norm_items = [re.sub(r"\s+", " ", t.strip()).lower() for t in tail_items]
    if len(set(norm_items)) != len(norm_items):
        return False
    pats = [re.compile(p, re.I) for p in pillars]
    def backtrack(idx, used):
        if idx == len(pats):
            return True
        rx = pats[idx]
        for j, tok in enumerate(tail_items):
            if j not in used and rx.search(tok):
                used.add(j)
                if backtrack(idx + 1, used):
                    return True
                used.remove(j)
        return False
    return backtrack(0, set())

META_ITEM_RE = re.compile(
    r"^(?:run=[1-9]\d*(?:/[1-9]\d*)?|attempt=[1-9]\d*|uid=\d+|port=[1-9]\d*|http=\d{3}|window=[1-9]\d*[smhd]|image=sha256:[0-9a-f]{64}|sha256:[0-9a-f]{64}|[0-9a-f]{40})$",
    re.I,
)

def validate_migration_refs(tail_parts, surface_id):
    valid_refs = []
    covered_ids = set()
    rng_pat = re.compile(r"(?<![0-9a-zA-Z.-])(\d+(?:\.\d+)*)\s*(?:\.\.|-|–|—|~|\bto\b)\s*(\d+(?:\.\d+)*)(?![0-9a-zA-Z.-])", re.I)
    for raw_item in tail_parts:
        item = raw_item.strip()
        if not item or META_ITEM_RE.fullmatch(item):
            continue
        for m_sql in re.finditer(r"(?<![0-9a-zA-Z.])(\d+(?:\.\d+)*)(?=(?:_[A-Za-z0-9_.-]+)?\.sql(?![A-Za-z0-9_.-]))", item, re.I):
            tok = m_sql.group(1)
            if "." in tok or len(tok) != 4 or (not tok.startswith("0")) or int(tok) < 39 or int(tok) > 44:
                fail(f"out-of-range migration filename token {tok} on surface {surface_id}: {item}")
            num = int(tok)
            valid_refs.append((num, num))
            covered_ids.add(num)
        for m_ctx in re.finditer(r"(?i)(?:(?<![A-Za-z0-9])migrations?(?:_?(?:id|idx))?(?![A-Za-z0-9])|迁移|drizzle[/\\])(?:\s*(?:[:：#=_-]|idx|id)?\s*(?:[`\x27\x22])?)([A-Za-z0-9_.,/\s–—~-]+)", item):
            rhs = m_ctx.group(1).strip()
            if re.fullmatch(r"(?:\d+(?:\.\d+)*(?:_[A-Za-z0-9_.-]+)?\.sql)", rhs, re.I):
                continue
            for seg in [p.strip() for p in re.split(r"[,/\s]+", rhs) if p.strip()]:
                if seg.lower().endswith(".sql"):
                    continue
                mr = rng_pat.fullmatch(seg)
                if mr:
                    lo_s, hi_s = mr.group(1), mr.group(2)
                    if "." in lo_s or "." in hi_s or len(lo_s) != 4 or len(hi_s) != 4 or (not lo_s.startswith("0")) or (not hi_s.startswith("0")):
                        fail(f"out-of-range explicit migration token {seg} on surface {surface_id}: {item}")
                    lo, hi = int(lo_s), int(hi_s)
                    if lo > hi or lo < 39 or hi > 44:
                        fail(f"out-of-range explicit migration range {seg} on surface {surface_id}: {item}")
                    valid_refs.append((lo, hi))
                    covered_ids.update(range(lo, hi + 1))
                else:
                    if not re.fullmatch(r"\d{4}", seg) or not seg.startswith("0") or int(seg) < 39 or int(seg) > 44:
                        fail(f"out-of-range explicit migration token {seg} on surface {surface_id}: {item}")
                    num = int(seg)
                    valid_refs.append((num, num))
                    covered_ids.add(num)
        cleaned = re.sub(r"\b(?:19|20)\d{2}-\d{2}-\d{2}\b", " ", item)
        cleaned = re.sub(r"\bv?\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?\b", " ", cleaned)
        for m_rng in rng_pat.finditer(cleaned):
            lo_s, hi_s = m_rng.group(1), m_rng.group(2)
            ctx = cleaned[max(0, m_rng.start() - 32) : m_rng.start()]
            is_mig = lo_s.startswith("0") or hi_s.startswith("0") or surface_id == "④" or bool(re.search(r"(?:migrat|迁移|drizzle|\.sql)", ctx, re.I))
            if is_mig:
                if "." in lo_s or "." in hi_s or len(lo_s) != 4 or len(hi_s) != 4 or (not lo_s.startswith("0")) or (not hi_s.startswith("0")):
                    fail(f"out-of-range migration range {m_rng.group(0)} on surface {surface_id}: {item}")
                lo, hi = int(lo_s), int(hi_s)
                if lo > hi or lo < 39 or hi > 44:
                    fail(f"out-of-range migration range {m_rng.group(0)} on surface {surface_id}: {item}")
                valid_refs.append((lo, hi))
                covered_ids.update(range(lo, hi + 1))
        no_rng = rng_pat.sub(" ", cleaned)
        if surface_id == "④":
            for m_tok in re.finditer(r"(?<![0-9a-zA-Z])(0\d+|\d+(?=_[A-Za-z0-9_-]+))(?![0-9a-zA-Z])", no_rng):
                tok = m_tok.group(1)
                num = int(tok)
                if len(tok) != 4 or (not tok.startswith("0")) or num < 39 or num > 44:
                    fail(f"out-of-range migration token {tok} on surface ④: {item}")
    if surface_id == "④":
        if not valid_refs or covered_ids != {39, 40, 41, 42, 43, 44}:
            fail(f"surface ④ must cover complete migration set 0039..0044 (got {sorted(covered_ids)}): {'; '.join(tail_parts)}")

def require_surface_receipt(sid, parts):
    sha = os.environ.get("KRD36_COMMIT_SHA", "")
    if not re.fullmatch(r"[0-9a-f]{40}", sha) or sha == "0"*40:
        sys.exit("missing frozen KRD-36 revision")
    groups = {
        "①": ("E2E_LIVE_OK", "E2E_CLEAN_OK", "UI_082BCF77E34A6FF4AA4125BDC03FF3D3A975A49E_OK", "ENGINE_"+sha.upper()+"_OK"),
        "②": ("DEPS_PG_DRIZZLE_ORM_OK",),
        "⑤": ("HTTP_409_OK", "blocked_reconciliation"),
    }
    for token in groups.get(sid, ()):
        if parts.count(token) != 1:
            sys.exit("missing or duplicate release evidence: " + token)
    for prefix in ("ENGINE_", "UI_", "DEPS_", "HTTP_"):
        selected = [p for p in parts if p.startswith(prefix)]
        if selected and selected != [p for p in groups.get(sid, ()) if p.startswith(prefix)]:
            sys.exit("inconsistent release evidence: " + prefix)

def audit_evidence(approved, proposed, key, commit, sources):
    import hashlib
    def extract(text):
        summary = text.split("\n## 实施证据汇总\n")
        if len(summary)!=2:
            sys.exit("missing audit evidence")
        intro = summary[1].split("\n### ",1)[0]
        receipts = [v for v in intro.splitlines() if v.startswith("AUDIT "+key+" ")]
        if len(receipts)!=len(sources):
            sys.exit("missing audit item: "+key)
        for i,(src,entry) in enumerate(zip(sources,receipts,strict=True),1):
            if not re.fullmatch(rf"AUDIT {key} {i:02} {src} PASS \(exit=0\) sha256:[0-9a-f]{{64}}",entry) or entry.endswith("0"*64):
                sys.exit("invalid audit item: "+entry)
        header = text.split("\n### Task "+key+":")
        if len(header)!=2:
            sys.exit("missing audit task")
        body=header[1].split("\n### Task ",1)[0]
        if body.count("**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`")!=1 or "- [ ]" in body:
            sys.exit("audit task not locally accepted")
        rows = [a for a in summary[1].split("\n## Review log\n",1)[0].splitlines() if a.startswith("| `"+key+"` |")]
        if len(rows)!=1:
            sys.exit("audit row count")
        cols=[p.strip() for p in rows[0].split("|")]
        if len(cols)!=9 or cols[0] or cols[-1] or cols[2]!="`in-progress` / `locally-accepted`":
            sys.exit("audit state mismatch")
        n=len(sources)
        ver=f"PASS (exit=0): checks {n}/{n}; AUDIT_OK"
        if key=="KUI-38":
            ver+="; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK"
        if cols[4]!=ver or not re.fullmatch(r"PASS \(P0=0, P1=0, P2=\d+\): sha256:[a-f0-9]{64}",cols[5]) or cols[5].endswith("0"*64):
            sys.exit("missing verification or review")
        docs="PASS (exit=0): docs/plan/plan-20261212-kubernetes-readiness.md; docs/plan/README.md; docs/plan/plan-status.md"
        cd="继承 `../mega2` `KRD-17`" if key=="KUI-38" else "继承 `KRD-17`"
        if cols[6:8]!=[docs,cd]:
            sys.exit("missing document or release evidence")
        return cols[3],cols[4:8],receipts
    actual=extract(approved)
    staged=extract(proposed)
    if actual[0]!="`self`" or staged[0]!="`"+commit+"`" or actual[1:]!=staged[1:]:
        sys.exit("signed audit row or source changed: "+key)
    return hashlib.sha256(("\n".join(actual[2])+"\n").encode()).hexdigest()


UI_AUDIT_SOURCES = ['KUI-03', 'KUI-03', 'KUI-16', 'KUI-03', 'KUI-04', 'KUI-06', 'KUI-20', 'KUI-24', 'KUI-08', 'KUI-33', 'KUI-19', 'KUI-11', 'KUI-23', 'KUI-23', 'KUI-35', 'KUI-35', 'KUI-35']
UI_AUDIT_TAILS = ['drizzle; KUI-30; db-init; 1001; KUI-03; DEPS_PG_DRIZZLE_ORM_OK', 'collab-server; readyz; livez; PID1', 'migrations=0039..0044; rate_limit; user_presence; await; DML', 'OP-01; EMAIL_DEFAULT_FROM; X-First-Attempt-At; blocked_reconciliation; SMTP; HTTP_409_OK']
def bind_storage_audit(origin, proposed, commit):
    audit_evidence(origin, proposed, "KUI-38", commit, UI_AUDIT_SOURCES)
    for sid,tail in zip("②③④⑤", UI_AUDIT_TAILS, strict=True):
        def row(text):
            lines=[s for s in text.splitlines() if s.startswith("| "+sid+" ")]
            if len(lines)!=1 or not lines[0].endswith(" | PASS | PASS (exit=0): "+tail+" |"):
                sys.exit("unsigned storage audit: "+sid)
            return lines[0]
        if row(origin)!=row(proposed):
            sys.exit("KUI-38 audit changed: "+sid)


admit=sys.argv[1:]==["admit"]
if sys.argv[1:] not in ([],["preflight"],["admit"]):
    fail("expected preflight or no argument")
def require_candidate_acceptance(text):
    parts=text.split("\n### Task KUI-28:")
    if len(parts)!=2:
        sys.exit("missing KUI-28 body")
    body=parts[1].split("\n### Task ",1)[0]
    if "- [ ]" in body or body.count("- [x]")!=13:
        sys.exit("KUI-28 VER4 or acceptance not checked")
    selected=[l for l in text.splitlines() if l.startswith("| `KUI-28` | `in-progress` / `locally-accepted` |")]
    if len(selected)!=1:
        sys.exit("expected signed candidate row")
    row=selected[0].split("|")
    if row[3].strip()!="`00834e5a0e6563f31f64247cbf12d400f7b4f482`" or not row[4].strip().startswith("PASS (exit=0): checks 4/4; AC_OK; SECOND_OK; INTERRUPT_OK; DRIFT_OK; CACHE_OK; "):
        sys.exit("missing KUI-28 signed evidence")
    parts=text.split("\n### Task KUI-40:")
    if len(parts)!=2:
        sys.exit("missing KUI-40 body")
    body=parts[1].split("\n### Task ",1)[0]
    if "- [ ]" in body or body.count("- [x]")!=103:
        sys.exit("KUI-40 VER4..81 or acceptance not checked")
    selected=[l for l in text.splitlines() if l.startswith("| `KUI-40` | `in-progress` / `locally-accepted` |")]
    if len(selected)!=1:
        sys.exit("expected signed candidate row")
    row=selected[0].split("|")
    if row[3].strip()!="`082bcf77e34a6ff4aa4125bdc03ff3d3a975a49e`" or not row[4].strip().startswith("PASS (exit=0): checks 81/81; AC_OK; SECOND_OK; INTERRUPT_OK; DRIFT_OK; CACHE_OK; "):
        sys.exit("missing KUI-40 signed evidence")


before_e2e = bool(sys.argv[1:])
require_candidate_acceptance("\n".join(raw_lines))
if not admit:
    allowed = {"docs/plan/README.md","docs/plan/plan-status.md","docs/plan/plan-20261212-kubernetes-readiness.md"}
    lines=subprocess.check_output(["libra","--no-pager","status","--porcelain"],text=True).splitlines()
    if (len(lines)!=3 or any(not ln.startswith("M  ") for ln in lines)
            or {ln[3:] for ln in lines}!=allowed
            or subprocess.check_output(["libra","--no-pager","diff","--name-only"]).strip()):
        fail("expected exclusively the three staged plan files")
    for path in allowed:
        if Path(path).read_bytes()!=subprocess.check_output(["libra","--no-pager","show",":"+path]):
            fail("staged plan differs from working file")

seen_surfaces = {}
for row, cells in audit_rows:
    sid = cells[0][0]
    if sid in seen_surfaces:
        fail(f"duplicate audit surface {sid}: {row}")
    seen_surfaces[sid] = cells
    if admit or (before_e2e and sid in "①⑥⑦"):
        if cells[1:] != ["待 `KUI-12` 实测填写","待定"]:
            fail("preflight requires unfilled final surfaces")
        continue
    for cell in cells:
        if (not cell) or re.search(r"待定|待执行|pending|TODO|TBD|待 `KUI-12`", cell, re.I):
            fail(f"pending audit cell: {row}")
    conclusion_norm = " ".join(re.sub(r"[`*]", "", cells[1]).split())
    if not re.fullmatch(r"(?:PASS|兼容)", conclusion_norm):
        fail(f"non-affirmative audit conclusion: {row}")
    evidence = " ".join(re.sub(r"[`*]", "", cells[2]).split())
    m_ev_cell = re.fullmatch(r"PASS\s*\(\s*exit=0\s*\)\s*[:：]\s*(\S.*)", evidence)
    if not m_ev_cell:
        fail(f"surface {sid} evidence must match 'PASS (exit=0): <item; ...>': {row}")
    if re.search(r"release decision\s*=\s*(?:minor|major)|版本增量\s*[:=]\s*(?:minor|major)", evidence, re.I):
        fail(f"wrong release increment evidence: {row}")
    tail_items = [p.strip() for p in m_ev_cell.group(1).split(";")]
    validate_structured_tail(m_ev_cell.group(1), label=f"surface {sid} evidence", allow_patch_kv=True)
    validate_migration_refs(tail_items, sid)
    require_surface_receipt(sid, tail_items)
    if not check_surface_pillars(tail_items, SURFACE_PILLARS[sid]):
        fail(f"surface {sid} evidence lacks required distinct multi-pillar proof: {row}")

ev_parsed = parse_single_table(sub_lines["### 任务卡推进与继承门证据表"], 7, "### 任务卡推进与继承门证据表")
ev_rows = {}
for ln, ecells in ev_parsed:
    cid = " ".join(re.sub(r"[`*_~]", "", ecells[0]).split())
    if re.fullmatch(r"KUI-\d{2}", cid) is None:
        fail(f"unrecognized card ID in prerequisite evidence row: {ln}")
    if cid in ev_rows:
        fail(f"duplicate prerequisite evidence row: {cid}")
    ev_rows[cid] = ecells

prereq_ids = [f"KUI-{i:02d}" for i in list(range(1, 12)) + list(range(15, 38)) + [39, 40]]
all_kui_ids = {f"KUI-{i:02d}" for i in range(1, 41)}
if set(ev_rows) != all_kui_ids:
    fail(f"prerequisite evidence table row set mismatch: {sorted(ev_rows)}")

seen_ev_shas = {}
for pid in prereq_ids + ([] if admit else ["KUI-38"]):
    _, lc, sha, ver, er05, er06_cell, cd_cell = ev_rows[pid]
    lc_norm = " ".join(lc.replace("`", "").split())
    if lc_norm != "in-progress / locally-accepted":
        fail(f"prerequisite {pid} not locally-accepted: {lc_norm}")
    sha_clean = sha.strip("`").strip()
    if (not re.fullmatch(r"[0-9a-f]{40}", sha_clean)) or sha_clean == "0" * 40:
        fail(f"prerequisite {pid} missing non-null 40-hex commit SHA: {sha}")
    if sha_clean in seen_ev_shas:
        fail(f"duplicate commit SHA {sha_clean} shared by {seen_ev_shas[sha_clean]} and {pid}")
    seen_ev_shas[sha_clean] = pid
    validate_ver(ver)
    validate_er05(er05)
    NA_ALLOWED_ER06_IDS = {
        "KUI-01", "KUI-15", "KUI-25", "KUI-30", "KUI-34", "KUI-05",
        "KUI-18", "KUI-07", "KUI-21", "KUI-22", "KUI-31", "KUI-26",
        "KUI-24", "KUI-09", "KUI-27", "KUI-33",
    }
    check_er06_cd_cell(er06_cell, f"prerequisite {pid} ER-06", allow_remote_pending=False, allow_na=(pid in NA_ALLOWED_ER06_IDS), require_doc_evidence=(pid not in NA_ALLOWED_ER06_IDS), card_id=pid)
    check_er06_cd_cell(cd_cell, f"prerequisite {pid} C/D", allow_remote_pending=False, allow_na=False, require_cd_evidence=True, card_id=pid)
    if cd_cell.strip() != "继承 `../mega2` `KRD-17`":
        fail(f"invalid C/D carrier for {pid}")

rel_parsed = parse_single_table(sub_lines["### 发布版本增量判定"], 2, "### 发布版本增量判定")
release_values = {}
for line, rcells in rel_parsed:
    match = re.match(r"^\| `([A-Z0-9_]+)` \| `([^`]+)` \|$", line)
    if not match:
        fail(f"malformed release increment row: {line}")
    k, v = match.group(1), match.group(2)
    if k in release_values:
        fail(f"duplicate release increment key: {k}")
    release_values[k] = v
if len(rel_parsed) != 1 or set(release_values) != {"RELEASE_INCREMENT"} or release_values.get("RELEASE_INCREMENT") != ("待定" if before_e2e else "patch"):
    fail(f"RELEASE_INCREMENT section invalid: rows={len(rel_parsed)} keys={sorted(release_values)}")

handoff_parsed = parse_single_table(sub_lines["### DEP-KUI-05 候选镜像交接记录"], 2, "### DEP-KUI-05 候选镜像交接记录")
values = {}
for line, hcells in handoff_parsed:
    match = re.match(r"^\| `([A-Z0-9_]+)` \| `([^`]+)` \|$", line)
    if not match:
        fail(f"malformed DEP-KUI-05 handoff row: {line}")
    k, v = match.group(1), match.group(2)
    if k in values:
        fail(f"duplicate DEP-KUI-05 handoff key: {k}")
    values[k] = v
fields = ("MEGAUI_IMAGE", "MEGAUI_COLLAB_IMAGE", "MEGAUI_DB_INIT_IMAGE")
expected = ("MEGAUI_COMPOSE_BASE_SHA", "MEGAUI_PULL_POLICY", *fields, "DEP_KUI_05_BUNDLE_SHA256", "DEP_KRD_05_HANDOFF_SHA256")
if len(handoff_parsed) != 7 or tuple(values) != expected:
    fail(f"handoff fields mismatch: rows={len(handoff_parsed)} keys={sorted(values)}")

plan_base = os.environ.get("PLAN_BASE", "").strip()
if re.fullmatch(r"[0-9a-f]{40}", plan_base) is None or plan_base == "0" * 40:
    fail(f"PLAN_BASE must be non-null 40-hex commit SHA: {plan_base!r}")
if subprocess.run(["libra", "rev-parse", "--no-pager", "--verify", f"{plan_base}^{{commit}}"], capture_output=True, text=True).returncode != 0:
    fail(f"PLAN_BASE does not resolve: {plan_base}")

if admit:
    if subprocess.check_output(["libra","--no-pager","status","--short"]).strip():
        fail("expected clean KUI-38 entry")
    if any(value!="待定" for value in values.values()):
        fail("handoff fields filled before KUI-12")
    values={k:os.environ[k] for k in expected if k!="DEP_KRD_05_HANDOFF_SHA256"}
    values["DEP_KRD_05_HANDOFF_SHA256"]=os.environ["DEP_KRD_05_SHA256"]
sha = values["MEGAUI_COMPOSE_BASE_SHA"]
if re.fullmatch(r"[0-9a-f]{40}", sha) is None or sha == "0" * 40 or sha == plan_base:
    fail("invalid compose base SHA")
if sha != ev_rows["KUI-40"][2].strip("`").strip():
    fail("MEGAUI_COMPOSE_BASE_SHA must match KUI-40 commit SHA")
if subprocess.check_output(["libra", "merge-base", "--no-pager", sha, "HEAD"], text=True).strip() != sha:
    fail("MEGAUI_COMPOSE_BASE_SHA is not an ancestor of HEAD")
if values["MEGAUI_PULL_POLICY"] != "never":
    fail("pull policy must be never")
if len({values[field] for field in fields}) != 3:
    fail("candidate image IDs must be pairwise distinct")
for field, expected_role in zip(fields, ("megaui", "megaui-collab", "megaui-db-init")):
    image_id = values[field]
    if re.fullmatch(r"sha256:[0-9a-f]{64}", image_id) is None:
        fail(f"invalid image ID: {field}")
    actual = subprocess.run(["docker", "image", "inspect", "-f", '{{.Id}}|{{index .Config.Labels "ai.gitmega.image.role"}}|{{index .Config.Labels "org.opencontainers.image.revision"}}', image_id], check=True, capture_output=True, text=True)
    if actual.stdout.strip() != f"{image_id}|{expected_role}|{sha}":
        fail(f"candidate identity mismatch: {field}")

for k_hex in ("DEP_KUI_05_BUNDLE_SHA256", "DEP_KRD_05_HANDOFF_SHA256"):
    if re.fullmatch(r"[0-9a-f]{64}", values[k_hex]) is None:
        fail(f"invalid 64-hex handoff table field {k_hex}: {values[k_hex]!r}")

repo_root = Path.cwd().resolve()
if not (os.environ.get("DEP_KUI_05_BUNDLE_SHA256") == values["DEP_KUI_05_BUNDLE_SHA256"] == "f50f38a7ad6d4fcb0533c117050bca8d860590b8c16210f4321b562950380466"):
    sys.exit("KUI-40 external digest does not match the frozen handoff")
os.environ["MEGAUI_PULL_POLICY"] = "never"
EXPECTED_MEGA2_PREFIX_ORDER = (
    "KRD-01", "KRD-02", "KRD-37", "KRD-03", "KRD-04", "KRD-38", "KRD-20", "KRD-05",
    "KRD-39", "KRD-23", "KRD-06", "KRD-40", "KRD-07", "KRD-08", "KRD-09", "KRD-10",
    "KRD-55", "KRD-21", "KRD-22", "KRD-24", "KRD-42", "KRD-26", "KRD-56", "KRD-31", "KRD-68", "KRD-65", "KRD-61", "KRD-66", "KRD-69", "KRD-62", "KRD-67", "KRD-63", "KRD-70", "KRD-64", "KRD-11", "KRD-12",
    "KRD-13", "KRD-14", "KRD-49", "KRD-15", "KRD-41", "KRD-57", "KRD-58",
)
EXPECTED_MEGA2_PRODUCER_ORDER = (
    "KRD-29", "KRD-32", "KRD-25", "KRD-43", "KRD-47", "KRD-33", "KRD-53", "KRD-54", "KRD-60", "KRD-27", "KRD-34",
    "KRD-46", "KRD-50", "KRD-51", "KRD-52", "KRD-59", "KRD-19", "KRD-44",
    "KRD-28", "KRD-45", "KRD-48", "KRD-35", "KRD-30", "KRD-36",
)
EXPECTED_MEGA2_FULL_ORDER = EXPECTED_MEGA2_PREFIX_ORDER + EXPECTED_MEGA2_PRODUCER_ORDER
EXPECTED_MEGA2_PRODUCERS = set(EXPECTED_MEGA2_PRODUCER_ORDER)
_K36_FENCE_OPEN_RE = re.compile(r"^[ ]{0,3}(`{3,}|~{3,})(.*)$")
def _k36_is_fence_open(line_no_nl):
    mf = re.match(r"^[ ]{0,3}(`{3,}|~{3,})(.*)$", line_no_nl)
    if mf and not (mf.group(1)[0] == "`" and "`" in mf.group(2)):
        return mf.group(1)[0], len(mf.group(1))
    return None

def _k36_is_fence_close(line_no_nl, fch, flen):
    return bool(re.fullmatch(rf"[ ]{{0,3}}{re.escape(fch)}{{{flen},}}[ \t]*", line_no_nl))

def _k36_find_close_bt(s, start, n):
    j = start
    L = len(s)
    while j < L:
        if s[j] == "`":
            k = j
            while k < L and s[k] == "`":
                k += 1
            if k - j == n:
                return j, k
            j = k
        else:
            j += 1
    return -1, -1

def _opens_container_comment(line):
    rest = re.sub(r"^[ ]{0,3}", "", line)
    while True:
        m = re.match(r"^[ ]{0,3}>[ \t]*", rest)
        if m:
            rest = rest[m.end():]
            continue
        m = re.match(r"^[ ]{0,3}(?:[-+*]|\d{1,9}[.)])[ \t]+", rest)
        if m:
            rest = rest[m.end():]
            continue
        break
    return rest.startswith("<!--")

def _k36_strip_unfenced_html_comments(raw_lines):
    out = []
    in_fence = False
    fch, flen = "", 0
    in_cmt = False
    cmt_payload = []
    end_re = re.compile(r"--!?>")
    inline_end_re = re.compile(r"-->")
    for ln in raw_lines:
        pos = 0
        comment_close_line = False
        if in_cmt:
            me = end_re.search(ln)
            if not me:
                cmt_payload.append(ln)
                out.append("")
                continue
            if me.group(0) == "--!>":
                sys.exit(f"HTML5 bang comment terminator forbidden in unfenced mega2 plan line: {ln}")
            cmt_payload.append(ln[:me.start()])
            payload = "\n".join(cmt_payload)
            if re.search(r"(?i)<[A-Za-z/]|\b(?:PASS|FAIL)\b|Verdict:|reviewed_plan_blob_sha256:", payload):
                sys.exit(f"comment hides protected text: {payload[:48]}")
            cmt_payload = []
            pos = me.end()
            in_cmt = False
            comment_close_line = True
        if not in_fence:
            fo = _k36_is_fence_open(ln)
            if fo:
                in_fence = True
                fch, flen = fo
                out.append(ln)
                continue
        else:
            out.append(ln)
            if _k36_is_fence_close(ln, fch, flen):
                in_fence = False
                fch, flen = "", 0
            continue
        is_tbl = ln[pos:].lstrip().startswith("|")
        buf = []
        L = len(ln)
        raw_html_line = comment_close_line or _opens_container_comment(ln)
        while pos < L:
            ch = ln[pos]
            if ch == "\\" and pos + 1 < L and ln[pos + 1] in ("<", "`", "\\"):
                buf.append(ln[pos : pos + 2])
                pos += 2
                continue
            if ch == "`" and not raw_html_line:
                bt = pos
                while bt < L and ln[bt] == "`":
                    bt += 1
                _, cend = _k36_find_close_bt(ln, bt, bt - pos)
                if cend != -1:
                    buf.append(ln[pos:cend])
                    pos = cend
                else:
                    buf.append(ln[pos:bt])
                    pos = bt
                continue
            if ln.startswith("<!--", pos):
                if is_tbl:
                    sys.exit(f"HTML comment syntax forbidden in mega2 evidence table row: {ln}")
                if ln.startswith("<!-->", pos):
                    pos += 5
                    continue
                if ln.startswith("<!--->", pos):
                    pos += 6
                    continue
                is_blk_open = _opens_container_comment(ln[:pos] + "<!--")
                me = (end_re if is_blk_open else inline_end_re).search(ln, pos + 4)
                if me:
                    payload = ln[pos + 4:me.start()]
                    if re.search(r"(?i)<[A-Za-z/]|\b(?:PASS|FAIL)\b|Verdict:|reviewed_plan_blob_sha256:", payload):
                        sys.exit(f"comment hides protected text: {payload[:48]}")
                    if is_blk_open:
                        if me.group(0) == "--!>":
                            sys.exit(f"HTML5 bang comment terminator forbidden in unfenced mega2 plan line: {ln}")
                        pos = me.end()
                    else:
                        m_h5 = end_re.search(ln, pos + 4, me.end())
                        if m_h5 and m_h5.group(0) == "--!>":
                            sys.exit(f"ambiguous HTML5 bang comment terminator forbidden in unfenced mega2 plan line: {ln}")
                        pos = me.end()
                    continue
                if is_blk_open:
                    in_cmt = True
                    cmt_payload = [ln[pos + 4:]]
                    break
                if end_re.search(ln, pos + 4):
                    sys.exit(f"ambiguous HTML5 bang comment terminator forbidden in unfenced mega2 plan line: {ln}")
                buf.append(ln[pos : pos + 4])
                pos += 4
                continue
            buf.append(ch)
            pos += 1
        piece = "".join(buf)
        if raw_html_line:
            piece = piece.replace("`", "")
        out.append(piece)
    if in_cmt:
        sys.exit("unclosed unfenced HTML comment in mega2 plan")
    return out

_K36_EV_HDR = [
    "任务",
    "Lifecycle / Acceptance",
    "提交 SHA",
    "卡内 VER + 全局继承门（`fmt`/`clippy`/`GC-11`/`PLAN_BASE` diff）",
    "ER-05 Review",
    "ER-06 文档逐文件核对",
    "C/D 门证据",
]
_K36_BAD_HTML_TAG_RE = re.compile(r"</?[A-Za-z][A-Za-z0-9-]*(?:[\s/>]|$)|<\?|<![A-Za-z\[]")
_K36_EXTRA_INVIS = frozenset("\u034f\u180e\u3164\uffa0\u115f\u1160\u2800\u200b\u200c\u200d\ufeff\ufffc\u17b4\u17b5")
_K36_CONFUSABLES = str.maketrans({
    "а":"a","е":"e","о":"o","р":"p","с":"c","х":"x","і":"i","ѕ":"s","ԁ":"d","ѵ":"v","у":"y","к":"k","м":"m","т":"t","н":"h","в":"b","г":"r",
    "А":"A","Е":"E","О":"O","Р":"P","С":"C","Х":"X","І":"I","Ѕ":"S","Ԁ":"D","Ѵ":"V","У":"Y","К":"K","М":"M","Т":"T","Н":"H","В":"B",
    "α":"a","β":"b","ε":"e","ο":"o","ρ":"p","ν":"v","χ":"x","ι":"i","ϲ":"c","υ":"u","τ":"t","κ":"k","μ":"m","η":"n",
    "Α":"A","Β":"B","Ε":"E","Ζ":"Z","Η":"H","Ι":"I","Κ":"K","Μ":"M","Ν":"N","Ο":"O","Ρ":"P","Τ":"T","Υ":"Y","Χ":"X","Ϲ":"C",
    "\u0131":"i","\u1d00":"a","\u0274":"n",
    "\u2044":"/","\u2215":"/","\uff0f":"/","\u29f8":"/","\u2571":"/",
})
_K36_SAFE_RE = re.compile(r"(?<![A-Za-z0-9_-])(?:non-(?:owner|root|loopback|null|empty|privileged)|error-free|blocked_reconciliation)(?![A-Za-z0-9_-])", re.I)
_K36_NEG_TOK_RE = re.compile(
    r"(?<![A-Za-z0-9])(?:NOT|NO|NON|FAIL(?:ED|URE|S|ING)?|ERROR(?:S)?|ERR|REJECT(?:ED)?|BLOCKED|PENDING|TODO|TBD|CANCEL(?:LED)?|SKIP(?:PED)?|OMIT(?:TED)?|TIMEOUT|TIMED\s*OUT|ABORT(?:ED)?|PANIC|CRASH(?:ED)?|NON-?ZERO|UNVERIFIED|UNRESOLVED|BROKEN"
    r"|MISMATCH(?:ED)?|INVALID|DENIED|REFUSED|INCOMPATIBLE|VIOLATION|REGRESSION|OUTSTANDING|REMAINS?\s+OPEN|DEFERRED|NO[\s-]+GO|MISSING|ABSENT|UNPERFORMED|UNEXECUTED|UNCOMMITTED|UNSIGNED|UNRELEASED|UNPUSHED|UNCHANGED|UNTOUCHED|UNMODIFIED|UNUPDATED|UNSYNCED|UNCHECKED|UNPUBLISHED|UNTESTED|UNSUBMITTED"
    r"|INCOMPLETE|PARTIAL(?:LY)?|NEVER|FORGOT(?:TEN)?|DID\s+NOT|NOT\s+(?:APPROVED|PASSED|DONE|RUN|EXECUTED|COMMITTED|SIGNED|SYNCED|UPDATED|CHANGED|MODIFIED|VERIFIED|CHECKED|PERFORMED|SUBMITTED|PUBLISHED|RELEASED|COMPLETE(?:D)?|SUCCESS(?:FUL)?)"
    r"|NO\s+(?:COMMIT|SIGN(?:ATURE)?|SUBMISSION|RELEASE|SYNC)|WITHOUT\s+(?:COMMIT(?:TING)?|SIGN(?:ING|ATURE)?|SYNC(?:ING)?|UPDAT(?:E|ING)|DOC(?:S|UMENT(?:ATION)?)?)"
    r"|(?:exit(?:ed)?(?:\s+with)?(?:\s+(?:status|code))?|return(?:ed)?(?:\s+(?:status|code))?|rc|exit_code|status_code)\s*[:：=_]?\s*[1-9]\d*|P[01]\s*(?:[:：=_]\s*(?!0(?![0-9]))\d+|finding|issue|blocker|defect|bug))(?![A-Za-z0-9])"
    r"|未(?:通过|不|兼容|审查|验证|解决|完成|批准|关闭|修复|检查|核对|提交|签名|签署|推送|成功|执行|发布|同步|更新|修改|改动|变更|更改|变|改|补|写|含|列|动|运行|落实|落地|合入|涉及|启动|生成|写出|产出|闭合)"
    r"|不(?:通过|兼容|同步|更新|修改|改动|变更|变|改|成功|完整|适用|涉及|需要|必|执行|提交|签名)|没(?:有|改|动|提交|签名|执行|同步|更新|完成|通过|发布)"
    r"|无(?:改动|变更|变化|文档(?:改动|变更|更新|修改|变化)?|关|影响|实测|证据|提交|签名|更新|修改|同步|发布|效|内容)"
    r"|(?:(?:docs?|config|apps|packages|scripts|docker|\.github)/[A-Za-z0-9._/@-]+|[A-Za-z0-9._/-]+\.(?:md|toml|yaml|yml|json|sql|sh|example)|文档|文件|说明|账本|README|plan-status)(?:[：:\s]+[-—/]+|[：:\s]*(?:略|免改?|空|没有|不变|未改|未动|无)|[：:])[ \t]*(?=$|[,，;；)）])"
    r"|(?<![\u4e00-\u9fffA-Za-z0-9_])(?:略|免|免改|缺|缺失|缺少|遗漏|空白)(?![\u4e00-\u9fffA-Za-z0-9_])"
    r"|否决|拒绝|不予批准|裁决为否|待(?:定|执行|修|修复|更新|修改|补充|补|写|提交|签名|推送|同步|核对|确认|处理|完善|落实|验证|检查)|失败|报错|异常|跳过|超时|阻断|驳回",
    re.I,
)
_K36_FORBIDDEN_CHARS_RE = re.compile(r'[{}"\x27]')
_K36_KV_RE = re.compile(r'(?<![A-Za-z0-9_])["\x27]?([A-Za-z_][A-Za-z0-9_-]{0,24})["\x27]?\s*[:：=]\s*["\x27]?([A-Za-z0-9_.-]+)["\x27]?')
_K36_VER_PAT1 = re.compile(r"^(?:sha256:[0-9a-f]{64}|[0-9a-f]{40})$", re.I)
_K36_VER_PAT2 = re.compile(r"^(?:vitest|tests?|specs?|links?|checks?|cases?|jobs?|migrations?|targets?|suites?|files?)\s+(\d+)/(\d+)$", re.I)
_K36_VER_PAT3 = re.compile(r"^(?:run=[1-9]\d*(?:/[1-9]\d*)?|attempt=[1-9]\d*|uid=\d+|port=[1-9]\d*|http=\d{3}|window=[1-9]\d*[smhd]|migrations=[0-9.,/-]+|image=sha256:[0-9a-f]{64})$", re.I)
_K36_VER_MARKER_RE = re.compile(r"^[A-Z][A-Z0-9_-]{1,63}_OK$")
_K36_VER_ID_RE = re.compile(r"^(?:KUI|KRD|DEP-KUI|DEP-KRD|DEFER-KUI|DEFER-KRD|CMD|OP|ER|GC|ADR|REL-KUI|REL-KRD)-[A-Z0-9-]+$")
_K36_VER_FILE_RE = re.compile(r"^(?:(?:\.[A-Za-z0-9._-]+)|(?:(?:@[A-Za-z0-9_-]+/)?(?:[A-Za-z0-9._-]+/)*[A-Za-z0-9._-]+\.(?:ts|tsx|js|mjs|cjs|json|yml|yaml|sql|sh|md|rs|toml|py|example|lock))|(?:(?:apps|packages|docs|scripts|docker|src|crates|tests|\.github)/[A-Za-z0-9._/@-]+))$")
_K36_VER_TERM_RE = re.compile(
    r"^(?:vitest|typecheck|lint|build|tsc|cargo|fmt|clippy|check|test|build-tests|docker|compose|psql|drizzle|standalone|artifact|migration|rate_limit|user_presence|internal_email_idempotency|notifications-email|PostgresIdempotencyStore|EMAIL_DEFAULT_FROM|MEGA_COLLAB_BROWSER_URL|X-First-Attempt-At|blocked_reconciliation|check-secret-keys|check-docs-links|check-env-placeholders|check-env-comments|check-public-assets|check-brand-residue|dockerignore|cold-db|db-init|collab-server|megaui-next|megaui-collab|megaui-db-init|mega2|mega2-snowflake-cutover|website-db-init|readyz|livez|healthz|openapi|ws|authz|vault|redis|postgres|rustfs|snowflake|cgroup|cutover|orbstack|linux|systemd|SIGTERM|SIGKILL|PID1|DML|GRANT|COALESCE|SMTP|Resend|upsertUserPresence|handlePresencePost|handleUsersGet|isUsersOnlineMap|await|non-owner|non-root|non-null|non-loopback|non-empty|non-privileged|error-free|23h|400|401|404|422|429|503|200|0440|1001|10001)$",
    re.I,
)
_K36_ER05_EXACT_RE = re.compile(r"^(?:sha256:[0-9a-f]{64}|[0-9a-f]{40,64}|report=[A-Za-z0-9_./-]+\.md|[A-Za-z0-9_./-]+\.md|(?:KUI|KRD)-\d{2}|ER-05|[A-Z][A-Z0-9_-]{1,63}_OK)$")
_K36_ER05_KV_RE = re.compile(r"^(?:reviewer=(?:claude|codex|claude-code|dual)|round=r[1-9]\d*|p2=(?:0|fixed|closed))$", re.I)
_K36_PEND_RE = re.compile(r"待(?:定|执行|修|修复|更新|修改|补充|补|写|提交|签名|推送|同步|核对|确认|处理|完善|落实|验证|检查)|未检查|未核对|未同步|pending|TODO|TBD", re.I)
_K36_NA_EN_RE = re.compile(
    r"(?<![A-Za-z0-9_])(?:N\s*/\s*A|N\.A\.?|NA|not\s+applicable|nothing|none|nil|no[\s-]+(?:docs?|changes?|updates?|modifications?|impact)|waiv(?:ed|er)|exempt(?:ed|ion)?)(?![A-Za-z0-9_])",
    re.I,
)
_K36_NA_ZH_RE = re.compile(
    r"不适用|不涉及|不需要|豁免|无(?:文档(?:改动|变更|变化|更新|修改)|改动|变更|变化|关|影响|实测|证据)|(?<![\u4e00-\u9fffA-Za-z0-9_])(?:无|无需|无须)(?![\u4e00-\u9fffA-Za-z0-9_])|无(?:需|须)(?:更新|修改|同步|改动|变更|文档|核对|检查|要)"
)
_K36_DOC_EV_RE = re.compile(
    r"(?<![A-Za-z0-9_./-])(?:(?:docs|config|apps|packages|scripts|docker|\.github)/[A-Za-z0-9._/@-]+|[A-Za-z0-9._/-]+\.(?:md|toml|yaml|yml|json|sql|sh|example)|README\.md|CHANGELOG\.md|plan-status\.md|plan-long\.md|plan-20261212-kubernetes-readiness\.md)(?![A-Za-z0-9_/-])",
    re.I,
)
_K36_CD_AFFIRM_RE = re.compile(
    r"^PASS\s*\(\s*exit=0\s*\)\s*:\s*\S"
    r"|(?<![A-Za-z0-9_-])(?:ok|pass(?:ed)?|verified|signed|committed|pushed|released|published|locally-accepted|complete(?:d)?|done|synced|v\d+\.\d+\.\d+|[0-9a-f]{40}|sha256:[0-9a-f]{64})(?![A-Za-z0-9_-])"
    r"|本地签名提交|签名提交|已签名|已提交|已推送|已发布|已验证|已通过|已核验|已闭合|已完成|无需推送|无须推送",
    re.I,
)
_K36_WORD_NUMS = {"zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10}
_K36_OF_RE = re.compile(r"(?<![A-Za-z0-9])(\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten)(?:[\s-]+(?:passed|succeeded|verified|checked|synced|completed|passing|green|ok|jobs?|tests?|checks?|docs?|files?|runs?|suites?|cases?|specs?|migrations?|links?)){0,2}[\s-]+(?:out[\s-]+of|of)[\s-]+(?:the[\s-]+)?(\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten)(?![A-Za-z0-9])", re.I)
_K36_NA_ALLOWED_ER06_IDS = {
    "KRD-37", "KRD-08", "KRD-21", "KRD-22",
    "KRD-13", "KRD-49",
    "KRD-47", "KRD-46", "KRD-50", "KRD-51",
    "KRD-48",
}
_K36_DOWNSTREAM_IDS = {"KRD-16", "KRD-17", "KRD-18"} | {f"KRD-{n}" for n in range(71, 79)}
_K36_ALL_78_IDS = {f"KRD-{i:02d}" for i in range(1, 79)}

def _k36_norm_cell(raw_s, *, strip_md=True):
    s = "".join(ch for ch in raw_s if unicodedata.category(ch) not in ("Cf", "Mn") and ch not in _K36_EXTRA_INVIS)
    if strip_md:
        s = re.sub(r"[`*]", "", s)
    s = unicodedata.normalize("NFKC", s).translate(_K36_CONFUSABLES)
    s = "".join(ch for ch in s if unicodedata.category(ch) not in ("Cf", "Mn") and ch not in _K36_EXTRA_INVIS)
    return " ".join(s.split())

def _k36_check_kv_neg(raw_str, label):
    if _K36_FORBIDDEN_CHARS_RE.search(raw_str):
        sys.exit(f"forbidden structured/quoted syntax in {label}: {raw_str!r}")
    doc_safe = re.sub(r"(?<![A-Za-z0-9_./-])docs/errors(?:\.en)?\.md(?![A-Za-z0-9_./-])", "docs/guide.md", raw_str)
    if _K36_NEG_TOK_RE.search(re.sub(r"(?<![A-Za-z0-9_])(?:0|zero)\s+(?:failed|failures?)\b", " ", _K36_SAFE_RE.sub(" ", doc_safe), flags=re.I)):
        sys.exit(f"non-passing/negative token in {label}: {raw_str!r}")
    for m_kv in _K36_KV_RE.finditer(raw_str):
        k = "_".join(m_kv.group(1).strip().lower().split())
        v = m_kv.group(2).strip().lower()
        if re.search(r"(?:exit|rc|code|status|result|verdict|fail|err|skip|omit|warn|ok|pass|success)", k) or k in ("p0", "p1"):
            sys.exit(f"forbidden status/exit/P0-P1 field {k}={v} in {label}: {raw_str!r}")

def _k36_validate_ver(ver_raw, label):
    norm = _k36_norm_cell(ver_raw, strip_md=True)
    if not norm or _K36_PEND_RE.search(norm):
        sys.exit(f"{label} pending/empty VER cell: {ver_raw!r}")
    m = re.fullmatch(r"PASS\s*\(\s*exit=0\s*\)\s*:\s*(\S.*)", norm)
    if not m:
        sys.exit(f"{label} VER cell must match 'PASS (exit=0): <item; ...>': {ver_raw!r}")
    parts = [p.strip() for p in m.group(1).split(";")]
    if any(not p for p in parts):
        sys.exit(f"{label} empty semicolon-delimited item in VER cell: {ver_raw!r}")
    for p in parts:
        tok = _k36_norm_cell(p, strip_md=False)
        _k36_check_kv_neg(tok, f"{label} VER")
        if re.search(r"(?<![A-Za-z0-9._-])\d+/\d+(?![A-Za-z0-9._-])", tok):
            if (m2 := _K36_VER_PAT2.fullmatch(tok)):
                if int(m2.group(1)) == int(m2.group(2)) and int(m2.group(2)) > 0:
                    continue
                sys.exit(f"{label} partial or zero count ratio {tok!r}")
            if re.fullmatch(r"run=[1-9]\d*/[1-9]\d*", tok, re.I):
                continue
            sys.exit(f"{label} unlabeled/zero/partial count ratio {tok!r}")
        if _K36_VER_PAT1.fullmatch(tok) or _K36_VER_PAT3.fullmatch(tok) or _K36_VER_MARKER_RE.fullmatch(tok) or _K36_VER_ID_RE.fullmatch(tok) or _K36_VER_FILE_RE.fullmatch(tok) or _K36_VER_TERM_RE.fullmatch(tok):
            continue
        sys.exit(f"{label} unrecognized VER evidence token {tok!r}: {ver_raw!r}")

def _k36_validate_er05(er05_raw, label):
    norm = _k36_norm_cell(er05_raw, strip_md=True)
    if not norm:
        sys.exit(f"{label} empty ER-05 cell: {er05_raw!r}")
    m = re.fullmatch(r"PASS\s*\(\s*P0=0\s*,\s*P1=0(?:\s*,\s*P2=\d+)?\s*\)(?:\s*:\s*(\S.*))?", norm)
    if not m:
        sys.exit(f"{label} ER-05 cell must match 'PASS (P0=0, P1=0[, P2=<n>])[: <item; ...>]': {er05_raw!r}")
    if m.group(1):
        parts = [p.strip() for p in m.group(1).split(";")]
        if any(not p for p in parts):
            sys.exit(f"{label} empty semicolon item in ER-05 note: {er05_raw!r}")
        for tok in parts:
            tok_n = _k36_norm_cell(tok, strip_md=False)
            _k36_check_kv_neg(tok_n, f"{label} ER-05 note")
            if _K36_ER05_EXACT_RE.fullmatch(tok_n) or _K36_ER05_KV_RE.fullmatch(tok_n):
                continue
            sys.exit(f"{label} unrecognized ER-05 note token {tok!r}: {er05_raw!r}")

_EXACT_CD_TEMPLATES = frozenset((
    "继承 `KRD-17`",
    "继承 `../mega2` `KRD-17`",
    "交付 `DEP-KUI-02` + `../mega2` `KRD-17`",
))
_CONTRA_RE = re.compile(
    r"(?i)(?<![A-Za-z0-9_])(?:signed|committed|updated|verified|pushed)\s*(?:[=:：]\s*(?:false|0|no|none|null|off|n|否|nope|nah)\b|\b(?:is|was)\s+(?:false|0)\b|[\[(]\s*(?:false|0|nope|nah)\b|(?:=>|->|==)\s*false\b)"
    r"|will\s+be\s+(?:committed|signed)|to\s+be\s+committed|committed\s+later|committed\s+then\s+reverted|committed\s+and\s+then\s+reverted"
    r"|isn['\u2019]t\s+(?:updated|pushed)|wasn['\u2019]t\s+updated|to\s+be\s+updated\s+later|yet\s+to\s+be\s+updated"
    r"|same\s+as\s+(?:before|previous|last\s+time)|kept\s+as\s+before|\bas\s+is\b|\bas-is\b|\bidentical\b|\bstale\b|\boutdated\b|\blater\b|\breverted\b|\bWIP\b|\bdraft\b|\bpostponed\b|\bto\s+do\b|\bstill\s+old\b|\bunrevised\b"
    r"|0\s+lines\s+changed|diff\s+empty|\bunaffected\b|should\s+be\s+updated|needs\s+update|force-reverted|reset\s+--hard|commit\s+reverted"
    r"|will\s+update|update\s+next\s+card|was\s+rolled\s+back|rolled\s+back|backed\s+out|(?:ran|executed|executing)(?:[\s,]+[A-Za-z][A-Za-z-]*){0,8}[\s,]+(?:0+|0x0|zero)(?:\s+[A-Za-z][A-Za-z0-9-]*){0,2}\s*(?:tests?|checks?|cases?|specs?|suites?|jobs?|unit-tests?)\b|(?:ran|executed|executing)(?:[\s,]+[A-Za-z][A-Za-z-]*){0,8}[\s,]+(?:0+|0x0|zero)\b(?!\s+(?:failed|failures)\b)|\b0\s+tests?\b|(?<![0-9])(?:0+|零)\s*(?:个|個|項)\s*(?:测试|測試|用例)"
    r"|\btests?\s+(?:ran|run|executed)\s*[:：]\s*(?:0|zero)\b"
    r"|\b0\s+test\(s\)\s+(?:ran|run|executed)\b"
    r"|未能提交|计划本地签名提交|本地签名提交\s+undone|文档缺失|保持原样|原样保留|沿用旧版|照旧|维持现状|后续更新|留待后续|稍后补|下一卡更新|已回滚|回滚|零改动|忘了改|漏改|不用改|免于修改|需更新|应更新|未變更|不變|原封不动|未作修改|依旧|老样子|暂缓|稍后|回頭補|原样|照抄|保留旧版|以后再改|改天|回头补|待会儿"
    r"|不\s*ok|n\s+o\s+t\s+ok|ok\?|是否已提交|已撤销|拟签名提交|准备签名提交|签名提交中|将签名提交|稍后签名提交"
    r"|已签名\?否|签名提交\(作废\)|本地签名提交被撤回|本地签名提交\s+dropped"
    r"|v0\.0\.0|0{40}"
)

_QUALIFIER_NEG_RE = re.compile(
    r"(?i)(?<![A-Za-z0-9_])(?:signed|committed|updated|verified|pushed)\b"
    r"(?:(?:(?!false\s+(?:alarm|positive)).)*?(?:(?!false\s+(?:alarm|positive))\b(?:false|nope|nah|unsuccessful|untrue|lie|fake|forged)\b|(?:=>|->|==|\u2192|\u21d2)\s*(?:false|0|no|nope)\b)|\s*!\s*true\b|\s*(?:\(\s*){1,4}(?:f|✗|×|否)\s*(?:\)\s*){1,4}|\s*[\[（]\s*(?:✗|×|否|f)\s*[\]）]|\s*[✗×])"
)

def _nested_sign_denial(text):
    pairs = {"(": ")", "[": "]", "（": "）"}
    marks = {"n", "f", "false", "0", "nope", "nah"}
    syms = {"否", "✗", "×"}
    verb_re = re.compile(r"(?i)(?<![A-Za-z0-9_])(?:signed|committed|updated|verified|pushed)\b")
    arrow_re = re.compile(r"(?:=>|->|==|\u2192|\u21d2)\s*(?:false|0|no|nope)\b", re.I)
    for m in verb_re.finditer(text):
        rest = text[m.end():]
        if arrow_re.search(rest):
            return True
        rest = rest.lstrip()
        if not rest or rest[0] not in pairs:
            continue
        stack = [pairs[rest[0]]]
        end = -1
        i = 1
        while i < len(rest):
            ch = rest[i]
            if ch in pairs:
                stack.append(pairs[ch])
            elif ch == stack[-1]:
                stack.pop()
                if not stack:
                    end = i
                    break
            i += 1
        if end < 0:
            continue
        cur = rest[:end + 1].strip()
        while len(cur) >= 2 and cur[0] in pairs and cur[-1] == pairs[cur[0]]:
            nxt = cur[1:-1].strip()
            if not nxt:
                break
            cur = nxt
        if cur.lower() in marks or cur in syms:
            return True
    return False

_DEFAULT_IGNORABLE_RE = re.compile(
    "[\u00ad\u034f\u0600\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f"
    "\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufff9"
    "\U00013430\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0000-\U000e0fff]"
)

def _k36_check_er06_cd(cv_raw, label, *, allow_na=True, require_doc_evidence=False, require_cd_evidence=False):
    match = re.search(r"\bKRD-\d{2}\b", label)
    if not match:
        sys.exit(f"{label} missing producer card")
    card_id = match[0]
    raw_cell = cv_raw.strip()
    if require_cd_evidence:
        if raw_cell != "继承 `KRD-17`" or card_id in {"KRD-17", "KRD-18"}:
            sys.exit(f"{label} invalid predecessor inheritance")
    elif allow_na and not require_doc_evidence and raw_cell not in {"N/A", "`N/A`"}:
        sys.exit(f"{label} requires explicit N/A")
    cv = _k36_norm_cell(cv_raw, strip_md=True)
    if not cv:
        sys.exit(f"{label} empty cell: {cv_raw!r}")
    if raw_cell not in _EXACT_CD_TEMPLATES:
        cleaned = re.sub(r"[`*_~\\]+", "", cv)
        compact = re.sub(r"\s+", "", unicodedata.normalize("NFKC", _DEFAULT_IGNORABLE_RE.sub("", cleaned)))
        if "继承" in compact or "繼承" in compact or (require_cd_evidence and "交付" in compact):
            sys.exit(f"{label} non-canonical inheritance template: {cv_raw!r}")
    if not re.search(r"[0-9A-Za-z\u4e00-\u9fff]", cv):
        sys.exit(f"{label} punctuation-only or non-affirmative: {cv_raw!r}")
    if _CONTRA_RE.search(cv) or _QUALIFIER_NEG_RE.search(cv) or _nested_sign_denial(cv):
        sys.exit(f"{label} contradictory or deferred outcome: {cv_raw!r}")
    if _K36_PEND_RE.search(cv):
        sys.exit(f"{label} pending placeholder: {cv_raw!r}")
    m_pass = re.match(r"^PASS\s*\(\s*exit=0\s*\)\s*:\s*(.*)$", cv, re.I)
    body = m_pass.group(1).strip() if m_pass else cv
    if m_pass and not body:
        sys.exit(f"{label} empty PASS (exit=0) payload: {cv_raw!r}")
    if not allow_na:
        if _K36_NA_EN_RE.search(cv) or _K36_NA_EN_RE.search(body) or _K36_NA_ZH_RE.search(cv) or _K36_NA_ZH_RE.search(body):
            sys.exit(f"{label} disallowed N/A or exemption: {cv_raw!r}")
    _k36_check_kv_neg(body, label)
    mcnt = re.sub(r"\brun=[1-9]\d*/[1-9]\d*\b", " ", re.sub(r"\bv?\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?\b", " ", re.sub(r"\b(?:19|20)\d{2}[-/]\d{2}[-/]\d{2}\b", " ", cv)), flags=re.I)
    for mp in re.finditer(r"(?<![0-9.])(\d+(?:\.\d+)?)\s*(?:%|percent(?:age)?\b|pct\b)", mcnt, re.I):
        if float(mp.group(1)) < 100.0:
            sys.exit(f"{label} zero or partial percentage {mp.group(0)!r}: {cv_raw!r}")
    for mr in re.finditer(r"(?<![0-9])(?<!\d\.)(?=(\d+(?:\.\d+)?)\s*/\s*(\d+(?:\.\d+)?)(?![0-9]|\.\d))", mcnt):
        a, b = float(mr.group(1)), float(mr.group(2))
        if b <= 0 or a != b:
            sys.exit(f"{label} zero or partial count ratio {mr.group(1)}/{mr.group(2)}: {cv_raw!r}")
    for mo in _K36_OF_RE.finditer(mcnt):
        a_r, b_r = mo.group(1).lower(), mo.group(2).lower()
        a = _K36_WORD_NUMS[a_r] if a_r in _K36_WORD_NUMS else int(a_r)
        b = _K36_WORD_NUMS[b_r] if b_r in _K36_WORD_NUMS else int(b_r)
        if b <= 0 or a != b:
            sys.exit(f"{label} zero or partial 'of' ratio {mo.group(0)!r}: {cv_raw!r}")
    if re.search(
        r"(?i)(?<![A-Za-z0-9_])(?:pass(?:ed)?|succ(?:eeded|ess)?|ok|checked|synced|verified|run|running|executed|applied|found|jobs?|tests?|checks?|docs?|files?|runs?|suites?|cases?|specs?|migrations?|links?)\s*(?:[:=]|count\s*[:=]?)\s*(?:0|zero)(?![0-9A-Za-z])"
        r"|\b(?:0|zero)\s+(?:(?:jobs?|tests?|checks?|docs?|files?|runs?|suites?|cases?|specs?|migrations?|links?)\s+)?(?:passed|succeeded|verified|checked|synced|completed|passing|green|run|running|executed|applied|found)\b",
        mcnt,
    ):
        sys.exit(f"{label} zero-success count: {cv_raw!r}")
    if re.search(r"(?<![0-9])\.\d+\s*(?:%|percent(?:age)?\b|pct\b)", mcnt, re.I):
        sys.exit(f"{label} incomplete percentage token: {cv_raw!r}")
    if re.search(
        r"(?i)(?<![A-Za-z0-9_])(?:0+|zero)(?:\s+[A-Za-z][A-Za-z0-9-]*)?\s+(?:tests?|specs?|cases?)\b",
        mcnt,
    ) and re.search(
        r"(?i)(?<![A-Za-z0-9_])(?:running|ran|run|executed|executing|passed|passing|verified|checked|synced|completed|succeeded|applied|found|green)\b",
        mcnt,
    ):
        sys.exit(f"{label} zero-work count: {cv_raw!r}")
    if re.search(
        r"(?i)\b(?:0|zero)\b(?:\s+[A-Za-z][A-Za-z0-9-]*){1,6}\s+(?:ran|run|running|executed|passed|succeeded|verified|completed|applied|found)\b",
        mcnt,
    ):
        sys.exit(f"{label} zero-work count: {cv_raw!r}")
    if require_doc_evidence:
        required_paths = {
            "KRD-01": ('docs/refactoring/integration.md', 'docs/refactoring/storage-events.md', 'docs/deployment.md', 'docs/deployment.zh.md', 'docs/user-guide.md', 'docs/user-guide.zh.md'),
            "KRD-02": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-03": ('config/config.toml', 'config/config-review.toml', 'docs/refactoring/integration.md', 'docs/configuration.md', 'docs/configuration.zh.md', 'docs/deployment.md', 'docs/deployment.zh.md', 'README.md', 'README.zh.md'),
            "KRD-04": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-38": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-20": ('docs/deployment.md', 'docs/deployment.zh.md', 'docs/errors.md', 'docs/errors.en.md', 'docs/refactoring/vault.md'),
            "KRD-05": ('config/config.toml', 'config/config-review.toml', 'docs/configuration.md', 'docs/configuration.zh.md', 'docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-39": ('docs/refactoring/vault.md',),
            "KRD-23": ('docs/refactoring/integration.md', 'docs/deployment.md', 'docs/deployment.zh.md', 'README.md', 'README.zh.md'),
            "KRD-06": ('docs/deployment.md', 'docs/deployment.zh.md', 'README.md', 'README.zh.md'),
            "KRD-40": ('docs/deployment.md', 'docs/deployment.zh.md', 'README.md', 'README.zh.md'),
            "KRD-07": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-09": ('docs/configuration.md', 'docs/configuration.zh.md', 'docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-10": ('docs/deployment.md', 'docs/deployment.zh.md', 'docs/refactoring/integration.md', 'docs/refactoring/config.md', 'docs/user-guide.zh.md', 'docs/user-guide.md'),
            "KRD-55": ('docs/deployment.zh.md', 'docs/deployment.md'),
            "KRD-24": ('docs/refactoring/integration.md', 'docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-42": ('docs/refactoring/integration.md',),
            "KRD-26": ('docs/refactoring/integration.md', 'docs/deployment.md', 'docs/deployment.zh.md', 'docs/configuration.md', 'docs/configuration.zh.md', 'docs/user-guide.md', 'docs/user-guide.zh.md', 'docs/manual/monorepo-init.md', 'docs/manual/monorepo-init.zh.md', 'config/config.toml'),
            "KRD-56": ('docs/refactoring/integration.md', 'docs/user-guide.zh.md', 'docs/user-guide.md'),
            "KRD-31": ('docs/refactoring/integration.md',),
            "KRD-68": ('docs/configuration.md', 'docs/configuration.zh.md', 'docs/deployment.md', 'docs/deployment.zh.md', 'docs/refactoring/integration.md', 'config/config.toml', 'docs/user-guide.md', 'docs/user-guide.zh.md', 'docs/manual/monorepo-init.md', 'docs/manual/monorepo-init.zh.md'),
            "KRD-65": ('docs/configuration.md', 'docs/configuration.zh.md'),
            "KRD-61": ('docs/refactoring/integration.md',),
            "KRD-66": ('docs/configuration.md', 'docs/configuration.zh.md', 'docs/deployment.md', 'docs/deployment.zh.md', 'docs/refactoring/integration.md', 'config/config.toml', 'docs/user-guide.md', 'docs/user-guide.zh.md', 'docs/manual/monorepo-init.md', 'docs/manual/monorepo-init.zh.md'),
            "KRD-69": ('docs/configuration.md', 'docs/configuration.zh.md', 'docs/deployment.md', 'docs/deployment.zh.md', 'docs/refactoring/integration.md', 'config/config.toml', 'docs/user-guide.md', 'docs/user-guide.zh.md', 'docs/manual/monorepo-init.md', 'docs/manual/monorepo-init.zh.md'),
            "KRD-62": ('docs/refactoring/integration.md',),
            "KRD-67": ('docs/configuration.md', 'docs/configuration.zh.md', 'docs/deployment.md', 'docs/deployment.zh.md', 'docs/refactoring/integration.md', 'config/config.toml', 'docs/user-guide.md', 'docs/user-guide.zh.md', 'docs/manual/monorepo-init.md', 'docs/manual/monorepo-init.zh.md'),
            "KRD-63": ('docs/refactoring/integration.md',),
            "KRD-70": ('docs/configuration.md', 'docs/configuration.zh.md', 'docs/deployment.md', 'docs/deployment.zh.md', 'docs/refactoring/integration.md', 'config/config.toml', 'docs/user-guide.md', 'docs/user-guide.zh.md', 'docs/manual/monorepo-init.md', 'docs/manual/monorepo-init.zh.md'),
            "KRD-64": ('docs/configuration.md', 'docs/configuration.zh.md', 'docs/deployment.md', 'docs/deployment.zh.md', 'docs/user-guide.md', 'docs/user-guide.zh.md', 'docs/manual/monorepo-init.md', 'docs/manual/monorepo-init.zh.md'),
            "KRD-11": ('docs/deployment.md', 'docs/deployment.zh.md', 'docs/configuration.md', 'docs/configuration.zh.md'),
            "KRD-12": ('docs/configuration.md', 'docs/configuration.zh.md'),
            "KRD-14": ('config/config.toml', 'config/config-review.toml', 'docs/refactoring/integration.md', 'docs/configuration.md', 'docs/configuration.zh.md'),
            "KRD-15": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-41": ('docs/deployment.zh.md', 'docs/deployment.md'),
            "KRD-57": ('docs/deployment.zh.md', 'docs/deployment.md'),
            "KRD-58": ('docs/deployment.zh.md', 'docs/deployment.md'),
            "KRD-29": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-32": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-25": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-43": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-33": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-53": ('docs/deployment.md', 'docs/deployment.zh.md', 'docs/deploy-trunk.md', 'docs/deploy-trunk.en.md'),
            "KRD-54": ('docs/deployment.md', 'docs/deployment.zh.md', 'docs/deploy-trunk.md', 'docs/deploy-trunk.en.md', 'docker/README.md'),
            "KRD-60": ('docs/deploy-trunk.md', 'docs/deploy-trunk.en.md'),
            "KRD-27": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-34": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-52": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-59": ('docs/quick-start.md', 'docs/quick-start.zh.md', 'docs/recipes.md', 'docs/recipes.zh.md'),
            "KRD-19": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-44": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-28": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-45": ('docs/deployment.zh.md', 'docs/deployment.md'),
            "KRD-35": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-30": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-36": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/plan-status.md', 'docs/plan/README.md'),
            "KRD-71": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KRD-72": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KRD-73": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KRD-74": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KRD-75": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KRD-76": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KRD-77": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KRD-78": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KRD-16": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KRD-17": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/plan-status.md', 'docs/plan/README.md'),
        }
        evidence_id = card_id
        if evidence_id == "KRD-18":
            if raw_cell not in {"终态 3 文档闭合", "PASS (exit=0): 终态 3 文档闭合"}:
                sys.exit(f"{label} invalid terminal documentation")
        elif evidence_id not in required_paths:
            sys.exit(f"{label} missing documentation contract")
        else:
            prefix = "PASS (exit=0): "
            if not raw_cell.startswith(prefix):
                sys.exit(f"{label} requires positive documentation evidence")
            entries = raw_cell[len(prefix):].split("; ")
            submitted = [re.sub(r" (?:已交付|已更新)$", "", item) for item in entries]
        if evidence_id in required_paths:
            paths = required_paths[evidence_id]
            def missing_path(value):
                return next((path for path in paths if not re.search(r"(?<![A-Za-z0-9_./-])"+re.escape(path)+r"(?![A-Za-z0-9_./-])",value)), None)
            missing = missing_path(cv_raw)
            if missing:
                sys.exit(f"{label} requires {missing}")
            if sorted(submitted) != sorted(required_paths[evidence_id]):
                sys.exit(f"{label} expected each required document exactly once")
            unrelated = "docs/deployment.md" if "docs/deployment.md" not in paths else "docs/errors.md"
            if unrelated in paths:
                unrelated = "docs/quick-start.md"
            mutations = ["docs/plan/README.md", unrelated]
            mutations.extend("; ".join(p for p in paths if p != drop) for drop in paths)
            for negative in mutations:
                if missing_path("PASS (exit=0): " + negative) is None:
                    sys.exit(f"{label} accepted incomplete document evidence")

    if require_doc_evidence and not _K36_DOC_EV_RE.search(cv):
        sys.exit(f"{label} missing concrete doc/evidence marker: {cv_raw!r}")
    if require_cd_evidence and raw_cell not in _EXACT_CD_TEMPLATES and not _K36_CD_AFFIRM_RE.search(cv):
        sys.exit(f"{label} missing affirmative C/D disposition: {cv_raw!r}")

def _k36_strip_inline_code(ln):
    out = []
    i = 0
    L = len(ln)
    while i < L:
        if ln[i] == "\\" and i + 1 < L:
            i += 2
            continue
        if ln[i] == "`":
            bt = i
            while bt < L and ln[bt] == "`":
                bt += 1
            _, cend = _k36_find_close_bt(ln, bt, bt - i)
            if cend != -1:
                i = cend
                continue
            out.append(ln[i:bt])
            i = bt
            continue
        out.append(ln[i])
        i += 1
    return "".join(out)

def verify_mega2_producer_history(mega2_repo, m2_plan_base, krd36_sha, exp_pcommits=None):
    if not mega2_repo.is_dir():
        sys.exit(f"missing mega2 repo: {mega2_repo}")
    for nm, sv in (("mega2_plan_base", m2_plan_base), ("krd36_commit_sha", krd36_sha)):
        if re.fullmatch(r"[0-9a-f]{40}", sv) is None or sv == "0" * 40:
            sys.exit(f"invalid {nm}: {sv!r}")
    if m2_plan_base == krd36_sha:
        sys.exit("krd36_commit_sha must differ from mega2_plan_base")
    if subprocess.check_output(["libra", "rev-parse", "--no-pager", "--verify", m2_plan_base + "^{commit}"], cwd=str(mega2_repo), text=True).strip() != m2_plan_base:
        sys.exit(f"mega2_plan_base {m2_plan_base} unresolvable")
    if subprocess.check_output(["libra", "rev-parse", "--no-pager", "--verify", krd36_sha + "^{commit}"], cwd=str(mega2_repo), text=True).strip() != krd36_sha:
        sys.exit(f"krd36_commit_sha {krd36_sha} unresolvable")
    if subprocess.check_output(["libra", "merge-base", "--no-pager", m2_plan_base, krd36_sha], cwd=str(mega2_repo), text=True).strip() != m2_plan_base:
        sys.exit("mega2_plan_base is not an ancestor of krd36_commit_sha")
    revs = [ln.strip() for ln in subprocess.check_output(["libra", "rev-list", "--no-pager", "--reverse", f"{m2_plan_base}..{krd36_sha}"], cwd=str(mega2_repo), text=True).splitlines() if ln.strip()]
    if len(revs) != len(EXPECTED_MEGA2_FULL_ORDER) + 5 or revs[-1] != krd36_sha:
        sys.exit(f"mega2 {m2_plan_base}..{krd36_sha} commit count/tail mismatch: count={len(revs)} expected={len(EXPECTED_MEGA2_FULL_ORDER) + 5}")
    all_commits = {}
    found = {}
    for idx, csha in enumerate(revs):
        raw_log = subprocess.check_output(["libra", "log", "-n", "1", "--no-pager", "--pretty=raw", csha], cwd=str(mega2_repo), text=True)
        if "\n\n" not in raw_log:
            sys.exit(f"mega2 commit {csha} missing message body")
        header, msg_body = raw_log.split("\n\n", 1)
        parents = [ln.split()[1] for ln in header.splitlines() if ln.startswith("parent ") and len(ln.split()) == 2]
        want_parent = m2_plan_base if idx == 0 else revs[idx - 1]
        if parents != [want_parent]:
            sys.exit(f"mega2 commit {csha} parent mismatch: got={parents} want={[want_parent]}")
        if not re.search(r"(?m)^gpgsig \S", header):
            sys.exit(f"mega2 commit {csha} missing gpgsig")
        if not has_valid_final_sob(msg_body):
            sys.exit(f"mega2 commit {csha} missing valid final Signed-off-by trailer")
        body_lines = [ln[4:] if ln.startswith("    ") else "" for ln in msg_body.splitlines()] if msg_body.splitlines() and all(ln == "" or ln.startswith("    ") for ln in msg_body.splitlines()) else msg_body.splitlines()
        subj = next((ln.strip() for ln in body_lines if ln.strip()), "")
        hits = re.findall(r"(?<![A-Z0-9-])KRD-\d{2}(?![A-Z0-9-])", subj)
        split = EXPECTED_MEGA2_FULL_ORDER.index("KRD-04") + 1
        if idx == split:
            if want_parent != "860ed11ffe8582675432bf7231a5c2fd034bd02d" or subj != "docs(plan): freeze R63 paired readiness review":
                sys.exit("unexpected paired review landing")
            touched = subprocess.check_output(["libra", "diff", "--no-pager", "--name-only", want_parent, csha], cwd=str(mega2_repo), text=True).splitlines()
            if len(touched) != 3 or set(touched) != {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md", "docs/plan/README.md"}:
                sys.exit("mega2 paired review landing write set mismatch")
            continue
        offset = idx if idx < split else idx - 1
        latest = EXPECTED_MEGA2_FULL_ORDER.index("KRD-07") + 1
        if offset == latest:
            if want_parent != "5037dfe9ac7d026abd8f6ea3a69fa79dff47f3a4" or subj != "docs(plan): freeze R65 paired readiness review":
                sys.exit("unexpected R65 paired review landing")
            touched = subprocess.check_output(["libra", "diff", "--no-pager", "--name-only", want_parent, csha], cwd=str(mega2_repo), text=True).splitlines()
            if len(touched) != 3 or set(touched) != {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md", "docs/plan/README.md"}:
                sys.exit("mega2 R65 paired review landing write set mismatch")
            continue
        member = offset if offset < latest else offset - 1
        continuation = EXPECTED_MEGA2_FULL_ORDER.index("KRD-56") + 1
        if member == continuation:
            if want_parent != "a1c69d0e7546e086e050c28ffda2d4537c3ed687" or subj != "docs(plan): freeze R73 paired readiness review":
                sys.exit("unexpected R73 paired review landing")
            touched = subprocess.check_output(["libra", "diff", "--no-pager", "--name-only", want_parent, csha], cwd=str(mega2_repo), text=True).splitlines()
            if len(touched) != 3 or set(touched) != {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md", "docs/plan/README.md"}:
                sys.exit("mega2 R73 paired review landing write set mismatch")
            continue
        member = member if member < continuation else member - 1
        resume = EXPECTED_MEGA2_FULL_ORDER.index("KRD-30") + 1
        if resume <= member < resume + 2:
            previous = "d966006ba2c304617a1274a524e526138a6d4485"
            if member == resume:
                if csha != previous or want_parent != "24268b9462359b23b54ffcad8f73385c24f1b487" or subj != "docs(plan): freeze R75 paired readiness review":
                    sys.exit("unexpected R75 paired review landing")
            elif want_parent != previous or subj != "docs(plan): freeze R77 paired readiness review":
                sys.exit("unexpected R77 paired review landing")
            touched = subprocess.check_output(["libra", "diff", "--no-pager", "--name-only", want_parent, csha], cwd=str(mega2_repo), text=True).splitlines()
            if len(touched) != 3 or set(touched) != {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md", "docs/plan/README.md"}:
                sys.exit("unexpected post-repair governance write set")
            continue
        want_pid = EXPECTED_MEGA2_FULL_ORDER[member if member < resume else member - 2]
        if hits != [want_pid]:
            sys.exit(f"mega2 commit {csha} order/subject mismatch: want={[want_pid]} found={hits} ({subj!r})")
        if want_pid == "KRD-36":
            handoff_docs = {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md", "docs/plan/README.md"}
            handoff_diff = subprocess.check_output(["libra", "diff", "--no-pager", "--name-only", want_parent, csha], cwd=str(mega2_repo), text=True).splitlines()
            if len(handoff_diff) != 3 or set(handoff_diff) != handoff_docs:
                sys.exit("KRD-36 must only change the exact three plan documents")
        all_commits[want_pid] = csha
        if want_pid in EXPECTED_MEGA2_PRODUCERS:
            if exp_pcommits is not None and exp_pcommits.get(want_pid) != csha:
                sys.exit(f"mega2 producer {want_pid} commit mismatch: receipt={exp_pcommits.get(want_pid)} history={csha}")
            found[want_pid] = csha
    if len(set(found.values())) != len(EXPECTED_MEGA2_PRODUCER_ORDER) or found.get("KRD-36") != krd36_sha:
        sys.exit("mega2 producer history incomplete")
    k36_plan = subprocess.check_output(["libra", "show", "--no-pager", f"{krd36_sha}:docs/plan/plan-20261212-kubernetes-readiness.md"], cwd=str(mega2_repo), text=True)
    vis_lines = _k36_strip_unfenced_html_comments(k36_plan.splitlines())
    in_f = False
    fch, flen = "", 0
    cur_h2 = ""
    h2_task_cnt = 0
    h2_ev_cnt = 0
    ev_sub_cnt = 0
    cur_card = None
    card_lcs = {}
    in_ev_sub = False
    ev_sub_lines = []
    lc_line_re = re.compile(r"^[ ]{0,3}\*\*Lifecycle / Acceptance:\*\*[ \t]+`(pending|in-progress|blocked|done)`[ \t]+/[ \t]+`(空|locally-accepted|remote-pending|complete)`[ \t]*$")
    for ln in vis_lines:
        if not in_f:
            fo = _k36_is_fence_open(ln)
            if fo:
                in_f = True
                fch, flen = fo
                if in_ev_sub:
                    ev_sub_lines.append((True, ln))
                continue
        else:
            if in_ev_sub:
                ev_sub_lines.append((True, ln))
            if _k36_is_fence_close(ln, fch, flen):
                in_f = False
                fch, flen = "", 0
            continue
        if _K36_BAD_HTML_TAG_RE.search(_k36_strip_inline_code(ln)):
            sys.exit(f"forbidden raw HTML container tag in mega2 plan at {krd36_sha}: {ln}")
        if re.match(r"^[ ]{0,3}##[ \t]+", ln):
            cur_card = None
            in_ev_sub = False
            cur_h2 = re.sub(r"[ \t]+#+$", "", ln.strip())
            if re.fullmatch(r"##[ \t]+任务卡", cur_h2):
                h2_task_cnt += 1
            elif re.fullmatch(r"##[ \t]+实施证据汇总", cur_h2):
                h2_ev_cnt += 1
            continue
        if re.fullmatch(r"[ ]{0,3}###[ \t]+任务卡推进证据表(?:[ \t]+#+)?[ \t]*", ln):
            ev_sub_cnt += 1
            if not re.fullmatch(r"##[ \t]+实施证据汇总", cur_h2):
                sys.exit(f"evidence subsection outside ## 实施证据汇总: {cur_h2!r}")
            in_ev_sub = True
            cur_card = None
            continue
        m_card = re.match(r"^[ ]{0,3}###[ \t]+Task[ \t]+(KRD-\d{2})(?::|\b)", ln)
        if m_card:
            cid_h = m_card.group(1)
            if not re.fullmatch(r"##[ \t]+任务卡", cur_h2):
                sys.exit(f"card heading {cid_h} outside ## 任务卡: {cur_h2!r}")
            if cid_h in card_lcs:
                sys.exit(f"duplicate task card heading {cid_h} at {krd36_sha}")
            card_lcs[cid_h] = []
            cur_card = cid_h
            in_ev_sub = False
            continue
        if re.match(r"^[ ]{0,3}#{1,3}[ \t]+", ln):
            cur_card = None
            in_ev_sub = False
            continue
        if cur_card is not None and "**Lifecycle / Acceptance:**" in _k36_strip_inline_code(ln):
            mlc = lc_line_re.fullmatch(ln)
            if not mlc:
                sys.exit(f"malformed Lifecycle / Acceptance in {cur_card} at {krd36_sha}: {ln!r}")
            card_lcs[cur_card].append(f"{mlc.group(1)} / {mlc.group(2)}")
        if in_ev_sub:
            ev_sub_lines.append((False, ln))
    if h2_task_cnt != 1 or h2_ev_cnt != 1 or ev_sub_cnt != 1:
        sys.exit(f"KRD-36 section/heading uniqueness failed: task_h2={h2_task_cnt} ev_h2={h2_ev_cnt} ev_sub={ev_sub_cnt}")
    if set(card_lcs.keys()) != _K36_ALL_78_IDS:
        sys.exit(f"mega2 card heading set mismatch at {krd36_sha}: missing={sorted(_K36_ALL_78_IDS - set(card_lcs))} extra={sorted(set(card_lcs) - _K36_ALL_78_IDS)}")
    for cid_chk in sorted(_K36_ALL_78_IDS):
        if len(card_lcs[cid_chk]) != 1:
            sys.exit(f"card {cid_chk} must declare exact 1 visible Lifecycle / Acceptance line at {krd36_sha}, found {len(card_lcs[cid_chk])}")
    ev_tbls = []
    cur_tbl = []
    for fenced, ln in ev_sub_lines:
        if fenced:
            if cur_tbl:
                ev_tbls.append(cur_tbl)
                cur_tbl = []
            continue
        if re.match(r"^[ ]{4,}", ln) and "|" in ln:
            sys.exit(f"4-space indented fake table row in KRD-36 evidence table: {ln}")
        if re.match(r"^[ ]{0,3}\|.*\|[ \t]*$", ln):
            cur_tbl.append(ln)
        else:
            if cur_tbl:
                ev_tbls.append(cur_tbl)
                cur_tbl = []
            if "|" in ln and ln.strip() and not ln.lstrip().startswith(">"):
                sys.exit(f"pipe-omitted or malformed table row in KRD-36 evidence table: {ln}")
    if cur_tbl:
        ev_tbls.append(cur_tbl)
    if len(ev_tbls) != 1 or len(ev_tbls[0]) < 3:
        sys.exit(f"expected exact 1 unfenced KRD-36 evidence table at {krd36_sha}, found {len(ev_tbls)}")
    hdr_cells = [c.strip() for c in ev_tbls[0][0].strip().strip("|").split("|")]
    sep_cells = [c.strip() for c in ev_tbls[0][1].strip().strip("|").split("|")]
    if hdr_cells != _K36_EV_HDR:
        sys.exit(f"malformed KRD-36 evidence table header at {krd36_sha}: {hdr_cells}")
    if len(sep_cells) != 7 or not all(re.fullmatch(r":?-+:?", c) for c in sep_cells):
        sys.exit(f"malformed KRD-36 evidence table separator at {krd36_sha}: {ev_tbls[0][1]}")
    seen_rows = {}
    for rln in ev_tbls[0][2:]:
        cells = [c.strip() for c in rln.strip().strip("|").split("|")]
        if len(cells) != 7:
            sys.exit(f"malformed evidence table row at {krd36_sha}: {rln}")
        cid_raw = cells[0]
        cid_norm = re.sub(r"[`*_~]+", "", unicodedata.normalize("NFKC", cid_raw)).strip()
        if re.fullmatch(r"KRD-\d{2}", cid_norm) is None or cid_raw != f"`{cid_norm}`":
            sys.exit(f"malformed or non-canonical task ID cell in evidence table at {krd36_sha}: {cid_raw!r}")
        if cid_norm in seen_rows:
            sys.exit(f"duplicate task row {cid_norm} in evidence table at {krd36_sha}")
        seen_rows[cid_norm] = cells
    if set(seen_rows.keys()) != _K36_ALL_78_IDS:
        sys.exit(f"evidence table row set mismatch at {krd36_sha}: missing={sorted(_K36_ALL_78_IDS - set(seen_rows))} extra={sorted(set(seen_rows) - _K36_ALL_78_IDS)}")
    for dcid in sorted(_K36_DOWNSTREAM_IDS):
        want_dl = card_lcs[dcid][0]
        got_dl = " ".join(seen_rows[dcid][1].replace("`", "").split())
        if want_dl != "pending / 空" or got_dl != "pending / 空":
            sys.exit(f"downstream card {dcid} at {krd36_sha} must remain pending / 空: head={want_dl!r} row={got_dl!r}")
    pred_shas = set()
    for pcid in EXPECTED_MEGA2_FULL_ORDER:
        prow = seen_rows[pcid]
        want_lc = card_lcs[pcid][0]
        got_lc = " ".join(prow[1].replace("`", "").split())
        if got_lc != want_lc:
            sys.exit(f"{pcid} evidence lifecycle mismatch vs card header at {krd36_sha}: {got_lc!r} != {want_lc!r}")
        if pcid == "KRD-36":
            if want_lc != "in-progress / locally-accepted":
                sys.exit(f"KRD-36 at {krd36_sha} not locally-accepted: {want_lc!r}")
            if prow[2].strip() != "`self-commit`":
                sys.exit(f"KRD-36 SHA cell at {krd36_sha} must be exact canonical '`self-commit`' (resolved via DEP-KRD-05 krd36_commit_sha): {prow[2]!r}")
        else:
            if want_lc != "in-progress / locally-accepted":
                sys.exit(f"predecessor {pcid} at {krd36_sha} not accepted: {want_lc!r}")
            sha_p = " ".join(prow[2].replace("`", "").split())
            want_sha = all_commits[pcid]
            if sha_p != want_sha:
                sys.exit(f"predecessor {pcid} SHA mismatch vs commit {want_sha} at {krd36_sha}: {prow[2]!r}")
            pred_shas.add(want_sha)
        _k36_validate_ver(prow[3], f"{pcid}@{krd36_sha[:8]}")
        _k36_validate_er05(prow[4], f"{pcid}@{krd36_sha[:8]}")
        _k36_check_er06_cd(
            prow[5],
            f"{pcid} ER-06@{krd36_sha[:8]}",
            allow_na=(pcid in _K36_NA_ALLOWED_ER06_IDS),
            require_doc_evidence=(pcid not in _K36_NA_ALLOWED_ER06_IDS),
        )
        for mutation in (("`N/A`", "PASS (exit=0): docs/plan/README.md") if pcid == "KRD-39" else ()):
            bogus = list(prow)
            bogus[5] = mutation
            try:
                _k36_check_er06_cd(bogus[5], f"{pcid} ER-06 mutation", allow_na=(pcid in _K36_NA_ALLOWED_ER06_IDS), require_doc_evidence=(pcid not in _K36_NA_ALLOWED_ER06_IDS))
            except SystemExit as exc:
                if "KRD-39 ER-06 mutation" not in str(exc):
                    raise
            else:
                sys.exit("KRD-39 missing docs accepted")
        _k36_check_er06_cd(
            prow[6],
            f"{pcid} C/D@{krd36_sha[:8]}",
            allow_na=False,
            require_doc_evidence=False,
            require_cd_evidence=True,
        )
    return found

AUDIT_SOURCES = {'KRD-71': ['KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36'], 'KRD-72': ['KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36'], 'KRD-73': ['KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36'], 'KRD-74': ['KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36'], 'KRD-75': ['KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-32', 'KRD-32', 'KRD-36', 'KRD-36'], 'KRD-76': ['KRD-03', 'KRD-14', 'KRD-05', 'KRD-09', 'KRD-10', 'KRD-10', 'KRD-67', 'KRD-11', 'KRD-62', 'KRD-01', 'KRD-01', 'KRD-40', 'KRD-07', 'KRD-01', 'KRD-06', 'KRD-11', 'KRD-06', 'KRD-04', 'KRD-20', 'KRD-08'], 'KRD-77': ['KRD-11', 'KRD-29', 'KRD-32', 'KRD-25', 'KRD-33', 'KRD-43', 'KRD-47', 'KRD-54', 'KRD-57', 'KRD-53', 'KRD-58', 'KRD-27', 'KRD-34', 'KRD-46', 'KRD-19', 'KRD-28', 'KRD-35', 'KRD-30', 'KRD-36', 'KRD-57'], 'KRD-78': ['KRD-13', 'KRD-12', 'KRD-22', 'KRD-26', 'KRD-67', 'KRD-55', 'KRD-70', 'KRD-64', 'KRD-20', 'KRD-06', 'KRD-11', 'KRD-54', 'KRD-10'], 'KRD-16': ['KRD-76', 'KRD-77', 'KRD-78', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-32', 'KRD-32']}
def verify_handoff_row(tested, signed, *later):
    def fields(text):
        summary=text.split("\n## 实施证据汇总\n")
        if len(summary)!=2:
            sys.exit("ambiguous producer evidence")
        rows=[l for l in summary[1].split("\n## Review log\n",1)[0].splitlines() if l.startswith("| `KRD-36` |")]
        if len(rows)!=1:
            sys.exit("wrong producer row count")
        cols=[c.strip() for c in rows[0].split("|")]
        if len(cols)!=9 or cols[0] or cols[-1] or cols[2]!="`in-progress` / `locally-accepted`":
            sys.exit("wrong producer row state")
        return cols
    original=fields(signed)
    if original[3:5]!=["`self-commit`","PASS (exit=0): checks 5/5"]:
        sys.exit("wrong pre-publication handoff")
    expected=original.copy()
    expected[3:5]=["`"+tested+"`","PASS (exit=0): checks 6/6; AC_OK"]
    for text in later:
        card=text.split("\n### Task "+"KRD-36:")
        if len(card)!=2 or fields(text)!=expected:
            sys.exit("missing or changed KRD-36 handoff evidence")
        body=card[1].split("\n### Task ",1)[0]
        if len(re.findall(r"^- \[[xX]\] ",body,re.M))!=26 or "- [ ]" in body:
            sys.exit("incomplete KRD-36 after handoff")


def verify_signed_audits(workspace,tested,tip):
    def read(*args):
        return subprocess.check_output(["libra","--no-pager",*args],cwd=workspace,text=True)
    p="docs/plan/plan-20261212-kubernetes-readiness.md"
    final=read("show",tip+":"+p)
    sealed={}
    commits=read("rev-list","--reverse",tested+".."+tip).splitlines()
    if len(commits)!=len(AUDIT_SOURCES) or commits[-1]!=tip:
        sys.exit("wrong audit count")
    verify_handoff_row(tested,read("show",tested+":"+p),read("show",commits[0]+":"+p),final)
    for key,revision in zip(AUDIT_SOURCES,commits,strict=True):
        proposed=final
        if key=="KRD-16":
            field="| `KRD-16` | `in-progress` / `locally-accepted` | `self` |"
            if revision!=tip or final.count(field)!=1:
                sys.exit("missing terminal self reference")
            proposed=final.replace(field,field.replace("`self`","`"+tip+"`"))
        sealed[key]=audit_evidence(read("show",revision+":"+p),proposed,key,revision,AUDIT_SOURCES[key])
    mark="\n### `KRD-16` 7 表面发版前书面兼容审计表\n"
    if final.count(mark)!=1:
        sys.exit("expected one release audit")
    rows=final.split(mark)[1].split("\n## Review log\n")[0].strip().removesuffix("\n\n---").splitlines()
    if len(rows)!=9 or rows[:2]!=["| 兼容表面 | 核查结论 | 实测证据 |","|---|---|---|"]:
        sys.exit("invalid KRD-16 header")
    for sid,key,row in zip("①②③④⑤⑥⑦",["KRD-76"]*4+["KRD-77","KRD-78","KRD-16"],rows[2:],strict=True):
        count=len(AUDIT_SOURCES[key])
        tail=f" | PASS | PASS (exit=0): {key}; checks {count}/{count}; sha256:{sealed[key]} |"
        if not row.endswith(tail) or not re.fullmatch(r"\| "+sid+r" [^|]+",row[:-len(tail)]):
            sys.exit("wrong release surface or digest: "+sid)
    if read("status","--short").strip() or read("rev-parse","HEAD").strip()!=tip:
        sys.exit("producer snapshot changed")


def verified_producer_tip(root, tested, *, staged_release=False):
    def vcs(*args):
        return subprocess.check_output(["libra", "--no-pager", *args], cwd=root, text=True)
    tip = vcs("rev-parse", "HEAD").strip()
    if not staged_release and vcs("status", "--short").strip():
        sys.exit("mega2 worktree must be clean for paired validation")
    chain = vcs("rev-list", "--reverse", tested + ".." + tip).splitlines()
    expected = [f"KRD-{n}" for n in range(71, 79)] + ["KRD-16"]
    if len(chain) != len(expected) or chain[-1] != tip:
        sys.exit("only approved audits may follow KRD-36")
    parent = tested
    for current, label in zip(chain, expected, strict=True):
        head, sep, body = vcs("log", "-n", "1", "--pretty=raw", current).partition("\n\n")
        if not sep or re.findall(r"(?m)^parent (\S+)$", head) != [parent]:
            sys.exit("invalid audit parent")
        if not re.search(r"(?m)^gpgsig \S", head) or not has_valid_final_sob(body):
            sys.exit("missing audit signature or DCO")
        if not body.strip() or re.findall(r"(?<![A-Z0-9-])KRD-\d{2}(?![A-Z0-9-])", body.strip().splitlines()[0]) != [label]:
            sys.exit("invalid audit subject")
        files = vcs("diff", "--name-only", parent, current).splitlines()
        if len(files) != 3 or set(files) != {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/README.md", "docs/plan/plan-status.md"}:
            sys.exit("audit must change exactly three plan documents")
        parent = current
    if vcs("rev-parse", "HEAD").strip() != tip:
        sys.exit("mega2 HEAD changed")
    return tip

def producer_anchor(integration, digest):
    if os.environ.get("KRD36_COMMIT_SHA") != integration["krd36_commit_sha"]:
        sys.exit("producer revision mismatch")
    expected = os.environ.get("DEP_KRD_05_SHA256")
    if not expected or expected != digest:
        sys.exit("producer receipt digest mismatch")
    if integration["run_id"] != os.environ.get("KRD36_RUN_ID"):
        sys.exit("producer run mismatch")
    if integration["mega2_image_id"] != os.environ.get("KRD32_IMAGE_ID"):
        sys.exit("producer image mismatch")

def load_and_verify_dep_krd_05_handoff(root, exp_bundle_sha, exp_pbase, exp_cbase, exp_imgs, exp_krd05_sha):
    krd05_p = outside_file_raw(os.environ.get("DEP_KRD_05_HANDOFF_FILE", ""), "DEP_KRD_05_HANDOFF_FILE", root)
    data = exact_handoff(krd05_p.read_bytes(), "dep_krd_05_sha256")
    if not isinstance(data, dict) or data.get("handoff_id") != "DEP-KRD-05":
        sys.exit("DEP_KRD_05_HANDOFF_FILE handoff_id mismatch")
    run_id = data.get("run_id")
    if not isinstance(run_id, str) or re.fullmatch(r"[A-Za-z0-9._-]{8,128}", run_id) is None:
        sys.exit(f"DEP_KRD_05_HANDOFF_FILE invalid run_id: {run_id!r}")
    bsha_file = data.get("dep_kui_05_bundle_sha256")
    if not isinstance(bsha_file, str) or re.fullmatch(r"[0-9a-f]{64}", bsha_file) is None or bsha_file != exp_bundle_sha:
        sys.exit("DEP_KRD_05_HANDOFF_FILE dep_kui_05_bundle_sha256 mismatch vs DEP_KUI_05_HANDOFF_FILE")
    pb_file = data.get("megaui_plan_base")
    cb_file = data.get("megaui_compose_base_sha")
    if pb_file != exp_pbase or cb_file != exp_cbase:
        sys.exit("DEP_KRD_05_HANDOFF_FILE megaui commit base mismatch")
    m2_pb = data.get("mega2_plan_base")
    k36_sha = data.get("krd36_commit_sha")
    if not isinstance(m2_pb, str) or not isinstance(k36_sha, str) or re.fullmatch(r"[0-9a-f]{40}", m2_pb) is None or re.fullmatch(r"[0-9a-f]{40}", k36_sha) is None or m2_pb == "0" * 40 or k36_sha == "0" * 40 or m2_pb == k36_sha:
        sys.exit("DEP_KRD_05_HANDOFF_FILE invalid mega2_plan_base / krd36_commit_sha")
    m2_img_id = data.get("mega2_image_id")
    if not isinstance(m2_img_id, str) or re.fullmatch(r"sha256:[0-9a-f]{64}", m2_img_id) is None:
        sys.exit(f"DEP_KRD_05_HANDOFF_FILE invalid mega2_image_id: {m2_img_id!r}")
    imgs_file = data.get("images")
    if not isinstance(imgs_file, dict) or imgs_file != exp_imgs or len(set(imgs_file.values())) != 3:
        sys.exit("DEP_KRD_05_HANDOFF_FILE images mismatch vs handoff table")
    pcommits_file = data.get("mega2_producer_commits")
    if not isinstance(pcommits_file, dict) or set(pcommits_file) != EXPECTED_MEGA2_PRODUCERS:
        sys.exit("DEP_KRD_05_HANDOFF_FILE mega2_producer_commits missing producer IDs")
    seen_m2 = set()
    for pid, csha in pcommits_file.items():
        if not isinstance(csha, str) or re.fullmatch(r"[0-9a-f]{40}", csha) is None or csha == "0" * 40 or csha == m2_pb or csha in seen_m2:
            sys.exit(f"DEP_KRD_05_HANDOFF_FILE invalid/duplicate producer commit for {pid}: {csha!r}")
        seen_m2.add(csha)
    if pcommits_file.get("KRD-36") != k36_sha:
        sys.exit("DEP_KRD_05_HANDOFF_FILE mega2_producer_commits['KRD-36'] != krd36_commit_sha")
    checks_file = data.get("checks")
    req_checks = {"ver2_stack_and_env_ok", "ver3_authz_401_ok", "ver4_authz_deny_200_ok", "ver5_ws_reject_ok"}
    if not isinstance(checks_file, dict) or set(checks_file) != req_checks or any(checks_file[k] is not True for k in req_checks):
        sys.exit(f"DEP_KRD_05_HANDOFF_FILE incomplete integration checks: {checks_file!r}")
    if data.get("krd36_locally_accepted") is not True:
        sys.exit("DEP_KRD_05_HANDOFF_FILE krd36_locally_accepted must be strictly True")
    core_krd05 = {
        "handoff_id": "DEP-KRD-05",
        "run_id": run_id,
        "dep_kui_05_bundle_sha256": bsha_file,
        "megaui_plan_base": pb_file,
        "megaui_compose_base_sha": cb_file,
        "mega2_plan_base": m2_pb,
        "krd36_commit_sha": k36_sha,
        "mega2_producer_commits": {pid: pcommits_file[pid] for pid in sorted(pcommits_file)},
        "mega2_image_id": m2_img_id,
        "images": imgs_file,
        "checks": {k: True for k in sorted(req_checks)},
        "krd36_locally_accepted": True,
    }
    want_krd05_sha = hashlib.sha256(json.dumps(core_krd05, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()
    if str(data.get("dep_krd_05_sha256", "")).strip() != want_krd05_sha:
        sys.exit("DEP_KRD_05_HANDOFF_FILE dep_krd_05_sha256 digest invalid")
    if want_krd05_sha != exp_krd05_sha:
        sys.exit("DEP_KRD_05_HANDOFF_SHA256 mismatch vs staged handoff table")
    producer_anchor(data, exp_krd05_sha)
    mega2_repo = Path(os.environ.get("MEGA2_REPO_DIR", str(root.parent / "mega2"))).resolve()
    verify_mega2_producer_history(mega2_repo, m2_pb, k36_sha, pcommits_file)
    if mega2_repo != (root.parent / "mega2").resolve():
        sys.exit("handoff and E2E must use the same sibling mega2")
    paired_tip = verified_producer_tip(mega2_repo, k36_sha)
    verify_signed_audits(mega2_repo,k36_sha,paired_tip)
    return data

handoff_data, pbase, h_bsha, h_imgs, h_pcommits, bundle_sha = load_and_verify_dep_kui_05_handoff(repo_root)
if pbase != plan_base:
    fail(f"DEP_KUI_05_HANDOFF_FILE megaui_plan_base {pbase} != PLAN_BASE {plan_base}")
if h_bsha != sha:
    fail(f"DEP_KUI_05_HANDOFF_FILE megaui_compose_base_sha {h_bsha} != {sha}")
expected_images = {
    "megaui": values["MEGAUI_IMAGE"],
    "megaui-collab": values["MEGAUI_COLLAB_IMAGE"],
    "megaui-db-init": values["MEGAUI_DB_INIT_IMAGE"],
}
if h_imgs != expected_images:
    fail("DEP_KUI_05_HANDOFF_FILE images mismatch vs handoff table")
expected_prereq_commits = {pid: ev_rows[pid][2].strip("`").strip() for pid in prereq_ids}
if h_pcommits != expected_prereq_commits:
    fail("DEP_KUI_05_HANDOFF_FILE prereq_commits mismatch vs evidence table")
verify_megaui_prereq_history(repo_root, plan_base, sha, expected_prereq_commits, str(handoff_data.get("governance_commit", "")).strip())
head_sha = subprocess.check_output(["libra", "rev-parse", "--no-pager", "--verify", "HEAD^{commit}"], cwd=str(repo_root), text=True).strip()
def verified_review_tail(workspace, candidate, chain):
    if candidate != "082bcf77e34a6ff4aa4125bdc03ff3d3a975a49e" or len(chain) < 3:
        sys.exit("missing signed R77 continuation of the sealed KUI-40 candidate")
    def read(*args):
        return subprocess.check_output(["libra", "--no-pager", *args], cwd=str(workspace), text=True)
    parent = candidate
    documents = {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md", "docs/plan/README.md"}
    for revision, subject, files in (
        (chain[0], "docs(plan): freeze R77 paired readiness review", documents),
        (chain[1], "docs(plan): synchronize R77 long plan index", {"docs/plan/plan-long.md"}),
        (chain[2], "docs(plan): KUI-38 audit storage and mail compatibility", documents),
    ):
        raw = read("log", "-n", "1", "--pretty=raw", revision)
        header, separator, body = raw.partition("\n\n")
        if not separator or re.findall(r"(?m)^parent (\S+)$", header) != [parent]:
            sys.exit("invalid R77 post-compose parent")
        if not re.search(r"(?m)^gpgsig \S", header) or not has_valid_final_sob(body):
            sys.exit("invalid R77 post-compose signature or DCO")
        if not body.strip() or body.strip().splitlines()[0] != subject:
            sys.exit("invalid R77 post-compose subject")
        changed = read("diff", "--name-only", parent, revision).splitlines()
        if len(changed) != len(files) or set(changed) != files:
            sys.exit("invalid R77 post-compose write set")
        parent = revision
    return parent, chain[3:]

post_revs = [ln.strip() for ln in subprocess.check_output(["libra", "rev-list", "--no-pager", "--reverse", f"{sha}..HEAD"], cwd=str(repo_root), text=True).splitlines() if ln.strip()]
def verify_entry_commits(workspace, candidate, chain):
    if candidate != "082bcf77e34a6ff4aa4125bdc03ff3d3a975a49e" or len(chain) < 2:
        sys.exit("missing signed R77 continuation of the sealed KUI-40 candidate")
    def read(*args):
        return subprocess.check_output(["libra", "--no-pager", *args], cwd=str(workspace), text=True)
    parent = candidate
    documents = {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md", "docs/plan/README.md"}
    for revision, subject, files in (
        (chain[0], "docs(plan): freeze R77 paired readiness review", documents),
        (chain[1], "docs(plan): synchronize R77 long plan index", {"docs/plan/plan-long.md"}),
    ):
        raw = read("log", "-n", "1", "--pretty=raw", revision)
        header, separator, body = raw.partition("\n\n")
        if not separator or re.findall(r"(?m)^parent (\S+)$", header) != [parent]:
            sys.exit("invalid R77 post-compose parent")
        if not re.search(r"(?m)^gpgsig \S", header) or not has_valid_final_sob(body):
            sys.exit("invalid R77 post-compose signature or DCO")
        if not body.strip() or body.strip().splitlines()[0] != subject:
            sys.exit("invalid R77 post-compose subject")
        changed = read("diff", "--name-only", parent, revision).splitlines()
        if len(changed) != len(files) or set(changed) != files:
            sys.exit("invalid R77 post-compose write set")
        parent = revision
    return parent, chain[2:]

if admit:
    last,remaining=verify_entry_commits(repo_root,sha,post_revs)
    if last!=head_sha or remaining:
        fail("admission requires both governance commits only")
    load_and_verify_dep_krd_05_handoff(repo_root,bundle_sha,plan_base,sha,expected_images,values["DEP_KRD_05_HANDOFF_SHA256"])
    print("KUI-38 entry: OK")
    sys.exit(0)
review_tip, post_revs = verified_review_tail(repo_root, sha, post_revs)
if ev_rows["KUI-38"][2].strip("`").strip() != review_tip:
    sys.exit("KUI-38 commit mismatch")
if head_sha == review_tip:
    if post_revs:
        fail(f"unexpected commits between {review_tip} and HEAD: {post_revs}")
else:
    if len(post_revs) != 1 or post_revs[0] != head_sha:
        fail(f"KUI-12 post-review history {review_tip}..HEAD must have exact 1 commit or empty: {post_revs}")
    raw_p = subprocess.check_output(["libra", "log", "-n", "1", "--no-pager", "--pretty=raw", post_revs[0]], cwd=str(repo_root), text=True)
    if "\n\n" not in raw_p:
        fail("KUI-12 post-compose commit missing body")
    phdr, pbody = raw_p.split("\n\n", 1)
    pparents = [ln.split()[1] for ln in phdr.splitlines() if ln.startswith("parent ") and len(ln.split()) == 2]
    if pparents != [review_tip] or (not re.search(r"(?m)^gpgsig \S", phdr)) or (not has_valid_final_sob(pbody)):
        fail(f"KUI-12 post-compose commit {post_revs[0]} failed linear/signature check")
    pbl = [ln[4:] if ln.startswith("    ") else "" for ln in pbody.splitlines()] if pbody.splitlines() and all(ln == "" or ln.startswith("    ") for ln in pbody.splitlines()) else pbody.splitlines()
    psubj = next((ln.strip() for ln in pbl if ln.strip()), "")
    phits = re.findall(r"(?<![A-Z0-9-])KUI-\d{2}(?![A-Z0-9-])", psubj)
    if phits != ["KUI-12"]:
        fail(f"KUI-12 post-compose commit subject mismatch: {psubj!r}")
    docs_set = {"docs/plan/README.md", "docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md"}
    ptouched = [n.strip() for n in subprocess.check_output(["libra", "diff", "--no-pager", "--name-only", review_tip, post_revs[0]], cwd=str(repo_root), text=True).splitlines() if n.strip()]
    if set(ptouched) != docs_set:
        fail(f"KUI-12 post-compose commit must touch exact 3 plan docs: {ptouched}")
load_and_verify_dep_krd_05_handoff(repo_root, bundle_sha, plan_base, sha, expected_images, values["DEP_KRD_05_HANDOFF_SHA256"])

origin38=subprocess.check_output(["libra","--no-pager","show",review_tip+":docs/plan/plan-20261212-kubernetes-readiness.md"],text=True)
bind_storage_audit(origin38,"\n".join(raw_lines),review_tip)
if before_e2e and head_sha != review_tip:
    fail("preflight must immediately follow KUI-38")
print("KUI-12 preflight: OK" if before_e2e else "KUI-12 evidence: OK")
PY
```
- [ ] `test "$(libra diff --no-pager --cached --name-only | sort | tr '\n' ' ' | sed 's/ $//')" = "docs/plan/README.md docs/plan/plan-20261212-kubernetes-readiness.md docs/plan/plan-status.md"`

- [ ] 在下述 preflight 通过后独占两仓，固定 `../mega2` 为已核验的干净 KRD-16。E2E 前后以 preflight 比对两仓 HEAD 及 index tree 一致。联调前后均要求 megaui 工作树恰好只有三份计划修改且全已暂存，mega2 干净。独占两仓，联调中禁止切换版本、编辑源文件或用缓存镜像替代。确认专属冷 Docker 上下文中无 `mega2:local`，从 megaui 根执行 `RN45_UP_TIMEOUT=5400 bash scripts/e2e-live-stack.sh apps/web/tests/e2e/workspace-docs-inline-format.spec.ts`，须真实构建并启动四个服务且用例通过，核对脚本退出后无自有残留。禁止使用桩命令。

- [ ] 表面 ② 对 `packages/database/src/migrate-locked.ts` 及本地传递导入逐项查阅实际运行时导入（含动态导入），与 `packages/database/package.json` 的 dependencies 对照登记，仅 `pg` 与 `drizzle-orm` 及其子路径可作为外部运行时直接依赖，排除 Node 内置模块与纯类型导入。
- [ ] 表面 ⑤ `CI=true pnpm vitest run apps/web/tests/contract/notifications-email-pg.spec.ts --reporter=verbose`，从 KUI-35 已落地的同指纹阻断合约中分别核对 HTTP 状态码和 JSON code 断言，缺用例或跳过即失败。

**Inherited ER-04 Gates (logged in 实施证据汇总，不计入 VER 数）：**
- `pnpm turbo run typecheck`
- `pnpm turbo run lint`
- `pnpm turbo run build`
- `CI=true pnpm vitest run --reporter=verbose`（CMD-05；隔离 PG 模板忽略 `DATABASE_URL`）
- `bash scripts/check-docs-links.sh`
- `bash scripts/check-env-comments.sh`
- `bash scripts/check-public-assets.sh`
- `bash scripts/check-brand-residue.sh`
- `bash scripts/check-env-placeholders.sh env.example .env.test.example`
- `bash scripts/check-secret-keys.sh`（默认 surfaces）

**Dependencies:** `KUI-38`、`DEP-KUI-05`、`DEP-KUI-04`

**Deliverables:** `docs/plan/plan-20261212-kubernetes-readiness.md`（7 表面审计结论与 `patch` 判定）、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Implementation write set:** `docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** docs/plan/plan-20261212-kubernetes-readiness.md, docs/plan/plan-status.md, docs/plan/README.md

**Docs and compatibility impact:** 书面记录 7 表面审核事实并确认无需 `minor`/`major`；不修改业务文档或代码。

**Rollback mode:** `revert`

**Migration and rollback:** Inherited

**Security and privacy:** 复核 `scripts/check-secret-keys.sh` 与 `scripts/check-env-placeholders.sh` 全过。

**Performance budget:** 冷上下文中含本地 Rust 编译的 Compose 构建与就绪阶段限 5400 秒，超时判失败。

**Estimated scope:** `S`（0 个生产落点，0 个生产文件；纯 `no-code` 兼容审计）

**Version increment:** `N/A`

**Release boundary:** `no-release`

**Full-suite trigger:** `T-5: 发版前独立兼容审计显式要求执行全量 CMD-05`

**C/D coverage from:** `../mega2` `KRD-17`

**Granularity:** `type=audit; axis=发布前七表面合并与 patch 判定; recovery=revert; complete=yes; self-contained=yes; AC=19/20; VER=5/20; landing=0; prod-files=0; scope=S; deps=KUI-38,DEP-KUI-05,DEP-KUI-04; writeset=序列化于 KUI-38; release=no-release; split-from=N/A; exception=N/A`

---

### Task KUI-13: `REL-KUI-01` 协调发布开启推送与 `ci.yml` 绿灯冻结

> 准入受 R77 配对复审与新候选重放约束，原缺失文档联调失败的运行记录不得复用。

**Task type:** `release`

**Lifecycle / Acceptance:** `pending` / `空`

**Description:** 由 `ER-12` 单一发布者在 `KUI-12` 与 `DEP-KUI-04` 就绪后开启 `REL-KUI-01` 协调发布阶段，与 `../mega2` `KRD-17` 配对。本卡终止 38 张不推送窗口成员（`KUI-01..12,15..40`）的不推送状态，在最终树完成继承门复核后，将这些成员记为 `in-progress / locally-accepted`，保留 `KUI-14` 为 `pending / 空`。完成精确签名提交后推送 `megaui` `origin/main`，按 exact repo/workflow/event/branch/SHA/run/attempt/job 取得 `ci.yml`/`quality` `success`，冻结 `MEGAUI_VERIFIED_SHA` 并交付 `DEP-KUI-02` 给 `../mega2` `KRD-17`。版本号、tag、Release 与镜像发布仍由 `KRD-17` 独占。 交接负控须仅将 `KRD-39` 的 ER-06 单元改成 `N/A` 并确认拒绝（对端仅允许 11 张无文档卡，`KRD-12` 与 `KRD-39` 均要求文档。还须用无关文档替代 `KRD-39` 的必需路径做拒绝负控）。 本卡头与证据记录均为 `in-progress / remote-pending`，推送前对已签名提交设置 `MEGAUI_PRE_PUSH=1` 重跑暂存守卫，核对完整证据、所有卡头以及两笔提交。复验负控含缺行、提前完成、VER/评审/文档或覆盖记录无效、卡头不一致、未签名以及未提交终版。 提交前和推送前均须核对四张证据子表，发布版本增量判定表只接受原表头及 `RELEASE_INCREMENT = patch` 的原有行格式，七表面固定原表头与顺序，审计数据须与 KUI-12 已验收签名提交完全一致。

**Out of scope:** Inherited；**绝不修改 `../mega2/Cargo.toml` 版本、不建任何 Git tag、不建 GitHub Release、不推 Docker 镜像**；不修改生产业务逻辑（若最终树检查暴露缺陷须先停表并立 `FIX-*` 置于前序）。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `AGENTS.md`「双仓同版本发布」与 `../mega2/.github/scripts/release-gate.mjs:56-105` 要求在推版本 tag 前，先使 `gitmono-dev/megaui` `origin/main` 最新 `ci.yml` / `quality` 为 `success` | `AGENTS.md:43`、`.github/workflows/ci.yml:17-60`、`../mega2/.github/scripts/release-gate.mjs:56-105` |

**Acceptance criteria:**

- [ ] `KUI-12` 已完成 `patch` 兼容审计
- [ ] `DEP-KUI-04` 已提供 `../mega2` `KRD-36`（含 `KRD-28`/`45`/`48`/`35`/`30`/`36`）的 `locally-accepted` 凭据，并通过以签名 KRD-16 为 HEAD 的九卡审计连续性核验
- [ ] `KUI-01..12,15..40`（共 38 张成员卡）在本卡记账中为 `in-progress / locally-accepted`
- [ ] 本卡精确签名提交通过 `ER-07` 双检
- [ ] 单一发布者执行一次 `libra push origin main` 终止不推送窗口
- [ ] exact `MEGAUI_VERIFIED_SHA` 的 `ci.yml`/`quality` 在固定 run/attempt 上为 `success`
- [ ] `DEP-KUI-02` 交接记录包含冻结 SHA、run ID 与 attempt
- [ ] 仓外嵌套完整 `APPROVED_REVIEW_RECEIPT`（`outside_file` 在 `.resolve()` 前强制 `is_absolute()` 且经 `bind_receipt_and_override` 禁止旁路覆盖，`X10-03`/`X11-02`）、互异全声明双审报告（单遍 `render_md_visible` 结合容器感知 `collect_ref_defs` 区分列表/引用/续行与 4 空格缩进/围栏及已/未定义引用、HTML5 `--!?>` / `<!-->` / `<!--->`、§6.6 标签与不二次剥实体、代码段/`\<!--`/GFM 跨 `|` 表格注释保护/平衡深层括号与跨行链接/`CONFUSABLES`+`_JOIN` 及 `normalize_report_lines`/`normalize_report_doc` 无值门控 5 项唯一声明 + `--!?>` 与表行 `<!--` 禁令 `strip_unfenced_html_comments` 与 `verify_review_log` 唯一非围栏六列表格活动轮锁定 `Scope == frozen v0.77`、报告合计 `P2`、`<owner>` ASCII 及 `ACTIVE_REVIEW_ROUND="R77"` 校验，`X11-03`..`X18-02`/`X17-P2-1`/`N-1`..`N-3`）与六段单射 `canonicalize_protected_plan`（CommonMark `0..3` 空格围栏与列表边界、`CHECKBOX_RE` 长度定界，卡片/完成判据内支持 `0..3` 空格缩进与大写 `X` 并锁定 `## 兼容与文档收口` 直至 `KUI-14`，`X11-01`/`X12-03`/`X13-03`/`X12-P2-1`）互证通过

**Verification:**

本卡暂存和签名快照的 SHA 单元均为 `self`（含反引号）。精确三文件与本地静态、构建、测试、文档门通过后，VER 只记 `PASS (exit=0): KUI13_WRITESET_OK; KUI13_LOCAL_GATES_OK`，本地输出写入实施证据汇总。ER-05 用实际评审结论，ER-06 列出三份计划文档，C/D 沿用交付模板。VER3 在提交前和推送前分别运行，结果另行留证。提交后将 `self` 绑定到已签名的 HEAD 和冻结树，远端成功后在 KUI-14 回填真实 SHA 与 VER2 远端结果。

- [ ] `libra diff --no-pager --cached --name-only`（确认精确仅含 3 份 `docs/plan/` 文件） 在提交前的同一个发布 shell 设置 `export MEGAUI_PRE_PUSH=0 MEGAUI_FROZEN_TREE="$(libra write-tree --no-pager)"`。将树 ID 写入仓外本轮只读记录，VER3 通过后再签名。提交后不得以新索引重算冻结值。设置 `export MEGAUI_PRE_PUSH=1` 复用同一值重跑 VER3，核对 HEAD 与索引，验证干净提交后通过、额外暂存或更换提交树拒绝。VER2 的远端检查在推送后执行。
- [ ] 固定最新 main/push run 与 attempt，并验证当前 main、workflow 与唯一 `quality` job：
```bash
  set -euo pipefail
  test "$(gh api repos/gitmono-dev/megaui/commits/main --jq .sha)" = "$MEGAUI_VERIFIED_SHA"
  RUNS=$(gh api "repos/gitmono-dev/megaui/actions/workflows/ci.yml/runs?event=push&branch=main&per_page=1")
  RUN_ID=$(jq -er --arg sha "$MEGAUI_VERIFIED_SHA" '.workflow_runs[0] | select(.path==".github/workflows/ci.yml" and .event=="push" and .head_branch=="main" and .head_sha==$sha and .status=="completed" and .conclusion=="success") | .id' <<<"$RUNS")
  RUN_ATTEMPT=$(jq -r --argjson id "$RUN_ID" '.workflow_runs[] | select(.id==$id) | .run_attempt' <<<"$RUNS")
  gh api "repos/gitmono-dev/megaui/actions/runs/${RUN_ID}/attempts/${RUN_ATTEMPT}/jobs" --jq '[.jobs[] | select(.name=="quality")] | if length==1 and .[0].conclusion=="success" then "quality success" else error("quality not successful") end'
```
- [ ] 核验 `PLAN_BASE`、前置完整双仓嵌套 `APPROVED_REVIEW_RECEIPT`（`outside_file` pre-resolve `is_absolute()` + `bind_receipt_and_override`，`X10-03`/`X11-02`）、互异全报告容器感知 `collect_ref_defs` + HTML5 `--!?>`/GFM 跨 `|` 保护 + 单遍 `render_md_visible` + `normalize_report_lines`/`normalize_report_doc`（保留 `~~~`/缩进代码块可见）全归一化无值门控 5 项唯一声明与结构化 `verify_review_log`（唯一非围栏 6 列表/全列名/锁定 `Scope == frozen v0.77`、合计 `P2`、`<owner>` ASCII/`ACTIVE_REVIEW_ROUND="R77"` 与扩 `REV_CONFLICT_RE`，`X11-03`..`X18-02`/`X17-P2-1`/`N-1`..`N-3`）及六段单射 `canonicalize_protected_plan`（CommonMark `0..3` 空格围栏/`CHECKBOX_RE` 长度定界，`X11-01`/`X12-03`/`X13-03`，零 `assert`）：
```bash
set -euo pipefail
python3 - <<'PY'
import hashlib
import html
import json
import os
import re
import subprocess
import sys
import unicodedata
from pathlib import Path

HEX40 = re.compile(r"^[0-9a-f]{40}$")
HEX64 = re.compile(r"^[0-9a-f]{64}$")
ACTIVE_REVIEW_ROUND = "R77"
ACTIVE_PLAN_VERSION = "v0.77"
DOCS = {
    "docs/plan/plan-20261212-kubernetes-readiness.md",
    "docs/plan/plan-status.md",
    "docs/plan/README.md",
}
ledgers = ("docs/plan/plan-status.md", "docs/plan/README.md")
VALID_LIFECYCLE_PAIRS = {
    ("pending", "空"),
    ("in-progress", "空"),
    ("in-progress", "locally-accepted"),
    ("in-progress", "remote-pending"),
    ("blocked", "空"),
    ("blocked", "locally-accepted"),
    ("blocked", "remote-pending"),
    ("done", "complete"),
}
LIFECYCLE_RE = re.compile(
    r"^\*\*Lifecycle / Acceptance:\*\* `(pending|in-progress|blocked|done)` / `(空|locally-accepted|remote-pending|complete)`$"
)
CHECKBOX_RE = re.compile(r"^([ ]{0,3}-[ \t]+)\[( |x|X)\x5d([ \t]+.*)$")
FENCE_OPEN_RE = re.compile(r"^[ ]{0,3}(`{3,}|~{3,})(.*)$")
EXTRA_INVIS = frozenset("\u034f\u180e\u3164\uffa0\u115f\u1160\u2800\u200b\u200c\u200d\ufeff\ufffc\u17b4\u17b5")
CONFUSABLES = str.maketrans({
    "а":"a","е":"e","о":"o","р":"p","с":"c","х":"x","і":"i","ѕ":"s","ԁ":"d","ѵ":"v","у":"y","к":"k","м":"m","т":"t","н":"h","в":"b","г":"r","һ":"h","ԝ":"w",
    "А":"A","Е":"E","О":"O","Р":"P","С":"C","Х":"X","І":"I","Ѕ":"S","Ԁ":"D","Ѵ":"V","У":"Y","К":"K","М":"M","Т":"T","Н":"H","В":"B",
    "α":"a","ε":"e","ο":"o","ρ":"p","ν":"v","χ":"x","ι":"i","ϲ":"c","υ":"u","τ":"t",
    "Α":"A","Ε":"E","Ο":"O","Ρ":"P","Χ":"X","Ι":"I","Τ":"T","Η":"H","Β":"B","Κ":"K","Μ":"M","Ν":"N",
    "\u03f2":"c","\u03f9":"C","\u04c0":"I","\u0251":"a","\u0261":"g","\u0131":"i","\u0269":"i","\u04cf":"l","\u0458":"j","\u0408":"J",
    "\u0454":"e","\u212e":"e","\u13a0":"D","\u0257":"d","\u01ab":"t","\u1d26":"r",
    "\u0555":"O","\u057d":"u","\u0585":"o","\u0570":"h","\u0578":"n","\u0581":"g","\u0575":"j",
    "\u2c9f":"o","\u028a":"u","\u13d9":"V","\u028b":"v","\u027e":"r",
    "\u1d00":"a","\u0299":"b","\u0262":"g","\u029c":"h","\u026a":"i","\u029f":"l","\u0274":"n","\u0280":"r","\ua730":"f",
    "\u1d04":"c","\u1d05":"d","\u1d07":"e","\u1d0d":"m","\u1d0f":"o","\u1d18":"p","\u1d1b":"t","\u1d1c":"u","\u1d20":"v","\u1d21":"w","\ua731":"s",
    "\u217c":"l","\u2170":"i","\u2174":"v",
    "\u2236":":","\ua789":":","\u02d0":":","\ufe13":":","\ufe55":":","\uff1a":":","\u0589":":",
    "\u02d1":":","\u02f8":":","\u05c3":":","\u16ec":":","\u1803":":","\u1809":":","\u205a":":","\ua4fd":":",
    "\u1361":":","\u1365":":","\u0703":":","\u0903":":","\u0983":":","\u0f14":":",
})
HTML_COMMENT_RE = re.compile(r"<!--(?:>|->|.*?--!?>)", re.S)
HTML_COMMENT_INLINE_RE = re.compile(r"<!--(?:>|->|.*?-->)", re.S)
HTML_PI_RE = re.compile(r"<\?.*?\?>", re.S)
HTML_TAG_RE = re.compile(
    r"""</[A-Za-z][A-Za-z0-9-]*[ \t\r\n]*>|<[A-Za-z][A-Za-z0-9-]*(?:[ \t\r\n]+[A-Za-z_:][A-Za-z0-9_.:-]*(?:[ \t\r\n]*=[ \t\r\n]*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*[ \t\r\n]*/?>""",
    re.S,
)
MD_ESC_CHARS = frozenset("!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~ \t")
CARD_HEAD_RE = re.compile(r"^[ ]{0,3}### Task (?:KRD|KUI)-\d+:")
REV_CONFLICT_RE = re.compile(
    r"(?<![A-Za-z0-9])(?:FAIL(?:ED|URE|S|ING)?|BLOCK(?:ED|ER|ING)?|REJECT(?:ED|ING|S)?|"
    r"UNRESOLVED|NOT\s+(?:APPROVED|PASSED)|APPROVAL\s+DENIED|DENIED|OUTSTANDING|REMAINS?\s+OPEN|NO[\s-]+GO|"
    r"(?:HAS|WITH)\s+(?:OPEN\s+|UNRESOLVED\s+)?BLOCKERS?|"
    r"P0\s*/\s*P1\s*[:：=]\s*(?!0\s*/\s*0(?![0-9]))\d+\s*/\s*\d+|"
    r"OPEN\s+P[01]s?|DEFERRED\s+P[01]s?|P[01]\s*(?:[x×*]\s*[1-9]\d*|[^\n]{0,16}\bDEFERRED\b)|"
    r"P[01]\s+(?:count|findings?|issues?|blockers?|defects?|bugs?)(?:\s*(?:[:：=]|is|are)\s*(?:(?!0(?![0-9]))\d+|one|two|three|four|five|six|seven|eight|nine|ten))?|"
    r"P[01]\s*[:：=]\s*(?:(?!0(?![0-9]))\d+|one|two|three|four|five|six|seven|eight|nine|ten))(?![A-Za-z0-9])"
    r"|未通过|不通过|未关闭|未解决|未批准|否决|驳回|阻断|失败|裁决为否|不予批准|拒绝|待修复|待修"
    r"|(?:P[01]\s*[)）]?\s*(?:未关闭|未解决|阻塞|阻断|待修|未修复))",
    re.I,
)
_CMT_END_RE = re.compile(r"--!?>")
_INLINE_CMT_END_RE = re.compile(r"-->")
_BLANK_LINE_RE = re.compile(r"\n[ \t]*\n")
_REV_BAD_HTML_TAG_RE = re.compile(r"</?[A-Za-z][A-Za-z0-9-]*(?:[\s/>]|$)|<\?|<![A-Za-z\[]")

def is_fence_open(line_no_nl):
    mf = FENCE_OPEN_RE.match(line_no_nl)
    if mf and not (mf.group(1)[0] == "`" and "`" in mf.group(2)):
        return mf.group(1)[0], len(mf.group(1))
    return None

def is_fence_close(line_no_nl, fence_ch, fence_len):
    return bool(re.fullmatch(rf"[ ]{{0,3}}{re.escape(fence_ch)}{{{fence_len},}}[ \t]*", line_no_nl))

def _find_close_bt(s, start, n):
    j = start
    L = len(s)
    while j < L:
        if s[j] == "`":
            k = j
            while k < L and s[k] == "`":
                k += 1
            if k - j == n:
                return j, k
            j = k
        else:
            j += 1
    return -1, -1

def _strip_inline_code(ln):
    out = []
    i = 0
    L = len(ln)
    while i < L:
        if ln[i] == "\\" and i + 1 < L:
            i += 2
            continue
        if ln[i] == "`":
            bt = i
            while bt < L and ln[bt] == "`":
                bt += 1
            _, cend = _find_close_bt(ln, bt, bt - i)
            if cend != -1:
                i = cend
                continue
            out.append(ln[i:bt])
            i = bt
            continue
        out.append(ln[i])
        i += 1
    return "".join(out)

def _opens_container_comment(line):
    rest = re.sub(r"^[ ]{0,3}", "", line)
    while True:
        m = re.match(r"^[ ]{0,3}>[ \t]*", rest)
        if m:
            rest = rest[m.end():]
            continue
        m = re.match(r"^[ ]{0,3}(?:[-+*]|\d{1,9}[.)])[ \t]+", rest)
        if m:
            rest = rest[m.end():]
            continue
        break
    return rest.startswith("<!--")

def strip_unfenced_html_comments(raw_lines):
    out = []
    in_fence = False
    fence_ch = ""
    fence_len = 0
    in_comment = False
    cmt_payload = []
    for ln in raw_lines:
        pos = 0
        comment_close_line = False
        if in_comment:
            me = _CMT_END_RE.search(ln)
            if not me:
                cmt_payload.append(ln)
                out.append("")
                continue
            if me.group(0) == "--!>":
                sys.exit(f"HTML5 bang comment terminator forbidden in unfenced plan line: {ln}")
            cmt_payload.append(ln[:me.start()])
            payload = "\n".join(cmt_payload)
            if re.search(r"(?i)<[A-Za-z/]|\b(?:PASS|FAIL)\b|Verdict:|reviewed_plan_blob_sha256:", payload):
                sys.exit(f"comment hides protected text: {payload[:48]}")
            cmt_payload = []
            pos = me.end()
            in_comment = False
            comment_close_line = True
        if not in_fence:
            fo = is_fence_open(ln)
            if fo:
                in_fence = True
                fence_ch, fence_len = fo
                out.append(ln)
                continue
        else:
            out.append(ln)
            if is_fence_close(ln, fence_ch, fence_len):
                in_fence = False
                fence_ch = ""
                fence_len = 0
            continue
        is_tbl = ln[pos:].lstrip().startswith("|")
        buf = []
        L = len(ln)
        raw_html_line = comment_close_line or _opens_container_comment(ln)
        while pos < L:
            ch = ln[pos]
            if ch == "\\" and pos + 1 < L and ln[pos + 1] in ("<", "`", "\\"):
                buf.append(ln[pos : pos + 2])
                pos += 2
                continue
            if ch == "`" and not raw_html_line:
                bt = pos
                while bt < L and ln[bt] == "`":
                    bt += 1
                _, cend = _find_close_bt(ln, bt, bt - pos)
                if cend != -1:
                    buf.append(ln[pos:cend])
                    pos = cend
                else:
                    buf.append(ln[pos:bt])
                    pos = bt
                continue
            if ln.startswith("<!--", pos):
                if is_tbl:
                    sys.exit(f"HTML comment syntax forbidden in table row: {ln}")
                if ln.startswith("<!-->", pos):
                    pos += 5
                    continue
                if ln.startswith("<!--->", pos):
                    pos += 6
                    continue
                is_blk_open = _opens_container_comment(ln[:pos] + "<!--")
                end_re = _CMT_END_RE if is_blk_open else _INLINE_CMT_END_RE
                me = end_re.search(ln, pos + 4)
                if me:
                    payload = ln[pos + 4:me.start()]
                    if re.search(r"(?i)<[A-Za-z/]|\b(?:PASS|FAIL)\b|Verdict:|reviewed_plan_blob_sha256:", payload):
                        sys.exit(f"comment hides protected text: {payload[:48]}")
                    if is_blk_open:
                        if me.group(0) == "--!>":
                            sys.exit(f"HTML5 bang comment terminator forbidden in unfenced plan line: {ln}")
                        pos = me.end()
                    else:
                        m_h5 = _CMT_END_RE.search(ln, pos + 4, me.end())
                        if m_h5 and m_h5.group(0) == "--!>":
                            sys.exit(f"ambiguous HTML5 bang comment terminator forbidden in unfenced plan line: {ln}")
                        pos = me.end()
                    continue
                if is_blk_open:
                    in_comment = True
                    cmt_payload = [ln[pos + 4:]]
                    break
                if _CMT_END_RE.search(ln, pos + 4):
                    sys.exit(f"ambiguous HTML5 bang comment terminator forbidden in unfenced plan line: {ln}")
                buf.append(ln[pos : pos + 4])
                pos += 4
                continue
            buf.append(ch)
            pos += 1
        piece = "".join(buf)
        if raw_html_line:
            piece = piece.replace("`", "")
        out.append(piece)
    if in_comment:
        sys.exit("unclosed unfenced HTML comment in plan")
    return out

def _scan_link_dest(s, open_paren_pos):
    L = len(s)
    i = open_paren_pos + 1
    while i < L and s[i] in " \t":
        i += 1
    if i < L and s[i] in "\r\n":
        i += 2 if s[i] == "\r" and i + 1 < L and s[i + 1] == "\n" else 1
        while i < L and s[i] in " \t":
            i += 1
    if i >= L:
        return -1
    if s[i] == "<":
        i += 1
        while i < L and s[i] not in ("\n", "\r", ">"):
            if s[i] == "\\" and i + 1 < L:
                i += 2
            elif s[i] == "<":
                return -1
            else:
                i += 1
        if i >= L or s[i] != ">":
            return -1
        i += 1
    else:
        depth = 0
        while i < L:
            c = s[i]
            if c == "\\" and i + 1 < L:
                i += 2
            elif c == "(":
                depth += 1
                i += 1
            elif c == ")":
                if depth == 0:
                    return i
                depth -= 1
                i += 1
            elif c in " \t\r\n" or ord(c) < 32 or ord(c) == 127:
                break
            else:
                i += 1
    has_sp = False
    nl_count = 0
    while i < L and s[i] in " \t\r\n":
        has_sp = True
        if s[i] == "\r" and i + 1 < L and s[i + 1] == "\n":
            nl_count += 1
            i += 2
        elif s[i] in ("\n", "\r"):
            nl_count += 1
            i += 1
        else:
            i += 1
        if nl_count > 1:
            return -1
    if i < L and s[i] == ")":
        return i
    if has_sp and i < L and s[i] in ('"', "'", "("):
        tq = ")" if s[i] == "(" else s[i]
        i += 1
        while i < L and s[i] != tq:
            if s[i] == "\\" and i + 1 < L:
                i += 2
            elif tq == ")" and s[i] == "(":
                return -1
            elif s[i] == "\n":
                nl_count += 1
                if nl_count > 1:
                    return -1
                i += 1
            else:
                i += 1
        if i >= L or s[i] != tq:
            return -1
        i += 1
        while i < L and s[i] in " \t":
            i += 1
        if i < L and s[i] in "\r\n":
            i += 2 if s[i] == "\r" and i + 1 < L and s[i + 1] == "\n" else 1
            while i < L and s[i] in " \t":
                i += 1
        if i < L and s[i] == ")":
            return i
    return -1

def _find_label_end(s, start):
    L = len(s)
    i = start
    while i < L:
        c = s[i]
        if c == "\\" and i + 1 < L:
            i += 2
            continue
        if c == "`":
            bt = i
            while bt < L and s[bt] == "`":
                bt += 1
            _, cend = _find_close_bt(s, bt, bt - i)
            i = cend if cend != -1 else bt
            continue
        if c == "[":
            return -1
        if c == "]":
            return i
        i += 1
    return -1

def _norm_ref_label(lbl):
    return re.sub(r"[ \t\r\n]+", " ", lbl.strip()).casefold()

def _find_ref_label_end(s, start):
    L = len(s)
    i = start
    while i < L and (i - start) <= 999:
        c = s[i]
        if c == "\\" and i + 1 < L:
            i += 2
            continue
        if c == "[":
            return -1
        if c == "]":
            return i
        i += 1
    return -1

def _lead_cols(s, start_col=0):
    i = 0
    col = start_col
    L = len(s)
    while i < L:
        if s[i] == " ":
            i += 1
            col += 1
        elif s[i] == "\t":
            i += 1
            col += 4 - (col % 4)
        else:
            break
    return i, col - start_col, col

def _consume_cols(s, want_cols, start_col=0):
    i = 0
    col = start_col
    rem_want = want_cols
    L = len(s)
    while i < L and rem_want > 0:
        if s[i] == " ":
            i += 1
            col += 1
            rem_want -= 1
        elif s[i] == "\t":
            adv = 4 - (col % 4)
            i += 1
            col += adv
            if adv > rem_want:
                return (" " * (adv - rem_want)) + s[i:]
            rem_want -= adv
        else:
            break
    return s[i:]

_LIST_MARK_RE = re.compile(r"^([-+*]|\d{1,9}[.)])([ \t]+|$)")
_ATX_OR_THEMATIC_RE = re.compile(r"^[ ]{0,3}(?:#{1,6}(?:[ \t]|$)|(?:\*[ \t]*){3,}$|(?:-[ \t]*){3,}$|(?:_[ \t]*){3,}$)")
_SETEXT_RE = re.compile(r"^[ ]{0,3}(?:=+|-+)[ \t]*$")
_HTML_T1_OPEN_RE = re.compile(r"^[ ]{0,3}<(?:script|pre|style|textarea)(?:[ \t\r\n>]|$)", re.I)
_HTML_T1_END_RE = re.compile(r"</(?:script|pre|style|textarea)>", re.I)
_HTML_T2_OPEN_RE = re.compile(r"^[ ]{0,3}<!--")
_HTML_T2_END_RE = re.compile(r"-->")
_HTML_T3_OPEN_RE = re.compile(r"^[ ]{0,3}<\?")
_HTML_T3_END_RE = re.compile(r"\?>")
_HTML_T4_OPEN_RE = re.compile(r"^[ ]{0,3}<![A-Za-z]")
_HTML_T4_END_RE = re.compile(r">")
_HTML_T5_OPEN_RE = re.compile(r"^[ ]{0,3}<!\[CDATA\[")
_HTML_T5_END_RE = re.compile(r"\]\]>")
_HTML_T6_OPEN_RE = re.compile(
    r"^[ ]{0,3}</?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:[ \t\r\n/>]|$)",
    re.I,
)

_HTML_T7_OPEN_RE = re.compile(
    r"""^[ ]{0,3}(?:<(?!script\b|pre\b|style\b|textarea\b)[A-Za-z][A-Za-z0-9-]*(?:[ \t]+[A-Za-z_:][A-Za-z0-9_.:-]*(?:[ \t]*=[ \t]*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*[ \t]*/?>|</(?!script\b|pre\b|style\b|textarea\b)[A-Za-z][A-Za-z0-9-]*[ \t]*>)[ \t]*$""",
    re.I,
)

def _match_html_t1_5_open(rem):
    for o_re, e_re in (
        (_HTML_T1_OPEN_RE, _HTML_T1_END_RE),
        (_HTML_T2_OPEN_RE, _HTML_T2_END_RE),
        (_HTML_T3_OPEN_RE, _HTML_T3_END_RE),
        (_HTML_T4_OPEN_RE, _HTML_T4_END_RE),
        (_HTML_T5_OPEN_RE, _HTML_T5_END_RE),
    ):
        if o_re.match(rem):
            return e_re
    return None

def _match_html_block_open(rem):
    return (_match_html_t1_5_open(rem) is not None) or bool(_HTML_T6_OPEN_RE.match(rem))

def _gfm_split_cells(s):
    st = s.strip()
    if not st or st == "|":
        return []
    cells = []
    cur = []
    splits = []
    i = 0
    L = len(st)
    while i < L:
        ch = st[i]
        if ch == "\\" and i + 1 < L:
            cur.append(st[i : i + 2])
            i += 2
            continue
        if ch == "|":
            splits.append(i)
            cells.append("".join(cur))
            cur = []
            i += 1
            continue
        cur.append(ch)
        i += 1
    cells.append("".join(cur))
    has_lead = bool(splits and splits[0] == 0)
    has_trail = bool(splits and splits[-1] == L - 1)
    if has_lead:
        cells = cells[1:]
    if has_trail and cells:
        cells = cells[:-1]
    return cells

def _gfm_unescape_cell(cell):
    return re.sub(r"\\([\\|])", lambda m: "|" if m.group(1) == "|" else m.group(0), cell)

def _is_gfm_delim_row(rem, hdr_cell_count):
    if "|" not in rem or hdr_cell_count < 1:
        return False
    cells = _gfm_split_cells(rem)
    if len(cells) != hdr_cell_count:
        return False
    return all(bool(re.fullmatch(r":?-+:?", c.strip())) for c in cells)

def _step_containers(raw_ln, containers):
    rem = raw_ln
    col = 0
    matched = 0
    for c in containers:
        if c[0] == "quote":
            idx_w, lead, _ = _lead_cols(rem, col)
            if lead <= 3 and idx_w < len(rem) and rem[idx_w] == ">":
                col += lead + 1
                rem = rem[idx_w + 1 :]
                if rem.startswith((" ", "\t")):
                    rem = _consume_cols(rem, 1, col)
                    col += 1
                matched += 1
            else:
                break
        else:
            idx_w, lead, _ = _lead_cols(rem, col)
            if idx_w == len(rem):
                rem = ""
                matched += 1
                break
            if lead >= c[1]:
                rem = _consume_cols(rem, c[1], col)
                col += c[1]
                matched += 1
            else:
                break
    return rem, col, matched

def _iter_block_lines(text):
    raw_lines = text.splitlines()
    n_lines = len(raw_lines)
    containers = []
    in_fence = None
    in_indented = False
    in_para = False
    html_end_re = None
    html_cont_len = 0
    in_html_t6 = False
    in_table = False
    for li, raw_ln in enumerate(raw_lines):
        if in_fence is not None:
            fch, flen, fc_len = in_fence
            rem, col, matched = _step_containers(raw_ln, containers[:fc_len])
            if matched < fc_len and raw_ln.strip():
                containers = containers[:matched]
                in_fence = None
                in_para = False
            else:
                if is_fence_close(rem, fch, flen):
                    in_fence = None
                    yield "code", ""
                else:
                    yield "code", rem
                continue

        if html_end_re is not None:
            rem, col, matched = _step_containers(raw_ln, containers[:html_cont_len])
            if matched < html_cont_len and raw_ln.strip():
                containers = containers[:matched]
                html_end_re = None
                in_para = False
            else:
                yield "html", rem
                if html_end_re.search(rem):
                    html_end_re = None
                    in_para = False
                continue

        rem, col, matched = _step_containers(raw_ln, containers)
        if matched < len(containers) and rem.strip():
            containers = containers[:matched]
            in_indented = False
            in_html_t6 = False
            in_table = False

        if not rem.strip():
            in_para = False
            in_html_t6 = False
            in_table = False
            yield ("code" if in_indented else "block"), ""
            continue

        if in_html_t6:
            yield "html", rem
            continue

        if in_table:
            idx_t, tbl_lead, _ = _lead_cols(rem, col)
            if tbl_lead >= 4:
                in_table = False
                in_para = False
            else:
                after_tbl_s = rem[idx_t:]
                if after_tbl_s.startswith(">") or _LIST_MARK_RE.match(after_tbl_s) or is_fence_open(rem) or _ATX_OR_THEMATIC_RE.match(rem) or _match_html_block_open(rem):
                    in_table = False
                    in_para = False
                else:
                    yield "table_row", rem
                    continue

        opened = False
        while True:
            idx_w, lead, col_at = _lead_cols(rem, col)
            if lead > 3 or idx_w >= len(rem):
                break
            after_lead = rem[idx_w:]
            if after_lead.startswith(">"):
                in_para = False
                in_indented = False
                in_html_t6 = False
                in_table = False
                opened = True
                col = col_at + 1
                rem = after_lead[1:]
                if rem.startswith((" ", "\t")):
                    rem = _consume_cols(rem, 1, col)
                    col += 1
                containers.append(("quote",))
                continue
            ml = _LIST_MARK_RE.match(after_lead)
            if ml:
                in_para = False
                in_indented = False
                in_html_t6 = False
                in_table = False
                opened = True
                mark = ml.group(1)
                ws = ml.group(2)
                _, ws_cols, _ = _lead_cols(ws, col_at + len(mark)) if ws else (0, 0, 0)
                if (not ws) or ws_cols >= 5 or len(ws) == len(after_lead) - len(mark):
                    rem = _consume_cols(after_lead[len(mark) :], 1, col_at + len(mark)) if ws else ""
                    width = lead + len(mark) + 1
                else:
                    rem = after_lead[len(mark) + len(ws) :]
                    width = lead + len(mark) + ws_cols
                col += width
                containers.append(("list", width))
                if not rem.strip():
                    break
                continue
            break

        if opened and not rem.strip():
            yield "block", ""
            continue

        _, rem_lead, _ = _lead_cols(rem, col)
        if (not in_para) and rem_lead >= 4:
            in_indented = True
            yield "code", _consume_cols(rem, 4, col)
            continue

        in_indented = False
        fo = is_fence_open(rem)
        if fo:
            in_fence = (fo[0], fo[1], len(containers))
            in_para = False
            yield "code", ""
            continue

        e_re = _match_html_t1_5_open(rem)
        if e_re is not None:
            in_para = False
            yield "html", rem
            if not e_re.search(rem):
                html_end_re = e_re
                html_cont_len = len(containers)
            continue

        if _HTML_T6_OPEN_RE.match(rem):
            in_html_t6 = True
            in_para = False
            yield "html", rem
            continue

        if (not in_para) and _HTML_T7_OPEN_RE.match(rem):
            in_html_t6 = True
            in_para = False
            yield "html", rem
            continue

        if in_para and _SETEXT_RE.match(rem):
            in_para = False
            yield "block", rem
            continue

        if _ATX_OR_THEMATIC_RE.match(rem):
            in_para = False
            yield "block", rem
            continue

        if rem_lead <= 3 and li + 1 < n_lines:
            rem2, col2, m2 = _step_containers(raw_lines[li + 1], containers)
            if m2 == len(containers) and rem2.strip():
                idx2, lead2, _ = _lead_cols(rem2, col2)
                after2 = rem2[idx2:]
                if lead2 <= 3 and not after2.startswith(">") and not _LIST_MARK_RE.match(after2):
                    hdr_cells = _gfm_split_cells(rem)
                    if hdr_cells and _is_gfm_delim_row(rem2, len(hdr_cells)):
                        in_table = True
                        in_para = False
                        yield "table_row", rem
                        continue

        in_para = True
        yield "block", rem

def collect_ref_defs(text):
    kept = [rem if kind == "block" else "" for kind, rem in _iter_block_lines(text)]
    s = "\n".join(kept)
    defs = set()
    i = 0
    L = len(s)
    for m in re.finditer(r"(?m)^[ ]{0,3}\[", s):
        if m.start() < i:
            continue
        re_idx = _find_ref_label_end(s, m.end())
        if re_idx == -1 or re_idx + 1 >= L or s[re_idx + 1] != ":":
            continue
        lbl = s[m.end():re_idx]
        if not lbl.strip():
            continue
        p = re_idx + 2
        nl_seen = 0
        while p < L and s[p] in " \t\r\n":
            if s[p] == "\n":
                nl_seen += 1
                if nl_seen > 1:
                    break
            p += 1
        if nl_seen > 1 or p >= L:
            continue
        if s[p] == "<":
            p += 1
            while p < L and s[p] not in ("\n", "\r", ">"):
                if s[p] == "\\" and p + 1 < L:
                    p += 2
                elif s[p] == "<":
                    p = L
                    break
                else:
                    p += 1
            if p >= L or s[p] != ">":
                continue
            p += 1
        else:
            depth = 0
            dst_start = p
            while p < L and s[p] not in " \t\r\n":
                c = s[p]
                if c == "\\" and p + 1 < L:
                    p += 2
                elif c == "(":
                    depth += 1
                    p += 1
                    if depth > 32:
                        break
                elif c == ")":
                    depth -= 1
                    if depth < 0:
                        break
                    p += 1
                elif ord(c) < 32 or ord(c) == 127:
                    break
                else:
                    p += 1
            if depth != 0 or p == dst_start:
                continue
            if p < L and s[p] not in " \t\r\n":
                continue
        ws_start = p
        nl_t = 0
        while p < L and s[p] in " \t\r\n":
            if s[p] == "\n":
                nl_t += 1
                if nl_t > 1:
                    break
            p += 1
        has_gap = p > ws_start
        title_ok = False
        if p < L and has_gap and s[p] in ('"', "'", "(") and nl_t <= 1:
            tq = ")" if s[p] == "(" else s[p]
            tp = p + 1
            nl_in_t = 0
            prev_blank = False
            while tp < L and s[tp] != tq:
                if s[tp] == "\\" and tp + 1 < L:
                    tp += 2
                    prev_blank = False
                elif tq == ")" and s[tp] == "(":
                    tp = L + 1
                    break
                elif s[tp] == "\n":
                    if prev_blank:
                        tp = L + 1
                        break
                    prev_blank = True
                    nl_in_t += 1
                    tp += 1
                else:
                    if s[tp] not in " \t\r":
                        prev_blank = False
                    tp += 1
            if tp < L and s[tp] == tq:
                ep = tp + 1
                while ep < L and s[ep] in " \t":
                    ep += 1
                if ep >= L or s[ep] in "\r\n":
                    title_ok = True
                    p = ep
        if title_ok:
            defs.add(_norm_ref_label(lbl))
            i = p
        else:
            eol = s.find("\n", ws_start)
            tail = s[ws_start : L if eol == -1 else eol]
            if not tail.strip():
                defs.add(_norm_ref_label(lbl))
                i = ws_start if eol == -1 else eol + 1
    return frozenset(defs)

def _unescape_plain(plain):
    plain = re.sub(r"\\[ \t]*\r?\n", " ", plain)
    plain = re.sub(r"\\([!\"#$%&'()*+,\-./:;<=>?@\[\\\]^_`{|}~])", r"\1", plain)
    return html.unescape(plain)

_GFM_TAGFILTER_NAMES = frozenset((
    "textarea", "title", "xmp", "iframe", "noembed", "noframes", "plaintext", "script", "style",
))
_HTML_BREAK_TAGS = frozenset((
    "address", "article", "aside", "blockquote", "br", "caption", "center", "col", "colgroup",
    "dd", "details", "dialog", "dir", "div", "dl", "dt", "fieldset", "figcaption", "figure",
    "footer", "form", "frameset", "h1", "h2", "h3", "h4", "h5", "h6", "head", "header", "hgroup",
    "hr", "html", "legend", "li", "listing", "main", "menu", "nav", "ol", "optgroup", "p", "plaintext",
    "pre", "search", "section", "summary", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "ul",
    "body", "xmp",
))

def _html_tag_name(tag_raw):
    mname = re.match(r"^</?\s*([A-Za-z][A-Za-z0-9-]*)", tag_raw)
    return mname.group(1).lower() if mname else ""

_VOID_TAGS = frozenset((
    "area", "base", "br", "col", "embed", "hr", "img", "input", "keygen", "link",
    "meta", "param", "source", "track", "wbr",
))
_BLOCK_DISPLAY = frozenset(("block", "flex", "grid", "table", "list-item", "flow-root"))
_P_CLOSE = frozenset((
    "address", "article", "aside", "blockquote", "body", "br", "button", "caption", "center",
    "col", "colgroup", "dd", "details", "dialog", "dir", "div", "dl", "dt", "fieldset",
    "figcaption", "figure", "footer", "form", "frameset", "h1", "h2", "h3", "h4", "h5", "h6",
    "head", "header", "hgroup", "hr", "html", "legend", "li", "listing", "main", "menu", "nav",
    "ol", "p", "plaintext", "pre", "search", "section", "summary", "table", "tbody",
    "td", "tfoot", "th", "thead", "tr", "ul", "xmp",
))
_HEADING_CLOSE = frozenset(("h1", "h2", "h3", "h4", "h5", "h6"))
_IMPLICIT_CLOSE = {
    "p": _P_CLOSE,
    "li": frozenset(("li",)),
    "td": frozenset(("td", "th")),
    "th": frozenset(("td", "th")),
    "dt": frozenset(("dt", "dd")),
    "dd": frozenset(("dt", "dd")),
    "option": frozenset(("option",)),
    "h1": _HEADING_CLOSE, "h2": _HEADING_CLOSE, "h3": _HEADING_CLOSE,
    "h4": _HEADING_CLOSE, "h5": _HEADING_CLOSE, "h6": _HEADING_CLOSE,
    "span": frozenset(("p",)),
    "a": frozenset(("a",)),
    "nobr": frozenset(("nobr",)),
    "rb": frozenset(("rt", "rp")),
    "rp": frozenset(("rt", "rp")),
    "rt": frozenset(("rt", "rp")),
}
_TABLE_PARTS = frozenset(("caption", "colgroup", "tbody", "td", "tfoot", "th", "thead", "tr"))
_RAW_TEXT_TAGS = frozenset(("template", "noscript"))
_ATTR_NAME_RE = re.compile(r"[A-Za-z_:][A-Za-z0-9_.:-]*")

def _parse_attrs(tag_raw):
    m = re.match(r"^<\s*([A-Za-z][A-Za-z0-9-]*)", tag_raw)
    if not m:
        return {}
    attrs = {}
    i = m.end()
    limit = len(tag_raw)
    while i < limit:
        while i < limit and tag_raw[i].isspace():
            i += 1
        if i >= limit or tag_raw[i] in ">/" or tag_raw[i].isdigit():
            break
        am = _ATTR_NAME_RE.match(tag_raw, i)
        if not am:
            break
        key = am.group(0).lower()
        i = am.end()
        value = ""
        while i < limit and tag_raw[i].isspace():
            i += 1
        if i < limit and tag_raw[i] == "=":
            i += 1
            while i < limit and tag_raw[i].isspace():
                i += 1
            if i < limit and tag_raw[i] in "\"'":
                quote = tag_raw[i]
                j = tag_raw.find(quote, i + 1)
                value = tag_raw[i + 1:j if j != -1 else limit]
                i = limit if j == -1 else j + 1
            else:
                j = i
                while j < limit and not tag_raw[j].isspace() and tag_raw[j] != ">":
                    j += 1
                value = tag_raw[i:j]
                i = j
        if key not in attrs:
            attrs[key] = value
        else:
            i = limit
    return attrs

def _decode_num_refs(value):
    def repl(match):
        token = match.group(1)
        try:
            cp = int(token[1:], 16) if token[:1] in "xX" else int(token, 10)
        except ValueError:
            return match.group(0)
        if cp <= 0 or cp > 0x10FFFF or 0xD800 <= cp <= 0xDFFF:
            return match.group(0)
        return chr(cp)
    return re.sub(r"&#([xX][0-9A-Fa-f]+|\d+);", repl, value)

_CSS_OUTSIDE = {"block": "block", "inline": "inline", "run-in": "inline"}
_CSS_INSIDE = frozenset(("flow", "flow-root", "table", "flex", "grid", "ruby"))
_CSS_BLOCK = frozenset((
    "block", "flex", "grid", "table", "list-item", "flow-root", "-webkit-box",
    "table-caption", "table-cell", "table-column", "table-column-group",
    "table-footer-group", "table-header-group", "table-row", "table-row-group",
))
_CSS_INLINE = frozenset((
    "inline", "inline-block", "inline-flex", "inline-grid", "inline-table",
    "contents", "initial", "unset", "run-in", "math",
))
_UA_BLOCK_TAGS = frozenset(("div", "p", "li", "section"))

def _css_escape(text, i):
    if i + 1 >= len(text):
        return None, i + 1
    nxt = text[i + 1]
    if nxt in "\n\r\f":
        return None, i + 1
    if nxt in "0123456789abcdefABCDEF":
        j = i + 1
        hex_digits = []
        while j < len(text) and len(hex_digits) < 6 and text[j] in "0123456789abcdefABCDEF":
            hex_digits.append(text[j])
            j += 1
        if j < len(text) and text[j] in " \t\n\r\f":
            j += 1
        if j <= i:
            return None, i + 1
        cp = int("".join(hex_digits), 16)
        if cp <= 0 or cp > 0x10FFFF or 0xD800 <= cp <= 0xDFFF:
            return "\ufffd", j
        return chr(cp), j
    return nxt, i + 2

def _css_tokens(text):
    tokens = []
    i = 0
    limit = len(text)
    while i < limit:
        start = i
        ch = text[i]
        if ch.isspace():
            i += 1
            continue
        if ch == "/" and i + 1 < limit and text[i + 1] == "*":
            end = text.find("*/", i + 2)
            i = limit if end < 0 else end + 2
            continue
        if ch == "!":
            tokens.append(("delim", "!"))
            i += 1
            continue
        if ch == ";":
            tokens.append(("semi", ";"))
            i += 1
            continue
        if ch == ":":
            tokens.append(("colon", ":"))
            i += 1
            continue
        if ch in "\"'":
            quote = ch
            i += 1
            chars = []
            bad_str = False
            closed = False
            while i < limit:
                if text[i] == "\\":
                    decoded, nxt = _css_escape(text, i)
                    if nxt <= i:
                        nxt = i + 1
                    i = nxt
                    if decoded is None:
                        bad_str = True
                        continue
                    chars.append(decoded)
                    continue
                if text[i] == quote:
                    i += 1
                    closed = True
                    break
                chars.append(text[i])
                i += 1
            if bad_str or not closed:
                tokens.append(("bad", ""))
            else:
                tokens.append(("string", "".join(chars)))
            continue
        if ch in ",}?)" :
            tokens.append(("bad", ch))
            i += 1
            continue
        start_ok = ch.isalpha() or ch in "_-" or ord(ch) > 127 or ch == "\\"
        if not start_ok:
            tokens.append(("bad", ch))
            i += 1
            continue
        chars = []
        bad_ident = False
        while i < limit:
            ch = text[i]
            if ch == "\\":
                decoded, nxt = _css_escape(text, i)
                if nxt <= i:
                    nxt = i + 1
                i = nxt
                if decoded is None:
                    bad_ident = True
                    break
                chars.append(decoded)
                continue
            if ch == "/" and i + 1 < limit and text[i + 1] == "*":
                break
            if ch.isspace() or ch in "!:;,{}()?":
                break
            if ch.isalnum() or ch in "_-" or ord(ch) > 127:
                chars.append(ch)
                i += 1
                continue
            break
        if i == start:
            i += 1
        if bad_ident or not chars:
            tokens.append(("bad", ""))
        else:
            tokens.append(("ident", "".join(chars).lower()))
    return tokens

def _classify_display(idents):
    if len(idents) == 1:
        word = idents[0]
        if word == "none":
            return "none"
        if word == "inherit":
            return "inherit"
        if word in ("revert", "revert-layer"):
            return "revert"
        if word in _CSS_INLINE:
            return "inline"
        if word in _CSS_BLOCK:
            return "block"
        if word == "ruby":
            return "auto"
        return None
    if len(idents) != 2:
        return None
    left, right = idents
    if left in _CSS_OUTSIDE and right in _CSS_INSIDE:
        return _CSS_OUTSIDE[left]
    if right in _CSS_OUTSIDE and left in _CSS_INSIDE:
        return _CSS_OUTSIDE[right]
    if "list-item" in (left, right):
        other = right if left == "list-item" else left
        if other == "inline":
            return "inline"
        if other in ("block", "flow", "flow-root"):
            return "block"
    return None

def _last_display(value):
    value = html.unescape(value)
    tokens = _css_tokens(value)
    parts = []
    cur = []
    for tok in tokens:
        if tok[0] == "semi":
            parts.append(cur)
            cur = []
        else:
            cur.append(tok)
    parts.append(cur)
    normal = None
    important = None
    for part in parts:
        if not part or any(tok[0] == "bad" for tok in part):
            continue
        colon_at = None
        for idx, tok in enumerate(part):
            if tok[0] == "colon":
                colon_at = idx
                break
        if colon_at is None:
            continue
        key = part[:colon_at]
        val = part[colon_at + 1:]
        if key != [("ident", "display")]:
            continue
        if any(tok[0] != "ident" and tok != ("delim", "!") for tok in val):
            continue
        if any(";" in tok[1] or ":" in tok[1] or "!" in tok[1] for tok in val if tok[0] == "ident"):
            continue
        is_important = len(val) >= 2 and val[-2] == ("delim", "!") and val[-1] == ("ident", "important")
        if is_important:
            val = val[:-2]
        if any(tok[0] != "ident" for tok in val):
            continue
        code = _classify_display([tok[1] for tok in val])
        if code is None:
            continue
        if is_important:
            important = code
        else:
            normal = code
    return important if important is not None else normal

def _tag_hides_subtree(attrs):
    display = _last_display(attrs["style"]) if "style" in attrs else None
    if display == "none":
        return True
    if display is not None:
        return False
    return "hidden" in attrs

def _skip_hidden_end(text, start, name, open_els):
    stack = [item[0] for item in open_els]
    depth = 1
    pos = start
    limit = len(text)
    while pos < limit and depth:
        found = HTML_TAG_RE.search(text, pos)
        if not found:
            return limit
        tname = _html_tag_name(found.group(0))
        is_end = found.group(0).startswith("</")
        if is_end:
            if tname == name:
                depth -= 1
                if depth == 0:
                    return found.end()
            elif tname in stack:
                return found.start()
        else:
            closes_hidden = tname in _IMPLICIT_CLOSE.get(name, frozenset())
            if closes_hidden:
                return found.start()
            for anc in stack:
                if tname in _IMPLICIT_CLOSE.get(anc, frozenset()):
                    return found.start()
            if tname == name:
                depth += 1
        pos = found.end()
    return limit

def _handle_html_tag(text, match, open_els):
    tag_raw = match.group(0)
    name = _html_tag_name(tag_raw)
    end = match.end()
    is_end = tag_raw.startswith("</")
    if not is_end and name in _TABLE_PARTS and not any(item[0] == "table" for item in open_els):
        return "", end
    prefix = ""
    if not is_end:
        for idx in range(len(open_els) - 1, -1, -1):
            if name in _IMPLICIT_CLOSE.get(open_els[idx][0], frozenset()):
                closed = open_els[idx:]
                if any(item[1] or item[0] == "p" for item in closed):
                    prefix = " "
                del open_els[idx:]
                break
        else:
            if name in _P_CLOSE and not open_els:
                prefix = " "
            elif name in _P_CLOSE and name not in _VOID_TAGS and not any(item[1] or item[0] in _P_CLOSE for item in open_els):
                prefix = " "
    if name in _GFM_TAGFILTER_NAMES:
        return tag_raw, end
    if is_end:
        found = False
        block = False
        for idx in range(len(open_els) - 1, -1, -1):
            if open_els[idx][0] == name:
                found = True
                block = open_els[idx][1]
                del open_els[idx:]
                break
        if found:
            return (" " if block else ""), end
        if name in _HTML_BREAK_TAGS:
            return " ", end
        return "", end
    attrs = _parse_attrs(tag_raw)
    self_close = tag_raw.rstrip().endswith("/>")
    void = name in _VOID_TAGS or self_close
    display = _last_display(attrs["style"]) if "style" in attrs else None
    if name in _RAW_TEXT_TAGS:
        if void:
            return "", end
        open_els.append((name, False, "inline"))
        close_idx = _skip_hidden_end(text, end, name, open_els)
        for idx in range(len(open_els) - 1, -1, -1):
            if open_els[idx][0] == name:
                del open_els[idx:]
                break
        return "", close_idx
    if _tag_hides_subtree(attrs):
        if void:
            if name == "br":
                return "", end
            return prefix, end
        open_els.append((name, False, "inline"))
        close_idx = _skip_hidden_end(text, end, name, open_els)
        for idx in range(len(open_els) - 1, -1, -1):
            if open_els[idx][0] == name:
                del open_els[idx:]
                break
        return prefix, close_idx
    if display == "inherit":
        used = open_els[-1][2] if open_els else "block"
    elif display == "revert":
        used = "block" if name in _UA_BLOCK_TAGS else "inline"
    elif display == "block":
        used = "block"
    elif display == "inline":
        used = "inline"
    elif display == "auto":
        used = "block" if name in _HTML_BREAK_TAGS else "inline"
    elif display is None:
        used = "block" if name in _HTML_BREAK_TAGS else "inline"
    else:
        used = "inline"
    block = used == "block"
    gap = prefix + (" " if block else "")
    if void:
        return gap, end
    open_els.append((name, block, used))
    return gap, end

def render_md_visible(text, ref_defs=None):
    defs = ref_defs or frozenset()
    open_els = []
    out = []
    plain = []
    i = 0
    L = len(text)
    def flush_plain():
        if plain:
            out.append(_unescape_plain("".join(plain)))
            plain.clear()
    while i < L:
        ch = text[i]
        if ch == "\\" and i + 1 < L:
            nxt = text[i + 1]
            if nxt in ("\r", "\n"):
                flush_plain()
                out.append(" ")
                i += 3 if nxt == "\r" and i + 2 < L and text[i + 2] == "\n" else 2
                continue
            if nxt in MD_ESC_CHARS:
                flush_plain()
                out.append(nxt)
                i += 2
                continue
        if ch == "`":
            bt = i
            while bt < L and text[bt] == "`":
                bt += 1
            cst, cend = _find_close_bt(text, bt, bt - i)
            if cst != -1:
                flush_plain()
                out.append(text[bt:cst])
                i = cend
                continue
            plain.append(text[i:bt])
            i = bt
            continue
        if ch == "<":
            if text.startswith("<!--", i):
                ls = text.rfind("\n", 0, i) + 1
                le = text.find("\n", i)
                if le == -1:
                    le = L
                line_seg = text[ls:le]
                if "|" not in line_seg:
                    if text.startswith("<!-->", i):
                        flush_plain()
                        i += 5
                        continue
                    if text.startswith("<!--->", i):
                        flush_plain()
                        i += 6
                        continue
                is_block_cmt_open = bool(re.match(r"^[ ]{0,3}<!--", line_seg))
                cre = HTML_COMMENT_RE if is_block_cmt_open else HTML_COMMENT_INLINE_RE
                mc = cre.match(text, i)
                if mc:
                    if ("|" in line_seg and (("|" in mc.group(0)) or ("\n" in mc.group(0) and not is_block_cmt_open))) or (_BLANK_LINE_RE.search(mc.group(0)) and not is_block_cmt_open):
                        plain.append(text[i : i + 4])
                        i += 4
                        continue
                    m_h5 = _CMT_END_RE.search(text, i + 4, mc.end())
                    flush_plain()
                    i = m_h5.end() if m_h5 else mc.end()
                    continue
                plain.append(text[i : i + 4])
                i += 4
                continue
            m_pi = HTML_PI_RE.match(text, i)
            if m_pi:
                ls = text.rfind("\n", 0, i) + 1
                le = text.find("\n", i)
                line_seg = text[ls : L if le == -1 else le]
                if _BLANK_LINE_RE.search(m_pi.group(0)) and not re.match(r"^[ ]{0,3}<\?", line_seg):
                    plain.append(text[i : i + 2])
                    i += 2
                    continue
                gt = text.find(">", i + 2, m_pi.end())
                flush_plain()
                i = (gt + 1) if gt != -1 else m_pi.end()
                continue
            m = HTML_TAG_RE.match(text, i)
            if m:
                if _BLANK_LINE_RE.search(m.group(0)):
                    plain.append(ch)
                    i += 1
                    continue
                flush_plain()
                frag, i = _handle_html_tag(text, m, open_els)
                out.append(frag)
                continue
        if ch == "!" and i + 1 < L and text[i + 1] == "[":
            le = _find_label_end(text, i + 2)
            if le != -1:
                j = le + 1
                if j < L and text[j] == "(":
                    dp = _scan_link_dest(text, j)
                    if dp != -1:
                        flush_plain()
                        out.append(render_md_visible(text[i + 2 : le], defs))
                        i = dp + 1
                        continue
                elif j < L and text[j] == "[":
                    if j + 1 < L and text[j + 1] == "]":
                        key = _norm_ref_label(text[i + 2 : le])
                        if key in defs:
                            flush_plain()
                            out.append(render_md_visible(text[i + 2 : le], defs))
                            i = j + 2
                            continue
                    else:
                        re_idx = _find_ref_label_end(text, j + 1)
                        if re_idx != -1:
                            raw_ref = text[j + 1 : re_idx]
                            if raw_ref.strip() and _norm_ref_label(raw_ref) in defs:
                                flush_plain()
                                out.append(render_md_visible(text[i + 2 : le], defs))
                                i = re_idx + 1
                                continue
                    flush_plain()
                    out.append(render_md_visible(text[i + 2 : le], defs) + " ")
                    i = le + 1
                    continue
                else:
                    flush_plain()
                    out.append(render_md_visible(text[i + 2 : le], defs))
                    i = le + 1
                    continue
        if ch == "[":
            le = _find_label_end(text, i + 1)
            if le != -1:
                j = le + 1
                if j < L and text[j] == "(":
                    dp = _scan_link_dest(text, j)
                    if dp != -1:
                        flush_plain()
                        out.append(render_md_visible(text[i + 1 : le], defs))
                        i = dp + 1
                        continue
                elif j < L and text[j] == "[":
                    if j + 1 < L and text[j + 1] == "]":
                        key = _norm_ref_label(text[i + 1 : le])
                        if key in defs:
                            flush_plain()
                            out.append(render_md_visible(text[i + 1 : le], defs))
                            i = j + 2
                            continue
                    else:
                        re_idx = _find_ref_label_end(text, j + 1)
                        if re_idx != -1:
                            raw_ref = text[j + 1 : re_idx]
                            if raw_ref.strip() and _norm_ref_label(raw_ref) in defs:
                                flush_plain()
                                out.append(render_md_visible(text[i + 1 : le], defs))
                                i = re_idx + 1
                                continue
                    flush_plain()
                    out.append(render_md_visible(text[i + 1 : le], defs) + " ")
                    i = le + 1
                    continue
                else:
                    flush_plain()
                    out.append(render_md_visible(text[i + 1 : le], defs))
                    i = le + 1
                    continue
        plain.append(ch)
        i += 1
    flush_plain()
    return "".join(out)

def strip_invis(s):
    return "".join(ch for ch in s if unicodedata.category(ch) not in ("Cf", "Mn") and ch not in EXTRA_INVIS)

def _norm_literal_code(s):
    s = strip_invis(s)
    s = s.translate(CONFUSABLES)
    s = unicodedata.normalize("NFKC", s)
    s = strip_invis(s)
    s = re.sub(r"[\[\x5d]+", "", s)
    s = s.translate(CONFUSABLES)
    s = re.sub(r"[*_`~]+", "", s)
    return s

def normalize_report_line(ln, ref_defs=None):
    return _norm_literal_code(render_md_visible(ln, ref_defs))

def _norm_gfm_table_row(rem, ref_defs=None):
    cells = _gfm_split_cells(rem)
    if not cells:
        return normalize_report_line(rem, ref_defs)
    return " ".join(normalize_report_line(_gfm_unescape_cell(c), ref_defs) for c in cells)

def render_html_visible(text):
    open_els = []
    out = []
    plain = []
    i = 0
    L = len(text)
    def flush_plain():
        if plain:
            out.append(html.unescape("".join(plain)))
            plain.clear()
    while i < L:
        ch = text[i]
        if ch == "<":
            if text.startswith("<!--", i):
                if text.startswith("<!-->", i):
                    flush_plain()
                    i += 5
                    continue
                if text.startswith("<!--->", i):
                    flush_plain()
                    i += 6
                    continue
                mc = HTML_COMMENT_RE.match(text, i)
                if mc:
                    m_h5 = _CMT_END_RE.search(text, i + 4, mc.end())
                    flush_plain()
                    i = m_h5.end() if m_h5 else mc.end()
                    continue
            if text.startswith("<?", i):
                gt = text.find(">", i + 2)
                if gt != -1:
                    flush_plain()
                    i = gt + 1
                    continue
            if text.startswith("<!", i) and i + 2 < L and (text[i + 2].isalpha() or text[i + 2] == "["):
                gt = text.find(">", i + 2)
                if gt != -1:
                    flush_plain()
                    i = gt + 1
                    continue
            m = HTML_TAG_RE.match(text, i)
            if m:
                flush_plain()
                frag, i = _handle_html_tag(text, m, open_els)
                out.append(frag)
                continue
        plain.append(ch)
        i += 1
    flush_plain()
    return "".join(out)

def normalize_report_lines(rtext, ref_defs=None):
    defs = collect_ref_defs(rtext) if ref_defs is None else ref_defs
    out = []
    html_buf = []
    def flush_html():
        if html_buf:
            vis = render_html_visible("\n".join(html_buf))
            for hln in vis.splitlines():
                out.append(_norm_literal_code(hln))
            html_buf.clear()
    for kind, rem in _iter_block_lines(rtext):
        if kind == "html":
            html_buf.append(rem)
            continue
        flush_html()
        if kind == "code":
            out.append(_norm_literal_code(rem))
        elif kind == "table_row":
            out.append(_norm_gfm_table_row(rem, defs))
        else:
            out.append(normalize_report_line(rem, defs))
    flush_html()
    return out

def normalize_report_doc(rtext):
    defs = collect_ref_defs(rtext)
    segs = []
    cur_kind = None
    cur_buf = []
    def flush():
        if cur_buf:
            segs.append((cur_kind, "\n".join(cur_buf)))
            cur_buf.clear()
    for kind, rem in _iter_block_lines(rtext):
        if kind == "table_row":
            flush()
            cur_kind = None
            segs.append(("table_row", rem))
            continue
        eff_kind = kind if kind in ("code", "html") else "block"
        if cur_kind is None or cur_kind == eff_kind:
            cur_kind = eff_kind
            cur_buf.append(rem)
        else:
            flush()
            cur_kind = eff_kind
            cur_buf.append(rem)
    flush()
    normed = []
    for k, seg in segs:
        if k == "code":
            normed.append(_norm_literal_code(seg))
        elif k == "html":
            normed.append(_norm_literal_code(render_html_visible(seg)))
        elif k == "table_row":
            normed.append(_norm_gfm_table_row(seg, defs))
        else:
            normed.append(normalize_report_line(seg, defs))
    return re.sub(r"\s+", " ", " ".join(normed))

def libra_text(*args):
    return subprocess.check_output(("libra",) + args, text=True)

def libra_bytes(*args):
    return subprocess.check_output(("libra",) + args)

def need_hex(name, n):
    val = os.environ[name].strip()
    if re.fullmatch(r"[0-9a-f]{%d}" % n, val) is None:
        sys.exit(name + " must be " + str(n) + " hex")
    return val

def outside_file(raw_path, label, repo_root):
    if not isinstance(raw_path, str):
        sys.exit(label + " path must be string")
    raw = raw_path.strip()
    if not raw:
        sys.exit(label + " path is required")
    p_in = Path(raw)
    if not p_in.is_absolute():
        sys.exit(label + " must be absolute path: " + raw)
    p = p_in.resolve()
    if p.is_relative_to(repo_root):
        sys.exit(label + " must reside outside repo cwd")
    peer_name = "mega2" if repo_root.name == "megaui" else "megaui"
    peer_repo = repo_root.parent / peer_name
    if peer_repo.is_dir() and p.is_relative_to(peer_repo.resolve()):
        sys.exit(f"{label} must reside outside peer {peer_name} repo")
    if not p.is_file():
        sys.exit(label + " file not found: " + str(p))
    return p

def bind_receipt_and_override(rec_raw, env_key, label, repo_root):
    rec_p = outside_file(rec_raw, f"receipt.{label}", repo_root)
    env_raw = os.environ.get(env_key, "").strip()
    if env_raw:
        env_p = outside_file(env_raw, env_key, repo_root)
        if not os.path.samefile(rec_p, env_p):
            sys.exit(f"{env_key} overrides receipt.{label} to a different file")
    return rec_p

def extract_protected_slices(text):
    lines = text.splitlines(keepends=True)
    targets = ("## 文档职责", "## 评审结论与修订记录", "## 已决议设计决策", "## 任务卡", "## 测试矩阵", "## 实施证据汇总", "## 非目标与延后项", "## 完成判据")
    found = {t: [] for t in targets}
    in_fence = False
    fence_ch = ""
    fence_len = 0
    for i, ln in enumerate(lines):
        body = ln.rstrip("\r\n")
        if not in_fence:
            fo = is_fence_open(body)
            if fo:
                in_fence = True
                fence_ch, fence_len = fo
                continue
        else:
            if is_fence_close(body, fence_ch, fence_len):
                in_fence = False
                fence_ch = ""
                fence_len = 0
            continue
        if re.match(r"^(?:[ ]{4,}|\t)", body):
            continue
        st = body.strip()
        for t in targets:
            if t == "## 非目标与延后项":
                if st == t or st.startswith(t + "（") or st.startswith(t + "("):
                    found[t].append(i)
            elif st == t:
                found[t].append(i)
    for t in targets:
        if len(found[t]) != 1:
            sys.exit("invalid unique slice heading: " + t)
    i_doc, i_rev, i_dec, i_cards, i_mat, i_ev, i_def, i_done = (found[t][0] for t in targets)
    if not (i_doc < i_rev < i_dec < i_cards < i_mat < i_ev < i_def < i_done):
        sys.exit("invalid slice ordering")
    return (
        "".join(lines[:i_rev]),
        "".join(lines[i_dec:i_cards]),
        "".join(lines[i_cards:i_mat]),
        "".join(lines[i_mat:i_ev]),
        "".join(lines[i_def:i_done]),
        "".join(lines[i_done:]),
    )

def canonicalize_normative_slice(text, *, is_cards=False):
    out = []
    in_card = not is_cards
    in_fence = False
    fence_ch = ""
    fence_len = 0
    for ln in text.splitlines(keepends=True):
        if ln.endswith("\r\n"):
            body, nl = ln[:-2], "\r\n"
        elif ln.endswith("\n"):
            body, nl = ln[:-1], "\n"
        else:
            body, nl = ln, ""
        if not in_fence:
            fo = is_fence_open(body)
            if fo:
                in_fence = True
                fence_ch, fence_len = fo
                out.append("TEXT:" + body + nl)
                continue
        else:
            out.append("TEXT:" + body + nl)
            if is_fence_close(body, fence_ch, fence_len):
                in_fence = False
                fence_ch = ""
                fence_len = 0
            continue
        if is_cards and CARD_HEAD_RE.match(body):
            in_card = True
            out.append("TEXT:" + body + nl)
            continue
        if is_cards and in_card and body.startswith("**Lifecycle / Acceptance:**"):
            m = LIFECYCLE_RE.fullmatch(body)
            if not m or (m.group(1), m.group(2)) not in VALID_LIFECYCLE_PAIRS:
                sys.exit("illegal Lifecycle / Acceptance transition in normative slice: " + body)
            out.append("LIFECYCLE:" + nl)
        elif in_card and (cb := CHECKBOX_RE.fullmatch(body)):
            out.append(f"CHECKBOX:{len(cb.group(1))}:{cb.group(1)}\x00{cb.group(3)}{nl}")
        else:
            out.append("TEXT:" + body + nl)
    return "".join(out)

def canonicalize_protected_plan(text):
    prefix, pre_cards, cards, post_cards, deferred, completion = extract_protected_slices(text)
    parts = (
        ("PREFIX", prefix),
        ("NORMATIVE_PRE_CARDS", pre_cards),
        ("CARDS", canonicalize_normative_slice(cards, is_cards=True)),
        ("NORMATIVE_POST_CARDS", post_cards),
        ("DEFERRED", deferred),
        ("COMPLETION", canonicalize_normative_slice(completion, is_cards=False)),
    )
    return "".join(f"{tag}:{len(val.encode('utf-8'))}:{val}\n" for tag, val in parts)

def verify_review_log(plan_src, label, active_round, self_sha, peer_sha, c_sha, x_sha, plan_version=ACTIVE_PLAN_VERSION, c_p2_total=None, x_p2_total=None):
    if type(c_p2_total) is not int or type(x_p2_total) is not int or c_p2_total < 0 or x_p2_total < 0:
        sys.exit(f"{label} verify_review_log requires valid non-negative c_p2_total and x_p2_total")
    lines = strip_unfenced_html_comments(plan_src.splitlines())
    heads = []
    in_fence = False
    fence_ch = ""
    fence_len = 0
    sec_lines = []
    collecting = False
    for i, ln in enumerate(lines):
        if not in_fence:
            fo = is_fence_open(ln)
            if fo:
                in_fence = True
                fence_ch, fence_len = fo
                if collecting:
                    sec_lines.append((True, ln))
                continue
        else:
            if collecting:
                sec_lines.append((True, ln))
            if is_fence_close(ln, fence_ch, fence_len):
                in_fence = False
                fence_ch = ""
                fence_len = 0
            continue
        if _REV_BAD_HTML_TAG_RE.search(_strip_inline_code(ln)):
            sys.exit(f"{label} forbidden raw HTML container tag in plan: {ln}")
        if re.fullmatch(r"[ ]{0,3}##[ \t]+Review log(?:[ \t]+#+)?[ \t]*", ln):
            heads.append(i)
            collecting = True
            continue
        if collecting and re.match(r"^[ ]{0,3}##[ \t]+", ln):
            collecting = False
        if collecting:
            sec_lines.append((False, ln))
    if len(heads) != 1:
        sys.exit(f"{label} invalid Review log heading count: {len(heads)}")
    tables = []
    cur_tbl = []
    non_tbl_lines = []
    for fenced, ln in sec_lines:
        if fenced:
            if cur_tbl:
                tables.append(cur_tbl)
                cur_tbl = []
            continue
        if _REV_BAD_HTML_TAG_RE.search(_strip_inline_code(ln)):
            sys.exit(f"{label} forbidden raw HTML container tag in Review log: {ln}")
        if re.match(r"^[ ]{4,}", ln) and "|" in ln:
            sys.exit(f"{label} 4-space indented fake table row in Review log: {ln}")
        if re.match(r"^[ ]{0,3}\|.*\|[ \t]*$", ln):
            cur_tbl.append(ln)
        else:
            if cur_tbl:
                tables.append(cur_tbl)
                cur_tbl = []
            if "|" in ln and ln.strip():
                sys.exit(f"{label} pipe-omitted or malformed table row in Review log: {ln}")
            non_tbl_lines.append(ln)
    if cur_tbl:
        tables.append(cur_tbl)
    if len(tables) != 1:
        sys.exit(f"{label} expected exact 1 unfenced Review log table, found {len(tables)}")
    er05_spec_re = re.compile(
        r"Result 只允许 `PASS` 或 `FAIL`。`FAIL` 必须列出 P0/P1 条目并在下一轮复审关闭；"
        r"P2 可由具名责任人书面接受(?:为 residual risk)?，但不改变本轮 `FAIL` 记录（`?ER-05`?）。"
    )
    tmpl_spec_re = re.compile(
        r"活动轮强类型行格式（固定 6 列，无额外自由文本；`?P2`? 计数取该评审报告 L1\+L2 之和，为 0 写 `P2=0`，非零写 `P2=<n> \(accepted by <owner>\)`，动词限 `accepted`/`closed`/`fixed` 且 `<owner>` 限 `\[A-Za-z0-9_.-\]+`）："
        r"Round 为 `R[1-9]\d*（Claude Code）` 或 `R[1-9]\d*（Codex）`，Scope 为 `frozen v0\.\d+ \(mega2 \+ megaui \+ 5 ledgers\)`，"
        r"Result 为 `PASS`，P0/P1 为 `P0=0, P1=0`，P2 处置按前述格式，Evidence 为 `mega2_sha=<64-hex>; megaui_sha=<64-hex>; report_sha=<64-hex>`。"
    )
    def _rev_raw_sp(raw_s):
        n = unicodedata.normalize("NFKC", strip_invis(raw_s)).translate(CONFUSABLES)
        n = re.sub(r"_+", " ", n)
        return re.sub(r"[`*~]+", "", n)
    m_act_num = re.fullmatch(r"R([1-9]\d*)", active_round)
    active_num = int(m_act_num.group(1)) if m_act_num else 0
    for pln in non_tbl_lines:
        s_pln = pln.strip()
        if er05_spec_re.fullmatch(s_pln) or tmpl_spec_re.fullmatch(s_pln):
            continue
        pln_norm = normalize_report_line(pln)
        pln_raw_sp = _rev_raw_sp(pln)
        for cand_txt in (pln_norm, pln_raw_sp):
            for seg in re.split(r"[。！？；;\n]+|\.(?:\s+|$)", cand_txt):
                if not seg.strip():
                    continue
                seg_sp = re.sub(r"_+", " ", seg)
                if not (REV_CONFLICT_RE.search(seg) or REV_CONFLICT_RE.search(seg_sp)):
                    continue
                if re.search(rf"(?<![A-Za-z0-9]){re.escape(active_round)}(?![A-Za-z0-9])", seg_sp):
                    sys.exit(f"{label} conflicting {active_round} failure text in Review log: {seg.strip()}")
                prior_rounds = [int(n) for n in re.findall(r"(?<![A-Za-z0-9])R([1-9]\d*)(?![A-Za-z0-9])", seg_sp)]
                if not prior_rounds or any(n >= active_num for n in prior_rounds):
                    sys.exit(f"{label} unattributed or active-round failure text in Review log: {seg.strip()}")
    review_lines = tables[0]
    if len(review_lines) < 2:
        sys.exit(f"{label} missing Review log table rows")
    hdr_cells = [c.strip() for c in review_lines[0].strip().strip("|").split("|")]
    sep_cells = [c.strip() for c in review_lines[1].strip().strip("|").split("|")]
    if hdr_cells != ["Round", "Scope", "Result", "P0/P1", "P2 处置", "Evidence"]:
        sys.exit(f"{label} malformed Review log header columns: {hdr_cells}")
    if len(sep_cells) != 6 or not all(re.fullmatch(r":?-+:?", c) for c in sep_cells):
        sys.exit(f"{label} malformed Review log separator row: {review_lines[1]}")
    counts = {"Claude Code": 0, "Codex": 0}
    round_pat = re.compile(r"(R[1-9]\d*)\s*[（(]\s*(Claude Code|Codex)\s*[）)]")
    lbl_low = label.lower()
    is_mu = "megaui" in lbl_low
    if is_mu == ("mega2" in lbl_low):
        sys.exit(f"{label} verify_review_log label must uniquely identify mega2 or megaui")
    want_m2 = peer_sha if is_mu else self_sha
    want_mu = self_sha if is_mu else peer_sha
    want_scope = f"frozen {plan_version} (mega2 + megaui + 5 ledgers)"
    for ln in review_lines[2:]:
        cells = [c.strip() for c in ln.strip().strip("|").split("|")]
        if len(cells) != 6:
            sys.exit(f"{label} malformed Review log row (expected 6 cells): {ln}")
        c0_raw = cells[0].replace("`", "").strip()
        c0_norm = " ".join(normalize_report_line(cells[0]).split())
        m_round = round_pat.fullmatch(c0_norm)
        if not m_round:
            sys.exit(f"{label} unrecognized Review log Round cell: {cells[0]}")
        r_tag, reviewer = m_round.group(1), m_round.group(2)
        r_num = int(r_tag[1:])
        if r_num < 1 or r_num > active_num:
            sys.exit(f"{label} out-of-range Review log round {r_tag} > {active_round}: {cells[0]}")
        norm_cells = [" ".join(normalize_report_line(c).split()) for c in cells]
        raw_sp_cells = [" ".join(_rev_raw_sp(c).split()) for c in cells]
        if r_num < active_num:
            for ci, (nc, rc) in enumerate(zip(norm_cells, raw_sp_cells)):
                for sp_chk in (re.sub(r"_+", " ", nc), rc):
                    if re.search(rf"(?<![A-Za-z0-9]){re.escape(active_round)}(?![A-Za-z0-9])", sp_chk) and (REV_CONFLICT_RE.search(nc) or REV_CONFLICT_RE.search(sp_chk)):
                        sys.exit(f"{label} conflicting {active_round} text inside prior {r_tag} row col {ci}: {cells[ci]}")
            row_joined = " ".join(norm_cells)
            row_raw_sp = " ".join(raw_sp_cells)
            for row_chk in (re.sub(r"_+", " ", row_joined), row_raw_sp):
                if re.search(rf"(?<![A-Za-z0-9]){re.escape(active_round)}(?![A-Za-z0-9])", row_chk) and (REV_CONFLICT_RE.search(row_joined) or REV_CONFLICT_RE.search(row_chk)):
                    sys.exit(f"{label} conflicting {active_round} failure text split across prior {r_tag} row cells: {ln}")
            continue
        if not round_pat.fullmatch(c0_raw):
            sys.exit(f"{label} obfuscated active-round Round cell: {cells[0]}")
        c1 = " ".join(cells[1].replace("`", "").split())
        if c1 != want_scope:
            sys.exit(f"{label} untyped or wrong-version Scope cell in active {active_round} ({reviewer}): {cells[1]!r} != {want_scope!r}")
        for ci, (raw_cell, nc, rc) in enumerate(zip(cells, norm_cells, raw_sp_cells)):
            if "`" in raw_cell.replace("``", "") and not (raw_cell.startswith("`") and raw_cell.endswith("`") and raw_cell.count("`") == 2):
                sys.exit(f"{label} malformed backticks in active {active_round} col {ci}: {raw_cell}")
            nc_sp = re.sub(r"_+", " ", nc)
            if REV_CONFLICT_RE.search(nc) or REV_CONFLICT_RE.search(nc_sp) or REV_CONFLICT_RE.search(rc):
                sys.exit(f"{label} conflicting status token in active {active_round} row col {ci}: {raw_cell}")
        if c0_raw != f"{active_round}（{reviewer}）":
            sys.exit(f"{label} untyped active {active_round} Round cell: {cells[0]}")
        res_raw = " ".join(cells[2].replace("`", "").split())
        p01_raw = " ".join(cells[3].replace("`", "").split())
        p2_raw = " ".join(cells[4].replace("`", "").split())
        ev_raw = " ".join(cells[5].replace("`", "").split())
        if res_raw != "PASS" or norm_cells[2] != "PASS":
            sys.exit(f"{label} active {active_round} Result must be exact PASS: {cells[2]}")
        if p01_raw != "P0=0, P1=0" or norm_cells[3] != "P0=0, P1=0":
            sys.exit(f"{label} active {active_round} P0/P1 must be exact 'P0=0, P1=0': {cells[3]}")
        exp_p2_n = c_p2_total if reviewer == "Claude Code" else x_p2_total
        if exp_p2_n == 0:
            if p2_raw != "P2=0" or norm_cells[4] != "P2=0":
                sys.exit(f"{label} active {active_round} P2 count mismatch for {reviewer} (report total=0, expected 'P2=0'): {cells[4]}")
        else:
            m_p2_acc = re.fullmatch(rf"P2={exp_p2_n} \((?:accepted|closed|fixed) by [A-Za-z0-9_.-]+\)", p2_raw)
            if not m_p2_acc or norm_cells[4] != p2_raw.replace("_", ""):
                sys.exit(f"{label} active {active_round} P2 count/disposition mismatch for {reviewer} (report total={exp_p2_n}): {cells[4]}")
        m_ev = re.fullmatch(r"mega2_sha=([0-9a-f]{64}); megaui_sha=([0-9a-f]{64}); report_sha=([0-9a-f]{64})", ev_raw)
        if not m_ev or norm_cells[5] != ev_raw.replace("_", ""):
            sys.exit(f"{label} untyped active {active_round} Evidence cell: {cells[5]}")
        want_rep = c_sha if reviewer == "Claude Code" else x_sha
        if m_ev.group(1) != want_m2 or m_ev.group(2) != want_mu or m_ev.group(3) != want_rep:
            sys.exit(f"{label} active {active_round} Evidence SHA mismatch for {reviewer}: {ev_raw}")
        counts[reviewer] += 1
    if counts != {"Claude Code": 1, "Codex": 1}:
        sys.exit(f"{label} requires exact 1 Claude Code PASS row and 1 Codex PASS row for {active_round}: {counts}")

plan_base = need_hex("PLAN_BASE", 40)
expected = need_hex("EXPECTED_PLAN_BLOB_SHA256", 64)
reviewed_expected = need_hex("REVIEWED_PLAN_BLOB_SHA256", 64)
mega2_reviewed_expected = need_hex("MEGA2_REVIEWED_PLAN_BLOB_SHA256", 64)
if reviewed_expected == mega2_reviewed_expected:
    sys.exit("megaui and mega2 reviewed plan hashes must differ")
repo_root = Path.cwd().resolve()

receipt_path = outside_file(os.environ.get("APPROVED_REVIEW_RECEIPT", ""), "APPROVED_REVIEW_RECEIPT", repo_root)
receipt = json.loads(receipt_path.read_text(encoding="utf-8"))
if receipt.get("claude_verdict") != "PASS" or receipt.get("codex_verdict") != "PASS":
    sys.exit("receipt verdicts must both be PASS")
if receipt.get("p0") != 0 or receipt.get("p1") != 0:
    sys.exit("receipt p0/p1 must both be 0")
review_round = str(receipt.get("review_round", "")).strip()
if review_round != ACTIVE_REVIEW_ROUND:
    sys.exit(f"receipt review_round must equal {ACTIVE_REVIEW_ROUND}: {review_round!r}")

def validate_subrecord(rec, label, root):
    if not isinstance(rec, dict):
        sys.exit(f"receipt missing {label} sub-record dict")
    for k in ("plan_blob_sha256", "reviewed_plan_blob_sha256", "normative_slice_sha256"):
        v = rec.get(k)
        if not isinstance(v, str) or HEX64.fullmatch(v) is None:
            sys.exit(f"receipt {label}.{k} must be 64-hex string")
    outside_file(rec.get("reviewed_plan_blob_path"), f"receipt.{label}.reviewed_plan_blob_path", root)

m2_rec = receipt.get("mega2")
mu_rec = receipt.get("megaui")
validate_subrecord(m2_rec, "mega2", repo_root)
validate_subrecord(mu_rec, "megaui", repo_root)
for pk, sk in (("claude_report_path", "claude_report_sha256"), ("codex_report_path", "codex_report_sha256")):
    outside_file(receipt.get(pk), f"receipt.{pk}", repo_root)
    rs_raw = receipt.get(sk)
    if not isinstance(rs_raw, str) or HEX64.fullmatch(rs_raw) is None:
        sys.exit(f"receipt {sk} must be 64-hex string")

if mu_rec.get("plan_blob_sha256") != expected:
    sys.exit("receipt megaui plan_blob_sha256 mismatch")
if mu_rec.get("reviewed_plan_blob_sha256") != reviewed_expected:
    sys.exit("receipt megaui reviewed_plan_blob_sha256 mismatch")
if m2_rec.get("reviewed_plan_blob_sha256") != mega2_reviewed_expected:
    sys.exit("receipt mega2 reviewed_plan_blob_sha256 mismatch")

r_plan_base = str(mu_rec.get("plan_base", "")).strip()
if HEX40.fullmatch(r_plan_base) is None:
    sys.exit("receipt megaui plan_base must be 40 hex")
rebased_from = str(mu_rec.get("rebased_from_plan_base", "")).strip()

reviewed_file = bind_receipt_and_override(
    mu_rec.get("reviewed_plan_blob_path"),
    "REVIEWED_PLAN_BLOB_FILE",
    "megaui.reviewed_plan_blob_path",
    repo_root,
)
reviewed_bytes = reviewed_file.read_bytes()
if hashlib.sha256(reviewed_bytes).hexdigest() != reviewed_expected:
    sys.exit("REVIEWED_PLAN_BLOB_FILE sha256 mismatch")
reviewed_text = reviewed_bytes.decode("utf-8")
_, _, reviewed_slice, _, _, _ = extract_protected_slices(reviewed_text)
reviewed_canon_plan = canonicalize_protected_plan(reviewed_text)
reviewed_slice_sha = hashlib.sha256(reviewed_canon_plan.encode("utf-8")).hexdigest()
if mu_rec.get("normative_slice_sha256") != reviewed_slice_sha:
    sys.exit("receipt megaui normative_slice_sha256 mismatch")

m2_reviewed_file = bind_receipt_and_override(
    m2_rec.get("reviewed_plan_blob_path"),
    "MEGA2_REVIEWED_PLAN_BLOB_FILE",
    "mega2.reviewed_plan_blob_path",
    repo_root,
)
m2_reviewed_bytes = m2_reviewed_file.read_bytes()
if hashlib.sha256(m2_reviewed_bytes).hexdigest() != mega2_reviewed_expected:
    sys.exit("MEGA2_REVIEWED_PLAN_BLOB_FILE sha256 mismatch")
m2_reviewed_canon_sha = hashlib.sha256(
    canonicalize_protected_plan(m2_reviewed_bytes.decode("utf-8")).encode("utf-8")
).hexdigest()
if m2_rec.get("normative_slice_sha256") != m2_reviewed_canon_sha:
    sys.exit("receipt mega2 normative_slice_sha256 mismatch")

_JOIN = r"""[\s_.\-/\u2010-\u2015\u2212\u00b7\u2027\u30fb+,:\\;|'()"\u2e3a\u30fc\u2043\u02d7]*"""
HEADER_FIELD_PATS = (
    ("mega2 Verdict", re.compile(rf"(?<![A-Za-z0-9])mega2{_JOIN}verdict{_JOIN}[:：]", re.I)),
    ("megaui Verdict", re.compile(rf"(?<![A-Za-z0-9])megaui{_JOIN}verdict{_JOIN}[:：]", re.I)),
    ("Overall Verdict", re.compile(rf"(?<![A-Za-z0-9])[o0]verall{_JOIN}verdict{_JOIN}[:：]", re.I)),
    ("mega2 reviewed_plan_blob_sha256", re.compile(rf"(?<![A-Za-z0-9])mega2{_JOIN}reviewed{_JOIN}plan{_JOIN}bl[o0]b{_JOIN}sha256{_JOIN}[:：]", re.I)),
    ("megaui reviewed_plan_blob_sha256", re.compile(rf"(?<![A-Za-z0-9])megaui{_JOIN}reviewed{_JOIN}plan{_JOIN}bl[o0]b{_JOIN}sha256{_JOIN}[:：]", re.I)),
)

seen_reports = {}
for role_tok, who, env_key, rec_path_key, rec_sha_key in (
    ("claude", "Claude Code", "CLAUDE_REVIEW_REPORT", "claude_report_path", "claude_report_sha256"),
    ("codex", "Codex", "CODEX_REVIEW_REPORT", "codex_report_path", "codex_report_sha256"),
):
    rp = bind_receipt_and_override(receipt.get(rec_path_key), env_key, rec_path_key, repo_root)
    if role_tok not in rp.name.lower():
        sys.exit(f"{env_key} filename must identify {role_tok}: {rp.name}")
    rbytes = rp.read_bytes()
    rsha = hashlib.sha256(rbytes).hexdigest()
    exp_rsha = str(receipt.get(rec_sha_key, "")).strip()
    if HEX64.fullmatch(exp_rsha) is None or rsha != exp_rsha:
        sys.exit(f"{env_key} sha256 mismatch")
    rtext = rbytes.decode("utf-8")
    for cm in re.finditer(r"<!--(?!>|->)(.*?)--!?>", rtext, re.S):
        payload = cm.group(1)
        if re.search(r"(?i)<[A-Za-z/]|\b(?:PASS|FAIL)\b|Verdict:|reviewed_plan_blob_sha256:", payload):
            sys.exit(f"{env_key} comment hides protected text")
        for header in [ln.strip() for ln in rtext.splitlines() if ln.strip()][:5]:
            if len(header) > 20 and header in payload:
                sys.exit(f"{env_key} comment hides a header line")
    verdict_lines = [ln.strip() for ln in rtext.splitlines() if ln.strip()][:5]
    if len(verdict_lines) < 5:
        sys.exit(f"{env_key} missing 5 ordered top header lines")
    m_v1 = re.fullmatch(r"mega2 Verdict: PASS \(P0=0, P1=0, P2=(\d+)\)", verdict_lines[0])
    if not m_v1:
        sys.exit(f"{env_key} line 1 invalid: {verdict_lines[0]}")
    m_v2 = re.fullmatch(r"megaui Verdict: PASS \(P0=0, P1=0, P2=(\d+)\)", verdict_lines[1])
    if not m_v2:
        sys.exit(f"{env_key} line 2 invalid: {verdict_lines[1]}")
    if not re.fullmatch(r"Overall Verdict: PASS", verdict_lines[2]):
        sys.exit(f"{env_key} line 3 invalid: {verdict_lines[2]}")
    m_m2 = re.fullmatch(r"mega2 reviewed_plan_blob_sha256: ([0-9a-f]{64})", verdict_lines[3])
    if not m_m2:
        sys.exit(f"{env_key} line 4 invalid mega2 reviewed_plan_blob_sha256 header: {verdict_lines[3]}")
    m_mu = re.fullmatch(r"megaui reviewed_plan_blob_sha256: ([0-9a-f]{64})", verdict_lines[4])
    if not m_mu:
        sys.exit(f"{env_key} line 5 invalid megaui reviewed_plan_blob_sha256 header: {verdict_lines[4]}")
    if m_m2.group(1) != mega2_reviewed_expected:
        sys.exit(f"{env_key} top header mega2 hash {m_m2.group(1)} != {mega2_reviewed_expected}")
    if m_mu.group(1) != reviewed_expected:
        sys.exit(f"{env_key} top header megaui hash {m_mu.group(1)} != {reviewed_expected}")
    if m_m2.group(1) == m_mu.group(1):
        sys.exit(f"{env_key} mega2 and megaui top header hashes must differ")
    ref_defs = collect_ref_defs(rtext)
    norm_lines = normalize_report_lines(rtext, ref_defs)
    norm_doc = normalize_report_doc(rtext)
    for field_name, fpat in HEADER_FIELD_PATS:
        total_hits = sum(len(fpat.findall(nl)) for nl in norm_lines)
        doc_hits = len(fpat.findall(norm_doc))
        if total_hits != 1 or doc_hits != 1:
            sys.exit(f"{env_key} duplicate or missing declaration for {field_name}: line_count={total_hits} doc_count={doc_hits}")
    seen_reports[who] = (rp, rsha, rbytes, int(m_v1.group(1)) + int(m_v2.group(1)))

c_rp, c_sha, c_bytes, c_p2_total = seen_reports["Claude Code"]
x_rp, x_sha, x_bytes, x_p2_total = seen_reports["Codex"]
if c_rp == x_rp or os.path.samefile(c_rp, x_rp) or c_sha == x_sha or c_bytes == x_bytes:
    sys.exit("CLAUDE_REVIEW_REPORT and CODEX_REVIEW_REPORT must be distinct independent files and contents")

if rebased_from:
    if HEX40.fullmatch(rebased_from) is None or rebased_from == plan_base:
        sys.exit("invalid receipt rebased_from_plan_base")
    if r_plan_base != plan_base:
        sys.exit("rebased receipt plan_base mismatch")
    orig_raw = mu_rec.get("original_receipt_path") or receipt.get("original_receipt_path")
    orig_path = bind_receipt_and_override(orig_raw, "ORIGINAL_REVIEW_RECEIPT", "original_receipt_path", repo_root)
    orig_bytes = orig_path.read_bytes()
    orig = json.loads(orig_bytes.decode("utf-8"))
    orig_sha = hashlib.sha256(orig_bytes).hexdigest()
    exp_osha = str(mu_rec.get("original_receipt_sha256") or receipt.get("original_receipt_sha256") or "").strip()
    if HEX64.fullmatch(exp_osha) is None or exp_osha != orig_sha:
        sys.exit("original_receipt_sha256 missing or mismatch")
    orig_m2 = orig.get("mega2") or {}
    orig_mu = orig.get("megaui") or {}
    for got, want, label in (
        (orig_mu.get("plan_base"), rebased_from, "megaui.plan_base"),
        (orig.get("claude_verdict"), "PASS", "claude_verdict"),
        (orig.get("codex_verdict"), "PASS", "codex_verdict"),
        (orig.get("p0"), 0, "p0"),
        (orig.get("p1"), 0, "p1"),
        (orig.get("review_round"), review_round, "review_round"),
        (orig_mu.get("reviewed_plan_blob_sha256"), reviewed_expected, "megaui.reviewed_plan_blob_sha256"),
        (orig_mu.get("normative_slice_sha256"), reviewed_slice_sha, "megaui.normative_slice_sha256"),
        (orig_m2.get("reviewed_plan_blob_sha256"), mega2_reviewed_expected, "mega2.reviewed_plan_blob_sha256"),
        (orig_m2.get("normative_slice_sha256"), m2_reviewed_canon_sha, "mega2.normative_slice_sha256"),
        (orig.get("claude_report_sha256"), receipt.get("claude_report_sha256"), "claude_report_sha256"),
        (orig.get("codex_report_sha256"), receipt.get("codex_report_sha256"), "codex_report_sha256"),
    ):
        if got != want:
            sys.exit(f"ORIGINAL_REVIEW_RECEIPT mismatch for {label}")
    rebased_blob = libra_bytes("show", "--no-pager", plan_base + ":docs/plan/plan-20261212-kubernetes-readiness.md")
    if hashlib.sha256(rebased_blob).hexdigest() != str(orig_mu.get("plan_blob_sha256", "")):
        sys.exit("rebased PLAN_BASE megaui plan blob sha256 mismatch vs ORIGINAL_REVIEW_RECEIPT")
elif r_plan_base != plan_base:
    sys.exit("receipt megaui plan_base mismatch")

head = libra_text("merge-base", "--no-pager", "HEAD", "HEAD").strip()
if HEX40.fullmatch(head) is None:
    sys.exit("HEAD is not 40 hex")
if libra_text("merge-base", "--no-pager", plan_base, "HEAD").strip() != plan_base:
    sys.exit("PLAN_BASE is not an ancestor of HEAD")
if os.environ.get("PLAN_AMENDMENT_SHA") or any(r.get("amendment_sha") for r in (mu_rec, m2_rec)):
    sys.exit("plan amendments require a new reviewed baseline and complete replay")

def verify_review_base(name, record, chain_base, chain_digest, predecessor):
    root = repo_root.parent / name
    def vcs(*args):
        return subprocess.check_output(["libra", "--no-pager", *args], cwd=root)
    plan = ":docs/plan/plan-20261212-kubernetes-readiness.md"
    if record.get("plan_base") != chain_base or hashlib.sha256(vcs("show", chain_base + plan)).hexdigest() != chain_digest:
        sys.exit(name + " original chain base or plan bytes changed")
    reviewed = record.get("review_base")
    if not isinstance(reviewed, str) or not HEX40.fullmatch(reviewed):
        sys.exit(name + " missing signed review_base")
    if vcs("merge-base", reviewed, "HEAD").decode().strip() != reviewed or vcs("merge-base", chain_base, predecessor).decode().strip() != chain_base:
        sys.exit(name + " paired review ancestry mismatch")
    header, sep, body = vcs("log", "-n", "1", "--pretty=raw", reviewed).decode().partition("\n\n")
    if not sep or re.findall(r"(?m)^parent (\S+)$", header) != [predecessor] or not re.search(r"(?m)^gpgsig \S", header):
        sys.exit(name + " review signature or predecessor mismatch")
    if body.strip().splitlines()[0] != "docs(plan): freeze R77 paired readiness review" or not re.search(r"(?m)^\s*Signed-off-by: [^\n]+ <[^>\n]+>\s*\Z", body):
        sys.exit(name + " review subject or DCO mismatch")
    changed = vcs("diff", "--name-only", predecessor, reviewed).decode().splitlines()
    if len(changed) != 3 or set(changed) != DOCS:
        sys.exit(name + " review must touch exactly three plan documents")
    if hashlib.sha256(vcs("show", reviewed + plan)).hexdigest() != record["plan_blob_sha256"]:
        sys.exit(name + " signed review plan bytes changed")
    return reviewed

verify_review_base("mega2", m2_rec, "6b3311a2d4fa228f77c051e2dcbefe2f788cbb57", "2bbdbf7b02a9f3e316a6d2edb02078d49f859f6de2df3012c51ee3fdf3c9d4a1", "d966006ba2c304617a1274a524e526138a6d4485")
auth_sha = verify_review_base("megaui", mu_rec, "c554ad5f0580013973133568e9c1f1170f444a34", "3a77e460d0ea563d9f3f101e5a806b2bb0af727e3cd76657b04e04f5afa2f854", "082bcf77e34a6ff4aa4125bdc03ff3d3a975a49e")

def verify_partner_plan(revision):
    peer_bytes = subprocess.check_output(["libra", "--no-pager", "show", revision + ":docs/plan/plan-20261212-kubernetes-readiness.md"], cwd=repo_root.parent / "mega2")
    peer_text = peer_bytes.decode("utf-8")
    if hashlib.sha256(canonicalize_protected_plan(peer_text).encode()).hexdigest() != m2_reviewed_canon_sha:
        sys.exit("partner protected projection changed")
    verify_review_log(peer_text, "partner mega2 plan", review_round, mega2_reviewed_expected, reviewed_expected, c_sha, x_sha, ACTIVE_PLAN_VERSION, c_p2_total, x_p2_total)

verify_partner_plan(m2_rec["review_base"])

plan_bytes = libra_bytes(
    "show", "--no-pager",
    auth_sha + ":docs/plan/plan-20261212-kubernetes-readiness.md",
)
if hashlib.sha256(plan_bytes).hexdigest() != expected:
    sys.exit("megaui plan blob sha256 mismatch")

plan_text = plan_bytes.decode("utf-8")
if canonicalize_protected_plan(plan_text) != reviewed_canon_plan:
    sys.exit("megaui canonical protected projection mutated after independent review")
verify_review_log(plan_text, "authored megaui plan", review_round, reviewed_expected, mega2_reviewed_expected, c_sha, x_sha, ACTIVE_PLAN_VERSION, c_p2_total, x_p2_total)

staged_plan_text = libra_bytes(
    "show", "--no-pager", ":docs/plan/plan-20261212-kubernetes-readiness.md"
).decode("utf-8")
if canonicalize_protected_plan(staged_plan_text) != reviewed_canon_plan:
    sys.exit("staged megaui plan canonical protected projection mutated relative to reviewed snapshot")
verify_review_log(staged_plan_text, "staged megaui plan", review_round, reviewed_expected, mega2_reviewed_expected, c_sha, x_sha, ACTIVE_PLAN_VERSION, c_p2_total, x_p2_total)

cached_head = [n.strip() for n in libra_text("diff", "--no-pager", "--cached", "--name-only").splitlines() if n.strip()]
phase = os.environ.get("MEGAUI_PRE_PUSH", "0")
approved_tree = need_hex("MEGAUI_FROZEN_TREE", 40)
index_tree = libra_text("write-tree", "--no-pager").strip()
if phase not in ("0", "1") or index_tree != approved_tree:
    sys.exit("KUI-13 requires the exact pre-commit index tree")
if phase == "0":
    if set(cached_head) != DOCS or len(cached_head) != 3:
        sys.exit("KUI-13 must stage exactly the three plan docs")
elif cached_head or libra_text("rev-parse", "--no-pager", "--verify", "HEAD^{tree}").strip() != approved_tree:
    sys.exit("KUI-13 committed tree or index drift")


names = libra_text("diff", "--no-pager", "--cached", "--name-only", plan_base)
changed = [n.strip() for n in names.splitlines() if n.strip()]
if not changed:
    sys.exit("empty diff relative to PLAN_BASE")
allowed_exact = {"docs/plan/plan-long.md"} | DOCS
allowed_globs = []
for line in reviewed_slice.splitlines():
    if line.startswith("**Implementation write set:**"):
        raw = line.split(":**", 1)[1].strip()
        if raw == "Inherited":
            continue
        for item in raw.split("、"):
            m_tok = re.match(r"^`([^`]+)`", item.strip())
            p = m_tok.group(1).strip() if m_tok else item.strip().strip("`")
            if not p:
                continue
            if "*" in p:
                allowed_globs.append(re.compile("^" + re.escape(p).replace(r"\*", r"[^/]+") + "$"))
            else:
                allowed_exact.add(p)
def path_allowed(n):
    return (n in allowed_exact) or any(rx.fullmatch(n) for rx in allowed_globs)
stray = [n for n in changed if not path_allowed(n)]
if stray:
    sys.exit("megaui path outside write union: " + ",".join(stray))

EXPECTED_KUI_PREREQ_ORDER = (
    "KUI-01", "KUI-02", "KUI-15", "KUI-29", "KUI-25", "KUI-03", "KUI-16", "KUI-30", "KUI-34",
    "KUI-04", "KUI-05", "KUI-18", "KUI-20", "KUI-06", "KUI-37", "KUI-32",
    "KUI-07", "KUI-21", "KUI-22", "KUI-31", "KUI-26", "KUI-24", "KUI-19", "KUI-08", "KUI-09", "KUI-27", "KUI-33", "KUI-10", "KUI-11", "KUI-23", "KUI-17", "KUI-35", "KUI-36", "KUI-28", "KUI-39", "KUI-40",
)
EXPECTED_KUI_PREREQS = set(EXPECTED_KUI_PREREQ_ORDER)

def outside_file_raw(raw_path, label, root, *, must_exist=True):
    if not isinstance(raw_path, str) or not raw_path.strip():
        sys.exit(label + " path is required")
    p_in = Path(raw_path.strip())
    if not p_in.is_absolute():
        sys.exit(label + " must be absolute path: " + raw_path)
    if p_in.is_symlink():
        sys.exit(label + " must not be a symbolic link")
    p = p_in.resolve()
    if p.is_relative_to(root):
        sys.exit(label + " must reside outside repo cwd")
    peer_repo = root.parent / ("megaui" if root.name == "mega2" else "mega2")
    if peer_repo.is_dir() and p.is_relative_to(peer_repo.resolve()):
        sys.exit(label + " must reside outside peer repo")
    if must_exist and not p.is_file():
        sys.exit(label + " file not found: " + str(p))
    return p

def has_valid_final_sob(msg_body):
    raw_lines = msg_body.splitlines()
    if raw_lines and all(ln == "" or ln.startswith("    ") for ln in raw_lines):
        lines = [ln[4:] if ln.startswith("    ") else "" for ln in raw_lines]
    else:
        lines = raw_lines
    paras = []
    cur = []
    for ln in lines:
        if not ln.strip():
            if cur:
                paras.append(cur)
                cur = []
        else:
            cur.append(ln.rstrip())
    if cur:
        paras.append(cur)
    if len(paras) < 2:
        return False
    last_para = paras[-1]
    trailer_re = re.compile(r"^[A-Za-z0-9-]+:[ \t]+\S")
    cont_re = re.compile(r"^[ \t]+\S")
    if not trailer_re.match(last_para[0]):
        return False
    trailers = []
    for ln in last_para:
        if trailer_re.match(ln):
            trailers.append(ln)
        elif cont_re.match(ln) and trailers:
            trailers[-1] = trailers[-1] + " " + ln.strip()
        else:
            return False
    sob_re = re.compile(r"^Signed-off-by:[ \t]+\S(?:.*\S)?[ \t]+<[^<>\s@]+@[^<>\s@]+>$")
    return any(sob_re.fullmatch(t) for t in trailers)

def compute_dep_kui_05_bundle_sha(plan_base, bsha, imgs, pcommits, gov_sha=""):
    core = {
        "handoff_id": "DEP-KUI-05",
        "megaui_plan_base": plan_base,
        "megaui_compose_base_sha": bsha,
        "megaui_pull_policy": "never",
        "governance_commit": gov_sha,
        "images": {
            "megaui": imgs["megaui"],
            "megaui-collab": imgs["megaui-collab"],
            "megaui-db-init": imgs["megaui-db-init"],
        },
        "prereq_commits": {pid: pcommits[pid] for pid in sorted(pcommits)},
    }
    return hashlib.sha256(json.dumps(core, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()

def exact_handoff(raw, digest_key):
    def pairs(items):
        if len(items) != len(dict(items)):
            sys.exit("duplicate handoff field")
        return dict(items)
    data = json.loads(raw, object_pairs_hook=pairs)
    candidate = digest_key == "handoff_bundle_sha256"
    fields = {"handoff_id", "megaui_plan_base", "megaui_compose_base_sha", "images", digest_key}
    if candidate:
        fields.update({"governance_commit", "megaui_pull_policy", "prereq_commits"})
    else:
        fields.update({"dep_kui_05_bundle_sha256", "krd36_commit_sha", "mega2_plan_base", "mega2_producer_commits",
                       "mega2_image_id", "run_id", "krd36_locally_accepted", "checks"})
    if type(data) is not dict or set(data) != fields:
        sys.exit("unexpected handoff fields")
    commits = "prereq_commits" if candidate else "mega2_producer_commits"
    for key in fields - {"images", commits, "checks", "krd36_locally_accepted"}:
        if type(data[key]) is not str or data[key] != data[key].strip():
            sys.exit("invalid handoff string: " + key)
    for key in ("megaui_plan_base", "megaui_compose_base_sha"):
        if not re.fullmatch(r"[0-9a-f]{40}", data[key]):
            sys.exit("invalid handoff commit")
    images = data["images"]
    if type(images) is not dict or set(images) != {"megaui", "megaui-collab", "megaui-db-init"} or any(
            type(v) is not str or not re.fullmatch(r"sha256:[0-9a-f]{64}", v) for v in images.values()) or len(set(images.values())) != 3:
        sys.exit("invalid handoff images")
    entries = data[commits]
    if type(entries) is not dict or len(entries) != (36 if candidate else 24) or any(
            type(v) is not str or not re.fullmatch(r"[0-9a-f]{40}", v) for v in entries.values()) or len(set(entries.values())) != len(entries):
        sys.exit("invalid handoff commits")
    if candidate:
        if data["governance_commit"] != "" or data["megaui_pull_policy"] != "never" or data["handoff_id"] != "DEP-KUI-05":
            sys.exit("invalid sealed candidate")
    else:
        keys = {"ver2_stack_and_env_ok", "ver3_authz_401_ok", "ver4_authz_deny_200_ok", "ver5_ws_reject_ok"}
        checks = data["checks"]
        if data["handoff_id"] != "DEP-KRD-05" or data["krd36_locally_accepted"] is not True or type(checks) is not dict or set(checks) != keys or any(v is not True for v in checks.values()):
            sys.exit("invalid integration checks")
        if not re.fullmatch(r"[A-Za-z0-9._-]{8,128}", data["run_id"]) or not re.fullmatch(r"sha256:[0-9a-f]{64}", data["mega2_image_id"]):
            sys.exit("invalid integration run")
    body = {k: v for k, v in data.items() if k != digest_key}
    if data[digest_key] != hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest():
        sys.exit("handoff checksum mismatch")
    return data

def load_and_verify_dep_kui_05_handoff(root):
    if os.environ.get("MEGAUI_PULL_POLICY", "").strip() != "never":
        sys.exit("MEGAUI_PULL_POLICY must equal never")
    env_bsha = os.environ.get("DEP_KUI_05_BUNDLE_SHA256", "").strip()
    if re.fullmatch(r"[0-9a-f]{64}", env_bsha) is None:
        sys.exit(f"DEP_KUI_05_BUNDLE_SHA256 missing or invalid 64-hex: {env_bsha!r}")
    hp = outside_file_raw(os.environ.get("DEP_KUI_05_HANDOFF_FILE", ""), "DEP_KUI_05_HANDOFF_FILE", root)
    if hp.stat().st_mode & 0o777 != 0o400 or hp.parent.stat().st_mode & 0o077:
        sys.exit("expected private read-only handoff")
    if env_bsha != "f50f38a7ad6d4fcb0533c117050bca8d860590b8c16210f4321b562950380466":
        sys.exit("KUI-40 candidate seal changed")
    raw = hp.read_bytes()
    data = exact_handoff(raw, "handoff_bundle_sha256")
    fields = {"handoff_id", "megaui_plan_base", "megaui_compose_base_sha", "megaui_pull_policy",
              "governance_commit", "images", "prereq_commits", "handoff_bundle_sha256"}
    if not isinstance(data, dict) or set(data) != fields or data["governance_commit"] != "":
        sys.exit("invalid candidate handoff fields")
    if raw != (json.dumps(data, indent=2, sort_keys=True) + "\n").encode("utf-8"):
        sys.exit("candidate handoff does not match the sealed JSON format")
    if data.get("handoff_id") != "DEP-KUI-05":
        sys.exit("handoff_id must equal DEP-KUI-05")
    if data.get("megaui_pull_policy") != "never":
        sys.exit("handoff megaui_pull_policy must equal never")
    pbase = data["megaui_plan_base"]
    if not isinstance(pbase, str):
        sys.exit("invalid megaui_plan_base type")
    if re.fullmatch(r"[0-9a-f]{40}", pbase) is None or pbase == "0" * 40:
        sys.exit(f"invalid handoff megaui_plan_base: {pbase!r}")
    bsha = data["megaui_compose_base_sha"]
    if not isinstance(bsha, str):
        sys.exit("invalid megaui_compose_base_sha type")
    if re.fullmatch(r"[0-9a-f]{40}", bsha) is None or bsha == "0" * 40 or bsha == pbase:
        sys.exit(f"invalid handoff megaui_compose_base_sha: {bsha!r}")
    gov_sha = data["governance_commit"]
    imgs = data.get("images")
    if not isinstance(imgs, dict) or set(imgs) != {"megaui", "megaui-collab", "megaui-db-init"}:
        sys.exit("handoff images must contain exact 3 megaui roles")
    if len(set(imgs.values())) != 3:
        sys.exit("handoff images must be pairwise distinct")
    for role, img_id in imgs.items():
        if not isinstance(img_id, str) or re.fullmatch(r"sha256:[0-9a-f]{64}", img_id) is None:
            sys.exit(f"invalid handoff image ID for {role}: {img_id!r}")
    pcommits = data.get("prereq_commits")
    if not isinstance(pcommits, dict) or set(pcommits) != EXPECTED_KUI_PREREQS:
        sys.exit("handoff prereq_commits must cover exact 36 KUI prereqs")
    seen_p = set()
    for pid, csha in pcommits.items():
        if not isinstance(csha, str) or re.fullmatch(r"[0-9a-f]{40}", csha) is None or csha == "0" * 40 or csha == pbase or (gov_sha and csha == gov_sha) or csha in seen_p:
            sys.exit(f"invalid/duplicate handoff prereq commit for {pid}: {csha!r}")
        seen_p.add(csha)
    if bsha != "082bcf77e34a6ff4aa4125bdc03ff3d3a975a49e":
        sys.exit("unexpected KUI-40 source")
    if pcommits["KUI-40"] != bsha:
        sys.exit("handoff prereq_commits['KUI-40'] must equal megaui_compose_base_sha")
    want_bundle = compute_dep_kui_05_bundle_sha(pbase, bsha, imgs, pcommits, gov_sha)
    if data["handoff_bundle_sha256"] != want_bundle:
        sys.exit("DEP_KUI_05_HANDOFF_FILE handoff_bundle_sha256 digest mismatch")
    if want_bundle != env_bsha:
        sys.exit(f"DEP_KUI_05_BUNDLE_SHA256 mismatch: env={env_bsha} file={want_bundle}")
    return data, pbase, bsha, imgs, pcommits, want_bundle

def verify_megaui_prereq_history(megaui_repo, pbase, bsha, pcommits, gov_sha=""):
    def check_landing(commit, files):
        def vcs(*args):
            return subprocess.check_output(["libra", "--no-pager", *args], cwd=str(megaui_repo), text=True)
        hdr, sep, body = vcs("log", "-n", "1", "--pretty=raw", commit).partition("\n\n")
        pp = re.findall(r"(?m)^parent ([0-9a-f]{40})$", hdr)
        if len(pp) != 1 or not sep or not re.search(r"(?m)^gpgsig \S", hdr) or not has_valid_final_sob(body):
            sys.exit("megaui landing signature, parent or DCO mismatch")
        if set(vcs("diff", "--name-only", pp[0], commit).splitlines()) != files:
            sys.exit("megaui landing write set mismatch")
        return pp[0]
    docs = {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md", "docs/plan/README.md"}
    if gov_sha or pbase != "c554ad5f0580013973133568e9c1f1170f444a34":
        sys.exit("unexpected candidate chain base or governance_commit")
    landing = pbase if gov_sha else check_landing(pbase, {"docs/plan/plan-long.md"})
    if gov_sha:
        if check_landing(gov_sha, {"docs/plan/plan-long.md"}) != pbase:
            sys.exit("plan-long commit does not follow landing")
    check_landing(landing, docs)
    if not megaui_repo.is_dir():
        sys.exit(f"missing sibling megaui repo: {megaui_repo}")
    if subprocess.check_output(["libra", "rev-parse", "--no-pager", "--verify", pbase + "^{commit}"], cwd=str(megaui_repo), text=True).strip() != pbase:
        sys.exit(f"megaui plan_base {pbase} unresolvable in sibling repo")
    if subprocess.check_output(["libra", "rev-parse", "--no-pager", "--verify", bsha + "^{commit}"], cwd=str(megaui_repo), text=True).strip() != bsha:
        sys.exit(f"megaui base {bsha} unresolvable in sibling repo")
    if subprocess.check_output(["libra", "merge-base", "--no-pager", pbase, bsha], cwd=str(megaui_repo), text=True).strip() != pbase:
        sys.exit(f"megaui plan_base {pbase} is not an ancestor of {bsha}")
    revs = [ln.strip() for ln in subprocess.check_output(["libra", "rev-list", "--no-pager", "--reverse", f"{pbase}..{bsha}"], cwd=str(megaui_repo), text=True).splitlines() if ln.strip()]
    exp_cnt = len(EXPECTED_KUI_PREREQ_ORDER) + 8
    if len(revs) != exp_cnt or revs[-1] != bsha:
        sys.exit(f"megaui {pbase}..{bsha} commit count/tail mismatch: count={len(revs)} expected={exp_cnt}")
    found = {}
    for idx, csha in enumerate(revs):
        raw_log = subprocess.check_output(["libra", "log", "-n", "1", "--no-pager", "--pretty=raw", csha], cwd=str(megaui_repo), text=True)
        if "\n\n" not in raw_log:
            sys.exit(f"megaui commit {csha} missing message body")
        header, msg_body = raw_log.split("\n\n", 1)
        parents = [ln.split()[1] for ln in header.splitlines() if ln.startswith("parent ") and len(ln.split()) == 2]
        want_parent = pbase if idx == 0 else revs[idx - 1]
        if parents != [want_parent]:
            sys.exit(f"megaui commit {csha} parent mismatch: got={parents} want={[want_parent]}")
        if not re.search(r"(?m)^gpgsig \S", header):
            sys.exit(f"megaui commit {csha} missing gpgsig")
        if not has_valid_final_sob(msg_body):
            sys.exit(f"megaui commit {csha} missing valid final Signed-off-by trailer")
        body_lines = [ln[4:] if ln.startswith("    ") else "" for ln in msg_body.splitlines()] if msg_body.splitlines() and all(ln == "" or ln.startswith("    ") for ln in msg_body.splitlines()) else msg_body.splitlines()
        subj = next((ln.strip() for ln in body_lines if ln.strip()), "")
        hits = re.findall(r"(?<![A-Z0-9-])KUI-\d{2}(?![A-Z0-9-])", subj)
        if gov_sha and idx == 0:
            if csha != gov_sha:
                sys.exit(f"megaui governance commit mismatch: got={csha} want={gov_sha}")
            if hits:
                sys.exit(f"megaui governance commit {csha} must not carry KUI task ID: {hits}")
            touched = [n.strip() for n in subprocess.check_output(["libra", "diff", "--no-pager", "--name-only", want_parent, csha], cwd=str(megaui_repo), text=True).splitlines() if n.strip()]
            if touched != ["docs/plan/plan-long.md"]:
                sys.exit(f"megaui governance commit {csha} must touch exact docs/plan/plan-long.md: {touched}")
            continue
        offset = idx - (1 if gov_sha else 0)
        split = EXPECTED_KUI_PREREQ_ORDER.index("KUI-06") + 1
        if offset in (split, split + 1):
            if offset == split:
                if want_parent != "50044fe90b17638a758e099af3c691e5c3a85657" or subj != "docs(plan): freeze R63 paired readiness review":
                    sys.exit("unexpected paired review landing")
                check_landing(csha, docs)
            else:
                if subj != "docs(plan): synchronize R63 long plan index":
                    sys.exit("unexpected paired review index")
                check_landing(csha, {"docs/plan/plan-long.md"})
            continue
        offset = offset if offset < split else offset - 2
        latest = EXPECTED_KUI_PREREQ_ORDER.index("KUI-19") + 1
        if offset in (latest, latest + 1):
            if offset == latest:
                if want_parent != "19c317eb9774114fda9281011f3479b6acd0622e" or subj != "docs(plan): freeze R65 paired readiness review":
                    sys.exit("unexpected R65 paired review landing")
                check_landing(csha, docs)
            else:
                if subj != "docs(plan): synchronize R65 long plan index":
                    sys.exit("unexpected R65 paired review index")
                check_landing(csha, {"docs/plan/plan-long.md"})
            continue
        offset = offset if offset < latest else offset - 2
        resume = EXPECTED_KUI_PREREQ_ORDER.index("KUI-28") + 1
        if resume <= offset < resume + 4:
            expected = (
                ("docs(plan): freeze R73 paired readiness review", docs, "c536d3429f09f439f2afd4bf67949ef384eb817a"),
                ("docs(plan): synchronize R73 long plan index", {"docs/plan/plan-long.md"}, "31af420169305f20d1da57c9bf3b904d70974baa"),
                ("docs(plan): freeze R75 paired readiness review", docs, "fa237825bfc2bcc14bcae17243098267d12fde92"),
                ("docs(plan): synchronize R75 long plan index", {"docs/plan/plan-long.md"}, "0135c2d0b542ed35bdddbaec5ddb4ea511297904"),
            )[offset - resume]
            if subj != expected[0] or (expected[2] and csha != expected[2]):
                sys.exit("unexpected repair governance history")
            check_landing(csha, expected[1])
            continue
        want_pid = EXPECTED_KUI_PREREQ_ORDER[offset if offset < resume else offset - 4]
        if want_pid == "KUI-39" and (subj != "fix(web): KUI-39 deny collaboration access for missing documents" or csha != "4593dac9b57a2c1fc70908cca25bf6625fd85005"):
            sys.exit("unexpected KUI-39 commit")
        if want_pid == "KUI-40" and (subj != "docs(plan): KUI-40 seal rebuilt readiness candidates" or csha != "082bcf77e34a6ff4aa4125bdc03ff3d3a975a49e"):
            sys.exit("unexpected KUI-40 commit")
        if want_pid == "KUI-28" and csha != "00834e5a0e6563f31f64247cbf12d400f7b4f482":
            sys.exit("original KUI-28 changed")
        if want_pid == "KUI-39":
            check_landing(csha, docs | {"apps/web/app/api/internal/collab/access/route.ts",
                          "apps/web/tests/unit/collab-internal-access.test.ts", "docs/configuration.md"})
        if hits != [want_pid]:
            sys.exit(f"megaui commit {csha} order/subject mismatch: want={[want_pid]} found={hits} ({subj!r})")
        if want_pid in ("KUI-28", "KUI-40"):
            handoff_docs = {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md", "docs/plan/README.md"}
            handoff_diff = subprocess.check_output(["libra", "diff", "--no-pager", "--name-only", want_parent, csha], cwd=str(megaui_repo), text=True).splitlines()
            if len(handoff_diff) != 3 or set(handoff_diff) != handoff_docs:
                sys.exit("candidate must only change the exact three plan documents")
        if pcommits is not None and pcommits.get(want_pid) != csha:
            sys.exit(f"megaui prereq {want_pid} commit mismatch: handoff={pcommits.get(want_pid)} history={csha}")
        found[want_pid] = csha
    if len(set(found.values())) != len(EXPECTED_KUI_PREREQ_ORDER) or found.get("KUI-40") != bsha:
        sys.exit("megaui prereq history incomplete")
    return found

def inspect_megaui_image_identity(env_key, role, imgs, bsha):
    env_val = os.environ.get(env_key, "").strip()
    if env_val != imgs[role]:
        sys.exit(f"{env_key} ({env_val!r}) != frozen handoff image for {role} ({imgs[role]!r})")
    want_str = f"{imgs[role]}|{role}|{bsha}"
    img_info = subprocess.check_output(
        ["docker", "image", "inspect", "-f", '{{.Id}}|{{index .Config.Labels "ai.gitmega.image.role"}}|{{index .Config.Labels "org.opencontainers.image.revision"}}', env_val],
        text=True,
    ).strip()
    if img_info != want_str:
        sys.exit(f"{env_key} image identity mismatch: {img_info!r} != {want_str!r}")
    return want_str

EXPECTED_MEGA2_PREFIX_ORDER = (
    "KRD-01", "KRD-02", "KRD-37", "KRD-03", "KRD-04", "KRD-38", "KRD-20", "KRD-05",
    "KRD-39", "KRD-23", "KRD-06", "KRD-40", "KRD-07", "KRD-08", "KRD-09", "KRD-10",
    "KRD-55", "KRD-21", "KRD-22", "KRD-24", "KRD-42", "KRD-26", "KRD-56", "KRD-31", "KRD-68", "KRD-65", "KRD-61", "KRD-66", "KRD-69", "KRD-62", "KRD-67", "KRD-63", "KRD-70", "KRD-64", "KRD-11", "KRD-12",
    "KRD-13", "KRD-14", "KRD-49", "KRD-15", "KRD-41", "KRD-57", "KRD-58",
)
EXPECTED_MEGA2_PRODUCER_ORDER = (
    "KRD-29", "KRD-32", "KRD-25", "KRD-43", "KRD-47", "KRD-33", "KRD-53", "KRD-54", "KRD-60", "KRD-27", "KRD-34",
    "KRD-46", "KRD-50", "KRD-51", "KRD-52", "KRD-59", "KRD-19", "KRD-44",
    "KRD-28", "KRD-45", "KRD-48", "KRD-35", "KRD-30", "KRD-36",
)
EXPECTED_MEGA2_FULL_ORDER = EXPECTED_MEGA2_PREFIX_ORDER + EXPECTED_MEGA2_PRODUCER_ORDER
EXPECTED_MEGA2_PRODUCERS = set(EXPECTED_MEGA2_PRODUCER_ORDER)
_K36_FENCE_OPEN_RE = re.compile(r"^[ ]{0,3}(`{3,}|~{3,})(.*)$")
def _k36_is_fence_open(line_no_nl):
    mf = re.match(r"^[ ]{0,3}(`{3,}|~{3,})(.*)$", line_no_nl)
    if mf and not (mf.group(1)[0] == "`" and "`" in mf.group(2)):
        return mf.group(1)[0], len(mf.group(1))
    return None

def _k36_is_fence_close(line_no_nl, fch, flen):
    return bool(re.fullmatch(rf"[ ]{{0,3}}{re.escape(fch)}{{{flen},}}[ \t]*", line_no_nl))

def _k36_find_close_bt(s, start, n):
    j = start
    L = len(s)
    while j < L:
        if s[j] == "`":
            k = j
            while k < L and s[k] == "`":
                k += 1
            if k - j == n:
                return j, k
            j = k
        else:
            j += 1
    return -1, -1

def _opens_container_comment(line):
    rest = re.sub(r"^[ ]{0,3}", "", line)
    while True:
        m = re.match(r"^[ ]{0,3}>[ \t]*", rest)
        if m:
            rest = rest[m.end():]
            continue
        m = re.match(r"^[ ]{0,3}(?:[-+*]|\d{1,9}[.)])[ \t]+", rest)
        if m:
            rest = rest[m.end():]
            continue
        break
    return rest.startswith("<!--")

def _k36_strip_unfenced_html_comments(raw_lines):
    out = []
    in_fence = False
    fch, flen = "", 0
    in_cmt = False
    cmt_payload = []
    end_re = re.compile(r"--!?>")
    inline_end_re = re.compile(r"-->")
    for ln in raw_lines:
        pos = 0
        comment_close_line = False
        if in_cmt:
            me = end_re.search(ln)
            if not me:
                cmt_payload.append(ln)
                out.append("")
                continue
            if me.group(0) == "--!>":
                sys.exit(f"HTML5 bang comment terminator forbidden in unfenced mega2 plan line: {ln}")
            cmt_payload.append(ln[:me.start()])
            payload = "\n".join(cmt_payload)
            if re.search(r"(?i)<[A-Za-z/]|\b(?:PASS|FAIL)\b|Verdict:|reviewed_plan_blob_sha256:", payload):
                sys.exit(f"comment hides protected text: {payload[:48]}")
            cmt_payload = []
            pos = me.end()
            in_cmt = False
            comment_close_line = True
        if not in_fence:
            fo = _k36_is_fence_open(ln)
            if fo:
                in_fence = True
                fch, flen = fo
                out.append(ln)
                continue
        else:
            out.append(ln)
            if _k36_is_fence_close(ln, fch, flen):
                in_fence = False
                fch, flen = "", 0
            continue
        is_tbl = ln[pos:].lstrip().startswith("|")
        buf = []
        L = len(ln)
        raw_html_line = comment_close_line or _opens_container_comment(ln)
        while pos < L:
            ch = ln[pos]
            if ch == "\\" and pos + 1 < L and ln[pos + 1] in ("<", "`", "\\"):
                buf.append(ln[pos : pos + 2])
                pos += 2
                continue
            if ch == "`" and not raw_html_line:
                bt = pos
                while bt < L and ln[bt] == "`":
                    bt += 1
                _, cend = _k36_find_close_bt(ln, bt, bt - pos)
                if cend != -1:
                    buf.append(ln[pos:cend])
                    pos = cend
                else:
                    buf.append(ln[pos:bt])
                    pos = bt
                continue
            if ln.startswith("<!--", pos):
                if is_tbl:
                    sys.exit(f"HTML comment syntax forbidden in mega2 evidence table row: {ln}")
                if ln.startswith("<!-->", pos):
                    pos += 5
                    continue
                if ln.startswith("<!--->", pos):
                    pos += 6
                    continue
                is_blk_open = _opens_container_comment(ln[:pos] + "<!--")
                me = (end_re if is_blk_open else inline_end_re).search(ln, pos + 4)
                if me:
                    payload = ln[pos + 4:me.start()]
                    if re.search(r"(?i)<[A-Za-z/]|\b(?:PASS|FAIL)\b|Verdict:|reviewed_plan_blob_sha256:", payload):
                        sys.exit(f"comment hides protected text: {payload[:48]}")
                    if is_blk_open:
                        if me.group(0) == "--!>":
                            sys.exit(f"HTML5 bang comment terminator forbidden in unfenced mega2 plan line: {ln}")
                        pos = me.end()
                    else:
                        m_h5 = end_re.search(ln, pos + 4, me.end())
                        if m_h5 and m_h5.group(0) == "--!>":
                            sys.exit(f"ambiguous HTML5 bang comment terminator forbidden in unfenced mega2 plan line: {ln}")
                        pos = me.end()
                    continue
                if is_blk_open:
                    in_cmt = True
                    cmt_payload = [ln[pos + 4:]]
                    break
                if end_re.search(ln, pos + 4):
                    sys.exit(f"ambiguous HTML5 bang comment terminator forbidden in unfenced mega2 plan line: {ln}")
                buf.append(ln[pos : pos + 4])
                pos += 4
                continue
            buf.append(ch)
            pos += 1
        piece = "".join(buf)
        if raw_html_line:
            piece = piece.replace("`", "")
        out.append(piece)
    if in_cmt:
        sys.exit("unclosed unfenced HTML comment in mega2 plan")
    return out

_K36_EV_HDR = [
    "任务",
    "Lifecycle / Acceptance",
    "提交 SHA",
    "卡内 VER + 全局继承门（`fmt`/`clippy`/`GC-11`/`PLAN_BASE` diff）",
    "ER-05 Review",
    "ER-06 文档逐文件核对",
    "C/D 门证据",
]
_K36_BAD_HTML_TAG_RE = re.compile(r"</?[A-Za-z][A-Za-z0-9-]*(?:[\s/>]|$)|<\?|<![A-Za-z\[]")
_K36_EXTRA_INVIS = frozenset("\u034f\u180e\u3164\uffa0\u115f\u1160\u2800\u200b\u200c\u200d\ufeff\ufffc\u17b4\u17b5")
_K36_CONFUSABLES = str.maketrans({
    "а":"a","е":"e","о":"o","р":"p","с":"c","х":"x","і":"i","ѕ":"s","ԁ":"d","ѵ":"v","у":"y","к":"k","м":"m","т":"t","н":"h","в":"b","г":"r",
    "А":"A","Е":"E","О":"O","Р":"P","С":"C","Х":"X","І":"I","Ѕ":"S","Ԁ":"D","Ѵ":"V","У":"Y","К":"K","М":"M","Т":"T","Н":"H","В":"B",
    "α":"a","β":"b","ε":"e","ο":"o","ρ":"p","ν":"v","χ":"x","ι":"i","ϲ":"c","υ":"u","τ":"t","κ":"k","μ":"m","η":"n",
    "Α":"A","Β":"B","Ε":"E","Ζ":"Z","Η":"H","Ι":"I","Κ":"K","Μ":"M","Ν":"N","Ο":"O","Ρ":"P","Τ":"T","Υ":"Y","Χ":"X","Ϲ":"C",
    "\u0131":"i","\u1d00":"a","\u0274":"n",
    "\u2044":"/","\u2215":"/","\uff0f":"/","\u29f8":"/","\u2571":"/",
})
_K36_SAFE_RE = re.compile(r"(?<![A-Za-z0-9_-])(?:non-(?:owner|root|loopback|null|empty|privileged)|error-free|blocked_reconciliation)(?![A-Za-z0-9_-])", re.I)
_K36_NEG_TOK_RE = re.compile(
    r"(?<![A-Za-z0-9])(?:NOT|NO|NON|FAIL(?:ED|URE|S|ING)?|ERROR(?:S)?|ERR|REJECT(?:ED)?|BLOCKED|PENDING|TODO|TBD|CANCEL(?:LED)?|SKIP(?:PED)?|OMIT(?:TED)?|TIMEOUT|TIMED\s*OUT|ABORT(?:ED)?|PANIC|CRASH(?:ED)?|NON-?ZERO|UNVERIFIED|UNRESOLVED|BROKEN"
    r"|MISMATCH(?:ED)?|INVALID|DENIED|REFUSED|INCOMPATIBLE|VIOLATION|REGRESSION|OUTSTANDING|REMAINS?\s+OPEN|DEFERRED|NO[\s-]+GO|MISSING|ABSENT|UNPERFORMED|UNEXECUTED|UNCOMMITTED|UNSIGNED|UNRELEASED|UNPUSHED|UNCHANGED|UNTOUCHED|UNMODIFIED|UNUPDATED|UNSYNCED|UNCHECKED|UNPUBLISHED|UNTESTED|UNSUBMITTED"
    r"|INCOMPLETE|PARTIAL(?:LY)?|NEVER|FORGOT(?:TEN)?|DID\s+NOT|NOT\s+(?:APPROVED|PASSED|DONE|RUN|EXECUTED|COMMITTED|SIGNED|SYNCED|UPDATED|CHANGED|MODIFIED|VERIFIED|CHECKED|PERFORMED|SUBMITTED|PUBLISHED|RELEASED|COMPLETE(?:D)?|SUCCESS(?:FUL)?)"
    r"|NO\s+(?:COMMIT|SIGN(?:ATURE)?|SUBMISSION|RELEASE|SYNC)|WITHOUT\s+(?:COMMIT(?:TING)?|SIGN(?:ING|ATURE)?|SYNC(?:ING)?|UPDAT(?:E|ING)|DOC(?:S|UMENT(?:ATION)?)?)"
    r"|(?:exit(?:ed)?(?:\s+with)?(?:\s+(?:status|code))?|return(?:ed)?(?:\s+(?:status|code))?|rc|exit_code|status_code)\s*[:：=_]?\s*[1-9]\d*|P[01]\s*(?:[:：=_]\s*(?!0(?![0-9]))\d+|finding|issue|blocker|defect|bug))(?![A-Za-z0-9])"
    r"|未(?:通过|不|兼容|审查|验证|解决|完成|批准|关闭|修复|检查|核对|提交|签名|签署|推送|成功|执行|发布|同步|更新|修改|改动|变更|更改|变|改|补|写|含|列|动|运行|落实|落地|合入|涉及|启动|生成|写出|产出|闭合)"
    r"|不(?:通过|兼容|同步|更新|修改|改动|变更|变|改|成功|完整|适用|涉及|需要|必|执行|提交|签名)|没(?:有|改|动|提交|签名|执行|同步|更新|完成|通过|发布)"
    r"|无(?:改动|变更|变化|文档(?:改动|变更|更新|修改|变化)?|关|影响|实测|证据|提交|签名|更新|修改|同步|发布|效|内容)"
    r"|(?:(?:docs?|config|apps|packages|scripts|docker|\.github)/[A-Za-z0-9._/@-]+|[A-Za-z0-9._/-]+\.(?:md|toml|yaml|yml|json|sql|sh|example)|文档|文件|说明|账本|README|plan-status)(?:[：:\s]+[-—/]+|[：:\s]*(?:略|免改?|空|没有|不变|未改|未动|无)|[：:])[ \t]*(?=$|[,，;；)）])"
    r"|(?<![\u4e00-\u9fffA-Za-z0-9_])(?:略|免|免改|缺|缺失|缺少|遗漏|空白)(?![\u4e00-\u9fffA-Za-z0-9_])"
    r"|否决|拒绝|不予批准|裁决为否|待(?:定|执行|修|修复|更新|修改|补充|补|写|提交|签名|推送|同步|核对|确认|处理|完善|落实|验证|检查)|失败|报错|异常|跳过|超时|阻断|驳回",
    re.I,
)
_K36_FORBIDDEN_CHARS_RE = re.compile(r'[{}"\x27]')
_K36_KV_RE = re.compile(r'(?<![A-Za-z0-9_])["\x27]?([A-Za-z_][A-Za-z0-9_-]{0,24})["\x27]?\s*[:：=]\s*["\x27]?([A-Za-z0-9_.-]+)["\x27]?')
_K36_VER_PAT1 = re.compile(r"^(?:sha256:[0-9a-f]{64}|[0-9a-f]{40})$", re.I)
_K36_VER_PAT2 = re.compile(r"^(?:vitest|tests?|specs?|links?|checks?|cases?|jobs?|migrations?|targets?|suites?|files?)\s+(\d+)/(\d+)$", re.I)
_K36_VER_PAT3 = re.compile(r"^(?:run=[1-9]\d*(?:/[1-9]\d*)?|attempt=[1-9]\d*|uid=\d+|port=[1-9]\d*|http=\d{3}|window=[1-9]\d*[smhd]|migrations=[0-9.,/-]+|image=sha256:[0-9a-f]{64})$", re.I)
_K36_VER_MARKER_RE = re.compile(r"^[A-Z][A-Z0-9_-]{1,63}_OK$")
_K36_VER_ID_RE = re.compile(r"^(?:KUI|KRD|DEP-KUI|DEP-KRD|DEFER-KUI|DEFER-KRD|CMD|OP|ER|GC|ADR|REL-KUI|REL-KRD)-[A-Z0-9-]+$")
_K36_VER_FILE_RE = re.compile(r"^(?:(?:\.[A-Za-z0-9._-]+)|(?:(?:@[A-Za-z0-9_-]+/)?(?:[A-Za-z0-9._-]+/)*[A-Za-z0-9._-]+\.(?:ts|tsx|js|mjs|cjs|json|yml|yaml|sql|sh|md|rs|toml|py|example|lock))|(?:(?:apps|packages|docs|scripts|docker|src|crates|tests|\.github)/[A-Za-z0-9._/@-]+))$")
_K36_VER_TERM_RE = re.compile(
    r"^(?:vitest|typecheck|lint|build|tsc|cargo|fmt|clippy|check|test|build-tests|docker|compose|psql|drizzle|standalone|artifact|migration|rate_limit|user_presence|internal_email_idempotency|notifications-email|PostgresIdempotencyStore|EMAIL_DEFAULT_FROM|MEGA_COLLAB_BROWSER_URL|X-First-Attempt-At|blocked_reconciliation|check-secret-keys|check-docs-links|check-env-placeholders|check-env-comments|check-public-assets|check-brand-residue|dockerignore|cold-db|db-init|collab-server|megaui-next|megaui-collab|megaui-db-init|mega2|mega2-snowflake-cutover|website-db-init|readyz|livez|healthz|openapi|ws|authz|vault|redis|postgres|rustfs|snowflake|cgroup|cutover|orbstack|linux|systemd|SIGTERM|SIGKILL|PID1|DML|GRANT|COALESCE|SMTP|Resend|upsertUserPresence|handlePresencePost|handleUsersGet|isUsersOnlineMap|await|non-owner|non-root|non-null|non-loopback|non-empty|non-privileged|error-free|23h|400|401|404|422|429|503|200|0440|1001|10001)$",
    re.I,
)
_K36_ER05_EXACT_RE = re.compile(r"^(?:sha256:[0-9a-f]{64}|[0-9a-f]{40,64}|report=[A-Za-z0-9_./-]+\.md|[A-Za-z0-9_./-]+\.md|(?:KUI|KRD)-\d{2}|ER-05|[A-Z][A-Z0-9_-]{1,63}_OK)$")
_K36_ER05_KV_RE = re.compile(r"^(?:reviewer=(?:claude|codex|claude-code|dual)|round=r[1-9]\d*|p2=(?:0|fixed|closed))$", re.I)
_K36_PEND_RE = re.compile(r"待(?:定|执行|修|修复|更新|修改|补充|补|写|提交|签名|推送|同步|核对|确认|处理|完善|落实|验证|检查)|未检查|未核对|未同步|pending|TODO|TBD", re.I)
_K36_NA_EN_RE = re.compile(
    r"(?<![A-Za-z0-9_])(?:N\s*/\s*A|N\.A\.?|NA|not\s+applicable|nothing|none|nil|no[\s-]+(?:docs?|changes?|updates?|modifications?|impact)|waiv(?:ed|er)|exempt(?:ed|ion)?)(?![A-Za-z0-9_])",
    re.I,
)
_K36_NA_ZH_RE = re.compile(
    r"不适用|不涉及|不需要|豁免|无(?:文档(?:改动|变更|变化|更新|修改)|改动|变更|变化|关|影响|实测|证据)|(?<![\u4e00-\u9fffA-Za-z0-9_])(?:无|无需|无须)(?![\u4e00-\u9fffA-Za-z0-9_])|无(?:需|须)(?:更新|修改|同步|改动|变更|文档|核对|检查|要)"
)
_K36_DOC_EV_RE = re.compile(
    r"(?<![A-Za-z0-9_./-])(?:(?:docs|config|apps|packages|scripts|docker|\.github)/[A-Za-z0-9._/@-]+|[A-Za-z0-9._/-]+\.(?:md|toml|yaml|yml|json|sql|sh|example)|README\.md|CHANGELOG\.md|plan-status\.md|plan-long\.md|plan-20261212-kubernetes-readiness\.md)(?![A-Za-z0-9_/-])",
    re.I,
)
_K36_CD_AFFIRM_RE = re.compile(
    r"^PASS\s*\(\s*exit=0\s*\)\s*:\s*\S"
    r"|(?<![A-Za-z0-9_-])(?:ok|pass(?:ed)?|verified|signed|committed|pushed|released|published|locally-accepted|complete(?:d)?|done|synced|v\d+\.\d+\.\d+|[0-9a-f]{40}|sha256:[0-9a-f]{64})(?![A-Za-z0-9_-])"
    r"|本地签名提交|签名提交|已签名|已提交|已推送|已发布|已验证|已通过|已核验|已闭合|已完成|无需推送|无须推送",
    re.I,
)
_K36_WORD_NUMS = {"zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10}
_K36_OF_RE = re.compile(r"(?<![A-Za-z0-9])(\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten)(?:[\s-]+(?:passed|succeeded|verified|checked|synced|completed|passing|green|ok|jobs?|tests?|checks?|docs?|files?|runs?|suites?|cases?|specs?|migrations?|links?)){0,2}[\s-]+(?:out[\s-]+of|of)[\s-]+(?:the[\s-]+)?(\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten)(?![A-Za-z0-9])", re.I)
_K36_NA_ALLOWED_ER06_IDS = {
    "KRD-37", "KRD-08", "KRD-21", "KRD-22",
    "KRD-13", "KRD-49",
    "KRD-47", "KRD-46", "KRD-50", "KRD-51",
    "KRD-48",
}
_K36_DOWNSTREAM_IDS = {"KRD-16", "KRD-17", "KRD-18"} | {f"KRD-{n}" for n in range(71, 79)}
_K36_ALL_78_IDS = {f"KRD-{i:02d}" for i in range(1, 79)}

def _k36_norm_cell(raw_s, *, strip_md=True):
    s = "".join(ch for ch in raw_s if unicodedata.category(ch) not in ("Cf", "Mn") and ch not in _K36_EXTRA_INVIS)
    if strip_md:
        s = re.sub(r"[`*]", "", s)
    s = unicodedata.normalize("NFKC", s).translate(_K36_CONFUSABLES)
    s = "".join(ch for ch in s if unicodedata.category(ch) not in ("Cf", "Mn") and ch not in _K36_EXTRA_INVIS)
    return " ".join(s.split())

def _k36_check_kv_neg(raw_str, label):
    if _K36_FORBIDDEN_CHARS_RE.search(raw_str):
        sys.exit(f"forbidden structured/quoted syntax in {label}: {raw_str!r}")
    doc_safe = re.sub(r"(?<![A-Za-z0-9_./-])docs/errors(?:\.en)?\.md(?![A-Za-z0-9_./-])", "docs/guide.md", raw_str)
    if _K36_NEG_TOK_RE.search(re.sub(r"(?<![A-Za-z0-9_])(?:0|zero)\s+(?:failed|failures?)\b", " ", _K36_SAFE_RE.sub(" ", doc_safe), flags=re.I)):
        sys.exit(f"non-passing/negative token in {label}: {raw_str!r}")
    for m_kv in _K36_KV_RE.finditer(raw_str):
        k = "_".join(m_kv.group(1).strip().lower().split())
        v = m_kv.group(2).strip().lower()
        if re.search(r"(?:exit|rc|code|status|result|verdict|fail|err|skip|omit|warn|ok|pass|success)", k) or k in ("p0", "p1"):
            sys.exit(f"forbidden status/exit/P0-P1 field {k}={v} in {label}: {raw_str!r}")

def _k36_validate_ver(ver_raw, label):
    norm = _k36_norm_cell(ver_raw, strip_md=True)
    if not norm or _K36_PEND_RE.search(norm):
        sys.exit(f"{label} pending/empty VER cell: {ver_raw!r}")
    m = re.fullmatch(r"PASS\s*\(\s*exit=0\s*\)\s*:\s*(\S.*)", norm)
    if not m:
        sys.exit(f"{label} VER cell must match 'PASS (exit=0): <item; ...>': {ver_raw!r}")
    parts = [p.strip() for p in m.group(1).split(";")]
    if any(not p for p in parts):
        sys.exit(f"{label} empty semicolon-delimited item in VER cell: {ver_raw!r}")
    for p in parts:
        tok = _k36_norm_cell(p, strip_md=False)
        _k36_check_kv_neg(tok, f"{label} VER")
        if re.search(r"(?<![A-Za-z0-9._-])\d+/\d+(?![A-Za-z0-9._-])", tok):
            if (m2 := _K36_VER_PAT2.fullmatch(tok)):
                if int(m2.group(1)) == int(m2.group(2)) and int(m2.group(2)) > 0:
                    continue
                sys.exit(f"{label} partial or zero count ratio {tok!r}")
            if re.fullmatch(r"run=[1-9]\d*/[1-9]\d*", tok, re.I):
                continue
            sys.exit(f"{label} unlabeled/zero/partial count ratio {tok!r}")
        if _K36_VER_PAT1.fullmatch(tok) or _K36_VER_PAT3.fullmatch(tok) or _K36_VER_MARKER_RE.fullmatch(tok) or _K36_VER_ID_RE.fullmatch(tok) or _K36_VER_FILE_RE.fullmatch(tok) or _K36_VER_TERM_RE.fullmatch(tok):
            continue
        sys.exit(f"{label} unrecognized VER evidence token {tok!r}: {ver_raw!r}")

def _k36_validate_er05(er05_raw, label):
    norm = _k36_norm_cell(er05_raw, strip_md=True)
    if not norm:
        sys.exit(f"{label} empty ER-05 cell: {er05_raw!r}")
    m = re.fullmatch(r"PASS\s*\(\s*P0=0\s*,\s*P1=0(?:\s*,\s*P2=\d+)?\s*\)(?:\s*:\s*(\S.*))?", norm)
    if not m:
        sys.exit(f"{label} ER-05 cell must match 'PASS (P0=0, P1=0[, P2=<n>])[: <item; ...>]': {er05_raw!r}")
    if m.group(1):
        parts = [p.strip() for p in m.group(1).split(";")]
        if any(not p for p in parts):
            sys.exit(f"{label} empty semicolon item in ER-05 note: {er05_raw!r}")
        for tok in parts:
            tok_n = _k36_norm_cell(tok, strip_md=False)
            _k36_check_kv_neg(tok_n, f"{label} ER-05 note")
            if _K36_ER05_EXACT_RE.fullmatch(tok_n) or _K36_ER05_KV_RE.fullmatch(tok_n):
                continue
            sys.exit(f"{label} unrecognized ER-05 note token {tok!r}: {er05_raw!r}")

_EXACT_CD_TEMPLATES = frozenset((
    "继承 `KRD-17`",
    "继承 `../mega2` `KRD-17`",
    "交付 `DEP-KUI-02` + `../mega2` `KRD-17`",
))
_CONTRA_RE = re.compile(
    r"(?i)(?<![A-Za-z0-9_])(?:signed|committed|updated|verified|pushed)\s*(?:[=:：]\s*(?:false|0|no|none|null|off|n|否|nope|nah)\b|\b(?:is|was)\s+(?:false|0)\b|[\[(]\s*(?:false|0|nope|nah)\b|(?:=>|->|==)\s*false\b)"
    r"|will\s+be\s+(?:committed|signed)|to\s+be\s+committed|committed\s+later|committed\s+then\s+reverted|committed\s+and\s+then\s+reverted"
    r"|isn['\u2019]t\s+(?:updated|pushed)|wasn['\u2019]t\s+updated|to\s+be\s+updated\s+later|yet\s+to\s+be\s+updated"
    r"|same\s+as\s+(?:before|previous|last\s+time)|kept\s+as\s+before|\bas\s+is\b|\bas-is\b|\bidentical\b|\bstale\b|\boutdated\b|\blater\b|\breverted\b|\bWIP\b|\bdraft\b|\bpostponed\b|\bto\s+do\b|\bstill\s+old\b|\bunrevised\b"
    r"|0\s+lines\s+changed|diff\s+empty|\bunaffected\b|should\s+be\s+updated|needs\s+update|force-reverted|reset\s+--hard|commit\s+reverted"
    r"|will\s+update|update\s+next\s+card|was\s+rolled\s+back|rolled\s+back|backed\s+out|(?:ran|executed|executing)(?:[\s,]+[A-Za-z][A-Za-z-]*){0,8}[\s,]+(?:0+|0x0|zero)(?:\s+[A-Za-z][A-Za-z0-9-]*){0,2}\s*(?:tests?|checks?|cases?|specs?|suites?|jobs?|unit-tests?)\b|(?:ran|executed|executing)(?:[\s,]+[A-Za-z][A-Za-z-]*){0,8}[\s,]+(?:0+|0x0|zero)\b(?!\s+(?:failed|failures)\b)|\b0\s+tests?\b|(?<![0-9])(?:0+|零)\s*(?:个|個|項)\s*(?:测试|測試|用例)"
    r"|\btests?\s+(?:ran|run|executed)\s*[:：]\s*(?:0|zero)\b"
    r"|\b0\s+test\(s\)\s+(?:ran|run|executed)\b"
    r"|未能提交|计划本地签名提交|本地签名提交\s+undone|文档缺失|保持原样|原样保留|沿用旧版|照旧|维持现状|后续更新|留待后续|稍后补|下一卡更新|已回滚|回滚|零改动|忘了改|漏改|不用改|免于修改|需更新|应更新|未變更|不變|原封不动|未作修改|依旧|老样子|暂缓|稍后|回頭補|原样|照抄|保留旧版|以后再改|改天|回头补|待会儿"
    r"|不\s*ok|n\s+o\s+t\s+ok|ok\?|是否已提交|已撤销|拟签名提交|准备签名提交|签名提交中|将签名提交|稍后签名提交"
    r"|已签名\?否|签名提交\(作废\)|本地签名提交被撤回|本地签名提交\s+dropped"
    r"|v0\.0\.0|0{40}"
)

_QUALIFIER_NEG_RE = re.compile(
    r"(?i)(?<![A-Za-z0-9_])(?:signed|committed|updated|verified|pushed)\b"
    r"(?:(?:(?!false\s+(?:alarm|positive)).)*?(?:(?!false\s+(?:alarm|positive))\b(?:false|nope|nah|unsuccessful|untrue|lie|fake|forged)\b|(?:=>|->|==|\u2192|\u21d2)\s*(?:false|0|no|nope)\b)|\s*!\s*true\b|\s*(?:\(\s*){1,4}(?:f|✗|×|否)\s*(?:\)\s*){1,4}|\s*[\[（]\s*(?:✗|×|否|f)\s*[\]）]|\s*[✗×])"
)

def _nested_sign_denial(text):
    pairs = {"(": ")", "[": "]", "（": "）"}
    marks = {"n", "f", "false", "0", "nope", "nah"}
    syms = {"否", "✗", "×"}
    verb_re = re.compile(r"(?i)(?<![A-Za-z0-9_])(?:signed|committed|updated|verified|pushed)\b")
    arrow_re = re.compile(r"(?:=>|->|==|\u2192|\u21d2)\s*(?:false|0|no|nope)\b", re.I)
    for m in verb_re.finditer(text):
        rest = text[m.end():]
        if arrow_re.search(rest):
            return True
        rest = rest.lstrip()
        if not rest or rest[0] not in pairs:
            continue
        stack = [pairs[rest[0]]]
        end = -1
        i = 1
        while i < len(rest):
            ch = rest[i]
            if ch in pairs:
                stack.append(pairs[ch])
            elif ch == stack[-1]:
                stack.pop()
                if not stack:
                    end = i
                    break
            i += 1
        if end < 0:
            continue
        cur = rest[:end + 1].strip()
        while len(cur) >= 2 and cur[0] in pairs and cur[-1] == pairs[cur[0]]:
            nxt = cur[1:-1].strip()
            if not nxt:
                break
            cur = nxt
        if cur.lower() in marks or cur in syms:
            return True
    return False

_DEFAULT_IGNORABLE_RE = re.compile(
    "[\u00ad\u034f\u0600\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f"
    "\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufff9"
    "\U00013430\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0000-\U000e0fff]"
)

def _k36_check_er06_cd(cv_raw, label, *, allow_na=True, require_doc_evidence=False, require_cd_evidence=False):
    match = re.search(r"\bKRD-\d{2}\b", label)
    if not match:
        sys.exit(f"{label} missing producer card")
    card_id = match[0]
    raw_cell = cv_raw.strip()
    if require_cd_evidence:
        if raw_cell != "继承 `KRD-17`" or card_id in {"KRD-17", "KRD-18"}:
            sys.exit(f"{label} invalid predecessor inheritance")
    elif allow_na and not require_doc_evidence and raw_cell not in {"N/A", "`N/A`"}:
        sys.exit(f"{label} requires explicit N/A")
    cv = _k36_norm_cell(cv_raw, strip_md=True)
    if not cv:
        sys.exit(f"{label} empty cell: {cv_raw!r}")
    if raw_cell not in _EXACT_CD_TEMPLATES:
        cleaned = re.sub(r"[`*_~\\]+", "", cv)
        compact = re.sub(r"\s+", "", unicodedata.normalize("NFKC", _DEFAULT_IGNORABLE_RE.sub("", cleaned)))
        if "继承" in compact or "繼承" in compact or (require_cd_evidence and "交付" in compact):
            sys.exit(f"{label} non-canonical inheritance template: {cv_raw!r}")
    if not re.search(r"[0-9A-Za-z\u4e00-\u9fff]", cv):
        sys.exit(f"{label} punctuation-only or non-affirmative: {cv_raw!r}")
    if _CONTRA_RE.search(cv) or _QUALIFIER_NEG_RE.search(cv) or _nested_sign_denial(cv):
        sys.exit(f"{label} contradictory or deferred outcome: {cv_raw!r}")
    if _K36_PEND_RE.search(cv):
        sys.exit(f"{label} pending placeholder: {cv_raw!r}")
    m_pass = re.match(r"^PASS\s*\(\s*exit=0\s*\)\s*:\s*(.*)$", cv, re.I)
    body = m_pass.group(1).strip() if m_pass else cv
    if m_pass and not body:
        sys.exit(f"{label} empty PASS (exit=0) payload: {cv_raw!r}")
    if not allow_na:
        if _K36_NA_EN_RE.search(cv) or _K36_NA_EN_RE.search(body) or _K36_NA_ZH_RE.search(cv) or _K36_NA_ZH_RE.search(body):
            sys.exit(f"{label} disallowed N/A or exemption: {cv_raw!r}")
    _k36_check_kv_neg(body, label)
    mcnt = re.sub(r"\brun=[1-9]\d*/[1-9]\d*\b", " ", re.sub(r"\bv?\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?\b", " ", re.sub(r"\b(?:19|20)\d{2}[-/]\d{2}[-/]\d{2}\b", " ", cv)), flags=re.I)
    for mp in re.finditer(r"(?<![0-9.])(\d+(?:\.\d+)?)\s*(?:%|percent(?:age)?\b|pct\b)", mcnt, re.I):
        if float(mp.group(1)) < 100.0:
            sys.exit(f"{label} zero or partial percentage {mp.group(0)!r}: {cv_raw!r}")
    for mr in re.finditer(r"(?<![0-9])(?<!\d\.)(?=(\d+(?:\.\d+)?)\s*/\s*(\d+(?:\.\d+)?)(?![0-9]|\.\d))", mcnt):
        a, b = float(mr.group(1)), float(mr.group(2))
        if b <= 0 or a != b:
            sys.exit(f"{label} zero or partial count ratio {mr.group(1)}/{mr.group(2)}: {cv_raw!r}")
    for mo in _K36_OF_RE.finditer(mcnt):
        a_r, b_r = mo.group(1).lower(), mo.group(2).lower()
        a = _K36_WORD_NUMS[a_r] if a_r in _K36_WORD_NUMS else int(a_r)
        b = _K36_WORD_NUMS[b_r] if b_r in _K36_WORD_NUMS else int(b_r)
        if b <= 0 or a != b:
            sys.exit(f"{label} zero or partial 'of' ratio {mo.group(0)!r}: {cv_raw!r}")
    if re.search(
        r"(?i)(?<![A-Za-z0-9_])(?:pass(?:ed)?|succ(?:eeded|ess)?|ok|checked|synced|verified|run|running|executed|applied|found|jobs?|tests?|checks?|docs?|files?|runs?|suites?|cases?|specs?|migrations?|links?)\s*(?:[:=]|count\s*[:=]?)\s*(?:0|zero)(?![0-9A-Za-z])"
        r"|\b(?:0|zero)\s+(?:(?:jobs?|tests?|checks?|docs?|files?|runs?|suites?|cases?|specs?|migrations?|links?)\s+)?(?:passed|succeeded|verified|checked|synced|completed|passing|green|run|running|executed|applied|found)\b",
        mcnt,
    ):
        sys.exit(f"{label} zero-success count: {cv_raw!r}")
    if re.search(r"(?<![0-9])\.\d+\s*(?:%|percent(?:age)?\b|pct\b)", mcnt, re.I):
        sys.exit(f"{label} incomplete percentage token: {cv_raw!r}")
    if re.search(
        r"(?i)(?<![A-Za-z0-9_])(?:0+|zero)(?:\s+[A-Za-z][A-Za-z0-9-]*)?\s+(?:tests?|specs?|cases?)\b",
        mcnt,
    ) and re.search(
        r"(?i)(?<![A-Za-z0-9_])(?:running|ran|run|executed|executing|passed|passing|verified|checked|synced|completed|succeeded|applied|found|green)\b",
        mcnt,
    ):
        sys.exit(f"{label} zero-work count: {cv_raw!r}")
    if re.search(
        r"(?i)\b(?:0|zero)\b(?:\s+[A-Za-z][A-Za-z0-9-]*){1,6}\s+(?:ran|run|running|executed|passed|succeeded|verified|completed|applied|found)\b",
        mcnt,
    ):
        sys.exit(f"{label} zero-work count: {cv_raw!r}")
    if require_doc_evidence:
        required_paths = {
            "KRD-01": ('docs/refactoring/integration.md', 'docs/refactoring/storage-events.md', 'docs/deployment.md', 'docs/deployment.zh.md', 'docs/user-guide.md', 'docs/user-guide.zh.md'),
            "KRD-02": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-03": ('config/config.toml', 'config/config-review.toml', 'docs/refactoring/integration.md', 'docs/configuration.md', 'docs/configuration.zh.md', 'docs/deployment.md', 'docs/deployment.zh.md', 'README.md', 'README.zh.md'),
            "KRD-04": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-38": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-20": ('docs/deployment.md', 'docs/deployment.zh.md', 'docs/errors.md', 'docs/errors.en.md', 'docs/refactoring/vault.md'),
            "KRD-05": ('config/config.toml', 'config/config-review.toml', 'docs/configuration.md', 'docs/configuration.zh.md', 'docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-39": ('docs/refactoring/vault.md',),
            "KRD-23": ('docs/refactoring/integration.md', 'docs/deployment.md', 'docs/deployment.zh.md', 'README.md', 'README.zh.md'),
            "KRD-06": ('docs/deployment.md', 'docs/deployment.zh.md', 'README.md', 'README.zh.md'),
            "KRD-40": ('docs/deployment.md', 'docs/deployment.zh.md', 'README.md', 'README.zh.md'),
            "KRD-07": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-09": ('docs/configuration.md', 'docs/configuration.zh.md', 'docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-10": ('docs/deployment.md', 'docs/deployment.zh.md', 'docs/refactoring/integration.md', 'docs/refactoring/config.md', 'docs/user-guide.zh.md', 'docs/user-guide.md'),
            "KRD-55": ('docs/deployment.zh.md', 'docs/deployment.md'),
            "KRD-24": ('docs/refactoring/integration.md', 'docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-42": ('docs/refactoring/integration.md',),
            "KRD-26": ('docs/refactoring/integration.md', 'docs/deployment.md', 'docs/deployment.zh.md', 'docs/configuration.md', 'docs/configuration.zh.md', 'docs/user-guide.md', 'docs/user-guide.zh.md', 'docs/manual/monorepo-init.md', 'docs/manual/monorepo-init.zh.md', 'config/config.toml'),
            "KRD-56": ('docs/refactoring/integration.md', 'docs/user-guide.zh.md', 'docs/user-guide.md'),
            "KRD-31": ('docs/refactoring/integration.md',),
            "KRD-68": ('docs/configuration.md', 'docs/configuration.zh.md', 'docs/deployment.md', 'docs/deployment.zh.md', 'docs/refactoring/integration.md', 'config/config.toml', 'docs/user-guide.md', 'docs/user-guide.zh.md', 'docs/manual/monorepo-init.md', 'docs/manual/monorepo-init.zh.md'),
            "KRD-65": ('docs/configuration.md', 'docs/configuration.zh.md'),
            "KRD-61": ('docs/refactoring/integration.md',),
            "KRD-66": ('docs/configuration.md', 'docs/configuration.zh.md', 'docs/deployment.md', 'docs/deployment.zh.md', 'docs/refactoring/integration.md', 'config/config.toml', 'docs/user-guide.md', 'docs/user-guide.zh.md', 'docs/manual/monorepo-init.md', 'docs/manual/monorepo-init.zh.md'),
            "KRD-69": ('docs/configuration.md', 'docs/configuration.zh.md', 'docs/deployment.md', 'docs/deployment.zh.md', 'docs/refactoring/integration.md', 'config/config.toml', 'docs/user-guide.md', 'docs/user-guide.zh.md', 'docs/manual/monorepo-init.md', 'docs/manual/monorepo-init.zh.md'),
            "KRD-62": ('docs/refactoring/integration.md',),
            "KRD-67": ('docs/configuration.md', 'docs/configuration.zh.md', 'docs/deployment.md', 'docs/deployment.zh.md', 'docs/refactoring/integration.md', 'config/config.toml', 'docs/user-guide.md', 'docs/user-guide.zh.md', 'docs/manual/monorepo-init.md', 'docs/manual/monorepo-init.zh.md'),
            "KRD-63": ('docs/refactoring/integration.md',),
            "KRD-70": ('docs/configuration.md', 'docs/configuration.zh.md', 'docs/deployment.md', 'docs/deployment.zh.md', 'docs/refactoring/integration.md', 'config/config.toml', 'docs/user-guide.md', 'docs/user-guide.zh.md', 'docs/manual/monorepo-init.md', 'docs/manual/monorepo-init.zh.md'),
            "KRD-64": ('docs/configuration.md', 'docs/configuration.zh.md', 'docs/deployment.md', 'docs/deployment.zh.md', 'docs/user-guide.md', 'docs/user-guide.zh.md', 'docs/manual/monorepo-init.md', 'docs/manual/monorepo-init.zh.md'),
            "KRD-11": ('docs/deployment.md', 'docs/deployment.zh.md', 'docs/configuration.md', 'docs/configuration.zh.md'),
            "KRD-12": ('docs/configuration.md', 'docs/configuration.zh.md'),
            "KRD-14": ('config/config.toml', 'config/config-review.toml', 'docs/refactoring/integration.md', 'docs/configuration.md', 'docs/configuration.zh.md'),
            "KRD-15": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-41": ('docs/deployment.zh.md', 'docs/deployment.md'),
            "KRD-57": ('docs/deployment.zh.md', 'docs/deployment.md'),
            "KRD-58": ('docs/deployment.zh.md', 'docs/deployment.md'),
            "KRD-29": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-32": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-25": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-43": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-33": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-53": ('docs/deployment.md', 'docs/deployment.zh.md', 'docs/deploy-trunk.md', 'docs/deploy-trunk.en.md'),
            "KRD-54": ('docs/deployment.md', 'docs/deployment.zh.md', 'docs/deploy-trunk.md', 'docs/deploy-trunk.en.md', 'docker/README.md'),
            "KRD-60": ('docs/deploy-trunk.md', 'docs/deploy-trunk.en.md'),
            "KRD-27": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-34": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-52": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-59": ('docs/quick-start.md', 'docs/quick-start.zh.md', 'docs/recipes.md', 'docs/recipes.zh.md'),
            "KRD-19": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-44": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-28": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-45": ('docs/deployment.zh.md', 'docs/deployment.md'),
            "KRD-35": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-30": ('docs/deployment.md', 'docs/deployment.zh.md'),
            "KRD-36": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/plan-status.md', 'docs/plan/README.md'),
            "KRD-71": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KRD-72": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KRD-73": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KRD-74": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KRD-75": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KRD-76": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KRD-77": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KRD-78": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KRD-16": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KRD-17": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/plan-status.md', 'docs/plan/README.md'),
        }
        evidence_id = card_id
        if evidence_id == "KRD-18":
            if raw_cell not in {"终态 3 文档闭合", "PASS (exit=0): 终态 3 文档闭合"}:
                sys.exit(f"{label} invalid terminal documentation")
        elif evidence_id not in required_paths:
            sys.exit(f"{label} missing documentation contract")
        else:
            prefix = "PASS (exit=0): "
            if not raw_cell.startswith(prefix):
                sys.exit(f"{label} requires positive documentation evidence")
            entries = raw_cell[len(prefix):].split("; ")
            submitted = [re.sub(r" (?:已交付|已更新)$", "", item) for item in entries]
        if evidence_id in required_paths:
            paths = required_paths[evidence_id]
            def missing_path(value):
                return next((path for path in paths if not re.search(r"(?<![A-Za-z0-9_./-])"+re.escape(path)+r"(?![A-Za-z0-9_./-])",value)), None)
            missing = missing_path(cv_raw)
            if missing:
                sys.exit(f"{label} requires {missing}")
            if sorted(submitted) != sorted(required_paths[evidence_id]):
                sys.exit(f"{label} expected each required document exactly once")
            unrelated = "docs/deployment.md" if "docs/deployment.md" not in paths else "docs/errors.md"
            if unrelated in paths:
                unrelated = "docs/quick-start.md"
            mutations = ["docs/plan/README.md", unrelated]
            mutations.extend("; ".join(p for p in paths if p != drop) for drop in paths)
            for negative in mutations:
                if missing_path("PASS (exit=0): " + negative) is None:
                    sys.exit(f"{label} accepted incomplete document evidence")

    if require_doc_evidence and not _K36_DOC_EV_RE.search(cv):
        sys.exit(f"{label} missing concrete doc/evidence marker: {cv_raw!r}")
    if require_cd_evidence and raw_cell not in _EXACT_CD_TEMPLATES and not _K36_CD_AFFIRM_RE.search(cv):
        sys.exit(f"{label} missing affirmative C/D disposition: {cv_raw!r}")

def _k36_strip_inline_code(ln):
    out = []
    i = 0
    L = len(ln)
    while i < L:
        if ln[i] == "\\" and i + 1 < L:
            i += 2
            continue
        if ln[i] == "`":
            bt = i
            while bt < L and ln[bt] == "`":
                bt += 1
            _, cend = _k36_find_close_bt(ln, bt, bt - i)
            if cend != -1:
                i = cend
                continue
            out.append(ln[i:bt])
            i = bt
            continue
        out.append(ln[i])
        i += 1
    return "".join(out)

def verify_mega2_producer_history(mega2_repo, m2_plan_base, krd36_sha, exp_pcommits=None):
    if not mega2_repo.is_dir():
        sys.exit(f"missing mega2 repo: {mega2_repo}")
    for nm, sv in (("mega2_plan_base", m2_plan_base), ("krd36_commit_sha", krd36_sha)):
        if re.fullmatch(r"[0-9a-f]{40}", sv) is None or sv == "0" * 40:
            sys.exit(f"invalid {nm}: {sv!r}")
    if m2_plan_base == krd36_sha:
        sys.exit("krd36_commit_sha must differ from mega2_plan_base")
    if subprocess.check_output(["libra", "rev-parse", "--no-pager", "--verify", m2_plan_base + "^{commit}"], cwd=str(mega2_repo), text=True).strip() != m2_plan_base:
        sys.exit(f"mega2_plan_base {m2_plan_base} unresolvable")
    if subprocess.check_output(["libra", "rev-parse", "--no-pager", "--verify", krd36_sha + "^{commit}"], cwd=str(mega2_repo), text=True).strip() != krd36_sha:
        sys.exit(f"krd36_commit_sha {krd36_sha} unresolvable")
    if subprocess.check_output(["libra", "merge-base", "--no-pager", m2_plan_base, krd36_sha], cwd=str(mega2_repo), text=True).strip() != m2_plan_base:
        sys.exit("mega2_plan_base is not an ancestor of krd36_commit_sha")
    revs = [ln.strip() for ln in subprocess.check_output(["libra", "rev-list", "--no-pager", "--reverse", f"{m2_plan_base}..{krd36_sha}"], cwd=str(mega2_repo), text=True).splitlines() if ln.strip()]
    if len(revs) != len(EXPECTED_MEGA2_FULL_ORDER) + 5 or revs[-1] != krd36_sha:
        sys.exit(f"mega2 {m2_plan_base}..{krd36_sha} commit count/tail mismatch: count={len(revs)} expected={len(EXPECTED_MEGA2_FULL_ORDER) + 5}")
    all_commits = {}
    found = {}
    for idx, csha in enumerate(revs):
        raw_log = subprocess.check_output(["libra", "log", "-n", "1", "--no-pager", "--pretty=raw", csha], cwd=str(mega2_repo), text=True)
        if "\n\n" not in raw_log:
            sys.exit(f"mega2 commit {csha} missing message body")
        header, msg_body = raw_log.split("\n\n", 1)
        parents = [ln.split()[1] for ln in header.splitlines() if ln.startswith("parent ") and len(ln.split()) == 2]
        want_parent = m2_plan_base if idx == 0 else revs[idx - 1]
        if parents != [want_parent]:
            sys.exit(f"mega2 commit {csha} parent mismatch: got={parents} want={[want_parent]}")
        if not re.search(r"(?m)^gpgsig \S", header):
            sys.exit(f"mega2 commit {csha} missing gpgsig")
        if not has_valid_final_sob(msg_body):
            sys.exit(f"mega2 commit {csha} missing valid final Signed-off-by trailer")
        body_lines = [ln[4:] if ln.startswith("    ") else "" for ln in msg_body.splitlines()] if msg_body.splitlines() and all(ln == "" or ln.startswith("    ") for ln in msg_body.splitlines()) else msg_body.splitlines()
        subj = next((ln.strip() for ln in body_lines if ln.strip()), "")
        hits = re.findall(r"(?<![A-Z0-9-])KRD-\d{2}(?![A-Z0-9-])", subj)
        split = EXPECTED_MEGA2_FULL_ORDER.index("KRD-04") + 1
        if idx == split:
            if want_parent != "860ed11ffe8582675432bf7231a5c2fd034bd02d" or subj != "docs(plan): freeze R63 paired readiness review":
                sys.exit("unexpected paired review landing")
            touched = subprocess.check_output(["libra", "diff", "--no-pager", "--name-only", want_parent, csha], cwd=str(mega2_repo), text=True).splitlines()
            if len(touched) != 3 or set(touched) != {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md", "docs/plan/README.md"}:
                sys.exit("mega2 paired review landing write set mismatch")
            continue
        offset = idx if idx < split else idx - 1
        latest = EXPECTED_MEGA2_FULL_ORDER.index("KRD-07") + 1
        if offset == latest:
            if want_parent != "5037dfe9ac7d026abd8f6ea3a69fa79dff47f3a4" or subj != "docs(plan): freeze R65 paired readiness review":
                sys.exit("unexpected R65 paired review landing")
            touched = subprocess.check_output(["libra", "diff", "--no-pager", "--name-only", want_parent, csha], cwd=str(mega2_repo), text=True).splitlines()
            if len(touched) != 3 or set(touched) != {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md", "docs/plan/README.md"}:
                sys.exit("mega2 R65 paired review landing write set mismatch")
            continue
        member = offset if offset < latest else offset - 1
        continuation = EXPECTED_MEGA2_FULL_ORDER.index("KRD-56") + 1
        if member == continuation:
            if want_parent != "a1c69d0e7546e086e050c28ffda2d4537c3ed687" or subj != "docs(plan): freeze R73 paired readiness review":
                sys.exit("unexpected R73 paired review landing")
            touched = subprocess.check_output(["libra", "diff", "--no-pager", "--name-only", want_parent, csha], cwd=str(mega2_repo), text=True).splitlines()
            if len(touched) != 3 or set(touched) != {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md", "docs/plan/README.md"}:
                sys.exit("mega2 R73 paired review landing write set mismatch")
            continue
        member = member if member < continuation else member - 1
        resume = EXPECTED_MEGA2_FULL_ORDER.index("KRD-30") + 1
        if resume <= member < resume + 2:
            previous = "d966006ba2c304617a1274a524e526138a6d4485"
            if member == resume:
                if csha != previous or want_parent != "24268b9462359b23b54ffcad8f73385c24f1b487" or subj != "docs(plan): freeze R75 paired readiness review":
                    sys.exit("unexpected R75 paired review landing")
            elif want_parent != previous or subj != "docs(plan): freeze R77 paired readiness review":
                sys.exit("unexpected R77 paired review landing")
            touched = subprocess.check_output(["libra", "diff", "--no-pager", "--name-only", want_parent, csha], cwd=str(mega2_repo), text=True).splitlines()
            if len(touched) != 3 or set(touched) != {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md", "docs/plan/README.md"}:
                sys.exit("unexpected post-repair governance write set")
            continue
        want_pid = EXPECTED_MEGA2_FULL_ORDER[member if member < resume else member - 2]
        if hits != [want_pid]:
            sys.exit(f"mega2 commit {csha} order/subject mismatch: want={[want_pid]} found={hits} ({subj!r})")
        if want_pid == "KRD-36":
            handoff_docs = {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md", "docs/plan/README.md"}
            handoff_diff = subprocess.check_output(["libra", "diff", "--no-pager", "--name-only", want_parent, csha], cwd=str(mega2_repo), text=True).splitlines()
            if len(handoff_diff) != 3 or set(handoff_diff) != handoff_docs:
                sys.exit("KRD-36 must only change the exact three plan documents")
        all_commits[want_pid] = csha
        if want_pid in EXPECTED_MEGA2_PRODUCERS:
            if exp_pcommits is not None and exp_pcommits.get(want_pid) != csha:
                sys.exit(f"mega2 producer {want_pid} commit mismatch: receipt={exp_pcommits.get(want_pid)} history={csha}")
            found[want_pid] = csha
    if len(set(found.values())) != len(EXPECTED_MEGA2_PRODUCER_ORDER) or found.get("KRD-36") != krd36_sha:
        sys.exit("mega2 producer history incomplete")
    k36_plan = subprocess.check_output(["libra", "show", "--no-pager", f"{krd36_sha}:docs/plan/plan-20261212-kubernetes-readiness.md"], cwd=str(mega2_repo), text=True)
    vis_lines = _k36_strip_unfenced_html_comments(k36_plan.splitlines())
    in_f = False
    fch, flen = "", 0
    cur_h2 = ""
    h2_task_cnt = 0
    h2_ev_cnt = 0
    ev_sub_cnt = 0
    cur_card = None
    card_lcs = {}
    in_ev_sub = False
    ev_sub_lines = []
    lc_line_re = re.compile(r"^[ ]{0,3}\*\*Lifecycle / Acceptance:\*\*[ \t]+`(pending|in-progress|blocked|done)`[ \t]+/[ \t]+`(空|locally-accepted|remote-pending|complete)`[ \t]*$")
    for ln in vis_lines:
        if not in_f:
            fo = _k36_is_fence_open(ln)
            if fo:
                in_f = True
                fch, flen = fo
                if in_ev_sub:
                    ev_sub_lines.append((True, ln))
                continue
        else:
            if in_ev_sub:
                ev_sub_lines.append((True, ln))
            if _k36_is_fence_close(ln, fch, flen):
                in_f = False
                fch, flen = "", 0
            continue
        if _K36_BAD_HTML_TAG_RE.search(_k36_strip_inline_code(ln)):
            sys.exit(f"forbidden raw HTML container tag in mega2 plan at {krd36_sha}: {ln}")
        if re.match(r"^[ ]{0,3}##[ \t]+", ln):
            cur_card = None
            in_ev_sub = False
            cur_h2 = re.sub(r"[ \t]+#+$", "", ln.strip())
            if re.fullmatch(r"##[ \t]+任务卡", cur_h2):
                h2_task_cnt += 1
            elif re.fullmatch(r"##[ \t]+实施证据汇总", cur_h2):
                h2_ev_cnt += 1
            continue
        if re.fullmatch(r"[ ]{0,3}###[ \t]+任务卡推进证据表(?:[ \t]+#+)?[ \t]*", ln):
            ev_sub_cnt += 1
            if not re.fullmatch(r"##[ \t]+实施证据汇总", cur_h2):
                sys.exit(f"evidence subsection outside ## 实施证据汇总: {cur_h2!r}")
            in_ev_sub = True
            cur_card = None
            continue
        m_card = re.match(r"^[ ]{0,3}###[ \t]+Task[ \t]+(KRD-\d{2})(?::|\b)", ln)
        if m_card:
            cid_h = m_card.group(1)
            if not re.fullmatch(r"##[ \t]+任务卡", cur_h2):
                sys.exit(f"card heading {cid_h} outside ## 任务卡: {cur_h2!r}")
            if cid_h in card_lcs:
                sys.exit(f"duplicate task card heading {cid_h} at {krd36_sha}")
            card_lcs[cid_h] = []
            cur_card = cid_h
            in_ev_sub = False
            continue
        if re.match(r"^[ ]{0,3}#{1,3}[ \t]+", ln):
            cur_card = None
            in_ev_sub = False
            continue
        if cur_card is not None and "**Lifecycle / Acceptance:**" in _k36_strip_inline_code(ln):
            mlc = lc_line_re.fullmatch(ln)
            if not mlc:
                sys.exit(f"malformed Lifecycle / Acceptance in {cur_card} at {krd36_sha}: {ln!r}")
            card_lcs[cur_card].append(f"{mlc.group(1)} / {mlc.group(2)}")
        if in_ev_sub:
            ev_sub_lines.append((False, ln))
    if h2_task_cnt != 1 or h2_ev_cnt != 1 or ev_sub_cnt != 1:
        sys.exit(f"KRD-36 section/heading uniqueness failed: task_h2={h2_task_cnt} ev_h2={h2_ev_cnt} ev_sub={ev_sub_cnt}")
    if set(card_lcs.keys()) != _K36_ALL_78_IDS:
        sys.exit(f"mega2 card heading set mismatch at {krd36_sha}: missing={sorted(_K36_ALL_78_IDS - set(card_lcs))} extra={sorted(set(card_lcs) - _K36_ALL_78_IDS)}")
    for cid_chk in sorted(_K36_ALL_78_IDS):
        if len(card_lcs[cid_chk]) != 1:
            sys.exit(f"card {cid_chk} must declare exact 1 visible Lifecycle / Acceptance line at {krd36_sha}, found {len(card_lcs[cid_chk])}")
    ev_tbls = []
    cur_tbl = []
    for fenced, ln in ev_sub_lines:
        if fenced:
            if cur_tbl:
                ev_tbls.append(cur_tbl)
                cur_tbl = []
            continue
        if re.match(r"^[ ]{4,}", ln) and "|" in ln:
            sys.exit(f"4-space indented fake table row in KRD-36 evidence table: {ln}")
        if re.match(r"^[ ]{0,3}\|.*\|[ \t]*$", ln):
            cur_tbl.append(ln)
        else:
            if cur_tbl:
                ev_tbls.append(cur_tbl)
                cur_tbl = []
            if "|" in ln and ln.strip() and not ln.lstrip().startswith(">"):
                sys.exit(f"pipe-omitted or malformed table row in KRD-36 evidence table: {ln}")
    if cur_tbl:
        ev_tbls.append(cur_tbl)
    if len(ev_tbls) != 1 or len(ev_tbls[0]) < 3:
        sys.exit(f"expected exact 1 unfenced KRD-36 evidence table at {krd36_sha}, found {len(ev_tbls)}")
    hdr_cells = [c.strip() for c in ev_tbls[0][0].strip().strip("|").split("|")]
    sep_cells = [c.strip() for c in ev_tbls[0][1].strip().strip("|").split("|")]
    if hdr_cells != _K36_EV_HDR:
        sys.exit(f"malformed KRD-36 evidence table header at {krd36_sha}: {hdr_cells}")
    if len(sep_cells) != 7 or not all(re.fullmatch(r":?-+:?", c) for c in sep_cells):
        sys.exit(f"malformed KRD-36 evidence table separator at {krd36_sha}: {ev_tbls[0][1]}")
    seen_rows = {}
    for rln in ev_tbls[0][2:]:
        cells = [c.strip() for c in rln.strip().strip("|").split("|")]
        if len(cells) != 7:
            sys.exit(f"malformed evidence table row at {krd36_sha}: {rln}")
        cid_raw = cells[0]
        cid_norm = re.sub(r"[`*_~]+", "", unicodedata.normalize("NFKC", cid_raw)).strip()
        if re.fullmatch(r"KRD-\d{2}", cid_norm) is None or cid_raw != f"`{cid_norm}`":
            sys.exit(f"malformed or non-canonical task ID cell in evidence table at {krd36_sha}: {cid_raw!r}")
        if cid_norm in seen_rows:
            sys.exit(f"duplicate task row {cid_norm} in evidence table at {krd36_sha}")
        seen_rows[cid_norm] = cells
    if set(seen_rows.keys()) != _K36_ALL_78_IDS:
        sys.exit(f"evidence table row set mismatch at {krd36_sha}: missing={sorted(_K36_ALL_78_IDS - set(seen_rows))} extra={sorted(set(seen_rows) - _K36_ALL_78_IDS)}")
    for dcid in sorted(_K36_DOWNSTREAM_IDS):
        want_dl = card_lcs[dcid][0]
        got_dl = " ".join(seen_rows[dcid][1].replace("`", "").split())
        if want_dl != "pending / 空" or got_dl != "pending / 空":
            sys.exit(f"downstream card {dcid} at {krd36_sha} must remain pending / 空: head={want_dl!r} row={got_dl!r}")
    pred_shas = set()
    for pcid in EXPECTED_MEGA2_FULL_ORDER:
        prow = seen_rows[pcid]
        want_lc = card_lcs[pcid][0]
        got_lc = " ".join(prow[1].replace("`", "").split())
        if got_lc != want_lc:
            sys.exit(f"{pcid} evidence lifecycle mismatch vs card header at {krd36_sha}: {got_lc!r} != {want_lc!r}")
        if pcid == "KRD-36":
            if want_lc != "in-progress / locally-accepted":
                sys.exit(f"KRD-36 at {krd36_sha} not locally-accepted: {want_lc!r}")
            if prow[2].strip() != "`self-commit`":
                sys.exit(f"KRD-36 SHA cell at {krd36_sha} must be exact canonical '`self-commit`' (resolved via DEP-KRD-05 krd36_commit_sha): {prow[2]!r}")
        else:
            if want_lc != "in-progress / locally-accepted":
                sys.exit(f"predecessor {pcid} at {krd36_sha} not accepted: {want_lc!r}")
            sha_p = " ".join(prow[2].replace("`", "").split())
            want_sha = all_commits[pcid]
            if sha_p != want_sha:
                sys.exit(f"predecessor {pcid} SHA mismatch vs commit {want_sha} at {krd36_sha}: {prow[2]!r}")
            pred_shas.add(want_sha)
        _k36_validate_ver(prow[3], f"{pcid}@{krd36_sha[:8]}")
        _k36_validate_er05(prow[4], f"{pcid}@{krd36_sha[:8]}")
        _k36_check_er06_cd(
            prow[5],
            f"{pcid} ER-06@{krd36_sha[:8]}",
            allow_na=(pcid in _K36_NA_ALLOWED_ER06_IDS),
            require_doc_evidence=(pcid not in _K36_NA_ALLOWED_ER06_IDS),
        )
        for mutation in (("`N/A`", "PASS (exit=0): docs/plan/README.md") if pcid == "KRD-39" else ()):
            bogus = list(prow)
            bogus[5] = mutation
            try:
                _k36_check_er06_cd(bogus[5], f"{pcid} ER-06 mutation", allow_na=(pcid in _K36_NA_ALLOWED_ER06_IDS), require_doc_evidence=(pcid not in _K36_NA_ALLOWED_ER06_IDS))
            except SystemExit as exc:
                if "KRD-39 ER-06 mutation" not in str(exc):
                    raise
            else:
                sys.exit("KRD-39 missing docs accepted")
        _k36_check_er06_cd(
            prow[6],
            f"{pcid} C/D@{krd36_sha[:8]}",
            allow_na=False,
            require_doc_evidence=False,
            require_cd_evidence=True,
        )
    return found

AUDIT_SOURCES = {'KRD-71': ['KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36'], 'KRD-72': ['KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36'], 'KRD-73': ['KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36'], 'KRD-74': ['KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36'], 'KRD-75': ['KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-36', 'KRD-32', 'KRD-32', 'KRD-36', 'KRD-36'], 'KRD-76': ['KRD-03', 'KRD-14', 'KRD-05', 'KRD-09', 'KRD-10', 'KRD-10', 'KRD-67', 'KRD-11', 'KRD-62', 'KRD-01', 'KRD-01', 'KRD-40', 'KRD-07', 'KRD-01', 'KRD-06', 'KRD-11', 'KRD-06', 'KRD-04', 'KRD-20', 'KRD-08'], 'KRD-77': ['KRD-11', 'KRD-29', 'KRD-32', 'KRD-25', 'KRD-33', 'KRD-43', 'KRD-47', 'KRD-54', 'KRD-57', 'KRD-53', 'KRD-58', 'KRD-27', 'KRD-34', 'KRD-46', 'KRD-19', 'KRD-28', 'KRD-35', 'KRD-30', 'KRD-36', 'KRD-57'], 'KRD-78': ['KRD-13', 'KRD-12', 'KRD-22', 'KRD-26', 'KRD-67', 'KRD-55', 'KRD-70', 'KRD-64', 'KRD-20', 'KRD-06', 'KRD-11', 'KRD-54', 'KRD-10'], 'KRD-16': ['KRD-76', 'KRD-77', 'KRD-78', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-16', 'KRD-32', 'KRD-32']}
def verify_handoff_row(tested, signed, *later):
    def fields(text):
        summary=text.split("\n## 实施证据汇总\n")
        if len(summary)!=2:
            sys.exit("ambiguous producer evidence")
        rows=[l for l in summary[1].split("\n## Review log\n",1)[0].splitlines() if l.startswith("| `KRD-36` |")]
        if len(rows)!=1:
            sys.exit("wrong producer row count")
        cols=[c.strip() for c in rows[0].split("|")]
        if len(cols)!=9 or cols[0] or cols[-1] or cols[2]!="`in-progress` / `locally-accepted`":
            sys.exit("wrong producer row state")
        return cols
    original=fields(signed)
    if original[3:5]!=["`self-commit`","PASS (exit=0): checks 5/5"]:
        sys.exit("wrong pre-publication handoff")
    expected=original.copy()
    expected[3:5]=["`"+tested+"`","PASS (exit=0): checks 6/6; AC_OK"]
    for text in later:
        card=text.split("\n### Task "+"KRD-36:")
        if len(card)!=2 or fields(text)!=expected:
            sys.exit("missing or changed KRD-36 handoff evidence")
        body=card[1].split("\n### Task ",1)[0]
        if len(re.findall(r"^- \[[xX]\] ",body,re.M))!=26 or "- [ ]" in body:
            sys.exit("incomplete KRD-36 after handoff")


def verify_signed_audits(workspace,tested,tip):
    def read(*args):
        return subprocess.check_output(["libra","--no-pager",*args],cwd=workspace,text=True)
    p="docs/plan/plan-20261212-kubernetes-readiness.md"
    final=read("show",tip+":"+p)
    sealed={}
    commits=read("rev-list","--reverse",tested+".."+tip).splitlines()
    if len(commits)!=len(AUDIT_SOURCES) or commits[-1]!=tip:
        sys.exit("wrong audit count")
    verify_handoff_row(tested,read("show",tested+":"+p),read("show",commits[0]+":"+p),final)
    for key,revision in zip(AUDIT_SOURCES,commits,strict=True):
        proposed=final
        if key=="KRD-16":
            field="| `KRD-16` | `in-progress` / `locally-accepted` | `self` |"
            if revision!=tip or final.count(field)!=1:
                sys.exit("missing terminal self reference")
            proposed=final.replace(field,field.replace("`self`","`"+tip+"`"))
        sealed[key]=audit_evidence(read("show",revision+":"+p),proposed,key,revision,AUDIT_SOURCES[key])
    mark="\n### `KRD-16` 7 表面发版前书面兼容审计表\n"
    if final.count(mark)!=1:
        sys.exit("expected one release audit")
    rows=final.split(mark)[1].split("\n## Review log\n")[0].strip().removesuffix("\n\n---").splitlines()
    if len(rows)!=9 or rows[:2]!=["| 兼容表面 | 核查结论 | 实测证据 |","|---|---|---|"]:
        sys.exit("invalid KRD-16 header")
    for sid,key,row in zip("①②③④⑤⑥⑦",["KRD-76"]*4+["KRD-77","KRD-78","KRD-16"],rows[2:],strict=True):
        count=len(AUDIT_SOURCES[key])
        tail=f" | PASS | PASS (exit=0): {key}; checks {count}/{count}; sha256:{sealed[key]} |"
        if not row.endswith(tail) or not re.fullmatch(r"\| "+sid+r" [^|]+",row[:-len(tail)]):
            sys.exit("wrong release surface or digest: "+sid)
    if read("status","--short").strip() or read("rev-parse","HEAD").strip()!=tip:
        sys.exit("producer snapshot changed")


def verified_producer_tip(root, tested, *, staged_release=False):
    def vcs(*args):
        return subprocess.check_output(["libra", "--no-pager", *args], cwd=root, text=True)
    tip = vcs("rev-parse", "HEAD").strip()
    if not staged_release and vcs("status", "--short").strip():
        sys.exit("mega2 worktree must be clean for paired validation")
    chain = vcs("rev-list", "--reverse", tested + ".." + tip).splitlines()
    expected = [f"KRD-{n}" for n in range(71, 79)] + ["KRD-16"]
    if len(chain) != len(expected) or chain[-1] != tip:
        sys.exit("only approved audits may follow KRD-36")
    parent = tested
    for current, label in zip(chain, expected, strict=True):
        head, sep, body = vcs("log", "-n", "1", "--pretty=raw", current).partition("\n\n")
        if not sep or re.findall(r"(?m)^parent (\S+)$", head) != [parent]:
            sys.exit("invalid audit parent")
        if not re.search(r"(?m)^gpgsig \S", head) or not has_valid_final_sob(body):
            sys.exit("missing audit signature or DCO")
        if not body.strip() or re.findall(r"(?<![A-Z0-9-])KRD-\d{2}(?![A-Z0-9-])", body.strip().splitlines()[0]) != [label]:
            sys.exit("invalid audit subject")
        files = vcs("diff", "--name-only", parent, current).splitlines()
        if len(files) != 3 or set(files) != {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/README.md", "docs/plan/plan-status.md"}:
            sys.exit("audit must change exactly three plan documents")
        parent = current
    if vcs("rev-parse", "HEAD").strip() != tip:
        sys.exit("mega2 HEAD changed")
    return tip

def producer_anchor(integration, digest):
    if os.environ.get("KRD36_COMMIT_SHA") != integration["krd36_commit_sha"]:
        sys.exit("producer revision mismatch")
    expected = os.environ.get("DEP_KRD_05_SHA256")
    if not expected or expected != digest:
        sys.exit("producer receipt digest mismatch")
    if integration["run_id"] != os.environ.get("KRD36_RUN_ID"):
        sys.exit("producer run mismatch")
    if integration["mega2_image_id"] != os.environ.get("KRD32_IMAGE_ID"):
        sys.exit("producer image mismatch")

def load_and_verify_dep_krd_05_handoff(root, exp_bundle_sha, exp_pbase, exp_cbase, exp_imgs, exp_krd05_sha):
    krd05_p = outside_file_raw(os.environ.get("DEP_KRD_05_HANDOFF_FILE", ""), "DEP_KRD_05_HANDOFF_FILE", root)
    data = exact_handoff(krd05_p.read_bytes(), "dep_krd_05_sha256")
    if not isinstance(data, dict) or data.get("handoff_id") != "DEP-KRD-05":
        sys.exit("DEP_KRD_05_HANDOFF_FILE handoff_id mismatch")
    run_id = data.get("run_id")
    if not isinstance(run_id, str) or re.fullmatch(r"[A-Za-z0-9._-]{8,128}", run_id) is None:
        sys.exit(f"DEP_KRD_05_HANDOFF_FILE invalid run_id: {run_id!r}")
    bsha_file = data.get("dep_kui_05_bundle_sha256")
    if not isinstance(bsha_file, str) or re.fullmatch(r"[0-9a-f]{64}", bsha_file) is None or bsha_file != exp_bundle_sha:
        sys.exit("DEP_KRD_05_HANDOFF_FILE dep_kui_05_bundle_sha256 mismatch vs DEP_KUI_05_HANDOFF_FILE")
    pb_file = data.get("megaui_plan_base")
    cb_file = data.get("megaui_compose_base_sha")
    if pb_file != exp_pbase or cb_file != exp_cbase:
        sys.exit("DEP_KRD_05_HANDOFF_FILE megaui commit base mismatch")
    m2_pb = data.get("mega2_plan_base")
    k36_sha = data.get("krd36_commit_sha")
    if not isinstance(m2_pb, str) or not isinstance(k36_sha, str) or re.fullmatch(r"[0-9a-f]{40}", m2_pb) is None or re.fullmatch(r"[0-9a-f]{40}", k36_sha) is None or m2_pb == "0" * 40 or k36_sha == "0" * 40 or m2_pb == k36_sha:
        sys.exit("DEP_KRD_05_HANDOFF_FILE invalid mega2_plan_base / krd36_commit_sha")
    m2_img_id = data.get("mega2_image_id")
    if not isinstance(m2_img_id, str) or re.fullmatch(r"sha256:[0-9a-f]{64}", m2_img_id) is None:
        sys.exit(f"DEP_KRD_05_HANDOFF_FILE invalid mega2_image_id: {m2_img_id!r}")
    imgs_file = data.get("images")
    if not isinstance(imgs_file, dict) or imgs_file != exp_imgs or len(set(imgs_file.values())) != 3:
        sys.exit("DEP_KRD_05_HANDOFF_FILE images mismatch vs handoff table")
    pcommits_file = data.get("mega2_producer_commits")
    if not isinstance(pcommits_file, dict) or set(pcommits_file) != EXPECTED_MEGA2_PRODUCERS:
        sys.exit("DEP_KRD_05_HANDOFF_FILE mega2_producer_commits missing producer IDs")
    seen_m2 = set()
    for pid, csha in pcommits_file.items():
        if not isinstance(csha, str) or re.fullmatch(r"[0-9a-f]{40}", csha) is None or csha == "0" * 40 or csha == m2_pb or csha in seen_m2:
            sys.exit(f"DEP_KRD_05_HANDOFF_FILE invalid/duplicate producer commit for {pid}: {csha!r}")
        seen_m2.add(csha)
    if pcommits_file.get("KRD-36") != k36_sha:
        sys.exit("DEP_KRD_05_HANDOFF_FILE mega2_producer_commits['KRD-36'] != krd36_commit_sha")
    checks_file = data.get("checks")
    req_checks = {"ver2_stack_and_env_ok", "ver3_authz_401_ok", "ver4_authz_deny_200_ok", "ver5_ws_reject_ok"}
    if not isinstance(checks_file, dict) or set(checks_file) != req_checks or any(checks_file[k] is not True for k in req_checks):
        sys.exit(f"DEP_KRD_05_HANDOFF_FILE incomplete integration checks: {checks_file!r}")
    if data.get("krd36_locally_accepted") is not True:
        sys.exit("DEP_KRD_05_HANDOFF_FILE krd36_locally_accepted must be strictly True")
    core_krd05 = {
        "handoff_id": "DEP-KRD-05",
        "run_id": run_id,
        "dep_kui_05_bundle_sha256": bsha_file,
        "megaui_plan_base": pb_file,
        "megaui_compose_base_sha": cb_file,
        "mega2_plan_base": m2_pb,
        "krd36_commit_sha": k36_sha,
        "mega2_producer_commits": {pid: pcommits_file[pid] for pid in sorted(pcommits_file)},
        "mega2_image_id": m2_img_id,
        "images": imgs_file,
        "checks": {k: True for k in sorted(req_checks)},
        "krd36_locally_accepted": True,
    }
    want_krd05_sha = hashlib.sha256(json.dumps(core_krd05, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()
    if str(data.get("dep_krd_05_sha256", "")).strip() != want_krd05_sha:
        sys.exit("DEP_KRD_05_HANDOFF_FILE dep_krd_05_sha256 digest invalid")
    if want_krd05_sha != exp_krd05_sha:
        sys.exit("DEP_KRD_05_HANDOFF_SHA256 mismatch vs staged handoff table")
    producer_anchor(data, exp_krd05_sha)
    mega2_repo = Path(os.environ.get("MEGA2_REPO_DIR", str(root.parent / "mega2"))).resolve()
    if mega2_repo != (root.parent / "mega2").resolve() or m2_pb != m2_rec["plan_base"] or exp_pbase != mu_rec["plan_base"]:
        sys.exit("handoff history differs from approved paired bases")
    ancestor = subprocess.check_output(["libra", "merge-base", "--no-pager", k36_sha, "HEAD"], cwd=mega2_repo, text=True).strip()
    if ancestor != k36_sha:
        sys.exit("KRD-36 must be an ancestor of current mega2 HEAD")
    verify_mega2_producer_history(mega2_repo, m2_pb, k36_sha, pcommits_file)
    if mega2_repo != (root.parent / "mega2").resolve():
        sys.exit("handoff and E2E must use the same sibling mega2")
    paired_tip = verified_producer_tip(mega2_repo, k36_sha)
    verify_signed_audits(mega2_repo,k36_sha,paired_tip)
    verify_partner_plan(k36_sha)
    verify_partner_plan(paired_tip)
    return data

def audit_evidence(approved, proposed, key, commit, sources):
    import hashlib
    def extract(text):
        summary = text.split("\n## 实施证据汇总\n")
        if len(summary)!=2:
            sys.exit("missing audit evidence")
        intro = summary[1].split("\n### ",1)[0]
        receipts = [v for v in intro.splitlines() if v.startswith("AUDIT "+key+" ")]
        if len(receipts)!=len(sources):
            sys.exit("missing audit item: "+key)
        for i,(src,entry) in enumerate(zip(sources,receipts,strict=True),1):
            if not re.fullmatch(rf"AUDIT {key} {i:02} {src} PASS \(exit=0\) sha256:[0-9a-f]{{64}}",entry) or entry.endswith("0"*64):
                sys.exit("invalid audit item: "+entry)
        header = text.split("\n### Task "+key+":")
        if len(header)!=2:
            sys.exit("missing audit task")
        body=header[1].split("\n### Task ",1)[0]
        if body.count("**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`")!=1 or "- [ ]" in body:
            sys.exit("audit task not locally accepted")
        rows = [a for a in summary[1].split("\n## Review log\n",1)[0].splitlines() if a.startswith("| `"+key+"` |")]
        if len(rows)!=1:
            sys.exit("audit row count")
        cols=[p.strip() for p in rows[0].split("|")]
        if len(cols)!=9 or cols[0] or cols[-1] or cols[2]!="`in-progress` / `locally-accepted`":
            sys.exit("audit state mismatch")
        n=len(sources)
        ver=f"PASS (exit=0): checks {n}/{n}; AUDIT_OK"
        if key=="KUI-38":
            ver+="; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK"
        if cols[4]!=ver or not re.fullmatch(r"PASS \(P0=0, P1=0, P2=\d+\): sha256:[a-f0-9]{64}",cols[5]) or cols[5].endswith("0"*64):
            sys.exit("missing verification or review")
        docs="PASS (exit=0): docs/plan/plan-20261212-kubernetes-readiness.md; docs/plan/README.md; docs/plan/plan-status.md"
        cd="继承 `../mega2` `KRD-17`" if key=="KUI-38" else "继承 `KRD-17`"
        if cols[6:8]!=[docs,cd]:
            sys.exit("missing document or release evidence")
        return cols[3],cols[4:8],receipts
    actual=extract(approved)
    staged=extract(proposed)
    if actual[0]!="`self`" or staged[0]!="`"+commit+"`" or actual[1:]!=staged[1:]:
        sys.exit("signed audit row or source changed: "+key)
    return hashlib.sha256(("\n".join(actual[2])+"\n").encode()).hexdigest()


UI_AUDIT_SOURCES = ['KUI-03', 'KUI-03', 'KUI-16', 'KUI-03', 'KUI-04', 'KUI-06', 'KUI-20', 'KUI-24', 'KUI-08', 'KUI-33', 'KUI-19', 'KUI-11', 'KUI-23', 'KUI-23', 'KUI-35', 'KUI-35', 'KUI-35']
UI_AUDIT_TAILS = ['drizzle; KUI-30; db-init; 1001; KUI-03; DEPS_PG_DRIZZLE_ORM_OK', 'collab-server; readyz; livez; PID1', 'migrations=0039..0044; rate_limit; user_presence; await; DML', 'OP-01; EMAIL_DEFAULT_FROM; X-First-Attempt-At; blocked_reconciliation; SMTP; HTTP_409_OK']
def bind_storage_audit(origin, proposed, commit):
    audit_evidence(origin, proposed, "KUI-38", commit, UI_AUDIT_SOURCES)
    for sid,tail in zip("②③④⑤", UI_AUDIT_TAILS, strict=True):
        def row(text):
            lines=[s for s in text.splitlines() if s.startswith("| "+sid+" ")]
            if len(lines)!=1 or not lines[0].endswith(" | PASS | PASS (exit=0): "+tail+" |"):
                sys.exit("unsigned storage audit: "+sid)
            return lines[0]
        if row(origin)!=row(proposed):
            sys.exit("KUI-38 audit changed: "+sid)


def require_candidate_acceptance(text):
    parts=text.split("\n### Task KUI-28:")
    if len(parts)!=2:
        sys.exit("missing KUI-28 body")
    body=parts[1].split("\n### Task ",1)[0]
    if "- [ ]" in body or body.count("- [x]")!=13:
        sys.exit("KUI-28 VER4 or acceptance not checked")
    selected=[l for l in text.splitlines() if l.startswith("| `KUI-28` | `in-progress` / `locally-accepted` |")]
    if len(selected)!=1:
        sys.exit("expected signed candidate row")
    row=selected[0].split("|")
    if row[3].strip()!="`00834e5a0e6563f31f64247cbf12d400f7b4f482`" or not row[4].strip().startswith("PASS (exit=0): checks 4/4; AC_OK; SECOND_OK; INTERRUPT_OK; DRIFT_OK; CACHE_OK; "):
        sys.exit("missing KUI-28 signed evidence")
    parts=text.split("\n### Task KUI-40:")
    if len(parts)!=2:
        sys.exit("missing KUI-40 body")
    body=parts[1].split("\n### Task ",1)[0]
    if "- [ ]" in body or body.count("- [x]")!=103:
        sys.exit("KUI-40 VER4..81 or acceptance not checked")
    selected=[l for l in text.splitlines() if l.startswith("| `KUI-40` | `in-progress` / `locally-accepted` |")]
    if len(selected)!=1:
        sys.exit("expected signed candidate row")
    row=selected[0].split("|")
    if row[3].strip()!="`082bcf77e34a6ff4aa4125bdc03ff3d3a975a49e`" or not row[4].strip().startswith("PASS (exit=0): checks 81/81; AC_OK; SECOND_OK; INTERRUPT_OK; DRIFT_OK; CACHE_OK; "):
        sys.exit("missing KUI-40 signed evidence")


def verify_member_evidence(clean_lines, ev_rows):
    import unicodedata
    def fail(msg):
        sys.exit(msg)

    FENCE_OPEN_RE = re.compile(r"^[ ]{0,3}(`{3,}|~{3,})(.*)$")
    def is_fence_open(ln):
        mf = FENCE_OPEN_RE.match(ln)
        if mf and not (mf.group(1)[0] == "`" and "`" in mf.group(2)):
            return mf.group(1)[0], len(mf.group(1))
        return None

    def is_fence_close(ln, ch, n):
        return bool(re.fullmatch(rf"[ ]{{0,3}}{re.escape(ch)}{{{n},}}[ \t]*", ln))

    def _find_close_bt(s, start, n):
        j = start
        L = len(s)
        while j < L:
            if s[j] == "`":
                k = j
                while k < L and s[k] == "`":
                    k += 1
                if k - j == n:
                    return j, k
                j = k
            else:
                j += 1
        return -1, -1

    _CMT_END_RE = re.compile(r"--!?>")
    _INLINE_CMT_END_RE = re.compile(r"-->")
    _TERM_BAD_HTML_TAG_RE = re.compile(r"</?[A-Za-z][A-Za-z0-9-]*(?:[\s/>]|$)|<\?|<![A-Za-z\[]")
    _TERM_EXTRA_INVIS = frozenset("\u034f\u180e\u3164\uffa0\u115f\u1160\u2800\u200b\u200c\u200d\ufeff\ufffc\u17b4\u17b5")
    _TERM_CONFUSABLES = str.maketrans({
        "а":"a","е":"e","о":"o","р":"p","с":"c","х":"x","і":"i","ѕ":"s","ԁ":"d","ѵ":"v","у":"y","к":"k","м":"m","т":"t","н":"h","в":"b","г":"r",
        "А":"A","Е":"E","О":"O","Р":"P","С":"C","Х":"X","І":"I","Ѕ":"S","Ԁ":"D","Ѵ":"V","У":"Y","К":"K","М":"M","Т":"T","Н":"H","В":"B",
        "α":"a","β":"b","ε":"e","ο":"o","ρ":"p","ν":"v","χ":"x","ι":"i","ϲ":"c","υ":"u","τ":"t","κ":"k","μ":"m","η":"n",
        "Α":"A","Β":"B","Ε":"E","Ζ":"Z","Η":"H","Ι":"I","Κ":"K","Μ":"M","Ν":"N","Ο":"O","Ρ":"P","Τ":"T","Υ":"Y","Χ":"X","Ϲ":"C",
        "\u0131":"i","\u1d00":"a","\u0274":"n",
        "\u2044":"/","\u2215":"/","\uff0f":"/","\u29f8":"/","\u2571":"/",
    })

    def _term_norm_cell(raw_s, *, strip_md=True):
        s = "".join(ch for ch in raw_s if unicodedata.category(ch) not in ("Cf", "Mn") and ch not in _TERM_EXTRA_INVIS)
        if strip_md:
            s = re.sub(r"[`*]", "", s)
        s = unicodedata.normalize("NFKC", s).translate(_TERM_CONFUSABLES)
        s = "".join(ch for ch in s if unicodedata.category(ch) not in ("Cf", "Mn") and ch not in _TERM_EXTRA_INVIS)
        return " ".join(s.split())

    def _term_strip_inline_code(ln):
        out = []
        i = 0
        L = len(ln)
        while i < L:
            if ln[i] == "\\" and i + 1 < L:
                i += 2
                continue
            if ln[i] == "`":
                bt = i
                while bt < L and ln[bt] == "`":
                    bt += 1
                _, cend = _find_close_bt(ln, bt, bt - i)
                if cend != -1:
                    i = cend
                    continue
                out.append(ln[i:bt])
                i = bt
                continue
            out.append(ln[i])
            i += 1
        return "".join(out)

    def _opens_container_comment(line):
        rest = re.sub(r"^[ ]{0,3}", "", line)
        while True:
            m = re.match(r"^[ ]{0,3}>[ \t]*", rest)
            if m:
                rest = rest[m.end():]
                continue
            m = re.match(r"^[ ]{0,3}(?:[-+*]|\d{1,9}[.)])[ \t]+", rest)
            if m:
                rest = rest[m.end():]
                continue
            break
        return rest.startswith("<!--")

    def strip_unfenced_html_comments(raw_lines):
        out = []
        in_fence = False
        fence_ch = ""
        fence_len = 0
        in_comment = False
        cmt_payload = []
        for ln in raw_lines:
            pos = 0
            comment_close_line = False
            if in_comment:
                me = _CMT_END_RE.search(ln)
                if not me:
                    cmt_payload.append(ln)
                    out.append("")
                    continue
                if me.group(0) == "--!>":
                    sys.exit(f"HTML5 bang comment terminator forbidden in unfenced plan line: {ln}")
                cmt_payload.append(ln[:me.start()])
                payload = "\n".join(cmt_payload)
                if re.search(r"(?i)<[A-Za-z/]|\b(?:PASS|FAIL)\b|Verdict:|reviewed_plan_blob_sha256:", payload):
                    sys.exit(f"comment hides protected text: {payload[:48]}")
                cmt_payload = []
                pos = me.end()
                in_comment = False
                comment_close_line = True
            if not in_fence:
                fo = is_fence_open(ln)
                if fo:
                    in_fence = True
                    fence_ch, fence_len = fo
                    out.append(ln)
                    continue
            else:
                out.append(ln)
                if is_fence_close(ln, fence_ch, fence_len):
                    in_fence = False
                    fence_ch = ""
                    fence_len = 0
                continue
            is_tbl = ln[pos:].lstrip().startswith("|")
            buf = []
            L = len(ln)
            raw_html_line = comment_close_line or _opens_container_comment(ln)
            while pos < L:
                ch = ln[pos]
                if ch == "\\" and pos + 1 < L and ln[pos + 1] in ("<", "`", "\\"):
                    buf.append(ln[pos : pos + 2])
                    pos += 2
                    continue
                if ch == "`" and not raw_html_line:
                    bt = pos
                    while bt < L and ln[bt] == "`":
                        bt += 1
                    _, cend = _find_close_bt(ln, bt, bt - pos)
                    if cend != -1:
                        buf.append(ln[pos:cend])
                        pos = cend
                    else:
                        buf.append(ln[pos:bt])
                        pos = bt
                    continue
                if ln.startswith("<!--", pos):
                    if is_tbl:
                        sys.exit(f"HTML comment syntax forbidden in table row: {ln}")
                    if ln.startswith("<!-->", pos):
                        pos += 5
                        continue
                    if ln.startswith("<!--->", pos):
                        pos += 6
                        continue
                    is_blk_open = _opens_container_comment(ln[:pos] + "<!--")
                    end_re = _CMT_END_RE if is_blk_open else _INLINE_CMT_END_RE
                    me = end_re.search(ln, pos + 4)
                    if me:
                        payload = ln[pos + 4:me.start()]
                        if re.search(r"(?i)<[A-Za-z/]|\b(?:PASS|FAIL)\b|Verdict:|reviewed_plan_blob_sha256:", payload):
                            sys.exit(f"comment hides protected text: {payload[:48]}")
                        if is_blk_open:
                            if me.group(0) == "--!>":
                                sys.exit(f"HTML5 bang comment terminator forbidden in unfenced plan line: {ln}")
                            pos = me.end()
                        else:
                            m_h5 = _CMT_END_RE.search(ln, pos + 4, me.end())
                            if m_h5 and m_h5.group(0) == "--!>":
                                sys.exit(f"ambiguous HTML5 bang comment terminator forbidden in unfenced plan line: {ln}")
                            pos = me.end()
                        continue
                    if is_blk_open:
                        in_comment = True
                        cmt_payload = [ln[pos + 4:]]
                        break
                    if _CMT_END_RE.search(ln, pos + 4):
                        sys.exit(f"ambiguous HTML5 bang comment terminator forbidden in unfenced plan line: {ln}")
                    buf.append(ln[pos : pos + 4])
                    pos += 4
                    continue
                buf.append(ch)
                pos += 1
            piece = "".join(buf)
            if raw_html_line:
                piece = piece.replace("`", "")
            out.append(piece)
        if in_comment:
            sys.exit("unclosed unfenced HTML comment in plan")
        return out

    SAFE_PHRASE_RE = re.compile(
        r"(?<![A-Za-z0-9_-])(?:non-(?:owner|root|loopback|null|empty|privileged)|error-free|blocked_reconciliation)(?![A-Za-z0-9_-])",
        re.I,
    )
    NEG_TOK_RE = re.compile(
        r"(?<![A-Za-z0-9])(?:NOT|NO|NON|FAIL(?:ED|URE|S|ING)?|ERROR(?:S)?|ERR|REJECT(?:ED)?|BLOCKED|PENDING|TODO|TBD|CANCEL(?:LED)?|SKIP(?:PED)?|OMIT(?:TED)?|TIMEOUT|TIMED\s*OUT|ABORT(?:ED)?|PANIC|CRASH(?:ED)?|NON-?ZERO|UNVERIFIED|UNRESOLVED|BROKEN"
        r"|MISMATCH(?:ED)?|INVALID|DENIED|REFUSED|INCOMPATIBLE|VIOLATION|REGRESSION|OUTSTANDING|REMAINS?\s+OPEN|DEFERRED|NO[\s-]+GO|MISSING|ABSENT|UNPERFORMED|UNEXECUTED|UNCOMMITTED|UNSIGNED|UNRELEASED|UNPUSHED|UNCHANGED|UNTOUCHED|UNMODIFIED|UNUPDATED|UNSYNCED|UNCHECKED|UNPUBLISHED|UNTESTED|UNSUBMITTED"
        r"|INCOMPLETE|PARTIAL(?:LY)?|NEVER|FORGOT(?:TEN)?|DID\s+NOT|NOT\s+(?:APPROVED|PASSED|DONE|RUN|EXECUTED|COMMITTED|SIGNED|SYNCED|UPDATED|CHANGED|MODIFIED|VERIFIED|CHECKED|PERFORMED|SUBMITTED|PUBLISHED|RELEASED|COMPLETE(?:D)?|SUCCESS(?:FUL)?)"
        r"|NO\s+(?:COMMIT|SIGN(?:ATURE)?|SUBMISSION|RELEASE|SYNC)|WITHOUT\s+(?:COMMIT(?:TING)?|SIGN(?:ING|ATURE)?|SYNC(?:ING)?|UPDAT(?:E|ING)|DOC(?:S|UMENT(?:ATION)?)?)"
        r"|(?:exit(?:ed)?(?:\s+with)?(?:\s+(?:status|code))?|return(?:ed)?(?:\s+(?:status|code))?|rc|exit_code|status_code)\s*[:：=_]?\s*[1-9]\d*|P[01]\s*(?:[:：=_]\s*(?!0(?![0-9]))\d+|finding|issue|blocker|defect|bug))(?![A-Za-z0-9])"
        r"|未(?:通过|不|兼容|审查|验证|解决|完成|批准|关闭|修复|检查|核对|提交|签名|签署|推送|成功|执行|发布|同步|更新|修改|改动|变更|更改|变|改|补|写|含|列|动|运行|落实|落地|合入|涉及|启动|生成|写出|产出|闭合)"
        r"|不(?:通过|兼容|同步|更新|修改|改动|变更|变|改|成功|完整|适用|涉及|需要|必|执行|提交|签名)|没(?:有|改|动|提交|签名|执行|同步|更新|完成|通过|发布)"
        r"|无(?:改动|变更|变化|文档(?:改动|变更|更新|修改|变化)?|关|影响|实测|证据|提交|签名|更新|修改|同步|发布|效|内容)"
        r"|(?:(?:docs?|config|apps|packages|scripts|docker|\.github)/[A-Za-z0-9._/@-]+|[A-Za-z0-9._/-]+\.(?:md|toml|yaml|yml|json|sql|sh|example)|文档|文件|说明|账本|README|plan-status)(?:[：:\s]+[-—/]+|[：:\s]*(?:略|免改?|空|没有|不变|未改|未动|无)|[：:])[ \t]*(?=$|[,，;；)）])"
        r"|(?<![\u4e00-\u9fffA-Za-z0-9_])(?:略|免|免改|缺|缺失|缺少|遗漏|空白)(?![\u4e00-\u9fffA-Za-z0-9_])"
        r"|否决|拒绝|不予批准|裁决为否|待(?:定|执行|修|修复|更新|修改|补充|补|写|提交|签名|推送|同步|核对|确认|处理|完善|落实|验证|检查)|失败|报错|异常|跳过|超时|阻断|驳回",
        re.I,
    )
    FORBIDDEN_TAIL_CHARS_RE = re.compile(r'[{}"\x27]')
    KV_RE = re.compile(r'(?<![A-Za-z0-9_])["\x27]?([A-Za-z_][A-Za-z0-9_-]{0,24})["\x27]?\s*[:：=]\s*["\x27]?([A-Za-z0-9_.-]+)["\x27]?')
    VER_TOK_PAT1 = re.compile(r"^(?:sha256:[0-9a-f]{64}|[0-9a-f]{40})$", re.I)
    VER_TOK_PAT2 = re.compile(r"^(?:vitest|tests?|specs?|links?|checks?|cases?|jobs?|migrations?|targets?|suites?|files?)\s+(\d+)/(\d+)$", re.I)
    VER_TOK_PAT3 = re.compile(r"^(?:run=[1-9]\d*(?:/[1-9]\d*)?|attempt=[1-9]\d*|uid=\d+|port=[1-9]\d*|http=\d{3}|window=[1-9]\d*[smhd]|migrations=[0-9.,/-]+|image=sha256:[0-9a-f]{64})$", re.I)
    VER_TOK_MARKER_RE = re.compile(r"^[A-Z][A-Z0-9_-]{1,63}_OK$")
    VER_TOK_ID_RE = re.compile(r"^(?:KUI|KRD|DEP-KUI|DEP-KRD|DEFER-KUI|DEFER-KRD|CMD|OP|ER|GC|ADR|REL-KUI|REL-KRD)-[A-Z0-9-]+$")
    VER_TOK_FILE_RE = re.compile(r"^(?:(?:\.[A-Za-z0-9._-]+)|(?:(?:@[A-Za-z0-9_-]+/)?(?:[A-Za-z0-9._-]+/)*[A-Za-z0-9._-]+\.(?:ts|tsx|js|mjs|cjs|json|yml|yaml|sql|sh|md|rs|toml|py|example|lock))|(?:(?:apps|packages|docs|scripts|docker|src|crates|tests|\.github)/[A-Za-z0-9._/@-]+))$")
    VER_TOK_TERM_RE = re.compile(
        r"^(?:vitest|typecheck|lint|build|tsc|cargo|fmt|clippy|check|test|build-tests|docker|compose|psql|drizzle|standalone|artifact|migration|rate_limit|user_presence|internal_email_idempotency|notifications-email|PostgresIdempotencyStore|EMAIL_DEFAULT_FROM|MEGA_COLLAB_BROWSER_URL|X-First-Attempt-At|blocked_reconciliation|check-secret-keys|check-docs-links|check-env-placeholders|check-env-comments|check-public-assets|check-brand-residue|dockerignore|cold-db|db-init|collab-server|megaui-next|megaui-collab|megaui-db-init|mega2|mega2-snowflake-cutover|website-db-init|readyz|livez|healthz|openapi|ws|authz|vault|redis|postgres|rustfs|snowflake|cgroup|cutover|orbstack|linux|systemd|SIGTERM|SIGKILL|PID1|DML|GRANT|COALESCE|SMTP|Resend|upsertUserPresence|handlePresencePost|handleUsersGet|isUsersOnlineMap|await|non-owner|non-root|non-null|non-loopback|non-empty|non-privileged|error-free|23h|400|401|404|422|429|503|200|0440|1001|10001)$",
        re.I,
    )
    ER05_TOK_EXACT_RE = re.compile(r"^(?:sha256:[0-9a-f]{64}|[0-9a-f]{40,64}|report=[A-Za-z0-9_./-]+\.md|[A-Za-z0-9_./-]+\.md|(?:KUI|KRD)-\d{2}|ER-05|[A-Z][A-Z0-9_-]{1,63}_OK)$")
    ER05_TOK_KV_RE = re.compile(r"^(?:reviewer=(?:claude|codex|claude-code|dual)|round=r[1-9]\d*|p2=(?:0|fixed|closed))$", re.I)

    def check_kv_and_neg(raw_str, *, label="cell"):
        if FORBIDDEN_TAIL_CHARS_RE.search(raw_str):
            sys.exit(f"forbidden structured/quoted syntax in {label}: {raw_str}")
        doc_safe = re.sub(r"(?<![A-Za-z0-9_./-])docs/errors(?:\.en)?\.md(?![A-Za-z0-9_./-])", "docs/guide.md", raw_str)
        masked = re.sub(r"(?<![A-Za-z0-9_])(?:0|zero)\s+(?:failed|failures?)\b", " ", SAFE_PHRASE_RE.sub(" ", doc_safe), flags=re.I)
        if NEG_TOK_RE.search(masked):
            sys.exit(f"non-passing/negative token in {label}: {raw_str}")
        for m_kv in KV_RE.finditer(raw_str):
            k = "_".join(m_kv.group(1).strip().lower().split())
            v = m_kv.group(2).strip().lower()
            if re.search(r"(?:exit|rc|code|status|result|verdict|fail|err|skip|omit|warn|ok|pass|success)", k) or k in ("p0", "p1"):
                sys.exit(f"forbidden status/exit/P0-P1 field {k}={v} in {label}: {raw_str}")

    _WORD_NUMS = {"zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10}
    _NA_EN_RE = re.compile(
        r"(?<![A-Za-z0-9_])(?:N\s*/\s*A|N\.A\.?|NA|not\s+applicable|nothing|none|nil|no[\s-]+(?:docs?|changes?|updates?|modifications?|impact)|waiv(?:ed|er)|exempt(?:ed|ion)?)(?![A-Za-z0-9_])",
        re.I,
    )
    _NA_ZH_RE = re.compile(
        r"不适用|不涉及|不需要|豁免|无(?:文档(?:改动|变更|变化|更新|修改)|改动|变更|变化|关|影响|实测|证据)|(?<![\u4e00-\u9fffA-Za-z0-9_])(?:无|无需|无须)(?![\u4e00-\u9fffA-Za-z0-9_])|无(?:需|须)(?:更新|修改|同步|改动|变更|文档|核对|检查|要)"
    )
    _DOC_EVIDENCE_RE = re.compile(
        r"(?<![A-Za-z0-9_./-])(?:(?:docs|config|apps|packages|scripts|docker|\.github)/[A-Za-z0-9._/@-]+|[A-Za-z0-9._/-]+\.(?:md|toml|yaml|yml|json|sql|sh|example)|README\.md|CHANGELOG\.md|plan-status\.md|plan-long\.md|plan-20261212-kubernetes-readiness\.md)(?![A-Za-z0-9_/-])",
        re.I,
    )
    _CD_AFFIRM_RE = re.compile(
        r"^PASS\s*\(\s*exit=0\s*\)\s*:\s*\S"
        r"|(?<![A-Za-z0-9_-])(?:ok|pass(?:ed)?|verified|signed|committed|pushed|released|published|locally-accepted|complete(?:d)?|done|synced|v\d+\.\d+\.\d+|[0-9a-f]{40}|sha256:[0-9a-f]{64})(?![A-Za-z0-9_-])"
        r"|本地签名提交|签名提交|已签名|已提交|已推送|已发布|已验证|已通过|已核验|已闭合|已完成|无需推送|无须推送",
        re.I,
    )
    _OF_QUAL_RE = r"(?:[\s-]+(?:passed|succeeded|verified|checked|synced|completed|passing|green|ok|jobs?|tests?|checks?|docs?|files?|runs?|suites?|cases?|specs?|migrations?|links?)){0,2}"
    _WORD_PAT_RE = r"(?:zero|one|two|three|four|five|six|seven|eight|nine|ten)"

    _EXACT_CD_TEMPLATES = frozenset((
        "继承 `KRD-17`",
        "继承 `../mega2` `KRD-17`",
        "交付 `DEP-KUI-02` + `../mega2` `KRD-17`",
    ))
    _CONTRA_RE = re.compile(
        r"(?i)(?<![A-Za-z0-9_])(?:signed|committed|updated|verified|pushed)\s*(?:[=:：]\s*(?:false|0|no|none|null|off|n|否|nope|nah)\b|\b(?:is|was)\s+(?:false|0)\b|[\[(]\s*(?:false|0|nope|nah)\b|(?:=>|->|==)\s*false\b)"
        r"|will\s+be\s+(?:committed|signed)|to\s+be\s+committed|committed\s+later|committed\s+then\s+reverted|committed\s+and\s+then\s+reverted"
        r"|isn['\u2019]t\s+(?:updated|pushed)|wasn['\u2019]t\s+updated|to\s+be\s+updated\s+later|yet\s+to\s+be\s+updated"
        r"|same\s+as\s+(?:before|previous|last\s+time)|kept\s+as\s+before|\bas\s+is\b|\bas-is\b|\bidentical\b|\bstale\b|\boutdated\b|\blater\b|\breverted\b|\bWIP\b|\bdraft\b|\bpostponed\b|\bto\s+do\b|\bstill\s+old\b|\bunrevised\b"
        r"|0\s+lines\s+changed|diff\s+empty|\bunaffected\b|should\s+be\s+updated|needs\s+update|force-reverted|reset\s+--hard|commit\s+reverted"
        r"|will\s+update|update\s+next\s+card|was\s+rolled\s+back|rolled\s+back|backed\s+out|(?:ran|executed|executing)(?:[\s,]+[A-Za-z][A-Za-z-]*){0,8}[\s,]+(?:0+|0x0|zero)(?:\s+[A-Za-z][A-Za-z0-9-]*){0,2}\s*(?:tests?|checks?|cases?|specs?|suites?|jobs?|unit-tests?)\b|(?:ran|executed|executing)(?:[\s,]+[A-Za-z][A-Za-z-]*){0,8}[\s,]+(?:0+|0x0|zero)\b(?!\s+(?:failed|failures)\b)|\b0\s+tests?\b|(?<![0-9])(?:0+|零)\s*(?:个|個|項)\s*(?:测试|測試|用例)"
        r"|\btests?\s+(?:ran|run|executed)\s*[:：]\s*(?:0|zero)\b"
        r"|\b0\s+test\(s\)\s+(?:ran|run|executed)\b"
        r"|未能提交|计划本地签名提交|本地签名提交\s+undone|文档缺失|保持原样|原样保留|沿用旧版|照旧|维持现状|后续更新|留待后续|稍后补|下一卡更新|已回滚|回滚|零改动|忘了改|漏改|不用改|免于修改|需更新|应更新|未變更|不變|原封不动|未作修改|依旧|老样子|暂缓|稍后|回頭補|原样|照抄|保留旧版|以后再改|改天|回头补|待会儿"
        r"|不\s*ok|n\s+o\s+t\s+ok|ok\?|是否已提交|已撤销|拟签名提交|准备签名提交|签名提交中|将签名提交|稍后签名提交"
        r"|已签名\?否|签名提交\(作废\)|本地签名提交被撤回|本地签名提交\s+dropped"
        r"|v0\.0\.0|0{40}"
    )
    _TERMINAL_DOC = {"KRD-18": "终态 3 文档闭合", "KUI-14": "终态 4 文件"}

    _QUALIFIER_NEG_RE = re.compile(
        r"(?i)(?<![A-Za-z0-9_])(?:signed|committed|updated|verified|pushed)\b"
        r"(?:(?:(?!false\s+(?:alarm|positive)).)*?(?:(?!false\s+(?:alarm|positive))\b(?:false|nope|nah|unsuccessful|untrue|lie|fake|forged)\b|(?:=>|->|==|\u2192|\u21d2)\s*(?:false|0|no|nope)\b)|\s*!\s*true\b|\s*(?:\(\s*){1,4}(?:f|✗|×|否)\s*(?:\)\s*){1,4}|\s*[\[（]\s*(?:✗|×|否|f)\s*[\]）]|\s*[✗×])"
    )

    def _nested_sign_denial(text):
        pairs = {"(": ")", "[": "]", "（": "）"}
        marks = {"n", "f", "false", "0", "nope", "nah"}
        syms = {"否", "✗", "×"}
        verb_re = re.compile(r"(?i)(?<![A-Za-z0-9_])(?:signed|committed|updated|verified|pushed)\b")
        arrow_re = re.compile(r"(?:=>|->|==|\u2192|\u21d2)\s*(?:false|0|no|nope)\b", re.I)
        for m in verb_re.finditer(text):
            rest = text[m.end():]
            if arrow_re.search(rest):
                return True
            rest = rest.lstrip()
            if not rest or rest[0] not in pairs:
                continue
            stack = [pairs[rest[0]]]
            end = -1
            i = 1
            while i < len(rest):
                ch = rest[i]
                if ch in pairs:
                    stack.append(pairs[ch])
                elif ch == stack[-1]:
                    stack.pop()
                    if not stack:
                        end = i
                        break
                i += 1
            if end < 0:
                continue
            cur = rest[:end + 1].strip()
            while len(cur) >= 2 and cur[0] in pairs and cur[-1] == pairs[cur[0]]:
                nxt = cur[1:-1].strip()
                if not nxt:
                    break
                cur = nxt
            if cur.lower() in marks or cur in syms:
                return True
        return False

    _DEFAULT_IGNORABLE_RE = re.compile(
        "[\u00ad\u034f\u0600\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f"
        "\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufff9"
        "\U00013430\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0000-\U000e0fff]"
    )

    def check_er06_cd_cell(cv_raw, label, *, allow_remote_pending=False, allow_na=True, require_doc_evidence=False, require_cd_evidence=False, card_id=None):
        raw_cell = cv_raw.strip()
        if require_cd_evidence and raw_cell in _EXACT_CD_TEMPLATES:
            expected = "继承 `../mega2` `KRD-17`"
            if card_id == "KUI-13":
                expected = "交付 `DEP-KUI-02` + `../mega2` `KRD-17`"
            elif card_id == "KUI-14":
                expected = None
            if raw_cell != expected:
                sys.exit(f"{label} C/D disposition does not match {card_id}")
        elif allow_na and not require_doc_evidence and raw_cell not in {"N/A", "`N/A`"}:
            sys.exit(f"{label} requires explicit N/A")
        cv = _term_norm_cell(cv_raw, strip_md=True)
        if not cv:
            sys.exit(f"empty {label}: {cv_raw!r}")
        if raw_cell not in _EXACT_CD_TEMPLATES:
            cleaned = re.sub(r"[`*_~\\]+", "", cv)
            compact = re.sub(r"\s+", "", unicodedata.normalize("NFKC", _DEFAULT_IGNORABLE_RE.sub("", cleaned)))
            if "继承" in compact or "繼承" in compact or (require_cd_evidence and "交付" in compact):
                sys.exit(f"non-canonical inheritance template in {label}: {cv_raw!r}")
        if not re.search(r"[0-9A-Za-z\u4e00-\u9fff]", cv):
            sys.exit(f"punctuation-only or non-affirmative {label}: {cv_raw!r}")
        if _CONTRA_RE.search(cv) or _QUALIFIER_NEG_RE.search(cv) or _nested_sign_denial(cv):
            sys.exit(f"contradictory or deferred outcome in {label}: {cv_raw!r}")
        chk = re.sub(r"(?<![A-Za-z0-9_-])remote-pending(?![A-Za-z0-9_-])", " ", cv, flags=re.I) if allow_remote_pending else cv
        if re.search(r"待(?:定|执行|修|修复|更新|修改|补充|补|写|提交|签名|推送|同步|核对|确认|处理|完善|落实|验证|检查)|未检查|未核对|未同步|pending|TODO|TBD", chk, re.I):
            sys.exit(f"pending or unchecked placeholder in {label}: {cv_raw!r}")
        if allow_remote_pending and "remote-pending" in cv.lower():
            if re.search(r"(?:待|FAIL|ERR|TODO|TBD|blocker|0/\d+)", chk, re.I):
                sys.exit(f"invalid text paired with remote-pending in {label}: {cv_raw!r}")
        m_pass = re.match(r"^PASS\s*\(\s*exit=0\s*\)\s*:\s*(.*)$", chk, re.I)
        body_for_kv = m_pass.group(1).strip() if m_pass else chk
        if m_pass and not body_for_kv:
            sys.exit(f"empty PASS (exit=0) payload in {label}: {cv_raw!r}")
        if not allow_na:
            if _NA_EN_RE.search(cv) or _NA_EN_RE.search(body_for_kv) or _NA_ZH_RE.search(cv) or _NA_ZH_RE.search(body_for_kv):
                sys.exit(f"disallowed N/A or exemption in {label}: {cv_raw!r}")
        check_kv_and_neg(body_for_kv, label=label)
        masked_cnt = re.sub(r"\b(?:19|20)\d{2}[-/]\d{2}[-/]\d{2}\b", " ", cv)
        masked_cnt = re.sub(r"\bv?\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?\b", " ", masked_cnt)
        masked_cnt = re.sub(r"\brun=[1-9]\d*/[1-9]\d*\b", " ", masked_cnt, flags=re.I)
        for m_pct in re.finditer(r"(?<![0-9.])(\d+(?:\.\d+)?)\s*(?:%|percent(?:age)?\b|pct\b)", masked_cnt, re.I):
            if float(m_pct.group(1)) < 100.0:
                sys.exit(f"zero or partial percentage {m_pct.group(0)!r} in {label}: {cv_raw!r}")
        for m_rat in re.finditer(r"(?<![0-9])(?<!\d\.)(?=(\d+(?:\.\d+)?)\s*/\s*(\d+(?:\.\d+)?)(?![0-9]|\.\d))", masked_cnt):
            a, b = float(m_rat.group(1)), float(m_rat.group(2))
            if b <= 0 or a != b:
                sys.exit(f"zero or partial count ratio {m_rat.group(1)}/{m_rat.group(2)} in {label}: {cv_raw!r}")
        for m_of in re.finditer(rf"(?<![A-Za-z0-9])(\d+|{_WORD_PAT_RE}){_OF_QUAL_RE}[\s-]+(?:out[\s-]+of|of)[\s-]+(?:the[\s-]+)?(\d+|{_WORD_PAT_RE})(?![A-Za-z0-9])", masked_cnt, re.I):
            a_raw, b_raw = m_of.group(1).lower(), m_of.group(2).lower()
            a = _WORD_NUMS[a_raw] if a_raw in _WORD_NUMS else int(a_raw)
            b = _WORD_NUMS[b_raw] if b_raw in _WORD_NUMS else int(b_raw)
            if b <= 0 or a != b:
                sys.exit(f"zero or partial 'of' count ratio {m_of.group(0)!r} in {label}: {cv_raw!r}")
        if re.search(
            r"(?i)(?<![A-Za-z0-9_])(?:pass(?:ed)?|succ(?:eeded|ess)?|ok|checked|synced|verified|run|running|executed|applied|found|jobs?|tests?|checks?|docs?|files?|runs?|suites?|cases?|specs?|migrations?|links?)\s*(?:[:=]|count\s*[:=]?)\s*(?:0|zero)(?![0-9A-Za-z])"
            r"|\b(?:0|zero)\s+(?:(?:jobs?|tests?|checks?|docs?|files?|runs?|suites?|cases?|specs?|migrations?|links?)\s+)?(?:passed|succeeded|verified|checked|synced|completed|passing|green|run|running|executed|applied|found)\b",
            masked_cnt,
        ):
            sys.exit(f"zero-success count in {label}: {cv_raw!r}")
        if re.search(r"(?<![0-9])\.\d+\s*(?:%|percent(?:age)?\b|pct\b)", masked_cnt, re.I):
            sys.exit(f"incomplete percentage token in {label}: {cv_raw!r}")
        if re.search(
            r"(?i)(?<![A-Za-z0-9_])(?:0+|zero)(?:\s+[A-Za-z][A-Za-z0-9-]*)?\s+(?:tests?|specs?|cases?)\b",
            masked_cnt,
        ) and re.search(
            r"(?i)(?<![A-Za-z0-9_])(?:running|ran|run|executed|executing|passed|passing|verified|checked|synced|completed|succeeded|applied|found|green)\b",
            masked_cnt,
        ):
            sys.exit(f"zero-work count in {label}: {cv_raw!r}")
        if re.search(
            r"(?i)\b(?:0|zero)\b(?:\s+[A-Za-z][A-Za-z0-9-]*){1,6}\s+(?:ran|run|running|executed|passed|succeeded|verified|completed|applied|found)\b",
            masked_cnt,
        ):
            sys.exit(f"zero-work count in {label}: {cv_raw!r}")
        if require_doc_evidence:
            required_paths = {
                "KUI-02": ('docs/configuration.md', 'README.zh.md', 'README.md'),
                "KUI-29": ('docs/configuration.md',),
                "KUI-03": ('packages/database/README.md', 'env.example', 'docs/configuration.md'),
                "KUI-16": ('docs/configuration.md', 'docs/implementation/document-page-features.md'),
                "KUI-04": ('docs/configuration.md',),
                "KUI-20": ('docs/configuration.md',),
                "KUI-06": ('docs/configuration.md',),
                "KUI-37": ('docs/configuration.md', 'README.md', 'README.zh.md'),
                "KUI-32": ('docs/configuration.md',),
                "KUI-19": ('docs/configuration.md', 'docs/implementation/feishu-login.md'),
                "KUI-08": ('packages/auth/README.md', 'docs/configuration.md'),
                "KUI-10": ('docs/configuration.md',),
                "KUI-11": ('docs/configuration.md',),
                "KUI-23": ('env.example', 'docs/configuration.md'),
                "KUI-17": ('docs/configuration.md',),
                "KUI-35": ('docs/configuration.md', 'docs/plan/plan-long.md'),
                "KUI-36": ('docs/configuration.md',),
                "KUI-28": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/plan-status.md', 'docs/plan/README.md'),
                "KUI-39": ('docs/configuration.md',),
                "KUI-40": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/plan-status.md', 'docs/plan/README.md'),
                "KUI-38": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
                "KUI-12": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
                "KUI-13": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/plan-status.md', 'docs/plan/README.md'),
            }
            evidence_id = card_id
            if evidence_id == "KUI-14":
                if raw_cell not in {"终态 4 文件", "PASS (exit=0): 终态 4 文件"}:
                    sys.exit(f"{label} invalid terminal documentation")
            elif evidence_id not in required_paths:
                sys.exit(f"{label} missing documentation contract")
            else:
                prefix = "PASS (exit=0): "
                if not raw_cell.startswith(prefix):
                    sys.exit(f"{label} requires positive documentation evidence")
                entries = raw_cell[len(prefix):].split("; ")
                submitted = [re.sub(r" (?:已交付|已更新)$", "", item) for item in entries]
            if evidence_id in required_paths:
                paths = required_paths[evidence_id]
                def missing_path(value):
                    return next((path for path in paths if not re.search(r"(?<![A-Za-z0-9_./-])"+re.escape(path)+r"(?![A-Za-z0-9_./-])",value)), None)
                missing = missing_path(cv_raw)
                if missing:
                    sys.exit(f"{label} requires {missing}")
                if sorted(submitted) != sorted(required_paths[evidence_id]):
                    sys.exit(f"{label} expected each required document exactly once")
                unrelated = "docs/deployment.md" if "docs/deployment.md" not in paths else "docs/errors.md"
                if unrelated in paths:
                    unrelated = "docs/quick-start.md"
                mutations = ["docs/plan/README.md", unrelated]
                mutations.extend("; ".join(p for p in paths if p != drop) for drop in paths)
                for negative in mutations:
                    if missing_path("PASS (exit=0): " + negative) is None:
                        sys.exit(f"{label} accepted incomplete document evidence")
        doc_ok = bool(_DOC_EVIDENCE_RE.search(cv))
        if card_id in _TERMINAL_DOC and body_for_kv == _TERMINAL_DOC[card_id]:
            doc_ok = True
        if require_doc_evidence and not doc_ok:
            sys.exit(f"missing concrete doc/evidence marker in {label}: {cv_raw!r}")
        if require_cd_evidence:
            has_rp = allow_remote_pending and bool(re.search(r"(?<![A-Za-z0-9_-])remote-pending(?![A-Za-z0-9_-])", cv, re.I))
            if not (has_rp or raw_cell in _EXACT_CD_TEMPLATES or _CD_AFFIRM_RE.search(cv)):
                sys.exit(f"missing affirmative C/D disposition in {label}: {cv_raw!r}")

    def validate_structured_tail(tail, *, label="cell", allow_patch_kv=False):
        parts = [p.strip() for p in tail.split(";")]
        if any(not p for p in parts):
            sys.exit(f"empty semicolon-delimited item in {label}: {tail}")
        for p in parts:
            tok = _term_norm_cell(p, strip_md=False)
            check_kv_and_neg(tok, label=label)
            if re.search(r"(?<![A-Za-z0-9._-])\d+/\d+(?![A-Za-z0-9._-])", tok):
                if (m2 := VER_TOK_PAT2.fullmatch(tok)):
                    if int(m2.group(1)) == int(m2.group(2)) and int(m2.group(2)) > 0:
                        continue
                    sys.exit(f"partial or zero count ratio {tok!r} in {label}")
                if re.fullmatch(r"run=[1-9]\d*/[1-9]\d*", tok, re.I):
                    continue
                sys.exit(f"unlabeled, zero, or partial count ratio {tok!r} in {label}")
            if allow_patch_kv and re.fullmatch(r"release_increment=patch", tok, re.I):
                continue
            if VER_TOK_PAT1.fullmatch(tok) or VER_TOK_PAT3.fullmatch(tok) or VER_TOK_MARKER_RE.fullmatch(tok) or VER_TOK_ID_RE.fullmatch(tok) or VER_TOK_FILE_RE.fullmatch(tok) or VER_TOK_TERM_RE.fullmatch(tok):
                continue
            sys.exit(f"unrecognized or non-structured evidence token {tok!r} in {label}: {tail}")

    def validate_ver(ver_raw):
        norm = _term_norm_cell(ver_raw, strip_md=True)
        if not norm or re.search(r"待定|待执行|pending|TODO|TBD", norm, re.I):
            sys.exit(f"pending or empty VER cell: {ver_raw}")
        m = re.fullmatch(r"PASS\s*\(\s*exit=0\s*\)\s*:\s*(\S.*)", norm)
        if not m:
            sys.exit(f"VER cell must match 'PASS (exit=0): <item; ...>': {ver_raw}")
        validate_structured_tail(m.group(1), label="VER cell")

    def validate_er05(er05_raw):
        norm = _term_norm_cell(er05_raw, strip_md=True)
        if not norm:
            sys.exit(f"empty ER-05 cell: {er05_raw}")
        m = re.fullmatch(r"PASS\s*\(\s*P0=0\s*,\s*P1=0(?:\s*,\s*P2=\d+)?\s*\)(?:\s*:\s*(\S.*))?", norm)
        if not m:
            sys.exit(f"ER-05 cell must match 'PASS (P0=0, P1=0[, P2=<n>])[: <item; ...>]': {er05_raw}")
        if m.group(1):
            parts = [p.strip() for p in m.group(1).split(";")]
            if any(not p for p in parts):
                sys.exit(f"empty semicolon-delimited item in ER-05 note: {er05_raw}")
            for tok in parts:
                tok_n = _term_norm_cell(tok, strip_md=False)
                check_kv_and_neg(tok_n, label="ER-05 note")
                if ER05_TOK_EXACT_RE.fullmatch(tok_n) or ER05_TOK_KV_RE.fullmatch(tok_n):
                    continue
                sys.exit(f"unrecognized ER-05 note token {tok!r}: {er05_raw}")

    members = set(EXPECTED_KUI_PREREQS) | {"KUI-38", "KUI-12"}
    expected = members | {"KUI-13", "KUI-14"}
    if set(ev_rows) != expected:
        fail("expected the complete KUI evidence table before push")
    headers = {}
    active = None
    fence = None
    for line in clean_lines:
        if fence:
            if is_fence_close(line, *fence):
                fence = None
            continue
        fence = is_fence_open(line)
        if fence:
            continue
        if line.startswith("## "):
            active = None
        task = re.match(r"^### Task (KUI-\d{2}): ", line)
        if task:
            active = task[1]
            if active in headers:
                fail(f"duplicate KUI task {active}")
            headers[active] = None
        prefix = "**Lifecycle / Acceptance:** "
        if line.startswith(prefix):
            if not active or headers[active] is not None:
                fail("orphaned or duplicate KUI lifecycle")
            headers[active] = " ".join(line[len(prefix):].replace("`", "").split())
    if set(headers) != expected:
        fail("expected all KUI task headers")
    for cid, state in headers.items():
        target = {"KUI-13": "in-progress / remote-pending", "KUI-14": "pending / 空"}.get(cid, "in-progress / locally-accepted")
        if state != target or " ".join(ev_rows[cid][1].replace("`", "").split()) != target:
            fail(f"unexpected lifecycle for {cid}")
    seen_ev_shas = {}
    for pid in members:
        _, lc, sha, ver, er05, er06_cell, cd_cell = ev_rows[pid]
        lc_norm = " ".join(lc.replace("`", "").split())
        if lc_norm != "in-progress / locally-accepted":
            fail(f"prerequisite {pid} not locally-accepted: {lc_norm}")
        sha_clean = sha.strip("`").strip()
        if (not re.fullmatch(r"[0-9a-f]{40}", sha_clean)) or sha_clean == "0" * 40:
            fail(f"prerequisite {pid} missing non-null 40-hex commit SHA: {sha}")
        if sha_clean in seen_ev_shas:
            fail(f"duplicate commit SHA {sha_clean} shared by {seen_ev_shas[sha_clean]} and {pid}")
        seen_ev_shas[sha_clean] = pid
        validate_ver(ver)
        validate_er05(er05)
        NA_ALLOWED_ER06_IDS = {
            "KUI-01", "KUI-15", "KUI-25", "KUI-30", "KUI-34", "KUI-05",
            "KUI-18", "KUI-07", "KUI-21", "KUI-22", "KUI-31", "KUI-26",
            "KUI-24", "KUI-09", "KUI-27", "KUI-33",
        }
        check_er06_cd_cell(er06_cell, f"prerequisite {pid} ER-06", allow_remote_pending=False, allow_na=(pid in NA_ALLOWED_ER06_IDS), require_doc_evidence=(pid not in NA_ALLOWED_ER06_IDS), card_id=pid)
        check_er06_cd_cell(cd_cell, f"prerequisite {pid} C/D", allow_remote_pending=False, allow_na=False, require_cd_evidence=True, card_id=pid)
        if cd_cell.strip() != "继承 `../mega2` `KRD-17`":
            fail(f"invalid C/D carrier for {pid}")

    def check_current(row):
        _, _, commit, ver, review, docs, delivery = row
        if commit != "`self`":
            fail("KUI-13 must reference its own signed tree")
        validate_ver(ver)
        if ver != "PASS (exit=0): KUI13_WRITESET_OK; KUI13_LOCAL_GATES_OK":
            fail("KUI-13 requires the completed local checks only")
        validate_er05(review)
        check_er06_cd_cell(docs, "KUI-13 ER-06", card_id="KUI-13", allow_na=False, require_doc_evidence=True)
        check_er06_cd_cell(delivery, "KUI-13 C/D", card_id="KUI-13", allow_na=False, require_cd_evidence=True)
        if delivery != "交付 `DEP-KUI-02` + `../mega2` `KRD-17`":
            fail("KUI-13 requires its exact handoff template")

    current = ev_rows["KUI-13"]
    check_current(current)
    for column, bad in enumerate(("0" * 40, "FAIL", "FAIL", "docs/plan/README.md", "继承 `../mega2` `KRD-17`"), 2):
        changed = list(current)
        changed[column] = bad
        try:
            check_current(changed)
        except SystemExit:
            continue
        fail(f"KUI-13 invalid column accepted: {column}")

def require_surface_receipt(sid, parts):
    sha = os.environ.get("KRD36_COMMIT_SHA", "")
    if not re.fullmatch(r"[0-9a-f]{40}", sha) or sha == "0"*40:
        sys.exit("missing frozen KRD-36 revision")
    groups = {
        "①": ("E2E_LIVE_OK", "E2E_CLEAN_OK", "UI_082BCF77E34A6FF4AA4125BDC03FF3D3A975A49E_OK", "ENGINE_"+sha.upper()+"_OK"),
        "②": ("DEPS_PG_DRIZZLE_ORM_OK",),
        "⑤": ("HTTP_409_OK", "blocked_reconciliation"),
    }
    for token in groups.get(sid, ()):
        if parts.count(token) != 1:
            sys.exit("missing or duplicate release evidence: " + token)
    for prefix in ("ENGINE_", "UI_", "DEPS_", "HTTP_"):
        selected = [p for p in parts if p.startswith(prefix)]
        if selected and selected != [p for p in groups.get(sid, ()) if p.startswith(prefix)]:
            sys.exit("inconsistent release evidence: " + prefix)

def release_audit_projection(text):
    h = ("## 实施证据汇总", "### 任务卡推进与继承门证据表", "### DEP-KUI-05 候选镜像交接记录",
         "### 发布版本增量判定", "### 七表面兼容审计表", "## Review log")
    lines = text.splitlines()
    positions = []
    for name in h:
        hits = [i for i,line in enumerate(lines) if line.strip().rstrip("#").rstrip() == name]
        if len(hits) != 1 or lines[hits[0]] != name:
            sys.exit("missing or duplicate release heading: " + name)
        positions.append(hits[0])
    if sorted(positions) != positions:
        sys.exit("release heading order mismatch")
    evidence = lines[positions[0]+1:positions[5]]
    if any(line.lstrip().startswith(("```", "~~~")) or "<!--" in line for line in lines[positions[1]+1:positions[5]]):
        sys.exit("hidden or fenced release evidence")
    if [l for l in evidence if re.match(r"^\s*#{1,6}\s", l)] != list(h[1:5]):
        sys.exit("unexpected release evidence block")
    def exact_rows(which, labels, total):
        section = lines[positions[which]+1:positions[which+1]]
        block = "\n".join(section).strip().removesuffix("\n\n---").splitlines()
        if len(block) != total + 2 or block[:2] != labels:
            sys.exit("release audit table structure changed")
        return block[2:]
    handoff = exact_rows(2, ["| 字段 | 值 |", "|---|---|"], 7)
    fields = (
        ("MEGAUI_COMPOSE_BASE_SHA", r"[0-9a-f]{40}"),
        ("MEGAUI_PULL_POLICY", "never"),
        ("MEGAUI_IMAGE", r"sha256:[0-9a-f]{64}"),
        ("MEGAUI_COLLAB_IMAGE", r"sha256:[0-9a-f]{64}"),
        ("MEGAUI_DB_INIT_IMAGE", r"sha256:[0-9a-f]{64}"),
        ("DEP_KUI_05_BUNDLE_SHA256", r"[0-9a-f]{64}"),
        ("DEP_KRD_05_HANDOFF_SHA256", r"[0-9a-f]{64}"),
    )
    for row, (key, pattern) in zip(handoff, fields, strict=True):
        if not re.fullmatch(r"\| `" + key + r"` \| `" + pattern + r"` \|", row):
            sys.exit("invalid signed handoff field or order: " + key)
    if len({row.split("`")[3] for row in handoff[2:5]}) != 3:
        sys.exit("duplicate signed candidate image")
    inc = exact_rows(3, ["| 字段 | 值 |", "|---|---|"], 1)
    if inc != ["| `RELEASE_INCREMENT` | `patch` |"]:
        sys.exit("signed release increment must be patch")
    rows = exact_rows(4, ["| 兼容表面 | 核查结论 | 实测证据 |", "|---|---|---|"], 7)
    for prefix, line in zip("①②③④⑤⑥⑦", rows, strict=True):
        parts = line.split("|")
        if len(parts) != 5 or parts[0] or parts[-1] or not parts[1].strip().startswith(prefix):
            sys.exit("invalid signed surface or order")
        conclusion, proof = (" ".join(re.sub(r"[`*]", "", c).split()) for c in parts[2:4])
        if conclusion not in ("PASS", "兼容") or not re.fullmatch(r"PASS\s*\(\s*exit=0\s*\)\s*[:：]\s*\S.*", proof):
            sys.exit("signed release surface not verified")
        require_surface_receipt(prefix, [s.strip() for s in re.split(r"[:：]", proof, maxsplit=1)[1].split(";")])
    return tuple(handoff + inc + rows)

def bind_release_audit(previous, proposed):
    baseline = release_audit_projection(previous)
    if baseline != release_audit_projection(proposed):
        sys.exit("signed KUI-12 audit changed")
    for row in baseline[:7]:
        key, value = row.split("`")[1::2]
        other = "always" if value == "never" else value[:-1] + ("1" if value[-1] == "0" else "0")
        altered = proposed.replace("\n" + row + "\n", "\n" + row.replace("`" + value + "`", "`" + other + "`") + "\n")
        if altered == proposed:
            sys.exit("missing handoff control: " + key)
        try:
            if release_audit_projection(altered) != baseline:
                continue
        except SystemExit:
            continue
        sys.exit("handoff field change accepted: " + key)

def verify_dep_handoff_continuity(plan_src, p_base, root):
    clean_lines = strip_unfenced_html_comments(plan_src.splitlines())
    sub_heads = ("### 任务卡推进与继承门证据表", "### DEP-KUI-05 候选镜像交接记录", "### 发布版本增量判定", "### 七表面兼容审计表")
    sub_bufs = {h: [] for h in sub_heads}
    sub_cnt = {h: 0 for h in sub_heads}
    in_ev = False
    cur_sub = None
    in_fence = False
    fch, flen = "", 0
    for ln in clean_lines:
        if not in_fence:
            fo = is_fence_open(ln)
            if fo:
                in_fence = True
                fch, flen = fo
                if cur_sub is not None:
                    sub_bufs[cur_sub].append((True, ln))
                continue
        else:
            if cur_sub is not None:
                sub_bufs[cur_sub].append((True, ln))
            if is_fence_close(ln, fch, flen):
                in_fence = False
                fch, flen = "", 0
            continue
        if re.fullmatch(r"[ ]{0,3}##[ \t]+实施证据汇总[ \t]*", ln):
            in_ev = True
            cur_sub = None
            continue
        if re.match(r"^[ ]{0,3}##[ \t]+", ln):
            in_ev = False
            cur_sub = None
            continue
        if _REV_BAD_HTML_TAG_RE.search(_strip_inline_code(ln)):
            sys.exit(f"forbidden raw HTML container tag in staged megaui plan: {ln}")
        matched = next((h for h in sub_heads if re.fullmatch(rf"[ ]{{0,3}}{re.escape(h)}[ \t]*", ln)), None)
        if matched is not None and in_ev:
            sub_cnt[matched] += 1
            cur_sub = matched
            continue
        if cur_sub is not None:
            if re.match(r"^[ ]{0,3}###[ \t]+", ln) or re.match(r"^[ ]{0,3}(?:---+|===+|\*\*\*+)[ \t]*$", ln):
                cur_sub = None
            else:
                sub_bufs[cur_sub].append((False, ln))
    for h in sub_heads:
        if sub_cnt[h] != 1:
            sys.exit(f"staged megaui plan missing exact 1 {h} in 实施证据汇总: {sub_cnt[h]}")

    def parse_tbl(sec_lines, ncols, lbl):
        tbls, cur = [], []
        for fenced, ln in sec_lines:
            if fenced:
                if cur:
                    tbls.append(cur); cur = []
                continue
            if re.match(r"^[ ]{4,}", ln) and "|" in ln:
                sys.exit(f"4-space fake table in {lbl}: {ln}")
            if re.match(r"^[ ]{0,3}\|.*\|[ \t]*$", ln):
                cur.append(ln)
            else:
                if cur:
                    tbls.append(cur); cur = []
                if ln.strip():
                    sys.exit(f"non-table line in {lbl}: {ln}")
        if cur:
            tbls.append(cur)
        if len(tbls) != 1 or len(tbls[0]) < 2:
            sys.exit(f"expected exact 1 table in {lbl}")
        sep_c = [c.strip() for c in tbls[0][1].strip().strip("|").split("|")]
        if len(sep_c) != ncols or not all(re.fullmatch(r":?-+:?", c) for c in sep_c):
            sys.exit(f"malformed table separator in {lbl}: {tbls[0][1]}")
        rows = []
        for rln in tbls[0][2:]:
            cells = [c.strip() for c in rln.strip().strip("|").split("|")]
            if len(cells) != ncols:
                sys.exit(f"malformed row in {lbl}: {rln}")
            rows.append((rln, cells))
        return rows

    parse_tbl(sub_bufs[sub_heads[2]], 2, sub_heads[2])
    parse_tbl(sub_bufs[sub_heads[3]], 3, sub_heads[3])
    ev_rows = {}
    for _, ec in parse_tbl(sub_bufs["### 任务卡推进与继承门证据表"], 7, "证据表"):
        cid = " ".join(re.sub(r"[`*_~]", "", ec[0]).split())
        if cid in ev_rows:
            sys.exit(f"duplicate staged evidence row {cid}")
        ev_rows[cid] = ec
    verify_member_evidence(clean_lines, ev_rows)
    h_vals = {}
    for line, _ in parse_tbl(sub_bufs["### DEP-KUI-05 候选镜像交接记录"], 2, "DEP-KUI-05 交接表"):
        m = re.match(r"^\| `([A-Z0-9_]+)` \| `([^`]+)` \|$", line)
        if not m or m.group(1) in h_vals:
            sys.exit(f"malformed or duplicate DEP-KUI-05 row: {line}")
        h_vals[m.group(1)] = m.group(2)
    req_keys = {"MEGAUI_COMPOSE_BASE_SHA", "MEGAUI_PULL_POLICY", "MEGAUI_IMAGE", "MEGAUI_COLLAB_IMAGE", "MEGAUI_DB_INIT_IMAGE", "DEP_KUI_05_BUNDLE_SHA256", "DEP_KRD_05_HANDOFF_SHA256"}
    if set(h_vals) != req_keys:
        sys.exit(f"staged DEP-KUI-05 key mismatch: {sorted(h_vals)}")
    c_base = h_vals["MEGAUI_COMPOSE_BASE_SHA"]
    if c_base != ev_rows.get("KUI-40", ["", "", ""])[2].strip("`").strip():
        sys.exit("staged MEGAUI_COMPOSE_BASE_SHA != KUI-40 commit SHA")
    if h_vals["MEGAUI_PULL_POLICY"] != "never":
        sys.exit(f"staged MEGAUI_PULL_POLICY must equal never: {h_vals['MEGAUI_PULL_POLICY']!r}")
    if libra_text("merge-base", "--no-pager", c_base, "HEAD").strip() != c_base:
        sys.exit("staged MEGAUI_COMPOSE_BASE_SHA not ancestor of HEAD")
    if not (os.environ.get("DEP_KUI_05_BUNDLE_SHA256") == h_vals["DEP_KUI_05_BUNDLE_SHA256"] == "f50f38a7ad6d4fcb0533c117050bca8d860590b8c16210f4321b562950380466"):
        sys.exit("KUI-40 external digest does not match the frozen handoff")
    os.environ["MEGAUI_PULL_POLICY"] = h_vals["MEGAUI_PULL_POLICY"]
    kui05_data, hpbase, hbsha, himgs, hpcommits, bundle_sha = load_and_verify_dep_kui_05_handoff(root)
    if hpbase != p_base or hbsha != c_base:
        sys.exit("DEP_KUI_05_HANDOFF_FILE base/compose commit continuity broken")
    exp_imgs = {"megaui": h_vals["MEGAUI_IMAGE"], "megaui-collab": h_vals["MEGAUI_COLLAB_IMAGE"], "megaui-db-init": h_vals["MEGAUI_DB_INIT_IMAGE"]}
    for env_key, role in (("MEGAUI_IMAGE","megaui"),("MEGAUI_COLLAB_IMAGE","megaui-collab"),("MEGAUI_DB_INIT_IMAGE","megaui-db-init")):
        inspect_megaui_image_identity(env_key,role,exp_imgs,c_base)
    if himgs != exp_imgs:
        sys.exit("DEP_KUI_05_HANDOFF_FILE images continuity broken")
    exp_pc = {pid: ev_rows[pid][2].strip("`").strip() for pid in EXPECTED_KUI_PREREQS}
    if hpcommits != exp_pc:
        sys.exit("DEP_KUI_05_HANDOFF_FILE prereq_commits continuity broken")
    verify_megaui_prereq_history(root, p_base, c_base, exp_pc, str(kui05_data.get("governance_commit", "")).strip())
    cur_head = libra_text("rev-parse", "--no-pager", "--verify", "HEAD^{commit}").strip()

    def verified_review_tail(workspace, candidate, chain):
        if candidate != "082bcf77e34a6ff4aa4125bdc03ff3d3a975a49e" or len(chain) < 3:
            sys.exit("missing signed R77 continuation of the sealed KUI-40 candidate")
        def read(*args):
            return subprocess.check_output(["libra", "--no-pager", *args], cwd=str(workspace), text=True)
        parent = candidate
        documents = {"docs/plan/plan-20261212-kubernetes-readiness.md", "docs/plan/plan-status.md", "docs/plan/README.md"}
        for revision, subject, files in (
            (chain[0], "docs(plan): freeze R77 paired readiness review", documents),
            (chain[1], "docs(plan): synchronize R77 long plan index", {"docs/plan/plan-long.md"}),
            (chain[2], "docs(plan): KUI-38 audit storage and mail compatibility", documents),
        ):
            raw = read("log", "-n", "1", "--pretty=raw", revision)
            header, separator, body = raw.partition("\n\n")
            if not separator or re.findall(r"(?m)^parent (\S+)$", header) != [parent]:
                sys.exit("invalid R77 post-compose parent")
            if not re.search(r"(?m)^gpgsig \S", header) or not has_valid_final_sob(body):
                sys.exit("invalid R77 post-compose signature or DCO")
            if not body.strip() or body.strip().splitlines()[0] != subject:
                sys.exit("invalid R77 post-compose subject")
            changed = read("diff", "--name-only", parent, revision).splitlines()
            if len(changed) != len(files) or set(changed) != files:
                sys.exit("invalid R77 post-compose write set")
            parent = revision
        return parent, chain[3:]

    post_revs = [ln.strip() for ln in libra_text("rev-list", "--no-pager", "--reverse", f"{c_base}..HEAD").splitlines() if ln.strip()]
    review_tip, post_revs = verified_review_tail(root, c_base, post_revs)
    if ev_rows["KUI-38"][2].strip("`").strip() != review_tip:
        sys.exit("KUI-38 commit mismatch")
    if len(post_revs) not in (1, 2) or post_revs[-1] != cur_head:
        sys.exit(f"KUI-13 {review_tip}..HEAD must have exact 1 (KUI-12) or 2 (KUI-12, KUI-13) commits: {post_revs}")
    if post_revs[0] != ev_rows.get("KUI-12", ["", "", ""])[2].strip("`").strip():
        sys.exit("KUI-12 staged SHA != first member after KUI-38")
    if phase == "0" and len(post_revs) != 1:
        sys.exit("pre-commit HEAD must be KUI-12")
    if os.environ.get("MEGAUI_PRE_PUSH") == "1":
        if len(post_revs) != 2 or libra_text("show", "--no-pager", "HEAD:docs/plan/plan-20261212-kubernetes-readiness.md") != plan_src:
            sys.exit("push requires the signed KUI-13 HEAD and its exact committed plan")
    for p_idx, p_sha in enumerate(post_revs):
        raw_pl = libra_text("log", "-n", "1", "--no-pager", "--pretty=raw", p_sha)
        if "\n\n" not in raw_pl:
            sys.exit(f"megaui post-compose commit {p_sha} missing body")
        p_hdr, p_body = raw_pl.split("\n\n", 1)
        want_par = review_tip if p_idx == 0 else post_revs[p_idx - 1]
        p_pars = [ln.split()[1] for ln in p_hdr.splitlines() if ln.startswith("parent ") and len(ln.split()) == 2]
        if p_pars != [want_par] or (not re.search(r"(?m)^gpgsig \S", p_hdr)) or (not has_valid_final_sob(p_body)):
            sys.exit(f"megaui post-compose commit {p_sha} failed linear/signature check")
        pbl = [ln[4:] if ln.startswith("    ") else "" for ln in p_body.splitlines()] if p_body.splitlines() and all(ln == "" or ln.startswith("    ") for ln in p_body.splitlines()) else p_body.splitlines()
        p_subj = next((ln.strip() for ln in pbl if ln.strip()), "")
        p_hits = re.findall(r"(?<![A-Z0-9-])KUI-\d{2}(?![A-Z0-9-])", p_subj)
        want_kui_post = ("KUI-12", "KUI-13")[p_idx]
        if p_hits != [want_kui_post]:
            sys.exit(f"megaui post-compose commit {p_sha} subject mismatch: want={[want_kui_post]} got={p_subj!r}")
        p_touched = [n.strip() for n in libra_text("diff", "--no-pager", "--name-only", want_par, p_sha).splitlines() if n.strip()]
        if set(p_touched) != DOCS:
            sys.exit(f"megaui post-compose commit {p_sha} must touch exact 3 plan docs: {p_touched}")
    signed12 = libra_text("show", "--no-pager", post_revs[0]+":docs/plan/plan-20261212-kubernetes-readiness.md")
    signed38 = libra_text("show", "--no-pager", review_tip+":docs/plan/plan-20261212-kubernetes-readiness.md")
    require_candidate_acceptance(signed12)
    require_candidate_acceptance(plan_src)
    bind_storage_audit(signed38,signed12,review_tip)
    bind_storage_audit(signed38,plan_src,review_tip)
    bind_release_audit(signed12, plan_src)
    for changed in (
        plan_src.replace("\n### 七表面兼容审计表\n", "\n", 1),
        plan_src.replace("\n### 发布版本增量判定\n", "\n### 发布版本增量判定\n### 发布版本增量判定\n", 1),
        plan_src.replace("\n| `RELEASE_INCREMENT` | `patch` |\n", "\n| `RELEASE_INCREMENT` | `minor` |\n", 1),
        plan_src.replace("\n| ① ", "\n| ① modified ", 1),
    ):
        try:
            bind_release_audit(signed12, changed)
        except SystemExit:
            continue
        sys.exit("release audit negative control failed")
    load_and_verify_dep_krd_05_handoff(root, bundle_sha, p_base, c_base, exp_imgs, h_vals["DEP_KRD_05_HANDOFF_SHA256"])

verify_dep_handoff_continuity(staged_plan_text, plan_base, repo_root)
print("MEGAUI_PLAN_BASE_ALLOWLIST_OK")
PY
```
**Inherited ER-04 / ER-07 Gates (logged in 实施证据汇总，不计入 VER 数）：**
- `libra log -1 --pretty=raw HEAD --no-pager`（签名与 DCO 核验）
- 设置 `MEGAUI_PRE_PUSH=1` 对提交后的 HEAD 重新执行上述完整连续性验证，只有第二次通过后才推送。
- `libra push origin main --no-pager`（仅由 `ER-12` 单一发布者在提交双检后执行）
- `pnpm turbo run typecheck`
- `pnpm turbo run lint`
- `pnpm turbo run build`
- `CI=true pnpm vitest run --reporter=verbose`（CMD-05）
- `bash scripts/check-docs-links.sh`
- `bash scripts/check-env-comments.sh`
- `bash scripts/check-public-assets.sh`
- `bash scripts/check-brand-residue.sh`
- `bash scripts/check-env-placeholders.sh env.example .env.test.example`
- `bash scripts/check-secret-keys.sh`（默认 surfaces）

**Dependencies:** `KUI-12`、`DEP-KUI-04`

**Deliverables:** 推送至 `megaui` `origin/main` 并获 `ci.yml`/`quality` `success` 实证的 `MEGAUI_VERIFIED_SHA`（交付 `DEP-KUI-02`）

**Implementation write set:** `docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** Inherited

**Files likely touched:** docs/plan/plan-20261212-kubernetes-readiness.md, docs/plan/plan-status.md, docs/plan/README.md

**Docs and compatibility impact:** 同步 `plan-status.md` 与 `README.md` 登记 `locally-accepted` 成员态与协调发布开启状态；正式 `ci.yml` run ID 与发布结果由 `KUI-14` 回填。

**Rollback mode:** `forward-only`

**Migration and rollback:** Inherited；推送前可本地 `revert`，推送后遇 `ci.yml` 红灯严禁 `--force`，按 `ER-10` 前滚修正。

**Security and privacy:** Inherited；不泄漏环境凭证与测试账号。

**Performance budget:** `N/A`（状态交接与远端 CI 观测）。

**Estimated scope:** `S`（0 个生产落点，0 个生产文件；协调发布开启与记账）

**Version increment:** `N/A`

**Release boundary:** `coordinated release opening phase of REL-KUI-01 (paired with ../mega2 KRD-17)`

**Full-suite trigger:** `T-2: Task type = release，最终树执行全量 CMD-05`

**C/D coverage from:** `self + ../mega2 KRD-17`

**Granularity:** `type=release; axis=协调发布开启推送、双仓收据互证与 ci.yml 冻结; recovery=forward-only; complete=yes; self-contained=yes; AC=8/12; VER=3/12; landing=0; prod-files=0; scope=S; deps=KUI-12,DEP-KUI-04; writeset=序列化于 KUI-12; release=coordinated release opening phase of REL-KUI-01 (paired with ../mega2 KRD-17); split-from=N/A; exception=N/A`

---

### Task KUI-14: `REL-KUI-01` 组外终态仅证据收口、镜像核验与状态闭合

> 准入受 R77 配对复审与新候选重放约束，原缺失文档联调失败的运行记录不得复用。

**Task type:** `release`

**Lifecycle / Acceptance:** `pending` / `空`

**Description:** 在 `DEP-KUI-03` 就绪后执行组外终态仅证据收口。使用 `libra -C ../mega2 show --no-pager "${MEGA2_RELEASE_SHA}:Cargo.toml"` 读取不可变版本。按 `X6-01` 约束对 `megaui` 与 `mega2` 各自仅执行**一次** `runs` API 查询，锁定唯一 completed `RUN_ID` / `RUN_ATTEMPT` 后即时校验同一 `attempts/${RUN_ATTEMPT}/jobs` 下全部 `8` 个 / `4` 个预期 jobs 成功并下载对应 `attempt-${RUN_ATTEMPT}` digest 制品，以 Python 条件判断（全程零 `assert`，`X6-02`）与 `docker buildx imagetools inspect` 核验全部 4 枚双架构镜像。closing commit 记录全部 **39** 个前序卡非零互异签名 SHA（`KUI-01..13,KUI-15..40`，`VER8` 先经 `--!?>`/表行 `<!--` 禁令 `strip_unfenced_html_comments` 直读暂存索引 `:docs/plan/plan-20261212-kubernetes-readiness.md`，仅接受精确一张 7 列表且严格强制首尾 `|` 拒无前导 `|` 行与 4 空格假表及重复键，核验全部 40 张 `### Task KUI-xx:` 卡片头 `Lifecycle / Acceptance` 与证据表完全一致、39 前序与终态 `KUI-14` 行全过封闭结构化 `PASS (exit=0): <item; ...>` / `PASS (P0=0, P1=0)` 与 `check_er06_cd_cell`［`X14-03`..`X18-04`/`X18-P2-1`/`N-4`：入口先做 `NFKC`/全角斜杠归约、拒全角/中文 N/A 别名［放行 `无需推送`］、`<100%` 百分比、`0 tests run`、英文词数/前缀后缀/链式比率及非豁免卡 `N/A`，终态 `KUI-14` 第 4 列记 `PASS (exit=0): ...`、第 5 列记 `PASS (P0=0, P1=0[, P2=...])`、第 6 列记 `终态 4 文件` 或 `PASS (exit=0): ...`、第 7 列保留 `self`（按终止链例外记 `remote-pending`）］、39 个前序落在 `PLAN_BASE..MEGAUI_VERIFIED_SHA` 祖先链［`KUI-13 == MEGAUI_VERIFIED_SHA <= HEAD`］、`ER-07` `gpgsig`/最终 trailer 段 `Signed-off-by:` 与提交卡号），将这些前序卡闭合为 `done / complete`；同时在 closing commit 内由 `VER9` 绑定 `MEGAUI_VERIFIED_SHA` 校验 `## 兼容与文档收口` 原文及顺序并仅将前 3 项由 `[ ]` 勾选为 `[x]`，保持第 4 项及 `## 完成判据` 为 `[ ]`（`KUI-13` 发布前全部 4 项保持 `[ ]`）；第 `40` 张卡 `KUI-14` 自身保持 `in-progress / remote-pending`，其 closing commit SHA 与 `ci.yml`/`quality` 结果不在本提交内预写。推送后至迟下一工作日例行同步观察并记录实际状态；只有观察到 `quality = success` 才将第 `40` 张卡 `KUI-14` 改为 `done / complete` 并勾选 `## 兼容与文档收口` 第 4 项与最终完成门，排队或运行中继续保持 `remote-pending`。 入口继承两仓质量门记录和完整发布记录，含 39 笔互异非零签名 SHA、run/attempt、Release URL 与四个绑定 namespace/attempt 的摘要，closing commit 必须保留原始证据。后置流程在观察到 quality success 后一个工作日内更新兼容与文档收口第 4 项及最终完成门。

**Out of scope:** Inherited；**严禁改动任何源码/测试/配置/容器文件或重新递增版本**；严禁以 `../mega2` 本地工作区是否干净作为阻塞条件。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `KUI-13` 已交付 `MEGAUI_VERIFIED_SHA` 且 `../mega2` `KRD-17` 完成 `v${NEXT_PATCH}` 发布，全部 D 门实证待于终态写入计划档案并收口 | 本计划 `KUI-13` 与 `../mega2` `KRD-17`（`DEP-KUI-03`） |

**Acceptance criteria:**

- [ ] 不可变 `MEGA2_RELEASE_SHA:Cargo.toml` 的版本号为发布的 `v${NEXT_PATCH}`，即 `v0.45.13`
- [ ] megaui 远端同名标注 tag 解引用为质量门核验的 `MEGAUI_VERIFIED_SHA`
- [ ] `megaui` 精确 run/attempt 的 8 个预期 jobs 全部为 `success`
- [ ] `mega2` 精确 run/attempt 的 4 个预期 jobs 全部为 `success`
- [ ] 来自已核验 `megaui` attempt run 的 `megaui-manifest-digests` 精确包含 3 枚镜像摘要
- [ ] 来自已核验 `mega2` attempt run 的 `mega2-manifest-digest` 精确包含 1 枚镜像摘要
- [ ] 4 个不可变镜像的 `imagetools inspect` 均覆盖 `linux/amd64` 与 `linux/arm64`
- [ ] mega2 远端同名标注 tag 解引用为质量门核验的 `MEGA2_RELEASE_SHA`
- [ ] 39 个前序卡 `KUI-01..13,KUI-15..40` 在 closing commit 中为 `done / complete`
- [ ] `KUI-14` 在 closing commit 中保持 `in-progress / remote-pending`
- [ ] scoped ER-11 扫描覆盖四份 `docs/plan/` 文档的 PEM、API key、DSN、token 与指定密钥 surfaces
- [ ] `KUI-14` 仅在收口提交的 `quality = success` 证据齐备后转为 `done / complete`。

收口提交的本卡 SHA 栏固定填 `self`（含反引号），C/D 栏逐字沿用表中“`self`（按终止链例外记 `remote-pending`）”。两栏仅在推送后按终止链例外补录真实 SHA 与核验结果。不得预填远端成功。 KUI-13 的 VER 栏回填为 `PASS (exit=0): KUI13_WRITESET_OK; KUI13_LOCAL_GATES_OK; run=123/1; QUALITY_OK`，其中 123/1 替换为 VER2 冻结的真实 run ID 与 attempt。

**Verification:**

























- [ ] 在 `set -euo pipefail` 下执行 `test "${NEXT_PATCH:?}" = 0.45.13`（发布变量等于授权版本）
- [ ] 在 `set -euo pipefail` 下执行 `libra -C ../mega2 show --no-pager "${MEGA2_RELEASE_SHA}:Cargo.toml" | python3 -c 'import sys,tomllib; sys.exit(tomllib.loads(sys.stdin.read())["package"]["version"] != "0.45.13")'`（不可变发布版本不符即失败）
- [ ] 单次查询 `megaui` `runs`，同一 attempt 核验 `attempts/${RUN_ATTEMPT}/jobs` 全 8 个 jobs 成功，随后下载 `megaui-manifest-digests-attempt-${RUN_ATTEMPT}` 核对 metadata、3 个物理行与全部 3 枚镜像双架构 `imagetools`（零 `assert`）：
```bash
set -euo pipefail
RUNS=$(gh api "repos/gitmono-dev/megaui/actions/runs?event=push&branch=v${NEXT_PATCH}&head_sha=${MEGAUI_VERIFIED_SHA}")
RUN_ID=$(jq -r --arg sha "$MEGAUI_VERIFIED_SHA" --arg branch "v${NEXT_PATCH}" '[.workflow_runs[] | select(.path==".github/workflows/docker.yml" and .event=="push" and .head_branch==$branch and .head_sha==$sha and .status=="completed" and .conclusion=="success")] | if length==1 then .[0].id else error("expected unique megaui run") end' <<<"$RUNS")
RUN_ATTEMPT=$(jq -r --argjson id "$RUN_ID" '.workflow_runs[] | select(.id==$id) | .run_attempt' <<<"$RUNS")
ARTIFACT_DIR=$(mktemp -d)
trap 'rm -rf "$ARTIFACT_DIR"' EXIT
gh api "repos/gitmono-dev/megaui/actions/runs/${RUN_ID}/attempts/${RUN_ATTEMPT}/jobs?per_page=100" > "$ARTIFACT_DIR/jobs.json"
gh run download "$RUN_ID" --repo gitmono-dev/megaui --name "megaui-manifest-digests-attempt-${RUN_ATTEMPT}" --dir "$ARTIFACT_DIR"
cd "$ARTIFACT_DIR"
MEGAUI_NS=$(gh api repos/gitmono-dev/megaui/actions/variables/DOCKER_USER --jq .value)
MEGA2_NS=$(gh api repos/gitmono-dev/mega2/actions/variables/DOCKER_USER --jq .value)
test -n "$MEGAUI_NS"
test "$MEGAUI_NS" = "$MEGA2_NS"
export MEGAUI_NS MEGA2_NS MEGAUI_VERIFIED_SHA NEXT_PATCH RUN_ID RUN_ATTEMPT
python3 - <<'PY'
import json
import os
import re
import subprocess
import sys
from pathlib import Path

def fail(msg):
    sys.exit(msg)

jobs_payload = json.loads(Path("jobs.json").read_text(encoding="utf-8"))
jobs = jobs_payload.get("jobs") or []
if jobs_payload.get("total_count") != len(jobs) or len(jobs) != 8:
    fail(f"expected 8 megaui jobs without truncation, got total_count={jobs_payload.get('total_count')} len={len(jobs)}")
for j in jobs:
    if j.get("status") != "completed" or j.get("conclusion") != "success" or str(j.get("run_attempt")) != os.environ["RUN_ATTEMPT"]:
        fail(f"megaui job failed or attempt mismatch: {j.get('name')}")
names = {j.get("name", "") for j in jobs}
if "release-gate" not in names or "docker" not in names or sum(1 for n in names if n.startswith("build (")) != 6:
    fail(f"unexpected megaui job set: {sorted(names)}")
for image in ("megaui", "megaui-db-init", "megaui-collab"):
    for platform in ("linux/amd64", "linux/arm64"):
        hits = [n for n in names if n.startswith("build (") and re.search(rf"(^|[^a-z-]){re.escape(image)}([^a-z-]|$)", n) and platform in n]
        if len(hits) != 1:
            fail(f"missing {image} {platform} build job")

meta = json.loads(Path("megaui-manifest-metadata.json").read_text(encoding="utf-8"))
for ok, msg in (
    (meta.get("repo") == "gitmono-dev/megaui", "meta repo"),
    (meta.get("workflow") == ".github/workflows/docker.yml", "meta workflow"),
    (meta.get("ref") == "v" + os.environ["NEXT_PATCH"], "meta ref"),
    (meta.get("head_sha") == os.environ["MEGAUI_VERIFIED_SHA"], "meta head_sha"),
    (str(meta.get("run_id")) == os.environ["RUN_ID"], "meta run_id"),
    (str(meta.get("run_attempt")) == os.environ["RUN_ATTEMPT"], "meta run_attempt"),
):
    if not ok:
        fail(msg)
raw_lines = Path("megaui-manifest-digests.txt").read_text(encoding="utf-8").splitlines()
if len(raw_lines) != 3 or any((not line) or re.search(r"\s", line) for line in raw_lines):
    fail("invalid megaui-manifest-digests.txt lines")
pattern = re.compile(r"^" + re.escape(os.environ["MEGAUI_NS"]) + r"/(megaui|megaui-db-init|megaui-collab)@sha256:[0-9a-f]{64}$")
refs = []
for line in raw_lines:
    if not pattern.fullmatch(line):
        fail(f"invalid digest line: {line}")
    refs.append(line)
if len({line.rsplit("/", 1)[-1].split("@")[0] for line in refs}) != 3:
    fail("megaui image digest set mismatch")
for ref in refs:
    inspected = subprocess.run(["docker", "buildx", "imagetools", "inspect", ref], check=True, capture_output=True, text=True).stdout
    if "linux/amd64" not in inspected or "linux/arm64" not in inspected:
        fail(f"missing amd64 or arm64 in {ref}")
print("KUI14_MEGAUI_VERIFY_OK")
PY
```
- [ ] 单次查询 `mega2` `runs`，同一 attempt 核验 `attempts/${RUN_ATTEMPT}/jobs` 全 4 个 jobs 成功，随后下载 `mega2-manifest-digest-attempt-${RUN_ATTEMPT}` 核对 metadata、1 个物理行与 `mega2` 双架构 `imagetools`（零 `assert`）：
```bash
set -euo pipefail
RUNS=$(gh api "repos/gitmono-dev/mega2/actions/runs?event=push&branch=v${NEXT_PATCH}&head_sha=${MEGA2_RELEASE_SHA}")
RUN_ID=$(jq -r --arg sha "$MEGA2_RELEASE_SHA" --arg branch "v${NEXT_PATCH}" '[.workflow_runs[] | select(.path==".github/workflows/docker.yml" and .event=="push" and .head_branch==$branch and .head_sha==$sha and .status=="completed" and .conclusion=="success")] | if length==1 then .[0].id else error("expected unique mega2 run") end' <<<"$RUNS")
RUN_ATTEMPT=$(jq -r --argjson id "$RUN_ID" '.workflow_runs[] | select(.id==$id) | .run_attempt' <<<"$RUNS")
ARTIFACT_DIR=$(mktemp -d)
trap 'rm -rf "$ARTIFACT_DIR"' EXIT
gh api "repos/gitmono-dev/mega2/actions/runs/${RUN_ID}/attempts/${RUN_ATTEMPT}/jobs?per_page=100" > "$ARTIFACT_DIR/jobs.json"
gh run download "$RUN_ID" --repo gitmono-dev/mega2 --name "mega2-manifest-digest-attempt-${RUN_ATTEMPT}" --dir "$ARTIFACT_DIR"
cd "$ARTIFACT_DIR"
MEGAUI_NS=$(gh api repos/gitmono-dev/megaui/actions/variables/DOCKER_USER --jq .value)
MEGA2_NS=$(gh api repos/gitmono-dev/mega2/actions/variables/DOCKER_USER --jq .value)
test -n "$MEGA2_NS"
test "$MEGAUI_NS" = "$MEGA2_NS"
export MEGAUI_NS MEGA2_NS MEGA2_RELEASE_SHA NEXT_PATCH RUN_ID RUN_ATTEMPT
python3 - <<'PY'
import json
import os
import re
import subprocess
import sys
from pathlib import Path

def fail(msg):
    sys.exit(msg)

jobs_payload = json.loads(Path("jobs.json").read_text(encoding="utf-8"))
jobs = jobs_payload.get("jobs") or []
req_jobs = {
    "build (linux/amd64, ubuntu-24.04, X64, amd64)",
    "build (linux/arm64, ubuntu-24.04-arm, ARM64, arm64)",
    "release-gate",
    "docker",
}
if jobs_payload.get("total_count") != len(jobs) or len(jobs) != 4:
    fail(f"expected 4 mega2 jobs without truncation, got total_count={jobs_payload.get('total_count')} len={len(jobs)}")
if {j.get("name") for j in jobs} != req_jobs:
    fail("mega2 job set mismatch")
for j in jobs:
    if j.get("status") != "completed" or j.get("conclusion") != "success" or str(j.get("run_attempt")) != os.environ["RUN_ATTEMPT"]:
        fail(f"mega2 job failed or attempt mismatch: {j.get('name')}")

meta = json.loads(Path("mega2-manifest-metadata.json").read_text(encoding="utf-8"))
for ok, msg in (
    (meta.get("repo") == "gitmono-dev/mega2", "meta repo"),
    (meta.get("workflow") == ".github/workflows/docker.yml", "meta workflow"),
    (meta.get("ref") == "v" + os.environ["NEXT_PATCH"], "meta ref"),
    (meta.get("head_sha") == os.environ["MEGA2_RELEASE_SHA"], "meta head_sha"),
    (str(meta.get("run_id")) == os.environ["RUN_ID"], "meta run_id"),
    (str(meta.get("run_attempt")) == os.environ["RUN_ATTEMPT"], "meta run_attempt"),
):
    if not ok:
        fail(msg)
raw_lines = Path("mega2-manifest-digest.txt").read_text(encoding="utf-8").splitlines()
if len(raw_lines) != 1 or (not raw_lines[0]) or re.search(r"\s", raw_lines[0]):
    fail("invalid mega2-manifest-digest.txt lines")
pattern = re.compile(r"^" + re.escape(os.environ["MEGA2_NS"]) + r"/mega2@sha256:[0-9a-f]{64}$")
if not pattern.fullmatch(raw_lines[0]):
    fail(f"invalid digest line: {raw_lines[0]}")
inspected = subprocess.run(["docker", "buildx", "imagetools", "inspect", raw_lines[0]], check=True, capture_output=True, text=True).stdout
if "linux/amd64" not in inspected or "linux/arm64" not in inspected:
    fail("missing amd64 or arm64 in mega2 imagetools inspect")
print("KUI14_MEGA2_VERIFY_OK")
PY
```
- [ ] 对四份计划文档执行 PEM/API-key/DSN/token 正则的三分支扫描（`0`=发现即失败，`1`=零命中通过，`>1`=扫描错误）：
```bash
  set -euo pipefail
  if rg -n -- '-----B''EGIN ([A-Z ]*)?PRIVATE KEY-----|sk_''live_[A-Za-z0-9]+|ghp''_[A-Za-z0-9]{20,}|re''_[A-Za-z0-9]{16,}|AK''IA[0-9A-Z]{16}|(postgres|postgresql|mysql|redis)://[^\s/:]+:[^\s@]+@|(api[_-]?key|access[_-]?token|secret[_-]?key)\s*[:=]\s*[A-Za-z0-9_./+-]{16,}' docs/plan/{plan-20261212-kubernetes-readiness,plan-status,README,plan-long}.md; then
    echo 'FAIL: potential secret in docs/plan'; exit 1
  else
    rc=$?
    if [ "$rc" -ne 1 ]; then echo "ERROR: rg failed with exit $rc"; exit "$rc"; fi
    echo 'OK: zero scoped secret hits'
  fi
```
- [ ] `MEGAUI_SECRET_KEY_SURFACES="docs/plan/plan-20261212-kubernetes-readiness.md docs/plan/plan-status.md docs/plan/README.md docs/plan/plan-long.md" bash scripts/check-secret-keys.sh`
- [ ] `test "$(libra diff --no-pager --cached --name-only | sort | tr '\n' ' ' | sed 's/ $//')" = "docs/plan/README.md docs/plan/plan-20261212-kubernetes-readiness.md docs/plan/plan-long.md docs/plan/plan-status.md"`
- [ ] 直读暂存索引 `:docs/plan/plan-20261212-kubernetes-readiness.md` 同步核验全部 40 张任务卡头 `Lifecycle / Acceptance` 与 `### 任务卡推进与继承门证据表` 一致、39 前序封闭结构化 `PASS (exit=0): <item; ...>`/`PASS (P0=0, P1=0)` 与后两列非空无冲突（`X14-03`），并解析全部 40 张卡（`39` 张前序卡为 `done / complete` + 互异非零 40-hex 提交 SHA，严格落在 `PLAN_BASE..MEGAUI_VERIFIED_SHA` 祖先链［`KUI-13 == MEGAUI_VERIFIED_SHA <= HEAD`］且均携带 `ER-07` `gpgsig` + 末尾 trailer `Signed-off-by` + 对应卡号；第 40 张卡 `KUI-14` 为 `in-progress / remote-pending`）：

```bash
set -euo pipefail
python3 - <<'PY'
import os, re, subprocess, sys, unicodedata

HEX40 = re.compile(r"^[0-9a-f]{40}$")
def libra_text(*args):
    return subprocess.check_output(("libra",) + args, text=True)

FENCE_OPEN_RE = re.compile(r"^[ ]{0,3}(`{3,}|~{3,})(.*)$")
def is_fence_open(ln):
    mf = FENCE_OPEN_RE.match(ln)
    if mf and not (mf.group(1)[0] == "`" and "`" in mf.group(2)):
        return mf.group(1)[0], len(mf.group(1))
    return None

def is_fence_close(ln, ch, n):
    return bool(re.fullmatch(rf"[ ]{{0,3}}{re.escape(ch)}{{{n},}}[ \t]*", ln))

def _find_close_bt(s, start, n):
    j = start
    L = len(s)
    while j < L:
        if s[j] == "`":
            k = j
            while k < L and s[k] == "`":
                k += 1
            if k - j == n:
                return j, k
            j = k
        else:
            j += 1
    return -1, -1

_CMT_END_RE = re.compile(r"--!?>")
_INLINE_CMT_END_RE = re.compile(r"-->")
_TERM_BAD_HTML_TAG_RE = re.compile(r"</?[A-Za-z][A-Za-z0-9-]*(?:[\s/>]|$)|<\?|<![A-Za-z\[]")
_TERM_EXTRA_INVIS = frozenset("\u034f\u180e\u3164\uffa0\u115f\u1160\u2800\u200b\u200c\u200d\ufeff\ufffc\u17b4\u17b5")
_TERM_CONFUSABLES = str.maketrans({
    "а":"a","е":"e","о":"o","р":"p","с":"c","х":"x","і":"i","ѕ":"s","ԁ":"d","ѵ":"v","у":"y","к":"k","м":"m","т":"t","н":"h","в":"b","г":"r",
    "А":"A","Е":"E","О":"O","Р":"P","С":"C","Х":"X","І":"I","Ѕ":"S","Ԁ":"D","Ѵ":"V","У":"Y","К":"K","М":"M","Т":"T","Н":"H","В":"B",
    "α":"a","β":"b","ε":"e","ο":"o","ρ":"p","ν":"v","χ":"x","ι":"i","ϲ":"c","υ":"u","τ":"t","κ":"k","μ":"m","η":"n",
    "Α":"A","Β":"B","Ε":"E","Ζ":"Z","Η":"H","Ι":"I","Κ":"K","Μ":"M","Ν":"N","Ο":"O","Ρ":"P","Τ":"T","Υ":"Y","Χ":"X","Ϲ":"C",
    "\u0131":"i","\u1d00":"a","\u0274":"n",
    "\u2044":"/","\u2215":"/","\uff0f":"/","\u29f8":"/","\u2571":"/",
})

def _term_norm_cell(raw_s, *, strip_md=True):
    s = "".join(ch for ch in raw_s if unicodedata.category(ch) not in ("Cf", "Mn") and ch not in _TERM_EXTRA_INVIS)
    if strip_md:
        s = re.sub(r"[`*]", "", s)
    s = unicodedata.normalize("NFKC", s).translate(_TERM_CONFUSABLES)
    s = "".join(ch for ch in s if unicodedata.category(ch) not in ("Cf", "Mn") and ch not in _TERM_EXTRA_INVIS)
    return " ".join(s.split())

def _term_strip_inline_code(ln):
    out = []
    i = 0
    L = len(ln)
    while i < L:
        if ln[i] == "\\" and i + 1 < L:
            i += 2
            continue
        if ln[i] == "`":
            bt = i
            while bt < L and ln[bt] == "`":
                bt += 1
            _, cend = _find_close_bt(ln, bt, bt - i)
            if cend != -1:
                i = cend
                continue
            out.append(ln[i:bt])
            i = bt
            continue
        out.append(ln[i])
        i += 1
    return "".join(out)

def _opens_container_comment(line):
    rest = re.sub(r"^[ ]{0,3}", "", line)
    while True:
        m = re.match(r"^[ ]{0,3}>[ \t]*", rest)
        if m:
            rest = rest[m.end():]
            continue
        m = re.match(r"^[ ]{0,3}(?:[-+*]|\d{1,9}[.)])[ \t]+", rest)
        if m:
            rest = rest[m.end():]
            continue
        break
    return rest.startswith("<!--")

def strip_unfenced_html_comments(raw_lines):
    out = []
    in_fence = False
    fence_ch = ""
    fence_len = 0
    in_comment = False
    cmt_payload = []
    for ln in raw_lines:
        pos = 0
        comment_close_line = False
        if in_comment:
            me = _CMT_END_RE.search(ln)
            if not me:
                cmt_payload.append(ln)
                out.append("")
                continue
            if me.group(0) == "--!>":
                sys.exit(f"HTML5 bang comment terminator forbidden in unfenced plan line: {ln}")
            cmt_payload.append(ln[:me.start()])
            payload = "\n".join(cmt_payload)
            if re.search(r"(?i)<[A-Za-z/]|\b(?:PASS|FAIL)\b|Verdict:|reviewed_plan_blob_sha256:", payload):
                sys.exit(f"comment hides protected text: {payload[:48]}")
            cmt_payload = []
            pos = me.end()
            in_comment = False
            comment_close_line = True
        if not in_fence:
            fo = is_fence_open(ln)
            if fo:
                in_fence = True
                fence_ch, fence_len = fo
                out.append(ln)
                continue
        else:
            out.append(ln)
            if is_fence_close(ln, fence_ch, fence_len):
                in_fence = False
                fence_ch = ""
                fence_len = 0
            continue
        is_tbl = ln[pos:].lstrip().startswith("|")
        buf = []
        L = len(ln)
        raw_html_line = comment_close_line or _opens_container_comment(ln)
        while pos < L:
            ch = ln[pos]
            if ch == "\\" and pos + 1 < L and ln[pos + 1] in ("<", "`", "\\"):
                buf.append(ln[pos : pos + 2])
                pos += 2
                continue
            if ch == "`" and not raw_html_line:
                bt = pos
                while bt < L and ln[bt] == "`":
                    bt += 1
                _, cend = _find_close_bt(ln, bt, bt - pos)
                if cend != -1:
                    buf.append(ln[pos:cend])
                    pos = cend
                else:
                    buf.append(ln[pos:bt])
                    pos = bt
                continue
            if ln.startswith("<!--", pos):
                if is_tbl:
                    sys.exit(f"HTML comment syntax forbidden in table row: {ln}")
                if ln.startswith("<!-->", pos):
                    pos += 5
                    continue
                if ln.startswith("<!--->", pos):
                    pos += 6
                    continue
                is_blk_open = _opens_container_comment(ln[:pos] + "<!--")
                end_re = _CMT_END_RE if is_blk_open else _INLINE_CMT_END_RE
                me = end_re.search(ln, pos + 4)
                if me:
                    payload = ln[pos + 4:me.start()]
                    if re.search(r"(?i)<[A-Za-z/]|\b(?:PASS|FAIL)\b|Verdict:|reviewed_plan_blob_sha256:", payload):
                        sys.exit(f"comment hides protected text: {payload[:48]}")
                    if is_blk_open:
                        if me.group(0) == "--!>":
                            sys.exit(f"HTML5 bang comment terminator forbidden in unfenced plan line: {ln}")
                        pos = me.end()
                    else:
                        m_h5 = _CMT_END_RE.search(ln, pos + 4, me.end())
                        if m_h5 and m_h5.group(0) == "--!>":
                            sys.exit(f"ambiguous HTML5 bang comment terminator forbidden in unfenced plan line: {ln}")
                        pos = me.end()
                    continue
                if is_blk_open:
                    in_comment = True
                    cmt_payload = [ln[pos + 4:]]
                    break
                if _CMT_END_RE.search(ln, pos + 4):
                    sys.exit(f"ambiguous HTML5 bang comment terminator forbidden in unfenced plan line: {ln}")
                buf.append(ln[pos : pos + 4])
                pos += 4
                continue
            buf.append(ch)
            pos += 1
        piece = "".join(buf)
        if raw_html_line:
            piece = piece.replace("`", "")
        out.append(piece)
    if in_comment:
        sys.exit("unclosed unfenced HTML comment in plan")
    return out

SAFE_PHRASE_RE = re.compile(
    r"(?<![A-Za-z0-9_-])(?:non-(?:owner|root|loopback|null|empty|privileged)|error-free|blocked_reconciliation)(?![A-Za-z0-9_-])",
    re.I,
)
NEG_TOK_RE = re.compile(
    r"(?<![A-Za-z0-9])(?:NOT|NO|NON|FAIL(?:ED|URE|S|ING)?|ERROR(?:S)?|ERR|REJECT(?:ED)?|BLOCKED|PENDING|TODO|TBD|CANCEL(?:LED)?|SKIP(?:PED)?|OMIT(?:TED)?|TIMEOUT|TIMED\s*OUT|ABORT(?:ED)?|PANIC|CRASH(?:ED)?|NON-?ZERO|UNVERIFIED|UNRESOLVED|BROKEN"
    r"|MISMATCH(?:ED)?|INVALID|DENIED|REFUSED|INCOMPATIBLE|VIOLATION|REGRESSION|OUTSTANDING|REMAINS?\s+OPEN|DEFERRED|NO[\s-]+GO|MISSING|ABSENT|UNPERFORMED|UNEXECUTED|UNCOMMITTED|UNSIGNED|UNRELEASED|UNPUSHED|UNCHANGED|UNTOUCHED|UNMODIFIED|UNUPDATED|UNSYNCED|UNCHECKED|UNPUBLISHED|UNTESTED|UNSUBMITTED"
    r"|INCOMPLETE|PARTIAL(?:LY)?|NEVER|FORGOT(?:TEN)?|DID\s+NOT|NOT\s+(?:APPROVED|PASSED|DONE|RUN|EXECUTED|COMMITTED|SIGNED|SYNCED|UPDATED|CHANGED|MODIFIED|VERIFIED|CHECKED|PERFORMED|SUBMITTED|PUBLISHED|RELEASED|COMPLETE(?:D)?|SUCCESS(?:FUL)?)"
    r"|NO\s+(?:COMMIT|SIGN(?:ATURE)?|SUBMISSION|RELEASE|SYNC)|WITHOUT\s+(?:COMMIT(?:TING)?|SIGN(?:ING|ATURE)?|SYNC(?:ING)?|UPDAT(?:E|ING)|DOC(?:S|UMENT(?:ATION)?)?)"
    r"|(?:exit(?:ed)?(?:\s+with)?(?:\s+(?:status|code))?|return(?:ed)?(?:\s+(?:status|code))?|rc|exit_code|status_code)\s*[:：=_]?\s*[1-9]\d*|P[01]\s*(?:[:：=_]\s*(?!0(?![0-9]))\d+|finding|issue|blocker|defect|bug))(?![A-Za-z0-9])"
    r"|未(?:通过|不|兼容|审查|验证|解决|完成|批准|关闭|修复|检查|核对|提交|签名|签署|推送|成功|执行|发布|同步|更新|修改|改动|变更|更改|变|改|补|写|含|列|动|运行|落实|落地|合入|涉及|启动|生成|写出|产出|闭合)"
    r"|不(?:通过|兼容|同步|更新|修改|改动|变更|变|改|成功|完整|适用|涉及|需要|必|执行|提交|签名)|没(?:有|改|动|提交|签名|执行|同步|更新|完成|通过|发布)"
    r"|无(?:改动|变更|变化|文档(?:改动|变更|更新|修改|变化)?|关|影响|实测|证据|提交|签名|更新|修改|同步|发布|效|内容)"
    r"|(?:(?:docs?|config|apps|packages|scripts|docker|\.github)/[A-Za-z0-9._/@-]+|[A-Za-z0-9._/-]+\.(?:md|toml|yaml|yml|json|sql|sh|example)|文档|文件|说明|账本|README|plan-status)(?:[：:\s]+[-—/]+|[：:\s]*(?:略|免改?|空|没有|不变|未改|未动|无)|[：:])[ \t]*(?=$|[,，;；)）])"
    r"|(?<![\u4e00-\u9fffA-Za-z0-9_])(?:略|免|免改|缺|缺失|缺少|遗漏|空白)(?![\u4e00-\u9fffA-Za-z0-9_])"
    r"|否决|拒绝|不予批准|裁决为否|待(?:定|执行|修|修复|更新|修改|补充|补|写|提交|签名|推送|同步|核对|确认|处理|完善|落实|验证|检查)|失败|报错|异常|跳过|超时|阻断|驳回",
    re.I,
)
FORBIDDEN_TAIL_CHARS_RE = re.compile(r'[{}"\x27]')
KV_RE = re.compile(r'(?<![A-Za-z0-9_])["\x27]?([A-Za-z_][A-Za-z0-9_-]{0,24})["\x27]?\s*[:：=]\s*["\x27]?([A-Za-z0-9_.-]+)["\x27]?')
VER_TOK_PAT1 = re.compile(r"^(?:sha256:[0-9a-f]{64}|[0-9a-f]{40})$", re.I)
VER_TOK_PAT2 = re.compile(r"^(?:vitest|tests?|specs?|links?|checks?|cases?|jobs?|migrations?|targets?|suites?|files?)\s+(\d+)/(\d+)$", re.I)
VER_TOK_PAT3 = re.compile(r"^(?:run=[1-9]\d*(?:/[1-9]\d*)?|attempt=[1-9]\d*|uid=\d+|port=[1-9]\d*|http=\d{3}|window=[1-9]\d*[smhd]|migrations=[0-9.,/-]+|image=sha256:[0-9a-f]{64})$", re.I)
VER_TOK_MARKER_RE = re.compile(r"^[A-Z][A-Z0-9_-]{1,63}_OK$")
VER_TOK_ID_RE = re.compile(r"^(?:KUI|KRD|DEP-KUI|DEP-KRD|DEFER-KUI|DEFER-KRD|CMD|OP|ER|GC|ADR|REL-KUI|REL-KRD)-[A-Z0-9-]+$")
VER_TOK_FILE_RE = re.compile(r"^(?:(?:\.[A-Za-z0-9._-]+)|(?:(?:@[A-Za-z0-9_-]+/)?(?:[A-Za-z0-9._-]+/)*[A-Za-z0-9._-]+\.(?:ts|tsx|js|mjs|cjs|json|yml|yaml|sql|sh|md|rs|toml|py|example|lock))|(?:(?:apps|packages|docs|scripts|docker|src|crates|tests|\.github)/[A-Za-z0-9._/@-]+))$")
VER_TOK_TERM_RE = re.compile(
    r"^(?:vitest|typecheck|lint|build|tsc|cargo|fmt|clippy|check|test|build-tests|docker|compose|psql|drizzle|standalone|artifact|migration|rate_limit|user_presence|internal_email_idempotency|notifications-email|PostgresIdempotencyStore|EMAIL_DEFAULT_FROM|MEGA_COLLAB_BROWSER_URL|X-First-Attempt-At|blocked_reconciliation|check-secret-keys|check-docs-links|check-env-placeholders|check-env-comments|check-public-assets|check-brand-residue|dockerignore|cold-db|db-init|collab-server|megaui-next|megaui-collab|megaui-db-init|mega2|mega2-snowflake-cutover|website-db-init|readyz|livez|healthz|openapi|ws|authz|vault|redis|postgres|rustfs|snowflake|cgroup|cutover|orbstack|linux|systemd|SIGTERM|SIGKILL|PID1|DML|GRANT|COALESCE|SMTP|Resend|upsertUserPresence|handlePresencePost|handleUsersGet|isUsersOnlineMap|await|non-owner|non-root|non-null|non-loopback|non-empty|non-privileged|error-free|23h|400|401|404|422|429|503|200|0440|1001|10001)$",
    re.I,
)
ER05_TOK_EXACT_RE = re.compile(r"^(?:sha256:[0-9a-f]{64}|[0-9a-f]{40,64}|report=[A-Za-z0-9_./-]+\.md|[A-Za-z0-9_./-]+\.md|(?:KUI|KRD)-\d{2}|ER-05|[A-Z][A-Z0-9_-]{1,63}_OK)$")
ER05_TOK_KV_RE = re.compile(r"^(?:reviewer=(?:claude|codex|claude-code|dual)|round=r[1-9]\d*|p2=(?:0|fixed|closed))$", re.I)

def check_kv_and_neg(raw_str, *, label="cell"):
    if FORBIDDEN_TAIL_CHARS_RE.search(raw_str):
        sys.exit(f"forbidden structured/quoted syntax in {label}: {raw_str}")
    doc_safe = re.sub(r"(?<![A-Za-z0-9_./-])docs/errors(?:\.en)?\.md(?![A-Za-z0-9_./-])", "docs/guide.md", raw_str)
    masked = re.sub(r"(?<![A-Za-z0-9_])(?:0|zero)\s+(?:failed|failures?)\b", " ", SAFE_PHRASE_RE.sub(" ", doc_safe), flags=re.I)
    if NEG_TOK_RE.search(masked):
        sys.exit(f"non-passing/negative token in {label}: {raw_str}")
    for m_kv in KV_RE.finditer(raw_str):
        k = "_".join(m_kv.group(1).strip().lower().split())
        v = m_kv.group(2).strip().lower()
        if re.search(r"(?:exit|rc|code|status|result|verdict|fail|err|skip|omit|warn|ok|pass|success)", k) or k in ("p0", "p1"):
            sys.exit(f"forbidden status/exit/P0-P1 field {k}={v} in {label}: {raw_str}")

_WORD_NUMS = {"zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10}
_NA_EN_RE = re.compile(
    r"(?<![A-Za-z0-9_])(?:N\s*/\s*A|N\.A\.?|NA|not\s+applicable|nothing|none|nil|no[\s-]+(?:docs?|changes?|updates?|modifications?|impact)|waiv(?:ed|er)|exempt(?:ed|ion)?)(?![A-Za-z0-9_])",
    re.I,
)
_NA_ZH_RE = re.compile(
    r"不适用|不涉及|不需要|豁免|无(?:文档(?:改动|变更|变化|更新|修改)|改动|变更|变化|关|影响|实测|证据)|(?<![\u4e00-\u9fffA-Za-z0-9_])(?:无|无需|无须)(?![\u4e00-\u9fffA-Za-z0-9_])|无(?:需|须)(?:更新|修改|同步|改动|变更|文档|核对|检查|要)"
)
_DOC_EVIDENCE_RE = re.compile(
    r"(?<![A-Za-z0-9_./-])(?:(?:docs|config|apps|packages|scripts|docker|\.github)/[A-Za-z0-9._/@-]+|[A-Za-z0-9._/-]+\.(?:md|toml|yaml|yml|json|sql|sh|example)|README\.md|CHANGELOG\.md|plan-status\.md|plan-long\.md|plan-20261212-kubernetes-readiness\.md)(?![A-Za-z0-9_/-])",
    re.I,
)
_CD_AFFIRM_RE = re.compile(
    r"^PASS\s*\(\s*exit=0\s*\)\s*:\s*\S"
    r"|(?<![A-Za-z0-9_-])(?:ok|pass(?:ed)?|verified|signed|committed|pushed|released|published|locally-accepted|complete(?:d)?|done|synced|v\d+\.\d+\.\d+|[0-9a-f]{40}|sha256:[0-9a-f]{64})(?![A-Za-z0-9_-])"
    r"|本地签名提交|签名提交|已签名|已提交|已推送|已发布|已验证|已通过|已核验|已闭合|已完成|无需推送|无须推送",
    re.I,
)
_OF_QUAL_RE = r"(?:[\s-]+(?:passed|succeeded|verified|checked|synced|completed|passing|green|ok|jobs?|tests?|checks?|docs?|files?|runs?|suites?|cases?|specs?|migrations?|links?)){0,2}"
_WORD_PAT_RE = r"(?:zero|one|two|three|four|five|six|seven|eight|nine|ten)"

_EXACT_CD_TEMPLATES = frozenset((
    "继承 `KRD-17`",
    "继承 `../mega2` `KRD-17`",
    "交付 `DEP-KUI-02` + `../mega2` `KRD-17`",
))
_CONTRA_RE = re.compile(
    r"(?i)(?<![A-Za-z0-9_])(?:signed|committed|updated|verified|pushed)\s*(?:[=:：]\s*(?:false|0|no|none|null|off|n|否|nope|nah)\b|\b(?:is|was)\s+(?:false|0)\b|[\[(]\s*(?:false|0|nope|nah)\b|(?:=>|->|==)\s*false\b)"
    r"|will\s+be\s+(?:committed|signed)|to\s+be\s+committed|committed\s+later|committed\s+then\s+reverted|committed\s+and\s+then\s+reverted"
    r"|isn['\u2019]t\s+(?:updated|pushed)|wasn['\u2019]t\s+updated|to\s+be\s+updated\s+later|yet\s+to\s+be\s+updated"
    r"|same\s+as\s+(?:before|previous|last\s+time)|kept\s+as\s+before|\bas\s+is\b|\bas-is\b|\bidentical\b|\bstale\b|\boutdated\b|\blater\b|\breverted\b|\bWIP\b|\bdraft\b|\bpostponed\b|\bto\s+do\b|\bstill\s+old\b|\bunrevised\b"
    r"|0\s+lines\s+changed|diff\s+empty|\bunaffected\b|should\s+be\s+updated|needs\s+update|force-reverted|reset\s+--hard|commit\s+reverted"
    r"|will\s+update|update\s+next\s+card|was\s+rolled\s+back|rolled\s+back|backed\s+out|(?:ran|executed|executing)(?:[\s,]+[A-Za-z][A-Za-z-]*){0,8}[\s,]+(?:0+|0x0|zero)(?:\s+[A-Za-z][A-Za-z0-9-]*){0,2}\s*(?:tests?|checks?|cases?|specs?|suites?|jobs?|unit-tests?)\b|(?:ran|executed|executing)(?:[\s,]+[A-Za-z][A-Za-z-]*){0,8}[\s,]+(?:0+|0x0|zero)\b(?!\s+(?:failed|failures)\b)|\b0\s+tests?\b|(?<![0-9])(?:0+|零)\s*(?:个|個|項)\s*(?:测试|測試|用例)"
    r"|\btests?\s+(?:ran|run|executed)\s*[:：]\s*(?:0|zero)\b"
    r"|\b0\s+test\(s\)\s+(?:ran|run|executed)\b"
    r"|未能提交|计划本地签名提交|本地签名提交\s+undone|文档缺失|保持原样|原样保留|沿用旧版|照旧|维持现状|后续更新|留待后续|稍后补|下一卡更新|已回滚|回滚|零改动|忘了改|漏改|不用改|免于修改|需更新|应更新|未變更|不變|原封不动|未作修改|依旧|老样子|暂缓|稍后|回頭補|原样|照抄|保留旧版|以后再改|改天|回头补|待会儿"
    r"|不\s*ok|n\s+o\s+t\s+ok|ok\?|是否已提交|已撤销|拟签名提交|准备签名提交|签名提交中|将签名提交|稍后签名提交"
    r"|已签名\?否|签名提交\(作废\)|本地签名提交被撤回|本地签名提交\s+dropped"
    r"|v0\.0\.0|0{40}"
)
_TERMINAL_DOC = {"KRD-18": "终态 3 文档闭合", "KUI-14": "终态 4 文件"}

_QUALIFIER_NEG_RE = re.compile(
    r"(?i)(?<![A-Za-z0-9_])(?:signed|committed|updated|verified|pushed)\b"
    r"(?:(?:(?!false\s+(?:alarm|positive)).)*?(?:(?!false\s+(?:alarm|positive))\b(?:false|nope|nah|unsuccessful|untrue|lie|fake|forged)\b|(?:=>|->|==|\u2192|\u21d2)\s*(?:false|0|no|nope)\b)|\s*!\s*true\b|\s*(?:\(\s*){1,4}(?:f|✗|×|否)\s*(?:\)\s*){1,4}|\s*[\[（]\s*(?:✗|×|否|f)\s*[\]）]|\s*[✗×])"
)

def _nested_sign_denial(text):
    pairs = {"(": ")", "[": "]", "（": "）"}
    marks = {"n", "f", "false", "0", "nope", "nah"}
    syms = {"否", "✗", "×"}
    verb_re = re.compile(r"(?i)(?<![A-Za-z0-9_])(?:signed|committed|updated|verified|pushed)\b")
    arrow_re = re.compile(r"(?:=>|->|==|\u2192|\u21d2)\s*(?:false|0|no|nope)\b", re.I)
    for m in verb_re.finditer(text):
        rest = text[m.end():]
        if arrow_re.search(rest):
            return True
        rest = rest.lstrip()
        if not rest or rest[0] not in pairs:
            continue
        stack = [pairs[rest[0]]]
        end = -1
        i = 1
        while i < len(rest):
            ch = rest[i]
            if ch in pairs:
                stack.append(pairs[ch])
            elif ch == stack[-1]:
                stack.pop()
                if not stack:
                    end = i
                    break
            i += 1
        if end < 0:
            continue
        cur = rest[:end + 1].strip()
        while len(cur) >= 2 and cur[0] in pairs and cur[-1] == pairs[cur[0]]:
            nxt = cur[1:-1].strip()
            if not nxt:
                break
            cur = nxt
        if cur.lower() in marks or cur in syms:
            return True
    return False

_DEFAULT_IGNORABLE_RE = re.compile(
    "[\u00ad\u034f\u0600\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f"
    "\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufff9"
    "\U00013430\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0000-\U000e0fff]"
)

def check_er06_cd_cell(cv_raw, label, *, allow_remote_pending=False, allow_na=True, require_doc_evidence=False, require_cd_evidence=False, card_id=None):
    raw_cell = cv_raw.strip()
    if require_cd_evidence and raw_cell in _EXACT_CD_TEMPLATES:
        expected = "继承 `../mega2` `KRD-17`"
        if card_id == "KUI-13":
            expected = "交付 `DEP-KUI-02` + `../mega2` `KRD-17`"
        elif card_id == "KUI-14":
            expected = None
        if raw_cell != expected:
            sys.exit(f"{label} C/D disposition does not match {card_id}")
    elif allow_na and not require_doc_evidence and raw_cell not in {"N/A", "`N/A`"}:
        sys.exit(f"{label} requires explicit N/A")
    cv = _term_norm_cell(cv_raw, strip_md=True)
    if not cv:
        sys.exit(f"empty {label}: {cv_raw!r}")
    if raw_cell not in _EXACT_CD_TEMPLATES:
        cleaned = re.sub(r"[`*_~\\]+", "", cv)
        compact = re.sub(r"\s+", "", unicodedata.normalize("NFKC", _DEFAULT_IGNORABLE_RE.sub("", cleaned)))
        if "继承" in compact or "繼承" in compact or (require_cd_evidence and "交付" in compact):
            sys.exit(f"non-canonical inheritance template in {label}: {cv_raw!r}")
    if not re.search(r"[0-9A-Za-z\u4e00-\u9fff]", cv):
        sys.exit(f"punctuation-only or non-affirmative {label}: {cv_raw!r}")
    if _CONTRA_RE.search(cv) or _QUALIFIER_NEG_RE.search(cv) or _nested_sign_denial(cv):
        sys.exit(f"contradictory or deferred outcome in {label}: {cv_raw!r}")
    chk = re.sub(r"(?<![A-Za-z0-9_-])remote-pending(?![A-Za-z0-9_-])", " ", cv, flags=re.I) if allow_remote_pending else cv
    if re.search(r"待(?:定|执行|修|修复|更新|修改|补充|补|写|提交|签名|推送|同步|核对|确认|处理|完善|落实|验证|检查)|未检查|未核对|未同步|pending|TODO|TBD", chk, re.I):
        sys.exit(f"pending or unchecked placeholder in {label}: {cv_raw!r}")
    if allow_remote_pending and "remote-pending" in cv.lower():
        if re.search(r"(?:待|FAIL|ERR|TODO|TBD|blocker|0/\d+)", chk, re.I):
            sys.exit(f"invalid text paired with remote-pending in {label}: {cv_raw!r}")
    m_pass = re.match(r"^PASS\s*\(\s*exit=0\s*\)\s*:\s*(.*)$", chk, re.I)
    body_for_kv = m_pass.group(1).strip() if m_pass else chk
    if m_pass and not body_for_kv:
        sys.exit(f"empty PASS (exit=0) payload in {label}: {cv_raw!r}")
    if not allow_na:
        if _NA_EN_RE.search(cv) or _NA_EN_RE.search(body_for_kv) or _NA_ZH_RE.search(cv) or _NA_ZH_RE.search(body_for_kv):
            sys.exit(f"disallowed N/A or exemption in {label}: {cv_raw!r}")
    check_kv_and_neg(body_for_kv, label=label)
    masked_cnt = re.sub(r"\b(?:19|20)\d{2}[-/]\d{2}[-/]\d{2}\b", " ", cv)
    masked_cnt = re.sub(r"\bv?\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?\b", " ", masked_cnt)
    masked_cnt = re.sub(r"\brun=[1-9]\d*/[1-9]\d*\b", " ", masked_cnt, flags=re.I)
    for m_pct in re.finditer(r"(?<![0-9.])(\d+(?:\.\d+)?)\s*(?:%|percent(?:age)?\b|pct\b)", masked_cnt, re.I):
        if float(m_pct.group(1)) < 100.0:
            sys.exit(f"zero or partial percentage {m_pct.group(0)!r} in {label}: {cv_raw!r}")
    for m_rat in re.finditer(r"(?<![0-9])(?<!\d\.)(?=(\d+(?:\.\d+)?)\s*/\s*(\d+(?:\.\d+)?)(?![0-9]|\.\d))", masked_cnt):
        a, b = float(m_rat.group(1)), float(m_rat.group(2))
        if b <= 0 or a != b:
            sys.exit(f"zero or partial count ratio {m_rat.group(1)}/{m_rat.group(2)} in {label}: {cv_raw!r}")
    for m_of in re.finditer(rf"(?<![A-Za-z0-9])(\d+|{_WORD_PAT_RE}){_OF_QUAL_RE}[\s-]+(?:out[\s-]+of|of)[\s-]+(?:the[\s-]+)?(\d+|{_WORD_PAT_RE})(?![A-Za-z0-9])", masked_cnt, re.I):
        a_raw, b_raw = m_of.group(1).lower(), m_of.group(2).lower()
        a = _WORD_NUMS[a_raw] if a_raw in _WORD_NUMS else int(a_raw)
        b = _WORD_NUMS[b_raw] if b_raw in _WORD_NUMS else int(b_raw)
        if b <= 0 or a != b:
            sys.exit(f"zero or partial 'of' count ratio {m_of.group(0)!r} in {label}: {cv_raw!r}")
    if re.search(
        r"(?i)(?<![A-Za-z0-9_])(?:pass(?:ed)?|succ(?:eeded|ess)?|ok|checked|synced|verified|run|running|executed|applied|found|jobs?|tests?|checks?|docs?|files?|runs?|suites?|cases?|specs?|migrations?|links?)\s*(?:[:=]|count\s*[:=]?)\s*(?:0|zero)(?![0-9A-Za-z])"
        r"|\b(?:0|zero)\s+(?:(?:jobs?|tests?|checks?|docs?|files?|runs?|suites?|cases?|specs?|migrations?|links?)\s+)?(?:passed|succeeded|verified|checked|synced|completed|passing|green|run|running|executed|applied|found)\b",
        masked_cnt,
    ):
        sys.exit(f"zero-success count in {label}: {cv_raw!r}")
    if re.search(r"(?<![0-9])\.\d+\s*(?:%|percent(?:age)?\b|pct\b)", masked_cnt, re.I):
        sys.exit(f"incomplete percentage token in {label}: {cv_raw!r}")
    if re.search(
        r"(?i)(?<![A-Za-z0-9_])(?:0+|zero)(?:\s+[A-Za-z][A-Za-z0-9-]*)?\s+(?:tests?|specs?|cases?)\b",
        masked_cnt,
    ) and re.search(
        r"(?i)(?<![A-Za-z0-9_])(?:running|ran|run|executed|executing|passed|passing|verified|checked|synced|completed|succeeded|applied|found|green)\b",
        masked_cnt,
    ):
        sys.exit(f"zero-work count in {label}: {cv_raw!r}")
    if re.search(
        r"(?i)\b(?:0|zero)\b(?:\s+[A-Za-z][A-Za-z0-9-]*){1,6}\s+(?:ran|run|running|executed|passed|succeeded|verified|completed|applied|found)\b",
        masked_cnt,
    ):
        sys.exit(f"zero-work count in {label}: {cv_raw!r}")
    if require_doc_evidence:
        required_paths = {
            "KUI-02": ('docs/configuration.md', 'README.zh.md', 'README.md'),
            "KUI-29": ('docs/configuration.md',),
            "KUI-03": ('packages/database/README.md', 'env.example', 'docs/configuration.md'),
            "KUI-16": ('docs/configuration.md', 'docs/implementation/document-page-features.md'),
            "KUI-04": ('docs/configuration.md',),
            "KUI-20": ('docs/configuration.md',),
            "KUI-06": ('docs/configuration.md',),
            "KUI-37": ('docs/configuration.md', 'README.md', 'README.zh.md'),
            "KUI-32": ('docs/configuration.md',),
            "KUI-19": ('docs/configuration.md', 'docs/implementation/feishu-login.md'),
            "KUI-08": ('packages/auth/README.md', 'docs/configuration.md'),
            "KUI-10": ('docs/configuration.md',),
            "KUI-11": ('docs/configuration.md',),
            "KUI-23": ('env.example', 'docs/configuration.md'),
            "KUI-17": ('docs/configuration.md',),
            "KUI-35": ('docs/configuration.md', 'docs/plan/plan-long.md'),
            "KUI-36": ('docs/configuration.md',),
            "KUI-28": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/plan-status.md', 'docs/plan/README.md'),
            "KUI-39": ('docs/configuration.md',),
            "KUI-40": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/plan-status.md', 'docs/plan/README.md'),
            "KUI-38": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KUI-12": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/README.md', 'docs/plan/plan-status.md'),
            "KUI-13": ('docs/plan/plan-20261212-kubernetes-readiness.md', 'docs/plan/plan-status.md', 'docs/plan/README.md'),
        }
        evidence_id = card_id
        if evidence_id == "KUI-14":
            if raw_cell not in {"终态 4 文件", "PASS (exit=0): 终态 4 文件"}:
                sys.exit(f"{label} invalid terminal documentation")
        elif evidence_id not in required_paths:
            sys.exit(f"{label} missing documentation contract")
        else:
            prefix = "PASS (exit=0): "
            if not raw_cell.startswith(prefix):
                sys.exit(f"{label} requires positive documentation evidence")
            entries = raw_cell[len(prefix):].split("; ")
            submitted = [re.sub(r" (?:已交付|已更新)$", "", item) for item in entries]
        if evidence_id in required_paths:
            paths = required_paths[evidence_id]
            def missing_path(value):
                return next((path for path in paths if not re.search(r"(?<![A-Za-z0-9_./-])"+re.escape(path)+r"(?![A-Za-z0-9_./-])",value)), None)
            missing = missing_path(cv_raw)
            if missing:
                sys.exit(f"{label} requires {missing}")
            if sorted(submitted) != sorted(required_paths[evidence_id]):
                sys.exit(f"{label} expected each required document exactly once")
            unrelated = "docs/deployment.md" if "docs/deployment.md" not in paths else "docs/errors.md"
            if unrelated in paths:
                unrelated = "docs/quick-start.md"
            mutations = ["docs/plan/README.md", unrelated]
            mutations.extend("; ".join(p for p in paths if p != drop) for drop in paths)
            for negative in mutations:
                if missing_path("PASS (exit=0): " + negative) is None:
                    sys.exit(f"{label} accepted incomplete document evidence")
    doc_ok = bool(_DOC_EVIDENCE_RE.search(cv))
    if card_id in _TERMINAL_DOC and body_for_kv == _TERMINAL_DOC[card_id]:
        doc_ok = True
    if require_doc_evidence and not doc_ok:
        sys.exit(f"missing concrete doc/evidence marker in {label}: {cv_raw!r}")
    if require_cd_evidence:
        has_rp = allow_remote_pending and bool(re.search(r"(?<![A-Za-z0-9_-])remote-pending(?![A-Za-z0-9_-])", cv, re.I))
        if not (has_rp or raw_cell in _EXACT_CD_TEMPLATES or _CD_AFFIRM_RE.search(cv)):
            sys.exit(f"missing affirmative C/D disposition in {label}: {cv_raw!r}")

def validate_structured_tail(tail, *, label="cell", allow_patch_kv=False):
    parts = [p.strip() for p in tail.split(";")]
    if any(not p for p in parts):
        sys.exit(f"empty semicolon-delimited item in {label}: {tail}")
    for p in parts:
        tok = _term_norm_cell(p, strip_md=False)
        check_kv_and_neg(tok, label=label)
        if re.search(r"(?<![A-Za-z0-9._-])\d+/\d+(?![A-Za-z0-9._-])", tok):
            if (m2 := VER_TOK_PAT2.fullmatch(tok)):
                if int(m2.group(1)) == int(m2.group(2)) and int(m2.group(2)) > 0:
                    continue
                sys.exit(f"partial or zero count ratio {tok!r} in {label}")
            if re.fullmatch(r"run=[1-9]\d*/[1-9]\d*", tok, re.I):
                continue
            sys.exit(f"unlabeled, zero, or partial count ratio {tok!r} in {label}")
        if allow_patch_kv and re.fullmatch(r"release_increment=patch", tok, re.I):
            continue
        if VER_TOK_PAT1.fullmatch(tok) or VER_TOK_PAT3.fullmatch(tok) or VER_TOK_MARKER_RE.fullmatch(tok) or VER_TOK_ID_RE.fullmatch(tok) or VER_TOK_FILE_RE.fullmatch(tok) or VER_TOK_TERM_RE.fullmatch(tok):
            continue
        sys.exit(f"unrecognized or non-structured evidence token {tok!r} in {label}: {tail}")

def validate_ver(ver_raw):
    norm = _term_norm_cell(ver_raw, strip_md=True)
    if not norm or re.search(r"待定|待执行|pending|TODO|TBD", norm, re.I):
        sys.exit(f"pending or empty VER cell: {ver_raw}")
    m = re.fullmatch(r"PASS\s*\(\s*exit=0\s*\)\s*:\s*(\S.*)", norm)
    if not m:
        sys.exit(f"VER cell must match 'PASS (exit=0): <item; ...>': {ver_raw}")
    validate_structured_tail(m.group(1), label="VER cell")

def validate_er05(er05_raw):
    norm = _term_norm_cell(er05_raw, strip_md=True)
    if not norm:
        sys.exit(f"empty ER-05 cell: {er05_raw}")
    m = re.fullmatch(r"PASS\s*\(\s*P0=0\s*,\s*P1=0(?:\s*,\s*P2=\d+)?\s*\)(?:\s*:\s*(\S.*))?", norm)
    if not m:
        sys.exit(f"ER-05 cell must match 'PASS (P0=0, P1=0[, P2=<n>])[: <item; ...>]': {er05_raw}")
    if m.group(1):
        parts = [p.strip() for p in m.group(1).split(";")]
        if any(not p for p in parts):
            sys.exit(f"empty semicolon-delimited item in ER-05 note: {er05_raw}")
        for tok in parts:
            tok_n = _term_norm_cell(tok, strip_md=False)
            check_kv_and_neg(tok_n, label="ER-05 note")
            if ER05_TOK_EXACT_RE.fullmatch(tok_n) or ER05_TOK_KV_RE.fullmatch(tok_n):
                continue
            sys.exit(f"unrecognized ER-05 note token {tok!r}: {er05_raw}")

plan_base = os.environ["PLAN_BASE"].strip()
verified_sha = os.environ["MEGAUI_VERIFIED_SHA"].strip()
for env_n, env_v in (("PLAN_BASE", plan_base), ("MEGAUI_VERIFIED_SHA", verified_sha)):
    if HEX40.fullmatch(env_v) is None or env_v == "0" * 40:
        sys.exit(f"{env_n} must be non-null 40-hex commit SHA: {env_v!r}")

head = libra_text("merge-base", "--no-pager", "HEAD", "HEAD").strip()
if HEX40.fullmatch(head) is None or head == "0" * 40:
    sys.exit(f"HEAD is not non-null 40-hex commit SHA: {head!r}")
if verified_sha == plan_base:
    sys.exit(f"MEGAUI_VERIFIED_SHA must differ from PLAN_BASE: {verified_sha}")
if libra_text("merge-base", "--no-pager", plan_base, verified_sha).strip() != plan_base:
    sys.exit("PLAN_BASE is not an ancestor of MEGAUI_VERIFIED_SHA")
if libra_text("merge-base", "--no-pager", verified_sha, "HEAD").strip() != verified_sha:
    sys.exit("MEGAUI_VERIFIED_SHA is not an ancestor of HEAD")
if libra_text("merge-base", "--no-pager", plan_base, "HEAD").strip() != plan_base:
    sys.exit("PLAN_BASE is not an ancestor of HEAD")

def has_valid_final_sob(msg_body):
    raw_lines = msg_body.splitlines()
    if raw_lines and all(ln == "" or ln.startswith("    ") for ln in raw_lines):
        lines = [ln[4:] if ln.startswith("    ") else "" for ln in raw_lines]
    else:
        lines = raw_lines
    paras = []
    cur = []
    for ln in lines:
        if not ln.strip():
            if cur:
                paras.append(cur)
                cur = []
        else:
            cur.append(ln.rstrip())
    if cur:
        paras.append(cur)
    if len(paras) < 2:
        return False
    last_para = paras[-1]
    trailer_re = re.compile(r"^[A-Za-z0-9-]+:[ \t]+\S")
    cont_re = re.compile(r"^[ \t]+\S")
    if not trailer_re.match(last_para[0]):
        return False
    trailers = []
    for ln in last_para:
        if trailer_re.match(ln):
            trailers.append(ln)
        elif cont_re.match(ln) and trailers:
            trailers[-1] = trailers[-1] + " " + ln.strip()
        else:
            return False
    sob_re = re.compile(r"^Signed-off-by:[ \t]+\S(?:.*\S)?[ \t]+<[^<>\s@]+@[^<>\s@]+>$")
    return any(sob_re.fullmatch(t) for t in trailers)

lines = strip_unfenced_html_comments(libra_text("show", "--no-pager", ":docs/plan/plan-20261212-kubernetes-readiness.md").splitlines())
card_lc_hits = {}
cur_card = None
tbl_starts = []
parent = None
evidence_headings = 0
tbl_lines_raw = []
collecting_tbl = False
in_fence = False
fence_ch = ""
fence_len = 0
lc_re = re.compile(r"^[ ]{0,3}\*\*Lifecycle / Acceptance:\*\*[ \t]+`(pending|in-progress|blocked|done)`[ \t]+/[ \t]+`(空|locally-accepted|remote-pending|complete)`[ \t]*$")
for i, ln in enumerate(lines):
    if not in_fence:
        fo = is_fence_open(ln)
        if fo:
            in_fence = True
            fence_ch, fence_len = fo
            continue
    else:
        if is_fence_close(ln, fence_ch, fence_len):
            in_fence = False
            fence_ch = ""
            fence_len = 0
        continue
    if _TERM_BAD_HTML_TAG_RE.search(_term_strip_inline_code(ln)):
        sys.exit(f"forbidden raw HTML container tag in staged megaui plan: {ln}")
    if re.match(r"^ {0,3}#{1,2}(?:[ \t]+|$)", ln):
        parent = re.sub(r"[ \t]+#+[ \t]*$", "", ln.strip())
        if re.fullmatch(r"##[ \t]+实施证据汇总", parent):
            evidence_headings += 1
    if collecting_tbl:
        if re.match(r"^[ ]{0,3}#{2,3}[ \t]+", ln) or re.match(r"^[ ]{0,3}(?:---+|===+|\*\*\*+)[ \t]*$", ln):
            collecting_tbl = False
        else:
            tbl_lines_raw.append(ln)
            continue
    if re.fullmatch(r"[ ]{0,3}###[ \t]+任务卡推进与继承门证据表[ \t]*", ln):
        if parent != "## 实施证据汇总":
            sys.exit("evidence table outside its parent section")
        tbl_starts.append(i)
        collecting_tbl = True
        cur_card = None
        continue
    mc = re.match(r"^[ ]{0,3}###[ \t]+Task[ \t]+(KUI-\d+):", ln)
    if mc:
        cid_h = mc.group(1)
        if cid_h in card_lc_hits:
            sys.exit(f"duplicate task card heading in staged megaui plan: {cid_h}")
        card_lc_hits[cid_h] = []
        cur_card = cid_h
        continue
    if re.match(r"^[ ]{0,3}#{2,3}[ \t]+", ln):
        cur_card = None
        continue
    if cur_card is not None and re.match(r"^[ ]{0,3}\*\*Lifecycle / Acceptance:\*\*", ln):
        mlc = lc_re.fullmatch(ln)
        if not mlc:
            sys.exit(f"malformed Lifecycle / Acceptance in staged card {cur_card}: {ln}")
        card_lc_hits[cur_card].append(f"{mlc.group(1)} / {mlc.group(2)}")
if evidence_headings != 1 or len(tbl_starts) != 1:
    sys.exit(f"expected exact 1 evidence table heading in staged megaui plan, got {len(tbl_starts)}")

tbl_blocks = []
cur_blk = []
for ln in tbl_lines_raw:
    if re.match(r"^[ ]{4,}", ln) and "|" in ln:
        sys.exit(f"4-space indented fake table in evidence section: {ln}")
    if re.match(r"^[ ]{0,3}\|.*\|[ \t]*$", ln):
        cur_blk.append(ln)
    else:
        if cur_blk:
            tbl_blocks.append(cur_blk)
            cur_blk = []
        if ln.strip():
            sys.exit(f"non-table or pipe-omitted row in evidence section: {ln}")
if cur_blk:
    tbl_blocks.append(cur_blk)
if len(tbl_blocks) != 1 or len(tbl_blocks[0]) < 2:
    sys.exit(f"expected exact 1 contiguous 7-column evidence table, found {len(tbl_blocks)}")
hdr_cells = [c.strip() for c in tbl_blocks[0][0].strip().strip("|").split("|")]
sep_cells = [c.strip() for c in tbl_blocks[0][1].strip().strip("|").split("|")]
if len(hdr_cells) != 7 or any(not c for c in hdr_cells):
    sys.exit(f"malformed evidence table header: {hdr_cells}")
if len(sep_cells) != 7 or not all(re.fullmatch(r":?-+:?", c) for c in sep_cells):
    sys.exit(f"malformed evidence table separator: {tbl_blocks[0][1]}")

seen = {}
for ln in tbl_blocks[0][2:]:
    cells = [c.strip() for c in ln.strip().strip("|").split("|")]
    if len(cells) != 7:
        sys.exit(f"expected 7 columns in evidence row: {ln}")
    cid = " ".join(re.sub(r"[`*_~]", "", cells[0]).split())
    if re.fullmatch(r"KUI-\d{2}", cid) is None:
        sys.exit(f"unrecognized card ID in evidence row: {ln}")
    if cid in seen:
        sys.exit(f"duplicate evidence row: {cid}")
    seen[cid] = cells

expected_preds = {f"KUI-{i:02d}" for i in list(range(1, 14)) + list(range(15, 41))}
expected_all = expected_preds | {"KUI-14"}
if set(seen.keys()) != expected_all:
    sys.exit(f"evidence row set mismatch: missing={sorted(expected_all - set(seen))} extra={sorted(set(seen) - expected_all)}")

seen_shas = {}
for cid in sorted(expected_preds):
    status = " ".join(seen[cid][1].replace("`", "").split())
    sha = seen[cid][2].replace("`", "").strip()
    if status != "done / complete":
        sys.exit(f"predecessor {cid} not done/complete: {status}")
    if HEX40.fullmatch(sha) is None or sha == "0" * 40:
        sys.exit(f"predecessor {cid} missing non-null 40-hex commit SHA: {sha}")
    if sha == plan_base:
        sys.exit(f"predecessor {cid} commit SHA equals PLAN_BASE: {sha}")
    if sha in seen_shas:
        sys.exit(f"duplicate commit SHA {sha} shared by {seen_shas[sha]} and {cid}")
    seen_shas[sha] = cid
    if cid == "KUI-13":
        import json
        remote = re.fullmatch(r"PASS \(exit=0\): KUI13_WRITESET_OK; KUI13_LOCAL_GATES_OK; run=([1-9]\d*)/([1-9]\d*); QUALITY_OK", seen[cid][3])
        if not remote:
            sys.exit("missing KUI-13 quality run and attempt")
        run_id, attempt = map(int, remote.groups())
        endpoint = f"repos/gitmono-dev/megaui/actions/runs/{run_id}/attempts/{attempt}"
        run = json.loads(subprocess.check_output(["gh", "api", endpoint]))
        required = dict(id=run_id, run_attempt=attempt, head_sha=verified_sha, event="push", head_branch="main",
                        path=".github/workflows/ci.yml", status="completed", conclusion="success")
        if any(run.get(k) != v for k, v in required.items()):
            sys.exit("KUI-13 quality run mismatch")
        jobs = json.loads(subprocess.check_output(["gh", "api", endpoint + "/jobs?per_page=100"]))
        quality = [j for j in jobs["jobs"] if j["name"] == "quality"]
        if jobs["total_count"] != len(jobs["jobs"]) or len(quality) != 1 or quality[0]["conclusion"] != "success":
            sys.exit("KUI-13 quality job mismatch")
        if sha != verified_sha:
            sys.exit(f"KUI-13 commit SHA {sha} != MEGAUI_VERIFIED_SHA {verified_sha}")
    else:
        if sha == verified_sha:
            sys.exit(f"predecessor {cid} commit SHA equals MEGAUI_VERIFIED_SHA: {sha}")
        if libra_text("merge-base", "--no-pager", sha, verified_sha).strip() != sha:
            sys.exit(f"predecessor {cid} commit {sha} is not an ancestor of MEGAUI_VERIFIED_SHA {verified_sha}")
    if libra_text("merge-base", "--no-pager", plan_base, sha).strip() != plan_base:
        sys.exit(f"predecessor {cid} commit {sha} is not a descendant of PLAN_BASE {plan_base}")
    if libra_text("merge-base", "--no-pager", sha, "HEAD").strip() != sha:
        sys.exit(f"predecessor {cid} commit {sha} is not an ancestor of HEAD {head}")
    raw_log = libra_text("log", "-n", "1", "--no-pager", "--pretty=raw", sha)
    if "\n\n" not in raw_log:
        sys.exit(f"predecessor {cid} commit {sha} missing commit message body")
    header, msg_body = raw_log.split("\n\n", 1)
    if not re.search(r"(?m)^gpgsig \S", header):
        sys.exit(f"predecessor {cid} commit {sha} missing gpgsig")
    if not has_valid_final_sob(msg_body):
        sys.exit(f"predecessor {cid} commit {sha} missing valid final Signed-off-by trailer")
    if not re.search(rf"(?<![A-Z0-9-]){re.escape(cid)}(?![A-Z0-9-])", msg_body):
        sys.exit(f"predecessor {cid} commit {sha} message missing card ID {cid}")
    validate_ver(seen[cid][3])
    validate_er05(seen[cid][4])
    NA_ALLOWED_ER06_IDS = {
        "KUI-01", "KUI-15", "KUI-25", "KUI-30", "KUI-34", "KUI-05",
        "KUI-18", "KUI-07", "KUI-21", "KUI-22", "KUI-31", "KUI-26",
        "KUI-24", "KUI-09", "KUI-27", "KUI-33",
    }
    check_er06_cd_cell(seen[cid][5], f"predecessor {cid} ER-06", allow_remote_pending=False, allow_na=(cid in NA_ALLOWED_ER06_IDS), require_doc_evidence=(cid not in NA_ALLOWED_ER06_IDS), card_id=cid)
    check_er06_cd_cell(seen[cid][6], f"predecessor {cid} C/D", allow_remote_pending=False, allow_na=False, require_cd_evidence=True, card_id=cid)

k14_status = " ".join(seen["KUI-14"][1].replace("`", "").split())
if k14_status != "in-progress / remote-pending":
    sys.exit(f"KUI-14 status mismatch: {k14_status}")
def verify_pending_closeout(commit, disposition):
    if commit != "`self`" or disposition != "`self`（按终止链例外记 `remote-pending`）":
        sys.exit("invalid pre-push closeout SHA or C/D status")

pending_cd = seen["KUI-14"][6]
verify_pending_closeout(seen["KUI-14"][2], pending_cd)
for bad_sha, bad_cd in (("f" * 40, pending_cd), ("`self`", "quality=success; done / complete"),
                        ("`self`", pending_cd + "; quality=success"), ("`self`", "remote-pending; done")):
    try:
        verify_pending_closeout(bad_sha, bad_cd)
    except SystemExit:
        continue
    sys.exit("premature closeout accepted")
validate_ver(seen["KUI-14"][3])
validate_er05(seen["KUI-14"][4])
check_er06_cd_cell(seen["KUI-14"][5], "KUI-14 ER-06", allow_remote_pending=False, allow_na=False, require_doc_evidence=True, card_id="KUI-14")
check_er06_cd_cell(seen["KUI-14"][6], "KUI-14 C/D", allow_remote_pending=True, allow_na=False, require_cd_evidence=True, card_id="KUI-14")
if set(card_lc_hits.keys()) != expected_all:
    sys.exit(f"task card heading set mismatch in staged megaui plan: missing={sorted(expected_all - set(card_lc_hits))} extra={sorted(set(card_lc_hits) - expected_all)}")
for cid in sorted(expected_all):
    lcs = card_lc_hits[cid]
    if len(lcs) != 1:
        sys.exit(f"expected exact 1 Lifecycle / Acceptance line for staged card {cid}, got {lcs}")
    ev_st = " ".join(seen[cid][1].replace("`", "").split())
    if lcs[0] != ev_st:
        sys.exit(f"staged card {cid} header status {lcs[0]!r} != evidence table status {ev_st!r}")
def signed_handoff_rows(text):
    h = ("## 实施证据汇总", "### 任务卡推进与继承门证据表", "### DEP-KUI-05 候选镜像交接记录",
         "### 发布版本增量判定", "### 七表面兼容审计表", "## Review log")
    lines = text.splitlines()
    positions = []
    for name in h:
        hits = [i for i,line in enumerate(lines) if line.strip().rstrip("#").rstrip() == name]
        if len(hits) != 1 or lines[hits[0]] != name:
            sys.exit("missing or duplicate release heading: " + name)
        positions.append(hits[0])
    if sorted(positions) != positions:
        sys.exit("release heading order mismatch")
    evidence = lines[positions[0]+1:positions[5]]
    if any(line.lstrip().startswith(("```", "~~~")) or "<!--" in line for line in lines[positions[1]+1:positions[5]]):
        sys.exit("hidden or fenced release evidence")
    if [l for l in evidence if re.match(r"^\s*#{1,6}\s", l)] != list(h[1:5]):
        sys.exit("unexpected release evidence block")
    def exact_rows(which, labels, total):
        section = lines[positions[which]+1:positions[which+1]]
        block = "\n".join(section).strip().removesuffix("\n\n---").splitlines()
        if len(block) != total + 2 or block[:2] != labels:
            sys.exit("release audit table structure changed")
        return block[2:]
    handoff = exact_rows(2, ["| 字段 | 值 |", "|---|---|"], 7)
    fields = (
        ("MEGAUI_COMPOSE_BASE_SHA", r"[0-9a-f]{40}"),
        ("MEGAUI_PULL_POLICY", "never"),
        ("MEGAUI_IMAGE", r"sha256:[0-9a-f]{64}"),
        ("MEGAUI_COLLAB_IMAGE", r"sha256:[0-9a-f]{64}"),
        ("MEGAUI_DB_INIT_IMAGE", r"sha256:[0-9a-f]{64}"),
        ("DEP_KUI_05_BUNDLE_SHA256", r"[0-9a-f]{64}"),
        ("DEP_KRD_05_HANDOFF_SHA256", r"[0-9a-f]{64}"),
    )
    for row, (key, pattern) in zip(handoff, fields, strict=True):
        if not re.fullmatch(r"\| `" + key + r"` \| `" + pattern + r"` \|", row):
            sys.exit("invalid signed handoff field or order: " + key)
    if len({row.split("`")[3] for row in handoff[2:5]}) != 3:
        sys.exit("duplicate signed candidate image")
    return tuple(handoff)

def retain_signed_audits(release, final, reviewed):
    def records(text):
        parts=text.split("\n## 实施证据汇总\n")
        if len(parts)!=2:
            sys.exit("missing audit section")
        lines=parts[1].split("\n## Review log\n")[0].splitlines()
        receipt=[l for l in lines if l.startswith("AUDIT ")]
        surfaces=[l for l in lines if re.match(r"^\| (?:[①②③④⑤⑥⑦] |`RELEASE_INCREMENT` )",l)]
        if not receipt or len(surfaces)<7:
            sys.exit("incomplete signed audit")
        result=[]
        for cid in reviewed:
            matches=[l for l in lines if l.startswith("| `"+cid+"` |")]
            if len(matches)!=1:
                sys.exit("ambiguous audit row "+cid)
            cols=matches[0].split("|")
            if len(cols)!=9:
                sys.exit("wrong audit columns")
            result.append([c.strip().strip("`") for c in cols[3:7]])
        return result,receipt,surfaces,signed_handoff_rows(text)
    if records(release)!=records(final):
        sys.exit("audit changed after release")


audit_doc=":docs/plan/plan-20261212-kubernetes-readiness.md"
retain_signed_audits(libra_text("show","--no-pager",verified_sha+audit_doc),
                     libra_text("show","--no-pager",audit_doc),['KUI-28', 'KUI-39', 'KUI-40', 'KUI-38', 'KUI-12'])
print("KUI14_EVIDENCE_OK")
PY
```
- [ ] 绑定 `MEGAUI_VERIFIED_SHA` 校验暂存索引 `:docs/plan/plan-20261212-kubernetes-readiness.md` 的 `## 兼容与文档收口` 原文条款与 4 条复选框顺序/状态（`MEGAUI_VERIFIED_SHA` 原文全 `[ ]`，暂存前 3 项已勾选为 `[x]`/`[X]`、第 4 项保持 `[ ]` 且文本与顺序一致）：

```bash
set -euo pipefail
python3 - <<'PY'
import os, re, subprocess, sys

ver_sha = os.environ.get("MEGAUI_VERIFIED_SHA", "").strip()
if re.fullmatch(r"[0-9a-f]{40}", ver_sha) is None or ver_sha == "0" * 40:
    sys.exit(f"MEGAUI_VERIFIED_SHA must be non-null 40-hex commit SHA: {ver_sha!r}")

fence_re = re.compile(r"^[ ]{0,3}(`{3,}|~{3,})(.*)$")
cb_re = re.compile(r"^([ ]{0,3}-[ \t]+)\[( |x|X)\x5d([ \t]+.+)$")

def parse_compat(spec, label):
    src = subprocess.check_output(("libra", "show", "--no-pager", spec), text=True)
    lines = src.splitlines()
    in_fence = False
    fence_ch = ""
    fence_len = 0
    heads = []
    sec = []
    collecting = False
    for i, ln in enumerate(lines):
        if not in_fence:
            mf = fence_re.match(ln)
            if mf and not (mf.group(1)[0] == "`" and "`" in mf.group(2)):
                in_fence = True
                fence_ch = mf.group(1)[0]
                fence_len = len(mf.group(1))
                if collecting:
                    sec.append((True, ln))
                continue
        else:
            if collecting:
                sec.append((True, ln))
            if re.fullmatch(rf"[ ]{{0,3}}{re.escape(fence_ch)}{{{fence_len},}}[ \t]*", ln):
                in_fence = False
                fence_ch = ""
                fence_len = 0
            continue
        if re.fullmatch(r"[ ]{0,3}##[ \t]+兼容与文档收口[ \t]*", ln):
            heads.append(i)
            collecting = True
            continue
        if collecting and (re.match(r"^[ ]{0,3}##[ \t]+", ln) or re.fullmatch(r"[ ]{0,3}---[ \t]*", ln)):
            collecting = False
        if collecting:
            sec.append((False, ln))
    if len(heads) != 1:
        sys.exit(f"{label} invalid 兼容与文档收口 heading count: {len(heads)}")
    states = []
    canon = []
    for fenced, ln in sec:
        if fenced:
            canon.append("FX:" + ln)
            continue
        m = cb_re.fullmatch(ln)
        if m:
            states.append(m.group(2))
            canon.append(f"CB:{m.group(1)}\x00{m.group(3)}")
        else:
            canon.append("TX:" + ln)
    if len(states) != 4:
        sys.exit(f"{label} expected 4 checkboxes in 兼容与文档收口, got {len(states)}: {states}")
    return states, canon

pinned_states, pinned_canon = parse_compat(ver_sha + ":docs/plan/plan-20261212-kubernetes-readiness.md", "pinned verified")
staged_states, staged_canon = parse_compat(":docs/plan/plan-20261212-kubernetes-readiness.md", "staged plan")
if pinned_states != [" ", " ", " ", " "]:
    sys.exit(f"pinned verified 兼容与文档收口 must remain all unchecked before KUI-14: {pinned_states}")
if staged_canon != pinned_canon:
    sys.exit("staged 兼容与文档收口 clause text or order diverged from pinned verified plan")
if any(s not in ("x", "X") for s in staged_states[:3]) or staged_states[3] != " ":
    sys.exit(f"兼容与文档收口 closing state invalid (expected x,x,x,' '): {staged_states}")
print("KUI14_COMPAT_CLOSURE_OK")
PY
```

- [ ] 核对 mega2 标注 tag 的实际解引用与质量门记录一致。

```bash
set -euo pipefail
repo=gitmono-dev/mega2
tag=$(gh api "repos/$repo/git/ref/tags/v0.45.13" --jq 'select(.object.type=="tag")|.object.sha')
[[ "$tag" =~ ^[a-f0-9]{40}$ ]]
sha=$(gh api "repos/$repo/git/tags/$tag" --jq 'select(.tag=="v0.45.13" and .object.type=="commit")|.object.sha')
[[ "$sha" =~ ^[a-f0-9]{40}$ ]]
test "$sha" = "${MEGA2_RELEASE_SHA:?}"
```

- [ ] 核对 megaui 标注 tag 的实际解引用与质量门记录一致。

```bash
set -euo pipefail
repo=gitmono-dev/megaui
tag=$(gh api "repos/$repo/git/ref/tags/v0.45.13" --jq 'select(.object.type=="tag")|.object.sha')
[[ "$tag" =~ ^[a-f0-9]{40}$ ]]
sha=$(gh api "repos/$repo/git/tags/$tag" --jq 'select(.tag=="v0.45.13" and .object.type=="commit")|.object.sha')
[[ "$sha" =~ ^[a-f0-9]{40}$ ]]
test "$sha" = "${MEGAUI_VERIFIED_SHA:?}"
```

**Inherited ER-04 / ER-07 Gates (logged in 实施证据汇总，不计入 VER 数）：**
- `libra log -1 --pretty=raw HEAD --no-pager`（核验 `gpgsig` 与 `Signed-off-by`）
- `libra push origin main --no-pager`（推送终态纯文档收口提交）
- `pnpm turbo run typecheck`
- `pnpm turbo run lint`
- `pnpm turbo run build`
- `CI=true pnpm vitest run --reporter=verbose`（CMD-05）
- `bash scripts/check-docs-links.sh`
- `bash scripts/check-env-comments.sh`
- `bash scripts/check-public-assets.sh`
- `bash scripts/check-brand-residue.sh`
- `bash scripts/check-env-placeholders.sh env.example .env.test.example`
- `bash scripts/check-secret-keys.sh`（默认 surfaces）

**Dependencies:** `KUI-13`、`DEP-KUI-03`

**Deliverables:** `docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`、`docs/plan/plan-long.md`（终态实证闭环）

**Implementation write set:** `docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`、`docs/plan/plan-long.md`

**Release write set:** `N/A`（组外终态仅证据收口 `release` 卡不触及版本面）

**Files likely touched:** docs/plan/plan-20261212-kubernetes-readiness.md, docs/plan/plan-status.md, docs/plan/README.md, docs/plan/plan-long.md

**Docs and compatibility impact:** 仅完成终态证据归档与全仓计划索引收口。

**Rollback mode:** `forward-only`

**Migration and rollback:** 推送后若发现笔误，仅以纯文档勘误前滚修正，严禁新增版本号或改写既有发布证据。

**Security and privacy:** 再次复核全计划与证据区域不含任何邮箱密匙、测试库密码或私有主机路径（`ER-11`）。

**Performance budget:** `N/A`（纯文档与证据核验）。

**Estimated scope:** `S`（0 个生产落点，0 个生产文件；纯终态收口推送）

**Version increment:** `N/A`

**Release boundary:** `independent`（组外终止链末端仅证据收口 `release` 卡）

**Full-suite trigger:** `T-2: Task type = release（按 ER-13 终止门规范执行全量复核）`

**C/D coverage from:** `self`

**Granularity:** `type=release; axis=组外终态仅证据收口、镜像核验与状态闭合; recovery=forward-only; complete=yes; self-contained=yes; AC=12/12; VER=11/12; landing=0; prod-files=0; scope=S; deps=KUI-13,DEP-KUI-03; writeset=序列化于 KUI-13; release=independent; split-from=N/A; exception=N/A`

---

## 测试矩阵

KUI-39 复现并修复缺失文档 500，覆盖准入、拒绝和异常传播。KUI-40 全量测试并从签名快照重建，以新目录验证三镜像、提交链与封签。

KUI-38 独立审计数据库、服务生命周期、运行时与重放，保留逐项证据。KUI-12 核验真实 E2E 和最终版本，KUI-13 复核完整签名。

> 强制执行规范：全部 Vitest 验收命令均须带 `--reporter=verbose` 且多目标运行时确认全部列出测试文件均真实执行（`0 failed, 0 skipped`）；涉及 Docker PG / 迁移 / BFF 契约测试必须前置 `CI=true`，禁止因缺失 `DATABASE_URL` 或 Docker daemon 静默跳过（`vitest.config.ts` 已强制 `passWithNoTests=false`）。

| 类别 | 覆盖目标与关键场景 | 精确测试命令（实操可直接执行） |
|---|---|---|
| 仓库守卫与 CI 契约 | 嵌套 `.env*` 上下文排除、样本保留、`docker.yml` 移除环回参数与三镜像 `megaui-manifest-digests.txt` / `imagetools` 检验 | `pnpm vitest run tests/guards/dockerignore-env.test.ts tests/guards/docker-workflow-contract.test.ts tests/guards/human-session-plugins.test.ts --reporter=verbose` |
| 数据库迁移与角色隔离 | 两个完整 `migrate-locked.ts` 进程与 `KUI-30`/`KUI-34` 单条 `AS MATERIALIZED` PG 快照 SQL 实测（`KUI-30` 7 AC / 8 VER：EXIT/OOM/迁移计数/互异容器/区间重叠/`distinct_wait_pids >= 2`；`KUI-34` 7 AC / 8 VER：互异 `application_name` + `pg_blocking_pids` + `distinct_wait_pids >= 2`、PG17 tmpfs 零匿名卷与直驱真实 `VER1` 的 `VER8` 预删负控）；`0038 -> 0039 -> 0040 -> 0041 -> 0042 -> 0043 -> 0044` 各卡升级/重跑/中断恢复与逐卡表清单；三表非 owner CRUD、两个真实 schema suite | `CI=true pnpm vitest run packages/database/src/migrate-locked.integration.test.ts packages/database/src/migrate.test.ts packages/database/src/role-scope.test.ts packages/database/src/client.test.ts packages/database/src/schema/auth/schema.test.ts packages/database/src/schema/mega/schema.test.ts packages/database/src/exports.test.ts --reporter=verbose` |
| Collab / Next 容器与探针生命周期 | Collab 生产拒用 `MEGA_COLLAB_DEV_ALLOW_AUTHENTICATED=1`、`/readyz`、`SIGTERM` 双信号；真实 `megaui-db-init` / `megaui-collab` Docker 实测（UID `1001`、Corepack、`tsx`、严格 curl 超时、silent/302 负控制、独立 `SIGTERM` 谓词）；先 standalone build 后 `/api/livez` `200` vs `/api/health` `503` 及探针卡 `instrumentation.ts` 零变动，KUI-36 复验停机 | `pnpm vitest run apps/web/tests/unit/health-route.test.ts apps/collab-server/src/k8s-lifecycle.test.ts apps/collab-server/src/feishu-mode.test.ts apps/collab-server/src/server.integration.test.ts apps/collab-server/src/internal-api.test.ts --reporter=verbose`；`CI=true pnpm vitest run apps/web/tests/contract/standalone-shutdown.spec.ts apps/web/tests/contract/feishu-login-shutdown.spec.ts --reporter=verbose`（先 `pnpm turbo run build --filter=@megaui/web`） |
| 认证、共享状态与 `OP-01` 邮件 | Better Auth 双实例 `429`、飞书输入顺序与密钥校验；`user.id` 外键 PG presence（含双 provider 共享/单解绑保留/删用户级联）；懒加载与脱敏 `503`；核心状态机、严格 UTC/skew `400`/`422` 与 bounded TTL；completed send 后无 header fresh send、pre-dispatch `failed` expiry/清理、blocked 行 TTL 后持续零调用；SMTP 对账 | `CI=true pnpm vitest run packages/auth/src/create-auth.rate-limit.integration.test.ts packages/auth/src/feishu-login/request.test.ts packages/auth/src/feishu-login/key-check.test.ts apps/web/tests/contract/presence-pg.spec.ts apps/web/tests/contract/notifications-email-pg.spec.ts apps/web/tests/contract/email-reconciliation-startup.spec.ts apps/web/tests/contract/mega-agg.spec.ts --reporter=verbose`；`pnpm vitest run apps/web/tests/unit/livez-route.test.ts apps/web/tests/unit/users-presence-post.test.ts apps/web/tests/unit/presence-panel.test.tsx apps/web/tests/unit/idempotency-store.test.ts apps/web/tests/unit/notifications-email.test.ts apps/web/tests/unit/email-runtime.test.ts apps/web/tests/unit/email-runtime-provider.test.ts packages/email/src/providers/resend.test.ts packages/email/src/providers/smtp.test.ts packages/email/src/email-sender.test.ts --reporter=verbose` |
| 全量与静态安全门（`CMD-01..05`） | `typecheck`、`lint`、`build`、全量 Vitest、环境/密钥/链接守卫。ER-13 的隔离 PG 模板仅作描述性说明；`createIsolatedPostgres` 忽略 `DATABASE_URL`，执行命令不设置该占位变量 | `pnpm turbo run typecheck && pnpm turbo run lint && pnpm turbo run build`；`CI=true pnpm vitest run --reporter=verbose`；`bash scripts/check-docs-links.sh`、`bash scripts/check-secret-keys.sh`、`bash scripts/check-env-placeholders.sh env.example .env.test.example`、`bash scripts/check-env-comments.sh`、`bash scripts/check-brand-residue.sh`、`bash scripts/check-public-assets.sh` |

---

## 追溯表

| 任务 | GAP 映射 | 关键文件落点 | 同步文档 / 账本 | 专属验证（不含全局继承门） |
|---|---|---|---|---|
| `KUI-01` | `GAP-KUI-01` | `.dockerignore`, `tests/guards/dockerignore-env.test.ts` | `docs/plan/*` | `dockerignore-env.test.ts`, `env-sample.test.ts`, 上下文层实测 |
| `KUI-02` | `GAP-KUI-02` | `.github/workflows/docker.yml`, `tests/guards/docker-workflow-contract.test.ts` `(new)` | `docs/configuration.md`、`README.zh.md`、`README.md` | `docker-workflow-contract.test.ts`, 三分支 `rg` |
| `KUI-15` | `GAP-KUI-02` | `.github/workflows/docker.yml` | `docs/plan/*` | `U7-01` 多行 Python Metadata 生成与 Digest/Imagetools 检查 |
| `KUI-29` | `GAP-KUI-02` | `.github/workflows/docker.yml` | `docs/configuration.md` | `actions/upload-artifact@v4` 四属性校验与 `@sha256:` 文档同步 |
| `KUI-25` | `GAP-KUI-02` | `tests/guards/docker-workflow-contract.test.ts` | `docs/plan/*` | `docker-workflow-contract.test.ts`（6 项正负控用例） |
| `KUI-03` | `GAP-KUI-03` | `packages/database/src/migrate-locked.ts` `(new)`, `packages/database/package.json` | `packages/database/README.md`, `env.example`, `docs/configuration.md` | `migrate-locked.integration.test.ts`, `migrate.test.ts`, `exports.test.ts`, `U7-01` 多行 Python |
| `KUI-16` | `GAP-KUI-03` | `apps/web/Dockerfile` | `docs/configuration.md`, `docs/implementation/document-page-features.md` | `db-init` 真构建、`id 1001`、离线 `drizzle-kit --version`、`U8-03` 不可达 DSN 负控 |
| `KUI-30` | `GAP-KUI-03` | `docs/plan/*`（单次共享冷库观测） | `docs/plan/*` | 单条 `AS MATERIALIZED` 快照 `distinct_wait_pids >= 2`、退出码、OOM、迁移计数、互异容器与时间重叠（7 AC / 8 VER） |
| `KUI-34` | `GAP-KUI-03` | `docs/plan/*`（锁归属与卫生夹具） | `docs/plan/*` | 单条 `AS MATERIALIZED` 快照 `APP_A`/`APP_B` + `objsubid=2` + `pg_blocking_pids` + `distinct_wait_pids >= 2`、PG17 tmpfs 零卷、直驱 `VER1` 的预删 `VER8` 负控与清理后发布（7 AC / 8 VER） |
| `KUI-04` | `GAP-KUI-04` | `apps/collab-server/src/{server,internal-api,index}.ts`, `k8s-lifecycle.test.ts` `(new)` | `docs/configuration.md` | `k8s-lifecycle.test.ts`, `feishu-mode.test.ts`, `server.integration.test.ts`, `internal-api.test.ts` |
| `KUI-05` | `GAP-KUI-05` | `apps/collab-server/package.json`, `pnpm-lock.yaml` | `docs/plan/*` | frozen install、依赖分类断言、`tsx`/`@megaui/core` 解析 |
| `KUI-18` | `GAP-KUI-05` | `apps/collab-server/Dockerfile` | `docs/plan/*` | UID、tsconfig、严格 HTTP 探针、`$LOGS` 捕获判错（`U8-P2-1`）、silent/302 负控 |
| `KUI-20` | `GAP-KUI-05` | `apps/collab-server/Dockerfile` | `docs/configuration.md` | direct Node Cmd、独立 `SIGTERM` 谓词、`SIGKILL` 负控制 |
| `KUI-06` | `GAP-KUI-06` | `apps/web/app/api/livez/route.ts` `(new)`, `middlewares/auth.ts`, `livez-route.test.ts` `(new)` | `docs/configuration.md` | `livez-route.test.ts`, 三分支 `rg` 零库依赖, `instrumentation.ts` diff |
| `KUI-37` | `GAP-KUI-06` | `apps/web/app/api/health/route.ts`、`apps/web/tests/unit/health-route.test.ts` `(new)` | `docs/configuration.md`、`README.md`、`README.zh.md` | `health-route.test.ts` |
| `KUI-32` | `GAP-KUI-06` | `apps/web/tests/contract/standalone-shutdown.spec.ts` `(new)` | `docs/configuration.md` | `turbo build --filter=@megaui/web`、`standalone-shutdown.spec.ts`、`feishu-login-shutdown.spec.ts` |
| `KUI-07` | `GAP-KUI-07` | `packages/database/drizzle/0039_*`, `schema/auth/{auth,index}.ts`, `exports.test.ts`, `migrate.test.ts` | `docs/plan/*` | `rateLimit`、`0039`、`rate_limit` 清单 |
| `KUI-21` | `GAP-KUI-07` | `packages/database/drizzle/0040_*`, `schema/mega/*`, `migrate.test.ts` | `docs/plan/*` | `userPresence`（`user_id` PK/`user.id` FK/`ON DELETE CASCADE`）与索引、`0040`、`user_presence` 清单 |
| `KUI-22` | `GAP-KUI-07` | `packages/database/drizzle/0041_*`, `schema/mega/*`, `migrate.test.ts` | `docs/plan/*` | `idempotency_key` PK、`state`、`0041`、`internal_email_idempotency` 清单 |
| `KUI-31` | `GAP-KUI-07` | `packages/database/drizzle/0042_*`, `schema/mega/*`, `migrate.test.ts` | `docs/plan/*` | `request_fingerprint`/`provider`/`attempt_count` 与 `0042` 升级/重跑/恢复 |
| `KUI-26` | `GAP-KUI-07` | `packages/database/drizzle/0043_*`, `schema/mega/*`, `migrate.test.ts` | `docs/plan/*` | `owner_id`/`lease_expires_at`/`created_at NOT NULL DEFAULT now()` 与 `0043` 升级/重跑/恢复 |
| `KUI-24` | `GAP-KUI-07` | `packages/database/drizzle/0044_*`, `schema/mega/*`, `migrate.test.ts` | `docs/plan/*` | 可空 `first_submitted_at`/`expires_at`、partial sweep index 与 `0044` 升级/重跑/恢复 |
| `KUI-19` | `GAP-KUI-07` | `packages/database/src/role-scope.ts` | `docs/configuration.md`, `docs/implementation/feishu-login.md` | role-scope、`0039..0044` 三表非 owner CRUD、授权文档 |
| `KUI-08` | `GAP-KUI-08` | `packages/auth/src/create-auth.ts`, `create-auth.rate-limit.integration.test.ts` `(new)`, `packages/auth/src/feishu-login/request.test.ts` | `packages/auth/README.md`, `docs/configuration.md` | `create-auth.rate-limit.integration.test.ts`, `create-auth.test.ts`, `human-session-plugins.test.ts`, `feishu-login/request.test.ts`, `feishu-login/key-check.test.ts` |
| `KUI-09` | `GAP-KUI-09` | `apps/web/lib/presence/store.ts`, `apps/web/tests/contract/presence-pg.spec.ts` `(new)` | `docs/plan/*` | `presence-pg.spec.ts` `(new)`（4 枚新异步 PG 导出，暂留旧同步导出保 `tsc` 绿，`U9-P1-1`）、`rg` 导出函数 |
| `KUI-27` | `GAP-KUI-09` | `apps/web/lib/adapter/handlers/users.ts`, `apps/web/tests/unit/presence-panel.test.tsx` | `docs/plan/*` | `presence-panel.test.tsx`, `workspace-self-display.test.tsx`, `doc-writer-self-name.test.tsx` |
| `KUI-33` | `GAP-KUI-09` | `apps/web/lib/adapter/handlers/users.ts`, `apps/web/lib/presence/store.ts`, `users-presence-post.test.ts` `(new)` | `docs/plan/*` | `users-presence-post.test.ts`（`await upsertUserPresence`/`deleteUserPresence` 延迟/拒绝）, `presence-pg.spec.ts`, 三分支 `rg` 清零旧同步导出 |
| `KUI-10` | `GAP-KUI-10` | `apps/web/lib/internal/notifications-email.ts`, `mega-agg.spec.ts` | `docs/configuration.md` | `mega-agg.spec.ts`, `notifications-email.test.ts`, `email-runtime*.test.ts`, 无邮件 env `next build` |
| `KUI-11` | `GAP-KUI-11` | `idempotency-store.ts`, `notifications-email.ts`, `notifications-email-pg.spec.ts` `(new)` | `docs/configuration.md` | 核心状态机、指纹/provider 过期认领、owner fence、`attempt_count` 递增 |
| `KUI-23` | `GAP-KUI-11` | `idempotency-store.ts`, `notifications-email.ts`, `notifications-email-pg.spec.ts` | `env.example`, `docs/configuration.md` | `X-First-Attempt-At`（`400`/`422` 零调用）、`COALESCE` 过期、有界 TTL 清理 |
| `KUI-17` | `GAP-KUI-11` | `packages/email/src/{types,providers/resend}.ts`, `idempotency-store.ts`, `notifications-email.ts`, `notifications-email.test.ts`, `apps/web/tests/contract/notifications-email-pg.spec.ts` | `docs/configuration.md` | 生产 sender 接管重发幂等头、`first_submitted_at` 单次不可变写入、旧 owner `0 rows` 隔离 |
| `KUI-35` | `GAP-KUI-11` | `idempotency-store.ts`、`notifications-email.ts`、`packages/email/src/types.ts`、`packages/email/src/providers/smtp.ts` | `docs/configuration.md`、`plan-long.md` | 23h、SMTP 与重放边界 |
| `KUI-36` | `GAP-KUI-11` | `apps/web/instrumentation.ts`、`apps/web/lib/internal/idempotency-store.ts`、`apps/web/tests/contract/notifications-email-pg.spec.ts`、`apps/web/tests/unit/notifications-email.test.ts` | `docs/configuration.md` | 邮件超窗对账的有界轮转 |
| `KUI-28` | `DEP-KUI-05`（历史） | `docs/plan/*` | 三份计划账本 | 旧候选交接，已释放 |
| `KUI-39` | `FIX-KUI-01` | `apps/web/app/api/internal/collab/access/route.ts` | `docs/configuration.md` | `apps/web/tests/unit/collab-internal-access.test.ts` |
| `KUI-40` | `DEP-KUI-05` | `docs/plan/*` | 三份计划账本 | 修复后候选归档与签名链 |
| `KUI-38` | 迁移、运行期状态与产品邮件兼容审计 | 计划与文档 | `docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/README.md`、`docs/plan/plan-status.md` | 迁移、运行期状态与产品邮件兼容审计，见卡内逐项证据 |
| `KUI-12` | `发版前兼容审计 + DEP-KUI-05 + DEP-KUI-04` | `docs/plan/plan-20261212-kubernetes-readiness.md`（零代码） | `plan-status.md`, `README.md` | 直读暂存索引、`--!?>`/表行 `<!--` 禁令 `strip_unfenced_html_comments`+首尾 `\|` 唯一四子表（`X16-06`..`X18-02`）、封闭 `;` 结构化 VER/ER-05/`check_er06_cd_cell`（入口先 `NFKC`/全角斜杠归一化、阻全角/中文 N/A、`<100%` 百分比、`0 tests run` 与词数/链式比率、`X18-04`/`X18-P2-1`/`N-4`）、semver 掩码前先检原始 `.sql`/`migrations=` 与清理死分支、证据尾唯一性+锚定 `SURFACE_PILLARS["⑥"]`、36 笔线性链+精确 3 文件后置提交 `set(ptouched)==docs_set`（`U17-01`）+统一 `load_and_verify_dep_krd_05_handoff`（禁 `<template>`、唯一 `### 任务卡推进证据表` 7 列表头/反引号 ID/无 `FAIL` 前序与 `KRD-36` 肯定式证据、`X18-03`）、`RELEASE_INCREMENT=patch`（零 `assert`） |
| `KUI-13` | `DEP-KUI-02` 协调发布开启 | `docs/plan/{plan-20261212-kubernetes-readiness,plan-status,README}.md` | `plan-status.md`, `README.md` | 38 张成员标 `locally-accepted`、六段单射投影/`bind_receipt_and_override`/容器感知 `collect_ref_defs`（列表/引用/续行与 4 空格缩进/围栏隔离）+HTML5 `--!?>`/跨 `\|` 表与 `~~~`/缩进代码块保留+`CONFUSABLES`/`_JOIN`+`normalize_report_lines`/`normalize_report_doc`+`verify_review_log` 锁定 `Scope == frozen v0.77`+合计 `P2`+`<owner>` ASCII+`ACTIVE_REVIEW_ROUND="R77"`+扩 `REV_CONFLICT_RE`（`X17-01`..`X18-02`/`X17-P2-1`/`N-1`..`N-2`）、`MEGAUI_PULL_POLICY`+精确 3 文件 `set(p_touched)==DOCS`（`U17-01`）+升级 `verify_mega2_producer_history`（`X18-03`）、唯一 run/attempt `quality success` |
| `KUI-14` | `REL-KUI-01` 终态收口 | `docs/plan/{plan-20261212-kubernetes-readiness,plan-status,README,plan-long}.md` | 全计划与账本闭环 | 不可变版本、单次 `runs`+8/4 jobs（3x2）、artifacts、暂存 40 卡头一致+`--!?>`/表行 `<!--` 禁令 `strip_unfenced_html_comments`+首尾 `\|` 单 7 列表+39 前序与终态行封闭 VER/ER-05/`check_er06_cd_cell`（先 `NFKC`/全角斜杠归一化、阻全角/中文 N/A、`<100%`、`0 tests run` 与词数/链式比率、16 项无文档 `N/A`、`remote-pending` 例外、`X18-02`/`04`/`X18-P2-1`/`N-4`）+`PLAN_BASE..MEGAUI_VERIFIED_SHA` 非零互异签名与末尾 `Signed-off-by`（`VER8`）、绑定 `MEGAUI_VERIFIED_SHA` 兼容条款收口（`VER9`）、第 40 卡观察、scoped ER-11（零 `assert`） |
---

## 里程碑验收与回滚

| 里程碑 | 完成判定条件 | 证据记录 | 回滚 / 前滚策略 |
|---|---|---|---|
| `M0`（R77 双审与两次独立落地） | R77 双审 `PASS`（0 P0 / 0 P1，按 `## Review log` 引言活动轮模板精确记录 `frozen v0.77 (mega2 + megaui + 5 ledgers)`、report 合计 `P2` 与三条 64-hex SHA，并绑定预批注双仓 `reviewed_plan_blob_sha256`、暂存索引、六段单射 `canonicalize_protected_plan` 与仓外完整双仓嵌套收据/全声明互异双报告）；Commit 1 精确 3 文件计划落地与 Commit 2 独立 `plan-long.md` 均入库，两棵树链接检查全绿 | `Review log`、仓外全声明互异报告/完整收据、两笔提交 SHA、各自链接结果 | 按审稿意见修订文档 |
| `M1`（容器/构建/探针代码就绪） | `KUI-01,02,15,29,25,03,16,30,34,04,05,18,20,06,37,32` 在不推送窗口完成本地验收，覆盖隔离 context、artifact 上传、双并发冷库+身份归属、严格 HTTP、standalone 与真实 PID 1 退出 | 16 笔局部提交 SHA 与容器日志 | 推送前按依赖逆序本地 `revert` |
| `M2`（共享 PG 状态与 `OP-01` 闭环） | `KUI-07,KUI-21,KUI-22,KUI-31,KUI-26,KUI-24,KUI-19,KUI-08,KUI-09,KUI-27,KUI-33,KUI-10,KUI-11,KUI-23,KUI-17,KUI-35,KUI-36,KUI-28,KUI-39,KUI-40` 完成隔离 PG 验证；`DEP-KUI-05` 提供冻结 SHA 与三个 OCI 标签候选 image ID | 18 笔局部提交 SHA、DML/异步写库/重放边界证据、36 卡候选交接记录 | 本地 fixture 可重建；入 `main` 后只前滚 |
| `M3`（审计与协调发布开启） | `DEP-KUI-04`（`KRD-36` + `DEP_KRD_05_HANDOFF_FILE`）就绪；`KUI-38` 核验②至⑤，`KUI-12` 确认 `patch`（无重复键且续验 `DEP-KUI-05`/`DEP-KRD-05`）；`KUI-13` 记 38 张成员 `locally-accepted` 复核双交接连续性并推送取得 `quality success` | `MEGAUI_VERIFIED_SHA`、run ID/attempt、7 表面表、`DEP_KRD_05_HANDOFF_SHA256` | `ci.yml` 失败按 `ER-10` 前滚 |
| `M4`（跨仓发布核验与终态闭合） | `KRD-17` 完成发布；`KUI-14` 单 `runs` 查询核验 8/4 jobs（3x2）、attempt/metadata artifacts、39 前序非零互异签名 SHA 并闭合前序卡，第 40 张卡在下一工作日观察后闭合 | `MEGA2_RELEASE_SHA`、双仓 Release、run/attempt、4 digests、自身 quality 观察 | 版本不可变；文档笔误 `forward-only` |

### 故障恢复矩阵

| 故障点 | 允许保留状态 | 恢复动作 | 禁止操作 |
|---|---|---|---|
| `KUI-01..12,15..40` 本地卡（含 KUI-38）验证或 review 失败 | 仅在本地仓未推 `origin/main` 的提交 | 修正或单提交 `revert` 后重跑全部适用门 | 跳测、放宽 `CI=true`、提前 `libra push` |
| `KUI-13` 推送后 `ci.yml` / `quality` 失败 | 提交已留在 `origin/main` | 仅同 SHA 的环境故障可重跑；需追加代码时中止本组，按 ER-03/10 重新登记修复与原卡关系，重审新链、重建候选镜像、重做联调和验收 | `--force` 强推或绕过绿灯交接 `../mega2` `KRD-17` |
| `../mega2` `KRD-17` 推 tag 期间 120s 对端延迟失败 | 另一仓绿灯 HEAD tag 已存在 | 补推对端同指向 tag 并 rerun 失败 `docker.yml` `release-gate` | 移动、删除、重写历史 tag |
| `docker.yml` 揭露已发 `v${NEXT_PATCH}` 存在真实故障 | `v${NEXT_PATCH}` tag 保持不可变事实 | 本次授权终止。须另获书面授权、重审新修复链、重建候选和联调证据后按 ER-10 前滚新版本 | 将失败或跳过标为 `EX-*` D 延期（唯一版 tag 禁延期） |

---

## 风险登记

| 风险 | 影响 | 缓解策略 | 关联卡 |
|---|---|---|---|
| `../mega2` 三套 Compose 在未同步对齐前直接拉取新版 `megaui-collab` 启动即因 `MEGA_COLLAB_DEV_ALLOW_AUTHENTICATED=1` 崩溃 | 高：官方联调栈/Compose 栈不可用 | 跨仓增设对称前置 `DEP-KUI-04` ↔ `DEP-KRD-05`，阻塞 `KUI-12` 与 `KUI-13` 至 `../mega2` `KRD-19`/`44`/`28`/`45`/`48`/`35`/`30`/`36` 完成并由 `VER6` 原子封签 `DEP_KRD_05_HANDOFF_FILE`，同时在 `KUI-12` 表面 ①/③ 显式审计 | `KUI-02`, `KUI-04`, `KUI-12`, `KUI-13` |
| 邮件对账积压导致过期请求长期处于待处理 | 高 | 有界轮转与并发清理回归 | `KUI-36` |
| `user_presence.user_id` 外键错指向 `account.id` 或 `handlePresencePost` 未 `await` 在线状态写库 | 极高：心跳报错或吞错假成功 | `U6-01` 修正为 `user.id` FK、`KUI-09` 新增异步 PG API、`KUI-27` 切换读取、`KUI-33` 加上 `await upsertUserPresence`/`await deleteUserPresence` 并清除旧同步 `Map`（`U9-P1-1`） | `KUI-21`, `KUI-09`, `KUI-27`, `KUI-33` |
| 生产运行角色未被授予 `0039..0044` 三张新表的 DML 权限导致 Better Auth `rateLimit` 阻塞登录 | 极高：生产认证与通知全面 `500` | `KUI-19` 规范最小 DML `GRANT` + `ALTER DEFAULT PRIVILEGES` 并以真 non-owner DML 角色在隔离 PG 实际跑通全表 CRUD | `KUI-19`, `KUI-08` |
| Pod 崩溃遗留 `in_progress`、旧 owner 回写或客户端伪造/畸形首试时间导致重复投递 | 高：通知卡死、误标记或超窗重发 | `KUI-11` 提供原子状态机；`KUI-23` 提供严格 `Z` UTC/skew 与有界 TTL 校验；`KUI-17`/`35` 绑定首次提交时间、`>= 23h` 阻断零调用与 SMTP 对账 | `KUI-11`, `KUI-23`, `KUI-17`, `KUI-35` |
| `db-init` 在 UID `1001` 下调用 `pnpm exec drizzle-kit` 触发写入 `/root` 失败；`collab-server` 裁剪丢失 `tsx` | 高：InitContainer 或 Collab Pod 起不来 | `KUI-16`/`KUI-30`/`KUI-34` 预设可读 `COREPACK_HOME`、并发冷库运行与互异 `application_name` + `pg_blocking_pids` 阻断归属/PG17 tmpfs/清理后发布；`KUI-05` 升 `tsx` 进 `dependencies`，`KUI-18` 固定 `TSX_TSCONFIG_PATH`，`KUI-20` 验证 direct Node PID 1 | `KUI-05`, `KUI-18`, `KUI-20`, `KUI-16`, `KUI-30`, `KUI-34` |
| 篡改 `apps/web/instrumentation.ts` 或跳过 standalone 重编译导致实测失真 | 中/高：破坏 `FSL-150` 信号契约 | `KUI-06` 以 `libra diff --exit-code` 守卫 `instrumentation.ts` 零变动，`KUI-32` 强制先运行 standalone build、再跑停机实测与 `feishu-login-shutdown.spec.ts` | `KUI-06`, `KUI-37`, `KUI-32` |

---

## 性能与容量摘要

| 路径 / 机制 | 新增开销 | 容量与边界 | 验证方式 |
|---|---|---|---|
| `GET /HEAD /api/livez` | O(1) 纯内存响应，零 PG / Redis 连接 | 响应 `< 1ms` | `livez-route.test.ts`、`standalone-shutdown.spec.ts` |
| `user_presence` 在线列表与开关写入 | `GET /api/mega/users` 单次批量 `SELECT`；`POST /api/mega/presence/*` `await` 单行 PG 写落盘 | 严格 `O(1)` 查询/写入 | `presence-pg.spec.ts`、`presence-panel.test.tsx`、`users-presence-post.test.ts` |
| `rate_limit`（Better Auth `1.7.30`） | Better Auth 1.7.30 常规路径按 key 唯一索引读取后创建或条件递增，争用时允许重读与重试。成功重置窗口另触发 `lastRequest < now - longestObservedWindow` 过期清理，按实际窗口单位换算，单独记录频率与耗时。 | 点查/更新目标各 `< 3ms`，竞争与清理分项测量 | `create-auth.rate-limit.integration.test.ts` |
| `internal_email_idempotency` | 租约认领 + 栅栏更新 + 终态有界批删 | 仅成功与提交前失败有 expiry，取基础截止时间、终态时间加重试窗和 5 分钟、已有有效期的最晚者；blocked 永不自动清理；超龄 header 无 row 也拒绝 | `notifications-email-pg.spec.ts` |
| `migrate-locked.ts` 启动加锁 | maintenance 建库锁与目标库 pinned-client 迁移锁 | 锁等待有界，DDL 等待不受 `lock_timeout` 截断 | 两个完整进程与两个完整容器冷库并发测试 |

---

## 兼容与文档收口

> **勾选时机（`X12-P2-1`）：** 本节位于 `KUI-13` 保护投影 `NORMATIVE_POST_CARDS` 内，`KUI-13` 发布门放行前以下 4 项必须全部保持 `[ ]` 未勾选；各文档更新随对应前序卡落地，本节前 3 项在 `KUI-14` 终态收口提交（`KUI-13` 之后）中勾选，第 4 项于下一工作日确认 `quality = success` 闭合第 40 张卡时随 `## 完成判据` 一并勾选。

- [ ] [`docs/configuration.md`](../configuration.md) 已同步更新：生产 `MEGA_COLLAB_BROWSER_URL`、@sha256 digest 推荐、`db-init` UID `1001`、Collab 生产鉴权边界与 `/readyz`、Web `/api/livez`、`0039..0044` DML 角色最小授权指引、`rateLimit` PG 模式、`OP-01` 懒加载 `EMAIL_PROVIDER`/`EMAIL_DEFAULT_FROM` 与 Resend/SMTP 幂等说明。
- [ ] [`docs/implementation/feishu-login.md`](../implementation/feishu-login.md) 已补充 `0039..0044` 新增三张表非 owner 运行角色 `GC-15` 权限核对条目。
- [ ] [`packages/auth/README.md`](../../packages/auth/README.md) 已更新共享数据库限流说明；[`plan-long.md`](plan-long.md) `OP-01` 生产邮件切片随 `KUI-14` 闭合（保留 L125–L128 完成判据核验一致）。
- [ ] [`plan-status.md`](plan-status.md) 与 [`README.md`](README.md) 已闭合 39 个前序卡并保持 `KUI-14` `in-progress / remote-pending`，快照与 `DEP-KUI-01..05`、`DEFER-KUI-01..03` 已同步；至迟下一工作日观察并记录实际 CI 状态，仅在 `quality = success` 后闭合第 40 张卡，`bash scripts/check-docs-links.sh` 严格退出码 `0`。

---

## 实施证据汇总

KUI-38（2026-12-20 04:09:29 UTC，`CARD_BASE=2f64a8943cf96d12950d2ca87d1d92df5f7adc53`）。以 Libra 0.30.808 在两仓干净树上从两份原始回执分别加载七字段与四锚点，核对 R77 两笔签名 `d008438fbd33c56f345ec718132cc1425a3c5677`、`2f64a8943cf96d12950d2ca87d1d92df5f7adc53`。执行 `bash "$KUI_CHECK" admit` 退出 0，末行为 `KUI-38 entry: OK`。验证 KUI-40 的 36 个成员及三镜像交接摘要 `f50f38a7ad6d4fcb0533c117050bca8d860590b8c16210f4321b562950380466`、KRD-36 新封签及后续签名到 KRD-16 `9e72abd036aff9eeb9731491c2401d44c59a604b`。本卡不改变封签、交接表或版本。按 `PLAN_BASE=c554ad5f0580013973133568e9c1f1170f444a34`、来源签名 S、当前 HEAD 三点核对。逐来源执行 `libra log -1 --pretty=raw "$S"` 检查单父与原 CARD_BASE、签名头、末尾 DCO，`libra diff --name-only "$S" HEAD` 和 `libra show --no-pager "$S:<文件>"` 对照后续变化、原实测和推进行，均退出 0。17 份独立记录逐份执行 `shasum -a 256 "$LOG"`。下列定位命令与实测判定分开记录，重复覆盖的测试不累加为独立用例。

KUI-30、34 的 PostgreSQL 17 冷启动各八项通过。两次均在同一快照见单持锁者、两个等待进程且目标库不存在，两个初始化器退出均为 0，无 OOM，实际与日志均 45 条。KUI-20 已就绪 200 后 TERM 退出 0，用时 1 秒，KILL 对照退出 137。专用容器、网络及本次两枚临时镜像标签已回收。对照 KUI-37 的实际查询与 KUI-32 独立构建记录，区分就绪探测和无库存活。KUI-09 新增数据库函数，KUI-27 批量查询，KUI-33 等待写入，旧内存路径已移除。核对 KUI-10 在认领前按需加载发件配置，缺配置返回脱敏 503，KUI-17 透传 Resend 幂等键，KUI-36 接入对账启动。结合下列 KUI-11、23、35 的真实 PostgreSQL 和供应商测试，SMTP 投递未决时禁止自动重发。

KUI-38 第 01 项（KUI-03）。`libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-03"`。对照 `packages/database/src/migrate-locked.ts:87`、`packages/database/src/migrate-locked.ts:91`（S=`a870900a88b241ec27ec4396f47d8fae4c743a13`）。当前候选重跑 KUI-03 VER1，通过 11 项测试，所列命令均退出 0。维护连接持锁检查库并按需创建。KUI-30/34 本轮各重跑八项，确认为空库，两个初始化器同屏等待，串行完成。

AUDIT KUI-38 01 KUI-03 PASS (exit=0) sha256:31aeb338550e3fbe6715709c934514fdc35d4faa70930e110ad790b517128806

KUI-38 第 02 项（KUI-03）。`libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-03"`。对照 `packages/database/src/migrate-locked.ts:135`、`packages/database/src/migrate-locked.ts:136`（S=`a870900a88b241ec27ec4396f47d8fae4c743a13`）。当前候选重跑 KUI-03 VER1,2，通过 50 项测试，所列命令均退出 0。目标库同一连接持锁执行迁移。PG17 双初始化器均正常退出，账本条数与实际迁移相等，未重复应用。

AUDIT KUI-38 02 KUI-03 PASS (exit=0) sha256:6d37e6af2b5e3f991470a252f8580d2b18bd05c44f84ad4473328da0f11dbdc1

KUI-38 第 03 项（KUI-16）。`libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-16"`。对照 `apps/web/Dockerfile:63`、`apps/web/Dockerfile:66`、`apps/web/Dockerfile:67`（S=`2827d55d03831589711e6187e11e68d88ba392b6`）。新建临时候选重跑 KUI-16 全部 25 项，固定镜像 ID、验证标签后回收。确认 UID 1001、镜像命令、两次正常迁移、不可达管理地址拒绝和旧版 db:migrate 工具可用。

AUDIT KUI-38 03 KUI-16 PASS (exit=0) sha256:b64fb12dd26b985368d58d362c63c40c5d2da4ebc52c99e2b273d9952c73deac

KUI-38 第 04 项（KUI-03）。`libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-03"`。对照 `packages/database/src/migrate-locked.ts:3`、`packages/database/src/migrate-locked.ts:5`、`packages/database/package.json:22`（S=`a870900a88b241ec27ec4396f47d8fae4c743a13`）。当前候选重跑 KUI-03 VER3,4，通过 14 项测试，所列命令均退出 0。直接导入 node:url、pg、drizzle-orm 两个子路径，无本地传递导入和动态加载。外部直接运行依赖仅 pg、drizzle-orm，均已声明。旧脚本和锁定脚本并存。

AUDIT KUI-38 04 KUI-03 PASS (exit=0) sha256:0ec5cb97bc7404505d993c913598e14b0fa32e6e5a42c19c9169e7e67914c675

KUI-38 第 05 项（KUI-04）。`libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-04"`。对照 `apps/collab-server/src/server.ts:94`、`apps/collab-server/src/internal-api.ts:103`（S=`e67264dbc9a45b4e06fcb6f0494390608e5ac891`）。当前候选重跑 KUI-04 VER1,2,3,4，通过 54 项测试，所列命令均退出 0。生产开启开发旁路时拒绝创建服务器，无法借此通过就绪检查。正常监听和排空分别按 200、503 返回。

AUDIT KUI-38 05 KUI-04 PASS (exit=0) sha256:cb52e5e410e2fb836934661d8b0b8680123629f72983b8db1d5df4e24fbfb1a5

KUI-38 第 06 项（KUI-06）。`libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-06"`。对照 `apps/web/app/api/livez/route.ts:6`（S=`50044fe90b17638a758e099af3c691e5c3a85657`）。当前候选重跑 KUI-06 VER1,2,3,4，通过 21 项测试，所列命令均退出 0。GET 与 HEAD 无数据库探测，公开存活路径返回 200。另验静态依赖与当前审计卡 instrumentation.ts 零修改。KUI-36 的对账启动接线按该卡独立核验。

AUDIT KUI-38 06 KUI-06 PASS (exit=0) sha256:fd5c9faf38852f4ae17536fdf09ee4d96aef88798f38df1d3506fa354e099833

KUI-38 第 07 项（KUI-20）。`libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-20"`。对照 `apps/collab-server/Dockerfile:52`、`apps/collab-server/src/index.ts:40`（S=`8176add6aa821e77a186ce9f814a010a49712d92`）。新建临时候选重跑 KUI-20 全部 12 项，固定镜像 ID、验证标签后回收。容器直接启动 Node。TERM 在已就绪后触发销毁，非 OOM、10 秒内正常退出，KILL 对照非零。

AUDIT KUI-38 07 KUI-20 PASS (exit=0) sha256:7a6798aecac1c959868cc74cb631557e15c46aa8079728d00802fc7aef6b2c74

KUI-38 第 08 项（KUI-24）。`libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-24"`。对照 `packages/database/drizzle/meta/_journal.json:282`、`packages/database/drizzle/meta/_journal.json:317`（S=`79dc4339d7b7623c07748ac6f0195f06e0183fb2`）。当前候选重跑 KUI-24 VER1,2,3,4，通过 72 项测试，所列命令均退出 0。从 0038_doc_workspace 基线核对连续六次增量、升级和中断恢复。按 KUI-07、21、22、31、26、24 对照各表与日志。

AUDIT KUI-38 08 KUI-24 PASS (exit=0) sha256:369ae6d0018fc43cecd609240c709909ec33e107b6e79b8fe81fee805de561b0

KUI-38 第 09 项（KUI-08）。`libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-08"`。对照 `packages/auth/src/create-auth.rate-limit.integration.test.ts:165`（S=`d52f77ecd787a620e4047578a13b2491697a4eb6`）。当前候选重跑 KUI-08 VER1,2,3,4,5，通过 93 项测试，所列命令均退出 0。Better Auth 共享 PostgreSQL，第二实例复用限流状态，超过配额的请求返回 429。

AUDIT KUI-38 09 KUI-08 PASS (exit=0) sha256:0da9dc71a0d6d20a4e6e61be17922fad33a9aeb0a85bc3209518744e20ae2de5

KUI-38 第 10 项（KUI-33）。`libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-33"`。对照 `apps/web/lib/adapter/handlers/users.ts:49`、`apps/web/lib/adapter/handlers/users.ts:53`、`apps/web/lib/presence/store.ts:10`（S=`c7c938b96e76de3f3ab9a8760c9900e4419344e7`）。当前候选重跑 KUI-33 VER1,2,3，通过 12 项测试，所列命令均退出 0。先等待 PostgreSQL 在线与离线写入再返回，跨实例读取和用户外键删除通过，旧内存标记未残留。

AUDIT KUI-38 10 KUI-33 PASS (exit=0) sha256:656539bf9c567decd719103e56a5107413ea5ea46b027ea92ce6f4cfac609391

KUI-38 第 11 项（KUI-19）。`libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-19"`。对照 `packages/database/src/migrate.test.ts:448`、`packages/database/src/role-scope.test.ts:298`（S=`19c317eb9774114fda9281011f3479b6acd0622e`）。当前候选重跑 KUI-19 VER1,2,3，通过 116 项测试，所列命令均退出 0。非属主账号能在限流、在线状态、内部邮件三表执行行级读写，额外权限拒绝，另核对授权文档。

AUDIT KUI-38 11 KUI-19 PASS (exit=0) sha256:acffb24a00e723e45e13e4b6853732b6a68e1e5f0dcae99728b80714538258ae

KUI-38 第 12 项（KUI-11）。`libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-11"`。对照 `apps/web/tests/contract/notifications-email-pg.spec.ts:156`、`apps/web/lib/internal/idempotency-store.ts:108`（S=`6f5c40428f71cc601cd020984a4593d7b4f76bec`）。当前候选重跑 KUI-11 VER1,2,3,4，通过 135 项测试，所列命令均退出 0。同指纹成功结果可跨副本与重启复用，活跃租约返回 425，竞争与迟到写入按 owner 判定。

AUDIT KUI-38 12 KUI-11 PASS (exit=0) sha256:0aaa84e170699f4b0ced696c26e18e4e6ac1b02857bb277dda72e920f12aa2d5

KUI-38 第 13 项（KUI-23）。`libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-23"`。对照 `apps/web/lib/internal/notifications-email.ts:291`、`apps/web/lib/internal/notifications-email.ts:179`（S=`5a2def8850c7a8878a72627e9304b90330b5fa72`）。当前候选重跑 KUI-23 VER1,2，通过 87 项测试，所列命令均退出 0。携带的首次尝试时间解析失败或过度超前返回 400，超出重试期拒绝，时间基于数据库。

AUDIT KUI-38 13 KUI-23 PASS (exit=0) sha256:ba608f0d7d2f25d6e8f1d841adcfca17e6267136455ebf07f91f072e94fc2f23

KUI-38 第 14 项（KUI-23）。`libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-23"`。对照 `apps/web/lib/internal/idempotency-store.ts:92`（S=`5a2def8850c7a8878a72627e9304b90330b5fa72`）。当前候选重跑 KUI-23 VER1,3,4，通过 103 项测试，所列命令均退出 0。清理按到期时间有界处理，每批最多 32 行，不误删已提交但结果未决的记录。

AUDIT KUI-38 14 KUI-23 PASS (exit=0) sha256:dcbd8ee881002b32398dd270dc4a7bedca35618a5b26387043d7bb7100f0d71d

KUI-38 第 15 项（KUI-35）。`libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-35"`。对照 `apps/web/lib/internal/idempotency-store.ts:80`、`apps/web/tests/contract/notifications-email-pg.spec.ts:504`（S=`82a230783d308fbaaf7537f3a271929bfca6d40a`）。当前候选重跑 KUI-35 VER1,3，通过 63 项测试，所列命令均退出 0。Resend 首次提交达到 23 小时边界时停止自动重放，含正负一毫秒。另核 SMTP 明确拒绝与无法确定投递结果的分支。

AUDIT KUI-38 15 KUI-35 PASS (exit=0) sha256:ad7fdfe01ece4a5855c545ebfcb4cb394d5021fd08380e66e62fae8616afab48

KUI-38 第 16 项（KUI-35）。`libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-35"`。对照 `apps/web/lib/internal/notifications-email.ts:139`、`apps/web/tests/contract/notifications-email-pg.spec.ts:513`（S=`82a230783d308fbaaf7537f3a271929bfca6d40a`）。当前候选重跑 KUI-35 VER1,2，通过 87 项测试，所列命令均退出 0。同指纹阻断后分别核实 HTTP 409 和不重复发送。

AUDIT KUI-38 16 KUI-35 PASS (exit=0) sha256:b52b433fae682089ca19348ed297a0fcd9777e2855104736e1da302f0b105a78

KUI-38 第 17 项（KUI-35）。`libra show --no-pager HEAD:docs/plan/plan-20261212-kubernetes-readiness.md | rg -F "KUI-35"`。对照 `apps/web/tests/contract/notifications-email-pg.spec.ts:223`、`apps/web/lib/internal/idempotency-store.ts:65`（S=`82a230783d308fbaaf7537f3a271929bfca6d40a`）。当前候选重跑 KUI-35 VER1,4，通过 96 项测试，所列命令均退出 0。响应体错误码为 blocked_reconciliation，同指纹后续请求仍阻断。核对默认发件人、懒加载、脱敏失败与重试合约。

AUDIT KUI-38 17 KUI-35 PASS (exit=0) sha256:0b4a86de27231a94f1d50b17f76b5d34918924920a80aac258d0f49c0ccce81e

T-5 继承门均退出 0。`pnpm turbo run typecheck` 通过 12/12，缓存命中 12。`pnpm turbo run lint` 通过 13/13，缓存命中 0。`pnpm turbo run build` 通过 12/12，缓存命中 12。`CI=true pnpm vitest run --reporter=verbose` 使用独立 PostgreSQL 16、单 worker，468 个文件 4139 项通过，原有 4 个文件 6 项跳过，失败 0，完整输出摘要 `b67dcff02f7b1ba864c8ed1f642711e3fd1f8fe2b41c7465e8237be83f048277`。测试容器已移除，复扫无新增容器、网络或卷。`bash scripts/check-docs-links.sh`、`bash scripts/check-env-comments.sh`、`bash scripts/check-public-assets.sh`、`bash scripts/check-brand-residue.sh`、`bash scripts/check-env-placeholders.sh env.example .env.test.example`、`bash scripts/check-secret-keys.sh` 默认范围通过。

KUI-38 ER-05。Codex 接受 Claude Code 的四项 P2。DEP-KUI-05 已交付，保留 open 至 KUI-12 七字段和续验通过。复核 R77 两笔治理的独立树，`bash scripts/check-docs-links.sh` 分别通过 249/249、249/249，均退出 0。KRD-36 签名为 `8d46f8729973c80931b0f5568eee4a48a63f4565`。回收临时标签后重新校验 KUI-40 的原始摘要、36 笔签名和三枚候选，`docker image inspect` 退出 0，Web、协作、初始化镜像 ID 前缀依次为 `3e50e58372f3`、`986e4065dc92`、`bb867fba1749`，标签、角色与修订均未漂移。已将本卡记录移至本地验收记录首行。

R77 双审（2026-12-19 17:59:12 UTC）。两仓同稿 Claude Code 和 Codex 均通过，P0、P1 为零。Codex 接受 Claude Code 五项与 Codex 两项 P2。DEP-KRD-03 和 DEP-KUI-01 均按当时签名轮次滚动生效，KRD-01 与 KUI-01 对应 R60，KUI-39 对应 R75。本轮 R77 约束重放和后续成员，保留历史卡原准入。KRD-71 入场独立程序按序校验 31 行编号、批次、退出码和两份摘要并留证，终态关联五批原始记录。KRD-77 核对 docker/README.md 遗留的 MEGA_COLLAB_DEV_ALLOW_AUTHENTICATED，KRD-17 在 0.45.13 发行说明明确披露其已移除。KRD-17 额外复验候选权限、规范字节及权限与换行负控，KUI-12 另核对七表面完整顺序并交换两行作负控。前端按 38 个不推送成员、40 卡、五例外执行，EX-04 为 12/3，EX-05 为 22/81，KUI-38 不进入 KUI-40 封签。KUI-13 数量在后续账本同步。保护区残留历史称谓留待下次计划修订，实际审查锁定 R77。

核对 R75 收据、原始报告、冻结与已签名计划字节，逐笔重放 66 + 36 个成员及 4 + 8 笔治理提交，逐笔核对父链、签名头、末尾 DCO、主题、写集及证据行，未发现越界。102 行通过计划证据校验。新候选消费函数 30 份完全一致，均绑定 KUI-40。两仓复读原始外部候选，在 44 笔实签历史上核对并拒绝 20 个单项变更对照及五项交接文件负控。五卡须待本轮签名落地核验后按序重放，KRD-36 待重放通过后方可重试。

R76 未放行（2026-12-19 17:44:58 UTC）。两份原文及冻结七文件留存。接受全部 P1、P2。统一隔离索引、联调父链及 KUI-12 候选标记，明确预检七字段登记，补足签名与门项索引、重放证据格式，修正终态计数和五账本。未变更生产代码，未签名 R76，未开启推送。

EX-04/05 固定编号索引。原签名与实测不变。KUI-39 的 VER1 `5ed830fa8e777fb8c7e56a371bf4f1f8a455417a45d340626802d495ee6bc9fe`，VER2、AC1..12 `d8aeb555c9befcbbcd7b78724aa8caba37776d7bcffd2b4be0c4c649c9b8facb`，VER3 `94146b613436015d164e5d3b4175aa29e08a238193ec809efa3b52605ead7d14`。用例与断言以签名测试文件为准，AC1..4 对应认证和结构拒绝及零调用，AC5..6 正常授权，AC7..10 两个不同缺失 ID 和各自完整拒绝体，AC11..12 同码异类与数据库故障原样抛出。KUI-40 原始逐项收集器按 VER1..80 与 VER1..81 逐行保存，SHA-256 分别为 `75da5c5ec65c2b74c1534d5b34cc1347f12a85aea9bd2961d1694098b4165073` 和 `f77a04f2096115845cafc455416a5e542b3160ff4706fe7010f51387dacd3c62`。AC1 对应 VER9，AC2..8 对应 VER43..53，AC9 对应 VER42，AC10 对应 VER54，AC11..16 对应 VER55..66，AC17..18 对应 VER74..75，AC19..20 对应 VER76..79，AC21..22 对应 VER4..7。上述摘要对应同一任务的原始执行记录，不得以摘要替代逐项核验。

KUI-40 签名后验收（2026-12-19 17:28:13 UTC）。实签 `082bcf77e34a6ff4aa4125bdc03ff3d3a975a49e`，父 `4593dac9b57a2c1fc70908cca25bf6625fd85005`。VER1..3 见提交，VER4..7 在原引擎上前后两次复核双仓签名与独立 R75 收据，VER8..11 空状态失败对照、干净树及签名归档，VER12..17 基于同一归档构建并逐枚解析，VER18..32 UID 1001 及文件与脚本检查，VER33..40 实际容器镜像、脱敏数据库退出与两项 HTTP 200，VER41..53 核对 44 笔单父、签名和 DCO 链及精确差异，VER54..66 私有记录、三 ID 及角色和 revision，VER67..71 拒绝五种错误输入，VER72..77 新旧记录、ID、标签与输出隔离及排他原子创建，VER78..79 私有只读 JSON 复读和独立重算首次输出 `f50f38a7ad6d4fcb0533c117050bca8d860590b8c16210f4321b562950380466`，VER80..81 三个旧 ID 均无消费者，由旧进程核对归属后释放，逐标签复扫为空，新标签仍由新进程持有。AC1..22 全部通过。另在同一提交核验第二次构建失败、中断、标签被替换与缓存重建四个清理对照，退出码分别为 1、130、1、0，各次前后库存一致。逐项执行记录 SHA-256 为 75da5c5ec65c2b74c1534d5b34cc1347f12a85aea9bd2961d1694098b4165073、f77a04f2096115845cafc455416a5e542b3160ff4706fe7010f51387dacd3c62，双仓外保存。镜像 `megaui=sha256:3e50e58372f3ff7512ab19f9f5b187e0b2117cde44c2be5a7707da2778d1a73f megaui-collab=sha256:986e4065dc924a57a184a8aecc6a793cf36bae4b137afd2590410da46e8eab31 megaui-db-init=sha256:bb867fba17493dae05541d8e0083891e3c4d5730c8856efb76fa46a3efa7810f`。七字段交接表在 KUI-12 按两份实际回执填入，KUI-38 入场仅从仓外加载。


KUI-40（2026-12-19 17:15:12 UTC，`CARD_BASE=4593dac9b57a2c1fc70908cca25bf6625fd85005`）。已核对 KUI-39 单父、六文件、签名头和 DCO。当前仅登记签名前门，VER1 Buildx 可用，VER2 引擎 Linux，VER3 暂存集限制为本计划、plan-status.md 和 README.md。VER4..81 及 AC1..22 依赖本次提交，留待实际签名后逐项核验及后续配对双审回填。禁止提前交付。CMD-01 类型、CMD-03 lint 和依赖方向、CMD-02 构建、按 CI 单工作进程执行 CMD-05（CI=true pnpm vitest run --reporter=verbose）全量 Vitest 均通过。Test Files  468 passed | 4 skipped (472)；Tests  4139 passed | 6 skipped (4145)。相对链接 249/249，密钥检查通过。验收前后无新增遗留测试容器、网络或卷。

ER-05 接受 Claude Code 的 P2-1，补充本卡和上次复测的可复现条件。按 .github/workflows/ci.yml 在独立 PostgreSQL 16、私有 TMPDIR 与 umask 022 下先导出 VITEST_MAX_WORKERS=1，完整等价命令为 `CI=true VITEST_MAX_WORKERS=1 pnpm vitest run --reporter=verbose`。ER-06 三个独立校验点核对精确三文档，拒绝 18 个错误样本。


KUI-39（2026-12-19 16:52:58 UTC，`CARD_BASE=0135c2d0b542ed35bdddbaec5ddb4ea511297904`）。ER-01 原始索引与 R75 收据复核通过。VER1 只加用例即复现两条不同文档 ID 的 MegaNotFoundError，2 条失败、5 条通过。VER2 修改路由后 7/7，AC1..4 的 401、400 与两项零调用均通过，AC5..6 原授权 200 和响应体不变，AC7..10 两组缺失 ID 均为 200 与完全相同的 no_access 拒绝体，AC11..12 同码异类和数据库异常分别按原实例抛出。VER3 授权服务 10/10。无额外数据库查询。配置指南已说明认证、结构、文档缺失和服务故障。使用独立项目、网络、三枚新标签执行 reload-megaui-next，容器镜像对应新构建，健康端点可用，未认证 POST 为 401。项目、临时标签及卷已清理。首轮未提供测试库且使用严格 umask，数据库套件与文件权限对照失败。按 CI 提供独立 PostgreSQL 16 并在私有临时目录使用 umask 022，文件契约 11/11、CJK 搜索 16/16。并发全量中邮件对账首次扫描不可用（4138 通过、1 失败、6 原有跳过），按 CI 设置 VITEST_MAX_WORKERS=1 后独立复跑生产启动 1/1，未修改超时、断言或跳过项。CMD-01 类型、CMD-03 lint 和依赖方向、CMD-02 构建、按 CI 单工作进程执行 CMD-05（CI=true pnpm vitest run --reporter=verbose）全量 Vitest 均通过。Test Files  468 passed | 4 skipped (472)；Tests  4139 passed | 6 skipped (4145)。相对链接 249/249，密钥检查通过。验收前后无新增遗留测试容器、网络或卷。

ER-05 由 Claude Code 独立只读复核，三档问题均为零。审查者静态核对改动与测试证据，执行结果由实施者独立留存。ER-06 用本卡文档路径在三个独立校验点核对，拒绝 12 个错误样本。全量复测含邮件启动用例通过，未能从首轮日志确定并发失败的具体原因。

R75 落地复核（2026-12-19 16:52:58 UTC）。原签名父 `24268b9462359b23b54ffcad8f73385c24f1b487`、`31af420169305f20d1da57c9bf3b904d70974baa` 后，mega2 `d966006ba2c304617a1274a524e526138a6d4485`、megaui `fa237825bfc2bcc14bcae17243098267d12fde92` 各精确写本计划、plan-status.md 和 README.md，再由 `0135c2d0b542ed35bdddbaec5ddb4ea511297904` 仅写前端 plan-long.md。逐笔签名头、末尾 DCO、父树与写集核对通过。两次独立归档均通过 249 条链接。两仓投影及报告复验通过，各拒绝六项错误记录，独立收据 SHA-256 `3c3ac91a842d7e5f367d7e6f129c25d009ab576349fdeb5cd8c5efa71a7a35e9`。原始审核与收据检查器摘要已单独保存，未推送。

R75 双审（2026-12-19 16:04:51 UTC）。两仓同稿 Claude Code 和 Codex 均通过，P0、P1 为零。接受 Claude Code 七项及 Codex 四项 P2。原五张消费卡的历史验收不作新凭证，下一轮配对复审逐卡标记重放、以 DEP-KRD-06 收敛重复依赖，修正历史段落、38/40 成员口径、五项例外和旧交付名称。KUI-39、KUI-40 固定主题为 `fix(web): KUI-39 deny collaboration access for missing documents`、`docs(plan): KUI-40 seal rebuilt readiness candidates`。新候选签发前独立锁定收据及检查器摘要，复用签名计划函数复核。按 VER 序号保存检查结果和实际运行证据，分开记录候选生成与 VER78..81 的复读、摘要比对、无旧消费者、验属释放及复扫。旧进程已退出，已从原只读根重验原 34 成员、三镜像、守护进程和摘要并恢复原根进程。若只释放部分角色，先按原记录逐角色核实剩余归属并完成复扫，再复验新候选。环境失败用原签名 SHA 和新随机标签重跑，需变更签名链时停止并重新配对复审。新交接不替代 KRD-36 对实际打包行为的验证。

核对 R73 收据、原始报告、冻结与已签名计划字节，逐笔重放 66 + 34 个成员及 3 + 6 笔治理提交，逐笔核对父链、签名头、末尾 DCO、主题、写集及证据行，未发现越界。100 行通过计划证据校验。KUI-40 从当前 40 笔真实前序加四笔模拟后继验证脚本语法及顺序、签名头、DCO、父链和文件集 20 项拒绝对照。模拟仅作审前检查，实签核验仍由 VER4..81 独立完成。KRD-36 保持阻塞。

R74 未放行。Claude Code 对 mega2 和 megaui 分别为 0/0/5、0/1/5，Codex 分别为 0/0/1、0/2/1。完整报告保留仓外。U74-01 与 Claude P1-1 按独立请求谓词拆列，U74-02 逐门登记候选清单。修订工作树失败负控、交接字段、历史复核与停用边界。下游链重写必须在后续配对双审完成。

KUI-28 历史回填（2026-12-19 15:50:23 UTC）。父 `99c8581ffd802667e404fbc9d08ec653492b12af`，交接 `00834e5a0e6563f31f64247cbf12d400f7b4f482`。原 VER4 通过，签名链、三角色、OCI revision、首次封签摘要均复核，重复占用、打断、漂移和缓存重建原记录退出码分别 1、130、1、0。megaui-collab `sha256:7eca97bf850a65c2a0f5b8827951ca47255ff7ad01cbb494d29ede8c03c56021`, megaui-db-init `sha256:91ac1058b9cc53394beedd3562c9b946bc78f470176d9ca9eb1b1f961fd880e7`, megaui `sha256:297c5146232d7f44176377d4679e79b05c7c553bc77ac9826d61828454a43f40`。主机重启后核对原字节及保留标签，旧候选仅供历史对照。

ER-10（2026-12-19 15:50:23 UTC）。KRD-36 因缺失文档异常阻塞，既有 V1..3 仅作诊断。本轮准入仅含 KUI-39/40。未执行 V5、V6，未交付 DEP-KRD-05。保留原候选签名与历史结果。详见实施顺序中配对修复窗口。

R73 双审（2026-12-18 01:18:20 UTC）。两份报告均 PASS，P0/P1 均为 0。接受 Claude Code 六项及 Codex 五项 P2，保留受审原文，以执行时附加取证处理。Claude Code M1..M4 在 KRD-71..75 逐次从签名计划提取驱动并逐字比较，保存整轮私有原始日志与按模式、卡号和条次定位的无敏感输出及摘要，公开记录只用路径代号。复用同一私有副本，逐次复核原签名 HEAD 与干净状态，丢失即停止并按同一签名来源重建重验，无法重建则重开 ER-03。U1..U2 在专用 Bash 会话内按阶段分别检查退出状态，KUI-28 回填统一小写 x。Codex M1..M4 在 KRD-71..75 逐模式核对明确拒绝原因，排除无关退出 1，补记异路径竞争的原文、包装及执行摘要与 PID、状态、代际。KRD-71 至 KRD-16 逐笔对照相邻签名快照的前卡 SHA 回填和既有证据原文，两仓消费及发布前复核。KRD32 释放复扫分开记录查询与匹配状态，只接受查询成功且匹配退出 1。U1 以签名 KUI-28 证据行为原件，KUI-12、KUI-13、KRD-17 逐字核对仅规定前缀、勾选及已签名 SHA 回填变化。受审版已验证 116 卡、签名历史回放、交接提取、标准输入隔离、锁内身份及信号负控、同路径竞争和回填漂移拒绝。隔离夹具不替代后续逐卡联调实测。

R73 复审前核验（2026-12-18 00:56:56 UTC）。R72 未放行。独立脚本执行并禁用交互输入，记录原始与执行摘要，补强交接回填、前端准入和崩溃现场隔离。保留原两仓签名成员、KUI-28 封签及原 34 成员链。

R72 复审前核验（2026-12-18 00:31:38 UTC）。R71 未放行。修正写者负控时点与前端提取命令，补全终态交接连续性、临时文件保留及演练异常处置。保留原两仓签名成员、KUI-28 封签及原 34 成员链。

R71 复审前核验（2026-12-18 00:11:39 UTC）。R70 未放行。补齐隔离驱动的前置与清场审计，写者和最终发布者在锁内重验文件身份、原始摘要、代际和阶段登记。消费者入场核验产方九份完整签名审计，联调限制为已冻结两仓。保留原两仓签名成员、KUI-28 封签及原 34 成员链。

R70 复审前核验（2026-12-17 23:50:46 UTC）。R69 未放行。外部复核发现回执仅从 LF 改为 CRLF 时，文本模式会折叠换行，导致撤销时摘要误判。五处撤销均改为禁止换行转换后按原始字节比对。保留原两仓签名成员、KUI-28 封签及原 34 成员链。

R69 复审前核验（2026-12-17 23:24:41 UTC）。R68 未放行。保留前 23 + 34 个签名成员与六笔治理提交，KUI-28 原封签及 34 成员序列不动。KRD-36 后审计清单与 KUI-38 只修改计划三文件，严禁并入原产物链或替换已签名候选。产方保留独立的 `KRD36_COMMIT_SHA`、运行号、镜像 ID 与原摘要。KUI-38 只交付审计清单，KUI-12 按原约定回填 KUI-28 与交接表。

R68 复审前核验（2026-12-17 22:56:59 UTC）。R67 Claude Code 通过、Codex 未通过。修正对仓签名稿与发布时正文的互证，严格限定 KRD-36 后续提交和交接字段。重算 G-03，KRD-31 新库与已有域分别验收，KRD-61 健康重入优先，KRD-62 两时钟和全部槽单列。复核 23 + 34 个已签名成员和 6 笔治理提交、原 KUI-28 脚本和交接。新一轮不得凭旧结论放行。

R67 复审前核验（2026-12-17 22:36:15 UTC）。R66 两份报告未联合通过（Claude Code 单仓 megaui PASS），分别修正发布和签名续接、原摘要核验、KRD-31 写集和逐项拆分、配置锚点、KRD-28 第八门、邮件进度与修订时间。保留 R66 前 57 个成员的历史证据和 R65 交接，禁止以待审状态继续消费。

R66 复审前核验（2026-12-17 22:16:38 UTC）。已从各自 R60 起点逐笔核验 23 + 34 个成员和中间六笔 R63、R65 治理提交。KUI-23 实际修改清单排除了无需修改的聚合契约，仍核对原文件审阅摘要与测试。KUI-28 以已提交三个计划文件逆向去除 ER-05 填写和评审明确提出的待办、措辞修正，三份均与送审字节相符。已复核 KUI-28 签名、三镜像记录、交接原始摘要及脚本字节，不提前勾选 KUI-12 负责回填的条件。本轮只修正 KRD-31 传参写集及相应续接门，不改授权、签发行为、测试数量或发布边界。

KUI-28（2026-12-17 20:12:23 UTC，`CARD_BASE=99c8581ffd802667e404fbc9d08ec653492b12af`）。已核对 KUI-36 父链、签名头与末尾 DCO，回填其 SHA。交接卡仅登记提交前条件，本地验收只覆盖 A/B 与 VER1–3。VER4 必须引用本卡签名提交，九条实际交接条件及 VER4 暂不勾选，结果由下一卡 KUI-12 回填。封签与实机核验之前 DEP-KUI-05 不交付，禁止推进任何消费者。只在已冻结工作树以本卡提交执行 VER4，不推远端。按独立评审两项 P2 同步交接待办和状态。签发前还须完成归档构建第二角色失败、缓存复用、标签漂移及中断负控，核对每轮退出码和资源复扫结果，随实际 VER4 由 KUI-12 回填。
共用夹具按类复核已提交的注入记录。KUI-01 的 pin_controls 预占、构建失败、记录与标签漂移等拒绝测试通过，探针按标签释放并复扫为空。KUI-16 的 DB16 网络、PG、初始化器创建结果丢失分别退出 47、47、1，三处 TERM 均为 130，启动失败为 1，七轮自有资源清零且哨兵不变，KUI-30、34 完成后按键释放，含卷复扫一致。KUI-18 和 KUI-20 各自的创建结果丢失、TERM、启动失败分别退出 1、130、1，容器及网络归零，卷清单与哨兵不变，两个标签已在 KUI-20 后释放并复扫为空。重新核对 R60 基线 `c554ad5f0580013973133568e9c1f1170f444a34` 和空 governance_commit，使用同一历史核验逻辑截至 KUI-36，33 笔实施与迁移及四笔配对修订均符合有序单父、签名头、末尾 DCO 和主题要求。已核对当前 Docker 守护进程与原专用记录一致，原 0700 目录函数与计划一致，buildx v0.37.2、Linux 引擎、候选脚本语法通过。
本卡 T-5 全量在专用 PG16 上用时 2479.12 秒，468 个文件通过、4134 项通过，保留原有条件跳过 4 文件 6 项，零失败。CMD01 类型检查 12/12、CMD03 lint 13/13、CMD02 构建 12/12、六项静态检查及 249 个相对链接全部通过，未改源码。 本卡 SHA 由后续提交回填。

KUI-36（2026-12-17 19:22:15 UTC，`CARD_BASE=82a230783d308fbaaf7537f3a271929bfca6d40a`）。已核对 KUI-35 父链、签名头与末尾 DCO，回填其 SHA。Node register 先完成现有认证模式校验、角色检查和管理员初始化。仅配置 DATABASE_URL 的 legacy Node 服务动态启动单个进程级轮转。无请求主动启动第一页，不等待扫描，不安装信号处理器，不依赖发送器或供应商设置。使用独立单连接，连接与查询共用一秒，连接后按单调时钟剩余时间限制驱动查询，服务端语句另限一秒，每页销毁连接并关闭池。完成后 unref 计时 60 秒，关闭取消调度并等待在途页，失败仅脱敏告警、保留游标。按轮记录数据库起始时间、累计页数和耗时，文档同步推进时限及不保证固定时限的情形。
单条 SQL 以主键逆序 LIMIT 1 和数据库时间固定本轮上界及起点，再正序物化至多 128 条，不按状态预筛。仅对本页按指纹、状态、持有者、供应商、首次提交、当前租约和时间条件复核。首轮万行 EXPLAIN ANALYZE 显示取页命中索引，但 UPDATE 端仍顺扫并过滤 10000 行。增加物化页主键数组约束后，首尾两页都使用主键索引且无顺扫。真实 DML 角色 PG 合约 55/55，含每页追加 129 个高键、低键插入、越过后跨 23 小时、H 删除、双实例等待成功写入和无发送。通知单测 40/40 验证单飞、冷却、失败后原游标与关闭。
生产 standalone 初版单独给连接 250 毫秒、语句 750 毫秒，第二次启动有一次 45 秒内 SMTP 行未转终态。增加仅记录是否扫描或不可用的诊断，保持原阈值和断言。随后三轮两轮通过，第三轮确认扫描记录数据库不可用，未输出原异常，无法确定连接或查询哪一步超时。按 ER-10 限制暂态验证在五次、30 分钟内，改为冷连接和查询共用一秒，复跑全部验证。每次均启动两次真实生产进程，使用隔离 PostgreSQL 且不提供供应商配置，检查首个探针之前的状态转换与重复注册单例。
调整后生产启动合约连续三次 1/1，无需重试即观察到两类超窗状态转换，飞书退出 2/2、接线 15/15。ER-13 命中 T-5，隔离 PG16 完整 CMD-05 耗时 1680.05 秒，468 文件、4133 项通过，零失败。4 文件 6 条既有条件跳过（手动登录、在线飞书及引擎），无新增。类型 12/12、lint 13/13、构建 12/12、仓库检查及 249 条链接通过。lint 保留 UI 1、Web 7 条既有警告。私有 megaui-next 由指定脚本重建健康，存活 GET 和 HEAD 及健康探针均 200，私有路径 401。
ER-05 首轮 PASS（P0=0、P1=0、P2=3，SHA-256 c19021351537521763615bec538e20599ab015f4f0190fcfb6a7015a8c84b94f）。逐项处理。新增仅关闭已有任务的 stopEmailReconciliation，启动合约 finally 也清理。数据库地址绑定到启动实例，环境中切库时原计时器在下一次触发即取消，不连接新地址，换库与重复关闭有单测。现有飞书接线测试在写集外，保留其独立文件进程、独立库和销毁行为，不向该文件添加清理代码。instrumentation 文件头补充启动边界。配置手册明确长发送超租约时即使实际已投递也可能收到 409，须人工核对，保留不自动重发和原租约规则。
处理后重复 5 项定向门分别为 55/55、41/41、1/1、2/2、15/15。复跑全量 CMD-05 1800.80 秒，468 文件 4134 项通过，零失败，仍为同 4 文件 6 条既有条件跳过。重复类型、lint、构建、静态脚本、文档链接、私有重建和探针均通过。
复审非阻断意见。两份写集外用例 signin-entry 与 feishu-login-wiring 的 legacy 注册仍会运行首页且未显式停止单例。前者仅替换共享池，独立连接会用合成测试地址访问本机 5432，后者用专库。文件隔离、单页断开、unref 和切库停止不能消除首页行为，登记后续测试隔离项。另用一次性 PG16 与独立 DML 角色持行锁走真实调度和生产查询，无注入，1004 ms 脱敏超时且行未变、角色连接清零，解锁后距启动 61341 ms 已阻断且连接清零。保留启动合约首轮 45 秒内成功的强约束及诊断，未放宽为等待下一分钟重试。 本卡 SHA 由后续提交回填。

KUI-35（2026-12-17 17:40:57 UTC，`CARD_BASE=1da3dc8493cd478e3de48d312556dbec7fcc4260`）。已核对 KUI-17 父链、签名头与末尾 DCO，回填其 SHA。KUI-17 已固定首次提交时刻，但缺少临界时刻复核、SMTP 结果不明的分类和恢复规程。现读取过期记录后按原状态、持有者、指纹、供应商和首投时间做条件更新，阻断时清空到期时间。发送前锁行后以数据库时钟复核租约、供应商、指纹、首投和调用方重试窗口。冲突重读，禁止自动重发。SMTP 仅在单收件人明确拒绝且写回成功时可重试，未知时输出无收件人、正文、键与凭据的人工核对提示。配置文档同步 409 和运维规程，plan-long 记录 OP-01 切片进度，无请求后台轮转由 KUI-36 承接。12 月 17 日查验 Resend 官方幂等键文档，24 小时窗口、最长 256 字符，注意同键载荷发生变化时的限制。
隔离 PG16 上以非表主 DML 角色执行邮件合约 51/51。真实 sender 连接可控 client，分别对已受理超时 failed、进程中断后过期 in_progress 在同一事务以固定数据库时钟验证 23 小时前 1 ms、正好及后 1 ms 调用增量 1、0、0。另有两连接竞争、接管后跨窗、成功行优先、换供应商、TTL、首次尝试头、阻断 409 与原持有者用例。直接回放配置文档离线 SQL，三轮命中 128、1、0，保留未确认行及负控。聚合合约 32/32，SMTP 8/8（真实 Nodemailer 访问本机拒连端口及 DATA 后断连服务），通知单测 38/38，未对外发信。类型检查 12/12、lint 13/13、build 12/12、仓库静态脚本及 249 条链接通过。按项目脚本私有重建 megaui-next，GET 和 HEAD 存活及健康 200，受保护路径 401。
ER-13 命中 T-5，lint 仍为 UI 1 条、Web 7 条既有警告。首轮隔离库全量 CMD-05 467 文件 4125 项通过，零失败，原有手动登录、在线飞书与引擎 4 文件 6 条条件跳过保持不变。
首轮独立 ER-05 PASS（P0=0、P1=0、P2=1，报告 SHA-256 06d4945dc3cc682b724c11fad954a3cb140b3e91c3be863c5e4c4102d1c89ec6）。对 SMTP 明确拒绝后的接管在发送前越过调用方时限这一项 P2，新增隔离 PG 用例在原树确实得到 422 但仍为 in_progress，租约到期后会误入永久核对。本轮改为当前 owner 未发出时恢复 failed，已经达到 Resend 23 小时仍优先阻断。复测 422、无新增发送、保留首投时间、空租约与到期时间、无误报警告。上述四个目标、静态门、私有重建与探针均在修后重跑通过。
修后再次从隔离 PG16 执行完整 CMD-05，467 文件 4126 项通过，零失败。同 4 文件的 6 条显式条件跳过，无新增。
复审 PASS 的低优先级建议为补多收件人反例。通过一次性单测副本将收件人换为逗号分隔双地址，注入 RCPT TO 550，定向 1/1 通过。两次请求均为 409 blocked_reconciliation，发送仅一次，仅一次脱敏警告。已清理临时副本，未将该附加验证计入全量用例数。 本卡 SHA 由后续提交回填。

KUI-17（2026-12-17 16:15:01 UTC，`CARD_BASE=5a2def8850c7a8878a72627e9304b90330b5fa72`）。已核对 KUI-23 父链、签名头与末尾 DCO，回填其 SHA。卡前版本仍为 0.45.12，已迁移至 0044。EmailOptions 新增可选 idempotencyKey。原无键调用继续用一个参数，有键时作为已安装 Resend SDK 的请求选项传递。使用真实 SDK 拦截本地 fetch，核对有键请求头原值、无键请求头为空且正文不含该键。生产 handler 在发送前对照当前 in_progress、owner、原指纹和供应商，锁行后用数据库时钟确认租约仍有效。通过 COALESCE 只记录一次首投时间，零行重读且不发送。复用已有的完成条件更新，旧 owner 不能覆盖接管者。Resend 异常保留首投标记。SMTP 未能证明结果时暂留已提交的 in_progress 等待接管核对，KUI-35 细分明确拒绝、歧义和人工提示。配置指南同步上线前提、幂等键与回写规则。

专项测试通过 Resend 6 项、EmailSender 10 项、存储 7 项、邮件入口 27 项、实际 PG16 27 项。单测通过生产发送器注入本地客户端，首次与接管重发都按原键提交。覆盖发送前 owner 丢失、数据库异常、环境回退与管理端覆盖，在已提交失败和过期两种状态切换供应商都阻断且不发送。独立 PG 双连接池验证标记时机、原始时间戳不变、真实竞争后旧 owner 完成更新两种结果均影响零行，新 owner 保持活跃且可完成。另起独立 PG16，持锁期间从 pg_stat_activity 确认仍在有效期的角色确实在等待锁，跨过截止点后释放。此时更新返回 false 且首投仍为空，第二池可接管并提交，原 owner 无法写回成功。所有测试未向外部发信。

最初类型门和容器构建发现测试的 RequestInfo 不在当前 Node 类型里，改为从现有 fetch 函数取参数类型。重跑 Resend 6 项和类型检查通过。
聚合契约 31 项通过。ER-13 命中 T-5，类型 12、lint 13、构建 12 个任务及六项检查均通过，未增加 lint 告警。再次重建 megaui-next，GET 和 HEAD livez、GET health 返回 200，私有路径 401。CI 全量 467 文件 4088 项通过，零失败，保留手动登录、飞书及在线引擎 4 文件 6 条条件跳过。
Codex 具名接受 P2。补验独立 PG16 与生产 handler，SMTP 替身返回失败和抛异常两类各先返回 503，状态为已记录首投时间的 in_progress，立即重试 425，租约过期后连续两次返回 409 blocked_reconciliation，每类总共只发送一次。此临时保守分类不独立上线。永久测试、明确拒绝重试及对账文档按分工交接 KUI-35。另查 [Resend 幂等说明](https://resend.com/docs/dashboard/emails/idempotency-keys)，重试应沿用相同内容与短键，供应商保留窗口 24 小时，键长上限 256 字符。KUI-35 补充配置变更、跨年渲染差异及人工核对提示。 本卡 SHA 由后续提交回填。

KUI-23（2026-12-17 15:37:22 UTC，`CARD_BASE=6f5c40428f71cc601cd020984a4593d7b4f76bec`）。已核对 KUI-11 父链、签名头与末尾 DCO，回填其 SHA。卡前 0.45.12，已有 0044 部分索引。入口在 legacy 认证和键校验后严格校验可选 UTC 时间，整秒按 ISO 往返核对日历，亚微秒尾数向上取整以精确比较数据库整微秒边界。窗口默认 72 小时，显式值限十进制 25 至 2147483647 整小时，沿用 make_interval 的整数参数范围，配置错误返回固定 503。对合法请求在读取键前用单条 SQL 得到 PostgreSQL 时间并按最早到期顺序尝试清除最多 32 条，跳过已锁行。只允许到期成功和未提交失败。已提交失败与永久阻断写空期限，终态期限取基准、写回时间保护及既有值的最大值。无流量时无清理。示例环境和配置指南说明所有副本同窗、同链沿用原时间、停机延长、排空和回退。

独立 PG16 迁移后，非所有者双连接池契约 25 项通过。畸形值、非 Z、未来偏差和超龄各自验证零发送。168 与 240 小时均以数据库时钟加 5 分钟发起首投，平移整条时间线，过旧阈值 1 分钟及实际边界前 1 分钟仍重复接受，越界 1 分钟后旧请求 422 且零新增，清理后无头新请求发送一次。验证暂停延长、写回下界、旧期限、未提交失败清理和已提交失败、阻断、进行中各自负控。另在 10 万行 PG16 数据上对实际 SQL 做 EXPLAIN，使用 0044 部分索引，无顺序扫描。单独锁定最早一行，两连接并发各删 32 条，余 99936 条，解锁后下一批清掉此前锁定的行。

聚合契约 31 项、幂等单测 6 项、邮件单测 23 项通过，覆盖默认窗和正偏斜临界点及纳秒级输入。类型、lint、构建和六项静态检查通过，保留原有 UI 1、Web 7 项 lint 告警。已按仓库要求重建并重启 megaui-next，GET 和 HEAD livez 及 GET health 均 200，私有路径 401。ER-13 命中 T-1、T-5。
CI 全量 467 文件 4080 项通过，零失败，原有手动登录、飞书、在线引擎 4 文件 6 项条件跳过。
ER-05 无分级问题。复核当前 mega2 的 src 不含该请求头或内部邮件路径。KUI-17 接入前生产尚不写 first_submitted_at，本中间树不能对外发布。时间检查到读取记录间存在极窄并发窗口，后续将结合最终投递复核继续验证。 本卡 SHA 由后续提交回填。

KUI-11（2026-12-17 14:59:28 UTC，`CARD_BASE=fbc229ea1d2d92922983c01136b6ea97d2f79c23`）。已核对 KUI-10 父链、签名头与末尾 DCO，回填其 SHA。卡前同版本仍为 0.45.12。已核对迁移至 0044。默认存储改为惰性取池的 PostgresIdempotencyStore。按主键检查成功、冲突、阻断或活跃请求，不需要投递时不再查邮件配置，覆盖 KUI-10 复审的重放限制。需认领时先解析配置，原子插入或比较原状态、指纹、owner、provider、首投时间及到期条件再更新，首笔 attempt_count=1。未指定租约时长，本卡取数据库时钟一分钟。零行更新只重读，不凭旧状态发送。只允许当前 in_progress owner 完成写回，投递编号使用固定命名空间 74a72e4d-310d-4645-8429-c493358bca3d 和原键 UTF-8 的 UUIDv5。已用 Python uuid 独立计算 fixture-1 对照。配置指南同步 PG 权限、租约、冲突与重复接受。当前核心包含阻断条件，首投标记、发送时复核及人工对账由 KUI-17/35 接入，TTL 由 KUI-23 接入，不单独发布本树。

两轮 PG 契约各通过 8 项，首轮并行类型检查发现新测试使用超出 ES2022 的 Promise.withResolvers 和子进程未传类型要求的 NODE_ENV，改用显式 Promise 和 test 环境后再次运行通过。专用 PG16 真实迁移，非所有者 DML 角色通过作用域检查，独立连接池并发初次及过期争抢均只有一个 owner。两个独立 Node 进程调用生产 handler 和默认存储，首次发送一次、重启后发送零次、投递编号不变。挂起原 owner 后核对活跃 425，过期不同指纹 409，新 owner 接管并递增计数，旧结果不能回写。切换供应商永久阻断重放，模拟阻断竞争确认不覆盖成功。发送均受测试替身隔离。另验聚合契约 31 项、幂等单测 5 项、邮件单测 17 项。重建 megaui-next 后 GET 与 HEAD livez、GET health 均 200，私有路径 401。
ER-13 命中 T-5。类型、lint、构建及六项脚本通过，未新增 lint 告警，保留 UI 1、Web 7 项。
CI 全量 467 文件、4056 项通过，0 失败，原有手动登录、飞书和在线引擎条件项 4 文件 6 项跳过。
首轮 ER-05 PASS（P2=3，SHA-256 555594248ced08e9927f35d581fdb5dc8d9f62de1cbacc84a5b0da5f40cc8c2e）。已恢复参照源注释并同步差异，补齐配置故障期间冲突、活跃和阻断不解析配置的断言。首投时间快照改用 UTC 显式六位微秒格式，不依赖 DateStyle。配置指南已订正当前持有者回写及超长键说明。Codex 接受超长键限制，保持原非空键契约，不擅自缩短可接受键范围，超出 PG 索引容量可持续返回 503，应使用短 UUID。首投标记与供应商级幂等未接入前，超过一分钟的慢请求或投递后写回失败仍有重复风险，禁止将此中间树独立上线。修后专项 8、31、5、18 项通过，重建探针、类型、lint、构建与静态门重跑通过。
修后全量 467 文件、4057 项通过，0 失败，原有 4 文件 6 项条件跳过。
Codex 具名接受复审四项 P2。补跑独立 PG16 双池非所有者 DML 接管，在新 owner 仍 in_progress 时，旧 owner 的成功、失败均返回 false，状态和计数未变，新 owner 成功回写。KUI-17 的持久化首投测试继续覆盖该窗口。慢投及超长键风险同上，使用固定 storage 分类不区分 SQLSTATE，排障需另核迁移、权限及键长，避免记录请求与数据库错误详情。回滚栏列出 0041 至 0043，实际还读取 0044 首投字段，前置 KUI-24 已提交。部署及回退均保留 0041 至 0044，依配置指南操作。 本卡 SHA 由后续提交回填。

KUI-10（2026-12-17 13:30:23 UTC，`CARD_BASE=c7c938b96e76de3f3ab9a8760c9900e4419344e7`）。已核对 KUI-33 父链、签名头与末尾 DCO，回填其 SHA。卡前同版本仍为 0.45.12。原生产 sender 在认领幂等键后读取管理端设置，供应商失败详情可能出现在响应。现由通过请求校验的 handler 在认领前按请求解析，管理端 SMTP 优先，仅无覆盖时走统一 resolveAuthMailRuntime。配置失败不调用 reserve，固定响应 503 upstream_unavailable / email delivery failed，stderr 只记 configuration 或 provider 分类。保留注入与 null 还原语义。docs/configuration.md 已同步优先级、请求期必需变量、构建与失败契约，并纠正忽略 SMTP 凭据的选择器说明。

专用 PG16 上 CI 模式聚合契约 31 项、运行时单测 4 和 7 项、内部邮件 16 项通过。新增用例首次执行因数据库全量替身缺少间接依赖导出未加载，改用局部替身后完整重跑。覆盖三种选择器、覆盖优先、读取失败、损坏 JSON、结构错误、解密鉴别失败、环境缺失及错误均无认领残留，供应商返回失败和异常均验证固定响应及日志、失败写回与重试。聚合契约在重置后以测试 provider 捕获发件人与收件人，未向外部发送。每种配置对象构造各测 1000 次，test、smtp、resend 的 p95 分别约 0.00075、0.00184、0.00109 ms，不含存储 I/O 和客户端初始化。无邮件配置的 Web 单独构建通过，仓根与 apps/web 均无 Next 加载的环境文件。执行重载后 GET 与 HEAD livez、GET health 均 200，私有子路径 401。
ER-13 命中 T-5，CI 全量 465 文件、4042 项通过，0 失败，原有手动登录、在线飞书与引擎条件项 4 文件 6 项跳过，无新增跳过。类型、lint、构建与六项脚本通过，UI 1、Web 7 项既有 lint 告警。
Codex 具名接受两个 P2。本卡配置故障期间重放也会收到 503，未重发。KUI-11 持久状态机先读成功、冲突和活跃状态，再为实际认领加载配置。日志只区分配置与投递两类，定位粒度较粗，保持不含供应商详情。 本卡 SHA 由后续提交回填。

KUI-33（2026-12-17 12:50:51 UTC，`CARD_BASE=75a13e699d50473dd563dc8768568dc197ddb4e6`）。已核对 KUI-27 父链、签名头与末尾 DCO，回填其 SHA。卡前复核仅 users.ts 的写路径尚在消费旧同步接口，现两条路由均在数据库承诺完成后才返回，删除了旧全局存储和同步接口。三分支守卫确认旧符号清空。用真实路由与实际异步存储，在执行和删除边界分别挂起及拒绝数据库 Promise，均核对无提前成功、拒绝原样传播、匿名请求不开库。另用一次性 PG 和两个独立客户端验证写入后立即对端可见，伪造请求体 userId 不改变会话主体。30 轮路由心跳和离线耗时 p95 分别 0.636、0.528 ms，测试不含真实会话解析及网络往返到 Web。写侧 7 项、既有 PG 存储 5 项、额外列表与面板 5 项均通过。KUI-09 的删除竞态和万行用例复测通过。

ER-13 的 T-1 至 T-6 均未触发。移除项仅限应用内部过渡函数，包公共导出及路由未改变。类型、lint、构建和六项静态检查通过，保留 UI 1 项与 Web 7 项既有 lint 告警。重建 megaui-next 成功，GET 及 HEAD /api/livez、GET /api/health 返回 200，匿名子路径返回 401。
ER-05 通过，无 P0、P1 或 P2。基线锚点行号随 KUI-27 移动，复核当前 handlePresencePost 在 users.ts 第 43 至 57 行，保留双审冻结的原始锚点。 本卡 SHA 由后续提交回填。

KUI-27（2026-12-17 12:44:21 UTC，`CARD_BASE=8d703eb71369a2d70e24aefb0d7b880a08ac821e`）。已核对 KUI-09 父链、签名头与末尾 DCO，回填其 SHA。复核 users.ts 原来逐行调用同步内存接口。现以同一数据库客户端获取公开资料与一次批量在线映射，保持原响应、本人优先、在线优先与姓名排序。KUI-33 前写侧仍使用原内存接口，只保留在本地不推送窗口。

聚焦验证 3、18、13、2 项均通过。通过真实路由分发、真实公开资料查询与 PG 存储，在独立迁移数据库的 SQL 客户端边界计数。单人和 100 人均只查询 user_presence 一次且参数覆盖全部返回用户，校验本人优先与在线优先、自身标记、在线状态及响应不带邮箱或 last_seen_at 字段。用数据库语句时间构造 44999、45000、45001 ms 三种年龄执行同一条捕获的批量 SQL，前两者命中、后一种过期。再实际离线并重读。面板改用异步在线映射，只验证批量行到布尔映射的变化，过期和离线由上述真实 SQL 与 KUI-09 覆盖。工作区与文档协作显示名额外核对不受缓存列表中不同名称影响。无共享测试基建、公开面和迁移变更，ER-13 的 T-1 至 T-6 均未触发。
类型检查、lint、构建和六项静态脚本均通过，保留既有 UI 1 项及 Web 7 项 lint 告警。重建 megaui-next 后 GET 和 HEAD /api/livez、GET /api/health 均 200，匿名访问子路径为 401。

首轮 ER-05 通过，P2=2，报告 SHA-256 e783675dab043227a62b57261bc0b17c9ca01e8957601786a7662bb7bb8766c3。已更正面板用例名称和验证范围，工作区测试通过实际刷新返回离线列表并在渲染后核对缓存仍为不同的离线名称。生产文件未再修改。
补测时发现单设 staleTime 无法避免心跳刷新带来的空列表，已由 BFF 夹具返回本人离线且显示名不同的列表，渲染结束断言缓存内容。重跑 36 项、类型、lint、构建与静态门均通过。单人与 100 人的原始查询分别另做 30 次 SQL 客户端计时，p95 为 0.387 与 0.448 ms，计时在单请求查询条数断言之后，独立于路由取资料开销。
Codex 具名接受复审 P2。动态断言检查 last_seen_at，未穷举驼峰拼写。另核对 listOnlineUserIds 只投影并返回 ID，handler 对公开资料仅加 online 和 isSelf，未混入时间字段。 本卡 SHA 由后续提交回填。

KUI-09（2026-12-17 12:28:40 UTC，`CARD_BASE=d52f77ecd787a620e4047578a13b2491697a4eb6`）。已核对 KUI-08 父链、签名头与末尾 DCO，回填其 SHA。复核 0040 的主键、用户外键级联、last_seen_at 索引以及 users.ts 的旧调用。新增四个独立异步导出，原五个同步导出的代码保持不变，读写侧分别留给 KUI-27 和 KUI-33。心跳以数据库语句时间做单条 INSERT SELECT FOR KEY SHARE ON CONFLICT，用户已删除时无源行，避免查后删除竞态和迟到心跳覆盖较新值。查询只带一组去重后的 ID 数组和 45000 毫秒阈值。没有修改包公共导出、路由、共享测试设施或迁移。

独立 Docker PG 迁移后使用两套连接池和 DML-only 非 owner 角色，5 项契约通过。双 provider 并发心跳只有一行，解绑单账号保留，删除用户级联，46 秒过期、重发恢复、主动离线立即对端可见。还验证空白、未知用户、外部账号 ID、真实删除持锁期间启动心跳再提交，以及非外键错误向上传播。万行过期样本中实测批量查询 1 次，EXPLAIN ANALYZE BUFFERS 命中索引，30 轮 p95 为 0.999 ms。原同步面板 3 项通过，导出检查覆盖 4 个异步和 5 个过渡同步接口。卡片 Full-suite trigger 为 none，ER-13 的 T-1 至 T-6 均未触发，按指定聚焦验收。
类型检查、lint、构建与六项静态脚本均通过，Web 保留既有 7 条 lint 告警。重建 megaui-next 后 GET 和 HEAD /api/livez、GET /api/health 均 200，匿名访问子路径为 401。
Codex 具名接受 ER-05 两项 P2。每次心跳用 FOR KEY SHARE 保护父行，需要 user.id 的 SELECT 与 UPDATE 权限，会有父行锁开销。实测角色仅获该表这两项列权限以及在线表 DML。并发删除和万行用例本机分别 10 ms 和 142 ms，在极慢 CI 仍可能触发默认用例超时，保留原断言并在 KUI-33 复测。跨请求到达顺序继续决定显式离线后是否被迟到心跳刷新。 本卡 SHA 由后续提交回填。

KUI-08（2026-12-17 12:19:29 UTC，`CARD_BASE=cd4abda3bbefc4d0047a3ec4c70f2802d596acae`）。已核对 KUI-19 父链、签名头与末尾 DCO，回填其 SHA。已先执行 pnpm install --frozen-lockfile，直接读取 packages/auth 依赖版本严格等于 1.7.30。核对其限流模块的条件更新与窗口重置清理路径，保留生产开关、已有规则和其余模型委托。FSL-123 的 production limit 夹具注入隔离 PG，保留 400 优先及 429 一致性断言。VER2 create-auth.test.ts 7 项、守卫 17 项、请求 45 项、密钥检查 15 项均通过。另在 CMD-05 范围内单跑 apps/web/tests/contract/feishu-login-request.spec.ts，5 项通过，AC7 中已知与未知邮箱交替 100 次均 202，随后两种地址得到相同 429。

双 DML-only 非 owner 实例实测 9 项通过。常规每请求 2 条点操作，20 个独立来源的 SQL p95 为 0.382 ms。12 并发各执行 2、6、3、3、3、3、3、3、2、3、2、3 条，重试峰值 1，请求 p95 为 17.671 ms。仅 3 次进入表单校验返回 400，另 9 次返回 429，两个副本均拒绝后续请求。窗口重置恢复，耗时 4.892 ms，按最长 60 秒窗口清理 1 次，SQL 用时 1 ms。此前三轮独立复测也均通过。初测中计数误纳入 EXPLAIN 及测试时钟小数边界已更正。

万行过期积压锁住最早 1024 行，EXPLAIN ANALYZE BUFFERS 实测按 rate_limit_last_request_idx 取 128 条物化候选，主键锁定 loops=128、删除 0，不补行，锁定时 p95 为 3 ms，超时时为 113 ms。逐项断言解锁后推进、清理前改到截止值的行存活、活跃行保留、单飞与分钟冷却、跨实例互斥、超时回滚后保留请求判定、未知条件零 SQL、滞后告警及人工 SQL 的确认和冲突边界。已同步两份说明。megaui-next 重建健康，GET 与 HEAD /api/livez、GET /api/health 为 200，子路径匿名为 401。
全量 Vitest 通过 4009 项，失败 0，原有手工认证、飞书在线与引擎在线测试按条件跳过 6 项。类型、lint、构建和静态脚本退出 0，Web lint 保留原有 7 项告警，认证包无新增告警。双仓计划结构与链接复核通过。

首轮 ER-05 通过（P2=3，报告 SHA-256 1e052e94a4a4ac3ff191b0663b463cd661a97cba9b45f378c1bb0b3a2dcb2980）。已补充可信单值 X-Forwarded-For 与缺失时跨副本共用桶的操作要求。Codex 具名接受脱敏失败日志不细分 SQLSTATE，补充持续告警的数据库排查步骤。更正实测范围，锁后时间复核见 SQL，测试未在候选页物化和加锁之间改写行。首轮后仅修改配置指南，运维 SQL、代码和测试均未改变。
仅指南修订后复核代码、测试及其余文件摘要未变，重跑 98 项定向测试与静态、类型、lint、构建均通过。Codex 具名接受复审两项 P2。锁定版本的清理形态已核验，若升级后出现 RATE_LIMIT_INVALID_CLEANUP 或 Error pruning rate limit rows，应视为自动清理受阻，复核版本、阈值与最长窗口后再按指南人工处理。另在互斥回滚用例中，第一次取时至拿锁超过 1 秒可能耗尽模拟时钟余量，存在慢机误报风险。本轮定向复测与全量均通过。 本卡 SHA 由后续提交回填。

R65 续接落地（2026-12-17 12:19:29 UTC 核验）。三文件签名提交 mega2 `e371ac1e155235424fb042bff65691ff29268b63`，megaui `984800d63d41d4dbe6c6411f07df79df70f7012e`，单文件 plan-long 签名提交 `cd4abda3bbefc4d0047a3ec4c70f2802d596acae`。已对照 36 笔成员原始签名链与审批证据。两棵独立树各 247 条链接通过。两仓发布入口的签名和原始链校验均已实测。仓外收据 SHA-256 为 `7cd40b22fd9ea629a97943145d0876fe5e9f686639ea161d28556742c239ac7f`。

R65 双审（2026-12-17 11:28:06 UTC）。Codex 具名接受 Claude Code 的五项及 Codex 的三项 P2。Claude Code M65-P2-01、U65-P2-01 以卡片验收与修订两个序列分别阅读，R64 双审登记合并入 v0.65 修订行，报告摘要见 Review log。M65-P2-02、U65-P2-02 以本节 R63 续接记录为准，R63 的三个 SHA 依次是 mega2 `c8adbd7423bf60ba8130f32f8a87ad087e615054`、megaui `284cd6312d65ece6cb5300a7d69ce0d22fe8b873`、`2dea6f6820c098046a56155ead32b5adb474cda8`，当前阶段行的 12 月 16 日时刻指原始基线核对。U65-P2-03 在 KUI-08 验收证据中单列已有 CMD-05 的 apps/web/tests/contract/feishu-login-request.spec.ts AC7 与 VER2 的 create-auth.test.ts。Codex M65-P2-01、U65-P2-01 因部分中间校验仍允许旧基线表示，执行人将在生成与消费时先对比 R60 原始 PLAN_BASE，megaui 固定为 `c554ad5f0580013973133568e9c1f1170f444a34`，governance_commit 为空，至 KUI-28 共 38 笔。U65-P2-02 在终态另逐项核对首个非空主题中任务编号唯一且与卡相符。

R64 处置（2026-12-17 11:15:02 UTC）。Codex 接受 Claude Code 的 M64-P2-01、U64-P2-01 和 Codex 的 M2-64-01、UI-64-01、UI-64-02。R60 和 R63 已签名落地，R64 两份报告通过，尚未用于签名。修正时间线与受保护的续接段，KUI-08 两份飞书回归分别执行、分别计数，补齐追溯与矩阵。原写集、行为边界和用户批准不变，重放仍为 36 笔成员与 3 笔既有治理提交。

R64 复审前核验（2026-12-17 11:04:18 UTC）。KUI-08 以前置锁文件安装及 1.7.30 版本断言核对数据库限流。候选接入后，飞书请求套件 44 项通过、1 项失败，原 production limit 用例向真实适配器传入空对象，首次计数报 `db.select is not a function`。候选已在仓外隔离，未验收、未提交。按 ER-03 先补齐测试写集，不改既有断言与生产边界。两仓已验收 13 + 23 笔成员的签名、父链、写集、测试、ER-05 摘要和评审时文件摘要已重放，含 R63 三笔治理提交。仓外清单 SHA-256 为 `2d59172acef99875949930a09cea71445b73033c8b772defde00ff0aa2acf700`。

KUI-19（2026-12-17 10:45:46 UTC，`CARD_BASE=79dc4339d7b7623c07748ac6f0195f06e0183fb2`）。已核对 KUI-24 父链、签名头与末尾 DCO，回填其 SHA。原 DDL、所有权与角色成员集合检查继续生效。现对 public 下三张共享表补查 TRUNCATE、TRIGGER、REFERENCES、DML 转授权（含列级）及 PostgreSQL 17 起的 MAINTAIN。按系统目录 OID 查询，不向诊断暴露对象名。超级用户与直接所有者已被原事实拒绝，不重复报告其隐含特权。运行角色通过检查不代表已获足够 DML。两份授权文档均区分既有表与未来由指定角色新建的表，说明默认授权适用条件、禁止项及逐表复核，指定检索命中 6 行。
独立 PostgreSQL 迁移测试 39/39，通过实际非所有者登录验证默认授权对已建表无追溯效力。显式最小授权后，按主键更新、读回并删除 rate_limit、user_presence、internal_email_idempotency 三张表各自插入的行。三次 ALTER 与三次 TRUNCATE 均为 SQLSTATE 42501，权限检查通过。角色模块 77/77，含六项 NOINHERIT 间接授权越界测试，生产拒绝、测试环境仅告警，保留原精确断言。CMD-01 12/12、CMD-03 13/13、CMD-02 12/12 与六项脚本通过，含 247 条链接及 735 包、14 项具名许可证例外。重建 megaui-next 后 5 个服务健康，GET 与 HEAD livez 均 200、health 200、livez/private 401。
另在一次性 PostgreSQL 17 上先设置建表角色的 ALTER DEFAULT PRIVILEGES，随后建三张同名最小测试表，非所有者登录 DML 均成功。逐表依次添加 MAINTAIN、SELECT 转授权、列 INSERT 转授权、UPDATE 转授权与 TRIGGER 共 15 例，实际 checkRuntimeRoleScope 均在 production 返回准确越权类别，逐项撤销后恢复通过。
全量 CMD-05 通过 4000 项，保留既有条件跳过 6 项，未改跳过条件。两次专用数据库容器均清理。
Codex 接受两项 P2。PG17 与部分授权组合由上述额外实测覆盖，常驻套件仍基于 PG16，未扩大 CI 矩阵。飞书文档中 FSL 历史测试清单仍按原任务列举，新权限类别已写入运行契约，KUI-19 新增测试证据在本卡记录。 本卡 SHA 由后续提交回填。

KUI-24（2026-12-17 10:11:45 UTC，`CARD_BASE=caa7ae63c6de1f575f6af669a846f2813b94f832`）。已核对 KUI-26 父链、签名头与末尾 DCO，回填其 SHA。核对 0043_email_lease、快照和版本。用 db:generate --name=email_expiry 生成 0044，journal 仅追加且时间递增，snapshot 前驱正确，仅增加两个可空带时区时间列与一个按 expires_at 的部分索引，表清单与 HEAD 一致。文档 N/A。
V01 以临时 PG 在 0043 插入旧行，临时 SQL 末尾注入除零得到 22012，原行、列及账本保持不变且索引未创建。恢复原 SQL 前滚并重跑，核对摘要、时间和次数，旧行只增加两个空值，SQL 无扩展或授权。对照快照、PG 列的类型、可空性和默认值、pg_index 有效索引的键与 pg_get_expr 原谓词。过期查询只选出成功和失败，排除处理中、待对账及无过期时间记录。V03 从包根核对类型及索引。另在临时 PG16 以 0041..0044 原 SQL 建表，构造 30003 行，ANALYZE 后原生 EXPLAIN ANALYZE DELETE 实测 Index Scan using internal_email_idempotency_sweep_idx，命中 2 行。剩余 30001 行，含 15000 条 blocked_reconciliation，容器核验已清理。
V01 至 V04 通过 38、8、11、14 项。隔离 megaui-next 重建健康，存活 GET/HEAD 及就绪 GET 均 200，私有路径 401。
CMD-01 12/12、CMD-03 13/13、CMD-02 12/12，六项脚本通过，含 247 条链接及 735 包与 14 项具名许可证例外。首轮 CMD-05 3992 通过、1 失败、6 条既有条件跳过。tests/guards/e2e-live-stack.test.ts:627 的 RN-45-04 模拟栈 7581 ms 返回 124，脚本对子步骤限制 1 秒，未暴露失败子步骤。同期有两个 Rust 构建，未据此推断根因，未发现与本卡变更关联。原条件独立精确重复 RN-45-04 三次全过，同代码同环境设置完整复跑该项 4297 ms 通过，未改脚本、超时或断言。保留时序风险，后续全量及远端 CI 继续观察。
全量 CMD-05 通过 3993 项，保留既有条件跳过 6 项，未改跳过条件。两次专用数据库容器均清理。
Codex 接受评审两项 P2，持久化断言未覆盖整份快照及 TS 端谓词全文。本轮额外以 tsx 加载实际 schema，用 PgDialect 渲染该索引谓词，逐字等于 0044 快照，剔除两列及这一个索引后两版 tables 深比较相等，TABLE_DIFF_OK、PREDICATE_OK。保留未来独立变更时 TS 与迁移可能漂移的风险。 本卡 SHA 由后续提交回填。

KUI-26（2026-12-17 09:12:15 UTC，`CARD_BASE=6bff4b2779098ae7cff866a8547735e5e183a463`）。已核对 KUI-31 父链、签名头与末尾 DCO，回填其 SHA。开工核验 0042_email_attempt、快照和对端版本。db:generate --name=email_lease 生成 0043。owner_id 取可空 text，lease_expires_at 取可空带时区时间戳，旧行保持无租约。created_at 是带时区时间戳，非空且默认 now()，旧行自动填入时间，无法推断首次发送时刻。journal、snapshot 仅按预期增加一个迁移和三列，时间递增且前驱相符，表清单未改。V01 以独占 PG 在 0042 插入旧成功行，临时追加除零命中 22012，中断后未加列且旧数据与账本均原样保留。恢复原 SQL 后前滚并重跑，核对账本摘要、时间和次数。检查 SQL 无扩展和授权、snapshot 及真实 PG 三列的类型、默认值与可空性。验证旧数据没有被认领，新认领 owner 正确且租约到期时间晚于创建时间，创建时间等于数据库事务时间，显式写空报 23502。V03 以包根导出检查 Drizzle 元数据。文档 N/A。
V01 至 V04 分别通过 37、8、10、14 项。隔离 megaui-next 已重建并健康，存活 GET/HEAD 和就绪 GET 均 200，受保护路径 401。
CMD-01 12/12、CMD-03 13/13、CMD-02 12/12，六项脚本通过，含 247 条链接及 735 包与 14 项具名许可证例外。
全量 CMD-05 通过 3991 项，保留既有条件跳过 6 项，未改跳过条件。两次专用数据库容器均清理。
评审 P2 已按仓内断言修正摘要。另用临时专属 PG16 从 0041、0042 插入已完成记录，单独事务执行原 0043 迁移，实测旧行 created_at = now() 为真，提交后写入一分钟租约并在同一语句中精确比对 lease_expires_at - created_at 等于一分钟，均通过，容器已清理。 本卡 SHA 由后续提交回填。

KUI-31（2026-12-17 08:38:28 UTC，`CARD_BASE=f6b77c3a0626a78efe656d7d8985527179a04477`）。已核对 KUI-22 父链、签名头与末尾 DCO，回填其 SHA。核对 0041_internal_email_idempotency、snapshot 链及对端版本。以 db:generate --name=email_attempt 生成 0042、journal 和 snapshot，补充仅用于本次迁移的临时默认值并在同一事务撤掉。0041 未发布也无应用写入，若有早期数据仍保留原键和状态。原记录无法推断请求或通道，以 unknown 表示无法识别，已知尝试数为 0。unknown 不匹配 SHA-256 十六进制指纹，后续状态机按指纹不匹配拒绝重复发送。迁移完成后新写入必须提供 request_fingerprint、provider、attempt_count。校验 journal 仅末尾增加一项且时间递增，快照只增三个非空列，EXPECTED_PUBLIC_TABLES 与上次提交一致，无扩展或授权。文档 N/A。
V01 以隔离 PG 自 0041 写入已成功记录，临时追加除零命中 22012，中断前后原两列和数据完全相同，账本无变化。原脚本前滚与幂等重跑后账本的顺序、摘要和时间正确。核对旧数据、快照、PG 各列类型、非空与无默认值，逐列传空报 23502 并命中对应列，完整插入一行。V03 包根 Drizzle 元数据校验，V01 至 V04 分别通过 36、8、9、14 项。重建隔离 megaui-next 后健康，存活 GET/HEAD 及就绪 GET 均 200，受保护路径 401。
CMD-01 12/12、CMD-03 13/13、CMD-02 12/12，六项脚本通过，含 247 条链接及 735 包与 14 项具名许可证例外。
全量 CMD-05 通过 3989 项，保留既有条件跳过 6 项，未改跳过条件。两次专用数据库容器均清理。
评审 P2 交接由 Codex 接受。KUI-11 新请求首次认领必须显式提供 attempt_count，建议首次为 1，后续认领递增。旧行 unknown、unknown、0 仅表示来源、指纹与历史尝试次数未知。 本卡 SHA 由后续提交回填。

KUI-22（2026-12-17 08:02:42 UTC，`CARD_BASE=ee888b30a0dc125f01b9510785faea94da1780c8`）。已核对 KUI-21 父链、签名头与末尾 DCO，回填其 SHA。核验 KUI-21 的 0040_user_presence、snapshot 链和双仓版本。db:generate --name=internal_email_idempotency 仅创建目标表，两个 text 列分别为 idempotency_key 非空主键和 state 非空。SQL 内无扩展和授权。journal 原项与 HEAD 完全相同，仅在末尾追加 idx 41，时间递增，snapshot 的 prevId 等于 0040 的 id，除标识和新增表外整体相同。生产文件含包根导出共五个，仍在已审写集与 M 范围内。暂不切换投递逻辑，后续列由 KUI-31、KUI-26、KUI-24 接续，授权和角色实测由 KUI-19 交付。文档 N/A。
V01 在独占 PG 升级，应用 0040 后保留 user_presence，临时迁移末尾注入 SELECT 1 / 0 触发 22012，核验无新表且账本不变。恢复原 SQL 重跑两次，以摘要、时间和行数核对账本，核对 snapshot、PG 真实主键、两列类型与非空性和最终表清单。两不同键可有相同状态，同键另一状态返回 23505，空键和空状态分别报 23502 并核对具体列。用原始 SQL 固定 0041 形状，后继迁移扩列后仍可独立重放。V03 以包根导出核对 Drizzle 元数据。V01 至 V04 分别 35、8、8、14 项通过。CMD-01 12/12、CMD-03 13/13、CMD-02 12/12，保留未改文件原有 lint 告警。六项脚本通过，含 247 条链接及 735 包与 14 项具名许可证例外。隔离 megaui-next 已重建并健康，存活 GET/HEAD 与就绪 GET 均 200，私有路径 401。
全量 CMD-05 通过 3987 项，保留既有条件跳过 6 项，未改跳过条件。两次专用数据库容器均清理。
评审 P2 为估计生产文件数少计一项导出，由 Codex 接受，以上按实际五个登记。 本卡 SHA 由后续提交回填。

KUI-21（2026-12-17 07:28:52 UTC，`CARD_BASE=acf9020b3c1d693a88133ade51f4e4be1bdce4c8`）。已核对 KUI-07 父链、签名头与末尾 DCO，回填其 SHA。开工核对 0039_rate_limit、snapshot 与对端版本 0.45.12。使用 db:generate --name=user_presence 生成 0040_user_presence.sql、单表增量快照及 journal。新表在包根导出，以非空单列主键 user_id 引用 user.id，按用户删除级联，last_seen_at 为非空带时区时间戳并有 B-tree。V01 临时 PG 先应用至 0039、插入一用户两种提供方的账号，再追加 0040，在临时 SQL 末注入除零，核对 22012、无残表及迁移记录不变。恢复原 SQL 前滚后重复执行，核对原字节摘要、时间和 journal。SQL 无扩展和授权，真实 PG 列、主外键、索引及 snapshot 均已核对。以两个账号的同一个 user_id 顺次 UPSERT，各次均一行且时间跟随更新。误用账号主键触发 23503，解除单个账号后保留记录，删除用户后清零。V03 从包根读取 userPresence 并核对 Drizzle 元数据，V04 回归既有包导出。业务接线由 KUI-09、KUI-27、KUI-33 承接，角色授权由 KUI-19 交付，本卡文档 N/A。

指定门按序通过 34、8、7、14 项。CMD-01 12/12、CMD-03 13/13、CMD-02 12/12，未改文件保留既有 lint 告警。六项脚本均通过，含 247 条链接、735 包与 14 项许可证具名例外。脚本重建隔离的 megaui-next 后健康，匿名存活 GET 和 HEAD、就绪 GET 均 200，受保护路径 401。
全量 CMD-05 通过 3985 项，保留既有条件跳过 6 项，未改跳过条件。两次专用数据库容器均清理。
评审 P2 由 Codex 接受。原估 4 个生产文件，实际 5 个，新增项为 schema/mega/index.ts 的包根导出，包含在已审写集且仍属 M。 本卡 SHA 由后续提交回填。

KUI-07（2026-12-17 06:56:31 UTC，`CARD_BASE=d862767f34e7d471ef4652c18dbb51518efdb542`）。已核对 KUI-32 父链、签名头与末尾 DCO，回填其 SHA。按开工次序复核 0038_doc_workspace、前驱 snapshot 与对端版本 0.45.12。pnpm install --frozen-lockfile 成功后按指定 Node 命令核对 Better Auth 版本严格等于 1.7.30，参考本地依赖的 get-tables 字段定义。GC-03 同步移植文件差异。经 db:generate --name=rate_limit 生成唯一 0039_rate_limit.sql、0039_snapshot.json 与 journal，不含扩展或角色授权。链式快照仅多出 rate_limit，独立 B-tree 与 pg_indexes 一致，主键和唯一键由数据库约束。包根导入的 rateLimit 同时核对 JS 四字段、必填类型、last_request 的 bigint 与毫秒数值读回。

四组指定门按序通过 33、8、4、14 项。首轮 client 组因 CI 未配置 DATABASE_URL 在收集前停止，改用独立临时 PostgreSQL 16 后重跑全部四组，复核容器已回收。迁移测试另外使用测试自有的独立 PG。在临时副本将 journal 截至 0038，追加 0039 并在索引语句后注入除零，核对 SQLSTATE 22012、表未创建且历史不变。恢复原字节后以真实 migrator 前滚，核对 hash、时间和重跑后记录不变，重复键得到 23505 及预期约束名。三万条未过期记录和一条过期记录经 ANALYZE 后，限量有序查询只命中过期行，EXPLAIN 选中 rate_limit_last_request_idx。迁移仅向前，无线上写入，非 owner 授权和生产接线交 KUI-19、KUI-08。

CMD-01 类型检查 12/12、CMD-03 lint 13/13、CMD-02 构建 12/12。lint 保留其他文件既有告警。六项脚本通过，含 247 条链接及 735 个包、14 项具名例外。重建隔离的 megaui-next 后进程健康，匿名存活 GET、HEAD 和就绪 GET 均 200，受保护路径 401。
T-1、T-3 全量 CMD-05 的 460 文件与 3983 项通过，4 文件及 6 项依现有条件跳过，不计入通过数。两套专属 PG 容器均已清理复查。本卡产品文档 N/A，授权由 KUI-19 交付。
终审一项 P2 由 Codex 复核。在另一临时 PostgreSQL 16 事务内应用本卡 0039 文件，装载相同三万条有效记录与一条过期记录并 ANALYZE。对不含 ORDER BY 和 LIMIT 的 DELETE FROM rate_limit WHERE last_request < $1 取 JSON EXPLAIN，实际为 Index Scan，命中 rate_limit_last_request_idx，Index Cond 约束 last_request。执行 DELETE RETURNING 后仅过期键被删除，精确保留 30000 行，回滚并复查专属实例已清理。定向测试保留分页选择场景。 本卡 SHA 由后续提交回填。

KUI-32（2026-12-17 06:18:40 UTC，`CARD_BASE=10a309b230abab5a006ce0858d78b42c264cce33`）。已核对 KUI-37 父链、签名头与末尾 DCO，回填其 SHA。KUI-37 已落地。按 R63 U63-01、U63-03 隔离独占目录的既有 .next 输出，TURBO_FORCE=true 执行 V01，构建 10/10，缓存命中 0，入口文件经 SHA-256 固定。V02 真实 standalone 一项通过。以测试专用的临时 PG 和随机运行标识确认进程归属，仅向直接启动的子进程传递所需配置。在线 GET 和 HEAD 就绪均 200，销毁专用 PG 并确认 ECONNREFUSED 后同进程三轮 GET 和 HEAD 就绪均 503、存活均 200。V03 检查直接启动的 node apps/web/.next/standalone/apps/web/server.js，最终指定命令 PID 93984。V04 发送 SIGTERM 后 6 毫秒 exit 事件精确为 code=143、signal=null，兜底清理前负 PGID 探测返回 ESRCH。V05 飞书停机两项通过。首次演练为 PID 92589、7 毫秒。随后的测试清理改为确认组已退出后不重复发信号，全部指定门从干净构建重新执行。未覆盖网络黑洞，未修改 instrumentation 或产品路径。配置指南同步具体命令、断库对照和 Next 16.5.1 主动退出判据。

T-5 全量 CMD-05 的 460 文件、3981 项通过，4 文件及其中 6 项按已有条件跳过，未计为通过。全量中 PID 8448 同样正常退出 143、13 毫秒，兜底前进程组不存在。独占构建入口摘要在定向验证前后和全量后均一致，专属临时 PG 及本轮隔离的旧构建目录已回收。类型检查 12/12、lint 13/13、构建 12/12，lint 仍有未改文件的预存告警。环境占位符、密钥、品牌、公共资源、247 条链接、735 包许可证与 14 项具名例外检查通过。按脚本重建隔离的 megaui-next 后健康，存活 GET、HEAD 与就绪 GET 均 200，受保护路径 401。

终审三项 P2 由 Codex 具名接受。全量 CMD-05 前须先执行指南中的 V01，避免缺失或使用旧产物。独立实测 V01 入口 SHA-256 为 b08ebebb0d2ff2348cc428e4a0f7814a06c7db502e107e7b58c0b59dab719d77。另复跑 V02，使用系统 ps 核对进程号与组号均为 17641，实际命令行的 Node 路径及 standalone 入口均匹配，lsof 核验该 PID 打开的 Node 可执行文件一致。24 毫秒主动退出 143、信号字段为空，V04 确认 ESRCH，入口摘要前后一致。保留子进程输出抑制，避免异常诊断带出连接串，接受启动失败时诊断有限的取舍。 本卡 SHA 由后续提交回填。

KUI-37（2026-12-17 05:42:53 UTC，`CARD_BASE=2dea6f6820c098046a56155ead32b5adb474cda8`）。已核对 KUI-06 父链、签名头与末尾 DCO，回填其 SHA。KUI-06 提交上的 Drizzle select 构造结果无 then，连接拒绝时 GET、HEAD 均误报 200。先加 V01 两项均失败，再改用 await execute。V01 通过两项，每个方法连续执行两次，PgDialect 核对四次均为无参 SELECT 1。V02 GET 成功 200，V03 GET 拒绝 503，V04 HEAD 成功 200，V05 HEAD 拒绝 503。GET 的响应字段、报错脱敏、HEAD 空体和双方禁缓存头均独立核验。真实拒连端口对照查询 ECONNREFUSED，修改后同一组 GET 和 HEAD 均为 503。按仓库脚本重建隔离的 megaui-next 后健康，在线匿名 GET、HEAD 就绪均为 200，禁缓存，存活均为 200，受保护接口仍为 401。双语 README 和配置指南区分存活与就绪，说明探针超时与连接释放的差别。未改 instrumentation、鉴权或池配置。独占 standalone 持续断库与停机演练由 KUI-32 承接。

T-5 全量 CMD-05 成功退出，459 文件通过、4 文件按既有条件跳过，3980 项通过、6 项既有跳过，未计作通过。专属 PostgreSQL 容器已清理，复扫为空。CMD-01 类型检查 12/12，CMD-03 lint 13/13，CMD-02 构建 12/12。环境占位符、密钥、品牌、公有资源、247 条相对链接、735 包许可证（14 项具名例外）检查通过。

初审 P2 已处理。按 GC-03 更新原路由头部差异说明。配置指南明确区分使用 readiness 的 HTTP 检查和联调 Compose megaui-next 的 TCP 7001 检查，后者在断库时仍可能 healthy。V01、真实拒连对照、静态门、脚本重建、HTTP 冒烟和全量复跑通过，测试及既有跳过数量均未变，复查临时容器已回收。保留既有连接池和超时行为，未覆盖网络黑洞。按 R63 约定交由 KUI-12 核对 Compose 表面。

终审一项 P2 由 Codex 接受并逐分支定位。apps/web/tests/unit/health-route.test.ts 第 14 行 GET 的第 20–22 行首轮 200 为 V02，次轮 503 为 V03。第 15 行 HEAD 在同处首轮 200 为 V04，次轮 503 为 V05。第 18 行分别安排成功与拒绝，第 41–44 行逐次校验两次调用及 SQL。四项均通过，报告按两个方法各一个用例汇总。 本卡 SHA 由后续提交回填。

R63 续接落地（2026-12-17 05:42:53 UTC 核验）。三文件签名提交 mega2 `c8adbd7423bf60ba8130f32f8a87ad087e615054`，megaui `284cd6312d65ece6cb5300a7d69ce0d22fe8b873`，单文件 plan-long 签名提交 `2dea6f6820c098046a56155ead32b5adb474cda8`。已对照 19 笔成员原始签名链与审批证据。两棵独立树各 247 条链接通过。两仓发布入口的签名和原始链校验均已实测。仓外收据 SHA-256 为 `fa1557faa563e8f3265705fd2f86840229760645ade25a39c4c601a6ac305d2e`。

R63 双审（2026-12-17 04:42:36 UTC）。Codex 具名接受 Claude Code 的八项 P2。M63-01、02 在 KRD-38 的测试与 ER-05 中逐项核验 KRD-04 移交场景、额外占用拒绝与两表快照，核查无参数清理仅供显式重置。M63-03 按续接规则，重锚必须重新双审与完整回放。M63-04 和 U63-04 校正账本摘要的版本、并行计划原始时间。U63-01、03 在 KUI-32 隔离旧产物、通过 TURBO_FORCE 禁用缓存读取、移除测试专属 PG 后确认拒连。U63-02 在 KUI-12 表面③记录 health 断库改回 503 对 Compose 健康检查的影响。Codex 的两项 P2 同样由 Codex 具名接受。M63-01 的 VER4 在调用重置前已追加占用，锁表与重验另以源码和调用路径证明，不把该回归当作两会话同时写入。U63-01 按 KUI-28 生产脚本执行，JSON 内部只有小写摘要字段 handoff_bundle_sha256，DEP_KUI_05_BUNDLE_SHA256 为文件外传递的值。

R62 评审处置（2026-12-17 04:33:47 UTC）。两份报告各有一项 P1，未放行。Codex M62-P1-01 修正 KRD-38 自动恢复接口，增加已有占用变更回归。Claude Code U62-P1-01 以本仓锁定的 Next 16.5.1 源码与现有 standalone 实测为准。独立子进程的 livez 200 后发送 SIGTERM，11 毫秒后主动退出 143，进程组为空。仅作计划前提核验，不计为 KUI-32 正式断库验收。M62-01、M62-02、M62-P2-01、U62-02 至 U62-04、U62-P2-01 修正 108 节点、37 卡、里程碑与依赖。U62-01 逐项核对健康与失败状态码。U62-P2-02 更正探针事实、代码目录及测试矩阵。

R61 评审处置（2026-12-17 04:21:27 UTC）。Claude Code 通过，Codex 对 megaui 提出一项 P1，未放行。U61-P1-01 与 U61-01 分拆就绪断言。原 01–07 对应 KUI-37 A01–A07，08–09 对应 KUI-32 V01 与 V03，10–17 对应 KUI-32 A01–A08，18–19 对应 V04 与 V05。V02 另计运行入口。KUI-06 历史证据所指的 KUI-32 路由改动转交 KUI-37，保留原停机回归，不追加例外。M61-01 与 U61-03 将两仓续接依赖改回开放并同步状态时间。M61-02 与 M61-P2-01 将旧摘要保留在 R60 核验记录，新签名摘要与收据待续接落地后回填。M61-03 明确变基后重新双审和回放。Codex 具名接受 U61-02 的限制，本次沿用数据库连接池的超时设置，在探针文档说明网络黑洞时的风险，不声称 kubelet 超时会取消服务端请求。

R61 续接核验（2026-12-17 04:06:50 UTC）。已回放 19 笔原成员提交及两仓 R60 冻结稿、签名基线与双审文件摘要。逐卡比对结果 19/19，仓外回放清单 SHA-256 为 `9e0e211f3bda15309d38356515b4da447b6cc39136b10b573c738a3b06a5e01a`。下两卡须待 R63 双审与三笔治理提交完成后执行。

KUI-06（2026-12-17 03:59:34 UTC，`CARD_BASE=8176add6aa821e77a186ce9f814a010a49712d92`）。已核对 KUI-20 父链、签名头与末尾 DCO，回填其 SHA。双仓 0.45.12，数据库账本末项 0038_doc_workspace。增加纯内存存活路由，响应只含配置应用名和固定状态，匿名放行使用完整路径，既有健康检查不变。VER1 新增三项通过，模拟数据库不可用，GET 和 HEAD 均为 200，防缓存头完全匹配，HEAD 无响应体，不访问数据库和会话，子路径仍受保护。VER2 既有认证中间件 18/18。VER3 三分支检查 rg 返回 1，无数据库引用。VER4 Libra 差异为空，另取 CARD_BASE 的 instrumentation.ts 与工作树逐字节相同。

CMD-01、02 均 12/12，CMD-03 为 13/13，六项静态脚本通过，含 247 条相对链接和 735 个包许可。依仓库指令运行 reload-megaui-next.sh，专属 Compose 的 Web、协作服务、PostgreSQL 和 RustFS 健康。匿名实测 GET 与 HEAD livez 均 200 且 Cache-Control 精确匹配，GET 仅 application 和 status，HEAD 空体，同级保护检查 livez/private 为 401，health 为 200。配置指南同步。干净 standalone、断库对照和全量由 KUI-32 承接。

额外以 Node 进程直接调用原路由函数，分别预热千次再测一万次，不含网络及中间件。GET 平均 0.0077 毫秒、P95 为 0.0112 毫秒，HEAD 平均 0.0011 毫秒、P95 为 0.0010 毫秒。常态在 1 毫秒以内，单次最高分别为 4.29 与 1.36 毫秒，不能据此声称每次必达。两条路径均无外部 I/O。

复审发现已存在的健康探针问题。用本地未监听端口作隔离数据库目标，现有 Drizzle select 构造器的 then 为 undefined，GET 和 HEAD health 均回 200，同进程同一连接池的 SELECT 1 实际报 ECONNREFUSED。原计划关于已执行查询的假设有误。KUI-06 明确不改 health，本卡先在配置指南披露限制，KUI-32 开工前需调整其就绪验收实现范围，并同步 README 双语用法。测试模拟入口已改用真实 existing 模式，逐项清理调用记录。指定门、静态检查、重建与实际 HTTP 检查复跑通过。
终审两项 P2 由 Codex 接受，限本卡的无库存活契约。KUI-32 在完成配对计划双审修订、将 health 真实查询、回归与双语根 README 纳入同一就绪行为轴前不得开工。接受上述本机计时峰值的限制，未将超出预算的个别调用计为低于 1 毫秒。 本卡 SHA 由后续提交回填。

KUI-20（2026-12-17 03:46:19 UTC，`CARD_BASE=b5738d47a56d2fcc1e4b2e69ad24975f25862fda`）。已核对 KUI-18 父链、签名头与末尾 DCO，回填其 SHA。配对版本均为 0.45.12，账本末项 0038_doc_workspace。切换到协作应用工作目录直接以 Node 运行入口。配置指南同步 UID、工作目录、探针与信号退出语义。EX-03 以原命令分别在断言后向 FD3 记录，汇总排序比对 V01 至 V12 全部仅一次。V01 以独立键 KUI20 构建新候选 sha256:eddc7a0d9624edb2498a6f8f9081aad492e20ecfc840cc870dfe970d7cab9df5，所有独立消费都先校验固定键、标签和实际 ID。V02 镜像 Cmd 四项精确匹配，另从容器内读取 /proc/1/cmdline 核实 PID 1 依次为 node、--import、tsx、src/index.ts。

V03 就绪精确 200 后发 TERM，V04 至 V07 在清理前分别实测 exited、退出码 0、OOMKilled 为 false、3 秒。V08 至 V10 另一实例处于 running 时发 KILL，有界轮询得 exited、退出码 137。V11、12 UID 1001 和指定 TSX 配置均正确。以新键重跑 HTTP 探针基线，初始就绪、健康、末次就绪均为 200，未发现模块加载错误。启动中一次空响应未计为就绪。

另在 TERM20 实测共用夹具准入。独立 Bash 中真实 create 后丢弃 ID 并报错、创建后立即发 TERM、目标 start 返回非零三种注入退出分别为 1、130、1。每次实际命中完整 ID、本轮标签的容器及网络清零，容器和网络完整 ID 及卷名全清单与预存哨兵状态、标签均不变，清理哨兵后恢复原清单。CMD-01、02 各 12/12，CMD-03 为 13/13，六项静态检查通过，含 247 条相对链接和 735 个包许可。未改 Web 应用，未触发全量。
复审 P2 由 Codex 接受并实测边界。另一容器刚 start 就发 TERM，3 秒后仍 running 且就绪 200，再发 TERM 后退出 0。信号处理器注册前的窗口仍可能错过停机请求，容器平台须保留超时强制终止兜底。就绪后 TERM 与 KILL 谓词均已逐项通过，不推断进程启动最早阶段也能优雅终止。完成复核后按固定键再核对 KUI18、KUI20 身份，各自仅按唯一临时标签释放，复扫两标签均为空。 本卡 SHA 由后续提交回填。

KUI-18（2026-12-17 03:41:17 UTC，`CARD_BASE=14aa9fcb0132d9e146befe613cc18e054c2dd38a`）。已核对 KUI-05 父链、签名头与末尾 DCO，回填其 SHA。配对版本均为 0.45.12，账本末项 0038_doc_workspace。EX-02 按原命令逐入口用独立 FD3 写入，排序后与 V01 至 V24 的固定行集逐字节一致，24 项均只出现一次。V01 实建只读记录 KUI18，镜像 sha256:1f69173041aef99a2483dad165ee9c6a778fc7106f071e6859a35722404ace04。每个独立入口先核对固定键、唯一标签和实际 ID，保留给 KUI-20 对照。V02 容器 id 为 1001，V03 User 为 1001:1001，V04 检出指定 TSX_TSCONFIG_PATH，源码两条配置一致。

V05 至 V08 真实进程在 30 秒总预算内通过初始就绪、健康、最终就绪三个精确 200，首次轮询空响应未计成功，日志无模块缺失。V09 至 V18 两个 TCP 服务均实际接收连接，静默与只发 200 头时各 3 秒超时，curl 均返回 28，状态依次 000、200。V19、20 服务端命中且精确 302，未跟随。V21 至 V24 禁网下以 UID/GID 1001 确认全局 Corepack 缓存路径正确、可读不可写，pnpm 版本 10.32.1。额外在禁网容器的协作包目录用 node --import tsx 导入 @megaui/core，输出 MODULE_OK。

HTTP18 复用夹具的准入注入在正式验收前完成。独立 Bash 包装 docker，先建异标签的容器和网络哨兵，每轮预查随机标签为空。实际 create 成功后丢弃 ID 并返回失败、创建后立即向受测 shell 发 TERM、目标容器已创建时令 start 返回失败，命中完整 ID，脚本依次退出 1、130、1。每次按本轮标签复扫均为容器 0、网络 0。全局容器和网络的完整 ID 及卷名清单前后相同，预存哨兵 ID、状态和标签不变，释放哨兵后恢复最初清单。CMD-01、02 各 12/12，CMD-03 为 13/13，六项静态脚本通过，含 247 条链接与 735 个包许可。单独修改协作服务 Dockerfile，未触发全量。直接 Node 入口及信号生命周期由 KUI-20 承接。 本卡 SHA 由后续提交回填。

KUI-05（2026-12-17 03:27:49 UTC，`CARD_BASE=e67264dbc9a45b4e06fcb6f0494390608e5ac891`）。已核对 KUI-04 父链、签名头与末尾 DCO，回填其 SHA。配对版本 0.45.12，数据库账本末项 0038_doc_workspace。将协作服务的 tsx 从开发依赖移入运行依赖，以 pnpm 10.32.1 的 CMD-10 生成根锁文件，完整解析前后内容对照仅该 importer 的分类改变，声明范围 ^4.23.15 与解析版本 4.23.15 均不变。安装仍有既有的间接依赖弃用和 React 19 peer 警告。VER1 冻结安装确认锁文件已同步，VER2 实测生产依赖唯一，VER3 在协作包内通过 tsx 导入 @megaui/core 并输出 OK。协作服务 src 下七个文件 69 项测试通过。

CMD-01、02 各 12/12，CMD-03 为 13/13，八条原有警告位于未修改文件。六项静态检查通过，覆盖 247 条相对链接和 735 个包许可。没有改动 Web 应用依赖或配置。容器复核由 KUI-18 承接。

T-1 触发 CMD-05。首轮 3974 项通过，仓库生产文件扫描在另一个仓库递归遍历构建目录期间超时。停止该遍历后扫描由约 9.7 秒降到约 0.4 秒，相关守卫 113/113。第二轮 3974 项通过，模拟实时栈脚本 RN-45-08 遇到超时状态 124，该脚本的八项隔离复跑全过。两次均仅一个超时，无断言修改或超时调整。最后将编译与启动脚本测试错开，同一候选、相同单工作进程设置、新建隔离 PostgreSQL 16 和临时目录，完整复跑 457 文件 3975 项通过，零失败，协作服务 src 69 项和 room-lock 7 项共 76 项均执行，两项超时用例分别用时 440 毫秒及约 61 秒通过。四个手动或实网套件共六项沿用原条件跳过。各轮候选双文件 SHA-256 一致，专属容器与临时目录均已清理。
复审两项 P2 已核实。上文按目录区分测试数量。KUI-05 的安全影响仅限运行依赖分类，原卡合并描述的非 root 与进程信号保障仍各由 KUI-18、KUI-20 负责，不在本次验收内。 本卡 SHA 由后续提交回填。

KUI-04（2026-12-17 02:10:05 UTC，`CARD_BASE=79d56f41290c7ee621ea92f4f22d7d9800b247d6`）。已核对 KUI-34 父链、签名头与末尾 DCO，回填其 SHA。配对 0.45.12，账本末项 0038_doc_workspace。生产环境在解析权限策略前拒绝开发开关，非生产显式开启时保留原有策略。协作服务器监听完成后才就绪，停机共享同一清理 Promise，开始即在传输层关闭新 WebSocket 升级请求，留 250 毫秒供最后探测，随后调用 Hocuspocus 关闭监听并清理。首次终止信号启动一次总计时，默认 10000 毫秒，允许 500 到 60000 的整数。按期退出 0，超时或错误退出 1。配置说明已列出用法、边界与配套 Compose 切换。

VER1 八项通过，分别覆盖生产开关拒绝、开发环境实际票据连接、应用监听尚未完成时 503、就绪 200 及进入排空立即 503 且健康 200、在途授权完成、临时断连后重连、在线客户端真实子进程双信号一次清理退出 0 和模拟清理挂起超时退出 1。VER2 飞书模式 36 项、VER3 服务器集成 7 项、VER4 内部 API 3 项全部通过。另跑协作服务七文件共 69 项通过。补充直启未替换方法的 Node 进程，生产误配退出 1 并含指定错误，正常进程监听后就绪与健康均为 200，SIGTERM 后就绪 503、健康 200，再发 SIGINT 后只记录一次停机，约 260 毫秒退出 0，进程已回收。

CMD-01、02 各 12/12，CMD-03 为 13/13，协作服务无新增警告。六项静态检查通过，含 247 条链接和 735 个包许可。不触发全量，未改 Web 应用。生产 Compose 仍需由 mega2 配套移除开发开关，单卡不发布。

初审发现排空时在认证钩子抛错会让编辑器收到永久拒绝。以真实 Provider 复现一次错误回调后改用升级钩子断开传输。相同测试现能重连替代服务并完成同步，无认证失败。另一用例在授权回调内启动排空，原认证正常完成。CLI 正常退出用例有已同步的在线文档，停机预算下限提高到 500 毫秒，配置变量表已登记，样例清单明确为常用配置。env.example 不在此卡写集，未增加可选变量。全套指定测试、直启联调和静态门均复跑通过。
补充断言排空期旧服务不能完成同步，替代实例上线后才成功。HEAD 就绪检查与 GET 同状态且响应体为空，排空时实测 503。配置说明两处均将 env.example 标为常用样例。指定测试与七文件共 69 项、原入口进程实测和静态检查复跑通过。
终轮复审的两项 P2 由 Codex 记录。接受已有文档尚在卸载且另一授权恰在关连扫描后成功时可能走超时退出 1 的剩余风险。现有测试覆盖在途授权在窗口内完成和在线文档正常收尾，未重现上述竞态，超时保护仍有效。另在仓外以真实入口替换底层监听和销毁，截获信号处理器设置的时限，未设置、空串、499、60001、500.5 和非数字均回退 10000，500 和 60000 均按原值生效，八项通过。 本卡 SHA 由后续提交回填。

KUI-34（2026-12-17 01:51:48 UTC，`CARD_BASE=877405c76370797825e50ee0addfc965398abca2`）。已核对 KUI-30 父链、签名头与末尾 DCO，回填其 SHA。本卡只做验证和计划同步。配对 0.45.12，账本末项 0038_doc_workspace。独立轮次 313958e2ae0a306c5cb76f9ed9bf1592 从 01:47:28 到 01:47:46 UTC 完成 VER1 至 VER7。VER1 按固定键 KUI16、只读记录与守护进程核验镜像 `sha256:9798f9fa883bf222037d0f2bb5d1dd0f9e63394869cf57f19b1c11dad3d0d783`。沿用数据库夹具七项已通过的故障注入，两个实例均退出 0、无 OOM，迁移 39/39。VER2 持锁快照确认冷库不存在。VER3、4 在同一快照确认维护库中 PID 76 持有目标双键锁一把，kui34-init-a 与 kui34-init-b 各带本轮后缀，分别有一个会话被它阻塞，共两个互异等待 PID。VER5、6 确认 PG17 数据目录为 tmpfs、零匿名卷。VER7 核对预删和清理后发布观测，按本轮标签盘点，容器、网络和卷清单均归零。上述耗时含栅栏与退出，低于两项预算。

VER8 单独执行原负控入口，注入首次网络检查传输错误，受测 VER1 非零退出，首次检查前旧观测已删除，失败后未再生成。八项均通过后按固定键再次核对并释放最后一次消费的 KUI16 标签，按标签复扫为空。CMD-01、02 各 12/12，CMD-03 为 13/13，静态脚本六项通过，含 247 条链接及 735 个包许可。未触发全量。
复审 P2 由 Codex 补核，筛选本轮标签无法独立排除匿名卷。以运行中 PG 容器 Mounts 直接断言和删除容器时同时删除匿名卷为依据，最终再与 KUI-16 七轮注入前的全局容器、网络及卷名清单比对，逐字节一致。 本卡 SHA 由后续提交回填。

KUI-30（2026-12-17 01:47:01 UTC，`CARD_BASE=2827d55d03831589711e6187e11e68d88ba392b6`）。已核对 KUI-16 父链、签名头与末尾 DCO，回填其 SHA。本卡为验证卡，只写三份计划文档。配对 0.45.12，账本末项 0038_doc_workspace。VER1 从只读记录按固定 KUI16 键核对标签、镜像 ID、守护进程，沿用已通过七项异常注入的数据库夹具。在同一轮 bbcd2812cc44f2b8d7c4797dcad72510 中使用全新 PG17 tmpfs 和 FIFO 维护会话，目标库尚不存在时一次数据库快照显示 PID 76 持有一把目标维护锁，两个 application_name 各对应一个被它阻断的等待会话，互异等待 PID 数为 2，两个容器当时均在运行。栅栏释放后两容器均完成，VER1 全程 22 秒，低于 30 秒栅栏及 120 秒退出上限。清理后容器、网络、卷盘点均空，原子写入单份观测。VER2、3 各自核对退出码均为 0，VER4、5 各自核对无 OOM，VER6 实际迁移 39 条与账本 39 条一致，VER7 重新核对两个完整容器 ID 互异，VER8 复核 VER1 根据容器起止时间计算的重叠结果为真。全部复用同一轮观测，未改产品代码。KUI-34 仍需此镜像。

CMD-01、02 各 12/12，CMD-03 为 13/13，六项静态脚本通过，含 247 条相对链接和 735 个包的许可检查。未触发全量。
复审一项 P2 由 Codex 补记。两容器均在创建后核对镜像 ID 为 `sha256:9798f9fa883bf222037d0f2bb5d1dd0f9e63394869cf57f19b1c11dad3d0d783`，即 KUI-16 候选。VER1 从 01:43:54 到 01:44:16 UTC，观测仅保留重叠结论，未保留四个原始时间戳。 本卡 SHA 由后续提交回填。

KUI-16（2026-12-17 01:42:38 UTC，`CARD_BASE=a870900a88b241ec27ec4396f47d8fae4c743a13`）。已核对 KUI-03 父链、签名头与末尾 DCO，回填其 SHA。基线 0038_doc_workspace、配对 0.45.12。base 阶段将 Corepack 缓存改为全局可读，db-init 使用冻结安装的工作区 tsx 与数据库包 drizzle-kit，关闭 Corepack 联网，取消动态加包和占位命令。更新两份产品文档，说明旧命令覆盖、会话连接约束和配套 KRD-19、28。未改 Compose 和运行角色。

EX-01 共用入口按原断言逐项输出至描述符 3，排序后与 25 个固定编号逐行 cmp 相同，均通过且各一次。V01 构建并核验镜像 `sha256:9798f9fa883bf222037d0f2bb5d1dd0f9e63394869cf57f19b1c11dad3d0d783`，登记 KUI-30 与末位 KUI-34 为消费者。V02 实际 UID 1001，V03 镜像用户 1001:1001，V04 默认命令四项逐字匹配，V05 缓存路径正确，V06 断网非 root 可读，V07 未匹配动态装包。V08 同一镜像首次初始化 PG17 成功，V09 重跑退出 0，V10 正常重跑未命中失败断言，V11 目标库查询返回 1。V12 仅改为不可达管理地址后退出 1，V13 前后逻辑备份摘要相等，V14 标准输出为空，V15 标准错误逐字节只有 migration_admin_connect_failed 加 LF，V16 正控同名目标连接至少两次，V17 负控未新增。V18 预占标签拒建，V19 失败不签发，V20 拒绝替换标签与 ID，V21 拒绝缺失记录，V22 拒绝权限变化，V23 拒绝镜像漂移，V24 拒删漂移镜像。V25 禁网运行 drizzle-kit 0.31.11 与 drizzle-orm 0.45.4。一次性容器、网络和临时文件均已清理。

三组容器工作流、联调栈与构建上下文守卫 34 项均通过。CMD-01、02 各 12/12，CMD-03 为 13/13，仅八条未改文件既有警告。六项静态脚本通过，含 247 条链接和 735 个包的许可检查。本卡不触发全量。
已在独立项目按要求执行 reload-megaui-next.sh，旧版 Compose 覆盖入口的 website-db-init 退出 0，megaui-next 与 megaui-collab 均 healthy。

初审发现缺少数据库夹具故障注入实证，已补跑。用独立 Bash 的 docker 包装器对原 DB16 注入，先建立异标签的容器与网络哨兵，预查每轮随机标签为空。第一版包装器的变量与目标地址同名，job 故障未注入，验收器拒绝记分。修正后七次均验证实际完整资源 ID 和命中记录。内部网络创建、PG 容器启动、初始化器 create 成功但客户端不返回 ID 并报告失败，三个退出码分别为 47、47、1。相同三处创建后立即向受测 shell 发送 TERM，分别退出 130、130、130。另在目标初始化器已创建时注入 start 返回非零，脚本退出 1。七轮单独复扫均为本轮容器 0、网络 0，全局容器及网络完整 ID 与卷名清单前后逐字节一致，异标签哨兵 ID、状态和标签均不变。最后释放哨兵并复扫，清单与建立哨兵前完全一致。沿用 V01 实际构建记录，对 V02 至 V25 再做一次逐入口固定键、标签和 ID 核验后实测，独立 FD3 结果与 V01 合并复核 25/25。

联调栈另行从同一 Dockerfile 以 Compose 构建 website-db-init，已核对退出容器 Image 与该项目构建结果均为 `sha256:f64d58cb78fcc10d1ba441b3426a20d11ab6f8e196ba74504d03f9b85ffff9d2`，用户 1001:1001，镜像默认命令指向加锁入口。该 Compose 构建与固定候选独立。已补充 OrbStack 模板由 KRD-44 切换，并重跑静态门和链接检查。
复审通过。Codex 接受一项 P2，本地从仅属主可读的源码构建可能导致 UID 1001 无法读取，须保证构建输入可读。已测工作区可正常启动，KUI-28 按计划用 umask 022 解包再构建。 本卡 SHA 由后续提交回填。

KUI-03（2026-12-17 01:23:47 UTC，`CARD_BASE=d585735f7ae1af4d54335f74c9fd96d9c70e763d`）。已核对 KUI-25 父链、签名头与末尾 DCO，回填其 SHA。以 0038_doc_workspace、配对 0.45.12 为基线，原 db:migrate 保留，新 db:migrate:locked 使用既有 tsx 运行，迁移代码只依赖 Node 内置模块、pg 和 drizzle-orm。未改历史 SQL、导出面或 Web 运行入口。维护库和目标库分别在专用连接上按目标库名加锁，成功立即重置 lock_timeout。显式管理连接失败只输出固定诊断，目标库不存在时的建库竞争需在解锁前重新验证连接。已在包说明、环境样本及配置指南说明迁移凭据隔离、超时默认值及失败处理。

VER1 在一次性 PostgreSQL 运行十一项集成用例。通过 pg_locks 和 pg_stat_activity 观察两个完整进程以不同身份同时等待同一把维护锁，释放后分别以 0 退出，带双引号的库名正确转义，迁移记录数与 journal 一致。已有库加不可达显式管理 DSN 得到退出 1、空标准输出、标准错误仅 migration_admin_connect_failed 加 LF，跳过管理路径的临时变异则退出 0。合成 42P04、23505 和权限错误验证分类及连接核验。另测锁后重置、持锁者被 SIGKILL 后存活进程接手、等锁期间 SIGTERM 返回 143、真实等锁至少 30 秒后超时、非法输入拒绝与脱敏。临时变异及隔离容器均按夹具清理。VER2 既有迁移 32/32，VER3 导出 13/13，VER4 基线缺脚本，改后 KUI03_SCRIPTS_OK。附加环境样本检查 2/2。

初次 lint 提示 finally 中抛错，提取解锁结果校验后重跑。CMD-01、02 各 12/12，CMD-03 为 13/13，八条既有警告均在未修改文件。六项静态脚本通过，含 247 条相对链接、735 个包许可检查。

补充回归覆盖管理连接无响应、TLS 选项与会话丢失。真实本机无响应 TCP 端点耗时约 10 秒，带 sslmode=require 的不可达管理 DSN 同样只写单行固定诊断。等待中的目标锁会话被测试库单独终止时，进程以 1 退出并仅输出 migration_failed。驱动与 URL 对保留字符有不同解码时在建库前拒绝，补测 %2F 和 %23，文档注明需要可解析的主机、库名，以及管理与迁移角色不同时预先由管理员以迁移角色为库所有者建库。信号时客户端主动结束并以 5 秒计时器限制清理。未改 Web 应用代码，原 db-init 容器入口升级归 KUI-16。
T-1 触发 CMD-05。独立 PG、临时目录与单工作进程下全量 456 文件 3967 项通过，零失败，四个手工或实网套件的六项依原条件跳过，十一项新增集成检查均执行。六个文件前后 SHA-256 一致。测试专用 PG 和临时目录已回收。

复审 P2 三项由 Codex 记录。接受一般失败仅给固定诊断的排障限制，以免驱动信息泄露。tsx 来自根工作区 devDependencies，部署需完整安装的镜像，KUI-16 实测默认入口与离线运行，KUI-12 复核来源。性能补测直接取候选的 withLock、releaseLock，在隔离测试库两条已建本机连接上依次执行两阶段空操作共八次往返，预热十轮后测一百轮，无竞争时合计平均 1.57 ms、中位 1.43 ms、P95 为 2.14 ms、最高 7.39 ms。常态低于 5 ms，接受个别峰值超过预算的风险，非生产网络延迟保证。 本卡 SHA 由后续提交回填。

KUI-25（2026-12-16 23:50:41 UTC，`CARD_BASE=de95d0c93ebf0876ea0b626bc5b903bdaf2f72dd`）。已核对 KUI-29 父链、签名头与末尾 DCO，回填其 SHA。复核 0038_doc_workspace、配对 0.45.12、真实工作流生成、上传与平台判定。保留原五例，新增七例，VER1 合计 12/12。使用 jq 1.7.1 执行发布脚本与平台判定。在仓外临时目录中限制 PATH 为 jq，使用 Docker 函数替身，不访问守护进程及外部 registry。验证实际生成的三个引用及六字段、当前尝试与过期尝试，基于实际输出注入错误命名空间、额外行与多摘要。完整索引、含两条 unknown/unknown 证明的索引均通过，分别缺少或重复架构、大小为零时返回 1，缺摘要时 jq 对非字符串执行 test 返回 5。初测曾误认为类型错误也返回 1，已单独断言，并保留返回 1 的结构残缺检查。

仓外复制受测文件和说明，原版 12 项通过。移除协作镜像、固定上传尝试编号、错绑尝试号、对重复架构去重、放行零大小、替换命名空间、向数组追加引用、注释掉输出、删除 Linux 过滤、向文件追加额外行，十种工作流变异均触发失败。目录已清理。当前自托管 CI 未显式安装 jq，使用的 runner 是否具备该工具须在提交远端前复核，不允许跳过。CMD-01、02 各 12/12，CMD-03 为 13/13，八条警告均在未修改文件。六项 CI 静态脚本通过，含 247 条链接和 735 个包许可检查。

最终候选中当前与过期 metadata 共享同一校验函数，执行脚本前的 Docker 替身核对两个输入引用及按摘要读取的对象。除了直接提取 jq 判定器，还用缺架构索引执行完整脚本并断言命令中止。仓外额外变异为吞掉 jq 失败、按 latest 读取索引和省去创建索引的输入引用，均由守卫拒绝。最终原版和十三个变异分别取得预期结果。
T-4 触发 CMD-05。独立 PG、临时目录与单工作进程下全量 455 文件 3956 项通过，零失败，四个手工或实网套件的六项依原条件跳过，十二项工作流检查均执行。工作流与守卫哈希未变。测试专用 PG 和临时目录已回收。

Codex 具名接受最终复审两项 P2。自托管 runner 的 jq 依赖仍须推送前核对，缺失须处理，不能跳过。元数据守卫从注入的测试标签验证 ref 值，没有固定其上游映射，本次解析实际 YAML 已确认发布步骤 REF_NAME 来自 github.ref_name。KUI-15 的独立本机镜像索引测试已逐一核对四个标签。 本卡 SHA 由后续提交回填。

KUI-29（2026-12-16 22:26:44 UTC，`CARD_BASE=1c253aa9d68b6ae621f289f4841e8d5c345f022d`）。已核对 KUI-15 父链、签名头与末尾 DCO，回填其 SHA。复核迁移末项 0038_doc_workspace、配对版本 0.45.12 与发布工作流。旧树 VER1 缺少上传步骤、VER2 未命中部署说明。新增步骤后 VER1 输出 KUI29_UPLOAD_ARTIFACT_OK，VER2 同时命中制品名称和不可变引用。解析 YAML 与父提交逐项比较，仅增加末尾上传动作，路径恰好包含两个文件，名称含 run_attempt，保留期 90 天、无文件报错。生成脚本与 KUI-15 本机实测字节一致，真实上传和下载由最终发布验证。配置指南说明按成功尝试配对元数据和三镜像索引。

既有工作流守卫 5/5。CMD-01、02 各 12/12，CMD-03 为 13/13，八条警告均在未修改文件。六项静态脚本通过，含 247 条链接和 735 个包许可检查。
T-1 触发 CMD-05。独立 PG、临时目录与单工作进程下全量 455 文件 3949 项通过，零失败，四个手工或实网套件的六项依原条件跳过，必需项均执行。工作流与配置文档哈希未变。测试专用 PG 和临时目录已回收。 本卡 SHA 由后续提交回填。

KUI-15（2026-12-16 21:53:10 UTC，`CARD_BASE=de4137e020521493a2606670386130020f921c27`）。已核对 KUI-02 父链、签名头与末尾 DCO，回填其 SHA。复核 0038_doc_workspace 和对端 0.45.12 基线。比较工作流解析结果，仅更改 docker 作业的发布脚本，前置双仓门、六原生构建、标签策略和上传步骤不变。旧脚本两项 VER 均因缺失制品名失败，改后原命令分别输出 KUI15_METADATA_GENERATION_OK 与 KUI15_DIGEST_IMAGETOOLS_OK。使用创建索引时写入的描述符获取不可变摘要，按该摘要检查结构、描述符与排序后的 Linux 架构，保留逐个标签 inspect。三镜像全部验证后再生成三条引用及六字段元数据。元数据的 ref 取标签名，workflow 取文件路径，与终态校验一致。

对真实 YAML 提取的发布脚本做 bash 语法和行为测试，Docker 命令以隔离夹具模拟，实际执行 jq。可选标签开、关两种情况都通过，包含双架构和两份来源证明，逐字节校验三条镜像引用、六字段和调用次数。缺失任一架构、重复架构、缺 platform、缺 size、缺 digest、缺 manifests、错误容器类型、空索引描述符、非法摘要、命名空间空格、额外或缺失输入、创建失败、读取失败 15 项均拒绝且不生成清单。发现旧版 Bash 对独立条件的退出行为有差异后，改为显式拒绝并重新验证。真实 registry、凭据和原生双架构推送由最终 Docker D 验收。

CMD-01、02 各 12/12，CMD-03 为 13/13，八条警告均在未修改文件。六项 CI 静态检查通过，含 247 条相对链接、735 个包许可检查。T-1 命中 CMD-05。首轮 3949 项通过，运行期间调整了异常处理，不作为最终验收。
在最终脚本上重跑 VER、行为夹具、静态门与单工作进程、独立 PG 的 CMD-05，前后校验工作流 SHA-256 未变。全量 455 文件 3949 项通过，零失败，四个手工或实网套件的六项依原条件跳过，必需项均执行。测试专用 PG 和临时目录已回收。

Codex 具名接受 Claude Code 提出的一项 P2，并补充本机实测。Buildx v0.37.2 支持 imagetools create --metadata-file。以空 Docker 客户端配置、仅 127.0.0.1 监听的临时内存服务、六个合成 OCI 清单和测试版本 v0.0.0 运行原发布脚本，真实 Buildx 对三种镜像分别创建四个标签并按不可变引用读取索引。三份 containerimage.descriptor 的 digest 与逐字节计算的 SHA-256、三条制品引用和每组四个标签一致，双架构和六字段逐项相符。服务与临时目录已回收，无外部推送。托管环境的 Buildx 由 setup-buildx-action 安装，具体版本仍须在最终发布核验。 本卡 SHA 由后续提交回填。

KUI-02（2026-12-16 20:39:21 UTC，`CARD_BASE=e330e6e64b9d3a085a2af5c83c7ed74c1a793de0`）。已核对 KUI-01 父链、签名头与末尾 DCO，回填其 SHA。前次候选因两份 README 的发布说明仍指向本机而未通过评审，本轮已同步双语 README 和配置指南，保留评估栈本地访问说明。基线 0038_doc_workspace，配对版本 0.45.12。复查构建参数、Web 运行时布局、URL 解析与测试栈。对比工作流 YAML，六个矩阵组合中仅 Web 的 amd64 与 arm64 两项 build_args 置空，发布门、版本、其他目标和推送条件不变。远端镜像行为由最终发布验证。

VER1 在旧矩阵和旧说明下五项均失败，改后五项全通过，覆盖两架构、工作流目录及双语镜像说明。VER2 三分支检索 docker.yml 和整个工作流目录均返回 1，零命中。CMD-01、02 各 12/12，CMD-03 为 13/13，八条既有警告均在未修改文件。六项 CI 静态脚本通过，含 247 条链接与 735 个包许可检查。另核对两份 README 的新增链接、运行时变量与评估栈原地址。ER-06 三个校验器各拒绝七项负控。
T-1、T-4 触发 CMD-05，单工作进程、独立 PG 和临时目录下 455 个文件 3949 项通过，零失败。四个手工或外部联调文件共六项按原有条件跳过，五项新增检查均已全量执行。专用 PG 与临时目录已回收。

Codex 具名接受 Claude Code 本轮一项 P2。既有实现说明 docs/implementation/chat-collab-protocol.md 第 85 行仅提构建期变量，未反映运行时优先级。解析顺序未在本卡改变，公开部署说明已更新，以配置指南为准。该历史说明超出本卡写集，留作后续文档维护。 本卡 SHA 由后续提交回填。

M0（2026-12-16 20:06:35 UTC 核验）。mega2 计划 `6b3311a2d4fa228f77c051e2dcbefe2f788cbb57`，megaui 计划 `be897d9656388f98524548525ec59c4a196365da`、治理 `c554ad5f0580013973133568e9c1f1170f444a34`。三笔本地提交分别核对 3、3、1 个文件、父提交、树、签名头与末尾 DCO。megaui 两棵独立树各通过 247 条链接检查。两份计划冻结版与批注版按 KRD-36、KUI-12 扫描均无裸 HTML 容器标签。落地正文 SHA-256 为 `3a77e460d0ea563d9f3f101e5a806b2bb0af727e3cd76657b04e04f5afa2f854`，仓外审批收据 SHA-256 为 `f11a209a36a7380dd4d86251a9887b26b1f9a945cd64ebf379ae39c186b4a8be`。

KUI-01（2026-12-16 20:06:35 UTC，`CARD_BASE=c554ad5f0580013973133568e9c1f1170f444a34`）。基线 .dockerignore 第 50–53 行已有递归排除和两个根样本，Web 与协作服务均无专用忽略文件。补充专用规则优先级说明和守卫，两套临时目录各测缺省、等效、不安全覆盖，修复前两组不安全覆盖均未被检出（12 通过、2 失败），修复后 VER1 14/14，含模拟 checkout 原有本地文件逐字节保留。VER2 样本 2/2。

VER3 真实隔离构建仅复制忽略规则、两个样本与模拟内容。固定 ID 的镜像保留两个样本，未含根目录及两处嵌套 dummy，负向 grep 只接受退出码 1。另在两个独立目录分别放入 Web、协作服务同路径的模拟 Dockerfile 与等效专用忽略文件重做验证。三次检查均通过，临时标签逐一按固定 ID 校验后释放，复扫无残留。VER4 的 pin_controls 以 FD3 逐行记录 V18 至 V24，覆盖构建前预占、构建失败、记录替换、记录缺失、权限变化、标签漂移和释放前漂移七项负控，均按预期拒绝，无真实镜像副作用。三次镜像 ID 依次为
sha256:4d4d83ddf6c8e25ce85874035bc309769970b8a786f1ce01ea76f6bb7ddebda5
sha256:352752d7ada090c4399db14fbb310072695b4822e2ec1036684902aa57dc11d8
sha256:5a0a7ebb63de617c0af48e4ced161b8e42b5da0761a6b98705ddc3bceaa23a7c

CMD-01、02 各 12/12，CMD-03 为 13/13，八条警告均在未修改文件。样本占位符、密钥、品牌、公共资源、247 条相对链接、735 个包许可检查通过。
T-4 全量 CMD-05 在一次性 PostgreSQL、独立临时目录和单工作进程下运行，454 个文件共 3944 项通过，失败 0。手工登录、飞书与引擎实网共 4 文件 6 项按原有条件跳过。必需项零跳过，守卫 14 项全量收集且通过。自有 PG 容器和临时目录已回收。 本卡提交 SHA 在下一张卡核验签名与父链后回填，发布门由 KRD-17 覆盖。

R60 双审（2026-12-16 19:29:22 UTC）。Codex 具名接受 Claude Code 的七项 P2。M60-01、U60-01 恢复 R57 和首次 KRD-01 评审的原始时间。M60-02、U60-02 统一为首卡候选已隔离、待新基线验收。U60-03 将旧忽略规则行号视作历史背景，执行时按当前文件末尾有效规则取证。U60-04 在 KUI-02 原 AC4 内核对双语 README 的实际镜像说明。U60-05 在 KUI-01 同一套件分别覆盖 Web 与协作服务专用忽略文件缺省、等效及不安全三种情形。

Codex 具名接受 Codex 独立报告三项 P2。M60-01 在 KRD-25 V07、V08 执行时先确认双方非空再比对，诊断保持脱敏。U60-01 在 KUI-01 隔离探针明确区分 grep 命中、零命中和工具异常，仅返回 1 为零命中。U60-02 在 KUI-02 VER2 同时检索单文件与全工作流目录的相关参数。以上均在既有验收项内执行，保留全部既定命令与数量。

R59 历史记录（2026-12-16 19:19:23 UTC 复核）。两仓计划及治理原落地提交分别为 mega2 `00a95b4bd9f2bb232ff43172689cd4223dc8ced5` 和 megaui `1a11a94f0f481a1efe47747eefcdeee4a1ef4367`、`5174d5fcaff6ac959f787e93303e4f2d22c2d78d`。收据 SHA-256 为 `ef090613aea78a3d688098ebe5c10746e977c3f11a08993582c6aa5bf7b8b345`。原 KUI-01 本地签名提交 `3001ee2e52a2dda32b88f589bad8b8922ca346ba` 已实现根规则与 8 项守卫并通过全量 3938 项、评审 PASS，继续保留。KUI-02 首轮代码评审 FAIL，P0=0、P1=1、P2=1，报告 SHA-256 `5339d0bde2060a4db2a57aab6625f9a25e13ccea88e8c88f109e6321bcc8c1c0`。补齐双语 README 及源码模式说明。KRD-01 修订候选通过第二次评审，尚未提交。

重新按 ER-03 先审计划再签名落地，所有既有提交保留，版本和发布窗口不变。原 KUI-01 在新 PLAN_BASE 之前，不占用新成员名额。KUI-02 候选已移至仓外，KRD-01 候选与计划提交隔离。新基线内按原顺序建立新的完整 60 与 36 卡记录，重验首卡门和签名，不继承旧版验收结论。KUI-01 在已落地的根规则上补强专用忽略文件检查，保留原有全部测试。新 M0 仍只签名 3/3/1 文件并核验独立树，重新绑定预批注冻结字节、双审报告与完整仓外收据。PLAN_AMENDMENT_SHA 与 MEGAUI_GOVERNANCE_COMMIT 均为空。

R59 双审（2026-12-16 16:05:44 UTC）。Codex 作为执行责任人接受 Claude Code 的五项 P2。M59-01 以 KRD-40 为就绪摘流延迟的归属，KRD-06 负责就绪状态。M59-02 在 KRD-01 VER3 逐项核对 HTTP 行锁、SSH 和 multi 监听前取消及正常停机，以分项标记和证据区实际退出码互证。M59-03、U59-01 同步两仓阶段，首卡实现隔离，未验收。U59-02 两仓本次 `PLAN_AMENDMENT_SHA` 必须为空，KUI-13 和 KRD-17 均不得依赖修订分支。

Codex 作为执行责任人接受 Codex 复审的三项 P2。M59-01 用数据库会话等待和阻塞者身份确认启动阶段，禁止仅靠固定睡眠判断。M59-02、U59-01 恢复两仓证据区原 R57 复核时间，R59 单独登记。

R58 的双仓计划落地于本地 mega2 `8e32f7ec1fb6ada3c5f3aa52524a6f1e3bce8223`、megaui `878aa0b2f53474b5b7641084f6eaf4b48116a522` 及独立治理 `4f5d64008779c8e65915ff79ad52546dd141d736`。三笔均已核验签名头、末尾 DCO、父提交、树和 3/3/1 文件写集。两棵 megaui 树各通过 247 条链接检查。R58 仓外收据 SHA-256 为 `3d878da1918d0eb192861a30fe8de21d48c588088c7781227c8990f4afe63114`，仅作历史记录。

KRD-01 第一次 ER-05（2026-12-16 15:55:45 UTC）为 FAIL，Claude Code 报告 SHA-256 `2a6b28aea66dbaa97bd5b83ef43dd950070f54be113f64db0e60e2064e7d334d`，P0=0、P1=1、P2=4。监听前取消、注册错误、补测、文档及 Vault 中断窗口见修订。两仓首卡均未签名，已开始的实现和测试只作候选，保持隔离，不计已验收。按 ER-03 在新写集实施前重做计划双审与 3/3/1 文件签名落地，严格保留原始提交，重新冻结两仓 PLAN_BASE 与完整收据，仅从新落地提交开始计算成员链。重新核对首卡全部门，不沿用旧提交的验收结论。旧版已完成的断链修正不重复计入新落地，按原始远端基线累计核验。

R58 双审（2026-12-16 15:19:21 UTC）。Codex 作为执行责任人接受 Claude Code 提出的五项 P2，并按下列要求核验。M58-01、U58-01 在 KRD-16、KUI-12 签名前分别对暂存正文执行下游的 `krd16_table` 和 `release_audit_projection`，记录退出码及错序、表头和结论负控。M58-02 在 KRD-18 签名前复核 KRD-17 的 C/D 记录与两仓最新质量门和镜像工作流的 run ID、attempt、覆盖 SHA 和四份镜像摘要。M58-03、U58-02 按各卡必需路径表逐文件核验，KRD-16、17 和 KUI-12、13 均登记 `docs/plan/plan-20261212-kubernetes-readiness.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`，KRD-17 另交付两仓人工发布说明，KRD-33 同步 `docs/deployment.zh.md` 与 `docs/deployment.md`。

Codex 作为执行责任人接受 Codex 独立复审的六项仓级 P2。两仓 M58-01/02、U58-01/02 在每次写证据时禁用 Setext 标题，核对表头、分隔行与数据行的首尾各一个分隔符和列数，另测重复边界与错误标题。M58-03 逐项核对 KRD-16 的实测输入、命令、工作量与成功结果，拒绝待定、失败和零工作量，人工核验①及⑥的兼容性论证。U58-03 封存 DEP-KUI-02 原始提交、run ID 和 attempt，KUI-14 查询前逐字段与封存交接比对。

R57 复核（2026-12-16 15:07:34 UTC）。两仓收口前须核验单一父章节和本卡未决模板。KRD-17 与 KUI-13 的签名链负控各从已通过的临时副本或只读返回值副本出发，每次只改变一个父提交、主题、签名、末尾 DCO、联调链、摘要、卡头、行集合、生命周期或冻结树，另模拟未提交与额外暂存，逐项记录构造、预期拒绝点、实际退出码，绝不改写真实引用。KUI-12 签名前以 KUI-13 的 `release_audit_projection` 核对暂存计划。

R56 复核（2026-12-16 14:53:18 UTC）。Claude Code M56-01、U56-01 的归属说明移出文档栏，KRD-49 见 KRD-14，KRD-46、50、51 见 KRD-52，KRD-48 见 KRD-30，KUI-15 见 KUI-29。KRD-36、16、17 和 KUI-12 随卡逐文件登记。M56-02 明确静态门留证方式，M56-03、U56-04 实测 `timeout` 正常退出 0、超时 124。M56-04 与 Codex M56-01 按原始标题识别，拒绝注释干扰。Claude Code U56-02、03 更正审批和回滚说明。Codex X56-02 归一化后复核终态归属，U56-02 拆分 KUI-14 两项版本验证。

> 全部提交 SHA、`PLAN_BASE`/`CARD_BASE`、预批注 `REVIEWED_PLAN_BLOB_SHA256`、`NORMATIVE_SLICE_SHA256`、仓外独立双审报告与 `approved-review-receipt.json`、`scripts/check-*.sh`、继承门（`CMD-01..03` / `CMD-05` / `ER-06`）、`KUI-12` 7 表面审核、`ci.yml`/`docker.yml` run ID 与 4 镜像双架构 digests 均直接写入本节；严禁在仓内新建外部证据文件或目录（`ER-11`）。
> - `PLAN_BASE`：`c554ad5f0580013973133568e9c1f1170f444a34`。R60 原始签名链起点，续接见实施顺序。
> - `REVIEWED_PLAN_BLOB_SHA256` / `MEGA2_REVIEWED_PLAN_BLOB_SHA256`：`6d6e04142013002c848196ec6981ee4f4510613d9c052189f95b68270792577b` / `42797ed7ac5beab2fd58f0fd2dd443125b622ccc00ac4f89658d821fd39c60d0`（双 64-hex，预批注冻结双仓 `v0.77` 字节，由互异的 R77 `CLAUDE_REVIEW_REPORT` 与 `CODEX_REVIEW_REPORT` 在逐行与全文折叠后均精确唯一声明一次并经 `KUI-13` `VER3` 与 `../mega2` `KRD-17` 共同校验）。
> - `NORMATIVE_SLICE_SHA256`：`05d5db11e78a2d07dd85732aae7bb71129de1a80ac9f9c703228dcab36caa827`（64-hex，六段单射标签化保护投影 `canonicalize_protected_plan` 摘要：带 `TEXT:`/`CHECKBOX:`/`LIFECYCLE:` 行标记与字节长度定界，锁定第 0 字节起到 `## 评审结论与修订记录`、`## 已决议设计决策..## 任务卡`、`## 测试矩阵..## 实施证据汇总`［含 `## 兼容与文档收口`］及 `## 非目标与延后项..## 完成判据` 逐字节不变；仅卡片区与 `## 完成判据..EOF` 非代码块内按 CommonMark `0..3` 空格规则放行 `[ ]`/`[x]`/`[X]` 复选框（`-` 后至少一个空白并以 `CHECKBOX:<len>:<prefix>\x00<suffix>` 长度定界），`## 兼容与文档收口` 锁定至 `KUI-13` 后于 `KUI-14` 绑定 `MEGAUI_VERIFIED_SHA` 勾选，卡片区另放行 8 组文档化合法状态对）。
> - **证据列格式与双向交接约定（`U11-01`..`U17-01`/`U16-P2-1`..`N-7`/`X16-03`..`X18-04`）：** `### 任务卡推进与继承门证据表` 与其余三张子表经反引号隔离/HTML5 `--!?>`/`<!-->` / `<!--->` /表行 `<!--` 禁令 `strip_unfenced_html_comments` 后每行须首尾严格带 `|`；填入本表及七表面审计表时，`卡内 VER` 列（含前序 36 卡与 `KUI-14` 终态行）须采用封闭 `;` 分隔结构化格式 `PASS (exit=0): <结构化项; ...>`，`ER-05 Review` 列须采用 `PASS (P0=0, P1=0[, P2=<n>])[: <结构化项; ...>]`，`ER-06`（仅指定 16 项含 `KUI-27`/`33` 无文档卡放行 `N/A`；`KUI-14` 记 `终态 4 文件` 或 `PASS (exit=0): ...`）与 `C/D` 列须由 `check_er06_cd_cell` 通过（入口先 `NFKC`/全角斜杠归一化、阻全角/中文 N/A 别名［放行 `无需推送`］、`<100%` 百分比、`0 tests run`、英文词数/前缀后缀/链式比率及先剥 `PASS (exit=0):`；仅 `KUI-14` 终态行第 7 列放行 `` `self`（按终止链例外记 `remote-pending`） ``）；`七表面兼容审计表` 须为精确 `PASS`/`兼容` + `PASS (exit=0): <结构化项; ...>` 且证据尾归一化去重，匹配锚定 `SURFACE_PILLARS["⑥"]` 与在 semver 掩码前先检原始 `.sql`/`migrations=` 赋值的完整 `0039..0044` 检查；`KUI-40 VER4..81` 提交后校验 36 笔线性有序签名链（另有八笔固定治理提交，`governance_commit` 为空）并原子产出封签仓外 `DEP_KUI_05_HANDOFF_FILE`，`../mega2` `KRD-36` `VER2..5` 入口先判安全路径与拒符号链接/输入别名并吊销旧封签与历史阶段后再校 `KRD36_RUN_ID`，待全 67 个成员（另有五笔治理提交，43 前置 `KRD-01..15,20..24,26,31,37..42,49,55..58,61..70` + 24 产方 `KRD-19,25,27..30,32..36,43..48,50..54,59..60`）提交并唯一可见 `KRD-36` `locally-accepted` 后由 `VER6`（先核安路径吊销旧封签并校 `KRD36_RUN_ID`、`type+==` 判等）原子产出封签 `DEP_KRD_05_HANDOFF_FILE`，由 `### DEP-KUI-05 候选镜像交接记录` 及 `KUI-12`/`KUI-13`（Compose 后置提交须精确触及 3 份计划文档）共用 `load_and_verify_dep_krd_05_handoff` 与升级 `verify_mega2_producer_history`（禁 `<template>`、唯一 `### 任务卡推进证据表` 7 列表头/反引号 ID/无 `FAIL` 前序与 `KRD-36` 肯定式证据）全程验真。

### 任务卡推进与继承门证据表

| 任务 | Lifecycle / Acceptance | 提交 SHA | 卡内 VER + 继承静态/全量门（`CMD-01..03`/`CMD-05`） | ER-05 Review | ER-06 文档逐文件核对 | C/D 门归属与结果 |
|---|---|---|---|---|---|---|
| `KUI-01` | `in-progress` / `locally-accepted` | `e330e6e64b9d3a085a2af5c83c7ed74c1a793de0` | PASS (exit=0): checks 4/4; vitest 14/14; tests 2/2; CONTEXT_OK; cases 7/7; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; links 247/247 | PASS (P0=0, P1=0, P2=0): sha256:3e7528101449fcbec02f2a961bc4f67265de2a0a70c2a975b649eafa76dacb89 | `N/A` | 继承 `../mega2` `KRD-17` |
| `KUI-02` | `in-progress` / `locally-accepted` | `de4137e020521493a2606670386130020f921c27` | PASS (exit=0): checks 2/2; vitest 5/5; LOOPBACK_OK; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; links 247/247 | PASS (P0=0, P1=0, P2=1): sha256:2e0f8a4ee13689a92665fc8b78b9246af81c0d20961c66fa378c9020ff9a4de9 | PASS (exit=0): docs/configuration.md; README.zh.md; README.md | 继承 `../mega2` `KRD-17` |
| `KUI-15` | `in-progress` / `locally-accepted` | `1c253aa9d68b6ae621f289f4841e8d5c345f022d` | PASS (exit=0): checks 2/2; KUI15_METADATA_GENERATION_OK; KUI15_DIGEST_IMAGETOOLS_OK; cases 17/17; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; links 247/247 | PASS (P0=0, P1=0, P2=1): sha256:1872ff27971f5c887da4b526d5fd28dc29d364964a826379878b7ad18e896a4c | `N/A` | 继承 `../mega2` `KRD-17` |
| `KUI-29` | `in-progress` / `locally-accepted` | `de95d0c93ebf0876ea0b626bc5b903bdaf2f72dd` | PASS (exit=0): checks 2/2; KUI29_UPLOAD_ARTIFACT_OK; vitest 5/5; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; links 247/247 | PASS (P0=0, P1=0, P2=0): sha256:a9484368bf673f49b2c41763a8924169c5566ef4a8dda914fe87481b3aeb8242 | PASS (exit=0): docs/configuration.md | 继承 `../mega2` `KRD-17` |
| `KUI-25` | `in-progress` / `locally-accepted` | `d585735f7ae1af4d54335f74c9fd96d9c70e763d` | PASS (exit=0): checks 1/1; vitest 12/12; cases 14/14; CMD01_OK; CMD02_OK; CMD03_OK; links 247/247 | PASS (P0=0, P1=0, P2=2): sha256:97d63c2dc1dd8886abcc2092ef2b1ab7b2c0be688bc2501676b97dd18f9ac6ee | `N/A` | 继承 `../mega2` `KRD-17` |
| `KUI-03` | `in-progress` / `locally-accepted` | `a870900a88b241ec27ec4396f47d8fae4c743a13` | PASS (exit=0): checks 4/4; vitest 11/11; cases 32/32; tests 13/13; KUI03_SCRIPTS_OK; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; links 247/247 | PASS (P0=0, P1=0, P2=3): sha256:b3ca3738ed6e6726afad5080b2d3ae9f367cccafa58596c47971abc387e5d76d | PASS (exit=0): packages/database/README.md; env.example; docs/configuration.md | 继承 `../mega2` `KRD-17` |
| `KUI-16` | `in-progress` / `locally-accepted` | `2827d55d03831589711e6187e11e68d88ba392b6` | PASS (exit=0): checks 25/25; tests 34/34; KUI16_NEGATIVE_ADMIN_DSN_OK; CMD01_OK; CMD02_OK; CMD03_OK; links 247/247 | PASS (P0=0, P1=0, P2=1): sha256:996c641cc76572eb4ac0ffd1c84cfbc95b3308d142dcf2e2427237bd7d14047a | PASS (exit=0): docs/configuration.md; docs/implementation/document-page-features.md | 继承 `../mega2` `KRD-17` |
| `KUI-30` | `in-progress` / `locally-accepted` | `877405c76370797825e50ee0addfc965398abca2` | PASS (exit=0): checks 8/8; KUI30_EXIT_A_OK; KUI30_EXIT_B_OK; KUI30_OOM_A_OK; KUI30_OOM_B_OK; KUI30_MIG_COUNT_OK; KUI30_DISTINCT_CONTAINERS_OK; KUI30_INTERVAL_OVERLAP_OK; CMD01_OK; CMD02_OK; CMD03_OK; links 247/247 | PASS (P0=0, P1=0, P2=1): sha256:a621b826dd47fa81992e11bb628b0caca1a62a642481f2aeb617884c7ba2099d | `N/A` | 继承 `../mega2` `KRD-17` |
| `KUI-34` | `in-progress` / `locally-accepted` | `79d56f41290c7ee621ea92f4f22d7d9800b247d6` | PASS (exit=0): checks 8/8; KUI34_WAIT_A_OK; KUI34_WAIT_B_OK; KUI34_PG_TMPFS_OK; KUI34_POST_CLEANUP_PUBLISH_OK; CMD01_OK; CMD02_OK; CMD03_OK; links 247/247 | PASS (P0=0, P1=0, P2=1): sha256:cee4aa1966a84afce001f50c77568f1b5dc193756dd1342c700fedcfebc9d0dc | `N/A` | 继承 `../mega2` `KRD-17` |
| `KUI-04` | `in-progress` / `locally-accepted` | `e67264dbc9a45b4e06fcb6f0494390608e5ac891` | PASS (exit=0): tests 8/8; cases 36/36; checks 7/7; tests 3/3; tests 69/69; READY_LIVE_DRAIN_OK; DOUBLE_STOP_OK; CMD01_OK; CMD02_OK; CMD03_OK; links 247/247 | PASS (P0=0, P1=0, P2=2): sha256:5869f77836e03498363b4e0cdca85e72c255d946e1e4d25a80e2215bcf5ea7a0 | PASS (exit=0): docs/configuration.md | 继承 `../mega2` `KRD-17` |
| `KUI-05` | `in-progress` / `locally-accepted` | `14aa9fcb0132d9e146befe613cc18e054c2dd38a` | PASS (exit=0): checks 3/3; tests 69/69; tests 3975/3975; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; IMPORTER_OK; links 247/247 | PASS (P0=0, P1=0, P2=2): sha256:9b0059550539963f61731957d899b45884b7267da58a0860dfb18d60b0fa9cf0 | `N/A` | 继承 `../mega2` `KRD-17` |
| `KUI-18` | `in-progress` / `locally-accepted` | `b5738d47a56d2fcc1e4b2e69ad24975f25862fda` | PASS (exit=0): checks 24/24; cases 3/3; HTTP18_OK; TCP18_OK; REDIRECT18_OK; OFFLINE18_OK; MODULE_OK; CMD01_OK; CMD02_OK; CMD03_OK; links 247/247 | PASS (P0=0, P1=0, P2=0): sha256:2ada80ffbd52d4c7adb4e39207a5a18c3b6ccf903d5944bb5596d4d464f5c1de | `N/A` | 继承 `../mega2` `KRD-17` |
| `KUI-20` | `in-progress` / `locally-accepted` | `8176add6aa821e77a186ce9f814a010a49712d92` | PASS (exit=0): checks 12/12; cases 3/3; TERM20_OK; KILL20_OK; PID1_OK; UID_OK; HTTP_OK; CMD01_OK; CMD02_OK; CMD03_OK; links 247/247 | PASS (P0=0, P1=0, P2=1): sha256:5be56df8a91cd2f4138e874c03f5d217e4a9a106c02308d1ae06548450b31265 | PASS (exit=0): docs/configuration.md | 继承 `../mega2` `KRD-17` |
| `KUI-06` | `in-progress` / `locally-accepted` | `50044fe90b17638a758e099af3c691e5c3a85657` | PASS (exit=0): tests 3/3; tests 18/18; checks 4/4; HTTP_OK; RELOAD_OK; SAME_BYTES_OK; CMD01_OK; CMD02_OK; CMD03_OK; links 247/247 | PASS (P0=0, P1=0, P2=2): sha256:8283bc11476e3be3a83db46081a3b0069076fda888110707692fd5c182242fec | PASS (exit=0): docs/configuration.md | 继承 `../mega2` `KRD-17` |
| `KUI-37` | `in-progress` / `locally-accepted` | `10a309b230abab5a006ce0858d78b42c264cce33` | PASS (exit=0): tests 2/2; checks 5/5; HTTP_OK; RELOAD_OK; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; links 247/247 | PASS (P0=0, P1=0, P2=1): sha256:cc14f4e7e34a205d5e4d1caab45828af6717d05679d86ef6c792cbdc740fb122 | PASS (exit=0): docs/configuration.md; README.zh.md; README.md | 继承 `../mega2` `KRD-17` |
| `KUI-32` | `in-progress` / `locally-accepted` | `d862767f34e7d471ef4652c18dbb51518efdb542` | PASS (exit=0): tests 1/1; tests 2/2; checks 8/8; checks 5/5; RELOAD_OK; HTTP_OK; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; links 247/247 | PASS (P0=0, P1=0, P2=3): sha256:c43f67441d64168886349ff36f8c836801eccef0bf57e49786f2d9d95d33b78c | PASS (exit=0): docs/configuration.md | 继承 `../mega2` `KRD-17` |
| `KUI-07` | `in-progress` / `locally-accepted` | `acf9020b3c1d693a88133ade51f4e4be1bdce4c8` | PASS (exit=0): tests 33/33; tests 8/8; tests 4/4; tests 14/14; checks 8/8; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; RELOAD_OK; links 247/247 | PASS (P0=0, P1=0, P2=1): sha256:ee0f133c5c24498e3a379ca2cd3b4fd5485afb99086899ebacd6f39244de4872 | `N/A` | 继承 `../mega2` `KRD-17` |
| `KUI-21` | `in-progress` / `locally-accepted` | `ee888b30a0dc125f01b9510785faea94da1780c8` | PASS (exit=0): tests 34/34; tests 8/8; tests 7/7; tests 14/14; checks 8/8; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; RELOAD_OK; links 247/247 | PASS (P0=0, P1=0, P2=1): sha256:6ada267493ad53dead0537e3ce841d444ee4fdef3ede6d6d9b6301c2c1ffdee2 | `N/A` | 继承 `../mega2` `KRD-17` |
| `KUI-22` | `in-progress` / `locally-accepted` | `f6b77c3a0626a78efe656d7d8985527179a04477` | PASS (exit=0): tests 35/35; tests 8/8; tests 8/8; tests 14/14; checks 8/8; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; RELOAD_OK; links 247/247 | PASS (P0=0, P1=0, P2=1): sha256:1e1a7db6217a971e6fff506e86c369476d0dd173435858f9149637b408fb586a | `N/A` | 继承 `../mega2` `KRD-17` |
| `KUI-31` | `in-progress` / `locally-accepted` | `6bff4b2779098ae7cff866a8547735e5e183a463` | PASS (exit=0): tests 36/36; tests 8/8; tests 9/9; tests 14/14; checks 8/8; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; RELOAD_OK; links 247/247 | PASS (P0=0, P1=0, P2=1): sha256:5e08df638029b184d4756598540d6f1567484afee7d6f189810037b84017636d | `N/A` | 继承 `../mega2` `KRD-17` |
| `KUI-26` | `in-progress` / `locally-accepted` | `caa7ae63c6de1f575f6af669a846f2813b94f832` | PASS (exit=0): tests 37/37; tests 8/8; tests 10/10; tests 14/14; checks 8/8; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; RELOAD_OK; links 247/247 | PASS (P0=0, P1=0, P2=1): sha256:2152106d05fec08af4027d23b7c4d0e6c9a27cb580b35922504cd6dc3175af78 | `N/A` | 继承 `../mega2` `KRD-17` |
| `KUI-24` | `in-progress` / `locally-accepted` | `79dc4339d7b7623c07748ac6f0195f06e0183fb2` | PASS (exit=0): tests 38/38; tests 8/8; tests 11/11; tests 14/14; checks 8/8; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; RELOAD_OK; links 247/247 | PASS (P0=0, P1=0, P2=2): sha256:a29c98fd4a4d85a8577bc3b9a74fca721f84908aab5017025438cdb7043196c9 | `N/A` | 继承 `../mega2` `KRD-17` |
| `KUI-19` | `in-progress` / `locally-accepted` | `19c317eb9774114fda9281011f3479b6acd0622e` | PASS (exit=0): tests 39/39; tests 77/77; checks 15/15; checks 8/8; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; RELOAD_OK; links 247/247 | PASS (P0=0, P1=0, P2=2): sha256:c8b27f39a03bc36d5c0bbd1e8437145a296c292d7e71625c7f807b128cad0c8a | PASS (exit=0): docs/configuration.md; docs/implementation/feishu-login.md | 继承 `../mega2` `KRD-17` |
| `KUI-08` | `in-progress` / `locally-accepted` | `d52f77ecd787a620e4047578a13b2491697a4eb6` | PASS (exit=0): tests 9/9; tests 7/7; tests 17/17; tests 45/45; tests 15/15; tests 5/5; checks 8/8; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; RELOAD_OK; links 247/247 | PASS (P0=0, P1=0, P2=2): sha256:5f8507c9b6dbbe9a39d3722b8215df2d1a9995ff10aff5c0d5ac5774f25d7383 | PASS (exit=0): packages/auth/README.md; docs/configuration.md | 继承 `../mega2` `KRD-17` |
| `KUI-09` | `in-progress` / `locally-accepted` | `8d703eb71369a2d70e24aefb0d7b880a08ac821e` | PASS (exit=0): tests 5/5; tests 3/3; checks 2/2; CMD01_OK; CMD02_OK; CMD03_OK; RELOAD_OK; links 247/247 | PASS (P0=0, P1=0, P2=2): sha256:29437d8ac59cd1196102ba265b2319cd2fc4559c0095732044f7a281b03367a2 | `N/A` | 继承 `../mega2` `KRD-17` |
| `KUI-27` | `in-progress` / `locally-accepted` | `75a13e699d50473dd563dc8768568dc197ddb4e6` | PASS (exit=0): tests 3/3; tests 18/18; tests 13/13; tests 2/2; checks 6/6; CMD01_OK; CMD02_OK; CMD03_OK; RELOAD_OK; links 247/247 | PASS (P0=0, P1=0, P2=1): sha256:c8b0e43bf26de5e48c154a96f5ccaa93897307769d45b4799ca170a21031388c | `N/A` | 继承 `../mega2` `KRD-17` |
| `KUI-33` | `in-progress` / `locally-accepted` | `c7c938b96e76de3f3ab9a8760c9900e4419344e7` | PASS (exit=0): tests 7/7; tests 5/5; tests 5/5; checks 7/7; CMD01_OK; CMD02_OK; CMD03_OK; RELOAD_OK; links 247/247 | PASS (P0=0, P1=0, P2=0): sha256:fe282a82cc4a639ab64949fd10ac77bbd1944c77d14abb179f6247b728c31add | `N/A` | 继承 `../mega2` `KRD-17` |
| `KUI-10` | `in-progress` / `locally-accepted` | `fbc229ea1d2d92922983c01136b6ea97d2f79c23` | PASS (exit=0): tests 31/31; tests 4/4; tests 7/7; tests 16/16; checks 7/7; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; RELOAD_OK; links 247/247 | PASS (P0=0, P1=0, P2=2): sha256:7a57ac1ca459b6b58481a07a9bfb8ed10e905d983585150a5ee39886f64b0a79 | PASS (exit=0): docs/configuration.md | 继承 `../mega2` `KRD-17` |
| `KUI-11` | `in-progress` / `locally-accepted` | `6f5c40428f71cc601cd020984a4593d7b4f76bec` | PASS (exit=0): tests 8/8; tests 31/31; tests 5/5; tests 18/18; checks 8/8; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; RELOAD_OK; links 247/247 | PASS (P0=0, P1=0, P2=4): sha256:08de26505974c82a90706d1e761fb47e1c78d1be54f0e5b41e5c38f23b8d47cc | PASS (exit=0): docs/configuration.md | 继承 `../mega2` `KRD-17` |
| `KUI-23` | `in-progress` / `locally-accepted` | `5a2def8850c7a8878a72627e9304b90330b5fa72` | PASS (exit=0): tests 25/25; tests 31/31; tests 6/6; tests 23/23; checks 8/8; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; RELOAD_OK; links 247/247 | PASS (P0=0, P1=0, P2=0): sha256:814af1ebd5c57b13e208b85a362ca16e58879303379283076f27b1fce4c68e39 | PASS (exit=0): env.example; docs/configuration.md | 继承 `../mega2` `KRD-17` |
| `KUI-17` | `in-progress` / `locally-accepted` | `1da3dc8493cd478e3de48d312556dbec7fcc4260` | PASS (exit=0): tests 6/6; tests 10/10; tests 7/7; tests 27/27; tests 27/27; tests 31/31; checks 8/8; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; RELOAD_OK; links 247/247 | PASS (P0=0, P1=0, P2=1): sha256:026dadca3ef858faa9f0983a03d98c6367aa71fd3269e9b9ada91f5d67c57f83 | PASS (exit=0): docs/configuration.md | 继承 `../mega2` `KRD-17` |
| `KUI-35` | `in-progress` / `locally-accepted` | `82a230783d308fbaaf7537f3a271929bfca6d40a` | PASS (exit=0): tests 51/51; tests 32/32; tests 8/8; tests 38/38; checks 8/8; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; RELOAD_OK; links 249/249 | PASS (P0=0, P1=0, P2=1): sha256:d87c88d12f204e25f2c1e2e8803e63d7982051e2457b9f8932a4e8119ffb3796 | PASS (exit=0): docs/configuration.md; docs/plan/plan-long.md | 继承 `../mega2` `KRD-17` |
| `KUI-36` | `in-progress` / `locally-accepted` | `99c8581ffd802667e404fbc9d08ec653492b12af` | PASS (exit=0): tests 55/55; tests 41/41; tests 1/1; tests 2/2; tests 15/15; checks 8/8; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; RELOAD_OK; links 249/249 | PASS (P0=0, P1=0, P2=3): sha256:40a5268716353d6a69c597e91fcef25366486d0c186a92166921a76b60ce32e9 | PASS (exit=0): docs/configuration.md | 继承 `../mega2` `KRD-17` |
| `KUI-28` | `in-progress` / `locally-accepted` | `00834e5a0e6563f31f64247cbf12d400f7b4f482` | PASS (exit=0): checks 4/4; AC_OK; SECOND_OK; INTERRUPT_OK; DRIFT_OK; CACHE_OK; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; links 249/249 | PASS (P0=0, P1=0, P2=2): sha256:6b27f435b725a51bdf876bf8f8a7b4f6b2071b5edfc75621ff83248a351094fe | PASS (exit=0): docs/plan/plan-20261212-kubernetes-readiness.md; docs/plan/plan-status.md; docs/plan/README.md | 继承 `../mega2` `KRD-17` |
| `KUI-39` | `in-progress` / `locally-accepted` | `4593dac9b57a2c1fc70908cca25bf6625fd85005` | PASS (exit=0): tests 7/7; tests 10/10; checks 12/12; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; RELOAD_OK; links 249/249 | PASS (P0=0, P1=0, P2=0): sha256:2fa31cacdc4836101a29b5093bb77459bb1b26a52894c431215e0ee49b3fcb24 | PASS (exit=0): docs/configuration.md | 继承 `../mega2` `KRD-17` |
| `KUI-40` | `in-progress` / `locally-accepted` | `082bcf77e34a6ff4aa4125bdc03ff3d3a975a49e` | PASS (exit=0): checks 81/81; AC_OK; SECOND_OK; INTERRUPT_OK; DRIFT_OK; CACHE_OK; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK; links 249/249 | PASS (P0=0, P1=0, P2=1): sha256:16cae7474a6afc14cac703f5851cfbffe2b3f10a2ea84a9395dfbc89aba57d2f | PASS (exit=0): docs/plan/plan-20261212-kubernetes-readiness.md; docs/plan/plan-status.md; docs/plan/README.md | 继承 `../mega2` `KRD-17` |
| `KUI-38` | `in-progress` / `locally-accepted` | `self` | PASS (exit=0): checks 17/17; AUDIT_OK; CMD01_OK; CMD02_OK; CMD03_OK; CMD05_OK | PASS (P0=0, P1=0, P2=4): sha256:02bb34590fb5c27f07eb47c183943bc8a4a1ae781bcaa763ed6e3df3aa8ddf76 | PASS (exit=0): docs/plan/plan-20261212-kubernetes-readiness.md; docs/plan/README.md; docs/plan/plan-status.md | 继承 `../mega2` `KRD-17` |
| `KUI-12` | `pending` / `空` | 待定 | 待执行 | 待定 | 待定 | 继承 `../mega2` `KRD-17` |
| `KUI-13` | `pending` / `空` | 待定 | 待执行 | 待定 | 待定 | 交付 `DEP-KUI-02` + `../mega2` `KRD-17` |
| `KUI-14` | `pending` / `空` | 待定 | 待执行 | 待定 | 终态 4 文件 | `self`（按终止链例外记 `remote-pending`） |

### DEP-KUI-05 候选镜像交接记录

| 字段 | 值 |
|---|---|
| `MEGAUI_COMPOSE_BASE_SHA` | `待定` |
| `MEGAUI_PULL_POLICY` | `待定` |
| `MEGAUI_IMAGE` | `待定` |
| `MEGAUI_COLLAB_IMAGE` | `待定` |
| `MEGAUI_DB_INIT_IMAGE` | `待定` |
| `DEP_KUI_05_BUNDLE_SHA256` | `待定` |
| `DEP_KRD_05_HANDOFF_SHA256` | `待定` |

### 发布版本增量判定

| 字段 | 值 |
|---|---|
| `RELEASE_INCREMENT` | `待定` |

### 七表面兼容审计表

| 兼容表面 | 核查结论 | 实测证据 |
|---|---|---|
| ① 容器上下文、无环回默认构建参数与 Compose `MEGA_COLLAB_BROWSER_URL` 兼容 | 待 `KUI-12` 实测填写 | 待定 |
| ② `migrate-locked.ts`、`db-init` UID `1001` 与既有 `db:migrate` 兼容 | PASS | PASS (exit=0): drizzle; KUI-30; db-init; 1001; KUI-03; DEPS_PG_DRIZZLE_ORM_OK |
| ③ `collab-server` 生产守卫、`/readyz`、`tsx` 依赖与 `megaui-next` `/api/livez`（`KUI-06`、`KUI-37` 与 `KUI-32` 不改 `instrumentation.ts`，`KUI-36` 仅挂接对账启动，保留信号与角色校验语义，`KUI-32` standalone）及 `../mega2` `KRD-28`/`45`/`48`/`35`/`30`/`36` Compose 兼容 | PASS | PASS (exit=0): collab-server; readyz; livez; PID1 |
| ④ 迁移 `0039..0044` 升级、Better Auth `1.7.30` 限流、`user.id` FK PG `user_presence`（含 `KUI-33` 异步 `await`）与非 owner DML 授权实证兼容 | PASS | PASS (exit=0): migrations=0039..0044; rate_limit; user_presence; await; DML |
| ⑤ `OP-01` 懒加载、`EMAIL_DEFAULT_FROM`、脱敏 `503`、`X-First-Attempt-At` 校验、bounded TTL 与 `PostgresIdempotencyStore` 租约/供应商策略完整兼容 | PASS | PASS (exit=0): OP-01; EMAIL_DEFAULT_FROM; X-First-Attempt-At; blocked_reconciliation; SMTP; HTTP_409_OK |
| ⑥ `CMD-01..03`、`CMD-05` 及全套环境/密钥守卫 | 待 `KUI-12` 实测填写 | 待定 |
| ⑦ 中文单语文档、`check-docs-links.sh`、`plan-long.md` 及 `DEP-KUI-01..05` 对齐确认 | 待 `KUI-12` 实测填写 | 待定 |

---

## Review log

Result 只允许 `PASS` 或 `FAIL`。`FAIL` 必须列出 P0/P1 条目并在下一轮复审关闭；P2 可由具名责任人书面接受，但不改变本轮 `FAIL` 记录（`ER-05`）。

活动轮强类型行格式（固定 6 列，无额外自由文本；`P2` 计数取该评审报告 L1+L2 之和，为 0 写 `P2=0`，非零写 `P2=<n> (accepted by <owner>)`，动词限 `accepted`/`closed`/`fixed` 且 `<owner>` 限 `[A-Za-z0-9_.-]+`）：Round 为 `R77（Claude Code）` 或 `R77（Codex）`，Scope 为 `frozen v0.77 (mega2 + megaui + 5 ledgers)`，Result 为 `PASS`，P0/P1 为 `P0=0, P1=0`，P2 处置按前述格式，Evidence 为 `mega2_sha=<64-hex>; megaui_sha=<64-hex>; report_sha=<64-hex>`。

| Round | Scope | Result | P0/P1 | P2 处置 | Evidence |
|---|---|---|---|---|---|
| R1（Codex） | 双计划 v0.1 + 账本（`KRD-01..18`、`KUI-01..14`） | `FAIL` | P0=1（`U01` 生产 `collab-server` 拒绝 `../mega2` 现行三套 Compose 栈）；P1=7（`U02` Compose `drizzle-kit migrate` 绕锁；`U03` 邮件崩溃后 `in_progress` 永锁与重复发送歧义；`U04` `0036` 缺 `rateLimit` 映射与真非 owner DML 授权/测试；`U05` 缺测试 write set/容器实测/先建 standalone 后测试；`U06` 自改 `GC-*`/`T-*` 原编号；`U07` G-12 推送变体/发布归属与 `KUI-14` 脏工作区冲突；`U08` 复合复选框与继承门占用计数）。已在 `v0.2` 逐项修订闭环 | `U09`（修正 `v0.45.10` 快照、前瞻措辞、`plan-long.md`）、`U10`（修正 `presence-panel.test.tsx`、预期清单断言、`v0.1` 停留在旧链接计数 `179` 现刷新至 `v0.2` 实测 `264`、拆逗号片段）已在 `v0.2` 同步修复 | 本地双计划 v0.1 独立 R1 审查（只读核对） |
| R1（Claude Code） | 双计划 v0.1 + 账本（`KRD-01..18`、`KUI-01..14`） | `FAIL` | P0=0；P1=4（`U-P1-1` `KUI-02`/`KUI-04` 与 `../mega2` 三套 Compose 冲突；`U-P1-2` `0036` 新表缺少 DML 授权指引与 DML-only 角色实测；`U-P1-3` `KUI-10`/`KUI-11` 写集遗漏 `mega-agg.spec.ts`；`U-P1-4` `GC-01..15` 重编号丧失 `GC-11`/`GC-14`）。已在 `v0.2` 全量修订闭环 | `U-P2-1..10`（Better Auth `1.7.30`、修正 `T-1..T-6`、`KUI-14` 改 `independent`/`forward-only`、`KUI-13` 记 `remote-pending`、保留 `tsx`+`TSX_TSCONFIG_PATH`、`COREPACK_HOME` UID `1001`、`GAP-KUI-10` P1 + `EMAIL_DEFAULT_FROM`、规范 `CMD-01..03`、拆复合框、安排纯计划落地提交）已在 `v0.2` 全量修复 | 本地双计划 v0.1 独立 R1 审查（只读核对） |
| R2（Codex） | 双计划 v0.2 + 账本（`KRD-01..22`、`KUI-01..16`） | `FAIL` | P0=0；P1=7（`U-R2-01` Compose 首启 JS 建库未加锁竞态；`U-R2-02` 邮件租约恢复超 Resend 24h 窗口与认领缺指纹绑定；`U-R2-03` KUI-07 引用不存在的 `schema/schema.test.ts`；`U-R2-04` `docker stop` 可能把超时 `SIGKILL` 误判退出 `0`；`U-R2-05` KUI-05 移动 `tsx` 改写 `pnpm-lock.yaml` 应列写集并触发 `T-1`；`U-R2-06` KUI-13 移出标准不推送窗边界、`docker.yml` 实际 `8`/`4` job 清单、KUI-14 前序 SHA 范围；`U-R2-07` 残余字面占位/复合框与 `check-secret-keys.sh` 默认不扫 `docs/plan`）；注 `U01`/`U09`/`U10` 已关闭 | `U-R2-08`（`plan-status.md:24` 实现/迁移卡计数 `12`→`13`）；记录于 `2026-12-12 07:53:36 UTC` | 本地双计划 v0.2 独立 R2 复审（只读核对；SHA-256 `e55ef3bb...`） |
| R2（Claude Code） | 双计划 v0.2 + 账本（`KRD-01..22`、`KUI-01..16`） | `FAIL` | P0=0；P1=1（`X-P1-1` 配对 `../mega2#KRD-19` 缺少来自 `megaui` `KUI-03`/`KUI-16`/`KUI-04` 的入向跨仓依赖边；R1 全部 `U-P1-1..4` 共 4 项均已 `CLOSED`）；待后续修订关闭后复审 | `U2-P2-1..10`（真实 `schema/{auth,mega}/schema.test.ts` 路径、KUI-10 `(new)` 单测与 `docs/configuration.md` 锚点、`libra -C` 替代 `--repo`、KUI-13 成员状态 `locally-accepted`、KUI-05 触发 `T-1`/`pnpm-lock.yaml`、KUI-03 `lock_timeout` 及时 `RESET`、VER 清除占位、`plan-long.md` 与纯计划落地分离、7 条复合 AC、KUI-07/KUI-11 `expires_at` 对齐）；记录于 `2026-12-12 07:53:36 UTC` | 本地双计划 v0.2 独立 R2 复审（只读核对） |
| R3（Codex） | 双计划 v0.3 + 账本（`KRD-01..25`、`KUI-01..17`） | `FAIL` | P0=0；P1=6（`U3-01..06`）；P2=1（`U3-07`） | 全部发现已于 `v0.4` 修订关闭 | 本地双计划 v0.3 独立 R3 复审（只读核对；容器 fail-closed、邮件保留、非空审计、终态与提交顺序） |
| R3（Claude Code） | 双计划 v0.3 + 账本（`KRD-01..25`、`KUI-01..17`） | `FAIL` | P0=0；P1=1（`U3-P1-1`）；P2=4（`U3-P2-1..3`、`X3-P2-1`） | 全部发现已于 `v0.4` 修订关闭 | 本地双计划 v0.3 独立 R3 复审（只读核对；真实 workflow job payload 与 repo-bound digest） |
| R4（Codex） | 双计划 v0.4 + 账本（`KRD-01..27`、`KUI-01..18`） | `FAIL` | P0=1（`U4-01` checkout env 删除风险）；P1=5（`U4-02..06`）；P2=0 | 全部发现已于 `v0.5` 修订关闭 | 本地双计划 v0.4 独立 R4 复审（只读核对；隔离 context、HTTP 超时、OCI 标签、候选审计与 namespace） |
| R4（Claude Code） | 双计划 v0.4 + 账本（`KRD-01..27`、`KUI-01..18`） | `FAIL` | P0=0；P1=1（`U4-P1-1`）；P2=4（`U4-P2-1..3`） | 全部发现已于 `v0.5` 修订关闭 | 本地双计划 v0.4 独立 R4 复审（只读核对；CommonMark/micromark、retry/retention 与自包含 VER） |
| R5（Codex） | 双计划 v0.5 + 账本（`KRD-01..28`、`KUI-01..20`） | `FAIL` | P0=0；P1=4（`U5-01..04`）；P2=1（`X5-01`） | 全部发现已于 `v0.6`（`2026-12-12 16:56:57 UTC`）修订关闭 | 本地双计划 v0.5 独立 R5 复审（只读核对；frozen SHA-256：`16d77916632c71a533f197de791a69a7c34b5b4b4f1f36d9c35fa94cc3cbd160`、`87c7fba7b32bdea43a15ef2ba20a651d89e606836902f4a78d276759d8ba9fae`） |
| R5（Claude Code） | 双计划 v0.5 + 账本（`KRD-01..28`、`KUI-01..20`） | `megaui PASS / Overall FAIL` | megaui P0=0；P1=0；P2=2（`U5-P2-1..2`）；`DEP-KUI-04` 受 `mega2` 缺陷阻断 | 全部发现已于 `v0.6`（`2026-12-12 16:56:57 UTC`）修订关闭；跨仓交付仍需 `KRD-30` | 本地双计划 v0.5 独立 R5 复审（只读核对；frozen SHA-256 同上） |
| R6（Codex） | 双计划 v0.6 + 账本（`KRD-01..30`、`KUI-01..22`） | `FAIL` | mega2 P0=2, P1=8（`M6-01..08`, `X6-01`, `X6-02`）；megaui P0=0, P1=4（`U6-01` `account.id` FK 错配, `U6-02` `KUI-22` 超 AC 上限, `X6-01`, `X6-02`） | `M6-09`、`U6-03` 已与全部 R6 P0/P1 一并于 `v0.7`（`2026-12-12 19:18:41 UTC`）闭环 | 本地双计划 v0.6 独立 R6 复审（`2026-12-12 18:17:43 UTC`；mega2 SHA-256 `4f686737ff772e20bfbfc81d1b26a6baf4650524826077fbcb14200a63b7e422`，megaui SHA-256 `cae4f2a371ebebc97aed88fbe2d8f097d47e292ff7063254edca6b1d7b8793a7`）；报告 `r6-codex-review.md` |
| R6（Claude Code） | 双计划 v0.6 + 账本（`KRD-01..30`、`KUI-01..22`） | `FAIL` | mega2 P0=0, P1=1（`M6-P1-1`）；megaui P0=0, P1=1（`U6-P1-1` `KUI-11` 复合谓词超 `8/8`） | `M6-P2-1..3` 与 `U6-P1-1` 已一并于 `v0.7`（`2026-12-12 19:18:41 UTC`）闭环 | 本地双计划 v0.6 独立 R6 复审（`2026-12-12 18:27:05 UTC`；mega2 SHA-256 `4f686737ff772e20bfbfc81d1b26a6baf4650524826077fbcb14200a63b7e422`，megaui SHA-256 `cae4f2a371ebebc97aed88fbe2d8f097d47e292ff7063254edca6b1d7b8793a7`）；报告 `r6-claude-review.md` |
| R7（Codex） | 双计划 v0.7 + 账本（`KRD-01..36`、`KUI-01..24`） | `FAIL` | mega2 P0=1, P1=6（`M7-01..06`, `X7-01`）；megaui P0=0, P1=4（`U7-01` `KUI-15`/`03` Python `-c` `SyntaxError`, `U7-02` `KUI-16` 先清理变量名 collision, `U7-03` `KUI-22`/`17` 复合框, `U7-04` `KUI-12` 重复键缺检） | 全量 P1 与 P2 `U7-04` 已于 `v0.8`（`2026-12-12 20:35:22 UTC`）全面闭环 | 本地双计划 v0.7 独立 R7 复审（`2026-12-12 19:55 UTC`；mega2 SHA-256 `576d171e77c474af39e0c198eaf5aeb726aedb8cc016427e6aa77c794d46026b`，megaui SHA-256 `778f56472e02162017dc2ef0efc8e0bd0e02d1e73659f2a098c7e7b97181380b`）；报告 `r7-codex-review.md`（SHA-256 `287bc329c3ee570ed60a9acba823755251f8a7ec839a9b0044b7a2cb7160e34b`） |
| R7（Claude Code） | 双计划 v0.7 + 账本（`KRD-01..36`、`KUI-01..24`） | `FAIL` | mega2 P0=0, P1=2（`M7-P1-1`, `M7-P1-2`）；megaui P0=0, P1=1（`U7-P1-1` 多卡复合谓词超 `AC<=8`） | `U7-P1-1` 与 `O-1..O-4` 已一并于 `v0.8`（`2026-12-12 20:35:22 UTC`）闭环 | 本地双计划 v0.7 独立 R7 复审（`2026-12-12 19:55 UTC`；mega2 SHA-256 `576d171e77c474af39e0c198eaf5aeb726aedb8cc016427e6aa77c794d46026b`，megaui SHA-256 `778f56472e02162017dc2ef0efc8e0bd0e02d1e73659f2a098c7e7b97181380b`）；报告 `r7-claude-review.md`（SHA-256 `d038b7c7bf741f23b3e3e72d40c72d750342c735ac6d6d29e3e02ba1de34ccb6`） |
| R8（Codex） | 双计划 v0.8 + 账本（`KRD-01..45`、`KUI-01..28`） | `FAIL` | mega2 P0=1, P1=4（`M8-01..05`, `X8-01`）；megaui P0=0, P1=3（`U8-01` `handlePresencePost` 未 `await`, `U8-02` `KUI-15/16/22/06` 拆卡, `U8-03` `KUI-16` `! docker inspect` 吞错, `X8-01`） | 含 mega2 P2=1 / megaui P2=1 + 措辞对称注记，已与全量 P0/P1 一并于 `v0.9`（`2026-12-12 21:44:14 UTC`）闭环 | 本地双计划 v0.8 独立 R8 复审（`2026-12-12 20:55 UTC`；mega2 SHA-256 `88c4c01ff936baaecb0a5f39574fd648f9af6c58635933de10bb7df4a33324f2`，megaui SHA-256 `a906b4940c632b387a9eadbc7892330892f489e8425dbbcbd65b77d39e121c2a`）；报告 `r8-codex-review.md`（SHA-256 `3c5fc64ffa028ab4d026e0846453dec8168b6ab706a892bc0a77c86248b2e943`） |
| R8（Claude Code） | 双计划 v0.8 + 账本（`KRD-01..45`、`KUI-01..28`） | `megaui PASS / Overall FAIL` | mega2 P0=0, P1=1（`M8-P1-1`）；megaui P0=0, P1=0（`PASS`，不解除 `DEP-KUI-01`）；已于 `v0.9` 全量闭环 | `M8-P2-1..5` 与 `U8-P2-1`（`KUI-18` `grep -q`）、`U8-P2-2`（`KUI-22` 配额）与 `KUI-04` AC2 注记已一并于 `v0.9`（`2026-12-12 21:44:14 UTC`）闭环 | 本地双计划 v0.8 独立 R8 复审（`2026-12-12 20:55 UTC`；mega2 SHA-256 `88c4c01ff936baaecb0a5f39574fd648f9af6c58635933de10bb7df4a33324f2`，megaui SHA-256 `a906b4940c632b387a9eadbc7892330892f489e8425dbbcbd65b77d39e121c2a`）；报告 `r8-claude-review.md`（SHA-256 `a77d6a26d9b2876d7e05731a04d9ca1a787e1d497499d014dda7f0cfc27453e3`） |
| R9（Codex） | 双计划 v0.9 + 账本（`KRD-01..49`、`KUI-01..33`） | `FAIL` | mega2 P0=0, P1=6（`M9-01/03/04/05`, `X9-01`, `X9-02`）；megaui P0=0, P1=4（`U9-01` `KUI-30` 五次冷启未共享、`U9-02` `KUI-12` 证据宽泛、`X9-01` 互审哈希缺比对、`X9-02` 前后缀范围） | 含 `U9-03`（`docker` socket 报错误判 absent）、`M9-02`/`06`；全部已于 `v0.10`（`2026-12-12 22:24:00 UTC`）全量闭环 | 本地双计划 v0.9 独立 R9 复审（`2026-12-12 22:02 UTC`；mega2 SHA-256 `bad409b7eaf9628f7a4813b161afe5fa6eda72e6321f0ff4829464ab4ca35cde`，megaui SHA-256 `e6ea504648a5276e760b54e24d364389aeb31457dd40f37f4a0234c9d79e7b92`）；报告 `r9-codex-review.md`（SHA-256 `2e748e2fe0f48aedfaf774ee4e8f9e33985084b0c96b93b1364c95b1ea283aa`） |
| R9（Claude Code） | 双计划 v0.9 + 账本（`KRD-01..49`、`KUI-01..33`） | `FAIL` | mega2 P0=0, P1=0（`PASS`）；megaui P0=0, P1=1（`U9-P1-1` `KUI-09` 异步签名导致 `presence-panel.test.tsx`/`users.ts` 每卡 `tsc` 失败） | 含 `U9-P2-1`（`KUI-13` / `KRD-17` 缺 `megaui` reviewed-blob 与投影互证）与 3 条 Note；全部已于 `v0.10`（`2026-12-12 22:24:00 UTC`）全量闭环 | 本地双计划 v0.9 独立 R9 复审（`2026-12-12 21:56–22:06 UTC`；mega2 SHA-256 `bad409b7eaf9628f7a4813b161afe5fa6eda72e6321f0ff4829464ab4ca35cde`，megaui SHA-256 `e6ea504648a5276e760b54e24d364389aeb31457dd40f37f4a0234c9d79e7b92`）；报告 `r9-claude-review.md`（SHA-256 `ce223498af7943daac88f8c358ef242946351806dd39af625e1062562e53157e`） |
| R10（Codex） | 双计划 v0.10 + 账本（`KRD-01..51`、`KUI-01..33`） | `FAIL` | mega2 P0=0, P1=3（`X10-01`、`X10-02`、`M10-01`）；megaui P0=0, P1=4（`X10-01` 全身冲突裁决、`X10-02` `- [<CHECKBOX>] ` 碰撞、`U10-01` `KUI-12` 覆写与 `NOT PASSED (exit=1)`、`U10-02` `KUI-30` 串行假并发） | 含 `X10-03`、`U10-03`（`0036..0100`/下划线）、`U10-04`（PG17 匿名卷）、`U10-05`（清理前写观测）、`M10-02`/`03`；全部已于 `v0.11`（`2026-12-12 23:13:26 UTC`）全量闭环 | 本地双计划 v0.10 独立 R10 复审（`2026-12-12 22:43–22:49 UTC`；mega2 SHA-256 `793041fd478e72888f59720fc3e2d2d1e0e2f3908795b6b7473545b150b7c8ec`，megaui SHA-256 `3f616e951cb397560d1041a79971f5f9c0b24160a60093776024dc6c9bd27495`）；报告 `r10-codex-review.md`（SHA-256 `d11441abe10bd75e9c92f9c1b68b5e3dee0cd5518fb7f37655d8c20e217ef3da`） |
| R10（Claude Code） | 双计划 v0.10 + 账本（`KRD-01..51`、`KUI-01..33`） | `PASS` | mega2 P0=0, P1=0（`PASS`）；megaui P0=0, P1=0（`PASS`，不单独解除 `DEP-KUI-01`） | 含 `X10-P2-1`（verdict 全报告唯一声明）、`M10-P2-1` 与 `N1`（`KUI-27`/`33` 中间态说明）等 4 条 Note，全部已于 `v0.11`（`2026-12-12 23:13:26 UTC`）同步闭环 | 本地双计划 v0.10 独立 R10 复审（`2026-12-12 22:43–22:56 UTC`；mega2 SHA-256 `793041fd478e72888f59720fc3e2d2d1e0e2f3908795b6b7473545b150b7c8ec`，megaui SHA-256 `3f616e951cb397560d1041a79971f5f9c0b24160a60093776024dc6c9bd27495`）；报告 `r10-claude-review.md`（SHA-256 `9ee86614f513b15ab95c840fa629ebb083e011828cd83ae17b8be80191121d6d`） |
| R11（Codex） | 双计划 v0.11 + 账本（`KRD-01..52`、`KUI-01..33`） | `FAIL` | mega2 P0=0, P1=1（`M11-01` `KRD-18` 放行全零与重复 SHA）；megaui P0=0, P1=3（`U11-01` `KUI-12` 仅黑名单放行 `vitest FAIL (exit=1)`/`PASS (exit_code=1)`、`U11-02` `KUI-30` 未区分双初始化器身份、`U11-05` `KUI-30` 超 8 AC 上限） | 含 `X11-01..03`、`M11-02..03`、`U11-03`（`0036..1000`/`1000_extra.sql`/`migration 0049`）、`U11-04`（库名参数化与 `escapeIdentifier`）、`U11-06`（Phase 2 摘要）；全部已于 `v0.12`（`2026-12-12 23:45:07 UTC`）全量闭环 | 本地双计划 v0.11 独立 R11 复审（`2026-12-12 23:26–23:34 UTC`；mega2 SHA-256 `453f0a5006cff3be25f4010bff9ee95b917fc738ee62b7b41c08cc5d23437abc`，megaui SHA-256 `99de73d869d3043329227f5ae43f100dd05fbc2707783bc36e59e90e112044fe`）；报告 `r11-codex-review.md`（SHA-256 `80fa4c5562e835de6e11a6277aad117c04d0d4d42d899a769b8a9eef03858a74`） |
| R11（Claude Code） | 双计划 v0.11 + 账本（`KRD-01..52`、`KUI-01..33`） | `PASS` | mega2 P0=0, P1=0（`PASS`）；megaui P0=0, P1=0（`PASS`，不单独解除 `DEP-KUI-01`）；R10 闭环与 FIFO SIGPIPE / real-libra / `tsc` 全绿 | 含 `M11-P2-1`、`X11-P2-1`（全角冒号 `：` 唯一性）与 Notes `N-A..N-E`（`>=30s` `lock_timeout`、`escapeIdentifier`、`PASS (P0=0, P1=0)`），全部已于 `v0.12`（`2026-12-12 23:45:07 UTC`）全量闭环 | 本地双计划 v0.11 独立 R11 复审（`2026-12-12 23:26–23:37 UTC`；mega2 SHA-256 `453f0a5006cff3be25f4010bff9ee95b917fc738ee62b7b41c08cc5d23437abc`，megaui SHA-256 `99de73d869d3043329227f5ae43f100dd05fbc2707783bc36e59e90e112044fe`）；报告 `r11-claude-review.md`（SHA-256 `112c730e49b03bc6125cc4863f7023b0e624dfc0553d336a9eaf68079e46bea8`） |
| R12（Codex） | 双计划 v0.12 + 账本（`KRD-01..52`、`KUI-01..34`） | `FAIL` | mega2 P0=0, P1=1（`X12-01`）；megaui P0=0, P1=3（`X12-01` `KUI-14` 未校验前序落在 `MEGAUI_VERIFIED_SHA` 祖先内、`U12-01` `KUI-12` 放行 `{"exit_code":1}` 与 `rc='1'`、`U12-03` `KUI-30`/`34` 四次分离 SQL 放行先 A 后 B 假同时）；已于 `v0.13` 全量闭环 | 含 `X12-02..04`、`M12-01`、`U12-02`（7 位迁移 `0036..1000000` 与验证器第 3 格注入）、`U12-04`（`KUI-34 VER8` 直驱 `VER1`），全部已于 `v0.13` 同步闭环 | 本地双计划 v0.12 独立 R12 复审（`2026-12-13 00:28–00:35Z`；mega2 SHA-256 `c01dd6a95cdcfc79047e843e5d119e721c0f98cd36bb74d1a1735fb1ea2278db`，megaui SHA-256 `335469f60f7b82f026d74d00d4fccfe6423e860735451395c29ca11e80087f54`）；报告 `r12-codex-review.md`（SHA-256 `44a692b99af5b832be6bdf3acf3bdb172902ba2125c3ee850541657e36ff81d4`） |
| R12（Claude Code） | 双计划 v0.12 + 账本（`KRD-01..52`、`KUI-01..34`） | `PASS` | mega2 P0=0, P1=0（`PASS`）；megaui P0=0, P1=0（`PASS`，单侧不解除 `DEP-KUI-01`）；real-libra / PG18 / `tsc` / 脚本全绿 | 含 P2 `X12-P2-1`（`## 兼容与文档收口` 勾选时机）与 `N-1..N-4`，已于 `v0.13` 闭环 | 本地双计划 v0.12 独立 R12 复审（`2026-12-13 00:27:51–00:47:11Z`；mega2 SHA-256 `c01dd6a95cdcfc79047e843e5d119e721c0f98cd36bb74d1a1735fb1ea2278db`，megaui SHA-256 `335469f60f7b82f026d74d00d4fccfe6423e860735451395c29ca11e80087f54`）；报告 `r12-claude-review.md`（SHA-256 `c03f024f5f0849a9d8a577ab336d272bbd3a3be95b3e199b25ade095c62d00bb`） |
| R13（Codex） | 双计划 v0.13 + 账本（`KRD-01..52`、`KUI-01..34`） | `FAIL` | mega2 P0=0, P1=1（`X13-01`）；megaui P0=0, P1=3（`X13-01`、`U13-01`、`U13-02`）；已于 `v0.14` 全量闭环 | 含 `X13-02..05`、`M13-01`、`U13-03`（mega2 P2=5 / megaui P2=5），全部已于 `v0.14` 同步闭环 | 本地双计划 v0.13 独立 R13 复审（`2026-12-13 01:40–01:50Z`；mega2 SHA-256 `d25fcd119d218fff0f7719932230318cf8bc7b6de21e55df5cfd9900c4689e36`，megaui SHA-256 `3aec797f065906661872ed5608f367d649600df39e81cdde40db0e80215d61ad`）；报告 `r13-codex-review.md`（SHA-256 `b7b5a9b11b75794e9c008059db7268e97f8dc8e13aeba52d9a47203564702f62`） |
| R13（Claude Code） | 双计划 v0.13 + 账本（`KRD-01..52`、`KUI-01..34`） | `PASS` | mega2 P0=0, P1=0（`PASS`）；megaui P0=0, P1=0（`PASS`，单侧不解除 `DEP-KUI-01`）；R12 / real-libra / PG 18.7 / `tsc` / 脚本全绿 | P2=0；4 条非阻塞建议 `N-A..N-D` 已于 `v0.14` 一并吸收强化 | 本地双计划 v0.13 独立 R13 复审（`2026-12-13 01:40:41–02:13:27Z`；mega2 SHA-256 `d25fcd119d218fff0f7719932230318cf8bc7b6de21e55df5cfd9900c4689e36`，megaui SHA-256 `3aec797f065906661872ed5608f367d649600df39e81cdde40db0e80215d61ad`）；报告 `r13-claude-review.md`（SHA-256 `bada6e472706223dc3f223a6cdca33c2da8a283d4c6be8067d07e65c56ee597d`） |
| R14（Codex） | 双计划 v0.14 + 账本（`KRD-01..52`、`KUI-01..34`） | `FAIL` | mega2 P0=0, P1=2（`X14-01`、`X14-04`）；megaui P0=0, P1=4（`X14-01`、`X14-04`、`U14-01`、`U14-02`）；已于 `v0.15` 全量闭环 | 含 `X14-02`、`X14-03`、`M14-01`、`U14-03`（mega2 P2=3 / megaui P2=3），全部已于 `v0.15` 同步闭环 | 本地双计划 v0.14 独立 R14 复审（`2026-12-13 03:06–03:16Z`；mega2 SHA-256 `eca79c3be1ba95916f34143b8c2e376342fc8166a6d60ccb47702fed01387780`，megaui SHA-256 `50e69148b243827e4f4757781388640e64a6022dd7ffc622ed1f113b2ebaeedc`）；报告 `r14-codex-review.md`（SHA-256 `d1cb3be8085893dc6131d5e6c34c3ede10432cd31a30823bc6d14c9a92cac47a`） |
| R14（Claude Code） | 双计划 v0.14 + 账本（`KRD-01..52`、`KUI-01..34`） | `PASS` | mega2 P0=0, P1=0（`PASS`，单侧不解除 `DEP-KUI-01`）；megaui P0=0, P1=0（`PASS`）；real-libra / PG18 / `tsc` / 脚本全绿 | 含 P2 `M14-P2-1`（`KRD-52` 中英文 OrbStack 否定）及非阻塞建议 `N-1..N-3`，均于 `v0.15` 一并闭环 | 本地双计划 v0.14 独立 R14 复审（`2026-12-13 03:06–03:19Z`；mega2 SHA-256 `eca79c3be1ba95916f34143b8c2e376342fc8166a6d60ccb47702fed01387780`，megaui SHA-256 `50e69148b243827e4f4757781388640e64a6022dd7ffc622ed1f113b2ebaeedc`）；报告 `r14-claude-review.md`（SHA-256 `ded6c63bed50bb977c83db0ccc24871c8b6653962e237d17d908f014c8a8cda8`） |
| R15（Codex） | 双计划 v0.15 + 账本（`KRD-01..52`、`KUI-01..34`） | `FAIL` | mega2 P0=0, P1=2（`X15-01`、`X15-04`）；megaui P0=0, P1=3（`X15-01`、`X15-04`、`X15-06`）；已于 `v0.16` 全量闭环 | 含 `X15-02`、`X15-03`、`X15-05`、`X15-06`、`M15-01`、`U15-02`、`U15-03`（mega2 P2=5 / megaui P2=5），全部已于 `v0.16`（`2026-12-13 04:56:17 UTC`）同步闭环 | 本地双计划 v0.15 独立 R15 复审（mega2 SHA-256 `89f72dc8ab5b9d34a0f8482a57bc5d3bef7801e8c939dd69b3a8fb72ac0863d9`，megaui SHA-256 `00a37485fcaab22039220c4b4659cad329efacdbf5b327802589e2360bd58f06`）；报告 `r15-codex-review.md`（SHA-256 `b75637ee7fa9d654e06ff9a67b38bbdd522a7e9b31895de650fc0ea0d072076c`） |
| R15（Claude Code） | 双计划 v0.15 + 账本（`KRD-01..52`、`KUI-01..34`） | `PASS` | mega2 P0=0, P1=0（`PASS`，单侧不解除 `DEP-KUI-01`）；megaui P0=0, P1=0（`PASS`）；R14 / real-libra / PG18 / `tsc` / 脚本全绿 | 含 `X15-P2-1`（Review log 空行）、`X15-P2-2`（终态 `remote-pending` 自检）与 `N-1..N-4`，全部已于 `v0.16`（`2026-12-13 04:56:17 UTC`）一并闭环 | 本地双计划 v0.15 独立 R15 复审（mega2 SHA-256 `89f72dc8ab5b9d34a0f8482a57bc5d3bef7801e8c939dd69b3a8fb72ac0863d9`，megaui SHA-256 `00a37485fcaab22039220c4b4659cad329efacdbf5b327802589e2360bd58f06`）；报告 `r15-claude-review.md`（SHA-256 `76ff0498682f73a30cadeea50015201fe84e2b172c4db49955a735cd243d80ac`） |
| R16（Codex） | 双计划 v0.16 + 账本（`KRD-01..52`、`KUI-01..34`） | `FAIL` | mega2 P0=0, P1=3（`X16-01`、`X16-04`、`X16-05`）；megaui P0=0, P1=5（`X16-01`、`X16-04`、`X16-05`、`X16-06`、`U16-01`）；已于 `v0.17` 全量闭环 | 含 `X16-02`、`X16-03`、`X16-06`、`X16-07`、`X16-08`、`M16-01`、`M16-02`、`U16-02..04`（mega2 P2=7 / megaui P2=7），全部已于 `v0.17`（`2026-12-13 07:04:01 UTC`）同步闭环 | 本地双计划 v0.16 独立 R16 复审（mega2 SHA-256 `668b70db99da3d135f306e603f56419a017621e1cb63f5906cb4abe18dd340e2`，megaui SHA-256 `0e0c01bf4de4b0c45ad65bdbb0c5c0b6b9e5ec2ee4b2973ef8b1a1480a52be35`）；报告 `r16-codex-review.md`（SHA-256 `d2d14f02bfcbc3e12a31233aabca0df8246620b4b7ec1acc31c3e4f674fd30e6`） |
| R16（Claude Code） | 双计划 v0.16 + 账本（`KRD-01..52`、`KUI-01..34`） | `PASS` | mega2 P0=0, P1=0（`PASS`，单侧不解除 `DEP-KUI-01`）；megaui P0=0, P1=0（`PASS`）；real-libra / GC-11 / 脚本全绿 | 含 `M16-P2-1`、`U16-P2-1`、`U16-P2-2` 与 `N-1..N-7`，全部已于 `v0.17`（`2026-12-13 07:04:01 UTC`）一并闭环 | 本地双计划 v0.16 独立 R16 复审（mega2 SHA-256 `668b70db99da3d135f306e603f56419a017621e1cb63f5906cb4abe18dd340e2`，megaui SHA-256 `0e0c01bf4de4b0c45ad65bdbb0c5c0b6b9e5ec2ee4b2973ef8b1a1480a52be35`）；报告 `r16-claude-review.md`（SHA-256 `0ecb6a9e0c4a357fdef3437bfaa71278bae8f541d02c8c80eec7d9c3cee3d553`） |
| R17（Codex） | 双计划 v0.17 + 账本（`KRD-01..52`、`KUI-01..34`） | `FAIL` | mega2 P0=0, P1=5（`X17-01`..`03`、`M17-01`、`M17-02`）；megaui P0=0, P1=3（`X17-01`..`03`）；已于 `v0.18` 全量闭环 | 含 `X17-04`..`06`、`M17-03`、`U17-01`（mega2 P2=4 / megaui P2=4），全部已于 `v0.18`（`2026-12-13 09:23:53 UTC`）同步闭环 | 本地双计划 v0.17 独立 R17 复审（mega2 SHA-256 `56957400249418ff0ae2157325b026657286b5c53c72da1137780714a47c547e`，megaui SHA-256 `c5aa82e1f126251261f2c47e4295d3b1177846b164ad7c68da475be133f0215f`）；报告 `r17-codex-review.md`（SHA-256 `513a9139574d355546afecc20558642588445500bb22c694d829c2b3709657c1`） |
| R17（Claude Code） | 双计划 v0.17 + 账本（`KRD-01..52`、`KUI-01..34`） | `PASS` | mega2 P0=0, P1=0（`PASS`，单侧不解除 `DEP-KUI-01`）；megaui P0=0, P1=0（`PASS`）；real-libra / GC-11 / 脚本全绿 | 含 `M17-P2-1`、`X17-P2-1` 与 `N-1..N-6`（mega2 P2=2 / megaui P2=1），全部已于 `v0.18`（`2026-12-13 09:23:53 UTC`）一并闭环 | 本地双计划 v0.17 独立 R17 复审（mega2 SHA-256 `56957400249418ff0ae2157325b026657286b5c53c72da1137780714a47c547e`，megaui SHA-256 `c5aa82e1f126251261f2c47e4295d3b1177846b164ad7c68da475be133f0215f`）；报告 `r17-claude-review.md`（SHA-256 `d0434de47c28ff4b1f74e3b8168cddc1693466a359d362a7cecfd4bd1660783e`） |
| R18（Codex） | 双计划 v0.18 + 账本（`KRD-01..52`、`KUI-01..34`） | `FAIL` | mega2 P0=0, P1=5（`X18-01`..`03`、`M18-01`、`M18-02`）；megaui P0=0, P1=3（`X18-01`..`03`）；已于 `v0.19` 全量闭环 | 含 `X18-04`、`M18-03`..`05`（mega2 P2=4 / megaui P2=1），全部已于 `v0.19`（`2026-12-13 12:59:32 UTC`）同步闭环 | 本地双计划 v0.18 独立 R18 复审（mega2 SHA-256 `accbc724ec80c7b05fc2685ffaf98ca6a05f3b2c1e215f197220877a551590c0`，megaui SHA-256 `0ca3b7deb81e1dca3d39a365e3787b89e8b3937325261f9940648aae53f980ef`）；报告 `r18-codex-review.md`（SHA-256 `a1e17d6c1b5c4e5cbb2df3c2f1f6e357f60d3db0c5fa49262ea8875eb72707b2`） |
| R18（Claude Code） | 双计划 v0.18 + 账本（`KRD-01..52`、`KUI-01..34`） | `PASS` | mega2 P0=0, P1=0（`PASS`，单侧不解除 `DEP-KUI-01`）；megaui P0=0, P1=0（`PASS`）；real-libra / GC-11 / 脚本全绿 | 含 `M18-P2-1`、`M18-P2-2`、`X18-P2-1` 与 `N-1..N-6`（mega2 P2=3 / megaui P2=1），全部已于 `v0.19`（`2026-12-13 12:59:32 UTC`）一并响应闭环 | 本地双计划 v0.18 独立 R18 复审（mega2 SHA-256 `accbc724ec80c7b05fc2685ffaf98ca6a05f3b2c1e215f197220877a551590c0`，megaui SHA-256 `0ca3b7deb81e1dca3d39a365e3787b89e8b3937325261f9940648aae53f980ef`）；报告 `r18-claude-review.md`（SHA-256 `b141d8bd01dc40d69fad3932d4919bf9d6795dfc30dd471eee94207d3741d0ed`） |
| R19（Codex） | 双计划 v0.19 + 账本（`KRD-01..52`、`KUI-01..34`） | `FAIL` | mega2 P0=0, P1=6（`X19-01..04`、`M19-01`、`M19-02`）；megaui P0=0, P1=4（`X19-01..04`）；已于 `v0.20` 全量闭环 | 含 `X19-05`、`X19-06`、`M19-03`、`M19-04`、`U19-01`（mega2 P2=4 / megaui P2=3），全部已于 `v0.20`（`2026-12-13 16:19:03 UTC`）同步闭环 | 本地双计划 v0.19 独立 R19 复审（mega2 SHA-256 `11607a088b48393eee871f0621c5eb1dfbb720af876f59c3243a102b934316d5`，megaui SHA-256 `10a7db15cd09621675a652e518e20699e8b68549996d10cc437e882ac58dd84d`）；报告 `r19-codex-review.md`（SHA-256 `7d3d724ff601ffe3afaa108d47958b800205822c2ac7593b2af792b09732b94d`） |
| R19（Claude Code） | 双计划 v0.19 + 账本（`KRD-01..52`、`KUI-01..34`） | `PASS` | mega2 P0=0, P1=0（`PASS`，单侧不解除 `DEP-KUI-01`）；megaui P0=0, P1=0（`PASS`）；real-libra / GC-11 / 脚本全绿 | 含 `X19-P2-1`、`X19-P2-2`、`M19-P2-1`、`M19-P2-2` 与 `N-1..N-4`（mega2 P2=4 / megaui P2=2），全部已于 `v0.20`（`2026-12-13 16:19:03 UTC`）一并响应闭环 | 本地双计划 v0.19 独立 R19 复审（mega2 SHA-256 `11607a088b48393eee871f0621c5eb1dfbb720af876f59c3243a102b934316d5`，megaui SHA-256 `10a7db15cd09621675a652e518e20699e8b68549996d10cc437e882ac58dd84d`）；报告 `r19-claude-review.md`（SHA-256 `6686f6c1f53b6e0ff6491087154f2d45b1a3dccb1da96e1ed68e8934f9406697`） |
| R20（Codex） | 双计划 v0.20 + 账本（`KRD-01..52`、`KUI-01..34`） | `FAIL` | mega2 P0=0, P1=4（`X20-01..03`、`M20-01`）；megaui P0=0, P1=3（`X20-01..03`）；已于 `v0.21` 全量闭环 | 含 `X20-04..06`、`M20-02..03`、`U20-01`（mega2 P2=5 / megaui P2=4），全部已于 `v0.21`（`2026-12-13 18:47:15 UTC`）同步闭环 | 本地双计划 v0.20 独立 R20 复审（mega2 SHA-256 `23b888ebdbe569c18a9039d0683e990025659739850b6cc88304cb0daff24546`，megaui SHA-256 `2e09b246a3a1a30a64ab3302fffa77e5a516d02479d5d82b608331ecffce3e4c`）；报告 `r20-codex-review.md`（SHA-256 `ef92b906e61194a65aeffc52d0c3862f985bd660f2fff22f8e5645d089edc700`） |
| R20（Claude Code） | 双计划 v0.20 + 账本（`KRD-01..52`、`KUI-01..34`） | `PASS` | mega2 P0=0, P1=0（`PASS`，单侧不解除 `DEP-KUI-01`）；megaui P0=0, P1=0（`PASS`）；real-libra / GC-11 / 脚本全绿 | 含 `X20-P2-1..3`、`M20-P2-1` 与 `N-1..N-7`（mega2 P2=4 / megaui P2=3），全部已于 `v0.21`（`2026-12-13 18:47:15 UTC`）一并响应闭环 | 本地双计划 v0.20 独立 R20 复审（mega2 SHA-256 `23b888ebdbe569c18a9039d0683e990025659739850b6cc88304cb0daff24546`，megaui SHA-256 `2e09b246a3a1a30a64ab3302fffa77e5a516d02479d5d82b608331ecffce3e4c`）；报告 `r20-claude-review.md`（SHA-256 `60dabe7f9ca46a54fc9dbf8ae3c92ef3eb9ff8189bb81d8732b97e69cb8a5c88`） |
| R28（Codex） | 双计划 v0.28 + 账本（`KRD-01..52`、`KUI-01..34`） | `FAIL` | mega2 P0=0, P1=5（`X27-01`、`X26-02`、`X28-01`、`X26-P2-2`、`X28-02`）；megaui P0=0, P1=5（`X27-01`、`X26-02`、`X28-01`、`X26-P2-2`、`X27-P2-3`、`X28-03`）；已于 `v0.29` 全量闭环 | mega2 P2=0 / megaui P2=1（`X28-04`），全部已于 `v0.29`（`2026-12-14 23:37:01 UTC`）同步闭环 | 本地双计划 v0.28 独立 R28 复审（mega2 SHA-256 `e1dcbb4ec5b6b797f87ac8975a828b983f4be359aabc56baebf11bfd8bfc0194`，megaui SHA-256 `faff5a7d866848bf11073695ccf25e4a306b7f8b54b7a2a35dc7eda5567fe57e`）；报告 `r28-codex-review.md`（SHA-256 `4d5066fb7428cfc3605c3c819eb163da459923281539386635a0a471641211d6`） |
| R28（Claude Code） | 双计划 v0.28 + 账本（`KRD-01..52`、`KUI-01..34`） | `PASS` | mega2 P0=0, P1=0（`PASS`，单侧不解除 `DEP-KUI-01`）；megaui P0=0, P1=0（`PASS`）；两侧 P2 均在 `v0.29` 闭环 | 含 `X21-P2-2`、`X26-P2-2`、`X27-P2-1`、`X27-P2-3`、`X28-P2-1..5`（mega2 P2=6 / megaui P2=8），全部已于 `v0.29`（`2026-12-14 23:37:01 UTC`）一并响应闭环 | 本地双计划 v0.28 独立 R28 复审（mega2 SHA-256 `e1dcbb4ec5b6b797f87ac8975a828b983f4be359aabc56baebf11bfd8bfc0194`，megaui SHA-256 `faff5a7d866848bf11073695ccf25e4a306b7f8b54b7a2a35dc7eda5567fe57e`）；报告 `r28-claude-review.md`（SHA-256 `cbaaa32cf01dcaee093fba60e01683ff7687905cd4f2d99997bbbf00529f667e`） |
| R27（Codex） | 双计划 v0.27 + 账本（`KRD-01..52`、`KUI-01..34`） | `FAIL` | mega2 P0=0, P1=3（`X27-01..02`、`X26-02`）；megaui P0=0, P1=3（`X27-01..02`、`X26-02`）；已于 `v0.28` 全量闭环 | 含 `X26-03`、`X27-P2-1`、`X27-P2-3`（mega2 P2=3 / megaui P2=3），全部已于 `v0.28`（`2026-12-14 22:59:25 UTC`）同步闭环 | 本地双计划 v0.27 独立 R27 复审（mega2 SHA-256 `0f1d4b9b82ed9c5e59d940d982fb8c9be9e5b61bf59a0fb51d68d4120aeda65c`，megaui SHA-256 `54f9320c7c4d0515902c8b3a9e6bdb21a2be05799f8a155f766b273610bfe7a8`）；报告 `r27-codex-review.md`（SHA-256 `6e5a846c421a69a73e5659e0cf31be8d8dd1762202e4d983185e0b0dc1975f8d`） |
| R27（Claude Code） | 双计划 v0.27 + 账本（`KRD-01..52`、`KUI-01..34`） | `PASS` | mega2 P0=0, P1=0（`PASS`，单侧不解除 `DEP-KUI-01`）；megaui P0=0, P1=0（`PASS`）；两侧 P2 均在 `v0.28` 闭环 | 含 `X27-P2-1..3`、`X26-P2-1..2`、`X21-P2-2`（mega2 P2=5 / megaui P2=5），全部已于 `v0.28`（`2026-12-14 22:59:25 UTC`）一并响应闭环 | 本地双计划 v0.27 独立 R27 复审（mega2 SHA-256 `0f1d4b9b82ed9c5e59d940d982fb8c9be9e5b61bf59a0fb51d68d4120aeda65c`，megaui SHA-256 `54f9320c7c4d0515902c8b3a9e6bdb21a2be05799f8a155f766b273610bfe7a8`）；报告 `r27-claude-review.md`（SHA-256 `6975a1faf8350de8d3d3d5c997c3c4fb8e6cbe8be6c821b0b7ace6a1c001d418`） |
| R26（Codex） | 双计划 v0.26 + 账本（`KRD-01..52`、`KUI-01..34`） | `FAIL` | mega2 P0=0, P1=2（`X26-01..02`）；megaui P0=0, P1=2（`X26-01..02`）；已于 `v0.27` 全量闭环 | 含 `X26-03`（mega2 P2=1 / megaui P2=1），全部已于 `v0.27`（`2026-12-14 19:30:33 UTC`）同步闭环 | 本地双计划 v0.26 独立 R26 复审（mega2 SHA-256 `76b300a84504e3202ee036874c054df4a7b278f55dd020b97faba856b4517cf0`，megaui SHA-256 `0483800be24ede3a98ba7d05a613aa2f5a84ddd725e6c33a088aeff0ee51473c`）；报告 `r26-codex-review.md`（SHA-256 `6b4e49dff19f10cfc829dc250a414c211ea9299c174deda36ac20a0448a9d8fa`） |
| R26（Claude Code） | 双计划 v0.26 + 账本（`KRD-01..52`、`KUI-01..34`） | `PASS` | mega2 P0=0, P1=0（`PASS`，单侧不解除 `DEP-KUI-01`）；megaui P0=0, P1=0（`PASS`）；两侧 P2 均在 `v0.27` 闭环 | 含 `X26-P2-1..2`、`X23-P2-2`、`X21-P2-2`（mega2 P2=3 / megaui P2=4），全部已于 `v0.27`（`2026-12-14 19:30:33 UTC`）一并响应闭环 | 本地双计划 v0.26 独立 R26 复审（mega2 SHA-256 `76b300a84504e3202ee036874c054df4a7b278f55dd020b97faba856b4517cf0`，megaui SHA-256 `0483800be24ede3a98ba7d05a613aa2f5a84ddd725e6c33a088aeff0ee51473c`）；报告 `r26-claude-review.md`（SHA-256 `2f331a254ce4539a580e719abedd531f1fccbf844750644d16d5a5e3fbdd432b`） |
| R25（Codex） | 双计划 v0.25 + 账本（`KRD-01..52`、`KUI-01..34`） | `FAIL` | mega2 P0=0, P1=2（`X25-01..02`）；megaui P0=0, P1=2（`X25-01..02`）；已于 `v0.26` 全量闭环 | 含 `X25-03`（mega2 P2=1 / megaui P2=1），全部已于 `v0.26`（`2026-12-14 19:00:36 UTC`）同步闭环 | 本地双计划 v0.25 独立 R25 复审（mega2 SHA-256 `6ed452a322a41f7103c7c3fc178d108b4fb988639ee3ef7d782d8fb3db707470`，megaui SHA-256 `9a90e91cdf65c5f32d9c60e5a6fe1c0c50a573a30753bc2a4515bddff6dd6ed7`）；报告 `r25-codex-review.md`（SHA-256 `696e966e916ac63a61e6088d8578caaad648ad5859a3c6dc41aaaa25d3f68e14`） |
| R25（Claude Code） | 双计划 v0.25 + 账本（`KRD-01..52`、`KUI-01..34`） | `PASS` | mega2 P0=0, P1=0（`PASS`，单侧不解除 `DEP-KUI-01`）；megaui P0=0, P1=0（`PASS`）；两侧 P2 均在 `v0.26` 闭环 | 含 `X25-P2-1`、`X23-P2-1..2`、`X21-P2-2`（mega2 P2=3 / megaui P2=4），全部已于 `v0.26`（`2026-12-14 19:00:36 UTC`）一并响应闭环 | 本地双计划 v0.25 独立 R25 复审（mega2 SHA-256 `6ed452a322a41f7103c7c3fc178d108b4fb988639ee3ef7d782d8fb3db707470`，megaui SHA-256 `9a90e91cdf65c5f32d9c60e5a6fe1c0c50a573a30753bc2a4515bddff6dd6ed7`）；报告 `r25-claude-review.md`（SHA-256 `a9d28f6ae4285b32df3894f6149ab486b6979b67a88ae0e1ac12b47f306d64f3`） |
| R24（Codex） | 双计划 v0.24 + 账本（`KRD-01..52`、`KUI-01..34`） | `FAIL` | mega2 P0=0, P1=3（`X24-01..02`、`M24-01`）；megaui P0=0, P1=2（`X24-01..02`）；已于 `v0.25` 全量闭环 | 含 `X24-03`、`M24-02`（mega2 P2=2 / megaui P2=1），全部已于 `v0.25`（`2026-12-14 18:28:43 UTC`）同步闭环 | 本地双计划 v0.24 独立 R24 复审（mega2 SHA-256 `52314c1baf8b4aa6cd6b21cc1217496ae99e9bee89ff6c89c7084fe00b0b194e`，megaui SHA-256 `9144b6c2fd8aba7dd48f3f9fc603177246fc5c025438d172571fbf2037602666`）；报告 `r24-codex-review.md`（SHA-256 `617e9ef31db8447071b630a353e5761452ecb643759c3bb82500ba38024637ed`） |
| R24（Claude Code） | 双计划 v0.24 + 账本（`KRD-01..52`、`KUI-01..34`） | `PASS` | mega2 P0=0, P1=0（`PASS`，单侧不解除 `DEP-KUI-01`）；megaui P0=0, P1=0（`PASS`）；两侧 P2 均在 `v0.25` 闭环 | 含 `X23-P2-1..2`、`X22-P2-2`、`X21-P2-2`（mega2 P2=3 / megaui P2=4），全部已于 `v0.25`（`2026-12-14 18:28:43 UTC`）一并响应闭环 | 本地双计划 v0.24 独立 R24 复审（mega2 SHA-256 `52314c1baf8b4aa6cd6b21cc1217496ae99e9bee89ff6c89c7084fe00b0b194e`，megaui SHA-256 `9144b6c2fd8aba7dd48f3f9fc603177246fc5c025438d172571fbf2037602666`）；报告 `r24-claude-review.md`（SHA-256 `cd2a5628da6fdf45ed3ef92f7a5f32177d765d90891802fc203964f8226b2ee6`） |
| R23（Codex） | 双计划 v0.23 + 账本（`KRD-01..52`、`KUI-01..34`） | `FAIL` | mega2 P0=0, P1=4（`X23-01..03`、`M23-01`）；megaui P0=0, P1=3（`X23-01..03`）；已于 `v0.24` 全量闭环 | 含 `X23-04`、`M23-02`（mega2 P2=2 / megaui P2=1），全部已于 `v0.24`（`2026-12-14 17:16:09 UTC`）同步闭环 | 本地双计划 v0.23 独立 R23 复审（mega2 SHA-256 `641620a51af99daa402dfcd3a340603e78b9ecb80f19d802c0d40ad87f77a4a9`，megaui SHA-256 `c85484d02fe7fa3b0c8fe63017e90d30b6acef67629dda991b23e9381010f23e`）；报告 `r23-codex-review.md`（SHA-256 `912c542e8d46943977ce9b320524f84b679ad022332108d306f9619f80ba672c`） |
| R23（Claude Code） | 双计划 v0.23 + 账本（`KRD-01..52`、`KUI-01..34`） | `FAIL` | mega2 P0=0, P1=1（`M23-01`）；megaui P0=0, P1=0（`PASS`，单侧不解除 `DEP-KUI-01`）；mega2 阻塞已于 `v0.24` 闭环 | 含 `X23-P2-1..2`、`X22-P2-2`、`X21-P2-2`（mega2 P2=4 / megaui P2=4），全部已于 `v0.24`（`2026-12-14 17:16:09 UTC`）一并响应闭环 | 本地双计划 v0.23 独立 R23 复审（mega2 SHA-256 `641620a51af99daa402dfcd3a340603e78b9ecb80f19d802c0d40ad87f77a4a9`，megaui SHA-256 `c85484d02fe7fa3b0c8fe63017e90d30b6acef67629dda991b23e9381010f23e`）；报告 `r23-claude-review.md`（SHA-256 `998c8e3a40e70a74cacb64107636fbe32d6d8ea26d7bea919cf4e821cb17dab4`） |
| R22（Codex） | 双计划 v0.22 + 账本（`KRD-01..52`、`KUI-01..34`） | `FAIL` | mega2 P0=0, P1=4（`X22-01..03`、Codex `M22-01`）；megaui P0=0, P1=3（`X22-01..03`）；已于 `v0.23` 全量闭环 | 含 `X22-04..05`、`M22-02..03`（mega2 P2=4 / megaui P2=2），全部已于 `v0.23`（`2026-12-14 16:47:46 UTC`）同步闭环 | 本地双计划 v0.22 独立 R22 复审（mega2 SHA-256 `6cf40cc07acc50ce5b0f7f81bae07d752261910bd733cec17be97029fc8169e2`，megaui SHA-256 `4555dce7c1e7b7bcceba87a3929ea8c2dcf9b003e0da7f45ab47118b3419bf7a`）；报告 `r22-codex-review.md`（SHA-256 `5b2f256be221d54e270d13d7b73104ee0df5c0c5cfa3272830710ec12ab4f487`） |
| R22（Claude Code） | 双计划 v0.22 + 账本（`KRD-01..52`、`KUI-01..34`） | `FAIL` | mega2 P0=0, P1=1（Claude `M22-01`）；megaui P0=0, P1=0（`PASS`，单侧不解除 `DEP-KUI-01`）；mega2 阻塞已于 `v0.23` 闭环 | 含 `X22-P2-1..2`、`X21-P2-2` residual、`M22-P2-1..2`（mega2 P2=5 / megaui P2=3），全部已于 `v0.23`（`2026-12-14 16:47:46 UTC`）一并响应闭环 | 本地双计划 v0.22 独立 R22 复审（mega2 SHA-256 `6cf40cc07acc50ce5b0f7f81bae07d752261910bd733cec17be97029fc8169e2`，megaui SHA-256 `4555dce7c1e7b7bcceba87a3929ea8c2dcf9b003e0da7f45ab47118b3419bf7a`）；报告 `r22-claude-review.md`（SHA-256 `4d0ee3b2505730fa0a1bba0d6bc0815b6dd61bf752941f38b30a598c7fd61add`） |
| R21（Codex） | 双计划 v0.21 + 账本（`KRD-01..52`、`KUI-01..34`） | `FAIL` | mega2 P0=0, P1=4（`X21-01..03`、`M21-01`）；megaui P0=0, P1=3（`X21-01..03`）；已于 `v0.22` 全量闭环 | 含 `X21-04..06`、`M21-02..03`、`U21-01..02`（mega2 P2=5 / megaui P2=4），全部已于 `v0.22`（`2026-12-14 15:46:49 UTC`）同步闭环 | 本地双计划 v0.21 独立 R21 复审（mega2 SHA-256 `6a15e7686c7273729ed1f4a0bd502422705aa92500271ee9b827fdf24c194eb9`，megaui SHA-256 `9231f727a97f67ea77e482e4b2320385d146a4ade43ebc8de49edccefc729241`）；报告 `r21-codex-review.md`（SHA-256 `9631789adc8d0bb216e6282cbd79911bc5c727e401d013cee58fb26e144e1ed9`） |
| R21（Claude Code） | 双计划 v0.21 + 账本（`KRD-01..52`、`KUI-01..34`） | `PASS` | mega2 P0=0, P1=0（`PASS`，单侧不解除 `DEP-KUI-01`）；megaui P0=0, P1=0（`PASS`）；两侧 P2 均在 `v0.22` 闭环 | 含 `X21-P2-1..3`、`M21-P2-1` 与 `N-1..N-7`（mega2 P2=4 / megaui P2=3），全部已于 `v0.22`（`2026-12-14 15:46:49 UTC`）一并响应闭环 | 本地双计划 v0.21 独立 R21 复审（mega2 SHA-256 `6a15e7686c7273729ed1f4a0bd502422705aa92500271ee9b827fdf24c194eb9`，megaui SHA-256 `9231f727a97f67ea77e482e4b2320385d146a4ade43ebc8de49edccefc729241`）；报告 `r21-claude-review.md`（SHA-256 `07b2641bf70f9ffe8742b02c8f23b1db2b51a64c0b40ed9eae8a34b7fc6676b3`） |
| R29（Claude Code） | 双计划 v0.29 | 原始报告未核验 | 不追记数值 | 见 v0.30 修订记录 | 历史索引，不用作开工凭据 |
| R29（Codex） | 双计划 v0.29 | 原始报告未核验 | 不追记数值 | 见 v0.30 修订记录 | 历史索引，不用作开工凭据 |
| R30（Claude Code） | 双计划 v0.30 | 原始报告未核验 | 不追记数值 | 见 v0.31 修订记录 | 历史索引，不用作开工凭据 |
| R30（Codex） | 双计划 v0.30 | 原始报告未核验 | 不追记数值 | 见 v0.31 修订记录 | 历史索引，不用作开工凭据 |
| R31（Claude Code） | 双计划 v0.31 | 原始报告未核验 | 不追记数值 | 见 v0.32 修订记录 | 历史索引，不用作开工凭据 |
| R31（Codex） | 双计划 v0.31 | 原始报告未核验 | 不追记数值 | 见 v0.32 修订记录 | 历史索引，不用作开工凭据 |
| R32（Claude Code） | 双计划 v0.32 | 原始报告未核验 | 不追记数值 | 见 v0.33 修订记录 | 历史索引，不用作开工凭据 |
| R32（Codex） | 双计划 v0.32 | 原始报告未核验 | 不追记数值 | 见 v0.33 修订记录 | 历史索引，不用作开工凭据 |
| R33（Claude Code） | 双计划 v0.33 | 原始报告未核验 | 不追记数值 | v0.33 落地提交摘要记载通过，原报告未随仓库提供 | 历史索引，不用作开工凭据 |
| R33（Codex） | 双计划 v0.33 | 原始报告未核验 | 不追记数值 | v0.33 落地提交摘要记载通过，原报告未随仓库提供 | 历史索引，不用作开工凭据 |
| R34（Claude Code） | 双仓 v0.34 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=1, P2=7)；megaui Verdict: FAIL (P0=0, P1=1, P2=7) | 见 v0.35 修订 | mega2_sha=203a932964a2412a1da8e1ba799d2f302b3bda0496aac4231d4c8b1932773102; megaui_sha=70837c5bc7668e3e207f4fb479b3975456baa9f1e20d129b0cbd91cb55087e94; report_sha=8effddb792ea08d6931c4f3aa556285a66d083db3e890f6599f9aa8b799dc19c |
| R34（Codex） | 双仓 v0.34 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=5, P2=2)；megaui Verdict: FAIL (P0=0, P1=7, P2=3) | 见 v0.35 修订 | mega2_sha=203a932964a2412a1da8e1ba799d2f302b3bda0496aac4231d4c8b1932773102; megaui_sha=70837c5bc7668e3e207f4fb479b3975456baa9f1e20d129b0cbd91cb55087e94; report_sha=4d71303b0b3a4dcfe0fbad49cf19bc6ad90b4ee05de851450b2ef3c3fc981d3e |
| R35（Claude Code） | 双仓 v0.35 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=1, P2=5)；megaui Verdict: PASS (P0=0, P1=0, P2=3) | 见 v0.36 修订 | mega2_sha=4eb72f15002f46fbfc292830f31e8b77367f46661924871b5557f3db80764640; megaui_sha=7ed5880144d4c21ce0dda52c670d51f3c140fd9ad7409fc43223569db1e1ad8e; report_sha=f9f6901fd5139ae2b2ff0ea0a59eb68f45f73d2f8c0bed738fb5b6b0f6d625c5 |
| R35（Codex） | 双仓 v0.35 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=3, P2=2)；megaui Verdict: FAIL (P0=0, P1=2, P2=2) | 见 v0.36 修订 | mega2_sha=4eb72f15002f46fbfc292830f31e8b77367f46661924871b5557f3db80764640; megaui_sha=7ed5880144d4c21ce0dda52c670d51f3c140fd9ad7409fc43223569db1e1ad8e; report_sha=0eaaded7d1e9474563da359e6269f37814838ff163787d69d9ba5a6cc8124bb3 |
| R36（Claude Code） | 双仓 v0.36 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=3, P2=3)；megaui Verdict: PASS (P0=0, P1=0, P2=1) | 见 v0.37 修订 | mega2_sha=fb73b78e54156afad3e20d28ca98504ca9591407a1c35240b309408ef46735d2; megaui_sha=4be7c430f10f2fb43ea80687ff909a208848f55e8198c5a8290c9285e783c695; report_sha=4f93c8246679627eed6b70b5bc36b4fbac583bafde4adcb895164e8db3319d66 |
| R36（Codex） | 双仓 v0.36 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=1, P2=3)；megaui Verdict: FAIL (P0=0, P1=1, P2=3) | 见 v0.37 修订 | mega2_sha=fb73b78e54156afad3e20d28ca98504ca9591407a1c35240b309408ef46735d2; megaui_sha=4be7c430f10f2fb43ea80687ff909a208848f55e8198c5a8290c9285e783c695; report_sha=54d3075500f11da55f06cc0c746d46b3789f1d92ff8b5fb50dff9dc96567b9c8 |
| R37（Claude Code） | 双仓 v0.37 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=1, P2=5)；megaui Verdict: PASS (P0=0, P1=0, P2=3) | 见 v0.38 修订 | mega2_sha=3a63c1cf58fb0f9d7dfdf37129b5ee1f0b6f7fc2c3f3909e7343f82e3dd02180; megaui_sha=e21c098646403ff63897d06f5cb43aa3d43978fb298ded1950015eec67fba094; report_sha=d08b8e2789ad97d55f92f4838c3e95964b7374dd62ec45292b190f0d3be79da8 |
| R37（Codex） | 双仓 v0.37 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=4, P2=3)；megaui Verdict: FAIL (P0=0, P1=3, P2=1) | 见 v0.38 修订 | mega2_sha=3a63c1cf58fb0f9d7dfdf37129b5ee1f0b6f7fc2c3f3909e7343f82e3dd02180; megaui_sha=e21c098646403ff63897d06f5cb43aa3d43978fb298ded1950015eec67fba094; report_sha=39b9d5dcd75c28b889774b0a761991a0d1f67e0c87786e4eebc1b627394253fe |
| R38（Claude Code） | 双仓 v0.38 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=2, P2=9)；megaui Verdict: PASS (P0=0, P1=0, P2=5) | 见 v0.39 修订 | mega2_sha=cb095fe6da8ab04cf1c1e07b9f05fce543a89c0222873e8b89e29c2f376fe380; megaui_sha=d86768f4161f8cda67bf2c8151bf5fedfaa07ff777deaf54052c80ad007cc9fb; report_sha=0a2a95242c6c5a760683167766b72b7f7f8741e0dc8f99c957d1075ec30b093a |
| R38（Codex） | 双仓 v0.38 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=5, P2=2)；megaui Verdict: FAIL (P0=0, P1=4, P2=2) | 见 v0.39 修订 | mega2_sha=cb095fe6da8ab04cf1c1e07b9f05fce543a89c0222873e8b89e29c2f376fe380; megaui_sha=d86768f4161f8cda67bf2c8151bf5fedfaa07ff777deaf54052c80ad007cc9fb; report_sha=fff5d63e2095eef56695549c4bb6ef4f9d7889519fc449fbf865f04c76e05d9e |
| R39（Claude Code） | 双仓 v0.39 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=3, P2=5)；megaui Verdict: FAIL (P0=0, P1=1, P2=3) | 见 v0.40 修订 | mega2_sha=2a430e28bc339bd0163967b1685de0fedd05ce560e2bb55cf3a5e0122a96ebc6; megaui_sha=6085f0e9602776dde8251dac17938bd4b3d3a22fc3abb2c564e0177ba6f60214; report_sha=7098bc6757f4ea2de3b304c5649a4c4409d45abc7aed2b46beea4def244b7380 |
| R39（Codex） | 双仓 v0.39 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=4, P2=3)；megaui Verdict: FAIL (P0=0, P1=2, P2=3) | 见 v0.40 修订 | mega2_sha=2a430e28bc339bd0163967b1685de0fedd05ce560e2bb55cf3a5e0122a96ebc6; megaui_sha=6085f0e9602776dde8251dac17938bd4b3d3a22fc3abb2c564e0177ba6f60214; report_sha=9872c31d3406a1e89693782a6c8927924777facbf9622ea9b0a9cb2dcdf15e15 |
| R40（Claude Code） | 双仓 v0.40 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=2, P2=6)；megaui Verdict: PASS (P0=0, P1=0, P2=4) | 见 v0.41 修订 | mega2_sha=18ae68205317bc6595eaf077c51b326f6ed2fcf3db428c57cb6b3566c89b42e9; megaui_sha=e744b2c9294bf65dd7e712f14d9043cc07d88e1069eb908bd9b38a1d4aaf620e; report_sha=d80b806a73b47dbca0cfbaa60478472b45d570071c4407f556650c7888e61637 |
| R40（Codex） | 双仓 v0.40 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=2, P2=2)；megaui Verdict: FAIL (P0=0, P1=1, P2=2) | 见 v0.41 修订 | mega2_sha=18ae68205317bc6595eaf077c51b326f6ed2fcf3db428c57cb6b3566c89b42e9; megaui_sha=e744b2c9294bf65dd7e712f14d9043cc07d88e1069eb908bd9b38a1d4aaf620e; report_sha=414daf6dd63a6477d47132871a333921318dd6efe799f3465d02ae6296462dd0 |
| R41（Claude Code） | 双仓 v0.41 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=2, P2=5)；megaui Verdict: FAIL (P0=0, P1=1, P2=2) | 见 v0.42 修订 | mega2_sha=7fd0defa5dac8f7702bc83f66d670740e2fcb52eb50105c0d2ff13bf0e380bbd; megaui_sha=bb92fb5035cf6edb73520915ded5e0debca8fa851cd5709cb161455365a464ff; report_sha=cf996563c99c92d042ea342c21d33c0bdb261ce6e8bc1d388a6234bd70fa604c |
| R41（Codex） | 双仓 v0.41 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=1, P2=2)；megaui Verdict: FAIL (P0=0, P1=1, P2=2) | 见 v0.42 修订 | mega2_sha=7fd0defa5dac8f7702bc83f66d670740e2fcb52eb50105c0d2ff13bf0e380bbd; megaui_sha=bb92fb5035cf6edb73520915ded5e0debca8fa851cd5709cb161455365a464ff; report_sha=bea4773e722bc29531301909d3e19007bafb505426f06e061f4e6828499f8951 |
| R42（Claude Code） | 双仓 v0.42 和 5 账本 | PASS | mega2 Verdict: PASS (P0=0, P1=0, P2=4)；megaui Verdict: PASS (P0=0, P1=0, P2=4) | 见 v0.43 修订 | mega2_sha=53b2e84087193188021e9f3d01620dee650b35faf58be6a6951526b53c581960; megaui_sha=12244df765f47878de7cb6c8bd1baab2412570b7f216bf0c35bb0f8973100f97; report_sha=0808a6a0861cf58d6da0ee612ad981af334b26ce631c5ba3145e66fceb1fe6ac |
| R42（Codex） | 双仓 v0.42 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=1, P2=1)；megaui Verdict: FAIL (P0=0, P1=2, P2=1) | 见 v0.43 修订 | mega2_sha=53b2e84087193188021e9f3d01620dee650b35faf58be6a6951526b53c581960; megaui_sha=12244df765f47878de7cb6c8bd1baab2412570b7f216bf0c35bb0f8973100f97; report_sha=788cd10bb6badb1893453a129d4e6789afe13180055851a91f455b70fd9f5cea |
| R43（Claude Code） | 双仓 v0.43 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=1, P2=4)；megaui Verdict: PASS (P0=0, P1=0, P2=3) | 见 v0.44 修订 | mega2_sha=582b89691593123f6dfcc2512867937e252f741ff18b8044adf934c97f877ebb; megaui_sha=3bc58395d2dc0e9cf1b5bd507c9bc92e7dd326601b7636b6546f30db5a1c67cd; report_sha=57dee8f090128d047dd923e285ca82b40a101317d03d4324eebb0c83647e104f |
| R43（Codex） | 双仓 v0.43 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=3, P2=1)；megaui Verdict: FAIL (P0=0, P1=1, P2=2) | 见 v0.44 修订 | mega2_sha=582b89691593123f6dfcc2512867937e252f741ff18b8044adf934c97f877ebb; megaui_sha=3bc58395d2dc0e9cf1b5bd507c9bc92e7dd326601b7636b6546f30db5a1c67cd; report_sha=962a037a9d2b217452e363d55bb121ca87cef3e2c39caefa58f95efc2a92d7cf |
| R44（Claude Code） | 双仓 v0.44 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=3, P2=7)；megaui Verdict: FAIL (P0=0, P1=2, P2=5) | 见 v0.45 修订 | mega2_sha=cb0e2762636a35d30e692bc4b98b9bd3a581e9258eb9ad4c6e10e06a98dc6541; megaui_sha=6e07cc6e6d20c2f69fa3cf0df20c53b3daf208cc44fcd075b6aeb40e96130b9b; report_sha=2fb0ab8dd3d9828f45a9bcfa709fc7028ec558ac87785ad32284dd7de23c9451 |
| R44（Codex） | 双仓 v0.44 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=5, P2=1)；megaui Verdict: FAIL (P0=0, P1=2, P2=3) | 见 v0.45 修订 | mega2_sha=cb0e2762636a35d30e692bc4b98b9bd3a581e9258eb9ad4c6e10e06a98dc6541; megaui_sha=6e07cc6e6d20c2f69fa3cf0df20c53b3daf208cc44fcd075b6aeb40e96130b9b; report_sha=e7caecbb55e99c14a948298227d05313d3fd947e64245a36b9a659d66a3ab870 |
| R45（Claude Code） | 双仓 v0.45 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=1, P2=4)；megaui Verdict: FAIL (P0=0, P1=1, P2=4) | 见 v0.46 修订 | mega2_sha=325e61424b4c5a47c2b031f9fc39bcc8b07f208ca30de1cd792f84062df3c8f4; megaui_sha=349f48f7d632f383d5a0d757b1be00d4c4246738fc0164ee250128ae4e15cdfe; report_sha=58891bddda13f2b86c6245fd2bc246ed70bd0871df849bf9763b42d8fc498353 |
| R45（Codex） | 双仓 v0.45 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=4, P2=1)；megaui Verdict: FAIL (P0=0, P1=1, P2=2) | 见 v0.46 修订 | mega2_sha=325e61424b4c5a47c2b031f9fc39bcc8b07f208ca30de1cd792f84062df3c8f4; megaui_sha=349f48f7d632f383d5a0d757b1be00d4c4246738fc0164ee250128ae4e15cdfe; report_sha=130145f67930f637e75cc75ed02230871e5a799abd1a250c4b0809a234314cd7 |
| R46（Claude Code） | 双仓 v0.46 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=1, P2=5)；megaui Verdict: PASS (P0=0, P1=0, P2=1) | 见 v0.47 修订 | mega2_sha=e6716fbddcece72e82c07a8085499609621ca0b6190ab4856a30fcfe67c4a21d; megaui_sha=dec8a77dec5f9a875ed472b91acb8c6479ed18a9fff39d5525f9e3efc0e68398; report_sha=88472856b4c73d0cc3f77f0d253daaada131fa5cf0b7f53754d4d1866e36a01c |
| R46（Codex） | 双仓 v0.46 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=2, P2=2)；megaui Verdict: FAIL (P0=0, P1=1, P2=4) | 见 v0.47 修订 | mega2_sha=e6716fbddcece72e82c07a8085499609621ca0b6190ab4856a30fcfe67c4a21d; megaui_sha=dec8a77dec5f9a875ed472b91acb8c6479ed18a9fff39d5525f9e3efc0e68398; report_sha=a5adfbbe424f426dad9183dfe7ca1c8a003a62bab05c3b23aefc0c649b9eb063 |
| R47（Claude Code） | 双仓 v0.47 和 5 账本 | PASS | mega2 Verdict: PASS (P0=0, P1=0, P2=7)；megaui Verdict: PASS (P0=0, P1=0, P2=2) | 见 v0.48 修订 | mega2_sha=30ac9627ee487f2f39687bb37bdf681936b0d503042e6116dd5b8c5f4abe070b; megaui_sha=b5052b7e5a095ef4a4b544fa179453c238517ca6e0af7bbdc4cd4b32bdbb16fa; report_sha=6e07703a910bea8c3db071edfe3fefebbaef5449013b8d4ff5e4228d0aeafddc |
| R47（Codex） | 双仓 v0.47 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=4, P2=0)；megaui Verdict: FAIL (P0=0, P1=2, P2=0) | 见 v0.48 修订 | mega2_sha=30ac9627ee487f2f39687bb37bdf681936b0d503042e6116dd5b8c5f4abe070b; megaui_sha=b5052b7e5a095ef4a4b544fa179453c238517ca6e0af7bbdc4cd4b32bdbb16fa; report_sha=53a6925930b8f088e07d54666a77d1253efe9cd4089bf64ac0b9a1f5c8772577 |
| R48（Claude Code） | 双仓 v0.48 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=1, P2=2)；megaui Verdict: FAIL (P0=0, P1=1, P2=0) | 见 v0.49 修订 | mega2_sha=13fb84446d093790d5ce9e47f80b27ef6957929935df86e4b6a50b75b0965900; megaui_sha=5571fba9a2ef8dd7a5b41f5960b28dcf166400d89c0bf3930d24620b2c908516; report_sha=8e59b6f7e8ff97498c7ae18b1ed39945dd51bfd7bb8509c87acc12e98367950f |
| R48（Codex） | 双仓 v0.48 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=5, P2=2)；megaui Verdict: FAIL (P0=0, P1=2, P2=1) | 见 v0.49 修订 | mega2_sha=13fb84446d093790d5ce9e47f80b27ef6957929935df86e4b6a50b75b0965900; megaui_sha=5571fba9a2ef8dd7a5b41f5960b28dcf166400d89c0bf3930d24620b2c908516; report_sha=f899ee7f7d7e032ca3ca8ad659cd4187d46aaf112e8294e4a3d4f9202bfc4c88 |
| R49（Claude Code） | 双仓 v0.49 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=1, P2=1)；megaui Verdict: PASS (P0=0, P1=0, P2=2) | 见 v0.50 修订 | mega2_sha=f1a8335bbf2c80cab1019e8e3b960cdd82265c596032a67641c7559b16436d6b; megaui_sha=1aaa9a32caf4801db731507dbd5fcccb661762fb8efe108208a56764e405184f; report_sha=2043230ef432e43530dbe0f586fb12de4bff6f5fbe0f89749def478711850f3d |
| R49（Codex） | 双仓 v0.49 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=4, P2=1)；megaui Verdict: FAIL (P0=0, P1=2, P2=1) | 见 v0.50 修订 | mega2_sha=f1a8335bbf2c80cab1019e8e3b960cdd82265c596032a67641c7559b16436d6b; megaui_sha=1aaa9a32caf4801db731507dbd5fcccb661762fb8efe108208a56764e405184f; report_sha=972053d13c6f7152b4521200af3f28c01a74231f8c6ad138eef977626cafff49 |
| R50（Claude Code） | 双仓 v0.50 和 5 账本 | PASS | mega2 Verdict: PASS (P0=0, P1=0, P2=4)；megaui Verdict: PASS (P0=0, P1=0, P2=4) | 见 v0.51 修订 | mega2_sha=6264e31c29552c321419cf9e24faef2ab891ca621e9ae4d850ed5ee699939dc8; megaui_sha=2345f1bd152160b2628daef376bea5c05769b4ffc37211541b13300f6b12addf; report_sha=3a8d77c20e441d953b0541d097dd257421bf80c3182283bf650f8b1b91b25bc9 |
| R50（Codex） | 双仓 v0.50 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=2, P2=1)；megaui Verdict: PASS (P0=0, P1=0, P2=0) | 见 v0.51 修订 | mega2_sha=6264e31c29552c321419cf9e24faef2ab891ca621e9ae4d850ed5ee699939dc8; megaui_sha=2345f1bd152160b2628daef376bea5c05769b4ffc37211541b13300f6b12addf; report_sha=1b309c191d3385d7695a2edaa71a504e8f9b59525a8ce9c6f2bef9232a9c1e79 |
| R51（Claude Code） | 双仓 v0.51 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=1, P2=3)；megaui Verdict: PASS (P0=0, P1=0, P2=1) | 见 v0.52 修订 | mega2_sha=fe12c1ad3ae67b179fc18f59e70dcc6398caf0c8db0a7f311cae0c6366b9dfcf; megaui_sha=b4c1730c1ded19891d825be8fcb0c08127f1f58cb134c21ff3e6b228deeb6b84; report_sha=642a7693d8c72f739c750a2ce7210f8053ec1da3c5b15d31d974a8e631ee7380 |
| R51（Codex） | 双仓 v0.51 和 5 账本 | PASS | mega2 Verdict: PASS (P0=0, P1=0, P2=4)；megaui Verdict: PASS (P0=0, P1=0, P2=1) | 见 v0.52 修订 | mega2_sha=fe12c1ad3ae67b179fc18f59e70dcc6398caf0c8db0a7f311cae0c6366b9dfcf; megaui_sha=b4c1730c1ded19891d825be8fcb0c08127f1f58cb134c21ff3e6b228deeb6b84; report_sha=4bb042c7ad3dfe228a2a3e9a3208790de27cde5a6d43183d8b2ea1f4f54c2ad2 |
| R52（Claude Code） | 双仓 v0.52 和 5 账本 | PASS | mega2 Verdict: PASS (P0=0, P1=0, P2=4)；megaui Verdict: PASS (P0=0, P1=0, P2=1) | 见 v0.53 修订 | mega2_sha=4b3c7b73202e06c2d679b196d94f19dcf6348c78fd82539c001be05d9f4cd6f4; megaui_sha=bd2ed0418ab0e424cb976023cf2cdda23531b6b3b4a4791810b36f571320010e; report_sha=6a564ab4cd39bb8cb145d7f45dde2e86af8c931830847e34bdbd63ec07205a00 |
| R52（Codex） | 双仓 v0.52 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=1, P2=0)；megaui Verdict: PASS (P0=0, P1=0, P2=1) | 见 v0.53 修订 | mega2_sha=4b3c7b73202e06c2d679b196d94f19dcf6348c78fd82539c001be05d9f4cd6f4; megaui_sha=bd2ed0418ab0e424cb976023cf2cdda23531b6b3b4a4791810b36f571320010e; report_sha=0aa0434653a7ec959d2d1f6080089f4fd997b8cb2d6dded390210d32a37a26fe |
| R53（Claude Code） | 双仓 v0.53 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=1, P2=1)；megaui Verdict: PASS (P0=0, P1=0, P2=0) | 见 v0.54 修订 | mega2_sha=f3011d14acb1f45208c20bb4214b870db69e44a1ea48a2a5abb154a1d5f38ee1; megaui_sha=d44f3ddb1899cf4c1e2b789df94f7b819247185873ae407ab2f2ee3b9bbc580e; report_sha=c0e6098fbd5bd1c032cffe3c5c34b058ab158d75c8a92a382bd7b8e886a60629 |
| R54（Codex） | 双仓 v0.54 和 5 账本 | FAIL | mega2 Verdict: FAIL (P0=0, P1=3, P2=0)；megaui Verdict: FAIL (P0=0, P1=2, P2=1) | 见 v0.55 修订 | mega2_sha=f39d29e9a88805cd025d584ccd7edead7a56dba9b9b365602f3aeedad3db27c2; megaui_sha=0a99f746ea273ba7e24788b940a004c3d259860c81ed2e6afad76cd20de348b3; report_sha=abe4950d917f98035908a7fbed48c2bfbc6179c8844e1b633431dcc0871c60d9 |
| R55（Codex） | 双仓 v0.55 和 5 账本 | PASS | mega2 Verdict: PASS (P0=0, P1=0, P2=1)；megaui Verdict: PASS (P0=0, P1=0, P2=1) | 见 v0.56 修订 | mega2_sha=5babe5af40e62b2f5c82483bc839c87f99f5dc611dc1dead4b464b110cee643b; megaui_sha=84b987ac7be2823e8c98ad23b7b029b56e8a663ae9f1565ad0ca7556077d23aa; report_sha=d94771f999e47561d2f983beb74c4a833d37a26c62adf06713cdb4f7c8e203ca |
| R56（Claude Code） | 双仓 v0.56 和 5 账本 | PASS | P0/P1/P2 mega2 0/0/4，megaui 0/0/4 | 见 v0.57 修订 | mega2_sha=0cd09adfd36d722f025fb3610ca02e40390104cb54a4a6040d7f15d7e2ec513c; megaui_sha=18ebc1066557a1116424dac5c1391bf1f18d582f63dc252ee797cb98b193baff; report_sha=f010b27a5b8bfa6d6c91c2df1847a3c681dfcac87f5b4097bf73bb55a16de583 |
| R56（Codex） | 双仓 v0.56 和 5 账本 | FAIL | P0/P1/P2 mega2 0/1/2，megaui 0/2/2（X56-01 交接表未绑定签名快照，U56-01 漏查推送卡证据） | 见 v0.57 修订 | mega2_sha=0cd09adfd36d722f025fb3610ca02e40390104cb54a4a6040d7f15d7e2ec513c; megaui_sha=18ebc1066557a1116424dac5c1391bf1f18d582f63dc252ee797cb98b193baff; report_sha=7b444b2b6377a35b741ee7ee31fa02ec5e34d9dece93d6f3ce8453560ba62781 |
| R57（Claude Code） | 双仓 v0.57 和 5 账本 | PASS | P0/P1/P2 mega2 0/0/4，megaui 0/0/5 | 见 v0.58 修订 | mega2_sha=3ba901a276d04ee603f1b4babee112475b2585d3f9f540d6dfef0059b4f85731; megaui_sha=786e685d74fa2567baf4b83ee03ff96ddd877e24ffba6d9597f890bee6cbbc26; report_sha=03677d00c4708588972e34acb96e06bc6095f5873c66cefa009cae0e37752e30 |
| R57（Codex） | 双仓 v0.57 和 5 账本 | FAIL | P0/P1/P2 mega2 0/1/2，megaui 0/1/3（M57-01、U57-01 终态行提前登记 SHA 或成功） | 见 v0.58 修订 | mega2_sha=3ba901a276d04ee603f1b4babee112475b2585d3f9f540d6dfef0059b4f85731; megaui_sha=786e685d74fa2567baf4b83ee03ff96ddd877e24ffba6d9597f890bee6cbbc26; report_sha=0ede9ecea08cce8f0bc5908b1605917fcfc40f1c50b989418e103bbf697474d5 |
| R58（Claude Code） | frozen v0.58 (mega2 + megaui + 5 ledgers) | PASS | P0=0, P1=0 | P2=5 (accepted by Codex) | mega2_sha=83dd97acebc7c81c237603d7b18e2921e43e2864b489bcc6e793f4810e574eef; megaui_sha=9908fbc4a1b221c92a09afbf4f76435e1c242e6959f066f1235cc8fac87304ff; report_sha=feb29b89bb8c698594fefff2e2fe9655e9f372f0506be3e4a69019a72c256e7f |
| R58（Codex） | frozen v0.58 (mega2 + megaui + 5 ledgers) | PASS | P0=0, P1=0 | P2=6 (accepted by Codex) | mega2_sha=83dd97acebc7c81c237603d7b18e2921e43e2864b489bcc6e793f4810e574eef; megaui_sha=9908fbc4a1b221c92a09afbf4f76435e1c242e6959f066f1235cc8fac87304ff; report_sha=495182416c3fe5c70d5c7ccea55c78a715c98328534936d24507df3af292c8f9 |
| R59（Claude Code） | frozen v0.59 (mega2 + megaui + 5 ledgers) | PASS | P0=0, P1=0 | P2=5 (accepted by Codex) | mega2_sha=b3a9719ce9d4e6d2879b1b4988fbdab0a3f0bd89e713f0dc5c42790ddda42312; megaui_sha=120963bd3ba37bfa66077f27788081add5df84d1cdc1c42a914083b7d1536892; report_sha=ec848bd065dab0e2cef1a119f2d07e990349451c4f6f90f86e154106088f1b76 |
| R59（Codex） | frozen v0.59 (mega2 + megaui + 5 ledgers) | PASS | P0=0, P1=0 | P2=3 (accepted by Codex) | mega2_sha=b3a9719ce9d4e6d2879b1b4988fbdab0a3f0bd89e713f0dc5c42790ddda42312; megaui_sha=120963bd3ba37bfa66077f27788081add5df84d1cdc1c42a914083b7d1536892; report_sha=86a1ea4a883d1bbd71ac7014e3e217d13744a2bbe0e111b95f664254e71b9c52 |
| R60（Claude Code） | frozen v0.60 (mega2 + megaui + 5 ledgers) | PASS | P0=0, P1=0 | P2=7 (accepted by Codex) | mega2_sha=4e5420a3fa933ce5a575f396e30ee0a1dd9d6faa8e0a4ba7ca091def24275c9a; megaui_sha=33cb22c825acfea74a278ca08c7c943c0f8f4d9c830a1399b4861773e015aa33; report_sha=eac795b4f052e6c8aa116f839c4d8eb4064a55431bf3a8829ff1e1b606fde069 |
| R60（Codex） | frozen v0.60 (mega2 + megaui + 5 ledgers) | PASS | P0=0, P1=0 | P2=3 (accepted by Codex) | mega2_sha=4e5420a3fa933ce5a575f396e30ee0a1dd9d6faa8e0a4ba7ca091def24275c9a; megaui_sha=33cb22c825acfea74a278ca08c7c943c0f8f4d9c830a1399b4861773e015aa33; report_sha=dc14c9f5e2893373120dfa8d688b8b58eb6735a5239f7d73e7da2611dcfb1186 |
| R61（Claude Code） | 双仓 v0.61 和 5 账本 | PASS | P0/P1/P2 mega2 0/0/3，megaui 0/0/3 | 见 v0.63 修订 | mega2_sha=ffba1cfea162fc3609a45b4d4490a7be57885d4ca0a48bc1815480b862ecb553; megaui_sha=98c51e7d8669fcb5f23e3db1e903f904bdab43c8ea18cf7f4e20d12d10af83c6; report_sha=955673793f1b6e922d9150f6b40555a3656a2fd31596e986e77d8b688f558afe |
| R61（Codex） | 双仓 v0.61 和 5 账本 | FAIL | P0/P1/P2 mega2 0/0/1，megaui 0/1/0（U61-P1-01 就绪分项计数） | 见 v0.63 修订 | mega2_sha=ffba1cfea162fc3609a45b4d4490a7be57885d4ca0a48bc1815480b862ecb553; megaui_sha=98c51e7d8669fcb5f23e3db1e903f904bdab43c8ea18cf7f4e20d12d10af83c6; report_sha=56778009a42ef30c0399381b72154d3bd1df3db8cf48e3d9ca1a7dcf1db82433 |
| R62（Claude Code） | 双仓 v0.62 和 5 账本 | FAIL | P0/P1/P2 mega2 0/0/2，megaui 0/1/4（U62-P1-01 standalone 正常退出码） | 见 v0.63 修订 | mega2_sha=fbc5b709134950f20ffcc7f2fd50b9de247e9cabdecc06068c8b2389927092d9; megaui_sha=3b6b7cb2f18edafbdca1e3687ff39c7c33af814bca3baeefc343083c80624262; report_sha=f9cab675cac6dd3e2f017cf42dbb3d2e59aefd8f9c5e71629e4b4d1ac21fcb83 |
| R62（Codex） | 双仓 v0.62 和 5 账本 | FAIL | P0/P1/P2 mega2 0/1/1，megaui 0/0/2（M62-P1-01 自动恢复的事务内所有权复验） | 见 v0.63 修订 | mega2_sha=fbc5b709134950f20ffcc7f2fd50b9de247e9cabdecc06068c8b2389927092d9; megaui_sha=3b6b7cb2f18edafbdca1e3687ff39c7c33af814bca3baeefc343083c80624262; report_sha=1f2ce0cdd775b10ce4591c66eae5d7870b89722a650783d79ed561d56392f922 |
| R63（Claude Code） | frozen v0.63 (mega2 + megaui + 5 ledgers) | PASS | P0=0, P1=0 | P2=8 (accepted by Codex) | mega2_sha=f7f26988be1921ca6af3cf13aedb2363edaf5cba8dea59704b47cf463b1ebd7f; megaui_sha=555dc37eef7a53c7edcbaf04b64b995d4b5008bb3ac8c975a46602fad6844b35; report_sha=011dd5bad217d24d44e68b2e92cce3f1de84882f2a7ea1047c05ed2e5b8f0d35 |
| R63（Codex） | frozen v0.63 (mega2 + megaui + 5 ledgers) | PASS | P0=0, P1=0 | P2=2 (accepted by Codex) | mega2_sha=f7f26988be1921ca6af3cf13aedb2363edaf5cba8dea59704b47cf463b1ebd7f; megaui_sha=555dc37eef7a53c7edcbaf04b64b995d4b5008bb3ac8c975a46602fad6844b35; report_sha=287904aec6ef28dba6332fc23996104660977aa10c92d2259805e9043c1254c2 |
| R64（Claude Code） | frozen v0.64 (mega2 + megaui + 5 ledgers) | PASS | P0=0, P1=0 | P2=2 (accepted by Codex) | mega2_sha=0c4db7ccf2d2080207f577df7737e942b7e9a6b685165ef55439300ccb16c9aa; megaui_sha=73e079723377043a3a669dba1658cd4041600cf3e91e809104f7d5d9258983c5; report_sha=8d7a2b680fea3d9cfbec9cfd3fecf39bfbb765e07c7cd6a38c4b44db924cae4c |
| R64（Codex） | frozen v0.64 (mega2 + megaui + 5 ledgers) | PASS | P0=0, P1=0 | P2=3 (accepted by Codex) | mega2_sha=0c4db7ccf2d2080207f577df7737e942b7e9a6b685165ef55439300ccb16c9aa; megaui_sha=73e079723377043a3a669dba1658cd4041600cf3e91e809104f7d5d9258983c5; report_sha=8a23af75e0a44c3382e7b041278317edb5fb1a2324d0ece7eb8e3ecc51519d4f |
| R65（Claude Code） | frozen v0.65 (mega2 + megaui + 5 ledgers) | PASS | P0=0, P1=0 | P2=5 (accepted by Codex) | mega2_sha=8385fc0fd42c8e392e8cacc5283ff6020d4ec94a8be59c1b36a6942b4624cd53; megaui_sha=b78b4e9dcf72407aee5f2b8022cf27895cc0d0f5d413b1dcf30ab640078eb5bb; report_sha=5785a68f3b49b63f6f31014dbdd29c65182ee7cbc90ee98df38ed7ce7f3b11f9 |
| R65（Codex） | frozen v0.65 (mega2 + megaui + 5 ledgers) | PASS | P0=0, P1=0 | P2=3 (accepted by Codex) | mega2_sha=8385fc0fd42c8e392e8cacc5283ff6020d4ec94a8be59c1b36a6942b4624cd53; megaui_sha=b78b4e9dcf72407aee5f2b8022cf27895cc0d0f5d413b1dcf30ab640078eb5bb; report_sha=abacf43fb50b601238fcfd3d13207d8edd98971d54cc2b084d606fdeca32f8c3 |
| R66（Claude Code） | frozen v0.66 (mega2 + megaui + 5 ledgers) | FAIL | P0=0, P1=2 | P2=6 | mega2_sha=710cbb2547b1fd3b92dab6353a193d57f208b25f51e453f89c65b1bbcab22fbd; megaui_sha=781dc8e3288aa0b25e24a69b5d943f21f4b9dde6b955f02f9f42dca3c9764b55; report_sha=d76d4348c82d0b3ae704a4937095c8c0261c05df4918d3af314ae83a6ef08a03 |
| R66（Codex） | frozen v0.66 (mega2 + megaui + 5 ledgers) | FAIL | P0=0, P1=3 | P2=3 | mega2_sha=710cbb2547b1fd3b92dab6353a193d57f208b25f51e453f89c65b1bbcab22fbd; megaui_sha=781dc8e3288aa0b25e24a69b5d943f21f4b9dde6b955f02f9f42dca3c9764b55; report_sha=228f33bd3f412e469932c6d372dc8d3ac15e41fcb8d6b61c281a4cdd1e9d3e8c |
| R67（Claude Code） | frozen v0.67 (mega2 + megaui + 5 ledgers) | PASS | P0=0, P1=0 | P2=5 | mega2_sha=2b1d0af5ac92348b214237efcde608d30eed7af2d745bf6e2825afb143560a5d; megaui_sha=b243ce3a7ae1772447848c84a9a22167e4b85d8f8b0a5dd4a3ddcebd5c60f379; report_sha=9cbe73c18808ce502f9360e931fb578cce30727327347d448f8c664f24c47b92 |
| R67（Codex） | frozen v0.67 (mega2 + megaui + 5 ledgers) | FAIL | P0=0, P1=4 | P2=5 | mega2_sha=2b1d0af5ac92348b214237efcde608d30eed7af2d745bf6e2825afb143560a5d; megaui_sha=b243ce3a7ae1772447848c84a9a22167e4b85d8f8b0a5dd4a3ddcebd5c60f379; report_sha=77dc35086783be7a214ccc3ff667366363500cec474ea1f67ac053c95b7dffad |
| R68（Claude Code） | frozen v0.68 (mega2 + megaui + 5 ledgers) | FAIL | P0=0, P1=1 | P2=6 | mega2_sha=e54736e13217d0ebfcfb46773bdfc67e56f2fde682f5287aeca72e4376ae8a50; megaui_sha=f4a318628254fc4912ef6821ea247f4678eb881522ec006680f0b874c99bcde2; report_sha=e479d73d905669d797f1001cf69d4a39de9c7f03781f3274ab07d9bffc454fca |
| R68（Codex） | frozen v0.68 (mega2 + megaui + 5 ledgers) | FAIL | P0=0, P1=6 | P2=5 | mega2_sha=e54736e13217d0ebfcfb46773bdfc67e56f2fde682f5287aeca72e4376ae8a50; megaui_sha=f4a318628254fc4912ef6821ea247f4678eb881522ec006680f0b874c99bcde2; report_sha=1350ef1ad71e2891bdcdae658183bb29df2d658290a91a5dcb98267b5453c218 |
| R69（Claude Code） | frozen v0.69 (mega2 + megaui + 5 ledgers) | FAIL | P0=0, P1=3 | P2=7 | mega2_sha=c36e9f51e95e911002560ee44f84d516d995b7f69442e80f11eec437288ce3a8; megaui_sha=e106a013a94d980580da642b14901433856332f94920a1ebccb25ceda811bbfe; report_sha=369bc1c06864ff3505d6558dc436ae25cfa66bcd406c8fd9c61dd46b43ecb600 |
| R69（Codex） | frozen v0.69 (mega2 + megaui + 5 ledgers) | FAIL | P0=0, P1=8 | P2=4 | mega2_sha=c36e9f51e95e911002560ee44f84d516d995b7f69442e80f11eec437288ce3a8; megaui_sha=e106a013a94d980580da642b14901433856332f94920a1ebccb25ceda811bbfe; report_sha=1c54fb86880d97373d84d062f347059e80a5e49b5beb9644b6092eb21730d2f6 |
| R70（Claude Code） | frozen v0.70 (mega2 + megaui + 5 ledgers) | FAIL | P0=0, P1=1 | P2=7 | mega2_sha=c8eb051afebf859980414bc008b2de431a07b801d93892d7f146b67887896300; megaui_sha=32ef3c4ba6b125e5c53ba5f1bee5385efd91c12e5e86b848d13f50579f628749; report_sha=3832310a3a624626df9e64e1f85db0b39a52d3512570c0069397563adf640509 |
| R70（Codex） | frozen v0.70 (mega2 + megaui + 5 ledgers) | FAIL | P0=0, P1=5 | P2=8 | mega2_sha=c8eb051afebf859980414bc008b2de431a07b801d93892d7f146b67887896300; megaui_sha=32ef3c4ba6b125e5c53ba5f1bee5385efd91c12e5e86b848d13f50579f628749; report_sha=3f74f1cc630b608f07755b8bf4de39ea87234a4e8aa8078a67996244c4831522 |
| R71（Claude Code） | frozen v0.71 (mega2 + megaui + 5 ledgers) | FAIL | P0=0, P1=2 | P2=4 | mega2_sha=143870d17e9956d2f4150cb12a9e347a59fa547a02fc13e02039ad2db79b27f5; megaui_sha=fb628f36fbb23ad2dcffbc70b8299f7277b38007da9b0e6d3d1af28ee0db8cd6; report_sha=b6fea2b850ab4a0266d87168bf6eb5f7428d7c5432b0196dd6d6eff19819fda3 |
| R71（Codex） | frozen v0.71 (mega2 + megaui + 5 ledgers) | FAIL | P0=0, P1=2 | P2=4 | mega2_sha=143870d17e9956d2f4150cb12a9e347a59fa547a02fc13e02039ad2db79b27f5; megaui_sha=fb628f36fbb23ad2dcffbc70b8299f7277b38007da9b0e6d3d1af28ee0db8cd6; report_sha=06ab1d869f1447be6d6fc7f70b533551b2d98399ca548b2d74af1c547cd39701 |
| R72（Claude Code） | frozen v0.72 (mega2 + megaui + 5 ledgers) | FAIL | P0=0, P1=1 | P2=10 | mega2_sha=331d803e4b542e845df428931fbfeab00241bf03558160f8ac63a4bfe2cb595c; megaui_sha=cd73fba6d5a10d7924078ffd00d5fd93cf361263d525a24ad4c1bef9ca987290; report_sha=b323292c8a2aa9ae065614bb53712edb7783a3b86b438abd516f654c4ead6b7b |
| R72（Codex） | frozen v0.72 (mega2 + megaui + 5 ledgers) | FAIL | P0=0, P1=1 | P2=7 | mega2_sha=331d803e4b542e845df428931fbfeab00241bf03558160f8ac63a4bfe2cb595c; megaui_sha=cd73fba6d5a10d7924078ffd00d5fd93cf361263d525a24ad4c1bef9ca987290; report_sha=5a3b8cdfefe80de24dae9a0fd32969e5072afc245c746cb3b7a31e8b13251ec0 |
| R73（Claude Code） | frozen v0.73 (mega2 + megaui + 5 ledgers) | PASS | P0=0, P1=0 | P2=6 (accepted by Codex) | mega2_sha=06782606311d58d85e4786c721ac791e9f5a667769dd5ccb0cf2d3e90e055741; megaui_sha=3a1377a9e30a74d4fce2e41467e35fadfdee59dbc4f7959fb980cb7c9882209f; report_sha=7396200c87aaee95bc0aea3f5e82cc81e390a1522075ec5f328346d7752cde66 |
| R73（Codex） | frozen v0.73 (mega2 + megaui + 5 ledgers) | PASS | P0=0, P1=0 | P2=5 (accepted by Codex) | mega2_sha=06782606311d58d85e4786c721ac791e9f5a667769dd5ccb0cf2d3e90e055741; megaui_sha=3a1377a9e30a74d4fce2e41467e35fadfdee59dbc4f7959fb980cb7c9882209f; report_sha=2c0ec0ee6b9efd582ae15e7802e45662606dc088c800e6a98d68d325a7d9c766 |
| R74（Claude Code） | frozen v0.74 (mega2 + megaui + 5 ledgers) | FAIL | P0=0, P1=1 | P2=10 | mega2_sha=5af32a28a10a3e244317e1623870a1d8c81f5a01bdaaebebf839d3f204dc01f2; megaui_sha=e5618aea4a67a1b1839008cd38903095def0a9bfe6e24481895903af14fd2de7; report_sha=a8bbb1632bf14d068d9239c43e7bb6f6c0508f6cfaa155f0f0abb8b3719b9826 |
| R74（Codex） | frozen v0.74 (mega2 + megaui + 5 ledgers) | FAIL | P0=0, P1=2 | P2=2 | mega2_sha=5af32a28a10a3e244317e1623870a1d8c81f5a01bdaaebebf839d3f204dc01f2; megaui_sha=e5618aea4a67a1b1839008cd38903095def0a9bfe6e24481895903af14fd2de7; report_sha=2167fb4e2afb4e524aba56ee06338b571ff6ef6f03e6363780c5ed69543f4a71 |
| R75（Claude Code） | frozen v0.75 (mega2 + megaui + 5 ledgers) | PASS | P0=0, P1=0 | P2=7 (accepted by Codex) | mega2_sha=f1293fad4d4a0386934ea401146cd7516825d292a4d7b2029277a1cdd8bd50d3; megaui_sha=1a9325659f4b70a6735f2e9706bd1814125424e283acac37f8f7f44ceaf09875; report_sha=2be1c259d3107f98daa99c662088e295b89116d318676d4e38518068e33ed275 |
| R75（Codex） | frozen v0.75 (mega2 + megaui + 5 ledgers) | PASS | P0=0, P1=0 | P2=4 (accepted by Codex) | mega2_sha=f1293fad4d4a0386934ea401146cd7516825d292a4d7b2029277a1cdd8bd50d3; megaui_sha=1a9325659f4b70a6735f2e9706bd1814125424e283acac37f8f7f44ceaf09875; report_sha=e8dce7faf3015efdf016966deb09a76bcf01631deb1a434803cab35422876239 |
| R76（Claude Code） | frozen v0.76 (mega2 + megaui + 5 ledgers) | FAIL | P0=0, P1=2 | P2=7 | mega2_sha=ab38846f2b60cd85e0d81fb14df4cc58e258ab0e64a827c334c4bbccde3edea3; megaui_sha=c4e356aea55fcb4e415a98e34fce61fe50024e99a6a004ada078d96b8439672a; report_sha=6b3e2b197a7f8ed40b4e0962fb4ae4b641f97f28d5b8838b2a22ff6a0b4a4e27 |
| R76（Codex） | frozen v0.76 (mega2 + megaui + 5 ledgers) | FAIL | P0=0, P1=3 | P2=1 | mega2_sha=ab38846f2b60cd85e0d81fb14df4cc58e258ab0e64a827c334c4bbccde3edea3; megaui_sha=c4e356aea55fcb4e415a98e34fce61fe50024e99a6a004ada078d96b8439672a; report_sha=7d3a4dfa435fba4a3e683da3fbaa58d772d82f6d3298a279310862b1c8d5fbba |
| R77（Claude Code） | frozen v0.77 (mega2 + megaui + 5 ledgers) | PASS | P0=0, P1=0 | P2=5 (accepted by Codex) | mega2_sha=42797ed7ac5beab2fd58f0fd2dd443125b622ccc00ac4f89658d821fd39c60d0; megaui_sha=6d6e04142013002c848196ec6981ee4f4510613d9c052189f95b68270792577b; report_sha=ba58288909d4a8b61b3199f7daadfe3dace78f8140bf402a6c1c42af753e55a0 |
| R77（Codex） | frozen v0.77 (mega2 + megaui + 5 ledgers) | PASS | P0=0, P1=0 | P2=2 (accepted by Codex) | mega2_sha=42797ed7ac5beab2fd58f0fd2dd443125b622ccc00ac4f89658d821fd39c60d0; megaui_sha=6d6e04142013002c848196ec6981ee4f4510613d9c052189f95b68270792577b; report_sha=31f756d43da24d9d711ba0bab0895bb60ff7d7b486b2257f4030aafb25652ac7 |

v0.7 修订记录于 `2026-12-12 19:18:41 UTC`，v0.8 修订记录于 `2026-12-12 20:35:22 UTC`，v0.9 修订记录于 `2026-12-12 21:44:14 UTC`，v0.10 修订记录于 `2026-12-12 22:24:00 UTC`，v0.11 修订记录于 `2026-12-12 23:13:26 UTC`，v0.12 修订记录于 `2026-12-12 23:45:07 UTC`，v0.13 修订记录于 `2026-12-13 01:02:11 UTC`，v0.14 修订记录于 `2026-12-13 02:23:56 UTC`，v0.15 修订记录于 `2026-12-13 03:28:35 UTC`，v0.16 修订记录于 `2026-12-13 04:56:17 UTC`，v0.17 修订记录于 `2026-12-13 07:04:01 UTC`，v0.18 修订记录于 `2026-12-13 09:23:53 UTC`，v0.19 修订记录于 `2026-12-13 12:59:32 UTC`，v0.20 修订记录于 `2026-12-13 16:19:03 UTC`，v0.21 修订记录于 `2026-12-13 18:47:15 UTC`。各轮修订时间见前文，v0.34 于 `2026-12-15 14:42:17 UTC` 校正基线，v0.35 于 `2026-12-15 14:59:28 UTC` 修订，v0.36 于 `2026-12-15 15:17:17 UTC` 修订，v0.37 于 `2026-12-15 15:33:41 UTC` 修订，v0.38 于 `2026-12-15 15:56:30 UTC` 修订，v0.39 于 `2026-12-15 16:22:07 UTC` 修订，v0.40 于 `2026-12-15 16:42:03 UTC` 修订，v0.41 于 `2026-12-15 17:01:41 UTC` 修订，v0.42 于 `2026-12-15 17:19:42 UTC` 修订，v0.43 于 `2026-12-15 17:40:25 UTC` 修订，v0.44 于 `2026-12-15 18:00:03 UTC` 修订，v0.45 于 `2026-12-15 18:30:40 UTC` 修订，v0.46 于 `2026-12-15 18:53:00 UTC` 修订，v0.47 于 `2026-12-15 19:08:42 UTC` 修订，v0.48 于 `2026-12-15 19:29:11 UTC` 修订，v0.49 于 `2026-12-15 19:47:59 UTC` 修订，v0.50 于 `2026-12-15 22:36:02 UTC` 修订，v0.51 于 `2026-12-15 22:54:31 UTC` 修订，v0.52 于 `2026-12-15 23:09:36 UTC` 修订，v0.53 于 `2026-12-15 23:22:47 UTC` 修订，v0.54 于 `2026-12-15 23:36:00 UTC` 修订，v0.55 于 `2026-12-15 23:44:13 UTC` 修订，v0.56 于 `2026-12-15 23:56:33 UTC` 修订。v0.57 于 `2026-12-16 14:53:18 UTC` 修订，v0.58 于 `2026-12-16 15:07:34 UTC` 修订。R58 于 `2026-12-16 15:19:21 UTC` 登记独立双审。v0.59 于 `2026-12-16 15:55:45 UTC` 修订。R59 于 `2026-12-16 16:05:44 UTC` 登记独立双审。v0.60 于 `2026-12-16 19:19:23 UTC` 修订。R60 于 `2026-12-16 19:29:22 UTC` 登记独立双审。v0.61 于 `2026-12-17 04:06:50 UTC` 修订。R61 未通过。v0.62 于 `2026-12-17 04:21:27 UTC` 修订。R62 未通过。v0.63 于 `2026-12-17 04:33:47 UTC` 修订。R63 于 `2026-12-17 04:42:36 UTC` 登记独立双审。v0.64 于 `2026-12-17 11:04:18 UTC` 修订。R64 于 `2026-12-17 11:15:02 UTC` 登记双审通过，未签名落地。v0.65 于 `2026-12-17 11:15:02 UTC` 修订。R65 于 `2026-12-17 11:28:06 UTC` 登记独立双审。v0.66 于 `2026-12-17 22:16:38 UTC` 修订，R66 未通过。v0.67 于 `2026-12-17 22:36:15 UTC` 修订。R67 联合未通过。v0.68 于 `2026-12-17 22:56:59 UTC` 修订。R68 联合未通过。v0.69 于 `2026-12-17 23:24:41 UTC` 修订。R69 未放行。v0.70 于 `2026-12-17 23:50:46 UTC` 修订。R70 未放行。v0.71 于 `2026-12-18 00:11:39 UTC` 修订。R71 未放行。v0.72 于 `2026-12-18 00:31:38 UTC` 修订。R72 未放行。v0.73 于 `2026-12-18 00:56:56 UTC` 修订。R73 于 `2026-12-18 01:18:20 UTC` 登记独立双审。 R74 未放行，R75 已完成配对签名和修复窗口。R76 未放行，v0.77 于 `2026-12-19 17:44:58 UTC` 修订。

---

## 非目标与延后项（`DEFER-KUI-*`）

| ID | 延后内容 | 原因 | 重启条件 | 承接位置 |
|---|---|---|---|---|
| `DEFER-KUI-01` | `apps/collab-server` 多副本分布式 HA（基于 Redis Pub/Sub 的 Yjs 状态同步与房锁迁出） | 须重新设计房间状态广播与连接粘性，超出 K8s P0–P2 收敛范围；当前以 `replicas: 1` + `strategy.type: Recreate` 安全运作 | 当单副本并发文档或可用性 SLA 要求热多活时重启 | 后续 Collab 多活架构专项 ADR |
| `DEFER-KUI-02` | `megaui` 对象存储服务端内部端点与浏览器外部直连 Presign URL 双端点分离 | 涉及上传域签名重写、CSP 与外部反向代理协调 | 当 K8s 集群内网 MinIO/RustFS 与公网 Ingress 域名分离要求签名主机拆分时重启 | 后续存储多端点配置专项计划 |
| `DEFER-KUI-03` | Better Auth `secondaryStorage` 迁移至外部 Redis/Valkey 共享缓存 | `KUI-08` 将率先以 PG `rateLimit.storage: "database"` 解决当前多副本限流一致性 | 当高 QPS 登录限流写入接近 PostgreSQL 瓶颈且生产 Redis HA 就绪并随 `KUI-08` 实证切换需要升级时重启 | 后续认证扩展专项 ADR |

---

## 完成判据

- [ ] 全部 40 张任务卡满足 `G-*`，15 列审计表与各卡 `Granularity`、勾选框严格一致（零 Python `assert`，零复合 AC 超限）。
- [ ] `DEP-KUI-01` 的 R77 双审（按 `## Review log` 引言单行模板记录 `frozen v0.77 (mega2 + megaui + 5 ledgers)`、合计 `P2` 与 `<owner>` ASCII 约束并绑定预批注双仓 `reviewed_plan_blob_sha256`、暂存索引、CommonMark `0..3` 空格动态围栏+长度定界六段单射 `canonicalize_protected_plan`、Setext+HTML T1–T6+GFM `_gfm_split_cells` `_iter_block_lines`+容器感知 `collect_ref_defs`+块 `--!?>`/行内 `-->`+§6.6 标签+实体不二次剥除+`~~~`/缩进/表后代码保留+单遍 `render_md_visible`+`CONFUSABLES`/`_JOIN`+`normalize_report_lines`/`normalize_report_doc` 无值唯一声明/表行 `<!--` 禁令 `:?-+:?` `Review log` 唯一非围栏 6 列表活动轮锁定 `Scope`/`P2`/raw `_`→空格双检/扩 `REV_CONFLICT_RE`/全容器 HTML 禁令强类型文法及仓外完整双仓嵌套收据/互异双报告）、Commit 1 精确 3 文件计划落地与 Commit 2 独立 `plan-long.md` 均完成，两棵独立树链接检查全绿。
- [ ] 隔离 Docker context 不触碰 checkout，`KUI-03` 双进程（含参数化与 `escapeIdentifier` 引号夹具）与 `KUI-30`/`KUI-34` 双并发冷库实测（单条 `AS MATERIALIZED` PG 快照 `distinct_wait_pids >= 2`、退出码/OOM/迁移计数/互异容器/时间重叠 + 互异 `application_name` 与 `pg_blocking_pids` 双初始化器同时阻塞归属、PG17 tmpfs 零卷、直驱 `VER1` 的入口预删 `VER8` 负控与清理后原子发布）全部通过。
- [ ] 严格 HTTP 探针（含 `test "$CODE" = "200"`、先完整捕获 `$LOGS`）与同步 listener/302 负控制均在预算内完成；`KUI-20` 的 `SIGTERM` 状态、退出码、OOM、耗时独立通过，`SIGKILL` 负控制失败；`KUI-06`/`32` 验证无库 `/api/livez`、`instrumentation.ts` 零变动与 clean standalone 停机。
- [ ] `0039..0044`、角色授权、`user.id` FK PG presence（含双 provider 共享/单解绑保留/删用户级联、批量 `SELECT` 与 `KUI-33` `handlePresencePost` `await upsertUserPresence`/`deleteUserPresence` 延迟/拒绝单测并清除旧同步导出）及邮件策略通过适用测试；无效 header 返回 `400`，超龄 header 返回 `422`，pre-dispatch `failed` 有非 NULL expiry 并被清理，blocked 行在 TTL 后仍零 provider 调用。
- [ ] `KUI-40 VER4..81` 与 `DEP-KUI-05` 线性有序核验 36 笔签名提交链（另有八笔固定治理提交，`governance_commit` 为空）及三镜像 OCI role/revision 并原子产出封签仓外 `DEP_KUI_05_HANDOFF_FILE`（`DEP_KUI_05_BUNDLE_SHA256`），经 `DEP-KUI-04`（`../mega2` `KRD-36` 全 67 个成员［另有五笔治理提交，43 前置 `KRD-01..15,20..24,26,31,37..42,49,55..58,61..70` + 24 产方］与 `VER6` 后置原子封签 `DEP_KRD_05_HANDOFF_FILE`）后由 `KUI-12`（直读暂存索引、`--!?>`/表行 `<!--` 禁令 `strip_unfenced_html_comments` 与首尾 `|` 唯一四子表、封闭 `;` 结构化 VER/ER-05/`check_er06_cd_cell`［入口先 `NFKC`/全角斜杠归约、阻全角/中文 N/A、`<100%` 百分比、`0 tests run`、英文词数/前缀后缀/链式比率与 16 项无文档 `N/A`］、证据尾去重与锚定 `SURFACE_PILLARS["⑥"]`、semver 掩码前先检原始 `.sql`/`migrations=`、精确 3 文件后置提交 `set(ptouched)==docs_set` 及统一 `load_and_verify_dep_krd_05_handoff` 升级 `verify_mega2_producer_history`［禁 `<template>`、唯一 `### 任务卡推进证据表` 7 列表头/反引号 ID/无 `FAIL` 前序与 `KRD-36` 肯定式证据］）完成 `patch` 审计，`RELEASE_INCREMENT = patch`。
- [ ] `KUI-13` 复核 `DEP_KUI_05`/`DEP_KRD_05` 全字段连续性（`MEGAUI_PULL_POLICY`+精确 3 文件 `set(p_touched)==DOCS`+统一 `load_and_verify_dep_krd_05_handoff` 升级 `verify_mega2_producer_history`）与 `R73`（Setext+HTML T1–T7+GFM `_gfm_split_cells` `_iter_block_lines`+独立 `render_html_visible` 态+行内首 `--!?>`/PI 首 `>`+容器感知 `collect_ref_defs`+§6.6 标签+实体不二次剥除+`~~~`/缩进/表后代码保留+单遍 `render_md_visible`+`CONFUSABLES`/`_JOIN`+`normalize_report_lines`/`normalize_report_doc` 唯一全归一化声明/全计划非围栏 HTML 标签禁令 `:?-+:?` `verify_review_log` 锁定 `Scope == frozen v0.77`、合计 `P2`、`<owner>` ASCII、raw `_`→空格双检、全容器 HTML 禁令与扩 `REV_CONFLICT_RE` 强类型表格）后开启协调发布绿灯，`KRD-17` 完成发布，`KUI-14` 以每仓单 `runs` 查询核验 8/4 jobs（3x2 矩阵）、attempt/metadata-bound artifacts、`--!?>`/表行 `<!--` 禁令去注释与首尾 `|` 表与暂存 40 卡头一致 + 39 前序与终态行封闭 VER/ER-05/`check_er06_cd_cell`（先 `NFKC`/全角斜杠归约、阻全角/中文 N/A、`<100%`、`0 tests run` 与词数/链式比率、16 项无文档 `N/A`、`remote-pending` 例外）+ `PLAN_BASE..MEGAUI_VERIFIED_SHA` 祖先链非零互异签名与末尾 `Signed-off-by` 提交 SHA（零 `assert`）及绑定 `MEGAUI_VERIFIED_SHA` 原文顺序勾选 `## 兼容与文档收口` 前 3 项。
- [ ] 39 个前序卡已 `done / complete`，第 40 张卡 `KUI-14` 保持 `in-progress / remote-pending`；至迟下一工作日观察并记录实际 CI 状态，仅在 `quality = success` 后将第 40 张卡改为 `done / complete` 并勾选 `## 兼容与文档收口` 第 4 项与本完成门。
