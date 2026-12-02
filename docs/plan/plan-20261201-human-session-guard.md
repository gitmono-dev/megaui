# 人类会话守卫与 get-session 隔离计划（2026-12-01）

> **模板版本:** 遵循 [`plan-template.md`](plan-template.md) `v1.0`（2026-11-28 起生效）。
> **维护与证据规则（强制）：**
> - 本计划成稿即同步登记到 [`plan-status.md`](plan-status.md)「一、计划一览」与 [`README.md`](README.md)；每推进或完成一张任务卡，按根 [`AGENTS.md`](../../AGENTS.md)「计划维护」在同一精确提交中更新本计划状态字段与 [`plan-status.md`](plan-status.md)（UTC 秒级时间 `YYYY-MM-DD HH:MM:SS UTC`）。
> - 所有测试计数、SHA-256、run ID、C/D 组门与发布记录均写入本文件「实施证据汇总」或各卡 `Current evidence`，**严禁**在仓库内新建证据文件或证据目录。
> - **终止链末端提交例外：** 终态仅证据收口卡 `HSG-05` 为纯文档记账提交，其自身推送触发的 `ci.yml` / `quality` 远端结果允许不在该提交内自引用，按 `plan-template.md`「使用规则」由推送后下一工作日内的下一次 `plan-status.md` 例行同步补记实际观察状态（未结束保持 `remote-pending`）。

## 文档职责

本文承接 `../mega2` 计划 `plan-20261128-bot-removal-hardening.md` 移交给 `megaui` 的 `DEFER-BRH-01`（`DEP-BRH-02`）：将 `megaui` 的 Better Auth 实例、`/api/auth/get-session` 响应通道以及 Web 人类会话解析边界统一锁定为「纯人类浏览器 Cookie 会话」，从运行期白名单断言、仓库 TypeScript AST 静态守卫与请求头拒绝三层封死非人类凭据（`Authorization`、`Proxy-Authorization`、`X-API-Key`、`X-Mega-Grant-Id`、`X-Mega-Service-Assertion` 或 token 类 Better Auth 插件）混入人类会话通道的路径，为后续 Plan B 专用 Bot API（`/api/mega/bot/v1/**`）建立不可跨越的身份隔离边界。

本文只规划任务，不宣称实现完成。落地时每个任务都必须先刷新源码锚点，再按任务卡验收。

### 适用范围

- `megaui` 认证与 Web 会话模块：`packages/auth/src/{create-auth.ts,human-session-guard.ts,index.ts}`、`apps/web/lib/mega2-session.ts`、`apps/web/lib/enterprise-session.ts`（`apps/web/app/api/auth/[...all]/route.ts:27-39` 已将 `GET`/`POST /api/auth/get-session` 转发至 `getMega2SessionResponse`，本计划不改动该路由生产代码，仅通过路由级单测验证）
- 接口与守卫：`/api/auth/get-session`（`GET` / `POST`）非人类凭据头拒绝与纯 Cookie 投影、`describeWebAccess` / `readSessionSnapshot` 同口径隔离、`packages/auth` 运行期插件白名单校验、`tests/guards/human-session-plugins.test.ts` AST 仓库守卫
- 测试、文档与发布：Vitest 单元（`packages/auth/src/`、`apps/web/tests/unit/`）、守卫（`tests/guards/`）、契约（`apps/web/tests/contract/`）、`docs/implementation/feishu-login.md` 与 `docs/configuration.md` 同步，以及按 `REL-HSG-01` 执行的一次双仓同版本 `patch` 发布

### 非目标

- 不在本计划中实现任何 Bot 表结构、`/workspace/admin/bots` 管理页、动态短期 Grant 或 `/api/mega/bot/v1/**` 专用 Bot API 鉴权路由（移交 Plan B `plan-20261201-bot-admin-delegated-api.md`）
- 不修改 `../mega2` 的 Cedar 策略、路径级 ACL、`cedar.enforcement` 或 `../mega2/docs/plan/plan-status.md`（上游 `DEFER-BRH-01` 状态关闭由 `../mega2` 维护者按 `DEP-HSG-04` 消费本计划移交证据完成）
- 不改动现有飞书/本地纯 Cookie 人类登录流程、Better Auth 数据库表结构或会话 Cookie 名称（无 Drizzle 迁移）
- 不处理 Stage 0 存量计划（`RN-23/24`、`ADM-30`、`../mega2` `v0.45.0` 配对发版）的双仓积压；本计划开工编码前须先满足 `DEP-HSG-01`

### 成功定义

- `packages/auth` 在 `createAuth()` 中以运行期常量白名单断言拒绝任何非白名单或非人类/token 鉴权插件，触发违规时输出进程内去重的稳定告警键 `HUMAN_ONLY_AUTH_PLUGIN_VIOLATION` 并 fail-closed 抛错；同时由基于 TypeScript AST 的 `tests/guards/human-session-plugins.test.ts` 与两条内联固定串 `rg -F` 零命中门覆盖全仓源码树与全部 13 个 workspace `package.json` 依赖防止回归
- `GET/POST /api/auth/get-session` 与 `describeWebAccess` 共用 `@megaui/auth` 导出的同一 `hasForbiddenNonHumanAuthHeader` 拒绝规则与 `extractHumanCookieOnlyHeaders` 头消毒函数：携带 5 类禁止头任一头（即使同时带有有效浏览器 Cookie）的请求一律 fail-closed（`get-session` 短路返回 `200 null` + `Cache-Control: no-store`，`describeWebAccess` 返回 `{ status: "anonymous" }`，从而使受保护页面经 `middlewares/auth.ts` 返 `302`、受保护非公开 API 经 `middlewares/auth.ts` 返 `401`、`/api/mega/**` 人类 BFF 返 `401`）
- `mega2-session.ts` 的 `readRawSession` 显式增加对 `session.impersonatedBy` 的纵深防御拦截（与既有 `describeWebAccess` 拦截形成双保险），维持对 `banned === true` 的既有拒绝，同时在 `getMega2SessionResponse` 新增对缺 `Cookie` 请求的短路拒绝
- 全部 7 张任务卡满足 `G-01..G-12`、ER-04/ER-05/ER-06/ER-07/ER-13，通过兼容性审计后执行双仓同版本 `patch` 发布与两仓标注 tag 两步解引用核验及两仓 `docker.yml` 远端 D 门全绿，且 `plan-status.md` 与 `README.md` 同步至终态

## 事实基线

> 所有行号和源码锚点核对于 `2026-12-01`（`megaui` HEAD `e2f6ab5158e6819e8c0cb3c4130011b5c644f551`，`../mega2` `origin/main` HEAD `c4a43193447d2c0258a9394a1589be8d91f517bf`）。开工当天必须重新核对。

| 类别 | 当前事实 | 证据 |
|---|---|---|
| 页面与路由 | `/api/auth/[...all]` 拦截 `GET`/`POST /api/auth/get-session` 并转发给 `getMega2SessionResponse(request)`；`getAuth()` 延迟到首次请求时初始化且初始化失败时不缓存单例 | `apps/web/app/api/auth/[...all]/route.ts:4-8,17-41`；`apps/web/lib/auth.ts:28,203` |
| 共享库与组件 | `createAuth()` 启用 `cookieCache.enabled = false` 与 4 个实际插件：`FEISHU_LOGIN_OPERATION_POLICY_ID`（`"megaui-feishu-login-operation-policy"`，包内常量、未从 `index.ts` 导出）、`"megaui-identity-write-guard"`（内联字面量）、`"admin"`（`better-auth/plugins` 全仓唯一合法导入点 `create-auth.ts:20`）、`FEISHU_LOGIN_PLUGIN_ID`（`"megaui-feishu-login"`）；无运行期白名单断言与静态守卫 | `packages/auth/src/create-auth.ts:20,104,376-394`；`packages/auth/src/feishu-login/policy.ts:28,94`；`packages/auth/src/feishu-login/plugin.ts:50,146`；`packages/auth/src/index.ts:1-52` |
| BFF 与适配器 | `getMega2SessionResponse` 透传原始 `request.headers` 给 `resolveActor` 与 `readRawSession`；`readRawSession` 仅检查 `banned === true`；`/api/mega/[...segments]/route.ts` 对普通路径调用 `resolveWebActor(request.headers)`（为空返 `401`），对以 `/system-admin/me` 结尾的路径仅做 Cookie 存在初筛（`:37-38`）并由下游 `gate.ts:49-53` 经 `describeWebAccess` 返回 `401` | `apps/web/lib/mega2-session.ts:128-146,187-215`；`apps/web/app/api/mega/[...segments]/route.ts:30-44`；`apps/web/lib/system-admin/gate.ts:49-53` |
| Web 会话与中间件 | `enterprise-session.ts` 的 `readSessionSnapshot` 直接透传原始 `headers` 给 `auth.api.getSession`（`enterprise-session.ts` 判定 `authenticated`/`anonymous`/`impersonated`/`unavailable`，不含 `banned` 逻辑）；`middlewares/auth.ts` 仅调用 `resolveWebActor` / `resolveWebSessionEntry`，`/api/mega(/.*)?` 公开放行（`:51`），未登录非公开 `/api/*`（如 `/api/notifications`）返 `401`（`:188-195`）、受保护页面（如 `/en/workspace`）返 `302`（`:201`） | `apps/web/lib/enterprise-session.ts:45-51,154-206`；`apps/web/middlewares/auth.ts:50-55,172-202` |
| 数据与迁移 | 本计划不改表结构；最新 Drizzle 迁移为 `0032_content_link_source_block` | `packages/database/drizzle/meta/_journal.json`（idx `32`） |
| 配置与环境 | `apps/web/lib/env.ts` 解析 `NODE_ENV`/`MEGAUI_APP_NAME`/`MEGA2_OCI_BASE_URL` 及运行时 `BETTER_AUTH_*` | `apps/web/lib/env.ts:9-63`；`docs/configuration.md:5-58` |
| i18n / 协作 / Mock | 本计划无新增用户可见文案，不修改词典、不触及 `apps/collab-server` 与 `apps/feishu-mock` | `packages/i18n/src/locales/{en,zh-CN}.ts` |
| 测试与目录 | 单元落 `packages/auth/src/*.test.ts`（含 `create-auth.test.ts`）与 `apps/web/tests/unit/`（已有 `mega2-session.test.ts`、`auth-middleware-feishu.test.ts`）；契约落 `apps/web/tests/contract/`（含 `mega2-feishu-session.spec.ts`、`legacy-routes.spec.ts`、`feishu-login-session.spec.ts`、`legacy-auth-admin-closed.spec.ts`）；仓库守卫落 `tests/guards/`（8 个文件）；全仓共 13 个 `package.json`；`apps/web/tsconfig.tsbuildinfo` 存在构建缓存须在静态扫描中排除 | `packages/auth/src/create-auth.test.ts`；`apps/web/tests/unit/{mega2-session,auth-middleware-feishu}.test.ts`；`apps/web/tests/contract/{mega2-feishu-session,legacy-routes}.spec.ts`；`tests/guards/` |
| CI 与发布面 | `.github/workflows/ci.yml`（`quality`）与 `docker.yml`（`release-gate` + 双架构 `build` + `docker`）；唯一产品版本面为 `../mega2/Cargo.toml` 当前 `0.45.0` | `.github/workflows/{ci,docker}.yml`；`../mega2/Cargo.toml` |
| 外部参照 | 承接 `../mega2@c4a43193447d2c0258a9394a1589be8d91f517bf` 的 `plan-20261128-bot-removal-hardening.md` `DEFER-BRH-01` / `DEP-BRH-02`（§5.4 `DEFER-BRH-01` 位于 `docs/plan/plan-status.md:1955`）；`mega2` 反向会话客户端只发 `GET` + `Cookie` 头；`better-auth@1.6.22` 实际导出见 `packages/auth/node_modules/better-auth/package.json:114-310` | `../mega2@c4a43193447d` `docs/plan/plan-status.md:1955`、`src/api/oauth/website_session_store.rs:57-70`（核对日 `2026-12-01`） |

### 当前缺口

| ID | 缺口 | 影响 | 证据 | 计划动作 |
|---|---|---|---|---|
| GAP-HSG-01 | `packages/auth/src/create-auth.ts` 无插件白名单运行期校验，也无仓库级 AST 静态守卫禁止引入 Better Auth token / 非人类插件或误开 `cookieCache` | 后续改动或依赖升级若误启 `bearer` 等插件，`/api/auth/get-session` 会把非人类令牌解析成 `mega2` 信任的人类会话 | `packages/auth/src/create-auth.ts:20,381-394`；`tests/guards/` | `HSG-01`、`HSG-06`、`HSG-07` |
| GAP-HSG-02 | `getMega2SessionResponse` 透传原始 `request.headers` 给 `resolveActor` 与 `readRawSession`，未短路拒绝携带非人类凭据头（含「有效 Cookie + 禁止头」混合请求）或缺 `Cookie` 的请求；`readRawSession` 自身缺少对 `impersonatedBy` 的纵深防御校验 | 代理或客户端误传非人类凭据头时请求仍会进入 Better Auth 路径；缺少头级短路与纵深防御 | `apps/web/app/api/auth/[...all]/route.ts:27-39`；`apps/web/lib/mega2-session.ts:128-146,187-208` | `HSG-02` |
| GAP-HSG-03 | `enterprise-session.ts` 的 `describeWebAccess` / `readSessionSnapshot` 直接透传原始 `headers`，未与 `/api/auth/get-session` 共用同一非人类凭据头拒绝与纯 Cookie 头消毒契约 | 携带混合凭据头的请求在受保护页面、受保护非公开 API、`/api/mega/**` 人类 BFF 与 `/api/auth/get-session` 间会出现身份口径分歧 | `apps/web/lib/enterprise-session.ts:154-206`；`apps/web/app/api/mega/[...segments]/route.ts:39` | `HSG-03` |

## 与其它计划的关系

| 计划/文档 | 关系 | 本计划处理 |
|---|---|---|
| [`plan-status.md`](plan-status.md) | 全仓任务卡级执行状况单一视图 | 成稿登记，每卡推进在同一精确提交中同步（含文件头快照时间与 §5.4 `DEFER-HSG-01`） |
| [`plan-20261126-docs-editor-input-backlinks.md`](plan-20261126-docs-editor-input-backlinks.md) | 前置发布窗口（Stage 0：`RN-23/24` 待发版） | 登记为 `DEP-HSG-01`；本计划开工编码前须先完成 Stage 0 收口 |
| [`plan-20261128-system-admin.md`](plan-20261128-system-admin.md) | 前置发布窗口（Stage 0：`ADM-30` 待发版） | 登记为 `DEP-HSG-01`；本计划不修改系统管理员引导逻辑 |
| `plan-20261201-bot-admin-delegated-api.md` | 下游计划（Plan B） | 通过 `DEP-HSG-03` 向其交付「人类会话只认纯 Cookie、`get-session` 与 `describeWebAccess` 永不接纳 Bot/Token」不变式；`/api/mega/bot/v1/**` 独立鉴权与 JSON 错误由其 `BOT-07` 交付 |
| `../mega2/docs/plan/plan-20261128-bot-removal-hardening.md` | 上游需求来源（`DEFER-BRH-01` / `DEP-BRH-02`）与跨仓状态回填消费方 | `DEP-HSG-02`（incoming 需求冻结）+ `DEP-HSG-04`（outgoing 移交证据给 `../mega2` 维护者在 `../mega2/docs/plan/plan-status.md` 关闭 `DEFER-BRH-01`，本计划终态卡不直接写入 `../mega2` 记账文件） |
| `docs/implementation/feishu-login.md`、`docs/configuration.md` | 认证与运行时配置事实源 | 按 ER-06 在对应代码卡同卡同步 |
| [`AGENTS.md`](../../AGENTS.md) | 工程约束基线（`CMD-00..10`、`DIR-01..07`、`ER-01..14`、`GC-01..15`、双仓发布门） | 严格遵守；含推送 tag 前本地双仓标注 tag 解引用核对、推送后远端两步解引用核对与先推一方 `release-gate` 重跑规则 |

## 评审结论与修订记录

| 维度 | 结论 | 修订动作 |
|---|---|---|
| 合理性 | 直接承接 `DEFER-BRH-01` / `DEP-BRH-02`，是 Plan B 引入 Bot 凭据前的必要隔离防线 | 聚焦纯人类会话守卫，不夹带 Bot 业务代码 |
| 可行性 | 改动聚焦于 `packages/auth` 与 `apps/web/lib/{mega2-session,enterprise-session}.ts`（无需改动 `middlewares/auth.ts` 或 `api/mega` 路由生产代码），零 DB 迁移 | 拆为 5 张单轴实现/守卫卡（`HSG-01`、`HSG-06`、`HSG-07`、`HSG-02`、`HSG-03`）+ 1 张 `REL-HSG-01` 发布点 + 1 张组外终态证据卡（共 7 卡） |
| 任务卡粒度 | 7 张卡全部遵循 G-09 编号不重排与 G-03 严格单谓词/单门计数，零复合谓词、零双仓合并项、零超限、零 `EX-*` 例外 | R6 后统一将 G-12 跨卡记录链归口至各卡 ER-04/G-12 全局前置门（不再混作卡特有 AC），拆分 `HSG-06` 主路径与子路径守卫（`7/8`），并补齐 `HSG-04` 分步双循环预检与绿灯 SHA 校验及 `HSG-05` 相对 `HSG-04` 提交基线三处 diff 校验 |
| 依赖与顺序 | 线性无环 DAG（`HSG-01 -> HSG-06 -> HSG-07 -> HSG-02 -> HSG-03 -> HSG-04 -> HSG-05`） | 登记 `DEP-HSG-01..04`，同步 `plan-status.md` 文件头快照时间与 §5.4 `DEFER-HSG-01` |
| 完整性 | 覆盖运行期常量白名单、全树 TypeScript AST 守卫（含 `.mts`/`.cts`/`.jsx` 与全部 `@better-auth/*` 包及 10 项语法反例规格表）、两条固定串 `rg -F` 零命中门、共享纯 Cookie 请求头工具、`get-session` 与 `enterprise-session` 统一拒绝、middleware 与 `/api/mega/**`（含普通路由与 `/system-admin/me`）分层回归、区分 404/错误码的推前预检与 Libra 本地/远端两步解引用 | R5 统一 AST 与 `rg -F` 禁止范围并补齐 `/system-admin/me` 混合头 401 测试用例及 `vi.importActual` mock 模式 |
| 安全性 | 运行期白名单作为不可绕过的 fail-closed 兜底；TypeScript AST 守卫按导入原名仅放行 `create-auth.ts` 的 `admin` 命名导入（拦截别名/命名空间/默认/多行/注释/`export from`/`require`/动态 `import()`）；两条固定串 `rg -F` 零命中门双重兜底 | 用 AST 守卫 + 固定串 `rg -F` 彻底取代脆性语法正则 |
| 功能正确性 | `IDENTITY_WRITE_GUARD_PLUGIN_ID` 定义于 `human-session-guard.ts` 消除循环 import；`ADR-HSG-03` 准确区分普通 `/api/mega/**` 与 `/system-admin/me`；修正 `HSG-03` 去掉不存在的 `banned` 措辞 | 与源码 100% 对齐 |
| 接口兼容 | 已核验的纯 Cookie 人类路径（飞书、本地 `legacy-routes.spec.ts`、`mega2` 仅发 `Cookie` 反查）零回归；混合凭据收紧在 `HSG-04` 兼容审计中确认部署影响 | 保持客观实测口径 |
| 数据流与控制流 | 无状态请求头检查与常数级插件集合断言，零 DB 写事务或竞态 | 保持 `cookieCache.enabled = false` 服务端单源重读 |
| 性能与容量 | O(1) 头探测与冷启动 O(P) 插件校验，零额外 SQL/RPC | 保持原有热路径预算 |
| 可靠性与容错 | `getMega2SessionResponse` 与 `describeWebAccess` 异常持续 fail-closed；`HSG-05` 暂存守卫显式校验退出码并防空集误过 | 保持三分支退出码校验与精确集合相等检查 |
| 可维护性 | 在 `@megaui/auth` 定义单一常量白名单与头消毒契约（`GC-02` + `ADR-ARCH-01`），全部 Web 单测统一落 `apps/web/tests/unit/`（`DIR-06`） | 保持单一事实源与统一目录规范 |

### 修订历史

| 时间 | 触发 | 变更内容 | 原卡 → 新卡 | 受影响的引用 |
|---|---|---|---|---|
| `2026-12-01 15:16:55 UTC` | 首次起草与自审 | 按 `plan-template.md` `v1.0` 起草 `HSG-01..HSG-05` 完整计划并纳入 `REL-HSG-01` | — | 全文首次建档 |
| `2026-12-01 15:50:19 UTC` | R1 双审（Codex FAIL + Claude FAIL）修复 | 关闭全部 R1 P0/P1/P2：修正真实插件常量 ID、G-04 规模、DIR-06 测试路径、统一拒绝口径、移除 `middlewares/auth.ts` 生产改动、补齐本地 tag 解引用预检、修复 `HSG-05` 暂存守卫与 T-2 全量并立 `DEP-HSG-04` | —（原 5 卡保留） | 事实基线、ADR、依赖表、审计表、`HSG-01..05`、索引 |
| `2026-12-01 16:11:02 UTC` | R2 双审（Codex FAIL + Claude FAIL）修复 | 拆分 `HSG-01` 为 `HSG-01a`/`HSG-01b`、补齐 `mega-bff-session-guard.test.ts` 与 `legacy-routes.spec.ts`、统一 `DEP-HSG-04` 移交证据口径与 VER 全局门说明 | `HSG-01 -> HSG-01a, HSG-01b` | 全文与索引 |
| `2026-12-01 16:30:46 UTC` | R3 双审（Codex FAIL + Claude FAIL）修复 | 关闭全部 R3 P1 与 P2：① 按 G-09 恢复 `HSG-01` 为运行期白名单主轴，正式拆出 `HSG-06`（全树 TypeScript AST 静态守卫 + 字面量内联 `rg` 零命中门，`S`，`landing=0`，`prod-files=0`）与 `HSG-07`（`@megaui/auth` 共享纯 Cookie 请求头工具，`M`），彻底解决 G-03 严苛计数超限，重算全部 7 张卡原子 AC 与独立单门 VER（移除 `HSG-04` 中重复 ER-04 C 的 AC 并拆分 `Cargo.toml`/`Cargo.lock` 与双仓独立 VER）；② 用 TypeScript AST（`ts.createSourceFile`）+ 除 `create-auth.ts` 外全仓零命中字面量 `rg`（排除 `*.tsbuildinfo`）彻底消除注释/多行/`export from`/`require`/动态 `import()` 正则绕过；③ 在 `HSG-04` 补齐两仓远端标注 tag 两步解引用（`git/ref/tags/v<version>` → `git/tags/<tag_sha>` 目标提交 SHA）；④ 在 `ADR-HSG-03` 补充 `/system-admin/me` 经 `gate.ts:49-53` 路径说明，在 `HSG-03` 去掉不存在的 `banned` 措辞并明确 VER3 的 `getAuth`/`dispatchMegaRequest` mock 边界；⑤ 同步刷新 `plan-status.md:3` 快照时间并补登 §5.4 `DEFER-HSG-01`，统一全部卡 ER-04/ER-06/ER-13 全局门标签 | `HSG-01a -> HSG-01`；`HSG-01b -> HSG-06`；自 `HSG-01` 拆出 `HSG-07` | 全文（事实基线、GAP、ADR-HSG-01..03、实施顺序、发布分组、审计表、7 张卡、测试矩阵、追溯表、故障恢复矩阵、`Review log`、`plan-status.md`、`README.md`） |
| `2026-12-01 17:34:01 UTC` | R4 双审（Codex FAIL + Claude FAIL）修复 | 关闭 R4 唯一 P1（G-03 严格单谓词与单门计数）及全部 P2：① 逐卡拆清所有复合 AC 与双仓合并项（`HSG-01` 拆为 `6/8`、`HSG-06` 将 10 项语法反例规格收敛于 `ADR-HSG-01 §2` 并移去重复 `rg` AC 为 `6/8`、`HSG-02` 拆分 `resolveActor`/`readSession` 并移除无关的 `route.ts` 写集与括号子句为 `8/8`、`HSG-03` 移除括号回归子句并补 `/system-admin/me` 混合头 401 断言为 `8/8`、`HSG-04` 将全部双仓 AC/VER 按仓库逐项拆分并将 ER-04 C/D 404 区分与 Libra 本地 peel 可执行命令归口至 ER-04 前置块为 `11/12` AC & `9/12` VER、`HSG-05` 拆分复合 AC 为 `10/12` AC & `3/12` VER）；② 统一 AST 与 `rg -F` 禁用范围为全部 `@better-auth/*` 包并覆盖 `.mts`/`.cts`/`.jsx`，改为真正的固定串 `rg -F -e ... -e ...` 且注明于仓库根目录执行，明确仅按导入原名放行 `admin`；③ 补齐 `HSG-03` VER3 的 `vi.importActual` mock 写法，并修正第 32 行与第 173 行两处措辞 | —（7 卡编号不变） | 适用范围、成功定义、ADR-HSG-01/03、实施顺序、审计表、`HSG-01`/`HSG-06`/`HSG-02`/`HSG-03`/`HSG-04`/`HSG-05`、测试矩阵、追溯表、`Review log`、`plan-status.md`、`README.md` |
| `2026-12-01 17:46:14 UTC` | R5 双审（Codex FAIL + Claude PASS）修复 | 关闭 Codex R5 唯一 P1（残余复合谓词）及双审全部 P2：① `HSG-01` 拆清 AC4（输出告警键/进程内去重）与 AC5（常量定义/单向引用）至 `8/8`，并将 `packages/auth/src/create-auth.test.ts` 补入精确写集；② `HSG-06` 拆清 AC2（非 `admin` 拒绝 vs `@better-auth/*` 源码拒绝）至 `7/8`，并在 `ADR-HSG-01 §2` 补齐「反例 11：源码导入 `@better-auth/api-key`」；③ `HSG-07` 将 AC4 拆分为纯 `Cookie`（AC4）与无认证头（AC5）至 `5/8`；④ `HSG-05` 将 AC1 拆分为 `megaui`/`mega2`、AC10 拆分为 `Cargo.toml`/`Cargo.lock`（`12/12` AC），将 VER3 拆分为一致性与脱敏两门（`4/12` VER）；⑤ 清理 `HSG-02` VER1 与 `HSG-03` VER1/VER2 括号回归子句；⑥ `HSG-04` 推前预检先独立核验两仓仓库读权限再验 HTTP 404，AC8/AC9 去掉「且经评审」连接词并补注发布卡 C/D 保守计门说明；⑦ 同步刷新 `plan-status.md`（`:3`、§一、`:177` `DEP-HSG-01`）与 `README.md:12` | —（7 卡编号不变） | ADR-HSG-01、粒度规则、审计表、`HSG-01`/`HSG-06`/`HSG-07`/`HSG-02`/`HSG-03`/`HSG-04`/`HSG-05`、`Review log`、`plan-status.md`、`README.md` |
| `2026-12-01 17:52:58 UTC` | R6 双审（Codex FAIL + Claude PASS）修复 | 关闭 Codex R6 唯一 P1 与双审全部 P2：① 全篇统一将 `REL-HSG-01` 跨卡 G-12 记录链归口至各卡 ER-04/G-12 全局前置门（不再混作卡特有 AC），各卡计数同步刷新为 `HSG-01` `8/8`、`HSG-06` `7/8`（同时拆分主路径与禁用子路径两条 AC）、`HSG-07` `4/8`、`HSG-02` `7/8`、`HSG-03` `7/8`、`HSG-04` `9/12`、`HSG-05` `12/12`；② `HSG-04` 推前预检拆为两段独立循环（先全量验两仓读权限、再全量验两仓 404），本地 peel 断言严格等于已冻结的 CI 绿灯 SHA（`MEGAUI_VERIFIED_SHA`/`MEGA2_VERIFIED_SHA`）；③ `HSG-05` AC4 收敛为单一「完成判据」谓词（ER-06 兼容收口归全局门），VER2 改为相对冻结 `HSG04_MEGA2_SHA` 检查已提交/暂存/工作区三处零 diff；④ 补正 R6 实际完成时间戳并同步刷新 `plan-status.md` 与 `README.md` | —（7 卡编号不变） | 粒度口径、审计表、`HSG-06`/`HSG-07`/`HSG-02`/`HSG-03`/`HSG-04`/`HSG-05`、`Review log`、`plan-status.md`、`README.md` |

## 已决议设计决策

实现时若需偏离本节，必须先修改计划并说明原因，不得在代码中静默改语义。

### ADR-HSG-01: Better Auth 真实常量白名单与 TypeScript AST 静态守卫

- **Status:** Accepted
- **Context:** `mega2` 将 `megaui` 的 `/api/auth/get-session` 视为人类浏览器会话的唯一身份源（`DEP-BRH-02` / `DEFER-BRH-01`）。Better Auth 生态中存在大量非 Cookie 令牌或非纯人类会话插件，而基于正则匹配 JS/TS 导入语法容易被带注释导入（如 `import { bearer } /* comment */ from "better-auth/plugins"`）、`export { ... } from`、`import * as`、`require()` 或动态 `import()` 绕过。另核实源码表明：`packages/auth/src/create-auth.ts:20`（`import { admin } from "better-auth/plugins";`）是当前全仓唯一合法引用 `better-auth/plugins` 的位置。
- **Decision:**
  1. **运行期常量白名单（`HSG-01`）：** 在 `packages/auth/src/human-session-guard.ts` 定义 `IDENTITY_WRITE_GUARD_PLUGIN_ID = "megaui-identity-write-guard"`（由 `create-auth.ts` 单向引用，无循环 import），包内复用 `FEISHU_LOGIN_OPERATION_POLICY_ID`（`feishu-login/policy.ts:28`）与 `FEISHU_LOGIN_PLUGIN_ID`（`feishu-login/plugin.ts:50`），连同内置 `"admin"` 组成精确 4 项白名单；`createAuth()` 装配 `plugins` 后立即调用 `assertHumanOnlyAuthPlugins(plugins)`，拒绝任何不在 4 项白名单内的插件 ID（显式覆盖 `bearer`/`jwt`/`mcp`/`oidc-provider`/`api-key`/`oauth-provider`/`one-time-token`/`multi-session`/`anonymous`/`device-authorization` 及一切未知插件 ID），抛错前输出按违规签名去重的稳定告警键 `HUMAN_ONLY_AUTH_PLUGIN_VIOLATION`（零 secret）。运行期表现：`get-session` 与 `describeWebAccess` 外层捕获分别返回 `200 null` / `unavailable`；非 `get-session` `/api/auth/*` 由 `getAuth().handler()` 抛出并返回 HTTP `500`（属于有意阻断错误配置的 fail-closed 配置异常，与 `GC-11` 一致）；
  2. **全树 TypeScript AST 静态守卫 + 固定串 `rg -F` 零命中门（`HSG-06`）：** `tests/guards/human-session-plugins.test.ts` (new) 扫描 `packages/` 与 `apps/` 全树源码（扩展名 `.ts`/`.tsx`/`.mts`/`.cts`/`.js`/`.jsx`/`.mjs`/`.cjs`，含 `proxy.ts`/`instrumentation.ts`/`next.config.ts`/`hooks/`，显式排除 `node_modules`/`.next`/`dist`/`*.tsbuildinfo`/`*.test.*`/`*.spec.*`）及全仓全部 13 个 `package.json`，经 `ts.createSourceFile` 解析 AST 执行统一规则：**对 `"better-auth/plugins"` 仅允许 `packages/auth/src/create-auth.ts` 中导入原名（`element.propertyName?.text ?? element.name.text`）严格等于 `"admin"` 的命名导入；对其余一切形式、一切 `better-auth/plugins/*` 子路径以及一切 `@better-auth/*` 独立包引用（源码与 13 个 `package.json` 依赖口径一致）一律拒绝**，并断言 `create-auth.ts` 保持 `cookieCache.enabled: false`。配套两条在仓库根目录执行的内联固定串 `rg -F` 零命中门（`-e 'better-auth/plugins' -e '@better-auth/'` 与 `-e 'better-auth/plugins/' -e '@better-auth/'`）做独立双保险。守卫内置自测必须覆盖以下完整正负例规格表：

     | 类别 | 自测夹具 | 预期 |
     |---|---|---|
     | 正例（唯一允许） | `packages/auth/src/create-auth.ts`：`import { admin } from "better-auth/plugins";` | 放行 |
     | 反例 1（注释干扰） | `import { bearer } /* c */ from "better-auth/plugins";` | 拦截 |
     | 反例 2（别名伪装） | `import { bearer as admin } from "better-auth/plugins";`（按导入原名 `bearer` 判定） | 拦截 |
     | 反例 3（命名空间导入） | `import * as plugins from "better-auth/plugins";` | 拦截 |
     | 反例 4（默认导入） | `import plugins from "better-auth/plugins";` | 拦截 |
     | 反例 5（多行导入） | `import {\n  admin,\n  bearer\n} from "better-auth/plugins";` | 拦截 |
     | 反例 6（重导出） | `export { mcp } from "better-auth/plugins";` | 拦截 |
     | 反例 7（CommonJS `require`） | `const p = require("better-auth/plugins");` | 拦截 |
     | 反例 8（动态 `import()`） | `const p = await import("better-auth/plugins");` | 拦截 |
     | 反例 9（禁用子路径） | `import { bearer } from "better-auth/plugins/bearer";` | 拦截 |
     | 反例 10（workspace 依赖） | 任意 workspace `package.json` 含 `"@better-auth/api-key"` 依赖 | 拦截 |
     | 反例 11（源码导入独立包） | `import { apiKey } from "@better-auth/api-key";` | 拦截 |
- **Alternatives considered:** 仅用正则匹配 `import { ... } from "better-auth/plugins"`（拒绝：无法抵御合法注释、`export from`、`require()` 与动态 `import()` 语法变体）。
- **Consequences:** 任何非人类 Better Auth 插件在 CI 静态门与运行期均无法绕过；未来新增合法纯人类登录插件须同步更新白名单常量、ADR 与守卫测试。
- **Revisit when:** 需新增经安全评审的纯人类浏览器登录插件时修订白名单。

### ADR-HSG-02: `/api/auth/get-session` 仅接受纯 Cookie 人类会话与纵深防御拦截

- **Status:** Accepted
- **Context:** `apps/web/lib/mega2-session.ts` 当前透传原始 `request.headers` 给 `resolveActor` 与 `readRawSession`，未在入口短路拒绝非人类凭据头或缺 `Cookie` 请求，且 `readRawSession` 自身未拦截 `impersonatedBy`。
- **Decision:** 在 `@megaui/auth`（`packages/auth/src/human-session-guard.ts` 经 `index.ts` 导出，`HSG-07`）提供唯一权威的 `hasForbiddenNonHumanAuthHeader(headers: Headers): boolean`（大小写不敏感检测 `authorization`、`proxy-authorization`、`x-api-key`、`x-mega-grant-id`、`x-mega-service-assertion`）与 `extractHumanCookieOnlyHeaders(headers: Headers): Headers`（仅保留 `cookie` 请求头）：
  1. **短路拒绝契约：** `GET` 与 `POST /api/auth/get-session`（`getMega2SessionResponse`）在检测到 `hasForbiddenNonHumanAuthHeader(request.headers)` 为 `true`（含「有效 Cookie + 禁止头」混合请求）或缺少非空 `Cookie` 头时，直接短路返回 HTTP `200`、JSON `null`、`Cache-Control: no-store`，且 `resolveActor` 与 `readSession` 调用次数均为 `0`；
  2. 通过入口检查后，仅向 `dependencies.resolveActor` 与 `dependencies.readSession` 传递 `extractHumanCookieOnlyHeaders(request.headers)`；
  3. `readRawSession` 除维持既有 `banned === true` 返回 `null` 外，增加对非空 `result.session.impersonatedBy` 返回 `null` 的纵深防御校验；
  4. 本收紧为有意的混合凭据安全收敛：已核验的纯 Cookie 路径（飞书登录契约 `mega2-feishu-session.spec.ts`、本地邮箱密码登录契约 `legacy-routes.spec.ts` 及 `mega2` `website_session_store.rs:57-70` 仅发 `Cookie` 反查）保持既有响应契约不变；若反向代理向认证/工作区路由注入 `Authorization` 头，须在网关剥离该头（对应 `docs/configuration.md` 同步落 `HSG-03`，后续受控白名单需求登记于 `DEFER-HSG-01`）。
- **Alternatives considered:** 对携带 `Authorization` 的 `get-session` 返回 `401`（拒绝：与 `mega2` `website_session_store` 消费 `200 null` 表示无会话的契约不一致）。
- **Consequences:** 任何非人类凭据头均无法穿透 `/api/auth/get-session`，且混合凭据行为在全站与 `describeWebAccess` 保持一致。
- **Revisit when:** `mega2` 与 `megaui` 协商升级会话校验协议或满足 `DEFER-HSG-01` 重启条件时。

### ADR-HSG-03: `describeWebAccess` 与 `/api/auth/get-session` 统一拒绝口径

- **Status:** Accepted
- **Context:** 核实源码表明：`apps/web/middlewares/auth.ts` 不直调 Better Auth，完全委托 `enterprise-session.ts` 的 `resolveWebActor` / `resolveWebSessionEntry`（`:172,184`），对未登录受保护页面返 `302`（`:201`）、对未登录非公开 `/api/*`（如 `/api/notifications`）返 `401`（`:188-195`）；`/api/mega(/.*)?` 在 middleware 公开放行（`:51`），其鉴权由路由层 `apps/web/app/api/mega/[...segments]/route.ts` 承担——其中普通 `/api/mega/**` 路径（如 `GET /api/mega/cls`）在 `route.ts:39-43` 调用 `resolveWebActor(request.headers)` 并在为空时返回 `401`，而以 `/system-admin/me` 结尾的特例路径在 `route.ts:37-38` 仅检查是否带 `Cookie` 后进入业务层 `apps/web/lib/system-admin/gate.ts:49-53` 调用 `describeWebAccess` 返回 `401`（两条子路径最终均经 `describeWebAccess` 生效）。
- **Decision:**
  1. `apps/web/lib/enterprise-session.ts` 的 `describeWebAccess(headers)` 在调用 `readSessionSnapshot` 前复用 `hasForbiddenNonHumanAuthHeader(headers)`：命中任一禁止非人类凭据头（含有效 Cookie 混合请求）立即 fail-closed 返回 `{ status: "anonymous" }`，确保受保护页面、受保护非公开 API、`/api/mega/**`（含普通路由与 `/system-admin/me`）以及 `/api/auth/get-session` 全部身份口径 100% 一致；
  2. `readSessionSnapshot(auth, headers)` 在调用 `auth.api.getSession` 前经 `extractHumanCookieOnlyHeaders(headers)` 过滤为纯 Cookie 请求头；
  3. 不修改 `middlewares/auth.ts` 与 `api/mega/[...segments]/route.ts` 生产代码，通过三个分层单测全覆盖验证：① `enterprise-session.test.ts` (new)；② 扩展 `auth-middleware-feishu.test.ts`（`/en/workspace` `302`、`/api/notifications` `401`）；③ 新增 `mega-bff-session-guard.test.ts` (new)（不 mock `enterprise-session`，参照 `route.test.ts:12-20` 用 `vi.importActual` 局部替换 `@/lib/adapter/dispatch` 的 `dispatchMegaRequest` 并 mock `@/lib/auth` 的 `getAuth`，覆盖 `GET /api/mega/cls` 混合头 `401`、`GET /api/mega/system-admin/me` 混合头 `401` 及 `GET /api/mega/cls` 纯 Cookie 对照 `200`）；未来 `/api/mega/bot/v1/**` 独立 Bot 鉴权与 JSON 错误契约由下游 Plan B（`BOT-07`）交付。
- **Alternatives considered:** 让 `describeWebAccess` 对 `Authorization` 静默剥离而非拒绝（拒绝：导致 SSR/BFF 与 `get-session`/`mega2` 身份撕裂）。
- **Consequences:** 生产改动聚焦在 `apps/web/lib/enterprise-session.ts` 单一文件，全站所有人类会话入口行为一致。
- **Revisit when:** 引入经评审的网关前置代理透传例外（`DEFER-HSG-01`）时同步调整两处。

## 全局工程约束

以下约束（`GC-01..GC-15`）与根 [`AGENTS.md`](../../AGENTS.md) 编号对齐，对本文所有任务生效：

- **GC-01 现状核实前置：** 每卡开工前重新核对源码、迁移 journal、测试与文档锚点。
- **GC-02 单一事实源：** 真实插件常量白名单与纯 Cookie 请求头消毒/拒绝函数唯一落点在 `packages/auth/src/human-session-guard.ts`，禁止 `apps/web` 与测试夹具复制等价判断。
- **GC-03 参照源标注：** 修改既有移植文件保留头部上游来源与差异说明；新建文件不标注上游来源。
- **GC-04 输出与错误契约：** `/api/auth/get-session` 响应契约集中于 `apps/web/lib/mega2-session.ts` 与 `apps/web/app/api/auth/[...all]/route.ts`。
- **GC-05 文档同步：** `docs/` 为中文单语（`DIR-07`），公开行为变化同卡同步 `docs/implementation/feishu-login.md` 与 `docs/configuration.md`。
- **GC-06 测试覆盖：** 单元按 `DIR-06` 统一落 `packages/auth/src/**/*.test.ts` 与 `apps/web/tests/unit/`，守卫落 `tests/guards/`，契约落 `apps/web/tests/contract/`；Vitest `passWithNoTests=false`。
- **GC-07 安全默认值：** 插件白名单、头拒绝、会话校验全部 fail-closed。
- **GC-08 原子性与恢复：** 本计划无 Drizzle 迁移；实现与守卫卡均可通过单提交 `revert` 恢复。
- **GC-09 并发与资源生命周期：** 契约与集成测试遵循连接池/子进程清理。
- **GC-10 性能预算：** 头过滤与插件检查均为常数级 O(1)/O(P)，零额外 DB/网络请求。
- **GC-11 生产异常禁止：** 正常业务与会话解析路径不得引入未捕获异常泄漏（部署期误配禁用 Better Auth 插件触发的 fail-closed 抛错按 `ADR-HSG-01` 刻意阻断违规实例）。
- **GC-12 精确提交：** 严格使用 Libra（`.libra`，无 `.git`），`libra add <精确路径>`，禁止 `commit -a` 与 `git`。
- **GC-13 参照债务不夹带：** 不顺带重构无关登录/管理代码。
- **GC-14 i18n 双语：** 本计划不新增用户可见 UI 文案；如执行期触发文案变更，须成对同步 `zh-CN.ts` 与 `en.ts`。
- **GC-15 数据库角色隔离：** 遵循既有运行角色隔离，本计划不新增 DDL。
- **包依赖方向（ADR-ARCH-01）：** `packages/auth` 不依赖 `apps/web`；经 `CMD-03`（`//#lint:deps`）强制拦截。

## 执行检查必备需求（强制）

本计划全量遵守 [`plan-template.md`](plan-template.md) `v1.0` 与根 [`AGENTS.md`](../../AGENTS.md) 定义的 `ER-01..ER-14`：

- **ER-01 开工前安全检查：** 执行 `libra status --short --branch` 确认 `main` 分支与工作区状态；涉及契约测试前确认本机 Docker 端点及被忽略的 `.env.test`。
- **ER-02 / ER-03：** 刷新源码、文档、测试锚点及 `../mega2` 基线，逐字段复核 `G-01..G-12` 与 `Granularity` 行。
- **ER-04 每卡验收门（A/B/C/D 四组累加）：**
  - 实现/守卫成员卡（`HSG-01`、`HSG-06`、`HSG-07`、`HSG-02`、`HSG-03`）采用 `REL-HSG-01` **G-12 megaui 成员逐卡推送变体**：每卡在本地跑通 A 组 focused 门、`CMD-01`、`CMD-03`（含 `//#lint:deps`）、`CMD-02`、命中 `ER-13` 触发条件时的全量 `CMD-05` 及适用 CI 静态守卫，取得 ER-05 `PASS` 后精确签名提交并推送 `megaui` `main`，等待 `.github/workflows/ci.yml` / `quality` 为 `success`（不改版本面、不推 tag、不建 Release）；上卡提交 SHA 与 `quality` run ID 由下一张卡在同一提交中同时写入本计划「实施证据汇总」与 `plan-status.md` 两处。
  - 唯一发布点卡（`HSG-04`）在最终候选树上执行完整 ER-04 C 本地全量门与兼容审计，完成双仓同版本 `patch` 发布：按 `AGENTS.md:43` 推送前先确认两仓远端无同名 tag、两仓本地创建并解引用核对标注 tag `v<version>` 指向各自绿灯 `main` HEAD，推送后分别对两仓执行两步远端解引用（`git/ref/tags/v<version>` → `git/tags/<tag_sha>` 目标提交 SHA）核对一致（不一致立即取消两仓 `docker.yml`、禁建 Release 并前滚；如先推一方 `release-gate` 仅因对端 tag 尚未出现失败，待对端推完后重跑），最后创建两仓人工 GitHub Release 并等待两仓 `docker.yml` 远端 D 门全绿（不可延期）。
  - 组外终态仅证据收口卡（`HSG-05`）在 `HSG-04` 两仓 `docker.yml` 全部 `success` 后执行，按 ER-13 `T-2` 无条件执行全量 `CMD-05` 与全局静态/链接门，登记最终证据并更新状态，不新增版本；其自身推送的 `quality` 按终止链末端提交例外由下一次 `plan-status.md` 同步补记。
- **ER-05..ER-14：** 严守代码 review `PASS`（0 P0 / 0 P1）、ER-06 逐文件文档同步与 `bash scripts/check-docs-links.sh` 退出码 0、ER-07 `gpgsig` + `Signed-off-by` 双校验、ER-11 脱敏与 ER-14 资源清理。

## 实施顺序

本计划全量 7 张卡因共享记账文件（本计划文件、`docs/plan/plan-status.md`、`docs/plan/README.md`）按 G-10 严格串行（遵循 G-09 编号不重排原则，自 `HSG-01` 拆出的新卡使用追加新号 `HSG-06`/`HSG-07`，并按代码依赖排在 `HSG-01` 之后执行）：

- `HSG-01 -> HSG-06`
- `HSG-06 -> HSG-07`
- `HSG-07 -> HSG-02`
- `HSG-02 -> HSG-03`
- `HSG-03 -> HSG-04`
- `HSG-04 -> HSG-05`

### 依赖登记表

| ID | direction | 类型 | 对象 | Owner | 产物与可用性判据 | 证据 | 超时与失败策略 |
|---|---|---|---|---|---|---|---|
| DEP-HSG-01 | incoming | 跨计划 / 跨仓 | Stage 0 双仓发版收口（`plan-20261126-docs-editor-input-backlinks.md#RN-23..24`、`plan-20261128-system-admin.md#ADM-30`、`../mega2` `v0.45.1` 配对发版与 `migration/mod.rs` 槽位收口） | 仓库维护者 / 发布者 | `megaui` 与 `../mega2` 双仓处于同一已发布稳定版本且无 `remote-pending` 发版积压，两仓 `main` 最新质量门为 `success` | **已解除（`2026-12-02 09:42:00 UTC`）**：双仓配对发布 `v0.45.1` 完成（`megaui@79428c1` `ci.yml` `46747875907` & `docker.yml` `46850346556` `success`；`mega2@a9091f0` `repository-gates.yml` `46776248406` & `docker.yml` `46850325190` `success`） | 已解除，允许启动 `HSG-01` |
| DEP-HSG-02 | incoming | 跨仓 | `../mega2/docs/plan/plan-20261128-bot-removal-hardening.md`（`DEFER-BRH-01` / `DEP-BRH-02`） | `megaui` 本计划 | 需求边界冻结：`megaui` `/api/auth/get-session` 仅返回人类会话、禁止 token 类插件 | `../mega2@c4a43193447d` `docs/plan/plan-status.md:1955`（§5.4 `DEFER-BRH-01`，核对日 `2026-12-01`） | 已冻结可用；若上游 `mega2` 调整 `website_session_store` 契约，先修订 ADR-HSG-02 再实施 |
| DEP-HSG-03 | outgoing | 跨计划 | `plan-20261201-bot-admin-delegated-api.md`（Plan B：`BOT-07`） | Plan B 负责人 | 交付 `@megaui/auth` 插件白名单守卫与全站纯 Cookie 人类会话隔离不变式（`HSG-05` 达 `done / complete`）；Bot 路由独立鉴权与 JSON 错误由 `BOT-07` 承接 | 本计划 `ADR-HSG-01..03` 与 7 张卡 | Plan B 在 `HSG-05` 未收口前不得上线 `/api/mega/bot/v1/**`；若未接手，本计划已独立完成人类会话加固 |
| DEP-HSG-04 | outgoing | 跨仓 | `../mega2/docs/plan/plan-status.md`（§5.4 `DEFER-BRH-01` 状态关闭） | `../mega2` 维护者 / `mega2` Plan A 收口执行者 | 本计划 `HSG-05` 收口后输出移交证据（双仓版本号、`v<version>` tag、人工 Release URL 与两仓 `docker.yml` `success` run ID），供 `../mega2` 下一次例行 `plan-status.md` 同步将 `DEFER-BRH-01` 标记为已关闭 | 本计划 `HSG-04` / `HSG-05`「实施证据汇总」 | 本计划终态卡不越界写入 `../mega2` 记账文件；若上游暂未同步，`megaui` 侧计划仍可独立完成，并在 `plan-status.md` 保持移交证据可追溯 |

### 发布分组与并发窗口

| ID | 成员 | 唯一发布点 | 窗口规则 | 失败回滚顺序 | 理由 |
|---|---|---|---|---|---|
| REL-HSG-01 | `HSG-01`、`HSG-06`、`HSG-07`、`HSG-02`、`HSG-03` | `HSG-04`（组外终态仅证据收口卡：`HSG-05`） | **G-12 megaui 成员逐卡推送窗口：** 5 张成员卡只修改 `megaui`，逐卡完成 A/B、本地静态与适用测试门、ER-05 `PASS` 后精确签名提交并推送 `megaui` `main`，等待 `ci.yml` / `quality` 为 `success`（不改版本面、不推 tag、不建 Release）；上卡提交 SHA 与 `quality` run ID 由下一张卡（`HSG-03` 由 `HSG-04`）同步补记至本计划「实施证据汇总」与 `plan-status.md` 两处；唯一发布点 `HSG-04` 在最终树完成全量门与兼容审计后执行一次双仓同版本 `patch` 发布；组外 `HSG-05` 在两仓 `docker.yml` 均 `success` 后做无版本终态证据收口 | 推送 `main` 前按 `HSG-03 -> HSG-02 -> HSG-07 -> HSG-06 -> HSG-01` 逆序撤回；已推送 `main` 或已发双仓版本后一律按 ER-10 前滚修复，禁止回退已推送提交或移动/删除已推 tag | 具名用户于 `2026-12-01 15:02:34 UTC` 在本次 `/grill-me` 决策分支 5 中明确指示（原文）：「先定文档/再清 Stage 0/后按 Plan A → Plan B 开工，两份计划均采用 G-12 末尾单次双仓发布：现在先起草并双审 Plan A（mega2 授权底座 + megaui DEFER-BRH-01）与 Plan B（Bot + 委托 + megaui 管理面/API）；但在 Plan A 动第一行代码前，先完成 Stage 0 双仓发版与迁移槽位收口；两份计划实施阶段均按 G-12 逐卡推送 main、末尾统一双仓发版一次」；发布前于 `HSG-04` 执行兼容审计确认 `patch` 足够（若判定需 `minor` 则阻断 G-12 先取得新版本决策） |

**并发声明:** 全串行（G-10：7 张卡均在同一提交更新共享记账文件 `docs/plan/plan-20261201-human-session-guard.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`，且存在代码依赖）。

**发布者:** 单一执行 Agent / 维护者串行负责每卡 `megaui` `main` 推送与 `ci.yml` / `quality` 跟踪，以及 `HSG-04` 的双仓同版本 `patch` 发布与两仓 `docker.yml` 跟踪（ER-12）。

**发布窗口顺序:** `HSG-01` → `HSG-06` → `HSG-07` → `HSG-02` → `HSG-03`（逐卡推送 `megaui` `main`）→ `HSG-04`（唯一双仓 `patch` 发布点 + 两仓本地/远端两步解引用核验标注 tag + 人工 Release + 两仓 `docker.yml`）→ `HSG-05`（组外无版本终态证据收口）。同一时刻只允许一张卡处于发布窗口内。

### Phase 0: 认证配置与人类会话边界加固

**目标:** 完成 Better Auth 运行期纯人类插件白名单、全树 AST 静态守卫、共享纯 Cookie 请求头工具、`/api/auth/get-session` 纯 Cookie 隔离与 `enterprise-session` 同口径头隔离五张实现/守卫卡。

**进入条件:**
- `DEP-HSG-01` 已解除（Stage 0 双仓发版收口完成，两仓 `main` 绿灯）
- 本计划已完成 Codex 与 Claude 双审 `PASS` 并合入 `megaui` `origin/main`

**退出条件:**
- `HSG-01`、`HSG-06`、`HSG-07`、`HSG-02`、`HSG-03` 均达 `locally-accepted`、ER-05 `PASS` 并已签名推送 `megaui` `main`，各推送对应 `ci.yml` / `quality` 均为 `success`

### Phase 1: 双仓单次发布与终态证据收口

**目标:** 在最终树完成全量验收、兼容审计与一次双仓同版本 `patch` 发布，并在两仓 `docker.yml` 绿灯后完成终态记账。

**进入条件:**
- `HSG-01`、`HSG-06`、`HSG-07`、`HSG-02`、`HSG-03` 全部完成并推送 `megaui` `main` 且 `quality` 为 `success`

**退出条件:**
- `HSG-04` 与 `HSG-05` 全部完成；全计划 7 张卡达 `done / complete`（`HSG-05` 自身 `quality` 按终止链末端提交例外由下一次 `plan-status.md` 例行同步补记）

## 任务卡

### 任务卡粒度规则（强制）

本计划严格执行 [`plan-template.md`](plan-template.md) `v1.0` 的 `G-01..G-12`：所有实现卡按独立可失败谓词 AC ≤ 8、按独立验证门 VER ≤ 8、规模 `S`/`M`；发布点与收口卡 AC ≤ 12、VER ≤ 12；不申请任何 `EX-*` 豁免。

#### 字段全局默认与例外

- **Release boundary 默认:** `plan release child of REL-HSG-01`
- **Task type 默认:** `implementation`
- **Rollback mode 默认:** `revert`
- **Migration and rollback 默认:** `N/A：无 schema 迁移`
- **Security and privacy 默认:** `继承 GC-07、GC-11、GC-15`
- **Performance budget 默认:** `继承 GC-10（O(1) 头过滤与冷启动 O(P) 插件校验，零新增 SQL/RPC）`

**默认覆盖**（非例外，无需审批）：

| 任务 | 偏离的字段 | 取值与理由 |
|---|---|---|
| `HSG-04` | `Task type` / `Release boundary` / `Rollback mode` / `Version increment` | `release` / `plan release point of REL-HSG-01` / `immutable-release` / `patch`：唯一双仓版本发布点，已推 tag 与镜像不可撤回，只能前滚新版本 |
| `HSG-05` | `Task type` / `Release boundary` / `Rollback mode` / `Version increment` | `release` / `independent`（组外终态仅证据收口）/ `forward-only` / `N/A`：仅追加发布与 D 门证据并同步状态索引，不新增版本 |

**规则 waiver（`EX-*`）：** 无（本计划 0 项豁免）。

#### 任务卡粒度审计表

| 任务 | type | axis | recovery | complete | self-contained | AC | VER | landing / prod-files | scope | deps | writeset | release | split-from | exception |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `HSG-01` | `implementation` | Better Auth 运行期纯人类插件白名单 | 单提交 `revert` 恢复 | `yes` | `yes` | `8/8` | `2/8` | `1/2` | `M` | `DEP-HSG-01,DEP-HSG-02` | `no-overlap` | `REL-HSG-01 plan child` | `N/A（拆出 HSG-06、HSG-07）` | `N/A` |
| `HSG-06` | `implementation` | Better Auth 禁用插件 AST 静态守卫与 `cookieCache: false` 守卫 | 单提交 `revert` 恢复 | `yes` | `yes` | `7/8` | `3/8` | `0/0` | `S` | `HSG-01` | `序列化于 HSG-01` | `REL-HSG-01 plan child` | `HSG-01` | `N/A` |
| `HSG-07` | `implementation` | `@megaui/auth` 共享纯 Cookie 请求头消毒与禁止头判断工具 | 单提交 `revert` 恢复 | `yes` | `yes` | `4/8` | `1/8` | `1/2` | `M` | `HSG-06` | `序列化于 HSG-06` | `REL-HSG-01 plan child` | `HSG-01` | `N/A` |
| `HSG-02` | `implementation` | `/api/auth/get-session` 纯 Cookie 人类会话隔离 | 单提交 `revert` 恢复 | `yes` | `yes` | `7/8` | `4/8` | `1/1` | `M` | `HSG-07` | `序列化于 HSG-07` | `REL-HSG-01 plan child` | `N/A` | `N/A` |
| `HSG-03` | `implementation` | `enterprise-session` 非 Cookie 凭据头同口径隔离 | 单提交 `revert` 恢复 | `yes` | `yes` | `7/8` | `3/8` | `1/1` | `M` | `HSG-02` | `序列化于 HSG-02` | `REL-HSG-01 plan child` | `N/A` | `N/A` |
| `HSG-04` | `release` | `REL-HSG-01` 聚合验收与唯一双仓 `patch` 发布 | 仅前滚新版本（`immutable-release`） | `yes` | `yes` | `9/12` | `9/12` | `0/0` | `M` | `HSG-03` | `序列化于 HSG-03` | `REL-HSG-01 plan point` | `N/A` | `N/A` |
| `HSG-05` | `release` | 组外终态证据与状态收口（无版本） | 仅前滚修正记账（`forward-only`） | `yes` | `yes` | `12/12` | `4/12` | `0/0` | `S` | `HSG-04` | `序列化于 HSG-04` | `independent` | `N/A` | `N/A` |

#### Verification 判定口径

- **统一全局门不重复计门：** ER-04 / ER-06 / ER-13 全局强制门（`CMD-01` typecheck、`CMD-03` lint 含 `//#lint:deps`、`CMD-02` build、命中 `ER-13` 触发条件时的全量 `CMD-05`、适用 `scripts/check-*.sh`、`bash scripts/check-docs-links.sh`、`REL-HSG-01` 跨卡 G-12 记录链补记及 `HSG-04` 的 `../mega2` 本地三门 + 双 build）均为每张适用卡必须执行的统一全局门，全篇统一不重复计入各卡 G-03 `AC`/`VER` 计数；每张卡 `Acceptance criteria` 与 `Verification` 列表仅登记本卡特有的原子行为/发布判据与可逐条复制执行的聚焦验证门。
- 零命中守卫一律采用 `plan-template.md` `v1.0` 三分支 `rg` 模板区分 `0` / `1` / `>1`，且因 Libra 仓无 `.git`、`rg` 默认不应用 `.gitignore`，必须显式排除 `**/node_modules/**`、`**/.next/**`、`**/dist/**` 与 `**/*.tsbuildinfo`。
- 所有 Vitest 命令均带 `--reporter=verbose`；DB/契约套件均带 `CI=true`，禁止静默跳过。
- 新增测试文件均按 `DIR-06` 落位 `packages/auth/src/`、`apps/web/tests/unit/` 或 `tests/guards/` 并标注 `(new)`。

---

### Task HSG-01: 锁定 Better Auth 运行期纯人类插件白名单

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（`b1507afdf4b4` 已推 `main`、`ci.yml`/`quality` run `46855290333` `success`，随 `HSG-04` 双仓 `v0.45.2` 发布与 `HSG-05` 收口）

**Description:** 在 `packages/auth/src/human-session-guard.ts` 以无循环依赖的单源常量实现 Better Auth 运行期纯人类插件白名单校验 `assertHumanOnlyAuthPlugins`，接入 `createAuth()`（已按 G-09 拆出仓库静态守卫 `HSG-06` 与共享纯 Cookie 请求头工具 `HSG-07`）。

**Out of scope:**
- 仓库级 TypeScript AST 静态守卫与内联 `rg` 零命中门：已拆出至 `HSG-06`
- `@megaui/auth` 共享纯 Cookie 请求头工具导出：已拆出至 `HSG-07`
- `/api/auth/get-session` 与 `enterprise-session.ts` 接入：由 `HSG-02`、`HSG-03` 承接

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `createAuth()` 当前以命名导入引入 `admin`（`better-auth/plugins`），装配 4 个真实插件 ID：`megaui-feishu-login-operation-policy`、`megaui-identity-write-guard`、`admin`、`megaui-feishu-login` | `packages/auth/src/create-auth.ts:20,104,385-394`；`packages/auth/src/feishu-login/policy.ts:28,94`；`packages/auth/src/feishu-login/plugin.ts:50,146` |
| `packages/auth/src/create-auth.test.ts` 已存在；`feishu-login/{plugin,policy}.ts` 均不引用 `create-auth.ts`，`.dependency-cruiser.cjs:954` 强制拦截循环依赖 | `packages/auth/src/create-auth.test.ts`；`.dependency-cruiser.cjs:954` |

**Acceptance criteria:**

- [x] 启用 `feishuLogin` 时，真实调用 `createAuth()` 经 `assertHumanOnlyAuthPlugins` 校验装配出的实测插件 ID 集合严格等于 `{megaui-feishu-login-operation-policy, megaui-identity-write-guard, admin, megaui-feishu-login}`
- [x] 禁用 `feishuLogin` 时，真实调用 `createAuth()` 经 `assertHumanOnlyAuthPlugins` 校验装配出的实测插件 ID 集合严格等于 `{megaui-identity-write-guard, admin}`
- [x] `assertHumanOnlyAuthPlugins` 遇到白名单之外插件 ID 时抛出错误
- [x] `assertHumanOnlyAuthPlugins` 抛错前输出稳定告警键 `HUMAN_ONLY_AUTH_PLUGIN_VIOLATION`
- [x] `assertHumanOnlyAuthPlugins` 对相同违规签名在进程内去重输出告警
- [x] `IDENTITY_WRITE_GUARD_PLUGIN_ID = "megaui-identity-write-guard"` 定义于 `packages/auth/src/human-session-guard.ts`
- [x] `packages/auth/src/create-auth.ts` 直接从 `human-session-guard.ts` 引用 `IDENTITY_WRITE_GUARD_PLUGIN_ID`（包内无循环依赖由全局 `CMD-03` `//#lint:deps` 守卫）
- [x] `packages/auth/src/human-session-guard.ts` 的白名单复用 `feishu-login` 模块既有插件 ID 常量而非复制字面量
- [x] （ER-06 强制门，不计入 AC 上限）同步 `docs/implementation/feishu-login.md` 登记 Better Auth 运行期纯人类插件白名单不变式与违规 fail-closed 行为，并运行 `bash scripts/check-docs-links.sh` 退出码 0

**Verification:**

（ER-04 / ER-06 / ER-13 全局强制门按统一口径执行且不重复计入本卡 G-03 VER：`CMD-01` typecheck、`CMD-03` lint 含 `//#lint:deps`、`CMD-02` build、`bash scripts/check-docs-links.sh`。）

- [x] `pnpm vitest run packages/auth/src/human-session-guard.test.ts --reporter=verbose` (new)
- [x] `pnpm vitest run packages/auth/src/create-auth.test.ts --reporter=verbose`（扩展覆盖启用/禁用 `feishuLogin` 时真实 `createAuth()` 插件集合断言）

**Full-suite trigger:** `none`（仅改动 `packages/auth/src/`；`tests/guards/` 共享守卫与全量 `CMD-05` 触发由紧随的 `HSG-06` 执行）

**Dependencies:** `DEP-HSG-01`（Stage 0 双仓发版收口完成）、`DEP-HSG-02`（`DEFER-BRH-01` 需求冻结）

**Deliverables:** `N/A`

**Implementation write set:** `packages/auth/src/human-session-guard.ts`、`packages/auth/src/human-session-guard.test.ts`、`packages/auth/src/create-auth.ts`、`packages/auth/src/create-auth.test.ts`、`docs/implementation/feishu-login.md`、`docs/plan/plan-20261201-human-session-guard.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** `N/A`

**Files likely touched:** `packages/auth/src/human-session-guard.ts`, `packages/auth/src/create-auth.ts`, `packages/auth/src/human-session-guard.test.ts`, `packages/auth/src/create-auth.test.ts`, `docs/implementation/feishu-login.md`

**Docs and compatibility impact:** 同步 `docs/implementation/feishu-login.md`（补充 Better Auth 纯人类插件白名单、常量 ID 与运行期 fail-closed 行为）；兼容影响：现有合法 `createAuth` 配置行为零变化，非白名单配置改为运行期 fail-closed。

**Rollback mode:** `revert`

**Migration and rollback:** `Inherited`

**Security and privacy:** `Inherited`；违规告警键 `HUMAN_ONLY_AUTH_PLUGIN_VIOLATION` 仅打印违规插件 ID 并进程内按违规签名去重，零 secret。

**Performance budget:** `Inherited`

**Estimated scope:** `M`（1 个行为落点 `packages/auth/src/`；2 个生产文件 `human-session-guard.ts`、`create-auth.ts`；新增 `createAuth` 运行期插件校验拒绝行为，按 G-04 定级 `M`）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-HSG-01`

**C/D coverage from:** `HSG-04`

**Granularity:** `type=implementation; axis=Better Auth 运行期纯人类插件白名单; recovery=单提交 revert 恢复; complete=yes; self-contained=yes; AC=8/8; VER=2/8; landing=1; prod-files=2; scope=M; deps=DEP-HSG-01,DEP-HSG-02; writeset=no-overlap; release=REL-HSG-01 plan child; split-from=N/A（拆出 HSG-06、HSG-07）; exception=N/A`

---

### Task HSG-06: 新增 Better Auth 禁用插件 AST 静态守卫与 `cookieCache: false` 守卫（自 `HSG-01` 拆出）

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（`6c7f96124169` 已推 `main`、`ci.yml`/`quality` run `46862461443` `success`，随 `HSG-04` 双仓 `v0.45.2` 发布与 `HSG-05` 收口）

**Description:** 新增基于 TypeScript Compiler API（`ts.createSourceFile`）的仓库静态守卫 `tests/guards/human-session-plugins.test.ts` (new)，按 `ADR-HSG-01 §2` 扫描全仓 `packages/`、`apps/` 源码树与全部 13 个 `package.json` 拦截任何非 `admin` 原名导入的 Better Auth 插件引用、全部 `@better-auth/*` 包引用及 `cookieCache` 变更，并辅以两条在仓库根目录执行的内联固定串 `rg -F` 零命中验证命令（不新建独立脚本文件）。

**Out of scope:**
- 运行期插件白名单：已由 `HSG-01` 交付
- 共享纯 Cookie 请求头工具导出：由 `HSG-07` 承接
- 新建 `scripts/` 独立脚本文件：本卡不触及 `scripts/`

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `tests/guards/` 下现有 8 个仓库守卫测试，尚无 Better Auth 禁用插件与 `cookieCache` 守卫 | `tests/guards/`（核对日 `2026-12-01`） |
| 全仓共 13 个 `package.json`；实测 `packages/auth/src/create-auth.ts:20`（`import { admin } from "better-auth/plugins";`）为全仓唯一合法引用点；`apps/web/tsconfig.tsbuildinfo` 存在构建缓存须在静态扫描排除 | `packages/auth/src/create-auth.ts:20`；`apps/web/tsconfig.tsbuildinfo`（核对日 `2026-12-01`） |

**Acceptance criteria:**

（ER-04 / G-12 强制记录链，不计入 AC 上限：在本卡精确提交中同步补记 `HSG-01` 推送提交 SHA 与 `ci.yml` / `quality` `success` run ID 至本计划「实施证据汇总」与 `docs/plan/plan-status.md` 两处。）

- [x] `tests/guards/human-session-plugins.test.ts` (new) 按 `ADR-HSG-01 §2` 以 `ts.createSourceFile` 扫描全仓源码树（`.ts`/`.tsx`/`.mts`/`.cts`/`.js`/`.jsx`/`.mjs`/`.cjs`），拒绝除 `create-auth.ts` 原名 `admin` 命名导入之外的一切 `better-auth/plugins` 主路径引用
- [x] 该守卫测试在全仓源码树 AST 扫描中拒绝一切 `better-auth/plugins/*` 禁用子路径引用
- [x] 该守卫测试在全仓源码树 AST 扫描中拒绝一切 `@better-auth/*` 包引用
- [x] 该守卫测试扫描全仓全部 13 个 `package.json`（排除 `node_modules`/`.next`），拒绝任何 `@better-auth/*` 依赖声明
- [x] 该守卫测试内置负例自测套件（覆盖 `ADR-HSG-01 §2` 正负例规格表全部 11 项反例）全数拦截通过
- [x] 该守卫测试内置正例自测验证合法 `import { admin } from "better-auth/plugins"` 放行无误报
- [x] 该守卫测试断言 `packages/auth/src/create-auth.ts` 保持 `cookieCache.enabled: false`

**Verification:**

（ER-04 / ER-06 / ER-13 全局强制门按统一口径执行且不重复计入本卡 G-03 VER：`CMD-01` typecheck、`CMD-03` lint 含 `//#lint:deps`、`CMD-02` build、因命中 `T-4` 必跑的全量 `CMD-05` `CI=true DATABASE_URL="$PG_URL" pnpm vitest run --reporter=verbose` 与 `bash scripts/check-docs-links.sh`。）

- [x] `pnpm vitest run tests/guards/human-session-plugins.test.ts --reporter=verbose` (new)（含 `ADR-HSG-01 §2` 全量 11 项反例 + 1 项正例自测与全仓源码/13 个 `package.json` 实扫）
- [x] 仓库根目录内联固定串 `rg -F` 零命中门（除 `packages/auth/src/create-auth.ts` 外全仓零 `better-auth/plugins` 与 `@better-auth/` 命中，含 `.mts`/`.cts`/`.jsx` 并排除 `*.tsbuildinfo`）：
  ```bash
  # 在 megaui 仓库根目录执行
  if rg -n -F -g '*.ts' -g '*.tsx' -g '*.mts' -g '*.cts' -g '*.js' -g '*.jsx' -g '*.mjs' -g '*.cjs' -g 'package.json' \
    -g '!**/node_modules/**' -g '!**/.next/**' -g '!**/dist/**' -g '!**/*.tsbuildinfo' \
    -g '!**/*.test.*' -g '!**/*.spec.*' -g '!packages/auth/src/create-auth.ts' \
    -e 'better-auth/plugins' -e '@better-auth/' packages apps package.json; then
    echo "FAIL: forbidden Better Auth reference outside create-auth.ts"; exit 1
  else
    rc=$?
    if [ "$rc" -ne 1 ]; then echo "ERROR: rg failed with exit $rc"; exit "$rc"; fi
    echo "OK: zero hits outside create-auth.ts"
  fi
  ```
- [x] 仓库根目录内联固定串 `rg -F` 零命中门（`packages/auth/src/create-auth.ts` 零 `better-auth/plugins/` 子路径与 `@better-auth/` 命中）：
  ```bash
  # 在 megaui 仓库根目录执行
  if rg -n -F -e 'better-auth/plugins/' -e '@better-auth/' packages/auth/src/create-auth.ts; then
    echo "FAIL: forbidden Better Auth subpath or standalone package in create-auth.ts"; exit 1
  else
    rc=$?
    if [ "$rc" -ne 1 ]; then echo "ERROR: rg failed with exit $rc"; exit "$rc"; fi
    echo "OK: zero forbidden hits in create-auth.ts"
  fi
  ```

**Full-suite trigger:** `T-4: 新增 tests/guards/human-session-plugins.test.ts 共享守卫基建，按 ER-13 推送前必须运行全量 CMD-05`

**Dependencies:** `HSG-01`

**Deliverables:** `N/A`

**Implementation write set:** `tests/guards/human-session-plugins.test.ts`、`docs/plan/plan-20261201-human-session-guard.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** `N/A`

**Files likely touched:** `tests/guards/human-session-plugins.test.ts`

**Docs and compatibility impact:** `N/A`（纯仓库测试守卫，无生产代码、公开接口或用户文档变化；实现文档已在 `HSG-01` 同步）。

**Rollback mode:** `revert`

**Migration and rollback:** `Inherited`

**Security and privacy:** `Inherited`；AST 守卫在 CI 与本地 `CMD-05` 阶段阻断一切语法变体的非人类 Better Auth 插件引入。

**Performance budget:** `N/A`（仅测试/CI 守卫，无运行期开销）

**Estimated scope:** `S`（按 G-04 不计测试文件：0 个生产落点、0 个生产文件，无 schema/协议/公开接口变更，定级 `S`）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-HSG-01`

**C/D coverage from:** `HSG-04`

**Granularity:** `type=implementation; axis=Better Auth 禁用插件 AST 静态守卫与 cookieCache: false 守卫; recovery=单提交 revert 恢复; complete=yes; self-contained=yes; AC=7/8; VER=3/8; landing=0; prod-files=0; scope=S; deps=HSG-01; writeset=序列化于 HSG-01; release=REL-HSG-01 plan child; split-from=HSG-01; exception=N/A`

---

### Task HSG-07: 导出 `@megaui/auth` 共享纯 Cookie 请求头消毒与禁止头判断工具（自 `HSG-01` 拆出）

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（`6489aab31cd6` 已推 `main`、`ci.yml`/`quality` run `46869079068` `success`，随 `HSG-04` 双仓 `v0.45.2` 发布与 `HSG-05` 收口）

**Description:** 在 `packages/auth/src/human-session-guard.ts` 实现并经 `packages/auth/src/index.ts` 公开导出 `extractHumanCookieOnlyHeaders` 与 `hasForbiddenNonHumanAuthHeader`，作为 `apps/web` 两处会话入口的单一权威头过滤契约（`GC-02`）。

**Out of scope:**
- `/api/auth/get-session` 路由接入：由 `HSG-02` 承接
- `enterprise-session.ts` 接入：由 `HSG-03` 承接

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `packages/auth/src/index.ts` 当前尚未导出纯 Cookie 请求头消毒与非人类凭据头拒绝函数 | `packages/auth/src/index.ts:1-52` |

**Acceptance criteria:**

（ER-04 / G-12 强制记录链，不计入 AC 上限：在本卡精确提交中同步补记 `HSG-06` 推送提交 SHA 与 `ci.yml` / `quality` `success` run ID 至本计划「实施证据汇总」与 `docs/plan/plan-status.md` 两处。）

- [x] `packages/auth/src/index.ts` 公开导出的 `extractHumanCookieOnlyHeaders(headers)` 返回仅保留 `cookie` 头的新 `Headers` 实例（移除全部非 Cookie 请求头）
- [x] `packages/auth/src/index.ts` 公开导出的 `hasForbiddenNonHumanAuthHeader(headers)` 对 5 类禁止头（`authorization`、`proxy-authorization`、`x-api-key`、`x-mega-grant-id`、`x-mega-service-assertion`，大小写不敏感）返回 `true`
- [x] `hasForbiddenNonHumanAuthHeader(headers)` 对纯 `Cookie` 请求返回 `false`
- [x] `hasForbiddenNonHumanAuthHeader(headers)` 对无认证头请求返回 `false`

**Verification:**

（ER-04 / ER-06 / ER-13 全局强制门按统一口径执行且不重复计入本卡 G-03 VER：`CMD-01` typecheck、`CMD-03` lint 含 `//#lint:deps`、`CMD-02` build、`bash scripts/check-docs-links.sh`。）

- [x] `pnpm vitest run packages/auth/src/human-session-headers.test.ts --reporter=verbose` (new)

**Full-suite trigger:** `none`（仅改动 `packages/auth/src/` 新增纯函数导出，未命中 `T-1..T-4`）

**Dependencies:** `HSG-06`

**Deliverables:** `N/A`

**Implementation write set:** `packages/auth/src/human-session-guard.ts`、`packages/auth/src/human-session-headers.test.ts`、`packages/auth/src/index.ts`、`docs/plan/plan-20261201-human-session-guard.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** `N/A`

**Files likely touched:** `packages/auth/src/human-session-guard.ts`, `packages/auth/src/index.ts`, `packages/auth/src/human-session-headers.test.ts`

**Docs and compatibility impact:** `N/A`（向后兼容的包内新增公开纯函数导出；面向运行时契约的文档更新随实际接入路由的 `HSG-02` 与 `HSG-03` 同步）。

**Rollback mode:** `revert`

**Migration and rollback:** `Inherited`

**Security and privacy:** `Inherited`；纯函数处理请求头，不输出任何头值到日志。

**Performance budget:** `Inherited`

**Estimated scope:** `M`（1 个行为落点 `packages/auth/src/`；2 个生产文件 `human-session-guard.ts`、`index.ts`；新增 `@megaui/auth` 公开导出，按 G-04 定级 `M`）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-HSG-01`

**C/D coverage from:** `HSG-04`

**Granularity:** `type=implementation; axis=@megaui/auth 共享纯 Cookie 请求头消毒与禁止头判断工具; recovery=单提交 revert 恢复; complete=yes; self-contained=yes; AC=4/8; VER=1/8; landing=1; prod-files=2; scope=M; deps=HSG-06; writeset=序列化于 HSG-06; release=REL-HSG-01 plan child; split-from=HSG-01; exception=N/A`

---

### Task HSG-02: 收紧 `/api/auth/get-session` 仅接受纯 Cookie 人类会话并增加模拟态纵深防御

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（`2b7545c33be2` 已推 `main`、`ci.yml`/`quality` run `46881745506` `success`，随 `HSG-04` 双仓 `v0.45.2` 发布与 `HSG-05` 收口）

**Description:** 将 `apps/web/lib/mega2-session.ts` 接入 `HSG-07` 导出的头拒绝与消毒契约（`apps/web/app/api/auth/[...all]/route.ts:27-39` 已将 `GET`/`POST /api/auth/get-session` 转发至 `getMega2SessionResponse`，本卡无需修改该路由生产代码），短路拒绝混合凭据与缺 `Cookie` 请求，并在 `readRawSession` 增加 `impersonatedBy` 纵深防御校验。

**Out of scope:**
- 修改 `apps/web/app/api/auth/[...all]/route.ts` 生产代码（已直接转发 `GET`/`POST /api/auth/get-session` 至 `getMega2SessionResponse`，本卡通过新建路由级单测验证）
- `enterprise-session.ts` 改造与页面/BFF 回归：由 `HSG-03` 承接
- `docs/configuration.md` 反向代理剥离 `Authorization` 运维说明：由 `HSG-03` 承接（在 `HSG-04` 发布前完成）
- 飞书登录主流程、`banned === true` 既有拒绝逻辑与 `feishuPrincipalIsFree` 冲突检测语义：保持既有行为不变（由既有单测与全局 `CMD-05` 覆盖回归）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `GET`/`POST /api/auth/get-session` 已直接调用 `getMega2SessionResponse(request)`；`createMega2SessionResponseHandler` 透传原始 `request.headers` | `apps/web/app/api/auth/[...all]/route.ts:27-39`；`apps/web/lib/mega2-session.ts:187-215` |
| `readRawSession` 仅检查 `banned === true`（`impersonatedBy` 当前仅靠前置 `resolveActor` 拦截） | `apps/web/lib/mega2-session.ts:128-146`；`apps/web/lib/enterprise-session.ts:191` |
| 真实既有单测与 `/api/auth/get-session` 契约落点：`mega2-session.test.ts`、`mega2-feishu-session.spec.ts`、`legacy-routes.spec.ts:56-59` | `apps/web/tests/unit/mega2-session.test.ts`；`apps/web/tests/contract/{mega2-feishu-session,legacy-routes}.spec.ts` |

**Acceptance criteria:**

（ER-04 / G-12 强制记录链，不计入 AC 上限：在本卡精确提交中同步补记 `HSG-07` 推送提交 SHA 与 `ci.yml` / `quality` `success` run ID 至本计划「实施证据汇总」与 `docs/plan/plan-status.md` 两处。）

- [x] `getMega2SessionResponse` 在 `hasForbiddenNonHumanAuthHeader(request.headers)` 为 `true`（含有效 `Cookie` 混合请求）时按 `ADR-HSG-02` 短路拒绝契约返回无会话响应
- [x] `getMega2SessionResponse` 在请求缺少非空 `Cookie` 头时按 `ADR-HSG-02` 短路拒绝契约返回无会话响应
- [x] `createMega2SessionResponseHandler` 仅向 `dependencies.resolveActor` 传递 `extractHumanCookieOnlyHeaders(request.headers)` 消毒后的纯 Cookie 请求头
- [x] `createMega2SessionResponseHandler` 仅向 `dependencies.readSession` 传递 `extractHumanCookieOnlyHeaders(request.headers)` 消毒后的纯 Cookie 请求头
- [x] `readRawSession` 在 `result.session.impersonatedBy` 非空时返回 `null`
- [x] 飞书纯 Cookie 会话契约 `mega2-feishu-session.spec.ts` 保持零回归
- [x] 本地邮箱密码登录纯 Cookie `/api/auth/get-session` 契约 `legacy-routes.spec.ts` 保持零回归
- [x] （ER-06 强制门，不计入 AC 上限）同步 `docs/implementation/feishu-login.md` 更新 `/api/auth/get-session` 拒绝非人类凭据头（含混合凭据有意收紧说明）、缺 `Cookie` 与 `impersonatedBy` 纵深防御契约，并运行 `bash scripts/check-docs-links.sh` 退出码 0

**Verification:**

（ER-04 / ER-06 / ER-13 全局强制门按统一口径执行且不重复计入本卡 G-03 VER：`CMD-01` typecheck、`CMD-03` lint 含 `//#lint:deps`、`CMD-02` build、`bash scripts/check-docs-links.sh`；其它契约如 `feishu-login-session.spec.ts` 与 `legacy-auth-admin-closed.spec.ts` 随 `HSG-03`/`HSG-04` 全量 `CMD-05` 覆盖。）

- [x] `pnpm vitest run apps/web/tests/unit/mega2-session.test.ts --reporter=verbose`（扩展覆盖 5 类禁止头 + 有效 Cookie 混合、缺 Cookie、`impersonatedBy` 纵深防御与纯 Cookie 头透传）
- [x] `pnpm vitest run apps/web/tests/unit/auth-route-get-session.test.ts --reporter=verbose` (new)（经真实 `apps/web/app/api/auth/[...all]/route.ts` 覆盖 `GET`/`POST /api/auth/get-session` 路由短路行为与零敏感头日志）
- [x] `CI=true DATABASE_URL="$PG_URL" pnpm vitest run apps/web/tests/contract/mega2-feishu-session.spec.ts --reporter=verbose`
- [x] `CI=true DATABASE_URL="$PG_URL" pnpm vitest run apps/web/tests/contract/legacy-routes.spec.ts --reporter=verbose`

**Full-suite trigger:** `none`（仅改动 `apps/web/lib/mega2-session.ts`，未命中 `T-1..T-4`；全量收口在 `HSG-03`/`HSG-04` 执行）

**Dependencies:** `HSG-07`（消费 `@megaui/auth` 导出的 `extractHumanCookieOnlyHeaders` 与 `hasForbiddenNonHumanAuthHeader`）

**Deliverables:** `N/A`

**Implementation write set:** `apps/web/lib/mega2-session.ts`、`apps/web/tests/unit/mega2-session.test.ts`、`apps/web/tests/unit/auth-route-get-session.test.ts`、`apps/web/tests/contract/mega2-feishu-session.spec.ts`、`docs/implementation/feishu-login.md`、`docs/plan/plan-20261201-human-session-guard.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** `N/A`

**Files likely touched:** `apps/web/lib/mega2-session.ts`, `apps/web/tests/unit/mega2-session.test.ts`, `apps/web/tests/unit/auth-route-get-session.test.ts`, `apps/web/tests/contract/mega2-feishu-session.spec.ts`, `docs/implementation/feishu-login.md`

**Docs and compatibility impact:** 同步 `docs/implementation/feishu-login.md`；`docs/configuration.md` 中反向代理剥离 `Authorization` 运维要求安排于下一张卡 `HSG-03` 同步（`REL-HSG-01` 于 `HSG-04` 发布前完结）。兼容影响：已核验的飞书/本地纯 Cookie 路径与 `../mega2` `website_session_store` 仅发 `Cookie` 反查零回归；混合凭据有意收紧纳入 `HSG-04` 兼容审计。

**Rollback mode:** `revert`

**Migration and rollback:** `Inherited`

**Security and privacy:** `Inherited`；短路拒绝不触碰数据库、不记录请求头敏感值（由单元测试断言日志零明文头）。

**Performance budget:** `Inherited`

**Estimated scope:** `M`（1 个行为落点 `apps/web/lib/`；1 个生产文件 `mega2-session.ts`；含公开 `/api/auth/get-session` 混合凭据收紧变化，按 G-04 定级 `M`）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-HSG-01`

**C/D coverage from:** `HSG-04`

**Granularity:** `type=implementation; axis=/api/auth/get-session 纯 Cookie 人类会话隔离; recovery=单提交 revert 恢复; complete=yes; self-contained=yes; AC=7/8; VER=4/8; landing=1; prod-files=1; scope=M; deps=HSG-07; writeset=序列化于 HSG-07; release=REL-HSG-01 plan child; split-from=N/A; exception=N/A`

---

### Task HSG-03: 统一 `enterprise-session` 非 Cookie 凭据头拒绝口径并补齐页面与 BFF 回归

**Task type:** `implementation`

**Lifecycle / Acceptance:** `done` / `complete`（`84db2f422e37` 已推 `main`、`ci.yml`/`quality` run `46888890535` `success`，随 `HSG-04` 双仓 `v0.45.2` 发布与 `HSG-05` 收口）

**Description:** 将 `apps/web/lib/enterprise-session.ts`（`describeWebAccess` 与 `readSessionSnapshot`）接入与 `/api/auth/get-session` 完全一致的头拒绝与消毒契约，并通过分层单测验证 middleware 保护页面/非公开 API 与 `/api/mega/**` 路由层对混合禁止头的统一拒绝。

**Out of scope:**
- 修改 `apps/web/middlewares/auth.ts` 或 `apps/web/app/api/mega/[...segments]/route.ts` 生产代码（两者已委托 `enterprise-session.ts`，其中 `/system-admin/me` 经 `gate.ts:49-53` 调 `describeWebAccess`）
- 实现 `/api/mega/bot/v1/**` 专用 Bot 鉴权与 JSON 错误契约：由 Plan B `BOT-07` 交付（`DEP-HSG-03`）

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `enterprise-session.ts` 的 `readSessionSnapshot` 透传原始 `headers` 给 `auth.api.getSession`（该文件判定 `authenticated`/`anonymous`/`impersonated`/`unavailable`，不含 `banned` 逻辑） | `apps/web/lib/enterprise-session.ts:154-206` |
| `middlewares/auth.ts` 对未登录页面 `/en/workspace` 返 `302`、非公开 API `/api/notifications` 返 `401`、`/api/mega` 公开放行；既有 `auth-middleware-feishu.test.ts:107-115` 已含纯 Cookie 放行对照 | `apps/web/middlewares/auth.ts:50-55,172-202`；`apps/web/tests/unit/auth-middleware-feishu.test.ts:107-115` |
| `/api/mega/[...segments]/route.ts:39-43` 调用 `resolveWebActor(request.headers)` 返回 `401`；既有 `route.test.ts:8-10` mock 了 `resolveWebActor`，故须新建不 mock `enterprise-session` 的单元回归 | `apps/web/app/api/mega/[...segments]/route.ts:34-44`；`apps/web/app/api/mega/[...segments]/route.test.ts:8-10` |

**Acceptance criteria:**

（ER-04 / G-12 强制记录链，不计入 AC 上限：在本卡精确提交中同步补记 `HSG-02` 推送提交 SHA `2b7545c33be26d96ec7bb831f3785d80d5ceb8cf` 与 `ci.yml` / `quality` `success` run ID `46881745506` 至本计划「实施证据汇总」与 `docs/plan/plan-status.md` 两处。）

- [x] `describeWebAccess(headers)` 在 `hasForbiddenNonHumanAuthHeader(headers)` 为 `true`（含有效 `Cookie` 混合请求）时短路返回 `{ status: "anonymous" }`
- [x] `readSessionSnapshot(auth, headers)` 在调用 `auth.api.getSession` 前使用 `extractHumanCookieOnlyHeaders(headers)` 过滤为纯 Cookie 请求头
- [x] 受保护页面 `/en/workspace` 经 `middlewares/auth.ts` 在混合禁止头下返回既定 `302`
- [x] 受保护非公开 API `/api/notifications` 经 `middlewares/auth.ts` 在混合禁止头下返回既定 `401`
- [x] 普通 BFF 路由 `GET /api/mega/cls`（不 mock `enterprise-session`，经真实 `resolveWebActor` → `describeWebAccess`）在混合禁止头下返回既定 `401`
- [x] 特例 BFF 路由 `GET /api/mega/system-admin/me`（不 mock `enterprise-session`，经真实 `gate.ts:49-53` → `describeWebAccess`）在有效 `Cookie` 加禁止头混合请求下返回既定 `401`
- [x] 普通 BFF 路由 `GET /api/mega/cls`（同夹具，mock `@/lib/auth` 的 `getAuth` 并经 `vi.importActual` 局部替换 `@/lib/adapter/dispatch` 的 `dispatchMegaRequest`）在纯有效 `Cookie` 对照下返回 `200`
- [x] （ER-06 强制门，不计入 AC 上限）同步 `docs/configuration.md` 登记全站人类会话纯 Cookie 边界与反向代理不得向认证/工作区路由注入 `Authorization` 头的运维要求，并运行 `bash scripts/check-docs-links.sh` 退出码 0

**Verification:**

（ER-04 / ER-06 / ER-13 全局强制门按统一口径执行且不重复计入本卡 G-03 VER：`CMD-01` typecheck、`CMD-03` lint 含 `//#lint:deps`、`CMD-02` build、因 `T-5` 必跑的全量 `CMD-05` `CI=true DATABASE_URL="$PG_URL" pnpm vitest run --reporter=verbose`（覆盖既有纯 Cookie 放行断言全绿）与 `bash scripts/check-docs-links.sh`。）

- [x] `pnpm vitest run apps/web/tests/unit/enterprise-session.test.ts --reporter=verbose` (new)（覆盖 5 类混合禁止头短路与 `readSessionSnapshot` 纯 Cookie 过滤）
- [x] `pnpm vitest run apps/web/tests/unit/auth-middleware-feishu.test.ts --reporter=verbose`（扩展覆盖 `/en/workspace` 混合头 `302` 与 `/api/notifications` 混合头 `401`）
- [x] `pnpm vitest run apps/web/tests/unit/mega-bff-session-guard.test.ts --reporter=verbose` (new)（参照 `auth-middleware-feishu.test.ts:18-27` mock `@/lib/auth` 的 `getAuth`、参照 `route.test.ts:12-20` 以 `vi.importActual<typeof import("@/lib/adapter/dispatch")>` 局部替换 `dispatchMegaRequest`，保持 `@/lib/enterprise-session` 与 `@/lib/system-admin/gate` 真实实现，验证 `GET /api/mega/cls` 混合头 `401`、`GET /api/mega/system-admin/me` 混合头 `401` 与 `GET /api/mega/cls` 纯 Cookie 对照 `200`）

**Full-suite trigger:** `T-5: describeWebAccess 在全仓约 25 处页面/BFF 调用，本卡显式要求推送前运行全量 CMD-05`

**Dependencies:** `HSG-02`

**Deliverables:** `N/A`

**Implementation write set:** `apps/web/lib/enterprise-session.ts`、`apps/web/tests/unit/enterprise-session.test.ts`、`apps/web/tests/unit/auth-middleware-feishu.test.ts`、`apps/web/tests/unit/mega-bff-session-guard.test.ts`、`tests/guards/enterprise-removed.test.ts`（ER-03 同轴测试守卫放行现存 `enterprise-session.test.ts`）、`docs/configuration.md`、`docs/plan/plan-20261201-human-session-guard.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** `N/A`

**Files likely touched:** `apps/web/lib/enterprise-session.ts`, `apps/web/tests/unit/enterprise-session.test.ts`, `apps/web/tests/unit/auth-middleware-feishu.test.ts`, `apps/web/tests/unit/mega-bff-session-guard.test.ts`, `docs/configuration.md`

**Docs and compatibility impact:** 同步 `docs/configuration.md`（新增「人类会话纯 Cookie 隔离与反向代理要求」小节）；兼容影响：纯 Cookie 人类页面、受保护非公开 API 与 `/api/mega/**` BFF 零回归；对混合禁止头的有意收紧与 `HSG-02` 一致。

**Rollback mode:** `revert`

**Migration and rollback:** `Inherited`

**Security and privacy:** `Inherited`

**Performance budget:** `Inherited`

**Estimated scope:** `M`（1 个行为落点 `apps/web/lib/`；1 个生产文件 `enterprise-session.ts`；含公开 Web/BFF 混合凭据收紧行为变化，按 G-04 定级 `M`）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-HSG-01`

**C/D coverage from:** `HSG-04`

**Granularity:** `type=implementation; axis=enterprise-session 非 Cookie 凭据头同口径隔离; recovery=单提交 revert 恢复; complete=yes; self-contained=yes; AC=7/8; VER=3/8; landing=1; prod-files=1; scope=M; deps=HSG-02; writeset=序列化于 HSG-02; release=REL-HSG-01 plan child; split-from=N/A; exception=N/A`

---

### Task HSG-04: `REL-HSG-01` 聚合验收与双仓同版本 `patch` 发布

**Task type:** `release`

**Lifecycle / Acceptance:** `done` / `complete`（双仓 `v0.45.2` 发布、两步远端解引用、双仓人工 Release 与两仓 `docker.yml` `46966543354` / `46966515526` 全绿）

**Description:** 在最终候选树上补记 `HSG-03` 推送结果、完成兼容性审计与全量收口验收，并严格按 `AGENTS.md` 双仓同版本发布门完成唯一一次 `patch` 发布、两仓本地预检与远端两步解引用核验标注 tag、两仓人工 GitHub Release 及两仓 `docker.yml` 远端 D 门验证。

**Out of scope:**
- 不引入任何新产品代码逻辑（仅版本面与发布记账）
- 登记两仓 `docker.yml` 远端 D 绿灯后的最终计划收口：由组外终态卡 `HSG-05` 承接

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `megaui` 无独立产品版本面，唯一版本权威源为 `../mega2/Cargo.toml` 的 `[package].version` | `AGENTS.md:38-44`；`../mega2/Cargo.toml` |
| `AGENTS.md:43` 强制推送任何 tag 前先在两仓本地解引用核对标注 tag 指向已绿灯 HEAD，推送后再核对远端目标提交 SHA；标注 tag 在 GitHub API 须经 `git/ref/tags/v<version>` → `git/tags/<tag_sha>` 两步解引用 | `AGENTS.md:43`；`.github/workflows/docker.yml` |

**Acceptance criteria:**

（按 [`plan-template.md`](plan-template.md) `v1.0` `G-03`（`:213,261-276,383,402`），ER-04 / G-12 强制记录链与通用双仓发布流程为全局强制门、不重复计入本卡 G-03 AC 上限，须严格按以下顺序执行并登记「实施证据汇总」：① G-12 记录链：在本卡 `megaui` 精确提交中同步补记 `HSG-03` 推送提交 SHA `84db2f422e378442e71ffc346c273d22c59c66e6` 与 `ci.yml` / `quality` `success` run ID `46888890535` 至本计划「实施证据汇总」与 `docs/plan/plan-status.md` 两处；② 在 `megaui` 最终候选记账树上全绿执行 `CMD-01`/`CMD-03`/`CMD-02`/`CMD-05` + 全部 `scripts/check-*.sh` + `check-docs-links.sh` → ER-05 `PASS` → ER-07 签名提交推送 `origin/main` → 等待 `ci.yml`/`quality` 为 `success` 并冻结其绿灯 HEAD SHA 为 `MEGAUI_VERIFIED_SHA`；③ 进入 `../mega2` 先递增 `Cargo.toml` `[package].version`（`patch + 1`，`0.45.1 → 0.45.2`）并由 Cargo 工具链刷新 `Cargo.lock`（无手改），再在**bump 后最终待提交树**上全绿执行本地三门 `fmt`/`clippy`/`test` 与双 build → ER-07 签名提交推送 `origin/main` → 等待 `repository-gates.yml`/`linux` 为 `success` 并冻结其绿灯 HEAD SHA 为 `MEGA2_VERIFIED_SHA`；④ 推送任何 tag 前按下方 ER-04 命令依次执行：先对两仓全数核验仓库读权限 → 再对两仓全数核验远端 `git/ref/tags/v<version>` 返回 `HTTP 404` → 在两仓已绿灯 `main` HEAD 上分别创建本地标注 tag `v<version>` → 执行两仓 Libra 本地 `rev-parse` peel 核对且断言严格等于各自已冻结的 `MEGAUI_VERIFIED_SHA` / `MEGA2_VERIFIED_SHA`。为保守保留最终发布关键证据点，本卡仍将聚合守卫、兼容审计、推后两步远端解引用、两仓人工 Release 与两仓 `docker.yml` 远端 D 显式计入下方 9 条单仓单谓词 AC，Release note 评审要求归 ER-04 ⑨ / ER-05 全局门：）

- [x] 最终候选树上 `tests/guards/human-session-plugins.test.ts` AST 守卫聚合核验通过
- [x] 最终候选树上 `/api/auth/get-session` 契约套件 `mega2-feishu-session.spec.ts` 聚合核验通过
- [x] 书面兼容性审计确认已核验纯 Cookie 路径与混合凭据收紧在当前部署下适用 `patch` 版本增量（若判定需 `minor` 则阻断 G-12 先取得新版本决策）
- [x] `gitmono-dev/megaui` 推送 `v<version>` 后，经两步 `gh api` 解引用（`git/ref/tags/v<version>` → `git/tags/<tag_sha>`）严格等于 `MEGAUI_VERIFIED_SHA`（不一致立即取消两仓 `docker.yml`、禁建 Release 并前滚）
- [x] `gitmono-dev/mega2` 推送 `v<version>` 后，经两步 `gh api` 解引用（`git/ref/tags/v<version>` → `git/tags/<tag_sha>`）严格等于 `MEGA2_VERIFIED_SHA`（不一致立即取消两仓 `docker.yml`、禁建 Release 并前滚）
- [x] `gitmono-dev/megaui` 已创建 `v<version>` 标准 GitHub Release（note 为人工撰写，禁用 `--generate-notes`）
- [x] `gitmono-dev/mega2` 已创建 `v<version>` 标准 GitHub Release（note 为人工撰写，禁用 `--generate-notes`）
- [x] `gitmono-dev/megaui` `.github/workflows/docker.yml`（`release-gate`、`build` amd64/arm64、`docker`）在 `v<version>` 全为 `success`（先推一方 `release-gate` 仅因对端 tag 未到失败时于对端推完后重跑；不可延期）
- [x] `gitmono-dev/mega2` `.github/workflows/docker.yml`（`release-gate`、`build` amd64/arm64、`docker`）在 `v<version>` 全为 `success`（不可延期）

**Verification:**

（ER-04 / ER-06 / ER-13 全局强制门按统一口径执行且不重复计入本卡 G-03 VER：`CMD-01`/`CMD-03`/`CMD-02`/`CMD-05` 全量、全部 `scripts/check-*.sh`、`bash scripts/check-docs-links.sh`、`../mega2` bump 后最终待提交树本地三门 + 双 build，以及下方 ER-04 Step ⑧ 推前分步两仓读权限校验 → 两仓远端 `HTTP 404` 核验 → 创建两仓本地标注 tag → 两仓 Libra 本地标注 tag peel 对照已冻结绿灯 SHA 预检命令，执行结果均写入「实施证据汇总」：
```bash
set -euo pipefail
# 执行前赋值本次发布版本号与两仓远端质量门实际绿灯提交 SHA
# VERSION="0.45.x" MEGAUI_VERIFIED_SHA="<quality_head_sha>" MEGA2_VERIFIED_SHA="<linux_head_sha>"

# ER-04 Step ⑧-1a 先对两仓全数独立核验仓库读权限
for repo in gitmono-dev/megaui gitmono-dev/mega2; do
  [ "$(gh api "repos/${repo}" --jq '.full_name')" = "${repo}" ] || { echo "ERROR: cannot access ${repo}"; exit 1; }
done
# ER-04 Step ⑧-1b 再对两仓全数核验远端不存在同名 tag（防止无权 404 或网络错误误判）
for repo in gitmono-dev/megaui gitmono-dev/mega2; do
  out="$(gh api -i "repos/${repo}/git/ref/tags/v${VERSION}" 2>&1 || true)"
  code="$(printf '%s\n' "$out" | awk '/^HTTP\//{print $2; exit}')"
  [ "$code" = "404" ] || { echo "FAIL/ERROR (${repo}): expected HTTP 404, got '${code:-network/auth error}'"; exit 1; }
done
# ER-04 Step ⑧-2 在两仓已绿灯 main HEAD 创建本地标注 tag，并断言 Libra 本地 peel 严格等于已核验绿灯 SHA
for pair in ".:${MEGAUI_VERIFIED_SHA}" "../mega2:${MEGA2_VERIFIED_SHA}"; do
  dir="${pair%%:*}"; expected_sha="${pair#*:}"
  head_sha="$(cd "$dir" && libra rev-parse --verify HEAD)"
  [ "$head_sha" = "$expected_sha" ] || { echo "FAIL ($dir): local HEAD != verified CI SHA"; exit 1; }
  (cd "$dir" && libra tag -a "v${VERSION}" -m "Release v${VERSION}")
  tag_obj="$(cd "$dir" && libra rev-parse --verify "refs/tags/v${VERSION}")"
  peeled="$(cd "$dir" && libra rev-parse --verify "refs/tags/v${VERSION}^{commit}")"
  [ "$tag_obj" != "$peeled" ] && [ "$peeled" = "$expected_sha" ] || { echo "FAIL ($dir): annotated tag peel mismatch"; exit 1; }
done
```
以下登记本卡特有的 9 项单仓单门 VER：）

- [x] `pnpm vitest run tests/guards/human-session-plugins.test.ts --reporter=verbose`（最终树 AST 静态守卫聚合核验）
- [x] `CI=true DATABASE_URL="$PG_URL" pnpm vitest run apps/web/tests/contract/mega2-feishu-session.spec.ts --reporter=verbose`（最终树 `get-session` 契约聚合核验）
- [x] 书面兼容性审计记录（逐项核验飞书/本地纯 Cookie 登录、`mega2` 反查与混合凭据收紧部署影响，给出 `patch` 判定结论）
- [x] `gitmono-dev/megaui` 远端标注 tag 两步解引用核对命令与结果（`tag_sha=$(gh api repos/gitmono-dev/megaui/git/ref/tags/v<version> --jq '.object.sha') && gh api repos/gitmono-dev/megaui/git/tags/$tag_sha --jq '.object.sha'` 严格等于 `megaui` 已核验 HEAD）
- [x] `gitmono-dev/mega2` 远端标注 tag 两步解引用核对命令与结果（`tag_sha=$(gh api repos/gitmono-dev/mega2/git/ref/tags/v<version> --jq '.object.sha') && gh api repos/gitmono-dev/mega2/git/tags/$tag_sha --jq '.object.sha'` 严格等于 `mega2` 已核验 HEAD）
- [x] `gitmono-dev/megaui` 人工 GitHub Release `v<version>` URL 核对记录（确认人工撰写且非 `--generate-notes`）
- [x] `gitmono-dev/mega2` 人工 GitHub Release `v<version>` URL 核对记录（确认人工撰写且非 `--generate-notes`）
- [x] `gitmono-dev/megaui` `.github/workflows/docker.yml`（`release-gate`、`build` amd64/arm64、`docker`）`success` run ID 核对记录（含必要重跑记录；不可延期）
- [x] `gitmono-dev/mega2` `.github/workflows/docker.yml`（`release-gate`、`build` amd64/arm64、`docker`）`success` run ID 核对记录（含必要重跑记录；不可延期）

**Full-suite trigger:** `T-2: Task type = release 且为 REL-HSG-01 唯一发布点，无条件执行全量 CMD-05`

**Dependencies:** `HSG-03`（消费 5 张实现/守卫成员卡全部已推送且 `quality` 为 `success` 的最终树）

**Deliverables:** `N/A`（双仓版本发布与两仓人工 GitHub Release）

**Implementation write set:** `docs/plan/plan-20261201-human-session-guard.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** `../mega2/Cargo.toml`（`version` 一处）、`../mega2/Cargo.lock`（工具链刷新）

**Files likely touched:** `docs/plan/plan-20261201-human-session-guard.md`, `docs/plan/plan-status.md`, `docs/plan/README.md`, `../mega2/Cargo.toml`, `../mega2/Cargo.lock`

**Docs and compatibility impact:** `N/A`（全部实现与实现文档同步已在代码卡交付；本卡仅撰写两仓人工 GitHub Release note 与更新计划状态索引）。

**Rollback mode:** `immutable-release`

**Migration and rollback:** 已推送 tag / GitHub Release / Docker 镜像不可撤回；如发布后发现缺陷，按 ER-10 前滚新 `patch` 版本修复；降级指引为回切上一已发布 `v<prev>` 镜像标签（无 DB 迁移）。

**Security and privacy:** `Inherited`

**Performance budget:** `N/A`

**Estimated scope:** `M`（0 生产代码改动；跨双仓协调版本发布、两步解引用核验、人工 Release 与两仓 `docker.yml` 远端门）

**Version increment:** `patch`

**Release boundary:** `plan release point of REL-HSG-01`

**C/D coverage from:** `self`

**Granularity:** `type=release; axis=REL-HSG-01 聚合验收与唯一双仓 patch 发布; recovery=仅前滚新版本（immutable-release）; complete=yes; self-contained=yes; AC=9/12; VER=9/12; landing=0; prod-files=0; scope=M; deps=HSG-03; writeset=序列化于 HSG-03; release=REL-HSG-01 plan point; split-from=N/A; exception=N/A`

---

### Task HSG-05: 组外终态证据与状态收口（无版本）

**Task type:** `release`

**Lifecycle / Acceptance:** `done` / `complete`（组外终态仅证据收口提交，自身 `ci.yml` / `quality` 按终止链末端提交例外于 `plan-status.md` 下一次例行同步补记）

**Description:** 在 `HSG-04` 双仓 `docker.yml` 远端 D 门全部绿灯后，登记最终发布与 D 门证据，将前驱 6 张卡推进至 `done / complete`，并同步 `plan-status.md` 与 `README.md` 至终态（同时按 `DEP-HSG-04` 固化移交证据供上游 `../mega2` 后续关闭 `DEFER-BRH-01`，本卡不触碰 `../mega2` 文件、不新增版本）。

**Out of scope:**
- 不修改任何生产代码、测试代码或 `../mega2` 仓库内文件
- 不触发第二次双仓发布或创建 tag

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `plan-template.md` `v1.0` G-12 megaui 成员逐卡推送变体要求组外必设终态仅证据收口 `release` 卡登记发布结果与终态 | `docs/plan/plan-template.md:402` |
| `plan-template.md` `v1.0` ER-13 将 `Task type = release` 列为 `T-2` 客观全量触发条件 | `docs/plan/plan-template.md:300` |

**Acceptance criteria:**

- [x] 本计划「实施证据汇总」已登记 `gitmono-dev/megaui` 在 `HSG-04` 的版本号、发布提交 SHA、tag、Release URL 与 `docker.yml` `success` run ID
- [x] 本计划「实施证据汇总」已登记 `gitmono-dev/mega2` 在 `HSG-04` 的版本号、发布提交 SHA、tag、Release URL 与 `docker.yml` `success` run ID
- [x] `HSG-01`、`HSG-06`、`HSG-07`、`HSG-02`、`HSG-03`、`HSG-04` 的 `Lifecycle / Acceptance` 均已更新为 `done / complete`
- [x] 本计划「完成判据」中可在本提交前确认的条目已全部勾选（ER-06「兼容与文档收口」清单随全局文档收口门同步勾选）
- [x] `docs/plan/plan-status.md` 文件头快照时间已刷新至本次提交时的 UTC 秒级时间
- [x] `docs/plan/plan-status.md` 已同步本计划终态（注明 `HSG-05` 自身 `quality` 按终止链例外留待下一次例行同步补记）
- [x] `docs/plan/plan-status.md` 已将 `DEP-HSG-03` 标记为可消费
- [x] `docs/plan/plan-status.md` 已登记 `DEP-HSG-04` 移交证据
- [x] `docs/plan/README.md` 已同步本计划终态
- [x] 本次提交暂存文件集合精确等于预期 3 个文件（`docs/plan/plan-20261201-human-session-guard.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`）
- [x] `../mega2/Cargo.toml` 相对 `HSG-04` 无新增版本面变更（`Version increment = N/A`）
- [x] `../mega2/Cargo.lock` 相对 `HSG-04` 无新增版本面变更（`Version increment = N/A`）

**Verification:**

（ER-04 / ER-06 / ER-13 全局强制门按统一口径执行且不重复计入本卡 G-03 VER：推送前必须完整执行 `CMD-01` typecheck、`CMD-03` lint、`CMD-02` build、因命中 `T-2` 无条件执行的全量 `CMD-05` `CI=true DATABASE_URL="$PG_URL" pnpm vitest run --reporter=verbose` 及 `bash scripts/check-docs-links.sh`。以下登记本卡特有的 4 项单门终态收口 VER：）

- [x] 精确核对暂存区文件集合（分别校验 `libra diff` 退出码、确认预期 3 个文件全部已暂存防空集误过，并确认零越界文件）：
  ```bash
  staged="$(libra diff --cached --name-only)" || { echo "ERROR: libra diff failed"; exit 1; }
  expected="$(printf '%s\n' \
    docs/plan/README.md \
    docs/plan/plan-20261201-human-session-guard.md \
    docs/plan/plan-status.md)"
  actual="$(printf '%s\n' "$staged" | LC_ALL=C sort)"
  if [ "$actual" != "$expected" ]; then
    echo "FAIL: staged set mismatch"; printf 'ACTUAL:\n%s\n' "$actual"; exit 1
  fi
  echo "OK: exact 3 expected files staged"
  ```
- [x] 核对 `../mega2` 相对已冻结的 `HSG-04` 发布提交（`HSG04_MEGA2_SHA`）无新增版本面变更（同时检查已提交、暂存区与工作区三处）：
  ```bash
  set -euo pipefail
  # HSG04_MEGA2_SHA="<取自实施证据汇总 HSG-04 mega2 发布提交 SHA>"
  (
    cd ../mega2
    [ -z "$(libra diff "$HSG04_MEGA2_SHA" HEAD -- Cargo.toml Cargo.lock)" ]
    [ -z "$(libra diff --cached -- Cargo.toml Cargo.lock)" ]
    [ -z "$(libra diff -- Cargo.toml Cargo.lock)" ]
  )
  echo "OK: zero Cargo.toml/Cargo.lock diff since HSG-04"
  ```
- [x] 人工核对本计划、`plan-status.md` 与 `README.md` 中 `DEP-HSG-04` 移交证据（双仓版本/tag/Release/D run ID）相互一致
- [x] 人工核对上述 3 份文档新增记录中无未脱敏凭据

**Full-suite trigger:** `T-2: Task type = release（按 ER-13 客观命中 T-2，推送前无条件执行全量 CMD-05 并登记结果）`

**Dependencies:** `HSG-04`

**Deliverables:** `docs/plan/plan-20261201-human-session-guard.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Implementation write set:** `docs/plan/plan-20261201-human-session-guard.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** `N/A`

**Files likely touched:** `docs/plan/plan-20261201-human-session-guard.md`, `docs/plan/plan-status.md`, `docs/plan/README.md`

**Docs and compatibility impact:** 同步 `docs/plan/plan-status.md` 与 `docs/plan/README.md` 至本计划终态并登记 `DEP-HSG-04` 移交证据；兼容影响：`N/A`（无代码或行为变更）。

**Rollback mode:** `forward-only`

**Migration and rollback:** 终态证据与状态索引采用前滚修正；若记录有误，通过新的 `plan-status.md` 维护提交修正，不回退已推送历史。

**Security and privacy:** `Inherited`

**Performance budget:** `N/A`

**Estimated scope:** `S`（0 生产文件；仅更新 3 个共享记账文档）

**Version increment:** `N/A`

**Release boundary:** `independent`（组外终态仅证据收口 `release` 卡）

**C/D coverage from:** `self`（自身 `main` 推送触发的 `ci.yml` / `quality` 按终止链末端提交例外于下一工作日内在 `plan-status.md` 例行同步补记）

**Granularity:** `type=release; axis=组外终态证据与状态收口（无版本）; recovery=仅前滚修正记账（forward-only）; complete=yes; self-contained=yes; AC=12/12; VER=4/12; landing=0; prod-files=0; scope=S; deps=HSG-04; writeset=序列化于 HSG-04; release=independent; split-from=N/A; exception=N/A`

## 测试矩阵

| 类别 | 必须覆盖 | Target / command | 资源与清理 |
|---|---|---|---|
| 单元 | 运行期插件常量白名单、纯 Cookie 请求头工具、`mega2-session` / `auth-route-get-session` 短路拒绝、`enterprise-session` / `auth-middleware-feishu` / `mega-bff-session-guard` 混合凭据拒绝 | 逐文件执行 `pnpm vitest run packages/auth/src/{human-session-guard,create-auth,human-session-headers}.test.ts --reporter=verbose` 与 `apps/web/tests/unit/{mega2-session,auth-route-get-session,enterprise-session,auth-middleware-feishu,mega-bff-session-guard}.test.ts` | 无外部资源 |
| 集成（DB） | `HSG-06`、`HSG-03`、`HSG-04`、`HSG-05` 全量 `CMD-05` 覆盖存量 DB 与全部契约套件 | `CI=true DATABASE_URL="$PG_URL" pnpm vitest run --reporter=verbose` | 一次性隔离 Postgres，结束即销毁 |
| 迁移 | 不适用（本计划无 Drizzle 迁移） | `N/A` | 无 |
| 契约 | `/api/auth/get-session` 飞书/本地纯 Cookie 投影、混合凭据/模拟态拒绝 | 逐文件执行 `CI=true DATABASE_URL="$PG_URL" pnpm vitest run apps/web/tests/contract/{mega2-feishu-session,legacy-routes}.spec.ts --reporter=verbose` | 测试自建隔离 PG，结束即销毁 |
| 守卫 | 全树 TypeScript AST 禁止非人类 Better Auth 插件（含 13 个 `package.json` 与 `.mts`/`.cts`/`.jsx`）、`cookieCache: false`、两条固定串 `rg -F` 零命中门、包依赖方向、文档链接 | `pnpm vitest run tests/guards/human-session-plugins.test.ts --reporter=verbose`、`HSG-06` VER2/VER3、`pnpm run lint:deps`、`bash scripts/check-docs-links.sh` | 无外部资源 |
| E2E | 不适用（无页面 UI 改动） | `N/A` | 无 |
| 安全 / 性能 | fail-closed 混合凭据头拒绝、零明文日志泄漏、去重 `HUMAN_ONLY_AUTH_PLUGIN_VIOLATION` 告警键、`cookieCache.enabled = false` | 见单元与守卫用例 | 无外部资源 |

## 追溯表

| 任务 | 来源/证据 | megaui 落点 | 文档/兼容动作 | 指定测试 |
|---|---|---|---|---|
| `HSG-01` | `GAP-HSG-01` / `DEP-HSG-02` / `create-auth.ts:20,104,385-394` | `packages/auth/src/` | `docs/implementation/feishu-login.md` | `packages/auth/src/human-session-guard.test.ts` (new)、`create-auth.test.ts` |
| `HSG-06` | `GAP-HSG-01` / `tests/guards/` / 全仓 13 个 `package.json` | 0 生产落点（`tests/guards/`） | `N/A`（纯守卫测试） | `tests/guards/human-session-plugins.test.ts` (new)、两条固定串 `rg -F` 零命中门 |
| `HSG-07` | `GAP-HSG-01` / `packages/auth/src/index.ts` | `packages/auth/src/` | `N/A`（包内纯函数增量导出） | `packages/auth/src/human-session-headers.test.ts` (new) |
| `HSG-02` | `GAP-HSG-02` / `apps/web/lib/mega2-session.ts:128-215` | `apps/web/lib/` | `docs/implementation/feishu-login.md` | `mega2-session.test.ts`、`auth-route-get-session.test.ts` (new)、`mega2-feishu-session.spec.ts`、`legacy-routes.spec.ts` |
| `HSG-03` | `GAP-HSG-03` / `enterprise-session.ts:154-206` / `api/mega/[...segments]/route.ts:39` | `apps/web/lib/` | `docs/configuration.md` | `enterprise-session.test.ts` (new)、`auth-middleware-feishu.test.ts`、`mega-bff-session-guard.test.ts` (new) |
| `HSG-04` | `REL-HSG-01` / 用户 `2026-12-01 15:02:34 UTC` G-12 授权 | 双仓版本发布点（`../mega2/Cargo.toml`） | 双仓人工 GitHub Release note + 兼容审计 | 全量 `CMD-01..03`、`CMD-05`、`../mega2` 三门、本地/远端两步解引用 tag、双仓 Release 与 `docker.yml` |
| `HSG-05` | `plan-template.md` `v1.0` G-12 终态收口与 `DEP-HSG-04` | `docs/plan/` | `docs/plan/plan-status.md`、`docs/plan/README.md` | 全量 `CMD-05`、`scripts/check-docs-links.sh`、精确 3 文件暂存守卫、`DEP-HSG-04` 移交证据核对 |

## 里程碑验收与回滚

| 里程碑 | 完成条件 | 发布/证据 | 回滚或前滚 |
|---|---|---|---|
| M0 | `DEP-HSG-01`（Stage 0 双仓发版收口）解除，本计划双审 `PASS` 入库 | `origin/main` 计划提交 SHA 与 Review log | `N/A`（计划文档） |
| M1 | `HSG-01`、`HSG-06`、`HSG-07`、`HSG-02`、`HSG-03` 全部完成验收并逐卡推送 `megaui` `main`，各次 `quality` 全绿 | 5 张成员卡提交 SHA 与 `quality` run ID | 推送前逆序 `revert`；推送后前滚修复 |
| M2 | `HSG-04` 完成唯一双仓 `patch` 发布且两仓 `docker.yml` 全绿，`HSG-05` 登记终态收口并产出 `DEP-HSG-04` 移交证据 | 双仓 `v<version>` tag、人工 Release、两仓 `docker.yml` run ID | 仅前滚新 `patch` 版本（`immutable-release`） |

### 故障恢复矩阵

| 故障点 | 可接受残留 | 恢复动作 | 禁止结果 |
|---|---|---|---|
| 成员卡推送 `megaui` `main` 后 `ci.yml` / `quality` 失败 | 已推送提交留在历史中，任务停在 `remote-pending` | 新建前滚修复（按 ER-10 判断就地修或 `FIX-*`），通过本地门与 review 后重新推送至 `quality` 绿 | `libra push --force` 或忽略失败继续推下一卡 |
| `HSG-04` 推送 tag 后远端两步解引用与已核验 HEAD 不一致 | 立即中止发布流程 | 按 `AGENTS.md:43` 立即取消两仓 `docker.yml` 运行、禁建 GitHub Release，并按 ER-10 以新版本号前滚 | 继续创建 Release 或移动/删除已推 tag |
| `HSG-04` 先推一方 tag 触发的 `release-gate` 仅因对端 tag 尚未出现而失败 | 正常竞态现象，非代码或 tag 错误 | 按 `AGENTS.md:43` 待对端同版本 tag 推送并确认远端两步解引用一致后，手动重跑先推一方的 `docker.yml` / `release-gate` 直至全绿 | 忽略失败直接建 Release 或重推/强推 tag |
| `HSG-04` 推送 `v<version>` tag 后 `docker.yml` 因真实缺陷失败 | 已推送的 `v<version>` tag 不可移动或删除 | 根因排查并前滚至 `v<version+1>` 重新执行双仓同版本发布 | 删除/覆盖已推 tag、绕过 `release-gate`、对唯一 tag 申请 D 延期 |
| `HSG-05` 推送后发现状态记账笔误 | 原终态提交保留 | 以一笔新的 `plan-status.md` 维护提交前滚更正 | 重写历史或新增第二次版本发布 |

## 风险登记

| 风险 | 影响 | 缓解 | 任务 |
|---|---|---|---|
| 未来某依赖或开发者引入 Better Auth token 插件绕过人类会话边界 | 高：非人类令牌可伪造 `mega2` 人类会话 | 运行期常量白名单断言（去重告警键 + fail-closed）+ 全树 TypeScript AST 静态守卫（含 13 个 `package.json`）双保险 | `HSG-01`、`HSG-06` |
| 某些企业反向代理向认证或工作区路由注入上游 `Authorization` | 中：有效 Cookie 与代理 `Authorization` 同时存在时会被有意拒绝 | `docs/configuration.md` 明确网关须剥离代理 `Authorization` 头；`HSG-04` 兼容审计按真实部署核对影响并判定版本级别；受控白名单需求登记于 `DEFER-HSG-01` | `HSG-02`、`HSG-03`、`HSG-04` |
| `megaui` `ci.yml` 自托管 runner 偶发排队或取消（`cancel-in-progress: true`） | 中：连续推送互相取消导致无法确认前卡绿灯 | 严格串行发布（ER-12），前卡 `quality` 未 `success` 前不推下一卡 | `HSG-01..HSG-05` |

## 性能与容量摘要

| 操作 | 单次成本 | 累积成本 | 预算/上限 | 验证 |
|---|---|---|---|---|
| `assertHumanOnlyAuthPlugins` | O(P)（P ≤ 10 个插件），仅进程懒初始化 1 次 | 正常态热路径零开销 | < 1 ms | `packages/auth/src/human-session-guard.test.ts` |
| `hasForbiddenNonHumanAuthHeader` + `extractHumanCookieOnlyHeaders` | O(1) 固定 5 个 header 键探测 + 仅读取 `cookie` | 每次请求零额外 DB/网络往返 | < 0.1 ms，内存 O(len(cookie)) | `packages/auth/src/human-session-headers.test.ts`、`apps/web/tests/unit/mega2-session.test.ts`、`apps/web/tests/unit/enterprise-session.test.ts` |

## 兼容与文档收口

- [x] `docs/implementation/feishu-login.md` 已同步 Better Auth 纯人类插件白名单与 `/api/auth/get-session` 纯 Cookie / 混合凭据收紧契约。
- [x] `docs/configuration.md` 已同步全站人类会话纯 Cookie 隔离与反向代理要求；`env.example` / `.env.test.example` 为 `N/A`（无新增环境变量）。
- [x] `README.md` 与 `README.zh.md` 为 `N/A`（不改变顶层项目结构、启动命令或功能目录）。
- [x] `apps/web/tests/e2e/TEST-CATALOG.md` 与 `catalog/*.md` 为 `N/A`（无新增或变更页面 E2E）。
- [x] `bash scripts/check-docs-links.sh` 退出码 0，且 `#片段` 已人工核对。
- [x] [`plan-status.md`](plan-status.md) 与 [`README.md`](README.md) 已同步本计划最终状态，且 `DEP-HSG-04` 移交证据完备。

## 实施证据汇总

按本模板「使用规则」，本计划不新建证据文件；各卡执行后在下表逐行登记，时间用 `YYYY-MM-DD HH:MM:SS UTC`。

| 任务 | 时间（UTC） | review 结论 | Verification 摘要（命中 / 通过 / 跳过） | 文档门逐文件核对 | 提交 SHA | 推送门（`ci.yml` / `quality` run ID 与结论） | 发布与其它（版本、tag、Release、两仓 `docker.yml` run ID） |
|---|---|---|---|---|---|---|---|
| `HSG-01` | `2026-12-02 09:50:18 UTC` | `PASS`（0 P0 / 0 P1） | `human-session-guard.test.ts` 15/15、`create-auth.test.ts` 7/7、`provenance.test.ts` 17/17、`brand-residue.test.ts` 1/1（共 40 命中 / 40 通过 / 0 跳过）；`CMD-01` typecheck 12/12、`CMD-03` lint 12/12 + `//#lint:deps` 0 violations、`CMD-02` build 12/12 全绿 | `docs/implementation/feishu-login.md` 已同步，`check-docs-links.sh` 退出码 0（139 links） | `b1507afdf4b4c8d945cb74039e4447566d48ec95` | `ci.yml` / `quality` run `46855290333` `success`（`2026-12-02 10:26:52 UTC`） | `REL-HSG-01` 成员卡（`N/A`） |
| `HSG-06` | `2026-12-02 10:32:30 UTC` | `PASS`（0 P0 / 0 P1） | `tests/guards/human-session-plugins.test.ts` 17/17 + 两条内联 `rg -F` 零命中门 OK；全量 `CMD-05`（隔离 PG `VITEST_MAX_WORKERS=1`）384 passed / 4 skipped (live.q2) / 0 failed（3524 passed / 6 skipped）；`CMD-01` 12/12、`CMD-03` 12/12 + `//#lint:deps` 0、`CMD-02` 12/12、全部 7 项 `scripts/check-*.sh` 退出码 0 | `N/A`（纯守卫测试）；`check-docs-links.sh` 退出码 0（139 links） | `6c7f96124169e99208859f109fc94c5eba79c9f0` | `ci.yml` / `quality` run `46862461443` `success`（`2026-12-02 11:06:30 UTC`） | `REL-HSG-01` 成员卡（`N/A`） |
| `HSG-07` | `2026-12-02 11:12:00 UTC` | `PASS`（0 P0 / 0 P1） | `human-session-headers.test.ts` 19/19、`human-session-guard.test.ts` 15/15、`create-auth.test.ts` 7/7、`provenance.test.ts` 17/17（共 58/58）；`CMD-01` 12/12、`CMD-03` 12/12 + `//#lint:deps` 0、`CMD-02` 12/12 全绿 | `N/A`（向后兼容公开纯函数导出）；`check-docs-links.sh` 退出码 0（139 links） | `6489aab31cd6127855109032bc486e86398cd758` | `ci.yml` / `quality` run `46869079068` `success`（`2026-12-02 12:26:39 UTC`） | `REL-HSG-01` 成员卡（`N/A`） |
| `HSG-02` | `2026-12-02 12:28:50 UTC` | `PASS`（0 P0 / 0 P1） | `mega2-session.test.ts` + `auth-route-get-session.test.ts` 45/45（2 files）、隔离 PG `mega2-feishu-session.spec.ts` 16/16、`legacy-routes.spec.ts` 1/1（共 62 命中 / 62 通过 / 0 跳过）；`CMD-01` 12/12、`CMD-03` 12/12 + `//#lint:deps` 0、`CMD-02` 12/12 全绿 | `docs/implementation/feishu-login.md` 已同步，`check-docs-links.sh` 退出码 0（139 links） | `2b7545c33be26d96ec7bb831f3785d80d5ceb8cf` | `ci.yml` / `quality` run `46881745506` `success`（`2026-12-02 13:05:19 UTC`） | `REL-HSG-01` 成员卡（`N/A`） |
| `HSG-03` | `2026-12-02 13:10:30 UTC` | `PASS`（0 P0 / 0 P1） | 定向 4 文件 `enterprise-session.test.ts` + `auth-middleware-feishu.test.ts` + `mega-bff-session-guard.test.ts` + `enterprise-removed.test.ts` 175/175（0 skipped）；因 `T-5` 全量 `CMD-05`（隔离 PG `VITEST_MAX_WORKERS=1`）388 passed / 4 skipped (live.q2) / 0 failed（3590 passed / 6 skipped）；`CMD-01` 12/12、`CMD-03` 12/12 + `//#lint:deps` 0、`CMD-02` 12/12、全部 7 项 `scripts/check-*.sh` 退出码 0（ER-03 同步放行 `tests/guards/enterprise-removed.test.ts:53` 现存 `enterprise-session.test.ts`） | `docs/configuration.md` 已同步，`check-docs-links.sh` 退出码 0（140 links） | `84db2f422e378442e71ffc346c273d22c59c66e6` | `ci.yml` / `quality` run `46888890535` `success`（`2026-12-02 13:47:07 UTC`） | `REL-HSG-01` 成员卡（`N/A`） |
| `HSG-04` | `2026-12-02 21:03:54 UTC` | `PASS`（0 P0 / 0 P1） | 聚合守卫 `human-session-plugins.test.ts` 17/17、`mega2-feishu-session.spec.ts` 16/16；全量 `CMD-01` typecheck 12/12、`CMD-03` lint 12/12 + `//#lint:deps` 0、`CMD-02` build 12/12、全量 `CMD-05`（隔离 PG `VITEST_MAX_WORKERS=1`）388 passed / 4 skipped (live) / 0 failed（3590 passed / 6 skipped）、全部 7 项 `scripts/check-*.sh` 退出码 0。`../mega2` bump `0.45.1 → 0.45.2` 后最终树 5 门（`fmt`/`clippy` 0 warnings、`cargo test --all` 24 targets 3808 passed/0 failed/3 ignored、`cargo build`/`cargo build --tests`）全绿。**书面兼容性审计结论（`patch` 适用）**：① 飞书与本地纯 Cookie 登录与续期零变化；② `mega2` 纯 Cookie 反查 `/api/auth/get-session` 零变化；③ 5 类非人类凭据头混合请求收紧为有意安全加固，无 DB 迁移，适用 `patch` 增量 `0.45.1 → 0.45.2`。ER-04 Step ⑧ 两段预检（读权限 + 远端 `main` HEAD + 远端 `HTTP 404`）与本地 Libra peel + 远端两步 `gh api` 解引用双仓全绿 | `docs/implementation/feishu-login.md` 与 `docs/configuration.md` 已在前置卡同步，`check-docs-links.sh` 退出码 0（140 links） | `megaui`: `e36a6eb2a808ba98b5802d489d5fc9e326909686`（tag 发布基线 `50ef3a3268d412f339f7783d29d067867b3ed20f`）；`mega2`: `24e5629799b5257b9db2254c8faa491a08d057d6`（tag 发布基线 `3d836c2a21fe17a5244f62e8032e6b2bde2d0d56`） | `megaui` `ci.yml` / `quality`: `e36a6eb2` run `46898022589` `success`、`50ef3a32` run `46957150897` `success`；`mega2` `repository-gates.yml` run `46911002763` `success`、`mono-engine-deploy.yml` run `46908226587` `success` | **版本 `v0.45.2`**：`megaui` 标注 tag `2439c459ab9d19340f494a61cda397c90e928431` → `50ef3a3268d412f339f7783d29d067867b3ed20f`，[megaui v0.45.2](https://github.com/gitmono-dev/megaui/releases/tag/v0.45.2)，`docker.yml` run **`46966543354`** `success`；`mega2` 标注 tag `bcbd22f93ec839971b2c0062358d4a3ca7176d90` → `3d836c2a21fe17a5244f62e8032e6b2bde2d0d56`，[mega2 v0.45.2](https://github.com/gitmono-dev/mega2/releases/tag/v0.45.2)，`docker.yml` run **`46966515526`** `success` |
| `HSG-05` | `2026-12-02 21:03:54 UTC` | `PASS`（0 P0 / 0 P1） | 终态最终树执行 `CMD-01` typecheck、`CMD-03` lint + `//#lint:deps`、`CMD-02` build、因 `T-2` 无条件全量 `CMD-05`（隔离 PG `VITEST_MAX_WORKERS=1`）及全部 7 项 `scripts/check-*.sh`；精确 3 文件暂存守卫 OK；`../mega2` 相对 `HSG04_MEGA2_SHA=3d836c2a21fe17a5244f62e8032e6b2bde2d0d56` 已提交/暂存/工作区三处 `Cargo.toml`/`Cargo.lock` 零 diff 且每次 `libra diff` 退出码校验为 0；人工复核 3 份文档 `DEP-HSG-04` 证据一致且零未脱敏凭据 | `docs/plan/plan-20261201-human-session-guard.md`、`docs/plan/plan-status.md`、`docs/plan/README.md` 精确 3 文件收口，`check-docs-links.sh` 退出码 0 | 随本次推送写入 `origin/main`（见 `libra log`） | 终止链末端纯文档收口提交，自身 `ci.yml` / `quality` 按例外由 `plan-status.md` 下次例行同步补记 | 无版本（`Version increment = N/A`）；交付 `DEP-HSG-03`（解除 `DEP-BOT-01`）与 `DEP-HSG-04` 跨仓移交证据 |

## Review log

Result 只允许 `PASS` 或 `FAIL`。`FAIL` 必须列出 P0/P1 条目并在下一轮复审关闭；P2 可由具名责任人书面接受为 residual risk，但不改变本轮 `FAIL` 记录（ER-05）。

| Round | Scope | Result | P0/P1 | P2 处置 | Evidence |
|---|---|---|---|---|---|
| R1 | 计划全量 + `plan-status.md` + `README.md`（Codex + Claude 隔离双审） | `FAIL` | P0-1（插件 ID 与源码不符）及 P1-1..P1-9（规模、`rg` 排除、测试路径、G-03、middleware、统一口径、`HSG-05` T-2/暂存守卫、`HSG-04` 预检、`DEP-HSG-04`） | R1 全部 P2 已采纳修复 | R1 于 `2026-12-01 15:46:38 UTC` 完成；R2 修订于 `2026-12-01 15:50:19 UTC` 完成 |
| R2 | 计划全量 + `plan-status.md` + `README.md`（Codex + Claude 隔离双审） | `FAIL` | P0 无；P1-1（`rg` 命名导入与多 `package.json` 覆盖）、P1-2（G-03 计数）、P1-3（`HSG-03` BFF `401` 验证门） | R2 全部 P2 已采纳修复 | R2 于 `2026-12-01 16:04:52 UTC` 完成；R3 修订于 `2026-12-01 16:11:02 UTC` 完成 |
| R3 | 计划全量 + `plan-status.md` + `README.md`（Codex + Claude 隔离双审） | `FAIL` | **P0：无**；**P1-1**（双审：G-03 严格计数仍有超限/复合项）；**P1-2**（Codex：`HSG-01b` 语法正则可被带注释命名导入绕过）；**P1-3**（Codex：`HSG-04` 远端标注 tag 核验只读 `git/ref/tags` 未做两步解引用）；**P1-4**（Claude：拆卡用 `HSG-01a`/`HSG-01b` 违反 G-09 编号不重排原则）；**P1-5**（Claude：`plan-status.md:3` 文件头快照时间未刷新且 §五缺 `DEFER-HSG-01`）——均于 R4 修订关闭，待 R4 复审 | R3 全部 P2（Codex 2 项 + Claude 9 项：AST 守卫扫描全树含 `proxy.ts`/`instrumentation.ts`、覆盖 `export from`/`import * as`/`require`/动态 `import()`、内联 `rg` 排除 `*.tsbuildinfo` 且不虚称脚本文件、`HSG-06` `landing=0`、`ADR-HSG-03` 补充 `/system-admin/me` 经 `gate.ts:49-53` 路径、`HSG-03` 去掉不存在的 `banned` 并写明 VER3 mock 边界、统一全局门标签）已全部采纳修复 | R3 评审于 `2026-12-01 16:24:11 UTC` 完成；R4 修订于 `2026-12-01 16:30:46 UTC` 完成，提交 Codex + Claude R4 复审 |
| R4 | 计划全量 + `plan-status.md` + `README.md`（Codex + Claude 隔离双审） | `FAIL` | **P0：无**；**P1-1**（双审：G-03 严格单谓词与单门计数仍含复合/双仓合并项：`HSG-06` AC4/AC7、`HSG-04` 两仓合并 AC/VER、`HSG-02` `resolveActor`/`readSession` 与括号 `banned`、`HSG-01` AC5、`HSG-05` AC4/AC5/AC7）——均于 R5 修订逐卡拆清，待 R5 复审 | R4 全部 P2（Codex 2 项 + Claude 8 项：改用固定串 `rg -F -e ... -e ...` 且注明仓库根目录执行、统一 AST 与 `rg -F` 拦截全部 `@better-auth/*` 并覆盖 `.mts`/`.cts`/`.jsx`、按导入原名仅放行 `admin` 并在 `ADR-HSG-01 §2` 列出 10 项全量反例规格表、`HSG-04` 给出区分 404/错误码与 Libra 本地 peel 可执行命令、`HSG-03` 补 `/system-admin/me` 混合头 401 用例与 `vi.importActual`、`HSG-02` 移除无关 `route.ts` 写集、移除括号回归子句、修正第 32 行与第 173 行措辞）已全部采纳修复 | R4 评审于 `2026-12-01 17:30:23 UTC` 完成；R5 修订于 `2026-12-01 17:34:01 UTC` 完成，提交 Codex + Claude R5 复审 |
| R5 | 计划全量 + `plan-status.md` + `README.md`（Codex FAIL + Claude PASS） | `FAIL` | **P0：无**；**P1-1**（Codex：`HSG-01` AC5、`HSG-06` AC2、`HSG-07` AC4、`HSG-05` AC1/AC10/VER3 残余复合谓词及 `HSG-02`/`HSG-03` VER1 括号回归子句；Claude R5 已给出 `PASS` 0 P0 / 0 P1）——均于 R6 修订逐项拆清，待 R6 复审 | R5 全部 P2（Codex 2 项 + Claude 6 项：`HSG-04` 预检先独立核验两仓读权限再验 HTTP 404、明确先 bump 后于最终树跑本地三门再建本地标注 tag、`HSG-04` AC8/AC9 去掉「且经评审」连接词并补注保守计门说明、`HSG-01` 写集补入 `packages/auth/src/create-auth.test.ts`、`ADR-HSG-01 §2` 补齐「反例 11：源码导入 `@better-auth/api-key`」、`plan-status.md:177` 同步时间戳）已全部采纳修复 | R5 评审于 `2026-12-01 17:43:08 UTC` 完成（Claude `PASS`、Codex `FAIL`）；R6 修订于 `2026-12-01 17:46:14 UTC` 完成，提交 Codex + Claude R6 复审 |
| R6 | 计划全量 + `plan-status.md` + `README.md`（Codex FAIL + Claude PASS） | `FAIL` | **P0：无**；**P1-1**（Codex：`HSG-06`/`HSG-07`/`HSG-02`/`HSG-03` 将跨两文件的 G-12 记录链计作单条卡特有 AC 而 `HSG-04` 拆为两条导致口径不统一；Claude R6 已给出 `PASS` 0 P0 / 0 P1）——于 R7 统一归口为全篇 ER-04/G-12 全局强制记录链前置门，待 R7 复审 | R6 全部 P2（Codex 2 项 + Claude 4 项：`HSG-04` 预检拆为两段独立循环先全验读权限再全验 404 且本地 peel 断言等于已冻结 CI 绿灯 SHA、`HSG-05` VER2 相对冻结 `HSG04_MEGA2_SHA` 检查已提交/暂存/工作区三处零 diff、`HSG-06` 拆分主路径与子路径守卫、`HSG-05` AC4 收敛为单一「完成判据」谓词、补正 R6 实际修订完成时间戳）已全部采纳修复 | R6 评审于 `2026-12-01 17:48:26 UTC` 完成（Claude `PASS`、Codex `FAIL`）；R7 修订于 `2026-12-01 17:52:58 UTC` 完成，提交 Codex + Claude R7 复审 |
| R7 | 计划全量 + `plan-status.md` + `README.md`（Codex PASS + Claude PASS） | `PASS` | **P0：无**；**P1：无**（R6 唯一 P1 与双审全部 P2 均确认闭环，7 张卡 G-03 严格计数与审计表逐条一致） | 留存 3 项非阻断 P2 残余风险待执行期实施/核对（不阻断入库，执行 `HSG-04`/`HSG-05` 前由执行责任人按以下加固要点执行并记入证据）：① `HSG-05` VER2 捕获并校验每次 `libra diff` 退出码（避免 `[ -z "$(libra diff ...)" ]` 掩盖非零退出）；② `HSG-05` VER2 跨仓已提交范围仅判 `[package].version` 零变更或以信息记录区分它计划正当依赖刷新；③ `HSG-04` ⑧-1 同步断言远端 `repos/${repo}/commits/main` 仍指向冻结绿灯 SHA | Codex R7 `PASS`（0 P0 / 0 P1）+ Claude R7 `PASS`（0 P0 / 0 P1），于 `2026-12-01 17:59:20 UTC` 归档入库 `megaui` `origin/main` |

## 非目标与延后项

| ID | 延后内容 | 原因 | 重启条件 | 承接位置 |
|---|---|---|---|---|
| DEFER-HSG-01 | 反向代理侧自动剥离网关 Basic Auth 与业务 `Authorization` 的可配置白名单 | 本期严格默认 fail-closed 拒绝所有携带非人类凭据头的请求（含混合 Cookie 请求），避免放宽规则引入伪造面 | 真实企业部署出现反向代理强制注入 `Authorization` 且无法在网关注销时 | 后续专项 ADR + 新日期计划 |

## 完成判据

计划只有在以下条件全部满足后才能标记完成：

- [x] 全部 7 张任务卡满足粒度规则 `G-*`：无未登记的 L 例外、无 XL 卡、无碎片卡、无未登记的合并发布例外、实现写集冲突均已消解；「任务卡粒度审计表」与各卡 `Granularity` 行逐字段一致。
- [x] 所有非延后任务的 acceptance criteria 已满足，且 `Lifecycle=done` **且** `Acceptance=complete`（ER-04）；停在 `remote-pending` 或 `blocked` 的卡均已闭环或正式登记 `DEFER-*`。
- [x] 所有任务的 Verification 命令已运行并登记结果，必需用例零跳过。
- [x] **计划完成门 / 全量收口门（ER-13）：** 在最终候选树上 `pnpm turbo run typecheck`（`CMD-01`）、`pnpm turbo run lint`（`CMD-03`，含 `//#lint:deps`）、`CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run`（`CMD-05`）、`pnpm turbo run build`（`CMD-02`）及 CI 静态守卫脚本（`scripts/check-*.sh`）全绿。
- [x] 必要的文档与配置说明同步已完成，且 `bash scripts/check-docs-links.sh` 退出码 0。
- [x] 每张卡的 `Rollback mode` 已验证或登记不可验证的原因（本计划无 Drizzle 迁移）。
- [x] 代码 review 最终结论为 `PASS`，P0/P1 全部关闭。
- [x] 已按 `AGENTS.md`「双仓同版本发布」递增 `../mega2/Cargo.toml` 版本面（工具链刷新 `Cargo.lock`），两仓质量门全绿，本地与远端两步解引用核对同名标注 tag `v<version>` 一致，并创建人工 GitHub Release，两仓 `docker.yml`（`release-gate` / `build` amd64 & arm64 / `docker`）全部 `success`（`REL-HSG-01` 恰执行一次 `patch` 发布且唯一版本 tag 的 Docker D 不可延期）。
- [x] 本计划未新建证据文件或证据文件夹；验收摘要、计数、提交 SHA、run ID 与门结果均写在「实施证据汇总」内（`HSG-05` 自身推送的 `quality` 按终止链末端提交例外由 [`plan-status.md`](plan-status.md) 补记）。
- [x] 「修订历史」已记录成稿后的全部规范性变更（G-09），新行带 UTC 时钟时间。
- [x] [`plan-status.md`](plan-status.md) 与 [`README.md`](README.md) 已同步本计划的最终状态与 `DEP-HSG-04` 移交证据。
