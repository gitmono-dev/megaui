# 文档模块 Roam 核心体验补齐计划 · 第一期（2026-11-26）

> **状态：实施中（2026-11-29 用户指示在 DEP-03 未解除时开工；不进行版本发布）。** 评审记录见「Review log」：R1、R2 为 `FAIL`；R3 有四个范围为 `FAIL`，计划结构（S）与卡片范围 CD、CE 在那一轮因评审中断没有结论；R4 的七个范围全部为 `FAIL`；R5（应用户要求再次完整评审）至 R10 仍为 `FAIL`。R10 之后用户于 2026-11-28 决定调整结构（见「修订历史」2026-11-28 01:46:34 UTC 行）；R11–R26 均由 Codex 与 Claude 并行按 6 范围发起只读复审，用户于 2026-11-28 04:49:59 UTC 具名批准 `RN-45` 的 G-03 门族型验收 waiver（`EX-19`）；**R26（2026-11-28，基线 `8ca228f1bf8d`，活动卡共 23 张、链首 `RN-45`）12/12 完整返回，Codex 与 Claude 对全部 6 个范围（`S`/`CA`/`CB`/`CC`/`CD`/`CE`）一致给出 `PASS`（0 P0 / 0 P1）**，本计划随精确签名提交入库（`DEP-02` 随本次入库提交推送解除，入库提交 SHA 与远端确认由链首 `RN-45` 开工按证据登记链核验补记）。开工前仍须解除 DEP-03。范围：按用户 2026-11-27 的决定缩小为第一期（编辑器基础输入与反向链接）；发布方式：按用户 2026-11-26 的指示，计划末尾只发布一次（REL-01）。

## 文档职责

本文解决「megaui 文档模块与 Roam Research 相比缺少若干核心体验」中的第一期：编辑器基础输入（行内格式、标题、引用、分割线、代码块、编号列表）与反向链接（上下文、来源块定位）。2026-11-26 差距分析中的其余 P0 项——文档删除、Markdown 导出与导入、每日页、块选择，以及入向 Unlinked References 与块移动的方案验证——按用户 2026-11-27 的决定移出本计划，另立计划分别评审（见「非目标与延后项」）。

本文只规划任务，不宣称实现完成。落地时每个任务都必须先刷新源码锚点，再按任务卡验收。

本文作为 2026-11-28 本仓 `docs/plan/plan-template.md`（v1.0）建立前的存量草稿，按 v1.0「模板版本与迁移政策」继续沿用 `../mega2/docs/plan/plan-template.md`（v2.6）的结构与条款（存量例外已登记于「修订历史」；可判定的迁移触发条件：若开工前 `DEP-03` 确认无法解除，或用户书面指示改迁本仓 v1.0，则经规范性修订并通过全范围复审 `PASS` 后迁移——此判定条件取代「修订历史」R11 行原登记的「下次大修」迁移时机；入库前的 R11–R26 常规评审收敛修订均不构成迁移触发）。megaui 的执行口径以 megaui `AGENTS.md` 的编号与 `CMD-*` / `DIR-*` 为准，两者的对应关系见「全局工程约束」与「执行检查必备需求」。任务前缀为 `RN`。

**[适配]** megaui 自 2026-11-28 起设立了全仓执行状况总表 `docs/plan/plan-status.md`，并保留 `docs/plan/README.md` 为目录索引（megaui 无 `plan-long.md`；`../mega2/docs/plan/plan-template.md` v2.6 第 48 行以「megaui 没有 `plan-status.md`」为前提将 `plan-status.md` 映射到 `README.md` 本计划行的条款由本条取代）。本计划中「共享记账文件」包含三份文件：`docs/plan/plan-20261126-docs-editor-input-backlinks.md`（计划正文与证据汇总）、`docs/plan/plan-status.md`（单一执行状况视图：计划一览、逐卡 `Lifecycle / Acceptance`、`DEFER-*`、`DEP-*` 及终止链末端提交后的补记）与 `docs/plan/README.md`（目录索引行，保留本计划摘要及发布后的两仓 Release 链接）。推进任意任务卡时三者同提交同步。终止链末端提交（RN-24）推送后的远端观察与库内登记**严格遵守** `../mega2/docs/plan/plan-template.md` 第 49 行（与本仓 `docs/plan/plan-template.md` 第 39 行一致），不改变其「至迟下一工作日观察并入库登记实际状态」的强制期限；针对 `megaui` `.github/workflows/ci.yml:12-14` 的 `cancel-in-progress` 并发特性，在「证据登记链」与 RN-24「收口步骤」写明按期入库维护提交后的可复现衔接路径（先待下一工作日内自然结束以免无谓取消；若至次工作日截止时仍未结束，按模板第 49 行如期推送 `plan-status.md` 维护提交登记 `queued`/`in_progress` 并维持 `remote-pending`，由此引发的原运行取消随后按分支 ③/④ 闭环）。

### 适用范围

- megaui：`packages/ui/src/content/{editor,reader}`、`packages/ui/src/content/tag-references.tsx`（编辑器与阅读组件共用的旧标签引用归一化）、`packages/ui/src/styles`、`packages/content/src/nodes`、`packages/engine/src/services/docs`、`packages/database`（一次迁移）、`apps/web/app/[lang]/workspace/docs/**`、`scripts/`（`scripts/e2e-live-stack.sh`，RN-45）、`tests/guards/`（`tests/guards/e2e-live-stack.test.ts`，RN-45）
- 接口：`GET /api/mega/docs/:id/backlinks` 与 `GET /api/mega/links/backlinks` 的文档来源条目增加两个可选字段，并在可定位时改变 `href`；来源文档已被软删除的条目不再返回
- 数据：`mega_content_links` 增加一个可空列
- 文档：`docs/implementation/document-page-features.md`、`docs/implementation/embed-references.md`、`apps/web/tests/e2e/TEST-CATALOG.md` 与各 spec 的 catalog
- 测试：单元（CMD-04）、契约（CMD-06）、E2E（CMD-07）
- mega2：常规路径只在 RN-23 修改版本面（`Cargo.toml` 的 `version` 与 `Cargo.lock`）；若触发 `mono-engine-deploy` 路径 ② 的 ER-10 前滚修复提交 `F`，须按模板 ER-10 另立 `FIX-*` 卡单独登记其写集与门

### 非目标

- 文档删除、Markdown 导出与导入、每日页、块选择，以及入向 Unlinked References 与并发块移动的方案验证：移出本计划，登记为 DEFER-RN-21..DEFER-RN-26
- 差距分析中的 P1 / P2 项：登记为 DEFER-RN-01..DEFER-RN-14
- 常规路径下修改 mega2 业务代码（仅当触发 ER-10 路径 ② 时另立 `FIX-*` 卡处置）
- 评论与聊天编辑器（`comment` / `chat` preset）的行为变化，有一处例外：本计划的输入转换、代码块按键与菜单抑制只在可编辑的 `document` 实例生效，并以判据验证另外两个 preset 不变；例外是旧标签引用的归一化，它由三个 preset 与阅读组件共用，RN-26 让它在所有挂载处都保留代码字面量末尾的 `#`（ADR-RN-08）
- 协作模式与侧栏镜像中的撤销粒度：本计划只对未启用协作的主编辑器作出撤销判据
- 词典文案：菜单标签复用 `workspace.docEdit.slashMenu` 的既有键，不改文案

### 成功定义

- 用户可以在文档页：用 Roam 标记输入五种行内格式并在阅读视图看到它们；从 `/` 菜单插入标题、引用、分割线与代码块；输入并看到编号列表
- 反向链接：每个来源分组保留一个标题链接——文档来源的标题指向来源文档首页，其它来源的标题保留接口返回的原地址；组内每次引用保留一条条目，有摘要就显示，每条条目都有它自己的链接，地址是该条自己的 `href`——既没有来源块也没有摘要的条目同样有链接（原 `href`，以来源标题作为可访问名称）。能定位的条目点击后到达来源块——编辑者进入聚焦子树，只读用户在阅读视图中实际看到该块并高亮，来源块位于折叠的祖先之下时也一样。来源文档不存在、已删除或不可读的引用不出现
- 代码块内的文本不被自动转换改写
- megaui 完成契约全绿；各卡 Verification 已按各自的阶段运行并登记，必需用例没有被跳过
- RN-23 完成一次双仓同版本的 patch 发布，RN-24 完成终态收口后，方可标记计划完成

## 事实基线

> 所有行号和源码锚点必须在开工当天刷新。以下核对日 2026-11-26 至 2026-11-28；迁移 journal 与仓库基线最近一次核对为 2026-11-28 14:43:05 UTC：以 `libra rev-parse HEAD` 与 `libra log -1 origin/main` 复核，megaui 本地 `main` 与 `origin/main` 均位于 `8ca228f1bf8d`（`feat(issues): unify discussion cards and code highlighting`；其父提交 `2e2100716e12` 已先行修复 `docs/implementation/document-page-features.md:33` 断链；ER-01 开工时仍须以 `libra log -1 origin/main` 复核远端最新 HEAD，不以可能滞后的 `.libra/FETCH_HEAD` 为准），journal 末项仍为 `0029_issue_public_id`（历史核对记录：2026-11-27 至 2026-11-28 评审期间相继经历 `0026`、`0027`、`0028`、`0029` 占号）；mega2 本地 `main` 位于 `7f4e820`。Roam 一侧的行为描述出自对 Roam 的既有了解，未在线逐项复核；本计划因此不使用「与 Roam 对齐」作为验收判据，各卡判据只描述 megaui 自身的行为。

| 类别 | 当前事实 | 证据 |
|---|---|---|
| 行内格式 | Markdown 转换器列表为空；三个 preset 的 `markdownShortcuts` 都为真但没有消费方；编辑器 theme 为空对象 | `packages/ui/src/content/editor/commands.ts:347`；`preset.ts:80`、`:94`、`:108`；`editor.tsx:248` |
| 块拆分 | 拆分只截断光标所在文本节点，后半段不带格式，其后的兄弟节点留在原块；普通 Enter 与聚焦根 Enter 由两个处理器触发 | `commands.ts:165-193`；`plugins/block-structure.tsx:86-99`；`plugins/block-focus.tsx:75-87` |
| preset | 三个 preset 共用块结构插件；代码块节点注册到三个 preset | `editor.tsx:282`；`preset.ts:50-52`、`:61-68`、`:75-110` |
| 行内格式保存 | 正文校验对 `text` 节点走默认分支，不检查 `format` | `packages/engine/src/services/docs/validation.ts:228-230` |
| `/` 菜单 | 只有 6 项，按标签子串过滤，没有变体、分割线与代码块动作；这三类命令目前只有测试调用 | `plugins/quick-commands.tsx:155-170`、`:188-200`；`commands.ts:197`、`:223`、`:246`；`commands.test.ts:307`、`:338`、`:368` |
| 标题与引用 | 标题有两个入口：行首 `#`、`##`、`###` 加空格，或右键菜单的 H1–H3。引用只有一个入口：行首 `>` 加空格（右键菜单不提供引用）。两者都没有 `/` 入口 | `commands.ts:277-312`（标题前缀 `:279-287`、`:295-303`；引用前缀 `:288`、`:304`）；`plugins/block-context-menu.tsx:324-328` |
| 菜单标签 | 词典已有标题、引用、分割线、代码块的标签，文档页尚未使用 | `packages/i18n/src/locales/en.ts:1562-1574`；`zh-CN.ts:1562-1574` |
| 代码块 | 节点已注册；阅读视图按语言高亮；节点 DOM 没有 `data-mega-block` 标记；叶子块下的大纲子块会被不变量移除 | `packages/content/src/nodes/nodes-core.ts:365-420`、`:679-683`、`:728-733`；`packages/ui/src/content/reader/reader-core.tsx:148-188` |
| 代码上下文 | 页面引用转换对所有文本节点生效；块引用的输入路径有代码判断而粘贴路径没有；嵌入与图片语法粘贴沿选区找外层块 | `plugins/completed-page-references.tsx:61-69`；`plugins/block-reference-syntax.tsx:57-91`；`plugins/block-embed-paste.tsx:53-71`；`plugins/images.tsx:94-104` |
| 编号列表 | 节点序列化 `listKind` 并写出 `data-list-kind`；阅读视图的编号样式依赖没有生产方的 `data-list-index`；公开函数 `$insertNestedMegaListItem` 在传入 `"ordered"` 时把字面 `1. ` 写入正文（默认参数写入项目符号），没有生产调用方 | `nodes-core.ts:206-225`、`:243-245`；`reader-core.tsx:101-102`；`commands.ts:209-221`；`packages/ui/src/content/editor/index.ts:15` |
| 反向链接展示 | 接口已返回 `contextSummary`、`targetBlockId`、`targetBlockSummary`，后两个字段可选，只在引用指向当前文档的某个块时出现；页面按来源合并，只渲染标题与次数，并把每组第一条的 `href` 用作标题链接 | `packages/engine/src/services/docs/types.ts:33-43`；响应组装在 `packages/engine/src/services/docs/links.ts:575-591`、`:695-709`；`apps/web/app/[lang]/workspace/docs/components/doc-references.tsx:47-56`、`:131-146` |
| 反向链接来源过滤 | 文档来源与文档评论来源按读取权限过滤（查不到文档按不可读处理），Issue 与 CL 来源直接放行；权限角色查询按 ID 查文档、不检查软删除，所以已软删除而链接行仍在的文档来源目前会被返回 | `packages/engine/src/services/docs/links.ts:600-642`（文档 `:623-626`，文档评论 `:627-637`，放行 `:638-639`）；`packages/engine/src/services/acl.ts:50-62` |
| 链接索引 | `mega_content_links` 没有来源块列。提供 `body` 的保存在事务内重建索引；省略 `body`（例如只改标题）的保存事务不重建，但保存在返回前会调用 `loadDoc`，正文需要规范化或持久化的格式版本号不是当前值时，`loadDoc` 会惰性升级正文并重建索引。所以「省略 `body` 不重建」只对已是当前格式的正文成立 | `packages/database/src/schema/mega/mega-content.ts:66-81`；`packages/engine/src/services/docs/docs.ts:379-411`（`bodyChanged` `:386`）、`:431`（带正文保存时的重建调用）、`:482`（返回前调用 `loadDoc`）、`:154-203`（惰性升级，重建在 `:202`） |
| 块索引 | 持久化父块 ID、深度与摘要，不持久化祖先路径；块身份只在来源内唯一，父块 ID 没有外键 | `packages/engine/src/services/docs/blocks.ts:104-114`、`:173-186`；`mega-content.ts:99-114` |
| 块聚焦 | `?block=` 的聚焦只在编辑器（writer）生效；只读用户走阅读分支，阅读组件的块深链 hook 没有生产调用方。阅读视图把折叠块的子块设为不显示，该 hook 找到元素后直接滚动并加高亮标记，不处理折叠 | `apps/web/app/[lang]/workspace/docs/components/doc-writer.tsx:299`；`doc-roam-shortcuts.tsx:116`、`:207`；`apps/web/app/[lang]/workspace/docs/[docId]/page.tsx:564`；`packages/ui/src/content/reader/use-block-deep-link.ts:12`、`:24-41`；`packages/ui/src/content/reader/reader-core.tsx:103-104` |
| 快照 | 快照没有正文时页面回落到当前正文 | `apps/web/app/[lang]/workspace/docs/[docId]/page.tsx:180-185` |
| 文档链接检查 | `bash scripts/check-docs-links.sh` 在当前 `megaui` `main` / `origin/main`（`8ca228f1bf8d`，其父提交 `2e2100716e12` 已将原 `document-page-features.md:33` 占位断链改为 `https://example.com/image.png`，原 `RN-01` 因此作废）已退出码为 0（`check-docs-links: OK (79 relative links)`）；检查器只扫描 `docs/`，并会扫描行内代码 | 2026-11-28 实测；`libra show 2e2100716e12`；`scripts/check-docs-links.sh:13-20` |
| E2E 运行方式 | 文档类 spec 分两类：多数以真实会话加浏览器内的 BFF stub 运行（目录中标为 stub，如 `workspace-docs.spec.ts`），少数走真实 BFF 与协作服务（如 `workspace-docs-short-id.spec.ts`、`workspace-docs-publish.spec.ts`）。本计划对两类一律在重建后的联调栈上运行。runbook 标题位于 `:49`、空行在 `:50`，其中 `:51-74` 旧命令块（compose 路径与数据库名有误）及 `:75-76` 指向 `live-e2e-notes.md` 的说明行由 RN-45 替换，`:77-90`（含 `:77` 空行与飞书/Roam 条目）原样保留 | `apps/web/tests/e2e/TEST-CATALOG.md:31-38`（分类）、`:49-50`（标题与空行）、`:51-74`（旧命令块）、`:75-76`（说明行）、`:77-90`（保留区）；`../mega2/docker/docker-compose.test.yml:343-460` |
| E2E 会话签发 | `mintSessionCookies` 每次调用都在宿主上起一个子进程，继承宿主环境，在联调库中注册一个新用户并登录（同文件的 `mintSecondSessionCookies` 用已有用户再登录一次，不新建用户）；该子进程调用 `getAuth()`，缺少 `EMAIL_PROVIDER` 或 `EMAIL_DEFAULT_FROM` 时在创建会话前抛错。这两个值目前只配置在联调栈的容器内，runbook 的宿主导出步骤没有它们 | `apps/web/tests/e2e/helpers/session.ts:17-36`、`:48`；`apps/web/tests/e2e/helpers/mint-session-cli.ts:57-71`；`apps/web/lib/auth.ts:165-167`、`:194-196`；`apps/web/lib/email-runtime.ts:46-58`；`../mega2/docker/docker-compose.test.yml:434-435` |
| 测试跳过机制 | 迁移套件自建 Docker 中的一次性 Postgres，不读取 `DATABASE_URL`，没有 Docker 时跳过；engine 的数据库套件在没有 `DATABASE_URL` 时跳过；`CI=true` 时两者都改为报错 | `packages/database/src/migrate.test.ts:3-11`、`:80-96`；`packages/engine/src/services/docs/links.test.ts:126-141`；`docs.test.ts:23-40` |
| 迁移 | journal 末项为 `0029_issue_public_id`（2026-11-28 核对；起草与评审期间 `0027`、`0028`、`0029` 相继被其它迁移占用）。本计划的迁移号取开工时 journal 末项加 1，当前候选为 `0030`；RN-07 开工时按 journal 实际末项复核，若已被占用先做规范性修订。仓库只前滚 | `packages/database/drizzle/meta/_journal.json:208-214`；`packages/database/drizzle/0029_issue_public_id.sql`；`packages/database/drizzle/meta/0029_snapshot.json`；`packages/database/README.md:9-19` |
| CI 与发布工作流 | megaui `main` 推送触发 `ci.yml` / `quality`（同一分支上的新推送会取消进行中的旧运行），版本 tag 触发 `docker.yml`（`release-gate`、amd64 与 arm64 两个 `build`、`docker`）；mega2 `main` 推送触发 `repository-gates.yml` / `linux`，改动 `Cargo.toml` 或 `Cargo.lock` 时还触发 `mono-engine-deploy.yml` / `build-and-push`（同一分支上的新推送命中路径过滤时同样会取消进行中的旧运行） | megaui `.github/workflows/ci.yml:3-17`（并发规则 `:12-14`）、`docker.yml:3-8`、`:19`（`release-gate`）、`:37`（`build`）、`:124`（`docker`）；`../mega2/.github/workflows/repository-gates.yml:3-17`、`mono-engine-deploy.yml:2-13`、`:25-27`（并发规则）、`:29-31`、`docker.yml:19`（`release-gate`）、`:37`（`build`）、`:122`（`docker`） |
| 版本面 | megaui 无独立版本面；发布版本取自 mega2 `Cargo.toml`，撰写时为 `0.44.0` | `../mega2/Cargo.toml:3`；megaui `AGENTS.md`「提交流程」 |
| 分支保护 | mega2 `main` 由名为 `main` 的活动规则集保护，规则含 `deletion` 与 `non_fast_forward`（组织管理员可以绕过）；megaui `main` 没有保护（`protected` 为 `false`，没有规则集）。本计划不以分支保护为前提，由此留下的风险见「风险登记」 | 2026-11-27 以 `gh api` 只读核对（`repos/gitmono-dev/<仓库>/branches/main`、`rules/branches/main`、`rulesets`） |

### 当前缺口

| ID | 缺口 | 影响 | 证据 | 计划动作 |
|---|---|---|---|---|
| GAP-01 | E2E runbook 的路径与数据库名有误，宿主导出步骤缺少会话签发需要的两个环境变量（原文档链接检查失败已由独立提交 `2e2100716e12` 先行修复，原 `RN-01` 作废） | 各卡的 E2E 门无法按文档执行 | 「事实基线」E2E 运行方式、E2E 会话签发行 | RN-45 |
| GAP-02 | 不能用 Roam 标记输入行内格式；拆分块会丢失格式并打乱行内节点的归属 | 用户不能按 Roam 标记输入强调；拆分块时光标之后的内容丢失格式，行内节点留在错误的块里 | 「事实基线」行内格式、块拆分行 | RN-25、RN-02、RN-33 |
| GAP-03 | 标题、引用、分割线、代码块缺少 `/` 入口；代码块不随折叠与聚焦显示，代码内容会被自动转换改写；编号列表不显示也不能输入 | 已有节点对用户不可达或不可靠 | 「事实基线」`/` 菜单、代码块、代码上下文、编号列表行 | RN-03、RN-34、RN-40、RN-35、RN-26、RN-36、RN-04、RN-05、RN-41 |
| GAP-04 | 反向链接没有逐条上下文，也不能定位到来源块；只读用户没有块定位；已软删除的文档来源仍会被返回 | 反向链接只能当作文档列表使用；一旦展示摘要，已删除来源的正文片段会随之显示 | 「事实基线」反向链接展示、反向链接来源过滤、链接索引、块索引、块聚焦行 | RN-07、RN-42、RN-08、RN-44、RN-43、RN-06、RN-37 |

## 与其它计划的关系

| 计划/文档 | 关系 | 本计划处理 |
|---|---|---|
| `plan-20261118.md` | 已完成（v0.44.0），与本计划无范围重叠 | 不触碰；其「成员逐卡推送 megaui `main`、末尾发布一次」的做法已写入模板 v2.6 的 G-12 megaui 成员推送变体，本计划按该变体登记 REL-01 |
| megaui `AGENTS.md` | megaui 的工程约束基线（编号、CMD-*、DIR-*、计划维护、双仓同版本发布、签名策略） | 遵守；本仓的 ER / GC 编号以它为准 |
| `docs/plan/plan-template.md`（v1.0） | megaui 本仓现行计划模板（2026-11-28 起生效，含存量计划增量迁移政策）与配套的 `docs/plan/plan-status.md` | 本计划作为既有存量草稿，依其「模板版本与迁移政策」在「修订历史」登记继续沿用 mega2 v2.6 的例外与预期迁移时机，并遵守本仓 `docs/plan/plan-status.md` 的同提交同步义务 |
| `../mega2/docs/plan/plan-template.md`（v2.6） | 本计划现行沿用的计划模板（结构、G-01..G-13、任务卡字段、ER-04 的门结构） | 遵守；Rust / cargo 专属条款按 megaui 完成契约替换，mega2 的工程门只在 RN-23 操作 mega2 时执行；其入库与摘要核对为 DEP-03 |
| `docs/implementation/document-page-features.md` | 文档页行为的事实源 | 改变文档页行为的卡在同一提交中同步对应段落 |
| `docs/implementation/embed-references.md` | 引用计数与链接索引的事实源 | 改变链接索引、祖先读取或反向链接接口的卡在同一提交中同步对应段落 |
| `apps/web/tests/e2e/TEST-CATALOG.md` 与 `catalog/*.md` | E2E 的目录与 runbook | RN-45 交付联调栈的运行脚本 `scripts/e2e-live-stack.sh`，runbook 随之订正（见该卡）；新增或修改 spec 的卡同步两处目录 |
| `plan-20261128-system-admin.md` | 同目录并行草稿（2026-11-28，同步登记于「依赖登记表」`DEP-08` [`incoming`] 与 `plan-status.md`「六、跨计划依赖（`DEP-*` 现行生效项）」）：① 原向其 `DEP-ADM-04` 移交 `RN-01` 断链修复的 `DEP-07` 已因独立提交 `2e2100716e12` 先行修复 `document-page-features.md:33` 而关闭（该独立提交属于对方 `DEP-ADM-04` 所称的「同等修复」，`RN-01` 作废；于首次 `DEP-08` 核对时提醒对方同步订正草稿中 `DEP-ADM-04` 现状）；② 共用迁移号池（其 `DEP-ADM-05` 同样取开工时 journal 末项 + 1）；③ 共写 `docs/plan/plan-status.md` 与 `docs/plan/README.md`；④ 其代码卡采用逐卡独立双仓发布，与本计划 `REL-01` 跨计划排他期（期间不插入其它发布切片）存在窗口冲突（`DEP-08`） | ① 暂存 `docs/plan/README.md`、`docs/plan/plan-status.md` 前逐 hunk 核对 `libra diff --cached`，严禁混入对方计划的未入库改动或链接（G-10 / GC-12）；② 串行化发布窗口（`DEP-08`）：一旦本计划自链首 `RN-45` 推送起进入 **`REL-01` 跨计划排他期**（至 `RN-23` 版本发布点发布完成止），`plan-20261128-system-admin.md` 的版本发布切片须排在 `REL-01` 跨计划排他期结束之后（或在 `RN-45` 推送之前完成，或先由用户书面裁定双方顺序并做规范性修订）；`RN-45`（ER-01）与 `RN-23` 开工时各作一次 `DEP-08` 只读核对（检查对方是否已入库及是否处于发布期）；③ 迁移号按各自开工时 `_journal.json` 实际末项 + 1 核定，不覆盖已有迁移 |
| 后续计划（尚未成稿） | 承接移出的功能 | 按 DEP-04（`outgoing`）登记移交，范围见 DEFER-RN-21..DEFER-RN-26；后续计划的接手不阻塞本计划，本计划不为它们预留接口 |

## 评审结论与修订记录

| 维度 | 结论 | 修订动作 |
|---|---|---|
| 合理性 | 第一期只保留编辑器基础输入与反向链接，其余功能另立计划 | 用户 2026-11-27 的决定 |
| 可行性 | 每张代码卡落在 1–4 个具体目录内，其每条判据对应一个具名测试用例；文档卡与发布卡的判据按各自的只读命令或具名的人工核对验收 | 见各卡与粒度审计表 |
| 任务卡粒度 | 19 张 `implementation`/`migration` 卡按 G-03 独立可失败谓词计数后超过 8 项，均登记门族型验收 waiver（EX-01..EX-19）；RN-44（5/8）、RN-46（19/20）、RN-23（11/12）、RN-24（AC 10/12、VER 9/12）均在上限以内（原 RN-01 已因 `2e2100716e12` 作废，活动卡共 23 张）；无 L / XL 卡 | 全部 19 项 waiver 均有用户具名批准：2026-11-27 R2 会话批准首批 14 张门族卡（RN-25、RN-02、RN-33、RN-03、RN-34、RN-35、RN-26、RN-36、RN-04、RN-05、RN-41、RN-07、RN-43、RN-37），2026-11-27 R5 会话以「同意沿用 waiver」具名确认 R3/R4 新增超限的四张卡（RN-40、RN-42、RN-06、RN-08），2026-11-28 04:49:59 UTC 会话具名批准 R10 拆出的 `RN-45` 使用 `EX-19`。见「规则 waiver」表 |
| 依赖与顺序 | 全串行；代码块的显示、按键与字面量保护先于入口；反向链接的来源过滤先于摘要展示 | 「实施顺序」、各卡 Dependencies 与审计表由同一份数据生成 |
| 完整性 | 每张代码卡含测试并逐文件登记文档影响（含 E2E 目录） | 见各卡 |
| 安全性 | 文档来源（文档评论来源取其所属文档）不存在、已删除或不可读时整条不返回，也不读取它的祖先；这一过滤先于摘要展示交付。Issue 与 CL 来源没有权限模型，沿用既有的直接放行 | RN-44；ADR-RN-09；GC-07 |
| 功能正确性 | 拆分按光标分界保持内容；转换只由本地键入触发；代码内文本不被改写；合格来源的来源块缺失或父链中断时回落为文档级链接 | RN-25、RN-02、RN-26、RN-43 |
| 接口兼容 | 不删除公开导出；具名兼容类型的新增成员都是可选的，数据库新增的列可空；直接从表对象推导的查询行另有一个必填键的变化（见本行后文）。具名兼容类型上的新增只有可选成员，没有新的导出函数：`@megaui/ui/content/editor` 导出的 `QuickCommandsPluginLabels` 增加可选标签（RN-03、RN-34、RN-04）；`@megaui/engine` 的 `BacklinkItem` 增加两个可选字段（RN-43；包根导出的 `LinksRepo`、`ExtractedContentLink` 与包内 `services/docs/index.ts` 导出的 `LinkTargetRow` 均不变）；`@megaui/database` 的具名别名 `MegaContentLink` 接受旧对象（RN-07-12）；直接从表对象推导的查询行（`typeof megaContentLinks.$inferSelect`）新增必填键 `sourceBlockId`；patch 兼容性待 RN-23 按受支持的调用范围裁定，不足时按模板 G-12 阻断。`@megaui/engine` 包根导出的既有函数不改签名（来源块提取与祖先读取用包内函数实现）。既有行为改变的有下列各处，都列入 RN-23 的兼容审计：`@megaui/ui/content/editor` 导出的 `$splitMegaBlockAtSelection`：签名不变；直接调用时改为保持内容的拆分（RN-25）。`comment` 与 `chat` 的按键入口不变；同一入口导出的 `BlockStructurePlugin` 与 `BlockFocusPlugin`：不经 `MegaContentEditor` 单独挂载时，它们的 Enter 使用新的拆分（RN-25）；`@megaui/ui/content/reader` 的 `useBlockDeepLinkHighlight`：滚动前临时移除目标各级祖先的 `data-collapsed`；`block` 变化或卸载时立即清除上一个目标的高亮（RN-37）；旧标签引用的归一化在 `comment`、`chat` 与阅读组件中也保留代码字面量末尾的 `#`（RN-26；同时仍将后继旧标签升级为 `tagPrefix: "inline"`，例如旧文档中行内代码 `C#` 紧邻旧标签 `Planning` 时可见文本将由 `C#` + `Planning` 变为 `C#` + `#Planning`，属保护代码原文的有意取舍，已同步纳入 RN-23 兼容审计）；共享命令中消费普通块行首 Markdown 前缀时保留其余行内内容文字与格式位（RN-26，对三个 preset 均生效，属已接受的共享行为改进）；所有阅读界面中的编号项由只显示「. 」变为显示序号，含嵌入与其它只读界面（RN-05；此前没有代码写出 `data-list-index`）；文档来源条目的 `href` 在可定位时由文档级地址变为带块参数的地址（RN-43）；来源文档已被软删除的条目不再返回（RN-44）；公开函数 `countReadableBlockReferences` 不再计入已软删除的来源（RN-44） | RN-25、RN-03、RN-34、RN-26、RN-04、RN-05、RN-07、RN-42、RN-08、RN-44、RN-43、RN-37；RN-23 的兼容审计 |
| 数据流与控制流 | 迁移只加可空列，带重跑与中断恢复判据；写入与迁移分卡 | RN-07、RN-42 |
| 性能与容量 | 祖先读取的取回量不随无关兄弟块增长；一次调用至多 200 个键、至多 2 条 SQL，每个键至多上溯 64 层 | RN-08 |
| 可靠性与容错 | 已应用的迁移只前滚（RN-07）。另有不含 schema 迁移的卡也只前滚或条件只前滚：无条件只前滚的 RN-26（已保存的代码内容依赖它的保护）、RN-44（安全过滤不撤回）与 RN-24（发布记录只追加订正）；条件只前滚的 RN-45（自首张消费脚本的 RN-02 交付起）、RN-25 / RN-40 / RN-02 / RN-35（自 RN-26 交付起随 RN-26 保留，见 ADR-RN-08）与 RN-46（自 RN-23 记账提交 R 推送起保留操作文档）。发布未完成时的处理见 RN-23 的 `Rollback mode` | RN-07、RN-45、RN-25、RN-40、RN-02、RN-35、RN-26、RN-44、RN-46、RN-23、RN-24 |
| 可维护性 | 计划各处的卡片数据由一份定义生成；每条判据有稳定编号 | 见各卡 |

### 修订历史

| 时间 | 触发 | 变更内容 | 原卡 → 新卡 | 受影响的引用 |
|---|---|---|---|---|
| 2026-11-26 10:16:46 UTC | 用户要求把差距分析的 P0 项整理成计划 | 成稿（草稿） | N/A → RN-01..RN-22 | 全文 |
| 2026-11-26 10:25:21 UTC | 用户要求按 Libra 最新计划模板核对并更新模板后修订本计划 | 改按模板 v2.6 | 无 | 全文 |
| 2026-11-26 11:01:39 UTC | 评审前自查 | 发布方式暂定为逐卡独立发布，撤销 OPEN-01 与 DEP-01 | 无 | 发布分组、字段默认 |
| 2026-11-26 11:10:31 UTC | 用户指示 | 用户原话「改为末尾只发布一次」；对「各任务卡完成时是否仍逐卡推送 megaui main」的提问，用户选择「逐卡推送 main」。登记 REL-01 | N/A → RN-23、RN-24 | 发布分组、各卡发布字段 |
| 2026-11-26 11:39:19 UTC | Codex R1 `FAIL` | 按 R1 修订并拆分为 34 张卡（RN-02 → RN-33；RN-03 → RN-34；RN-04 → RN-35、RN-26、RN-36；RN-08 → RN-37；RN-10 → RN-27、RN-28、RN-39；RN-15 → RN-29；RN-19 → RN-31；新增 RN-25；RN-09、RN-21 改为 spike；RN-11、RN-20 作废） | 见左 | 全文 |
| 2026-11-27 07:45:38 UTC | Codex R2 `FAIL`（9 个范围全部 `FAIL`）；用户 2026-11-27 的两项决定：对「是否具名批准这些卡使用模板的 G-03 门族型验收 waiver」选择「批准 waiver」，对「是否把这份计划缩小为第一期」选择「缩小为第一期」 | 缩小为第一期：移出 RN-09、RN-10、RN-12..RN-19、RN-21、RN-27、RN-28、RN-29、RN-31、RN-39（转 DEFER-RN-21..26）；RN-22（差距清单复核）作废；RN-01 由差距清单改为文档门前提的修复。拆分：RN-04 → RN-40；RN-05 → RN-05、RN-41；RN-07 → RN-07、RN-42；RN-08 → RN-08、RN-43。代码块相关卡改为先显示、按键与字面量保护，后开放入口。每条判据改为具名用例并登记 EX-01..EX-14；E2E 改为只对联调栈执行；REL-01 改为引用模板 G-12 的 megaui 成员推送变体；RN-23、RN-24 按提交前、发布动作、推送后分阶段重写 | 见左 | 全文 |
| 2026-11-27 08:14:07 UTC | Codex R3：模板（T）与卡片范围 CA、CB、CC 为 `FAIL`；计划结构（S）与卡片范围 CD、CE 因 Codex 用量上限中断，没有结论（见「Review log」） | 按 R3 已返回的条目修订：RN-40 提前到 RN-34 之前并覆盖分割线；编号序号改由 `data-list-index` 给出（ADR-RN-02）；RN-26 的恢复方式改为只前滚；RN-01 的判据带编号与只读命令；RN-07 的迁移编号改为 journal 末项的下一个（撰写时为 `0028`）；RN-08 增加键数上限，RN-43 分批读取；RN-37 接管既有分组 E2E 的定位；Vitest 命令统一带 `--reporter=verbose`，单条用例的筛选参数按运行器区分；RN-23 的候选冻结与状态提交改为不冲突的顺序；`EX-*` 清单随判据增减变为 EX-01..EX-16（新增 RN-40、RN-42） | 卡片顺序：RN-40 移到 RN-34 之前；无新增或删除的卡 | 全文 |
| 2026-11-27 11:10:29 UTC | Codex R4：七个范围（T、S、CA–CE）全部为 `FAIL`，共 4 条 P0、114 条 P1 | 计划结构（S）：ER-01 的出站范围改为按远端实际提交号比对完整的提交清单；ER-04 按模板 G-12 megaui 成员推送变体的六步重写推送门，增加候选冻结与最终树复核，并按卡型写明 A / B、C、D 的归属、远端运行的定位方式与状态路径；ADR-RN-09 改为「先按来源资格丢弃、再对合格来源定位或回落」的两步规则，写明标题链接与条目链接的分工、只读用户在折叠祖先下的定位与包内实现的公开契约；ADR-RN-08 与 REL-01 写明恢复后必须保留的保护代码；登记 DEP-04（`outgoing`）与状态索引的内容；订正事实基线的四行与若干锚点、E2E 门的宿主环境变量、ER-14 的清理范围，以及 R2 行中 RN-22 的处置（作废，不是移出）；审计表与「规则 waiver」表随卡片数据重算，判据按独立谓词拆细后各卡的判据数为 RN-01 17、RN-25 27、RN-02 22、RN-33 15、RN-03 17、RN-40 16、RN-34 25、RN-35 26、RN-26 31、RN-36 22、RN-04 24、RN-05 18、RN-41 15、RN-07 20、RN-42 15、RN-08 15、RN-43 29、RN-06 11、RN-37 24，RN-23 7、RN-24 8，RN-23、RN-24 的行按重写后的两卡与 G-04 更新（生产落点与生产文件都记 0）。模板：成员推送在 G-12 megaui 变体中只定义一次（六步），质量门运行的 C / D 归属、`main` 冻结的起止、发布失败的四种情形与「需要第二个版本时发布组记为 `blocked`」各只在一处定义。卡片：RN-01 的每条判据对应一条整行匹配的只读命令，并补上会话签发所需的两个环境变量；RN-02、RN-03、RN-04 把根级段落的归一化扩大到根下全部段落（混合的根无法保存）；RN-34 与 RN-04 改为「有聚焦目标时只有严格后代可以插入」；RN-40 逐条列出分割线在编辑与阅读视图的折叠、聚焦判据；RN-35、RN-41、RN-26 中依赖真实输入路径的判据移到浏览器用例；RN-26 的写集加入旧标签引用的归一化，并写明任何不带该保护的可写 Web 构建都会改写已保存的代码块；RN-05 的序号计算函数移到编辑器与阅读组件共用的位置，并覆盖只读侧栏；RN-06 移到 RN-43 之后（先过滤来源、再展示摘要）；RN-07 增加 Drizzle 定义、快照与索引清单的判据和两条只读的恢复验证命令；RN-08 改为包内函数；RN-43 以同一组过滤夹具分别核对响应与祖先读取的键，并核对去重与分批；RN-37 让只读用户在折叠祖先下也能定位。发布与收尾：RN-23、RN-24 的判据编号并标明核对阶段；每次推送 tag 之前复核两仓 HEAD 与最新质量门；GitHub Release 放到两仓 `release-gate` 成功之后；发布说明写明不支持把 Web 回退到本版本之前的构建；恢复方式按远端状态分项；回退以构建为单位。 | 卡片顺序：RN-06 移到 RN-43 之后；没有卡片增删 | 全文 |
| 2026-11-27 11:58:58 UTC | Codex R5（应用户要求再次完整评审）：`FAIL`；用户 2026-11-27 以「同意沿用 waiver」确认 R3、R4 修订中新超限的四张卡（RN-40、RN-42、RN-06、RN-08）沿用其对门族型验收 waiver 的批准 | 计划结构（S）：「执行检查必备需求」改为引用模板条款并只列 megaui 的参数；分支推送前先核对推送源就是受审提交；候选改为单一的待提交树，门的结果由下一张卡补记；E2E 改用每次运行专属的 Compose 项目，清理不再触及共享项目；mega2 分支部署的运行被后继部署取代后不得重跑；版本面提交 M 与两仓的发布候选分开登记；ADR-RN-08 按 RN-26、RN-04 的交付点划分恢复方式，ADR-RN-09 统一条目链接与回落的条件并增加来源过滤的恢复不变量；数据库前置分为三类，契约套件的命令不再带 `RN_PG_URL`；审计表的 `recovery` 列与两张发布卡的行改为直接取自各卡的 `Granularity` 行；本轮修订后各卡的判据数为 RN-01 16、RN-25 28、RN-02 25、RN-33 15、RN-03 17、RN-40 17、RN-34 25、RN-35 28、RN-26 31、RN-36 22、RN-04 24、RN-05 19、RN-41 15、RN-07 20、RN-42 16、RN-08 16、RN-44 7、RN-43 24、RN-06 11、RN-37 21，RN-23 7、RN-24 8。修订方法：本轮起优先收窄承诺与去掉重复表述——不属于卡片行为轴的边角情形写入各卡的 Out of scope 并登记为剩余风险，计划中复述模板的地方改为引用模板条款。模板：发布候选在 C ⑥ 固定为两仓各一个提交；发布中断与 D 失败的处理并为一段、四种情形；D 延期的范围只在 waiver 白名单一处定义；ER-07 改为先取日志再判定的命令块。卡片：RN-01 改为在替身命令下实际执行 runbook 的代码块来核对调用顺序与导出的环境变量，并改为只前滚订正；RN-25 只处理已有的大纲块；RN-03、RN-34、RN-04 的动作限定在大纲块自身的正文或根级段落内触发；RN-26 的恢复规则改按「任何保留使用的库保存过代码块或带行内代码格式位的文本」判定，原 RN-04-14 移为 RN-26-01、RN-26-16，止损方式统一为整卡 revert RN-04；RN-05 由阅读组件用同一个函数计算序号；从 RN-43 拆出 RN-44（来源资格过滤及其对块引用计数的影响），RN-43 只保留来源块定位；RN-37 不再改动聚焦插件。发布与收尾：RN-23、RN-24 与收尾各节按模板本轮的条款和上述规则对齐。 | RN-43 → RN-44（来源资格过滤拆出，排在 RN-43 之前）、RN-43（定位） | 全文 |
| 2026-11-27 12:32:52 UTC | Codex R6：`FAIL` | 计划结构（S）：E2E 联调栈的命名、守卫、启动与清理改为只在一处定义的分步命令——项目名用 UUID，网络名在第二条语句里取自项目名，两个 megaui 镜像改用本次运行专属的名字，守卫在每条 Compose 命令之前执行；mega2 分支部署的运行不再由人手动重跑，失败时以后继部署或具名批准的延期了结；来源过滤（RN-44）改为只前滚，ADR-RN-09、GC-07 与 REL-01 不再有撤回它的序列；ADR-RN-08 的恢复条件改按 RN-26 交付前、自 RN-26 交付起、RN-04 交付后三个时点，不以数据库里存了什么为条件；成员推送门失败后经修复成功的记录方式、发布候选各对象的登记时点、标题链接对非文档来源保留原地址、宿主签发会话的认证模式、适用范围中的共享归一化文件与公开契约清单各订正一处；本轮修订后各卡的判据数为 RN-01 12、RN-25 28、RN-02 26、RN-33 15、RN-03 17、RN-40 17、RN-34 25、RN-35 27、RN-26 31、RN-36 22、RN-04 24、RN-05 19、RN-41 16、RN-07 21、RN-42 16、RN-08 16、RN-44 7、RN-43 26、RN-06 11、RN-37 22，RN-23 10、RN-24 6。模板：已确认有问题的发布先取消并停止创建 Release、再盘点；中断后续推按远端已有 0、1、2 个 tag 分别处理，推送或创建 Release 之前都要重新确认 C ⑥；`quality` 结果按推送的角色只归入一处；「发布点的 D 已解决」只定义一次；分支部署不手动重跑的规则写入 D 组表。卡片：RN-01 的 runbook 改为引用同一套联调栈变量与启动命令，变量缺失或不一致时不执行任何 Compose 命令；代码保护链上 RN-25、RN-02、RN-40、RN-35 的回退条件统一为「仅在 RN-26 交付之前」；RN-34、RN-04 的 `/` 菜单不新增参数，改为读取聚焦插件已生效的聚焦状态；RN-35 中依赖浏览器选区的删除判据移到浏览器用例；RN-44 改为只前滚；RN-43 不改动公开的仓库行类型，改用包内查询读取来源块；RN-07 增加公开行类型保持可赋值的判据与单条只读的恢复查询。本轮另有若干边角情形以收窄承诺处理并登记为剩余风险。发布与收尾：第二个 tag 推送后成对复核两仓的 tag 对象；架构不符的版本 manifest 归入模板的失败情形 ③；RN-23、RN-24 与收尾各节按模板本轮条款对齐。 | 计划结构部分没有卡片增删 | 全文 |
| 2026-11-27 13:02:20 UTC | Codex R7：`FAIL` | 计划结构（S）：E2E 联调栈改为唯一的一份脚本，从取名到清理与运行 spec 都在其中——四个要构建的服务（含 `mega2`）都用本次运行专属的镜像名，守卫核对 Compose 实际解析出的项目、网络、卷、镜像名与构建目录，各项占用查询的失败不再被当作空闲，清理只删除本次创建的资源；REL-01 的成员推送记录改为引用推送门的两种通过形式，创建 Release 的前提改为引用模板 C ⑧ 的正常路径，并写明 R 已推送而 M 未创建时基线前移的恢复；RN-24 改为只前滚订正；ADR-RN-09 写明结果集始终来自调用方传入的仓库、来源块只由默认仓库给出，以及 RN-44 交付前后各自的恢复门；文档类型门与目录链接的核对不再依赖只遍历 `docs/` 的检查器；接口兼容清单按各卡的最新设计订正；本轮修订后各卡的判据数为 RN-01 7、RN-25 28、RN-02 26、RN-33 15、RN-03 17、RN-40 17、RN-34 25、RN-35 27、RN-26 31、RN-36 23、RN-04 24、RN-05 20、RN-41 16、RN-07 21、RN-42 16、RN-08 16、RN-44 8、RN-43 28、RN-06 11、RN-37 22，RN-23 10、RN-24 6。模板：每次分支推送之前的出站范围核对在 C ⑥ 只定义一次；每创建一个 Release 之前都重做成对的 tag 核对并重新确认 C ⑥；失败情形 ③ 增加「tag 已推送而运行未触发」并分两步盘点；修复链条在情形 ④ 只定义一次；提交号取自提交命令的输出。卡片：RN-01 的 runbook 命令块改为与本计划「E2E 联调栈」脚本逐字相同，以对比而不是替身运行来验收；RN-36 不再给四个菜单插件增加公开属性，改为读取编辑器容器上已有的预设标记；RN-05 的阅读组件对所有调用都按正文计算序号；RN-44 增加 Issue 目标一例，判据达到 8 条上限；RN-43 说明结果集始终来自调用方注入的仓库，默认仓库之外回落为文档级链接；RN-07 的恢复查询增加「账本已越过本迁移」的只读出口。另有若干边角情形以收窄承诺处理并登记为剩余风险。发布与收尾：`main` 的冻结延长到两仓 Release 都已创建并核对；重跑发布任务前同时核对 `v<version>` 与 `<version>` 两种不可变镜像标签；RN-24 改为只前滚订正；登记 DEP-05（megaui `main` 相对上一稳定版删除了 `workspace/agent` 两个页面，阻断的是 RN-23 的兼容审计）。 | 计划结构部分没有卡片增删 | 全文 |
| 2026-11-27 13:33:59 UTC | Codex R8：`FAIL` | 计划结构（S）：E2E 联调栈的脚本补齐本轮指出的缺口——先确认 Docker 端点是本机的 unix socket，UUID 单独取得并校验后再派生项目名，守卫改用显式失败分支逐项核对四个服务的镜像名、构建目录、Dockerfile 与 target，占用检查按名字而不只按标签，启动后核对四个固定端口与数据库实例都属于本项目，密钥改为按变量名循环读取，镜像清理的失败不再被吞掉；各卡的 E2E 行统一写作 `bash "$RN_E2E_RUNNER" <spec>`；发布窗口增加「所有有写权限的一方都已进入冻结窗口」的前提，版本镜像的运行在不可变标签出现后不再重跑，RN-24 改为在 C 已取得且 D 已解决之后开工，发布尝试终止时的记录另有入库载体；ADR-RN-09 订正非默认仓库的地址规则与重复引用的逐行关联；接口兼容清单补入旧标签归一化，并把推导行类型的 patch 兼容性留给 RN-23 裁定；本轮修订后各卡的判据数为 RN-01 5、RN-25 28、RN-02 27、RN-33 16、RN-03 17、RN-40 17、RN-34 25、RN-35 27、RN-26 31、RN-36 23、RN-04 24、RN-05 20、RN-41 16、RN-07 21、RN-42 16、RN-08 16、RN-44 8、RN-43 29、RN-06 11、RN-37 22，RN-23 10、RN-24 6。模板：出站范围核对改为发布者独占检出中的六步（含祖先关系与推送前后对源引用的核对）；打 tag 之前须取得两仓 `main` 全部写入方的冻结窗口；任一不可变版本标签存在后不再重跑发布任务；恢复按已登记的发布证据进行；按到达的步骤区分 C 与 D。卡片：RN-01 改为把 runbook 整节与本计划的联调栈脚本逐字节比对，判据减为 5 条；代码块相关各卡把「空代码块」统一定义为归一化后没有任何子节点，RN-35 以只含图片的代码块验证退格不删除它；RN-02 增加侧栏镜像中键入的判据；RN-33 增加第二个历史版本的判据；RN-43 增加公开响应类型保持可赋值的判据，并以四个公开列相同而来源块不同的两行检出定位数据的错配；卡片的 E2E 验证命令统一写作经联调栈脚本运行。本轮另有若干边角情形以收窄承诺处理并登记为剩余风险。发布与收尾：RN-23 增加冻结窗口的进入条件（由用户作为仓库所有者确认并登记）、创建每个 Release 之前读取两仓发布任务的当前结果、打 tag 之前确认不可变镜像标签都不存在，并写明 Docker D 成功之前两仓 `main` 都不应前移；RN-24 的三条索引核对改为具名的人工核对。 | 计划结构部分没有卡片增删 | 全文 |
| 2026-11-27 14:08:59 UTC | Codex R9：`FAIL` | 计划结构（S）：凡用到 Docker 的门增加一项共同前置——Docker 端点必须是本机的 unix socket，并固定给当次 shell 及其子进程；E2E 联调栈的脚本把已核对的端点固定给全部 `docker` 调用，Compose 配置只解析一次并冻结成文件、其后的启动、查询与清理只读这份文件，UUID 按分组校验，标签查询逐条检查，探活与等待都有时限，清理之后用启动前的同一份清单复查容器、卷、网络与镜像确已删净，对象存储的公开地址改由桶名推出（脚本不再含品牌守卫禁止的字面串）；版本镜像的目标改为按 workflow 的算法从检查时读取的仓库变量算出，并在第一个 tag 推送前复读；成员推送门的登记分为三种情形；发布尝试在取得 C 之后终止时由状态同步提交登记各卡的 `remote-pending`；冻结窗口区分必需的部分与所有者是否确认延长；接口兼容摘要不再称「新增的只有可选成员」，并补入两项公开导出的行为变化；随模板本轮的修订，megaui 推送步骤改为五步（推送包含在 C ⑥ 的核对之内），新增 DEP-06（megaui `main` 须受保护，不能被删除或强制改写），失败处理、冻结窗口与「缺失」的口径改为引用模板；本轮修订后各卡的判据数为 RN-01 5、RN-25 28、RN-02 27、RN-33 16、RN-03 17、RN-40 17、RN-34 25、RN-35 27、RN-26 31、RN-36 23、RN-04 24、RN-05 20、RN-41 16、RN-07 21、RN-42 16、RN-08 16、RN-44 8、RN-43 30、RN-06 11、RN-37 22，RN-23 10、RN-24 6。模板：「发布中断与 D 组失败的处理」改为一条原则（未确认是永久性问题就停住、登记、等待）加七种确认的终止情形；发布者独占的检出与暂存区成为 C ③–⑥ 的前置，并核对提交的树等于提交前登记的树；megaui 推送步骤合并为五步；交付分支须受保护，不能被删除或强制改写；冻结窗口同时禁止他人重跑或取消固定提交上的运行。卡片：RN-01 的比较改用逐字节的 `cmp`；RN-25 写明导出的拆分函数直接调用时的行为；RN-26 与 RN-05 不再在联调栈验证「保存后在新页面重新打开」，改为核对页面的保存请求；RN-34、RN-04 的「没有该项」判据改为在菜单打开时判断；RN-40 写明把代码块的块 ID 写到 DOM；RN-43 增加 Issue 与 CL 目标上祖先读取的键的判据；RN-07 的「已应用」按账本末行分两种情形定义。本轮另有十余项边角情形以收窄承诺处理并登记为剩余风险。发布与收尾：RN-23 的镜像名按工作流的算法由仓库变量现读现算并在第一个 tag 推送前复读；每次复核要求同一次运行、同一次尝试；发布说明草案登记摘要并在创建 Release 前核对；`Rollback mode` 缩短为指向模板加本计划参数。新增外部前置 DEP-06（megaui `main` 的分支保护，由仓库所有者设置）。 | 计划结构部分没有卡片增删 | 全文 |
| 2026-11-28 01:46:34 UTC | Codex R10：七个范围全部为 `FAIL`，共 6 条 P0、78 条 P1（P1 的条数连续四轮在 73 至 85 之间）；用户 2026-11-28 决定调整结构，原话是「按结构调整继续」 | 结构调整有三项。其一，E2E 联调栈的脚本移出计划，改由新卡 RN-45 作为代码交付并测试（`scripts/e2e-live-stack.sh`），RN-01 缩小为文档链接检查的修复；计划里的 E2E 门只写运行方式，它所依赖的性质以 RN-45 的判据为准。其二，发布过程改为引用：「执行检查必备需求」只留 megaui 的参数，规则指向 megaui `AGENTS.md` 与模板；删去本计划自己复述的出站范围核对、发布候选与冻结窗口的细则、镜像重跑与镜像名的读取规则；REL-01 只留用户指示、成员、唯一发布点、收口卡、成员不碰版本面与一条失败处理的指引。其三，模板 v2.6 缩小为与 Libra 模板的对照、最小的 megaui 成员推送变体与几处独立订正，发布并发与恢复方面的问题在模板中登记为已知的存量问题，另行修订。随之撤销 DEP-06（模板不再要求分支保护；事实保留在「事实基线」，风险登记在「风险登记」）；用到 Docker 的门只留一条执行者前置，socket 转发登记为已接受的残余风险；既有夹具遗留的匿名卷无法证明归属、不由本计划自动清理，登记为已接受的剩余风险并由 daemon 所有者自行处置（ER-14）。R10 计划结构（S）的 12 条意见中，1、3、5、6、9、10 因所指的文字已删除而不再适用，2、4、7、12 已按上述方式处理，8 随 RN-26 不再公开导出该函数而关闭，11（RN-24 登记 run attempt）交由发布卡的修订处理。本轮修订后各卡的判据数为 RN-01 2、RN-45 8、RN-25 28、RN-02 27、RN-33 16、RN-03 9、RN-40 10、RN-34 15、RN-35 13、RN-26 17、RN-36 5、RN-04 8、RN-05 9、RN-41 7、RN-07 12、RN-42 13、RN-08 12、RN-44 5、RN-43 15、RN-06 7、RN-37 12，RN-23 11、RN-24 10。模板：v2.6 收回到与 Libra 模板的对照、最小形态的 megaui 成员推送变体和若干独立的小修正；第 4 至第 9 轮为发布过程的并发与恢复增加的条文全部恢复为 v2.5 的文字，并在模板中登记为第四项存量问题，另行修订。卡片：新增 RN-45 交付联调栈运行脚本及其测试，RN-01 缩为只修复文档链接检查；其余各卡把逐字段的判据改为对整个结果的判据并去掉若干机制（代码块不能成为聚焦目标；RN-35 只管按键事件；RN-36 不新增公开属性；RN-05 不再专门处理只读侧栏；RN-26 的共享函数不公开；RN-07 的恢复判断简化为三种结果；RN-43 对非默认仓库不承诺定位），被去掉的情形登记为剩余风险。发布与收尾：RN-23、RN-24 改为按 megaui `AGENTS.md` 与模板既有条文发布，卡内只保留聚合守卫、兼容审计、版本值、发布说明等本计划特有的判据与参数；撤销 DEP-06，megaui `main` 没有分支保护一事改记为事实与风险。 | 新增 RN-45（自 RN-01 拆出，G-09）；成员卡由 20 张变为 21 张 | 全文 |
| 2026-11-28 02:44:48 UTC | 用户指示参照模板 v2.6 后缀规则按实际交付功能为计划文件改名 | 文件名由 `plan-20261126.md` 改为 `plan-20261126-docs-editor-input-backlinks.md`，同步更新正文 33 处自引用与 `docs/plan/README.md` 索引链接 | 无 | 共享记账文件、DEP-02、各卡写集与 RN-23 / RN-24 / 追溯表、`docs/plan/README.md` |
| 2026-11-28 04:20:19 UTC | Codex 与 Claude R11 全量 6 范围只读评审（0 P0；Claude CB/CD `PASS`，其余 `FAIL`） | 按 R11 全部 P1 与 P2 修订：① 登记本计划作为本仓 `plan-template.md` v1.0 生效前的存量草稿例外——继续沿用 `../mega2/docs/plan/plan-template.md` v2.6（预期迁移时机：若开工前 mega2 v2.6 未入库或本计划下次大修，经规范性修订并复审 `PASS` 后迁至本仓 v1.0），统一 DEP-03 与 `plan-status.md` 单一解除口径；② 登记 `docs/plan/plan-status.md` 同提交更新义务，将三份共享记账文件（本计划、`plan-status.md`、`README.md`）同步至全部 23 张卡写集、RN-23/24、追溯表与完成判据，并同步更新 `AGENTS.md`「计划维护」；③ 按 G-03 独立谓词复算并显式标注全部 19 张门族卡的谓词数，恢复/补登 EX-15..EX-19，拆分 RN-01-03、RN-33-17..18、RN-03-10、RN-40-11、RN-34-16、RN-35-14、RN-04-09..11、RN-41-08..11、RN-07-13..14、RN-43-16..19、RN-06-08；RN-23（10/12）与 RN-24（6/12）将 ER-04/ER-08/G-12 通用项归入发布/收口步骤；④ 补强候选一致性（脏工作区隔离检出）、远端运行 `--branch`/`--event push`/`attempt` 过滤、`mono-engine-deploy.yml` 适用 D 项门控、DEP-05 三项可核验凭据、RN-23 未完成状态同步提交与旧 Web 跨迁移边界；⑤ 修正故障恢复矩阵 RN-07 诊断顺序、RN-45 内存 `-f -` 配置/零删除/超时/第四清理路径/TEST-CATALOG 49–76 行范围、RN-36-02 B-pending 窗口与 RN-35 依赖、RN-26-01/16 保存标记、RN-41 comment/chat Enter+Backspace、RN-08-12 跨来源干扰父行、RN-43-01 旧键语义与运行时四键投影、RN-34/03/04 触发块块首宏边界与 RN-04 分割线聚焦说明；⑥ 补登 DEFER-RN-29..32 与 Review log「R10-CE 逐项」「R11 条目」 | 无（新增 RN-35 -> RN-36 依赖边） | 全文、`AGENTS.md`、`docs/plan/plan-status.md`、`docs/plan/README.md` |
| 2026-11-28 05:20:12 UTC | Codex 与 Claude R12 全量 6 范围只读评审（0 P0）；用户 2026-11-28 04:49:59 UTC 具名批准 `EX-19`（`RN-45`）；现仓迁移 `0028` 已被 `0028_issue_workflow_status` 占用 | 按 R12 全部 P1 与 P2 修订：① 登记用户 2026-11-28 04:49:59 UTC 对 `EX-19`（`RN-45`）的具名批准，并还原 2026-11-27 两次批准的准确范围；② 迁移基线与 `RN-07` 规范性修订为前项 `0028_issue_workflow_status`、候选新迁移 `0029_content_link_source_block.sql` / `meta/0029_snapshot.json`，同步事实基线（`956993339fc5`）、追溯表、故障恢复矩阵、风险登记、参数化发布说明第 ② 项与 `plan-status.md`；③ `mono-engine-deploy` 移除无条件后继替代，统一为三条合法路径（M 成功 / 两仓 `release-gate` 成功后按 ER-10 具名前滚修复 / 具名 D 延期）；锁定 RN-23 状态同步提交两个安全时点；RN-23 A 门纯粹化为 `8/12`（C② 与确切 R/M 打 tag 前复验归入发布步骤）；打 tag 前质量门查询对齐 `release-gate.mjs`（`--limit 1` + `--attempt`）；④ 补强候选一致性（`<tmp>/megaui`+`<tmp>/mega2`、只读树相等、`apps/web/.env` 隔离与 RN-45 `build.context` 守卫）、ER-07 无豁免必有 `gpgsig`、RN-45 回滚界限统一为 `RN-02`、RN-24 末端同步仅改总表与索引；⑤ 补强 RN-01 前滚哈希来源、RN-45 有效端点 argv+env / 单次配置解析与禁 `<<<` / 5 类残留 / `MEGA2_PUBLIC_BASE_URL` & `NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL`、RN-02 合法 12 位块 ID、RN-03/34/04 转换边界与 RN-34-16 焦点+模型断言、RN-36-02 双夹具拆分、RN-26-06 嵌套代码块、RN-41-10/11 完整正文基线、RN-07 恢复列定义 `text/YES/true` 核对、RN-42-05 根级表格引用、RN-08-12 跨 `source_type` CL 干扰行、RN-43-01/18/19 与 RN-05 可见序号读取方式；⑥ 全部 23 张卡按统一保守口径逐条显式标注并重算 G-03 独立谓词数（RN-01 `3/20`、RN-44 `5/8`、RN-23 `8/12`、RN-24 `11/12`，EX-01..19 全同步），按原报告 `r10/CE.out.md` 逐号校准「R10-CE 逐项」（`1 P0 / 13 P1 / 4 P2`）并登记「R12 条目」 | 无（RN-23-04/05 迁入发布步骤，编号不复用） | 全文、`docs/plan/plan-status.md`、`docs/plan/README.md` |
| 2026-11-28 06:02:38 UTC | Codex 与 Claude R13 全量 6 范围只读评审（0 P0；Claude `S`/`CA`/`CB`/`CC` 四个范围 `PASS`）；现仓迁移 `0029` 已被 `0029_issue_public_id`（`4a9b4b92accb`）占用 | 按 R13 全部 P1 与 P2 修订：① 刷新仓库基线至 `4a9b4b92accb`，迁移基线与 `RN-07` 规范性修订为前项 `0029_issue_public_id`、当前候选 `0030_content_link_source_block.sql` / `meta/0030_snapshot.json`（追溯表与收尾章节同步参数化）；② 补齐「与其它计划的关系」及 `REL-01` 对 `plan-20261128-system-admin.md`（`DEP-ADM-04`/`DEP-ADM-05`、共享记账 hunk 核对与发布窗口串行）的协调；③ 候选一致性改为原 megaui 与临时 megaui 两份检出均暂存 `--cached` 比对 + 全量 `.env*` 检查 + `mega2` 干净基线 SHA，DEP-02 增加暂存内容差异核对；④ 区分全量 Vitest 条件跳过（`smoke-login`/`contact.live.q2`）与必需用例零跳过；打破 B 门对 RN-23「发布步骤」的循环引用；⑤ 补强 RN-01 前滚确定性整行派生、RN-45 临时同级沙箱/大写 UUID 转小写/物理路径逐服务 `build.context`/单次运行 4 镜像去重/`POSTGRES_USER`/全失败路径零 `pnpm` 与假凭据保密/`TEST-CATALOG.md` 基线逐字保护、RN-33 SPA `window` 哨兵、RN-03/34/04 `BlockEmbedPastePlugin` 边界、RN-40 专用叶子块标记与行内 `<code>` 负例及 `descendant` 展开/折叠验证、RN-34-10 混合根夹具与 RN-34-16 独立谓词复算、RN-35-07 TODO 父块状态宏夹具、RN-26 空格前缀 `document` 门控与选区锚点、RN-36-05 全输入窗口零搜索请求、RN-05-02 伪元素可见性读取、RN-41-04 拆分前后完整正文、RN-43 同文双块多重集匹配与空仓库零 `mega_content_links` SQL 及 `issueNumber` 参数名、RN-37 阅读子组件调用 hook；⑥ RN-23-07 迁移区间改为截至确切 R 的 `_journal.json` 末项，C② 增加 M 父提交等于审计终点核对，第 3 步重定义 R/M 时要求重跑 A 门与 ER-05 且 mega2 侧重生成纯版本面 M；⑦ RN-24 将原 RN-24-04 归入收口步骤并修正 A 门时序（`AC=10/12; VER=10/12`，不复用编号），末端补记逐字对齐模板第 49 行（含次工作日观察期限、`cancel-in-progress` 推送约束及允许例行同步更新计划正文 RN-24 终态三字段）；⑧ 全文重算 G-03 谓词并同步 EX-01..19、审计表、状态总表与索引，修复 R12 CB 行未转义竖线并登记「R13 条目」 | 无（RN-24-04 迁入收口步骤，编号不复用） | 全文、`docs/plan/plan-status.md`、`docs/plan/README.md` |
| 2026-11-28 07:04:05 UTC | Codex 与 Claude R14 全量 6 范围只读评审（Codex `S`/`CE` 各报同一条 P0；Claude `CA`/`CB`/`CD` `PASS`，`CC` 超时）；仓库基线前进至 `afc143c62530`（journal 末项仍为 `0029_issue_public_id`） | 按 R14 全部 P0、P1 与 P2 修订：① 刷新仓库基线至 `afc143c62530`；修复 P0（`RN-23-01` A 门使用并登记 `RN-23-03` 审计的 `mega2` 审计终点 SHA，C② 核验 `M` 父提交等于该 SHA，仅 C 阶段第 3 步使用确切 `R`/`M`）；② 从 `RN-23` 拆出 `docs` 卡 **`RN-46`**（`11/20`，`no-release`）承接 `docs/implementation/document-page-features.md`「一期升级与止损说明」静态正文，使 `RN-23` 降回 `9/12` 严格满足 G-03 且无豁免（退役 `RN-23-08`，不复用；全计划 24 张活动卡、22 张前置卡）；③ 候选一致性与两仓 `.env*` 检查改为仅放行受控未改动的 `./.env.test.example`（`.libraignore:68-76` 与 `../mega2/.libraignore:32-34`），双端暂存相等改用 `libra diff --cached --name-status` + `libra ls-files -s`（兼容共写文件含并行计划未暂存 hunk），明确评审前冻结候选、通过后原样提交；④ 完成契约全量 Vitest 改用可复算 `rg -n 'skipIf\(' apps packages tests` 口径并列全确切 4 个受控 opt-in/live-probe 套件（含 `contact.live.q3` 与 `mega2/live.contract`）；登记 `DEP-07` 与 `plan-status.md` 同步、`cancelled` 推送门与 RN-24 推送后四分支（彻底消解次工作日观察 vs `cancel-in-progress` 与失败/未触发闭环）；⑤ `RN-23` 第 1 步补齐 megaui 侧 `R 父提交 == 审计终点 SHA` 对称核对、第 3 步区分原 `M` 未推/已推分支、刷新基线规则；`RN-24` 将「完成判据」显式划分为 9 项前置已达成 + 5 项 `[末端补记]`（含最终 ER-05 `PASS`），消除评审前自证与评审后改候选项；⑥ 卡片精细修复：`RN-01` 前滚禁用自引提交 SHA 与 diff 文件头过滤；`RN-45` 锁定确切 4 服务 `build:` 集合拒绝 `git-cli`、补 `--profile app --profile web` 与重定向白名单、`psql` 挂起超时、`-g '<编号>'` 透传、非 `pnpm` 子进程敏感凭据检查与 `TEST-CATALOG.md` 第 77 行保护；`RN-02`/`RN-34`/`RN-35` 改用 `vi.mock("@megaui/core", ...)` 且 `RN-34-10` 固定顺序；`RN-03`/`RN-34`/`RN-04` 补齐 `AutoLinkPlugin` 边界、`RN-03` VER 补 `:196` 人工核对（`3/8`）与 `RN-03-06` 复算（6 项）；`RN-35` TODO 守卫限定 `document` preset、`RN-35-04` 文本前导 `\t`、`RN-35-06` 复算（9 项）；`RN-26` 覆盖无 `text/plain` 富文本粘贴空操作与 `RN-26-15` 双词复算（24 项）；`RN-36-02` ③ 补覆盖中的旧请求 A 在 B pending 时返回、`RN-36-05` 补普通块正例监听器断言；`RN-05-02` 补展开宿主可见与非零尺寸、`RN-05-09` 写集补 `__fixtures__/generate-legacy-ordered-list.ts`；`RN-07` 恢复查询升级为含 `created_at=<W>` 的三列校验并显式绑定 `DATABASE_URL="${RN_TARGET_PG_URL:?}" pnpm --filter @megaui/database db:migrate`、`RN-07-12..14` 经 `./index` 导入；`RN-08` 明确禁显式事务且含事务控制至多 2 条 SQL；`RN-43` 改为 `createLinksRepo` 单次查询经模块私有 `WeakMap` 绑定来源块（消除同毫秒重建错配与二次查表，新增 `RN-43-20`、`RN-43-01` 拆为 4 项、`RN-43-12` ② 自建 SQL 包装）；`RN-37` 补齐仅 `targetBlockSummary` 非空旧引用可见非空链接与点击跳转（`RN-37-01`/`12`）、全部 4 处 `locator("a")` 与折叠按钮 ARIA 漂移剩余风险；⑦ 全文同步 EX-01..19、24 行审计表、追溯表、状态总表与索引并登记「R14 条目」 | RN-23 → RN-46（G-09，拆出静态升级与止损操作文档；`RN-23-08` 退役不复用） | 全文、`docs/plan/plan-status.md`、`docs/plan/README.md` |
| 2026-11-28 07:52:15 UTC | Codex 与 Claude R15 全量 6 范围只读评审（0 P0；Claude `CA`/`CB`/`CC`/`CE` 四个范围 `PASS`）；仓库基线前进至 `2ac51bec2c9e`（`owned-web.ts` 及 `ci.yml`/`ci-test-isolation.md`/`ci-parallel.test.ts`，journal 末项仍为 `0029_issue_public_id`） | 按 R15 全部 P1 与 P2 修订：① 刷新仓库基线至 `2ac51bec2c9e`（含 `owned-web.ts:380-383` 及 `.github/workflows/ci.yml` 行号 `:242-247`/`:261-283`/`:269`/`:299-303`/`:308-309`）；在文档职责正文登记可判定迁移触发条件（取代 R11 行所登记的「下次大修」时机），并在 `[适配]` 显式登记 `megaui` CI `cancel-in-progress` 对模板第 49 行的安全细化例外，补齐可靠性与容错行全部条件只前滚卡及 waiver 表 `Review round` 统一口径；② `ADR-RN-09` 与 `RN-43` 修复 `listDocBacklinks`（`links.ts:703-709`）展开复制块引用行后同步传播模块私有 `WeakMap` 绑定，`RN-43-18` 改用 `Reflect.ownKeys(row)`，`RN-43-20` 增补默认 `listByTarget` 单次 SQL 断言并限定首次 `doc` 调用重建；③ 候选一致性 `.env*` 检查改为全深度目录剪枝 `find`（移除 `-maxdepth 3`，同步修正 `../mega2/.libraignore:32-34` 描述）；完成契约修正 `SMOKE_AUTH === "1" && Boolean(DATABASE_URL)` 并改为全仓 `skipIf(` 清单 + 确切 4 文件路径白名单逐项核销（登记 `127.0.0.1:19180` 端口占用态）；④ `DEP-07` 按模板合法方向拆为 `DEP-07`（`outgoing`，向 `plan-20261128-system-admin.md` 交付 `RN-01`）与 `DEP-08`（`incoming`，并行发布窗口串行裁定）；⑤ 明确 `RN-46` 对 `RN-07`/`RN-26`/`RN-04` 为文档口径参照（无运行时依赖，撤回 `RN-04` 入口时保留 `RN-46` 文档，`RN-46` 自 `RN-23` R 推送起条件只前滚）；⑥ `RN-45` 预检按「仅同名/仅标签」拆为 8 场景（`RN-45-01` 88 项）、端点锁定覆写 `-c` 全局参数、`-f`/`--file` 有序列表严格为 `["-"]`、封闭 `PATH` 全外部子进程凭据审计、清理后查询失败与筛选失败独立注入（`RN-45-08` 33 项，`222/8@EX-19`）并明确 `POSTGRES_HOST_AUTH_METHOD=trust` 探活通道；`RN-01-02` 给精确子串替换、`RN-25` 明确旧拆分内部非导出实现、`RN-33-12` 校验保存请求体已去除 `~~` 且带删除线位；⑦ CB/CC 补齐 `BlockReferenceSyntaxPlugin` 边界、`RN-03-09` 用例命名与 `RN-34` 整文件既有用例、`RN-34-10` 顶层 `vi.mock`、`RN-34-11` 先创建普通文档再保存读回、`RN-34-14`（4 项）与 `RN-35-07`（8 项）复算、`RN-35-12` TODO 父块空代码块夹具、`RN-40-01` 断言代码块无 `data-block-id`（50 项）、`RN-26-06/08/09` 拆分 HTML-only 与 Lexical-only 并各计 2 项谓词（`95/8@EX-08`）、`RN-36-01/05` 增补代码块文本递增断言（`98/8@EX-15`）、`RN-04` 直接构造空代码块、`RN-05-09` 根目录 `pnpm exec tsx`、`RN-41-08/09` 独立新页重放；⑧ `RN-37` 扩展 `DocLinkedRefItem` 并断言仅 `targetBlockSummary` 非空旧引用的链接文本与可访问名称包含该摘要（`43/8@EX-14`）；`RN-07` 注明独立隔离库与 `CMD-01` 类型门；⑨ `RN-46` 强化「停旧写 → 迁移 → 切新版」严格顺序、拆出 `RN-46-12/13`（`13/20`）并补 `linux-megaui-compose.yml:134-165`；`RN-23` 聚合守卫与 C 第 3 步补齐 `RN-03` 人工核对与 `RN-46-01..13`、步骤 1/2 父提交漂移均重跑 `RN-23-01`、动态迁移清单附于静态正文之后；`RN-24-05` 改为单一可执行只读命令核对 `DC-01..DC-14`（`AC=9/12; VER=9/12`），末端同步允许补齐 RN-24 证据行全部实绩字段并修正完成判据总则与模板第 295 行 N/A 说明；登记「R15 条目」 | 无（拆出 `RN-46-12/13`，`DEP-07` 拆为 `DEP-07`/`DEP-08`） | 全文、`docs/plan/plan-status.md`、`docs/plan/README.md` |
| 2026-11-28 09:18:36 UTC | Codex 与 Claude R16 全量 6 范围只读评审（0 P0；Claude **`S`/`CA`/`CB`/`CD`/`CE` 五个范围 `PASS`**，`CC` 仅 1 P1；Codex 6 范围 P1 降至 26 条）；独立提交 `2e2100716e12`（`docs(editor): use valid image link example`）已先行修复 `docs/implementation/document-page-features.md:33` 断链使 `check-docs-links.sh` 退出码为 0 | 按 R16 全部 P1/P2 及新基线 `2e2100716e12` 修订：① 刷新仓库基线至 `2e2100716e12`（journal 末项仍为 `0029_issue_public_id`），因 `document-page-features.md:33` 断链已由该独立提交先行修复，作废原 `RN-01`（编号不复用）并关闭原 `DEP-07`，由 `RN-45` 接任链首入口卡（活动卡由 24 张调整为 23 张、前置卡 21 张、卡间依赖边 55 条）；② 完成契约与 `DC-06` 改按 `live.contract.test.ts:11-40` 真实实现核销实际生效 `MEGA2_LIVE_BASE_URL`（默认 `127.0.0.1:19180`）的 2 秒 `/api/openapi.json` HTTP 2xx 探活结果；统一「`REL-01` 跨计划排他期」（自 `RN-45` 推送起）与「`RN-23` 版本发布点」术语、修正 `../mega2/.libraignore:32-35` 与 `TEST-CATALOG.md:51-74/:75-76`、补 `DEP-08` 开工核对、`cancelled` 重跑前确认 `main` 无在跑 `quality`、以及 `[适配]` 显式声明取代 v2.6 第 48 行映射；③ `RN-45` 在 `RN-45-01`（23 场景 92 项）与 `RN-45-04`（20 项）验证 `up` 实收 stdin 含 `POSTGRES_HOST_AUTH_METHOD=trust` 与全 `127.0.0.1` 映射、补零绝对/相对路径外部命令静态检查及 `/usr/bin/true` 负向自证、`RN-45-05` 将 `19180`/`17001`/`17002` 非本项目端口归属拆为 3 个独立场景并逐一断言非零/零 `pnpm`/清理（12 场景 36 项，`246/8@EX-19`）、补宿主前置解析器与 Compose v2；`RN-25` 明确旧拆分落于 `block-structure.tsx` 内部未导出辅助、`RN-02-11` 注明初始显式 ID；④ `RN-03-07`/`RN-34-06` 固定「外层 `mega-block` → `mega-table-block` → 单元格」嵌套夹具、`RN-40-08` 补阅读视图行内 `<code>` 正负对照（`53/8@EX-05`）、`RN-34-16` 拆分后继落点与聚焦可见性（12 项，`61/8@EX-06`）、`RN-35-04` 补独立 Lexical `TabNode` 夹具（`65/8@EX-07`）并统一 `:36-52/:101-121` 与 E2E 既有用例；⑤ `RN-26-06/08/09` 改用 `cancelable: true` `ClipboardEvent` 分别断言命令返回 `true`、`event.defaultPrevented` 与正文不变，`RN-26-11` 增补普通+粗体跨节点自动链接正例（`106/8@EX-08`）并修正第 1311 行「RN-04」主语与共享改进登记；`RN-04-04` 先建普通文档再 `saveDoc`；`RN-05-06` 拆为两组互异块 ID 夹具；`RN-41-04` 迁入 `editor.test.tsx` 实际挂载 `<MegaContentEditor preset="document" />` 验证 `editor.tsx` 接线并明确内部 context 门控零新公开 props；⑥ `RN-07-09` 在独立恢复库直跑三列查询断言 `text/YES/true\|1\|1`（`26/8@EX-10`）并对齐用户影响与回退前提；`RN-43-20` 增补 1 目标块非空完整 `listDocBacklinks` 恰 2 次 `mega_content_links` SQL 断言与禁用全局 `getDb()`（`62/8@EX-13`）；`RN-37-01/12` 拆计链接文本与可访问名称并补双摘要与仅来源摘要位于 `linked-ref-item-link` 内断言及兜底规则（`51/8@EX-14`）；⑦ `RN-46` 逐项拆分为 19 项原子判据含 `RN-46-19` 零相对链接校验（`19/20`）；`RN-23-01` 拆为 3 条自动化/机械命令门（Vitest 聚合 + 单次 6 spec E2E + `check-docs-links.sh`/`RN-03`/`RN-46` 机械防漂移，零手工重复核对，`RN-23` `AC=11/12; VER=11/12`）；`RN-24-05` 去除 `assert` 改显式 `sys.exit` 精确比对 `(编号, 勾选态, 末端标记)` 免疫 `PYTHONOPTIMIZE=1`，`RN-24`「收口步骤」严格执行模板第 295 行 ER-05 `PASS` 后 C①/③/④ 并在分支 ④ 与「完成判据」接纳「原运行 `cancelled` 且无法重跑」终态链；登记「R16 条目」 | RN-01 → 作废（独立提交 `2e2100716e12` 先行修复，不复用；RN-45 接任链首）；拆出 `RN-46-14..19`；`RN-41-04` 迁至 `editor.test.tsx` | 全文、`docs/plan/plan-status.md`、`docs/plan/README.md` |
| 2026-11-28 10:03:00 UTC | Codex 与 Claude R17 全量 6 范围只读评审（0 P0；Codex **`CB`/`CC` 两个范围 `PASS`**，其余 4 范围共仅余 5 P1；Claude **`S`/`CB`/`CC`/`CD` 四个范围 `PASS`**，`CA` 超时，`CE` 2 P1） | 按 R17 全部 P1/P2 修订：① 完成契约与 `RN-23-01`、`RN-23` 发布步骤第 3 步、`DC-06` 补齐可直接复制执行的 `liveBaseUrl` shell 赋值（与 `live.contract.test.ts:12` 去首尾空白与默认值口径逐字一致）及带重定向 `-L` 探活；`DEP-06` 在「依赖登记表」单独补行；事实基线细化 `docker.yml` 各 job 起始行；`RN-24` 推送后分支 ① 增补排队超限转 ③/④ 及连续超 2 个工作日升级用户出口；② `RN-45` 将端口回环绑定检查由 `postgres` 扩展至解析配置中全部启用服务（覆盖 `postgres`/`redis`/`rustfs`/`mega2`/`megaui-collab`/`website-next` 等所有含 `ports` 服务），`RN-45-01` ③a 新增非 `postgres` 启用服务非回环/省略 `host_ip` 负例（24 场景 96 项），`RN-45-04` 逐项断言 `postgres` 与全部非 `postgres` 启用服务的 `ports` 均显式绑定 `127.0.0.1`（21 项，`251/8@EX-19`）；③ `RN-37-03` 拆计 3 条空路径空摘要的可见文本与可访问名称（6 项）并增补 1 条 `sourcePath` 非空且双摘要为空夹具（面包屑 + 可见文本 + 可访问名称 3 项，共 9 项，`57/8@EX-14`）；`RN-07-09` 明确独立实例先重放截断与 `22012` 故障注入再恢复并按 `\|` 拼接三列断言 `text/YES/true\|1\|1`；`RN-43` 补不重复计数口径与 `RN-06` 前分组标题过渡窗口说明；④ `RN-46-19` 改为按小节标题层级（兼容 `###` 子标题且忽略围栏代码块）唯一非空截取并 fail-closed 拒绝相对/片段/空行内链接、引用式链接（含完整/折叠/快捷）与引用定义、非 `http(s)://` 自动链接及 HTML 链接；`RN-23-01` ③ 给出与 `RN-46-19` 共用截取与校验规则的单一可执行 `python3 -c` 只读命令（不以 `&&` 串联，从「实施证据汇总」`RN-03`/`RN-46` 最新 `PASS`+`success` 行的「提交 SHA」列取照，经 `libra show` 核对无硬编码 `keyboard.press("Meta+ArrowLeft")`、`Keep this task` 段及 `process.platform`/`Home` 行未漂移、以及「一期升级与止损说明」逐字节一致且过 6 层链接守卫）；⑤ 同步采纳 CB/CC/CE 全部 P2（`nodes-core.ts:31`/`quick-commands.tsx:21`、`TODO`/`DONE` 触发块宏例、`LexicalAutoLinkExtension.ts` 完整路径、`RN-26` 行首前缀与旧标签 `C#`+`#Planning` 兼容说明、`RN-04` `slashMenu.code` 合入、`RN-41-07` 基线唯一结果内联、风险登记 `RN-46-08`/`16` 引用）并登记「R17 条目」 | 无 | 全文、`docs/plan/plan-status.md`、`docs/plan/README.md` |
| 2026-11-28 11:20:37 UTC | Codex 与 Claude R18 全量 6 范围只读评审（12/12 完整返回，0 P0，**9/12 `PASS`：`CA`/`CB`/`CC`/`CD` 全部双 `PASS`，Claude `S` `PASS`**；仅余 Codex `S` 1 P1、Codex `CE` 2 P1、Claude `CE` 1 P1） | 保持已双 `PASS` 的 CA–CD 正文不动，仅按 R18 全部 4 条 P1 及 S/CE 全部 10 条 P2 修订：① 取消原对模板第 49 行「至迟下一工作日观察并入库登记」的延迟入库适配，改为严格逐字遵守 `../mega2/docs/plan/plan-template.md:49` 与 `docs/plan/plan-template.md:39`——下一工作日内优先待自然结束，若至截止仍排队/运行则如期提交推送 `plan-status.md` 维护提交登记 `queued`/`in_progress`（维持 `remote-pending`、不重启终止链），因 `ci.yml:12-14` `cancel-in-progress` 引发的原运行取消随后于 `main` 空闲后按分支 ③ 重跑或分支 ④ 前滚闭环；② `RN-46-19` 与 `RN-23-01` ③ 同步升级：HTML 链接检查改用 Python 标准库 `html.parser.HTMLParser` 彻底修复含引号 `>` 的 `<img title=">" src="../bad">` 等反例并覆盖 `a`/`img`/`area`/`link`/`source` 的 `href`/`src`/`srcset`（同时修正自动链接正则对 HTML 闭合标签 `</a>` 的误判），小节截取按 CommonMark 识别前置 0–3 空格与制表符的 ATX 标题及 Setext 标题并保留围栏屏蔽；③ `RN-23-01` ③ 两处 `libra show` 固定 `encoding="utf-8"`、`h_ref` 排除 `//` 注释行，并在「证据登记链」约定「实施证据汇总」统一格式；④ `RN-24`「收口步骤」③ 与 B 类型门纳入「兼容与文档收口」全部 6 项勾选及第 5 项两项人工核对，扩展 `RN-24-05` 单一命令同步校验「兼容与文档收口」恰有 6 项且全为 `[x]`（`RN-24-05` 计 2 项独立谓词、`RN-24` `AC=10/12; VER=9/12`，仍在上限内无 waiver）；⑤ 修复「修订历史」第 137 行空行断表、刷新事实基线核对时间戳、补 `live.contract.test.ts` Vitest 报告权威口径、阐明审计表括号注释及链首 `RN-45` 将 `plan-status.md` 状态置为 `实施中`；CA–CD 的 Claude P2 记为非阻断实施备注/残余项并登记「R18 条目」 | 无 | 计划结构（S）、收尾卡组（CE）、`docs/plan/plan-status.md`、`docs/plan/README.md` |
| 2026-11-28 12:19:53 UTC | Codex 与 Claude R19 全量 6 范围只读评审（12/12 完整返回，0 P0，**9/12 `PASS`：Codex `S`/`CA`/`CB`/`CC`/`CD` 5/6 `PASS`，Claude `CA`/`CB`/`CC`/`CD` 连续两轮双 `PASS`**；仅余 Claude `S` 1 P1、Codex `CE` 2 P1、Claude `CE` 1 P1） | 保持已连续两轮双 `PASS` 的 CA–CD 正文不动，按 R19 全部 4 条 P1 及 S/CE P2 修订：① 同步第 101 行与第 404 行 RN-24 AC 摘要计数为 `10/12`（并在 `sync_plan_r16.py` 增加机械守卫）；② `RN-46-19` 与 `RN-23-01` ③ 行内链接层改为直接扫描 `\]\(`（覆盖带链接的图片、嵌套方括号及转义方括号等绕过形态）；HTML `HTMLParser` 层取消标签白名单、对全部 HTML 标签检查 `href`/`src`/`srcset`/`poster`/`data`/`action`/`formaction`/`cite`/`background`/`xlink:href` 并统一 `RN-46` Description 与判据口径；自动链接层增补 `@` 拒绝电子邮件自动链接如 `<foo@example.com>`；③ 命令内反引号改为 `\x60` 消除 Markdown 渲染提前闭合，Setext 终止前瞻补 `\d{1,9}[.)][ \t]` 且 `RN-46` Description 禁放 `---` 分隔线；④ 澄清分支 ① 维护提交在 `plan-status.md` 登记 `remote-pending`、正文在终态同步统一更正；补 `isolated-pg.ts:71`、`release-gate.mjs` 精确行号、追溯表 RN-24 文档列、`DEP-ADM-04` 同等修复说明及 R18/R19 P2 具名责任人留痕；登记「R19 条目」 | 无 | 计划结构（S）、收尾卡组（CE）、`docs/plan/plan-status.md`、`docs/plan/README.md` |
| 2026-11-28 13:09:01 UTC | Codex 与 Claude R20 全量 6 范围只读评审（12/12 完整返回，0 P0，**11/12 `PASS`：Claude 全部 6/6 `PASS`，Codex `S`/`CA`/`CB`/`CC`/`CD` 5/6 `PASS` 且 0 P2**；全计划仅余 Codex `CE` 1 条 P1） | 保持已双 `PASS` 的 CA–CD 正文不动，关闭唯一剩余 P1（`R20-CE-P1-1`）并顺带落地 R20-CE 适用 P2：① `RN-46` Description、`RN-46-19` 与 `RN-23-01` ③ 将「一期升级与止损说明」收紧为纯便携 Markdown 正文，**明文禁止任何 HTML 标记/HTML 块/注释与非 `http(s)://` 尖括号语法**——命令以 `<(?!https?://[^>\s]+>)` 拒绝除绝对 `http(s)://` 自动链接外的一切 `<` 字符（从根源封死 `<div>` 裹伪标题后接相对链接、`<!--` 注释裹伪标题、`<img>`/`<video>`/`<iframe>`/`<br/>` 与 `<foo@example.com>`），同时封死列表项后缩进伪标题截断、修补中间行空 `##` 终止（`(?=\r?\n\|\Z)`）与惰性列表续行后 `---` 误截断（Setext 仅在空行之后生效），并提示避免裸 `#数字`/SHA/`@`/裸邮箱；② 收紧 `RN-23-01` ③ `pick` 的 `推送门` 成功判定（排除「未/待/失败/fail/cancel/pending」等否定表述）；③ 在「证据登记链」、`RN-24` 分支 ① 与「实施证据汇总」明确次工作日维护提交窗口内 `plan-status.md`（`remote-pending`）与计划正文（`in-progress` / `locally-accepted`）的暂态分工属模板第 49 行例外、不按 `plan-status.md` 维护规则第 4 条回改；登记「R20 条目」与剩余非阻断 P2 书面留痕 | 无 | 计划结构（S 仅头部/历史/分支 ① 备注）、收尾卡组（CE）、`docs/plan/plan-status.md`、`docs/plan/README.md` |
| 2026-11-28 13:24:59 UTC | Codex 与 Claude R21 全量 6 范围只读评审（12/12 完整返回，0 P0，**10/12 `PASS`：`S`/`CA`/`CB`/`CC`/`CD` 五个范围全部双 `PASS`，Codex `S`/`CA`/`CB`/`CC`/`CD` 全 0 P2**；仅 `CE` 存在 Codex 1 P1、Claude 2 P1） | 保持连续多轮双 `PASS` 的 CA–CD 正文不动，彻底关闭 R21 `CE` 全部 P1 及 S/CE 全部 5 条 P2：① `RN-46` Description、`RN-46-19` 与 `RN-23-01` ③ 改为**仅接受行首无缩进 ATX 标题或文件末尾作为小节终点**（遇任何缩进 ATX 标题或 Setext 下划线立即以 `AMBIGUOUS_TERMINATOR` 失败，遇缩进本节标题以 `INDENTED_SECTION_HEADING` 失败），并在屏蔽围栏代码块后的小节正文机械拒绝一切缩进标题（`^[ \t]+#{1,6}`）与水平分隔线/Setext 下划线（`===`/`---`/`***`/`___` 及带空格变体），同时按 CommonMark 收紧标题尾部闭合 `#` 序列须带前置空白（`(?:[ \t]+#+)?[ \t]*$`），彻底消除普通段落紧接列表缩进伪标题与列表续段后 `---` 截断两类假阳性，并明示裸 `#数字`/SHA/`@`/裸邮箱由 ER-05 与 `RN-23-06` 人工复核把关；② 在「推送门」、「证据登记链」、「实施证据汇总」与 `RN-23-01` ③ 统一明确「推送门」列仅登记该提交的最终有效 `run ID`/`attempt`/结论、同 SHA 重跑前的 `cancelled`/`timed_out` 等历史尝试如实写入「其它」列，`ok_push` 对称覆盖全部 GitHub Actions 非成功态与中文否定/待办词，消除同 SHA 重跑成功被误拦；③ 同步落地 S 范围 3 条 P2（刷新「远端运行的定位」核对日期至 2026-11-28、补充 `mono-engine-deploy.yml:25-27` `cancel-in-progress: true`、并在分支 ① 维护提交的 `plan-status.md` RN-24 行备注显式注明「模板第 49 行过渡窗口，勿按维护规则第 4 条回改」）；登记「R21 条目」 | 无 | 计划结构（S 最小同步）、收尾卡组（CE）、`docs/plan/plan-status.md`、`docs/plan/README.md` |
| 2026-11-28 13:43:29 UTC | Codex 与 Claude R22 全量 6 范围只读评审（0 P0：Codex `S`/`CA`/`CB`/`CC`/`CD` 5/6 `PASS`，Claude 返回的 `CB`/`CD`/`CE` 3/3 `PASS` [含 `CE` `PASS`，`S`/`CA`/`CC` 因瞬时网络 `ECONNRESET` 未返]；全计划仅余 Codex `CE` 1 条 P1）；仓库 `main` 与 `origin/main` 基线前进至 `8ca228f1bf8d`（仅涉及 `workspace/issues` 讨论卡片与代码高亮，journal 末项仍为 `0029_issue_public_id`） | 保持连续多轮双 `PASS` 的 CA–CD 正文不动，关闭唯一剩余 P1（`R22-CE-P1-1`）及 Claude `CE` 全部 3 条 P2：① 在「推送门」、「证据登记链」、「实施证据汇总」与 `RN-23-01` ③ 规定「实施证据汇总」四列的严格固定格式，`RN-23-01` ③ 弃用黑名单改为全串白名单 `re.fullmatch` 解析——`任务` 列仅接受 `RN-xx` 或 `RN-xx（修复[数字]）`、`review 结论` 列精确等于 `PASS`（可加平衡反引号）、`提交 SHA` 列精确匹配单个 7–40 位十六进制 SHA、`推送门` 列精确匹配 `run <正整数> / attempt <正整数> / success`（`success` 可加平衡反引号，尾部可选 `(YYYY-MM-DD HH:MM:SS UTC)`），从根源彻底拒绝 `not success`/`no success`/孤立 `success`/缺 `run ID` 或 `attempt`/多余文本等全部非法或否定形式；② 统一刷新本计划正文、`plan-status.md` 与 `README.md` 当前基线 SHA 至 `8ca228f1bf8d`（保留 `2e2100716e12` 作废 `RN-01` 的历史记录）；③ 移除「证据登记链」「实施证据汇总」与 `RN-23-01` ③ 中无规则支撑的 `timed_out` 重跑举例（仅 `cancelled` 走同 SHA 重跑，与「推送门」一致），并明确「实施证据汇总」导语的分列约定；登记「R22 条目」及 `R22-S-P2-1` 等剩余非阻断 P2 具名书面留痕 | 无 | 计划结构（S 最小同步）、收尾卡组（CE）、`docs/plan/plan-status.md`、`docs/plan/README.md` |
| 2026-11-28 14:07:14 UTC | Codex 与 Claude R23 全量 6 范围只读评审（12/12 完整返回，0 P0，**11/12 `PASS`：Claude 全部 6/6 `PASS`，Codex `S`/`CA`/`CB`/`CC`/`CD` 5/6 `PASS` 且全 0 P2**；全计划仅余 Codex `CE` 1 条 P1） | 保持连续多轮双 `PASS` 的 CA–CD 正文不动，关闭唯一剩余 P1（`R23-CE-P1-1`）及 S/CE 适用 P2：① `RN-23-01` ③ 弃用 `r[0].strip("\x60 ")`，改为对原始 `任务` 列直接执行成对反引号全串白名单 `ok_task`（仅接受无反引号或成对单反引号包围的 `RN-xx`、`RN-xx（修复）` 或 `RN-xx（修复<正整数>）`，彻底拒绝不平衡反引号如 `` `RN-03 `` 或前导零编号），且先按任务号召回候选行再对末行校验精确 8 列与 `ok_task`（防格式损坏的末行静默回退到旧行），同步统一「证据登记链」「实施证据汇总」与 `RN-23-01` ③ 口径；② `ok_push` 尾部可选时间戳同时接受成对半角 `(...)` 与成对全角 `（...）`（拒绝混用括号），「实施证据汇总」导语与 `RN-23` 发布步骤第 1 步明确下一张卡（`RN-46` 由 R）原地更新补记「提交 SHA」与「推送门」两列，R22 条目改按章节名引用「实施证据汇总」导语，`plan-status.md`「一、计划一览」状态列严格收口为合法枚举 `未启动`；登记「R23 条目」 | 无 | 计划结构（S 最小同步）、收尾卡组（CE）、`docs/plan/plan-status.md`、`docs/plan/README.md` |
| 2026-11-28 14:27:10 UTC | Codex 与 Claude R24 全量 6 范围只读评审（12/12 完整返回，0 P0，**9/12 `PASS`：`CA`/`CB`/`CC`/`CD` 全部连续多轮双 `PASS`，Codex `S`/`CA`/`CB`/`CC`/`CD` 5/6 `PASS` 且全 0 P2**；仅余 Codex `CE` 1 P1 与 Claude `S`/`CE` 同源 1 P1） | 保持连续多轮双 `PASS` 的 CA–CD 正文不动，关闭 R24 全部 P1 及 S/CE 全部 4 条 P2：① `RN-23-01` ③ 弃用 `not ln.startswith("\| 任务")` 前缀跳过，改为严格校验并仅跳过 GFM 表头首行（第 1 列精确为 `任务`）与第 2 行分隔行，对 `tlines[2:]` 全部数据行无一跳过（且缺尾 `\|` 的损坏行保留原文供召回后因列数不符触发 `BAD_EV_*`），彻底封死 `\| 任务 RN-03 \| ...` 等损坏末行被跳过并回退旧行；② 统一「证据登记链」、「实施证据汇总」导语与 `RN-23`「发布步骤」第 1 步（与 `RN-04` 恢复说明及 `RN-24` 互洽）：每张卡在自己的提交中创建本卡证据行并登记评审前已确定的 A/B 与 ER-06 文档门结果（不在评审前预填未知的 ER-05 `PASS`），下一张卡（`RN-46` 或其末条修复行由 R）原地更新该行一并补齐 `review 结论`（`PASS`）、`提交 SHA`、`推送门` 及必要时「其它」列同 SHA `cancelled` 观察；③ 补「各列正文内竖线须转义为 `\|`」、导语同步 `RN-46（修复...）` 括注、推荐登记完整 40 位 SHA（命令兼容 7–40 位），并将 `RN-23-01` ③(c) `h_ref` 收窄为带引号 `"Home"`/`'Home'` 代码行；登记「R24 条目」 | 无 | 计划结构（S 最小同步）、收尾卡组（CE）、`docs/plan/plan-status.md`、`docs/plan/README.md` |
| 2026-11-28 14:43:05 UTC | Codex 与 Claude R25 全量 6 范围只读评审（12/12 完整返回，0 P0，**11/12 `PASS`：Claude 全部 6/6 `PASS`，Codex `S`/`CA`/`CB`/`CC`/`CD` 5/6 `PASS` 且全 0 P2**；全计划仅余 Codex `CE` 1 条 P1） | 保持连续多轮双 `PASS` 的 CA–CD 正文不动，关闭唯一剩余 P1（`R25-CE-P1-1`）及 Claude `CE` 适用 P2：① `RN-23-01` ③ 弃用 `ln.strip().startswith("\|")` 过滤，改为唯一定位 8 列表头首行（第 1 列精确等于 `任务`）与第 2 行 8 列分隔行后，对表头之后直至「Review log」前的**全部非尾空行逐行全量校验**——任何空行断表、缺少行首或行尾 `\|`（如 `RN-03 \| ...`）或列数不等于 8 的损坏行一律直接以 `BAD_EV_ROW` / `BAD_EV_COLS` 失败退出，彻底堵死一切损坏末行被跳过并回退旧行的可能；② 同步落地 Claude `CE` P2：`check-docs-links.sh` 子进程加 `capture_output=True` 使通过时 stdout 严格精确为 `DRIFT_GUARD_OK`、`Keep this task` 片段比对改用 `b_ref[0] not in b_cur` 避免后续同文件用例误阻断、在 `RN-23` 注明 `RN-03` 依 `:591` 字面量 `"Home"` 约定；登记「R25 条目」 | 无 | 计划结构（S 仅头部/历史）、收尾卡组（CE）、`docs/plan/plan-status.md`、`docs/plan/README.md` |
| 2026-11-28 16:07:35 UTC | **Codex 与 Claude R26 全量 6 范围只读评审达成 12/12 `PASS`**（0 P0 / 0 P1：Codex 6/6 `PASS` [S/CA/CB/CC/CD 全 0 P2，CE 1 P2]，Claude 6/6 `PASS` [CB/CD 全 0 P2，S/CA/CC/CE 各 3 P2]） | 仅作严格事实性入库记账（不改动任何任务卡范围、判据、命令或设计内容）：登记 R26 12/12 `PASS` 结论与 R26 全部 13 条非阻断 P2 的具名责任人 ER-05 residual-risk 书面留痕，更新页头状态、`DEP-02` 评审 `PASS` 事实及 `docs/plan/plan-status.md`、`docs/plan/README.md` 同步入库（遵循 `DEP-02` 两步精确签名提交，计划提交仅含三份共享记账文件、不含无关 WIP） | 无 | 仅页头、`DEP-02`、`Review log`、`docs/plan/plan-status.md`、`docs/plan/README.md` |
| 2026-11-29 01:39:52 UTC | 用户指示在 megaui `main` 上完成全部预发布任务卡并推送，且不进行版本发布；`DEP-03` 当时仍未解除 | 登记两项覆盖：① `DEP-03` 保持未解除。2026-11-29 复核 mega2 `origin/main` `a4de9d0` 的 `docs/plan/plan-template.md` 仍为 v2.5，SHA-256 `77d6778f4584cfe1c8c07011a779defcb7546b74544bb775f3a5e9db4d2cafe3`；要求的 v2.6 摘要 `361cde966151a46273c7477b6664495bc01d0d5923bf3569816fc910cf8ae7cd` 只在 mega2 工作区未提交文件中。不把 `DEP-03` 标成已解除，也不提交 mega2 模板。② 不执行 `RN-23` 与 `RN-24`，二者保持 `pending` / 空。自 `RN-45` 起按原顺序实施 21 张预发布卡 | 无 | 修订历史、实施记录、`docs/plan/plan-status.md`、`docs/plan/README.md` |
| 2026-11-30 11:42:42 UTC | `RN-07` 开工复核 `_journal.json` 确认 `0030_system_admin_bootstrap` 与 `0031_system_admin_audit` 已占用 `0030`/`0031`（来自 `plan-20261128-system-admin.md`） | 依 `RN-07` Description 与 Migration and rollback 占号条款做规范性修订：将 `RN-07` 迁移编号与快照由候选 `0030`（前项 `0029`）更新为实际 `0032_content_link_source_block.sql` / `meta/0032_snapshot.json`（前项 `0031_system_admin_audit` / `meta/0031_snapshot.json`），同步更新 `RN-23-07`、发布说明候选项、`plan-status.md` 与修订历史 | 无 | 修订历史、`RN-07`、`RN-23`、`docs/plan/plan-status.md` |

## 已决议设计决策

实现时若需偏离本节，必须先修改计划并说明原因。ADR-RN-03..ADR-RN-07（入向提及、每日页、块选择、Markdown 格式、删除语义）随对应功能移出本计划，由后续计划重新决议，编号不复用。

### ADR-RN-01: 行内格式以 Lexical 文本格式位保存

- **Status:** Accepted
- **Context:** megaui 把 TODO、表格、图片保存为 Roam 源文本，但行内格式需要与光标、协作和选择配合。
- **Decision:** 粗体、斜体、高亮、删除线、行内代码保存为 Lexical `text` 节点的 `format` 位。Roam 标记只是输入方式：两个星号为粗体，两个下划线为斜体，两个脱字符为高亮，两个波浪号为删除线，反引号为行内代码。转换器按本表自定义，不使用 `@lexical/markdown` 的默认集合；只在 `document` 实例中由本地键入触发（只读实例没有键入入口，不发生转换；开闭标记之间隔着带行内代码格式位的文本时也不转换）；只由本地键入闭合标记触发，不改写已有正文——加载、同步与远端更新保留已存字面标记；本地键入时复用最近同种标记的例外见 RN-02；开标记只在同一块的同一行内寻找，不跨软换行；已带行内代码格式位的文本与代码块内的文本不转换（链接等行内元素内部的行内代码文字见 RN-02 的范围说明）。
- **Alternatives considered:** 保存带标记的源文本、渲染时解析——编辑态需要自行处理光标与标记显隐。对全部文本节点注册转换——打开旧文档时会改写其中的字面标记并触发自动保存。
- **Consequences:** 两个下划线表示斜体，与通用 Markdown 不同；块拆分必须按光标分界保持格式位与行内节点（RN-25）。格式叠加时各格式位都会保存；显示上本计划只保证粗体与斜体的叠加（RN-33），其它组合的叠加样式不在本计划的承诺内。**中间窗口：** RN-02 开放反引号行内代码之后、RN-26 交付之前，带行内代码格式位的文本还没有 RN-26 的保护：既有的自动转换仍会改写其中符合语法的内容——例如独立的 `[[标题]]` 被转成页面引用，块首的表格宏、图片语法或 TODO / DONE 宏被块首转换改写（表格宏会移除该文本并创建表格，`plugins/completed-page-references.tsx:61-69`、`plugins/roam-syntax.tsx:13-46`）。已保存的正文不能自动还原。这段窗口只存在于逐卡推送、尚未发布的 `main` 上，版本发布时两张卡都已在被测的最终树内；窗口期内不在保留使用的库上用未发布的 `main` 编辑这类内容（见「风险登记」）。
- **Revisit when:** 需要与 Roam JSON 逐字节互通时。

### ADR-RN-02: 编号列表是单个块的属性

- **Status:** Accepted
- **Context:** Roam 的编号视图是父块的属性；megaui 的 `listKind` 已在块自身上，且保存校验已接受。
- **Decision:** `listKind="ordered"` 表示该块是编号项。序号由块在父块下的位置算出：同一父块下连续的编号项依次编号，被打断后重新从 1 开始，各嵌套层级独立计数。打断编号的是非编号的块容器（普通块、`bullet` 块、代码块、分割线、旧表格块与表格投影）；父块自己的内容（文本、引用、图片、嵌入）不打断。序号只是显示，不写进保存的正文：算出的序号写到元素的 `data-list-index`，由阅读视图已有的样式规则显示；编辑视图由一个编辑器插件写出，阅读视图与只读快照由阅读组件写出，两处用同一个计算函数（`packages/ui/src/content/editor/ordered-list.tsx` (new)）。阅读组件的所有调用都按传入的正文计算序号；只读侧栏显示从正文裁剪出的子树时，以及嵌入内容中，序号按裁剪后的树计算，不还原它们在完整正文中的序号（DEFER-RN-28）。编号与 TODO 状态可以并存。输入只在可编辑的 `document` 实例中、光标紧随真实块首的 `1.` 时消费。
- **Alternatives considered:** 新增父块级 `childrenView` 字段——需要改节点序列化与保存校验。用样式计数器生成序号——聚焦子树时其余兄弟块不显示，不显示的元素不推进计数器，同一个块在聚焦前后会显示不同的序号。
- **Consequences:** 公开导出 `$insertNestedMegaListItem` 保持不变；它生成的块会同时显示序号与字面前缀，记为兼容例外（它没有生产调用方），不改写其正文。
- **Revisit when:** 需要 Roam 的「文档视图」等其它子块视图时。

### ADR-RN-08: 代码块只提供插入，并先保护后开放

- **Status:** Accepted
- **Context:** 代码块节点已存在但没有界面入口。R1、R2 指出：把已有块转换为代码块会丢失子块或块 ID；代码内符合语法的文本会被页面引用等转换改写并经自动保存写回；代码块不随大纲折叠与聚焦显示。
- **Decision:** 本计划只提供「在当前块之后插入新的空代码块」，不转换已有块；「空代码块」指归一化之后没有任何子节点的代码块，不以文本长度为零判定（代码块里可以有图片之类的非文本节点）；当前视图有聚焦目标时，触发块是聚焦目标本身、它的祖先或另一分支上的块，菜单都不提供该项；只有聚焦目标的严格后代才提供。菜单不增加新的参数：它读取聚焦插件已经在同一个编辑器实例上应用的聚焦状态（主视图与侧栏各有自己的实例），聚焦 ID 在正文中找不到时按没有聚焦处理；分割线入口（RN-34）用同一条规则。代码块从不成为聚焦目标：RN-40 在 `nodes-core.ts` 为代码块 DOM 增加专用叶子块标记（绝不写 `data-block-id`），聚焦 ID 指向代码块时聚焦不生效，与现状相同。交付顺序固定为：折叠与聚焦显示（RN-40）→ 按键（RN-35）→ 代码内字面量保护（RN-26）→ 候选菜单抑制（RN-36）→ `/` 入口（RN-04）。各项行为的适用范围：折叠隐藏适用于编辑视图与阅读视图，聚焦显示适用于编辑视图；按键、字面量保护（含 `editor.tsx` 对 `BlockStructurePlugin` 空格前缀代码上下文豁免的 `document` 预设门控）与菜单抑制只在可编辑的 `document` 实例启用，`comment` 与 `chat` preset 保持现状；RN-35 只处理按键事件，不经按键事件、由 `beforeinput` 直接派发的输入不在范围内。菜单抑制只在 `document` 预设的编辑器实例中生效，插件读取编辑器容器上已有的预设标记，不新增公开属性。唯一的例外是旧标签引用的归一化：该函数由三个 preset 与阅读组件共用，RN-26 让它在各处都不再删除带行内代码格式位或位于代码块内的文本末尾的 `#`。
- **Alternatives considered:** 先开放入口再补保护——中间版本会把代码里的文本改写并保存，之后的保护无法还原已保存的数据。
- **Consequences:** 受保护的已存内容有两类：代码块内的文本，以及带行内代码格式位的文本。它们一旦保存，其字面量就依赖 RN-26 在加载与保存路径上的保护。这层保护不是一笔可以单独留下的提交：它修改并依赖 RN-35 创建并挂载的 `plugins/code-block.tsx`、RN-02 创建的 `plugins/inline-format.tsx` 以及二者在 `editor.tsx` 中的注册，这两张卡又建立在 RN-25、RN-40 之上。恢复按三个时点处理，不以数据库里存了什么为条件，各卡的 `Granularity` 与之一致：
  - **RN-26 交付之前**（交付指推送到 megaui `main`）**：** RN-25、RN-40、RN-02、RN-35 各自可以 revert 本卡提交；撤回其中一张，还要求已交付的后继卡中修改或消费该卡文件的卡都已按依赖逆序先行撤回。这时 RN-26 的用例还不存在，恢复后只运行当时已有各卡的 Verification。
  - **自 RN-26 交付起：** RN-26 只前滚，不得 revert；也不得把可写的 Web 切换到不含 RN-26 的构建或本计划版本之前的构建。它的编译、注册与测试所依赖的代码随它保留，所以 RN-25、RN-40、RN-02、RN-35 不再整卡 revert。需要关闭其中一张卡的用户功能时，先以规范性修订改写该卡的功能验收，再以前滚提交关闭，保留 RN-26 的保护代码与它的全部用例。任何恢复之后，恢复后的树须通过 RN-26 的全部用例（其中 RN-26-01、RN-26-16 分别重新打开含代码块与仅含行内代码的已保存正文并经历一个自动保存周期）才可部署。
  - **RN-04 交付之后：** 多出一个止损手段——RN-04 不含任何保护代码，其后的代码卡也不消费本卡的代码或运行时产物（纯文档卡 RN-46 仅在文档中引用本卡止损说明，无运行时/编译/测试依赖，撤回入口时保留 RN-46 文档），按 RN-04 的恢复说明撤回其产品改动即撤回代码块入口。恢复门仍是 RN-26 的全部用例；它们在 RN-26 的提交里，不随 RN-04 的撤回而消失。

  已有块转换、行首三个反引号、语言选择与编辑态高亮延后（DEFER-RN-10）。
- **Revisit when:** DEFER-RN-10 立项时。

### ADR-RN-09: 反向链接的来源块定位

- **Status:** Accepted
- **Context:** 链接索引不记录链接所在的块；块索引不持久化祖先路径；`?block=` 只对编辑者有效；已软删除而链接行仍在的文档来源目前仍会被接口返回（见「事实基线」反向链接来源过滤行）。
- **Decision:**
  1. **存储：** 链接索引增加可空列 `source_block_id`（RN-07）；文档来源带正文的保存写入包含该链接的最近一层带块 ID 的 `mega-block`，其它来源类型的链接行该列保持 NULL（RN-42）。来源块只带在 `links.ts` 内部的提取结果里。
  2. **过滤规则第一步——来源资格：** 文档来源的条目，来源文档不存在、已被软删除或当前用户不可读时，整条从响应中丢弃，它的键也不进入祖先读取；文档评论来源按其所属文档同样判定。RN-44 以过滤夹具核对响应，RN-43 复用同一组夹具核对送入祖先读取的键。Issue 与 CL 来源没有权限模型，沿用既有的直接放行，本计划不改。
  3. **过滤规则第二步——定位或回落（只对通过第一步的文档来源）：** 来源块可定位时，返回 `sourceBlockId`、`sourcePath` 与带块参数的 `href`。可定位的含义是：来源块在块索引中，并且沿父块 ID 在 64 层的预算内到达根。来源块缺失（来源块列为 NULL，或该块已不在块索引中）、祖先链中断或超过 64 层预算时，条目回落为原有的文档级链接并省略这两个字段。只有合格的文档来源才回落；没有通过第一步的来源不回落（RN-43）。
  4. **祖先读取：** 由包内函数 `listBlockAncestorPaths(database, keys)` 完成，它在 `blocks.ts` 中，不在 `BlocksRepo` 接口上，也不从包根导出。它按块索引的父块 ID 逐级还原，取回量不随无关兄弟块增长，一次调用最多 200 个键、至多 2 条 SQL，由接口分批调用（RN-08、RN-43）。路径只收录摘要非空的祖先；每个键至多上溯 64 层，超过即按不可定位处理。
  5. **公开契约：** 包根导出的 `extractRefsFromEditorState`、`ExtractedContentLink`、`LinksRepo` 与包内 `services/docs/index.ts` 导出的 `LinkTargetRow` 保持原有形状，`BlocksRepo` 不增加方法；`BacklinkItem` 只增加 `sourceBlockId`、`sourcePath` 两个可选字段，这两个字段与可定位文档条目的 `href` 是 RN-43 唯一的公开变化。结果集就是调用方注入的仓库返回的行；返回空则响应为空，不回落到默认仓库；非默认仓库下是否带来源块定位不作承诺（RN-43-12）。来源块由默认的 `createLinksRepo` 仓库在 `listByTarget` 同一次 SQL 读取中经模块私有 `WeakMap<LinkTargetRow, string | null>` 绑定给对应的返回行对象（不向返回对象增加任何自有字符串键、不可枚举键或 Symbol 键，也不做第二次链接表读取，从而从根源消除并发同毫秒重建错配与空仓库回查风险）；`listDocBacklinks` 在 `links.ts:703-709` 为块引用行展开构造 `{ ...row, targetBlockId, targetBlockSummary }` 副本时，从同一模块私有 `WeakMap` 读出原 `row` 绑定的来源块并同步绑定到该新副本（或写入仅模块私有的 `BacklinkRow` 内部字段），确保 `presentBacklinks` 对文档级引用与块引用均可无损取得来源块。
  6. **页面：** 每个来源分组恰有一个带标题专用标记的标题链接：文档来源的标题指向来源文档首页（不带块参数），其它来源的标题保留接口返回的原地址（RN-06）。组内每次引用保留一条条目：摘要非空就显示；每条条目都有它自己的条目链接，地址是该条自己的 `href`，条目链接不带标题标记。既没有来源块也没有摘要的条目同样有条目链接：地址是原 `href`，以来源标题作为链接文字与可访问名称（RN-37）。编辑者点击能定位的条目后进入聚焦子树。只读用户在阅读视图中定位并高亮；来源块位于折叠的祖先之下时，深链 hook 在滚动之前移除目标各级祖先上的 `data-collapsed`，使该块实际进入视口——只改本次显示，不写回正文、不触发保存（RN-37）。
  7. **交付顺序与分工：** 第一步（来源资格过滤）由 RN-44 实现，第二步（定位或回落）由 RN-43 实现。Phase 2 的顺序是 RN-07 → RN-42 → RN-08 → RN-44 → RN-43 → RN-06 → RN-37，过滤先于摘要展示（RN-06）交付，所以逐卡推送的 `main` 上，页面底部的 Linked References 不会显示已软删除来源的摘要（页面侧栏的块引用来源列表在 RN-44 之前照旧显示接口返回的摘要，属既有行为）。正常的删除事务会清理以该文档本身为来源的链接行，所以这类残留的链接行只来自绕过这条路径写入的数据；文档评论来源的链接行不在清理之内，仍按所属文档执行资格过滤。
- **Alternatives considered:** 在块索引中持久化祖先路径——每次保存要为每个块重写路径，且路径可由父块 ID 还原。只支持编辑者定位——反向链接会返回只读用户可读的来源，点击后却看不到来源块。来源不合格时回落为文档级链接——会把已删除或不可读来源的标题与摘要继续显示出来。把来源块加进公开的提取结果类型或仓库接口——会使包外的既有实现与调用方失配，需要按公开接口变化处理。
- **Consequences:** 升级前保存的链接行没有来源块，直到来源文档下一次带正文的保存（或旧格式正文的惰性升级）；这期间它们显示为文档级链接（DEFER-RN-08）。兼容上有两处既有行为改变：文档来源条目的 `href` 在可定位时带块参数；已软删除来源的条目不再返回。块引用计数（`countReadableBlockReferences`）与反向链接共用来源过滤，因此也不再计入已软删除的来源（RN-44-03）。**恢复不变量：** 来源过滤（RN-44）只前滚，不 revert。它一经推送，两个反向链接入口与块引用计数在任何恢复后的树上都必须继续排除不存在、已软删除或不可读的文档来源——既有的页面侧栏也直接显示接口返回的摘要，撤回过滤会让它重新显示已软删除来源的摘要。过滤的缺陷以前滚提交修复。定位与页面展示可以单独撤回，RN-44 保留：撤回 RN-43 之前须先撤回 RN-37；RN-06 可以保留，它的门在恢复后的树上重跑。RN-44 首次交付之前的恢复，只重跑恢复后的树上已交付各卡的门；自 RN-44 首次交付起，每次涉及 Phase 2 的恢复都必须保留过滤，并在恢复后的树上重跑 RN-44 的过滤夹具用例。RN-43 推送之后、RN-06 推送之前，页面仍把每组第一条引用的 `href` 用作标题链接，文档来源的标题链接可能带上块参数；RN-06 把标题链接固定为文档级地址后这一现象消失。这段窗口只存在于相邻两张卡之间、尚未发布的 `main` 上（见「风险登记」）。
- **Revisit when:** 需要回填旧行，或入向提及的方案（DEFER-RN-25）需要来源块时。

## 全局工程约束

megaui 的执行口径以 megaui `AGENTS.md` 的编号为准；模板（mega2）中编号相同而含义不同的条款不适用于 megaui 的卡。对应关系如下：

| 条款 | megaui 的执行口径 |
|---|---|
| GC-01、GC-02 | 同模板：开工前核实现状；单一事实源 |
| GC-03 参照源标注 | 本计划新增的文件是 megaui 自有实现，文件头不标注上游来源；修改已有的移植文件时保留其头部的差异说明并补充本次差异 |
| GC-04 输出与错误契约 | BFF 是与 mega2 对接的唯一出口（DIR-03：`apps/web/lib/adapter/**`，路由落点 `apps/web/app/api/mega/**`），错误映射集中于此；本计划不新增错误类型 |
| GC-05 文档同步 | megaui `docs/` 为中文单语；各卡 `Docs and compatibility impact` 逐文件登记的文档随行为在同一精确提交中更新 |
| GC-06 测试覆盖 | 测试按 DIR-06 落点：单元为 `apps/**/tests/unit/`、`packages/**` 的 `*.test.ts(x)` 与仓库级守卫 `tests/guards/`；契约为 `apps/web/tests/contract/` 与 `packages/**` 的 `*.contract.test.ts`；E2E 为 `apps/web/tests/e2e/`。数据库迁移由 Drizzle 管理，迁移测试是 `packages/database/src/migrate.test.ts`。模板 GC-06 中关于 Rust 测试与 `src/jupiter` 的要求不适用 |
| GC-07 安全默认值 | 反向链接的来源过滤 fail-closed，承诺的范围是文档来源与文档评论来源：来源文档（文档评论取其所属文档）不存在、已被软删除或不可读时不返回该条目，也不读取它的祖先（过滤由 RN-44 实现，只前滚修复，不 revert）。Issue 与 CL 来源保持既有行为（没有权限模型，直接放行），不在本条的承诺内 |
| GC-08、GC-09 | 沿用仓库基线（megaui `AGENTS.md`：原子性与恢复、并发与资源生命周期）。本计划涉及的事务边界与恢复写在 RN-07、RN-42 的卡内与「故障恢复矩阵」，测试资源的释放见 ER-14 |
| GC-10 性能预算 | 祖先读取必须批量、有界，并以测试断言读取范围与查询次数 |
| GC-11 生产异常禁止 | 生产路径不新增未处理的异常抛出 |
| GC-12 精确提交 | megaui 由 Libra 管理；只 `libra add <相关路径>`，禁止 `commit -a` 与 `git` |
| GC-13 参照债务不夹带 | 不在本计划的卡中顺带修改无关的移植代码 |
| GC-14 i18n 双语 | 用户可见文案同时有 `zh-CN` 与 `en`；本计划复用既有词典键，不新增键 |
| GC-15 数据库角色隔离 | 测试使用的具备建库权限的数据库账号只用于一次性测试实例；生产的迁移角色与运行角色按 `docs/configuration.md` 隔离，本计划不改变它们 |

**共享记账文件：** 本计划采用模板 G-10 的安排 ①（计划文件位于 megaui 时只能选 ①，megaui `AGENTS.md`「计划维护」与 `docs/plan/plan-status.md` 维护规则要求各卡在本卡的精确提交中同步更新计划正文、状态总表与目录索引）：每张卡的提交都更新三份共享记账文件——`docs/plan/plan-20261126-docs-editor-input-backlinks.md`（本卡状态字段与「实施证据汇总」）、`docs/plan/plan-status.md`（快照 UTC 时间、本计划一览行与本卡状态行）和 `docs/plan/README.md`（本计划一行的状态摘要），因此这三份文件列在每张卡的 `Implementation write set` 中，全计划串行。一张卡推送后才产生的记录与发布之后才发生的状态变化由后面的提交补记，见「执行检查必备需求」的「证据登记链」与「卡片状态」。

## 执行检查必备需求（强制）

本节只写 megaui 的参数。规则本身按下面两处执行，不在此复述：

- megaui `AGENTS.md`：`ER-*` 与 `CMD-*` 的编号（megaui 的 ER-13 是测试执行分层，ER-14 是测试资源清理；模板中的 ER-13 是另一条规则，不适用）、「提交流程」及其中的「双仓同版本发布」（mega2 `AGENTS.md` 有同名的同一规定）与「签名策略」、「计划维护」。
- 模板 v2.6：ER-04 各组门（A / B / C / D）与两个状态字段的含义、G-12 的 megaui 成员推送变体（含「记录链」）、G-10 的安排 ①、waiver 白名单。

本计划不采用 ER-13 的放宽：每一笔推送到 megaui `main` 的提交都运行完成契约。本计划没有登记 ER-07 签名要求或 ER-04 D 组完成证据的豁免。

- **ER-01 开工基线:** 在 megaui 根目录执行 `libra status --short --branch` 与 `libra log -1 origin/main`，把输出登记为本卡的开工基线（其中链首 `RN-45` 开工前另须确认 `2e2100716e12` 已在 `origin/main` 且 `bash scripts/check-docs-links.sh` 退出码 0；`RN-45` 与 `RN-23` 开工时另各做一次 `DEP-08` 只读核对：检查并行草稿 `plan-20261128-system-admin.md` 是否已入库以及是否处于发布期，若即将并行发版则先暂停并由用户书面裁定先后顺序）。工作区里不属于本卡的改动原样保留并报告，不清理、不混入提交（「提交流程」）。
- **ER-04 验收门的 megaui 参数:**

  | 项 | megaui 的取值 |
  |---|---|
  | 完成契约（megaui 的本地检查，代替模板的 cargo 检查） | `pnpm turbo run typecheck`（CMD-01）、`pnpm turbo run lint`（CMD-03）、`CI=true DATABASE_URL="$RN_PG_URL" pnpm vitest run`（CMD-05）、`pnpm turbo run build`（CMD-02）。本计划推送到 megaui `main` 的每一笔提交都运行；全量 Vitest 中，`rg -n 'skipIf\(' apps packages tests` 可列出全仓全部条件跳过点（当前共 29 处，其中 25 处为在 `CI=true` + `DATABASE_URL` + Docker 齐备时必须运行且跳过数为 0 的数据库/Docker 套件），**允许按设计条件跳过的路径白名单严格限定为以下确切 4 个文件**（按实际 Vitest 运行报告逐路径核销跳过计数与原因）：① `packages/auth/scripts/smoke-login.test.ts:27-28,45`（手工开关 `SMOKE_AUTH === "1" && Boolean(DATABASE_URL)`）；② `packages/engine/src/services/feishu/contact.live.q2.test.ts:13,69`（`FEISHU_LIVE_CONTRACT === "1"`）；③ `packages/engine/src/services/feishu/contact.live.q3.test.ts:13,69`（`FEISHU_LIVE_CONTRACT === "1"`）；④ `packages/engine/src/services/mega2/live.contract.test.ts:11-40`（按 `liveBaseUrl = process.env.MEGA2_LIVE_BASE_URL?.trim() || "http://127.0.0.1:19180"` 探活 `GET ${liveBaseUrl.replace(/\/$/, "")}/api/openapi.json`，未设置 `MEGA2_LIVE_BASE_URL` 或去除首尾空白后为空时均取默认值 `http://127.0.0.1:19180`，以 `fetch` 2 秒内跟随重定向后的响应是否返回 HTTP 2xx [`response.ok`] 决定运行或跳过——执行 `pnpm vitest run` 前在同一 shell 中先按源码规则初始化并打印变量 `liveBaseUrl="$(python3 -c 'import os; print((os.environ.get("MEGA2_LIVE_BASE_URL") or "").strip() or "http://127.0.0.1:19180")')"` 与 `printf 'liveBaseUrl=%s\n' "$liveBaseUrl"`，随后紧邻运行同源重定向探活 `curl -sSL -o /dev/null -w '%{http_code}\n' --max-time 2 "${liveBaseUrl%/}/api/openapi.json"` 并记录结果：若返回 2xx 则该套件须正常运行且全通过；若探活不可达、超时或返回非 2xx [如 404] 则允许按设计跳过，并按同一实际 `liveBaseUrl` 与探活状态码/错误核销 Vitest 报告中的跳过计数，不属于本计划必需集合（如极端字符集或响应头/体 2 秒超时边界造成 shell 探活与测试内 `fetch` 状态偶发不一致，以 Vitest 运行报告对该白名单路径的实际通过/跳过结果为准，白名单外仍零容忍））。**白名单之外的任何跳过（含全部 25 个数据库/迁移/容器套件与本计划 21 张前置卡全部必需用例）一律判失败（跳过数严格为 0）** |
  | A 卡内 Verification | 各卡 `Verification` 列出的命令。全部 23 张卡（21 张前置卡、RN-23 与 RN-24）的卡内 `Verification` 均属于提交前 / 评审前的 A 门，必须在登记 `locally-accepted` 与进入 ER-05 评审之前全部运行通过；RN-23 在 C② 阶段的版本面 diff / 版本号 / M 父提交核对以及 R/M 提交后打 tag 前的聚合复验，归入 RN-23「发布步骤」的 C 阶段强制门（不混入 A 门）。代码卡的命令是整文件运行，Vitest 命令一律带 `--reporter=verbose`；验收以运行报告为准：卡内每个具名用例都出现、通过且未被跳过。按名称过滤运行（Vitest 用 `-t '<编号>'`，Playwright 经联调脚本透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`）只用于定位单条判据，不作为验收依据。文档卡（RN-46）与发布卡（RN-23、RN-24）没有具名自动化测试用例，按各行给出的只读命令或具名人工核对验收 |
  | 数据库、迁移与契约套件的命令形式 | 三类都带 `CI=true` 运行，缺少前置时不得以跳过代替通过。① engine 的数据库套件（例如 `links.test.ts`、`docs.test.ts`）：`CI=true DATABASE_URL="$RN_PG_URL" pnpm vitest run <文件> --reporter=verbose`；`RN_PG_URL` 指向执行者为本次运行在本机启动的一次性 Postgres 实例，主机写 `127.0.0.1`，账号具备建库权限且只用于测试（GC-15）。② 迁移套件（`packages/database/src/migrate.test.ts`）：`CI=true pnpm vitest run <文件> --reporter=verbose`；夹具自己在 Docker 中创建并销毁一次性 Postgres，不读取 `DATABASE_URL`。③ 使用 `ownedContractFixture` 的 BFF 契约套件（本计划涉及的是 `apps/web/tests/contract/mega-content.spec.ts`）：命令形式同 ②；夹具自己在 Docker 中创建一次性 Postgres 并改写进程内的 `DATABASE_URL`，传入的 `RN_PG_URL` 对它不起作用 |
  | Docker 端点（用到 Docker 的门的共同前置） | 上一行的 ②、③，由 Docker 提供 `RN_PG_URL` 实例时的 ①，以及包含它们的完成契约全量 Vitest，都在 Docker daemon 位于本机的机器上运行：夹具在当前 daemon 上启动 Postgres，再连接测试进程所在机器的 `127.0.0.1`。执行者核对**有效端点**——若设置了 `DOCKER_HOST` 则取 `DOCKER_HOST`，否则确认 `test -z "${DOCKER_HOST:-}"` 并取 `docker context inspect --format '{{.Endpoints.docker.Host}}'`——将其登记在本卡的开工基线里；有效端点不是本机的 `unix://` socket 时不运行这些门。socket 被转发到另一台机器的情形从端点上看不出来，本计划不为它增加检测，作为已接受的残余风险登记在「风险登记」 |
  | E2E 门 | 文档类 spec 只通过 `bash scripts/e2e-live-stack.sh <spec>` 运行（单条定位调试可透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`，不作为验收依据），在 megaui 根目录执行；不直接执行 CMD-07 的 `pnpm exec playwright test`，也不沿用 CMD-09 的共享项目名。执行前置：宿主具备 `psql`、`curl`、`uuidgen`、内存配置解析器（`node` 或 `python3`）、支持 `-f -` 与 `up --wait-timeout` 的 Docker Compose v2，以及本机 Docker unix socket 有效端点。脚本由 RN-45 交付并测试，带 E2E 门的卡都排在 RN-45 之后（全串行，见「实施顺序」）。E2E 门所依赖的性质是 RN-45 `Description` 列出的 ①–⑦（只在本机的 Docker 上、只用本次运行专属的联调栈、校验全部启用构建服务恰等于指定 4 项且 `build.context` 指向其预期真实目录、核对不通过零删除且不运行 spec、成功与失败都清理），由该卡的判据 RN-45-01 至 RN-45-08 验证，以该卡为准，这里不复述。Compose 文件（`../mega2/docker/docker-compose.test.yml:212,346,392,419`）写死构建上下文 `../../megaui` 与 `mega2` 自身源码，因此同级 `../mega2` 的检出口径按阶段明确区分：① 成员卡开工基线登记本次 E2E 所用的 `mega2` `origin/main` SHA；② **RN-23 的 A 门（`RN-23-01`，评审前，此时 M 尚未创建）**使用并登记 `RN-23-03` 审计的 `mega2` 审计终点 SHA（后续由 C② ③ 核验 `M` 的父提交等于该 SHA）；③ **RN-23 的 C 阶段第 3 步（R 与 M 提交后、打 tag 前）**使用确切提交 `R` 与确切提交 `M`。运行 E2E 门时，受审候选目录名必须为 `megaui` 且同级存在干净的 `../mega2`（只要任一仓原工作区含无关改动或私有 `.env*`，均按下方「候选一致性」在 `<临时父目录>/megaui` + `<临时父目录>/mega2` 双仓独立干净布局中运行）。验收以运行报告为准：卡内具名用例全部出现、通过且未被跳过；待提交的内容变化后重新运行 |
  | B 类型门 | `implementation` / `migration`：无额外类型门。`docs`（RN-46）：本卡 `Deliverables` 所列的每份产物文件存在、章节完整、链接可解析、相对开工基线只改动了 `Deliverables` 与共享记账文件、没有代码或配置改动。`bash scripts/check-docs-links.sh` 只遍历 `docs/`，并且不解析 `#片段`，所以对 `Deliverables` 所列的每份产物另做人工核对并登记：每个相对链接的目标文件存在，每个带 `#片段` 的链接其目标标题存在。`release`（RN-23、RN-24）：**评审前 B 门**仅消费提交前验收产物，不构成与 C/D 阶段的循环——RN-23 的 B 门核对 A 门聚合守卫（`RN-23-01`）、两仓兼容审计（`RN-23-02/03`）与两份五段式人工发布说明草案（`RN-23-06, 07, 09, 10`）齐备；RN-24 的 B 门核对 A 门检查（`RN-24-01..03, 05, 06`）、「兼容与文档收口」全部 6 项已勾选且第 5 项两项人工核对（`#片段` 目标标题存在及 `TEST-CATALOG.md` 指向各 `catalog/<spec>.md` 链接可达）已完成，以及「收口步骤」中提交前核对清单 ①–③（前 22 张卡终态、RN-23 发布与 D 证据完整，`plan-status.md`「一、计划一览」仍维持 `实施中` 且 `README.md` 本计划摘要尚未标记「已完成」或「已收口」）。两卡提交之后的动作归属 C / D 阶段，见各自「发布步骤」与「收口步骤」 |
  | 文档同步门（ER-06） | 各卡 `Docs and compatibility impact` 登记的每个文件必须出现在 `libra diff --cached --name-only` 中；`docs/` 下的文件另须使 `bash scripts/check-docs-links.sh` 退出码为 0。该检查器只遍历 `docs/`，不覆盖 E2E 的两处目录，所以对本卡新增或修改的每个 spec 另做两项核对：`catalog/<spec>.md` 描述了本卡新增或修改的场景；`TEST-CATALOG.md` 中该 spec 的条目有指向它的相对链接（`./catalog/<spec>.md` 与 `catalog/<spec>.md` 两种写法都算），即 `rg -n -e '\]\((\./)?catalog/<spec>\.md(#[^)]*)?\)' apps/web/tests/e2e/TEST-CATALOG.md` 命中该 spec 所在的行，并且 `test -f apps/web/tests/e2e/catalog/<spec>.md` 退出码为 0。对未改 spec 但改 `TEST-CATALOG.md` 的 RN-45，另按其 `Docs and compatibility impact` 核对 `libra diff --cached -- apps/web/tests/e2e/TEST-CATALOG.md` 仅替换原第 51–74 行旧命令块及第 75–76 行说明行，且原第 1–50 行与第 77–90 行（含第 77 行空行、第 78–90 行飞书说明与 FS-92 入口）逐字不变。同卡强制门，不计入 AC / VER |
  | 推送门 | megaui `.github/workflows/ci.yml` 的 `quality` 在被推送到 `main` 的该提交上，经 `event=push`、`branch=main` 与 `headSha=<提交 SHA>` 核验后结论为 `success`（发生重跑时记录实际 `attempt`）。21 张前置卡与 RN-24 的推送门是本卡自己的 D 项，本计划没有登记 D 延期，所以都须实际通过；RN-23 的记账提交 R 的 `quality` 是「双仓同版本发布」要求的打 tag 之前的质量门。megaui 的 CI 会取消同一分支上被取代的运行，所以前一笔推送的推送门通过之前不推送下一笔。若因本计划之外的并行写入方推送导致某次 `quality` 结论为 `cancelled`，按「未取得结论」先保留原 `run ID` / `attempt` 观察记录，重跑前先确认 `main` 上当前无 `queued` 或 `in_progress` 的 `quality` 运行（否则待其结束后再重跑，以免 `cancel-in-progress` 取消对方正在进行的运行），再在原提交 SHA 上重跑 `quality` 取得最终 `success`（登记时「推送门」列仅按固定格式写最终有效的 `run <正整数 run ID> / attempt <正整数 attempt> / success` [`success` 可加平衡反引号，尾部可选成对半角 `(YYYY-MM-DD HH:MM:SS UTC)` 或成对全角 `（YYYY-MM-DD HH:MM:SS UTC）`]，原 `cancelled` 的 `run ID` / `attempt` 观察如实记入同行「其它」列，不混入「推送门」列），无法重跑或失败再转修复提交。推送门失败，或者确认未触发的，不回退已推送的提交，先以新的提交修复并使它的推送门通过，在此之前不推送别的内容；修复提交同样经过本表各门与评审。登记方式见「证据登记链」 |
  | 候选一致性 | 被测试、被评审与被提交的是同一份内容（在评审前一次性暂存包含拟登记状态与时间戳的完整候选，评审通过后原样提交，禁止评审后再改受审文件）。只暂存本卡写集中实际改动的路径（`libra add <路径>`，GC-12），暂存区里没有无关文件；提交前 `libra diff --cached --name-only` 排序后与本卡实际改动清单逐行相等，且对共写文件逐 hunk 核对 `libra diff --cached -- docs/plan/README.md docs/plan/plan-status.md` 仅含本计划改动（不含并行计划如 `plan-20261128-system-admin.md` 的未入库内容）。同时必须排除任何深度的本地私有环境文件（`megaui/.libraignore:68-76` 忽略各深度 `.env`/`.env.local`/`.env.test`/`.env.*` 并以 `:76` 放行已入库根样例 `./.env.test.example`，另 `env.example` 无点前缀；`../mega2/.libraignore:32-35` 中 `:32` 为注释、`:33-35` 忽略 `.env.test`/`.env`/`secrets/`，其根样例 `./.env.test.example` 已入库受控），以及参与 E2E 构建的 `mega2` 脏工作树：**环境文件核对口径（全深度递归剪枝，两仓共用，命令须退出码 0 且输出为空）：** 在目标 `megaui` 检出中执行 `find . \( -name .libra -o -name .git -o -name node_modules -o -name .next -o -name .turbo -o -name dist \) -prune -o -name '.env*' ! -path './.env.test.example' -print` 退出码为 0 且输出为空、且 `libra diff -- .env.test.example` 为空；涉及 E2E 门时，在目标 `mega2` 检出中执行 `find . \( -name .libra -o -name .git -o -name target -o -name node_modules \) -prune -o -name '.env*' ! -path './.env.test.example' -print` 退出码为 0 且输出为空、且 `libra diff -- .env.test.example` 为空。① 仅当原 megaui 工作区除本卡暂存项外 `libra status --short` 为空、`libra diff --name-only` 为空（含共写文件无任何并行计划未暂存 hunk）、满足上述 megaui 环境文件核对，**且**（涉及 E2E 门时）同级 `../mega2` 恰好位于本阶段登记的目标 SHA（成员卡为开工基线 `origin/main` SHA；RN-23 A 门为 `RN-23-03` 审计终点 SHA；RN-23 C 第 3 步为确切提交 M）、`libra status --short` 为空且满足上述 mega2 环境文件核对，才允许在原工作区直跑；② 任一条件不满足时（例如共写文件含并行计划未暂存 hunk 或工作区存在任意深度的私有 `.env*`），保留原工作区不动，在双仓独立干净布局 **`<临时父目录>/megaui`**（与原工作区处于**同一 `HEAD`**、仅合入并 `libra add` 暂存本卡完整候选，无其它改动或未跟踪文件、满足上述 megaui 环境文件核对）+ 同级 **`<临时父目录>/mega2`**（干净检出本阶段登记的目标 `mega2` SHA、满足上述 mega2 环境文件核对）中以显式测试配置运行全部本地门（含完成契约、卡内 Verification、ER-06 与 E2E 门）及 ER-05 评审。**原 megaui 与临时 megaui 两份检出的只读暂存相等核对（直接比对暂存区，兼容新增文件、兼容 `--cached` 检查，且允许原工作区保留并行计划的未暂存 hunk）：** ① 确认两份 `megaui` 检出处于同一 `HEAD`；② 在实际运行验收的 `<临时父目录>/megaui` 确认 `libra diff --name-only` 为空（无未暂存差异）、`libra status --short` 无任何 `??` 未跟踪文件且满足上述 megaui 环境文件核对；③ 比对两份 `megaui` 检出的 `libra diff --cached --name-status`（排序后）逐行相等，并对暂存清单中全部非删除路径分别执行 `libra ls-files -s -- <路径…>`，确认每个路径的**文件模式与暂存区 blob 哈希**逐行相等；④ 涉及 E2E 时确认 `<临时父目录>/mega2` 的 `HEAD` 等于本阶段登记的目标 SHA、`libra status --short` 为空且满足上述 mega2 环境文件核对。证据中登记核对结果、mega2 SHA 与显式配置来源（不记录凭据值）。任一门或评审后又有改动的，重新暂存并重跑全部受影响门与评审 |
  | megaui 一侧的最终验收 | 变体把「被测树包含全部成员最终变更」交给本计划定义：RN-23 在评审前的候选树上先跑通 A 门聚合守卫（`RN-23-01`，同级 `mega2` 检出 `RN-23-03` 审计终点 SHA，不得检出 M），并在 R 与 M 提交后、打 tag 前在干净同级布局 `<临时父目录>/megaui`（检出确切提交 R，满足全深度环境文件核对）+ `<临时父目录>/mega2`（检出确切提交 M，满足全深度环境文件核对）上完成 C 阶段本地完成契约（全量 Vitest 按上表「完成契约」路径白名单仅允许确切 4 个受控 opt-in/live-probe 套件按设计跳过并按实际 `liveBaseUrl` 与探活结果逐路径登记，全部必需用例零跳过）与全部 21 张前置卡的自动化聚合复验 + `check-docs-links.sh` / `RN-03` / `RN-46` 机械防漂移核对（自动化必需具名用例跳过数为 0），全部通过后才打 tag。见 RN-23 的「发布步骤」 |

- **远端运行的定位:** 模板 ER-04 的 D 组要求按执行时各 workflow 的实际触发条件逐项映射，megaui 的 workflow 不在模板的表里。按 2026-11-28 复核的 workflow（「事实基线」的「CI 与发布工作流」行），计入本计划的远端结果有四类：megaui `ci.yml` / `quality`（每一笔 `main` 推送，含 R）；mega2 `repository-gates.yml` / `linux`（RN-23 的版本面提交 M 推送到 `main`）；两仓 `docker.yml` 的 `release-gate`、amd64 与 arm64 两个 `build`、`docker`（版本 tag `v<version>`；全部成功才算通过，不可延期）；mega2 `mono-engine-deploy.yml` / `build-and-push`（M 修改 `Cargo.toml` / `Cargo.lock` 必然命中 `main` 推送过滤，属 RN-23 适用 D 项）。定位运行不得只按 `--commit <SHA>`（避免把同一 SHA 上的 `pull_request` 或 `workflow_dispatch` 运行误当推送门），须区分两类查询并固定 `attempt`：① **成员历史推送门证据查询**：执行 `gh run list -R <仓库> --workflow <文件> --branch main --event push --commit <提交 SHA> --json databaseId,headSha,event,headBranch,status,conclusion,attempt`，取目标 run 后执行 `gh run view <run ID> --attempt <attempt> -R <仓库> --json status,conclusion,attempt,jobs` 逐 job 核对（若 `list` 与 `view` 间发生重跑致最新 attempt 变化，须重新定位并登记实际最终 `attempt`）；② **RN-23 在打 tag 前核对两仓 R/M 最新质量门**（严格对齐 `.github/scripts/release-gate.mjs:83-100,261-262`，避免选中已被后续失败推送覆盖的历史绿灯）：**先不带 `--commit`** 执行 `gh run list -R <仓库> --workflow <文件> --branch main --event push --limit 1 --json databaseId,headSha,event,headBranch,status,conclusion,attempt`，核对返回的那一条最新 `main/push` 运行其 `headSha == <R 或 M>`、`status == "completed"` 且 `conclusion == "success"`，再以 `gh run view <run ID> --attempt <attempt> -R <仓库> --json status,conclusion,attempt,jobs` 逐 job 核对；③ **版本 tag `docker.yml` 查询**：执行 `gh run list -R <仓库> --workflow docker.yml --event push --commit <tag 解引用 SHA> --json databaseId,headSha,event,headBranch,status,conclusion,attempt`，核对 `headBranch == "v<version>"`，再以 `gh run view <run ID> --attempt <attempt> -R <仓库> --json status,conclusion,attempt,jobs` 逐 job 核对，将 `run ID`、`attempt` 与结论写入证据。RN-23 开工时重读这些 workflow 的触发条件，核对哪些结果写在它的「发布步骤」里。
- **卡片状态:** 两个状态字段的含义按模板 ER-04 与 G-12 megaui 成员推送变体，这里只写谁在哪一笔提交里登记。21 张前置卡（20 张 REL-01 成员卡 + 随组 `no-release` 文档卡 RN-46）与 RN-23 在自己的提交里登记 `in-progress` / `locally-accepted`；RN-23 取得 C 之后它们为 `remote-pending`；只有当 RN-23 的全部适用 D 项均了结——两仓版本 tag 的 `docker.yml`（`release-gate` / amd64 & arm64 `build` / `docker`）均实际 `success`，**且** mega2 `mono-engine-deploy.yml` / `build-and-push` 满足下列三条合法路径之一（① M 对应的该次 `build-and-push` 运行实际 `success`；② 在两仓 `docker.yml` 的 `release-gate` 均已实际 `success` 之后，按模板 ER-10 执行具名前滚修复提交 `F`，保留 M 的失败或缺失观察记录并核验 `F` 的 `build-and-push` 实际 `success`；③ 按模板 waiver 白名单取得具名用户批准的 D 延期 `EX-*` + `DEFER-*` 并登记；三条路径均未满足时一律保持 `remote-pending`，不得记作 `done` / `complete`）——之后才转为 `done` / `complete`。正常完成时由 RN-24 的提交逐卡登记，各远端事件的原始 UTC 时间照实保留。**未完成状态同步提交的严格时点约束（避免破坏 `release-gate` 的 `tag == main HEAD` 校验）：** 只有在以下两种时点之一，才允许单一发布者向 `megaui` `main` 推送只改三份共享记账文件的精确签名状态同步提交——① 两仓 `docker.yml` 的 `release-gate` 均已实际 `success`（此后某项 `build`/`docker` 或 `mono-engine-deploy` 失败、阻断或挂起）；② 本次发布尝试已确认永久停止/中止，或 `REL-01` 已记为 `blocked`（不再恢复原 tag 对应的 `release-gate`）。在正常等待质量门、等待对端 tag 后重跑 `release-gate` 或 D 仍在运行且仍可按既有规则恢复的窗口内，只在本地保留观察记录，**严禁推送任一仓 `main`**（详见 RN-23 的 `Rollback mode`）。RN-24 自己的状态见该卡。开工条件：后继前置卡在其 `Dependencies` 中每张卡的推送门通过之后开工；RN-24 的开工条件见它的「收口步骤」。
- **证据登记链:** 按变体的「记录链」。每张卡在自己的提交中先创建本卡在「实施证据汇总」中的证据行，登记评审前已确定的 A/B 门 Verification 结果摘要与 ER-06 文档门逐文件核对（遵守「候选一致性」，不在评审前预填未知的 ER-05 `PASS`、提交 SHA 与推送门）；该卡经 ER-05 评审与推送之后才确定的字段——`review 结论`（`PASS`）、`提交 SHA`、`推送门`（`run ID` / `attempt` 与结论）及必要时同行「其它」列的同 SHA `cancelled` 观察——由下一张卡的提交原地更新该行补齐（若曾有修复提交则另起 `RN-xx（修复）` 或 `RN-xx（修复<正整数>）` 行同样由后继提交补齐，并同步更新 `docs/plan/plan-status.md` 与 `docs/plan/README.md`；「实施证据汇总」格式约定：各列单元格正文内若需写竖线须转义为 `\|`，`任务` 列仅填无反引号或成对单反引号包围的 `RN-xx`、`RN-xx（修复）` 或 `RN-xx（修复<正整数>）`（禁止不平衡反引号），`review 结论` 列仅填最终结论 `PASS`（可加平衡反引号；评审主体与详情记入同行「其它」列或 Review log），`提交 SHA` 列仅填该笔提交的唯一 7–40 位小写十六进制 SHA（推荐填完整 40 位 SHA 以免短 SHA 歧义，可加平衡反引号），`推送门` 列成功时严格按固定格式填 `run <正整数 run ID> / attempt <正整数 attempt> / success`（`success` 可加平衡反引号，尾部可选成对半角 `(YYYY-MM-DD HH:MM:SS UTC)` 或成对全角 `（YYYY-MM-DD HH:MM:SS UTC）`，严禁附带其它状态文本；若同 SHA 重跑前曾发生 `cancelled`，其原 `run ID` / `attempt` / `cancelled` 观察如实写入同行「其它」列；失败/超时/确认未触发的原提交行则在「推送门」列据实登记其最终非成功结论或「确认未触发，无 run ID」，并由后续 `RN-xx（修复）` 或 `RN-xx（修复<正整数>）` 行承接最终 `success`）），REL-01 的逐成员推送记录就是这些行；最后一张前置卡 RN-46（或其末条修复行）的上述提交后字段由 RN-23 的记账提交 R 原地更新补齐；RN-23 的发布记录正常完成时由 RN-24 的提交登记（未完成或 `blocked` 时按上条时点约束由单一发布者状态同步提交登记），所以 RN-24 是本计划必设的卡；RN-24 自己那次推送之后才有的记录**严格遵守**模板「使用规则」的「终止链末端提交例外」（`../mega2/docs/plan/plan-template.md:49` 与本仓 `docs/plan/plan-template.md:39` 一致）与 `docs/plan/plan-status.md` 维护规则第 6 条：**至迟在推送后的下一工作日观察一次运行并入库登记实际状态**，按四种实际状态分流：① **仍在排队/运行中**：在下一工作日截止前可先等待其自然结束（常规 `quality` 超时上限 120 分钟，可避免无谓取消）；若至下一工作日截止时仍处于 `queued` 或 `in_progress`，**按模板第 49 行如期入库登记**：搭车例行同步或以一笔明确的 `plan-status.md` 维护提交在 `plan-status.md` 中将 RN-24 行登记为 `remote-pending` 并记录提交 SHA、已有的 `run ID`、`attempt`、观察 UTC 时间与当时实际状态（`queued`/`in_progress`，不把本计划或 RN-24 标记为 `done`/`complete`，不重启终止链；并在 `plan-status.md` 的 RN-24 行备注显式注明「模板第 49 行过渡窗口，勿按维护规则第 4 条回改」；计划正文自身的状态字段留待终态例行同步统一更正，该过渡窗口内的状态差异属于模板第 49 行「终止链末端提交例外」，不按 `plan-status.md` 维护规则第 4 条回改）；因 `megaui` `.github/workflows/ci.yml:12-14` 设置了 `cancel-in-progress: true`，该维护提交推送后会取消 RN-24 仍在排队/运行中的旧运行，待该维护提交自身的 `quality` 运行结束且 `main` 上无 `queued`/`in_progress` 的 `quality` 运行后（若自托管 runner 持续不可用/排队连续超 2 个工作日则先升级由用户裁定），对被取消的原 RN-24 运行按分支 ③ 在原 SHA 重跑 `quality` 取得 `success` 后按 ② 收口，若无法重跑或失败则转分支 ④；② **已 `success`**：执行一次状态例行同步提交，登记 RN-24 的 SHA、`quality` run ID / `attempt`、观察 UTC 时间与 `success` 结论，一并更新 `docs/plan/plan-status.md`（「一、计划一览」改为 `已收口`）、`docs/plan/README.md` 与本计划正文中**仅限** RN-24 的 `Lifecycle / Acceptance`、「实施证据汇总」RN-24 行的完整实绩（含评审前冻结提交的 A/B 门 Verification 摘要、兼容与文档收口第 5 项两项人工核对结论、ER-05 `PASS` 结论、C①/③/④ 核对记录、提交 SHA、远端确认与 `quality` 结果）与「完成判据」的 5 项 `[末端补记]` 勾选（`DC-04,05,09,12,14`；该例行同步提交自身不再要求再次补记其推送门）；③ **已 `cancelled`**：保留原观察记录，先确认 `main` 上当前无 `queued` 或 `in_progress` 的 `quality` 运行（否则待其结束后再操作），再在原 SHA 上重跑 `quality` 取得 `success`（登记新 `attempt`）后按 ② 收口，无法重跑或失败转 ④；④ **失败、确认未触发，或原运行 `cancelled` 且无法重跑**：无需等待不存在的运行，保留原 SHA 的失败 `run ID` / `attempt`、原 `cancelled` 的 `run ID` / `attempt` 及无法重跑的事实依据、或确认未触发观察记录（仓库、ref、SHA、核实 UTC 时间与依据，无 run ID），提交经完整本地门（含模板第 295 行 C①/C③/C④）与 ER-05 评审的具名前滚修复提交，待该修复提交的 `quality` 实际 `success` 后，在例行同步中同时登记原观察记录、RN-24 及修复提交的完整实绩（含修复提交 SHA、成功 `run ID` / `attempt` 及受影响验收复核结果）作为 RN-24 与本计划的终态收口证据。一次推送的结果按实际发生的三种形式之一登记，不补造：运行成功的，记提交、`run ID`、`attempt` 与结论；运行失败（或 `cancelled` 且无法重跑）后修复的，保留原提交与它失败/`cancelled` 的 `run ID` / `attempt`（后者另记无法重跑的依据）；确认未触发后修复的，登记仓库、ref、提交、核实的 UTC 时间与依据，并写明没有 run ID。后两种的修复提交另起一行，记它的提交、成功的 `run ID` / `attempt` 与对受影响验收的复核结果。
- **ER-06:** 每张卡都填写 `Docs and compatibility impact`，逐文件列出受影响的文档（含 E2E 的两处目录）。
- **ER-07:** 按模板 ER-07 与 megaui `AGENTS.md`「签名策略」：先读取 `commit.gpgSign`，未显式配置时再检查 `vault.signing`（若 `vault.signing=true` 不得记作无签名）；本计划未登记任何 ER-07 签名豁免，因此每次提交后均须以 `libra log -1 --pretty=raw <提交 SHA>` 核对同一 SHA 同时具备 `gpgsig` 头与真正的 `Signed-off-by` trailer，无论本地签名配置如何，读取失败、缺少 `gpgsig` 或缺少 `Signed-off-by` 的提交一律停止并禁止推送（须先修复签名配置并重新签名提交后再核对）。
- **更新时间:** 各卡状态字段、「实施证据汇总」、「修订历史」的新行与 `docs/plan/plan-status.md` 快照头记录 UTC 时钟时间，格式 `YYYY-MM-DD HH:MM:SS UTC`。
- **计划执行状况:** 由两份文件分工维护并随每张卡在同一精确提交中同步：① `docs/plan/plan-status.md` 是全仓单一执行状况视图，维护顶部 UTC 快照时间、「一、计划一览」中本计划行（链首 `RN-45` 提交时将本计划状态由 `未启动` 转为 `实施中` 并把展开表自「二、未启动的计划与卡」迁入「三、实施中的计划与当前卡」，其后全程保持 `实施中` 直至 `RN-24` 推送后的例行同步改为 `已收口`）、逐卡展开表（23 张卡各自的 `Lifecycle / Acceptance`、提交 SHA / run 摘要）、入口卡判定、「五、延后决策或实施项（`DEFER-*` 汇总）」与「六、跨计划依赖（`DEP-*` 现行生效项）」，并承担 RN-24 推送后末端证据的下一次例行补记；② `docs/plan/README.md` 是 `docs/plan/` 目录索引，保留本计划一行状态与摘要（计划状态、当前卡号、两个状态字段的卡数、最近已通过推送门的短 SHA、发布后的版本号与两仓 Release 链接——链接文字分别为 `megaui v<version>` 与 `mega2 v<version>`、目标为各自 Release `url`——最近更新 UTC 时间、未解除的 `DEP-*` 编号及 `DEP-04` 接手状态）。
- **证据:** 不新建证据文件或文件夹。强制门（A / B、推送门、C、D）的结果与基线写入本计划的「实施证据汇总」或该卡的 `Current evidence`，不写进卡的 `Verification`。可以记录的内容：提交与树的 ID、run ID、结论、UTC 时间、测试计数、镜像标识与 GitHub Release 的 URL；不记录令牌、口令等凭据（ER-11）。`docs/implementation/` 下的产品与实现文档、E2E 的 `catalog/<spec>.md` 是交付物，不是证据文件。
- **ER-14 测试资源清理:** 测试创建的资源由创建它的测试或执行者清理，成功与失败两条退出路径都要清理：`RN_PG_URL` 所指的一次性实例由执行者在运行结束后销毁，测试启动的子进程在测试结束时终止。E2E 在联调栈中留下的不只是文档与上传对象，还有测试注册的用户、账号与会话，helper 结束时不删除它们；所以 E2E 只在本次运行专属的联调栈上执行，由 RN-45 交付的脚本整栈销毁。迁移与契约套件的既有夹具以 `docker rm -f` 删除容器、不带 `-v`，`postgres:16` 镜像声明的匿名数据卷会留在 daemon 上（`packages/database/src/test-support/isolated-pg.ts:71`、`:297-312`、`:328`、`:367`）；本计划不修改夹具，也不替它自动清理：单凭「新出现且未被容器使用」不能证明一个卷属于本卡，按这个条件删除可能删掉别人的数据，所以本计划不规定任何删除卷的步骤。夹具留下的匿名卷登记为接受的剩余（见「风险登记」），由 daemon 的所有者自行处置；修正夹具的清理不在本计划范围内。

## 实施顺序

全串行。下列卡间依赖边（`A -> B` 表示 A 先于 B）与各卡 `Dependencies`、粒度审计表的 `deps` 列由同一份数据生成，三者一致。相邻卡之间的边用于串行化共写的计划与索引文件（G-10）；其余的边是产物依赖，被消费的产物写在各卡的 `Dependencies` 中。外部前置 `DEP-02`、`DEP-03` 只作用于首卡 RN-45，不是卡间边；`DEP-04` 是向外移交，不阻塞本计划任何卡（原 `DEP-07` 已因独立提交 `2e2100716e12` 先行修复文档断链而关闭）；`DEP-05` 只作用于 RN-23 的兼容审计；`DEP-08` 约束进入 `REL-01` 跨计划排他期时与并行草稿的窗口串行及共享记账文件的 hunk 核对，均不是卡间边。RN-45 交付 E2E 联调栈的运行脚本，排在所有带 E2E 门的卡之前。另有两条顺序约束来自已决议的设计：代码块的显示、按键与字面量保护先于入口（ADR-RN-08）；反向链接的来源资格过滤先于摘要展示（ADR-RN-09）。

- `RN-45 -> RN-25`
- `RN-25 -> RN-02`
- `RN-45 -> RN-02`
- `RN-02 -> RN-33`
- `RN-45 -> RN-33`
- `RN-33 -> RN-03`
- `RN-45 -> RN-03`
- `RN-03 -> RN-40`
- `RN-45 -> RN-40`
- `RN-40 -> RN-34`
- `RN-03 -> RN-34`
- `RN-45 -> RN-34`
- `RN-34 -> RN-35`
- `RN-40 -> RN-35`
- `RN-45 -> RN-35`
- `RN-35 -> RN-26`
- `RN-02 -> RN-26`
- `RN-40 -> RN-26`
- `RN-45 -> RN-26`
- `RN-26 -> RN-36`
- `RN-35 -> RN-36`
- `RN-40 -> RN-36`
- `RN-45 -> RN-36`
- `RN-36 -> RN-04`
- `RN-34 -> RN-04`
- `RN-03 -> RN-04`
- `RN-40 -> RN-04`
- `RN-35 -> RN-04`
- `RN-26 -> RN-04`
- `RN-45 -> RN-04`
- `RN-04 -> RN-05`
- `RN-45 -> RN-05`
- `RN-05 -> RN-41`
- `RN-25 -> RN-41`
- `RN-26 -> RN-41`
- `RN-45 -> RN-41`
- `RN-41 -> RN-07`
- `RN-07 -> RN-42`
- `RN-42 -> RN-08`
- `RN-08 -> RN-44`
- `RN-44 -> RN-43`
- `RN-42 -> RN-43`
- `RN-08 -> RN-43`
- `RN-43 -> RN-06`
- `RN-44 -> RN-06`
- `RN-45 -> RN-06`
- `RN-06 -> RN-37`
- `RN-43 -> RN-37`
- `RN-45 -> RN-37`
- `RN-37 -> RN-46`
- `RN-07 -> RN-46`
- `RN-26 -> RN-46`
- `RN-04 -> RN-46`
- `RN-46 -> RN-23`
- `RN-23 -> RN-24`

### 依赖登记表

| ID | direction | 类型 | 对象 | Owner | 产物与可用性判据 | 证据 | 超时与失败策略 |
|---|---|---|---|---|---|---|---|
| DEP-01 | — | — | 已撤销（2026-11-26 11:01:39 UTC；发布方式已由用户决定，见 REL-01） | — | — | — | — |
| DEP-02 | incoming | 审批 | 本计划的评审 `PASS`，以及计划入库 | 评审方（Codex、Claude）；执行者 | 「Review log」记录 Codex 与 Claude 全范围 `PASS`，P0 / P1 全部关闭；随后按 megaui `AGENTS.md`「计划维护」，以**只含** `docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md` 与 `docs/plan/README.md` 的精确签名提交进入 megaui `origin/main`（模板、总表或 `AGENTS.md` 的先导治理提交先于本提交入库），且须对先导治理提交后的基线逐 hunk 核对 `libra diff --cached -- docs/plan/README.md docs/plan/plan-status.md`，确认暂存内容**仅包含本计划所属条目**（不含并行草稿如 `plan-20261128-system-admin.md` 的未入库行），并核对提交路径、`Signed-off-by`、`gpgsig` 与远端 SHA | **R26 双评审全 6 范围 12/12 `PASS`（0 P0 / 0 P1，2026-11-28）**，本计划正随精确签名提交入库 `megaui` `origin/main`（入库提交 SHA 与远端确认由链首 `RN-45` 开工按 ER-01 / 证据登记链核验补记） | 持续阻断，无等待上限；`FAIL` 则修订后复审。升级对象：用户 |
| DEP-03 | incoming | 上游 revision | mega2 `docs/plan/plan-template.md` v2.6 进入 mega2 `origin/main` | mega2 维护者（用户） | 唯一现行解除判据：mega2 `origin/main` 上 `docs/plan/plan-template.md` 的 SHA-256 等于本计划受审时所依据的文件摘要 `361cde966151a46273c7477b6664495bc01d0d5923bf3569816fc910cf8ae7cd`，并在此登记入库提交 SHA（若改为迁移至本仓 `docs/plan/plan-template.md` v1.0，须先对本计划作规范性修订并通过全范围复审 `PASS` 后再替换本项） | 2026-11-28：v2.6 仍仅存在于 mega2 本地工作区，摘要匹配但尚未提交入库 | 持续阻断，无等待上限。入库文件的摘要与上述值不符时，按实际入库的模板复审本计划。升级对象：用户 |
| DEP-04 | outgoing | 跨计划 | 移出本计划的六组范围：文档删除（DEFER-RN-21）、Markdown 导出与导入（DEFER-RN-22）、每日页（DEFER-RN-23）、块选择（DEFER-RN-24）、入向未链接提及的方案验证（DEFER-RN-25）、并发块移动的方案验证（DEFER-RN-26） | 接收方：承接这些范围的后续计划，尚未成稿、待认领；是否启动由用户决定 | 本计划交出上述范围及其输入材料（「移出、作废与未使用的编号」所列的原卡编号，R1、R2 中针对这些卡的评审条目），此后不再重做。接手凭据：后续计划成稿并在 megaui `docs/plan/plan-status.md` 与 `docs/plan/README.md` 登记，其「与其它计划的关系」写明承接的 `DEFER-RN-*` 编号；届时在「非目标与延后项」与 `plan-status.md` 对应行的「承接位置」填入该计划的文件名 | 用户 2026-11-27 的决定（缩小为第一期）；2026-11-28 核对：尚无接收计划，状态为待认领 | 不设等待上限，不阻塞本计划的任何卡与完成判据。未认领时这六项保持延后，本计划不代为实现，也不为它们预留接口 |
| DEP-05 | incoming | 审批 | megaui `main` 相对上一稳定版 `v0.44.0` 已删除页面路由 `/{lang}/workspace/agent` 与 `/{lang}/workspace/agent/[threadId]`（由本计划之外的工作完成），且 `apps/web/lib/adapter/home.ts:202-207` 仍生成旧线程地址。本项是这次删除的发布凭据 | 该改动的所有者；用户 | 取得并在此登记下列三项可核验凭据之一，兼容审计方可对该项下「patch 足够」的结论：① 恢复两条兼容入口或重定向，并在实际候选上实测 `/{lang}/workspace/agent` 与 `apps/web/lib/adapter/home.ts:202-207` 生成的旧线程深链均可正常到达且附测试/核对证据；② 更高版本的双仓稳定发布 `v<newer>` 已包含此路由变更，RN-23 开工时的兼容审计起点更新为 `v<newer>`（登记两仓 `v<newer>` tag 解引用 SHA，并确认 `v<newer>` 至 R 父提交间无未获凭据的路由删除）；③ 用户（仓库所有者）书面裁定这两条路由不属于受支持的公开契约并登记裁定原文与日期（若用户决定改走 `minor` / `major` 发布，则须另做规范性修订并复审后再发版） | 2026-11-28 复核（`libra ls-tree -r --name-only`）：`v0.44.0`（解引用为 `7adb75da0905`）的树中有 `apps/web/app/[lang]/workspace/agent/page.tsx` 与 `apps/web/app/[lang]/workspace/agent/[threadId]/page.tsx`，megaui `main`（`8ca228f1bf8d`）的树中仍没有 `workspace/agent` 下的任何文件，且 `home.ts:202-207` 仍引用旧线程路径；尚无上述凭据 | 只阻断 RN-23 的兼容审计（patch 是否足够），不阻断前置成员卡。持续阻断，无等待上限；上述凭据未取得前禁止以 patch 发布，按模板 G-12 阻断发布。升级对象：用户 |
| DEP-06 | — | — | 已撤销（2026-11-28 01:46:34 UTC，R10；本计划不以分支保护为前提，见「风险登记」，不复用编号） | — | — | — | — |
| DEP-07 | — | — | 已关闭（2026-11-28；原向并行草稿 `plan-20261128-system-admin.md` 交付 `RN-01` 断链修复；已由独立提交 `2e2100716e12` 先行修复 `document-page-features.md:33`，`RN-01` 作废，均不复用编号） | — | — | `libra show 2e2100716e12`；`bash scripts/check-docs-links.sh` 退出码 0 | — |
| DEP-08 | incoming | 审批 | 与并行草稿 `plan-20261128-system-admin.md` 的 **`REL-01` 跨计划排他期**串行裁定（兼顾共享迁移号池与 `plan-status.md` / `README.md` 逐 hunk 暂存） | 用户；双方计划执行者 | 同步登记于 `docs/plan/plan-status.md`「六、跨计划依赖（`DEP-*` 现行生效项）」：若 `plan-20261128-system-admin.md` 入库并拟与本计划同时进入发布期，进入前须由用户书面裁定双方窗口顺序并按裁定执行（默认规则：本计划自链首 `RN-45` 推送起进入 **`REL-01` 跨计划排他期**，至 `RN-23` 版本发布点发布完成止，对方版本发布切片排在排他期结束之后，或在 `RN-45` 推送前完成）；`RN-45`（ER-01）与 `RN-23` 开工时各作一次只读核对，双方共写记账文件均逐 hunk 暂存 | 2026-11-28：对方尚在草稿评审阶段（未入库），当前无并行发布冲突 | 对方未入库或未同时进入发布期时不阻断 `RN-45` 开工；核对发现即将并行发版时暂停并升级由用户书面裁定先后顺序 |

### 发布分组与并发窗口

本计划登记一个发布组 REL-01：模板 G-12（具名用户指令的计划级单次 patch 发布）及其 **megaui 成员推送变体**。

**用户指示（逐字）：** 2026-11-26 的会话中，用户写道「改为末尾只发布一次」（登记于 2026-11-26 11:10:31 UTC）。随后对提问「改为末尾只发布一次后，各任务卡完成时是否仍逐卡推送 megaui main（每卡跑 CI，不改版本、不打 tag）？」，用户选择了选项「逐卡推送 main」。

本计划满足该变体的前提：计划文件位于 megaui，全部成员卡只修改 megaui，用户的指示写明成员逐卡推送。

| ID | 成员 | 唯一发布点 | 窗口规则 | 失败回滚顺序 | 理由 |
|---|---|---|---|---|---|
| REL-01 | `plan release child`：RN-45、RN-25、RN-02、RN-33、RN-03、RN-40、RN-34、RN-35、RN-26、RN-36、RN-04、RN-05、RN-41、RN-07、RN-42、RN-08、RN-44、RN-43、RN-06、RN-37（共 20 张代码卡）。随组的 `no-release` 文档卡：RN-46（`self + RN-23`，与上述 20 张成员卡合称「21 张前置卡」；原 RN-01 已因 `2e2100716e12` 作废） | RN-23（`Task type=release`，`plan release point of REL-01`） | 成员按变体逐卡推送 megaui `main`，每张前置卡的推送门都须通过，记录按「证据登记链」登记。**`REL-01` 跨计划排他期**自链首 `RN-45` 推送起至 `RN-23` 版本发布点发布完成止：期间成员不修改版本面、不推送版本 tag、不创建 GitHub Release、不触发版本镜像发布；排他期内不插入其它发布切片（含并行草稿 `plan-20261128-system-admin.md` 的独立发布切片——一旦进入 `REL-01` 跨计划排他期，该计划的版本发布须排在排他期结束之后，或在 `RN-45` 推送前完成，或先取得用户书面裁定与规范性修订，见 `DEP-08` 与「与其它计划的关系」）。版本发布只在 **`RN-23` 版本发布点**进行一次，按 megaui `AGENTS.md`「双仓同版本发布」与模板 ER-04「C 发布收口门」执行，本计划的参数写在 RN-23 的「发布步骤」里，本表不复述 | 版本发布之前：`Rollback mode` 为 `revert` 的成员按依赖逆序在 megaui `main` 上以 revert 提交撤回（RN-45 仅在首张消费脚本的带 E2E 门后继卡 RN-02 推送到 megaui `main` 之前可 revert，RN-25 不消费脚本；自 RN-02 交付起以前滚提交修复脚本）。只前滚、不 revert 的有三处（组外的 RN-24 也只前滚订正）：RN-07（已在保留使用的库上应用的迁移）、RN-26，以及自 RN-26 交付起它所依赖的 RN-25、RN-40、RN-02、RN-35（ADR-RN-08）、RN-44（来源过滤，ADR-RN-09）。恢复之后在恢复后的树上重跑仍保留各卡的 Verification。RN-23 开始发布之后出现失败或中断：停止，仅在两仓 `docker.yml` 的 `release-gate` 均已实际 `success` 之后、或本次发布尝试已确认永久停止/中止或 `REL-01` 记为 `blocked` 时，由单一发布者以只改三份共享记账文件的精确签名提交登记现状与各卡实际状态（仍可按既有规则恢复或等待 `release-gate` 时只在本地记录、不推送任一仓 `main`），由用户决定下一步；已推送的提交、tag 与 Release 不撤回（RN-23 的 `Rollback mode`）。需要第二个版本时 REL-01 记为 `blocked`，取得用户对新版本的决定后再前滚 | 用户 2026-11-26 的指示（见上）；双仓发布耗时长，逐卡发布需要 20 次 |

**版本与审计起点:** 本计划只在 RN-23 对 mega2 的版本面做一次 patch 递增（mega2 `Cargo.toml` 的 `version` 与 `Cargo.lock`）；megaui 没有版本面文件，发布版本取自 mega2。兼容审计与发布说明的起点是最后一次协同发布的同名 tag 在两仓各自解引用出的提交，撰写时为 `v0.44.0`；RN-23 开工时重新读取并登记。

RN-24 是 RN-23 之后的终态仅证据收口卡，在 REL-01 之外：只推送计划与索引的状态提交，不 bump、不打 tag、不创建 Release。按变体的「记录链」，它登记 RN-23 的发布记录，是本计划必设的卡。

**并发声明:** 全串行（RN-45 → RN-25 → RN-02 → RN-33 → RN-03 → RN-40 → RN-34 → RN-35 → RN-26 → RN-36 → RN-04 → RN-05 → RN-41 → RN-07 → RN-42 → RN-08 → RN-44 → RN-43 → RN-06 → RN-37 → RN-46 → RN-23 → RN-24）。

**发布者:** 执行本计划的单一 Agent，由用户指定；负责各卡的 megaui 推送与 `quality` 跟踪，以及 RN-23 的两仓发布与远端结果跟踪（ER-12）。

**发布窗口顺序:** 本计划仅在 **`RN-23` 版本发布点**执行一次双仓版本发布；成员卡按「实施顺序」逐卡推送 `megaui` `main` 属于 **`REL-01` 跨计划排他期**（自链首 `RN-45` 推送起至 `RN-23` 版本发布点发布完成止），成员推送本身不是版本发布动作。

### Phase 0: E2E 门的前提

**目标:** 交付 E2E 联调栈的运行脚本（RN-45），使后续各卡的 E2E 门可以执行（原文档链接检查修复 RN-01 已由独立提交 `2e2100716e12` 先行完成并作废）。

**进入条件:** DEP-02 与 DEP-03 已解除，且 `2e2100716e12` 已进入 `megaui` `origin/main`、`bash scripts/check-docs-links.sh` 退出码为 0。

**退出条件:** RN-45 的推送门已通过。

### Phase 1: 编辑器基础输入

**目标:** 块拆分保持内容；行内格式；标题、引用、分割线入口；代码块的显示、按键、字面量保护与入口；编号项的显示与输入（RN-25、RN-02、RN-33、RN-03、RN-40、RN-34、RN-35、RN-26、RN-36、RN-04、RN-05、RN-41）。

**进入条件:** RN-45 的推送门已通过。

**退出条件:** 上述各卡的推送门已通过。

### Phase 2: 反向链接

**目标:** 反向链接逐条显示上下文并能定位到来源块：文档来源先按资格过滤；每个来源分组保留一个标题链接（文档来源指向来源文档首页，其它来源保留接口返回的原地址），组内每次引用保留一条条目，每条条目都有自己的链接；编辑者进入聚焦子树，只读用户在阅读视图中看到来源块（RN-07、RN-42、RN-08、RN-44、RN-43、RN-06、RN-37）。

**进入条件:** RN-41 的推送门已通过。

**退出条件:** 上述各卡的推送门已通过。

### Phase 3: 发布与收口

**目标:** 补齐一期升级与止损操作文档，完成唯一一次版本发布并收口（RN-46、RN-23、RN-24）。

**进入条件:** RN-37 的推送门已通过。

**退出条件:** RN-24 完成，「完成判据」全部满足。

## 任务卡

任务 ID 使用 `RN` 前缀。编号被引用后不重排：拆分出的新卡追加新编号，因此**编号顺序不等于执行顺序**，执行以「实施顺序」为准。

### 移出、作废与未使用的编号

移出的范围按 DEP-04（`outgoing`）登记向外移交。

| 编号 | 处置 | 说明 |
|---|---|---|
| RN-09、RN-21 | 移出 | 方案验证（入向未链接提及、并发块移动），转 DEFER-RN-25、DEFER-RN-26 |
| RN-10、RN-27、RN-28、RN-39 | 移出 | 文档删除，转 DEFER-RN-21 |
| RN-12、RN-13、RN-14、RN-15、RN-29 | 移出 | Markdown 导出与导入，转 DEFER-RN-22 |
| RN-16、RN-17、RN-18 | 移出 | 每日页，转 DEFER-RN-23 |
| RN-19、RN-31 | 移出 | 块选择，转 DEFER-RN-24 |
| RN-01 | 作废 | 原修复 `docs/implementation/document-page-features.md:33` 图片占位语法断链，已由独立提交 `2e2100716e12`（`docs(editor): use valid image link example`）在 megaui `main` 先行修复（`bash scripts/check-docs-links.sh` 退出码 0），本计划不再执行，由 `RN-45` 接任链首入口卡 |
| RN-22 | 作废 | 差距清单复核；差距清单不再入库，本计划的范围以「当前缺口」与延后项为准 |
| RN-11、RN-20 | 作废 | 回收站与恢复转 DEFER-RN-15；批量结构操作转 DEFER-RN-18 |
| RN-30、RN-32、RN-38 | 未使用 | 修订过程中曾预留，未成卡 |

以上编号都不复用。

### 任务卡粒度规则（强制）

沿用模板 v2.6 的 G-01..G-13 与「Verification 判定口径」（`../mega2/docs/plan/plan-template.md`），不在此重复。本计划的计数口径：

- **AC** 按模板 G-03 的「独立可失败谓词」如实计数，不按用例编号数替代谓词数，**全部 23 张活动卡的每一条判据末尾均显式标注 `〔<测试文件或核对口径>；<k> 项谓词〕`**：
  - 计数细则（严格保守、机械可复算）：① 单一整份正文 JSON、响应多重集或标量的单一深相等断言在每个独立输入/夹具下计 1 项谓词；② 参数化用例的每个独立输入、子情形、语言界面、preset 或资源类别分别计数，并与该子情形内可独立失败的行为断言数相乘；③ 同一条内可独立失败的多个行为断言（如计算样式的粗体与斜体、表格计数与单元格文字、菜单展示与插入结果、返回路径与 SQL 条数、账本哈希与列定义等）逐项累加。
  - 未登记 waiver 的 4 张卡（RN-44 `5/8`、RN-46 `19/20`、RN-23 `11/12`、RN-24 `10/12`）逐条标注的谓词之和均不超过所属卡型上限。
  - 已登记门族型验收 waiver 的 19 张代码 / 迁移卡（EX-01..EX-19）：每条编号对应一个名称以其编号开头的具名测试用例（可以是覆盖多个独立子情形或独立断言的参数化用例）；各卡 `Granularity` 的 `AC=<sum>/8@EX-ID`、waiver 行、粒度审计表与 `docs/plan/plan-status.md` 均取该卡全部判据标注的 `<k>` 之和，并同时在 waiver 行注明具名用例数，保证机械可复算。
  - 文档卡（RN-46）与发布卡（RN-23、RN-24）的判据没有自动化测试用例，对应「Verification」中同编号的只读命令或具名的人工核对。
- **VER** 按模板 G-03 细则计数：代码卡一次整文件自动化运行为一门（若另含独立人工代码核对则单独列门并计入，如 `RN-03` 为 `3/8`）；文档卡与发布卡中，每条可执行只读命令计一门、手工核对按独立核对项分别计数（例如 `RN-46` 17 项原子人工核对 + 2 条只读命令计 `19/20`、`RN-23` 3 条自动化/机械命令门 + 8 项人工核对计 `11/12`、`RN-24` 7 项人工核对 + 2 条只读命令计 `9/12`）。零命中守卫只有 `rg` 退出码为 1 才算通过，退出码大于 1 按命令失败处理。
- **不计入：** ER-04 的强制门（完成契约、推送门，以及 RN-23「发布步骤」中属于 ER-04/ER-08 的通用五段式发布说明结构与 C② / 打 tag 前发布动作、RN-24「收口步骤」中属于 ER-04/G-12 记录链与 `plan-status.md` 维护规则的通用证据补记与状态总表同步清单）和 ER-06 同卡文档门。
- **落点**按生产文件所在的具体目录计数；测试文件、只被测试读取的夹具（`__fixtures__/` 下的 JSON 与测试辅助生成脚本）、文档、E2E 目录、计划文件与 ER-08 的版本面不计入生产文件（G-04）。因此 RN-46、RN-23 与 RN-24 的生产落点与生产文件都是 0：RN-46 交付文档产物，RN-23 的版本面与锁文件属于发布写集，RN-24 的三份文件是共享记账产物。

#### 字段全局默认与例外

各卡都在卡内写出全部必填字段，下列默认值只用于说明取值规则：

- **Release boundary 默认:** `plan release child of REL-01`（代码卡）
- **Task type 默认:** `implementation`
- **Rollback mode 默认:** `revert`
- **Migration and rollback 默认:** N/A：无 schema 迁移
- **Security and privacy 默认:** 继承 GC-07、GC-11
- **Performance budget 默认:** 继承 GC-10

**默认覆盖：**

| 任务 | 偏离的字段 | 取值与理由 |
|---|---|---|
| RN-45 | Rollback mode / Security and privacy | `revert`（有条件，见卡内：仅在首张消费脚本的带 E2E 门后继卡 RN-02 推送到 megaui `main` 之前可 revert，RN-25 不消费脚本；自 RN-02 交付起以前滚提交修复脚本）/ 见卡内：取值与理由写在卡内 |
| RN-25 | Rollback mode | `revert`（有条件，见卡内）：RN-26 交付之前可以 revert；自 RN-26 交付起随它保留，只前滚（ADR-RN-08） |
| RN-02 | Rollback mode | `revert`（有条件，见卡内）：RN-26 交付之前可以 revert；自 RN-26 交付起随它保留，只前滚（ADR-RN-08） |
| RN-40 | Rollback mode | `revert`（有条件，见卡内）：RN-26 交付之前可以 revert；自 RN-26 交付起随它保留，只前滚（ADR-RN-08） |
| RN-35 | Rollback mode | `revert`（有条件，见卡内）：RN-26 交付之前可以 revert；自 RN-26 交付起随它保留，只前滚（ADR-RN-08） |
| RN-26 | Rollback mode / Migration and rollback | `forward-only` / 见卡内：没有 schema 迁移，但已保存的代码内容依赖本卡的保护，缺陷只前滚修复 |
| RN-04 | Migration and rollback | 见卡内：取值与理由写在卡内 |
| RN-07 | Task type / Rollback mode / Migration and rollback | `migration` / `forward-only` / 见卡内：已应用的迁移保留，只以前向迁移修复；恢复验证见卡内 |
| RN-08 | Performance budget | 见卡内：具体的读取范围、键数上限与查询次数上界 |
| RN-44 | Rollback mode / Migration and rollback / Security and privacy | `forward-only` / 见卡内 / 见卡内：安全过滤只前滚修复，不 revert（ADR-RN-09） |
| RN-43 | Security and privacy / Performance budget | 见卡内 / 见卡内：取值与理由写在卡内 |
| RN-46 | Task type / Rollback mode / Release boundary / C/D coverage from | `docs` / `revert`（有条件，见卡内：仅在 `RN-23` 记账提交 R 推送之前可 revert，此后只前滚订正以保留运维文档）/ `no-release` / `self + RN-23`：随组的文档卡，自 `RN-23` 拆出（G-09），交付「一期升级与止损说明」静态操作文档供 `RN-23` 发布说明逐字引用，自行推送 megaui `main`，推送门是本卡自己的 D 项，版本化的门由 RN-23 提供 |
| RN-23 | Task type / Version increment / Release write set / Release boundary / Rollback mode / C/D coverage from / Migration and rollback / Security and privacy / Performance budget | `release` / `patch` / mega2 `Cargo.toml` 的 `version` 与 `Cargo.lock` / `plan release point of REL-01` / `immutable-release` / `self` / `N/A`（本卡不新增迁移，在发布说明中逐字引用 RN-46 交付的一期升级与止损说明并填入确切 R 的待办迁移清单）/ 继承 GC-07、GC-11，发布证据不记录令牌等凭据（可记录的内容见「执行检查必备需求」的「证据」）/ `N/A` |
| RN-24 | Task type / Rollback mode / Release boundary / C/D coverage from / Performance budget | `release` / `forward-only` / `independent`（ER-08 终态仅证据收口）/ `self`（见卡内「收口步骤」）/ `N/A`；`Security and privacy` 继承 GC-07、GC-11，证据不记录令牌等凭据。`Rollback mode` 为 `forward-only`：本卡的提交是发布记录与各卡终态的首次入库，不整卡 revert；发现登记有误时以新的提交追加更正项、更正值、依据与时间，保留原记录 |

**规则 waiver（`EX-*`）：** 下表只使用模板白名单中的「G-03 条目上限（门族型验收）」。本计划没有登记 ER-07 签名要求或 ER-04 D 组完成证据的豁免。

| 例外 ID | 任务 | 豁免项 | 理由与补偿措施 | Approver | Review round | 证据 | 有效期 |
|---|---|---|---|---|---|---|---|
| EX-01 | RN-25 | G-03 条目上限（门族型验收；仅 AC 计数） | 本卡的验收是同一恢复轴（文档块拆分的内容保持）上的机械门族：每条编号对应一个可单独运行的具名用例，按判据拆卡会把同一行为轴的实现与测试拆散（G-01 / G-02）。补偿：判据在卡内逐条枚举并标注独立谓词数（28 个具名用例 / 共 46 项独立谓词），分子如实写为 AC `46/8@EX-01`；任何一条不通过即整卡不达标；判据增减时同批更新本行与粒度审计表 | 用户（2026-11-27 会话内，对「是否具名批准这些卡使用模板的 G-03 门族型验收 waiver」选择「批准 waiver」） | R2 | 本卡「Acceptance criteria」的判据规范与「Verification」的整文件运行 | 本计划内 |
| EX-02 | RN-02 | G-03 条目上限（门族型验收；仅 AC 计数） | 本卡的验收是同一恢复轴（行内格式的标记输入）上的机械门族：每条编号对应一个可单独运行的具名用例，按判据拆卡会把同一行为轴的实现与测试拆散（G-01 / G-02）。补偿：判据在卡内逐条枚举并标注独立谓词数（27 个具名用例 / 共 50 项独立谓词），分子如实写为 AC `50/8@EX-02`；任何一条不通过即整卡不达标；判据增减时同批更新本行与粒度审计表 | 用户（2026-11-27 会话内，对「是否具名批准这些卡使用模板的 G-03 门族型验收 waiver」选择「批准 waiver」） | R2 | 本卡「Acceptance criteria」的判据规范与「Verification」的整文件运行 | 本计划内 |
| EX-03 | RN-33 | G-03 条目上限（门族型验收；仅 AC 计数） | 本卡的验收是同一恢复轴（行内格式的持久化与只读显示）上的机械门族：每条编号对应一个可单独运行的具名用例，按判据拆卡会把同一行为轴的实现与测试拆散（G-01 / G-02）。补偿：判据在卡内逐条枚举并标注独立谓词数（18 个具名用例 / 共 26 项独立谓词），分子如实写为 AC `26/8@EX-03`；任何一条不通过即整卡不达标；判据增减时同批更新本行与粒度审计表 | 用户（2026-11-27 会话内，对「是否具名批准这些卡使用模板的 G-03 门族型验收 waiver」选择「批准 waiver」） | R2 | 本卡「Acceptance criteria」的判据规范与「Verification」的整文件运行 | 本计划内 |
| EX-04 | RN-03 | G-03 条目上限（门族型验收；仅 AC 计数） | 本卡的验收是同一恢复轴（/ 菜单的块变体入口）上的机械门族：每条编号对应一个可单独运行的具名用例，按判据拆卡会把同一行为轴的实现与测试拆散（G-01 / G-02）。补偿：判据在卡内逐条枚举并标注独立谓词数（10 个具名用例 / 共 35 项独立谓词），分子如实写为 AC `35/8@EX-04`；任何一条不通过即整卡不达标；判据增减时同批更新本行与粒度审计表 | 用户（2026-11-27 会话内，对「是否具名批准这些卡使用模板的 G-03 门族型验收 waiver」选择「批准 waiver」） | R2 | 本卡「Acceptance criteria」的判据规范与「Verification」的整文件运行 | 本计划内 |
| EX-05 | RN-40 | G-03 条目上限（门族型验收；仅 AC 计数） | 本卡的验收是同一恢复轴（叶子块的折叠与聚焦可见性）上的机械门族：每条编号对应一个可单独运行的具名用例，按判据拆卡会把同一行为轴的实现与测试拆散（G-01 / G-02）。补偿：判据在卡内逐条枚举并标注独立谓词数（11 个具名用例 / 共 53 项独立谓词），分子如实写为 AC `53/8@EX-05`；任何一条不通过即整卡不达标；判据增减时同批更新本行与粒度审计表 | 用户（本卡在 R3 修订中因判据拆细而超限；用户于 2026-11-27 会话内以「同意沿用 waiver」确认它沿用 2026-11-27 对该类 waiver 的批准） | R3 超限 / R5 批准 | 本卡「Acceptance criteria」的判据规范与「Verification」的整文件运行 | 本计划内 |
| EX-06 | RN-34 | G-03 条目上限（门族型验收；仅 AC 计数） | 本卡的验收是同一恢复轴（分割线的插入入口）上的机械门族：每条编号对应一个可单独运行的具名用例，按判据拆卡会把同一行为轴的实现与测试拆散（G-01 / G-02）。补偿：判据在卡内逐条枚举并标注独立谓词数（16 个具名用例 / 共 61 项独立谓词），分子如实写为 AC `61/8@EX-06`；任何一条不通过即整卡不达标；判据增减时同批更新本行与粒度审计表 | 用户（2026-11-27 会话内，对「是否具名批准这些卡使用模板的 G-03 门族型验收 waiver」选择「批准 waiver」） | R2 | 本卡「Acceptance criteria」的判据规范与「Verification」的整文件运行 | 本计划内 |
| EX-07 | RN-35 | G-03 条目上限（门族型验收；仅 AC 计数） | 本卡的验收是同一恢复轴（代码块内的按键）上的机械门族：每条编号对应一个可单独运行的具名用例，按判据拆卡会把同一行为轴的实现与测试拆散（G-01 / G-02）。补偿：判据在卡内逐条枚举并标注独立谓词数（14 个具名用例 / 共 65 项独立谓词），分子如实写为 AC `65/8@EX-07`；任何一条不通过即整卡不达标；判据增减时同批更新本行与粒度审计表 | 用户（2026-11-27 会话内，对「是否具名批准这些卡使用模板的 G-03 门族型验收 waiver」选择「批准 waiver」） | R2 | 本卡「Acceptance criteria」的判据规范与「Verification」的整文件运行 | 本计划内 |
| EX-08 | RN-26 | G-03 条目上限（门族型验收；仅 AC 计数） | 本卡的验收是同一恢复轴（代码内的自动转换豁免）上的机械门族：每条编号对应一个可单独运行的具名用例，按判据拆卡会把同一行为轴的实现与测试拆散（G-01 / G-02）。补偿：判据在卡内逐条枚举并标注独立谓词数（17 个具名用例 / 共 106 项独立谓词），分子如实写为 AC `106/8@EX-08`；任何一条不通过即整卡不达标；判据增减时同批更新本行与粒度审计表 | 用户（2026-11-27 会话内，对「是否具名批准这些卡使用模板的 G-03 门族型验收 waiver」选择「批准 waiver」） | R2 | 本卡「Acceptance criteria」的判据规范与「Verification」的整文件运行 | 本计划内 |
| EX-09 | RN-05 | G-03 条目上限（门族型验收；仅 AC 计数） | 本卡的验收是同一恢复轴（编号项的显示）上的机械门族：每条编号对应一个可单独运行的具名用例，按判据拆卡会把同一行为轴的实现与测试拆散（G-01 / G-02）。补偿：判据在卡内逐条枚举并标注独立谓词数（9 个具名用例 / 共 67 项独立谓词），分子如实写为 AC `67/8@EX-09`；任何一条不通过即整卡不达标；判据增减时同批更新本行与粒度审计表 | 用户（2026-11-27 会话内，对「是否具名批准这些卡使用模板的 G-03 门族型验收 waiver」选择「批准 waiver」） | R2 | 本卡「Acceptance criteria」的判据规范与「Verification」的整文件运行 | 本计划内 |
| EX-10 | RN-07 | G-03 条目上限（门族型验收；仅 AC 计数） | 本卡的验收是同一恢复轴（链接索引的来源块列迁移）上的机械门族：每条编号对应一个可单独运行的具名用例，按判据拆卡会把同一行为轴的实现与测试拆散（G-01 / G-02）。补偿：判据在卡内逐条枚举并标注独立谓词数（14 个具名用例 / 共 26 项独立谓词），分子如实写为 AC `26/8@EX-10`；任何一条不通过即整卡不达标；判据增减时同批更新本行与粒度审计表 | 用户（2026-11-27 会话内，对「是否具名批准这些卡使用模板的 G-03 门族型验收 waiver」选择「批准 waiver」） | R2 | 本卡「Acceptance criteria」的判据规范与「Verification」的整文件运行 | 本计划内 |
| EX-11 | RN-42 | G-03 条目上限（门族型验收；仅 AC 计数） | 本卡的验收是同一恢复轴（来源块的提取与写入）上的机械门族：每条编号对应一个可单独运行的具名用例，按判据拆卡会把同一行为轴的实现与测试拆散（G-01 / G-02）。补偿：判据在卡内逐条枚举并标注独立谓词数（13 个具名用例 / 共 29 项独立谓词），分子如实写为 AC `29/8@EX-11`；任何一条不通过即整卡不达标；判据增减时同批更新本行与粒度审计表 | 用户（本卡在 R3 修订中因判据拆细而超限；用户于 2026-11-27 会话内以「同意沿用 waiver」确认它沿用 2026-11-27 对该类 waiver 的批准） | R3 超限 / R5 批准 | 本卡「Acceptance criteria」的判据规范与「Verification」的整文件运行 | 本计划内 |
| EX-12 | RN-08 | G-03 条目上限（门族型验收；仅 AC 计数） | 本卡的验收是同一恢复轴（祖先路径的批量读取）上的机械门族：每条编号对应一个可单独运行的具名用例，按判据拆卡会把同一行为轴的实现与测试拆散（G-01 / G-02）。补偿：判据在卡内逐条枚举并标注独立谓词数（12 个具名用例 / 共 25 项独立谓词），分子如实写为 AC `25/8@EX-12`；任何一条不通过即整卡不达标；判据增减时同批更新本行与粒度审计表 | 用户（本卡在 R4 修订中因判据拆细而超限；用户于 2026-11-27 会话内以「同意沿用 waiver」确认它沿用 2026-11-27 对该类 waiver 的批准） | R4 超限 / R5 批准 | 本卡「Acceptance criteria」的判据规范与「Verification」的整文件运行 | 本计划内 |
| EX-13 | RN-43 | G-03 条目上限（门族型验收；仅 AC 计数） | 本卡的验收是同一恢复轴（反向链接接口的来源块定位）上的机械门族：每条编号对应一个可单独运行的具名用例，按判据拆卡会把同一行为轴的实现与测试拆散（G-01 / G-02）。补偿：判据在卡内逐条枚举并标注独立谓词数（20 个具名用例 / 共 62 项独立谓词），分子如实写为 AC `62/8@EX-13`；任何一条不通过即整卡不达标；判据增减时同批更新本行与粒度审计表 | 用户（2026-11-27 会话内，对「是否具名批准这些卡使用模板的 G-03 门族型验收 waiver」选择「批准 waiver」） | R2 | 本卡「Acceptance criteria」的判据规范与「Verification」的整文件运行 | 本计划内 |
| EX-14 | RN-37 | G-03 条目上限（门族型验收；仅 AC 计数） | 本卡的验收是同一恢复轴（反向链接的来源块展示与跳转）上的机械门族：每条编号对应一个可单独运行的具名用例，按判据拆卡会把同一行为轴的实现与测试拆散（G-01 / G-02）。补偿：判据在卡内逐条枚举并标注独立谓词数（12 个具名用例 / 共 57 项独立谓词），分子如实写为 AC `57/8@EX-14`；任何一条不通过即整卡不达标；判据增减时同批更新本行与粒度审计表 | 用户（2026-11-27 会话内，对「是否具名批准这些卡使用模板的 G-03 门族型验收 waiver」选择「批准 waiver」） | R2 | 本卡「Acceptance criteria」的判据规范与「Verification」的整文件运行 | 本计划内 |
| EX-15 | RN-36 | G-03 条目上限（门族型验收；仅 AC 计数） | 本卡的验收是同一恢复轴（代码块内的候选菜单抑制）上的机械门族：每条编号对应一个可单独运行的具名用例，按判据拆卡会把同一行为轴的实现与测试拆散（G-01 / G-02）。补偿：判据在卡内逐条枚举并标注独立谓词数（5 个具名用例 / 共 98 项独立谓词），分子如实写为 AC `98/8@EX-15`；任何一条不通过即整卡不达标；判据增减时同批更新本行与粒度审计表 | 用户（2026-11-27 会话内已具名批准该卡使用门族型验收 waiver，见「评审结论与修订记录」；R11 按 G-03 独立谓词复算后恢复登记） | R11 | 本卡「Acceptance criteria」的判据规范与「Verification」的整文件运行 | 本计划内 |
| EX-16 | RN-04 | G-03 条目上限（门族型验收；仅 AC 计数） | 本卡的验收是同一恢复轴（代码块的插入入口）上的机械门族：每条编号对应一个可单独运行的具名用例，按判据拆卡会把同一行为轴的实现与测试拆散（G-01 / G-02）。补偿：判据在卡内逐条枚举并标注独立谓词数（11 个具名用例 / 共 33 项独立谓词），分子如实写为 AC `33/8@EX-16`；任何一条不通过即整卡不达标；判据增减时同批更新本行与粒度审计表 | 用户（2026-11-27 会话内已具名批准该卡使用门族型验收 waiver，见「评审结论与修订记录」；R11 按 G-03 独立谓词复算后恢复登记） | R11 | 本卡「Acceptance criteria」的判据规范与「Verification」的整文件运行 | 本计划内 |
| EX-17 | RN-41 | G-03 条目上限（门族型验收；仅 AC 计数） | 本卡的验收是同一恢复轴（编号项的输入与键盘编辑）上的机械门族：每条编号对应一个可单独运行的具名用例，按判据拆卡会把同一行为轴的实现与测试拆散（G-01 / G-02）。补偿：判据在卡内逐条枚举并标注独立谓词数（11 个具名用例 / 共 37 项独立谓词），分子如实写为 AC `37/8@EX-17`；任何一条不通过即整卡不达标；判据增减时同批更新本行与粒度审计表 | 用户（2026-11-27 会话内已具名批准该卡使用门族型验收 waiver，见「评审结论与修订记录」；R11 按 G-03 独立谓词复算后恢复登记） | R11 | 本卡「Acceptance criteria」的判据规范与「Verification」的整文件运行 | 本计划内 |
| EX-18 | RN-06 | G-03 条目上限（门族型验收；仅 AC 计数） | 本卡的验收是同一恢复轴（反向链接上下文展示）上的机械门族：每条编号对应一个可单独运行的具名用例，按判据拆卡会把同一行为轴的实现与测试拆散（G-01 / G-02）。补偿：判据在卡内逐条枚举并标注独立谓词数（8 个具名用例 / 共 13 项独立谓词），分子如实写为 AC `13/8@EX-18`；任何一条不通过即整卡不达标；判据增减时同批更新本行与粒度审计表 | 用户（本卡在 R3、R4 修订中因判据拆细而超限；用户于 2026-11-27 R5 会话内以「同意沿用 waiver」具名确认它与 RN-40、RN-42、RN-08 一同沿用 2026-11-27 对该类 waiver 的批准，见「修订历史」2026-11-27 11:58:58 UTC 行；R11 按 G-03 独立谓词复算后恢复登记） | R3–R4 超限 / R5 批准 / R11 恢复登记 | 本卡「Acceptance criteria」的判据规范与「Verification」的整文件运行 | 本计划内 |
| EX-19 | RN-45 | G-03 条目上限（门族型验收；仅 AC 计数） | 本卡的验收是同一恢复轴（E2E 联调栈的专属运行与清理）上的机械门族：每条编号对应一个可单独运行的具名用例，按判据拆卡会把同一行为轴的实现与测试拆散（G-01 / G-02）。补偿：判据在卡内逐条枚举并标注独立谓词数（8 个具名用例 / 共 251 项独立谓词），分子如实写为 AC `251/8@EX-19`；任何一条不通过即整卡不达标；判据增减时同批更新本行与粒度审计表 | 用户（2026-11-28 04:49:59 UTC 会话内，对「是否具名批准为 RN-45 登记 G-03 门族型验收 waiver（EX-19）？」选择「批准 EX-19（RN-45 使用 G-03 门族型验收 waiver）：保留 7 条性质 / 8 个参数化具名用例在一张卡内交付与验收，按独立谓词如实计数并全量通过」） | R12 | 本卡「Acceptance criteria」的判据规范与「Verification」的整文件运行 | 本计划内 |

#### 任务卡粒度审计表

| 任务 | type | axis | recovery | complete | self-contained | AC | VER | landing / prod-files | scope | deps | writeset | release | split-from | exception |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| RN-45 | implementation | E2E 联调栈的专属运行与清理 | 仅在首张消费脚本的带 E2E 门后继卡 RN-02 推送到 megaui main 之前可 revert（RN-25 不消费脚本），runbook 回到修改前；自 RN-02 交付起以前滚提交修复脚本，不整卡撤回 | yes | yes | 251/8@EX-19 | 1/8 | 1 / 1 | S | DEP-02、DEP-03 | no-overlap | REL-01 plan child | RN-01 | EX-19 |
| RN-25 | implementation | 文档块拆分的内容保持 | RN-26 交付之前 revert 本卡提交，文档编辑器回到现有拆分；RN-26 交付之后本卡的拆分命令随 RN-26 保留，不整卡撤回，确需关闭本卡的用户功能时按「里程碑验收与回滚」M1 以前向提交处理 | yes | yes | 46/8@EX-01 | 4/8 | 2 / 4 | M | RN-45 | 序列化于 RN-45 | REL-01 plan child | N/A | EX-01 |
| RN-02 | implementation | 行内格式的标记输入 | RN-26 交付之前 revert 本卡提交，撤回输入转换与新增的样式类，已保存的格式位仍是合法正文；RN-26 交付之后 inline-format.tsx 随 RN-26 保留，不整卡撤回，确需关闭本卡的用户功能时按「里程碑验收与回滚」M1 以前向提交处理 | yes | yes | 50/8@EX-02 | 4/8 | 3 / 3 | M | RN-25、RN-45 | 序列化于 RN-25 | REL-01 plan child | N/A | EX-02 |
| RN-33 | implementation | 行内格式的持久化与只读显示 | revert 本卡提交 | yes | yes | 26/8@EX-03 | 5/8 | 1 / 1 | S | RN-02、RN-45 | 序列化于 RN-02 | REL-01 plan child | RN-02 | EX-03 |
| RN-03 | implementation | / 菜单的块变体入口 | revert 本卡提交 | yes | yes | 35/8@EX-04 | 3/8 | 2 / 2 | M | RN-33、RN-45 | 序列化于 RN-33 | REL-01 plan child | N/A | EX-04 |
| RN-40 | implementation | 叶子块的折叠与聚焦可见性 | RN-26 交付之前 revert 本卡提交；RN-26 交付之后本卡随 RN-26 保留，不整卡撤回，确需关闭本卡的用户功能时按「里程碑验收与回滚」M1 以前向提交处理 | yes | yes | 53/8@EX-05 | 2/8 | 4 / 4 | M | RN-03、RN-45 | 序列化于 RN-03 | REL-01 plan child | RN-04 | EX-05 |
| RN-34 | implementation | 分割线的插入入口 | revert 本卡提交；已保存的分割线仍是合法正文 | yes | yes | 61/8@EX-06 | 4/8 | 2 / 2 | M | RN-40、RN-03、RN-45 | 序列化于 RN-40 | REL-01 plan child | RN-03 | EX-06 |
| RN-35 | implementation | 代码块内的按键 | RN-26 交付之前 revert 本卡提交；RN-26 交付之后本卡创建的 code-block.tsx 及其挂载随 RN-26 保留，不整卡撤回，确需关闭本卡的用户功能时按「里程碑验收与回滚」M1 以前向提交处理 | yes | yes | 65/8@EX-07 | 4/8 | 2 / 4 | M | RN-34、RN-40、RN-45 | 序列化于 RN-34 | REL-01 plan child | RN-04 | EX-07 |
| RN-26 | implementation | 代码内的自动转换豁免 | 自交付起只前滚，不得 revert 本卡，也不得把可写的 Web 切换到不含本卡保护的构建（含本计划版本之前的构建）；本卡的依赖（RN-35 的 code-block.tsx 及其挂载、RN-02 的 inline-format.tsx，以及 RN-25、RN-40）自本卡交付起不整卡撤回，确需关闭其用户功能时先修订那张卡的功能验收再前向关闭；恢复后的树须通过本卡全部用例（含 RN-26-01、RN-26-16 两个重开用例）才可部署 | yes | yes | 106/8@EX-08 | 6/8 | 3 / 11 | M | RN-35、RN-02、RN-40、RN-45 | 序列化于 RN-35 | REL-01 plan child | RN-04 | EX-08 |
| RN-36 | implementation | 代码块内的候选菜单抑制 | revert 本卡提交 | yes | yes | 98/8@EX-15 | 3/8 | 1 / 4 | M | RN-26、RN-35、RN-40、RN-45 | 序列化于 RN-26 | REL-01 plan child | RN-04 | EX-15 |
| RN-04 | implementation | 代码块的插入入口 | 以一笔恢复提交撤回本卡的产品改动即撤回入口（本卡不含 RN-26 的保护代码，其后的代码卡不消费本卡的代码或运行时产物，纯文档卡 RN-46 保留不撤回）；计划、状态总表与索引中的记账内容不反向应用：保留 RN-36 的证据行、登记恢复提交与本卡的实际状态、重算索引摘要；已保存的代码块仍是合法正文；恢复后的树须通过 RN-26 的全部用例（含 RN-26-01、RN-26-16 两个重开用例）才可部署 | yes | yes | 33/8@EX-16 | 4/8 | 2 / 2 | M | RN-36、RN-34、RN-03、RN-40、RN-35、RN-26、RN-45 | 序列化于 RN-36 | REL-01 plan child | N/A | EX-16 |
| RN-05 | implementation | 编号项的显示 | revert 本卡提交；已保存的 listKind 字段不受影响 | yes | yes | 67/8@EX-09 | 4/8 | 3 / 4 | M | RN-04、RN-45 | 序列化于 RN-04 | REL-01 plan child | N/A | EX-09 |
| RN-41 | implementation | 编号项的输入与键盘编辑 | revert 本卡提交；已保存的 listKind 仍由 RN-05 显示 | yes | yes | 37/8@EX-17 | 4/8 | 2 / 4 | M | RN-05、RN-25、RN-26、RN-45 | 序列化于 RN-05 | REL-01 plan child | RN-05 | EX-17 |
| RN-07 | migration | 链接索引的来源块列迁移 | 前滚：保留已应用的迁移文件，以新的前向迁移修复；列为可空，旧读写路径不受影响 | yes | yes | 26/8@EX-10 | 1/8 | 3 / 4 | M | RN-41 | 序列化于 RN-41 | REL-01 plan child | N/A | EX-10 |
| RN-42 | implementation | 来源块的提取与写入 | revert 本卡提交；已写入的 `source_block_id` 值留在库中，旧代码不读取它 | yes | yes | 29/8@EX-11 | 2/8 | 1 / 1 | S | RN-07 | 序列化于 RN-07 | REL-01 plan child | RN-07 | EX-11 |
| RN-08 | implementation | 祖先路径的批量读取 | revert 本卡提交 | yes | yes | 25/8@EX-12 | 1/8 | 1 / 1 | S | RN-42 | 序列化于 RN-42 | REL-01 plan child | N/A | EX-12 |
| RN-44 | implementation | 反向链接的来源资格过滤 | 只前滚：过滤推送后不 revert，缺陷以新的前向提交修复；关闭来源块定位时撤回 RN-43，本卡保留 | yes | yes | 5/8 | 1/8 | 1 / 1 | M | RN-08 | 序列化于 RN-08 | REL-01 plan child | RN-43 | N/A |
| RN-43 | implementation | 反向链接接口的来源块定位 | revert 本卡提交（先撤回依赖定位的 RN-37；RN-06 只消费文档级 `href` 与过滤，可以保留，撤回后在恢复的树上重跑 RN-06 的判据）；接口回到不含来源块字段，RN-44 的来源资格过滤保留，不随本卡撤回 | yes | yes | 62/8@EX-13 | 2/8 | 1 / 2 | M | RN-44、RN-42、RN-08 | 序列化于 RN-44 | REL-01 plan child | RN-08 | EX-13 |
| RN-06 | implementation | 反向链接上下文展示 | revert 本卡提交 | yes | yes | 13/8@EX-18 | 2/8 | 2 / 2 | S | RN-43、RN-44、RN-45 | 序列化于 RN-43 | REL-01 plan child | N/A | EX-18 |
| RN-37 | implementation | 反向链接的来源块展示与跳转 | revert 本卡提交 | yes | yes | 57/8@EX-14 | 4/8 | 3 / 4 | M | RN-06、RN-43、RN-45 | 序列化于 RN-06 | REL-01 plan child | RN-08 | EX-14 |
| RN-46 | docs | 一期升级与止损操作文档 | 仅在 RN-23 记账提交 R 推送之前可 revert 本卡提交；自 RN-23 推送起只前滚订正，保留操作文档 | yes | yes | 19/20 | 19/20 | 1 个文档产物；0 个生产落点，0 个生产文件 | S | RN-37、RN-07、RN-26、RN-04 | 序列化于 RN-37 | no-release | RN-23 | N/A |
| RN-23 | release | 本计划的版本发布 | 已推送的提交、tag、Release 与制品不撤回，失败处理按 megaui AGENTS.md 与模板 ER-04；仅在两仓 release-gate 均已 success 或发布已永久停止/REL-01 记为 blocked 时由单一发布者以只改三份共享记账文件的状态同步提交登记现状，需要第二个版本时 REL-01 记为 blocked | yes | yes | 11/12 | 11/12 | 0 / 0（发布写集为 mega2 版本面与锁文件，按 G-04 不计入） | S | RN-46、DEP-05 | 序列化于 RN-46 | REL-01 plan point | N/A | N/A |
| RN-24 | release | 计划终态收口 | 只前滚订正：以新的提交追加更正项、更正值、依据与时间，保留原记录 | yes | yes | 10/12 | 9/12 | 0 / 0（3 份共享记账产物，按 G-04 不计入） | S | RN-23 | 序列化于 RN-23 | independent | N/A | N/A |

各列与各卡 `Granularity` 行的同名字段一一对应；`recovery` 列就是 `Granularity` 中 `recovery=` 的恢复动作原文，各卡的 `Rollback mode`（四种模式之一）见卡内同名字段。AC 与 VER 列的分子不含 ER-04 的强制门与 ER-06 同卡文档门；超过上限的分子带对应的 `@EX-ID`。全部 23 行的结构化数值与口径均取自各卡的 `Granularity` 行（其中 RN-46、RN-23、RN-24 的 `landing / prod-files` 列附带简明范围注释）；门族卡的 AC 分子为卡内每条判据标注的独立谓词数之和。`landing / prod-files` 的落点清单写在各卡的 `Estimated scope` 中。

### Task RN-45: E2E 联调栈的运行脚本

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`（2026-11-29 01:39:52 UTC 本地 Verification 8 命中 / 8 通过 / 0 跳过；2026-11-29 02:15:17 UTC 推送门 `run 46212650230 / attempt 1 / success`。前态 `pending` / 空）

**Description:** 交付 `scripts/e2e-live-stack.sh`：在 megaui 根目录执行 `bash scripts/e2e-live-stack.sh <spec 路径…> [-g '<编号>']`（原样向 `pnpm exec playwright test "$@"` 透传 spec 路径与可选的 `-g '<编号>'` 等 Playwright 参数，保持含空格参数不拆分；宿主前置：`psql`、`curl`、`uuidgen`、内存配置解析器 [`node` 或 `python3`]、支持 `-f -` 与 `up --wait-timeout` 的 Docker Compose v2，以及本机 Docker unix socket 端点），它为这一次运行单独启动一套联调栈、核对之后运行给定的 spec，最后只清理自己创建的东西。本计划此后各卡的 E2E 门都用它运行。计划只规定它必须具备的性质，写法由实现决定：① 只在本机的 Docker 上操作——有效端点必须是本机的 unix socket 且其上的 daemon 可用，并固定给其后的每一次 `docker` 调用（含正常与失败清理路径：环境固定 `DOCKER_HOST`、不设置 `DOCKER_CONTEXT`，且按 Docker 全局选项语义解析命令参数，绝不使用 `-c`、`--context`、`-H`、`--host` 及其 `=` 携值形式覆盖端点）；② 将 `uuidgen` 输出先转为小写再校验为合法 UUID（兼容 macOS `uuidgen` 输出大写 UUID），项目名、网络名与全部构建镜像名均由该小写 UUID 派生，生成不出合法的 UUID 就停止，不使用任何固定的或共享的名字（`mega2-it`、`mega2-test-network`、`mega2:local`、`website-next:local`、`megaui-collab:local`），且单次运行四个构建服务的镜像名彼此互不相同；③ 把 Compose 文件（含本次覆盖——显式为本次一次性 `postgres` 服务注入 `POSTGRES_HOST_AUTH_METHOD=trust`）以固定 profile 参数（`--profile app --profile web`）解析**恰好一次**并只保存在内存变量中（不把包含已解析口令/密钥的配置写入任何宿主文件，且严禁使用 here-string `<<<` 或 here-doc `<<`——macOS `/bin/bash` 3.2 会为其向 `$TMPDIR` 写入临时文件——只允许 `printf '%s' ... |` 管道），在内存解析结果上核对：**所有启用且含 `build:` 的服务名集合恰等于 `{mega2, website-db-init, megaui-collab, website-next}` 四项（拒绝多出如 `git-cli` 等额外构建服务）**，四者各自具备互不相同的本次专属镜像名，且将解析得到的 `build.context` 与仓库根目录两边均规范化为物理路径（`pwd -P`，避免经符号链接进入仓库时逻辑路径误判）后逐服务精确匹配——`mega2` 严格等于同级 `../mega2` 物理目录，`website-db-init`、`megaui-collab`、`website-next` 严格等于当前 `megaui` 物理目录（禁止两仓对调）——网络与卷都属于本次运行，**且 `postgres` 服务环境变量含 `POSTGRES_HOST_AUTH_METHOD=trust`、解析配置中全部启用服务（覆盖 `postgres`、`redis`、`rustfs`、`mega2`、`megaui-collab`、`website-next` 等所有含 `ports` 的服务）的每一项 `ports` 发布的宿主 IP 均严格等于 `127.0.0.1`（启动前拒绝空 IP、`0.0.0.0`、`::` 或任何非回环映射）**；此后的每一次 Compose 启动、查询与清理均携带同一组 `--profile app --profile web`、携带 `--project-directory ../mega2/docker`、解析后的 `-f`/`--file` 有序参数列表**严格恰等于 `["-"]`**（严禁再追加任何额外 `-f`/`--file` 覆盖文件或引用 `docker-compose.test.yml`），经 stdin 管道喂入这同一份内存解析结果；④ 启动之前，凡已存在带本次名字（即使无本项目标签）**或**带本项目标签（即使名字不同）的容器、卷、网络、镜像，或任一清单查询失败、对清单的筛选出错，都立即停止：既不调用 Compose `up`，也不执行任何删除调用（不触碰预置的既有资源；筛选出错不得当作「没有」），更不调用 `pnpm`；⑤ 启动之后、宿主一侧第一次写入之前，从内存解析的 Postgres 配置读取 `POSTGRES_USER`、口令与映射端口，核对固定宿主端口上的全部三处 HTTP 服务（`19180`、`17001`、`17002` 逐一验证归属）与 Postgres 都属于本次运行（端口归属、三处 HTTP 探活、以该 `POSTGRES_USER` 执行的 `psql` 探活验证数据库实例标识与库名；本次专属内存覆盖为该仅绑定 `127.0.0.1` 的一次性新 Postgres 实例设置 `POSTGRES_HOST_AUTH_METHOD=trust`，使宿主侧 `psql` 无需通过 `PGPASSWORD`/连接串/`.pgpass` 接收口令即可验证本机映射端口归属，同时保留 `POSTGRES_PASSWORD` 供 `pnpm` 的 `DATABASE_URL` 导出与既有服务使用；启动等待、HTTP 探活与 `psql` 探活均有可配置的有限超时，挂起须在超时内以非零退出并进入清理），再把 spec 需要的环境导出给 spec 进程（被测站点地址、跳过本地 Web、使用同一 `POSTGRES_USER` 与联调栈自身口令的 `DATABASE_URL`、邮件与认证模式变量、`MEGA2_PUBLIC_BASE_URL`、`NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL`、从联调栈读到的 `BETTER_AUTH_SECRET` 与 `MEGA_COLLAB_INTERNAL_TOKEN`）；⑥ 运行给定的 spec 路径与可选参数，此前任何一步失败（含预检失败、`up` 中途失败、探活/归属核对失败或超时）都不运行 `pnpm`；⑦ 无论成功还是失败（包括 `up` 中途失败，以及 `up` 成功但随后端口/探活/数据库归属核对失败或超时）都只清理本次运行创建的对象：删除之前先从本次容器的挂载清单记下匿名卷 ID（它们的名字不带项目前缀，也没有项目标签），执行同一份内存配置驱动的 `down -v`，随后复查这些匿名卷 ID 并只对仍存在且确认归属本次的匿名卷补删，同时删除本次已生成的镜像；清理之后本次运行创建的容器、网络、具名卷、匿名卷与镜像五类资源一个都不剩才算清理成功。清理命令失败（含已存在的镜像删不掉；尚未生成的镜像不算）、五类资源任一类复查查到残留、或复查用的清单查询出错、或对复查结果的筛选出错，都以非零状态结束并列出对象（且诊断输出不得泄露任何凭据），但不掩盖 spec、启动或探活自己的非零失败状态（例如 `up` 或探活失败而清理成功时，脚本仍须以非零状态结束）。脚本与测试文件都要通过仓库现有的品牌残留与密钥守卫（品牌残留守卫扫描全仓，测试夹具同样不得照抄 `docker-compose.test.yml` 中的任何旧品牌字面串），不能出现守卫拒绝的字面写法（例如把密钥变量名直接写成赋值）；来自 Compose 与容器的数据库口令、`BETTER_AUTH_SECRET`、`MEGA_COLLAB_INTERNAL_TOKEN` **只导出给 `pnpm` 子进程**，不得泄漏到脚本调用的**任何其它外部子进程**的环境中，无论正常还是失败退出均不打印到 stdout/stderr、不出现在任何外部子进程的命令行参数、也不写入任何宿主文件。脚本内全部外部命令一律按裸命令名经 `PATH` 解析（禁止绝对/相对路径可执行调用如 `/usr/bin/...`、`./...`、`command -p`、`env -P` 或覆写 `PATH` 为系统目录），以保证测试的封闭 `PATH` 包装目录能够 100% 截获全部外部子进程。本卡的测试必须在独立临时父目录内自建 `megaui/scripts/`（拷贝被测脚本）与同级 `mega2/docker/` 沙箱布局——不依赖仓库外真实的 `../mega2`（兼容 CI 仅检出单仓 `.github/workflows/ci.yml:32`）——并将脚本执行的 `PATH` 锁定为测试专属封闭桩/包装目录（仅包含五项桩命令 `docker`/`curl`/`psql`/`pnpm`/`uuidgen` 以及脚本实际用到的全部外部工具包装器，含所选内存配置解析器 `node` 或 `python3`，未纳入记录包装的外部命令一律不可解析并失败，从而在正常与失败路径上完整捕获**全部外部子进程**的 `argv` 与 `env`；桩日志存放在不被凭据扫描覆盖的专用目录，脚本本身在单独指定的全新 `TMPDIR` 下运行）驱动真实的脚本，不启动容器。同时只替换 `apps/web/tests/e2e/TEST-CATALOG.md` 中 `## Live-tier runbook` 标题（第 49 行）与第 50 行空行之后的第 51–74 行旧命令块与第 75–76 行指向 `live-e2e-notes.md` 的说明，改为一段简短的指引（运行上面那条命令、它做什么、它从不触碰共享的联调栈），**原样保留**该文件第 1–50 行以及第 77–90 行（含第 77 行空行、第 78–90 行飞书说明与既有 Roam 回归目录条目）。唯一行为轴：E2E 联调栈的专属运行与清理。

**Split:** 自 RN-01 拆出（G-09，见「修订历史」）。

**Out of scope:** 转发到另一台机器的 Docker socket（单看端点无法与本机 daemon 区分，记为接受的剩余风险）；对共享联调栈运行 spec（脚本不提供这种方式）；把 live-tier E2E 接入 CI；mega2 仓库中的 Compose 文件（不修改，脚本以覆盖文件和解析结果适配它）；megaui `AGENTS.md` 的 CMD-07 与 CMD-09 文本（不变）；脚本在真实联调栈上的首次运行（发生在首张带 E2E 门的卡 RN-02；届时发现的缺陷以前滚提交修复，并在本卡的测试文件里补上对应用例）。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 现行 runbook 不可用：两条 Compose 命令和一行注释引用不存在的 compose 文件，项目名写死为共享的 `mega2-it`；数据库名错误，宿主端口写死为默认值，口令是占位符；不检查启动与探活是否成功；把证据指向独立文件 | `apps/web/tests/e2e/TEST-CATALOG.md:52`、`:56`、`:69` 写作 `../mega2/docker-compose.test.yml`，实际文件是 `../mega2/docker/docker-compose.test.yml`；`apps/web/tests/e2e/TEST-CATALOG.md:60` 写作 `mega2:replace-with-db-password@127.0.0.1:15432/website`；`apps/web/tests/e2e/TEST-CATALOG.md:52-57`、`:73`、`:76` |
| megaui 登记的联调栈启动命令使用共享的项目名，并说明构建上下文指向同级的 megaui | megaui `AGENTS.md:66`（CMD-09） |
| Compose 文件的网络名默认是各项目共用的；`app` 与 `web` 两个 profile 下有四个带 `build:` 的服务（`mega2` 指向 `..`，`website-db-init`/`megaui-collab`/`website-next` 指向 `../../megaui`），其中三个带各项目共用的固定本地标签，另其它 profile 中还有 `git-cli`（`:116`）等带 `build:` 与可写宿主挂载的额外服务；Postgres 端口（`:32`）可通过 `MEGA2_IT_PG_PORT` 配置，HTTP 服务三个宿主端口（`:239`、`:403`、`:460`）是固定的，另默认启动 redis（`:44`，`16379`、`MEGA2_IT_REDIS_PORT`）与 rustfs（`:65-66`，`19000`/`19001`）——后三者端口冲突时 `up` 自身失败并进入 ⑦ 清理且宿主测试不直接向其写入，故不纳入 ⑤ 归属核对；Postgres 服务只挂载初始化 SQL，数据目录落在镜像声明的匿名卷上，`app`/`web` profile 实际使用的具名卷只有 `mega2-data`（顶层另声明的 `scorpiofs-data` 属于 `scorpio` profile，`:468-470`，在 `app`/`web` 下不使用）；`docker compose -f -` 原生支持经 stdin 读取内存解析配置（2026-11-28 实测退出码 0）；原 runbook 第 63–64 行向宿主进程导出 `MEGA2_PUBLIC_BASE_URL=http://127.0.0.1:19180` 与 `NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL=ws://127.0.0.1:17002`（缺少两者会导致既有 `workspace-code.spec.ts:318` 与 `workspace-collab.spec.ts:135` 静默 `test.skip`）；`TEST-CATALOG.md` 第 77 行空行及第 78–90 行飞书测试说明与 FS-92 既有 Roam 回归入口不得误删；CI `quality` 仅检出 megaui 单仓（无 `../mega2`），故测试须自建临时同级沙箱布局 | `../mega2/docker/docker-compose.test.yml:472-474`；`:116`、`:208-212`、`:344-346`、`:388-392`、`:415-419`；`:32`、`:44`、`:65-66`、`:239`、`:403`、`:460`；`:38-39`、`:233-234`、`:468-470`；`apps/web/tests/e2e/TEST-CATALOG.md:63-64`、`:77-90`；`apps/web/tests/e2e/workspace-code.spec.ts:318`；`apps/web/tests/e2e/workspace-collab.spec.ts:135`；`.github/workflows/ci.yml:32` |
| 联调栈的 Web 使用 `megaui` 库，口令在 Postgres 服务的配置里；会话 helper 会在宿主上向 `DATABASE_URL` 指向的库注册用户 | `../mega2/docker/docker-compose.test.yml:27-29`、`:353`、`:425`；`apps/web/tests/e2e/helpers/mint-session-cli.ts:64-66` |
| 会话 helper 作为宿主上的子进程初始化认证：沿用宿主环境，需要 `EMAIL_PROVIDER` 与 `EMAIL_DEFAULT_FROM`，会读取不受版本控制的 `apps/web/.env`（已在环境中的变量优先），认证模式由 `AUTH_MODE` 与 `AUTH_PROVIDER` 决定；认证运行时还要求 `DATABASE_URL`、`BETTER_AUTH_SECRET` 与 `BETTER_AUTH_URL` | `apps/web/tests/e2e/helpers/session.ts:27-35`；`apps/web/tests/e2e/helpers/mint-session-cli.ts:11-23`、`:59-60`；`apps/web/lib/email-runtime.ts:54-58`；`packages/core/src/auth/mode.ts:62-73`；`apps/web/lib/env.ts:53-58`；`../mega2/docker/docker-compose.test.yml:434-435` |
| Playwright 的被测站点取自 `E2E_BASE_URL`，没有它就回落到本地的 `127.0.0.1:3000` 并可能自行启动本地 Web | `playwright.config.ts:3-9` |
| CI 的品牌残留守卫扫描全仓（含 `scripts/` 与 `tests/guards/`），拒绝两个旧品牌字面串（测试夹具不得照抄 `docker-compose.test.yml` 内任何旧品牌字面串，如 `:89-90`、`:94`、`:443`、`:445`）；密钥守卫有两处——`.github/workflows/ci.yml:261-283`（ER-11 残留扫描，其中 `:269` 清单含 `BETTER_AUTH_SECRET=` 与 `MEGA_COLLAB_INTERNAL_TOKEN=`）及 `scripts/check-secret-keys.sh:14-17,26`（扫描 `scripts/` 拒绝 `ENTERPRISE_OTP_HMAC_KEY`、`FEISHU_APP_SECRET` 硬编码） | `scripts/check-brand-residue.sh:12-13`、`:31-51`；`.github/workflows/ci.yml:261-283`（`:269`）、`:299-303`；`scripts/check-secret-keys.sh:14-17`、`:26` |
| 仓库的 shell 脚本放在 `scripts/`；针对脚本的守卫测试放在 `tests/guards/`，由根 Vitest 配置收集并在 CI 的单元测试步骤中执行，已有用例用临时目录里的桩可执行文件驱动真实脚本；`.github/scripts/` 下的 `node:test` 文件没有任何 workflow 执行 | `vitest.config.ts:18-22`；`.github/workflows/ci.yml:242-247`；`tests/guards/ci-ripgrep.test.ts:13-30`；`.github/workflows/docker.yml:35` |

**Acceptance criteria（门族判据规范，EX-19）:** 下列每条判据对应一个名称以其编号开头的具名用例（保留 8 条具名用例覆盖上述 7 条性质）；单独运行一条时，Vitest 加 `-t '<编号>'`，Playwright 经联调脚本透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`。验收以「Verification」中的整文件运行为准，任何一条不通过即整卡不达标。

- [x] **RN-45-01** 前置条件不满足时不启动、不删除且不运行 spec（在临时同级沙箱中参数化逐一注入 24 个独立场景，每个场景均断言 4 项：非零退出、未收到 `up`、零删除调用 [无 `down`/`rm`/`rmi`/`volume rm`/`network rm`，预置既有资源完好]、且桩从未收到 `pnpm`）：① 端点与 daemon 异常（3 个场景：有效端点非本机 unix socket；查端点失败；unix socket 上 daemon 不可用）；② `uuidgen` 输出非合法 UUID（1 个场景）；③a 解析后配置含非本次专属对象或非回环端口映射（5 个场景：构建服务镜像名、网络名、卷名各单独不属本次运行；`postgres` 端口发布含非 `127.0.0.1` 宿主 IP 如 `0.0.0.0` 或省略 `host_ip`；**非 `postgres` 启用服务（如 `website-next` 或 `redis`）端口发布含非 `127.0.0.1` 宿主 IP 如 `0.0.0.0` 或省略 `host_ip`**）；③b 解析后配置中 `build:` 服务集合与 `build.context` 异常（5 个场景：`mega2` 误指 `megaui` 目录，`website-db-init`、`megaui-collab`、`website-next` 各自单独误指 `../mega2` 目录 [比对前两边均规范化为物理路径]，以及解析结果多出 `git-cli` 等第五个启用且含 `build:` 的服务）；④ 既有资源占用——对容器、卷、网络、镜像 4 类资源**分别独立注入**「仅名字冲突（无本项目标签，尤其覆盖无项目标签但占用目标镜像名的反例）」与「仅项目标签匹配（名字无关）」各一例（共 8 个独立场景）；⑤ 任一清单查询失败（1 个场景）；⑥ 清单筛选出错（1 个场景）（24 场景 × 4 断言）。〔`e2e-live-stack.test.ts` (new)；96 项谓词〕
- [x] **RN-45-02** 正常路径与失败清理路径（2 条路径逐一验证）：查询端点之后桩收到的每一次 `docker` 调用，其有效端点均锁定为该 unix socket——环境满足 `DOCKER_HOST` 等于查询值且无 `DOCKER_CONTEXT`，且按 Docker 全局选项语义解析 `argv` 不含 `-c`、`--context`、`-H`、`--host` 及其 `=` 携值覆盖参数。〔`e2e-live-stack.test.ts`；6 项谓词〕
- [x] **RN-45-03** 以两个不同的 UUID 各运行一次，其中首次运行向桩 `uuidgen` 注入全大写 UUID（覆盖 macOS `uuidgen` 大写输出转小写）、第二次注入小写 UUID：两次各自产生的 6 项名称（项目名、网络名与 `mega2`、`website-db-init`、`megaui-collab`、`website-next` 四个构建服务镜像名）均包含各自转为小写后的 UUID（2 × 6 = 12 项），两次之间 6 项名称两两互不相同（6 项），且每次单次运行内四个构建服务的镜像名去重后均恰为 4 个互异名称（2 项）。〔`e2e-live-stack.test.ts`；20 项谓词〕
- [x] **RN-45-04** 正常路径上（在封闭 `PATH` 包装目录下记录脚本调用的**全部外部子进程**，遇到未受观测的外部命令入口即失败），逐项断言：桩记录显示 `docker compose ... config` **恰好调用一次**（1 项）；所有 Compose 调用（`config`、`up`、查询、取值、清理）均携带同一组 `--profile app --profile web` 参数（1 项）；`up` 及其后每一次 Compose 调用均携带 `--project-directory <同级 mega2/docker 目录>`（1 项）、按 `-f`/`--file` 解析后的有序 Compose 文件参数列表**严格恰等于 `["-"]`**（不含额外 `-f`/`--file` 覆盖文件也不含 `docker-compose.test.yml`，1 项）、且经 stdin 管道收到同一份内存解析配置（1 项）；内存解析配置中所有启用且含 `build:` 的服务名集合**恰等于** `{mega2, website-db-init, megaui-collab, website-next}`（1 项），且 4 个构建服务的 `(服务名, 物理化 build.context, 本次专属镜像名)` 逐一匹配预期映射（`mega2` → 物理 `mega2` 根目录，其余三服务 → 物理 `megaui` 根目录，4 项）；`up` 实收 stdin 内存配置中 `postgres` 服务环境变量包含 `POSTGRES_HOST_AUTH_METHOD=trust`（1 项）、`postgres` 的全部 `ports` 发布映射均显式含 `host_ip` 且严格等于 `"127.0.0.1"`（1 项），**且解析配置中全部非 `postgres` 启用服务（覆盖 `redis`、`rustfs`、`mega2`、`megaui-collab`、`website-next` 等所有含 `ports` 的服务）的每一项 `ports` 发布映射均显式含 `host_ip` 且严格等于 `"127.0.0.1"`（无 `0.0.0.0`、`::` 或省略 `host_ip`，1 项）**；用可识别的假凭据（口令与两密钥）配置桩返回，将包装日志置于扫描范围之外的专用目录、脚本运行于单独指定的全新 `TMPDIR`，断言 `up` 读入时工作目录及该 `TMPDIR` 无任何文件含假凭据（1 项）、脚本退出后工作目录及该 `TMPDIR` 无任何文件含假凭据（1 项）、stdout/stderr 不含假凭据（1 项）、**全部外部子进程**的 `argv` 均不含假凭据（1 项）；对 `scripts/e2e-live-stack.sh` 源码做确定性静态检查，确认① 除白名单重定向语法（仅允许重定向到 `/dev/null` 与文件描述符复制如 `>&2`/`2>&1`；脚本不使用 shell `>` 字符串比较而改用 `-gt`/解析器逻辑）外无任何文件写入重定向或 `tee`/`mktemp` 写入路径（1 项），② 无使用 `<<<` 或 here-doc 喂入已解析配置的写法（1 项），③ 脚本内不存在绕过封闭 `PATH` 的绝对/相对路径外部命令调用（无 `/bin/...`、`/usr/bin/...`、`/sbin/...`、`/usr/local/bin/...`、`./...`、`../...` 处于命令位置，也无 `command -p`、`env -P` 或把 `PATH` 重置为系统目录，1 项），④ 对该静态检查函数做负向自证——注入含无害绝对路径调用 `/usr/bin/true` 的夹具字符串，断言检查器拒绝并报告命中（1 项，防止未受 `PATH` 观测的外部进程静默绕过审计）。〔`e2e-live-stack.test.ts`；21 项谓词〕
- [x] **RN-45-05** 启动过程及启动后核对不通过或超时挂起时不运行 spec（参数化 12 类独立子场景，每类均断言 3 项：在超时界限内以非零状态结束、桩从未收到 `pnpm`、且进入本项目清理路径）：① 固定宿主端口非本项目发布——在三处健康探活全部返回 200 OK 的前提下，**分别独立**将 `19180`（`mega2`）、`17001`（`website-next`）、`17002`（`megaui-collab`）的端口归属设为其它项目（3 个独立子场景）；② `19180`、`17001`、`17002` 三处 HTTP 探活分别失败（3 个子场景）；③ 启动等待挂起与 HTTP 探活挂起（经测试短超时分别触发超时退出，2 个子场景）；④ 宿主连到的 Postgres 实例标识与容器内读到的不同（1 个子场景）；⑤ 当前库名不是 `megaui`（1 个子场景）；⑥ `docker compose ... up` 中途失败（1 个子场景）；⑦ `psql` 探活挂起（桩 `psql` 接受调用后挂起不返回，经测试短超时触发非零退出、未调用 `pnpm` 并进入启动后清理，1 个子场景）（12 场景 × 3 断言）。〔`e2e-live-stack.test.ts`；36 项谓词〕
- [x] **RN-45-06** 正常路径上（同上封闭 `PATH` 全外部子进程记录），桩 `pnpm` 收到的参数依次为 `exec`、`playwright`、`test` 与给定 spec 路径（且含空格的路径保持单个参数，1 项），且传入可选单例定位参数 `-g '<编号>'` 时原样透传给 `pnpm` 不拆分（1 项）；环境中逐项核对 9 个固定变量——`E2E_BASE_URL=http://127.0.0.1:17001`、`E2E_SKIP_WEBSERVER=1`、`BETTER_AUTH_URL=http://127.0.0.1:17001`、`EMAIL_PROVIDER=test`、`EMAIL_DEFAULT_FROM=noreply@mega2-it.test`、`AUTH_MODE=legacy`、`AUTH_PROVIDER=local`、`MEGA2_PUBLIC_BASE_URL=http://127.0.0.1:19180`、`NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL=ws://127.0.0.1:17002`（9 项）；从内存解析的 Postgres 配置读取假 `POSTGRES_USER`，核对 `psql` 探活使用该精确角色（1 项），并核对 `DATABASE_URL` 的 5 个组成——该精确角色、假口令、主机 `127.0.0.1`、桩返回的端口与 `megaui` 库（5 项）；核对 `BETTER_AUTH_SECRET` 与 `MEGA_COLLAB_INTERNAL_TOKEN` 分别等于桩返回的假密钥（2 项）；且这两个假密钥及假口令**仅出现在 `pnpm` 环境中**——不落盘到工作目录或脚本 `TMPDIR`（1 项）、不打印到 stdout/stderr（1 项）、不进任何外部子进程命令参数（1 项）、且脚本调用的**每一次非 `pnpm` 外部子进程**（覆盖全部桩与工具包装器）记录的环境变量中均不含任一假凭据值（1 项）。〔`e2e-live-stack.test.ts`；23 项谓词〕
- [x] **RN-45-07** 四条退出路径上（① spec 成功；② spec 失败；③ `up` 中途失败且已创建部分容器；④ `up` 成功但随后端口/探活/Postgres 归属核对失败；参数化逐一断言），桩收到的删除类调用恰好只针对本次运行创建的对象：同一份内存配置驱动的 `down -v`、本次已生成镜像的删除、以及 `down -v` 之前从本次容器挂载清单记下并在 `down -v` 之后复查仍残留的归属匿名卷的补删，且无任何其它对象的删除（4 路径 × 4 断言）。〔`e2e-live-stack.test.ts`；16 项谓词〕
- [x] **RN-45-08** 清理与退出状态及失败路径凭据保密规则（同上封闭 `PATH` 全外部子进程记录，参数化逐一断言）：① spec 以 7 结束时，即使清理同时失败，脚本仍以 7 结束（1 项）；② `up` 中途失败且清理成功、启动后探活失败且清理成功时，脚本均仍以非零状态结束（不被清理成功掩盖，2 项）；③ spec 成功而清理命令失败（如删除已存在的本次镜像失败）时，脚本以非零结束并列出对象（2 项）；④ spec 成功而复查异常——分别单独注入容器、网络、具名卷、匿名卷、镜像 5 类残留，以及**分别独立注入**「复查清单命令非零失败」与「清单命令成功但筛选/解析器出错」（共 7 个独立子场景，每个均断言非零退出并列出对应对象或脱敏错误，14 项）；⑤ `up` 中途失败且部分镜像尚未生成时，不把「镜像不存在」判为清理失败（1 项）；⑥ spec 与清理及复查均成功时以 0 结束（1 项）；⑦ 在 3 条失败退出子场景（`up` 部分启动失败、启动后探活失败、清理失败/残留）复用全外部子进程假凭据保密检查，逐条断言工作目录及脚本 `TMPDIR` 无假凭据落盘、stdout/stderr 无假凭据泄露、**全部外部子进程** `argv` 无假凭据泄露、以及**全部非 `pnpm` 外部子进程**记录环境中无假凭据泄露（同时保留上述对脱敏对象或错误名称的正向断言，3 失败路径 × 4 = 12 项）。〔`e2e-live-stack.test.ts`；33 项谓词〕
- [x] `Docs and compatibility impact` 所列文件均已更新，并在「实施证据汇总」逐文件登记路径与核对结果；其中对 `apps/web/tests/e2e/TEST-CATALOG.md` 须对照本卡开工基线执行 `libra diff --cached -- apps/web/tests/e2e/TEST-CATALOG.md` 只读核对，确认改动严格限于第 51–76 行 runbook 替换区，第 1–50 行及第 77–90 行（含第 77 行空行、第 78–90 行飞书说明与 FS-92 既有 Roam 入口）与开工基线逐字相同（ER-06 同卡强制门，不计入 AC/VER 上限）。

**Verification:**

- [x] `pnpm vitest run tests/guards/e2e-live-stack.test.ts --reporter=verbose` (new)：用例 RN-45-01 等 8 个（01、02、03、04、05、06、07、08） 全部出现、通过且未被跳过

**Dependencies:** DEP-02（外部前置，见「依赖登记表」）；DEP-03（外部前置，见「依赖登记表」；原前置 RN-01 已因独立提交 `2e2100716e12` 先行修复 `document-page-features.md:33` 断链而作废，开工前按 ER-01 确认 `2e2100716e12` 已进入 `origin/main` 且 `bash scripts/check-docs-links.sh` 退出码为 0）

**Deliverables:** N/A

**Implementation write set:** `scripts/e2e-live-stack.sh` (new)、`tests/guards/e2e-live-stack.test.ts` (new)、`apps/web/tests/e2e/TEST-CATALOG.md`、`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** `apps/web/tests/e2e/TEST-CATALOG.md`（仅替换 Live-tier runbook 标题之后的第 51–76 行旧命令块与 `live-e2e-notes.md` 引用，保留第 1–50 行以及第 77–90 行 [含第 77 行空行、第 78–90 行飞书说明与 FS-92 Roam 入口]，交付时以 `libra diff --cached -- apps/web/tests/e2e/TEST-CATALOG.md` 核对替换区外逐字不变）

**Rollback mode:** `revert`（仅在首张消费脚本的带 E2E 门后继卡 RN-02 推送到 megaui `main` 之前，RN-25 不消费脚本；自 RN-02 交付起以前滚提交修复脚本，不整卡撤回）

**Migration and rollback:** N/A：无 schema 迁移

**Security and privacy:** 继承 GC-07、GC-11。Compose 解析结果只保存在内存变量中经 `printf '%s' ... |` 管道喂入 `-f -`（禁用 `<<<` / here-doc 与任何文件写入）；从联调栈容器读取的数据库口令、`BETTER_AUTH_SECRET` 与 `MEGA_COLLAB_INTERNAL_TOKEN` 只导出给 `pnpm` 子进程，不打印到 stdout/stderr、不进命令参数、不写入任何文件（ER-11）；任何前置或归属核对不通过即停止（fail-closed），不回落到共享名字或默认端点且在预检失败时零删除调用。

**Performance budget:** 继承 GC-10

**Estimated scope:** S（落点 1 个：`scripts/`；1 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-01`

**C/D coverage from:** `RN-23`（版本化的 C 与 D 继承自唯一发布点 RN-23；本卡按模板 G-12 megaui 成员推送变体推送 megaui `main`，推送门是本卡自己的 D 项，推送的 SHA 与 `quality` run 登记在「实施证据汇总」，REL-01 引用该登记）

**Granularity:** `type=implementation; axis=E2E 联调栈的专属运行与清理; recovery=仅在首张消费脚本的带 E2E 门后继卡 RN-02 推送到 megaui main 之前可 revert（RN-25 不消费脚本），runbook 回到修改前；自 RN-02 交付起以前滚提交修复脚本，不整卡撤回; complete=yes; self-contained=yes; AC=251/8@EX-19; VER=1/8; landing=1; prod-files=1; scope=S; deps=DEP-02、DEP-03; writeset=no-overlap; release=REL-01 plan child; split-from=RN-01; exception=EX-19`

### Task RN-25: 文档编辑器中 Enter 拆分块时保持行内内容

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`（2026-11-29 02:12:00 UTC 本地 Verification 四条整文件命令全部通过、0 跳过。提交 `e5c511439d4a686651e9f43e54ec3aafa2776b82` 的推送门 `run 46215120007 / attempt 1 / failure`；2026-11-29 02:24:17 UTC `RN-25（修复）` 去掉 Lint 报错的无用赋值。前态 `pending` / 空）

**Description:** 为可编辑的 `document` 实例提供保持内容的拆分，适用于由 Enter 按键触发、光标位于既有大纲块直属行内内容中、且这些行内内容都排在嵌套节点之前的情形：以光标在所属大纲块中的位置为分界，分界之后的行内内容（文本、行内引用、普通链接与自动链接、图片、嵌入、软换行）按原顺序移入新块，文本保留格式位，被拆开的链接两半都保留原地址，没有被切开的节点原样移动（引用与嵌入的目标不变）；决定块状态的结构宏（TODO / DONE、表格宏）与全部嵌套节点（普通块、代码块、分割线、表格块 `mega-table-block`、旧表格投影 `mega-outline-table`）留在原块。聚焦根上的拆分把新块放在全部既有子级节点之前。拆分后光标在新块正文的最前面。拆分不改变现有的各项语法转换：拆分后某一侧的文本若恰为某个既有转换识别的完整源文本（例如移入新块块首的表格宏或 TODO 宏，由 `RoamSyntaxPlugin` 处理），仍由该转换处理，结果与直接键入它相同（这样的字面文本在重新打开文档时本来也会被转换，所以不承诺保留）；本卡以表格宏与 TODO 宏两例固定这一结果。`comment` 与 `chat` preset 继续使用现有拆分。公开导出的 `$splitMegaBlockAtSelection` 签名不变（可选参数 `placement`），直接调用它得到的是新的保持内容的拆分，本卡的命令用例就是这样调用的。按键入口的选择只在 `MegaContentEditor` 里按 preset 作出（不向公开导出的 `BlockStructurePlugin`、`BlockFocusPlugin` 新增公开 props，保留下来的旧拆分逻辑置于 `block-structure.tsx` 内部非导出辅助函数——不放入经 `index.ts:15` `export *` 转出的 `commands.ts`——由 `editor.tsx` 经包内未导出 React context 按 preset 分派给 `comment` 与 `chat`）：`comment` 与 `chat` 选用保留下来的现有拆分逻辑，其余情形都是新的拆分——包括 `document` preset，以及公开导出的 `BlockStructurePlugin`、`BlockFocusPlugin` 不经 `MegaContentEditor` 单独挂载的情形（本卡的普通 Enter 与聚焦根用例各有一条就是这样挂载的）。仓内除这两个按键插件外没有别的调用方。它是行内格式（RN-02）可用的前提。唯一行为轴：文档块拆分的内容保持。

**Out of scope:** `comment` 与 `chat` preset 的拆分行为（保持现状，并以判据验证不变）；语法转换规则本身（`roam-syntax.tsx` 不在写集内；代码内的豁免见 RN-26），以及文档页另行挂载的页面引用转换在拆分后的触发（它对任何恰为完整 `[[标题]]` 的文本节点都生效，与拆分无关，保持现状，不单独验证）；不经 Enter 按键、由浏览器 `beforeinput`（`insertParagraph`）直接派发的分段命令（保持现状，该入口不产生新块；两个拆分处理器都注册在按键命令上，接管该入口要另行处理输入法与移动端键盘）；选中一段文字（非折叠选区）时的 Enter（拆分命令仍不处理并返回 `false`，沿用现状，本卡不为它另设判据）；光标位于根级段落时的 Enter（现有拆分命令找不到所属大纲块，不处理；根级段落的归一化在 RN-02、RN-03 各自的输入路径上）；嵌套节点之后仍直属原块的行内内容（旧正文和正常的块首 Backspace 合并都可能产生这种形状；本期的拆分把嵌套节点之后的直属内容留在原块，不适用本卡的内容保持规则）；光标位于大纲块内 `paragraph` 包装中的拆分（表格行在含嵌套列时由内容不变量补入的形状；沿用现有拆分的处理，不适用本卡的内容保持规则；带格式的单元格在表格视图中只读、须到下方大纲编辑，这些用户在大纲里按 Enter 时得到的仍是既有拆分的结果，记为剩余风险）；Backspace 合并；协作下并发拆分的收敛（沿用 Lexical 与 Yjs 绑定的既有行为）；协作模式与侧栏镜像中的撤销粒度（DEFER-RN-27）。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 拆分函数只截断光标所在文本节点，后半段成为不带格式的新文本节点，其后的兄弟节点留在原块；光标在链接内时，新块得到的是不带链接的纯文本 | `packages/ui/src/content/editor/commands.ts:165-194`（`$splitMegaBlockAtSelection`） |
| 聚焦根拆分时用只识别普通大纲块的筛选来找插入点，首个子级节点是代码块、分割线、表格块或旧表格投影时新块会排在它之后 | `packages/ui/src/content/editor/commands.ts:49-51`、`:184-187` |
| 拆分命令经编辑器入口的 `export *` 公开导出，两个按键插件也是公开导出，现有测试不经 `MegaContentEditor` 单独挂载它们；仓内的非测试调用方只有这两个插件 | `packages/ui/src/content/editor/index.ts:15`、`:30`、`:37`；`packages/ui/package.json:17`；`packages/ui/src/content/editor/plugins/block-structure.tsx:91`；`packages/ui/src/content/editor/plugins/block-focus.tsx:83`；`packages/ui/src/content/editor/plugins/block-focus.test.tsx:26-50` |
| 普通 Enter 与聚焦根 Enter 由两个处理器触发 | `packages/ui/src/content/editor/plugins/block-structure.tsx:86-99`；`packages/ui/src/content/editor/plugins/block-focus.tsx:75-89` |
| 三个 preset 共用块结构插件 | `packages/ui/src/content/editor/editor.tsx:282`；`packages/ui/src/content/editor/preset.ts:76`、`:90`、`:104` |
| 图片与嵌入节点不是行内节点；TODO 状态与表格来源由块内的结构宏决定 | `packages/content/src/nodes/image-node.ts:51`；`packages/content/src/nodes/embed-node.ts:143-145`；`packages/content/src/nodes/nodes-core.ts:289-292`、`:338-340`；`packages/ui/src/content/editor/plugins/roam-table-renderer.tsx:22` |
| 大纲块内可以有软换行节点，现有插件已按行内内容处理它 | `packages/content/src/nodes/nodes-core.ts:359-361`；`packages/ui/src/content/editor/plugins/trailing-media-block.tsx:27-34`；`packages/ui/node_modules/lexical/src/nodes/LexicalLineBreakNode.ts:31-32` |
| 已保存的正文里有旧表格投影 `mega-outline-table`：它是块级装饰节点，自己渲染一张表；渲染器只在它紧邻来源块之前时才不为来源块再渲染一张 | `packages/content/src/nodes/nodes-core.ts:496-531`；`packages/ui/src/content/editor/outline-table-node.tsx:24-26`；`packages/ui/src/content/editor/plugins/roam-table-renderer.tsx:23-30` |
| 变体为普通文本的大纲块里，没有前置兄弟的文本节点恰为完整的 Roam 源文本时由节点转换改写（其它变体的块不转换；表格宏沿用来源块首个直属的普通大纲子块，找不到时新建两行，并把选区移入首行；TODO / DONE 分支插入或更新状态宏并移除文本前缀，不主动移动选区）；该转换在文档编辑器中挂载，注册时会把已有文本节点标脏，所以这样的字面宏在重新打开后同样会被转换 | `packages/ui/src/content/editor/plugins/roam-syntax.tsx:13-46`、`:50`；`packages/content/src/nodes/nodes-core.ts:294-305`、`:321-326`；`packages/ui/src/content/editor/editor.tsx:283`；`packages/ui/node_modules/lexical/src/LexicalEditor.ts:1624-1627` |
| 文档 preset 同时挂载普通链接与自动链接：选中文字后粘贴 URL 会生成显示文字与地址不同的普通 `link` 节点；拆开自动识别的 URL 后自动链接会重新匹配两半 | `packages/ui/src/content/editor/editor.tsx:279-280`；`packages/ui/node_modules/@lexical/link/src/LexicalLinkExtension.ts:109-141`；`packages/ui/node_modules/@lexical/link/src/LexicalAutoLinkExtension.ts:455-462` |
| 嵌入与块引用把目标保存在各自的序列化字段里，显示文字相同不代表目标相同 | `packages/content/src/nodes/embed-node.ts:112-121`；`packages/content/src/nodes/block-ref-node.ts:109-116` |
| 块首 Backspace 把当前块的全部子节点追加到前一个块的末尾，前一个块已有嵌套块时，并入的文字就排在嵌套块之后；保存校验不限制行内内容与嵌套块的先后 | `packages/ui/src/content/editor/plugins/block-structure.tsx:101-121`；`packages/ui/src/content/editor/commands.ts:135-146`；`packages/engine/src/services/docs/validation.ts:232-235` |
| 拆分命令以 `selectStart()` 把光标放到新块开头 | `packages/ui/src/content/editor/commands.ts:192` |
| 光标不在大纲块内（例如根级段落）时，拆分命令找不到所属块并返回 `false` | `packages/ui/src/content/editor/commands.ts:30-46`、`:170-173` |
| 浏览器的 `beforeinput`（`insertParagraph`）不经按键命令直接派发分段命令，由富文本插件调用 `selection.insertParagraph()`；`MegaBlockNode` 没有实现 `insertNewAfter`，所以这条入口不产生新块 | `packages/ui/node_modules/lexical/src/LexicalEvents.ts:1554-1569`；`packages/ui/node_modules/@lexical/rich-text/src/index.ts:1468-1476`；`packages/ui/node_modules/lexical/src/LexicalSelection.ts:1460-1465`；`packages/content/src/nodes/nodes-core.ts:167-362` |
| 表格来源子树中首个子节点是嵌套块的行，会被内容不变量在行首补入一个 `paragraph`；已有保存并读回这种形状的用例 | `packages/content/src/nodes/nodes-core.ts:735-741`；`packages/engine/src/services/docs/docs.test.ts:104` |
| 文档页另行挂载页面引用转换：文本节点恰为完整的 `[[标题]]` 时被替换为页面引用 | `apps/web/app/[lang]/workspace/docs/components/doc-roam-shortcuts.tsx:220`；`packages/ui/src/content/editor/plugins/completed-page-references.tsx:20`、`:61-65` |
| 带格式的单元格在表格视图中只读，界面提示到下方大纲编辑 | `packages/ui/src/content/editor/plugins/outline-table.tsx:87-89` |
| 链接节点的地址、`target`、`rel` 与 `title` 都是它自己的状态字段，随节点序列化 | `packages/ui/node_modules/@lexical/link/src/LexicalLinkNode.ts:93-104` |
| 普通链接是可以含多个行内子节点的元素节点；自动链接在文本改变后按整段文字重新匹配，匹配到的地址与节点地址不同时会改写节点地址；它两侧必须是空、软换行或以分隔符相接的文本，否则被还原为普通文字（紧邻图片即如此），而 headless 的命令测试不挂载这个转换 | `packages/ui/node_modules/@lexical/link/src/LexicalLinkNode.ts:128-133`；`packages/ui/node_modules/@lexical/link/src/LexicalAutoLinkExtension.ts:187-213`、`:455-477`；`packages/ui/src/content/editor/commands.test.ts:26-34` |
| 表格视图在找不到来源块时仍渲染外层容器，里面只有「表格来源已删除」的占位，没有 `table` 元素 | `packages/ui/src/content/editor/plugins/outline-table.tsx:234-247` |
| 聊天的 Mod+Enter 用于发送 | `packages/ui/src/content/editor/editor.tsx:139-156` |
| 现有的普通 Enter 用例使用纯文本夹具；命令测试用 headless editor，不渲染表格视图，且仅注册 `NODES_CORE`（不含 `LinkNode`，RN-25-02 需补充注册）；`block-focus.test.tsx` 仅注册 `MEGA_CONTENT_BLOCK_NODES`（不含引用与图片节点，RN-25-23 需补充注册）；`editor.test.tsx` 可以实际挂载编辑器，表格视图由 React portal 渲染 | `packages/ui/src/content/editor/plugins/block-structure.test.tsx:181`；`packages/ui/src/content/editor/commands.test.ts:26-34`；`packages/ui/src/content/editor/plugins/block-focus.test.tsx:31`；`packages/ui/src/content/editor/editor.test.tsx:64-71`；`packages/ui/src/content/editor/plugins/roam-table-renderer.tsx:44-48`；`packages/ui/src/content/editor/plugins/outline-table.tsx:234-236` |

**Acceptance criteria（门族判据规范，EX-01）:** 下列每条判据对应一个名称以其编号开头的具名用例；单独运行一条时，Vitest 加 `-t '<编号>'`，Playwright 经联调脚本透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`。验收以「Verification」中的整文件运行为准，任何一条不通过即整卡不达标。

- [x] **RN-25-01** 不经 `MegaContentEditor`、单独挂载 `BlockStructurePlugin` 时按 Enter：子节点依次为粗体文本与页面引用的块从文本中间拆分后，新块依次含带粗体的后半段文本与该引用。〔`block-structure.test.tsx`；1 项谓词〕
- [x] **RN-25-02** 行内夹具块的子节点依次为：文本「前」、粗体文本「中间」、页面引用、完整的普通链接（含普通与粗体两个文本子节点，`target`、`rel`、`title` 都取非默认值）、图片、嵌入、软换行（`linebreak`）、块引用、文本「尾」，最后是一个嵌套块；光标在「中|间」处拆分后，新块的子节点依次恰为：粗体文本「间」、页面引用、普通链接、图片、嵌入、软换行、块引用、文本「尾」——除被切开的文本外，各项的序列化对象与拆分前深相等（包括链接的地址与其它属性、引用与嵌入的目标字段）。〔`commands.test.ts`；1 项谓词〕
- [x] **RN-25-03** 同一夹具拆分后，原块的子节点依次恰为：文本「前」、粗体文本「中」、原嵌套块——除被切开的文本外，各项的序列化对象与拆分前深相等。〔`commands.test.ts`；1 项谓词〕
- [x] **RN-25-04** 原块的嵌套节点（普通块、代码块、分割线、表格块 `mega-table-block`、旧表格投影 `mega-outline-table` 及紧随其后的来源块）留在原块，块 ID 与顺序不变。〔`commands.test.ts`；1 项谓词〕
- [x] **RN-25-05** TODO 与 DONE 两个初态（同一参数化用例，逐一断言）从正文中间拆分：原块保留原来的状态宏与勾选状态，新块是普通文本块，子节点只有移入的正文，没有状态宏。〔`commands.test.ts`；4 项谓词〕
- [x] **RN-25-06** 元素光标位于表格来源块的偏移 0 时拆分：来源块之后新增一个空的普通块，光标在这个新块里；表格宏仍是原块的子节点，原块下各行块的块 ID 与正文都与拆分前相同。〔`commands.test.ts`；3 项谓词〕
- [x] **RN-25-07** 块的子节点依次为文本「甲」、页面引用、文本「乙」、块引用与一个嵌套块，光标为块元素偏移 2（页面引用之后）时拆分：原块的子节点依次恰为文本「甲」、页面引用、原嵌套块，新块的子节点依次恰为文本「乙」、块引用。〔`commands.test.ts`；2 项谓词〕
- [x] **RN-25-08** 后半段非空且其后有引用的块，分别按普通拆分与聚焦根拆分（两种 `placement`，同一参数化用例逐一断言）之后立即在当前选区插入文字「甲」：它出现在新块正文的最前面，位于移入的后半段文本与引用之前。〔`commands.test.ts`；2 项谓词〕
- [x] **RN-25-09** 实际挂载 `document` preset，对表格来源块在元素偏移 0 处按 Enter：来源块之后多出一个新块（1 项），渲染稳定后页面上恰有 1 张表格（`table` 元素，1 项），它在原块的元素内（1 项），并显示夹具中一个已知单元格的文字（1 项）。〔`editor.test.tsx`；4 项谓词〕
- [x] **RN-25-10** 在实际挂载自动链接的 `document` 编辑器中，对自动识别出的 `https://example.com/guide` 按 Enter（光标的三个位置同一参数化用例，逐一断言）：在 `https://example.com/gu` 之后时，转换稳定后原块显示 `https://example.com/gu`、新块显示 `ide`，两段都是指向 `https://example.com/guide` 的链接；在链接文字末尾时，整条链接留在原块，仍是 `autolink` 节点且序列化对象与拆分前深相等；在链接文字开头（偏移 0）时，整条链接移入新块，仍是 `autolink` 节点且序列化对象与拆分前深相等。〔`editor.test.tsx`；4 项谓词〕
- [x] **RN-25-11** 同一场景（光标在 `https://example.com/gu` 之后）下，被拆开的链接之后依次是一个空格、一条完整的自动链接 `https://example.org/next`、一个空格与文字「尾」：转换稳定后它们都在新块中、次序不变，那条完整的自动链接仍是 `autolink` 节点，其序列化对象与拆分前深相等。〔`editor.test.tsx`；1 项谓词〕
- [x] **RN-25-12** 在同一编辑器中，对 `href` 为 `https://example.com/guide`、`target` / `rel` / `title` 均取非默认值、子节点依次为普通文本「指南」与粗体文本「手册」的普通链接（`link` 节点，不是自动链接）从「指|南」处按 Enter：转换稳定后，原块的链接只含普通文本「指」，新块的链接依次含普通文本「南」与粗体文本「手册」，两个链接的 `href`、`target`、`rel`、`title` 均等于原链接值。〔`editor.test.tsx`；2 项谓词〕
- [x] **RN-25-13** 同一场景下，原链接之后的块引用节点在新块中，位于新块的链接之后。〔`editor.test.tsx`；1 项谓词〕
- [x] **RN-25-14** 在同一编辑器中，对变体为普通文本、没有子块、文本恰为 `前{{[[table]]}}` 的块从「前」之后按 Enter：转换稳定后，两块的序列化内容等于入库的期望正文——原块只含文本「前」，新块是表格来源块（首个子节点为表格宏，其下新建两行、每行含内容不变量补入的段落与一个子块；新建各块的 ID 用固定的测试 ID），与在块首键入该宏的现有结果相同。〔`editor.test.tsx`；1 项谓词〕
- [x] **RN-25-15** 同一场景下，转换稳定后选区的锚点落在新块首行块的子树内（现有块首转换的落点），不在原块内。〔`editor.test.tsx`；1 项谓词〕
- [x] **RN-25-16** 在同一编辑器中，对文本恰为 `前{{[[TODO]]}} 任务` 的块从「前」之后按 Enter：转换稳定后，原块正文为「前」，新块的变体为 `todo`、正文为「任务」。〔`editor.test.tsx`；2 项谓词〕
- [x] **RN-25-17** 实际挂载 `document` preset：对「格式文本后接引用」的块从格式文本中间按 Enter，两块的序列化内容等于入库的期望正文（后半段文本保留格式位并与引用一同在新块；新块 ID 用固定的测试 ID）。〔`editor.test.tsx`；1 项谓词〕
- [x] **RN-25-18** 同一场景下（未启用协作），随后一次撤销恢复为拆分前的完整正文。〔`editor.test.tsx`；1 项谓词〕
- [x] **RN-25-19** 实际挂载 `comment` preset：对同一夹具按 Enter，序列化结果等于入库的期望正文（现有拆分的结果；新块 ID 用固定的测试 ID）。〔`editor.test.tsx`；1 项谓词〕
- [x] **RN-25-20** 实际挂载 `chat` preset：同一夹具的拆分结果等于入库的期望正文。〔`editor.test.tsx`；1 项谓词〕
- [x] **RN-25-21** 实际挂载 `chat` preset：Mod+Enter 只触发一次发送。〔`editor.test.tsx`；1 项谓词〕
- [x] **RN-25-22** 聚焦根上拆分：原首个子级节点是代码块、分割线或表格块（`mega-table-block`）时，新块都成为聚焦根的首个子级节点（三个子情形同一参数化用例，逐一断言）。〔`block-focus.test.tsx`；3 项谓词〕
- [x] **RN-25-23** 聚焦根上拆分：后半段文本的格式位与其后的引用、图片都在新块中。〔`block-focus.test.tsx`；1 项谓词〕
- [x] **RN-25-24** 聚焦根上拆分：既有子块的顺序与块 ID 不变（按完整子节点顺序断言）。〔`block-focus.test.tsx`；1 项谓词〕
- [x] **RN-25-25** 聚焦根的前两个子级节点依次为旧表格投影（`mega-outline-table`）及其来源块（旧正文夹具）时拆分：聚焦根的子级节点依次为新块、原投影、原来源块。〔`block-focus.test.tsx`；1 项谓词〕
- [x] **RN-25-26** 同一场景下，原投影与原来源块的块 ID、投影的 `sourceBlockId` 都与拆分前相同。〔`block-focus.test.tsx`；1 项谓词〕
- [x] **RN-25-27** 以同一旧正文夹具实际挂载 `document` preset 并挂上 `BlockFocusPlugin`，在聚焦根上按 Enter：渲染稳定后页面上恰有 1 张表格（`table` 元素），并显示来源块中一个已知单元格的文字。〔`block-focus.test.tsx`；2 项谓词〕
- [x] **RN-25-28** 未启用协作时，聚焦根拆分后一次撤销恢复为拆分前的序列化正文。〔`block-focus.test.tsx`；1 项谓词〕
- [x] `Docs and compatibility impact` 所列文件均已更新，并在「实施证据汇总」逐文件登记路径与核对结果（ER-06 同卡强制门，不计入 AC 上限）。

**Verification:**

- [x] `pnpm vitest run packages/ui/src/content/editor/plugins/block-structure.test.tsx --reporter=verbose`：用例 RN-25-01 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/ui/src/content/editor/commands.test.ts --reporter=verbose`：用例 RN-25-02 等 7 个（02、03、04、05、06、07、08） 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/ui/src/content/editor/editor.test.tsx --reporter=verbose`：用例 RN-25-09 等 13 个（09、10、11、12、13、14、15、16、17、18、19、20、21） 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/ui/src/content/editor/plugins/block-focus.test.tsx --reporter=verbose`：用例 RN-25-22 等 7 个（22、23、24、25、26、27、28） 全部出现、通过且未被跳过

**Dependencies:** RN-45（前一张卡；只为串行化共写的计划与索引文件，不消费其产物）

**Deliverables:** N/A

**Implementation write set:** `packages/ui/src/content/editor/commands.ts`、`packages/ui/src/content/editor/plugins/block-structure.tsx`、`packages/ui/src/content/editor/plugins/block-focus.tsx`、`packages/ui/src/content/editor/editor.tsx`、`packages/ui/src/content/editor/commands.test.ts`、`packages/ui/src/content/editor/plugins/block-structure.test.tsx`、`packages/ui/src/content/editor/plugins/block-focus.test.tsx`、`packages/ui/src/content/editor/editor.test.tsx`、`docs/implementation/document-page-features.md`、`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** `docs/implementation/document-page-features.md`

**Rollback mode:** `revert`（仅在 RN-26 交付之前；RN-26 自交付起只前滚，本卡自那时起不整卡撤回，见「里程碑验收与回滚」M1）

**Migration and rollback:** N/A：无 schema 迁移

**Security and privacy:** 继承 GC-07、GC-11

**Performance budget:** 继承 GC-10

**Estimated scope:** M（落点 2 个：`packages/ui/src/content/editor/`、`packages/ui/src/content/editor/plugins/`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-01`

**C/D coverage from:** `RN-23`（版本化的 C 与 D 继承自唯一发布点 RN-23；本卡按模板 G-12 megaui 成员推送变体推送 megaui `main`，推送门是本卡自己的 D 项，推送的 SHA 与 `quality` run 登记在「实施证据汇总」，REL-01 引用该登记）

**Granularity:** `type=implementation; axis=文档块拆分的内容保持; recovery=RN-26 交付之前 revert 本卡提交，文档编辑器回到现有拆分；RN-26 交付之后本卡的拆分命令随 RN-26 保留，不整卡撤回，确需关闭本卡的用户功能时按「里程碑验收与回滚」M1 以前向提交处理; complete=yes; self-contained=yes; AC=46/8@EX-01; VER=4/8; landing=2; prod-files=4; scope=M; deps=RN-45; writeset=序列化于 RN-45; release=REL-01 plan child; split-from=N/A; exception=EX-01`

### Task RN-02: 文档编辑器内的 Roam 行内格式标记转换

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`（2026-11-29 03:20:45 UTC 本地 Verification 四条整文件命令全部通过、0 跳过。前态 `pending` / 空）

**Description:** 在 `document` 实例中提供自定义转换：用户**键入**闭合标记时，把其间文字转为对应格式位（ADR-RN-01），开标记可以在同一块内更早的文本节点里，各节点原有的格式位保留（在粗体文字上键入斜体标记得到粗斜），但开闭标记之间隔着直属于大纲块的、带行内代码格式位的文本时不转换，转换后光标停在已转换文字之后，继续键入的文字不带该格式。只有光标处本次键入的闭合符触发转换：加载、粘贴、侧栏同步与远端协作更新不触发，同一文本节点里更早的成对字面标记不因之后的键入、删除或之后的转换被改写，唯一的例外是紧接在它后面只键入一个同种闭合标记、而没有新的开标记：这时按最近的同种标记配对，原来那一对的闭合符会被当作开标记用掉，可一次撤销还原。开标记只在同一个大纲块的同一行内寻找，不跨软换行。只读的 `document` 实例没有键入入口，不发生转换。不使用 `@lexical/markdown` 的默认转换器集合，ADR-RN-01 表之外的标记（例如 `==`、单个 `*`、单个 `_`，以及三个连续的 `*` 或 `_`）不转换。已带行内代码格式位的文本与代码块内的文本不转换（代码块本卡以粗体标记一例验证，其余标记与其它自动转换的豁免见 RN-26）。发生转换时若根下有根级段落（无论光标在段落里还是在既有大纲块里），根下的全部段落先按原顺序归一化为大纲块，子节点与选区保留，既有大纲块及其块 ID 不变，再完成转换；转换后根的子节点全部是块容器，因为段落与块容器混排的根通不过保存校验。唯一行为轴：行内格式的标记输入。

**Split:** 拆出 RN-33（G-09，见「修订历史」）。

**Out of scope:** 保存与阅读视图（RN-33）；代码块内其余四种标记的逐项验证，以及代码块内、已带行内代码格式位的文本中其它自动转换的豁免，包括块首带行内代码格式位的表格宏（RN-26）；没有发生转换时根级段落的保存行为（保持现状）；未参与转换的根级段落在归一化后成为普通文本块，其首个文本节点若恰为表格宏或图片语法、或以 TODO / DONE 宏开头，会按块首语法转换的既有规则处理：表格与图片转换可移动选区；TODO / DONE 按块首前缀匹配，移除宏前缀并保留后续正文，不移动选区（本卡不抑制）；只读的 `document` 实例与主编辑器转为只读后的侧栏镜像（没有本地键入入口，不为其单独设判据；加载、镜像同步与远端更新不触发转换的判据不依赖可编辑状态）；在已有的成对字面标记之后只键入一个同种闭合标记（例如文本 `**旧**新*` 末尾再键入 `*`）时保护原有那一对不被消费（不处理，按最近的同种标记配对，与 Lexical 既有的配对方式相同，是少见情形，可一次撤销还原）；开闭标记之间的链接等行内元素里含带行内代码格式位的文字（少见的组合，不单独处理，该文字可能被叠加格式；直属于大纲块的行内代码文本仍按本卡判据不受影响）；未闭合的反引号与其后的标记分处不同格式的文本节点（例如粗体节点里的开反引号之后接一个普通节点里的 `__init_`；少见的组合，不单独处理，反引号之后的标记可能先被转换；同一文本节点内的情形仍按本卡判据不转换）；拖放文本等其它非键入入口（不逐一验证；本卡验证的非键入入口是加载、粘贴、侧栏镜像同步与远端协作更新）；格式工具栏与高亮快捷键（DEFER-RN-29）；协作模式与侧栏镜像中的撤销粒度（DEFER-RN-27，本卡只对未启用协作的主编辑器作出撤销判据）；`comment` 与 `chat` preset。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 转换器列表为空；三个 preset 的 `markdownShortcuts` 都为真但没有消费方 | `packages/ui/src/content/editor/commands.ts:347`；`packages/ui/src/content/editor/preset.ts:80`、`:94`、`:108` |
| 编辑器 theme 为空对象 | `packages/ui/src/content/editor/editor.tsx:248` |
| 已安装版本的默认转换器把两个下划线映射为粗体、两个等号映射为高亮，与 ADR-RN-01 不同 | `packages/ui/node_modules/@lexical/markdown/src/MarkdownTransformers.ts:1107-1111`、`:1132-1137` |
| 默认集合还把三个星号、三个下划线映射为粗斜，把单个星号与单个下划线映射为斜体 | `packages/ui/node_modules/@lexical/markdown/src/MarkdownTransformers.ts:1113-1124`、`:1145-1156` |
| 同时带粗体与斜体时，Lexical 只生成 `strong` 元素，斜体依赖 theme 类 | `packages/ui/node_modules/lexical/src/nodes/LexicalTextNode.ts:179-186`、`:341-347` |
| 注册节点转换会把已有同类节点标脏；编辑器订阅更新并去抖保存 | `packages/ui/node_modules/lexical/src/LexicalEditor.ts:1624-1627`；`packages/ui/src/content/editor/editor.tsx:72-82`、`:88-91` |
| Lexical 的快捷转换实现忽略带协作标记与历史标记的更新，并处理未闭合的代码段；它按光标偏移确定闭合符，到同一块内更早的文本节点里找开标记（遇到软换行即停止；未闭合的反引号只在开标记所在的那一个文本节点里统计；跳过带行内代码格式位的节点，但随后对整段选区叠加格式，会改到中间的代码节点），用选区的 `formatText` 叠加格式，再把光标折叠到已转换文字之后并清掉后续输入的格式；转换在键入之后的另一次更新中完成并单独记入历史，所以一次撤销回到键入闭合符之后、转换之前的文本 | `packages/ui/node_modules/@lexical/markdown/src/MarkdownShortcuts.ts:221-223`、`:269-289`、`:326-333`、`:389-399`、`:356-373`、`:581-586`、`:645-659` |
| `TextNode.setFormat` 传入单个格式名时会覆盖节点原有的其它格式位 | `packages/ui/node_modules/lexical/src/nodes/LexicalTextNode.ts:763-778` |
| 粘贴由富文本插件的粘贴命令处理；协作收到的远端修改经带 `COLLABORATION_TAG` 的更新写入，与侧栏镜像的同步标记不同 | `packages/ui/node_modules/@lexical/rich-text/src/index.ts:2031-2034`；`packages/ui/node_modules/@lexical/yjs/src/SyncEditorStates.ts:212-236`；`packages/ui/src/content/editor/plugins/editor-mirror.tsx:15`、`:43-46` |
| 侧栏是另一个不挂本地历史的可编辑 `document` 实例，以镜像与主编辑器双向同步正文并把撤销交给主编辑器，可编辑状态跟随主编辑器；协作模式不挂本地历史；`document` 实例在协作配置不完整时是只读的 | `packages/ui/src/content/editor/plugins/editor-mirror.tsx:43-46`、`:54-62`、`:63-67`、`:95-100`；`packages/ui/src/content/editor/editor.tsx:236`、`:242`、`:268`；`packages/ui/src/content/editor/editor.test.tsx:199-200` |
| 块首语法转换对变体为普通文本的大纲块里没有前置兄弟的文本节点生效（段落归一化成的块正是这种块）：表格与图片分支会移动选区，TODO / DONE 分支按前缀匹配，插入或更新状态宏并移除文本前缀，不主动移动选区 | `packages/ui/src/content/editor/plugins/roam-syntax.tsx:13-46`；`packages/content/src/nodes/nodes-core.ts:294-305`、`:321-326` |
| 文档编辑器存在根级段落的输入路径，现有用例以根级段落为起点 | `packages/ui/src/content/editor/plugins/quick-commands.tsx:112-125`；`packages/ui/src/content/editor/plugins/quick-commands.test.tsx:64-77` |
| 保存时全是段落的根会被折叠为不带格式的纯文本；根中只要有一个大纲块，正文就原样进入校验，校验逐个检查根子节点并拒绝其中的段落 | `packages/engine/src/services/docs/body-format.ts:47-66`、`:120-125`、`:174-176`；`packages/engine/src/services/docs/validation.ts:264-272` |

**Acceptance criteria（门族判据规范，EX-02）:** 下列每条判据对应一个名称以其编号开头的具名用例；单独运行一条时，Vitest 加 `-t '<编号>'`，Playwright 经联调脚本透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`。验收以「Verification」中的整文件运行为准，任何一条不通过即整卡不达标。

- [x] **RN-02-01** 键入 `**文字**` 的闭合标记后，得到文本恰为「文字」、格式位只有粗体的文本节点。〔`inline-format.test.tsx` (new)；1 项谓词〕
- [x] **RN-02-02** 前态为文本 `__文字_`、光标在末尾，键入最后一个 `_`：得到文本恰为「文字」、格式位只有斜体的文本节点。〔`inline-format.test.tsx`；1 项谓词〕
- [x] **RN-02-03** 键入 `^^文字^^` 的闭合标记后，得到文本恰为「文字」、格式位只有高亮的文本节点。〔`inline-format.test.tsx`；1 项谓词〕
- [x] **RN-02-04** 键入 `~~文字~~` 的闭合标记后，得到文本恰为「文字」、格式位只有删除线的文本节点。〔`inline-format.test.tsx`；1 项谓词〕
- [x] **RN-02-05** 键入反引号包裹文字的闭合反引号后，得到文本恰为「文字」、格式位只有行内代码的文本节点。〔`inline-format.test.tsx`；1 项谓词〕
- [x] **RN-02-06** 打开含字面 `__init__` 与成对星号文本的已保存正文：加载并经过一个自动保存周期后，正文 JSON 与加载前相等。〔`inline-format.test.tsx`；1 项谓词〕
- [x] **RN-02-07** 前态同样为文本 `__文字_`、光标在末尾，粘贴 `_`：文本恰为 `__文字__`，格式位为 0。〔`inline-format.test.tsx`；1 项谓词〕
- [x] **RN-02-08** 经侧栏镜像同步路径送入含成对标记的正文，文本与格式位不变。〔`editor-mirror.test.tsx`；1 项谓词〕
- [x] **RN-02-09** 在已带行内代码格式位的文本「前后」中间键入 `__init__`，得到文本 `前__init__后`，格式位仍只有行内代码。〔`inline-format.test.tsx`；1 项谓词〕
- [x] **RN-02-10** 从空文本逐字键入反引号包裹的 `__init__`，得到文本恰为 `__init__`、格式位只有行内代码的节点（内层下划线不先被转为斜体）。〔`inline-format.test.tsx`；1 项谓词〕
- [x] **RN-02-11** 发生转换时，根下的全部段落先按原顺序归一化为大纲块，子节点保留，再完成转换；转换后根的子节点全部是块容器。用例（光标在根级段落里；两个起始状态同一参数化用例，逐一断言，跨包夹具统一经 `readFileSync(new URL(..., import.meta.url), "utf8")` 读取，避免静态 `import` 触发 `exports`/`rootDir` 报错；通过带原模块透传的 `vi.mock("@megaui/core", ...)` 桩替 `generateBlockId`（起始态中的既有大纲块均使用显式 `blockId`，确保初始化与 `registerBlockIdTransform` 不额外消耗桩序列），按每个起始状态需要新生成的块数注入与入库夹具对应的固定测试 ID 序列——「甲」为根级段落时依次注入 3 个 ID、「甲」为既有大纲块时依次注入 2 个 ID）：根下依次为「甲」、一个内容为普通文字的根级段落（粗体文字「乙」后接指向「指南」的页面引用，块首不是 Roam 源文本）与根级段落 `__文字_`，其中「甲」在一个起始状态里是既有大纲块、在另一个起始状态里也是根级段落（此时根下没有任何大纲块）；在最后一个段落的末尾键入 `_`，对每个起始状态分别断言 3 项独立谓词：① 编辑器导出的 JSON 等于入库夹具 `packages/content/src/nodes/__fixtures__/inline-format-root-paragraphs-doc.json` (new)（根的三个子节点都是 `mega-block`，第二块的子节点与原段落的子节点逐项深相等，第三块的「文字」只带斜体，「甲」是既有大纲块时它的块 ID 不变），② 导出 JSON 中全部 `blockId` 逐一满足 `@megaui/core` 的 `isBlockId`（12 位 URL-safe），③ 导出 JSON 中全部 `blockId` 互不重复（2 起始状态 × 3 断言，保证 RN-33 保存校验直接通过）。〔`inline-format.test.tsx`；6 项谓词〕
- [x] **RN-02-12** 在同一编辑器的六个块中依次实际键入五种单格式样例，以及在已带粗体的文字上键入斜体标记得到的粗斜样例（六个块的文字依次为「粗体」「斜体」「高亮」「删除线」`__init__`「粗斜」；夹具经 `readFileSync(new URL(..., import.meta.url), "utf8")` 读取）：分别断言 3 项独立谓词——① 编辑器导出的 JSON 等于入库夹具 `packages/content/src/nodes/__fixtures__/inline-format-doc.json` (new)，② 夹具中全部固定测试块 ID 均满足 `@megaui/core` 的 `isBlockId`（12 位 URL-safe），③ 全部块 ID 互不重复。〔`inline-format.test.tsx`；3 项谓词〕
- [x] **RN-02-13** 未启用协作的主编辑器中，从 `__文字_` 键入最后一个 `_` 完成转换后，一次撤销得到完整的字面文本 `__文字__`、格式位为 0。〔`inline-format.test.tsx`；1 项谓词〕
- [x] **RN-02-14** 实际挂载 `comment` preset 键入同样的标记，文本保持原样。〔`editor.test.tsx`；1 项谓词〕
- [x] **RN-02-15** 实际挂载 `chat` preset 键入同样的标记，文本保持原样。〔`editor.test.tsx`；1 项谓词〕
- [x] **RN-02-16** 在真实文档页的编辑区内，从「前 ~~文字~| 后」键入最后一个波浪号：完整文本为「前 文字 后」，只有「文字」的计算样式含 `line-through`。〔`workspace-docs-inline-format.spec.ts` (new)；2 项谓词〕
- [x] **RN-02-17** 编辑视图中同时带粗体与斜体格式位的文本，其计算样式的 `font-weight` 为粗体且 `font-style` 为 `italic`。〔`workspace-docs-inline-format.spec.ts`；2 项谓词〕
- [x] **RN-02-18** 前态同样为文本 `__文字_`、本地光标在末尾，以带 `COLLABORATION_TAG` 的更新（`@lexical/yjs` 写入远端修改时使用的标记）在文本末尾补入 `_`：文本恰为 `__文字__`，格式位为 0。〔`inline-format.test.tsx`；1 项谓词〕
- [x] **RN-02-19** 同一块内依次为普通文本 `__甲` 与粗体文本 `乙_`，在末尾键入 `_`：开闭标记都被移除，「甲」只有斜体，「乙」恰为粗体加斜体（原有粗体不被清除）。〔`inline-format.test.tsx`；2 项谓词〕
- [x] **RN-02-20** 根级段落的归一化保留选区：上述根级段落用例（光标在最后一个段落中）转换后，选区是折叠的，位于第三个块中「文字」的末尾。〔`inline-format.test.tsx`；1 项谓词〕
- [x] **RN-02-21** 在代码块（`mega-code-block`）内键入 `**文字**` 的闭合标记：文本保持 `**文字**`，格式位为 0。〔`inline-format.test.tsx`；1 项谓词〕
- [x] **RN-02-22** 在真实文档页的编辑区内，块的文本为「前 ~~文字~」、其后没有别的内容，在末尾键入最后一个波浪号后继续键入「甲」：完整文本为「前 文字甲」，「文字」的计算样式仍含 `line-through`，「甲」的计算样式不含 `line-through`。〔`workspace-docs-inline-format.spec.ts`；3 项谓词〕
- [x] **RN-02-23** 发生转换的光标在既有大纲块里、根下另有根级段落时同样归一化：根下依次为大纲块「甲」、同样的普通文字根级段落与大纲块 `__文字_`（两个大纲块的块 ID 与上述夹具的第一、第三块相同，且均满足 `isBlockId`；经同上 `vi.mock("@megaui/core", ...)` 为新归一化的第二块注入与夹具第二块一致的固定测试 ID），在最后一个大纲块的末尾键入 `_`，编辑器导出的 JSON 同样等于入库夹具 `inline-format-root-paragraphs-doc.json`——两个既有大纲块的块 ID 不变，「文字」只带斜体，段落成为第二块且子节点原样保留。〔`inline-format.test.tsx`；1 项谓词〕
- [x] **RN-02-24** 已保存正文里的字面标记不被之后的编辑改写（三个子情形同一参数化用例，逐一断言）：文本 `__init__ 和 __新_` 末尾键入 `_` 后，前段 `__init__ 和 ` 保持字面、格式位为 0，只有「新」变为斜体；文本 `__init__` 末尾键入 `x` 后，文本恰为 `__init__x`、格式位为 0；文本 `__init__x` 删去末尾的 `x` 后，文本恰为 `__init__`、格式位为 0。〔`inline-format.test.tsx`；3 项谓词〕
- [x] **RN-02-25** 表外标记（五个子情形同一参数化用例，逐一断言）键入最后一个标记字符后，文本保持字面、格式位为 0：`==文字==`、`*文字*`、`_文字_`，以及从空块逐字键入的 `***文字***` 与 `___文字___`——后两者在键入第二个与第三个闭合字符之后都核对一次，文本依次为 `***文字**`、`***文字***`（下划线同理），格式位始终为 0。〔`inline-format.test.tsx`；7 项谓词〕
- [x] **RN-02-26** 开闭标记之间隔着行内代码、分处两个大纲块、或隔着软换行时不转换（三个子情形同一参数化用例，逐一断言）：同一块内依次为普通文本 `__甲`、带行内代码格式位的文本 `X` 与普通文本 `乙_`，在末尾键入 `_` 后，三个节点依次为（`__甲`，格式位 0）、（`X`，只有行内代码）、（`乙__`，格式位 0）；前一块以 `__甲` 结尾、后一块为 `乙_`，在后一块末尾键入 `_` 后，两块的块 ID 不变，文本依次为 `__甲` 与 `乙__`，格式位都为 0；同一块内依次为 `__甲`、软换行与 `乙_`，在末尾键入 `_` 后，软换行仍在，两侧文本为 `__甲` 与 `乙__`，格式位都为 0。〔`inline-format.test.tsx`；3 项谓词〕
- [x] **RN-02-27** 在可编辑的侧栏镜像（另一个 `document` 实例）中，从 `__文字_` 键入最后一个 `_`：镜像与主编辑器的正文都是只带斜体的「文字」，没有残留的标记字符。〔`editor-mirror.test.tsx`；2 项谓词〕
- [x] `Docs and compatibility impact` 所列文件均已更新，并在「实施证据汇总」逐文件登记路径与核对结果（ER-06 同卡强制门，不计入 AC 上限）。

**Verification:**

- [x] `pnpm vitest run packages/ui/src/content/editor/plugins/inline-format.test.tsx --reporter=verbose` (new)：用例 RN-02-01 等 20 个（01、02、03、04、05、06、07、09、10、11、12、13、18、19、20、21、23、24、25、26） 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/ui/src/content/editor/plugins/editor-mirror.test.tsx --reporter=verbose`：用例 RN-02-08、RN-02-27 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/ui/src/content/editor/editor.test.tsx --reporter=verbose`：用例 RN-02-14、RN-02-15 全部出现、通过且未被跳过
- [x] `bash scripts/e2e-live-stack.sh apps/web/tests/e2e/workspace-docs-inline-format.spec.ts` (new)（E2E 门）：用例 RN-02-16、RN-02-17、RN-02-22 全部出现、通过且未被跳过

**Dependencies:** RN-25（前一张卡；消费：保持格式位与行内节点的拆分命令）；RN-45（消费：E2E 联调栈的运行脚本（本卡的 E2E 门用它运行 spec））

**Deliverables:** N/A

**Implementation write set:** `packages/ui/src/content/editor/plugins/inline-format.tsx` (new)、`packages/ui/src/content/editor/editor.tsx`、`packages/ui/src/styles/mega-outliner.css`、`packages/ui/src/content/editor/plugins/inline-format.test.tsx` (new)、`packages/ui/src/content/editor/plugins/editor-mirror.test.tsx`、`packages/ui/src/content/editor/editor.test.tsx`、`packages/content/src/nodes/__fixtures__/inline-format-doc.json` (new)、`packages/content/src/nodes/__fixtures__/inline-format-root-paragraphs-doc.json` (new)、`apps/web/tests/e2e/workspace-docs-inline-format.spec.ts` (new)、`apps/web/tests/e2e/catalog/workspace-docs-inline-format.md` (new)、`apps/web/tests/e2e/TEST-CATALOG.md`、`docs/implementation/document-page-features.md`、`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-inline-format.md`、`apps/web/tests/e2e/TEST-CATALOG.md`

**Rollback mode:** `revert`（仅在 RN-26 交付之前；RN-26 自交付起只前滚，本卡自那时起不整卡撤回，见「里程碑验收与回滚」M1）

**Migration and rollback:** N/A：无 schema 迁移

**Security and privacy:** 继承 GC-07、GC-11

**Performance budget:** 继承 GC-10

**Estimated scope:** M（落点 3 个：`packages/ui/src/content/editor/plugins/`、`packages/ui/src/content/editor/`、`packages/ui/src/styles/`；3 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-01`

**C/D coverage from:** `RN-23`（版本化的 C 与 D 继承自唯一发布点 RN-23；本卡按模板 G-12 megaui 成员推送变体推送 megaui `main`，推送门是本卡自己的 D 项，推送的 SHA 与 `quality` run 登记在「实施证据汇总」，REL-01 引用该登记）

**Granularity:** `type=implementation; axis=行内格式的标记输入; recovery=RN-26 交付之前 revert 本卡提交，撤回输入转换与新增的样式类，已保存的格式位仍是合法正文；RN-26 交付之后 inline-format.tsx 随 RN-26 保留，不整卡撤回，确需关闭本卡的用户功能时按「里程碑验收与回滚」M1 以前向提交处理; complete=yes; self-contained=yes; AC=50/8@EX-02; VER=4/8; landing=3; prod-files=3; scope=M; deps=RN-25、RN-45; writeset=序列化于 RN-25; release=REL-01 plan child; split-from=N/A; exception=EX-02`

### Task RN-33: 行内格式的保存与阅读视图显示

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`（2026-11-29 03:42:33 UTC 本地 Verification 五条整文件命令全部通过、0 跳过。前态 `pending` / 空）

**Description:** 确认带格式位的正文可以保存并原样读回——包括带摘要保存与发布时写入的版本快照，以及其后自动保存的当前正文——被索引为纯文本，并在阅读视图与只读快照中正确显示。保存时保留原有各格式位；一期的叠加显示只保证粗体加斜体。唯一行为轴：行内格式的持久化与只读显示。

**Split:** 自 RN-02 拆出（G-09，见「修订历史」）。

**Out of scope:** 编辑器内的标记转换（RN-02）；粗斜以外的格式叠加（例如行内代码加高亮）的显示（DEFER-RN-30；这些格式位照常保存，由本卡的发布快照判据核对）；快照没有正文时阅读视图回落到当前正文的既有行为（DEFER-RN-20）。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 保存校验对 `text` 节点走默认分支，不检查 `format` | `packages/engine/src/services/docs/validation.ts:228-229` |
| 带 `summary` 的保存写入版本快照；不带 `summary` 的保存（文档页的自动保存）只更新当前正文，不写版本；页面把编辑器当前的正文排队发给保存接口，服务测试与阅读 E2E 都不经过这一步 | `packages/engine/src/services/docs/docs.ts:358-360`、`:434`、`:459-466`；`apps/web/app/[lang]/workspace/docs/components/doc-writer.tsx:206-214` |
| 文档页发布时先等编辑内容保存完，再发出不带正文的发布请求；服务端以固定摘要走同一保存入口，并在事务内重读当前正文写入快照 | `apps/web/app/[lang]/workspace/docs/[docId]/page.tsx:249-253`；`packages/engine/src/services/docs/docs.ts:400-401`、`:439-449`、`:497` |
| 读取时把各版本的快照映射为 `versions[].body`；`docs.test.ts` 的已有用例只在历史与当前相同时比较完整正文，其发布用例使用空正文，并且断言的是发布调用的返回值而不是其后重新读取的结果；发布的 E2E 已键入非空正文、发布后重新读取并确认后续编辑只进入当前正文，但不涉及格式位——本卡补上的是按版本号深比较带格式的完整正文 | `packages/engine/src/services/docs/docs.ts:223-230`；`packages/engine/src/services/docs/docs.test.ts:111-114`、`:329-335`；`apps/web/tests/e2e/workspace-docs-publish.spec.ts:24-35` |
| 块摘要取节点文本，折叠空白并去除首尾空白后，按 JavaScript 字符串的前 120 个 UTF-16 码元截取，再写入块索引 | `packages/engine/src/services/docs/blocks.ts:21`、`:42-49`、`:105`、`:171-185` |
| 阅读视图的样式内联在阅读组件中，theme 未提供删除线与叠加斜体的类 | `packages/ui/src/content/reader/reader-core.tsx:87-124`、`:394` |
| 阅读组件以正文为 key 重新挂载，换版本时不会沿用上一份正文的节点；版本之间由侧栏的链接做页内导航 | `packages/ui/src/content/reader/reader-core.tsx:419`；`apps/web/app/[lang]/workspace/docs/components/doc-meta-sidebar.tsx:229-234` |
| 页面按 `?v=<版本号>` 选择版本，可见正文取自 `viewedDoc`；快照没有正文时回落到当前正文；Roam 回归用的 E2E 夹具把同一正文写入最新版与快照，另一份文档 E2E 夹具的快照文字与当前不同，但都没有格式位——本卡补上的是同一段文字在两个版本中的计算样式 | `apps/web/app/[lang]/workspace/docs/[docId]/page.tsx:128-129`、`:180-185`、`:356`；`apps/web/tests/e2e/helpers/workspace-docs-roam-fixture.ts:102`、`:116`；`apps/web/tests/e2e/workspace-docs.spec.ts:47-50`、`:57-65` |

**Acceptance criteria（门族判据规范，EX-03）:** 下列每条判据对应一个名称以其编号开头的具名用例；单独运行一条时，Vitest 加 `-t '<编号>'`，Playwright 经联调脚本透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`。验收以「Verification」中的整文件运行为准，任何一条不通过即整卡不达标。

- [x] **RN-33-01** 以入库夹具 `inline-format-doc.json`（RN-02 中由编辑器导出；本卡跨包读取夹具均用 `readFileSync(new URL(..., import.meta.url), "utf8")`）为正文 A 带 `summary` 保存，再带 `summary` 保存正文 B（B 与 A 至少有一处文字不同、一处格式位不同），然后重新调用 `getDoc`：返回值的 `versions` 中，版本号等于保存 A 时所得版本号的那一项，其 `body` 解析后与提交的 A 深相等。〔`docs.test.ts`；1 项谓词〕
- [x] **RN-33-02** 同一次 `getDoc` 的返回值中，版本号等于保存 B 时所得版本号的那一项，其 `body` 解析后与提交的 B 深相等。〔`docs.test.ts`；1 项谓词〕
- [x] **RN-33-03** 同一次 `getDoc` 的返回值中，当前 `body` 解析后与提交的 B 深相等。〔`docs.test.ts`；1 项谓词〕
- [x] **RN-33-04** 不带 `summary` 保存带格式的正文 B（自动保存的调用方式；B 中有一个文本节点同时带行内代码与高亮两个格式位），以 `updateDocMeta` 发布（不传正文），再不带 `summary` 保存与 B 文字和格式位都有不同的正文 C，然后重新调用 `getDoc`：返回值的 `versions` 中，版本号等于发布时所得版本号的那一项（摘要为 `Published document`），其 `body` 解析后与 B 深相等。〔`docs.test.ts`；1 项谓词〕
- [x] **RN-33-05** 同一次 `getDoc` 的返回值中，当前 `body` 解析后与 C 深相等。〔`docs.test.ts`；1 项谓词〕
- [x] **RN-33-06** 以入库夹具 `inline-format-root-paragraphs-doc.json`（RN-02 中光标在根级段落里与光标在既有大纲块里两个用例导出的都是它）为正文保存成功，`getDoc` 返回的当前 `body` 解析后与该夹具深相等（第二块的粗体文字与页面引用、第三块的斜体格式位都在，没有被折叠为纯文本）。〔`docs.test.ts`；1 项谓词〕
- [x] **RN-33-07** `validateDocBodyJson` 分别接受夹具 `inline-format-doc.json` 与 `inline-format-root-paragraphs-doc.json`。〔`validation.test.ts`；2 项谓词〕
- [x] **RN-33-08** 阅读视图把粗体文本渲染为 `strong` 元素。〔`reader.test.tsx`；1 项谓词〕
- [x] **RN-33-09** 阅读视图把斜体文本渲染为 `em` 元素。〔`reader.test.tsx`；1 项谓词〕
- [x] **RN-33-10** 阅读视图把高亮文本渲染为 `mark` 元素。〔`reader.test.tsx`；1 项谓词〕
- [x] **RN-33-11** 阅读视图把行内代码文本渲染为 `code` 元素。〔`reader.test.tsx`；1 项谓词〕
- [x] **RN-33-12** 以可写身份在真实文档页输入前即挂载响应监听，随后键入 `~~` 包裹的一段独有文字，等待匹配同一文档的成功保存请求返回且解析该请求的 `body` 确认目标文本节点已去除 `~~` 标记并带有删除线格式位后（防止命中键入闭合 `~` 之前的较早防抖纯文本保存，亦不依赖协作模式下显示连接状态的 `saveChipLabel` 文本，对照 `editor.tsx:48`、`doc-writer.tsx:85,206,214`），再以只读身份打开同一文档：阅读视图中这段文字的计算样式的 `text-decoration-line` 含 `line-through`（页面实际保存的正文带着格式位）。〔`workspace-docs-inline-format.spec.ts`；1 项谓词〕
- [x] **RN-33-13** 阅读视图中粗斜叠加的文本，其计算样式同时为粗体（`font-weight`）与斜体（`font-style: italic`）。〔`workspace-docs-inline-format.spec.ts`；2 项谓词〕
- [x] **RN-33-14** 以夹具 `inline-format-doc.json` 为正文保存后，按块 ID 逐块读取块索引中的摘要：六个块的摘要依次恰为「粗体」「斜体」「高亮」「删除线」`__init__`「粗斜」（夹具的文字不含需要归一化的空白，也不超过 120 个 UTF-16 码元）。〔`blocks.test.ts`；1 项谓词〕
- [x] **RN-33-15** 最新版与版本 1 各含一段独有文本；另有块 ID 相同的一个块，其同一段文字在版本 1 只带斜体、在最新版只带删除线：以只读身份打开最新页并在当前 `window` 上设置一次性标记，再点击侧栏的版本 1 链接（页内导航，不重新加载）后，断言该 `window` 一次性标记仍然存在（证明未触发整页重新加载，1 项），且阅读正文显示版本 1 的独有文本（1 项）且不含最新版的独有文本（1 项）。〔`workspace-docs-inline-format.spec.ts`；3 项谓词〕
- [x] **RN-33-16** 同一文档按上述方式进入版本 1 之后，用浏览器的后退回到最新页：断言上述 `window` 一次性标记仍然存在（未触发整页重新加载，1 项），且阅读正文显示最新版的独有文本（1 项）且不含版本 1 的独有文本（1 项）。〔`workspace-docs-inline-format.spec.ts`；3 项谓词〕
- [x] **RN-33-17** 接 RN-33-15（页内导航到版本 1 后）：同块 ID 中该段文字的计算样式为 `italic` 且 `text-decoration-line` 不含 `line-through`。〔`workspace-docs-inline-format.spec.ts`；2 项谓词〕
- [x] **RN-33-18** 接 RN-33-16（浏览器后退回到最新页后）：同块 ID 中该段文字的计算样式 `text-decoration-line` 含 `line-through` 且 `font-style` 不是 `italic`。〔`workspace-docs-inline-format.spec.ts`；2 项谓词〕
- [x] `Docs and compatibility impact` 所列文件均已更新，并在「实施证据汇总」逐文件登记路径与核对结果（ER-06 同卡强制门，不计入 AC 上限）。

**Verification:**

- [x] `CI=true DATABASE_URL="$RN_PG_URL" pnpm vitest run packages/engine/src/services/docs/docs.test.ts --reporter=verbose`：用例 RN-33-01 等 6 个（01、02、03、04、05、06） 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/engine/src/services/docs/validation.test.ts --reporter=verbose`：用例 RN-33-07 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/ui/src/content/reader/reader.test.tsx --reporter=verbose`：用例 RN-33-08 等 4 个（08、09、10、11） 全部出现、通过且未被跳过
- [x] `bash scripts/e2e-live-stack.sh apps/web/tests/e2e/workspace-docs-inline-format.spec.ts`（E2E 门）：用例 RN-33-12 等 6 个（12、13、15、16、17、18） 全部出现、通过且未被跳过
- [x] `CI=true DATABASE_URL="$RN_PG_URL" pnpm vitest run packages/engine/src/services/docs/blocks.test.ts --reporter=verbose`：用例 RN-33-14 全部出现、通过且未被跳过

**Dependencies:** RN-02（前一张卡；消费：编辑器导出的两个夹具 `inline-format-doc.json` 与 `inline-format-root-paragraphs-doc.json`、标记输入转换（本卡有一条 E2E 判据在真实页面键入）、格式位约定与 `workspace-docs-inline-format` spec）；RN-45（消费：E2E 联调栈的运行脚本（本卡的 E2E 门用它运行 spec））

**Deliverables:** N/A

**Implementation write set:** `packages/ui/src/content/reader/reader-core.tsx`、`packages/ui/src/content/reader/reader.test.tsx`、`packages/engine/src/services/docs/validation.test.ts`、`packages/engine/src/services/docs/docs.test.ts`、`packages/engine/src/services/docs/blocks.test.ts`、`apps/web/tests/e2e/workspace-docs-inline-format.spec.ts`、`apps/web/tests/e2e/catalog/workspace-docs-inline-format.md`、`apps/web/tests/e2e/TEST-CATALOG.md`、`docs/implementation/document-page-features.md`、`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-inline-format.md`、`apps/web/tests/e2e/TEST-CATALOG.md`

**Rollback mode:** `revert`（若后继修改同一批文件的卡——如 RN-34 改 `docs.test.ts`、RN-40/RN-05 改 `reader-core.tsx`——已交付，整卡 revert 需手工解冲突或改为前滚提交）

**Migration and rollback:** N/A：无 schema 迁移

**Security and privacy:** 继承 GC-07、GC-11

**Performance budget:** 继承 GC-10

**Estimated scope:** S（落点 1 个：`packages/ui/src/content/reader/`；1 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-01`

**C/D coverage from:** `RN-23`（版本化的 C 与 D 继承自唯一发布点 RN-23；本卡按模板 G-12 megaui 成员推送变体推送 megaui `main`，推送门是本卡自己的 D 项，推送的 SHA 与 `quality` run 登记在「实施证据汇总」，REL-01 引用该登记）

**Granularity:** `type=implementation; axis=行内格式的持久化与只读显示; recovery=revert 本卡提交; complete=yes; self-contained=yes; AC=26/8@EX-03; VER=5/8; landing=1; prod-files=1; scope=S; deps=RN-02、RN-45; writeset=序列化于 RN-02; release=REL-01 plan child; split-from=RN-02; exception=EX-03`

### Task RN-03: `/` 菜单：标题与引用

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`（2026-11-29 04:17:10 UTC 本地 Verification 两条整文件命令全部通过、0 跳过；行首键已按平台选择。前态 `pending` / 空）

**Description:** 在文档页的 `/` 菜单中增加 H1、H2、H3、引用四项。标签复用词典中已有的 `slashMenu` 键，以可选标签的形式传给插件：菜单按固定的定义顺序只展示已提供标签的项（可以只提供其中一部分），既有六项的顺序不变，旧调用方不受影响。本卡新增的四个动作只在触发文本属于大纲块自身的正文或根级段落时执行；触发文本位于代码块、旧式表格单元格这类叶子容器内时不执行（既有的 TODO、表格、图片动作保持现状，不修改它们既有的触发位置判定以免无判据改变既有行为）。动作作用于触发文本所属的大纲块：在移除查询后剩余文本不恰为完整 `[[标题]]`、完整嵌入宏 `{{embed: ...}}`、合并后形成的块引用 `((12位块ID))` 或新满足 `AutoLinkPlugin` 边界的 URL/邮箱（例如 `/H▏https://example.com` 或 `((abcdef` + 粗体 `/H` + `ghijkl))`，四类既有插件边界见 Out of scope 与「风险登记」）的前提下，保留该块的块 ID、其余正文与子块，移除块上全部的 TODO / DONE 状态宏（由本卡的动作自行移除，不修改共享的 `setVariant`，评论与聊天编辑器的 Backspace 也调用它），并把光标留在该块自身正文中原查询所在的位置。动作执行时根下若有段落，把根下的全部段落按原顺序归一化为大纲块（不论触发文本在段落里还是在已有的大纲块里；各段落的子节点原样移入新块），使动作之后的正文可以保存。本卡顺带把同一份 spec 中既有 TODO 用例里固定写死的 `Meta+ArrowLeft` 改为按平台选择行首键（仿照同文件对行尾键的处理），使整文件运行不依赖宿主平台。唯一行为轴：`/` 菜单的块变体入口。

**Split:** 拆出 RN-34（G-09，见「修订历史」）。

**Out of scope:** 分割线（RN-34）；代码块（RN-04）；菜单的过滤逻辑（沿用按标签子串过滤的既有实现）；词典文案（不改）；既有的 TODO、表格、图片三个动作的触发位置判定（保持现状）；代码块内不弹出菜单（RN-36，本卡只保证本卡新增动作在动作层不改动代码内容）；旧式表格单元格内菜单是否弹出（保持现状，本卡只保证本卡新增动作在动作层不改动表格与外层块）；共享方法 `setVariant` 只移除第一个状态宏的既有行为（不改，`nodes-core.ts` 不在本卡写集内）；在带表格宏的表格来源块上选择标题或引用的结果（少见的组合，不单独验收）；未触发的根级段落在归一化后成为 `text` 变体块，受块首语法转换的既有规则作用：整段恰为表格宏或图片源文本时变成对应组件，光标可能随之移动；以 TODO / DONE 宏开头时变成 TODO 块并移除该前缀，其后的正文保留（该转换在 `roam-syntax.tsx`，不在本卡写集内，本卡不抑制；注：触发块本身在选择回调中已改为 `h1`/`h2`/`h3`/`quote`，`$convertRoamSyntax` 遇非 `text` 变体立即返回，因此触发块本身不触发 `RoamSyntaxPlugin`）；无论动作成功或被拒绝，菜单在调用回调之前都会把查询所在的文本节点拆开，不可合并的文本节点会保持为相邻的几段（本卡不还原），且拆开或移除查询后剩余或合并的文本节点若恰好是 `[[标题]]`（例如 `/H▏[[标题]]`）、完整嵌入宏（例如 `/H▏{{embed: [[指南]]}}`）、合并后的完整块引用（例如同一行 `((abcdef` + 粗体查询 `/H` + `ghijkl))` 移除查询后合并为 `((abcdefghijkl))`）或移去查询后满足自动链接边界的 URL/邮箱（例如 `/H▏https://example.com`），文档页挂载的 `CompletedPageReferencesPlugin`（`completed-page-references.tsx:62`，`:61-66`）、`BlockEmbedPastePlugin`（`doc-roam-shortcuts.tsx:212`、`block-embed-paste.tsx:12,95`——对标题和引用变体同样有效，目标解析成功后替换为嵌入节点并在选区仍在该文本时把光标移到后续块）、`BlockReferenceSyntaxPlugin`（`doc-roam-shortcuts.tsx:213`、`block-reference-syntax.tsx:80`——对标题和引用变体同样有效，转换为 `mega-block-ref`）与 `AutoLinkPlugin`（`editor.tsx:280`、`packages/ui/node_modules/@lexical/link/src/LexicalAutoLinkExtension.ts:217,418`，保留可见文字并包成 `autolink`）会按原规则转换（四插件均不在本卡写集内，本卡不抑制，见「风险登记」；可合并的普通文本会先合并回原状，不受影响）。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `/` 菜单只有 6 项，按标签子串过滤；动作分派处没有变体动作；键盘选择按菜单项的序号进行 | `packages/ui/src/content/editor/plugins/quick-commands.tsx:154-171`、`:173-182`、`:188-229`；选择回调 `:231-238` |
| 菜单定位触发文本所属块时沿父链一直向上找，不在代码块或旧式表格容器处停止；遇到根级段落时只把这一个段落归一化为大纲块（把它的全部子节点移入新块），触发文本在已有大纲块里时不处理根下的段落 | `packages/ui/src/content/editor/plugins/quick-commands.tsx:112-125`；`packages/content/src/nodes/nodes-core.ts:662-673`（旧式表格的单元格结构）；`packages/ui/src/content/editor/plugins/quick-commands.test.tsx:64` |
| 根树中段落与大纲块混杂时，保存预处理原样放行，随后被保存校验拒绝；校验对根子节点的要求是：都是块容器，块 ID 合法且全文唯一 | `packages/engine/src/services/docs/body-format.ts:174-176`；`packages/engine/src/services/docs/validation.ts:143-147`、`:268-272` |
| 文档编辑器挂载了块首语法转换，只作用于 `text` 变体大纲块的直接子文本节点，且它前面没有兄弟节点：整段恰为表格宏或图片源文本时改成对应组件，并可能移动选区；以 TODO / DONE 宏开头时只设置状态并移除该前缀，其后的正文保留，不主动选择其它块（光标所在的文本节点因此变空时，Lexical 移除空节点并调整选区） | `packages/ui/src/content/editor/plugins/roam-syntax.tsx:13-46`、`:50`；`packages/ui/src/content/editor/editor.tsx:283`；`packages/ui/node_modules/lexical/src/LexicalNormalization.ts:60-63` |
| 菜单在调用选择回调之前，先把查询所在的文本节点按查询两端拆开；文档页挂载的页面引用转换会把整段恰为完整源文本的文本节点换成引用节点 | `packages/ui/node_modules/@lexical/react/src/shared/LexicalMenu.tsx:353-367`；`packages/ui/node_modules/@lexical/react/src/LexicalTypeaheadMenuPlugin.tsx:325`；`packages/ui/src/content/editor/plugins/completed-page-references.tsx:61-66`；`apps/web/app/[lang]/workspace/docs/components/doc-roam-shortcuts.tsx:220` |
| TODO 的变体由状态宏决定：存在任一状态宏时读作 `todo`，而共享的 `setVariant` 只移除找到的第一个；保存校验允许同一块含多个状态宏，也不限制宏在块内的位置；三个 preset 的块结构插件在 Backspace 时都调用这个共享方法 | `packages/content/src/nodes/nodes-core.ts:289-305`；`packages/engine/src/services/docs/validation.ts:219-223`；`packages/ui/src/content/editor/editor.tsx:282`；`packages/ui/src/content/editor/plugins/block-structure.tsx:110-112` |
| 现有 TODO 动作在块还有其它子节点时以 `block.selectEnd()` 收尾；`selectEnd()` 会下钻到最后一个后代，而被折叠的子块只是不显示 | `packages/ui/src/content/editor/plugins/quick-commands.tsx:214-220`；`packages/ui/node_modules/lexical/src/nodes/LexicalElementNode.ts:695-698`；`packages/ui/src/styles/mega-outliner.css:435-437` |
| Lexical 在更新结束时合并相邻的普通文本节点，条件是两者都可合并，且模式、格式、样式与节点状态相同 | `packages/ui/node_modules/lexical/src/LexicalNormalization.ts:21-41`、`:68-80` |
| 块 ID 被块引用与聚焦链接使用 | `packages/ui/src/content/editor/plugins/block-context-menu.tsx:72`、`:121`；`packages/content/src/nodes/nodes-core.ts:217-227` |
| 词典已有标题、引用、分割线与代码块的标签，文档页尚未使用 | `packages/i18n/src/locales/en.ts:1562-1574`、`packages/i18n/src/locales/zh-CN.ts:1562-1574`（`workspace.docEdit.slashMenu`） |
| 标签类型是公开导出；文档页只向插件传 `quickCommands` | `packages/ui/src/content/editor/index.ts:42`；`apps/web/app/[lang]/workspace/docs/components/doc-roam-shortcuts.tsx:214` |
| 现有 E2E 按顺序比较全部六个快捷提示；同一份 spec 的 TODO 用例固定使用 `Meta+ArrowLeft`，而行尾键已按平台选择 | `apps/web/tests/e2e/workspace-docs-roam.spec.ts:109`、`:196`、`:591` |

**Acceptance criteria（门族判据规范，EX-04）:** 下列每条判据对应一个名称以其编号开头的具名用例；单独运行一条时，Vitest 加 `-t '<编号>'`，Playwright 经联调脚本透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`。验收以「Verification」中的整文件运行为准，任何一条不通过即整卡不达标。

- [x] **RN-03-01** 只看本卡的四种动作（H1、H2、H3、引用）在菜单中出现的子集，后续卡追加的其它菜单项不计：新标签只提供 H2、只提供 H2 与引用、四项全部提供时（三个夹具逐一验证），出现的新增动作集合依次恰为「H2」「H2、引用」「H1、H2、H3、引用」。〔`quick-commands.test.tsx`；3 项谓词〕
- [x] **RN-03-02** 不传新标签的旧标签对象：菜单只含既有六项，可以打开与过滤，不抛异常。〔`quick-commands.test.tsx`；3 项谓词〕
- [x] **RN-03-03** 逐一选择 H1、H2、H3、引用（四个夹具，其中 H2 一例只提供 H2 标签）：触发文本所属块的变体依次为 `h1`、`h2`、`h3`、`quote`。〔`quick-commands.test.tsx`；4 项谓词〕
- [x] **RN-03-04** 对已有的大纲块选择 H2，夹具的子节点依次为：文本「甲」、TODO 状态宏、DONE 状态宏、与「甲」同格式的文本「乙 /H」、粗体文本「丙」、一个页面引用、两个嵌套子块。期望树由前态得出：删去触发文本 `/H` 与两个状态宏，变体设为 `h2`，再经 Lexical 的文本归一化（夹具中的「甲」与「乙 」是默认状态、可合并的普通文本，合并为「甲乙 」）。选择后的序列化子树与期望树逐字段相等；块 ID、粗体文本的格式边界、引用节点、嵌套子块及其 ID 与顺序都与前态一致。〔`quick-commands.test.tsx`；1 项谓词〕
- [x] **RN-03-05** 选择之后直接键入「X」，字符落在触发块自身正文中原查询所在的位置，不进入子块（两个夹具逐一验证，触发块之下都有子块）：触发块自身的正文为「甲 /H乙」、光标在 `/H` 之后时，得到「甲 X乙」；触发块自身的正文只有 `/H` 时，得到「X」。两种情况下子块及其块 ID、顺序与折叠状态都不变。〔`quick-commands.test.tsx`；4 项谓词〕
- [x] **RN-03-06** 根下依次为大纲块 P、段落 Q、段落 R，其中 R 是粗体文字后接一个页面引用（Q 与 R 的块首都不是 Roam 源文本；通过带原模块透传的 `vi.mock("@megaui/core", ...)` 桩替 `generateBlockId` 为归一化生成的新块按序注入固定测试 ID）；触发文本位于段落 Q、或位于大纲块 P（两个夹具逐一验证）：对每个夹具分别断言 3 项独立谓词——① 动作后导出的完整根树 JSON 与该夹具手写的期望树逐字段深相等（覆盖根的三个子节点均为 `mega-block`、P 保留原块 ID、P/Q/R 顺序不变、未触发段落子节点序列化逐项相等、触发块移除查询并取得所选变体，1 项），② 导出 JSON 中全部 `blockId` 逐一满足 `isBlockId`（1 项），③ 全部 `blockId` 互不重复（1 项；2 夹具 × 3 断言）。〔`quick-commands.test.tsx`；6 项谓词〕
- [x] **RN-03-07** 触发节点位于嵌套代码块内、或位于「外层 `mega-block`（普通大纲块） → 旧式表格（`mega-table-block`） → 单元格 → 查询文本」的嵌套表格单元格内时（不得将 `mega-table-block` 直接放在根下，以免 `owningMegaBlock()` 自然返回 `null` 放过遗漏表格边界的实现；两个夹具逐一验证，夹具的根下另有一个普通段落）调用生产选择回调（在不带 `data-mega-content-preset="document"` 标记的普通 Lexical 编辑器中挂载 `QuickCommandsPlugin` 以免 RN-36 抑制菜单后无法调用，或以测试包装截获传入 `LexicalTypeaheadMenuPlugin` 的 `onSelectOption`）：各块（含表格外层 `mega-block`）的文本内容与格式位、变体、块 ID，以及块的结构与先后顺序都与调用前相同（查询文字仍在原处，根下的段落没有被归一化），没有块被改成标题或引用。〔`quick-commands.test.tsx`；2 项谓词〕
- [x] **RN-03-08** 文档页在 en 与 zh-CN 两种界面（逐一验证），对同一个块依次打开菜单并按精确可访问名称（`exact: true`，避免 zh-CN「引用」误匹配「页面引用」/「块引用」）选择标题 1、标题 2、标题 3、引用四项（en 为 Heading 1、Heading 2、Heading 3、Quote）：该块（块 ID 不变）的变体依次为 `h1`、`h2`、`h3`、`quote`（2 种界面 × 4 项变体）。〔`workspace-docs-roam.spec.ts`；8 项谓词〕
- [x] **RN-03-09** 文档页的菜单中，将 `workspace-docs-roam.spec.ts:109` 既有测试重命名为以 `RN-03-09` 开头（或拆出以 `RN-03-09` 开头的具名用例并自原用例移除该旧断言，确保 `-g 'RN-03-09'` 可直接命中），将其原先对全部六项的精确 `toHaveText` 断言改写为前六项按序比对：既有六项仍按原来的先后顺序排在最前，各项的名称与快捷提示成对不变（其后允许追加新项）。〔`workspace-docs-roam.spec.ts`；1 项谓词〕
- [x] **RN-03-10** 接 RN-03-01 的三个夹具：出现的新增动作全部严格排在既有六项之后，且彼此保持 `H1 → H2 → H3 → 引用` 的相对顺序。〔`quick-commands.test.tsx`；3 项谓词〕
- [x] `Docs and compatibility impact` 所列文件均已更新，并在「实施证据汇总」逐文件登记路径与核对结果（ER-06 同卡强制门，不计入 AC 上限）。

**Verification:**

- [x] `pnpm vitest run packages/ui/src/content/editor/plugins/quick-commands.test.tsx --reporter=verbose`：用例 RN-03-01 等 8 个（01、02、03、04、05、06、07、10） 全部出现、通过且未被跳过
- [x] `bash scripts/e2e-live-stack.sh apps/web/tests/e2e/workspace-docs-roam.spec.ts`（E2E 门）：用例 RN-03-08、RN-03-09 及整文件既有用例全部出现、通过且未被跳过
- [x] 人工代码核对（跨平台行首键修复）：只读核对 `apps/web/tests/e2e/workspace-docs-roam.spec.ts:196` 原先固定写死的 `Meta+ArrowLeft` 已替换为按平台选择行首键（仿照同文件 `:591` 行尾键逻辑，在 darwin 主机无法触发非 macOS 分支，独立计为一门）。〔1 项核对〕

**Dependencies:** RN-33（前一张卡；只为串行化共写的计划与索引文件，不消费其产物）；RN-45（消费：E2E 门的运行脚本 `scripts/e2e-live-stack.sh`）

**Deliverables:** N/A

**Implementation write set:** `packages/ui/src/content/editor/plugins/quick-commands.tsx`、`apps/web/app/[lang]/workspace/docs/components/doc-roam-shortcuts.tsx`、`packages/ui/src/content/editor/plugins/quick-commands.test.tsx`、`apps/web/tests/e2e/workspace-docs-roam.spec.ts`、`apps/web/tests/e2e/catalog/workspace-docs-roam.md`、`apps/web/tests/e2e/TEST-CATALOG.md`、`docs/implementation/document-page-features.md`、`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-roam.md`、`apps/web/tests/e2e/TEST-CATALOG.md`

**Rollback mode:** `revert`

**Migration and rollback:** N/A：无 schema 迁移

**Security and privacy:** 继承 GC-07、GC-11

**Performance budget:** 继承 GC-10

**Estimated scope:** M（落点 2 个：`packages/ui/src/content/editor/plugins/`、`apps/web/app/[lang]/workspace/docs/components/`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-01`

**C/D coverage from:** `RN-23`（版本化的 C 与 D 继承自唯一发布点 RN-23；本卡按模板 G-12 megaui 成员推送变体推送 megaui `main`，推送门是本卡自己的 D 项，推送的 SHA 与 `quality` run 登记在「实施证据汇总」，REL-01 引用该登记）

**Granularity:** `type=implementation; axis=/ 菜单的块变体入口; recovery=revert 本卡提交; complete=yes; self-contained=yes; AC=35/8@EX-04; VER=3/8; landing=2; prod-files=2; scope=M; deps=RN-33、RN-45; writeset=序列化于 RN-33; release=REL-01 plan child; split-from=N/A; exception=EX-04`

### Task RN-40: 叶子块随大纲折叠与聚焦显示

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`（2026-11-29 04:41:40 UTC 本地 Verification 两条整文件命令全部通过、0 跳过。前态 `pending` / 空）

**Description:** 代码块与分割线的 DOM 没有普通大纲块的标记，现有的折叠与聚焦样式选择器会漏掉它们。本卡让已保存的代码块与分割线在父块折叠时隐藏、在聚焦其它子树时不显示，为随后开放分割线与代码块入口做准备。折叠在编辑视图与阅读视图都生效，父块的直接子块只有代码块或分割线时两种视图也给出折叠按钮（编辑视图中指针移到父块圆点上时按钮照常显示）；聚焦可见性只涉及编辑视图：聚焦子树之外的叶子不显示，聚焦子树之内的叶子（含聚焦目标自身及已展开后代块之下的叶子）照常显示，子树内已折叠父块之下的叶子仍然隐藏。代码块本身仍然不能成为聚焦目标——它的 DOM 不带 `data-block-id`，聚焦 ID 指向代码块时聚焦不生效、照常显示全文，右键命中代码时取到的是外层块；这是既有表现，本卡不改。实现约束：由于 Lexical 的代码块节点与带 `code` 格式位的普通行内文本均渲染为 `<code>` 元素（`LexicalTextNode.ts:163`），**不得以裸 `> code` 选择器识别代码块**（否则含行内代码的普通行会被误判为有子块或在折叠时误隐藏自身行内代码）；本卡须在既有写集 `packages/content/src/nodes/nodes-core.ts` 中为 `MegaCodeBlockNode` 的 DOM 元素增加专用的叶子块标记属性（例如 `data-mega-leaf-block="code"`，绝不写 `data-block-id`），由 `block-collapse.tsx`、`reader-core.tsx` 与 `mega-outliner.css` 统一凭该专用标记及分割线元素识别叶子块，并在聚焦子树内放行叶子块（分割线 DOM 自身已带 `data-block-id` 并直接获得 `block-focus.tsx` 写入的 `descendant` 标记，代码块不带 `data-block-id` 则借助外层父块的 `target` 与 `descendant` 两种聚焦标记放行）。本卡不改两种节点的序列化格式。唯一行为轴：叶子块的折叠与聚焦可见性。

**Split:** 自 RN-04 拆出（G-09，见「修订历史」）。

**Out of scope:** 代码块内的按键（RN-35）；分割线与代码块的插入入口（RN-34、RN-04）；编辑态语法高亮（DEFER-RN-10）；把代码块本身作为聚焦目标（保持现状：聚焦不生效）；直接聚焦一条分割线时的显示（既有入口，少见，不单独验收）；聚焦目标本身位于已折叠的祖先之下时是否显示（折叠规则对普通大纲块的聚焦目标同样照常生效，这是既有表现，本卡不改）。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 代码块节点继承 Lexical 代码节点的 DOM（`<code>`），不带块 ID；普通文本节点带 `code` 格式位时同样生成 `<code>` 元素；分割线渲染为只带 `data-block-id` 的 `hr`；两者都没有 `data-mega-block` 标记 | `packages/content/src/nodes/nodes-core.ts:365-420`、`:574-578`；`packages/ui/node_modules/@lexical/code-core/src/CodeNode.ts:220-242`；`packages/ui/node_modules/lexical/src/nodes/LexicalTextNode.ts:163` |
| 折叠与聚焦样式按 `data-mega-block` 选择；阅读器只在直接子元素带 `data-mega-block` 时给出折叠按钮 | `packages/ui/src/styles/mega-outliner.css:435-442`；`packages/ui/src/content/reader/reader-core.tsx:103-104`、`:259-260` |
| 编辑器有两处判断直接子元素是否带 `data-mega-block`：一处决定是否生成折叠按钮，一处决定指针移到父块圆点附近时是否显示它；按钮默认透明，带悬停标记时才显示 | `packages/ui/src/content/editor/plugins/block-collapse.tsx:28`、`:117-118`；`packages/ui/src/styles/mega-outliner.css:215-229`、`:242-247` |
| 聚焦插件与右键菜单都按 `data-block-id` 找目标；找到时给目标、祖先与后代打标记，只有不带标记的 `data-mega-block` 元素被隐藏；找不到目标（例如 ID 属于代码块）时不启用聚焦 | `packages/ui/src/content/editor/plugins/block-focus.tsx:33-38`、`:40-53`；`packages/ui/src/styles/mega-outliner.css:440-442`；`packages/ui/src/content/editor/plugins/block-context-menu.tsx:45-49` |
| 代码块与分割线注册在共享节点表中；`document` 的节点表取自共享节点表，`comment` 与 `chat` 共用的节点表只含代码块 | `packages/content/src/nodes/nodes-core.ts:679-685`；`packages/ui/src/content/editor/preset.ts:50-52`、`:62-69`（两份节点表）；`:74`、`:88`、`:102`（`document`、`comment`、`chat` 各自绑定的节点表） |
| 两种节点的序列化字段；现有的序列化往返用例只覆盖普通大纲块 | `packages/content/src/nodes/nodes-core.ts:393-401`、`:565-572`；`packages/content/src/nodes/nodes-core.test.ts:69-80` |
| 侧栏有自己的聚焦根（含 `data-mega-content="outliner"` 外层） | `apps/web/app/[lang]/workspace/docs/components/doc-writer.tsx:303-310`；`apps/web/app/[lang]/workspace/docs/[docId]/page.tsx:386` |

**Acceptance criteria（门族判据规范，EX-05）:** 下列每条判据对应一个名称以其编号开头的具名用例；单独运行一条时，Vitest 加 `-t '<编号>'`，Playwright 经联调脚本透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`。验收以「Verification」中的整文件运行为准，任何一条不通过即整卡不达标。

- [x] **RN-40-01** 编辑视图（三个夹具逐一验证）：父块唯一的直接子块是代码块、或是分割线时，把指针移到父块的圆点上，该父块的折叠按钮显示出来（计算样式的 `opacity` 为 `1`，2 项），且在同一夹具中已定位到的代码块 DOM 元素上断言不带 `data-block-id` 属性（`!el.hasAttribute("data-block-id")`，守住代码块不成为聚焦目标与右键回落外层块，1 项）；负向对照——父块自身正文包含带行内代码格式位的 `<code>` 文本但没有任何子块时，指针移到圆点上不显示折叠按钮（1 项）。〔`workspace-docs-code-block.spec.ts` (new)；4 项谓词〕
- [x] **RN-40-02** 前述两个带叶子子块的夹具中，父块自身正文同时包含一段带行内代码格式位的 `<code>` 文本：点击该父块的折叠按钮后，代码块或分割线由可见变为不可见（2 项），且父块自身正文中的行内代码 `<code>` 文本仍保持可见（2 项，2 夹具 × 2 断言）。〔`workspace-docs-code-block.spec.ts`；4 项谓词〕
- [x] **RN-40-03** 再次点击该折叠按钮后，代码块与分割线重新可见。〔`workspace-docs-code-block.spec.ts`；2 项谓词〕
- [x] **RN-40-04** 编辑视图的聚焦夹具：根下有 A、一个代码块与一条分割线；A 之下有 B、一个代码块与一条分割线；B 之下也有一个代码块与一条分割线（这六个叶子所在各级都已展开，聚焦前都可见；代码块按各不相同的文本定位，分割线按固定块 ID 定位）；B 之下另有一个已折叠的块 D，D 之下还有一个代码块与一条分割线（聚焦前不可见）。聚焦到 B 时，B 之外的四个叶子与 D 之下的两个叶子（共 6 个叶子逐一断言）都不可见。〔`workspace-docs-code-block.spec.ts`；6 项谓词〕
- [x] **RN-40-05** 同一聚焦下：B 之内、不在 D 之下的代码块与分割线都可见（2 项）；随后在保持聚焦于 B 的状态下展开后代块 D，断言 D 之下的代码块与分割线变为可见（覆盖 `descendant` 聚焦标记分支，2 项）；再重新折叠 D，断言 D 之下的代码块与分割线重新变为不可见（2 项）。〔`workspace-docs-code-block.spec.ts`；6 项谓词〕
- [x] **RN-40-06** 退出聚焦后，B 之外的四个叶子（逐一断言）重新可见。〔`workspace-docs-code-block.spec.ts`；4 项谓词〕
- [x] **RN-40-07** 同一夹具（主视图不聚焦）在侧栏中打开 B：侧栏的编辑区与 B 自身的行已经显示出来（1 项）；侧栏内 B 之内、不在 D 之下的代码块与分割线可见（2 项），B 之外的四个叶子不可见（4 项）；在侧栏内展开后代块 D 后 D 之下的代码块与分割线可见（2 项），再重新折叠 D 后该两个叶子不可见（2 项）；主视图中聚焦前可见的六个叶子都仍可见（6 项）。〔`workspace-docs-code-block.spec.ts`；17 项谓词〕
- [x] **RN-40-08** 阅读视图（复用 RN-40-01/02 的含行内代码夹具，3 个夹具逐一验证）：① 前述两个带叶子子块（代码块或分割线作为父块唯一直接子块）且父块自身正文包含带行内代码格式位的 `<code>` 文本的夹具，点击阅读视图中该父块的折叠按钮后，代码块或分割线由可见变为不可见（2 项），且父块自身正文中的行内代码 `<code>` 文本仍保持可见（2 项，防止阅读器折叠 CSS 误用裸 `> code` 隐藏父行行内代码）；② 负向对照——父块自身正文包含行内代码 `<code>` 但没有任何子块时，阅读视图不为该父块渲染折叠按钮（1 项）。〔`workspace-docs-code-block.spec.ts`；5 项谓词〕
- [x] **RN-40-09** 再次点击后，它在阅读视图中重新可见。〔`workspace-docs-code-block.spec.ts`；2 项谓词〕
- [x] **RN-40-10** 读入两份入库夹具（经 `readFileSync(new URL(..., import.meta.url), "utf8")` 读取）再导出，各自与夹具逐字段相等：`packages/content/src/nodes/__fixtures__/leaf-code-block.json` (new) 是一个固定块 ID 的代码块正文，`packages/content/src/nodes/__fixtures__/leaf-hr-block.json` (new) 是一个固定块 ID 的分割线正文。两份夹具在修改生产代码之前基于本卡开工基线导出并随本卡同提交入库，录制所基于的开工基线 SHA 登记到「实施证据汇总」（不另增录制提交）。〔`nodes-core.test.ts`；2 项谓词〕
- [x] **RN-40-11** 接 RN-40-03：折叠后再次展开的代码块，其文本内容与折叠前逐字相等。〔`workspace-docs-code-block.spec.ts`；1 项谓词〕
- [x] `Docs and compatibility impact` 所列文件均已更新，并在「实施证据汇总」逐文件登记路径与核对结果（ER-06 同卡强制门，不计入 AC 上限）。

**Verification:**

- [x] `bash scripts/e2e-live-stack.sh apps/web/tests/e2e/workspace-docs-code-block.spec.ts` (new)（E2E 门）：用例 RN-40-01 等 10 个（01、02、03、04、05、06、07、08、09、11） 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/content/src/nodes/nodes-core.test.ts --reporter=verbose`：用例 RN-40-10 全部出现、通过且未被跳过

**Dependencies:** RN-03（前一张卡；只为串行化共写的计划与索引文件，不消费其产物）；RN-45（消费：E2E 门的运行脚本 `scripts/e2e-live-stack.sh`）

**Deliverables:** N/A

**Implementation write set:** `packages/content/src/nodes/nodes-core.ts`、`packages/ui/src/styles/mega-outliner.css`、`packages/ui/src/content/reader/reader-core.tsx`、`packages/ui/src/content/editor/plugins/block-collapse.tsx`、`packages/content/src/nodes/nodes-core.test.ts`、`packages/content/src/nodes/__fixtures__/leaf-code-block.json` (new)、`packages/content/src/nodes/__fixtures__/leaf-hr-block.json` (new)、`apps/web/tests/e2e/workspace-docs-code-block.spec.ts` (new)、`apps/web/tests/e2e/catalog/workspace-docs-code-block.md` (new)、`apps/web/tests/e2e/TEST-CATALOG.md`、`docs/implementation/document-page-features.md`、`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-code-block.md`、`apps/web/tests/e2e/TEST-CATALOG.md`

**Rollback mode:** `revert`（仅在 RN-26 交付之前；RN-26 自交付起只前滚，本卡自那时起不整卡撤回，见「里程碑验收与回滚」M1）

**Migration and rollback:** N/A：无 schema 迁移

**Security and privacy:** 继承 GC-07、GC-11

**Performance budget:** 继承 GC-10

**Estimated scope:** M（落点 4 个：`packages/content/src/nodes/`、`packages/ui/src/styles/`、`packages/ui/src/content/reader/`、`packages/ui/src/content/editor/plugins/`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-01`

**C/D coverage from:** `RN-23`（版本化的 C 与 D 继承自唯一发布点 RN-23；本卡按模板 G-12 megaui 成员推送变体推送 megaui `main`，推送门是本卡自己的 D 项，推送的 SHA 与 `quality` run 登记在「实施证据汇总」，REL-01 引用该登记）

**Granularity:** `type=implementation; axis=叶子块的折叠与聚焦可见性; recovery=RN-26 交付之前 revert 本卡提交；RN-26 交付之后本卡随 RN-26 保留，不整卡撤回，确需关闭本卡的用户功能时按「里程碑验收与回滚」M1 以前向提交处理; complete=yes; self-contained=yes; AC=53/8@EX-05; VER=2/8; landing=4; prod-files=4; scope=M; deps=RN-03、RN-45; writeset=序列化于 RN-03; release=REL-01 plan child; split-from=RN-04; exception=EX-05`

### Task RN-34: `/` 菜单：分割线

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`（2026-11-29 05:29:10 UTC 本地 Verification 四条整文件命令全部通过、0 跳过。提交 `b87d5df377eda71832d0baf394d328fbb8ed6126` 的推送门 `run 46229595834 / attempt 1 / success`（2026-11-29 06:03:44 UTC）。前态 `pending` / 空）

**Description:** 在文档页的 `/` 菜单中增加「分割线」（复用词典已有的 `slashMenu.divider`），排在「引用」之后。动作沿用 RN-03 新增动作的触发位置限定（只在大纲块自身的正文或根级段落内执行）与根级段落归一化（按确定性顺序**先归一化根下全部段落为普通大纲块，再在触发块之后插入分割线**，从而固定新建节点的块 ID 领取顺序与后继落点复用）：保留触发块（块 ID 不变，只移除查询文字；在触发块剩余或合并文本不含可触发 `RoamSyntaxPlugin` 的块首宏、也不含恰为完整 `[[标题]]`、完整嵌入宏 `{{embed: ...}}`、合并后形成的块引用 `((12位块ID))` 或新满足 `AutoLinkPlugin` 边界的 URL/邮箱 [如 `/Div▏https://example.com` 或 `((abcdef` + 粗体 `/分割` + `ghijkl))`] 的前提下，其余子树不变——五类既有插件均不在本卡写集内，本卡不抑制，见 Out of scope 与「风险登记」），在它之后紧接着插入分割线，不改动原有的后继块，并保证在不含上述触发残段的触发块上选择之后的输入落在分割线之后一个可见的可编辑行。所在的编辑器实例处于聚焦状态时（主视图的聚焦目标来自 URL 的 `block` 参数，侧栏的来自它自己的 `focusOverride`），只有触发块是聚焦目标的严格后代才提供该项；触发块是聚焦目标本身或它的祖先时，分割线会落到可见子树之外，因此不提供。菜单不新增参数：它读取同一编辑器实例上聚焦插件已经生效的聚焦状态，所以主视图与侧栏各用各的；聚焦 ID 在正文中找不到时聚焦不生效，菜单按没有聚焦处理。唯一行为轴：分割线的插入入口。

**Split:** 自 RN-03 拆出（G-09，见「修订历史」）。

**Out of scope:** 行首 `---` 的输入转换（DEFER-RN-31）；在聚焦目标本身或其祖先上插入分割线（本卡不提供该项）；既有命令 `$insertMegaHrBlockSibling` 的落点（没有生产调用方，本卡不改，菜单动作自行完成插入）；移除查询后仍为 `text` 变体的触发块剩余文本恰为块首表格宏、图片源文本或 TODO / DONE 宏前缀（例如 `/分割▏{{[[table]]}}`、`/分割▏{{[[TODO]]}} x`）时 `RoamSyntaxPlugin` 的既有块首转换与选区移动，以及无论成功或被拒绝的菜单动作中查询拆分或移除导致剩余/合并文本节点恰为 `[[标题]]`（例如 `/分割▏[[标题]]`）、完整嵌入宏（例如 `/分割▏{{embed: [[指南]]}}`）、合并后的完整块引用（例如 `((abcdef` + 粗体 `/分割` + `ghijkl))` 合并为 `((abcdefghijkl))`）或移去查询后满足自动链接边界的 URL/邮箱（例如 `/Div▏https://example.com`，保留可见文字）时文档页 `CompletedPageReferencesPlugin`、`BlockEmbedPastePlugin`（`block-embed-paste.tsx:12,95`，目标解析成功后替换为嵌入节点并在选区仍在该文本时移动光标）、`BlockReferenceSyntaxPlugin`（`block-reference-syntax.tsx:80`，转换为 `mega-block-ref`）与 `AutoLinkPlugin`（`editor.tsx:280`、`packages/ui/node_modules/@lexical/link/src/LexicalAutoLinkExtension.ts:217,418`）的既有转换（五插件均不在本卡写集内，记为已接受的剩余风险，见「风险登记」）；后继是 TODO / 标题 / 引用变体块时的专门落点验证（RN-34-03 只覆盖普通文本块后继）；后继是旧的表格投影节点（`mega-outline-table`，只为读取旧正文保留）时的落点（旧正文形态，不单独验收）；聚焦视图中仍然可见的根级段落上的菜单与动作（根级段落加聚焦是少见的组合，不处理）；聚焦目标是分割线这类叶子块时菜单的表现（规则相同，只看触发块是不是聚焦目标的严格后代，不单独验收）；绕过菜单、对不提供该项的位置直接调用选择回调（用户不可达，不单独验收）。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 当前 `/` 表格动作删去查询后会移除变空的源块；表格创建的是带表格宏的大纲块，`selectStart()` 会下钻到首个后代 | `packages/ui/src/content/editor/plugins/quick-commands.tsx:200-203`；`packages/content/src/nodes/table-source.ts:12-19`；`packages/ui/node_modules/lexical/src/nodes/LexicalElementNode.ts:691-694` |
| 既有的插入分割线命令按选区查找大纲块，后继是大纲块时直接调用 `selectStart()`；它目前只有测试调用 | `packages/ui/src/content/editor/commands.ts:29-45`、`:246-262`；`packages/ui/src/content/editor/commands.test.ts:368` |
| 分割线节点已注册并被保存校验接受；块 ID 必须是 12 位合法 ID 且全文唯一 | `packages/content/src/nodes/nodes-core.ts:542`、`:685`；`packages/engine/src/services/docs/validation.ts:143-147`、`:187-195` |
| 文档页有两种聚焦来源：URL 的 `block` 与侧栏的 `focusOverride`，侧栏的值优先，合并成一个值传给聚焦插件；主视图与侧栏各挂一份聚焦插件（各自带 `data-mega-content="outliner"` 外层）与菜单，菜单只接收标签；两个视图共享同一正文状态并双向同步，焦点归属既有测试可参照 `editor-mirror.test.tsx:71-75,89-108` | `apps/web/app/[lang]/workspace/docs/components/doc-roam-shortcuts.tsx:116`、`:207`、`:214`；`apps/web/app/[lang]/workspace/docs/components/doc-writer.tsx:299-310`；`apps/web/app/[lang]/workspace/docs/[docId]/page.tsx:386`；`packages/ui/src/content/editor/plugins/quick-commands.tsx:147`；`packages/ui/src/content/editor/plugins/editor-mirror.tsx:57-62`、`:96-99`；`packages/ui/src/content/editor/plugins/editor-mirror.test.tsx:71-75`、`:89-108` |
| 聚焦插件找到目标时才在本实例外层的 outliner 元素上写入聚焦目标，并给目标、祖先、后代分别打标记，找不到时不启用聚焦；折叠按钮插件已经这样读取聚焦状态 | `packages/ui/src/content/editor/plugins/block-focus.tsx:33-38`、`:40-53`；`packages/ui/src/content/editor/plugins/block-collapse.tsx:24`、`:31` |
| 带标记的块保持显示，只有不带标记的块被隐藏，所以聚焦目标的祖先自身的一行仍然可见、可编辑 | `packages/ui/src/styles/mega-outliner.css:440-442` |
| 菜单按标签子串过滤；分割线的中文标签是「分割线」 | `packages/ui/src/content/editor/plugins/quick-commands.tsx:166-171`；`packages/i18n/src/locales/zh-CN.ts:1573` |
| 菜单目前只归一化触发文本所在的根级段落；根树混有段落时保存校验拒绝（RN-03 改为在其新增动作 [及本卡分割线动作] 执行时归一化根下的全部段落） | `packages/ui/src/content/editor/plugins/quick-commands.tsx:116-120`；`packages/engine/src/services/docs/validation.ts:268-272` |
| 现有阅读用例的分割线夹具使用不合法的块 ID；已有真实保存再读回的用例可参照 | `packages/ui/src/content/reader/reader.test.tsx:131-139`；`packages/engine/src/services/docs/docs.test.ts:109-112` |

**Acceptance criteria（门族判据规范，EX-06）:** 下列每条判据对应一个名称以其编号开头的具名用例；单独运行一条时，Vitest 加 `-t '<编号>'`，Playwright 经联调脚本透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`。验收以「Verification」中的整文件运行为准，任何一条不通过即整卡不达标。

- [ ] **RN-34-01** 只看分割线项在菜单中的位置（三个夹具逐一验证）：不传它的标签时不出现；旧标签对象只补分割线标签时接在既有六项之后；引用与分割线的标签都提供时紧接在引用项之后（其后允许追加）。〔`quick-commands.test.tsx`；3 项谓词〕
- [ ] **RN-34-02** 选择之后触发块保留，分割线紧接在它之后、与它同级（三个夹具逐一验证，分割线的标签为「分割线」）：正文为「已有文字 /分割」时，触发块的正文变为「已有文字 」（只移除查询，保留末尾的空格）；正文只有 `/分割`、没有子块时，触发块仍在（块 ID 不变，正文为空）；自身正文只有 `/分割`、其下有子块 C 时，分割线的前一个兄弟是触发块而不是 C，C 不变。三种情况下触发块的块 ID 与其余子树都不变。〔`quick-commands.test.tsx`；3 项谓词〕
- [ ] **RN-34-03** 后继是普通文本块时，选择后键入的一个字符出现在该后继块自身正文的开头（两个夹具逐一验证：后继带文字与子块；后继正文为空、首个子块被折叠隐藏）；同级序列为「触发块、分割线、原后继」，原后继原有的文字作为键入字符之后的后缀保持不变，且块 ID、子块与折叠状态都不变。〔`quick-commands.test.tsx`；4 项谓词〕
- [ ] **RN-34-04** 没有可以直接落入的后继时（五个夹具逐一验证：没有后继；后继是当前 `/` 表格创建的表格块、旧的叶子表格、代码块、另一条分割线），在分割线之后新建一个文本块，键入的字符出现在其中，且同级序列为「触发块、分割线、新建的文本块、原后继（如有）」、原后继及其后各兄弟块的序列化子树逐字段不变（5 夹具 × 2 断言）。〔`quick-commands.test.tsx`；10 项谓词〕
- [ ] **RN-34-05** 触发文本位于根级段落、根下另有其它段落时：动作后根下没有段落（全部按 RN-03 的归一化转为大纲块，先后顺序不变），分割线紧接在触发文本所在的那个块之后。〔`quick-commands.test.tsx`；2 项谓词〕
- [ ] **RN-34-06** 触发节点位于嵌套代码块内、或位于「外层 `mega-block`（普通大纲块） → 旧式表格（`mega-table-block`） → 单元格 → 查询文本」的嵌套表格单元格内时（不得将 `mega-table-block` 直接放在根下，以免 `owningMegaBlock()` 自然返回 `null` 放过遗漏表格边界的实现；两个夹具逐一验证，夹具的根下另有一个普通段落）调用同一动作（按 RN-03-07 方式在不带 `data-mega-content-preset="document"` 标记的普通 Lexical 编辑器或测试包装中调用，避免 RN-36 交付后菜单被抑制导致用例失效）：各块（含表格外层 `mega-block`）的文本内容与格式位、变体、块 ID，以及块的结构与先后顺序都与调用前相同（查询文字仍在原处，根下的段落没有被归一化），没有插入分割线。〔`quick-commands.test.tsx`；2 项谓词〕
- [ ] **RN-34-07** 在包有 `[data-mega-content="outliner"]` 外层的编辑器中加挂聚焦插件并聚焦到某个块：触发块就是聚焦目标、或是它的祖先时（两个夹具逐一验证），以空查询 `/` 打开菜单，菜单仍列出 TODO 项且其中没有分割线项（2 夹具 × 2 断言）。〔`quick-commands.test.tsx`；4 项谓词〕
- [ ] **RN-34-08** 同上（外层含 `[data-mega-content="outliner"]`）、触发块是聚焦目标的严格后代时，菜单中有分割线项；选择后分割线位于聚焦目标的子树内，随后键入的字符也位于聚焦目标的子树内。〔`quick-commands.test.tsx`；3 项谓词〕
- [ ] **RN-34-09** 同上（外层含 `[data-mega-content="outliner"]`）、聚焦插件拿到的 ID 在正文中找不到时按没有聚焦处理：菜单中有分割线项，且选择后在触发块之后插入分割线。〔`quick-commands.test.tsx`；2 项谓词〕
- [ ] **RN-34-10** 在一篇混合根正文上——根下依次为含 `/分割` 查询的既有大纲块 P，以及一个带格式正文的根级段落 Q（块首不是 Roam 源文本；模块顶层使用带原模块透传的 `vi.mock("@megaui/core", ...)` 桩替 `generateBlockId`——确保 `nodes-core.ts:30,31,138,703-711`（含经 `@megaui/content` 再导出至 `quick-commands.tsx:21` 的调用路径）均被拦截，初始化阶段透传原实现，编辑器初始化完成后为该桩注入按序领取的固定测试 ID 队列——按固定动作顺序依次领取 ID：① 先归一化根下段落 Q 为普通文本大纲块 [领取 ID #1]，② 再在 P 后插入新分割线 [领取 ID #2]，③ 按 RN-34-03 复用已归一化为普通文本大纲块的后继 Q 作为光标落点、不另建空块；本卡各测试跨包读取夹具统一使用 `readFileSync(new URL(..., import.meta.url), "utf8")`）——在 P 上选择分割线后，分别断言 3 项独立谓词：① 编辑器导出的 JSON 等于入库夹具 `packages/content/src/nodes/__fixtures__/divider-doc.json` (new)（手写期望正文，不由实现的输出生成：依次为保留原块 ID 且只少了查询文字的 P、新分割线 [ID #2]、以及已归一化为 `mega-block` [ID #1] 且带格式正文与顺序不变的 Q），② 夹具中全部 `blockId` 均满足 `isBlockId`，③ 夹具中全部 `blockId` 互不重复。〔`quick-commands.test.tsx`；3 项谓词〕
- [ ] **RN-34-11** 先以只含普通块的初始正文调用 `createDoc` 创建文档（与目标夹具不同，避免 `saveDoc` 漏写正文假阳性通过），再读取混合根夹具 `divider-doc.json`（经 `readFileSync(new URL(..., import.meta.url), "utf8")` 读取）通过 `validateDocBodyJson`（1 项），随后经 `saveDoc` 将该夹具保存至上述文档并通过独立的 `getDoc` 调用读回解析后与 `divider-doc.json` 深相等（1 项；覆盖大纲块触发分割线时对根下其它段落的归一化与真实保存持久化）。〔`docs.test.ts`；2 项谓词〕
- [ ] **RN-34-12** 阅读视图按该夹具（经 `readFileSync(new URL(..., import.meta.url), "utf8")` 读取）中的块 ID 找到对应的 `hr` 元素。〔`reader.test.tsx`；1 项谓词〕
- [ ] **RN-34-13** 页面同时有两种聚焦（正文为 A 之下有 B、B 之下有 C）：主视图以 URL 的 `block` 参数聚焦到 A，侧栏打开 B。在各自聚焦目标自身的行上（主视图的 A 行、侧栏的 B 行，逐一验证）以 `/` 打开菜单：菜单列出 TODO 项且其中没有分割线项（2 视图 × 2 断言）。〔`workspace-docs-roam.spec.ts`；4 项谓词〕
- [ ] **RN-34-14** 同一页面，在各自聚焦目标的后代行上（主视图的 B 行、侧栏的 C 行，2 视图 × 2 项独立断言逐一验证）选择分割线：新插入的分割线位于对应视图的聚焦子树内（1 项）且在视口/布局中实际可见（1 项）。〔`workspace-docs-roam.spec.ts`；4 项谓词〕
- [ ] **RN-34-15** 文档页在 en 与 zh-CN 两种界面（逐一验证），按词典中分割线标签的可访问名称选择该项：触发块之后出现一条分割线。〔`workspace-docs-roam.spec.ts`；2 项谓词〕
- [ ] **RN-34-16** 接 RN-34-14（主视图的 B 行与侧栏的 C 行逐一验证）：选择分割线后、**键入前**分别断言 `document.activeElement` 位于发起操作视图的 `contenteditable` 元素内（参照 `editor-mirror.test.tsx:71-75,89-108`，1 项）以及 DOM `Selection.anchorNode` 位于该视图的 `contenteditable` 元素内（由本卡 E2E 新增验证，1 项）；随后键入唯一字符，分别断言该字符在文档模型中**恰好出现一次**（1 项）、字符所在的块是新分割线的直接后继（1 项）、该后继行在发起操作视图的聚焦子树内实际可见（1 项）、以及另一视图中原先光标所在的行未被插入该字符（在侧栏 C 行场景中，主视图里同时可见的该字符仅为同一节点的双向镜像同步，1 项；2 视图 × 6 断言）。〔`workspace-docs-roam.spec.ts`；12 项谓词〕
- [ ] `Docs and compatibility impact` 所列文件均已更新，并在「实施证据汇总」逐文件登记路径与核对结果（ER-06 同卡强制门，不计入 AC 上限）。

**Verification:**

- [ ] `pnpm vitest run packages/ui/src/content/editor/plugins/quick-commands.test.tsx --reporter=verbose`：用例 RN-34-01 等 10 个（01、02、03、04、05、06、07、08、09、10） 全部出现、通过且未被跳过
- [ ] `CI=true DATABASE_URL="$RN_PG_URL" pnpm vitest run packages/engine/src/services/docs/docs.test.ts --reporter=verbose`：用例 RN-34-11 全部出现、通过且未被跳过
- [ ] `pnpm vitest run packages/ui/src/content/reader/reader.test.tsx --reporter=verbose`：用例 RN-34-12 全部出现、通过且未被跳过
- [ ] `bash scripts/e2e-live-stack.sh apps/web/tests/e2e/workspace-docs-roam.spec.ts`（E2E 门）：用例 RN-34-13、RN-34-14、RN-34-15、RN-34-16 及整文件既有用例全部出现、通过且未被跳过

**Dependencies:** RN-40（前一张卡；消费：分割线随折叠与聚焦隐藏（否则插入的分割线会显示在聚焦子树之外））；RN-03（消费：可选标签的传参方式、触发位置限定与根下全部段落的归一化）；RN-45（消费：E2E 门的运行脚本 `scripts/e2e-live-stack.sh`）

**Deliverables:** N/A

**Implementation write set:** `packages/ui/src/content/editor/plugins/quick-commands.tsx`、`apps/web/app/[lang]/workspace/docs/components/doc-roam-shortcuts.tsx`、`packages/ui/src/content/editor/plugins/quick-commands.test.tsx`、`packages/engine/src/services/docs/docs.test.ts`、`packages/ui/src/content/reader/reader.test.tsx`、`packages/content/src/nodes/__fixtures__/divider-doc.json` (new)、`apps/web/tests/e2e/workspace-docs-roam.spec.ts`、`apps/web/tests/e2e/catalog/workspace-docs-roam.md`、`apps/web/tests/e2e/TEST-CATALOG.md`、`docs/implementation/document-page-features.md`、`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-roam.md`、`apps/web/tests/e2e/TEST-CATALOG.md`

**Rollback mode:** `revert`

**Migration and rollback:** N/A：无 schema 迁移

**Security and privacy:** 继承 GC-07、GC-11

**Performance budget:** 继承 GC-10

**Estimated scope:** M（落点 2 个：`packages/ui/src/content/editor/plugins/`、`apps/web/app/[lang]/workspace/docs/components/`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-01`

**C/D coverage from:** `RN-23`（版本化的 C 与 D 继承自唯一发布点 RN-23；本卡按模板 G-12 megaui 成员推送变体推送 megaui `main`，推送门是本卡自己的 D 项，推送的 SHA 与 `quality` run 登记在「实施证据汇总」，REL-01 引用该登记）

**Granularity:** `type=implementation; axis=分割线的插入入口; recovery=revert 本卡提交；已保存的分割线仍是合法正文; complete=yes; self-contained=yes; AC=61/8@EX-06; VER=4/8; landing=2; prod-files=2; scope=M; deps=RN-40、RN-03、RN-45; writeset=序列化于 RN-40; release=REL-01 plan child; split-from=RN-03; exception=EX-06`

### Task RN-35: 代码块内的按键行为

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`（2026-11-29 06:02:30 UTC 本地 Verification 四条整文件命令全部通过、0 跳过。前态 `pending` / 空）

**Description:** 在可编辑的 `document` 实例中，让 Enter、Tab、Shift+Tab、Mod+Enter、Backspace 这五个按键在代码块内按代码编辑的语义工作，并作用于代码块本身而不是外层大纲块或聚焦根：Enter 在光标处换行，连续换行也不退出代码块；Tab 在光标处插入两个空格，Shift+Tab 减少当前行的缩进（同时支持普通文本节点内的前导空格 / 字面 `'\t'`，以及 Lexical 原始文本导入生成的独立 `TabNode` [须直接 `remove()` 该节点而非调用对其受限的 `setTextContent()` / `spliceText()`]）；Mod+Enter 在代码块之后新建一个同级文本块并把光标放进去；空代码块上的 Backspace 移除它并把光标放到相邻的可见可编辑行，有内容的代码块在块首按 Backspace 不变（修改共享 `block-structure.tsx` 避免 `isAtBlockStart` 跳过外层 TODO 状态宏误清外层 TODO 的防线须按 `document` preset 门控，不改变 `comment`/`chat` 的既有行为）。每次按键只生效一次，Tab 与 Shift+Tab 不让浏览器移走焦点。本卡所说的空代码块，指归一化之后没有任何子节点的代码块；只含空格或换行的代码块，以及只含图片这类非文本节点的代码块（它的文本长度也是 0）都不算空，Backspace 不会移除它们。块首与空代码块的处理只针对折叠选区的 Backspace，前向删除（Delete）、带选区的删除与行内的删除保持 Lexical 的既有结果。`comment` 与 `chat` preset 不启用。唯一行为轴：代码块内的按键。

**Split:** 自 RN-04 拆出（G-09，见「修订历史」）。

**Out of scope:** `comment` 与 `chat` preset 中代码块的按键（保持现状）；编辑态语法高亮（DEFER-RN-10）；代码块与相邻块的合并；不经按键、由浏览器 `beforeinput` 直接送达的分段与删除（主要来自移动端输入法，包括 Chromium Android 把后向删除交给浏览器、iOS 对非折叠输入范围直接删除两条原生分支；这些路径保持 Lexical 的既有行为，本卡不处理也未验证）；只读的 `document` 实例中是否挂载本卡的处理（只读编辑器只处理点击与复制，按键不会派发命令，用户不可达）；带缩进属性（`indent` 大于 0）的代码块上的块首 Backspace（代码节点声明不可缩进，这样的正文只能来自外部写入；此时 Lexical 把按键改派为减少缩进的命令，代码节点的缩进值保持不变，本卡的处理不执行）；代码块内含图片这类非文本节点时，Enter、Tab、Shift+Tab 之后这些节点是否原样保留（编辑器没有把图片放进代码块的入口，本卡只保证 Backspace 不因文本长度为 0 而移除这样的代码块）；代码块内候选菜单（`/` 等）已经打开时的按键（菜单以更高的优先级消费 Enter，这是本卡之前就有的行为；RN-36 在代码块内抑制菜单之后才由本卡的处理接手，该交互在 RN-36 验收）。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| Tab、Enter、Backspace 由块结构插件处理，选区向上查找时会越过代码节点找到外层大纲块；现有 Tab 用例直接派发命令 | `packages/ui/src/content/editor/plugins/block-structure.tsx:67-121`；`packages/ui/src/content/editor/commands.ts:29-45`；`packages/ui/src/content/editor/plugins/block-structure.test.tsx:74` |
| 聚焦根上的 Enter 另有处理器，代码块直接位于聚焦根之下时它可能先取得 Enter；该处理器由文档页作为子节点挂入，不在编辑器组件内 | `packages/ui/src/content/editor/plugins/block-focus.tsx:75-89`；`apps/web/app/[lang]/workspace/docs/components/doc-roam-shortcuts.tsx:207` |
| Lexical 代码节点在结构起点退格时把自己替换为普通段落 | `packages/ui/node_modules/@lexical/code-core/src/CodeNode.ts:394-400`；`packages/ui/node_modules/lexical/src/LexicalSelection.ts:2319-2330` |
| 图片节点的文本表示是它的 `alt`，保存校验接受图片节点，所以只含一张空 `alt` 图片的代码块文本长度为 0 而并不空；空文本节点会在归一化时被移除 | `packages/content/src/nodes/image-node.ts:49`；`packages/engine/src/services/docs/validation.ts:216-218`；`packages/ui/node_modules/lexical/src/LexicalNormalization.ts:60-63` |
| Lexical 退出代码节点的条件是：折叠选区是代码元素的末偏移，且最后两个子节点都是 `LineBreakNode`；文本节点里的换行字符不满足这个条件；行内换行按光标所在的偏移拆分文本 | `packages/ui/node_modules/@lexical/code-core/src/CodeNode.ts:317-331`、`:366-371`、`:501-526` |
| Delete 键以前向参数派发删除字符命令，Backspace 以后向参数派发同一个命令；有两条原生删除分支不派发这个命令（iOS 对非折叠的输入范围直接删除，Chromium Android 在一定条件下把后向删除交给浏览器）；只读编辑器只处理点击与复制事件 | `packages/ui/node_modules/@lexical/rich-text/src/index.ts:1769`、`:1789`；`packages/ui/node_modules/lexical/src/LexicalEvents.ts:1339-1345`、`:1361-1373`、`:2539-2544` |
| 代码节点声明不可缩进，减少缩进的命令对它不起作用；选区在带缩进的块的块首时，Backspace 的按键处理改派减少缩进的命令；`/` 菜单以最高优先级消费 Enter | `packages/ui/node_modules/@lexical/code-core/src/CodeNode.ts:390-392`；`packages/ui/node_modules/@lexical/utils/src/index.ts:916-919`；`packages/ui/node_modules/@lexical/rich-text/src/index.ts:671-680`、`:1750-1754`；`packages/ui/src/content/editor/plugins/quick-commands.tsx:248-262` |
| 折叠选区的删除先由模型处理结构边界（换行节点直接移除）；普通文本的字符边界要靠浏览器的 `Selection.modify` 测量，组件测试环境没有它时这类删除不生效 | `packages/ui/node_modules/lexical/src/LexicalSelection.ts:1890-1895`、`:2514-2529`；`packages/ui/package.json:36` |
| Lexical 派发 Tab、Enter、Backspace 的按键命令时都不替处理器调用 `preventDefault()` | `packages/ui/node_modules/lexical/src/LexicalEvents.ts:2095-2105`、`:2120-2135`、`:2168-2176`、`:2186` |
| 既有的普通拆分会截断光标所在的文本节点，把后半段移入新块；既有的合并以 `selectEnd()` 收尾，它会下钻到最后一个后代（`selectStart()` 同样下钻到首个后代），而被折叠的子块只是不显示 | `packages/ui/src/content/editor/commands.ts:175-183`、`:144`；`packages/ui/node_modules/lexical/src/nodes/LexicalElementNode.ts:691-698`；`packages/ui/src/styles/mega-outliner.css:435-437` |
| 三个 preset 都注册了代码块，共用的块结构插件不区分 preset；聊天的 Mod+Enter 用于发送 | `packages/ui/src/content/editor/preset.ts:50-52`、`:62-69`（两份节点表）；`:74`、`:88`、`:102`（`document`、`comment`、`chat` 各自绑定的节点表）；`packages/content/src/nodes/nodes-core.ts:682`；`packages/ui/src/content/editor/editor.tsx:139-152`、`:282` |

**Acceptance criteria（门族判据规范，EX-07）:** 下列每条判据对应一个名称以其编号开头的具名用例；单独运行一条时，Vitest 加 `-t '<编号>'`，Playwright 经联调脚本透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`。验收以「Verification」中的整文件运行为准，任何一条不通过即整卡不达标。

- [x] **RN-35-01** 代码为「abcd」、光标在「ab」与「cd」之间时按 Enter 再键入「X」（两个夹具逐一验证：代码块在普通位置；加挂聚焦插件且代码块直接位于聚焦根之下）：代码块（块 ID 不变）的文本恰为「ab」、换行、「Xcd」，且外层没有块被拆分也没有新增的块（2 夹具 × 2 断言）。〔`code-block.test.tsx` (new)；4 项谓词〕
- [x] **RN-35-02** 代码块的最后两个子节点都是 `LineBreakNode`、折叠选区是代码元素的末偏移（Lexical 退出代码节点的条件）时，按 Enter 再键入「x」：代码块的文本恰为原文本后接一个换行与「x」（块 ID 不变），且没有新建段落或大纲块。〔`code-block.test.tsx`；2 项谓词〕
- [x] **RN-35-03** 代码块嵌套在一个普通块之下，该普通块有可供缩进的前一个兄弟块：在代码行内按 Tab 再键入「X」，原光标处多出两个空格与「X」。〔`code-block.test.tsx`；1 项谓词〕
- [x] **RN-35-04** 光标位于第二行的「ab」与「cd」之间，按 Shift+Tab 再键入「X」（五个夹具逐一验证，该行的前导空白分别为：① 两个以上空格、② 一个空格、③ 普通 `TextNode` 内一个前导字面 `'\t'` 制表符、④ 独立 Lexical `TabNode` [`$createTabNode()` 紧接 `TextNode("abcd")`，覆盖原始文本导入形态及 `LexicalTabNode.ts:96` 修改约束]、⑤ 没有前导空白）：前导空白分别减少两个空格、该空格、该字面 `'\t'`、移除该 `TabNode`、不变，该行其余部分均变为「abXcd」（光标仍在原来的两个字符之间），前一行与代码块的块 ID 不变。〔`code-block.test.tsx`；5 项谓词〕
- [x] **RN-35-05** 光标位于代码行中间时按 Mod+Enter 再键入一个字符（两个夹具逐一验证：没有聚焦；加挂聚焦插件且聚焦目标是代码块的祖先块）：紧接代码块之后多出一个同级文本块（`mega-block`，块 ID 是合法 12 位且全文唯一）且该字符是它的全部正文，同时代码块的块 ID、语言与全文及原有兄弟块都不变（2 夹具 × 2 断言）。〔`code-block.test.tsx`；4 项谓词〕
- [x] **RN-35-06** 折叠选区位于空代码块（归一化后没有任何子节点）内按 Backspace 再键入一个字符（四个夹具逐一验证，每夹具分别断言移除/替换结果与字符落点）：① 前一个兄弟块是带有被折叠子块的普通大纲块时：空代码块被移除（1 项），且随后键入的字符出现在前一个块自身正文的末尾、不进入其折叠子块（1 项）；② 空代码块是某父块的首个子块（其前只有父块自身非空正文，无前一个兄弟块）时：空代码块被移除（1 项），且字符出现在该父块自身正文的末尾（1 项）；③ 根级无前一个可编辑块、后一个兄弟块是自身正文为空且首个子节点是嵌套块的普通大纲块时：空代码块被移除（1 项），且字符出现在后一个块自身的行内、不进入其嵌套子块（1 项）；④ 前后都没有可编辑块（正文为「分割线、空代码块、分割线」）时：代码块原位置换成一个空文本块且两侧分割线保留（1 项）、新块 ID 满足 `isBlockId` 且唯一（1 项）、且随后键入的字符出现在该新块中（1 项）。〔`code-block.test.tsx`；9 项谓词〕
- [x] **RN-35-07** 有子节点的代码块在块首按 Backspace 不被移除、不变段落，也不改写外层块（四个夹具 × 2 项独立断言 = 8 项：在实际挂载的 `document` 编辑器中，先断言加载后的序列化树与输入夹具深相等 [1 项]，再派发 Backspace 并断言按键后的整树序列化 JSON 与按键前深相等 [1 项]——四个夹具为：置于 TODO 父块状态宏之后紧接的 `abc` 代码块 [覆盖 `block-structure.tsx:36-52`（含 `:47`）与 `:101-121`（TODO 清除在 `:110-112`）跳过状态宏误清外层 TODO 的生产分支]、只含一个空格的代码块、只含一个换行的代码块、只含一张 `alt` 为空的图片的代码块，外层 TODO 状态宏、代码块 ID、文本与图片节点及其地址均与按键前逐字段相等）。〔`code-block.test.tsx`；8 项谓词〕
- [x] **RN-35-08** 在真实文档页中，一次按键只生效一次（三个场景逐一验证，每场景 2 项断言）：代码为「abcd」、光标在「ab」与「cd」之间按一次 Enter 再键入「X」，代码文本恰为「ab」、换行、「Xcd」且页面上没有多出新的块；在代码块内按一次 Mod+Enter 再键入一个字符，代码块之后恰好多出一个块且该字符是它的全部正文、原代码文本不变；正文行「abc」之后是空代码块，光标在其中按一次 Backspace 再键入「X」，代码块消失且前一行变为「abcX」。〔`workspace-docs-code-block.spec.ts`；6 项谓词〕
- [x] **RN-35-09** 在真实文档页中（编辑器之前有一个可聚焦控件），Tab 与 Shift+Tab 之后焦点仍在代码块内（三个场景逐一验证，按键后立即键入「X」）：按 Tab，该代码行在原光标处多出两个空格与「X」；光标所在行为「  ab|cd」（两个前导空格）时按 Shift+Tab，该行变为「abXcd」；所在行没有前导空白时按 Shift+Tab，「X」出现在原光标处，正文没有其它变化。〔`workspace-docs-code-block.spec.ts`；3 项谓词〕
- [x] **RN-35-10** 在真实文档页中，本卡不接管的删除保持浏览器里的默认结果，代码块不被移除（五个场景逐一验证）：代码为「abc」时光标在块首按 Delete 得「bc」；光标在「b」之后按 Backspace 得「ac」；选中「ab」按 Backspace 得「c」；光标在第二行的行首按 Backspace 只删除前一个换行；正文行「abc」之后是空代码块，光标在空代码块内按 Delete，代码块仍在，前一行仍为「abc」。〔`workspace-docs-code-block.spec.ts`；5 项谓词〕
- [x] **RN-35-11** 实际挂载含代码块的 `chat` preset：Mod+Enter 只触发一次发送，且不新建块。〔`editor.test.tsx`；2 项谓词〕
- [x] **RN-35-12** 本卡的处理没有挂到 `comment` 与 `chat`（2 个 preset × 3 个按键 [Enter、Tab、空代码块 Backspace] × 2 项比较 [完整序列化正文 + 选区位置]）：通过带原模块透传的 `vi.mock("@megaui/core", ...)` 桩替 `generateBlockId` 在录制与回放中返回同一合法 12 位固定测试块 ID 序列，实际挂载含代码块的夹具并分别验证三个按键——其中**两个 preset 的 Backspace 夹具均固定为「TODO 父块的状态宏后紧接空代码块」**（使 `$getSelectedMegaBlock()` 非空并实际命中 `block-structure.tsx:36-52`（含 `:47`）与 `:101-121`（TODO 清除在 `:110-112`）跳过状态宏清除 TODO 的分支，从而直接检出 `document` 门控遗漏），结果等于改动生产代码之前基于本卡开工基线录制并内联入库（内联于 `editor.test.tsx`，录制所基于的开工基线 SHA 登记到「实施证据汇总」，不另增录制提交）的期望值——正文按序列化内容比较，选区按所在块的块 ID、块内的节点路径以及锚点与焦点的偏移比较，不比较 Lexical 运行时生成的节点键。〔`editor.test.tsx`；12 项谓词〕
- [x] **RN-35-13** 实际挂载 `document` 编辑器、折叠选区在普通大纲块内（不在代码块内）时，代码按键的处理不介入（Tab、Enter、块首 Backspace 三个按键逐一验证）：Tab 把该块缩进到前一个兄弟块之下，Enter 把该块拆成两个同级块，块首 Backspace 把该块并入前一个块。〔`block-structure.test.tsx`；3 项谓词〕
- [x] **RN-35-14** 接 RN-35-03（在嵌套代码块内按 Tab 后）：外层普通块的父块与兄弟顺序不变（未因 Tab 被缩进）。〔`code-block.test.tsx`；1 项谓词〕
- [x] `Docs and compatibility impact` 所列文件均已更新，并在「实施证据汇总」逐文件登记路径与核对结果（ER-06 同卡强制门，不计入 AC 上限）。

**Verification:**

- [x] `pnpm vitest run packages/ui/src/content/editor/plugins/code-block.test.tsx --reporter=verbose` (new)：用例 RN-35-01 等 8 个（01、02、03、04、05、06、07、14） 全部出现、通过且未被跳过
- [x] `bash scripts/e2e-live-stack.sh apps/web/tests/e2e/workspace-docs-code-block.spec.ts`（E2E 门）：用例 RN-35-08、RN-35-09、RN-35-10 及整文件既有用例（RN-40-*）全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/ui/src/content/editor/editor.test.tsx --reporter=verbose`：用例 RN-35-11、RN-35-12 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/ui/src/content/editor/plugins/block-structure.test.tsx --reporter=verbose`：用例 RN-35-13 全部出现、通过且未被跳过

**Dependencies:** RN-34（前一张卡；只为串行化共写的计划与索引文件，不消费其产物）；RN-40（消费：`workspace-docs-code-block` spec 及其代码块夹具）；RN-45（消费：E2E 门的运行脚本 `scripts/e2e-live-stack.sh`）

**Deliverables:** N/A

**Implementation write set:** `packages/ui/src/content/editor/plugins/code-block.tsx` (new)、`packages/ui/src/content/editor/plugins/block-structure.tsx`、`packages/ui/src/content/editor/plugins/block-focus.tsx`、`packages/ui/src/content/editor/editor.tsx`、`packages/ui/src/content/editor/plugins/code-block.test.tsx` (new)、`packages/ui/src/content/editor/plugins/block-structure.test.tsx`、`packages/ui/src/content/editor/editor.test.tsx`、`apps/web/tests/e2e/workspace-docs-code-block.spec.ts`、`apps/web/tests/e2e/catalog/workspace-docs-code-block.md`、`apps/web/tests/e2e/TEST-CATALOG.md`、`docs/implementation/document-page-features.md`、`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-code-block.md`、`apps/web/tests/e2e/TEST-CATALOG.md`

**Rollback mode:** `revert`（仅在 RN-26 交付之前；RN-26 自交付起只前滚，本卡自那时起不整卡撤回，见「里程碑验收与回滚」M1）

**Migration and rollback:** N/A：无 schema 迁移

**Security and privacy:** 继承 GC-07、GC-11

**Performance budget:** 继承 GC-10

**Estimated scope:** M（落点 2 个：`packages/ui/src/content/editor/plugins/`、`packages/ui/src/content/editor/`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-01`

**C/D coverage from:** `RN-23`（版本化的 C 与 D 继承自唯一发布点 RN-23；本卡按模板 G-12 megaui 成员推送变体推送 megaui `main`，推送门是本卡自己的 D 项，推送的 SHA 与 `quality` run 登记在「实施证据汇总」，REL-01 引用该登记）

**Granularity:** `type=implementation; axis=代码块内的按键; recovery=RN-26 交付之前 revert 本卡提交；RN-26 交付之后本卡创建的 code-block.tsx 及其挂载随 RN-26 保留，不整卡撤回，确需关闭本卡的用户功能时按「里程碑验收与回滚」M1 以前向提交处理; complete=yes; self-contained=yes; AC=65/8@EX-07; VER=4/8; landing=2; prod-files=4; scope=M; deps=RN-34、RN-40、RN-45; writeset=序列化于 RN-34; release=REL-01 plan child; split-from=RN-04; exception=EX-07`

### Task RN-26: 代码内的字面量不被自动转换

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`（2026-11-30 04:49:30 UTC 本地 Verification 六条整文件命令全部通过、0 跳过。前态 `pending` / 空）

**Description:** 在可编辑的 `document` 实例中，代码块内的文本以及已带行内代码格式位的文本不被自动转换改写（受保护的是这两类内容，一篇正文可以只有后者；唯一已接受的格式叠加例外是跨标记链接内的行内代码，沿用 RN-02 登记在「风险登记」的 Lexical 既有行为）：页面引用、块引用、嵌入、图片语法、Roam 宏、行内格式标记、行首前缀与自动链接都保持为文本；向代码内粘贴时一律按纯文本处理，包括选中一段代码后粘贴 URL，以及剪贴板**无文件、无 `text/plain`、仅有同命名空间 Lexical 富文本载荷或 `text/html`** 时仍须消费粘贴事件并作无副作用空操作（不导入富节点或格式、不删除已选中的代码文本）。「是否位于代码块内」由 `plugins/code-block.tsx` 中的一个共享函数给出（包内使用：该文件的这个函数不经编辑器入口转出，不是公开导出）：它从传入的节点自身开始向根查找 `mega-code-block`（空代码块指归一化后没有任何子节点的代码块，选区直接落在代码块元素上，只查祖先会漏掉它）。行内代码格式位由各调用方另行判断；会跨节点改写的转换须逐节点检查代码上下文——自动链接检查参与匹配的每一个文本节点，行首前缀检查包含被消费前缀字符的每一个文本节点（不含前缀之后的正文节点，故 RN-26-14 中 `#` 后带行内代码格式位的 `x = 1` 照常转为 `h1`），嵌入的异步写回须在写回时重新检查节点当前的格式位与位置。光标位于代码里（代码块内，或带行内代码格式位的文本内及紧随其后）按空格只是键入空格，不触发行首前缀转换；消费普通块的行首前缀时只移除前缀字符，其余行内内容的文字与格式位不变（该共享改进落在 `commands.ts`、对三个 preset 均生效并已登记于「接口兼容」）；空格前缀的代码上下文豁免由 `editor.tsx` 通过包内未导出 React context（复用 RN-25 内部机制，不向公开导出的 `BlockStructurePlugin` 新增公开 props、也不经 `commands.ts` 增加公开导出）显式门控给 `document` preset，不改变 `comment` 与 `chat` preset 的既有空格前缀代码上下文行为。本卡在 `code-block.test.tsx` 中的用例都在实际挂载的 `document` 编辑器里执行，并挂上文档页使用的各转换插件（页面引用转换、块引用语法、嵌入粘贴、图片）。旧标签引用的归一化不再删除带行内代码格式位或位于代码块内的前置文本末尾的 `#`（同时保护 `spliceText` 截字分支如 `C#` 与整节点 `remove()` 分支如单字符 `#`）：这个函数由编辑器的三个 preset 与阅读组件共用，这样编辑器与阅读视图显示的是同一份文本。唯一行为轴：代码内的自动转换豁免。

**Split:** 自 RN-04 拆出（G-09，见「修订历史」）。

**Out of scope:** 候选菜单在代码块内的弹出与交互式标签（RN-36）；编号前缀 `1.` 的代码上下文判断（RN-41）；向代码块粘贴图片文件（DEFER-RN-32）；跨标记链接内部的行内代码被外层行内格式转换叠加格式位的已接受例外（沿用 RN-02 与「风险登记」中登记的 Lexical `MarkdownShortcuts` 既有行为，不在本卡覆盖范围）；浏览器经 `beforeinput`（`insertFromPaste`）以 `InputEvent` 派发的粘贴（Lexical 的默认处理器对这种载荷不插入任何内容，是所有块的既有行为，不会改写代码）；`comment` 与 `chat` preset 的代码上下文豁免（已由 `editor.tsx` 内部 context 门控保持现状，不在本卡单独设对照用例；其中 `1.` 前缀在 RN-41-03 验证；旧标签归一化与行首前缀剥离保留其余行内格式位两项共享改进除外，见 Description 与「接口兼容」）；真实页面上「保存后在新页面重新打开」的端到端往返——联调栈的 Web 启用协作，已有房间状态与空房间引导是两条路径，重新打开页面不能单独证明编辑器采用了本次读取到的正文；重新打开已保存正文时的保护由 RN-26-01、RN-26-16 在实际挂载的编辑器中验证，真实页面上验证的是保存请求（RN-26-03）；点击行内代码后立即粘贴、Lexical 选区尚未跟上时粘贴内容的格式位（选区滞后只对代码块验证，RN-26-07）。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 页面引用转换对每个文本节点生效（包括加载时），要求文本节点恰为完整语法，不判断代码上下文 | `packages/ui/src/content/editor/plugins/completed-page-references.tsx:20-26`、`:61-69` |
| 上一稳定版 `v0.44.0` 的同一转换同样没有代码上下文判断，其保存路径把转换后的正文写回 | `libra show v0.44.0:packages/ui/src/content/editor/plugins/completed-page-references.tsx` 第 61–69 行、`libra show 'v0.44.0:apps/web/app/[lang]/workspace/docs/components/doc-writer.tsx'` 第 212 行（2026-11-27 核对） |
| 块引用的输入路径同时判断代码块与行内代码（对文本节点调用 `getParents()`），粘贴路径没有判断；粘贴处理会先同步 DOM 选区；块 ID 必须是 12 位合法 ID | `packages/ui/src/content/editor/plugins/block-reference-syntax.tsx:10`、`:57-79`、`:80-89`；`packages/core/src/block-id.ts:2-4`；`packages/ui/src/content/editor/plugins/block-reference-syntax.test.tsx:89` |
| 嵌入粘贴沿选区找到外层大纲块，在该块内或其后插入嵌入节点；键入或加载的嵌入宏在发起解析前检查代码上下文，解析是异步的，写回时只核对节点键与文本，不复核格式位与所在位置 | `packages/ui/src/content/editor/plugins/block-embed-paste.tsx:53-73`、`:109-133`；`:85-86`、`:97-105` |
| 图片语法粘贴同样按选区取外层大纲块，随后同步在该块追加图片节点；只有图片文件粘贴才走异步上传（本卡不处理） | `packages/ui/src/content/editor/plugins/images.tsx:59-66`、`:94-109` |
| Roam 语法转换处理块首文本节点（图片语法、表格宏、TODO / DONE 宏），不判断行内代码格式位 | `packages/ui/src/content/editor/plugins/roam-syntax.tsx:13-46` |
| 空格前缀处理器按选区向上找到外层大纲块，拼接它的全部直接文本子节点后匹配；匹配时改写块变体，并移除、重建这些文本节点（格式位丢失） | `packages/ui/src/content/editor/plugins/block-structure.tsx:167-180`；`packages/ui/src/content/editor/commands.ts:29-45`、`:53-60`、`:75-92`、`:325-344` |
| 空文本节点会被 Lexical 归一化移除，没有任何子节点的空代码块的选区直接锚定在代码块元素上；`getParents()` 不含节点自身 | `packages/ui/node_modules/lexical/src/LexicalNormalization.ts:60-63`；`packages/ui/node_modules/lexical/src/nodes/LexicalElementNode.ts:691-694`；`packages/ui/node_modules/lexical/src/LexicalNode.ts:1448-1456`；`packages/ui/src/content/editor/commands.ts:228-231` |
| 默认粘贴按 Lexical 富文本、HTML、纯文本的顺序导入；`paste` 事件携带 `ClipboardEvent`，`beforeinput` 的 `insertFromPaste` 以 `InputEvent` 派发同一条命令，默认处理器对后者阻止默认行为且不读取剪贴板 | `node_modules/.pnpm/@lexical+clipboard@0.53.0_typescript@6.0.3/node_modules/@lexical/clipboard/src/clipboard.ts:156-159`；`packages/ui/node_modules/lexical/src/LexicalEvents.ts:1572-1575`；`packages/ui/node_modules/@lexical/rich-text/src/index.ts:554-566` |
| Lexical 递归导出子节点：代码块的文本改变时，包含它的外层块的序列化内容随之改变 | `packages/ui/node_modules/lexical/src/LexicalEditorState.ts:102-110` |
| 文档 preset 挂载了 URL 与邮箱两个自动链接匹配器；自动链接从触发转换的文本节点起继续收集其后的简单文本兄弟，拼接后匹配，可以把多个节点包进同一个链接；已有的自动链接还会把紧随其后、能续成合法地址的文本节点并入自己 | `packages/ui/src/content/editor/editor.tsx:51`、`:280`；`packages/ui/src/content/editor/document-links.test.tsx:22-38`；`packages/ui/node_modules/@lexical/link/src/LexicalAutoLinkExtension.ts:583-599`、`:307-345`、`:637-657`、`:539-549` |
| 链接插件在三个 preset 都挂载：粘贴事件是带剪贴板数据的 `ClipboardEvent`、选区非折叠、剪贴板文本通过 `validateUrl`，并且选区内的节点没有元素节点或非简单文本节点时，它才派发 `TOGGLE_LINK_COMMAND` 并消费事件；带行内代码格式位的普通文本节点仍算「简单文本」；编辑器入口以 `export *` 转出 `commands.ts` 的全部导出，所以共享函数不放在 `commands.ts` | `packages/ui/src/content/editor/editor.tsx:53-57`、`:279`；`packages/ui/node_modules/@lexical/link/src/LexicalLinkExtension.ts:109-146`；`packages/ui/node_modules/lexical/src/nodes/LexicalTextNode.ts:584-587`；`packages/ui/src/content/editor/index.ts:15` |
| 旧标签引用的归一化会删除前一个文本节点末尾的 `#`，不看该节点的格式位与所在的块；它在节点变换与变更监听（含初始化）两个入口运行，编辑器的三个 preset 与阅读组件都挂载；保存校验接受代码块内的引用节点 | `packages/ui/src/content/tag-references.tsx:14-22`、`:28-45`；`packages/ui/src/content/editor/editor.tsx:269`；`packages/ui/src/content/reader/reader-core.tsx:447`；`packages/ui/src/content/tag-references.test.tsx:34-59`；`packages/engine/src/services/docs/validation.ts:157-164`、`:204-206` |
| 自动保存把编辑器正文写回服务端 | `packages/ui/src/content/editor/editor.tsx:72-82`、`:88-91`；`apps/web/app/[lang]/workspace/docs/components/doc-writer.tsx:210-214`、`:248-257` |
| 协作启用时，已有房间状态与空房间引导是两条初始化路径，编辑器不一定采用本次读取到的正文；现有的「保存后重开」E2E 在协作地址被烘入构建时整条跳过；鉴权失败时页面先把当时的编辑器快照存为草稿，本地重新挂载优先使用草稿，快照若早于正文载入就是空的，所以联调栈上无法稳定地让新页面从读取到的正文初始化编辑器 | `packages/ui/src/content/editor/editor.tsx:240-241`；`apps/web/tests/e2e/workspace-docs-edit.spec.ts:14-30`、`:86-93`；`apps/web/app/[lang]/workspace/docs/components/doc-writer.tsx:179-186`、`:288` |

**Acceptance criteria（门族判据规范，EX-08）:** 下列每条判据对应一个名称以其编号开头的具名用例；单独运行一条时，Vitest 加 `-t '<编号>'`，Playwright 经联调脚本透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`。验收以「Verification」中的整文件运行为准，任何一条不通过即整卡不达标。

- [x] **RN-26-01** 以含代码块的已保存正文挂载 `document` 编辑器（即重新打开）、页面引用转换插件与自动保存回调，代码块内的独立文本节点恰为 `[[标题]]`；再在另一个指定块 ID 的块中键入一段唯一标记文字（不改动该代码节点，但必定调度一次保存），经过一个自动保存防抖周期后卸载：保存回调收到的**每一份**正文与编辑器正文中，该代码节点的类型、文本与格式位都与初始正文相等且正文没有页面引用节点，同时卸载前**至少有一份**保存回调的正文在该指定块 ID 下包含本次键入的唯一标记文字（证明该次编辑确已进入自动保存）。〔`code-block.test.tsx`；2 项谓词〕
- [x] **RN-26-02** 内容相同的普通块转换为页面引用节点（正向对照）。〔`code-block.test.tsx`；1 项谓词〕
- [x] **RN-26-03** 真实文档页中打开含上述代码块的正文，在另一个块键入一段唯一的标记文字：页面发出的含该标记的保存请求中，该代码节点的类型、文本与格式位都与初始夹具中同一块 ID 下的节点相等；页面上该代码块仍显示原文。〔`workspace-docs-code-block.spec.ts`；2 项谓词〕
- [x] **RN-26-04** 代码块内出现下列任何一种源文本时都保持为代码原文——导出的正文里该代码块只有这段文字（格式位为 0），没有新增其它类型的节点（10 个独立输入逐一断言）：① 键入 `((abcdefghijkl))`；② 键入嵌入宏 `{{embed: ((abcdefghijkl))}}`；③ 键入图片语法；④–⑧ 分别键入 `**x**`、`__x__`、`^^x^^`、`~~x~~` 与反引号包裹的 `x`（5 种行内格式）；⑨ 文本为 URL；⑩ 文本为邮箱地址。〔`code-block.test.tsx`；10 项谓词〕
- [x] **RN-26-05** 带行内代码格式位的文本恰为下列任何一种源文本时，转换稳定后该节点的文本与格式位不变，没有生成其它节点，所在块的变体与状态不变（逐一断言）：位于块首的图片语法、表格宏、DONE 宏；`((abcdefghijkl))`；嵌入宏；URL；邮箱地址。〔`code-block.test.tsx`；7 项谓词〕
- [x] **RN-26-06** 向位于普通大纲块（`mega-block`）之下的**嵌套代码块**粘贴（不得用根级代码块，以确保 `$getSelectedMegaBlock()` 非空从而覆盖外层块误插图片或嵌入的已知缺陷），逐一断言 6 个子情形：①–④ 剪贴板同时带三种内容各不相同的表示（同命名空间 Lexical 富文本载荷、以及 `text/html` 与 `text/plain`），`text/plain` 分别是块引用语法、嵌入宏、图片语法、带空白与换行的普通文字：与粘贴前的整篇正文相比，只有该嵌套代码块的文本在光标处多出一次 `text/plain` 的原文（空白与换行原样保留），其余部分（含外层大纲块）逐字段相等，没有新增其它类型的节点（4 项）；⑤ 构造 `cancelable: true` 的 `ClipboardEvent`，剪贴板无文件、无 `text/plain`、**仅有 `text/html`（无 Lexical 载荷）**：分别断言 `PASTE_COMMAND` 返回 `true`（1 项）、`event.defaultPrevented === true`（1 项，防止浏览器执行原生默认粘贴）且整篇正文 JSON 与粘贴前逐字段相等、未导入任何富节点或格式（1 项）；⑥ 构造 `cancelable: true` 的 `ClipboardEvent`，剪贴板无文件、无 `text/plain`、**仅有同命名空间 Lexical 载荷（无 `text/html`）**：分别断言 `PASTE_COMMAND` 返回 `true`（1 项）、`event.defaultPrevented === true`（1 项）且整篇正文 JSON 与粘贴前逐字段相等、未导入任何富节点或格式（1 项）。〔`code-block.test.tsx`；10 项谓词〕
- [x] **RN-26-07** 粘贴的落点以 DOM 光标为准（两个方向 × 2 断言，逐一断言）：点击空代码块（没有任何子节点）后立即粘贴 `((abcdefghijkl))`、Lexical 选区还停在原来的普通块时，原文进入代码块且普通块不变、正文没有引用节点；点击普通块后立即粘贴同样的内容、Lexical 选区还停在代码块时，普通块里生成块引用节点且代码块不变。〔`code-block.test.tsx`；4 项谓词〕
- [x] **RN-26-08** 折叠光标位于已带行内代码格式位的文本中粘贴（6 个子情形逐一断言）：①–④ 剪贴板都带 RN-26-06 那三种表示，`text/plain` 分别是块引用语法、嵌入宏、图片语法或普通文字：结果是带行内代码格式位的 `text/plain` 原文，只出现一次，不生成其它节点（4 项）；⑤ 构造 `cancelable: true` 的 `ClipboardEvent`，剪贴板无文件、无 `text/plain`、**仅有 `text/html`（无 Lexical 载荷）**：分别断言 `PASTE_COMMAND` 返回 `true`（1 项）、`event.defaultPrevented === true`（1 项）且整篇正文 JSON 与粘贴前逐字段相等（1 项）；⑥ 构造 `cancelable: true` 的 `ClipboardEvent`，剪贴板无文件、无 `text/plain`、**仅有同命名空间 Lexical 载荷（无 `text/html`）**：分别断言 `PASTE_COMMAND` 返回 `true`（1 项）、`event.defaultPrevented === true`（1 项）且整篇正文 JSON 与粘贴前逐字段相等（1 项）。〔`code-block.test.tsx`；10 项谓词〕
- [x] **RN-26-09** 选中代码里的一部分后粘贴（6 个夹具逐一断言）：①–② 代码块文本 `abc` 中选中 `b`、带行内代码格式位的文本 `abc` 中选中 `b`，剪贴板含合法 URL 的 `text/plain` 与 `text/html`：只有 `b` 被 URL 原文替换，`a` 与 `c` 保留（行内代码格式位保留），正文没有链接节点（2 项）；③–④ 代码块文本 `abc` 中选中 `b`，分别构造 `cancelable: true` 的 `ClipboardEvent` 携带**仅有 `text/html`（无 `text/plain`/Lexical）**与**仅有同命名空间 Lexical 载荷（无 `text/plain`/`text/html`）**两组载荷：每组分别断言 `PASTE_COMMAND` 返回 `true`（1 项）、`event.defaultPrevented === true`（1 项）且选中的 `b` 不丢失、整篇正文 JSON 与粘贴前逐字段相等（1 项；2 × 3 = 6 项）；⑤–⑥ 带行内代码格式位的文本 `abc` 中选中 `b`，同样分别使用上述两组 `cancelable: true` 的单 MIME 富文本载荷：每组分别断言 `PASTE_COMMAND` 返回 `true`（1 项）、`event.defaultPrevented === true`（1 项）且选中的 `b` 不丢失、整篇正文 JSON 与格式位与粘贴前逐字段相等（1 项；2 × 3 = 6 项）。〔`document-links.test.tsx`；14 项谓词〕
- [x] **RN-26-10** 三个夹具逐一断言。普通文本 `https://` 紧邻带行内代码格式位的 `example.com`，以及两者格式对调的次序：转换稳定后导出的正文中，两个节点的文本与格式位都与夹具相等，二者的父节点都不是链接节点。先让普通文本 `https://example.co` 生成自动链接，再在其后插入带行内代码格式位的 `.uk`（两次更新）：链接的地址仍是 `https://example.co`，`.uk` 的父节点不是链接，文本与格式位不变。〔`document-links.test.tsx`；3 项谓词〕
- [x] **RN-26-11** 正向对照，五个子情形逐一断言：① 普通文本中独立的 URL 生成链接节点（1 项）；② 独立的邮箱地址生成链接节点（1 项）；③ 普通文本 `https://example.com` 紧跟带行内代码格式位的文本（空格加 `x`）时，URL 仍生成链接，其后的代码节点不在链接内，文本与格式位不变（1 项）；④ 普通文本 `abc` 中选中 `b` 后粘贴合法的 URL，正文仍是 `abc`，只有 `b` 位于指向该 URL 的链接内（选区粘贴加链接的既有功能不受影响，1 项）；⑤ 跨非代码富文本节点的自动链接——普通文本 `https://`（格式位 `0`）紧接粗体文本 `example.com`（格式位 `1`）：转换稳定后生成同一个地址为 `https://example.com` 的 `AutoLinkNode`（1 项），且其两个子文本节点的格式位分别保持 `0`（1 项）与 `1`（1 项，防止实现粗暴禁止一切跨节点自动链接）。〔`document-links.test.tsx`；7 项谓词〕
- [x] **RN-26-12** 嵌入宏的解析尚未返回时这段文本变成了代码（两个夹具逐一断言：给它加上行内代码格式位；把它移入代码块）：解析成功返回后它仍是原文，正文没有嵌入节点。〔`block-embed-paste.test.tsx`；2 项谓词〕
- [x] **RN-26-13** 真实文档页中，下列情形按空格都只是键入空格——块（或外层块）的变体与其余正文不变，空格出现在光标处，原有每个字符的格式位不变（逐一断言）：外层块正文为 `#`、光标在它的嵌套代码块内；块首是带行内代码格式位的 `#`、光标在其后；块首是普通文本 `# ` 后接行内代码 `ab`、光标在 `a` 与 `b` 之间；块首是相邻的 `#`、`#`、`#` 三个字符，只有中间一个带行内代码格式位，光标在第三个之后。〔`workspace-docs-code-block.spec.ts`；4 项谓词〕
- [x] **RN-26-14** `document` 实例中，普通块的正文为普通文本 `# `（`#` 加一个空格）紧跟带行内代码格式位的 `x = 1`，用例显式以 `anchor = 普通文本节点 "# "、offset = 2` 设置折叠选区（避免 Lexical 把跨节点边界选区归一化到后继行内代码节点的 offset 0）后按空格：空格按键事件被前缀处理器消费（不再额外插入第二个空格），块的变体变为 `h1`，`#` 被移除且普通文本节点按 `commands.ts:319`（`pendingSpace=true`）恰为单个空格 `" "`，导出的正文中其后的行内代码文字（`x = 1`）与格式位都不变。〔`block-structure.test.tsx`；3 项谓词〕
- [x] **RN-26-15** 前置文本节点紧邻一个旧标签引用，覆盖两条生产分支（`tag-references.tsx:17`：`C#` 走 `spliceText` 截字分支；单字符 `#` 走 `remove()` 删除整节点分支）× 两个代码上下文（带行内代码格式位；位于代码块内、格式位为 0）× 两个引用节点类（编辑器与阅读组件）× 三项独立断言（① 归一化后该前置文本节点仍在且文本与格式位不变；② 后继标签引用升级为行内前缀形式 `tagPrefix`；③ 将导出正文重新载入后正文 JSON 与重载前逐字段相等）逐一断言（2 × 2 × 2 × 3）。〔`tag-references.test.tsx`；24 项谓词〕
- [x] **RN-26-16** 已保存的正文没有代码块，一个普通块里带行内代码格式位的文本恰为 `[[标题]]`：以 RN-26-01 的方式挂载，在另一个指定块 ID 的块中键入一段唯一标记文字并经过一个自动保存防抖周期后卸载——保存回调收到的**每一份**正文与编辑器正文中，该行内代码节点的类型、文本与格式位都与初始正文相等且没有页面引用节点，同时卸载前**至少有一份**保存回调的正文在该指定块 ID 下包含本次键入的唯一标记文字。〔`code-block.test.tsx`；2 项谓词〕
- [x] **RN-26-17** 普通文本以 `#` 结尾并紧邻旧标签引用时，仍按原规则删除该 `#` 并升级标签（正向对照）。〔`tag-references.test.tsx`；1 项谓词〕
- [x] `Docs and compatibility impact` 所列文件均已更新，并在「实施证据汇总」逐文件登记路径与核对结果（ER-06 同卡强制门，不计入 AC 上限）。

**Verification:**

- [x] `pnpm vitest run packages/ui/src/content/editor/plugins/code-block.test.tsx --reporter=verbose`：用例 RN-26-01 等 8 个（01、02、04、05、06、07、08、16） 全部出现、通过且未被跳过
- [x] `bash scripts/e2e-live-stack.sh apps/web/tests/e2e/workspace-docs-code-block.spec.ts`（E2E 门）：用例 RN-26-03、RN-26-13 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/ui/src/content/editor/document-links.test.tsx --reporter=verbose`：用例 RN-26-09、RN-26-10、RN-26-11 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/ui/src/content/editor/plugins/block-embed-paste.test.tsx --reporter=verbose`：用例 RN-26-12 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/ui/src/content/editor/plugins/block-structure.test.tsx --reporter=verbose`：用例 RN-26-14 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/ui/src/content/tag-references.test.tsx --reporter=verbose`：用例 RN-26-15、RN-26-17 全部出现、通过且未被跳过

**Dependencies:** RN-35（前一张卡；消费：`code-block.tsx` 插件与 `code-block.test.tsx`）；RN-02（消费：`inline-format.tsx` 的转换入口及其代码块负例（粗体一例））；RN-40（消费：`workspace-docs-code-block` spec 及其代码块夹具）；RN-45（消费：E2E 门的运行脚本 `scripts/e2e-live-stack.sh`）

**Deliverables:** N/A

**Implementation write set:** `packages/ui/src/content/editor/plugins/completed-page-references.tsx`、`packages/ui/src/content/editor/plugins/block-reference-syntax.tsx`、`packages/ui/src/content/editor/plugins/block-embed-paste.tsx`、`packages/ui/src/content/editor/plugins/images.tsx`、`packages/ui/src/content/editor/plugins/roam-syntax.tsx`、`packages/ui/src/content/editor/plugins/inline-format.tsx`、`packages/ui/src/content/editor/plugins/code-block.tsx`、`packages/ui/src/content/editor/plugins/block-structure.tsx`、`packages/ui/src/content/editor/commands.ts`、`packages/ui/src/content/editor/editor.tsx`、`packages/ui/src/content/tag-references.tsx`、`packages/ui/src/content/editor/plugins/code-block.test.tsx`、`packages/ui/src/content/editor/plugins/block-embed-paste.test.tsx`、`packages/ui/src/content/editor/plugins/block-structure.test.tsx`、`packages/ui/src/content/editor/document-links.test.tsx`、`packages/ui/src/content/tag-references.test.tsx`、`apps/web/tests/e2e/workspace-docs-code-block.spec.ts`、`apps/web/tests/e2e/catalog/workspace-docs-code-block.md`、`apps/web/tests/e2e/TEST-CATALOG.md`、`docs/implementation/document-page-features.md`、`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-code-block.md`、`apps/web/tests/e2e/TEST-CATALOG.md`（不向 `BlockStructurePlugin` 新增公开 props，也不经 `commands.ts` 新增公开导出；旧标签归一化与普通块行首前缀剥离保留其余行内格式位两项共享改进计入 RN-23 兼容审计）

**Rollback mode:** `forward-only`

**Migration and rollback:** N/A：无 schema 迁移。恢复说明：本卡自交付（提交推送到 megaui `main`）起只前滚，不以库中是否已经保存过受保护内容为条件。受保护的已存内容有两类——代码块内的文本，以及带行内代码格式位的文本；一篇正文可以只有后者（例如普通块里带行内代码格式位的 `[[标题]]`），是否保存过无法可靠证明。不含这些保护的可写构建——撤掉本卡的构建，或本计划版本之前的构建（包括上一稳定版 `v0.44.0`）——重新打开这样的正文时会把它转换并经自动保存写回，保留数据库中的数据并不能阻止这一点；所以也不支持把可写的 Web 切换到这样的构建。「本卡的依赖」指：RN-35 创建的 `code-block.tsx` 及其在 `editor.tsx` 中的挂载、RN-02 创建的 `inline-format.tsx`，以及这两张卡依赖的 RN-25、RN-40；自本卡交付起它们随本卡保留，不整卡撤回。确需关闭其中某张卡的用户功能时，先以规范性修订改写那张卡的功能验收，再以前向提交关闭，本卡的保护代码与全部用例保留。RN-04 不含本卡的任何保护代码，其后的代码卡均不消费 RN-04 的代码或运行时产物（纯文档卡 RN-46 仅引用 RN-04 止损说明，关闭代码块入口时保留 RN-46 文档），撤回代码块入口就是撤回 RN-04（做法见 RN-04 的恢复说明）。任何恢复之后、部署之前，在恢复后的树上重跑本卡的全部用例；其中 RN-26-01 与 RN-26-16 分别重新打开「含代码块」与「仅含行内代码」的已保存正文，经历一个自动保存周期后核对节点类型、原文与格式位。不通过的构建不得部署：先停止写入（只读），再前滚修复。

**Security and privacy:** 继承 GC-07、GC-11

**Performance budget:** 继承 GC-10

**Estimated scope:** M（落点 3 个：`packages/ui/src/content/editor/plugins/`、`packages/ui/src/content/editor/`、`packages/ui/src/content/`；11 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-01`

**C/D coverage from:** `RN-23`（版本化的 C 与 D 继承自唯一发布点 RN-23；本卡按模板 G-12 megaui 成员推送变体推送 megaui `main`，推送门是本卡自己的 D 项，推送的 SHA 与 `quality` run 登记在「实施证据汇总」，REL-01 引用该登记）

**Granularity:** `type=implementation; axis=代码内的自动转换豁免; recovery=自交付起只前滚，不得 revert 本卡，也不得把可写的 Web 切换到不含本卡保护的构建（含本计划版本之前的构建）；本卡的依赖（RN-35 的 code-block.tsx 及其挂载、RN-02 的 inline-format.tsx，以及 RN-25、RN-40）自本卡交付起不整卡撤回，确需关闭其用户功能时先修订那张卡的功能验收再前向关闭；恢复后的树须通过本卡全部用例（含 RN-26-01、RN-26-16 两个重开用例）才可部署; complete=yes; self-contained=yes; AC=106/8@EX-08; VER=6/8; landing=3; prod-files=11; scope=M; deps=RN-35、RN-02、RN-40、RN-45; writeset=序列化于 RN-35; release=REL-01 plan child; split-from=RN-04; exception=EX-08`

### Task RN-36: 代码块内不弹出候选菜单

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`（2026-11-30 09:59:57 UTC）

**Description:** 在可编辑的 `document` 实例中，光标位于代码块内时，页面引用（含标签、Issue、CL、用户）、块引用、嵌入与快捷命令四个候选菜单不触发，也不为代码里的文字发起查询；菜单已打开时把光标移入代码块会立即关闭菜单（非组合输入时），并丢弃此前查询的结果——之后回到普通块发起新的查询时，旧候选不再出现，也不能被选中。抑制只在 `document` 预设的编辑器实例中生效：四个插件读取本编辑器实例上已有的预设标记（`MegaContentEditor` 写在编辑器容器上的 `data-mega-content-preset`），不新增属性、参数或导出，公开接口不变。文档的两条挂载路径（文档页把插件作为子节点挂入、共享编辑器的可选属性）都在 `document` 实例之内，各有接线用例；不在这样的实例里挂载插件的旧调用方（没有该标记）行为不变。本卡在代码块内的抑制用例都在实际挂载的 `document` 编辑器（`MegaContentEditor`）中执行。抑制只针对代码块，普通块内的菜单照常弹出。`comment` 与 `chat` 已配置的菜单（页面引用、块引用）不受影响，在代码块内保持现有行为。唯一行为轴：代码块内的候选菜单抑制。

**Split:** 自 RN-04 拆出（G-09，见「修订历史」）。

**Out of scope:** `comment` 与 `chat` preset 的菜单（保持现状）；带行内代码格式位的文本中的菜单触发；其它触发条件的调整；输入法组合尚未结束时把选区移入代码块——Lexical 在组合期间不执行默认的关闭，菜单在组合结束后的下一次更新才按本卡的规则关闭，本卡不为这一瞬间另设处理；旧查询的响应恰好在光标停留代码块期间返回、或晚于新查询 B 已经返回之后才返回这两种时序不单独验证（旧查询 A 保持未决、移入代码块再返回普通块触发 B 且在 B 仍未决期间释放 A 的滞后回写时序已在 `RN-36-02` 子流程 ③ 覆盖验证）。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 页面引用菜单同时处理 `[[`、`#标签`、`#数字`、`!数字` 与 `@用户` | `packages/ui/src/content/editor/plugins/wikilinks.tsx:52-55`、`:205-246` |
| 块引用与嵌入菜单按触发文本匹配并异步查询；三个异步菜单的候选都保存在插件自己的状态里：块引用与嵌入在查询为空字符串时立即清空候选，后继查询非空且尚未返回时旧候选一直保留 | `packages/ui/src/content/editor/plugins/block-refs.tsx:50-51`、`:53-74`、`:138-150`；`packages/ui/src/content/editor/plugins/embeds.tsx:59-60`、`:62-83`、`:142-154`；`packages/ui/src/content/editor/plugins/wikilinks.tsx:64-66`、`:68-91` |
| 快捷命令菜单：`247-288` 行注册 Enter 与方向键，`312-325` 行匹配触发文本；Lexical 的候选菜单插件在选区不满足条件时不再调用触发函数，并且只在非组合输入时关闭菜单（组合输入期间不关闭），插件里的查询状态因此保持原值 | `packages/ui/src/content/editor/plugins/quick-commands.tsx:62`、`:247-288`、`:312-325`；`packages/ui/node_modules/@lexical/react/src/LexicalTypeaheadMenuPlugin.tsx:241-245`、`:252-262` |
| 文档页把四个菜单作为子节点挂入 `document` 编辑器，块引用的查询由它发往搜索接口，嵌入的查询同时查标题索引与块搜索；共享编辑器通过可选属性挂载其中三个，对三个 preset 都可用；编辑器容器上已有预设标记；页面引用、块引用、嵌入三个插件的现有测试直接挂在普通 Lexical 编辑器里，不经过 `MegaContentEditor` | `apps/web/app/[lang]/workspace/docs/components/doc-roam-shortcuts.tsx:132-135`、`:153-154`、`:214`、`:217-219`；`packages/ui/src/content/editor/editor.tsx:197-212`、`:255-260`、`:285-287`；`packages/ui/src/content/editor/plugins/wikilinks.test.tsx:28-40`；`packages/ui/src/content/editor/plugins/block-refs.test.tsx:28`；`packages/ui/src/content/editor/plugins/embeds.test.tsx:30` |
| `comment` 与 `chat` preset 注册了页面引用与块引用节点，没有注册嵌入节点；选中嵌入候选会创建嵌入节点 | `packages/ui/src/content/editor/preset.ts:61-69`；`packages/ui/src/content/editor/editor.tsx:208`；`packages/ui/src/content/editor/plugins/embeds.tsx:87-94` |

**Acceptance criteria（门族判据规范，EX-15）:** 下列每条判据对应一个名称以其编号开头的具名用例；单独运行一条时，Vitest 加 `-t '<编号>'`，Playwright 经联调脚本透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`。验收以「Verification」中的整文件运行为准，任何一条不通过即整卡不达标。

- [x] **RN-36-01** 在挂有四个菜单的 `document` 编辑器中（页面引用 `wikilinks`、块引用 `blockRefs`、嵌入 `embeds` 经共享编辑器的三个独立可选属性挂载，三者各自的 `search` 均替换为可记录调用的桩——覆盖 7 种异步触发，其中 `[[`/`#文字`/`#数字`/`!数字`/`@文字` 由 `wikilinks.search` 记录、`((` 由 `blockRefs.search` 记录、`{{` 由 `embeds.search` 记录——快捷命令作为子节点挂入），对八种触发逐一断言——`[[`、`#` 加文字、`#` 加数字、`!` 加数字、`@` 加文字、`((` 加查询词、`{{` 加查询词、`/`：先在普通块键入，8 种触发均弹出菜单（8 项），且 7 种异步触发各自调用了对应的 `search` 桩（7 项）；清空记录后在代码块内逐键键入同样的内容，分别断言：① 按块 ID 核对代码块文本恰好增加了本次键入的完整触发串及查询词（证明输入确已落入目标代码块且未被吞掉，8 项）；② 8 种触发均不弹出菜单（8 项）；③ 7 种异步触发在整段输入期间对应 `search` 桩的调用次数均为零（7 项；8 + 7 + 8 + 8 + 7）。〔`editor.test.tsx`；38 项谓词〕
- [x] **RN-36-02** 四个菜单逐一断言（非组合输入）：① 在普通块触发并让菜单列出候选 A，把光标移入空代码块（没有任何子节点）：分别断言 4 个菜单均立即消失（回归守卫）、紧接着按 ↓ 不被菜单截获（其中快捷命令菜单的 ↓ 按键拦截为缺陷复现，其余为回归守卫）、以及按 Enter 不被菜单截获（回归守卫；4 菜单 × 3 断言 = 12 项）；② 对三个异步菜单（页面引用、块引用、嵌入），使用**三个互不干扰的独立夹具**，均直接从空代码块把光标移到普通块中**预置的完整 B 查询末尾**（不逐键重输空触发，以防空查询绕过作废逻辑），并确认 B 的 `search` 桩已被发起且保持 pending：**子流程 ①（已缓存旧候选 A 的 pending 窗口）**A 在移入代码块前已返回，在 B 的等待窗口内断言菜单不渲染 A 的任何候选（高亮项与选项集合均不含 A），随后按 Enter 断言正文中不出现 A 对应的节点（页面引用菜单允许选中并插入「创建 B」项，3 × 2 = 6 项）；**子流程 ②（释放 B 后选中）**在第二份独立夹具中 pending 期间不按任何键，释放 B 的响应后断言菜单只列出 B 的结果、选中后正文中只有 B 对应的节点（3 × 2 = 6 项）；**子流程 ③（未决旧请求 A 的滞后回写）**在第三份独立夹具中，在普通块触发 A 时保持 A 的 `search` 桩**仍处于 pending**，将光标移入空代码块再直接移到普通块预置完整 B 查询末尾（B 保持 pending），在 B 未决期间释放旧请求 A 的响应，断言菜单不渲染 A 的任何候选（1 项）且按 Enter 后正文中不出现 A 对应的节点（1 项；3 × 2 = 6 项；快捷命令菜单没有异步查询，只核对 ①）。〔`editor.test.tsx`；30 项谓词〕
- [x] **RN-36-03** `comment` 与 `chat` 两个 preset、页面引用与块引用两个菜单（4 个组合 × 2 断言，逐一断言）：以已知候选配置菜单，光标位于代码块内键入触发文本与查询，菜单列出该候选，且选中后导出的正文等于本卡改动生产代码之前基于开工基线录制并内联入库的期望值（录制所基于的开工基线 SHA 登记到「实施证据汇总」，不另增录制提交）。〔`editor.test.tsx`；8 项谓词〕
- [x] **RN-36-04** 旧调用形式：不经 `MegaContentEditor`、直接在普通 Lexical 编辑器里挂载四个菜单插件（没有预设标记，也不传任何新属性），在含文本的代码块内键入各自的触发文本：四种菜单都照常打开（逐一断言）。〔`wikilinks.test.tsx`；4 项谓词〕
- [x] **RN-36-05** 真实文档页上四个菜单逐一断言：在普通块输入**之前**即挂载同一个网络请求监听器，先在普通块内键入触发文本（`[[`、`((` 加已知查询词、`{{` 加已知查询词、`/`），断言 4 个菜单均弹出（4 项），且同一监听器确已观测到 `((` 与 `{{` 两条路径分别发往块搜索接口的请求（证明监听器路径匹配有效，2 项）；待普通块网络请求静默后清零监听器，**以代码块内首次按键为起点记录整段输入窗口内发往块/嵌入搜索接口的全部请求**，在同一文档的代码块内逐键键入触发文本加另一个查询词，分别断言：① 按代码块自身序列化 `blockId` 从保存请求正文 JSON 核对代码块文本恰好增加了本次键入的完整触发串及查询词（页面点击/定位通过外层大纲块 `data-block-id` 与 RN-40 叶子块标记完成，因 RN-40-01 规定代码块 DOM 不带 `data-block-id`，4 项，证明键入确已进入代码块且未被吞掉）；② 4 个菜单均不出现（4 项）；③ 对 `((` 与 `{{` 两条路径在整个输入窗口内发往搜索接口的请求数均为零——覆盖任意前缀如 `q=x`、`q=xy` 与完整词 `q=xyz`（2 项；`[[` 走客户端缓存的 `docs/title-index`，其零 `search` 桩调用已在 RN-36-01 验证）。另在代码块内键入孤立的 `/` 后按一次 Enter：代码块内新增一个换行且 `/` 仍在代码中（1 项），外层块变体、直属行内内容与其它子节点不变、整块唯一变化是代码块内新增一个换行（1 项，菜单没有打开也没有消费 Enter）。〔`workspace-docs-code-block.spec.ts`；18 项谓词〕
- [x] `Docs and compatibility impact` 所列文件均已更新，并在「实施证据汇总」逐文件登记路径与核对结果（ER-06 同卡强制门，不计入 AC 上限）。

**Verification:**

- [x] `pnpm vitest run packages/ui/src/content/editor/editor.test.tsx --reporter=verbose`：用例 RN-36-01、RN-36-02、RN-36-03 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/ui/src/content/editor/plugins/wikilinks.test.tsx --reporter=verbose`：用例 RN-36-04 全部出现、通过且未被跳过
- [x] `bash scripts/e2e-live-stack.sh apps/web/tests/e2e/workspace-docs-code-block.spec.ts`（E2E 门）：用例 RN-36-05 全部出现、通过且未被跳过

**Dependencies:** RN-26（前一张卡；消费：`plugins/code-block.tsx` 中从节点自身开始向根查找代码块的共享函数）；RN-35（消费：代码块内按 Enter 换行的行为，RN-36-05 依赖它）；RN-40（消费：`workspace-docs-code-block` spec 及其代码块夹具）；RN-45（消费：E2E 门的运行脚本 `scripts/e2e-live-stack.sh`）

**Deliverables:** N/A

**Implementation write set:** `packages/ui/src/content/editor/plugins/wikilinks.tsx`、`packages/ui/src/content/editor/plugins/block-refs.tsx`、`packages/ui/src/content/editor/plugins/embeds.tsx`、`packages/ui/src/content/editor/plugins/quick-commands.tsx`、`packages/ui/src/content/editor/plugins/wikilinks.test.tsx`、`packages/ui/src/content/editor/editor.test.tsx`、`apps/web/tests/e2e/workspace-docs-code-block.spec.ts`、`apps/web/tests/e2e/catalog/workspace-docs-code-block.md`、`apps/web/tests/e2e/TEST-CATALOG.md`、`docs/implementation/document-page-features.md`、`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-code-block.md`、`apps/web/tests/e2e/TEST-CATALOG.md`

**Rollback mode:** `revert`

**Migration and rollback:** N/A：无 schema 迁移

**Security and privacy:** 继承 GC-07、GC-11

**Performance budget:** 继承 GC-10

**Estimated scope:** M（落点 1 个：`packages/ui/src/content/editor/plugins/`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-01`

**C/D coverage from:** `RN-23`（版本化的 C 与 D 继承自唯一发布点 RN-23；本卡按模板 G-12 megaui 成员推送变体推送 megaui `main`，推送门是本卡自己的 D 项，推送的 SHA 与 `quality` run 登记在「实施证据汇总」，REL-01 引用该登记）

**Granularity:** `type=implementation; axis=代码块内的候选菜单抑制; recovery=revert 本卡提交; complete=yes; self-contained=yes; AC=98/8@EX-15; VER=3/8; landing=1; prod-files=4; scope=M; deps=RN-26、RN-35、RN-40、RN-45; writeset=序列化于 RN-26; release=REL-01 plan child; split-from=RN-04; exception=EX-15`

### Task RN-04: `/` 菜单：插入代码块

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`（2026-11-30 10:27:54 UTC）

**Description:** 在文档页的 `/` 菜单中增加「代码块」（复用词典已有的 `slashMenu.code`）：在触发块之后插入一个新的、空的（归一化后没有任何子节点）、不带语言的代码块（在 `quick-commands.tsx` 内直接构造不带语言的空 `MegaCodeBlockNode` 并将选区锚定于该代码块元素，不依赖 `commands.ts:223-233` 中 `$insertMegaCodeBlockSibling` 默认语言 `rust` 及追加空文本节点的行为，无需改动 `commands.ts`）；触发块即使只剩空正文也保留，块 ID 不变。不转换已有块。动作只在触发文本属于大纲块自身的正文或根级段落时执行，并沿用 RN-03 的归一化：执行时把根下的全部段落归一化为大纲块，不论触发文本在段落里还是在已有的大纲块里。当前视图有聚焦目标时（URL 的 `block` 或侧栏的 `focusOverride`，与 RN-34 的分割线项同一规则：读取本编辑器实例上聚焦插件已生效的聚焦状态，菜单不新增参数），只有触发块是聚焦目标的严格后代时菜单才提供该项；触发块是聚焦目标本身或它的祖先时，新代码块会落到可见子树之外，菜单不提供——用户的路径到此为止，本卡不另外承诺动作层的拒绝。聚焦 ID 在正文中找不到时按没有聚焦处理（聚焦插件此时显示全文）；代码块不会成为聚焦目标（分割线 DOM 带 `data-block-id`，直接聚焦分割线时的表现沿用 RN-40 / RN-34 已声明的边界，不在本卡单独验收）。代码块的显示、按键与字面量保护已由 RN-40、RN-35、RN-26、RN-36 先行交付。保存与阅读两条判据读取同一份手写的期望正文（入库夹具）；菜单动作的导出结果须与它深相等。撤回入口的方式是撤回本卡整卡的产品改动（见 Migration and rollback）：本卡不含 RN-26 的任何保护代码，其后的代码卡均不消费本卡的代码或运行时产物（纯文档卡 RN-46 仅在文档中引用本卡止损说明，关闭代码块入口时保留 RN-46 文档）；撤回后已保存的代码块与行内代码是否仍受保护，由 RN-26 自己的重开用例（RN-26-01、RN-26-16）验证，本卡不重复。唯一行为轴：代码块的插入入口。

**Split:** 拆出 RN-26、RN-35、RN-36、RN-40（G-09，见「修订历史」）。

**Out of scope:** 把已有块转换为代码块、行首三个反引号的输入转换、语言选择与编辑态高亮（DEFER-RN-10）；在聚焦目标本身或其祖先上插入代码块（菜单不提供该项；绕过菜单直接调用动作时的行为不作承诺）；旧式表格（`mega-table-block`）单元格内菜单是否弹出（与 RN-03 相同，本卡只保证动作层不改动）；未触发的根级段落在归一化后若块首恰为完整的 Roam 源文本，会按块首语法转换的既有规则处理——表格宏与图片源文本变成对应组件，选区可能随之移动；块首的 TODO / DONE 宏只设置状态并去掉该前缀（与 RN-03 相同，本卡不抑制）；同理，移除查询文字后仍为 `text` 变体的触发块剩余文本恰为块首表格宏或图片源文本（例如 `/code▏{{[[table]]}}`）时由 `roam-syntax.tsx` 按既有规则转换，且无论成功或被拒绝的菜单动作中查询拆分或移除导致剩余/合并文本节点恰为 `[[标题]]`（例如 `/code▏[[标题]]`）、完整嵌入宏（例如 `/code▏{{embed: [[指南]]}}`）、合并后的完整块引用（例如 `((abcdef` + 粗体 `/code` + `ghijkl))` 合并为 `((abcdefghijkl))`）或新满足自动链接边界的 URL/邮箱（例如 `/code▏https://example.com`，保留可见文字）时文档页 `CompletedPageReferencesPlugin`、`BlockEmbedPastePlugin`、`BlockReferenceSyntaxPlugin` 与 `AutoLinkPlugin` 按既有规则转换（本卡不抑制，见「风险登记」；代码块内由 RN-26 保护，不会转换）；拒绝执行时，菜单已经把查询所在的文本节点拆开，不可合并的文本节点会保持为相邻的几段（内容与格式不变，本卡不还原）；触发块的后继是旧正文中的表格投影节点（`mega-outline-table`）的情形不单独验证；聚焦视图中仍然可见的根级段落（聚焦只隐藏大纲块）上菜单可能仍显示该项，选择后代码块可能落在聚焦子树之外。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 插入代码块的命令按选区查找大纲块并在其后插入兄弟节点，无参时默认语言为 `rust`；目前只有测试调用 | `packages/ui/src/content/editor/commands.ts:29-45`、`:223-233`；`packages/ui/src/content/editor/commands.test.ts:338` |
| 菜单支持根级段落的触发；现有的块查找遇到已有的大纲块就直接返回，不处理根下其它段落（RN-03 起动作执行时归一化根下的全部段落）；保存校验逐个检查根的子节点 | `packages/ui/src/content/editor/plugins/quick-commands.tsx:112-125`；`packages/ui/src/content/editor/plugins/quick-commands.test.tsx:64`；`packages/engine/src/services/docs/validation.ts:264-272` |
| 叶子块之下的大纲子块会被不变量移除，所以本卡不做转换 | `packages/content/src/nodes/nodes-core.ts:728-733` |
| 标签类型是公开导出，过滤时对标签调用小写转换 | `packages/ui/src/content/editor/index.ts:42`；`packages/ui/src/content/editor/plugins/quick-commands.tsx:25-33`、`:154-171` |
| 词典已有代码块标签（位于 `slashMenu.code`，独立于 `quickCommands` 组）；文档页当前传入 `t.workspace.docEdit.quickCommands`，本卡在 `doc-roam-shortcuts.tsx` 中将 `slashMenu.code` 合入传给插件的标签对象 | `packages/i18n/src/locales/en.ts:1484-1492`、`:1562-1574`、`packages/i18n/src/locales/zh-CN.ts:1562-1574`（`workspace.docEdit.slashMenu`，`code` 在 `:1571`）；`apps/web/app/[lang]/workspace/docs/components/doc-roam-shortcuts.tsx:105`、`:214` |
| 文档页有两种聚焦来源：URL 的 `block` 与侧栏的 `focusOverride`，合并成一个值传给聚焦插件（RN-34 起菜单读取本实例上聚焦插件已生效的聚焦状态，现有的折叠插件已是这种读法）；主编辑器与侧栏分别挂载快捷操作组件 | `apps/web/app/[lang]/workspace/docs/components/doc-roam-shortcuts.tsx:116`、`:207`；`apps/web/app/[lang]/workspace/docs/components/doc-writer.tsx:299-310`；`packages/ui/src/content/editor/plugins/block-collapse.tsx:24`、`:31` |
| 阅读视图按语言高亮代码块，没有语言时保持原文；现有阅读用例的代码块夹具使用 `typescript` 语言与不合法的块 ID `code-1` | `packages/ui/src/content/reader/reader-core.tsx:148-182`；`packages/ui/src/content/reader/reader.test.tsx:176-187`；`packages/engine/src/services/docs/validation.ts:143-146` |

**Acceptance criteria（门族判据规范，EX-16）:** 下列每条判据对应一个名称以其编号开头的具名用例；单独运行一条时，Vitest 加 `-t '<编号>'`，Playwright 经联调脚本透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`。验收以「Verification」中的整文件运行为准，任何一条不通过即整卡不达标。

- [x] **RN-04-01** 同时提供分割线与代码块标签时，代码块项紧跟分割线之后（允许其后追加）。〔`quick-commands.test.tsx`；1 项谓词〕
- [x] **RN-04-02** 在普通块上选择该项，三个夹具逐一断言（3 夹具 × 2 断言）：触发块另有正文、引用节点与子块；触发块只有 `/code`、没有子块、其后有同级块 B；触发块只有 `/code`、没有子块、其后没有同级块。期望正文由前态只删去触发串（`/` 与过滤字符）、并在触发块之后紧邻插入一个新代码块得到：导出的正文与期望逐字段相等（触发块保留原块 ID，即使正文已空；新代码块的语言为空、没有任何子节点、块 ID 合法且不与已有的重复），且光标位于新代码块内。〔`quick-commands.test.tsx`；6 项谓词〕
- [x] **RN-04-03** 根下有段落时的归一化，两个夹具逐一断言（本卡跨包读取夹具统一使用 `readFileSync(new URL(..., import.meta.url), "utf8")`）。其一，触发文本位于根级段落「Existing /code」、根下另有已有的大纲块与其它段落：触发段落成为正文恰为 `Existing `（保留末尾空格）的大纲块，其后紧邻新代码块，其余根段落转为大纲块且子节点按原顺序保留，已有大纲块的块 ID 不变（1 项）。其二，编辑器初始化完成后通过 `vi.mock` 桩替 `generateBlockId` 在本次菜单动作起按序返回互不相同且满足 `isBlockId` 的合法 12 位固定测试块 ID，前态的根下依次是已有的大纲块 P（正文以 `/code` 结尾）与一个带格式文本和引用的段落 Q：在 P 上选择该项并在新代码块中键入固定的非空文本后，分别断言 3 项独立谓词——① 编辑器导出的 JSON 与入库夹具 `packages/content/src/nodes/__fixtures__/code-block-doc.json` (new) 深相等（1 项），② 夹具中全部 `blockId` 均满足 `isBlockId`（1 项），③ 夹具中全部 `blockId` 互不重复（1 项）。该夹具是按前态手写的期望正文，不由实现的输出生成：P 保留原块 ID、正文只少了 `/code`；其后是新代码块（语言为空，文本为键入的固定文本）；再后是由 Q 得到的大纲块（文本、格式位、引用与先后顺序不变）。〔`quick-commands.test.tsx`；4 项谓词〕
- [x] **RN-04-04** 先以只含普通块的初始正文调用 `createDoc` 创建文档（与 `code-block-doc.json` 不同，避免 `saveDoc` 漏写正文假阳性通过），再读取手写期望正文夹具 `code-block-doc.json`（经 `readFileSync(new URL(..., import.meta.url), "utf8")` 读取）通过 `validateDocBodyJson`（1 项），随后经 `saveDoc` 将该夹具保存至上述文档并通过独立的 `getDoc` 调用读回解析后与 `code-block-doc.json` 深相等（1 项）。〔`docs.test.ts`；2 项谓词〕
- [x] **RN-04-05** 阅读视图渲染同一夹具 `code-block-doc.json`（经 `readFileSync(new URL(..., import.meta.url), "utf8")` 读取）：代码块元素的文本恰为夹具中的代码文本。〔`reader.test.tsx`；1 项谓词〕
- [x] **RN-04-06** 触发位置不在大纲块自身的正文里时动作不执行：以嵌套代码块内、或旧式表格（`mega-table-block`）单元格内的触发节点调用该动作（按 RN-03-07 方式在不带 `data-mega-content-preset="document"` 标记的普通 Lexical 编辑器或测试包装中调用；两个夹具逐一断言），各块的文本内容与格式位、变体、块 ID，以及块的结构与先后顺序都与调用前相同，没有插入代码块；夹具根下的带格式段落仍是段落、内容不变。〔`quick-commands.test.tsx`；2 项谓词〕
- [x] **RN-04-07** 页面状态 S：正文为 A 之下有 B、B 之下有 C，URL 的 `block` 参数聚焦 A，同时在侧栏中打开 B（两个视图各用自己的聚焦目标）。逐一断言：主视图在聚焦目标 A 上以空查询 `/` 打开菜单，列出 TODO 项且没有代码块项（2 项）；主视图在 B 上选择该项，新代码块紧邻 B、位于 A 的子树内且可见（1 项）；侧栏内在自己的聚焦目标 B 上与祖先 A 自身的行上分别打开菜单，各自列出 TODO 项且没有代码块项（4 项）；侧栏内在子块 C 上选择该项，新代码块紧邻 C，保存请求中它位于 B 的子树内（1 项）。〔`workspace-docs-roam.spec.ts`；8 项谓词〕
- [x] **RN-04-08** 文档页在 en 与 zh-CN 界面各做一次（2 界面 × 2 断言）：按词典中的代码块标签（可访问名称）选择该项，触发块之后新增的是代码块且光标位于其中。〔`workspace-docs-roam.spec.ts`；4 项谓词〕
- [x] **RN-04-09** 旧标签对象只补代码块标签时，原有六项的顺序不变，代码块恰为第七项。〔`quick-commands.test.tsx`；1 项谓词〕
- [x] **RN-04-10** 不传代码块标签的旧标签对象：菜单可以打开与过滤，不抛异常，且没有代码块项。〔`quick-commands.test.tsx`；3 项谓词〕
- [x] **RN-04-11** URL 的 `block` 参数指向正文中不存在的 ID 时打开页面：按没有聚焦处理，菜单提供代码块项。〔`workspace-docs-roam.spec.ts`；1 项谓词〕
- [x] `Docs and compatibility impact` 所列文件均已更新，并在「实施证据汇总」逐文件登记路径与核对结果（ER-06 同卡强制门，不计入 AC 上限）。

**Verification:**

- [x] `pnpm vitest run packages/ui/src/content/editor/plugins/quick-commands.test.tsx --reporter=verbose`：用例 RN-04-01 等 6 个（01、02、03、06、09、10） 全部出现、通过且未被跳过
- [x] `CI=true DATABASE_URL="$RN_PG_URL" pnpm vitest run packages/engine/src/services/docs/docs.test.ts --reporter=verbose`：用例 RN-04-04 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/ui/src/content/reader/reader.test.tsx --reporter=verbose`：用例 RN-04-05 全部出现、通过且未被跳过
- [x] `bash scripts/e2e-live-stack.sh apps/web/tests/e2e/workspace-docs-roam.spec.ts`（E2E 门）：用例 RN-04-07、RN-04-08、RN-04-11 全部出现、通过且未被跳过

**Dependencies:** RN-36（前一张卡；消费：代码块内的菜单抑制）；RN-34（消费：菜单项的定义顺序、读取聚焦插件已生效的聚焦状态、侧栏夹具与入库夹具的做法）；RN-03（消费：触发位置限定与根下全部段落的归一化）；RN-40（消费：代码块的折叠与聚焦显示）；RN-35（消费：代码块内的按键）；RN-26（消费：代码内的字面量保护）；RN-45（消费：E2E 门的运行脚本 `scripts/e2e-live-stack.sh`）

**Deliverables:** N/A

**Implementation write set:** `packages/ui/src/content/editor/plugins/quick-commands.tsx`、`apps/web/app/[lang]/workspace/docs/components/doc-roam-shortcuts.tsx`、`packages/ui/src/content/editor/plugins/quick-commands.test.tsx`、`packages/engine/src/services/docs/docs.test.ts`、`packages/ui/src/content/reader/reader.test.tsx`、`packages/content/src/nodes/__fixtures__/code-block-doc.json` (new)、`apps/web/tests/e2e/workspace-docs-roam.spec.ts`、`apps/web/tests/e2e/catalog/workspace-docs-roam.md`、`apps/web/tests/e2e/TEST-CATALOG.md`、`docs/implementation/document-page-features.md`、`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-roam.md`、`apps/web/tests/e2e/TEST-CATALOG.md`

**Rollback mode:** `revert`

**Migration and rollback:** N/A：无 schema 迁移。恢复说明：撤回入口用一笔恢复提交完成。它反向应用本卡对产品文件、测试、夹具与功能文档的改动（不撤回仅作文档口径参照的 RN-46 升级与止损操作说明）；本卡提交里对 `docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md` 与 `docs/plan/README.md` 的记账内容不反向应用——保留其中为前一张卡 RN-36 补记的评审结论、提交 SHA 与 `quality` 证据行，把本卡的状态改为实际状态并登记这笔恢复提交，重算状态总表与索引中的摘要。恢复后的树在部署前只读复核这三项，并重跑 RN-26 的全部用例（含 RN-26-01、RN-26-16）。

**Security and privacy:** 继承 GC-07、GC-11

**Performance budget:** 继承 GC-10

**Estimated scope:** M（落点 2 个：`packages/ui/src/content/editor/plugins/`、`apps/web/app/[lang]/workspace/docs/components/`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-01`

**C/D coverage from:** `RN-23`（版本化的 C 与 D 继承自唯一发布点 RN-23；本卡按模板 G-12 megaui 成员推送变体推送 megaui `main`，推送门是本卡自己的 D 项，推送的 SHA 与 `quality` run 登记在「实施证据汇总」，REL-01 引用该登记）

**Granularity:** `type=implementation; axis=代码块的插入入口; recovery=以一笔恢复提交撤回本卡的产品改动即撤回入口（本卡不含 RN-26 的保护代码，其后的代码卡不消费本卡的代码或运行时产物，纯文档卡 RN-46 保留不撤回）；计划、状态总表与索引中的记账内容不反向应用：保留 RN-36 的证据行、登记恢复提交与本卡的实际状态、重算索引摘要；已保存的代码块仍是合法正文；恢复后的树须通过 RN-26 的全部用例（含 RN-26-01、RN-26-16 两个重开用例）才可部署; complete=yes; self-contained=yes; AC=33/8@EX-16; VER=4/8; landing=2; prod-files=2; scope=M; deps=RN-36、RN-34、RN-03、RN-40、RN-35、RN-26、RN-45; writeset=序列化于 RN-36; release=REL-01 plan child; split-from=N/A; exception=EX-16`

### Task RN-05: 已保存编号项的显示

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`（2026-11-30 10:59:18 UTC）

**Description:** 按 ADR-RN-02 让正文中 `listKind="ordered"` 的块在编辑视图、阅读视图与只读快照中显示序号。序号由块在父块下的位置算出并写到 `data-list-index`：同一父块下连续的编号项依次编号；任何不是编号项的块容器——普通块、`listKind` 为 `bullet` 的块、代码块、分割线、旧正文中的表格块与表格投影——都会打断连续，其后的编号项重新从 1 开始；父块自己的内容（文本、引用、图片、嵌入这些不带块 ID 的节点）不是子块，夹在两个编号子块之间也不打断。块被移动、增删，或某个块的编号属性改变之后，序号随正文更新立即重算。序号只是显示：不写进保存的正文。阅读视图沿用已有的样式规则，编辑视图在大纲样式中增加对应规则并与 TODO 复选框并存。序号不依赖兄弟块是否可见，因此聚焦子树时不变。阅读组件的所有调用都按传入的 `stateJSON` 自身计算并写出序号，不新增属性，主阅读区等旧调用不需要改就能显示编号。计算并写出序号的模块由编辑器与阅读组件共用，放在 `packages/ui/src/content/editor/`（与同样被阅读组件引用的 `outline-table-node.tsx` 并列）。唯一行为轴：编号项的显示。

**Split:** 拆出 RN-41（G-09，见「修订历史」）。

**Out of scope:** 编号项的输入与键盘编辑（RN-41）；父块级「子块视图」切换（见 ADR-RN-02）；公开导出 `$insertNestedMegaListItem` 的弃用（DEFER-RN-16）；只读侧栏与嵌入内容中，被裁剪出来单独显示的那个块自身的序号——两处取得的都是裁剪后的子树，根块按裁剪后的树计算，可能与它在主阅读区的序号不同；补上原位置的序号需要把它随裁剪结果一起传递（DEFER-RN-28）；真实页面上「保存后在新页面重新打开」的端到端往返（联调栈的 Web 启用协作，已有房间状态与空房间引导是两条路径，重新打开页面不能单独证明编辑器采用了本次读取到的正文；RN-05-09 验证的是载入已存正文后的显示与保存请求）。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 节点序列化 `listKind` 并写出 `data-list-kind` | `packages/content/src/nodes/nodes-core.ts:206-227`、`:243-245` |
| 阅读视图已有编号样式，读取 `data-list-index`，但没有任何生产方写出该属性 | `packages/ui/src/content/reader/reader-core.tsx:101-102` |
| 聚焦子树时其余兄弟块被设为不显示；不显示的元素不推进样式计数器 | `packages/ui/src/content/editor/plugins/block-focus.tsx:40-55`；`packages/ui/src/styles/mega-outliner.css:435-441` |
| 编辑视图的 TODO 复选框是定位在覆盖层的按钮，行首伪元素已被占用；阅读视图的复选框翻转 DOM 并调用可选的 `onTodoToggle`，当前文档页没有提供这个回调 | `packages/ui/src/content/editor/plugins/todo-checkbox.tsx:21-30`、`:88-92`；`packages/ui/src/styles/mega-outliner.css:400-413`；`packages/ui/src/content/reader/reader-core.tsx:233-253`；`apps/web/app/[lang]/workspace/docs/components/doc-article.tsx:214-220` |
| 公开函数 `$insertNestedMegaListItem` 的默认参数是 `bullet`（写入 `• `）；显式传 `ordered` 时设置 `listKind` 并把字面 `1. ` 写入正文，现有测试固定了这一行为；每次插入后选区移到新子块；它没有生产调用方 | `packages/ui/src/content/editor/commands.ts:209-221`；`packages/ui/src/content/editor/commands.test.ts:315-326`；`packages/ui/src/content/editor/index.ts:15` |
| 页面按版本选择可见正文；快照没有正文时回落到当前正文 | `apps/web/app/[lang]/workspace/docs/[docId]/page.tsx:180-185`、`:356`；`apps/web/app/[lang]/workspace/docs/components/doc-article.tsx:213-220` |
| 块可以用 Alt+↑ 在同级之间移动，移动只调整同级节点的先后顺序 | `packages/ui/src/content/editor/plugins/block-structure.tsx:123-143`；`packages/ui/src/content/editor/commands.ts:115-122` |
| 现有的子块筛选只返回普通大纲块；代码块、分割线、旧表格块与表格投影是另外的节点类，同样可以是直接子块；图片与嵌入节点不带块 ID；保存校验接受来源已删除的表格投影 | `packages/ui/src/content/editor/commands.ts:49-51`、`:223-233`、`:246-252`；`packages/content/src/nodes/nodes-core.ts:365`、`:423`、`:497`、`:542`；`packages/engine/src/services/docs/validation.ts:196-202` |
| 只读侧栏与嵌入显示的都是从正文裁剪出的子树：选中的是普通编号块时，裁剪结果的根下只有这一个块，无法由它恢复原来在同级中的序号；可写页面的侧栏是同一文档的镜像编辑器，不经过裁剪 | `apps/web/app/[lang]/workspace/docs/[docId]/page.tsx:357-358`、`:384-387`；`packages/core/src/embed-subtree.ts:32`、`:53-72`；`packages/ui/src/content/editor/plugins/editor-mirror.tsx:95-100`；`packages/engine/src/services/docs/embed.ts:143` |
| 阅读组件本身是只读的 Lexical 编辑器，已引用 `editor/` 目录下的模块 | `packages/ui/src/content/reader/reader-core.tsx:55-56`、`:386-390`、`:446-447` |

**Acceptance criteria（门族判据规范，EX-09）:** 下列每条判据对应一个名称以其编号开头的具名用例；单独运行一条时，Vitest 加 `-t '<编号>'`，Playwright 经联调脚本透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`。验收以「Verification」中的整文件运行为准，任何一条不通过即整卡不达标。

- [x] **RN-05-01** 编辑视图载入一篇固定的正文，按块 ID 核对其中每个编号项的 `data-list-index` 属性**以及**行首实际显示的序号（由于 `mega-outliner.css:381,401,425` 中 `::before` 已被圆点/复选框占用且嵌套块 `::after` 已被引导线占用，本卡须通过明确的可见呈现元素或专用计算样式 `content` 渲染可见序号，测试直接读取该可见文本或对应计算样式的 `content` 并核对可见，不得退化为只查 `data-list-index`）。这篇正文覆盖 9 类情形（× 2 项断言 [属性 + 可见显示]）：① 同一父块下连续三项（1、2、3）；②–⑦ 两个编号项之间分别隔着普通块、`listKind` 为 `bullet` 的块、代码块、分割线、旧正文中的表格块（`mega-table-block`）、来源已删除的旧表格投影（`mega-outline-table`）时，后一项重新为 1（6 类中断）；⑧ 父块自己的文本与一张图片夹在两个编号子块之间时不打断（1、2）；⑨ 不同嵌套层级各自计数。〔`workspace-docs-ordered-list.spec.ts` (new)；18 项谓词〕
- [x] **RN-05-02** 阅读视图载入同一篇正文（全部祖先固定为展开态），同样按块 ID 对上述 9 类情形中每个编号项分别断言 3 项独立谓词：① 编号项宿主元素可见且具有非零布局框（`boundingBox().width > 0 && height > 0`，防止宿主被 `display:none` 隐藏而伪元素计算样式仍误报通过，1 项）；② `data-list-index` 属性等于期望序号（1 项）；③ 实际可见呈现的序号匹配——若沿用 `reader-core.tsx:102` 的 `::before` 规则，断言 `getComputedStyle(el, '::before').content` 为 `attr(data-list-index) ". "` 或解析后的 `"<N>. "` 且伪元素 `display` 非 `none`、`visibility` 为 `visible`，若改为可见 DOM 呈现元素则直接断言可见文本（1 项；9 类 × 3 断言）。〔`workspace-docs-ordered-list.spec.ts`；27 项谓词〕
- [x] **RN-05-03** 同一个第二项在普通视图、`?block=` 聚焦到它的视图、退出聚焦之后，以及在可写页面用块菜单把它在侧栏中打开时，显示的序号都是 2。〔`workspace-docs-ordered-list.spec.ts`；4 项谓词〕
- [x] **RN-05-04** 版本 1 与当前版本的编号顺序不同：`?v=1` 页面显示版本 1 的编号。〔`workspace-docs-ordered-list.spec.ts`；1 项谓词〕
- [x] **RN-05-05** 在可编辑文档中点击带编号的 DONE 块上可见的复选框：分别断言该块由 DONE 变为 TODO（1 项）、其 `data-list-index` 属性保持不变（1 项）、以及行首实际显示的序号（按 RN-05-01 方式读取）保持不变（1 项）。〔`workspace-docs-ordered-list.spec.ts`；3 项谓词〕
- [x] **RN-05-06** 编辑视图中不重新加载页面，在同一页面设置**两组带互异块 ID 的独立编号夹具**，按块 ID 核对 `data-list-index` 与实际显示的序号（3 个动态动作 × 2 断言）：① 第一组连续编号项 `A₁、B₁、C₁`：将 `B₁` 用 Alt+↑ 上移到 `A₁` 之前后，`B₁、A₁、C₁` 立即依次为 1、2、3；② 第二组连续编号项 `A₂、B₂`（初始 `A₂` 非空、`B₂` 的属性与可见序号均为 2）：在 `A₂` 上用 `/` 菜单插入表格（表格插于 `A₂` 与 `B₂` 之间）后，`B₂` 的 `data-list-index` 与可见序号立即由 2 变为 1；③ 用表格控件的「删除表格」移除该表格后，`B₂` 的 `data-list-index` 与可见序号立即恢复为 2。〔`workspace-docs-ordered-list.spec.ts`；6 项谓词〕
- [x] **RN-05-07** 保持 A、B 两个同级块的节点与先后顺序不变（B 是编号项），直接把 A 的 `listKind` 在空与 `ordered` 之间来回切换（2 个状态 × 2 块，编辑器不重新挂载）：A 为编号项时 A、B 的 `data-list-index` 为 1、2；A 不是编号项时 A 没有序号、B 为 1。〔`ordered-list.test.tsx` (new)；4 项谓词〕
- [x] **RN-05-08** 命令层：`$insertNestedMegaListItem("ordered")` 生成的块，正文仍以字面 `1. ` 开头。〔`commands.test.ts`；1 项谓词〕
- [x] **RN-05-09** 在 UI 包测试辅助脚本 `packages/ui/src/content/editor/__fixtures__/generate-legacy-ordered-list.ts` (new)（位于 `@megaui/ui` 包内，可直接解析 `@lexical/headless`，`packages/ui/package.json:29`，不新增包公开导出）中以无界面编辑器两次把选区放回同一父块并调用真实 `$insertNestedMegaListItem("ordered")` 生成含两个同级项的正文 JSON，由 E2E 通过根目录 `pnpm exec tsx packages/ui/src/content/editor/__fixtures__/generate-legacy-ordered-list.ts`（显式使用根目录 `package.json:43` 提供的 `tsx`，不依赖 `--filter` 下的隐式 PATH 解析）调用取得并经 API 种入联调栈后在文档页打开：第二项显示序号 2（1 项）且保留字面前缀 `1. `（1 项，已登记的兼容例外）；在指定位置键入一段唯一的文字后，页面发出的保存请求的正文，与「初始正文只在该位置多出这段文字」的期望正文深相等（1 项；序号没有被写进正文，两项的字面前缀仍在，其它块没有因编号而改动）。〔`workspace-docs-ordered-list.spec.ts`；3 项谓词〕
- [x] `Docs and compatibility impact` 所列文件均已更新，并在「实施证据汇总」逐文件登记路径与核对结果（ER-06 同卡强制门，不计入 AC 上限）。

**Verification:**

- [x] `bash scripts/e2e-live-stack.sh apps/web/tests/e2e/workspace-docs-ordered-list.spec.ts` (new)（E2E 门）：用例 RN-05-01 等 7 个（01、02、03、04、05、06、09） 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/ui/src/content/editor/ordered-list.test.tsx --reporter=verbose` (new)：用例 RN-05-07 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/ui/src/content/editor/commands.test.ts --reporter=verbose`：用例 RN-05-08 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/ui/src/content/reader/reader.test.tsx --reporter=verbose`（阅读视图的既有用例全部通过，无跳过）

**Dependencies:** RN-04（前一张卡；只为串行化共写的计划与索引文件，不消费其产物）；RN-45（消费：E2E 门的运行脚本 `scripts/e2e-live-stack.sh`）

**Deliverables:** N/A

**Implementation write set:** `packages/ui/src/content/editor/ordered-list.tsx` (new)、`packages/ui/src/content/editor/editor.tsx`、`packages/ui/src/styles/mega-outliner.css`、`packages/ui/src/content/reader/reader-core.tsx`、`packages/ui/src/content/editor/ordered-list.test.tsx` (new)、`packages/ui/src/content/editor/__fixtures__/generate-legacy-ordered-list.ts` (new)、`packages/ui/src/content/editor/commands.test.ts`、`packages/ui/src/content/reader/reader.test.tsx`、`apps/web/tests/e2e/workspace-docs-ordered-list.spec.ts` (new)、`apps/web/tests/e2e/catalog/workspace-docs-ordered-list.md` (new)、`apps/web/tests/e2e/TEST-CATALOG.md`、`docs/implementation/document-page-features.md`、`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-ordered-list.md`、`apps/web/tests/e2e/TEST-CATALOG.md`

**Rollback mode:** `revert`

**Migration and rollback:** N/A：无 schema 迁移

**Security and privacy:** 继承 GC-07、GC-11

**Performance budget:** 继承 GC-10

**Estimated scope:** M（落点 3 个：`packages/ui/src/content/editor/`、`packages/ui/src/styles/`、`packages/ui/src/content/reader/`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-01`

**C/D coverage from:** `RN-23`（版本化的 C 与 D 继承自唯一发布点 RN-23；本卡按模板 G-12 megaui 成员推送变体推送 megaui `main`，推送门是本卡自己的 D 项，推送的 SHA 与 `quality` run 登记在「实施证据汇总」，REL-01 引用该登记）

**Granularity:** `type=implementation; axis=编号项的显示; recovery=revert 本卡提交；已保存的 listKind 字段不受影响; complete=yes; self-contained=yes; AC=67/8@EX-09; VER=4/8; landing=3; prod-files=4; scope=M; deps=RN-04、RN-45; writeset=序列化于 RN-04; release=REL-01 plan child; split-from=N/A; exception=EX-09`

### Task RN-41: 编号项的输入与键盘编辑

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`（2026-11-30 11:22:02 UTC）

**Description:** 在可编辑的 `document` 实例中，以块首的 `1.` 加空格把当前块设为编号项，并定义编号项上的 Enter 与行首 Backspace。前缀只在折叠光标紧随真实块首的普通文本 `1.` 时消费，不重建块内文本；光标必须在该块自身块首的文本里，嵌套代码块里的光标不触发；`1.` 的两个字符中只要有一个带行内代码格式位也不触发。不触发时空格事件不被消费，空格照常进入正文——这类判据在真实浏览器中键入验证。行首 Backspace 清除编号只对 `ordered` 生效，并且只在真实行首；`bullet` 块与行中的退格保持现有行为。本卡对 `document` preset 的门控（Space `1.` 前缀、Enter 继承编号、行首 Backspace 清除编号）沿用 RN-25 / RN-26 的包内未导出 React context 机制，由 `editor.tsx` 显式为 `document` 启用、为 `comment`/`chat` 关闭（不向公开导出的 `BlockStructurePlugin`、`BlockFocusPlugin` 新增公开 props，也不经 `commands.ts` 增加公开导出；不经 `MegaContentEditor` 单独挂载 `BlockStructurePlugin` 时默认启用，与 RN-25 一致）。唯一行为轴：编号项的输入与键盘编辑。

**Split:** 自 RN-05 拆出（G-09，见「修订历史」）。

**Out of scope:** `comment` 与 `chat` preset（保持现状，并在本卡验证 Space / Enter / Backspace 均不变）；右键菜单入口（永久非目标：编号仅通过块首 `1.` 触发，与 ADR-RN-02 一致）；其它数字前缀（永久非目标：仅支持 `1.`，与 ADR-RN-02 一致）；根级段落（尚未归一化为大纲块的段落）中的 `1.`——不转换，空格照常键入，与现有的标题、引用前缀在根级段落中的行为一致；浏览器不经按键事件、直接以 `beforeinput` 派发的分段与后向删除——块结构插件现有的 Enter、Backspace 处理同样只注册在按键命令上，这条输入路径上的编号继承与行首退格沿用它当时的既有行为，不在本卡范围；旧式表格（`mega-table-block`）单元格内的按键对外层块的影响——现有的块查找与行首判断会从单元格一直找到外层大纲块（标题前缀与 TODO 块在这里已有同样的行为），本卡沿用：在单元格内键入 `1.` 加空格可能给外层块编号，在首个单元格起点按 Backspace 可能清除外层块的编号，都不单独处理。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 现有前缀函数拼接所有直接文本子节点并跳过中间的引用，匹配后移除并重建文本；块查找只读取选区的 `anchor` | `packages/ui/src/content/editor/commands.ts:29-45`、`:53-60`、`:75-92`、`:325-344` |
| 基线时 Space 处理器由三个 preset 共用，没有 `document` 专用的开关（RN-26 交付后由 `editor.tsx` 按 `document` 门控，开工时按实际门控刷新）；匹配成功时它消费按键事件 | `packages/ui/src/content/editor/plugins/block-structure.tsx:167-180`；`packages/ui/src/content/editor/editor.tsx:282` |
| 行首 Backspace 先判断真实行首；TODO 分支先调用 `setVariant("text")`，再调用 `setTodoChecked(false)`，只有一个状态宏时回到普通文本块；其余情况：紧前的兄弟是普通大纲块时并入它，否则仅当父节点是普通大纲块时并入父块，再否则不处理；`listKind` 的读写与状态宏相互独立；`bullet` 由公开函数产生 | `packages/ui/src/content/editor/plugins/block-structure.tsx:36-52`、`:101-121`；`packages/content/src/nodes/nodes-core.ts:289-305`、`:328-336`；`packages/ui/src/content/editor/commands.ts:135-159`、`:209-221` |
| 块结构插件的 Enter、Backspace 处理只注册在按键命令上，浏览器可以经 `beforeinput` 直接派发分段与后向删除；选区在根级段落时块查找返回空，现有前缀函数随即返回，不做转换 | `packages/ui/src/content/editor/plugins/block-structure.tsx:86-121`；`packages/ui/node_modules/lexical/src/LexicalEvents.ts:1554-1567`、`:1373-1374`；`packages/ui/src/content/editor/commands.ts:29-46`、`:325-329` |
| 聚焦根上的 Enter 把新行拆为子块，现有实现按只识别普通大纲块的筛选找插入点（RN-25 改为首个子级位置） | `packages/ui/src/content/editor/plugins/block-focus.tsx:75-89`；`packages/ui/src/content/editor/commands.ts:49-51`、`:184-187`；`packages/ui/src/content/editor/plugins/block-focus.test.tsx:142-143` |
| `editor.test.tsx` 可以实际挂载可编辑的编辑器；`commands.test.ts` 用无界面编辑器直接调用命令，不经过按键处理器 | `packages/ui/src/content/editor/editor.test.tsx:74-85`；`packages/ui/src/content/editor/commands.test.ts:26-33` |

**Acceptance criteria（门族判据规范，EX-17）:** 下列每条判据对应一个名称以其编号开头的具名用例；单独运行一条时，Vitest 加 `-t '<编号>'`，Playwright 经联调脚本透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`。验收以「Verification」中的整文件运行为准，任何一条不通过即整卡不达标。

- [x] **RN-41-01** 真实文档页中，同级依次为普通块 A（一个文本节点 `abc`，其后是一段粗体文字与一个引用）与编号项 B，按块 ID 核对，结果以保存请求中的正文与页面显示为准，全程不重新加载页面：把光标放在 A 的块首键入 `1.` 再按空格，保存请求中 A 成为编号项且 `1.` 被移除、A 的块 ID 与其余行内内容（文字、格式位、引用及其顺序）不变（1 项），页面上 A 立即显示序号 1（1 项）、B 立即显示序号 2（1 项）。〔`workspace-docs-ordered-list.spec.ts`；3 项谓词〕
- [x] **RN-41-02** 真实文档页中，下列情形按空格都只是键入空格——块的 `listKind` 仍为空，保存请求的正文中空格出现在光标处，其余内容不变（逐一断言）：`1.` 位于引用节点之后（不是真实块首）；`1` 与 `.` 之间隔着一个引用节点；正文为 `1.abc`、光标在行尾；正文为 `1.abc`、选中 `abc`（空格替换所选文字）；`1` 带行内代码格式位而 `.` 是普通文本；`1` 是普通文本而 `.` 带行内代码格式位；外层块正文为 `1.` 时，在它的嵌套代码块内键入 `1.` 加空格（外层块不变）。〔`workspace-docs-ordered-list.spec.ts`；7 项谓词〕
- [x] **RN-41-03** 实际挂载 `comment` 与 `chat` preset（2 个 preset × 2 断言，逐一断言），在块首 `1.` 之后按空格：事件不被消费且 `1.` 保留，且块的 `listKind` 为空。〔`editor.test.tsx`；4 项谓词〕
- [x] **RN-41-04** 在实际挂载的 `<MegaContentEditor preset="document" />`（验证 `editor.tsx` 按 `document` preset 接线到 `BlockStructurePlugin`，不经裸挂插件规避门控）中，编号项 A（正文固定为 `abcd`）之后有同级块 B，在 A 上按 Enter，两个位置逐一断言（2 个位置 × 3 断言，按块 ID 比较完整期望正文）：① 光标在行尾（`abcd|`）时：父块下顺序是 A、新块、B 且 A 与新块均为 `ordered`（1 项）；A 的完整正文仍恰为 `abcd`、新块为空且随后键入的文字进入新块（1 项）；B 保持原样（块 ID 与完整正文不变，1 项）。② 光标在正文中间（`ab|cd`）时：父块下顺序是 A、新块、B 且 A 与新块均为 `ordered`（1 项）；A 的完整正文恰为 `ab` 且新块的完整正文恰为 `cd`（1 项）；B 保持原样（块 ID 与完整正文不变，1 项）。〔`editor.test.tsx`；6 项谓词〕
- [x] **RN-41-05** 聚焦根是编号项、其首个子块是代码块时按 Enter：原聚焦根仍是编号项且新块不是编号项，新块位于该代码块之前且原有子块的顺序与块 ID 不变（首个子块是分割线或表格时的插入位置已由 RN-25 的判据覆盖，本条只以代码块为例验证新块不继承编号）。〔`block-focus.test.tsx`；2 项谓词〕
- [x] **RN-41-06** 行首 Backspace 的两个对照（逐一断言）：带编号的 DONE 块第一次按下只清除 `listKind`，完成状态与其余内容保留；根下有两个普通文本变体的块、第二个的 `listKind` 为 `bullet` 时，在它的行首按下，它并入前一个根块（现有行为），而不是只清除 `listKind`。〔`block-structure.test.tsx`；2 项谓词〕
- [x] **RN-41-07** 真实文档页中，不是「折叠光标位于行首」时按 Backspace，三个夹具逐一断言（3 夹具 × 2 断言）：① 编号项正文为 `abc`、光标位于 `b` 之后：该块仍是编号项（`listKind` 为 `ordered`，块 ID 不变，序号照常显示）且相邻块不变（1 项），同时正文变为 `ac`（1 项）；② 编号项正文为一个引用节点加后缀文本、光标位于后缀文本的开头（文本节点内偏移为零，但不是行首）：该块仍是编号项（`listKind` 为 `ordered`，块 ID 不变，序号照常显示）且相邻块不变（1 项），同时行内删除结果与本卡开工基线实测的 Lexical 行内 decorator 既有退格行为严格一致（参照 RN-36-03 / RN-41-10 口径：改动生产代码前在开工基线实测并确定唯一结果——直接删除紧前引用节点或首次退格选中该节点——将该唯一确定性结果作为内联期望值写入本用例并将基线 SHA 与实测结果登记到「实施证据汇总」，不放行两种结果并存，1 项）；③ 编号项正文为 `abc`、从行首选中 `ab`（非折叠选区）：该块仍是编号项（`listKind` 为 `ordered`，块 ID 不变，序号照常显示）且相邻块不变（1 项），同时正文只剩 `c`（1 项）。〔`workspace-docs-ordered-list.spec.ts`；6 项谓词〕
- [x] **RN-41-08** 在独立新页面中重放 RN-41-01 的前置步骤（以兼容 `playwright.config.ts:13` 的 `fullyParallel` 及 `-g 'RN-41-08'` 单独运行）：在 A 块首键入 `1.` 加空格完成编号转换后，不移动光标，立即键入 `x`，A 的正文以 `xabc` 开头（光标紧接在原正文之前）。〔`workspace-docs-ordered-list.spec.ts`；1 项谓词〕
- [x] **RN-41-09** 在独立新页面中重放 RN-41-08 的前置步骤（可经 `-g 'RN-41-09'` 单独运行）：把光标移到 A 的行首按 Backspace，A 不再是编号项（`listKind` 为空）且其余内容不变，且 B 立即显示序号 1。〔`workspace-docs-ordered-list.spec.ts`；2 项谓词〕
- [x] **RN-41-10** 实际挂载 `comment` 与 `chat` preset（两个 preset 逐一断言），载入含两个可区分非空文字块的夹具（第二块带 `listKind="ordered"`），在第二块文字中间按 Enter：沿用 `RN-25-19` 的固定测试块 ID 约定（`vi.mock` 桩替 `generateBlockId` 在录制与回放中使用同一合法 12 位 ID 序列），比较改动后与本卡改动生产代码之前基于开工基线录制并内联入库（录制所基于的开工基线 SHA 登记到「实施证据汇总」，不另增录制提交）的**完整序列化正文 JSON**，确保不因本卡改动丢失文字或错误继承编号。〔`editor.test.tsx`；2 项谓词〕
- [x] **RN-41-11** 同上两个 preset 与同一含两个可区分非空文字块的夹具，在第二块（`listKind="ordered"`）的行首按 Backspace：沿用同上固定测试块 ID 约定，比较改动后与基于本卡开工基线录制并内联入库期望值的**完整序列化正文 JSON**（录制所基于的开工基线 SHA 同上），确保既有块合并（含文字并入前块）与 `listKind` 结果完全一致、不因本卡改动改为只清编号或丢失文字。〔`editor.test.tsx`；2 项谓词〕
- [x] `Docs and compatibility impact` 所列文件均已更新，并在「实施证据汇总」逐文件登记路径与核对结果（ER-06 同卡强制门，不计入 AC 上限）。

**Verification:**

- [x] `bash scripts/e2e-live-stack.sh apps/web/tests/e2e/workspace-docs-ordered-list.spec.ts`（E2E 门）：用例 RN-41-01 等 5 个（01、02、07、08、09） 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/ui/src/content/editor/editor.test.tsx --reporter=verbose`：用例 RN-41-03、RN-41-04、RN-41-10、RN-41-11 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/ui/src/content/editor/plugins/block-structure.test.tsx --reporter=verbose`：用例 RN-41-06 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/ui/src/content/editor/plugins/block-focus.test.tsx --reporter=verbose`：用例 RN-41-05 全部出现、通过且未被跳过

**Dependencies:** RN-05（前一张卡；消费：编号项的显示（`data-list-index`）与 `workspace-docs-ordered-list` spec）；RN-25（消费：保持行内节点的拆分，以及聚焦根拆分插入到首个子级位置的语义）；RN-26（消费：`plugins/code-block.tsx` 中从节点自身开始向根查找代码块的共享函数，以及空格前缀只移除前缀字符、其余行内内容不变的做法）；RN-45（消费：E2E 门的运行脚本 `scripts/e2e-live-stack.sh`）

**Deliverables:** N/A

**Implementation write set:** `packages/ui/src/content/editor/commands.ts`、`packages/ui/src/content/editor/plugins/block-structure.tsx`、`packages/ui/src/content/editor/plugins/block-focus.tsx`、`packages/ui/src/content/editor/editor.tsx`、`packages/ui/src/content/editor/plugins/block-structure.test.tsx`、`packages/ui/src/content/editor/plugins/block-focus.test.tsx`、`packages/ui/src/content/editor/editor.test.tsx`、`apps/web/tests/e2e/workspace-docs-ordered-list.spec.ts`、`apps/web/tests/e2e/catalog/workspace-docs-ordered-list.md`、`apps/web/tests/e2e/TEST-CATALOG.md`、`docs/implementation/document-page-features.md`、`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-ordered-list.md`、`apps/web/tests/e2e/TEST-CATALOG.md`（不向公开导出的 `BlockStructurePlugin`/`BlockFocusPlugin` 新增公开 props，也不经 `commands.ts` 新增公开导出）

**Rollback mode:** `revert`

**Migration and rollback:** N/A：无 schema 迁移

**Security and privacy:** 继承 GC-07、GC-11

**Performance budget:** 继承 GC-10

**Estimated scope:** M（落点 2 个：`packages/ui/src/content/editor/`、`packages/ui/src/content/editor/plugins/`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-01`

**C/D coverage from:** `RN-23`（版本化的 C 与 D 继承自唯一发布点 RN-23；本卡按模板 G-12 megaui 成员推送变体推送 megaui `main`，推送门是本卡自己的 D 项，推送的 SHA 与 `quality` run 登记在「实施证据汇总」，REL-01 引用该登记）

**Granularity:** `type=implementation; axis=编号项的输入与键盘编辑; recovery=revert 本卡提交；已保存的 listKind 仍由 RN-05 显示; complete=yes; self-contained=yes; AC=37/8@EX-17; VER=4/8; landing=2; prod-files=4; scope=M; deps=RN-05、RN-25、RN-26、RN-45; writeset=序列化于 RN-05; release=REL-01 plan child; split-from=RN-05; exception=EX-17`

### Task RN-07: 迁移：链接索引增加来源块列

**Task type:** `migration`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`（2026-11-30 11:42:42 UTC）

**Description:** 新增一条前向迁移，为 `mega_content_links` 增加可空列 `source_block_id`，同步 Drizzle 表定义与迁移快照，并验证从含数据的前一版本库前滚、重跑与中断恢复。表定义加列会让包根导出的查询行类型 `MegaContentLink`（由表定义推导）多出一个必填键；本卡把该导出类型上的 `sourceBlockId` 定为可选（读出来是 `string | null | undefined`），使没有这个键的旧形状对象仍可赋给它，插入类型 `NewMegaContentLink` 上它本来就是可选的。包根同时导出表对象 `megaContentLinks`，绕过具名别名、直接从表对象推导行类型（`typeof megaContentLinks.$inferSelect`）的代码仍会多出这个必填键；表对象必须如实带上该列，这一处无法保持旧形状，本卡把它如实登记为公开类型的变化，交给 RN-23 的兼容审计按实际使用范围裁定（仓内目前没有这样的用法）。迁移编号取 journal 末项的下一个：2026-11-30 11:42:42 UTC 开工核对 `ecb44eff8322` 的末项已为 `0031_system_admin_audit`（原候选 `0030` 与 `0031` 已被 `plan-20261128-system-admin.md` 占用），已按本卡规范性修订更新为实际迁移 `0032`，「前一项」指 `0031`。「前一版本库」与故障注入用例（`RN-07-06/08/09/11`）不在 `migrate.test.ts` 的 `beforeAll` 共享已迁移库上运行，而是在同文件内各自新建独立的 `createIsolatedPostgres` 一次性实例与临时截断迁移目录（运行结束后按 ER-14 销毁），用同一个真实迁移器迁到前一项后写入数据（其中 `RN-07-09` 在自己的独立实例上先完整重放与 `RN-07-08` 相同的截断至前一项与故障注入使其以 `22012` 失败回滚，再恢复原 SQL 重跑迁移，保证 `-t 'RN-07-09'` 可独立运行且验证的是真实故障后恢复而非全新空库迁移；仓内已有同样做法的先例）。本卡不改写入逻辑。唯一行为轴：链接索引的来源块列迁移。

**Split:** 拆出 RN-42（G-09，见「修订历史」）。

**Out of scope:** 提取与写入该列（RN-42）；读取该列的接口与界面（RN-43、RN-37）；回填旧行（DEFER-RN-08）；让直接从表对象推导的行类型（`typeof megaContentLinks.$inferSelect`）保持旧形状（表对象必须带上新列，见 Description）；迁移账本里与本迁移无关的异常记录（未知的时间戳、其它迁移的重复或缺失）的诊断，以及更晚的迁移对该列的后续改动是否正确——恢复诊断只确认本迁移的列定义符合 RN-07-01 与它在账本中的唯一记录，其余由各自的迁移负责。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 链接表的 Drizzle 表定义没有来源块列；查询行类型 `MegaContentLink` 与插入类型 `NewMegaContentLink` 由表定义推导并从包根导出，仓内目前没有其它引用 | `packages/database/src/schema/mega/mega-content.ts:66-81`、`:127-128`；`packages/database/src/index.ts:12` |
| 2026-11-30 11:42:42 UTC 核对 `ecb44eff8322` 的 journal 末项为 `0031_system_admin_audit`（原候选 `0030` 已被 `0030_system_admin_bootstrap` 与 `0031_system_admin_audit` 占用，已规范性修订为 `0032`） | `packages/database/drizzle/meta/_journal.json:223-228`；`packages/database/drizzle/0031_system_admin_audit.sql`；`packages/database/drizzle/meta/0031_snapshot.json` |
| 仓库只前滚，不提供 down 迁移；迁移器把已应用的迁移记在 `drizzle.__drizzle_migrations`，这张账本只有 `id` 主键，哈希与 `created_at` 都不唯一 | `packages/database/README.md:11-19`；`packages/database/node_modules/drizzle-orm/pg-core/dialect.js:47-52` |
| 迁移套件不使用环境里的 `DATABASE_URL`，自建 Docker 中的一次性库并在 `beforeAll` 直接迁到最新，没有「含数据的旧版本库」夹具；缺少 Docker 时跳过，`CI=true` 时报错；账本按 `hash` 列查询 | `packages/database/src/migrate.test.ts:3-11`、`:80-105`、`:234` |
| `db:generate` 拿 TypeScript 表定义与最后一份快照比较：表定义有该列而快照没有，下一次生成会再次提出加列；快照有而表定义没有，会生成删列；两边都没有，则迁移 SQL 加出的列在两者中都不存在。所以表定义与快照都要随迁移更新 | `packages/database/README.md:122-126`、`:130-133`、`:184` |
| 迁移器读取账本中 `created_at` 最大的一行，只执行 journal 中 `when` 比它大的迁移，并把迁移的哈希与 `when` 写入账本；它不按哈希判断是否已应用。所有待应用的迁移在同一个事务里执行。哈希取自 SQL 文件内容；SQL 文件按 `--> statement-breakpoint` 拆成逐条执行的语句 | `packages/database/node_modules/drizzle-orm/pg-core/dialect.js:56-71`；`packages/database/node_modules/drizzle-orm/migrator.js:15-23` |
| 仓内已有先例：截断 journal 构造前一版本库、在迁移 SQL 末尾注入故障、以 SQL 文件内容的 SHA-256 核对账本、比较相邻两份快照；以及由 CMD-01 编译的类型相等断言 | `packages/database/src/schema/auth/drop-enterprise.test.ts:206`、`:221-222`、`:338`、`:348-362`；`packages/database/src/schema/auth/schema.test.ts:151-160` |

**Acceptance criteria（门族判据规范，EX-10）:** 下列每条判据对应一个名称以其编号开头的具名用例；单独运行一条时，Vitest 加 `-t '<编号>'`，Playwright 经联调脚本透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`。验收以「Verification」中的整文件运行为准，任何一条不通过即整卡不达标。

- [x] **RN-07-01** 本迁移之后 `information_schema.columns` 中 `public.mega_content_links.source_block_id` 的定义是：类型 `text`、可空、没有默认值（3 项属性逐一断言）。〔`migrate.test.ts`；3 项谓词〕
- [x] **RN-07-02** 迁移目录中没有新增 down 文件。〔`migrate.test.ts`；1 项谓词〕
- [x] **RN-07-03** Drizzle 表定义 `megaContentLinks` 的 `sourceBlockId` 列与数据库列一致：列名 `source_block_id`、SQL 类型 `text`、可空、没有默认值（4 项元数据逐一断言）。〔`migrate.test.ts`；4 项谓词〕
- [x] **RN-07-04** 本迁移的快照（`meta/0032_snapshot.json`，本卡新建）的 `prevId` 等于前一项快照（`meta/0031_snapshot.json`）的 `id`。〔`migrate.test.ts`；1 项谓词〕
- [x] **RN-07-05** 把前一项快照（`meta/0031_snapshot.json`）的 `public.mega_content_links` 加上 `source_block_id` 列（`text`、非主键、可空）之后，它与本迁移的快照（`meta/0032_snapshot.json`）除 `id`、`prevId` 外逐字段相等（表定义的差异只有这一列）。〔`migrate.test.ts`；1 项谓词〕
- [x] **RN-07-06** 从含链接行的前一版本库（截断至 `0031`）运行真实迁移器前滚后，既有的行逐行逐列与迁移前相等（行数不变），且新列全部为 NULL。〔`migrate.test.ts`；2 项谓词〕
- [x] **RN-07-07** 在已应用本迁移的库上再次运行迁移器是空操作：迁移账本的哈希序列与重跑前相等，且该列的定义与重跑前相等（2 项独立断言）。〔`migrate.test.ts`；2 项谓词〕
- [x] **RN-07-08** 故障注入：在本迁移的 SQL 之后追加独立的 `--> statement-breakpoint` 与 `SELECT 1 / 0`（仓内先例的做法），真实迁移器以 SQLSTATE `22012` 失败，即加列语句已经执行、故障发生在它之后；迁移事务回滚后，该列不存在，迁移账本与故障前相等。〔`migrate.test.ts`；3 项谓词〕
- [x] **RN-07-09** 在独立的 `createIsolatedPostgres` 实例上先重放与 RN-07-08 相同的截断至前一项、写入数据与 `SELECT 1 / 0` 故障注入（确认以 SQLSTATE `22012` 失败并回滚），随后恢复原 SQL 并在该故障后实例上重跑迁移器成功，直接执行「Migration and rollback」规定的三列恢复只读查询并将返回行的三列按 `|` 拼接（对应 `psql -At` 输出格式），断言拼接结果严格等于 `text/YES/true|1|1`（同时验证 `source_block_id` 列定义符合第 1 条 [1 项]、账本中本迁移 SQL 哈希 `<H>` 恰有一条 [1 项]、且该账本行的 `created_at` 精确等于 `_journal.json` 的 `<W>` [1 项]）。〔`migrate.test.ts`；3 项谓词〕
- [x] **RN-07-10** 不提供 `source_block_id` 的插入（升级前的写入方式）在迁移后的库上成功，且该列值为 NULL。〔`migrate.test.ts`；2 项谓词〕
- [x] **RN-07-11** 本迁移前后，`pg_indexes` 中 `mega_content_links` 的索引名与定义清单相等（不新增索引）。〔`migrate.test.ts`；1 项谓词〕
- [x] **RN-07-12** 没有 `sourceBlockId` 键的旧形状查询行对象可以赋给经 `./index`（包根入口）导入的 `MegaContentLink`（带类型标注的赋值夹具，由完成契约中的 CMD-01 编译通过）。〔`migrate.test.ts`；1 项谓词〕
- [x] **RN-07-13** 没有 `sourceBlockId` 键的旧形状插入对象可以赋给经 `./index`（包根入口）导入的 `NewMegaContentLink`（带类型标注的赋值夹具，由 CMD-01 编译通过）。〔`migrate.test.ts`；1 项谓词〕
- [x] **RN-07-14** 从经 `./index`（包根入口）导入的 `MegaContentLink` 读出的 `sourceBlockId` 类型恰为 `string | null | undefined`（类型相等断言 `Expect<Equal<MegaContentLink["sourceBlockId"], string | null | undefined>>`，由 CMD-01 编译通过）。〔`migrate.test.ts`；1 项谓词〕
- [x] `Docs and compatibility impact` 所列文件均已更新，并在「实施证据汇总」逐文件登记路径与核对结果（ER-06 同卡强制门，不计入 AC 上限）。

**Verification:**

- [x] `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose`：用例 RN-07-01 等 14 个（01、02、03、04、05、06、07、08、09、10、11、12、13、14） 全部出现、通过且未被跳过（注：`RN-07-12/13/14` 的静态类型断言由完成契约强制门 `CMD-01` `pnpm turbo run typecheck` 编译校验，不得仅凭 Vitest 运行时通过代替类型检查）

**Dependencies:** RN-41（前一张卡；只为串行化共写的计划与索引文件，不消费其产物）

**Deliverables:** N/A

**Implementation write set:** `packages/database/drizzle/0032_content_link_source_block.sql` (new)、`packages/database/drizzle/meta/_journal.json`、`packages/database/drizzle/meta/0032_snapshot.json` (new)、`packages/database/src/schema/mega/mega-content.ts`、`packages/database/src/migrate.test.ts`、`docs/implementation/embed-references.md`、`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** `docs/implementation/embed-references.md`

**Rollback mode:** `forward-only`

**Migration and rollback:** 只加可空列，无数据改写。数据不变量：既有行数与既有列值不变。恢复：迁移一旦在任何保留使用的库上应用，SQL、journal 与快照都保留；发现 schema 缺陷时以新的前向迁移修复，不提供 down。迁移器把所有待应用的迁移放在同一个事务里执行，所以一次中断要么让这批迁移全部回滚，要么全部提交。恢复诊断对发生中断的那个目标库执行（`${RN_TARGET_PG_URL:?}` 是它的连接串，先以参数展开拒绝空值，不是测试用的 `$RN_PG_URL`；本卡的测试命令只会新建一次性库，不能回答那个库的状态）：先确认执行迁移的进程已经退出、该库上没有仍在进行的迁移会话，再从执行迁移所用源码树中读取两项基准值——`<H>` 为 `packages/database/drizzle/0032_content_link_source_block.sql`（已按开工实际编号修订为 `0032`）的 SHA-256（`shasum -a 256`，Linux 上为 `sha256sum`），`<W>` 为 `packages/database/drizzle/meta/_journal.json` 中本迁移条目的 `when` 整数（Drizzle 迁移器按 `created_at` 判定是否需要再执行，见 `drizzle-orm/pg-core/dialect.js:56`）——然后执行三列只读查询：`psql "${RN_TARGET_PG_URL:?}" -At -c "select coalesce((select data_type||'/'||is_nullable||'/'||(column_default is null) from information_schema.columns where table_schema='public' and table_name='mega_content_links' and column_name='source_block_id'),'absent'), (select count(*) from drizzle.__drizzle_migrations where hash='<H>'), (select count(*) from drizzle.__drizzle_migrations where hash='<H>' and created_at=<W>)"`。输出三列依次为：列定义（不存在为 `absent`）、账本中本迁移哈希 `<H>` 的总行数、以及账本中同时匹配 `<H>` 且 `created_at=<W>` 的行数。判定只有三种。**三列全部说已应用**——输出精确等于 `text/YES/true|1|1`（即类型 `text`、可空、无默认值严格符合 RN-07-01，且本迁移哈希恰有 1 条账本记录且其 `created_at` 精确等于 `_journal.json` 的 `<W>`）：本迁移已正确应用，无需处理，把输出登记到证据。**三列全部说未应用**——输出精确等于 `absent|0|0`：显式绑定同一目标库执行 `DATABASE_URL="${RN_TARGET_PG_URL:?}" pnpm --filter @megaui/database db:migrate`（报错即停止，不再重试），随后对同一 `"${RN_TARGET_PG_URL:?}"` 再执行上述同一条三列只读查询，结果必须精确等于 `text/YES/true|1|1`，否则停止。这一条不要求账本停在哪一项，从更早的版本直接升级、整批回滚的库也属于这种情形。**其它任何组合**——包括 `text/YES/true|1|0`（账本 `created_at` 与 `<W>` 不符，后续运行可能重复执行加列）、列定义不符合 `text/YES/true`（例如 `text/NO/true` 或存在非预期默认值）、列存在而账本无记录、列不存在而账本有记录、哈希行数大于 `1`，或查询报错：立即停止，不重跑，登记现状，确认 schema 与账本差异后以新的前向迁移或运维订正处理。这项诊断只回答「本迁移是否按预期定义与时间戳成功应用」：重跑之后输出仍非 `text/YES/true|1|1`（例如账本末行是部署的 journal 里没有的更晚记录，迁移器因此跳过了本迁移）同样落在「停止」。部署顺序：先停写旧版可写 Web、再执行迁移、最后切换新版 Web；旧版本 Web 在新 schema 上的写入（仅在异常回退到旧版 Web 时发生）由 RN-07-10（不提供 `source_block_id` 的插入）覆盖。用户影响：既有链接数据保留；停写旧版 Web 至新版 Web 接管期间，用户暂时无法保存更改。迁移文件按 `packages/database` 的既有流程（`db:generate`）生成；生成结果的编号或文件名与本卡不同时，先做规范性修订再提交。

**Security and privacy:** 继承 GC-07、GC-11

**Performance budget:** 继承 GC-10

**Estimated scope:** M（落点 3 个：`packages/database/drizzle/`、`packages/database/drizzle/meta/`、`packages/database/src/schema/mega/`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-01`

**C/D coverage from:** `RN-23`（版本化的 C 与 D 继承自唯一发布点 RN-23；本卡按模板 G-12 megaui 成员推送变体推送 megaui `main`，推送门是本卡自己的 D 项，推送的 SHA 与 `quality` run 登记在「实施证据汇总」，REL-01 引用该登记）

**Granularity:** `type=migration; axis=链接索引的来源块列迁移; recovery=前滚：保留已应用的迁移文件，以新的前向迁移修复；列为可空，旧读写路径不受影响; complete=yes; self-contained=yes; AC=26/8@EX-10; VER=1/8; landing=3; prod-files=4; scope=M; deps=RN-41; writeset=序列化于 RN-41; release=REL-01 plan child; split-from=N/A; exception=EX-10`

### Task RN-42: 保存时提取并写入链接的来源块

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`（2026-11-30 12:00:21 UTC）

**Description:** 链接索引的重建在 `links.ts` 内部为每条链接求出包含它的最近一层 `mega-block`（文档保存校验要求每个 `mega-block` 都带块 ID）；来源类型为文档时把这个块的 ID 写入 `source_block_id`。普通引用（`mega-ref`）、块引用（`mega-block-ref`）与块嵌入（`mega-embed` 的两种已保存表示）三条提取分支都要带上来源块。没有包含块的引用（包括根级引用以及位于根级叶子块如根级 `mega-table-block` 中、外层没有 `mega-block` 的引用）照常保留，该列为 NULL（不进入来源块定位，回落为文档级链接）；文档以外的来源类型（CL 正文、CL 评论、行内评论及其回复等）经同一写入函数重建时，该列一律保持 NULL。公开接口不变：从包根导出的 `extractRefsFromEditorState` 的返回形状、`ExtractedContentLink` 与 `LinksRepo` 类型都不改，`LinksRepo.rebuildForSource` 返回的各项也仍只有原有三个键；来源块只出现在 `links.ts` 内部供写入函数使用的提取结果里。既有各列的值与行的排序规则不变（目标与摘要都相同的多条引用仍按遍历顺序取得序号）。保存路径分三种情形：提供 `body` 的保存总会重建，所以用相同正文再保存一次即可补齐升级前留下的 NULL 行；省略 `body` 的保存本身不重建，但它返回前会读取文档：读取时若正文需要规范化（`normalizeDocBodyJson` 返回 `migrated`）或 `body_format_version` 不是当前值，就在加锁并重读后做既有的惰性升级并重建，否则链接行保持不动；真正的旧段落树（根下没有任何块节点）沿用既有规范化，被折叠为一个纯文本块，其中的结构化引用随之消失，升级后没有可以带来源块的链接行——本卡不改变这一结果。唯一行为轴：来源块的提取与写入。

**Split:** 自 RN-07 拆出（G-09，见「修订历史」）。

**Out of scope:** 读取该列的接口与界面（RN-43、RN-37）；回填未重建的旧行（DEFER-RN-08）；旧段落树规范化时保留结构化引用；没有块 ID 的 `mega-block`（文档保存校验不允许这种正文，本卡不为它定义来源块）。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 提取结果不含来源块；遍历只把 `mega-block` 节点当作上下文；三种节点各有一条提取分支；每次引用产生一行，不去重；结果按目标类型、目标 ID、摘要排序，行 ID 含排序后的序号 | `packages/engine/src/services/docs/links.ts:46-50`、`:119-188`（`mega-ref` `:137-147`，`mega-block-ref` `:150-163`，`mega-embed` `:165-173`，排序 `:180-187`）、`:190-192`、`:233-234` |
| 块嵌入有两种已保存的表示：当前序列化为 `text` 加 `targetDocId`，旧数据为 `embed` 对象 | `packages/engine/src/services/docs/links.ts:165-166`；`packages/content/src/nodes/embed-node.ts:112-121` |
| 链接行按来源整体删除后重建，所有来源类型共用同一写入函数；每次重建都取新的 `createdAt` | `packages/engine/src/services/docs/links.ts:219-245`（`:231`、`:240`）、`:254-256` |
| 文档以外的写入方：CL 正文、CL 评论、行内评论、行内评论的回复 | `packages/engine/src/services/cls/cls.ts:171`、`:305`、`:387`、`:471`；`packages/engine/src/services/cls/inline.ts:141`、`:286`、`:327` |
| 提供 `body` 的保存即重建索引（正文相同也重建）；省略 `body` 的保存不重建，但返回时调用 `loadDoc` | `packages/engine/src/services/docs/docs.ts:379`、`:386`、`:411-432`、`:482` |
| 读取时的升级条件是「规范化结果为 `migrated`，或存储的版本号不是当前值」；满足时加锁、重读并再次判断，然后升级并重建索引 | `packages/engine/src/services/docs/docs.ts:148-154`、`:155-180`、`:182-202` |
| 规范化对根下已有块节点的正文、以及根下直接含 `mega-` 节点的正文都原样返回（`migrated` 为假）；根下只有段落等非块节点的旧正文被折叠为一个纯文本块 | `packages/engine/src/services/docs/body-format.ts:93-99`、`:101-118`、`:120-125`（`:47-66`） |
| `extractRefsFromEditorState`、`createLinksRepo`、`ExtractedContentLink`、`LinksRepo` 从包根导出；仓库的 `rebuildForSource` 把写入函数得到的提取项原样返回；现有用例按精确形状断言提取结果，并要求根节点下没有包含块的已解析块引用被保留 | `packages/engine/src/index.ts:63`、`:70`、`:96-97`；`packages/engine/src/services/docs/links.ts:207-211`、`:244`、`:254-256`；`packages/engine/src/services/docs/links.test.ts:67-68`、`:71-81` |
| 文档保存校验要求每个 `mega-block` 带块 ID；块索引收录所有带块 ID 的 `mega-block`，所以写入的来源块在同一次保存重建的块索引中有对应的行 | `packages/engine/src/services/docs/validation.ts:167-171`；`packages/engine/src/services/docs/blocks.ts:72-81`、`:104-114`；`packages/engine/src/services/docs/docs.ts:128-129` |

**Acceptance criteria（门族判据规范，EX-11）:** 下列每条判据对应一个名称以其编号开头的具名用例；单独运行一条时，Vitest 加 `-t '<编号>'`，Playwright 经联调脚本透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`。验收以「Verification」中的整文件运行为准，任何一条不通过即整卡不达标。

- [x] **RN-42-01** 文档来源：外层块里先有一个子块（其中引用 X），子块之后外层块自己的内容里再引用 Y——X 的行的 `source_block_id` 是子块的 ID，Y 的行是外层块的 ID（进入子块不沿用外层，离开子块不沿用子块）。〔`links.test.ts`；2 项谓词〕
- [x] **RN-42-02** 文档来源、`mega-block-ref`：该行的 `source_block_id` 是引用所在块的 ID，不是被引用的目标块 ID。〔`links.test.ts`；1 项谓词〕
- [x] **RN-42-03** 文档来源、块嵌入的两种已保存表示（`embed` 对象；`text` 加 `targetDocId`）各一条：两行的 `source_block_id` 都是嵌入所在块的 ID。〔`links.test.ts`；2 项谓词〕
- [x] **RN-42-04** 同一块内对同一目标的两次引用产生两行，两行的 `source_block_id` 都是该块的 ID。〔`links.test.ts`；1 项谓词〕
- [x] **RN-42-05** 没有任何外层 `mega-block` 的引用（2 个夹具 × 2 断言，逐一断言）：① 根节点下的已解析块引用；② 根级 `mega-table-block`（其自身序列化了 `blockId`、外层无 `mega-block`）单元格内的已解析引用——两种情形均保留对应链接行，且 `source_block_id` 为 NULL（不得误取表格节点的 `blockId`）。〔`links.test.ts`；4 项谓词〕
- [x] **RN-42-06** 目标与摘要都相同、位于两个不同块的两条引用，文档中先出现的块的 ID 字典序较大：行 ID 序号为 0 的行记录先出现的块，序号为 1 的行记录后出现的块（没有按来源块重新排序）。〔`links.test.ts`；1 项谓词〕
- [x] **RN-42-07** 对 `megaContentContainerTypes` 中除 `doc` 外的全部 10 种容器类型（含 `cl`、`cl_comment`、`inline_comment`、`reply`、`issue`、`issue_comment`、`doc_comment`、`chat_message`、`agent_message`、`release_note`），用引用确有包含块的正文经同一写入函数重建：所有行的 `source_block_id` 均为 NULL。〔`links.test.ts`；10 项谓词〕
- [x] **RN-42-08** 固定系统时间（只替换 `Date`）后，第 1 条的文档行与上一条的非文档行（2 组行逐一断言），除 `source_block_id` 外各列（`id`、来源类型、来源 ID、目标类型、目标 ID、`context_summary`、`created_at`）等于夹具中按既有规则写明的期望值。〔`links.test.ts`；2 项谓词〕
- [x] **RN-42-09** 公开的返回形状不变：`extractRefsFromEditorState` 与 `createLinksRepo().rebuildForSource` 对含包含块的同一正文返回严格相等的数组，各项只有 `targetKind`、`targetId`、`contextSummary` 三个键。〔`links.test.ts`；2 项谓词〕
- [x] **RN-42-10** 当前格式的正文：`saveDoc` 提供 `body` 后，该文档链接行的 `source_block_id` 等于引用所在块的 ID。〔`docs.test.ts`；1 项谓词〕
- [x] **RN-42-11** 把该文档链接行的 `source_block_id` 置为 NULL（模拟升级前留下的行）后，以相同正文再次保存（提供 `body`）：该列被补齐为引用所在块的 ID。〔`docs.test.ts`；1 项谓词〕
- [x] **RN-42-12** 正文无需规范化且 `body_format_version` 为当前值时，省略 `body` 的保存（只改标题）前后，该文档链接行的全部列逐行相等（夹具事先把 `source_block_id` 置为 NULL，保存后仍为 NULL）。〔`docs.test.ts`；1 项谓词〕
- [x] **RN-42-13** 起始状态：正文是含块与已解析引用的有效块树，`body_format_version` 置为旧值，该文档已有链接行的 `source_block_id` 置为 NULL（读取前先确认为 NULL）。调用一次读取入口触发惰性升级后，同一条引用的链接行的 `source_block_id` 等于引用所在块的 ID。〔`docs.test.ts`；1 项谓词〕
- [x] `Docs and compatibility impact` 所列文件均已更新，并在「实施证据汇总」逐文件登记路径与核对结果（ER-06 同卡强制门，不计入 AC 上限）。

**Verification:**

- [x] `CI=true DATABASE_URL="$RN_PG_URL" pnpm vitest run packages/engine/src/services/docs/links.test.ts --reporter=verbose`：用例 RN-42-01 等 9 个（01、02、03、04、05、06、07、08、09） 全部出现、通过且未被跳过
- [x] `CI=true DATABASE_URL="$RN_PG_URL" pnpm vitest run packages/engine/src/services/docs/docs.test.ts --reporter=verbose`：用例 RN-42-10 等 4 个（10、11、12、13） 全部出现、通过且未被跳过

**Dependencies:** RN-07（前一张卡；消费：`mega_content_links.source_block_id` 列与 Drizzle 表定义中的 `sourceBlockId`）

**Deliverables:** N/A

**Implementation write set:** `packages/engine/src/services/docs/links.ts`、`packages/engine/src/services/docs/links.test.ts`、`packages/engine/src/services/docs/docs.test.ts`、`docs/implementation/embed-references.md`、`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** `docs/implementation/embed-references.md`

**Rollback mode:** `revert`

**Migration and rollback:** N/A：无 schema 迁移

**Security and privacy:** 继承 GC-07、GC-11

**Performance budget:** 继承 GC-10

**Estimated scope:** S（落点 1 个：`packages/engine/src/services/docs/`；1 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-01`

**C/D coverage from:** `RN-23`（版本化的 C 与 D 继承自唯一发布点 RN-23；本卡按模板 G-12 megaui 成员推送变体推送 megaui `main`，推送门是本卡自己的 D 项，推送的 SHA 与 `quality` run 登记在「实施证据汇总」，REL-01 引用该登记）

**Granularity:** `type=implementation; axis=来源块的提取与写入; recovery=revert 本卡提交；已写入的 `source_block_id` 值留在库中，旧代码不读取它; complete=yes; self-contained=yes; AC=29/8@EX-11; VER=2/8; landing=1; prod-files=1; scope=S; deps=RN-07; writeset=序列化于 RN-07; release=REL-01 plan child; split-from=RN-07; exception=EX-11`

### Task RN-08: 按来源批量读取块的祖先路径

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`（2026-11-30 12:15:54 UTC）

**Description:** 在 `blocks.ts` 新增包内函数 `listBlockAncestorPaths`（参数为 `database` 与一组键）：给定一组互不相同的 `(source_type, source_id, block_id)`，返回与输入键按位置一一对应的结果数组 `(string[] | null)[]`——可定位时是祖先摘要数组，不可定位时是 `null`；各键的结果互不影响，同一批里某个键不可定位不改变其它键的结果。它不加入 `BlocksRepo` 接口，也不从包根导出，由 `links.ts` 用调用方已有的 `database` 直接调用，所以现有的 `BlocksRepo` 实现与公开类型都不受影响。可定位的条件按复合键判定：请求的块在索引中，并且沿父块 ID 能在同一 `(source_type, source_id)` 内逐级找到每一级祖先，直到根块。路径沿用块索引原有的规则：按外层到内层排列，只收录摘要非空的祖先；祖先存在但摘要为 NULL 时该祖先不进入路径，块仍然可定位，所以祖先摘要全部为空的非根块与根块一样得到空数组。读取预算：取回的数据量不随兄弟块数量增长（以应用收到的查询结果衡量）；一次调用最多接受 200 个键，超过时抛出 `RangeError`，由调用方分批（RN-43）；一次调用至多发出 2 条 SQL；每个键至多上溯 64 层祖先，上溯 64 层后仍未到根即判为不可定位，这同时保证索引行异常（例如父链成环）时读取会终止。64 是本函数的读取预算，不等同于保存校验的深度上限。唯一行为轴：祖先路径的批量读取。

**Split:** 拆出 RN-37、RN-43（G-09，见「修订历史」）。

**Out of scope:** 反向链接接口的响应（RN-43）；权限过滤与键的去重（由调用方在调用前完成，RN-43）；修改 `BlocksRepo` 接口或包根导出；数据库内部的扫描方式与查询计划（本卡只对取回的数据量、SQL 条数与上溯层数作出承诺）；祖先超过 64 层的链上，预算之外的行是否被取回（本卡只承诺该键的结果为 `null` 且读取终止）；键数超限或键集为空的调用是否发出 SQL（内部细节；调用方 RN-43 在没有键时不调用本函数）。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 块索引持久化父块 ID、深度与摘要，提取结果中的 `pathParts` 不入库；原有的路径规则只收录非空摘要，空摘要入库为 NULL | `packages/engine/src/services/docs/blocks.ts:104-114`（`:105-106`）、`:173-186`（`:182`） |
| 块身份只在 `(source_type, source_id, block_id)` 内唯一；父块 ID 没有外键 | `packages/database/src/schema/mega/mega-content.ts:96-114`（`:100`、`:110-114`） |
| CL 等其它容器的块写入同一张块索引表 | `packages/engine/src/services/cls/cls.ts:172` |
| 现有读取按来源取出全部块 | `packages/engine/src/services/docs/blocks.ts:210-223` |
| `BlocksRepo` 是从包根导出的接口，也是现有服务函数的入参；这些函数已经持有 `database` | `packages/engine/src/services/docs/blocks.ts:145-153`；`packages/engine/src/index.ts:87`；`packages/engine/src/services/docs/links.ts:659-667` |
| 一个目标的反向链接行数没有上限（读取不带 `limit`），所以批量读取需要自己的键数上限 | `packages/engine/src/services/docs/links.ts:258-268` |
| 保存校验的深度上限 64 从 Lexical 根节点（深度 0）起算，文本等普通子节点也各计一层，所以它不是块祖先层数的精确上限，而且它只约束文档的保存，CL 正文等其它容器写入同一张块索引时不经过它；本卡的测试直接向块索引写入超深的链 | `packages/engine/src/services/docs/validation.ts:149-150`、`:235`、`:274`；`packages/engine/src/services/cls/description.ts:45-47`；`packages/engine/src/services/cls/cls.ts:471` |
| Drizzle 的事务经 `connect()` 取得独立的客户端并在它上面执行查询，只包装连接池的 `query` 会漏记这些 SQL | `packages/database/node_modules/drizzle-orm/node-postgres/session.js:112-114`、`:180-182` |

**Acceptance criteria（门族判据规范，EX-12）:** 下列每条判据对应一个名称以其编号开头的具名用例；单独运行一条时，Vitest 加 `-t '<编号>'`，Playwright 经联调脚本透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`。验收以「Verification」中的整文件运行为准，任何一条不通过即整卡不达标。

- [x] **RN-08-01** 嵌套块：返回它全部祖先的非空摘要，顺序为外层到内层。〔`blocks.test.ts`；1 项谓词〕
- [x] **RN-08-02** 根块（没有父块）可定位，路径为空数组。〔`blocks.test.ts`；1 项谓词〕
- [x] **RN-08-03** 某一级祖先存在但摘要为 NULL：该祖先不出现在路径中，其余祖先的顺序不变，块仍可定位。〔`blocks.test.ts`；1 项谓词〕
- [x] **RN-08-04** 祖先摘要全部为 NULL 的非根块：可定位，路径为空数组。〔`blocks.test.ts`；1 项谓词〕
- [x] **RN-08-05** 两篇文档含相同的块 ID 与父块 ID、祖先摘要不同：两篇文档的键各自只取自自己的 `source_id`。〔`blocks.test.ts`；2 项谓词〕
- [x] **RN-08-06** 文档与 CL 共用来源 ID、块 ID 与父块 ID、祖先摘要不同：文档与 CL 的键各自只取自自己的 `source_type`。〔`blocks.test.ts`；2 项谓词〕
- [x] **RN-08-07** 依次构造并分别执行两组直接写入块索引的夹具（第一组执行完毕并清空块索引后再写入第二组，避免触发 `(source_type, source_id, block_id)` 唯一索引冲突）：两组中请求的块与它各级祖先的行（键、父块 ID、摘要）逐值相同，第二组只在同一父块下多出 500 个无关兄弟行——两次调用取回的查询结果序列化后的总长度相等（记录测试连接实际执行的每条 SQL 及其返回行：连接池的 `query` 与经 `connect()` 取得的客户端的 `query` 都计入、不得使用显式事务且全部语句含事务控制均计入，不重复计数）。〔`blocks.test.ts`；1 项谓词〕
- [x] **RN-08-08** 四种调用——只请求一个根块、只请求一个恰有 64 层祖先的块、200 个键属于 1 个来源、200 个键分属多个来源（后两种的键里都有根块与 64 层的块）——各自返回预期路径**且**发出的全部 SQL（不得使用显式事务，实际执行的全部语句含事务控制在内）是 1 条或 2 条（按上一条的方式在实际执行查询的一层计数；4 种调用 × 2 断言）。〔`blocks.test.ts`；8 项谓词〕
- [x] **RN-08-09** 传入 201 个键：抛出 `RangeError`。〔`blocks.test.ts`；1 项谓词〕
- [x] **RN-08-10** 恰有 64 层祖先的块（各层摘要非空，夹具直接写入块索引）：可定位，路径含 64 段。〔`blocks.test.ts`；1 项谓词〕
- [x] **RN-08-11** 有 65 层祖先的块：结果为 `null`。〔`blocks.test.ts`；1 项谓词〕
- [x] **RN-08-12** 同一批里有 5 个键：① 可定位的块；② 不在索引中的块；③ 父链中断的文档块 A（另在**另一个 `source_id`** 中写入一条与缺失父块同 `block_id`、带可识别摘要的文档干扰行，检出跨 `source_id` 按裸 `block_id` 补查）；④ 父链中断的文档块 B（另在**同 `source_id`、同缺失父块 `block_id`、不同 `source_type`（`cl`）** 中写入一条带可识别摘要的 CL 干扰行，检出断链后仅按 `(source_id, block_id)` 补查）；⑤ 父链成环的块（两个块互为父块，夹具直接写入块索引）。调用正常返回，五个键的结果依次是该块的路径、`null`、`null`、`null`、`null`（均不得返回任一干扰行的摘要）。〔`blocks.test.ts`；5 项谓词〕
- [x] `Docs and compatibility impact` 所列文件均已更新，并在「实施证据汇总」逐文件登记路径与核对结果（ER-06 同卡强制门，不计入 AC 上限）。

**Verification:**

- [x] `CI=true DATABASE_URL="$RN_PG_URL" pnpm vitest run packages/engine/src/services/docs/blocks.test.ts --reporter=verbose`：用例 RN-08-01 等 12 个（01、02、03、04、05、06、07、08、09、10、11、12） 全部出现、通过且未被跳过

**Dependencies:** RN-42（前一张卡；只为串行化共写的计划与索引文件，不消费其产物）

**Deliverables:** N/A

**Implementation write set:** `packages/engine/src/services/docs/blocks.ts`、`packages/engine/src/services/docs/blocks.test.ts`、`docs/implementation/embed-references.md`、`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** `docs/implementation/embed-references.md`

**Rollback mode:** `revert`

**Migration and rollback:** N/A：无 schema 迁移

**Security and privacy:** 继承 GC-07、GC-11

**Performance budget:** 取回的数据量不随兄弟块数量增长；每个键至多上溯 64 层祖先；一次调用至多 200 个键、不得使用显式事务，实际执行的全部 SQL 语句（含事务控制在内）至多 2 条。

**Estimated scope:** S（落点 1 个：`packages/engine/src/services/docs/`；1 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-01`

**C/D coverage from:** `RN-23`（版本化的 C 与 D 继承自唯一发布点 RN-23；本卡按模板 G-12 megaui 成员推送变体推送 megaui `main`，推送门是本卡自己的 D 项，推送的 SHA 与 `quality` run 登记在「实施证据汇总」，REL-01 引用该登记）

**Granularity:** `type=implementation; axis=祖先路径的批量读取; recovery=revert 本卡提交; complete=yes; self-contained=yes; AC=25/8@EX-12; VER=1/8; landing=1; prod-files=1; scope=S; deps=RN-42; writeset=序列化于 RN-42; release=REL-01 plan child; split-from=N/A; exception=EX-12`

### Task RN-44: 反向链接的来源资格过滤

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`（2026-11-30 12:31:17 UTC）

**Description:** 反向链接与块引用计数共用的来源过滤增加一项检查：来源文档已软删除时，该来源不合格。过滤的结果因此是：文档来源在来源文档不存在、已软删除或当前用户不可读时整条丢弃；文档评论来源按它所属的文档同样判定，评论记录查不到时也丢弃；Issue、CL 及其评论等其它来源没有权限模型，沿用既有的直接放行。这一过滤同时作用于两条反向链接路由背后的 `listDocBacklinks`、`listBacklinks`（含 `kind=issue` 与 `kind=cl` 分支）与 `countReadableBlockReferences`，所以已软删除的来源既不出现在反向链接响应里，也不计入块引用计数。不存在与不可读这两种情形目前已经被过滤，本卡用判据把它们一并固定下来。下文的「过滤夹具」指同一次请求里有四个文档来源，每个来源各有两条引用：一条引用目标文档 T 本身，一条是指向 T 的块 B 的块引用（反向链接分别读取这两组行，再合并过滤）。四个来源是：一个可读，一个的链接行指向不存在的文档，一个已软删除而链接行仍在，一个被显式拒绝（`mega_doc_collaborators` 中该读者的角色不是 owner、editor、viewer 之一）；读者不是这些来源文档的作者，目标文档对该读者可读；条目归属按 `(sourceType, sourceId)` 判定，不按标题文字。本卡不改响应的字段与地址。唯一行为轴：反向链接的来源资格过滤。

**Split:** 自 RN-43 拆出（G-09，见「修订历史」）。

**Out of scope:** 来源块定位与祖先读取（RN-43、RN-08）；页面展示（RN-06、RN-37）；Issue 与 CL 来源的权限模型（沿用现状，直接放行）；来源资格判定与随后读取来源标题、摘要之间的并发一致性（它们是各自独立的数据库读取，沿用既有的做法：请求进行中才被撤权或删除的来源，可能仍出现在这一次响应里）。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 来源过滤只对文档与文档评论按读取权限过滤（文档评论先查评论记录，查不到即丢弃，查到则按父文档判定），其它来源直接放行；块引用计数与两个反向链接入口共用这个函数 | `packages/engine/src/services/docs/links.ts:600-642`（文档 `:623-626`，文档评论 `:627-637`，放行 `:638-639`）、`:645-656`、`:673`、`:713` |
| 权限角色查询按 ID 查文档，不检查 `deletedAt`，所以已软删除的来源目前仍被视为可读；文档不存在时抛出未找到，被过滤函数当作不可读 | `packages/engine/src/services/acl.ts:56-61`；`packages/engine/src/services/docs/links.ts:612-618` |
| `deleteDoc` 在同一个事务里软删除文档并清空它的链接行与块索引，所以「已软删除而链接行仍在」不会由这条删除路径产生，只会来自绕过它写入的数据；夹具因此直接写库构造 | `packages/engine/src/services/docs/docs.ts:108-127`、`:542-555` |
| 链接行的写入方只有文档、CL、CL 评论、行内评论及其回复，目前没有写入方为文档评论建立链接行；文档评论来源的夹具同样直接写入链接行 | `packages/engine/src/services/docs/docs.ts:128`；`packages/engine/src/services/cls/cls.ts:171`、`:305`、`:387`、`:471`；`packages/engine/src/services/cls/inline.ts:141`、`:286`、`:327` |
| 文档作者总是 `owner`；其他登录用户没有协作者行时得到 `admin` 角色（可读），协作者行的角色不属于 owner、editor、viewer 时得到 `none`（不可读） | `packages/engine/src/services/acl.ts:27-33`、`:40-47`、`:62`、`:74-75` |
| 现有用例只覆盖「链接行指向不存在的文档时不计数」；`strangerView` 用例里读者没有协作者行，期望来源可见，不能充当不可读来源的反例 | `packages/engine/src/services/docs/links.test.ts:187-195`、`:429-430` |
| 通用入口只在目标为文档时委托 `listDocBacklinks`，Issue 与 CL 目标在另一条分支里调用同一个过滤函数；CL 目标先把它的各个别名上的链接行合并再过滤 | `packages/engine/src/services/docs/links.ts:315-326`、`:548-552`、`:668-674`、`:683-714` |

**Acceptance criteria:** 下列每条判据对应一个名称以其编号开头的具名用例；单独运行一条时，Vitest 加 `-t '<编号>'`，Playwright 经联调脚本透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`。

- [x] **RN-44-01** 过滤夹具：`listDocBacklinks` 响应中文档来源条目的 `(sourceId, targetBlockId)` 多重集恰为可读来源的两条（一条指向 T，一条指向块 B；单一多重集相等断言同时覆盖不存在、已软删除、被显式拒绝来源均无条目）。〔`links.test.ts`；1 项谓词〕
- [x] **RN-44-02** 文档评论来源按父文档判定：同一读者（不是这些文档的作者）面对父文档可读、被显式拒绝、已软删除的三条评论，以及评论记录已不存在而链接行仍在的一条，响应中出现的评论来源多重集恰为父文档可读的那一条（单一多重集相等断言）。〔`links.test.ts`；1 项谓词〕
- [x] **RN-44-03** `countReadableBlockReferences` 只计可读来源：同一目标块上有可读来源的 1 条、被显式拒绝来源的 2 条、已软删除来源的 4 条块引用时，结果为 1（单一标量相等断言）。〔`links.test.ts`；1 项谓词〕
- [x] **RN-44-04** `listBacklinks` 的 `kind=cl`：该 CL 的不同别名上分别有已软删除的文档来源、可读的文档来源与一条 CL 评论来源的引用，响应的 `(sourceType, sourceId)` 多重集恰为可读的文档来源与那条 CL 评论（非文档来源照旧放行；单一多重集相等断言）。〔`links.test.ts`；1 项谓词〕
- [x] **RN-44-05** `listBacklinks` 的 `kind=issue`：引用该 Issue 的可读、已软删除、被显式拒绝三个文档来源中，响应里的文档来源多重集恰为可读的那一个（单一多重集相等断言）。〔`links.test.ts`；1 项谓词〕
- [x] `Docs and compatibility impact` 所列文件均已更新，并在「实施证据汇总」逐文件登记路径与核对结果（ER-06 同卡强制门，不计入 AC 上限）。

**Verification:**

- [x] `CI=true DATABASE_URL="$RN_PG_URL" pnpm vitest run packages/engine/src/services/docs/links.test.ts --reporter=verbose`：用例 RN-44-01 等 5 个（01、02、03、04、05） 全部出现、通过且未被跳过

**Dependencies:** RN-08（前一张卡；只为串行化共写的计划与索引文件，不消费其产物）

**Deliverables:** N/A

**Implementation write set:** `packages/engine/src/services/docs/links.ts`、`packages/engine/src/services/docs/links.test.ts`、`docs/implementation/document-page-features.md`、`docs/implementation/embed-references.md`、`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** `docs/implementation/document-page-features.md`、`docs/implementation/embed-references.md`

**Rollback mode:** `forward-only`

**Migration and rollback:** 无 schema 迁移，也不写任何数据。本卡只前滚的原因：撤回过滤会让页面既有的侧栏「块引用来源」列表重新显示已软删除来源的标题与摘要，块引用计数也重新计入它们，所以过滤一旦推送就不 revert。数据不变量：链接行、块索引与文档数据都不被本卡改动。恢复：发现过滤有缺陷时以新的前向提交修复；需要关闭来源块定位时撤回的是 RN-43，本卡保留。恢复验证命令：在修复后的树上运行本卡 Verification 中的 `links.test.ts` 整文件命令，RN-44 的全部用例通过。用户影响：常规删除会清理文档自身的链接行；若库中仍有已软删除文档的来源行，或所属文档已软删除的评论来源，这些条目从反向链接中消失，块引用计数相应减少。

**Security and privacy:** 继承 GC-07：文档来源与文档评论来源按「来源文档存在、未软删除且当前用户可读」过滤，不合格的整条丢弃，不以任何形式回落；Issue 与 CL 来源沿用现状直接放行。

**Performance budget:** 继承 GC-10

**Estimated scope:** M（落点 1 个：`packages/engine/src/services/docs/`；1 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-01`

**C/D coverage from:** `RN-23`（版本化的 C 与 D 继承自唯一发布点 RN-23；本卡按模板 G-12 megaui 成员推送变体推送 megaui `main`，推送门是本卡自己的 D 项，推送的 SHA 与 `quality` run 登记在「实施证据汇总」，REL-01 引用该登记）

**Granularity:** `type=implementation; axis=反向链接的来源资格过滤; recovery=只前滚：过滤推送后不 revert，缺陷以新的前向提交修复；关闭来源块定位时撤回 RN-43，本卡保留; complete=yes; self-contained=yes; AC=5/8; VER=1/8; landing=1; prod-files=1; scope=M; deps=RN-08; writeset=序列化于 RN-08; release=REL-01 plan child; split-from=RN-43; exception=N/A`

### Task RN-43: 反向链接接口返回来源块定位

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`（2026-11-30 12:56:27 UTC）

**Description:** 反向链接的文档来源条目在可以定位时返回来源块 ID（`sourceBlockId`）、祖先路径（`sourcePath`）与带块参数的链接 `/docs/<编码后的来源文档 ID>?block=<编码后的来源块 ID>`，否则保持原有的文档级链接并省略两个字段；非文档来源的条目逐字保留已有的 `href`，没有新字段。结果集仍然取自调用方传入的仓库的 `listByTarget`：响应条目来自它返回、并且通过 RN-44 来源资格过滤的行，不会多出它没有返回的行。传入始终返回空集的仓库时响应为空，不会回头去查默认仓库。来源块由 `links.ts` 内部实现：默认的 `createLinksRepo` 在 `listByTarget` 的**同一次 SQL 读取**中一并读取 `source_block_id`，对外构造并只返回纯四键对象 `LinkTargetRow`（`Reflect.ownKeys(row)` 严格恰为四个指定字符串键，不向返回对象增加任何自有字符串键、不可枚举键或 Symbol 键），同时将该行对象引用与对应的 `source_block_id` 写入模块私有 `WeakMap<LinkTargetRow, string | null>`；在 `listDocBacklinks` 中（`links.ts:703-709`）为块引用行展开构造 `{ ...row, targetBlockId, targetBlockSummary }` 副本之前，须先从该模块私有 `WeakMap` 读出原 `row` 绑定的来源块并同步绑定到新构造的副本对象（或写入仅模块私有的 `BacklinkRow` 内部字段），随后由 `presentBacklinks` 读取来源块，**全程只使用调用方传入的 `database` 句柄（严禁绕过入参直接调用全局 `getDb()` 等独立连接）且不再对 `mega_content_links` 发起额外 SQL 查询，也不做四列二次匹配**——从而同时保证文档级引用与块引用均可无损取得来源块，并从根源消除「同毫秒重建把旧行错配到新块」的并发窗口与空仓库回查风险。传入其它 `LinksRepo` 实现（返回未登记于该 `WeakMap` 的行对象）时，条目照旧由它返回的行与 RN-44 的资格过滤决定，安全回落为既有的文档级链接（非文档来源保留既有地址），对非默认实现是否带来源块定位不作承诺。文档、Issue、CL 三种目标都经过这条路径，所以通用入口 `listBacklinks` 的 `kind=issue` 与 `kind=cl` 分支里的文档来源同样得到定位，不只是 `listDocBacklinks`。公开面上唯一的变化是响应条目 `BacklinkItem` 新增两个可选字段 `sourceBlockId` 与 `sourcePath`；`LinksRepo.listByTarget`、它的行类型 `LinkTargetRow` 与 `ExtractedContentLink` 都保持原样，函数签名与已有字段不变。来源资格过滤由 RN-44 提供，本卡不改：定位只在通过过滤的条目上进行，被过滤的来源不回落为文档级条目，它们的键也不送入祖先读取。祖先读取调用 RN-08 的 `listBlockAncestorPaths`：先把可读来源的 `(doc, 来源文档 ID, 来源块 ID)` 去重，再按每批至多 200 个键分批，同一个键只查询一次；同一来源块上的多条引用各自得到条目，引用条数不因去重而减少。下文的「定位夹具」指目标文档 T 与两篇可读的来源文档 S1、S2：两篇来源文档使用相同的块 ID、祖先摘要不同，各有两个祖先不同的嵌套块与一个根块引用 T，其中 S1 的一条是来源块 A 上指向 T 的块 B 的块引用（A、B 的 ID 与文字都不同）；这六条引用的上下文摘要互不相同。另外 S1 还有两个文字相同的块，一个引用 T 本身，一个以块引用指向 T 的块 B：这两条引用由同一次保存写入，上下文摘要相同，仓库 `listByTarget` 公开返回的四列逐值相等，只有来源块与所指目标不同；此外，S1 还包含两个文字完全相同但块 ID 不同的块（`B_twin1`、`B_twin2`），两者均在同一次保存中引用同一个目标文档 T——它们具有完全相同的来源类型、来源 ID、上下文摘要、创建时间与目标，仅 `source_block_id` 不同（用于验证逐行对象 `WeakMap` 绑定使两条条目准确保留各自的来源块 ID 而不串位或重复取首项）。期望条目按既有规则与本卡的定位规则写明：`sourceBlockId` 是该引用所在的来源块，`href` 是 `/docs/<编码后的来源文档 ID>?block=<编码后的来源块 ID>`，`sourcePath` 是该来源文档中该块的祖先摘要（外层到内层，根块为空数组），指向块 B 的条目带 `targetBlockId` 与 B 的摘要，其余条目在服务返回对象上保留既有 `presentBacklinks` 写入的 `targetBlockId: undefined` 与 `targetBlockSummary: undefined` 两个自有属性（经 HTTP JSON 序列化后这两个键缺席）。「过滤夹具」在 RN-44 的同名夹具上给每条链接行各写入一个来源块：四个文档来源各有两条引用（一条引用目标文档 T 本身，一条是指向 T 的块 B 的块引用），每条都带来源块；四个来源是：一个可读，一个的链接行指向不存在的文档，一个已软删除而链接行仍在，一个被显式拒绝（`mega_doc_collaborators` 中该读者的角色不是 owner、editor、viewer 之一）；读者不是这些来源文档的作者，目标文档对该读者可读。页面侧栏的「块引用来源」列表直接使用条目的 `href`，本卡推送后其中的文档来源链接即带 `?block=`：编辑者点击后进入来源块的聚焦子树（既有行为），只读用户在 RN-37 之前仍停在文档顶部；此外在本卡推送后至下张卡 RN-06 推送前的未发布过渡窗口内，Linked References 的分组标题链接仍沿用每组第一条的 `href`（`doc-references.tsx:53,134`），因此会暂时带 `?block=`（已登记于「风险登记」并由 RN-06 收敛为文档根地址）。唯一行为轴：反向链接接口的来源块定位。

**Split:** 自 RN-08 拆出；拆出 RN-44（G-09，见「修订历史」）。

**Out of scope:** 页面展示与跳转（RN-37）；Issue 与 CL 来源的权限模型（沿用现状，直接放行）；反向链接的行数上限与排序（查询没有 `ORDER BY`，本卡不引入顺序契约）；来源资格过滤本身（RN-44）；来源资格判定与随后读取祖先之间的并发一致性（它们是各自独立的数据库读取：请求进行中才被撤权或删除的来源，这一次响应里可能仍带有它的祖先路径）；评论记录或其所属对象缺失时的回落地址（既有行为，本卡不改 `resolveSourcePresentation` 的非文档分支，也不为这些情形新增判据）；传入非默认的 `LinksRepo` 实现（返回未由 `createLinksRepo` 关联到模块私有 `WeakMap` 的行对象）时条目是否带来源块定位（只承诺结果集由该仓库决定并安全回落为文档级链接）；反向链接的过滤与原地编辑（DEFER-RN-06）。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 来源的标题与地址由 `resolveSourcePresentation` 按来源类型生成：文档来源不带块参数；能查到记录的 Issue、CL 分别得到 `/issues/<number>`、`/cls/<publicId>`；能查到记录的 Issue 评论、CL 评论与文档评论各有自己的分支，地址带 `#comment-` 片段；`inline_comment` 与 `reply` 落入默认分支，地址是 `/docs` | `packages/engine/src/services/docs/links.ts:438-521`（文档 `:445-452`，Issue `:454-471`，CL `:473-477`，Issue 评论 `:479-492`，CL 评论 `:494-501`，文档评论 `:503-516`，默认 `:518-519`） |
| 两个反向链接入口先用来源过滤函数筛掉不合格的来源，再逐行组装条目；祖先读取要加在这一步之后 | `packages/engine/src/services/docs/links.ts:600-642`、`:673-674`、`:713-714` |
| 协作者行的角色不属于 owner、editor、viewer 时该读者不可读，文档作者总是可读；过滤夹具的拒绝来源据此构造 | `packages/engine/src/services/acl.ts:40-47`、`:62`、`:74-75` |
| 仓库的按目标读取只取来源类型、来源 ID、摘要与创建时间四列，不带 `limit` 与 `ORDER BY`；`LinksRepo` 从包根导出、`LinkTargetRow` 从 `services/docs/index.ts` 导出；`presentBacklinks` 逐行组装条目并在每个对象上显式写出 `targetBlockId`、`targetBlockSummary`（普通文档引用时值为 `undefined`，经 HTTP JSON 序列化后键才省略） | `packages/engine/src/services/docs/links.ts:194-199`、`:207-211`、`:252-268`、`:575-591` |
| 两个入口都从包根导出，链接行都读自调用方传入的仓库的 `listByTarget`。通用入口只在目标为文档时委托 `listDocBacklinks`，Issue 与 CL 目标走另一条分支；文档目标又分两条读取：引用文档本身的行，与引用它某个块的行（其中块引用行在 `:703-709` 经 `{ ...row, targetBlockId, targetBlockSummary }` 展开复制为新对象，若不显式传播 `WeakMap` 绑定则会切断原行对象身份）；两条路由分别调用这两个函数 | `packages/engine/src/index.ts:73-74`；`packages/engine/src/services/docs/links.ts:659-675`（分支 `:668-674`，读取 `:672`）、`:683-715`（两条读取 `:693`、`:698-711`，块引用展开复制 `:703-709`）；`apps/web/lib/adapter/handlers/docs.ts:49-58`、`:71-83` |
| 页面侧栏的块引用来源列表直接用条目的 `href` 生成链接 | `apps/web/app/[lang]/workspace/docs/[docId]/page.tsx:393-397` |
| 契约测试以带会话 Cookie 的请求直接调用路由处理函数；它的夹具自己在 Docker 中建库、执行迁移、签发会话并替换进程的 `DATABASE_URL`，不使用 `$RN_PG_URL`，测试数据要写入夹具的这个库 | `apps/web/tests/contract/mega-content.spec.ts:18-19`、`:29-38`、`:45-49`；`apps/web/tests/helpers/owned-contract.ts:62-83`；`apps/web/tests/helpers/owned-web.ts:380-383` |

**Acceptance criteria（门族判据规范，EX-13）:** 下列每条判据对应一个名称以其编号开头的具名用例；单独运行一条时，Vitest 加 `-t '<编号>'`，Playwright 经联调脚本透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`。验收以「Verification」中的整文件运行为准，任何一条不通过即整卡不达标。

- [x] **RN-43-01** 定位夹具：`listDocBacklinks` 的响应条目按多重集恰等于夹具写明的期望条目（逐条比较 `sourceId`、`contextSummary`、`sourceBlockId`、`sourcePath`、`href`、`targetBlockId`、`targetBlockSummary` 的值，1 项）；其中 S1 中两个同文字、同目标（T）、同一次保存的块（`B_twin1`、`B_twin2`）对应的两条响应条目，其 `sourceBlockId` 多重集恰等于 `{B_twin1, B_twin2}`（互不重复，验证两条同文同目标引用各自保留互不重复的来源块 ID、不漏项且不重复取首项，1 项）；同时在服务返回对象上对普通文档引用条目分别显式断言 `Object.hasOwn(item, "targetBlockId") && item.targetBlockId === undefined`（1 项）与 `Object.hasOwn(item, "targetBlockSummary") && item.targetBlockSummary === undefined`（1 项；HTTP JSON 序列化后的键缺席由 RN-43-14/15 断言，新增的 `sourceBlockId` / `sourcePath` 键缺席由 RN-43-02 及 RN-43-14/15 断言）。〔`links.test.ts`；4 项谓词〕
- [x] **RN-43-02** 回落：来源块列为 NULL、来源块不在块索引中、来源块的父链中断的三条文档来源引用（3 类回落 × 3 断言），每条响应条目的 `href` 均等于 `/docs/<encodeURIComponent(来源文档 ID)>`，且对象上均没有 `sourceBlockId` 键（`!("sourceBlockId" in item)`）也没有 `sourcePath` 键（`!("sourcePath" in item)`）。〔`links.test.ts`；9 项谓词〕
- [x] **RN-43-03** 来源文档 ID 与来源块 ID 含需要转义的字符（夹具直接写入文档行、链接行与块索引，例如 `a b/c` 与 `x&y#z`）时，`href` 等于 `/docs/` 加 `encodeURIComponent(文档 ID)` 加 `?block=` 加 `encodeURIComponent(块 ID)`。〔`links.test.ts`；1 项谓词〕
- [x] **RN-43-04** 非文档来源的条目与本卡之前相同：Issue、CL、CL 评论、Issue 评论、文档评论（其父文档对读者可读）与 `inline_comment` 各一条（6 类来源 × 3 项独立断言），每条分别断言：① `href` 依次精确等于 `/issues/<number>`、`/cls/<publicId>`、`/cls/<publicId>#comment-<编码后的评论 ID>`、`/issues/<number>#comment-<编码后的评论 ID>`、`/docs/<编码后的文档 ID>#comment-<编码后的评论 ID>`、`/docs`；② 无 `sourceBlockId` 键（`!("sourceBlockId" in item)`）；③ 无 `sourcePath` 键（`!("sourcePath" in item)`）（Issue、Issue 评论与文档评论的链接行由夹具直接写入）。〔`links.test.ts`；18 项谓词〕
- [x] **RN-43-05** `listBacklinks` 的 `kind=cl`（Issue 与 CL 目标共用的读取分支）：该 CL 的两个不同别名上分别有一个可读文档来源与一个已软删除文档来源的引用，各带不同的来源块——响应中的文档来源条目只有可读来源的一条（已软删除来源被过滤，1 项），且它的 `sourceBlockId`、`sourcePath` 与 `href` 等于它的来源块的 ID、祖先摘要数组与 `/docs/<编码后的来源文档 ID>?block=<编码后的块 ID>`（1 项）。〔`links.test.ts`；2 项谓词〕
- [x] **RN-43-06** 过滤夹具（文档目标）：一次请求中送入祖先读取的键集合恰为可读来源两条引用的键；指向不存在文档的、已软删除的、被显式拒绝的来源的键都不在其中（记录 `listBlockAncestorPaths` 每次调用的键；用保留真实实现的 `vi.mock` 包装 `./blocks` 的这个导出）。〔`links.test.ts`；1 项谓词〕
- [x] **RN-43-07** 上面那次 `kind=cl` 请求中，送入祖先读取的键集合恰为可读来源的键（已软删除来源在另一个别名上，它的键不在其中）。〔`links.test.ts`；1 项谓词〕
- [x] **RN-43-08** 一次文档目标的请求里共 201 条引用、只有 200 个不同的来源块；引用分布在指向 T 的与指向块 B 的两组行中，重复的那个来源块在两组里各出现一次——祖先读取恰好调用 1 次，且收到的正是这 200 个键。〔`links.test.ts`；2 项谓词〕
- [x] **RN-43-09** 201 个不同的来源块、其中两个各多引用一次（共 203 条引用）：祖先读取恰好调用 2 次，且两次的键合在一起正是这 201 个键、没有键出现两次。〔`links.test.ts`；2 项谓词〕
- [x] **RN-43-10** 上一条夹具的响应中，每个来源块的条目数等于它的引用条数（两个多引用一次的块各 2 条，其余各 1 条，共 203 条）。〔`links.test.ts`；1 项谓词〕
- [x] **RN-43-11** 请求中文档来源的链接行 `source_block_id` 都为 NULL 时，祖先读取一次也不调用。〔`links.test.ts`；1 项谓词〕
- [x] **RN-43-12** 结果集由传入的仓库决定：对 `listDocBacklinks`（文档目标）与 `listBacklinks` 的 `kind=issue`（非文档目标）分别执行两组注入夹具——① 注入 `listByTarget` 只返回库中部分行的 `LinksRepo`，响应条目均恰好对应它返回的行、库表中它没有返回的行不出现（2 项）；② 注入 `listByTarget` 始终返回空集的 `LinksRepo`，在 `links.test.ts` 本文件内自建连接池及 `connect()` 客户端的 SQL 记录包装（不依赖 `blocks.test.ts` 的私有辅助函数，同一条经连接池转交客户端执行的 SQL 不重复计数 [沿用 `RN-08-07` 口径]，按不区分大小写的 `/\bselect\b[\s\S]*\bmega_content_links\b/i` 识别并统计对 `mega_content_links` 的 SELECT 查询），分别断言两个入口均返回空集（2 项），且在整个请求期间匹配上述规则的 `mega_content_links` SQL 读取次数均为 0（2 项，证明不会回查默认仓库；目标存在性、ACL 与目标块索引的正常读取照常允许）。〔`links.test.ts`；6 项谓词〕
- [x] **RN-43-13** 公开类型（由完成契约 CMD-01 编译）：没有 `sourceBlockId` 与 `sourcePath` 的旧形状对象仍可赋给包根导出的 `BacklinkItem`。〔`links.test.ts`；1 项谓词〕
- [x] **RN-43-14** `GET /api/mega/docs/<编码后的 T>/backlinks`（登录态）的 JSON 条目按多重集等于夹具写明的期望条目（含 HTTP JSON 序列化后的键缺席断言）。夹具有三条文档来源引用：来源块 A 上指向 T 的块 B 的引用（`sourceBlockId` 为 A，`href` 为 `/docs/<编码后的来源文档 ID>?block=<编码后的 A>`，`sourcePath` 为 A 的祖先摘要数组，`targetBlockId` 为 B，`targetBlockSummary` 为 B 的摘要）；根块上的引用（`sourcePath` 为 `[]`，JSON 中无 `targetBlockId`/`targetBlockSummary` 键）；来源块列为 NULL 的引用（文档级 `href`，JSON 中无 `sourceBlockId`、`sourcePath`、`targetBlockId`、`targetBlockSummary` 键）。〔`mega-content.spec.ts`；1 项谓词〕
- [x] **RN-43-15** `GET /api/mega/links/backlinks?kind=doc&id=<编码后的 T>` 对同一个 T 返回的条目与上一路由按多重集相等（保留重复次数，不比较顺序）。〔`mega-content.spec.ts`；1 项谓词〕
- [x] **RN-43-16** 公开类型（由 CMD-01 编译）：包根导出的 `BacklinkItem` 上 `sourceBlockId` 与 `sourcePath` 的读取类型分别恰为 `string | undefined` 与 `string[] | undefined`（类型相等断言）。〔`links.test.ts`；2 项谓词〕
- [x] **RN-43-17** 公开接口类型（由 CMD-01 编译）：由包根导出的 `LinksRepo['listByTarget']` 推导的行类型键集合仍恰为 `sourceType`、`sourceId`、`contextSummary`、`createdAt`。〔`links.test.ts`；1 项谓词〕
- [x] **RN-43-18** 运行时纯四键投影：在数据库中写入带非空 `source_block_id` 的真实链接行后，直接调用默认 `createLinksRepo(database).listByTarget(...)`，在同一条真实返回行上断言 `Reflect.ownKeys(row)` 的长度为 4 且排序后严格等于 `["contextSummary", "createdAt", "sourceId", "sourceType"]`（1 项，同时拒绝任何多余自有字符串键、不可枚举键与 Symbol 键），且 `expect("sourceBlockId" in row).toBe(false)`（1 项）。〔`links.test.ts`；2 项谓词〕
- [x] **RN-43-19** 默认仓库下的 Issue 目标定位正例：使用默认 `createLinksRepo(database)`，在可读文档的嵌套块中播种一条引用 Issue 目标的链接行（`targetId` 设为该 Issue 编号字符串 `issueNumber = String(issue.number)`，对齐 `links.ts:540-546` 按 `mega_issues.number` 查找的规则），并按 `links.ts:659` 实际 7 参数位置签名调用 `listBacklinks(database, linksRepo, blocksRepo, acl, "issue", issueNumber, actorUserId)`，响应中该文档来源条目的 `sourceBlockId`、`sourcePath` 与 `href` 分别精确等于该嵌套块 ID、祖先摘要数组与 `/docs/<编码后的来源文档 ID>?block=<编码后的块 ID>`。〔`links.test.ts`；1 项谓词〕
- [x] **RN-43-20** 单次查询绑定、非空完整请求零回查与同毫秒并发重建不错配（5 项独立谓词，评审同时核对 `links.ts` 全程仅使用调用方传入的 `database`、不绕过入参调用全局 `getDb()`）：① 在 `links.test.ts` 的 SQL 记录包装上直接调用返回非空行的默认 `createLinksRepo(database).listByTarget("doc", T)`，断言期间对 `mega_content_links` 的 SELECT 查询次数**恰为 1 次**（1 项），且该唯一 SQL 语句中已包含 `source_block_id` 列（1 项，证明默认仓库不在 `listByTarget` 内部偷偷做二次查表）；② 在同一 SQL 记录包装与默认 `createLinksRepo(database)` 上，为目标文档 `T` 设置**恰好 1 个目标块 `B`**，且指向 `T` 的文档级引用与指向 `B` 的块级引用**均非空**，执行一次完整的 `listDocBacklinks(...)` 请求，断言整次请求期间对 `mega_content_links` 的 SELECT 查询次数**恰为 2 次**（1 次对应 `T`、1 次对应 `B`，均含 `source_block_id`，证明 `presentBacklinks` 与摘要/定位组装阶段对 `mega_content_links` 的额外查表次数严格为 0，1 项），且返回的文档级条目与块级条目均携带正确的 `sourceBlockId`、`sourcePath` 与 `href`（1 项）；③ 固定系统时间（`Date` 锁定为同一毫秒 `T0`），来源文档 S 同时保留块 A 与块 B（两者处于不同祖先路径下，均在 `mega_content_blocks` 中有行），初始仅块 A 引用目标文档 T；用透传包装包裹默认 `createLinksRepo(database)`，限定**仅在首次 `listByTarget("doc", T)` 调用**先调用真实 `defaultRepo.listByTarget(...)` 取得实际 `LinkTargetRow[]`、随后在返回该数组之前以相同固定时间 `T0` 重建 S 的链接行，将这条同目标、同 `contextSummary` 的引用从块 A 移到块 B（块 A 仍保留于块索引中，后续块目标调用不重复重建）——调用 `listDocBacklinks` 后，返回条目的 `{ sourceBlockId, sourcePath, href }` 仍精确等于块 A 对应的定位结果（1 项，绝不错配为块 B）。〔`links.test.ts`；5 项谓词〕
- [x] `Docs and compatibility impact` 所列文件均已更新，并在「实施证据汇总」逐文件登记路径与核对结果（ER-06 同卡强制门，不计入 AC 上限）。

**Verification:**

- [x] `CI=true DATABASE_URL="$RN_PG_URL" pnpm vitest run packages/engine/src/services/docs/links.test.ts --reporter=verbose`：用例 RN-43-01 等 18 个（01、02、03、04、05、06、07、08、09、10、11、12、13、16、17、18、19、20） 全部出现、通过且未被跳过（注：`RN-43-13/16/17` 的静态类型断言由完成契约强制门 `CMD-01` `pnpm turbo run typecheck` 编译校验，不得仅凭 Vitest 运行时通过代替类型检查）
- [x] `CI=true pnpm vitest run apps/web/tests/contract/mega-content.spec.ts --reporter=verbose`：用例 RN-43-14、RN-43-15 全部出现、通过且未被跳过

**Dependencies:** RN-44（前一张卡；消费：来源资格过滤：定位只在通过过滤的来源上进行）；RN-42（消费：已写入的 `source_block_id`）；RN-08（消费：`blocks.ts` 的包内函数 `listBlockAncestorPaths`（键数上限 200，不可定位时返回 `null`））

**Deliverables:** N/A

**Implementation write set:** `packages/engine/src/services/docs/links.ts`、`packages/engine/src/services/docs/types.ts`、`packages/engine/src/services/docs/links.test.ts`、`apps/web/tests/contract/mega-content.spec.ts`、`docs/implementation/document-page-features.md`、`docs/implementation/embed-references.md`、`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** `docs/implementation/document-page-features.md`、`docs/implementation/embed-references.md`

**Rollback mode:** `revert`

**Migration and rollback:** N/A：无 schema 迁移

**Security and privacy:** 继承 GC-07：祖先读取排在 RN-44 的来源资格过滤之后；被过滤的来源不回落为文档级条目，它的键也不送入祖先读取。

**Performance budget:** 祖先读取经 RN-08 的 `listBlockAncestorPaths` 分批完成：对 K 个去重后的 `(doc, 来源文档 ID, 来源块 ID)` 键调用 ⌈K/200⌉ 次，同一个键只查询一次，不逐条引用单独查询。

**Estimated scope:** M（落点 1 个：`packages/engine/src/services/docs/`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-01`

**C/D coverage from:** `RN-23`（版本化的 C 与 D 继承自唯一发布点 RN-23；本卡按模板 G-12 megaui 成员推送变体推送 megaui `main`，推送门是本卡自己的 D 项，推送的 SHA 与 `quality` run 登记在「实施证据汇总」，REL-01 引用该登记）

**Granularity:** `type=implementation; axis=反向链接接口的来源块定位; recovery=revert 本卡提交（先撤回依赖定位的 RN-37；RN-06 只消费文档级 `href` 与过滤，可以保留，撤回后在恢复的树上重跑 RN-06 的判据）；接口回到不含来源块字段，RN-44 的来源资格过滤保留，不随本卡撤回; complete=yes; self-contained=yes; AC=62/8@EX-13; VER=2/8; landing=1; prod-files=2; scope=M; deps=RN-44、RN-42、RN-08; writeset=序列化于 RN-44; release=REL-01 plan child; split-from=RN-08; exception=EX-13`

### Task RN-06: 反向链接显示引用上下文

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`（2026-11-30 13:14:05 UTC）

**Description:** 页面底部的 Linked References 在每个来源标题下逐条显示接口已返回的摘要：每次引用渲染一个条目元素（`data-mega-docs="linked-ref-item"`），来源上下文摘要与被引用块的摘要各自在非空时显示为一个摘要元素（`data-mega-docs="linked-ref-summary"`）。分组元素（`data-mega-docs="linked-ref"`）保持原结构；来源标题链接加上专用标记 `data-mega-docs="linked-ref-title"`，每组恰有一个。标题链接的目的地从本卡起固定：文档来源指向来源文档首页（工作区前缀加 `/docs/<编码后的来源 ID>`），不取自任何一条引用的 `href`，所以条目的 `href` 带上 `?block=`（RN-43）时，标题不会把用户带进其中某一个块；其它来源类型（Issue、CL、评论）的标题沿用该来源条目的 `href`（同一来源的各条 `href` 相同）。组件导出的 `DocLinkedRefItem` 补上 `targetBlockId`、`targetBlockSummary` 两个可选字段，页面查询的条目类型改为复用它，不再维护本地类型（页面的引用角标与侧栏来源筛选照旧读取 `targetBlockId`）。本卡的摘要不带链接，既有分组用例对链接的定位仍然成立，本卡不改这些用例（改用标题标记定位由 RN-37 完成），只在同一个 spec 里新增一个从页面入口验证摘要的用例。唯一行为轴：反向链接上下文展示。

**Out of scope:** 来源块定位、祖先路径与逐条链接（RN-08、RN-43、RN-37）；两种摘要文字相同时的去重显示；过滤与原地编辑（DEFER-RN-06）。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 接口返回 `contextSummary`、`targetBlockId`、`targetBlockSummary`；被引用块没有文字时 `targetBlockSummary` 是空串 | `packages/engine/src/services/docs/types.ts:33-43`；`packages/engine/src/services/docs/links.ts:579-588`、`:695-709` |
| 旧迁移回填的块引用行 `context_summary` 为 NULL | `packages/database/drizzle/0003_embed_block_references.sql:49-51` |
| 页面按来源合并，只渲染标题与次数；分组取同来源第一条的全部字段，标题链接用的是这一条的 `href` | `apps/web/app/[lang]/workspace/docs/components/doc-references.tsx:47-56`（取首条 `:53`）、`:131-146`（标题链接 `:133-134`） |
| 页面用本地的 `BacklinkItem` 类型接收接口数据，该类型没有 `targetBlockSummary`；组件的 `DocLinkedRefItem` 没有 `targetBlockId`，而页面的引用角标与侧栏来源筛选都读取它 | `apps/web/app/[lang]/workspace/docs/[docId]/page.tsx:54-61`、`:186-192`、`:359`、`:587`；`apps/web/app/[lang]/workspace/docs/components/doc-references.tsx:7-13` |
| 现有 E2E 断言分组数为 3，用 `locator("a")` 取每个分组内唯一的链接来核对标题与地址，用 `locator("sup")` 核对角标，另用 `querySelector("a")` 比较标题与角标的位置；夹具中文档来源的 `href` 都不带块参数 | `apps/web/tests/e2e/workspace-docs.spec.ts:483-499`（夹具 `:463-479`） |

**Acceptance criteria（门族判据规范，EX-18）:** 下列每条判据对应一个名称以其编号开头的具名用例；单独运行一条时，Vitest 加 `-t '<编号>'`，Playwright 经联调脚本透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`。验收以「Verification」中的整文件运行为准，任何一条不通过即整卡不达标。

- [x] **RN-06-01** 一个来源被引用 N 次时，它的分组内恰有 N 个条目元素（`data-mega-docs="linked-ref-item"`；2 个来源分组逐一断言：同一来源 4 条引用，另一来源 1 条）。〔`doc-references.test.tsx` (new)；2 项谓词〕
- [x] **RN-06-02** 同一来源的四条引用带不同的摘要组合（只有来源上下文摘要、只有被引用块摘要、两者都有、两者都空，文字各不相同）：分组内四个条目元素各自显示的摘要元素（`data-mega-docs="linked-ref-summary"`）文字，与四条引用各自的非空摘要一一对应（按条目比较各自的摘要集合，不要求条目顺序；摘要没有被合并进同一个条目，也没有错位；两者都空的条目没有摘要元素）。〔`doc-references.test.tsx`；4 项谓词〕
- [x] **RN-06-03** 被引用多次的来源，标题角标（`sup`）中的数字等于引用次数。〔`doc-references.test.tsx`；1 项谓词〕
- [x] **RN-06-04** 每个分组元素内恰有一个带 `data-mega-docs="linked-ref-title"` 标记的链接（夹具含同一文档来源的多条引用）。〔`doc-references.test.tsx`；1 项谓词〕
- [x] **RN-06-05** 文档来源分组的标题链接地址是工作区前缀加 `/docs/<encodeURIComponent(来源 ID)>`：同一文档的两条引用的 `href` 分别带 `?block=a` 与 `?block=b` 时，标题地址不带查询串。〔`doc-references.test.tsx`；1 项谓词〕
- [x] **RN-06-06** 非文档来源分组的标题链接地址是工作区前缀加该来源条目的 `href`（夹具：`/issues/7` 的 Issue 来源，以及 `href` 带 `#comment-c1` 片段的评论来源，片段原样保留）。〔`doc-references.test.tsx`；2 项谓词〕
- [x] **RN-06-07** 文档页（接口响应由既有 spec 的路由桩提供）：一条 `contextSummary` 为 null、只有 `targetBlockSummary` 的引用，这段只属于它的文字显示在页面 Linked References 中该来源的分组里。〔`workspace-docs.spec.ts`；1 项谓词〕
- [x] **RN-06-08** 只被引用一次的来源没有角标（`sup`）元素。〔`doc-references.test.tsx`；1 项谓词〕
- [x] `Docs and compatibility impact` 所列文件均已更新，并在「实施证据汇总」逐文件登记路径与核对结果（ER-06 同卡强制门，不计入 AC 上限）。

**Verification:**

- [x] `pnpm vitest run apps/web/tests/unit/doc-references.test.tsx --reporter=verbose` (new)：用例 RN-06-01 等 7 个（01、02、03、04、05、06、08） 全部出现、通过且未被跳过
- [x] `bash scripts/e2e-live-stack.sh apps/web/tests/e2e/workspace-docs.spec.ts`（E2E 门）：整文件运行中 RN-06-07 与既有的分组、角标用例（本卡不修改）全部出现、通过且未被跳过

**Dependencies:** RN-43（前一张卡；只为串行化共写的计划与索引文件，不消费其产物）；RN-44（产品交付顺序约束：确保服务端来源资格过滤先于本卡摘要展示上线，过滤本身由 RN-44 自己的判据验证）；RN-45（消费：E2E 门的运行脚本 `scripts/e2e-live-stack.sh`）

**Deliverables:** N/A

**Implementation write set:** `apps/web/app/[lang]/workspace/docs/components/doc-references.tsx`、`apps/web/app/[lang]/workspace/docs/[docId]/page.tsx`、`apps/web/tests/unit/doc-references.test.tsx` (new)、`apps/web/tests/e2e/workspace-docs.spec.ts`、`apps/web/tests/e2e/catalog/workspace-docs.md`、`apps/web/tests/e2e/TEST-CATALOG.md`、`docs/implementation/document-page-features.md`、`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs.md`、`apps/web/tests/e2e/TEST-CATALOG.md`

**Rollback mode:** `revert`

**Migration and rollback:** N/A：无 schema 迁移

**Security and privacy:** 继承 GC-07、GC-11

**Performance budget:** 继承 GC-10

**Estimated scope:** S（落点 2 个：`apps/web/app/[lang]/workspace/docs/components/`、`apps/web/app/[lang]/workspace/docs/[docId]/`；2 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-01`

**C/D coverage from:** `RN-23`（版本化的 C 与 D 继承自唯一发布点 RN-23；本卡按模板 G-12 megaui 成员推送变体推送 megaui `main`，推送门是本卡自己的 D 项，推送的 SHA 与 `quality` run 登记在「实施证据汇总」，REL-01 引用该登记）

**Granularity:** `type=implementation; axis=反向链接上下文展示; recovery=revert 本卡提交; complete=yes; self-contained=yes; AC=13/8@EX-18; VER=2/8; landing=2; prod-files=2; scope=S; deps=RN-43、RN-44、RN-45; writeset=序列化于 RN-43; release=REL-01 plan child; split-from=N/A; exception=EX-18`

### Task RN-37: 反向链接页面展示来源块路径并跳转

**Task type:** `implementation`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`（2026-11-30 13:41:37 UTC）

**Description:** Linked References 的每条引用都有自己的链接（`data-mega-docs="linked-ref-item-link"`）：地址是工作区前缀加该条自己的 `href`，原样保留 `?block=` 查询串与 `#comment-…` 片段；`sourcePath` 非空时在摘要之前显示面包屑（`data-mega-docs="linked-ref-path"`）；为此在 `doc-references.tsx` 导出的 `DocLinkedRefItem` 符号上补入可选字段 `sourcePath?: string[]` 与 `sourceBlockId?: string`（前序卡 RN-06 会先向该接口追加字段，开工时按符号名定位，不绑定固定行号；`page.tsx` 已在 RN-06 复用该类型，本卡不改动 `page.tsx`）。无论条目是两种摘要与路径都为空（例如升级前回填的旧引用，或根块里只有一个 `label` 为空的块引用），还是 `sourcePath` 非空而两种摘要均为空的直接写库异常行，还是 `contextSummary` 为 null、仅有非空 `targetBlockSummary` 的旧块引用（同 `RN-06-07` 形态），条目链接 `linked-ref-item-link` 都必须可见且具有非空可访问名称，**且所有非空摘要（单摘要与双摘要场景下的 `contextSummary` 和 `targetBlockSummary`）均必须作为链接自身内容渲染于 `linked-ref-item-link` 之内**（不得把任一摘要放在链接之外而令链接只显示部分摘要、只显示来源标题或为空；当两种摘要均为空时——无论 `sourcePath` 是否为空——一律以来源标题作为链接文字与可访问名称兜底；没有来源块时地址就是接口返回的原 `href`）。来源标题链接仍由 RN-06 的标记与目的地规则决定，本卡不改；既有分组 E2E 中分组内全部 `locator("a")`（`workspace-docs.spec.ts:486,487,489,490` 四处）与 `querySelector("a")`（`workspace-docs.spec.ts:494` 一处）对「分组内唯一链接」的定位均改为标题标记。点击条目后的效果按权限区分：编辑者进入来源块的聚焦子树，只读用户看到来源块进入视口并高亮。编辑者一侧沿用既有的聚焦子树；来源块位于已折叠祖先之下时，由样式解除聚焦路径上的隐藏，聚焦插件本身不改。只读用户在阅读视图中定位并高亮：client 组件 `doc-article.tsx` 的阅读分支渲染一个专用的阅读器子组件（不在 `switch (variant)` 的分支内条件调用 hook，严格遵守 React Rules of Hooks，也不改动 `page.tsx`），在该子组件内调用 `useSearchParams()`（按 `page.tsx:96` 兼容其返回 `null` 的情形）读取 `block` 参数并调用阅读组件的块深链 hook；hook 在滚动前移除目标各级折叠祖先的 `data-collapsed`（与阅读视图折叠按钮的做法相同；文档页的阅读视图没有接收折叠变更的回调，所以这只是本次查看的临时展开，不写回文档），并在 `block` 参数变化或卸载时清除上一个目标的高亮标记。这个 hook 由 `@megaui/ui/content/reader` 公开导出，临时展开折叠祖先与立即清除旧高亮这两项对它的任何调用方都生效，属于公开行为的变化，由 RN-23 的兼容审计登记（仓内目前没有其它调用方）。唯一行为轴：反向链接的来源块展示与跳转。

**Split:** 自 RN-08 拆出（G-09，见「修订历史」）。

**Out of scope:** 接口字段（RN-43）；来源标题链接的标记与目的地（RN-06）；页面侧栏「块引用来源」列表的展示；正文与嵌入预览等嵌套实例中出现相同块 ID 时的目标匹配（聚焦插件取编辑器根内第一个同 ID 元素，深链 hook 取容器内第一个同 ID 元素、容器内没有时再按全局 `id` 查找；这是既有 `?block=` 行为的局限，本卡沿用，`block-focus.tsx` 不在本卡写集内）；同一个已挂载的阅读视图内连续切换 `block` 参数时，上一次临时展开的恢复（阅读视图以正文为键挂载；文档引用自身时，一次点击只改变同一文档的 `block` 参数，先前展开的祖先保持展开，直到阅读视图重新挂载）；深链 hook 直接移除 DOM 上的 `data-collapsed` 后，阅读视图折叠按钮自身在渲染时写入的 `aria-expanded`、`aria-label` 与 `▸/▾` 字符（`reader-core.tsx:256-290`）短暂滞后于展开状态（再次点击按钮仍正常折叠，记为已接受的剩余风险）；`block` 参数不变时不重新定位与高亮——hook 由 `block` 参数的变化驱动，所以地址不变的重复点击（文档引用自身时再次点击已是当前地址的条目），以及阅读视图因正文变化重新挂载而 `block` 不变的跳转（例如只读用户从历史版本的 `?v=1&block=A` 跳到当前版本的 `?block=A`），都停在原处；编辑视图中把聚焦目标滚动进视口（聚焦插件只做标记与选区，沿用现状，本卡对编辑者只承诺来源块在聚焦子树中可见）；阅读视图中折叠状态的持久化；反向链接中的原地编辑与过滤（DEFER-RN-06）。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 页面按来源合并条目，同来源的后续条目只计数；链接地址经工作区前缀解析 | `apps/web/app/[lang]/workspace/docs/components/doc-references.tsx:42-45`、`:47-56`、`:133-134` |
| 现有的分组 E2E 用 `locator("a")` 与 `querySelector("a")` 取分组内唯一的链接；逐条链接出现后，前者会匹配到多个元素，后者不再保证取到标题 | `apps/web/tests/e2e/workspace-docs.spec.ts:486-490`、`:493-498` |
| `?block=` 的聚焦插件只在编辑器挂载，它已经给目标的各级祖先打上聚焦标记 | `apps/web/app/[lang]/workspace/docs/components/doc-writer.tsx:299`；`apps/web/app/[lang]/workspace/docs/components/doc-roam-shortcuts.tsx:116`、`:207`；`packages/ui/src/content/editor/plugins/block-focus.tsx:33-38`、`:49-53` |
| 只读用户走阅读分支，阅读组件在 `doc-article.tsx` 中渲染，没有传入折叠变更回调；阅读组件的块深链 hook 是包的公开导出，仓内没有生产调用方；它只在 `block` 参数、就绪状态或容器变化时重新定位 | `apps/web/app/[lang]/workspace/docs/[docId]/page.tsx:564-574`；`apps/web/app/[lang]/workspace/docs/components/doc-article.tsx:195-221`；`packages/ui/src/content/reader/use-block-deep-link.ts:12`、`:49`；`packages/ui/src/content/reader/index.ts:16`；`packages/ui/package.json:18`；`packages/engine/src/services/acl.ts:27-32` |
| 编辑视图中聚焦标记不会解除已折叠祖先对子块的隐藏 | `packages/ui/src/styles/mega-outliner.css:435-441` |
| 阅读视图同样隐藏折叠块的子块；折叠按钮直接增删 DOM 上的 `data-collapsed`；hook 命中隐藏的元素后照样滚动并打上高亮标记；它的清理只取消定时器，不移除已打上的高亮标记 | `packages/ui/src/content/reader/reader-core.tsx:103`、`:285-290`；`packages/ui/src/content/reader/use-block-deep-link.ts:30-41`、`:45-48` |
| 聚焦插件取编辑器根内第一个同 ID 的 DOM 元素；hook 先在容器内取第一个同 ID 元素，没有命中时再调用全局的 `document.getElementById`（本卡不改这两点，见 Out of scope） | `packages/ui/src/content/editor/plugins/block-focus.tsx:44-45`；`packages/ui/src/content/reader/use-block-deep-link.ts:24-28` |
| 阅读视图以正文（`stateJSON`）为键挂载；反向链接也会列出文档对自身的引用，这时点击条目只改变同一文档的 `block` 参数，阅读视图不重新挂载 | `packages/ui/src/content/reader/reader-core.tsx:419`；`packages/engine/src/services/docs/links.ts:693-713` |
| 页面打开文档后会发出一次访问计数请求，它不是正文保存 | `apps/web/app/[lang]/workspace/docs/[docId]/page.tsx:175-178` |
| 升级前回填的块引用行没有来源上下文；`label` 为空串的块引用可以通过保存校验；被引用块没有文字时它的摘要是空串。所以一条引用可以既没有摘要也没有路径 | `packages/database/drizzle/0003_embed_block_references.sql:49-51`；`packages/engine/src/services/docs/validation.ts:107-109`；`packages/engine/src/services/docs/links.ts:159-161`、`:696` |

**Acceptance criteria（门族判据规范，EX-14）:** 下列每条判据对应一个名称以其编号开头的具名用例；单独运行一条时，Vitest 加 `-t '<编号>'`，Playwright 经联调脚本透传 `bash scripts/e2e-live-stack.sh <spec> -g '<编号>'`。验收以「Verification」中的整文件运行为准，任何一条不通过即整卡不达标。

- [x] **RN-37-01** 每条引用恰有一个条目链接（`data-mega-docs="linked-ref-item-link"`），地址等于工作区前缀加该条自己的 `href`，逐字保留查询串与片段。夹具（6 条引用 × 1 条唯一性与精确 `href` 断言 = 6 项，另含摘要位于链接内部与可访问名称共 6 项独立断言）：① 同组第 1 条带 `?block=b1` 且**同时含可区分的非空 `contextSummary` 与非空 `targetBlockSummary`**（复用 `RN-06-02` 双摘要形态）——除唯一链接与精确 `href` 外，分别断言该同一个 `linked-ref-item-link` 内文本包含 `contextSummary`（1 项）且包含 `targetBlockSummary`（1 项）；② 同组第 2 条带 `?block=b2` 且**仅有非空 `contextSummary`**（`targetBlockSummary` 为 null）——除唯一链接与精确 `href` 外，断言该 `linked-ref-item-link` 内文本包含 `contextSummary`（1 项）；③ 一条没有来源块的引用；④ 一条带 `#comment-c1` 片段的评论来源；⑤ 一条不带片段的 Issue 来源；⑥ 一条 `contextSummary` 为 null、仅有非空 `targetBlockSummary` 且该 `targetBlockSummary` 与来源标题明显不同的旧块引用（同 `RN-06-07` 形态）——除核对唯一链接与精确 `href` 外，另**分别独立断言**：该 `linked-ref-item-link` 可见（1 项）、该 `linked-ref-item-link` 自身的可见文本包含该 `targetBlockSummary` 文字（1 项）、以及该链接的可访问名称（如 `getByRole("link", { name })` / 计算可访问名称，防止 `aria-label` 覆写为来源标题）包含该 `targetBlockSummary` 文字（1 项）。〔`doc-references.test.tsx`；12 项谓词〕
- [x] **RN-37-02** 面包屑：`sourcePath` 非空的条目在摘要之前有面包屑元素（`data-mega-docs="linked-ref-path"`），文字依次是 `sourcePath` 的各段（同组两条引用的路径不同，逐条断言，2 项）；`sourcePath` 为空数组（1 项）或缺席（1 项）的条目没有面包屑元素。〔`doc-references.test.tsx`；4 项谓词〕
- [x] **RN-37-03** 双摘要为空的条目兜底（4 条夹具共 9 项独立谓词）：① **3 条 `sourcePath` 为空且两种摘要均为空的条目**（有来源块 1 条；同一分组里没有来源块的旧引用 2 条）：每条分别独立断言条目链接 `linked-ref-item-link` 的可见文本严格等于来源标题（1 项）以及计算后的可访问名称（如 `getByRole("link", { name })` / 计算可访问名称，防止 `aria-label` 覆写）严格等于来源标题（1 项；3 条 × 2 断言 = 6 项）；② **1 条 `sourcePath` 非空（如 `["根祖先", "父祖先"]`）且两种摘要均为空的条目**（直接写库异常行，覆盖 Description 的非空路径空摘要标题兜底承诺）：分别独立断言面包屑 `data-mega-docs="linked-ref-path"` 存在且文字依次为 `sourcePath` 各段（1 项）、条目链接 `linked-ref-item-link` 的可见文本严格等于来源标题（1 项）、以及该链接计算后的可访问名称严格等于来源标题（1 项；共 3 项）。〔`doc-references.test.tsx`；9 项谓词〕
- [x] **RN-37-04** 目标块位于带 `data-collapsed="true"` 的祖先之下时，调用 `scrollIntoView` 之前这些祖先的 `data-collapsed` 已被移除，不在目标路径上的折叠块仍带该属性。〔`use-block-deep-link.test.tsx`；2 项谓词〕
- [x] **RN-37-05** 同一个挂载实例中 `block` 参数依次为 A、B、空，以及另一次在高亮尚未到期时单独卸载 hook（目标元素由宿主持有，卸载后仍在 DOM 中）：每一步之后、定时器到期之前，上一个目标的高亮标记都已被移除（其间 B 曾带高亮标记）。〔`use-block-deep-link.test.tsx`；4 项谓词〕
- [x] **RN-37-06** 同一来源文档中两个不同块上的两条引用（2 次点击 × 2 断言）：分别点击后，地址中的 `block` 参数与可见的来源块均对应被点击的那一条。〔`workspace-docs-backlinks.spec.ts` (new)；4 项谓词〕
- [x] **RN-37-07** 编辑者点击条目：进入来源块的聚焦子树——来源块可见、带 `data-mega-block-focus="target"`，且与它无关的兄弟块不可见。〔`workspace-docs-backlinks.spec.ts`；3 项谓词〕
- [x] **RN-37-08** 来源块位于已折叠的祖先之下、同一祖先下另有一个与它无关的兄弟块：编辑者进入后来源块可见，那个兄弟块不可见。〔`workspace-docs-backlinks.spec.ts`；2 项谓词〕
- [x] **RN-37-09** 只读用户点击条目（来源块之前有足够高的正文：不带 `block` 打开同一文档时，它在页面滚动区之外）：进入来源文档的阅读视图（页面上没有编辑器），这个来源块进入视口并带 `data-mega-block-highlight="true"`（高亮在 2.5 秒后自动移除，断言紧跟导航执行或提前挂 `MutationObserver` 记录其出现）。〔`workspace-docs-backlinks.spec.ts`；3 项谓词〕
- [x] **RN-37-10** 只读用户、来源块位于已折叠的祖先之下：进入后，这同一个来源块有非零的布局尺寸、与视口相交并带 `data-mega-block-highlight="true"`（同上，在 2.5 秒窗口内立即或经 `MutationObserver` 观测）。〔`workspace-docs-backlinks.spec.ts`；3 项谓词〕
- [x] **RN-37-11** 临时展开不写回文档：上一条的只读用户从进入来源文档到离开期间，页面没有发出保存正文的请求（照常发出的访问计数请求不计）；随后重新加载不带 `block` 参数的同一文档，那个祖先仍是折叠的。〔`workspace-docs-backlinks.spec.ts`；2 项谓词〕
- [x] **RN-37-12** 多种摘要形态的可点击条目链接（共 9 项独立谓词）：① 摘要与路径都为空的条目（根块里只有一个 `label` 为空的块引用，被引用块没有文字）：点击以来源标题为文字的条目链接后到达该来源块（地址带它的 `block` 参数，1 项；来源块可见，1 项）；② `contextSummary` 为 null、仅有非空 `targetBlockSummary` 且该摘要与来源标题明显不同的旧块引用条目（复用 `RN-06-07` 形态）：**分别独立断言**该条目的 `linked-ref-item-link` 可见（1 项）、该链接自身的可见文本包含该 `targetBlockSummary` 文字（1 项）、该链接的可访问名称（`getByRole("link", { name })`）包含该 `targetBlockSummary` 文字（1 项）、且点击该链接后成功导航至该条 `href` 对应的目标页面（1 项）；③ 同时具备可区分 `contextSummary` 与 `targetBlockSummary` 的双摘要条目，以及仅有 `contextSummary` 的单摘要条目：分别断言双摘要条目中同一个 `linked-ref-item-link` 内包含 `contextSummary`（1 项）且包含 `targetBlockSummary`（1 项），单摘要条目的 `linked-ref-item-link` 内包含 `contextSummary`（1 项）。〔`workspace-docs-backlinks.spec.ts`；9 项谓词〕
- [x] `Docs and compatibility impact` 所列文件均已更新，并在「实施证据汇总」逐文件登记路径与核对结果（ER-06 同卡强制门，不计入 AC 上限）。

**Verification:**

- [x] `pnpm vitest run apps/web/tests/unit/doc-references.test.tsx --reporter=verbose`：用例 RN-37-01、RN-37-02、RN-37-03 全部出现、通过且未被跳过
- [x] `pnpm vitest run packages/ui/src/content/reader/use-block-deep-link.test.tsx --reporter=verbose`：用例 RN-37-04、RN-37-05 全部出现、通过且未被跳过
- [x] `bash scripts/e2e-live-stack.sh apps/web/tests/e2e/workspace-docs-backlinks.spec.ts` (new)（E2E 门）：用例 RN-37-06 等 7 个（06、07、08、09、10、11、12） 全部出现、通过且未被跳过
- [x] `bash scripts/e2e-live-stack.sh apps/web/tests/e2e/workspace-docs.spec.ts`（E2E 门，既有 spec；既有的分组用例把分组内全部 `locator("a")`（`:486,487,489,490` 四处）与 `querySelector("a")`（`:494` 一处）改用标题标记定位：每组恰有一个带 `data-mega-docs="linked-ref-title"` 标记的链接，分组数、标题地址、角标及其位置的断言不变，全部通过且未被跳过）

**Dependencies:** RN-06（前一张卡；消费：逐条渲染引用的组件、条目与摘要元素、标题链接的标记及目的地规则，以及 `doc-references.test.tsx`）；RN-43（消费：接口返回的 `sourceBlockId`、`sourcePath` 与带块参数的 `href`）；RN-45（消费：E2E 门的运行脚本 `scripts/e2e-live-stack.sh`）

**Deliverables:** N/A

**Implementation write set:** `apps/web/app/[lang]/workspace/docs/components/doc-references.tsx`、`apps/web/app/[lang]/workspace/docs/components/doc-article.tsx`、`packages/ui/src/content/reader/use-block-deep-link.ts`、`packages/ui/src/styles/mega-outliner.css`、`apps/web/tests/unit/doc-references.test.tsx`、`packages/ui/src/content/reader/use-block-deep-link.test.tsx`、`apps/web/tests/e2e/workspace-docs-backlinks.spec.ts` (new)、`apps/web/tests/e2e/catalog/workspace-docs-backlinks.md` (new)、`apps/web/tests/e2e/workspace-docs.spec.ts`、`apps/web/tests/e2e/catalog/workspace-docs.md`、`apps/web/tests/e2e/TEST-CATALOG.md`、`docs/implementation/document-page-features.md`、`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-backlinks.md`、`apps/web/tests/e2e/catalog/workspace-docs.md`、`apps/web/tests/e2e/TEST-CATALOG.md`

**Rollback mode:** `revert`

**Migration and rollback:** N/A：无 schema 迁移

**Security and privacy:** 继承 GC-07、GC-11

**Performance budget:** 继承 GC-10

**Estimated scope:** M（落点 3 个：`apps/web/app/[lang]/workspace/docs/components/`、`packages/ui/src/content/reader/`、`packages/ui/src/styles/`；4 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `plan release child of REL-01`

**C/D coverage from:** `RN-23`（版本化的 C 与 D 继承自唯一发布点 RN-23；本卡按模板 G-12 megaui 成员推送变体推送 megaui `main`，推送门是本卡自己的 D 项，推送的 SHA 与 `quality` run 登记在「实施证据汇总」，REL-01 引用该登记）

**Granularity:** `type=implementation; axis=反向链接的来源块展示与跳转; recovery=revert 本卡提交; complete=yes; self-contained=yes; AC=57/8@EX-14; VER=4/8; landing=3; prod-files=4; scope=M; deps=RN-06、RN-43、RN-45; writeset=序列化于 RN-06; release=REL-01 plan child; split-from=RN-08; exception=EX-14`

### Task RN-46: 编写一期升级与止损操作说明

**Task type:** `docs`

**Lifecycle / Acceptance:** `in-progress` / `locally-accepted`（2026-11-30 13:58:27 UTC）

**Description:** 在 `docs/implementation/document-page-features.md` 新增「一期升级与止损说明」小节（不触碰该文件原「图片可通过」段落），将本计划发版时须向运维与部署方交代的静态升级顺序、兼容窗口固定口径与止损操作规范沉淀为仓内长期文档，供 `RN-23` 编写两仓 GitHub Release 发布说明时逐字整块引用（`RN-23` 仅在其后补充发版当天按提交 R 的 `_journal.json` 生成的动态待办迁移清单并核对两份草案逐字一致）。因该小节正文将被逐字搬入 GitHub Release，本小节限定为纯便携 Markdown 正文：使用行首无缩进的标准 ATX 标题（`##`/`###` 等，不使用缩进标题、Setext 标题或 `---`/`***`/`___` 等水平分隔线），严禁包含任何 HTML 标记/HTML 块/HTML 注释或非 `http(s)://` 尖括号语法（小节内除 `<https?://...>` 绝对 URL 自动链接外不得出现任何 `<` 字符，亦不含相对/片段/空行内链接、引用式链接与引用定义，行内代码或围栏代码块内同样不放上述语法示例；正文措辞同时避免会触发 GitHub Release 跨仓误链的裸 `#数字`、提交 SHA、`@` 提及与裸邮箱，该项由本卡 ER-05 评审与 `RN-23-06` 人工复核把关；只允许纯文本路径或绝对 `http(s)://` URL）。本卡不改生产代码或配置，不触发版本发布。唯一行为轴：一期升级与止损操作文档。

**Split:** 自 RN-23 拆出（G-09，见「修订历史」）。

**Out of scope:** 发版当天按确切提交 R 的 `_journal.json` 生成的动态待办迁移清单、双仓兼容审计、版本面递增与 GitHub Release 创建（RN-23）；计划终态收口（RN-24）；任何代码或配置修改。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 文档页行为与运维说明的事实源文档 | `docs/implementation/document-page-features.md` |
| 版本 tag 的工作流只发布 Web 镜像（`runner` 目标）；`website-db-init` 需从同一 tag 构建并执行无截止编号的 `drizzle-kit migrate`（测试与生产 compose 行为一致） | `.github/workflows/docker.yml:99-101`；`../mega2/docker/docker-compose.test.yml:343-348`、`:383`；`../mega2/linux-megaui-compose.yml:134-165` |
| 上一稳定版 Web 不含 RN-26 保护：重新打开受保护内容时会改写并经自动保存写回，已打开页面也会继续发送排队正文 | `packages/ui/src/content/editor/plugins/completed-page-references.tsx:61-69`；`apps/web/app/[lang]/workspace/docs/components/doc-writer.tsx:204-214` |
| 文档链接检查器遍历 `docs/` 下的相对链接 | `scripts/check-docs-links.sh:13-20` |

**Acceptance criteria:** 下列每条判据对应一项独立原子可失败谓词并标明谓词数（合计 `19/20`，严格在 `docs` 卡 20 项上限以内），「Verification」中同编号的行给出对应人工核对或只读命令（`VER=19/20`，其中 17 项原子人工核对 + 2 条只读命令）。

- [x] **RN-46-01** `docs/implementation/document-page-features.md`「一期升级与止损说明」升级顺序 ①a（严格先后）：写明须先确认全部旧版可写 Web 实例已停止写入（全部下线或置为只读）**之后**，才启动数据库迁移（禁止先迁移再停旧版 Web）。〔人工核对；1 项谓词〕
- [x] **RN-46-02** 升级顺序 ①b-1（严格先后）：写明从同一发布 tag 构建数据库初始化镜像（`website-db-init`）执行迁移**成功之后**，才切换开放新版 Web 写入。〔人工核对；1 项谓词〕
- [x] **RN-46-03** 升级顺序 ①c：写明切换后要求使用者刷新已打开的文档页。〔人工核对；1 项谓词〕
- [x] **RN-46-04** 兼容窗口 ②a-1：写明 `website-db-init` 执行无截止编号的 `drizzle-kit migrate`（`../mega2/docker/docker-compose.test.yml:383`、`../mega2/linux-megaui-compose.yml:134-165`）。〔人工核对；1 项谓词〕
- [x] **RN-46-05** 兼容窗口 ②b-1：写明 RN-07 迁移本身仅向 `mega_content_links` 新增可空列 `source_block_id`。〔人工核对；1 项谓词〕
- [x] **RN-46-06** 兼容窗口 ②c：写明本计划未对上一稳定版 Web 在整批其余迁移（无论位于 RN-07 之前还是之后）后的整站兼容性做跨版本验证，不承诺旧版 Web 在整批迁移后持续对外服务。〔人工核对；1 项谓词〕
- [x] **RN-46-07** 止损规则 ③a：写明已应用的数据库迁移不回退（只前滚）。〔人工核对；1 项谓词〕
- [x] **RN-46-08** 止损规则 ③b-1：写明自本版本起所有可写 Web 构建都必须带有 RN-26 的保护及其依赖。〔人工核对；1 项谓词〕
- [x] **RN-46-09** 止损规则 ③c-1：写明需要止损时按 RN-04 的恢复说明撤回其产品改动以关闭代码块入口。〔人工核对；1 项谓词〕
- [x] **RN-46-10** 止损规则 ③d：写明没有合格的可写构建时先停止写入（置为只读），再前滚修复。〔人工核对；1 项谓词〕
- [x] **RN-46-11** 文档链接检查：`bash scripts/check-docs-links.sh` 退出码为 0。〔只读命令；1 项谓词〕
- [x] **RN-46-12** 兼容窗口 ②a-2：写明发版时须在 Release 中逐项列出自上一稳定版 journal 末项之后至确切提交 R 的 `_journal.json` 末项的全部待办迁移。〔人工核对；1 项谓词〕
- [x] **RN-46-13** 兼容窗口 ②a-3：写明上述 Release 待办迁移清单中须单独标识 RN-07 的实际迁移编号。〔人工核对；1 项谓词〕
- [x] **RN-46-14** 升级顺序 ①b-2：写明不做新旧版本同时可写的滚动升级。〔人工核对；1 项谓词〕
- [x] **RN-46-15** 兼容窗口 ②b-2：写明不提供 `source_block_id` 列的旧链接写入方式仍可成功（`RN-07-10`）。〔人工核对；1 项谓词〕
- [x] **RN-46-16** 止损规则 ③b-2：写明不支持把 Web 切换到本版本之前的构建（旧构建重新打开代码块或带行内代码格式位的文本时会改写并写回）。〔人工核对；1 项谓词〕
- [x] **RN-46-17** 止损规则 ③c-2：写明上述止损构建必须保留 RN-26 及其依赖。〔人工核对；1 项谓词〕
- [x] **RN-46-18** 止损规则 ③c-3：写明上述止损构建部署前必须先通过 RN-26 的全部用例（含 `RN-26-01`、`RN-26-16` 两个重新打开已保存正文的用例）。〔人工核对；1 项谓词〕
- [x] **RN-46-19** 静态正文可移植性（纯便携 Markdown、无 HTML / 失效 Release 链接）：以单条只读命令按严格边界规则唯一且非空地截取「一期升级与止损说明」完整正文——屏蔽围栏代码块后，严格按 CommonMark 匹配本节标题（结尾 `#` 序列须有前置空白）并拒绝缩进本节标题（`INDENTED_SECTION_HEADING`）；**仅接受行首无缩进的同级/更高级 ATX 标题（含中间行空 `##`）或文件末尾作为小节终点**，一旦在本节正文后先遇到任何缩进 ATX 标题或 Setext 下划线（`=+`/`-+`）即刻 fail-closed 退出（`AMBIGUOUS_TERMINATOR`，彻底封死普通段落紧接列表的缩进伪标题与列表续段后 `---` 误截断）；随后 fail-closed 拒绝正文中的任何：① 围栏代码块外的缩进标题（`^[ \t]+#{1,6}(?:[ \t]|$)`）或水平分隔线/Setext 下划线（`===`/`---`/`***`/`___` 及带空格变体）；② 非 `http(s)://` 或空目标行内链接（直接扫描所有 `\]\(`，完整覆盖带链接的图片、嵌套方括号与转义方括号）；③ 引用式链接（含完整/折叠/快捷引用）与引用定义；④ 除 `<https?://[^>\s]+>` 绝对 URL 自动链接之外的任何 `<` 字符（从根源同时拒绝一切 HTML 块/HTML 标记/HTML 注释 [如 `<div>` 裹伪标题、`<!--`、`<img>`、`<video>`、`<iframe>`、`<br/>`] 以及一切非 `http(s)://` 尖括号自动链接 [如 `<foo@example.com>`、`<mailto:...>`、`<docs/a.md>`、`#片段`]）。〔只读命令；1 项谓词〕
- [x] `Docs and compatibility impact` 所列文件均已更新，并在「实施证据汇总」逐文件登记路径与核对结果（ER-06 同卡强制门，不计入 AC 上限）。

**Verification:**

- [x] RN-46-01：人工逐句核对 `docs/implementation/document-page-features.md`「一期升级与止损说明」已完整写明升级顺序 ①a（先确认全部旧版可写 Web 停写之后才启动迁移，禁止先迁移后停写）。〔1 项核对〕
- [x] RN-46-02：人工逐句核对上述小节已完整写明升级顺序 ①b-1（同 tag 构建 `website-db-init` 迁移成功之后才开放新版 Web 写入）。〔1 项核对〕
- [x] RN-46-03：人工逐句核对上述小节已完整写明升级顺序 ①c（切换后要求使用者刷新已打开文档页）。〔1 项核对〕
- [x] RN-46-04：人工逐句核对上述小节已完整写明兼容窗口 ②a-1（`website-db-init` 执行无截止编号的 `drizzle-kit migrate`）。〔1 项核对〕
- [x] RN-46-05：人工逐句核对上述小节已完整写明兼容窗口 ②b-1（RN-07 迁移仅向 `mega_content_links` 新增可空列 `source_block_id`）。〔1 项核对〕
- [x] RN-46-06：人工逐句核对上述小节已完整写明兼容窗口 ②c（未验证旧版 Web 跨整批其余迁移的整站兼容性，不承诺持续对外服务）。〔1 项核对〕
- [x] RN-46-07：人工逐句核对上述小节已完整写明止损规则 ③a（迁移不回退、只前滚）。〔1 项核对〕
- [x] RN-46-08：人工逐句核对上述小节已完整写明止损规则 ③b-1（自本版本起可写 Web 构建须带有 RN-26 及其依赖）。〔1 项核对〕
- [x] RN-46-09：人工逐句核对上述小节已完整写明止损规则 ③c-1（需要止损时按 RN-04 恢复说明撤回其产品改动以关闭代码块入口）。〔1 项核对〕
- [x] RN-46-10：人工逐句核对上述小节已完整写明止损规则 ③d（无合格可写构建时先停止写入再前滚修复）。〔1 项核对〕
- [x] RN-46-11：`bash scripts/check-docs-links.sh`（退出码 0，输出以 `check-docs-links: OK` 开头）。〔1 项核对〕
- [x] RN-46-12：人工逐句核对上述小节已完整写明兼容窗口 ②a-2（发版时须在 Release 中逐项列出自上一稳定版末项至确切 R 末项的全部待办迁移）。〔1 项核对〕
- [x] RN-46-13：人工逐句核对上述小节已完整写明兼容窗口 ②a-3（上述 Release 迁移清单中须单独标识 RN-07 实际迁移编号）。〔1 项核对〕
- [x] RN-46-14：人工逐句核对上述小节已完整写明升级顺序 ①b-2（不做新旧版本同时可写的滚动升级）。〔1 项核对〕
- [x] RN-46-15：人工逐句核对上述小节已完整写明兼容窗口 ②b-2（不提供 `source_block_id` 的旧链接写入方式仍可成功，即 `RN-07-10`）。〔1 项核对〕
- [x] RN-46-16：人工逐句核对上述小节已完整写明止损规则 ③b-2（不支持把 Web 切换到本版本之前的构建及改写写回原因）。〔1 项核对〕
- [x] RN-46-17：人工逐句核对上述小节已完整写明止损规则 ③c-2（止损构建必须保留 RN-26 及其依赖）。〔1 项核对〕
- [x] RN-46-18：人工逐句核对上述小节已完整写明止损规则 ③c-3（止损构建部署前必须先通过 RN-26 全部用例含 `RN-26-01/16`）。〔1 项核对〕
- [x] RN-46-19：`python3 -c 'import pathlib,re,sys; t=pathlib.Path("docs/implementation/document-page-features.md").read_text("utf-8"); F=r"(?m)^[ ]{0,3}(?:(\x60{3,})[^\x60\n]*|(~{3,})[^\n]*)\n[\s\S]*?(?:^[ ]{0,3}(?(1)\1\x60*|\2~*)[ \t]*$|\Z)"; mask=re.sub(F,lambda m:re.sub(r"[^\n]"," ",m.group(0)),t); ms=list(re.finditer(r"^([ ]{0,3})(#{1,6})[ \t]+一期升级与止损说明(?:[ \t]+#+)?[ \t]*$",mask,re.M)); sys.exit(f"HEADING_COUNT={len(ms)}") if len(ms)!=1 else None; m=ms[0]; sys.exit("INDENTED_SECTION_HEADING") if m.group(1) else None; lvl=len(m.group(2)); se=r"=+|-+" if lvl>=2 else r"=+"; nxt=re.search(rf"\n(?:(#{{1,{lvl}}}(?:[ \t]|(?=\r?\n|\Z)))|([ ]{{1,3}}#{{1,{lvl}}}(?:[ \t]|(?=\r?\n|\Z))|[ ]{{0,3}}(?:{se})[ \t]*(?=\r?\n|\Z)))",mask[m.end():]); sys.exit("AMBIGUOUS_TERMINATOR") if (nxt and not nxt.group(1)) else None; end=m.end()+nxt.start() if nxt else len(t); s,ms_s=t[m.end():end],mask[m.end():end]; sys.exit("EMPTY_SECTION") if not s.strip() else None; defs={re.sub(r"\s+"," ",k).strip().lower() for k in re.findall(r"^[ ]{0,3}\[([^\]]+)\]:",mask,re.M)}; bad=[("ind_hdr",x.strip()) for x in re.findall(r"^[ \t]+#{1,6}(?:[ \t]|$).*$",ms_s,re.M)]+[("hr_or_se",x.strip()) for x in re.findall(r"^[ ]{0,3}(?:=+|-+|(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})[ \t]*$",ms_s,re.M)]+[("inline",u) for u in re.findall(r"\]\(\s*(<[^>\n]*>|[^)\s]*)",s) if not re.match(r"^https?://",u[1:-1].strip() if u.startswith("<") and u.endswith(">") else u.strip())]+[("refdef",d.strip()) for d in re.findall(r"^[ ]{0,3}\[[^\]]+\]:[ \t]*\S*",s,re.M)]+[("reflink",r) for r in re.findall(r"(?<!\[)\[[^\[\]]+\]\[[^\[\]]*\]",s)]+[("shortcut",lb) for lb in re.findall(r"(?<!\[)\[([^\[\]]+)\x5d(?!\()",s) if re.sub(r"\s+"," ",lb).strip().lower() in defs]+[("lt_or_html",m2.group(0)) for m2 in re.finditer(r"<(?!https?://[^>\s]+>)[^\n]{0,20}",s)]; sys.exit(f"BAD_LINKS={bad}") if bad else print("NO_REL_LINKS_OK")'`（退出码 0，输出 `NO_REL_LINKS_OK`；仅接受行首无缩进 ATX 标题或文件末尾作为小节终点，遇缩进本节标题、缩进同级 ATX 或 Setext 下划线立即 fail-closed 退出，并机械拒绝围栏外缩进标题/水平分隔线、直接扫描 `\]\(`、引用式链接与定义，以及以 `<(?!https?://[^>\s]+>)` 统一拒绝一切 HTML 块/HTML 标签/注释与非 `http(s)://` 自动链接，禁用 `assert` 免疫 `PYTHONOPTIMIZE=1` 且命令内无反引号）。〔1 项核对〕

**Dependencies:** RN-37（前一张卡；串行化共写的计划、状态总表、索引与 `docs/implementation/document-page-features.md`）；RN-07（文档口径参照：交付时核对 `RN-07-10` 旧链接写入兼容保证与迁移只前滚口径，无运行时/编译/测试代码依赖）；RN-26（文档口径参照：交付时核对只前滚保护边界与 `RN-26-01`/`RN-26-16` 恢复用例要求，无运行时/编译/测试代码依赖）；RN-04（文档口径参照：交付时核对撤回代码块入口止损流程，无运行时/编译/测试代码依赖，关闭 RN-04 代码块入口时保留本卡操作文档）

**Deliverables:** `docs/implementation/document-page-features.md`（「一期升级与止损说明」小节）

**Implementation write set:** `docs/implementation/document-page-features.md`、`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** `docs/implementation/document-page-features.md`

**Rollback mode:** `revert`（仅在 `RN-23` 记账提交 R 推送到 megaui `main` 之前；自 `RN-23` 推送起只前滚订正，保留该操作文档供运维与止损引用）

**Migration and rollback:** N/A：无 schema 迁移

**Security and privacy:** 继承 GC-07、GC-11

**Performance budget:** N/A

**Estimated scope:** S（1 个文档产物；0 个生产落点，0 个生产文件）

**Version increment:** `N/A`

**Release boundary:** `no-release`（纯操作文档交付，随 REL-01 窗口在 RN-23 前落地，不触发版本发布）

**C/D coverage from:** `self + RN-23`（按模板 G-12 megaui 成员推送变体推送 megaui `main` 并核验推送门；本卡全部 17 项人工语义核对与 2 条只读命令在交付时经 ER-05 `PASS` 冻结，RN-23 的聚合守卫以机械只读校验核对「一期升级与止损说明」自本卡核准提交以来逐字节未漂移并核对两仓发布说明逐字引用该静态正文）

**Granularity:** `type=docs; axis=一期升级与止损操作文档; recovery=仅在 RN-23 记账提交 R 推送之前可 revert 本卡提交；自 RN-23 推送起只前滚订正，保留操作文档; complete=yes; self-contained=yes; AC=19/20; VER=19/20; landing=0; prod-files=0; scope=S; deps=RN-37、RN-07、RN-26、RN-04; writeset=序列化于 RN-37; release=no-release; split-from=RN-23; exception=N/A`

### Task RN-23: 计划末尾的双仓版本发布

**Task type:** `release`

**Lifecycle / Acceptance:** `pending` / 空（尚未推进；每次推进时在此追加状态与 UTC 时钟时间）

**Description:** REL-01 的唯一发布点：全部 21 张前置卡交付之后，做一次双仓同版本的 patch 发布。本卡只规定本计划特有的验收——聚合守卫、双仓兼容审计、引用 `RN-46` 静态正文并填入确切 R 待办迁移清单的发布说明一致性——以及发布所用的参数；发布动作本身按 megaui `AGENTS.md`「双仓同版本发布」与模板 ER-04 的 C 步骤执行，本卡不另行规定。不引入新行为。唯一行为轴：本计划的版本发布。

**Split:** 拆出 RN-46（G-09，见「修订历史」）。

**Out of scope:** 任何产品行为变化；静态升级顺序与止损操作规范正文编写（已拆至 RN-46）；发布的并发与恢复机制（沿用既有流程，见「风险登记」）；发布结果的入库与计划状态的收口（RN-24）。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 双仓同版本发布的规则、tag 协议与机器门 | megaui `AGENTS.md`「双仓同版本发布」；`.github/scripts/release-gate.mjs` |
| 发布步骤的出处：两仓的先后与机器门以 megaui `AGENTS.md`「双仓同版本发布」为准；模板 ER-04「C 发布收口门」是 v2.5 的文字（步骤 ①–⑧），其中 tag 与 Release 两步只写了 mega2，D 组表对 `main` 推送所触发 workflow 的描述也已过期，本卡不依赖这两处 | megaui `AGENTS.md`；`../mega2/AGENTS.md`「双仓同版本发布」；`../mega2/docs/plan/plan-template.md` ER-04 与 G-12 的 megaui 成员推送变体、「v2.6 的修订范围与未处理的存量问题」第 ④ 项 |
| megaui 没有版本面文件；版本取自 mega2 `Cargo.toml`，撰写时为 `0.44.0`，是唯一的版本面；锁文件中有同名包的对应条目（RN-23 开工时按两仓最新稳定协同发布 tag 现读刷新） | `../mega2/Cargo.toml:3`；`../mega2/Cargo.lock` 中 `name = "mega2"` 的条目 |
| 撰写时上一次协同发布是 `v0.44.0`（megaui 解引用为 `7adb75da0905`、journal 止于 `0021`，mega2 解引用为 `c8b49fc84e29`）；若在 `RN-45` 推送前另有双仓发布（例如 `plan-20261128-system-admin.md`），RN-23 开工时按最新稳定协同发布 tag 刷新两仓基线 SHA 与 journal 末项并与 C② ② 一并登记 | 两仓各自的 `libra show-ref --tags -d v0.44.0`（2026-11-28 读取；开工时刷新） |
| megaui 的 `ci.yml` 只有 `quality` 一个 job，`main` 推送与 PR 都触发；mega2 的 `repository-gates.yml` 的 job ID 是 `linux`，显示名是 `Linux repository gates` | `.github/workflows/ci.yml:3-7`、`:17-18`；`../mega2/.github/workflows/repository-gates.yml:3-7`、`:17-18` |
| 两仓的 `docker.yml` 由版本 tag 的推送触发，都有 `release-gate`、`build`（amd64 与 arm64 两个实例）与 `docker` | `.github/workflows/docker.yml:3-7`、`:19`、`:37`、`:124`；`../mega2/.github/workflows/docker.yml:19`、`:37`、`:122` |
| mega2 `main` 的推送改动 `Cargo.toml` / `Cargo.lock` 时触发 `mono-engine-deploy.yml` 的 `build-and-push`，向 Harbor 推送 `latest` 与短 SHA 镜像；它是分支部署通道，不是版本化发布镜像 | `../mega2/.github/workflows/mono-engine-deploy.yml:2-13`、`:57-73` |
| 全量 Vitest 不收集 E2E，所以聚合守卫要另外运行各卡的 E2E | `vitest.config.ts:23-29` |
| 版本 tag 的工作流只发布 Web 镜像（`runner` 目标）；数据库初始化镜像需要从同一 tag 另行构建并执行无截止编号的 `drizzle-kit migrate` | `.github/workflows/docker.yml:99-101`；`../mega2/docker/docker-compose.test.yml:343-348`、`:383`；`../mega2/linux-megaui-compose.yml:134-165` |
| 上一稳定版的 Web 不含 RN-26 的保护：加载时遇到文本恰为页面引用语法的节点就替换为引用节点，并经自动保存写回；已经打开的编辑页会继续把排队的正文发往保存接口 | `packages/ui/src/content/editor/plugins/completed-page-references.tsx:61-69`；`apps/web/app/[lang]/workspace/docs/components/doc-writer.tsx:204-214` |
| 上一稳定版有页面路由 `/{lang}/workspace/agent` 与 `/{lang}/workspace/agent/[threadId]`，megaui `main`（`8ca228f1bf8d`，2026-11-28 14:43:05 UTC 复核）已删除这两个页面，没有重定向，首页适配器仍生成旧的线程地址；不是本计划的卡造成的（DEP-05） | `libra ls-tree -r --name-only` 对 `7adb75da0905` 与 `8ca228f1bf8d` 的输出中 `apps/web/app/[lang]/workspace/agent/` 的差异；`libra show 8ca228f1bf8d:apps/web/lib/adapter/home.ts` 第 202–207 行 |
| mega2 `main` 由一条生效的规则集保护，组织管理员可绕过；megaui `main` 没有分支保护 | `gh api repos/gitmono-dev/mega2/rulesets` 与 `gh api repos/gitmono-dev/megaui/branches/main --jq .protected`（2026-11-27 读取） |

**Acceptance criteria:** 以下是本卡在**提交前 / 评审前（A 门）**核对的本卡特有原子判据，每条逐项显式标注独立可失败谓词数（合计 `AC=11/12`，严格在 `release` 12 项上限以内）；「Verification」中同编号的行给出确切命令或具名人工核对并按 `../mega2/docs/plan/plan-template.md:428` 独立验证门逐项标注（`VER=11/12`，其中 `RN-23-01` 为 3 条自动化/机械命令门、零手工重复复核，`RN-23-02/03/06/07/09/10` 共 8 项人工核对）。静态升级顺序与止损规则正文已拆出由 `RN-46` 交付并经 ER-05 逐条验收（`RN-23-08` 随拆卡退役，不复用）；`RN-03` 与 `RN-46` 的人工核对在各自交付时经 ER-05 `PASS` 冻结，本卡以机械只读校验核对其核准代码/文档自各自核准提交以来逐字节未漂移，不再重复人工核对（若发生漂移则 fail-closed 阻断发布，须先完成前滚复核与 ER-05 `PASS`）。原 `RN-23-04`、`RN-23-05`（C② 暂存 M 后的版本面核对）以及 R/M 提交后打 tag 前的干净工作区聚合复验，属于 ER-04 通用强制发布门，归入下方「发布步骤」的 C 阶段强制检查（保留各自的失败出口与证据，不混入评审前 A 门，编号不复用）；属于模板 ER-04 / ER-08 的通用五段式发布说明结构要求、发布动作与远端结果检查亦归入「发布步骤」，均不计入本卡 AC / VER。R 与 M 两个名字见「发布步骤」。

- [ ] **RN-23-01**（评审前 / A 门）待提交候选树聚合守卫（在满足「候选一致性」全深度目录剪枝环境文件核对的 R 候选树 + 干净检出 `RN-23-03` 登记的 `mega2` 审计终点 SHA [不得检出 M] 上执行，拆为 3 项独立自动化/机械断言，零人工重复核对）：① **Vitest 聚合门**：运行全量 Vitest（`CI=true DATABASE_URL="$RN_PG_URL" pnpm vitest run --reporter=verbose`），按「执行检查必备需求」的「完成契约」4 路径白名单与同 shell 赋值的 `liveBaseUrl` 重定向探活结果核销跳过计数，确认全部 20 张代码/迁移卡的必需 Vitest 具名用例（单元、数据库、迁移、契约、守卫）全部出现、通过且跳过数为 0（1 项）；② **E2E 聚合门**：以单次联调栈命令 `bash scripts/e2e-live-stack.sh` 传入本计划全部 6 份 E2E spec 文件一次运行，确认全部带 E2E 门前置卡的具名用例与整文件既有用例全部出现、通过且跳过数为 0（1 项）；③ **文档与机械防漂移门**：以 Verification 给出的单一可执行 `python3 -c` 只读命令（无 `&&` 串联、禁用 `assert`）依次执行并 fail-closed 核验：(a) 从「实施证据汇总」唯一定位并校验 8 列 GFM 表头首行（第 1 列精确等于 `任务`）与第 2 行 8 列分隔行，对表头之后直至「Review log」前的全部非尾空行逐行全量校验（任何空行断表、缺少行首或行尾 `|` [如 `RN-03 | ...`] 或列数不等于 8 的损坏行均直接以 `BAD_EV_ROW` / `BAD_EV_COLS` 失败退出，绝不跳过任何行），随后召回 `任务` 列涉及 `RN-03` 与 `RN-46` 的全部数据行并取各自最后一行，以全串白名单核验：`任务` 列精确匹配无反引号或成对单反引号包围的 `RN-xx`、`RN-xx（修复）` 或 `RN-xx（修复<正整数>）`（拒绝不平衡反引号、`任务 RN-03` 等损坏末行或回退旧行）、「review 结论」列精确等于 `PASS`（可加平衡反引号）、「提交 SHA」列精确匹配单个 7–40 位小写十六进制 SHA（`<s03>`、`<s46>`）、「推送门」列精确匹配 `run <正整数 run ID> / attempt <正整数 attempt> / success`（`success` 可加平衡反引号，尾部可选成对半角 `(YYYY-MM-DD HH:MM:SS UTC)` 或成对全角 `（YYYY-MM-DD HH:MM:SS UTC）`；同 SHA 重跑前的 `cancelled` 历史观察记于同行「其它」列），拒绝任何缺失、否定或多余状态文本；(b) 内部静默调用 `bash scripts/check-docs-links.sh` 退出码 0；(c) 核验 `apps/web/tests/e2e/workspace-docs-roam.spec.ts` 全文件无硬编码 `keyboard.press("Meta+ArrowLeft")`（允许按平台三元分支）、`libra show <s03>:apps/web/tests/e2e/workspace-docs-roam.spec.ts`（显式 UTF-8 解码）中唯一的 `Keep this task` 至 `expect(caret).toEqual(` 片段在当前文件中完整保留，且 `<s03>` 中的非注释 `process.platform` 与带引号 `"Home"`/`'Home'` 代码行（`RN-03` 依 `:591` 惯例以字面量 `"Home"` 表达非 macOS 分支）全部完整保留；(d) 以与 `RN-46-19` 完全相同的严格边界截取规则（仅接受行首无缩进 ATX 标题或文件末尾作为小节终点，遇缩进本节标题、缩进 ATX 或 Setext 下划线即 fail-closed 退出，保留围栏屏蔽）提取当前与 `libra show <s46>:docs/implementation/document-page-features.md`（显式 UTF-8 解码）中的「一期升级与止损说明」小节，核验两者逐字节相等且通过 `RN-46-19` 全部守卫（围栏外缩进标题与水平分隔线/Setext 下划线、直接扫描 `\]\(`、引用式链接与定义，以及以 `<(?!https?://[^>\s]+>)` 拒绝一切 HTML 块/HTML 标签/注释与非 `http(s)://` 尖括号语法，1 项）。〔聚合守卫；3 项谓词〕
- [ ] **RN-23-02**（提交前 / A 门）megaui 兼容审计（2 项独立谓词）：① 取得并核对 `DEP-05`「产物与可用性判据」的三项可核验凭据之一（1 项）；② 以开工时刷新的上一次协同发布在 megaui 的提交为起点、本次登记的 megaui 审计终点 SHA（目标为 R 的父提交，提交 R 与推送 R 前均由「发布步骤」第 1 步强制核对 `R 父提交 SHA == 该登记审计终点 SHA`）为终点，逐项列出公开变化（含由他人推入的改动与下文「兼容审计的已知项」①–⑦），结论为 patch 足够；若发现删除、改名或不兼容变化且无已登记凭据证明 patch 足够，则停止并由用户决定递增级别与修订计划（1 项）。〔人工核对；2 项谓词〕
- [ ] **RN-23-03**（提交前 / A 门）mega2 兼容审计：以开工时刷新的上一次协同发布在 mega2 的提交为起点、本次登记的 mega2 审计终点 SHA（目标为 M 的父提交，提交 M 前由「发布步骤」第 2 步 C② ③ 强制核对 `M 父提交 SHA == 该登记审计终点 SHA`）为终点，同样逐项列出公开变化，结论为 patch 足够。〔人工核对；1 项谓词〕
- [ ] **RN-23-06**（提交前 / A 门）两仓共用升级与止损说明的静态正文，与 `RN-46` 交付的 `docs/implementation/document-page-features.md`「一期升级与止损说明」小节逐字一致。〔人工核对；1 项谓词〕
- [ ] **RN-23-07**（提交前 / A 门）该共用说明中填入的动态待办迁移清单准确（2 项独立谓词）：① 对照提交 R 候选树的实际 `packages/database/drizzle/meta/_journal.json`，逐项列出自开工时刷新的上一稳定版 journal 末项之后、**截至确切 R 的 `_journal.json` 末项**的全部待办迁移，无漏项与错项（1 项）；② 在清单中单独标识 RN-07 的实际迁移编号（实际已生成 `0032_content_link_source_block`，以 R 实际 journal 为准，1 项）。〔人工核对；2 项谓词〕
- [ ] **RN-23-09**（提交前 / A 门）megaui 发布说明草案的「兼容 / 配置 / 迁移」段落逐字包含上述共用说明（RN-46 静态正文 + RN-23-07 动态待办迁移清单）。〔人工核对；1 项谓词〕
- [ ] **RN-23-10**（提交前 / A 门）mega2 发布说明草案的「兼容 / 配置 / 迁移」段落逐字包含上述共用说明（RN-46 静态正文 + RN-23-07 动态待办迁移清单）。〔人工核对；1 项谓词〕

**兼容审计的已知项:** 下列各项列入审计清单，都不预设结论，由审计按受支持的调用范围裁定。① 两条页面路由 `/{lang}/workspace/agent` 与 `/{lang}/workspace/agent/[threadId]` 相对上一次协同发布被删除（且 `apps/web/lib/adapter/home.ts:202-207` 仍生成旧线程地址）：按「依赖登记表」中 `DEP-05`「产物与可用性判据」的三项可核验凭据之一核对，未取得并登记其中任一凭据之前，不得对该项下「patch 足够」的结论。② `MegaContentLink` 相关的类型变化（RN-07）：具名别名接受旧对象（RN-07-12）；直接从表对象推导的查询行（`typeof megaContentLinks.$inferSelect`）新增必填键 `sourceBlockId`，包根导出了表对象。③ `@megaui/ui/content/reader` 的公开导出 `useBlockDeepLinkHighlight`（RN-37）：滚动之前临时移除目标各级祖先上的 `data-collapsed`；`block` 变化或卸载时清除上一个目标的高亮。④ `@megaui/ui/content/editor` 的公开导出 `$splitMegaBlockAtSelection`（RN-25）：签名不变，直接调用时现在执行保持内容的拆分；`comment` 与 `chat` 的按键入口不变。⑤ 阅读组件的编号显示（RN-05）：阅读组件现在对所有调用方都给编号项显示序号。⑥ 旧标签引用的归一化（RN-26）：编辑器的三个 preset 与阅读组件共用的这个函数，不再删除带行内代码格式位或位于代码块内的前置文本末尾的 `#`（同时仍将后继旧标签升级为 `tagPrefix: "inline"`，例如旧文档中 `C#` 紧邻旧标签 `Planning` 的可见文本会变为 `C#` + `#Planning`）。⑦ `BlockStructurePlugin` 与 `BlockFocusPlugin`（RN-25）：在 `MegaContentEditor` 之外挂载时使用新的拆分。

**发布说明须写明的内容:** 两仓发布说明的「兼容 / 配置 / 迁移」段落由紧邻的两块组成：① **静态正文块**：逐字整块引用 `RN-46` 交付的 `docs/implementation/document-page-features.md`「一期升级与止损说明」静态正文（含严格先后升级顺序 ①a/b-1/b-2/c、兼容窗口固定口径 ②a-1/a-2/a-3/b-1/b-2/c、止损规则 ③a/b-1/b-2/c-1/c-2/c-3/d 及零相对链接约束），不在其内部插入修改，使 `RN-23-06` 可直接整块逐字比对；② **动态待办迁移清单块**：紧附于静态正文块之后独立成段，按开工时刷新的上一稳定版（撰写时为 `v0.44.0`、journal 止于 `0021`；若 `RN-45` 推送前另有双仓发布则按实际最新稳定协同发布 tag 刷新）journal 末项之后、至确切提交 R 的 `packages/database/drizzle/meta/_journal.json` 末项逐项列出全部待办迁移，并在清单中单独标识 RN-07 的实际迁移编号（实际已生成 `0032_content_link_source_block`）。

**Verification:**

- [ ] RN-23-01（评审前 / A 门，共 3 条自动化/机械命令门，每条独立计 1 门，均在满足「候选一致性」的 R 候选树 + `RN-23-03` 登记的 `mega2` 审计终点 SHA 上运行）：① Vitest 聚合门：先按「完成契约」在同 shell 初始化 `liveBaseUrl="$(python3 -c 'import os; print((os.environ.get("MEGA2_LIVE_BASE_URL") or "").strip() or "http://127.0.0.1:19180")')"` 并执行 `curl -sSL -o /dev/null -w '%{http_code}\n' --max-time 2 "${liveBaseUrl%/}/api/openapi.json"` 记录探活结果，紧邻执行 `CI=true DATABASE_URL="$RN_PG_URL" pnpm vitest run --reporter=verbose`（按 4 文件路径白名单核销跳过计数，逐卡核对 20 张代码/迁移卡必需 Vitest 具名用例全部出现、通过且跳过数为 0，1 项核对）；② E2E 聚合门：`bash scripts/e2e-live-stack.sh apps/web/tests/e2e/workspace-docs-inline-format.spec.ts apps/web/tests/e2e/workspace-docs-roam.spec.ts apps/web/tests/e2e/workspace-docs-code-block.spec.ts apps/web/tests/e2e/workspace-docs-ordered-list.spec.ts apps/web/tests/e2e/workspace-docs.spec.ts apps/web/tests/e2e/workspace-docs-backlinks.spec.ts`（单次命令覆盖全部 6 份 E2E spec，全部带 E2E 门前置卡具名用例与整文件既有用例全部出现、通过且跳过数为 0，1 项核对）；③ 文档与机械防漂移门（单一 `python3 -c` 命令，无 `&&` 串联、禁用 `assert`、显式 `encoding="utf-8"`、命令内无反引号、与 `RN-46-19` 共用严格行首无缩进 ATX 终点/围栏屏蔽及缩进标题/水平分隔线/`\]\(`/无 HTML 与非 `http(s)://` 尖括号守卫，并以 `re.fullmatch` 全串白名单校验「实施证据汇总」`任务`/`review 结论`/`提交 SHA`/`推送门` 四列）：`python3 -c 'import pathlib,re,subprocess,sys; plan=pathlib.Path("docs/plan/plan-20261126-docs-editor-input-backlinks.md").read_text("utf-8"); ev=plan.split("## 实施证据汇总\n",1)[1].split("\n## Review log\n",1)[0]; ev_ls=ev.splitlines(); his=[i for i,l in enumerate(ev_ls) if l.strip().startswith("|") and l.strip().endswith("|") and (lambda cs:len(cs)==8 and cs[0]=="任务")([c.strip() for c in re.split(r"(?<!\\)\|",l.strip()[1:-1])])]; sys.exit("BAD_EV_TABLE") if len(his)!=1 or his[0]+1>=len(ev_ls) or not re.fullmatch(r"\|(?:\s*:?-{3,}:?\s*\|){8}",ev_ls[his[0]+1].strip()) else None; raw_rows=re.sub(r"(?:\r?\n[ \t]*)*\Z","","\n".join(ev_ls[his[0]+2:])).splitlines(); sys.exit("EMPTY_EV_TABLE") if not raw_rows else None; rows=[([c.strip() for c in re.split(r"(?<!\\)\|",l.strip()[1:-1])] if (l.strip().startswith("|") and l.strip().endswith("|")) else sys.exit(f"BAD_EV_ROW={l}")) for l in raw_rows]; sys.exit(f"BAD_EV_COLS={next(r for r in rows if len(r)!=8)}") if any(len(r)!=8 for r in rows) else None; ok_task=lambda p,v:bool(re.fullmatch(rf"(?:\x60{p}(?:（修复(?:[1-9]\d*)?）)?\x60|{p}(?:（修复(?:[1-9]\d*)?）)?)",v.strip())); ok_push=lambda v:bool(re.fullmatch(r"run\s+[1-9]\d*\s*/\s*attempt\s+[1-9]\d*\s*/\s*(?:\x60success\x60|success)(?:\s*(?:\(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\s+UTC\)|（\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\s+UTC）))?",v.strip())); ok_rev=lambda v:v.strip() in ("PASS","\x60PASS\x60"); get_sha=lambda v:(lambda m:(m.group(1) or m.group(2)) if m else None)(re.fullmatch(r"(?:\x60([0-9a-f]{7,40})\x60|([0-9a-f]{7,40}))",v.strip())); pick=lambda p:(lambda rs:(lambda r:(lambda sh: sh if ok_task(p,r[0]) and sh and ok_rev(r[2]) and ok_push(r[6]) else sys.exit(f"BAD_EV_{p}={r}"))(get_sha(r[5])))(rs[-1]) if rs else sys.exit(f"NO_EV_{p}"))([r for r in rows if re.search(rf"(?<![A-Za-z0-9-]){p}(?![0-9])",r[0])]); s03,s46=pick("RN-03"),pick("RN-46"); sys.exit("DOCS_LINKS_FAIL") if subprocess.run(["bash","scripts/check-docs-links.sh"],capture_output=True).returncode!=0 else None; cur_roam=pathlib.Path("apps/web/tests/e2e/workspace-docs-roam.spec.ts").read_text("utf-8"); sys.exit("HARDCODED_META_ARROWLEFT") if re.search(r"keyboard\.press\(\s*[\x27\"]Meta\+ArrowLeft[\x27\"]\s*\)",cur_roam) else None; r03=subprocess.run(["libra","show",f"{s03}:apps/web/tests/e2e/workspace-docs-roam.spec.ts"],capture_output=True,encoding="utf-8"); sys.exit("LIBRA_SHOW_RN03_FAIL") if r03.returncode!=0 else None; ka=r"keyboard\.type\([\x27\"]Keep this task[\x27\"]\)[\s\S]*?expect\(caret\)\.toEqual\("; b_ref,b_cur=re.findall(ka,r03.stdout),re.findall(ka,cur_roam); sys.exit("RN03_KEEP_BLOCK_DRIFT") if len(b_ref)!=1 or b_ref[0] not in b_cur else None; p_ref=[l.strip() for l in r03.stdout.splitlines() if "process.platform" in l and not l.strip().startswith("//")]; h_ref=[l.strip() for l in r03.stdout.splitlines() if re.search(r"[\x27\"]Home[\x27\"]",l) and not l.strip().startswith("//")]; cur_ls={l.strip() for l in cur_roam.splitlines()}; sys.exit("RN03_HOME_KEY_DRIFT") if not p_ref or not h_ref or not all(l in cur_ls for l in p_ref+h_ref) else None; cur_doc=pathlib.Path("docs/implementation/document-page-features.md").read_text("utf-8"); r46=subprocess.run(["libra","show",f"{s46}:docs/implementation/document-page-features.md"],capture_output=True,encoding="utf-8"); sys.exit("LIBRA_SHOW_RN46_FAIL") if r46.returncode!=0 else None; F=r"(?m)^[ ]{0,3}(?:(\x60{3,})[^\x60\n]*|(~{3,})[^\n]*)\n[\s\S]*?(?:^[ ]{0,3}(?(1)\1\x60*|\2~*)[ \t]*$|\Z)"; ext=lambda t:(lambda mask:(lambda ms:(lambda m:(lambda lvl:(lambda se:(lambda nxt:(lambda end:(lambda s,ms_s:(mask,s,ms_s) if s.strip() else sys.exit("EMPTY_SECTION"))(t[m.end():end],mask[m.end():end]))(sys.exit("AMBIGUOUS_TERMINATOR") if (nxt and not nxt.group(1)) else (m.end()+nxt.start() if nxt else len(t))))(re.search(rf"\n(?:(#{{1,{lvl}}}(?:[ \t]|(?=\r?\n|\Z)))|([ ]{{1,3}}#{{1,{lvl}}}(?:[ \t]|(?=\r?\n|\Z))|[ ]{{0,3}}(?:{se})[ \t]*(?=\r?\n|\Z)))",mask[m.end():])))(r"=+|-+" if lvl>=2 else r"=+"))(len(m.group(2))))(sys.exit("INDENTED_SECTION_HEADING") if ms[0].group(1) else ms[0]) if len(ms)==1 else sys.exit(f"HEADING_COUNT={len(ms)}"))(list(re.finditer(r"^([ ]{0,3})(#{1,6})[ \t]+一期升级与止损说明(?:[ \t]+#+)?[ \t]*$",mask,re.M))))(re.sub(F,lambda m:re.sub(r"[^\n]"," ",m.group(0)),t)); (mask_cur,cur_sec,ms_cur),(_,ref_sec,_)=ext(cur_doc),ext(r46.stdout); sys.exit("RN46_SECTION_DRIFT") if cur_sec!=ref_sec else None; defs={re.sub(r"\s+"," ",k).strip().lower() for k in re.findall(r"^[ ]{0,3}\[([^\]]+)\]:",mask_cur,re.M)}; bad=[("ind_hdr",x.strip()) for x in re.findall(r"^[ \t]+#{1,6}(?:[ \t]|$).*$",ms_cur,re.M)]+[("hr_or_se",x.strip()) for x in re.findall(r"^[ ]{0,3}(?:=+|-+|(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})[ \t]*$",ms_cur,re.M)]+[("inline",u) for u in re.findall(r"\]\(\s*(<[^>\n]*>|[^)\s]*)",cur_sec) if not re.match(r"^https?://",u[1:-1].strip() if u.startswith("<") and u.endswith(">") else u.strip())]+[("refdef",d.strip()) for d in re.findall(r"^[ ]{0,3}\[[^\]]+\]:[ \t]*\S*",cur_sec,re.M)]+[("reflink",r) for r in re.findall(r"(?<!\[)\[[^\[\]]+\]\[[^\[\]]*\]",cur_sec)]+[("shortcut",lb) for lb in re.findall(r"(?<!\[)\[([^\[\]]+)\x5d(?!\()",cur_sec) if re.sub(r"\s+"," ",lb).strip().lower() in defs]+[("lt_or_html",m2.group(0)) for m2 in re.finditer(r"<(?!https?://[^>\s]+>)[^\n]{0,20}",cur_sec)]; sys.exit(f"BAD_LINKS={bad}") if bad else print("DRIFT_GUARD_OK")'`（退出码 0，输出 `DRIFT_GUARD_OK`，1 项核对）。〔3 项核对〕
- [ ] RN-23-02（提交前 / A 门）：① 核对并登记 `DEP-05` 三项可核验凭据之一（1 项）；② megaui 的 `libra diff --old <开工刷新的上一次协同发布在 megaui 的提交> --new <登记的 megaui 审计终点 SHA> --name-only` 及据此写出的公开变化清单与结论（并登记该 megaui 审计终点 SHA 供「发布步骤」第 1 步核对，1 项）。〔2 项核对〕
- [ ] RN-23-03（提交前 / A 门）：mega2 的 `libra diff --old <开工刷新的上一次协同发布在 mega2 的提交> --new <登记的 mega2 审计终点 SHA> --name-only` 及据此写出的公开变化清单与结论（并登记该 mega2 审计终点 SHA 供 C② ③ 核对）。〔1 项核对〕
- [ ] RN-23-06（提交前 / A 门）：人工把两仓共用说明的独立「静态正文块」（不含其后附加的动态待办迁移清单块）与 `RN-46` 交付的 `docs/implementation/document-page-features.md`「一期升级与止损说明」整块逐字比对。〔1 项核对〕
- [ ] RN-23-07（提交前 / A 门）：对照 R 候选树 `packages/database/drizzle/meta/_journal.json` 人工逐项核对共用说明紧附的「动态待办迁移清单块」：① 自开工刷新的上一稳定版末项之后至确切 R 末项的全部待办迁移清单无漏无误（1 项）；② 清单中单独标识了 RN-07 的实际迁移编号（1 项）。〔2 项核对〕
- [ ] RN-23-09（提交前 / A 门）：人工把 megaui 草案的「兼容 / 配置 / 迁移」段落与上述共用说明（静态正文块 + 动态待办迁移清单块）逐字比对。〔1 项核对〕
- [ ] RN-23-10（提交前 / A 门）：人工把 mega2 草案的「兼容 / 配置 / 迁移」段落与上述共用说明（静态正文块 + 动态待办迁移清单块）逐字比对。〔1 项核对〕

**发布步骤:** 两仓发布的先后、tag 协议与机器门以 megaui `AGENTS.md`「双仓同版本发布」为准（mega2 `AGENTS.md` 有同名的一节），mega2 一侧的版本面、本地检查与提交按模板 ER-04「C 发布收口门」的步骤，megaui 一侧的提交与推送按 megaui `AGENTS.md`「提交流程」与模板 G-12 的 megaui 成员推送变体；本卡不复述这些步骤，也不在它们之外另加机制。按 ER-04 / ER-08 强制要求（均不计入 G-03）：两仓 GitHub Release 均使用经评审的人工发布说明，各包含 Highlights（亮点）、用户可见变化、兼容 / 配置 / 迁移、验证结果、已知限制五个部分，禁止 `--generate-notes`。各步触发哪些 workflow，以执行时两仓 `.github/workflows` 下的实际文件为准，不取模板的 D 组表；远端运行均按「执行检查必备需求」的「远端运行的定位」执行（其中打 tag 前核对 R/M 最新质量门须先取 `--branch main --event push --limit 1` 再核对 `headSha == <R 或 M>`、`status == "completed"`、`conclusion == "success"` 并固定 `--attempt`）。本计划的参数与 C 阶段强制检查如下：
1. **megaui 记账提交 R（对称父提交强制核对 + 冻结候选）**：它是推送门已通过且等于 `RN-23-02` 登记审计终点 SHA 的 megaui `main` HEAD（常规情况下即最后一张前置卡 `RN-46` 及其任一修复提交；若期间另有他人提交进入 `main`，须按本步失配出口先重跑新区间全部受影响门与评审）的子提交，只改三份共享记账文件（`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`），在「实施证据汇总」中原地更新 `RN-46` 行（若曾有修复提交则补齐末条 `RN-46（修复...）` 行），按「证据登记链」一并补齐该行所有评审与推送后方确定的字段——`review 结论`（最终 `PASS`）、`提交 SHA`、`推送门` 及必要时同行「其它」列观察（文档门列已由 `RN-46` 按 ER-06 同卡登记），并写入本卡拟登记状态 `in-progress` / `locally-accepted`（注明以 A/B 与 ER-05 通过并提交为生效条件）；按「候选一致性」在评审前一次性暂存完整 R 候选，待全部 A 门（`RN-23-01..03, 06, 07, 09, 10`）、本地完成契约与 B/ER-05 评审通过后原样提交、不再修改受审文件。**提交 R 前与推送 R 前均须强制核对 `R 父提交 SHA == RN-23-02 登记的 megaui 审计终点 SHA`**（防止提交或推送前因他人推入提交并变基导致未审计变化、新迁移或行为变化绕过 A 门；若不等则立即停止、不得提交或推送 R，须先在新 megaui 候选树与当前 `mega2` 审计终点组合上**重跑 `RN-23-01`**，并重跑 `RN-23-02`、`RN-23-06, 07, 09, 10` 与 ER-05 后再重做本步）；核对结果登记到「实施证据汇总」并由 `RN-24` 核对。
2. **mega2 版本面提交 M（C② 暂存 M 后、提交 M 前强制核对）**：① 执行 `libra diff --cached`，确认 mega2 暂存区相对 M 父提交恰只修改 `Cargo.toml` 的 `version` 与 `Cargo.lock` 中 `name = "mega2"` 条目的 `version` 两处版本值，无其它文件或行改动（不符则立即停止、不提交 M）；② 核对上述两处旧值等于开工时刷新并登记的上一稳定协同发布版本、新值均严格等于其 `patch + 1`（旧值或新值不符则停止并重新裁定）；③ **核对 M 的父提交 SHA 严格等于 `RN-23-03` 登记的 mega2 审计终点 SHA**（防止期间他人向 `mega2` `main` 推入未审计改动；若不等则立即停止、不得提交 M，先在新 `mega2` 审计终点与当前 `megaui` 候选树组合上**重跑 `RN-23-01`**，并重跑 `RN-23-03`、必要时连同 `RN-23-06, 07, 09, 10` 与 ER-05 后再重做本步）；三项核对输出登记到「实施证据汇总」。
3. **打 tag 前确切 R/M 聚合复验（ER-04 C 阶段通用强制发布门，不计入 A 门 G-03，保留独立失败出口与证据）**：R 与 M 各自提交后、推送任何版本 tag 之前，在独立干净同级布局 `<临时父目录>/megaui`（检出确切 R，满足「候选一致性」全深度目录剪枝环境文件核对：无任何深度本地私有 `.env*`，仅允许受控未改动的根 `./.env.test.example`）+ `<临时父目录>/mega2`（检出确切 M，工作树干净且满足 mega2 全深度目录剪枝环境文件核对）上重跑 megaui 完成契约（CMD-01/03/05/02）与 `RN-23-01` 同口径三项自动化/机械复验（① 全量 Vitest 聚合报告核销：运行前在同 shell 按「完成契约」赋值并打印 `liveBaseUrl` 及 `curl -sSL --max-time 2 "${liveBaseUrl%/}/api/openapi.json"` 探活状态码/错误，仅允许确切 4 个白名单套件——`smoke-login.test.ts` [`SMOKE_AUTH=1`]、`contact.live.q2.test.ts`、`contact.live.q3.test.ts`、`mega2/live.contract.test.ts` [按实际 `liveBaseUrl` 与 2 秒重定向探活是否返回 2xx 核销运行或跳过]——按设计跳过并逐路径登记，白名单外含全部 20 张代码/迁移卡必需用例严格零跳过全绿；② 单次 `bash scripts/e2e-live-stack.sh` 覆盖全部 6 份 E2E spec 零跳过全绿；③ 原样重跑 `RN-23-01` Verification ③ 的单一 `python3 -c` 机械防漂移命令，输出 `DRIFT_GUARD_OK`），方可打 tag。若复验失败需做产品修复，或打 tag 之前因他人推入提交导致任一仓 `main` HEAD 离开原 R 或原 M（按 `Rollback mode` 严格时点约束，打 tag 之前不允许推送状态同步提交）：① 若变动在 `megaui` 侧，按 ER-10 先提交修复与规范性修订，随后重跑全部受影响的 A 门（至少包括 `RN-23-01, 02, 06, 07, 09, 10`）、ER-05 与第 1 步（对称父提交核对）及本项确切 R/M 聚合复验；② 若变动在 `mega2` 侧，按原 `M` 是否已推送至 `mega2` `origin/main` 严格分流——**(a) 原 `M` 尚未推送至 `mega2` `origin/main`**（父链仍保留上一稳定版本）：丢弃本地未推送的 `M`，先合入产品修复提交，随后在其上**重新生成仅改两处版本面（上一稳定版 → `patch + 1`）的新提交 M**，重做第 2 步 C② ①–③ 与全部受影响的 A 门（至少包括 `RN-23-01, 03, 09, 10`）、ER-05 及本项确切 R/M 聚合复验；**(b) 原 `M` 已经推送至 `mega2` `origin/main`**（远端父链已包含版本递增，无法在不改写历史的前提下再生成同版本号的纯版本面 M）：立即停止原发布尝试，保留已推送历史，将 `REL-01` 记为 `blocked`（按 `Rollback mode` 严格时点约束登记现状），由用户书面决定新版本方案并完成规范性修订后再推进。全部复验记录登记到「实施证据汇总」。
4. **同名 tag、Release 与适用 D 项**：两仓 tag 同名为 `v<version>`；两仓 GitHub Release 使用经评审的两份发布说明。撰写时计入本卡的 workflow：megaui `ci.yml` / `quality` 与 mega2 `repository-gates.yml` / `linux`（R 与 M 的 `main` 推送，打 tag 前按 `--limit 1` 核验）；两仓 `docker.yml` 的 `release-gate`、amd64/arm64 两个 `build` 与 `docker`（版本 tag 推送，全部 `success` 且不可延期）；mega2 `mono-engine-deploy.yml` / `build-and-push`（M 的推送命中其路径过滤，须满足下列三条合法路径之一：① M 的该次 `build-and-push` 运行实际 `success`；② 仅在两仓 `docker.yml` 的 `release-gate` 均已实际 `success` 之后，按模板 ER-10 执行具名前滚修复提交 `F`，保留 M 的失败或缺失观察记录并核验 `F` 的 `build-and-push` 实际 `success`，同时登记 M 观察记录、F SHA、F 与 M 的关系及 F 的 `run ID` / `attempt` / 结论；③ 按模板 waiver 白名单取得具名用户批准的 D 延期 `EX-*` + `DEFER-*` 并登记。三条路径均未满足时保持 `remote-pending`，不得进入 RN-24）。各步结果正常完成时由 RN-24 的提交入库；未完成或阻断时按下方 `Rollback mode` 的严格时点约束入库。

**Dependencies:** RN-46（前一张卡；消费：RN-46 交付的一期升级与止损说明静态正文，以及含 RN-46 在内的全部 21 张前置卡的推送门都已通过、各卡提交都在 megaui 远端 `main` 上）；DEP-05（外部前置，见「依赖登记表」：只作用于本卡的兼容审计）

**Deliverables:** N/A

**Implementation write set:** `docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** mega2 `Cargo.toml` 的 `version` 与 `Cargo.lock`（megaui 没有版本面文件）

**Files likely touched:** `docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`、`../mega2/Cargo.toml`、`../mega2/Cargo.lock`

**Docs and compatibility impact:** N/A：本卡不改变产品行为；发布说明写在两仓的 GitHub Release 中（静态正文逐字引用 RN-46 产物），状态与证据写在本计划、状态总表与索引内。

**Rollback mode:** `immutable-release`。已推送的提交、tag、Release 与制品不撤回；发布中途停下或失败时按 megaui `AGENTS.md`「双仓同版本发布」与模板 ER-04、ER-10 处理，本卡不另行规定新的发布恢复协议（这部分流程的已知缺口见「风险登记」）。**未完成 / 阻断时的仓内状态同步提交（严格时点约束）：** 仅在以下两种时点之一，由本计划单一发布者在 `megaui` `main` 上提交一笔只修改三份共享记账文件（`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`）的精确签名状态同步提交——① **两仓 `docker.yml` 的 `release-gate` 均已实际 `success` 之后**（此后 `build`/`docker` 或 `mono-engine-deploy` 失败、阻断或无法满足全部适用 D 项）；或 ② **本次发布尝试已确认永久停止/中止，或 `REL-01` 已记为 `blocked`**（不再恢复原 tag 对应的 `release-gate`）。该提交如实登记已发生的提交 SHA、tag、Release、各 workflow 的 `run ID` / `attempt` / 结论、`REL-01` 状态与各卡的实际 `Lifecycle / Acceptance`（如 `remote-pending` 或 `blocked`），不创建新的 tag 或 Release。**在正常等待质量门、等待对端 tag 后重跑 `release-gate` 或适用 D 项仍在运行且仍可按既有规则恢复的窗口内，只在本地保留观察记录，严禁向任一仓 `main` 推送任何提交**（避免移动 `main` HEAD 触发 `release-gate.mjs:69-71,79-81,102-107` 拒绝原 tag；打 tag 之前不允许推送状态同步提交，若因他人推入提交或产品修复提交导致 HEAD 离开原 R 或原 M，须按「发布步骤」第 3 步按原 M 是否已推分流处理）。本计划的两条事实：RN-07 的迁移与 RN-26 及其依赖不因发布失败而撤回（见「里程碑验收与回滚」）；需要第二个版本时 REL-01 记为 `blocked`，须先取得用户新的决定并做规范性修订，第二次发布不计作原批准的那一次。

**Migration and rollback:** N/A：本卡不新增迁移；RN-07 的迁移随本次版本发布，升级顺序与止损规则静态正文见 RN-46 交付文档，动态迁移清单见「发布说明须写明的内容」。

**Security and privacy:** 继承 GC-07、GC-11；不记录令牌等凭据；可记录 SHA、树 ID、run ID、attempt、结论、UTC 时间、Release URL 与镜像标识。

**Performance budget:** N/A

**Estimated scope:** S（行为落点 0 个；发布写集为 mega2 的版本面文件与由工具链刷新的锁文件，按 G-04 不计入落点）

**Version increment:** `patch`

**Release boundary:** `plan release point of REL-01`

**C/D coverage from:** `self`

**Granularity:** `type=release; axis=本计划的版本发布; recovery=已推送的提交、tag、Release 与制品不撤回，失败处理按 megaui AGENTS.md 与模板 ER-04；仅在两仓 release-gate 均已 success 或发布已永久停止/REL-01 记为 blocked 时由单一发布者以只改三份共享记账文件的状态同步提交登记现状，需要第二个版本时 REL-01 记为 blocked; complete=yes; self-contained=yes; AC=11/12; VER=11/12; landing=0; prod-files=0; scope=S; deps=RN-46、DEP-05; writeset=序列化于 RN-46; release=REL-01 plan point; split-from=N/A; exception=N/A`

### Task RN-24: 计划终态证据收口

**Task type:** `release`

**Lifecycle / Acceptance:** `pending` / 空（尚未推进；每次推进时在此追加状态与 UTC 时钟时间）

**Description:** RN-23 在提交 R 之后才取得的发布结果只能写进其后的一笔 megaui 提交，所以本计划设这张卡：在 RN-23 发布与全部适用 D 项均了结之后，以一笔只含三份共享记账文件的提交登记全部 21 张前置卡与 RN-23 的终态和发布结果，不发布新版本。唯一行为轴：计划终态收口。

**Out of scope:** 任何产品行为变化；新的版本、tag 或 Release。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 采用 megaui 成员推送变体的计划必须设一张组外的终态仅证据收口卡，由它补记发布点的发布结果；收口卡自己推送之后才有的结果按模板「终止链末端提交例外」与 `plan-status.md` 维护规则第 6 条由 `plan-status.md` 下一次例行同步补记 | `../mega2/docs/plan/plan-template.md` G-12 的 megaui 成员推送变体与「使用规则」的「终止链末端提交例外」；`docs/plan/plan-status.md:5-14` |
| megaui 的目录索引是一张三列的表（计划、类型、状态与摘要），第一列是指向文档的链接，包含模板、状态总表与各份计划，每份文档一行；别的计划的摘要里可以提到本计划的文件名 | `docs/plan/README.md:5-12`（表头及各文档行，随目录新增计划顺延） |
| 链接检查器只遍历 `docs/` 下的相对链接：不检查 HTTPS 链接，跳过纯片段链接，检查目标文件前会去掉 `#片段` | `scripts/check-docs-links.sh:13-20` |
| megaui 的 `ci.yml` 对同一分支的新推送会取消未结束的旧运行 | `.github/workflows/ci.yml:12-14` |

**Acceptance criteria:** 以下是本卡在**提交前 / 评审前（A 门）**核对的本卡特有判据，逐条显式标注独立谓词数（合计 `10/12`，未超 `release` 上限）；「Verification」中同编号的行给出可执行只读命令或具名人工核对并按独立核对项标注（`VER=9/12`，其中 7 项人工核对 + 2 条可执行只读命令，对齐适用模板 G-03 手工证据计数细则 `../mega2/docs/plan/plan-template.md:428`）。属于模板 ER-04 / G-12 记录链的通用终态与远端证据补记项，以及属于 `docs/plan/plan-status.md` 维护规则第 1、4、5 条的通用义务（顶部 UTC 快照时间刷新、「一、计划一览」行与前 22 张卡展开状态行逐卡核对——原 `RN-24-04` 已迁入下方「收口步骤」③，编号不复用），归入下方「收口步骤」的强制核对清单，不计入本卡 AC / VER。「本计划的索引行」指 `docs/plan/README.md` 的表中第一列是一个链接、且链接目标为 `plan-20261126-docs-editor-input-backlinks.md` 的行，不论链接文字是什么。RN-24-01 至 RN-24-03 按渲染后的表格与可点击链接核对，反引号里的源码不算链接。

- [ ] **RN-24-01**（提交前 / A 门）`docs/plan/README.md` 中本计划的索引行恰有一行。〔人工核对；1 项谓词〕
- [ ] **RN-24-02**（提交前 / A 门）该行第三列里链接文字为 `megaui v<version>` 的链接恰有一个、版本是已发布的版本、链接目标与 RN-23 登记的 megaui Release `url` 逐字相同（3 项独立谓词）。〔人工核对；3 项谓词〕
- [ ] **RN-24-03**（提交前 / A 门）该行第三列里链接文字为 `mega2 v<version>` 的链接恰有一个、版本是已发布的版本、链接目标与 RN-23 登记的 mega2 Release `url` 逐字相同（3 项独立谓词）。〔人工核对；3 项谓词〕
- [ ] **RN-24-05**（提交前 / A 门）以单一可执行只读命令（禁用易被 `PYTHONOPTIMIZE=1` 跳过的 `assert`，一律以显式非零退出 `sys.exit` 报告失配）同时核验两项独立谓词：① 解析本计划「完成判据」中全部 14 个带稳定编号条目（`DC-01..DC-14`），精确比较有序三元组列表 `(编号, 勾选态, 是否含 [末端补记])` 及总复选框行数严格等于预期（9 项前置 `DC-01,02,03,06,07,08,10,11,13` 均为 `[x]` 且**不含** `[末端补记]`，5 项 `DC-04,05,09,12,14` 均为 `[ ]` 且**均含** `[末端补记]`，拒绝缺项、多行、重复编号或反向误标；既不在评审前提前宣称 RN-24 自身 `PASS`，也不在评审后再改候选文件，1 项）；② 解析本计划「兼容与文档收口」小节（至「实施证据汇总」前），确认该节复选框总数恰为 6 项且全部为 `[x]`（防止 `DC-07` 在未完成勾选时假阳性通过，1 项）。〔只读命令；2 项谓词〕
- [ ] **RN-24-06**（提交前 / A 门）`bash scripts/check-docs-links.sh` 退出码为 0。〔只读命令；1 项谓词〕

**Verification:**

- [ ] RN-24-01（提交前 / A 门）：人工在渲染后的 `docs/plan/README.md` 索引表中逐行查看第一列链接目标，指向 `plan-20261126-docs-editor-input-backlinks.md` 的行恰有一行。〔1 项核对〕
- [ ] RN-24-02（提交前 / A 门）：人工在该行第三列的渲染结果中逐项核对：① 文字为 `megaui v<已发布的版本>` 的链接恰有一个，② 版本号等于已发布版本，③ 链接目标 URL 与 RN-23 登记的 megaui Release `url` 逐字相同。〔3 项核对〕
- [ ] RN-24-03（提交前 / A 门）：人工在该行第三列的渲染结果中逐项核对：① 文字为 `mega2 v<已发布的版本>` 的链接恰有一个，② 版本号等于已发布版本，③ 链接目标 URL 与 RN-23 登记的 mega2 Release `url` 逐字相同。〔3 项核对〕
- [ ] RN-24-05（提交前 / A 门）：`python3 -c 'import pathlib,re,sys; txt=pathlib.Path("docs/plan/plan-20261126-docs-editor-input-backlinks.md").read_text("utf-8"); parts=txt.split("## 完成判据\n",1); s=parts[1] if len(parts)==2 else sys.exit("MISSING_DC_SECTION"); all_cb=re.findall(r"^- \[[ x]\] ",s,re.M); rows=re.findall(r"^- \[([ x])\] \*\*(DC-\d{2})\*\*(.+)$",s,re.M); got=[(k,v,"[末端补记]" in r) for v,k,r in rows]; exp=[(f"DC-{i:02d}"," " if i in (4,5,9,12,14) else "x",i in (4,5,9,12,14)) for i in range(1,15)]; sys.exit(f"DC_MISMATCH len={len(all_cb)}/{len(rows)} got={got}") if len(all_cb)!=14 or got!=exp else None; cp=txt.split("## 兼容与文档收口\n",1); csec=cp[1].split("\n## 实施证据汇总\n",1)[0] if len(cp)==2 else sys.exit("MISSING_COMPAT_SECTION"); c_all=re.findall(r"^- \[([ x])\] ",csec,re.M); sys.exit(f"COMPAT_MISMATCH states={c_all}") if len(c_all)!=6 or any(x!="x" for x in c_all) else print("DC_AND_COMPAT_OK")'`（退出码 0，输出 `DC_AND_COMPAT_OK`；不使用 `assert`，在 `PYTHONOPTIMIZE=1` 下同样严格非零失败）。〔1 项核对〕
- [ ] RN-24-06（提交前 / A 门）：`bash scripts/check-docs-links.sh`（退出码 0，输出以 `check-docs-links: OK` 开头）。〔1 项核对〕

**收口步骤:** **开工条件：** RN-23 的发布与全部适用 D 项均已了结——两仓 GitHub Release 已发布，两仓版本 tag 的 `docker.yml`（`release-gate`、amd64/arm64 `build`、`docker`）均实际 `success`，**且** mega2 `mono-engine-deploy.yml` / `build-and-push` 已满足下列三条合法路径之一：① M 的该次 `build-and-push` 运行实际 `success`；② 在两仓 `docker.yml` 的 `release-gate` 均已实际 `success` 之后，按模板 ER-10 完成具名前滚修复提交 `F`，保留 M 的失败或缺失观察记录并核验 `F` 的 `build-and-push` 实际 `success`（同时登记 M 观察记录、F SHA、F 与 M 的关系及 F 的 `run ID` / `attempt` / 结论）；③ 按模板 waiver 白名单取得具名用户批准的 D 延期 `EX-*` + `DEFER-*` 并登记。上述三条合法路径均未满足时，一律不得开工本卡，维持 `remote-pending`（按 RN-23 `Rollback mode` 的严格时点约束登记现状）。**ER-04 / G-12 记录链、模板第 295 行顺序与 `plan-status.md` 维护规则强制核对清单（A/B → ER-05 → C①/③/④/⑤/⑥ 按序完成并留存核对结果，不计入 G-03）：** ① 21 张前置卡的 `Lifecycle / Acceptance` 均登记为 `done` / `complete`（状态转移时间取实际观察到该结果的 UTC 时间，不填补记时间），「实施证据汇总」逐行补齐了各卡提交 SHA 与按 `event=push, branch=main` 及 `--attempt` 核验的 `quality` run ID、`attempt` 及结论（按实际发生的三种形式之一）；② RN-23 的 `Lifecycle / Acceptance` 登记为 `done` / `complete`，「实施证据汇总」RN-23 行补齐了 R 与 M 两个提交 SHA、R 父提交等于 `RN-23-02` megaui 审计终点 SHA 的核对记录、C② 版本面 diff/版本号/M 父提交等于 `RN-23-03` mega2 审计终点 SHA 三项核对、打 tag 前确切 R/M 聚合复验记录、各自按 `--limit 1` + `event=push, branch=main` + `--attempt` 核验的质量门（run ID、`attempt`、结论）、两仓版本 tag 与解引用 SHA、两仓 GitHub Release `url`、两仓版本 tag `docker.yml`（run ID、`attempt`、4 个 job 结论）及 mega2 `mono-engine-deploy.yml` / `build-and-push`（按上述三条合法路径之一完整登记）；③ **评审前一次性准备并暂存完整三文件候选（严格遵守「候选一致性」，禁止评审后再修改受审文件）**：在运行 A 门（`RN-24-01, 02, 03, 05, 06`）与 B/ER-05 评审之前，先在三份共享记账文件（`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`）中一次性准备并 `libra add` 暂存完整候选——前 22 张卡在计划正文与 `plan-status.md` 展开行均一致为 `done` / `complete`；`plan-status.md` 顶部快照 UTC 时间已刷新且「一、计划一览」中本计划行维持 `实施中`；`docs/plan/README.md` 本计划摘要已包含两仓 Release 链接且**尚未**标记「已完成」或「已收口」；本卡自身 `Lifecycle / Acceptance` 拟写为 `in-progress` / `locally-accepted`（并在计划正文与 `plan-status.md` 展开行注明该拟登记状态以 A/B、ER-05 与 C 全部通过并提交为生效条件；本卡在「实施证据汇总」的实绩行留待推送后例行同步据实一次性补齐，不在评审前预填未知的 ER-05 与 C 结论）；「兼容与文档收口」全部 6 项在逐项核实（含第 5 项两项人工核对：本计划改动文档中各 `#片段` 目标标题存在、`TEST-CATALOG.md` 指向各 `catalog/<spec>.md` 链接可达，该核对结果随 B 门 / ER-05 复核并在推送后例行同步写入 RN-24 证据行）后全部勾选为 `[x]`；「完成判据」中 9 项非 `[末端补记]` 项（`DC-01,02,03,06,07,08,10,11,13`）已勾选、5 项 `[末端补记]` 项（`DC-04,05,09,12,14`）保持未勾选。随后对该已暂存候选运行 A 门与 B/ER-05 评审；④ **严格遵循适用模板 `../mega2/docs/plan/plan-template.md:295` 的「ER-05 `PASS` 先于 C」顺序（C② 版本修改 / C⑦ tag / C⑧ Release 不适用）**：取得 ER-05 `PASS` 后、在不修改任何受审文件的前提下，对该同一冻结候选依次执行并留存 **C① 只读版本面一致性预检**（确认 `megaui` 无独立版本面，且 `../mega2` 提交 M 上的 `Cargo.toml` 与 `Cargo.lock` 中 `name = "mega2"` 版本号均严格等于已发布的 `v<version>`）→ **C③ megaui 最终树三门**（按「执行检查必备需求」的「完成契约」执行 `pnpm turbo run typecheck` [CMD-01]、`pnpm turbo run lint` [CMD-03]、`CI=true DATABASE_URL="$RN_PG_URL" pnpm vitest run` [CMD-05，按 4 文件路径白名单与实际 `liveBaseUrl` 探活核销] 及文档/品牌/密钥表面门）→ **C④ 构建门**（`pnpm turbo run build` [CMD-02]）→ **C⑤ 精确签名提交**（原样提交该已暂存冻结候选，核验 `Signed-off-by` 与 `gpgsig`）→ **C⑥ 推送并确认 `megaui` `origin/main` ref 已更新**（C①/③/④ 核对结果随本卡完整实绩在推送后例行同步中补记于「实施证据汇总」；若任一门或评审需修改，改完后重新暂存并从 A 门与 ER-05 起重跑）。**末端提交推送后的四分支观察与例行同步（严格遵守模板第 49 行「终止链末端提交例外」与本仓模板第 39 行）：** 至迟在 RN-24 推送后的下一工作日观察一次远端运行并按期入库登记实际状态，按实际状态执行四分支之一：① **仍在排队/运行中**：在下一工作日截止前可先等待其自然结束（常规 `quality` 超时上限 120 分钟，避免无谓取消）；若至下一工作日截止时仍处于 `queued` 或 `in_progress`，**按模板第 49 行如期入库登记**：搭车例行同步或提交一笔明确的 `plan-status.md` 维护提交，在 `plan-status.md` 的 RN-24 行登记 `remote-pending` 与提交 SHA、已有的 `run ID`、`attempt`、观察 UTC 时间及当时实际状态（`queued`/`in_progress`，不把本计划或 RN-24 标记为 `done`/`complete`，不重启终止链；并在 `plan-status.md` 的 RN-24 行备注显式注明「模板第 49 行过渡窗口，勿按维护规则第 4 条回改」；本计划正文的状态字段留待终态例行同步统一更正，该过渡窗口内的状态差异属于模板第 49 行「终止链末端提交例外」，不按 `plan-status.md` 维护规则第 4 条回改）；因 `megaui` `.github/workflows/ci.yml:12-14` 设置了 `cancel-in-progress: true`，该维护提交推送后会取消 RN-24 仍在排队/运行中的旧运行，待该维护提交自身的 `quality` 运行结束且 `main` 上无 `queued`/`in_progress` 的 `quality` 运行后（若自托管 runner 持续不可用/排队连续超 2 个工作日则先升级由用户裁定），对被取消的原 RN-24 运行按分支 ③ 在原 SHA 重跑 `quality` 取得 `success` 后按 ② 收口，无法重跑或失败则转分支 ④；② **已 `success`**：执行一次状态例行同步提交，登记 RN-24 的提交 SHA、`quality` run ID / `attempt`、观察 UTC 时间与 `success` 结论，一并更新 `docs/plan/plan-status.md`（「一、计划一览」改为 `已收口`、RN-24 展开行改为 `done` / `complete`）、`docs/plan/README.md`（本计划摘要改为最终状态），**并在本计划正文中仅更新三处终态字段**：RN-24 的 `Lifecycle / Acceptance`（改为 `done` / `complete`）、「实施证据汇总」中 RN-24 行的完整实绩（含 A/B 门 Verification 结果摘要、兼容与文档收口第 5 项两项人工核对结论、ER-05 `PASS` 结论、C①/③/④ 最终树检查记录、提交 SHA、远端确认与 `quality` 字段）、以及「完成判据」的 5 项 `[末端补记]` 勾选（`DC-04,05,09,12,14`；该例行同步提交自身不再要求登记推送门，终止于此）；③ **已 `cancelled`**：保留原观察记录，先确认 `main` 上当前无 `queued` 或 `in_progress` 的 `quality` 运行（否则待其结束后再重跑），再在原 SHA 上重跑 `quality` 取得 `success`（登记新 `attempt`）后按 ② 收口，无法重跑或失败转 ④；④ **失败、确认未触发，或原运行 `cancelled` 且无法重跑**：无需等待不存在的运行，保留原 SHA 的失败 `run ID` / `attempt`、原 `cancelled` 的 `run ID` / `attempt` 及无法重跑的事实依据、或确认未触发观察记录（仓库、ref、SHA、核实 UTC 时间与依据，无 run ID），提交经完整本地门（含模板第 295 行 C①/③/④）与 ER-05 评审的具名前滚修复提交，待该修复提交的 `quality` 实际 `success` 后，在例行同步中同时登记原观察记录、RN-24 及修复提交的完整实绩（含 A/B 门 Verification、ER-05 `PASS`、C①/③/④ 核对、修复提交 SHA、修复提交成功 `run ID` / `attempt` 及受影响验收复核结果）作为 RN-24 与本计划的终态收口证据。

**Dependencies:** RN-23（前一张卡；消费：RN-23 的发布结果与全部适用 D 项了结证据）

**Deliverables:** `docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Implementation write set:** `docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`

**Release write set:** N/A

**Files likely touched:** 同 `Implementation write set`

**Docs and compatibility impact:** N/A：本卡只更新计划、状态总表与目录索引的状态。

**Rollback mode:** `forward-only`。本卡的提交是 RN-23 的发布结果与各卡终态的首次入库，不整卡 revert。只前滚订正：发现登记有误时，以新的提交追加更正项、更正值、依据与时间，保留原记录。

**Migration and rollback:** N/A：无 schema 迁移

**Security and privacy:** 继承 GC-07、GC-11；不记录令牌等凭据

**Performance budget:** N/A

**Estimated scope:** S（3 个共享记账产物文件；行为落点 0 个）

**Version increment:** `N/A`

**Release boundary:** `independent`（ER-08 终态仅证据收口）

**C/D coverage from:** `self`（见「收口步骤」）

**Granularity:** `type=release; axis=计划终态收口; recovery=只前滚订正：以新的提交追加更正项、更正值、依据与时间，保留原记录; complete=yes; self-contained=yes; AC=10/12; VER=9/12; landing=0; prod-files=0; scope=S; deps=RN-23; writeset=序列化于 RN-23; release=independent; split-from=N/A; exception=N/A`

## 测试矩阵

本表按类别汇总各卡的测试。验收以各卡 `Verification` 所列的命令为准；RN-23-01 重跑的是各卡命令的全集，不是本表的命令。

| 类别 | 必须覆盖 | Target / command | 资源与清理 |
|---|---|---|---|
| 单元（编辑器） | 块拆分、行内格式、`/` 菜单、代码块按键与字面量（含重新挂载已保存正文的 RN-26-01、RN-26-16）、菜单抑制、编号项输入 | `pnpm vitest run packages/ui/src/content/editor --reporter=verbose` | 无外部资源 |
| 单元（阅读、节点与旧标签归一化） | 行内格式、分割线、代码块与编号的只读渲染；节点序列化与 TODO 状态宏；旧标签引用的归一化——受保护的 `C#` 保持原样，普通文本末尾的 `#` 照旧删除（RN-26-15、RN-26-17） | `pnpm vitest run packages/ui/src/content/reader packages/ui/src/content/tag-references.test.tsx packages/content/src/nodes --reporter=verbose` | 无外部资源 |
| 单元（Web） | 反向链接组件 | `pnpm vitest run apps/web/tests/unit/doc-references.test.tsx --reporter=verbose` | 无外部资源 |
| 集成（数据库） | 保存与读回、块摘要、来源块提取与写入、祖先批量读取、反向链接响应 | `CI=true DATABASE_URL="$RN_PG_URL" pnpm vitest run packages/engine/src/services/docs --reporter=verbose` | 运行前先满足「执行检查必备需求」的「Docker 端点」前置；一次性 Postgres，运行后销毁 |
| 迁移 | RN-07 迁移的列元数据、含数据前滚、重跑、中断恢复、旧写入方式 | `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose` | 运行前先满足「执行检查必备需求」的「Docker 端点」前置；Docker 中的一次性 Postgres，由测试销毁 |
| 契约 | 两条反向链接路由的字段与省略规则 | `CI=true pnpm vitest run apps/web/tests/contract/mega-content.spec.ts --reporter=verbose` | 运行前先满足「执行检查必备需求」的「Docker 端点」前置；夹具自建的 Docker Postgres |
| 守卫（联调脚本） | `scripts/e2e-live-stack.sh` 的命名、守卫、清理与失败路径，以桩命令运行（RN-45）；脚本第一次真实运行是第一道 E2E 门（RN-02） | `pnpm vitest run tests/guards/e2e-live-stack.test.ts --reporter=verbose` | 无外部资源 |
| E2E | 行内格式的键入与计算样式、版本显示、菜单标签与侧栏聚焦、代码块与分割线的折叠和聚焦显示、代码块的按键与页面的保存请求、编号显示、反向链接跳转 | `bash scripts/e2e-live-stack.sh <各卡指定的 spec>`（脚本由 RN-45 交付） | 联调栈的启动与清理由该脚本完成；运行前的前置见「执行检查必备需求」 |
| 安全 | 反向链接的来源过滤：不存在、已软删除、被明确拒绝读取的文档来源既不出现在响应中（RN-44 的过滤夹具用例），也不进入祖先读取（RN-43 的用例）；可读来源作对照 | `links.test.ts`（RN-44-01 响应；RN-44-02 文档评论按父文档判定；RN-44-03 块引用计数；RN-44-04 CL 目标的别名合并与非文档来源放行；RN-44-05 `kind=issue` 的集合；RN-43-06 祖先读取的键；RN-43-07 Issue / CL 共用分支上被软删除来源的键） | 一次性 Postgres |
| 性能 | 祖先读取取回的数据量、键数上限、上溯深度与查询次数；接口的去重与分批调用 | `blocks.test.ts`、`links.test.ts` 中的对应用例，见「性能与容量摘要」 | 一次性 Postgres |

## 追溯表

| 任务 | 来源/证据 | megaui 落点 | 文档/兼容动作 | 指定测试 |
|---|---|---|---|---|
| RN-45 | GAP-01 | `scripts/e2e-live-stack.sh` | `apps/web/tests/e2e/TEST-CATALOG.md` | `e2e-live-stack.test.ts` |
| RN-25 | GAP-02 | `packages/ui/src/content/editor/commands.ts`、`packages/ui/src/content/editor/plugins/block-structure.tsx`、`packages/ui/src/content/editor/plugins/block-focus.tsx`、`packages/ui/src/content/editor/editor.tsx` | `docs/implementation/document-page-features.md` | `block-structure.test.tsx`、`commands.test.ts`、`editor.test.tsx`、`block-focus.test.tsx` |
| RN-02 | GAP-02 | `packages/ui/src/content/editor/plugins/inline-format.tsx`、`packages/ui/src/content/editor/editor.tsx`、`packages/ui/src/styles/mega-outliner.css` | `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-inline-format.md`、`apps/web/tests/e2e/TEST-CATALOG.md` | `inline-format.test.tsx`、`editor-mirror.test.tsx`、`editor.test.tsx`、`workspace-docs-inline-format.spec.ts` |
| RN-33 | GAP-02 | `packages/ui/src/content/reader/reader-core.tsx` | `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-inline-format.md`、`apps/web/tests/e2e/TEST-CATALOG.md` | `docs.test.ts`、`validation.test.ts`、`reader.test.tsx`、`workspace-docs-inline-format.spec.ts`、`blocks.test.ts` |
| RN-03 | GAP-03 | `packages/ui/src/content/editor/plugins/quick-commands.tsx`、`apps/web/app/[lang]/workspace/docs/components/doc-roam-shortcuts.tsx` | `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-roam.md`、`apps/web/tests/e2e/TEST-CATALOG.md` | `quick-commands.test.tsx`、`workspace-docs-roam.spec.ts` |
| RN-40 | GAP-03 | `packages/content/src/nodes/nodes-core.ts`、`packages/ui/src/styles/mega-outliner.css`、`packages/ui/src/content/reader/reader-core.tsx`、`packages/ui/src/content/editor/plugins/block-collapse.tsx` | `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-code-block.md`、`apps/web/tests/e2e/TEST-CATALOG.md` | `workspace-docs-code-block.spec.ts`、`nodes-core.test.ts` |
| RN-34 | GAP-03 | `packages/ui/src/content/editor/plugins/quick-commands.tsx`、`apps/web/app/[lang]/workspace/docs/components/doc-roam-shortcuts.tsx` | `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-roam.md`、`apps/web/tests/e2e/TEST-CATALOG.md` | `quick-commands.test.tsx`、`docs.test.ts`、`reader.test.tsx`、`workspace-docs-roam.spec.ts` |
| RN-35 | GAP-03 | `packages/ui/src/content/editor/plugins/code-block.tsx`、`packages/ui/src/content/editor/plugins/block-structure.tsx`、`packages/ui/src/content/editor/plugins/block-focus.tsx`、`packages/ui/src/content/editor/editor.tsx` | `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-code-block.md`、`apps/web/tests/e2e/TEST-CATALOG.md` | `code-block.test.tsx`、`workspace-docs-code-block.spec.ts`、`editor.test.tsx`、`block-structure.test.tsx` |
| RN-26 | GAP-03 | `packages/ui/src/content/editor/plugins/completed-page-references.tsx`、`packages/ui/src/content/editor/plugins/block-reference-syntax.tsx`、`packages/ui/src/content/editor/plugins/block-embed-paste.tsx`、`packages/ui/src/content/editor/plugins/images.tsx`、`packages/ui/src/content/editor/plugins/roam-syntax.tsx`、`packages/ui/src/content/editor/plugins/inline-format.tsx`、`packages/ui/src/content/editor/plugins/code-block.tsx`、`packages/ui/src/content/editor/plugins/block-structure.tsx`、`packages/ui/src/content/editor/commands.ts`、`packages/ui/src/content/editor/editor.tsx`、`packages/ui/src/content/tag-references.tsx` | `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-code-block.md`、`apps/web/tests/e2e/TEST-CATALOG.md` | `code-block.test.tsx`、`workspace-docs-code-block.spec.ts`、`document-links.test.tsx`、`block-embed-paste.test.tsx`、`block-structure.test.tsx`、`tag-references.test.tsx` |
| RN-36 | GAP-03 | `packages/ui/src/content/editor/plugins/wikilinks.tsx`、`packages/ui/src/content/editor/plugins/block-refs.tsx`、`packages/ui/src/content/editor/plugins/embeds.tsx`、`packages/ui/src/content/editor/plugins/quick-commands.tsx` | `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-code-block.md`、`apps/web/tests/e2e/TEST-CATALOG.md` | `editor.test.tsx`、`wikilinks.test.tsx`、`workspace-docs-code-block.spec.ts` |
| RN-04 | GAP-03 | `packages/ui/src/content/editor/plugins/quick-commands.tsx`、`apps/web/app/[lang]/workspace/docs/components/doc-roam-shortcuts.tsx` | `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-roam.md`、`apps/web/tests/e2e/TEST-CATALOG.md` | `quick-commands.test.tsx`、`docs.test.ts`、`reader.test.tsx`、`workspace-docs-roam.spec.ts`（共用手写夹具 `packages/content/src/nodes/__fixtures__/code-block-doc.json`） |
| RN-05 | GAP-03 | `packages/ui/src/content/editor/ordered-list.tsx`、`packages/ui/src/content/editor/editor.tsx`、`packages/ui/src/styles/mega-outliner.css`、`packages/ui/src/content/reader/reader-core.tsx` | `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-ordered-list.md`、`apps/web/tests/e2e/TEST-CATALOG.md` | `workspace-docs-ordered-list.spec.ts`、`ordered-list.test.tsx`、`commands.test.ts`、`reader.test.tsx`（含测试夹具生成脚本 `packages/ui/src/content/editor/__fixtures__/generate-legacy-ordered-list.ts`） |
| RN-41 | GAP-03 | `packages/ui/src/content/editor/commands.ts`、`packages/ui/src/content/editor/plugins/block-structure.tsx`、`packages/ui/src/content/editor/plugins/block-focus.tsx`、`packages/ui/src/content/editor/editor.tsx` | `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-ordered-list.md`、`apps/web/tests/e2e/TEST-CATALOG.md` | `workspace-docs-ordered-list.spec.ts`、`editor.test.tsx`、`block-structure.test.tsx`、`block-focus.test.tsx` |
| RN-07 | GAP-04 | `packages/database/drizzle/<NNNN>_content_link_source_block.sql`、`packages/database/drizzle/meta/_journal.json`、`packages/database/drizzle/meta/<NNNN>_snapshot.json`（当前候选 `0030`，开工时取 journal 末项 + 1）、`packages/database/src/schema/mega/mega-content.ts` | `docs/implementation/embed-references.md` | `migrate.test.ts` |
| RN-42 | GAP-04 | `packages/engine/src/services/docs/links.ts` | `docs/implementation/embed-references.md` | `links.test.ts`、`docs.test.ts` |
| RN-08 | GAP-04 | `packages/engine/src/services/docs/blocks.ts` | `docs/implementation/embed-references.md` | `blocks.test.ts` |
| RN-44 | GAP-04 | `packages/engine/src/services/docs/links.ts` | `docs/implementation/document-page-features.md`、`docs/implementation/embed-references.md` | `links.test.ts` |
| RN-43 | GAP-04 | `packages/engine/src/services/docs/links.ts`、`packages/engine/src/services/docs/types.ts` | `docs/implementation/document-page-features.md`、`docs/implementation/embed-references.md` | `links.test.ts`、`mega-content.spec.ts` |
| RN-06 | GAP-04 | `apps/web/app/[lang]/workspace/docs/components/doc-references.tsx`、`apps/web/app/[lang]/workspace/docs/[docId]/page.tsx` | `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs.md`、`apps/web/tests/e2e/TEST-CATALOG.md` | `doc-references.test.tsx`、`workspace-docs.spec.ts` |
| RN-37 | GAP-04 | `apps/web/app/[lang]/workspace/docs/components/doc-references.tsx`、`apps/web/app/[lang]/workspace/docs/components/doc-article.tsx`、`packages/ui/src/content/reader/use-block-deep-link.ts`、`packages/ui/src/styles/mega-outliner.css` | `docs/implementation/document-page-features.md`、`apps/web/tests/e2e/catalog/workspace-docs-backlinks.md`、`apps/web/tests/e2e/catalog/workspace-docs.md`、`apps/web/tests/e2e/TEST-CATALOG.md` | `doc-references.test.tsx`、`use-block-deep-link.test.tsx`、`workspace-docs-backlinks.spec.ts`、`workspace-docs.spec.ts` |
| RN-46 | 自 RN-23 拆出（一期升级与止损操作文档） | 仅文档 | `docs/implementation/document-page-features.md`（「一期升级与止损说明」小节） | 见卡内 Verification（17 项原子人工核对 + `check-docs-links.sh` + 无相对链接只读校验） |
| RN-23 | REL-01 的唯一发布点 | megaui 的记账提交 R（`docs/plan/plan-20261126-docs-editor-input-backlinks.md`、`docs/plan/plan-status.md`、`docs/plan/README.md`）；mega2 版本面（`../mega2/Cargo.toml`、`../mega2/Cargo.lock`）；两仓的 tag 与 GitHub Release | 发布说明写在两仓的 Release 中（静态正文逐字引用 RN-46 产物） | 聚合守卫：A 门（RN-23-01，3 条自动化/机械命令）在评审前候选树首次运行（同级 `mega2` 为 `RN-23-03` 审计终点 SHA）；C 阶段（发布步骤第 3 步）在确切 R/M 干净布局上打 tag 前复验 |
| RN-24 | RN-23 的全部适用 D 项了结之后、REL-01 之外的终态收口 | 仅三份共享记账文件 | N/A（仅更新三份共享记账文件） | 见卡内 Verification |

## 里程碑验收与回滚

| 里程碑 | 完成条件 | 发布/证据 | 回滚或前滚 |
|---|---|---|---|
| M0 | DEP-02、DEP-03 解除；`2e2100716e12` 已在 `origin/main` 且 `check-docs-links.sh` 退出码 0；RN-45 的推送门通过（原 RN-01 已作废） | 提交 SHA 与 `quality` run | RN-45 仅在首张消费脚本的带 E2E 门后继卡 RN-02 推送到 megaui `main` 之前可 revert（RN-25 不消费脚本），自 RN-02 交付起以前滚提交修复脚本 |
| M1 | Phase 1 各卡的推送门通过 | 同上 | 按 ADR-RN-08 的三个时点。RN-26 交付（推送到 megaui `main`）之前：各卡可 revert。RN-26 自交付起只前滚，不以库中是否保存过受保护内容为条件；它所修改或消费的文件所属的卡（RN-02 的 `inline-format.tsx`、RN-35 的 `code-block.tsx`，以及这两张卡依赖的 RN-25、RN-40）自 RN-26 交付起不整卡撤回，确需关闭其用户功能时，先以规范性修订改写那张卡的功能验收，再以保留 RN-26 保护代码与全部用例的前向提交关闭。RN-04 交付之后多出一个止损手段：撤回代码块入口，按 RN-04 的恢复说明进行；RN-04 尚未交付而保护有缺陷时，先停止写入（只读），再前滚修复。其余卡的 revert 见表下的规则 |
| M2 | Phase 2 各卡的推送门通过 | 同上；迁移已在测试库验证 | RN-07 一旦在保留使用的库上应用即只前滚。来源过滤（RN-44）只前滚，不 revert，任何恢复序列都不以撤回它结束；定位的缺陷撤回或前滚 RN-43：撤回之前须先撤回消费它的 RN-37；RN-06 不消费定位字段，可以保留，恢复后的树上重跑它的判据。展示的缺陷按出问题的那张卡撤回 RN-37 或 RN-06（ADR-RN-09 的恢复不变量）。其余卡的 revert 见表下的规则 |
| M3 | RN-23 的发布与全部适用 D 项均了结（两仓 GitHub Release 已发布，两仓版本 tag 的 `docker.yml` 实际成功，且 mega2 `mono-engine-deploy.yml` / `build-and-push` 满足 M 实际成功、两仓 `release-gate` 成功后按 ER-10 具名前滚修复并复核成功、或取得具名 D 延期三条合法路径之一）；RN-24 完成；「完成判据」全部满足 | RN-23 的发布结果，由 RN-24 的提交登记 | 见 RN-23 的 `Rollback mode` |

**回退以构建为单位。** 撤回一张卡之前，先按依赖逆序撤回已交付的、在 `Dependencies` 中存在运行时、编译或测试产物消费关系的后继卡，或者保留被消费的接口、以前向提交修复；仅作文档口径参照的纯文档卡（如 `RN-46` 交付时核对 `RN-04` 止损流程，关闭 `RN-04` 代码块入口时保留 `RN-46` 操作文档）以及只为串行化记账文件而设的依赖边不要求连带撤回。恢复提交不反向应用被撤回卡的提交中对计划、状态总表与索引的记账内容：保留其中为前一张卡补记的证据行，登记恢复提交与被撤回卡的实际状态，重算状态总表与索引摘要；部署前只读复核这三项。任何 revert 之后、部署之前，都在 revert 后的树上重跑仍然保留的各卡的 Verification（功能已按规范性修订关闭的卡，以修订后的功能验收为准）；被撤回的卡的用例随它一起撤走，不在此列。RN-26 已经交付时，其中必须包含 RN-26 的全部用例（其中 RN-26-01、RN-26-16 分别重新打开含代码块与仅含行内代码的已保存正文，经历一个自动保存周期后核对节点类型、原文与格式位）。RN-44 已经交付时，其中必须包含 RN-44 的过滤夹具用例。不通过的构建不得部署：先停止写入（只读），再前滚修复。同理，不支持把 Web 回退到本计划版本之前的构建（见 RN-46 文档 `RN-46-08`/`RN-46-16` 与 RN-23 发布说明）。

### 故障恢复矩阵

| 故障点 | 可接受残留 | 恢复动作 | 禁止结果 |
|---|---|---|---|
| RN-07 的迁移执行中被中断 | 库处于「未应用」（事务已回滚，三列输出 `absent\|0\|0`）或「已应用」（提交已完成、三列输出 `text/YES/true\|1\|1`，即列定义符合 RN-07-01、账本哈希恰有 1 行且其 `created_at` 精确等于 `_journal.json` 的 `<W>`）之一 | 按 RN-07「Migration and rollback」的诊断顺序与三分支执行：① 先确认迁移进程已退出，核实 `${RN_TARGET_PG_URL:?}` 非空并取得 `<H>` 与 `<W>`；② 先对 `"${RN_TARGET_PG_URL:?}"` 执行卡内那条三列只读查询（不得先重跑）；③ 仅当结果为 `absent\|0\|0` 时才显式绑定同一目标库执行 `DATABASE_URL="${RN_TARGET_PG_URL:?}" pnpm --filter @megaui/database db:migrate`，随后再查 `"${RN_TARGET_PG_URL:?}"` 确认达到 `text/YES/true\|1\|1`；若初始即 `text/YES/true\|1\|1` 则完成；其它任何组合（含 `text/YES/true\|1\|0` 即 `created_at` 不符 `<W>`、列定义不符 `text/YES/true`、列存在而账本无记录、列不存在而账本有记录等）立即停止、不重跑，确认 schema 与账本差异后以新的前向迁移或运维订正处理 | 在未查明状态或已不一致的库上贸然重跑迁移器；在未显式绑定 `DATABASE_URL="${RN_TARGET_PG_URL:?}"` 时误对其它库执行迁移；把列定义不符或 `created_at` 不符 `<W>` 的库误判为已应用放行；库处于半迁移状态；账本与列不一致 |
| RN-07 的迁移已应用、旧链接写入路径仍写入（不提供 `source_block_id`） | 新列为 NULL | 省略该列的旧链接写入由 RN-07-10 验证（发布前须通过），无需特殊处理；但跨越上一稳定版（撰写时为 `v0.44.0`，开工时刷新）至确切 R 的 `_journal.json` 末项期间其余中间/伴随迁移的旧版 Web 整站兼容性未经验证，升级须按 RN-46 交付文档与 RN-23 发布说明执行停写切换，不让旧版 Web 在整批迁移后持续对外服务 | 旧链接写入因新列报错；在未验证跨整批迁移兼容性的前提下让旧版 Web 与整批迁移后的库持续混跑 |
| 需要撤回 RN-42 或 RN-43，而 RN-07 的迁移已应用 | 新列及其已写入的值 | revert 应用代码；迁移文件保留 | 从源码撤掉已应用迁移的 SQL 或 journal |
| 来源过滤（RN-44）交付之后，过滤、来源块定位（RN-43）或页面展示（RN-06、RN-37）出现缺陷 | 已写入的 `source_block_id`；回落为文档级链接的条目 | RN-44 只前滚；定位缺陷撤回或前滚 RN-43（撤回须先撤回 RN-37；RN-06 可以保留，恢复后重跑它的判据），展示缺陷撤回 RN-37 或 RN-06；恢复后重跑 RN-44 的过滤夹具用例（保持不存在、已软删除、不可读三类来源排除不变量） | 以撤回 RN-44 结束的任何恢复序列——既有的侧栏会重新显示已软删除的文档来源及其评论来源的标题与摘要，块引用计数也会重新计入这些来源 |
| RN-26 交付之后发现它的缺陷 | 已保存的代码块与行内代码 | 前滚修复 RN-26。自 RN-26 交付起保留 RN-26 及其依赖的卡；RN-04 已交付而需要止损时，按 RN-04 的恢复说明撤回其产品改动，恢复后的构建须通过 RN-26 的全部用例（含 RN-26-01、RN-26-16）才可部署；没有合格的构建时先停止写入 | 回退 RN-26 的保护或它依赖的文件；把 Web 回退到本计划版本之前的构建——已保存的代码块与行内代码在重新打开时被转换并经自动保存写回 |
| 链接行仍在，而它记录的来源块已不在块索引中，或该块的父链中断 | 指向不存在块的 `source_block_id` | 只对已通过来源过滤的文档来源：接口回落为文档级链接；来源文档下一次带正文的保存在同一事务内重建链接行与块索引。正常的移动（块 ID 保留、新的父链完整）在保存后返回新的路径；删除唯一的引用并保存后，对应的反向链接行消失——这两种情形不回落。没有通过来源过滤的来源不回落，整条不返回 | 返回指向错误块或其它文档的定位；以回落为由返回不合格来源的条目 |
| RN-23：发布中断，或其中某一步失败 | 已推送的提交、tag、已创建的 Release 与已发布的镜像，全部保留 | 按 megaui `AGENTS.md`「双仓同版本发布」与模板 ER-04 处理；**仅在两仓 `docker.yml` 的 `release-gate` 均已实际 `success` 之后、或本次发布尝试已确认永久停止/中止或 `REL-01` 记为 `blocked` 时**，由单一发布者以只改三份共享记账文件的状态同步提交登记已发生的远端事件与各卡实际状态（仍可按既有规则恢复或等待 `release-gate` 时只在本地保留观察记录、不推送任一仓 `main`）；需要第二个版本时 REL-01 记为 `blocked`，由用户决定 | 在 `release-gate` 尚未通过且仍可恢复的窗口内向 `main` 推送状态提交破坏 `tag == main HEAD`；移动或删除已推送的 tag；绕过 `release-gate` 构建镜像；把第二次发布计作原批准的一次 |

## 风险登记

| 风险 | 影响 | 缓解 | 任务 |
|---|---|---|---|
| Roam 标记与通用 Markdown 的含义不同；`__init__` 之类已成对闭合的标识符在键入时会被转换 | 中：用户键入的标识符变成斜体 | 一次撤销还原（RN-02-13）；写在行内代码或代码块内则不转换（RN-02-09、RN-02-10、RN-02-21、RN-26）。在普通文本中键入这类标识符被转换是接受的剩余风险 | RN-02、RN-26 |
| 打开旧文档时转换改写已有正文 | 高：静默改写并自动保存 | 由 RN-02 指定用例验证四个入口保留原文：加载（RN-02-06，旧正文夹具）、粘贴（RN-02-07）、镜像同步（RN-02-08）与远端协作更新（RN-02-18）；拖放等没有逐一验证的入口见本表「拖放文本等……」一行 | RN-02 |
| 协作模式与侧栏镜像中的撤销粒度未验证 | 中：撤销可能多撤或少撤一步 | 本计划只对未启用协作的主编辑器作出撤销判据；其余模式记为剩余风险，由后续计划的协作测试覆盖 | RN-25、RN-02 |
| 文档专用的拆分、按键与菜单抑制影响评论与聊天编辑器 | 中 | 各卡以实际挂载 `comment`、`chat` preset 的用例与基线比对 | RN-25、RN-35、RN-36、RN-41 |
| 代码块入口先于保护上线，或保护被回退 | 高：代码块与行内代码的内容被改写并保存 | 依赖顺序固定为保护在前（ADR-RN-08）；RN-26 自交付起只前滚，止损时按 RN-04 的恢复说明撤回其产品改动，恢复后的构建须通过 RN-26 的全部用例（RN-26-01、RN-26-16） | RN-26、RN-04 |
| 公开函数 `$insertNestedMegaListItem` 生成的块显示为序号加字面前缀 | 低：该函数没有生产调用方 | 记为兼容例外，不改写正文（RN-05-08、RN-05-09）；函数的弃用为 DEFER-RN-16 | RN-05 |
| 升级前保存的链接行没有来源块 | 低：只能跳到文档 | 回落为文档级链接。能归属到带块 ID 的包含块的文档引用，在来源文档下一次带正文的保存或旧格式正文的惰性升级后补齐；没有包含块的引用与非文档来源的链接行该列一直为 NULL | RN-42、RN-43 |
| 执行时 megaui 本地 `main` 上若有与本计划无关的未推送提交，或本计划依赖的前置尚未在远端（起草期间曾观察到这种状态；2026-11-27 核对时本地与远端一致） | 高：推送会一并发布未评审的提交，或在缺少前置的基线上提交 | 每次分支推送之前按 megaui `AGENTS.md`「提交流程」核对要推送的提交；不满足时停止并等待其所有者 | 全部会推送的卡 |
| mega2 版本面提交触发分支部署，在版本 tag 之前向 Harbor 推送 `latest` 与短 SHA 镜像 | 中：分支镜像先于版本发布出现 | 这是 mega2 既有的分支部署通道，属 RN-23 的适用 D 项（须满足 M 实际 `success`、两仓 `release-gate` 成功后按 ER-10 具名前滚修复并复核成功、或取得具名 D 延期 `EX-*` + `DEFER-*` 三条合法路径之一后才可收口） | RN-23 |
| 撰写时 megaui `main` 相对上一稳定版删除了 `/{lang}/workspace/agent` 及其线程页两条页面路由（不是本计划的卡造成的，且 `apps/web/lib/adapter/home.ts:202-207` 仍生成旧线程地址） | 高：按 RN-23-02 的停止条件，现状不能以 patch 发布 | 解除凭据唯一定义于「依赖登记表」的 `DEP-05`（恢复兼容入口并实测旧深链 / 新双仓发布更新审计基线 / 用户书面裁定）；凭据取得并登记之前 RN-23 停在兼容审计 | RN-23 |
| 发布的并发与恢复沿用既有的 v2.5 流程，它的已知缺口登记在模板「v2.6 的修订范围与未处理的存量问题」第 ④ 项，留待单独修订；本计划不为它们另加机制 | 中：发布过程中遇到这些缺口时可能需要停下，由用户决定 | megaui `AGENTS.md`「双仓同版本发布」与模板 ER-04；需要第二个版本时 REL-01 记为 `blocked` | RN-23 |
| megaui `main` 没有分支保护；mega2 `main` 由一条规则集保护，组织管理员可绕过（2026-11-27 读取） | 中：推送期间分支可能被他人改写 | 给仓库所有者的建议：为 megaui `main` 启用禁止删除与禁止强制改写的保护。它不是本计划的门 | RN-23 |
| 转发到另一台机器的 Docker socket 与本机 daemon 单看端点无法区分 | 低：测试资源可能创建在别的机器上 | 脚本只接受 unix socket 端点并在写入前核对端口与数据库实例归属（RN-45-05）；执行者运行前确认端点是本机的 daemon；其余记为接受的剩余风险 | RN-45；含 E2E 的卡、数据库与契约套件 |
| 发布后有人把 Web 回退到本版本之前的构建 | 高：旧构建没有 RN-26 的保护，会改写已保存的代码块与行内代码并写回 | 两仓的发布说明与 RN-46 操作文档写明不支持该回退与止损方式（RN-46-07..10、RN-46-16..18、RN-23-06、RN-23-09、RN-23-10）；恢复矩阵禁止该操作 | RN-46、RN-23、RN-26 |
| 升级切换期间仍有旧写入端：与新版同时可写的旧 Web 实例，或切换后没有刷新的已打开页面 | 高：旧代码重新打开受 RN-26 保护的内容时会改写并写回，已打开的页面还会继续发送排队的正文 | 两仓的发布说明与 RN-46 操作文档写明严格三步升级顺序：① 确认全部旧版可写 Web 实例停止写入（下线或只读）→ ② 从同一 tag 构建 `website-db-init` 执行迁移并确认成功 → ③ 切换开放新版 Web 写入，不做新旧同时可写的滚动升级，切换后要求使用者刷新已打开的文档页（RN-46-01..03、RN-46-14、RN-23-06、RN-23-09、RN-23-10）。本计划没有使未刷新页面失效的机制，这一点是接受的剩余风险，由部署方在切换时处置 | RN-46、RN-23、RN-26 |
| megaui `main` 在本计划起草与执行期间继续前进，卡内的行号锚点与迁移编号会漂移（起草与评审期间 `0027`、`0028`、`0029` 相继被其它迁移占用） | 中：按过期的锚点或编号实施 | 每张卡开工时按 GC-01 复核本卡的「Current evidence」；RN-07 的编号取 journal 末项的下一个（当前候选 `0030`），与卡内不同时先做规范性修订 | 全部卡；RN-07 |
| RN-02 开放行内代码之后、RN-26 交付之前，块首带行内代码格式位的文本恰为表格宏、图片语法或 TODO / DONE 宏时仍被块首转换改写；带行内代码格式位、文本恰为 `[[标题]]` 的节点同样会被页面引用转换替换 | 中：已保存的正文不能自动还原；只存在于逐卡推送、尚未发布的 `main` | 窗口期内不在保留使用的库上用未发布的 `main` 编辑这类内容；RN-26 交付后关闭，版本发布时两张卡都在被测的最终树内 | RN-02、RN-26 |
| RN-43 推送后、RN-06 推送前，标题链接沿用每组第一条的 `href`，可能带块参数 | 低：编辑者点击标题进入某个来源块的聚焦子树；只存在于相邻两张卡之间、尚未发布的 `main` | RN-06 把标题链接固定为文档级地址（RN-06-05） | RN-43、RN-06 |
| 不经 Enter 按键的分段输入（`beforeinput` 的 `insertParagraph`，例如部分输入法与移动端键盘）在文档编辑器中不产生新块 | 低：既有行为，未因本计划改变 | 记为剩余风险；接管该入口需另行设计 | RN-25 |
| 表格行的 `paragraph` 包装内按 Enter 沿用现有拆分，不保证保持格式位与行内节点 | 低：该形状只出现在含嵌套列的表格行。带格式的单元格在表格视图中只读、须到下方大纲编辑；这些用户在大纲里按 Enter 时得到的仍是既有拆分的结果 | 记为剩余风险 | RN-25 |
| 只读的 `document` 实例与只读状态下的侧栏镜像没有单独的行内格式转换负例 | 低：没有本地键入入口 | 加载、镜像同步与远端更新不触发转换的判据不依赖可编辑状态 | RN-02 |
| 拆分后某一侧恰为完整 `[[标题]]` 时会被页面引用转换替换 | 低：与直接键入的结果一致 | 既有转换，保持现状 | RN-25 |
| 旧正文和正常的块首 Backspace 合并都可能产生嵌套节点之后的直属内容；本期拆分把它留在原块 | 低：内容不丢失，只是留在原块 | 记为剩余风险 | RN-25 |
| 选中一段文字时按 Enter 仍由既有路径处理，不走新的拆分 | 低：既有行为 | 记为剩余风险 | RN-25 |
| 光标在根级段落时按 Enter 不走本计划的拆分 | 低：既有行为 | 根级段落在发生格式转换或使用 `/` 菜单时归一化（RN-02、RN-03） | RN-25 |
| 拖放文本等未逐一验证的非键入入口可能触发行内格式转换 | 低 | 由 RN-02 指定用例验证加载、粘贴、镜像同步与远端协作更新不触发；其余入口记为剩余风险 | RN-02 |
| 在已有的成对字面标记之后只键入一个同种闭合标记时，原来那一对的闭合符会被当作开标记配对 | 低：少见的键入方式，与 Lexical 既有配对一致 | 这种特殊配对的撤销没有单独验证；普通配对的一次撤销见 RN-02-13 | RN-02 |
| 开闭标记之间的链接里含行内代码文字时，该文字可能被叠加格式 | 低：少见的组合 | 直属于块的行内代码不受影响（RN-02-26）；其余记为剩余风险 | RN-02 |
| 未闭合的反引号与其后的标记分处不同格式的文本节点时，标记可能先被转换 | 低：少见的组合 | 同一文本节点内的情形有判据（RN-02-10）；可一次撤销还原 | RN-02 |
| 旧式表格的单元格内 `/` 菜单仍可能弹出，但在那里选择标题、引用、分割线或代码块时，生产动作回调不修改任何块，也不归一化根下的段落；真实菜单选择在回调之前拆分文本节点带来的例外见下面两行 | 低：菜单在该位置是否弹出不由本计划改变 | 动作层拒绝该动作（RN-03、RN-34、RN-04 的对应判据） | RN-03、RN-34、RN-04 |
| 动作被拒绝（代码块内、旧式表格单元格内）时，含查询文字而无法合并的文本节点留下相邻的几段，内容与格式不变 | 低：只影响节点切分，不影响显示与保存的文字 | 接受的剩余风险 | RN-03、RN-34、RN-04 |
| 菜单在调用选择回调之前会拆开查询所在的文本节点（无论动作成功还是被拒绝，在仍会转换的位置如普通文本块、标题/引用块或旧式表格单元格内）：移除或拆开查询后剩余或合并的文本节点若恰好是 `[[标题]]`（例如 `/分割▏[[标题]]`、`/H▏[[标题]]`、`/code▏[[标题]]`）、完整嵌入宏（例如 `/分割▏{{embed: [[指南]]}}`）、合并后的完整块引用（例如同一行 `((abcdef` + 粗体 `/H` 或 `/分割` + `ghijkl))` 合并为 `((abcdefghijkl))`）或完整裸 URL（例如 `/分割▏https://example.com`），文档页挂载的 `CompletedPageReferencesPlugin`、`BlockEmbedPastePlugin`、`BlockReferenceSyntaxPlugin` 与 `AutoLinkPlugin` 会按原规则将其替换为页面引用、嵌入、块引用或自动链接节点，其中 `BlockEmbedPastePlugin` 在选区仍停留在原文本时还会把光标移到后续块（代码块内由 RN-26 保护，不在此列） | 低：与直接键入该文本的结果一致 | 接受的剩余风险（`completed-page-references.tsx`、`block-embed-paste.tsx`、`block-reference-syntax.tsx` 与 `AutoLinkPlugin` 均不在三卡写集内，见各卡 Out of scope） | RN-03、RN-34、RN-04 |
| 叶子块的聚焦显示只验证显示与隐藏，没有单独核对进出聚焦后正文不变 | 低：聚焦只切换显示 | 记为剩余风险 | RN-40 |
| `commands.test.ts` 与 `block-structure.test.tsx` 中的既有用例只靠整文件运行在任何用例失败时失败来守护，被人为跳过的既有用例不会被具名判据发现 | 低 | 具名的回归判据覆盖本计划改动的入口；其余记为剩余风险 | RN-34、RN-35 |
| 浏览器经 `beforeinput` 以 `InputEvent` 派发的粘贴不插入任何内容 | 低：Lexical 的既有行为，所有块相同，不会改写代码 | 保持现状 | RN-26 |
| 真实页面上「保存后在新页面重新打开」的端到端往返未在联调栈验证（Web 启用协作，重开时编辑器初始状态来自协作房间） | 低：重开路径的保护另有用例 | 重开已存正文的保护由 RN-26-01、RN-26-16 在挂载的编辑器中验证，页面上验证保存请求（RN-26-03、RN-05-09） | RN-26、RN-05 |
| 输入法组合尚未结束时把选区移入代码块，菜单在组合结束后的下一次更新才关闭 | 低：只是关闭时机稍晚 | 接受的剩余风险 | RN-36 |
| 旧查询的响应恰好在光标停留代码块期间返回，或晚于新查询 B 已完成后才返回，这两种时序不单独验证（在 B 仍在 pending 期间解析的在途旧查询 A 已由 RN-36-02 子流程 ③ 显式验证） | 低：验证的是回到普通块后只出现新查询的结果且在途旧请求不会污染 pending 菜单 | 接受的剩余风险 | RN-36 |
| 点击行内代码后立即粘贴、选区尚未跟上时，粘贴的内容可能不带代码格式位 | 低：选区滞后只对代码块验证 | 接受的剩余风险 | RN-26 |
| 只读侧栏中被裁剪出来单独显示的块，序号按裁剪后的树计算，可能与主阅读区不同 | 低：与嵌入内容的表现相同（DEFER-RN-28） | 接受的剩余风险 | RN-05 |
| 根级段落中的 `1.` 不转换为编号项 | 低：与既有的标题、引用前缀在根级段落中的行为一致 | 保持现状 | RN-41 |
| 外层编号项的首个子块是旧式表格时：在单元格内键入 `1.` 加空格可能给外层块编号；在首个单元格起点按 Backspace 可能清除外层块的编号 | 低：与 TODO 块在该位置的既有行为相同 | 接受的剩余风险 | RN-41 |
| 不经按键事件、直接以 `beforeinput` 派发的分段与后向删除不保证编号的继承与「首次退格只清编号」 | 低：块结构插件只在按键命令上注册 | 记为剩余风险 | RN-41 |
| E2E 脚本从同级的 `megaui` 与 `mega2` 两个检出构建镜像 | 中：检出含他人改动时被测内容不是候选 | 在只含本卡改动的检出中运行；工作区有他人的改动时改用隔离检出 | 含 E2E 的卡 |
| 动作归一化根级段落时，不是触发位置、成为 `text` 变体且开头恰为完整 Roam 源文本的段落会变成对应的组件，光标可能随之移动；对仍保持 `text` 变体的触发块（RN-34、RN-04），移除查询文字后剩余文本恰为完整表格宏、图片源文本或块首 TODO / DONE 宏前缀（例如 `/分割▏{{[[table]]}}`、`/分割▏{{[[TODO]]}} x`、`/code▏{{[[table]]}}`）时，既有的 `RoamSyntaxPlugin` 同样会按原规则转换该块并可能移动选区（RN-03 的触发块在选择回调中已改为 `h1`/`h2`/`h3`/`quote`，不触发 `RoamSyntaxPlugin`） | 低：与直接键入该文本的结果一致 | 接受的剩余风险（`roam-syntax.tsx` 不在三卡写集内，见各卡 Out of scope） | RN-03、RN-34、RN-04 |
| 只读的 `document` 实例中是否挂载了代码块的按键处理没有验证 | 低：只读实例收不到按键事件 | 接受的剩余风险 | RN-35 |
| Chromium Android 与 iOS 上不派发 `DELETE_CHARACTER_COMMAND` 的原生删除路径没有处理，也没有验证 | 低：这些平台上代码块内的退格沿用浏览器默认行为 | 接受的剩余风险 | RN-35 |
| 不经按键事件、由 `beforeinput` 送达的 Enter 与 Backspace（主要是移动端输入法）沿用 Lexical 的默认处理：第三次 Enter 可能离开代码块，块首的 Backspace 可能把代码块变成段落 | 低：桌面键盘不走这条路径 | 接受的剩余风险 | RN-35 |
| 以 `indent` 大于 0 保存的代码块（只能由外部写入产生）在块首按退格时，按键被改派为减少缩进的命令，代码节点的缩进值保持不变，RN-35 的后向删除处理不执行 | 低：编辑器自己不会产生这样的代码块 | 接受的剩余风险 | RN-35 |
| RN-35 推送之后、RN-36 交付之前，在已有的代码块内键入 `/` 再按 Enter，仍会对外层的块执行菜单的默认动作 | 低：与今天的行为相同；只存在于相邻几张卡之间、尚未发布的 `main` | RN-36 交付后关闭 | RN-35、RN-36 |
| 代码块内的图片或其它非文本节点，只验证了退格不会连同代码块一起删除；它们在 Enter、Tab 与 Shift+Tab 下是否保留没有验证 | 低：代码块内通常只有文本 | 接受的剩余风险 | RN-35 |
| 聚焦目标位于已折叠的祖先之下时仍然隐藏 | 低：与普通块今天的行为相同 | 接受的剩余风险 | RN-40 |
| 代码块不能作为聚焦目标；聚焦 ID 指向代码块时显示整篇文档 | 低：与今天的行为相同 | 接受的剩余风险 | RN-40 |
| 分割线本身是聚焦目标时的显示没有验证 | 低：分割线没有子块，聚焦它没有实际用途 | 接受的剩余风险 | RN-40 |
| 聚焦目标是分割线时的插入行为没有单独验证 | 低 | 接受的剩余风险 | RN-34 |
| `$insertMegaHrBlockSibling` 保留原来的光标落点 | 低：该函数没有生产调用方 | 保持现状 | RN-34 |
| 在表格源块上选择标题或引用没有验证 | 低：当前 `/` 菜单表格动作亦会创建表格源块，在表格源块自身切变体属少见组合 | 接受的剩余风险 | RN-03 |
| 触发块的后继是旧式 `mega-outline-table` 投影时的插入位置没有验证 | 低：旧式表格只存在于旧正文 | 接受的剩余风险 | RN-34、RN-04 |
| 聚焦视图中根级段落仍然可见（聚焦只隐藏大纲块）：在那里仍能插入分割线，生成的块落在聚焦子树之外；从那里触发代码块项时也不保证拒绝执行。聚焦位置上验证的只是菜单不提供这些项 | 低：只影响已聚焦视图中的根级段落 | 接受的剩余风险 | RN-34、RN-04 |
| RN-08 的预算只约束取回的数据量、SQL 条数与上溯深度，不约束数据库内部的扫描范围或查询计划 | 低：SQL 在库内读到的行可能多于取回的行 | 接受的剩余风险；三项可重复测量的预算各有具名用例（见「性能与容量摘要」） | RN-08 |
| 祖先超过 64 层的链上，在该键被判为 `null` 之前，预算之外的行可能已被取回 | 低：文档保存校验限制正文深度，CL 正文等其它容器不经过它 | 接受的剩余风险；测试直接播种超深索引，超深键验收 `null` 与终止 | RN-08 |
| 键数超限或键集为空时是否发出 SQL 不作承诺 | 低：调用方按上限分批，空集不调用 | 接受的剩余风险 | RN-08 |
| RN-07 的恢复验证只确认本迁移的列与它在账本中的唯一记录，不诊断与它无关的账本异常 | 低：无关的异常由迁移器自己的报错暴露 | 接受的剩余风险 | RN-07 |
| 没有块 ID 的 `mega-block` 没有定义来源块 | 低：文档的保存校验不允许这样的块 | 接受的剩余风险 | RN-42 |
| 非默认的 `LinksRepo` 返回的条目是否带来源块定位不作承诺，只承诺结果集就是该仓库返回的 | 低：生产只用默认仓库 | 接受的剩余风险 | RN-43 |
| 一次请求进行中被撤销读取权限或被删除的来源，可能仍出现在这一次响应中 | 低：只影响这一次响应，之后的请求按新的状态过滤 | 接受的剩余风险 | RN-44、RN-43 |
| 传入非默认的 `LinksRepo` 实现（返回未由 `createLinksRepo` 写入模块私有 `WeakMap` 的行对象）时不带来源块定位 | 低：条目安全回落为文档级链接，不越权、不错指；默认 `createLinksRepo` 在单次查询经 `WeakMap` 绑定来源块，已从根源消除同毫秒重建错配（RN-43-20） | 接受的剩余风险 | RN-43 |
| 评论记录或其父对象缺失时条目的回落地址是既有行为，本计划不验证 | 低：这类条目的链接可能不指向具体位置 | 接受的剩余风险；本计划不改这些地址 | RN-43 |
| 嵌套实例（嵌入预览）在 DOM 中更早出现同一个块 ID 时，聚焦或高亮可能落在它上面 | 低：`?block=` 既有的限制 | 接受的剩余风险 | RN-37 |
| 在同一个已挂载的阅读视图内切换 `block` 参数，不会把先前临时展开的祖先重新折叠 | 低：只影响本次显示，不写回正文 | 接受的剩余风险 | RN-37 |
| 深链 hook 在阅读视图直接移除折叠祖先的 `data-collapsed` 后，折叠按钮自身在渲染时写入的 `aria-expanded`、`aria-label` 与 `▸/▾` 字符（`reader-core.tsx:256-290`）短暂滞后于展开状态 | 低：仅影响本次查看的按钮视觉与 ARIA 属性，再次点击按钮仍正常折叠 | 接受的剩余风险 | RN-37 |
| `block` 没有变化时不重新定位，也不重新高亮：再次点击地址已是当前 URL 的条目；同一个块从历史版本切到当前版本 | 低：目标已在当前页面 | 接受的剩余风险 | RN-37 |
| 编辑器中聚焦的目标块在聚焦子树内可见，但不保证被滚动进视口 | 低：与今天的行为相同 | 接受的剩余风险 | RN-37 |
| 迁移与契约套件的既有夹具删除容器时不带 `-v`，每次运行在 daemon 上留下一个匿名数据卷 | 低：占用磁盘，不影响结果 | 本计划不自动删除卷（无法证明归属，按「新出现且未被使用」删除可能删掉别人的数据）；由 daemon 的所有者处置，修正夹具另行安排 | 带迁移或契约门的各卡 |

## 性能与容量摘要

| 操作 | 单次成本 | 累积成本 | 预算/上限 | 验证 |
|---|---|---|---|---|
| 祖先路径批量读取（单批） | 取回的数据量与无关兄弟块的数量无关 | 见下一行 | 一批至多 200 个键、至多 2 条 SQL；可定位的路径最多含 64 层祖先，超深的键返回 `null` 且读取终止；取回的数据量不随无关兄弟块增长 | `blocks.test.ts`（RN-08-07 读取范围；RN-08-08 查询次数；RN-08-09 键数上限；RN-08-10、RN-08-11 深度；RN-08-12 各键结果互不影响、成环时终止）。这些用例度量的是取回的总量、SQL 条数与深度，不逐行证明取回的每一行都属于请求的键或其祖先；数据库内部的扫描范围与查询计划也不在承诺之内（见「风险登记」） |
| 一次反向链接请求中新增的祖先读取 | 来源过滤之后，对 K 个去重后的 `(doc, 来源文档 ID, 来源块 ID)` 键执行 ⌈K/200⌉ 批，同一个键只查询一次 | 页面每次取反向链接时发生一次；本计划不改变页面重取反向链接的时机 | 不逐条引用单独查询；被过滤的来源不进入祖先读取 | `links.test.ts`（RN-43-06、RN-43-07 被过滤来源的键；RN-43-08 至 RN-43-10 去重与分批；RN-43-11 没有来源块时不读取祖先） |
| 反向链接请求的既有查询 | 逐目标块读取链接行、逐条合格条目读取来源的展示信息 | 同上 | 保留这两种调用方式；调用方 `listByTarget` 的结果集与四键投影不变，默认 `createLinksRepo` 在 `listByTarget` 同一次 SQL 读取中经模块私有 `WeakMap` 绑定来源块（RN-43，无第二次 `mega_content_links` 查询），来源资格检查见 RN-44。本行不另设次数预算；一个目标的反向链接行数没有上限 | 不适用 |
| 链接索引新列 | 每条链接多一个短文本列 | 随链接数线性增长 | 不新增索引 | `migrate.test.ts`（RN-07-04 快照的 `prevId` 链接；RN-07-05 快照只增加这一列；RN-07-11 迁移前后实际的索引清单相等） |
| 来源块提取 | 沿现有的那一次遍历传递来源块 ID 的增量成本（现有提取本身还会收集子树摘要并排序，不在本计划改动之列） | 文档来源：每次创建文档、每次带正文的保存、每次旧格式正文的惰性升级各一次。CL 正文、评论与回复等非文档来源也经过同一个链接重建函数，它们的来源块列保持 NULL | 不新增对正文的遍历 | 没有对应的自动化判据；由 RN-42 的 ER-05 评审按最终 diff 核对并登记 |

## 兼容与文档收口

- [ ] `docs/implementation/document-page-features.md` 已同步各卡行为及 `RN-46`「一期升级与止损说明」小节，并写明：已验证的转换边界（键入闭合符会转换；加载、粘贴、镜像同步与远端更新保留原文）、协作与侧栏的撤销粒度未承诺、编号的兼容例外、反向链接定位的回落规则。
- [ ] `docs/implementation/embed-references.md` 已同步来源块列、提取规则、祖先读取、来源过滤与接口字段（RN-07、RN-42、RN-08、RN-44、RN-43）。
- [ ] `apps/web/tests/e2e/TEST-CATALOG.md` 的 runbook 已改为指向 `scripts/e2e-live-stack.sh`（RN-45），新增或修改的 spec 都有条目，各 spec 的 `catalog/<spec>.md` 已同步。
- [ ] `env.example` 与 `docs/configuration.md`：N/A（本计划不新增配置项）。
- [ ] `docs/` 下相对链接所指的文件全部存在（`bash scripts/check-docs-links.sh` 退出码 0）。该检查不解析标题锚点，也不遍历 `apps/web/tests/e2e/`，所以另做两项人工核对并登记：本计划改动的文档中每个带 `#片段` 的链接，其目标标题存在；`TEST-CATALOG.md` 中指向本计划新增或修改的各 `catalog/<spec>.md` 的链接，其目标文件存在。
- [ ] `docs/plan/plan-status.md` 与 `docs/plan/README.md` 的前 22 张卡状态与发布结果已同步（计划终态由 RN-24 推送后例行同步补记）。

## 实施证据汇总

按模板 v2.6，本计划不新建证据文件；各卡执行后在下表逐行登记（各列单元格正文内若需写竖线须转义为 `\|`；`任务` 列仅填无反引号或成对单反引号包围的 `RN-xx`、`RN-xx（修复）` 或 `RN-xx（修复<正整数>）`、`review 结论` 列仅填 `PASS` [可加平衡反引号]、`提交 SHA` 列仅填单个 7–40 位小写十六进制 SHA [推荐完整 40 位 SHA，可加平衡反引号]、`推送门` 列成功时严格按固定格式填 `run <正整数 run ID> / attempt <正整数 attempt> / success` [`success` 可加平衡反引号，尾部可选成对半角 `(YYYY-MM-DD HH:MM:SS UTC)` 或成对全角 `（YYYY-MM-DD HH:MM:SS UTC）`]，同 SHA 重跑前的 `cancelled` 历史观察如实写入同行「其它」列），时间用 UTC 时钟时间。按「证据登记链」，每张卡在自己的提交中先创建本卡证据行，登记评审前已确定的 A/B 门 Verification 结果摘要与 ER-06 文档门逐文件核对（不在评审前预填未知的 ER-05 `PASS`、提交 SHA 与推送门）；该卡评审与推送后才确定的字段——`review 结论`（`PASS`）、`提交 SHA`、远端确认以及按 `event=push, branch=main` 及 `--attempt` 核验的「推送门」列 `quality` 结果（run ID、`attempt` 与结论）及必要时同行「其它」列观察——由下一张卡的提交原地更新该卡证据行一并补齐（并同步更新 `docs/plan/plan-status.md` 与 `docs/plan/README.md`）：最后一张前置卡 RN-46（若曾有修复提交则补齐末条 `RN-46（修复...）` 行）的上述提交后字段由 RN-23 的记账提交 R 原地更新补齐，RN-23 的发布结果正常完成时由 RN-24 的提交登记（未完成或阻断时按 RN-23 `Rollback mode` 严格时点约束由单一发布者以只改三份共享记账文件的状态同步提交登记）；RN-24 自己的推送后结果严格按「执行检查必备需求」的「证据登记链」（遵守模板第 49 行与本仓模板第 39 行）与 `docs/plan/plan-status.md` 维护规则第 6 条执行：至迟在推送后的下一工作日观察一次运行并按期入库登记实际状态，按四种状态分流——① 仍在排队/运行中：下一工作日截止前可先等其自然结束，若至截止仍排队/运行则按模板第 49 行如期以 `plan-status.md` 维护提交在 `plan-status.md` 的 RN-24 行登记 `remote-pending` 及 `queued`/`in_progress`（不重启终止链，并在该行备注显式注明「模板第 49 行过渡窗口，勿按维护规则第 4 条回改」，本计划正文状态留待终态同步更正，该过渡窗口差异属模板第 49 行例外、不按 `plan-status.md` 维护规则第 4 条回改），因 `ci.yml:12-14` `cancel-in-progress` 引发的原运行取消待 `main` 空闲后（若自托管 runner 持续排队超 2 工作日先升级用户）转分支 ③ 重跑或分支 ④ 前滚闭环；② 已 `success`：执行例行同步更新 `docs/plan/plan-status.md`、`docs/plan/README.md`，并在本计划正文中**仅更新** RN-24 的 `Lifecycle / Acceptance`、下表 RN-24 行的完整实绩（含评审前冻结提交的 A/B 门 Verification 结果摘要、兼容与文档收口第 5 项两项人工核对结论、ER-05 `PASS` 结论、C①/③/④ 最终树检查记录、提交 SHA、远端确认与 `quality` 字段）及「完成判据」的 5 项 `[末端补记]` 勾选（`DC-04,05,09,12,14`；该例行同步提交自身不再触发新的补记）；③ 已 `cancelled`：保留原观察记录，先确认 `main` 上当前无 `queued`/`in_progress` 的 `quality` 运行（否则待其结束），再在原 SHA 上重跑 `quality` 取得 `success` 后按 ② 收口，无法重跑或失败转 ④；④ 失败、确认未触发或原运行 `cancelled` 且无法重跑：无需等待不存在的运行，保留原观察记录（含原 `cancelled` 的 `run ID`/`attempt` 及无法重跑依据），以经完整本地门（含模板第 295 行 C①/③/④）与 ER-05 评审的具名前滚修复提交及其 `quality` `success` 作为终态收口证据。推送门（含同行「其它」列）严格按「证据登记链」分列约定据实登记：最终成功的提交在「推送门」列仅写 `run <ID> / attempt <n> / success`（若同 SHA 曾因 `cancelled` 重跑，原 `cancelled` 观察记于同行「其它」列）；失败、超时或确认未触发的原提交行在「推送门」列据实记其非成功结论或「确认未触发，无 run ID」，并另起 `RN-xx（修复）` 行登记修复提交的最终成功记录。

| 任务 | 时间（UTC） | review 结论 | Verification 结果摘要（命中 / 通过 / 跳过） | 文档门逐文件核对 | 提交 SHA | 推送门（`quality` run ID / 结论） | 其它（镜像标识、发布结果等） |
|---|---|---|---|---|---|---|---|
| RN-45 | 2026-11-29 01:39:52 UTC |  | `pnpm vitest run tests/guards/e2e-live-stack.test.ts --reporter=verbose`：8 命中 / 8 通过 / 0 跳过 | `apps/web/tests/e2e/TEST-CATALOG.md` 仅替换第 51–76 行 runbook；第 1–50 行与第 77–90 行与开工基线逐字相同 | `2a874acbeb9b9d8696e8933177ad22a8a4fdefeb` | run 46212650230 / attempt 1 / success (2026-11-29 02:15:17 UTC) | 用户覆盖：`DEP-03` 未解除仍开工；不执行 `RN-23`/`RN-24` |
| RN-25 | 2026-11-29 02:12:00 UTC |  | `block-structure.test.tsx` 8 命中 / 8 通过 / 0 跳过；`commands.test.ts` 37 命中 / 37 通过 / 0 跳过；`editor.test.tsx` 18 命中 / 18 通过 / 0 跳过；`block-focus.test.tsx` 13 命中 / 13 通过 / 0 跳过。RN-25-01 至 RN-25-28 均出现且未被跳过 | `docs/implementation/document-page-features.md` 已同步文档 Enter 保持行内内容；`bash scripts/check-docs-links.sh` 退出码 0（79 relative links） | `e5c511439d4a686651e9f43e54ec3aafa2776b82` | run 46215120007 / attempt 1 / failure | `quality` 在 Lint 失败：`block-focus.test.tsx` 的 `no-useless-assignment`。由 `RN-25（修复）` 承接 |
| RN-25（修复） | 2026-11-29 02:24:17 UTC |  | `eslint` 对 `editor.test.tsx` 与 `block-focus.test.tsx` 退出码 0；`block-focus.test.tsx` 13 命中 / 13 通过 / 0 跳过；`editor.test.tsx` 18 命中 / 18 通过 / 0 跳过 | 本修复不改 `docs/` | `c4e1d7b6534ef2cce0e3b8c11a1ad28adb8ce7c1` | run 46215695792 / attempt 1 / cancelled | 去掉未使用的赋值与未使用的测试参数。同 SHA 的 `quality` 被后继推送取消，不是 Lint 失败 |
| RN-02 | 2026-11-29 03:20:45 UTC |  | `inline-format.test.tsx` 26 命中 / 26 通过 / 0 跳过；`editor-mirror.test.tsx` 8 命中 / 8 通过 / 0 跳过；`editor.test.tsx` 20 命中 / 20 通过 / 0 跳过；`workspace-docs-inline-format.spec.ts` 3 命中 / 3 通过 / 0 跳过。RN-02-01 至 RN-02-27 均出现且未被跳过 | `docs/implementation/document-page-features.md` 已写入行内标记说明；`apps/web/tests/e2e/catalog/workspace-docs-inline-format.md` 与 `apps/web/tests/e2e/TEST-CATALOG.md` 已登记该 spec；`bash scripts/check-docs-links.sh` 退出码 0（79 relative links） | `fe3ba834b7d6537f53763989e3fc903a5205712e` | run 46220341357 / attempt 1 / cancelled | 容器内 Postgres 探针改为连接 5432，联调栈才能跑通本卡 E2E。同 SHA 的 `quality` 被后继推送取消，不是代码失败 |
| RN-33 | 2026-11-29 03:42:33 UTC |  | `docs.test.ts` 25 命中 / 25 通过 / 0 跳过；`validation.test.ts` 43 命中 / 43 通过 / 0 跳过；`reader.test.tsx` 17 命中 / 17 通过 / 0 跳过；`blocks.test.ts` 8 命中 / 8 通过 / 0 跳过；`workspace-docs-inline-format.spec.ts` 9 命中 / 9 通过 / 0 跳过。RN-33-01 至 RN-33-18 均出现且未被跳过 | `docs/implementation/document-page-features.md` 已写入阅读视图格式说明；`apps/web/tests/e2e/catalog/workspace-docs-inline-format.md` 已补阅读视图；`bash scripts/check-docs-links.sh` 退出码 0（79 relative links） | `ad4b86f92c643e141a5b507dc6ba13d7c90321a1` | run 46221725510 / attempt 1 / cancelled | 同 SHA 的 `quality` 被后继推送取消，不是代码失败 |
| RN-03 | 2026-11-29 04:17:10 UTC |  | `quick-commands.test.tsx` 20 命中 / 20 通过 / 0 跳过；`workspace-docs-roam.spec.ts` 23 命中 / 23 通过 / 0 跳过。RN-03-01 至 RN-03-10 均出现且未被跳过。TODO 用例的行首键在 darwin 上为 `Meta+ArrowLeft`，其它平台为 `Home` | `docs/implementation/document-page-features.md` 已写入标题与引用菜单说明；`apps/web/tests/e2e/catalog/workspace-docs-roam.md` 与 `apps/web/tests/e2e/TEST-CATALOG.md` 已登记 RN-03-08 与 RN-03-09；`bash scripts/check-docs-links.sh` 退出码 0（79 relative links） | `c8867d51ace7874d06fa36cabc9b5fbd49ca6910` | run 46224195610 / attempt 1 / cancelled | 同 SHA 的 `quality` 被后继推送取消，不是代码失败 |
| RN-40 | 2026-11-29 04:41:40 UTC |  | `nodes-core.test.ts` 7 命中 / 7 通过 / 0 跳过；`workspace-docs-code-block.spec.ts` 10 命中 / 10 通过 / 0 跳过。RN-40-01 至 RN-40-11 均出现且未被跳过 | `docs/implementation/document-page-features.md` 已写入代码块与分割线的折叠说明；`apps/web/tests/e2e/catalog/workspace-docs-code-block.md` 与 `apps/web/tests/e2e/TEST-CATALOG.md` 已登记该 spec；`bash scripts/check-docs-links.sh` 退出码 0（79 relative links） | `876c37c62154c53611d8179d1fcd9204222bf219` | run 46226065425 / attempt 1 / success | 夹具 `leaf-code-block.json` 与 `leaf-hr-block.json` 录制基线 `c8867d51ace7874d06fa36cabc9b5fbd49ca6910` |
| RN-34 | 2026-11-29 05:29:10 UTC |  | `quick-commands.test.tsx` 30 命中 / 30 通过 / 0 跳过；`docs.test.ts` 26 命中 / 26 通过 / 0 跳过；`reader.test.tsx` 18 命中 / 18 通过 / 0 跳过；`workspace-docs-roam.spec.ts` 27 命中 / 27 通过 / 0 跳过。RN-34-01 至 RN-34-16 均出现且未被跳过 | `docs/implementation/document-page-features.md` 已写入分割线菜单说明；`apps/web/tests/e2e/catalog/workspace-docs-roam.md` 与 `apps/web/tests/e2e/TEST-CATALOG.md` 已登记 RN-34-13 至 RN-34-16；`bash scripts/check-docs-links.sh` 退出码 0（79 relative links） | `b87d5df377eda71832d0baf394d328fbb8ed6126` | run 46229595834 / attempt 1 / success (2026-11-29 06:03:44 UTC) | 夹具 `divider-doc.json` 为手写期望正文 |
| RN-35 | 2026-11-29 06:02:30 UTC |  | `code-block.test.tsx` 8 命中 / 8 通过 / 0 跳过；`workspace-docs-code-block.spec.ts` 13 命中 / 13 通过 / 0 跳过；`editor.test.tsx` 22 命中 / 22 通过 / 0 跳过；`block-structure.test.tsx` 9 命中 / 9 通过 / 0 跳过。RN-35-01 至 RN-35-14 均出现且未被跳过 | `docs/implementation/document-page-features.md` 已写入代码块按键说明；`apps/web/tests/e2e/catalog/workspace-docs-code-block.md` 与 `apps/web/tests/e2e/TEST-CATALOG.md` 已登记 RN-35-08 至 RN-35-10；`bash scripts/check-docs-links.sh` 退出码 0（79 relative links） | `2621bc0983ebea186eb9bceb9d413652fecbd736` | run 46231958276 / attempt 1 / success (2026-11-29 06:43:38 UTC) | RN-35-12 的期望正文按开工基线 `b87d5df377eda71832d0baf394d328fbb8ed6126` 录制后内联 |
| RN-26 | 2026-11-30 04:49:30 UTC | `PASS` | `code-block.test.tsx` 17 命中 / 17 通过 / 0 跳过；`workspace-docs-code-block.spec.ts` 15 命中 / 15 通过 / 0 跳过；`document-links.test.tsx` 4 命中 / 4 通过 / 0 跳过；`block-embed-paste.test.tsx` 10 命中 / 10 通过 / 0 跳过；`block-structure.test.tsx` 11 命中 / 11 通过 / 0 跳过；`tag-references.test.tsx` 5 命中 / 5 通过 / 0 跳过。RN-26-01 至 RN-26-17 均出现且未被跳过 | `docs/implementation/document-page-features.md` 已写入代码字面量保护与标签归一化保留 `#` 说明；`apps/web/tests/e2e/catalog/workspace-docs-code-block.md` 与 `apps/web/tests/e2e/TEST-CATALOG.md` 已登记 RN-26-03 与 RN-26-13；`bash scripts/check-docs-links.sh` 退出码 0（83 relative links）；`TEST-CATALOG.md` 指向 `catalog/workspace-docs-code-block.md` 链接与目标文件均核验通过 | `6b1ef2f0063785d718d9fcdc0d0ffeb000199368` | run 46358176545 / attempt 1 / failure (2026-11-30 06:25:13 UTC) | 开工基线 `megaui` `cd2ba89b2a23b4bf2f71719fc90117e62776001e`、`mega2` `8b30cae0f9cde8014c093d90b0a461ded6980664`；有效 Docker 端点 `unix:///Users/eli/.orbstack/run/docker.sock`；隔离双仓干净布局 `.worktrees/rn-plan/{megaui,mega2}`（无私有 `.env*`）；完成契约 `CMD-01`/`02`/`03`/`05`（`liveBaseUrl=http://127.0.0.1:19180` 探活 `000` 不可达，仅白名单 4 文件跳过）全绿；ER-05 R2 `PASS`（0 P0 / 0 P1）；远端 `quality` 在 `Unit tests (CMD-05)` 仅因 `tests/guards/dep-direction.test.ts:131` 全仓两次串行 `depcruise`（1,301 模块）超出 30s 用例超时失败（其余 379 套件 / 3390 用例全绿），由 `RN-26（修复）` 承接 |
| RN-26（修复） | 2026-11-30 06:32:28 UTC | `PASS` | `tests/guards/dep-direction.test.ts` 89 命中 / 89 通过 / 0 跳过；`code-block.test.tsx` 17、`document-links.test.tsx` 4、`block-embed-paste.test.tsx` 10、`block-structure.test.tsx` 11、`tag-references.test.tsx` 5（47 命中 / 47 通过 / 0 跳过）；完成契约 `CMD-01`/`02`/`03`/`05` 全绿 | 本修复不改产品文档；`bash scripts/check-docs-links.sh` 退出码 0（83 relative links） | `9edee53ac44c97f271fc6e1ae2313e01115d1765` | run 46368601048 / attempt 2 / cancelled (2026-11-30 09:45:51 UTC) | 将 `tests/guards/dep-direction.test.ts` 中 `DEPCRUISE_TIMEOUT` 由 `30_000` 调至 `60_000`、全仓用例超时由 `30_000` 调至 `120_000` 以匹配两次串行 `depcruise`（1,301 模块）实际耗时，守卫规则与断言不变；基线 `6b1ef2f0063785d718d9fcdc0d0ffeb000199368`；有效 Docker 端点 `unix:///Users/eli/.orbstack/run/docker.sock`；隔离双仓干净布局 `.worktrees/rn-plan/{megaui,mega2}`（无私有 `.env*`）；ER-05 `PASS`（0 P0 / 0 P1 / 0 P2）；远端 `attempt 1`（`07:37:28 UTC` `failure`）中 `dep-direction.test.ts` 89/89 通过（68.5s），但自托管 runner Postgres 容器中途断开（`ECONNREFUSED 127.0.0.1:34649`）；`attempt 2` 因 runner `/tmp` 仅余 `710026` inodes 回退磁盘并致 DB 套件普遍超时至 120m 取消；用户于 `2026-11-30 09:59:31 UTC` 书面授权跳过逐卡等待 `Omarch-Server` 绿灯 |
| RN-36 | 2026-11-30 09:59:57 UTC | `PASS` | `editor.test.tsx` 25 命中 / 25 通过 / 0 跳过；`wikilinks.test.tsx` 9 命中 / 9 通过 / 0 跳过；`workspace-docs-code-block.spec.ts` 16 命中 / 16 通过 / 0 跳过。RN-36-01 至 RN-36-05 均出现且未被跳过 | `docs/implementation/document-page-features.md` 已写入代码块内四个候选菜单抑制与旧查询作废说明；`apps/web/tests/e2e/catalog/workspace-docs-code-block.md` 与 `apps/web/tests/e2e/TEST-CATALOG.md` 已登记 `RN-36-05`（现为 16 例）；`bash scripts/check-docs-links.sh` 退出码 0（83 relative links）；`TEST-CATALOG.md` 指向 `catalog/workspace-docs-code-block.md` 链接与目标文件均核验通过 | `fa51f710459c33ba5a03206064089803002445c9` | run 46396808533 / attempt 1 / cancelled (2026-11-30 10:33:24 UTC) | 开工基线 `megaui` `9edee53ac44c97f271fc6e1ae2313e01115d1765`、`mega2` `8b30cae0f9cde8014c093d90b0a461ded6980664`；`RN-36-03` 期望正文基于改动生产代码前的基线 `6b1ef2f0063785d718d9fcdc0d0ffeb000199368` 录制并内联；有效 Docker 端点 `unix:///Users/eli/.orbstack/run/docker.sock`；隔离双仓干净布局 `.worktrees/rn-plan/{megaui,mega2}`（无私有 `.env*`）；完成契约 `CMD-01`/`02`/`03`/`05`（`liveBaseUrl=http://127.0.0.1:19180` 探活 `000` 不可达，仅白名单 4 文件跳过）全绿；ER-05 R2 与冻结 13 文件终审 `PASS`（0 P0 / 0 P1 / 0 P2）；用户 `2026-11-30 09:59:31 UTC` 授权跳过逐卡等待 `Omarch-Server` 绿灯，同 SHA `quality` 被 `RN-04` 后继推送取消 |
| RN-04 | 2026-11-30 10:27:54 UTC | `PASS` | `quick-commands.test.tsx` 36 命中 / 36 通过 / 0 跳过；`docs.test.ts` 27 命中 / 27 通过 / 0 跳过；`reader.test.tsx` 19 命中 / 19 通过 / 0 跳过；`workspace-docs-roam.spec.ts` 30 命中 / 30 通过 / 0 跳过。RN-04-01 至 RN-04-11 均出现且未被跳过 | `docs/implementation/document-page-features.md` 已写入 `/` 菜单插入代码块、聚焦显隐与代码/旧表拒绝说明；`apps/web/tests/e2e/catalog/workspace-docs-roam.md` 与 `apps/web/tests/e2e/TEST-CATALOG.md` 已登记 `RN-04-07`、`RN-04-08`、`RN-04-11`（现为 30 例）；`bash scripts/check-docs-links.sh` 退出码 0（83 relative links）；`TEST-CATALOG.md` 指向 `catalog/workspace-docs-roam.md` 链接与目标文件均核验通过 | `db0080f5aeef0c9a3b9e4cc27841ac2c561513d1` | run 46401039940 / attempt 1 / cancelled (2026-11-30 11:04:20 UTC) | 开工基线 `megaui` `fa51f710459c33ba5a03206064089803002445c9`、`mega2` `8b30cae0f9cde8014c093d90b0a461ded6980664`；入库夹具 `packages/content/src/nodes/__fixtures__/code-block-doc.json` 按前态手写（非实现输出生成）；有效 Docker 端点 `unix:///Users/eli/.orbstack/run/docker.sock`；隔离双仓干净布局 `.worktrees/rn-plan/{megaui,mega2}`（无私有 `.env*`）；完成契约 `CMD-01`/`02`/`03`/`05`（380 passed / 4 白名单 skipped，`liveBaseUrl=http://127.0.0.1:19180` 探活 `000` 不可达）全绿；ER-05 终审 `PASS`（0 P0 / 0 P1 / 0 P2）；用户 `2026-11-30 09:59:31 UTC` 授权跳过逐卡等待 `Omarch-Server` 绿灯，同 SHA `quality` 被 `RN-05` 后继推送取消 |
| RN-05 | 2026-11-30 10:59:18 UTC | `PASS` | `workspace-docs-ordered-list.spec.ts` 7 命中 / 7 通过 / 0 跳过；`ordered-list.test.tsx` 2 命中 / 2 通过 / 0 跳过；`commands.test.ts` 38 命中 / 38 通过 / 0 跳过；`reader.test.tsx` 20 命中 / 20 通过 / 0 跳过。RN-05-01 至 RN-05-09 均出现且未被跳过 | `docs/implementation/document-page-features.md` 已写入 `listKind="ordered"` 共用序号投影、六类中断与覆盖层展示说明；`apps/web/tests/e2e/catalog/workspace-docs-ordered-list.md` 与 `apps/web/tests/e2e/TEST-CATALOG.md` 已登记 `RN-05-01` 至 `RN-05-06`、`RN-05-09`（现为 7 例）；`bash scripts/check-docs-links.sh` 退出码 0（83 relative links）；`TEST-CATALOG.md` 指向 `catalog/workspace-docs-ordered-list.md` 链接与目标文件均核验通过 | `4bac841585287cc041f10b3ca69619f68a32dc19` | run 46405789891 / attempt 1 / cancelled (2026-11-30 11:29:24 UTC) | 开工基线 `megaui` `db0080f5aeef0c9a3b9e4cc27841ac2c561513d1`、`mega2` `8b30cae0f9cde8014c093d90b0a461ded6980664`；旧版辅助脚本 `packages/ui/src/content/editor/__fixtures__/generate-legacy-ordered-list.ts` 经根目录 `pnpm exec tsx` 实测调用；有效 Docker 端点 `unix:///Users/eli/.orbstack/run/docker.sock`；隔离双仓干净布局 `.worktrees/rn-plan/{megaui,mega2}`（无私有 `.env*`）；完成契约 `CMD-01`/`02`/`03`/`05`（381 passed / 4 白名单 skipped，3407 passed，`liveBaseUrl=http://127.0.0.1:19180` 探活 `000` 不可达）全绿；ER-05 R2 与冻结终审 `PASS`（0 P0 / 0 P1 / 0 P2）；用户 `2026-11-30 09:59:31 UTC` 授权跳过逐卡等待 `Omarch-Server` 绿灯，同 SHA `quality` 被 `RN-41` 后继推送取消 |
| RN-41 | 2026-11-30 11:22:02 UTC | `PASS` | `workspace-docs-ordered-list.spec.ts` 12 命中 / 12 通过 / 0 跳过；`editor.test.tsx` 29 命中 / 29 通过 / 0 跳过；`block-structure.test.tsx` 12 命中 / 12 通过 / 0 跳过；`block-focus.test.tsx` 14 命中 / 14 通过 / 0 跳过（`commands.test.ts` 38 命中 / 38 通过 / 0 跳过）。RN-41-01 至 RN-41-11 均出现且未被跳过 | `docs/implementation/document-page-features.md` 已同步块首 `1.` 加空格转编号、Enter 继承/聚焦根例外与行首 Backspace 优先级说明；`apps/web/tests/e2e/catalog/workspace-docs-ordered-list.md` 与 `apps/web/tests/e2e/TEST-CATALOG.md` 已登记 `RN-41-01`、`RN-41-02`、`RN-41-07` 至 `RN-41-09`（现为 12 例）；`bash scripts/check-docs-links.sh` 退出码 0（83 relative links）；`TEST-CATALOG.md` 指向 `catalog/workspace-docs-ordered-list.md` 链接与目标文件均核验通过 | `ecb44eff832220174b26239faf57c49590b3c18f` | run 46409732793 / attempt 1 / cancelled (2026-11-30 11:50:02 UTC) | 开工基线 `megaui` `4bac841585287cc041f10b3ca69619f68a32dc19`、`mega2` `8b30cae0f9cde8014c093d90b0a461ded6980664`；基线 `4bac841585287cc041f10b3ca69619f68a32dc19` 改码前实测并内联：`RN-41-07` ② 在编号项行内 `mega-ref` 后紧接文本 `"后缀"` 偏移 `0` 处单次按 Backspace 立即删除紧前 `mega-ref` decorator（余 `[text("后缀")]` 且保留 `listKind="ordered"` 与 `data-list-index="1"`），`RN-41-10` 与 `RN-41-11` 的 `comment`/`chat` 完整序列化 JSON 均按同一基线录制并内联；有效 Docker 端点 `unix:///Users/eli/.orbstack/run/docker.sock`；隔离双仓干净布局 `.worktrees/rn-plan/{megaui,mega2}`（无私有 `.env*`）；完成契约 `CMD-01`/`02`/`03`/`05`（381 passed / 4 白名单 skipped，3413 passed，`liveBaseUrl=http://127.0.0.1:19180` 探活 `000` 不可达）全绿；未向 `BlockStructurePlugin`/`BlockFocusPlugin` 新增公开 props 或经 `commands.ts` 新增公开导出；ER-05 终审 `PASS`（0 P0 / 0 P1 / 0 P2）；用户 `2026-11-30 09:59:31 UTC` 授权跳过逐卡等待 `Omarch-Server` 绿灯，同 SHA `quality` 被 `RN-07` 后继推送取消 |
| RN-07 | 2026-11-30 11:42:42 UTC | `PASS` | `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose`：28 命中 / 28 通过 / 0 跳过（`RN-07-01` 至 `RN-07-14` 均出现且未被跳过）；`CMD-01` `pnpm turbo run typecheck` 编译通过（含 `RN-07-12/13/14` 静态类型断言） | `docs/implementation/embed-references.md` 已同步 `0032_content_link_source_block.sql` 可空 `source_block_id` 列（不新增索引）、既有行与旧写入保持 `NULL` 及 `MegaContentLink`/`NewMegaContentLink`/`$inferSelect` 兼容说明；`bash scripts/check-docs-links.sh` 退出码 0（83 relative links） | `7bb2174e770abcdc0666704bf2b7dc4994be3812` | run 46412843926 / attempt 1 / cancelled (2026-11-30 12:05:45 UTC) | 开工基线 `megaui` `ecb44eff832220174b26239faf57c49590b3c18f`、`mega2` `8b30cae0f9cde8014c093d90b0a461ded6980664`；规范性占号修订 `0030→0032`（前项 `0031_system_admin_audit`）；迁移文件 `packages/database/drizzle/0032_content_link_source_block.sql` 由 `db:generate` 生成，SHA-256 `<H>=755773093e6c9d2838f296ba6b891a3ab2d099eeb53baa8ff6470ca5fc5da67c`，`_journal.json` `<W>=1796038243100`，`RN-07-09` 故障回滚后恢复三列诊断输出严格等于 `text/YES/true\|1\|1`；公开类型变化登记：`typeof megaContentLinks.$inferSelect` 新增必填键 `sourceBlockId`（仓内无绕过 `MegaContentLink` 别名用法，留待 `RN-23` 兼容审计）；有效 Docker 端点 `unix:///Users/eli/.orbstack/run/docker.sock`；隔离双仓干净布局 `.worktrees/rn-plan/{megaui,mega2}`（无私有 `.env*`）；完成契约 `CMD-01`/`02`/`03`/`05`（381 passed / 4 白名单 skipped，3427 passed，`liveBaseUrl=http://127.0.0.1:19180` 探活 `000` 不可达）全绿；ER-05 终审 `PASS`（0 P0 / 0 P1 / 0 新 P2）；用户 `2026-11-30 09:59:31 UTC` 授权跳过逐卡等待 `Omarch-Server` 绿灯，同 SHA `quality` 被 `RN-42` 后继推送取消 |
| RN-42 | 2026-11-30 12:00:21 UTC | `PASS` | `links.test.ts` 22 命中 / 22 通过 / 0 跳过；`docs.test.ts` 31 命中 / 31 通过 / 0 跳过（`RN-42-01` 至 `RN-42-13` 均出现且未被跳过） | `docs/implementation/embed-references.md` 已同步单次遍历提取最近 `mega-block` `source_block_id`（覆盖 `mega-ref`/`mega-block-ref`/两种 `mega-embed`，仅 `doc` 写入、根级与非文档容器为 `NULL`，公开三键形状与排序不变）及保存/惰性升级回填边界；`bash scripts/check-docs-links.sh` 退出码 0（83 relative links） | `d275fef6d0c6dd022cc54a23e97175aa35297c89` | run 46415237036 / attempt 1 / cancelled (2026-11-30 12:21:36 UTC) | 开工基线 `megaui` `7bb2174e770abcdc0666704bf2b7dc4994be3812`、`mega2` `8b30cae0f9cde8014c093d90b0a461ded6980664`；性能预算经独立 ER-05 终审书面核对确认：`replaceLinksForSourceOnTx` 仅单次调用模块私有 `extractRefsWithSourceBlock`（沿原有单次 `walk` 传递 `sourceBlockId`，不新增正文遍历）；未修改 `ExtractedContentLink`/`extractRefsFromEditorState`/`LinksRepo` 公开类型与三键返回形状；有效 Docker 端点 `unix:///Users/eli/.orbstack/run/docker.sock`；隔离双仓干净布局 `.worktrees/rn-plan/{megaui,mega2}`（无私有 `.env*`）；完成契约 `CMD-01`/`02`/`03`/`05`（381 passed / 4 白名单 skipped，3440 passed，`liveBaseUrl=http://127.0.0.1:19180` 探活 `000` 不可达）全绿；ER-05 终审 `PASS`（0 P0 / 0 P1 / 0 P2）；用户 `2026-11-30 09:59:31 UTC` 授权跳过逐卡等待 `Omarch-Server` 绿灯，同 SHA `quality` 被 `RN-08` 后继推送取消 |
| RN-08 | 2026-11-30 12:15:54 UTC | `PASS` | `CI=true DATABASE_URL="$RN_PG_URL" pnpm vitest run packages/engine/src/services/docs/blocks.test.ts --reporter=verbose`：20 命中 / 20 通过 / 0 跳过（`RN-08-01` 至 `RN-08-12` 均出现且未被跳过） | `docs/implementation/embed-references.md` 已同步 `blocks.ts` 包内函数 `listBlockAncestorPaths` 的复合键范围、200 键 `RangeError` 上限、单条无显式事务递归 CTE、64 层深度上限、无关兄弟不增结果大小与 `null`/`[]` 语义；`bash scripts/check-docs-links.sh` 退出码 0（83 relative links） | `338baeb11f6bffdcec7c0e0fbdbea327bc664578` | run 46417805007 / attempt 1 / cancelled (2026-11-30 12:36:31 UTC) | 开工基线 `megaui` `d275fef6d0c6dd022cc54a23e97175aa35297c89`、`mega2` `8b30cae0f9cde8014c093d90b0a461ded6980664`；未修改 `BlocksRepo` 接口与包根导出；`RN-08-07`/`RN-08-08` 经代理池与 `connect()` 客户端双重无重复计数实测：无显式事务、1 条递归 CTE SQL、500 无关兄弟行前后序列化返回字节长度严格相等；有效 Docker 端点 `unix:///Users/eli/.orbstack/run/docker.sock`；隔离双仓干净布局 `.worktrees/rn-plan/{megaui,mega2}`（无私有 `.env*`）；完成契约 `CMD-01`/`02`/`03`/`05`（381 passed / 4 白名单 skipped，3452 passed，`liveBaseUrl=http://127.0.0.1:19180` 探活 `000` 不可达）全绿；ER-05 终审 `PASS`（0 P0 / 0 P1 / 0 新 P2）；用户 `2026-11-30 09:59:31 UTC` 授权跳过逐卡等待 `Omarch-Server` 绿灯，同 SHA `quality` 被 `RN-44` 后继推送取消 |
| RN-44 | 2026-11-30 12:31:17 UTC | `PASS` | `CI=true DATABASE_URL="$RN_PG_URL" pnpm vitest run packages/engine/src/services/docs/links.test.ts --reporter=verbose`：27 命中 / 27 通过 / 0 跳过（`RN-44-01` 至 `RN-44-05` 均出现且未被跳过） | `docs/implementation/document-page-features.md` 与 `docs/implementation/embed-references.md` 均已同步文档与文档评论来源的存在/未软删除/读取权限过滤（覆盖 `listDocBacklinks`、`listBacklinks` 与 `countReadableBlockReferences`）及非文档来源放行口径；`bash scripts/check-docs-links.sh` 退出码 0（83 relative links） | `78a27e765729720b4e610c5c92a87bb8ef78230e` | run 46420208282 / attempt 1 / cancelled (2026-11-30 13:03:15 UTC) | 开工基线 `megaui` `338baeb11f6bffdcec7c0e0fbdbea327bc664578`、`mega2` `8b30cae0f9cde8014c093d90b0a461ded6980664`；`forward-only` 安全过滤卡：仅在 `filterReadableSources` 增加 `megaDocs.deletedAt IS NULL` 校验，未修改响应结构与 `href`；有效 Docker 端点 `unix:///Users/eli/.orbstack/run/docker.sock`；隔离双仓干净布局 `.worktrees/rn-plan/{megaui,mega2}`（无私有 `.env*`）；完成契约 `CMD-01`/`02`/`03`/`05`（381 passed / 4 白名单 skipped，3457 passed，`liveBaseUrl=http://127.0.0.1:19180` 探活 `000` 不可达）全绿；ER-05 终审 `PASS`（0 P0 / 0 P1 / 0 新 P2）；用户 `2026-11-30 09:59:31 UTC` 授权跳过逐卡等待 `Omarch-Server` 绿灯，同 SHA `quality` 被 `RN-43` 后继推送取消 |
| RN-43 | 2026-11-30 12:56:27 UTC | `PASS` | `CI=true DATABASE_URL="$RN_PG_URL" pnpm vitest run packages/engine/src/services/docs/links.test.ts --reporter=verbose`：45 命中 / 45 通过 / 0 跳过（`RN-43-01`..`13`、`16`..`20` 共 18 例全出现）；`CI=true pnpm vitest run apps/web/tests/contract/mega-content.spec.ts --reporter=verbose`：26 命中 / 26 通过 / 0 跳过（`RN-43-14`、`RN-43-15` 全出现）；`CMD-01` `pnpm turbo run typecheck` 编译通过（含 `RN-43-13/16/17` 静态类型断言） | `docs/implementation/document-page-features.md` 与 `docs/implementation/embed-references.md` 均已同步 `BacklinkItem` 可选 `sourceBlockId`/`sourcePath`、文档来源 `?block=` 定位与回落省略键规则、非文档来源原样保留、单次 SQL `WeakMap` 绑定与过滤后 ≤ 200 键分批读取；`bash scripts/check-docs-links.sh` 退出码 0（83 relative links） | `2c794cdd4bbe884f3c939aada9190c232eaca551` | run 46424444696 / attempt 1 / cancelled (2026-11-30 13:19:49 UTC) | 开工基线 `megaui` `78a27e765729720b4e610c5c92a87bb8ef78230e`、`mega2` `8b30cae0f9cde8014c093d90b0a461ded6980664`；`links.ts` 全程仅使用调用方传入 `database`（零全局 `getDb()` 调用），默认 `createLinksRepo.listByTarget` 单次 SQL 读取 `source_block_id` 并以模块私有 `WeakMap` 绑定纯四键 `LinkTargetRow` 且在 `listDocBacklinks` 块引用副本传播；未改动 `LinksRepo`/`LinkTargetRow`/`ExtractedContentLink` 公开接口；有效 Docker 端点 `unix:///Users/eli/.orbstack/run/docker.sock`；隔离双仓干净布局 `.worktrees/rn-plan/{megaui,mega2}`（无私有 `.env*`）；完成契约 `CMD-01`/`02`/`03`/`05`（381 passed / 4 白名单 skipped，3477 passed，`liveBaseUrl=http://127.0.0.1:19180` 探活 `000` 不可达）全绿；ER-05 终审 `PASS`（0 P0 / 0 P1 / 0 P2）；用户 `2026-11-30 09:59:31 UTC` 授权跳过逐卡等待 `Omarch-Server` 绿灯，同 SHA `quality` 被 `RN-06` 后继推送取消 |
| RN-06 | 2026-11-30 13:14:05 UTC | `PASS` | `pnpm vitest run apps/web/tests/unit/doc-references.test.tsx --reporter=verbose`：7 命中 / 7 通过 / 0 跳过（`RN-06-01`..`06`、`08` 全出现）；`bash scripts/e2e-live-stack.sh apps/web/tests/e2e/workspace-docs.spec.ts`：22 命中 / 22 通过 / 0 跳过（`RN-06-07` 与既有分组、角标用例全通过） | `docs/implementation/document-page-features.md` 已同步 `linked-ref-title` 固定目的地、`linked-ref-item` 逐条渲染与 `linked-ref-summary` 双摘要展示；`apps/web/tests/e2e/catalog/workspace-docs.md` 与 `apps/web/tests/e2e/TEST-CATALOG.md` 已登记 `RN-06-07`；`bash scripts/check-docs-links.sh` 退出码 0（83 relative links）；`TEST-CATALOG.md` 指向 `catalog/workspace-docs.md` 链接与目标文件均核验通过 | `bdd51539cbc436cd401acafc5ac30d7f9547668d` | run 46427232963 / attempt 1 / cancelled (2026-11-30 13:49:04 UTC) | 开工基线 `megaui` `2c794cdd4bbe884f3c939aada9190c232eaca551`、`mega2` `8b30cae0f9cde8014c093d90b0a461ded6980664`；`DocLinkedRefItem` 补入可选 `targetBlockId`/`targetBlockSummary`，`page.tsx` 删除本地 `BacklinkItem` 并复用 `DocLinkedRefItem`；既有 `workspace-docs.spec.ts` 分组与角标用例原样保留未改；有效 Docker 端点 `unix:///Users/eli/.orbstack/run/docker.sock`；隔离双仓干净布局 `.worktrees/rn-plan/{megaui,mega2}`（无私有 `.env*`）；完成契约 `CMD-01`/`02`/`03`/`05`（382 passed / 4 白名单 skipped，3484 passed，`liveBaseUrl=http://127.0.0.1:19180` 探活 `000` 不可达）全绿；ER-05 终审 `PASS`（0 P0 / 0 P1 / 0 P2）；用户 `2026-11-30 09:59:31 UTC` 授权跳过逐卡等待 `Omarch-Server` 绿灯，同 SHA `quality` 被 `RN-37` 后继推送取消 |
| RN-37 | 2026-11-30 13:41:37 UTC | `PASS` | `doc-references.test.tsx` 10 命中 / 10 通过 / 0 跳过（`RN-37-01`..`03` 全出现）；`use-block-deep-link.test.tsx` 8 命中 / 8 通过 / 0 跳过（`RN-37-04`..`05` 全出现）；`workspace-docs-backlinks.spec.ts` 7 命中 / 7 通过 / 0 跳过（`RN-37-06`..`12` 全出现）；`workspace-docs.spec.ts` 22 命中 / 22 通过 / 0 跳过（5 处分组标题定位改用 `linked-ref-title`） | `docs/implementation/document-page-features.md` 已同步 `linked-ref-path`、`linked-ref-item-link`、双摘要空兜底及编辑聚焦/只读临时展开高亮；`apps/web/tests/e2e/catalog/workspace-docs-backlinks.md`、`apps/web/tests/e2e/catalog/workspace-docs.md` 与 `apps/web/tests/e2e/TEST-CATALOG.md` 均已登记 `workspace-docs-backlinks.spec.ts` 与标题标记变更；`bash scripts/check-docs-links.sh` 退出码 0（83 relative links） | `cc2e175fe2a5f2816a1d4996bb2e81c6701e45d4` | run 46432175921 / attempt 1 / in_progress (2026-11-30 13:58:27 UTC) | 开工基线 `megaui` `bdd51539cbc436cd401acafc5ac30d7f9547668d`、`mega2` `8b30cae0f9cde8014c093d90b0a461ded6980664`；`useBlockDeepLinkHighlight` 公开行为变更登记（供 `RN-23` 兼容审计）：滚动前临时移除折叠祖先 `data-collapsed`（并经深链稳定窗口 `MutationObserver` 防 Lexical 挂载微任务重设，用户点击折叠按钮即停止守护）且在 `block` 变更或卸载时立即清除旧高亮；未改动 `page.tsx` 与 `block-focus.tsx`；有效 Docker 端点 `unix:///Users/eli/.orbstack/run/docker.sock`；隔离双仓干净布局 `.worktrees/rn-plan/{megaui,mega2}`（无私有 `.env*`）；完成契约 `CMD-01`/`02`/`03`/`05`（382 passed / 4 白名单 skipped，3489 passed，`liveBaseUrl=http://127.0.0.1:19180` 探活 `000` 不可达）全绿；ER-05 终审 `PASS`（0 P0 / 0 P1 / 0 P2）；用户 `2026-11-30 09:59:31 UTC` 授权跳过逐卡等待 `Omarch-Server` 绿灯 |
| RN-46 | 2026-11-30 13:58:27 UTC |  | 17 项人工语义核对（`RN-46-01..10`、`12..18`）逐句通过；`RN-46-11` `bash scripts/check-docs-links.sh` 退出码 0（`check-docs-links: OK (83 relative links)`）；`RN-46-19` 严格边界与纯便携 Markdown 只读命令退出码 0（`NO_REL_LINKS_OK`）；附加跨仓自动链接扫描（零 `#数字`、零 SHA、零 `@`、零 `<`、零 `[]`）通过 | `docs/implementation/document-page-features.md` 仅在末尾新增「一期升级与止损说明」小节（第 49 行「图片可通过」及既有全部段落零改动）；全文件无相对 Markdown 链接或 `#片段` 链接（B 类型门人工核对通过）；`bash scripts/check-docs-links.sh` 退出码 0（83 relative links） |  |  | 开工基线 `megaui` `cc2e175fe2a5f2816a1d4996bb2e81c6701e45d4`、`mega2` `8b30cae0f9cde8014c093d90b0a461ded6980664`；零生产代码或配置改动，仅改动 `Deliverables` 与三份共享记账文件；有效 Docker 端点 `unix:///Users/eli/.orbstack/run/docker.sock`；隔离双仓干净布局 `.worktrees/rn-plan/{megaui,mega2}`（无私有 `.env*`）；完成契约 `CMD-01`/`02`/`03`/`05`（382 passed / 4 白名单 skipped，3489 passed，`liveBaseUrl=http://127.0.0.1:19180` 探活 `000` 不可达）与全部 `scripts/check-*.sh` 表面守卫全绿；用户 `2026-11-30 09:59:31 UTC` 授权跳过逐卡等待 `Omarch-Server` 绿灯；按用户指示停于 `RN-46`，不执行 `RN-23`/`RN-24`，不发版 |

## Review log

Result 只允许 `PASS` 或 `FAIL`。`FAIL` 必须列出 P0/P1 条目并在下一轮复审关闭；P2 可由具名责任人书面接受为 residual risk（ER-05）。R1–R10 由 Codex 只读执行；自 R11 起由 Codex 与 Claude 并行只读执行；每轮的逐条原文保存在执行者本机，不入库，下表登记每个条目的摘要与处置。表中「已修订」只表示计划已按该条目改稿，是否关闭以其后一轮的复审结论为准；一个范围的条目按主题合并登记时，同一范围的后续评审若要求逐项追溯，就在该范围的表后按原编号补一张逐项表（见 R2 的 C7 以及 R4 至 R10 的 CE），其最后一列登记下一轮对该条目的复核结论。逐项表里提到的 RN-23「发布清单」各步、「发布候选前移」与当时的 `Rollback mode` 各项，是那一轮修订时的位置；这些发布机制后来按用户的决定移出本计划（见「修订历史」），各表保留当时的记录。范围代号：T 为模板，S 为计划结构；R2 的 C1–C7 与 R3 的 CA–CE 为任务卡分组。

| Round | Scope | Result | P0/P1 | P2 处置 | Evidence |
|---|---|---|---|---|---|
| R1 | 模板 v2.6 的改动与本计划初稿（22 张卡） | `FAIL` | 1 条 P0、33 条 P1，逐条见下表「R1 条目」 | 3 条，见下表 | Codex，2026-11-26 |
| R2 | 模板（T）、计划结构（S）与 34 张卡（C1–C7），共 9 个范围 | `FAIL`（9 个范围全部 `FAIL`） | 3 条 P0（1 条是 RN-23 的质量门查询方式；2 条属文档删除，见 C4）及 173 条 P1，按范围见下表「R2 条目」 | 27 条，已采纳或随所涉卡片移出 | Codex，2026-11-27 |
| R3 | 模板（T）、计划结构（S）与 21 张卡（CA–CE），共 7 个范围 | `FAIL`：T、CA、CB、CC 为 `FAIL`；S、CD、CE 因 Codex 用量上限中断，**没有结论**，须重新评审 | 1 条 P0（RN-26 的恢复方式）及 60 条 P1，按范围见下表「R3 条目」 | 13 条，见下表 | Codex，2026-11-27 |
| R4 | 模板（T）、计划结构（S）与 21 张卡（CA–CE），共 7 个范围；S、CD、CE 是对本版计划的首次完整评审 | `FAIL`（7 个范围全部 `FAIL`） | 4 条 P0（RN-26 的恢复与发布说明的回退路径 2 条、tag 推送前的复核 1 条、里程碑回退拆掉 RN-26 依赖 1 条）及 114 条 P1，按范围见下表「R4 条目」 | 22 条，已采纳 | Codex，2026-11-27 |
| R5 | 同 R4 的 7 个范围，应用户要求再次完整评审 | `FAIL`（7 个范围全部 `FAIL`） | 9 条 P0 及 107 条 P1，按范围见下表「R5 条目」 | 14 条，已采纳 | Codex，2026-11-27 |
| R6 | 模板（T）、计划结构（S）与 22 张卡（CA–CE），共 7 个范围，应用户要求完整评审 | `FAIL`（7 个范围全部 `FAIL`） | 12 条 P0（其中 5 条是同一缺陷——E2E 门在一条 `export` 里同时设置项目名与网络名——在 S、CA、CC、CD、CE 五个范围各报一次）及 89 条 P1，按范围见下表「R6 条目」 | 15 条，已采纳 | Codex，2026-11-27 |
| R7 | 同 R6 的 7 个范围，应用户要求完整评审 | `FAIL`（7 个范围全部 `FAIL`） | 7 条 P0（其中 4 条是同一缺陷——联调栈启动时 `mega2` 服务仍写入共享的镜像标签——在 CA、CB、CC、CD 四个范围各报一次）及 85 条 P1，按范围见下表「R7 条目」 | 12 条，已采纳 | Codex，2026-11-27 |
| R8 | 同 R6 的 7 个范围，应用户要求完整评审 | `FAIL`（7 个范围全部 `FAIL`） | 11 条 P0（其中 5 条针对同一份联调栈脚本，分别在 S、CA、CB、CE 报出）及 79 条 P1，按范围见下表「R8 条目」 | 14 条，已采纳 | Codex，2026-11-27 |
| R9 | 同 R6 的 7 个范围，应用户要求完整评审 | `FAIL`（7 个范围全部 `FAIL`） | 8 条 P0 及 73 条 P1，按范围见下表「R9 条目」 | 15 条，已采纳 | Codex，2026-11-27 |
| R10 | 同 R6 的 7 个范围，应用户要求完整评审 | `FAIL`（7 个范围全部 `FAIL`） | 6 条 P0 及 78 条 P1（P1 连续四轮在 73 至 85 条之间），按范围见下表「R10 条目」 | 19 条，已采纳或随结构调整失效 | Codex，2026-11-27 |
| R11 | 本计划全部 6 个范围（S、CA–CE），Codex 与 Claude 并行只读评审 | `FAIL`（Codex 6 个范围均 `FAIL`；Claude `CB`/`CD` `PASS`，`S`/`CA`/`CC`/`CE` `FAIL`） | **0 条 P0**；Codex 43 条 P1、Claude 9 条 P1（去重后涵盖共享记账 `plan-status.md` 写集、模板 v1.0 例外与 DEP-03 一致性、G-03 独立谓词计数、候选一致性、远端运行事件过滤、`mono-engine-deploy.yml` 收口条件、DEP-05 解除凭据、RN-23 未完成状态提交与验收时点、旧 Web 跨迁移窗口边界、RN-07 故障恢复顺序、RN-45/RN-36/RN-26/RN-41/RN-08/RN-43/RN-34/RN-04/RN-01 若干卡内缺口与 R10-CE 逐项表），见下表「R11 条目」 | Codex 10 条、Claude 35 条：已全部逐条采纳修订（无遗留未处置 P2；详见「R11 条目」及 R12 复核） | Codex & Claude，2026-11-28 |
| R12 | 本计划全部 6 个范围（S、CA–CE），Codex 与 Claude 并行只读评审 | `FAIL`（Codex 6 个范围均 `FAIL`；Claude 6 个范围均 `FAIL`） | **0 条 P0**；Codex 34 条 P1、Claude 10 条 P1（主要涵盖 `EX-19` 具名用户批准、迁移占号 `0028→0029`、`mono-engine-deploy` 移除无条件后继替代、RN-23 未完成状态同步提交时点约束、RN-23 A 门与 C 阶段分离、打 tag 前 `--limit 1` 质量门查询、候选一致性 `<tmp>/megaui`+`<tmp>/mega2` 与 `apps/web/.env` 隔离、ER-07 无豁免必有 `gpgsig`、RN-45 回滚界限/有效端点/单次配置解析/5 类残留/`MEGA2_PUBLIC_BASE_URL`&`NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL`、RN-02 合法 12 位块 ID、RN-03/RN-34/RN-04 转换边界与 RN-34-16 焦点断言、RN-36-02 pending 子流程拆分、RN-26-06 嵌套代码块、RN-41-10/11 完整正文基线、RN-07 恢复列定义核对、RN-42-05 根级表格引用、RN-08-12 跨 `source_type` 干扰行、RN-43-01/18、全 23 卡 G-03 独立谓词逐条重算与 R10-CE 18 项原级别校准），见下表「R12 条目」 | Codex 11 条、Claude 28 条：全部 39 条 P2 均已在 R12→R13 修订中逐条采纳落地（无书面保留的未改 P2） | Codex & Claude，2026-11-28 |
| R13 | 本计划全部 6 个范围（S、CA–CE），Codex 与 Claude 并行只读评审 | `FAIL`（Claude **`S`/`CA`/`CB`/`CC` 四个范围 `PASS`**，`CD`/`CE` `FAIL`；Codex 6 个范围 `FAIL`） | **0 条 P0**；Codex 34 条 P1、Claude 3 条 P1（主要涵盖现仓迁移 `0029` 被 `0029_issue_public_id` 占用、`plan-20261128-system-admin.md` 依赖与发布窗口串行、候选一致性原 megaui 与临时 megaui 两份检出均暂存 `--cached` 比对与全量 `.env*`/`mega2` 隔离、DEP-02 暂存 hunk 核对、全量 Vitest 条件跳过区分、B 门循环引用解除、RN-01 前滚确定性整行派生、RN-45 预检/失败零 `pnpm`、逐服务 `build.context`、4 镜像去重、`POSTGRES_USER`、失败路径假凭据保密与 `TEST-CATALOG.md` 基线保护、RN-33 SPA `window` 哨兵、RN-03/34/04 `BlockEmbedPastePlugin` 边界、RN-40 专用叶子块标记与 `descendant` 展开/折叠验证、RN-34-10 混合根夹具、RN-35-07 TODO 父块状态宏夹具、RN-36-05 全输入窗口零搜索请求、RN-41-04 完整正文、RN-43-12 空仓库零 `mega_content_links` SQL、RN-23-07 截至 R 末项全迁移清单及重定义 R/M 重跑 A 门、RN-24 终态正文补记与 A 门时序/VER 复算、以及若干 G-03 独立谓词补齐），见下表「R13 条目」 | Codex 9 条、Claude 34 条：全部 43 条 P2 均已在 R13→R14 修订中逐条采纳落地（无书面保留的未改 P2） | Codex & Claude，2026-11-28 |
| R14 | 本计划全部 6 个范围（S、CA–CE），Codex 与 Claude 并行只读评审（注：Claude `CC` 600s 超时未返结果，R15 放宽超时复审） | `FAIL`（Claude **`CA`/`CB`/`CD` 三个范围 `PASS`**，`S`/`CE` `FAIL`，`CC` 超时；Codex 6 个范围 `FAIL`） | **2 条同源 P0**（Codex `S`/`CE` 同指 `RN-23-01` A 门引用尚未创建的 `M`）；Codex 29 条 P1、Claude 4 条 P1（涵盖 `.env.test.example` 两仓候选隔离、`libra ls-files -s` 暂存相等兼容并存 hunk、全量 Vitest 确切 4 套件可复算口径、`RN-23` 拆出 `RN-46` 满足 G-03、megaui 侧 `R 父提交 == 审计终点`、原 `M` 已推/未推分流、RN-24 评审前冻结候选与 9 前置 / 5 `[末端补记]` 及推送后四分支、`RN-01` 前滚无自引 SHA、`RN-45` 确切 4 服务拒绝 `git-cli`/`psql` 超时/`-g` 透传/非 `pnpm` 子进程敏感凭据、`RN-02`/`34`/`35` `vi.mock("@megaui/core")`、`RN-03`/`34`/`04` `AutoLinkPlugin`、`RN-35` `document` preset 门控、`RN-26` 富文本无 `text/plain` 粘贴、`RN-36-02` ③ 在途旧请求与 `RN-36-05` 正例监听、`RN-05-02` 展开宿主尺寸与 `__fixtures__/generate-legacy-ordered-list.ts`、`RN-07` 三列恢复查询含 `created_at=<W>` 与显式 `DATABASE_URL`、`RN-43` 单次查询 `WeakMap` 绑定与 `RN-43-20`、`RN-37` 仅 `targetBlockSummary` 非空可见链接与点击），见下表「R14 条目」 | Codex 7 条、Claude 27 条：全部 34 条 P2 均已在 R14→R15 修订中逐条采纳落地（含登记 `DEP-07`、`cancelled` 推送门、`RN-08` 禁显式事务、`RN-37` 4 处 `locator("a")` 与折叠按钮 ARIA 漂移风险等，无书面保留的未改 P2） | Codex & Claude，2026-11-28 |
| R15 | 本计划全部 6 个范围（S、CA–CE），Codex 与 Claude 并行只读评审（12/12 完整返回，0 超时） | `FAIL`（Claude **`CA`/`CB`/`CC`/`CE` 四个范围 `PASS`**，`S`/`CD` 各仅 1 P1；Codex 6 个范围 `FAIL`） | **0 条 P0**；Codex 35 条 P1、Claude 2 条 P1（主要涵盖 `listDocBacklinks` 展开复制切断 `WeakMap` 对象身份、`.env*` 检查 `-maxdepth 3`、完成契约 `SMOKE_AUTH=1` 与 4 文件路径白名单、`DEP-07` 方向取值拆分、`RN-46` 依赖 `RN-04` 与回退规则、聚合守卫补齐 `RN-03` 人工核对与 `RN-46-01..13`、`RN-45` 仅同名/仅标签 8 场景与 `-c` 与 `-f` 有序列表 `["-"]` 与封闭 `PATH` 凭据审计与清理复查两类故障拆分、`RN-33-12` 校验保存请求体带删除线、`RN-03/34/04` `BlockReferenceSyntaxPlugin` 边界、`RN-34-11` 先建普通文档再保存、`RN-35-12` TODO 父块空代码块、`RN-26` 单 MIME 富文本粘贴与谓词复算、`RN-36-01/05` 校验代码块文本递增、`RN-43-18` `Reflect.ownKeys` 与 `RN-43-20` 单次 SQL 断言、`RN-37` 链接含 `targetBlockSummary`、`RN-46-01/02` 严格先后与 `RN-46-04` 拆分、`RN-23` 步骤 1/2 父提交漂移重跑 `RN-23-01`、`RN-24-05` 改为单一可执行 `DC-01..14` 只读命令及末端同步补齐 RN-24 证据行），见下表「R15 条目」 | Codex 7 条、Claude 31 条：全部 38 条 P2 均已在 R15→R16 修订中逐条采纳落地（含 `POSTGRES_HOST_AUTH_METHOD=trust` 探活通道、`RN-40-01` 无 `data-block-id`、`RN-46` 条件只前滚、`linux-megaui-compose.yml:134-165`、模板第 49 行 `[适配]` 与第 295 行 N/A 说明等，无书面保留的未改 P2） | Codex & Claude，2026-11-28 |
| R16 | 本计划全部 6 个范围（S、CA–CE），Codex 与 Claude 并行只读评审（12/12 完整返回，0 超时） | `FAIL`（Claude **`S`/`CA`/`CB`/`CD`/`CE` 五个范围 `PASS`**，`CC` 仅 1 P1；Codex 6 个范围 `FAIL`） | **0 条 P0**；Codex 26 条 P1、Claude 1 条 P1（主要涵盖 `live.contract.test.ts` 按 `MEGA2_LIVE_BASE_URL` 与 2 秒 `/api/openapi.json` HTTP 2xx 探活核销、`DEP-07` 与 `RN-01`/`RN-23` 先行修复分支、`RN-45` `up` 实收 `trust` 与全 `127.0.0.1` 映射、零绝对路径命令静态检查及 3 HTTP 端口独立归属失败场景、`RN-03-07`/`RN-34-06` 外层 `mega-block` 嵌套表格夹具、`RN-40-08` 阅读视图行内 `<code>` 对照、`RN-35-04` 独立 `TabNode`、`RN-34-16` 落点与可见性拆分、`RN-26` `cancelable: true` `event.defaultPrevented` 与跨节点粗体自动链接正例、`RN-04-04` 先建普通文档、`RN-05-06` 两组互异块 ID 夹具、`RN-41-04` 迁入 `editor.test.tsx` 验证 `editor.tsx` 接线、`RN-07-09` 独立恢复库三列查询 `text/YES/true\|1\|1`、`RN-43-20` 非空完整 `listDocBacklinks` 恰 2 次 SQL、`RN-37-01/12` 双摘要与可访问名称独立断言、`RN-46` 19 项原子拆分、`RN-23-01` 3 自动化/机械门零手工复核、`RN-24-05` 显式 `sys.exit` 免疫 `PYTHONOPTIMIZE=1`、`RN-24` 模板第 295 行 ER-05 后 C①/③/④ 与原运行 `cancelled` 且无法重跑终态链），见下表「R16 条目」 | Codex 4 条、Claude 32 条：全部 36 条 P2 均已在 R16→R17 修订中逐条采纳落地（含统一 `REL-01` 跨计划排他期术语、`../mega2/.libraignore:32-35`、`TEST-CATALOG.md:51-74/:75-76`、`cancelled` 重跑前确认无在跑 `quality`、`RN-46-19` 零相对链接、`RN-24` C① 实测 mega2 版本面等，无书面保留的未改 P2） | Codex & Claude，2026-11-28 |
| R17 | 本计划全部 6 个范围（S、CA–CE），Codex 与 Claude 并行只读评审（注：Claude `CA` 750s 超时，R18 放宽超时复审） | `FAIL`（**Codex `CB`/`CC` 两个范围 `PASS`**，`S`/`CA`/`CD`/`CE` 共仅余 5 P1；**Claude `S`/`CB`/`CC`/`CD` 四个范围 `PASS`**，`CA` 超时，`CE` 2 P1） | **0 条 P0**；Codex 5 条 P1、Claude 2 条 P1（① `完成契约` 缺 `liveBaseUrl` shell 变量初始化；② `RN-45` 端口回环断言仅覆 `postgres` 未覆盖全部启用服务；③ `RN-37-03` 可见文本与可访问名称合算；④ `RN-37-03` 缺 `sourcePath` 非空且双摘要为空兜底夹具；⑤ `RN-46-19` 漏检引用式链接且 `(?=\n##+ )` 遇 `###` 子标题提前截断；⑥ `RN-23-01` ③ 缺单一可执行只读命令与截取/读列口径），见下表「R17 条目」 | Codex 0 条、Claude 18 条：全部 18 条 P2 均已在 R17→R18 修订中逐条采纳落地（含 `liveBaseUrl` 去首尾空白+`-L` 重定向、`DEP-06` 单独行、`RN-24` 分支 ① 排队超限与超时升级、`docker.yml` 起始行、`nodes-core.ts:31`/`TODO` 宏/`LexicalAutoLinkExtension` 路径、`RN-26` 行首前缀与 `C#`+`#Planning`、`RN-04` `slashMenu.code`、`RN-41-07` 基线唯一内联、`RN-07-09` 故障重放与 `\|` 拼接、`RN-43` 不重复计数与标题过渡窗口、风险登记 `RN-46-08`/`16` 引用等，无书面保留的未改 P2） | Codex & Claude，2026-11-28 |
| R18 | 本计划全部 6 个范围（S、CA–CE），Codex 与 Claude 并行只读评审（12/12 完整返回，0 超时） | `FAIL`（**9/12 `PASS`：`CA`/`CB`/`CC`/`CD` 全部双评审 `PASS`，Claude `S` `PASS`**；仅 Codex `S` 1 P1、Codex `CE` 2 P1、Claude `CE` 1 P1） | **0 条 P0**；Codex 3 条 P1、Claude 1 条 P1（① `RN-24` 分支 ① 延迟库内登记与模板第 49 行/本仓模板第 39 行冲突；② `RN-46-19`/`RN-23-01` ③ HTML 正则 `[^>]*?` 漏检 `<img title=">" src="../bad">`；③ `RN-46-19`/`RN-23-01` ③ 终止正则未识别前置 1–3 空格的同级 ATX 标题；④ `DC-07` 与「兼容与文档收口」6 项复选框无勾选责任人及 `RN-24-05` 核验），见下表「R18 条目」 | Codex 0 条、Claude 35 条（S 4 + CE 6 共 10 条已全部在 R18→R19 修订落地；已双 `PASS` 的 CA 6 + CB 6 + CC 8 + CD 5 共 25 条非阻断实施提示/措辞建议，由本计划维护者 [执行代理，2026-11-28 11:20:37 UTC] 按 ER-05 书面接受为 residual risk / 非阻断实施备注，保持 CA–CD 双 `PASS` 正文不动） | Codex & Claude，2026-11-28 |
| R19 | 本计划全部 6 个范围（S、CA–CE），Codex 与 Claude 并行只读评审（12/12 完整返回，0 超时） | `FAIL`（**9/12 `PASS`：Codex `S`/`CA`/`CB`/`CC`/`CD` 5/6 `PASS`，Claude `CA`/`CB`/`CC`/`CD` 连续两轮双 `PASS`**；仅余 Claude `S` 1 P1、Codex `CE` 2 P1、Claude `CE` 1 P1） | **0 条 P0**；Codex 2 条 P1、Claude 2 条 P1（① 第 101 行与第 404 行 RN-24 AC 摘要滞留 `9/12` 未同步为 `10/12`；② `RN-46-19`/`RN-23-01` ③ 行内链接正则 `\[[^\]]*\]\(` 漏检带链接图片、嵌套方括号与转义方括号；③ `RN-46-19`/`RN-23-01` ③ `HTMLParser` 标签白名单漏检 `<video src>`/`<iframe src>` 等标签且与 Description 口径未统一；④ 非 `http(s)://` 自动链接层漏检电子邮件自动链接 `<foo@example.com>`），见下表「R19 条目」 | Codex 1 条（S 1）、Claude 22 条（S 3 + CE 7 + CA–CD 12）：S 4 条与 CE 7 条（11 条，除 S-P2-3 超长括号句可读性保留原位不增结构风险外其余 10 条全部落地；S-P2-3 与已连续两轮双 `PASS` 的 CA–CD 12 条非阻断实施提示由本计划维护者 [执行代理，2026-11-28 12:19:53 UTC] 按 ER-05 书面接受为 residual risk / 非阻断实施备注） | Codex & Claude，2026-11-28 |
| R20 | 本计划全部 6 个范围（S、CA–CE），Codex 与 Claude 并行只读评审（12/12 完整返回，0 超时） | `FAIL`（**11/12 `PASS`：Claude 全部 6/6 `PASS`，Codex `S`/`CA`/`CB`/`CC`/`CD` 5/6 `PASS` 且 0 P2**；全计划仅余 Codex `CE` 1 条 P1） | **0 条 P0**；Codex 1 条 P1、Claude 0 条 P1（`R20-CE-P1-1`：`RN-46-19`/`RN-23-01` ③ 未屏蔽 HTML 块导致 `<div>` 内伪标题 `## 假标题` 提前截断并漏检后方相对链接），见下表「R20 条目」 | Codex 0 条、Claude 19 条（CE 6 条中 5 条于 R20→R21 修订落地，CE-P2-4 及已双 `PASS` 的 S 3 + CA–CD 10 共 14 条非阻断措辞/实施备注由本计划维护者 [执行代理，2026-11-28 13:09:01 UTC] 按 ER-05 书面接受为 residual risk / 非阻断实施备注） | Codex & Claude，2026-11-28 |
| R21 | 本计划全部 6 个范围（S、CA–CE），Codex 与 Claude 并行只读评审（12/12 完整返回，0 超时） | `FAIL`（**10/12 `PASS`：`S`/`CA`/`CB`/`CC`/`CD` 五个范围全部双 `PASS`，Codex `S`/`CA`/`CB`/`CC`/`CD` 全 0 P2**；仅 `CE` 存在 Codex 1 P1、Claude 2 P1） | **0 条 P0**；Codex 1 条 P1、Claude 2 条 P1（① 同源：`RN-46-19`/`RN-23-01` ③ `chk_ind` 仅查末块首行且 Setext 分支未拒检，导致普通段落紧接列表缩进伪标题与列表续段后 `---` 提前截断漏检；② `RN-23-01` ③ `ok_push` 排除 `cancel` 与同 SHA `cancelled` 重跑成功记入「推送门」列冲突），见下表「R21 条目」 | Codex 0 条、Claude 13 条（S 3 条与 CE 2 条共 5 条已全部在 R21→R22 修订落地；已连续多轮双 `PASS` 的 CA 1 + CB 3 + CC 3 + CD 1 共 8 条非阻断实施提示由本计划维护者 [执行代理，2026-11-28 13:24:59 UTC] 按 ER-05 书面接受为 residual risk / 非阻断实施备注，保持 CA–CD 原文不动） | Codex & Claude，2026-11-28 |
| R22 | 本计划全部 6 个范围（S、CA–CE），Codex 与 Claude 并行只读评审（注：Claude `S`/`CA`/`CC` 因瞬时网络 `ECONNRESET` 未返，R23 全量复审） | `FAIL`（**0 P0：Codex `S`/`CA`/`CB`/`CC`/`CD` 5/6 `PASS`，Claude 返回的 `CB`/`CD`/`CE` 3/3 `PASS` [含 `CE` `PASS`]**；全计划仅余 Codex `CE` 1 条 P1） | **0 条 P0**；Codex 1 条 P1、Claude 0 条 P1（`R22-CE-P1-1`：`RN-23-01` ③ `ok_push` 黑名单未排除英文 `not`/`no` 且未校验存在 `run ID` 与 `attempt`），见下表「R22 条目」 | Codex 1 条（S 1）、Claude 6 条（CE 3 + CB 2 + CD 1）：Claude `CE` 全部 3 条 P2（基线 SHA 统一至 `8ca228f1bf8d`、移除无规则支撑的 `timed_out` 同 SHA 重跑举例、澄清「实施证据汇总」导语末句）已全部在 R22→R23 修订落地；Codex `R22-S-P2-1`（RN-42/43 `Granularity` 内嵌反引号展示）及已连续多轮双 `PASS` 的 CB 2 + CD 1 共 4 条非阻断建议由本计划维护者 [执行代理，2026-11-28 13:43:29 UTC] 按 ER-05 书面接受为 residual risk / 非阻断实施备注，保持 CA–CD 原文不动 | Codex & Claude，2026-11-28 |
| R23 | 本计划全部 6 个范围（S、CA–CE），Codex 与 Claude 并行只读评审（12/12 完整返回，0 超时） | `FAIL`（**11/12 `PASS`：Claude 全部 6/6 `PASS`，Codex `S`/`CA`/`CB`/`CC`/`CD` 5/6 `PASS` 且全 0 P2**；全计划仅余 Codex `CE` 1 条 P1） | **0 条 P0**；Codex 1 条 P1、Claude 0 条 P1（`R23-CE-P1-1`：`RN-23-01` ③ `pick` 先 `strip("\x60 ")` 导致不平衡反引号如 `` `RN-03 `` 通过，且 `（修复\d*）` 与正文 `[数字]` 表述不严密），见下表「R23 条目」 | Codex 0 条、Claude 18 条（CE 3 条与 S 2 条 [共 5 条：改章节名引用、`ok_push` 兼收成对全角括号、明确原地补记「提交 SHA」与「推送门」两列、`plan-status.md` 状态列严格取 `未启动`] 已于 R23→R24 落地；`R23-S-P2-2` 及已连续多轮双 `PASS` 的 CA–CD 12 条共 13 条非阻断实施提示由本计划维护者 [执行代理，2026-11-28 14:07:14 UTC] 按 ER-05 书面接受为 residual risk / 非阻断实施备注，保持 CA–CD 原文不动） | Codex & Claude，2026-11-28 |
| R24 | 本计划全部 6 个范围（S、CA–CE），Codex 与 Claude 并行只读评审（12/12 完整返回，0 超时） | `FAIL`（**9/12 `PASS`：`CA`/`CB`/`CC`/`CD` 全部连续多轮双 `PASS`，Codex `S`/`CA`/`CB`/`CC`/`CD` 5/6 `PASS` 且全 0 P2**；仅余 Codex `CE` 1 P1 与 Claude `S`/`CE` 同源 1 P1） | **0 条 P0**；Codex 1 条 P1、Claude 2 条同源 P1（① Codex `R24-CE-P1-1`：`RN-23-01` ③ 用 `not ln.startswith("\| 任务")` 过滤表头可能误跳过 `\| 任务 RN-03 \|` 等损坏末行并回退旧行；② Claude `R24-S-P1-1`/`R24-CE-P1-1` 同源：「实施证据汇总」导语与 `RN-23` 第 1 步仅写补齐两列，与「证据登记链」及 `RN-04` 补记 `review 结论` 冲突），见下表「R24 条目」 | Codex 0 条、Claude 13 条（S 2 条与 CE 2 条共 4 条全部在 R24→R25 落地：单元格竖线转义 `\|`、导语补 `RN-46（修复...）` 括注、推荐 40 位 SHA、`h_ref` 收窄为带引号 `"Home"`/`'Home'` 行；已连续多轮双 `PASS` 的 CA 4 + CB 1 + CC 2 + CD 2 共 9 条非阻断实施提示由本计划维护者 [执行代理，2026-11-28 14:27:10 UTC] 按 ER-05 书面接受为 residual risk / 非阻断实施备注，保持 CA–CD 原文不动） | Codex & Claude，2026-11-28 |
| R25 | 本计划全部 6 个范围（S、CA–CE），Codex 与 Claude 并行只读评审（12/12 完整返回，0 超时） | `FAIL`（**11/12 `PASS`：Claude 全部 6/6 `PASS`，Codex `S`/`CA`/`CB`/`CC`/`CD` 5/6 `PASS` 且全 0 P2**；全计划仅余 Codex `CE` 1 条 P1） | **0 条 P0**；Codex 1 条 P1、Claude 0 条 P1（`R25-CE-P1-1`：`RN-23-01` ③ 先用 `ln.strip().startswith("\|")` 过滤 `tlines`，若损坏末行缺少行首竖线如 `RN-03 \| ...` 会被跳过并回退旧行），见下表「R25 条目」 | Codex 0 条、Claude 15 条（CE 5 条中 4 条在 R25→R26 落地或自然消解：`capture_output=True`、`b_ref[0] not in b_cur`、注明 `RN-03` 依 `:591` 字面量 `"Home"`、损坏行直接 `BAD_EV_ROW` 报原行；`R25-CE-P2-5` 及已双 `PASS` 的 S 2 + CA–CD 8 共 11 条非阻断实施提示由本计划维护者 [执行代理，2026-11-28 14:43:05 UTC] 按 ER-05 书面接受为 residual risk / 非阻断实施备注，保持 CA–CD 原文不动） | Codex & Claude，2026-11-28 |
| R26 | 本计划全部 6 个范围（S、CA–CE），Codex 与 Claude 并行只读评审（12/12 完整返回，0 超时） | **`PASS`（12/12 全部 `PASS`：Codex 6/6 `PASS` 且 Claude 6/6 `PASS`）** | **0 条 P0 / 0 条 P1**（全部 6 个范围双评审一致通过，P0/P1 全清），见下表「R26 条目」 | Codex 1 条（CE 1：`R26-CE-P2-1` 测试矩阵导语措辞）、Claude 12 条（S 3 + CA 3 + CB 0 + CC 3 + CD 0 + CE 3；其中 `R26-S-P2-2` 在本次入库 `README.md` 行补齐 `DEP-03/05/08` 与 `DEP-04 待认领`）：其余全部 12 条非阻断实施备注/措辞提示（含 `session.ts:49` 开工刷新锚点、证据表表后不附非表格文本、证据行按时间顺序追加、`RN-03` 非 macOS 分支用字面量 `"Home"`、以及 CA/CC 实施提示）由本计划维护者 [执行代理，2026-11-28 16:07:35 UTC] 按 ER-05 书面接受为 residual risk / 实施备注，不再改写已双 `PASS` 冻结正文 | Codex & Claude，2026-11-28 |

**R1 条目：**

| 编号 | 对象 | 问题 | R2 的判定 | 当前处置 |
|---|---|---|---|---|
| R1-1 | 模板 | 发布顺序可在两仓质量门之前打 tag；D 表称 `main` 推送不触发 job | closed | — |
| R1-2 | 模板 | 自行推送的 `no-release` 卡验收归属矛盾 | open | R2 后重写覆盖规则 (b)，允许 `self` |
| R1-3 | 模板 | 终止链证据没有补记期限 | closed | — |
| R1-4 | 模板 | 新建计划未登记到 `plan-status.md` | closed | — |
| R1-5 | 模板 | ER-07 在缺少 sign-off 时不阻断推送 | closed | — |
| R1-6 | 模板 | README 把 focused 测试写成第三门 | closed | — |
| R1-7 | 模板 | 迁移政策对未触碰的卡给出相反指示 | closed | — |
| R1-8 | 模板 | 审查者表述与英文版 G-04 / G-11 缺项 | open | R2 后补全英文版 G-04 / G-11 |
| R1-9 | 计划 | 首尾 audit 卡无法取得声明的覆盖 | closed | — |
| R1-10 | 计划 | 开工前置与直接 / 传递依赖不清 | open | DEP-02 增加计划单独入库的判据；依赖逐条写明消费物 |
| R1-11 | 计划 | 卡内必填字段、共享写集与证据协议 | open | 证据登记链与 RN-24 的终态时序重写 |
| R1-12 | 计划 | 推送会发布整个出站祖先范围 | closed | ER-01 另补前置核对 |
| R1-13 | 计划 | 版本面提交触发的分支部署未登记 | closed | — |
| R1-14 | 计划 | 链接检查因计划自身的示例仍失败 | closed | — |
| R1-15 | 计划 | AC / VER 未按独立判据计数 | open | 每条判据改为具名用例；超限的卡登记 `EX-*`（见「规则 waiver」表） |
| R1-16 | 计划 | 规模与落点计数失真 | open | 落点按具体目录逐卡列出；超限的卡已拆分 |
| R1-17 | 计划 | focused 门可在跳过数据库或浏览器工作时通过 | open | 整文件运行零跳过；E2E 只对重建后的联调栈执行 |
| R1-18 | 计划 | 行内格式在拆分时丢失；默认转换器映射不符；未限定 preset | closed | — |
| R1-19 | 计划 | 转换已有块为代码块丢失子块；代码内字面量被转换 | open | 保护先于入口；粘贴、标签候选与重新加载的判据重写（RN-26、RN-36） |
| R1-20 | 计划 | 删除公开导出；阅读视图样式描述有误 | closed | — |
| R1-21 | 计划 | 迁移缺少可执行的恢复门 | closed | — |
| R1-22 | 计划 | 祖先路径未持久化，查找须按来源限定并批量 | closed | — |
| R1-23、R1-24 | 计划 | 入向提及会返回错误结果且没有可行的检索与权限预算 | closed（已改为 spike） | 随 RN-09 移出本计划（DEFER-RN-25） |
| R1-25..R1-27 | 计划 | 删除后的引用显示、未保存修改与协作者、回收站分页与冲突 | 所涉卡片未在 R2 关闭 | 随文档删除移出本计划（DEFER-RN-21、DEFER-RN-15） |
| R1-28..R1-30 | 计划 | Markdown 往返的引用语义、无正文快照的导出、导入的大小上限与失败残留 | 所涉卡片未在 R2 关闭 | 随导出导入移出本计划（DEFER-RN-22） |
| R1-31 | 计划 | 每日页未遵守导航就绪约定 | 所涉卡片未在 R2 关闭 | 随每日页移出本计划（DEFER-RN-23） |
| R1-32 | 计划 | 并发移动同一块会产生重复块 ID | closed（已改为 spike） | 随 RN-21 移出本计划（DEFER-RN-26） |
| R1-33、R1-34 | 计划 | 批量删除与移动的合法目标；协作判据可在对端未连接时通过 | 所涉卡片未在 R2 关闭 | 随块选择移出本计划（DEFER-RN-24） |
| R1-35（P2） | 模板 | 对照对象未固定版本；拓扑描述过期 | closed | — |
| R1-36（P2） | 计划 | 锚点错误；收口核对命令过弱 | open | 锚点按 R2 给出的位置订正；RN-24 改为逐卡核对状态与证据 |
| R1-37（P2） | 计划 | E2E 主目录未列入写集 | closed | 另把两处目录列入各卡的 `Docs and compatibility impact` |

**R2 条目（按范围）：**

| 范围 | P0/P1 条目摘要 | 处置 |
|---|---|---|
| T（16 条 P1） | 1 无版本承载点的 `no-release` 卡无法完成；2 A/B/C 与 D 的完成口径矛盾；3 双仓 D 结果与对方 tag 超时的恢复；4 被测树与提交树可能不同；5 `plan-status.md` 维护规则；6 共享记账文件的写集归属与 spike 门；7 GC-05 的语言约定；8 任务卡文档行豁免过宽；9 粒度条款与 waiver 白名单不一致；10 英文版 G-04 / G-11 缺项；11 发布组登记无法表示 `no-release` 成员；12 证据规则被写成追溯；13 focused 测试口径；14 测试服务预检过期；15 Cedar 基线过期；16 英文版其它执行条款缺项 | 1–12 已改；13 中 README 一项已改；14、15、16 与 13 的其余部分是与 v2.6 无关的存量问题，已在模板「v2.6 的修订范围与未处理的存量问题」登记，留待单独修订 |
| S（24 条 P1） | 1 计划单独入库与模板摘要；2 隔离基线缺少前置；3 依赖未写明消费物；4 成员推送与 G-12 冲突；5 Verification 的阶段划分；6 类型门与证据链；7 回滚与只前滚的迁移冲突；8 质量门须取最新 `push` 运行；9 AC 计数；10 VER 计数；11 落点计数；12 过滤运行与零跳过冲突；13 stub E2E 会跳过候选服务；14 runbook 路径与数据库名错误；15–17 删除语义、入口顺序与标题索引成本；18 只读用户没有块定位；19–20 Markdown 语义与导入对账；21 每日页的保证过强；22 菜单顺序断言互斥；23 E2E 目录未列入文档影响；24 megaui 与模板的编号差异 | 1–14、18、22–24 已改（其中 4 由模板新增 G-12 megaui 成员推送变体解决）；15–17、19–21 所涉功能已移出本计划 |
| C1（RN-01、25、02、33、03、34；20 条 P1） | 差距清单的计数与可复核性；拆分的元素光标、链接内光标与图片；preset 分流；标记转换的计数、旧正文、行内代码与撤销模式；E2E 目录；阅读视图的元素映射、叠加格式与版本区分；TODO 源块；菜单整表断言；词典键与可选标签；根段落与代码块上下文；聚焦根上的分割线；保存读回 | RN-01 改为文档门前提的修复，差距清单不再入库；其余逐条写入 RN-25、RN-02、RN-33、RN-03、RN-34 的判据 |
| C2（RN-04、35、26、36、05；19 条 P1） | 代码块插入的计数与原块保持；菜单顺序；可选标签；保护须先于入口；聚焦根与折叠显示；按键的落点与 Shift+Tab 语义；preset 边界；标签候选的证据错误；粘贴路径与富文本；重新加载夹具；其它触发分支与已打开的菜单；编号的显示与输入拆分；前缀匹配的真实块首；公开函数生成的旧数据；与 TODO 并存 | 逐条写入 RN-40（新）、RN-35、RN-26、RN-36、RN-04、RN-05、RN-41（新）的判据与顺序 |
| C3（RN-06、07、08、37、09；19 条 P1） | 两种摘要的显示规则；迁移与写入拆分及真实迁移器夹具；`bodyChanged` 的含义与惰性升级；无包含块的引用；REL-01 回滚与只前滚；父链中断的回落；读取范围；已删除来源；公开响应与第二条路由；其它来源类型的链接；只读用户与折叠祖先；spike 的退出条件 | 逐条写入 RN-06、RN-07、RN-42（新）、RN-08、RN-43（新）、RN-37；RN-09 移出本计划 |
| C4、C5、C6（删除、导出导入、每日页、块选择） | C4：2 条 P0（原第 8、17 项，涉及 RN-28、RN-39）与 16 条 P1；C5：19 条 P1；C6：18 条 P1 | 所涉卡片全部移出本计划（DEFER-RN-21..24）；两条 P0 与其余条目按原编号作为 DEFER-RN-21..24 的输入 |
| C7（RN-21、22、23、24 与收尾章节；1 条 P0、22 条 P1、2 条 P2） | 逐项见下表「R2-C7 逐项」 | RN-23、RN-24 按阶段重写；RN-21 移出，RN-22 作废；各项的去向与复核结论见下表 |

各范围的 P2 条目（锚点与措辞）已在 R2 之后的修订中一并采纳。

**R2-C7 逐项（原编号；「R4 的复核」取自 R4 对 CE 范围的评审，其中未关闭的余项由所列的 R4-CE 条目承接）：**

| 原编号 | 对象 | 问题 | 去向 | R4 的复核 |
|---|---|---|---|---|
| R2-C7-1（P0） | RN-23 | 按提交 SHA 查到的成功运行不能证明它是当前 `main` 最新的 `push` 质量门 | RN-23 发布清单的质量门核对改为取 `main` 分支 `push` 事件的最新一次运行 | 部分关闭；余项 R4-CE-2 |
| R2-C7-2 | RN-23、RN-24 | 卡内 Verification 被定义为本地门，却含推送后与发布后的远端核对 | 两卡的 Verification 逐行标注阶段；发布动作与远端结果移入两卡的清单 | 部分关闭；余项 R4-CE-5、R4-CE-12 |
| R2-C7-3 | RN-23 | 出站范围不能证明候选包含全部成员；全量 Vitest 不含 E2E，成员的浏览器用例没有在发布树上重跑 | RN-23 的成员祖先判据与聚合守卫 | 部分关闭；余项 R4-CE-3、R4-CE-4 |
| R2-C7-4 | RN-23 | 没有在 bump 当天复核版本面数量；没有降级指引与兼容窗口；版本 tag 的工作流只发布 Web 镜像；Release 的稳定状态与正文未核对 | 发布清单的版本面预检与 Release 字段核对；「发布说明须写明的内容」 | 部分关闭；余项 R4-CE-1 |
| R2-C7-5 | RN-23 | `gh run view` 没有指定仓库；须逐仓核对两个架构的 `build` | 发布清单与「远端运行的定位」：各命令带 `-R`，逐 job 核对 | 部分关闭；余项 R4-CE-9、R4-CE-27 |
| R2-C7-6 | RN-23、里程碑、故障恢复矩阵 | 「发布前 revert」覆盖了分支已推送而未打 tag 的阶段，也没有排除只前滚的迁移；首仓仅因等待对方 tag 超时被当作须发新版本 | RN-23 的 `Rollback mode`；里程碑 M2 | 部分关闭；余项 R4-CE-18 |
| R2-C7-7 | RN-23 的粒度 | AC / VER 按行数而不是独立判据计数，强制门被计入 | 判据逐条编号；发布动作与远端结果作为强制门移入清单 | 部分关闭；余项 R4-CE-10 |
| R2-C7-8 | RN-21（spike） | 记录「块 ID 集合」会抹掉要检测的重复；现有用例没有制造并发移动的条件 | RN-21 移出本计划（DEFER-RN-26） | 已移出 |
| R2-C7-9 | RN-21 | 暂存路径检查会漏掉未暂存与未跟踪的实验文件；索引没有列入交付物 | 同上 | 已移出 |
| R2-C7-10 | RN-21 的粒度 | 判据至少 10 条，超过上限 | 同上 | 已移出 |
| R2-C7-11 | RN-22 | 审核的分母来自正在被修改的清单 | RN-22 作废（RN-01 不再产出差距清单） | 已作废 |
| R2-C7-12 | RN-22 | 符号定位命令会漏判真实符号；按名称过滤运行与整文件零跳过冲突 | RN-22 作废；「过滤运行不作为验收依据」写入「执行检查必备需求」 | 已作废 |
| R2-C7-13 | RN-21、RN-22、RN-24 | 自行推送的卡没有被分配完成契约与自担的 C 门 | RN-24 的「收口清单」；RN-21、RN-22 已移出或作废 | RN-24 部分未关闭；余项 R4-CE-12 |
| R2-C7-14 | RN-24、实施证据汇总、完成判据 | 同一笔提交须把自己记为完成，而它的 SHA、推送结果与 `quality` 只能事后取得 | 「证据登记链」的末端规则；「完成判据」的例外 | 部分关闭；余项 R4-CE-25 |
| R2-C7-15 | RN-24、兼容与文档收口 | 链接脚本、暂存文件名与一次 CI 不能判定各卡终态、Release 链接与兼容记录 | RN-24 的逐卡核对与两条链接判据；「兼容与文档收口」的人工核对 | 部分关闭；余项 R4-CE-10、R4-CE-13、R4-CE-24 |
| R2-C7-16 | 测试矩阵 | runbook 的 compose 路径与数据库名错误；切回 stub 时会跳过候选服务 | RN-01 订正 runbook；文档类 spec 只对联调栈执行 | closed |
| R2-C7-17 | 测试矩阵、故障恢复矩阵 | 联调栈的协作鉴权不读取文档删除状态，重连失败不能证明删除后的 ACL | 文档删除移出本计划（DEFER-RN-21） | 已转 DEFER-RN-21 |
| R2-C7-18 | 测试矩阵、追溯表、故障恢复矩阵 | 两处测试层与证据不符：RN-39 的「最后一次输入已保存」没有真实数据库用例；RN-03 指定的整份 spec 含真实认证、上传与图片解码 | 第一部分随 RN-39 移出（DEFER-RN-21）。第二部分留在本计划：E2E 只对联调栈执行，资源与清理写入测试矩阵与 ER-14 | RN-39 已转 DEFER-RN-21；整文件运行的资源清理余项 R4-CE-14 |
| R2-C7-19 | 故障恢复矩阵 | 导入响应丢失后，同名文档不能证明是本次创建的 | 导入移出本计划（DEFER-RN-22） | 已转 DEFER-RN-22 |
| R2-C7-20 | 风险登记 | 标题索引请求失败时，已删除或不可读的目标被重新渲染为可点击链接 | 随文档删除移出（DEFER-RN-21） | 已转 DEFER-RN-21 |
| R2-C7-21 | 性能与容量摘要 | 每次打开都取全量标题索引的成本；反向链接在保存后会重取 | 标题索引部分随文档删除移出；反向链接的成本写入「性能与容量摘要」 | 标题索引部分已延后；余项 R4-CE-22 |
| R2-C7-22 | 风险登记、测试矩阵 | 三项缓解没有对应验收：行内代码里的标记、`comment` 与 `chat` preset 的 Enter、导入对话框的提示 | 前两项写成 RN-02、RN-25 的具名判据；第三项随导入移出（DEFER-RN-22） | closed |
| R2-C7-23 | Review log | R1 的若干条目被合并登记，无法辨认原始问题与关闭状态 | 「R1 条目」表逐条展开 | closed（R2 记录本身的问题另见 R4-CE-26） |
| R2-C7-24（P2） | 追溯表、兼容与文档收口 | RN-24 的来源只写 REL-01，易误读为组内成员；RN-23 行看不到 mega2 版本面；路由盘点是历史口径 | 追溯表的 RN-23、RN-24 两行改写；每日页路由随 DEFER-RN-23 移出 | 已采纳 |
| R2-C7-25（P2） | 故障恢复矩阵、性能与容量摘要 | 迁移中断后库可能处于两种完整状态之一；导出成本应计入文本与输出字节 | 故障恢复矩阵的 RN-07 行；导出移出（DEFER-RN-22） | 已采纳 |

**R3 条目（按范围）：**

| 范围 | 结论 | P0/P1 条目摘要 | 处置 |
|---|---|---|---|
| T（模板） | `FAIL`，11 条 P1、3 条 P2 | 1 G-12 对 megaui 成员推送既允许又禁止；2 megaui 变体无法满足最终树验收；3 同一次质量门运行被同时记为 C 与 D；4 发布恢复的动作可能无法执行或过早；5 其后的 `main` 推送会使已打的 tag 失效；6 英文版 ER-08 仍排除独立的 `no-release` 卡；7 指定一名记账人不能消解 G-10 的写集冲突；8 spike 的状态基线不能证明没有生产改动；9 megaui 计划的终态 D 证据没有落点；10 英文版 G-03 拒绝白名单内的 waiver；11 README 把 A/B 证据指向错误的字段。P2：出站范围核对扩展到自推送的卡；对照表与迁移摘要的精确性；README 第 7 条缺第二次登记 | 均已在模板中文版、英文版与 README 中修订；须在下一轮复核 |
| CA（RN-01、25、02、33） | `FAIL`，14 条 P1、5 条 P2 | RN-01：判据无编号、Verification 不能逐条证明；runbook 仍缺数据库初始化镜像、mega2 探活与端口取得方式；发布时重跑其暂存区检查必然失败。四卡共性：Vitest 默认报告不列用例名；Playwright 的单条筛选参数应为 `-g`。RN-25：普通 Enter 的入口没有在挂载的文档中验证；结构宏会与所属块分离；自动链接须在挂载的文档中验证。RN-02：转换正例须在真实页面键入；非键入更新（粘贴、镜像同步）；行内代码内的精确结果；根段落输入路径。RN-33：版本区分须真实保存两版；叠加格式的承诺过宽。P2：锚点、计数口径与夹具 | 逐条写入 RN-01、RN-25、RN-02、RN-33 的判据与写集；ADR-RN-01 把叠加显示的承诺限定为粗体加斜体；须在下一轮复核 |
| CB（RN-03、34、40、35） | `FAIL`，17 条 P1、2 条 P2 | 共性：报告须列用例名；`-t` 与 `-g`。RN-03：触发块的 ID 可能被替换；同一块的多个状态宏；与 RN-36 冲突的代码块内用例。RN-34：根段落与嵌套代码两种触发位置；只提供部分标签时的顺序；后继块的光标落点；聚焦隐藏对分割线不成立；保存与阅读用例可各自另造正文。RN-40：ADR 的适用范围与阅读视图判据矛盾；对照夹具在旧实现上也能通过；超限未登记 `EX-*`；`(new)` 标注位置。RN-35：聚焦根下与连续换行后的 Enter；Shift+Tab 须在真实浏览器中验证焦点；前后都没有可编辑块时的退格；第二行行首的退格 | 逐条写入 RN-03、RN-34、RN-40、RN-35；RN-40 提前到 RN-34 之前并覆盖分割线；ADR-RN-08 写明各项行为的适用范围；须在下一轮复核 |
| CC（RN-26、36、04、05、41） | `FAIL`，1 条 P0、18 条 P1、3 条 P2 | **P0：** 按原恢复说明先撤回入口再撤回 RN-26，已保存的代码块在重新打开时会被改写并保存。P1——共性：报告须列用例名；`-t` 与 `-g`。RN-26：写集漏掉块首 Roam 语法转换与空格前缀两条路径；行内代码的负例不足；粘贴夹具须覆盖 DOM 光标已在代码内而选区滞后；嵌入的异步解析须在返回后复核；剪贴板锚点路径不存在。RN-36：移入代码块后不再键入即须关闭；两条挂载路径；VER 计数。RN-04：新块须为空；聚焦判据须在真实侧栏验证。RN-05：聚焦时样式计数器给出不同的序号；复选框点击的视图；旧函数夹具须在页面中验证。RN-41：正例须在挂载的文档中验证；非折叠选区；聚焦根的首个子块是叶子块 | P0：RN-26 的 `Rollback mode` 改为 `forward-only`，恢复矩阵与 ADR-RN-08 同步，并以当时的 RN-04-14 验证撤回入口后的状态（该用例后来移入 RN-26，现为 RN-26-01 与 RN-26-16）。其余逐条写入 RN-26、RN-36、RN-04、RN-05、RN-41；编号序号改由 `data-list-index` 给出（ADR-RN-02）；须在下一轮复核 |
| S（计划结构） | 无结论（评审中断） | 中断前评审方给出的中间说明提到四点：迁移编号 `0027` 已被占用；RN-23 先冻结候选、随后的状态提交又改变该候选；Playwright 的单条筛选参数应为 `-g`；RN-23 在干净候选上重跑 RN-01 的暂存区检查必然失败 | 四点已修订（RN-07 的编号规则；RN-23 改用 T / R / M 三个提交名与 `main` 冻结步骤）；该范围须完整重新评审 |
| CD（RN-06、07、42、08、43、37） | 无结论（评审中断） | 中间说明提到三点：迁移编号 `0027` 已被占用；批量读取方法自身的查询上限；既有分组 E2E 对链接数量的假设 | 三点已修订（RN-07；RN-08 的键数上限与 RN-43 的分批；RN-37 接管既有 E2E 的定位），并按同一标准自查了 RN-42、RN-43；该范围须完整重新评审 |
| CE（RN-23、24 与收尾章节） | 无结论（评审中断） | 没有中间说明 | 随 S 的两点修订了 RN-23；该范围须完整重新评审 |

**R4 条目（按范围）：**

| 范围 | 结论 | P0/P1 条目摘要 | 处置 |
|---|---|---|---|
| T（模板） | `FAIL`，10 条 P1、2 条 P2 | G-12 对 megaui 成员的推送步骤仍不一致；最终树验收要求一棵树覆盖两个仓库的改动；版本化的质量门运行同时记入 C 与 D；`main` 冻结会挡住必要的前滚修复；恢复段落对「已发布什么、何时需要新版本」表述有误；G-10 的单独记账提交与 megaui 同提交记账冲突；状态索引路径替换后仍残留 megaui 没有的章节要求；证据规则仍允许把强制门结果写进 Verification；自推送的后置条件排除了已授权的 ER-07 waiver；终态补记期限假定 CI 已有结论 | 均已在模板中英文两版修订；另把「只发布一次」与「失败后需要新版本」的冲突收敛到 G-12 一处；待下一轮复核 |
| S（计划结构） | `FAIL`，16 条 P1、2 条 P2 | 成功定义与 Phase 2 对标题链接、条目链接的分工；摘要先于来源过滤交付会在中间版本展示已删除来源的正文；只读用户在折叠祖先下无法定位；恢复时可能拆掉 RN-26 依赖的代码；出站范围按本地缓存的远端引用比对；被测树与提交树可能不同；门的归属与模板不一致；状态路径与终态证据链；版本冻结与重试；远端运行的定位；E2E 门缺会话签发的环境变量；ER-14 的清理范围；计数口径；G-04 与兼容自审；DEP 表与状态索引；事实基线的四行锚点 | 逐条写入「执行检查必备需求」、ADR-RN-01 / 02 / 08 / 09、REL-01、DEP 表与事实基线；RN-06 移到 RN-43 之后；待下一轮复核 |
| CA（RN-01、25、02、33） | `FAIL`，12 条 P1、3 条 P2 | RN-01：runbook 缺会话签发所需的环境变量；子串匹配的核对命令可被错误的 runbook 通过；判据与命令不是一一对应。RN-25：块首结构宏在拆分后的结果未固定；移入新块的节点顺序未整体比较；表格块与大纲表格未列入保留项；普通链接节点的拆分。RN-02 / RN-33：根级段落输入后的正文无法保存；叠加格式的键入；同一前态下键入、粘贴、远端更新三种结果；版本区分须按版本号取历史正文；发布快照与当前正文 | 逐条写入四张卡。其中一条按不同方式处理：评审建议拆分后块首的表格宏保持字面文本，但编辑器下次打开时仍会转换它，该状态无法保持，所以改为写明拆分不改变既有的块首转换，并固定转换后的结果；待下一轮复核 |
| CB（RN-03、40、34、35） | `FAIL`，14 条 P1、3 条 P2 | RN-03 / RN-34：根下有多个段落时菜单动作成功但正文无法保存。RN-03：逐字段比较把合法的文本合并判为失败；可选标签只验收了全传与全不传；改动共用的 `setVariant` 会改变评论与聊天的退格；选择后下一次输入可能落进隐藏的子块。RN-40：分割线在阅读视图缺折叠判据、在编辑视图缺可见对照。RN-34：只排除聚焦根仍会从可见祖先插入到不可见位置；后继块可能丢失；「相邻」未确定先后。RN-35：连续 Enter 与聚焦用例可绕开生产分支；Tab 之后焦点可能移走；Mod+Enter 未验收原代码完整保留；退格的前提与落点 | 逐条写入四张卡；RN-03 不再改动共用的 `setVariant`，规模降为 S；待下一轮复核 |
| CC（RN-26、36、04、05、41） | `FAIL`，1 条 P0、18 条 P1、5 条 P2 | **P0：** RN-26 的恢复说明与发布说明的降级路径冲突——回退到旧版 Web 会改写已保存的代码块。P1——RN-26：依赖卡的恢复；空代码块上的首次粘贴；带行内代码格式位的 `#` 与空格；跨节点的自动链接；向选中的代码粘贴 URL；嵌入解析期间节点被移入代码块；写集漏掉旧标签引用的归一化。RN-36：文档页直接挂载的路径；评论与聊天的对照；过期候选的时序。RN-04：恢复判据的测试层；主视图的 URL 聚焦。RN-05：移动之后的序号；叶子块作为分隔；只读侧栏。RN-41：带行内代码格式位的 `1.`；空格是否真的进入正文；退格的对照 | P0：RN-26 与 RN-23 的发布说明都写明 Web 只能切换到保留该保护的构建，恢复矩阵禁止回退到本版本之前的构建。其余逐条写入五张卡；待下一轮复核 |
| CD（RN-06、07、42、08、43、37） | `FAIL`，21 条 P1、5 条 P2 | RN-06：「每组只有一个链接」在 RN-37 之后不再成立，聚合守卫无法在同一棵树上通过；标题链接的目的地；摘要判据重复。RN-07：未核对 Drizzle 表定义与快照；恢复验证没有可执行的命令。RN-42：同正文再保存、省略正文与旧版本号三种情形；各类引用节点分别验收；遍历顺序与行序；公开类型不应改变。RN-08：不应挂到公开的仓库接口；祖先摘要为空时的路径；复合键的每一维；读取范围的度量方式。RN-43：定位字段的精确值；另一条路由的各目标类型；被过滤来源在响应中的缺席；去重与分批；各来源类型的既有地址。RN-37：只读用户在折叠祖先下的定位；多个编辑器或阅读实例时的匹配；没有摘要与路径的条目 | 逐条写入六张卡；RN-06 移到 RN-43 之后；待下一轮复核 |
| CE（RN-23、24 与收尾章节） | `FAIL`，3 条 P0、23 条 P1、2 条 P2 | **P0：** 发布说明允许回退到会改写已保存正文的旧版 Web；tag 推送前没有逐次复核，可能推送已过期的不可变 tag；里程碑的「其余 revert」可能拆掉 RN-26 赖以生效的代码。P1——RN-23：成员卡的判据无法在同一棵树上全部通过；最后一张成员卡的证据在使用时尚未写入；提交前验收的循环依赖；兼容审计的两个端点；本地完成门与实际提交内容之间的缺口；漂移恢复会重复 bump；D 证据没有唯一绑定触发事件；判据未编号。RN-24：没有可按序执行的自担清单；两仓 Release 链接缺少可比对的来源；首笔提交被要求证明自己的未来。收尾章节：E2E 资源清理；不可读来源的响应判据；追溯表漏列测试文件；恢复分支在中间态重叠；`docker` job 失败不等于镜像未发布；来源块移动后的回落条件；性能预算混合三种成本；链接检查的实际范围；R2 的 P0 数量与归属登记有误；Harbor 失败后的放行条件；发布永久失败后「只发布一次」无法成立 | RN-23、RN-24 重写；收尾各节逐条修订；R2 的计数已更正为 3 条 P0、173 条 P1、27 条 P2。逐项的修订位置与 R5 的复核结论见下表「R4-CE 逐项」 |

**R4-CE 逐项（原编号；「修订位置」按现行章节名称；「R5 的复核」取自 R5 对 CE 范围的评审，未关闭的余项由所列的 R5-CE 条目承接）：**

| 原编号 | 对象 | 问题 | 修订位置 | R5 的复核 |
|---|---|---|---|---|
| R4-CE-1（P0） | RN-23 | 发布说明允许回退到会改写已保存正文的旧版 Web | RN-23「发布说明须写明的内容」的止损规则；故障恢复矩阵的 RN-26 行 | closed |
| R4-CE-2（P0） | RN-23 | tag 推送前没有逐次复核，可能推送已过期的不可变 tag；Release 可能先于机器门公开 | RN-23 发布清单：每次 tag 推送之前的核对；Release 移到两仓 `release-gate` 成功之后 | closed（中断后续推另见 R5-CE-4） |
| R4-CE-3 | RN-23 | 成员卡的具名用例无法在同一棵树上全部通过（RN-06 与 RN-37 对组内链接数的断言互斥） | RN-06 的标题链接判据改为按标题标记计数 | closed |
| R4-CE-4 | RN-23 | 最后一张成员卡的证据在被使用时还没有写入 | 发布清单第 1 步从远端读取并核实，由 R 补记 | closed |
| R4-CE-5 | RN-23 | 提交前验收的循环依赖：卡内 Verification 读取尚未创建的 Release | Verification 逐行标注阶段；发布动作与远端结果移入发布清单 | 部分关闭；余项 R5-CE-2 |
| R4-CE-6 | RN-23 | 兼容审计的两个端点都可能漏掉实际发布的变化 | 起点取开工时的上一对稳定 tag（「版本冻结与发布候选」）；mega2 的审计到基线，M 的改动在发布清单逐行核对 | closed |
| R4-CE-7 | RN-23 | 两仓本地完成门与实际提交内容之间有缺口 | 「候选一致性」的待提交树；发布清单对 R 与 M 的 `tree` 核对 | 部分关闭；余项 R5-CE-3 |
| R4-CE-8 | RN-23 | 漂移恢复会重复 bump，或把未经同等验证的提交当成 M | 「版本冻结与发布候选」；RN-23「发布候选前移」 | 部分关闭；余项 R5-CE-5 |
| R4-CE-9 | RN-23 | D 证据的查询没有唯一绑定触发事件 | 「远端运行的定位」；发布清单按事件、ref 与提交固定运行 | closed |
| R4-CE-10 | RN-23、RN-24 | 两张发布卡的具名判据与粒度数字无法复算 | 两卡的判据逐条编号、一条一项核对；强制门移入清单 | 未关闭；余项 R5-CE-7 |
| R4-CE-11（P2） | RN-23 | 应区分 tag 对象与它解引用出的提交 | 发布清单登记并核对两者 | closed |
| R4-CE-12 | RN-24 | 卡声明自担 C / D，却没有可按顺序执行的清单 | RN-24「收口清单」 | 部分关闭；余项 R5-CE-9 |
| R4-CE-13 | RN-24 | 两仓 Release 的 URL 缺少可比较的来源 | 发布清单以 `gh release view` 取 `url` 并登记；RN-24-04、RN-24-05 | 部分关闭；余项 R5-CE-10 |
| R4-CE-14 | 测试矩阵 | 整文件 E2E 会留下表中没有覆盖的账号、会话与上传对象 | 测试矩阵 E2E 行；ER-14 与 E2E 门 | 部分关闭；余项 R5-CE-13 |
| R4-CE-15 | 测试矩阵 | 现有判据不能证明不可读来源不出现在响应里 | 来源过滤的判据（现属 RN-44 与 RN-43）；测试矩阵安全行 | closed |
| R4-CE-16 | 追溯表 | 六张卡漏列实际的 Verification 文件 | 追溯表改由卡片数据生成 | closed |
| R4-CE-17（P0） | 里程碑验收与回滚 | M1 的「其余 revert」可能拆掉 RN-26 赖以生效的代码 | 里程碑 M1 与表下的规则；ADR-RN-08 | closed（恢复用例能否运行另见 R5-CE-16，Phase 2 的来源过滤另见 R5-CE-17） |
| R4-CE-18 | 故障恢复矩阵、RN-23 | 恢复分支在正常的中间态重叠 | RN-23 的 `Rollback mode`；故障恢复矩阵的 RN-23 行 | 部分关闭；余项 R5-CE-4、R5-CE-18 |
| R4-CE-19 | 故障恢复矩阵 | `docker` job 失败不等于镜像未发布 | RN-23 的 `Rollback mode`：先登记版本 manifest 与架构集合再处理 | 部分关闭；余项 R5-CE-19 |
| R4-CE-20 | 故障恢复矩阵 | 正常移动来源块不会一律回落为文档级链接 | 故障恢复矩阵的回落行 | closed |
| R4-CE-21（P2） | 风险登记、非目标与延后项 | 「带正文保存后补齐」须限定为能归属到包含块的文档引用 | 风险登记的旧链接行；DEFER-RN-08 | closed |
| R4-CE-22 | 性能与容量摘要 | 预算混合了单批祖先读取、整次请求与页面重取三种成本 | 性能表按三种成本分行 | closed |
| R4-CE-23 | 性能与容量摘要 | 所引测试不能证明「不新增索引」与「不新增遍历」 | RN-07 的索引清单判据；来源块提取一行改由评审核对 | closed |
| R4-CE-24 | 兼容与文档收口 | 链接检查不能证明相对链接全部可解析 | 「兼容与文档收口」的两项人工核对 | closed |
| R4-CE-25 | 实施证据汇总、RN-24 | 首笔收口提交被要求证明自己的未来 | 「证据登记链」的末端顺序；RN-24-06；「完成判据」的例外 | closed（首笔提交时已可用的证据另见 R5-CE-22） |
| R4-CE-26 | Review log | R2 的 P0 数量与归属登记有误，部分处置无法逐项追溯 | R2 行与 C4、C7 两行更正；「R2-C7 逐项」表 | 部分关闭；余项 R5-CE-23 |
| R4-CE-27 | 完成判据 | Harbor 失败后的放行条件不一致 | RN-23 发布清单的分支部署一步、RN-24 的开工条件与「完成判据」统一引用「远端运行的定位」 | 部分关闭；余项 R5-CE-8、R5-CE-24 |
| R4-CE-28 | 完成判据 | 发布永久失败后「只发生一次 patch 发布」无法成立 | RN-23 `Rollback mode` 的情况 ③ 收尾；「完成判据」的 REL-01 一项 | closed |

**R5 条目（按范围）：**

| 范围 | 结论 | P0/P1 条目摘要 | 处置 |
|---|---|---|---|
| T（模板） | `FAIL`，1 条 P0、10 条 P1、2 条 P2 | **P0：** 发布确定失败时没有要求立即取消仍在运行的发布 job。P1：中断后续推 tag 的规则放错位置且不按远端实际状态判断；发布提交没有固定；megaui 变体的发布候选；megaui 收口卡仍被要求执行 cargo 步骤；成员质量门失败后的串行规则；D 延期范围多处表述不一；已终止的发布尝试如何计入完成判据；`no-release` 卡的继承条件；G-10 共享路径的提交人；ER-07 的管道无法区分读取失败与缺少签名头 | 均已修订并收拢重复表述；待下一轮复核 |
| S（计划结构） | `FAIL`，3 条 P0、11 条 P1、1 条 P2 | **P0：** 推送前没有核对推送源就是受审提交；E2E 清理会销毁共享联调栈中他人的数据；mega2 分支部署被后继部署取代后重跑会把 `latest` 写回旧镜像。P1：最终验收所在的提交；被测树与提交树；版本冻结与候选前移；ADR-RN-08 的恢复条件；条目链接与回落的条件前后不一；来源过滤的恢复不变量；数据库前置的分类；VER 计数；RN-03 的规模；终态补记与证据可记录的内容 | 三条 P0 已在「执行检查必备需求」修订，并同步到 RN-01、RN-23 与收尾各节；其余逐条修订；全部待下一轮复核 |
| CA（RN-01、25、02、33） | `FAIL`，18 条 P1、1 条 P2 | RN-01：逐行匹配无法核对调用顺序与端口解析；整卡回退会让链接检查重新失败。RN-25：不经按键的分段输入；根级段落；未被切开的节点须整体保持；表格行的段落包装；拆分后的既有转换；渲染判据依赖 DOM 标记名；拆分后的输入落点；恢复条件。RN-02：归一化的触发条件；未闭合标记后的继续输入；跨节点的叠加；撤销后的字面文本；未支持的标记。RN-33：发布快照的夹具；摘要按块核对；版本页面须不含另一版本的文本 | 逐条修订；其中 6 项以收窄承诺处理并登记为剩余风险；待下一轮复核 |
| CB（RN-03、40、34、35） | `FAIL`，14 条 P1、2 条 P2 | RN-03：规模；菜单顺序的断言方式；光标落点；混合根的归一化；旧式表格单元格内的触发；文本合并条件。RN-40：折叠按钮在叶子子块时是否可见；聚焦判据须共用一棵树；恢复条件。RN-34：主视图与侧栏的聚焦优先级；其它分支的块与失效的聚焦 ID；重复的验证行。RN-35：真实浏览器中的 Mod+Enter 与退格；块首的前向删除与选区删除；Shift+Tab 的光标位置；选区比较的方式 | 逐条修订；3 项以收窄承诺处理并登记为剩余风险；待下一轮复核 |
| CC（RN-26、36、04、05、41） | `FAIL`，1 条 P0、15 条 P1、3 条 P2 | **P0：** 恢复规则只按「已保存的代码块」判定，漏掉只含行内代码的正文。P1——RN-26：粘贴判据须比较整篇正文；代码块内的标签归一化；经 `beforeinput` 的粘贴；部分带代码格式位的 `#`；保存与重开的证明方式。RN-36：过期候选的时序；不得发出查询。RN-04：恢复判据的归属；动作层的第三种位置。RN-05：序号的计算归属；表格作为分隔与撤销；只读页面各版本的序号。RN-41：行中的 `1.`；根级段落；经 `beforeinput` 的分段与删除 | P0：规则改按「任何保留使用的库保存过代码块或带行内代码格式位的文本」判定，原 RN-04-14 移为 RN-26-01、RN-26-16，止损统一为整卡 revert RN-04，并同步到 ADR-RN-08、REL-01、RN-23 与恢复矩阵。其余逐条修订，3 项收窄；待下一轮复核 |
| CD（RN-07、42、08、43、06、37） | `FAIL`，21 条 P1、3 条 P2 | RN-07：恢复验证须在同一快照内读取并只有三种结论；快照差异的三个方向。RN-42：仓库方法的返回值；内外层摘要不同的夹具；惰性升级的真实条件。RN-08：混合批次与成环；读取范围的度量；查询次数的夹具。RN-43：过滤与定位是两项可独立恢复的公开行为；定位夹具须能发现串接错误；没有来源块字段的行；评论来源；请求中途的并发；契约套件的命令。RN-06：同一来源的多条摘要；页面类型的字段。RN-37：没有来源块也没有摘要的条目；嵌套实例中的同名块；折叠目标的高亮；切换目标后的旧高亮 | 从 RN-43 拆出 RN-44（来源资格过滤）；其余逐条修订，5 项收窄并登记为剩余风险；待下一轮复核 |
| CE（RN-23、24 与收尾章节） | `FAIL`，4 条 P0、18 条 P1、2 条 P2 | **P0：** 每次推送 tag 之前的复核仍不完整；分支部署的重跑规则（同 S）；E2E 清理（同 S）；RN-44 与 RN-43 的回退顺序可能在摘要仍在线时撤掉过滤。P1：最终验收所在的提交；兼容审计的端点；候选树；候选前移；质量门的 job 名；判据拆分；RN-24 的步骤与模板的收口规则；Release 链接的比对；证据的拆分；恢复分支按模板的四种情形；镜像盘点；性能表述；开工条件；Review log 的逐项登记 | RN-23、RN-24 与收尾各节重写为引用模板条款加本计划参数的形式；逐项的修订位置与下一轮的复核结论见下表「R5-CE 逐项」 |

**R5-CE 逐项（原编号；「修订位置」按现行章节名称；「R6 的复核」取自 R6 对 CE 范围的评审，未关闭的余项由所列的 R6-CE 条目承接）：**

| 原编号 | 对象 | 问题 | 修订位置 | R6 的复核 |
|---|---|---|---|---|
| R5-CE-1 | RN-23 | 成员卡的守卫在 T 上运行，而发布 tag 指向 R | 聚合守卫改在记账提交的待提交树上（RN-23-01）与 R 这个确切的提交上（发布清单第 8 步）各执行一次 | closed |
| R5-CE-2 | RN-23 | 兼容审计的判据有两个验收时点 | 审计止于 T 与 mega2 基线；M 的两处版本改动在发布清单第 7 步逐行核对 | closed |
| R5-CE-3 | RN-23、RN-24 | 本地检查没有绑定到实际提交的树 | 「候选一致性」；发布清单对 W_R、W_M 的树 ID 核对；RN-24「收口清单」 | R 与 RN-24 已关闭；M 的余项 R6-CE-3 |
| R5-CE-4（P0） | RN-23 | 中断后续推第二仓时可能推送错误的 tag 对象 | 发布清单第 12 步每次推送之前的三件事 | closed（两仓都推送之后的成对复核另见 R6-CE-7） |
| R5-CE-5 | RN-23 | 更换 tag 候选时没有保住版本值，也不能从创建 tag 的步骤重入 | 「版本冻结与发布候选」；RN-23「发布候选前移」 | 部分关闭；余项 R6-CE-6 |
| R5-CE-6 | RN-23 | 质量门的核对没有用到 job 的显示名 | 发布清单第 10 步；「远端运行的定位」 | closed |
| R5-CE-7 | RN-23、RN-24 | 独立判据与强制门的计数仍不成立 | 两卡的判据重新划分，通用的发布动作与证据登记移入清单 | 未关闭；余项 R6-CE-9 |
| R5-CE-8（P0） | RN-23 | 重跑旧的 Harbor 部署可能回退实际使用的 `latest` | 「远端运行的定位」；发布清单第 16 步 | 部分关闭；余项 R6-CE-8 |
| R5-CE-9 | RN-24 | 收口卡的 C 门顺序与模板不同 | RN-24「收口清单」按「megaui 推送步骤」 | closed |
| R5-CE-10 | RN-24 | 两条固定字符串查找不能证明两个链接逐字指向正确的 Release | RN-24-04、RN-24-05 | 部分关闭；余项 R6-CE-10 |
| R5-CE-11 | RN-24 | 全部卡按同一个推送门验收，漏掉 mega2 的发版质量证据 | RN-24「收口清单」第 2 步对 RN-23 发布记录的逐项登记 | closed |
| R5-CE-12 | RN-24 | 下一工作日的义务被写成成功之后的补记 | 「证据登记链」的末端顺序；RN-24「收口清单」第 6 步 | 部分关闭；余项 R6-CE-12 |
| R5-CE-13（P0） | 测试矩阵 | 按当时的独占判定执行 `down -v` 可能删除他人留下的数据卷 | 「E2E 联调栈」；测试矩阵 E2E 行 | 部分关闭；余项 R6-CE-13 |
| R5-CE-14 | 测试矩阵 | 矩阵命令漏跑 RN-26 的旧标签归一化用例 | 测试矩阵的单元行 | closed |
| R5-CE-15（P2） | 追溯表 | RN-23 行漏列 megaui 的发布提交所改的文件 | 追溯表 RN-23 行 | 未关闭；余项 R6-CE-15 |
| R5-CE-16 | 里程碑验收与回滚 | revert 之后必跑的用例在部分合法的恢复点并不存在 | 里程碑 M1 与表下的规则；ADR-RN-08 | 部分关闭；余项 R6-CE-16 |
| R5-CE-17（P0） | 里程碑验收与回滚、故障恢复矩阵 | 单独撤回 RN-43 会让已删除来源的摘要重新出现 | 来源过滤拆为 RN-44；里程碑 M2 与故障恢复矩阵 | closed |
| R5-CE-18 | 故障恢复矩阵、RN-23 | 正常中断、暂时失败与确定性拒绝进入结论不同的重叠分支 | RN-23 `Rollback mode` 按模板的四种情况；故障恢复矩阵的 RN-23 行 | 部分关闭；余项 R6-CE-18、R6-CE-19 |
| R5-CE-19 | 故障恢复矩阵、RN-23 | 版本 manifest 存在而架构错误时没有永久失败的出口 | RN-23 `Rollback mode` | 部分关闭；余项 R6-CE-20 |
| R5-CE-20（P2） | 风险登记 | 滚动升级期间仍有旧客户端写入 | RN-23「发布说明须写明的内容」第 ① 项；风险登记 | closed |
| R5-CE-21 | 性能与容量摘要 | 所引用例只能证明取回量稳定，不能证明 SQL 只读取请求的键及其祖先 | 性能表收窄为取回量预算；风险登记 | closed（取回结果的逐行归属另见 R6-CE-23） |
| R5-CE-22 | 实施证据汇总 | RN-24 的本地证据与 RN-23 的后续证据没有一致的登记时点 | RN-24「收口清单」第 1、2 步；「实施证据汇总」的说明 | closed（「完成判据」的提前勾选另见 R6-CE-11） |
| R5-CE-23 | Review log | 逐项处置无法从计划中复核 | 「R2-C7 逐项」与「R4-CE 逐项」 | 部分关闭；余项 R6-CE-25 |
| R5-CE-24 | 完成判据 | Harbor 改用修复提交之后，RN-23 自身仍被原来的 M 锁住 | 「远端运行的定位」；发布清单第 16 步；「完成判据」 | closed |

**R6 条目（按范围；各范围内沿用评审输出的原编号，记作 R6-<范围>-<序号>）：**

| 范围 | 结论 | P0/P1 条目摘要 | 处置 |
|---|---|---|---|
| T（模板） | `FAIL`，2 条 P0、8 条 P1、1 条 P2 | **P0：** 恢复流程要求先盘点再行动，会推迟对已知有问题的发布的取消；中断后续推没有复核待推送的本地 tag，也没有要求在创建 Release 前质量门仍为通过。P1：固定提交上的质量门在首个 tag 之后失效时如何终止；`quality` 结果按角色的归属；经修复通过的推送门；记录链；「发布点的 D 已解决」的唯一定义；`no-release` 卡的继承须在承接提交上复核；共享文件本身是卡片产物时的提交人；ER-07 命令块 | 均已修订；待下一轮复核 |
| S（计划结构） | `FAIL`，3 条 P0、11 条 P1、2 条 P2 | **P0：** E2E 的项目名与网络名没有可靠绑定到本次运行；按恢复步骤撤回 RN-44 会重新暴露已软删除来源的摘要；分支部署的「先查再重跑」存在竞态。P1：共用的镜像标签；发布卡 B 门的时点；RN-06 的验证措辞；ADR-RN-08 的恢复时点；成员推送失败后的记录；发布候选各对象的登记时点；宿主的认证模式；适用范围与公开面的列举；RN-43 是否改动公开的仓库行类型；标题链接对非文档来源的地址；判据拆分；终态补记的顺序 | 三条 P0 已修订：联调栈改为只在「E2E 联调栈」一处定义的分步命令；RN-44 改为只前滚；分支部署不手动重跑。其余逐条修订；全部待下一轮复核 |
| CA（RN-01、25、02、33） | `FAIL`，1 条 P0、15 条 P1、1 条 P2 | **P0：** 同 S 的 E2E 变量绑定。P1——RN-01：逐项过滤的检查可被调用顺序错误的 runbook 通过；缺少失败即停的判据；空代码块可通过；锚点。RN-25：元素偏移的夹具；链接内的格式文本；恢复说明。RN-02：开闭标记之间夹着行内代码；已有大纲块上的触发；多处字面标记；未支持的单字符标记；只读实例。RN-33：两个版本同一块的不同格式 | 逐条修订，1 项收窄；待下一轮复核 |
| CB（RN-03、40、34、35） | `FAIL`，10 条 P1、1 条 P2 | 归一化后非触发段落的块首转换；「整棵树不变」过度约束；回退须先撤回后继卡；侧栏中的叶子块；聚焦目标是叶子块时的判定；菜单的聚焦参数契约；依赖浏览器选区的删除；Shift+Tab 的两种行；只读文档；不经命令的原生删除路径 | 6 项重述既有判据，4 项收窄并登记为剩余风险；待下一轮复核 |
| CC（RN-26、36、04、05、41） | `FAIL`，1 条 P0、17 条 P1、3 条 P2 | **P0：** 同 S 的 E2E 变量绑定。P1——RN-26：「库中是否保存过受保护内容」无法判定且与 M1 冲突；重开用例须产生保存；逐字符的格式位；新增的公开导出；链接粘贴的完整条件。RN-36：不得发出查询；过期请求的释放时序。RN-04：导出夹具的来源；其它分支的触发块；恢复提交与记账内容。RN-05：编辑视图中的旧式表格；删除表格的方式；重开的证明。RN-41：键入后的序号显示；引用节点夹在前缀中；原块保持编号；合并的三种出口 | RN-26 的回退条件改为唯一的时点「自 RN-26 交付起」，并同步到 ADR-RN-08、REL-01、M1、恢复矩阵与发布说明。其余逐条修订；待下一轮复核 |
| CD（RN-07、42、08、44、43、06、37） | `FAIL`，1 条 P0、11 条 P1、2 条 P2 | **P0：** 同 S 的 E2E 变量绑定。P1——RN-07：公开行类型的可赋值性；恢复查询须读取两个位置。RN-08：SQL 的计数方式；超深链的读取。RN-44：CL 目标的分支。RN-43：定位结果的整体比较；目标块字段；各类评论的既有地址。RN-06 / RN-37：按条目比较摘要；切换目标后的旧高亮；折叠祖先下的兄弟块；只读进入不得产生保存 | 逐条修订，1 项收窄；RN-44 改为只前滚；RN-43 不改动公开的仓库行类型；待下一轮复核 |
| CE（RN-23、24 与收尾章节） | `FAIL`，4 条 P0、17 条 P1、5 条 P2 | **P0：** 第二个 tag 推送之后缺少对两仓 tag 对象的成对复核（R6-CE-7）；分支部署重跑的竞态（R6-CE-8）；E2E 变量绑定（R6-CE-13）；已公开但架构不符的版本 manifest 不能原地补齐（R6-CE-20）。P1：聚合守卫与评审的先后；T 的定义；M 的暂存清单；提交说明；经修复通过的推送门；候选前移；判据拆分；索引行的选取；首笔收口提交的勾选范围；恢复按对象而不是按步骤；重试预算耗尽；风险与性能表述；Review log 的逐项登记 | RN-23、RN-24 与收尾各节逐条修订；逐项的修订位置与下一轮的复核结论见下表「R6-CE 逐项」 |

**R6-CE 逐项（原编号；「修订位置」按现行章节名称；「R7 的复核」取自 R7 对 CE 范围的评审，未关闭的余项由所列的 R7-CE 条目承接）：**

| 原编号 | 对象 | 问题 | 修订位置 | R7 的复核 |
|---|---|---|---|---|
| R6-CE-1 | RN-23 | 评审通过时聚合守卫还没有运行；mega2 的正式 C 门排在评审之前 | RN-23-01 在待提交树上先于评审；发布清单第 5、7 步 | closed |
| R6-CE-2 | RN-23 | T、R、M 的登记时点在并发下不能成立 | 发布清单开头的名字定义；「版本冻结与发布候选」 | closed |
| R6-CE-3 | RN-23 | M 的暂存清单与「候选一致性」第 4 项冲突 | 发布清单第 7 步自带 mega2 的暂存清单与 W_M | closed |
| R6-CE-4 | RN-23、RN-24 | 提交命令没有消息来源，非交互执行会中止 | 发布清单第 6、7 步与 RN-24「收口清单」第 5 步的 `-m` | closed |
| R6-CE-5 | RN-23、RN-24 | 经修复才通过质量门的成员无法结账 | 发布清单第 2 步；RN-24「收口清单」第 2 步；「证据登记链」的登记位置 | 部分关闭；余项 R7-CE-5 |
| R6-CE-6 | RN-23 | 候选前移后一律从同一步继续，会漏推另一仓的分支；联调输入变化后没有重验 | RN-23「发布候选前移」 | 部分关闭；余项 R7-CE-3 |
| R6-CE-7（P0） | RN-23 | 第二个 tag 推送之后缺少对两仓远端 tag 对象的成对复核 | 发布清单第 11、12、14 步 | closed |
| R6-CE-8（P0） | RN-23 | Harbor 旧部署的「先查再重跑」仍有并发窗口 | 该 workflow 不手动重跑：模板 D 组表该行；「远端运行的定位」；发布清单第 16 步 | closed |
| R6-CE-9 | RN-23、RN-24 | AC 数不能按独立判据的规则复算 | 两卡的判据重新划分，通用的 C / D 证据移入清单 | RN-23 已关闭；RN-24 的余项 R7-CE-8 |
| R6-CE-10 | RN-24 | 两条查找可以从别的计划行取到正确的 Release 链接 | RN-24-03 至 RN-24-05 | 部分关闭；余项 R7-CE-7 |
| R6-CE-11 | RN-24、完成判据 | 取得本卡评审结论之前就被要求勾选最终评审 | RN-24-06；「完成判据」的开头说明 | closed |
| R6-CE-12 | RN-24 | 期限内仍没有 run ID 时末端登记链没有可执行的分支 | 「证据登记链」的末端顺序 | closed |
| R6-CE-13（P0） | 测试矩阵 | 实际命令不能保证网络与被清理的资源归本次运行所有 | 「E2E 联调栈」；测试矩阵 E2E 行 | 部分关闭；余项 R7-CE-11 |
| R6-CE-14（P2） | 测试矩阵 | 安全行漏列 RN-44-07 | 测试矩阵安全行 | closed |
| R6-CE-15（P2） | 追溯表 | RN-23 行漏列 megaui 的落点 | 追溯表 RN-23 行 | closed |
| R6-CE-16 | 里程碑验收与回滚 | M1 的「各卡可 revert」允许撤走 RN-26 自身 | 里程碑 M1；ADR-RN-08 | closed |
| R6-CE-17 | 里程碑验收与回滚、故障恢复矩阵 | 「其余卡 revert」没有处理已交付的消费方 | 「回退以构建为单位」的逆序规则 | closed |
| R6-CE-18 | 故障恢复矩阵、RN-23 | 恢复的粒度大于实际的副作用 | RN-23 `Rollback mode`「按对象恢复，不按步骤重做」 | closed |
| R6-CE-19 | 故障恢复矩阵、RN-23 | 同一次暂时性故障在预算耗尽后有两个终态 | RN-23 `Rollback mode`「第一个 tag 推送之后」 | closed |
| R6-CE-20（P0） | 故障恢复矩阵、RN-23 | 已公开而架构错误的版本 manifest 不能原地补齐 | RN-23 `Rollback mode` 的情况 ③ 与版本标签的重跑条件 | 部分关闭；余项 R7-CE-15 |
| R6-CE-21 | 故障恢复矩阵 | 只读诊断没有得到结果时直接要求新建前向迁移 | 故障恢复矩阵 RN-07 行 | 部分关闭；余项 R7-CE-18 |
| R6-CE-22（P2） | 风险登记 | 三处风险描述不够准确 | 风险登记的相应三行 | closed |
| R6-CE-23 | 性能与容量摘要 | 所引用例不能证明取回的每一行都属于请求的键或其祖先 | 性能表的祖先读取一行 | 部分关闭；余项 R7-CE-20 |
| R6-CE-24（P2） | 性能与容量摘要 | 「不改变这些查询」与 RN-43 的投影变更不符 | 性能表的既有查询一行 | closed |
| R6-CE-25 | Review log | R4-CE 的复审状态不准确，R5-CE 没有逐项去向 | 「R4-CE 逐项」「R5-CE 逐项」 | 部分关闭；余项 R7-CE-22 |
| R6-CE-26（P2） | 非目标与延后项 | DEFER-RN-06 的措辞易与 RN-44 混读 | DEFER-RN-06 | closed |

**R7 条目（按范围；各范围内沿用评审输出的原编号，记作 R7-<范围>-<序号>）：**

| 范围 | 结论 | P0/P1 条目摘要 | 处置 |
|---|---|---|---|
| T（模板） | `FAIL`，1 条 P0、9 条 P1、1 条 P2 | **P0：** C ⑤–⑥ 的推送会带上整段出站历史，可能发布评审范围之外的提交。P1：第二个 tag 推送后与每个 Release 之前的复核；已推送的 tag 没有触发运行；发布尝试终止后发布窗口如何关闭；失败盘点的时点；架构制品过期后的重跑；分支部署由后继部署了结的条件；修复链条的唯一定义；ER-07 命令块与提交号的来源 | 均已修订；待下一轮复核 |
| S（计划结构） | `FAIL`，13 条 P1、2 条 P2（上一轮的 3 条 P0 已关闭） | 联调栈的镜像与构建目录；网络名的传递；runbook 与门定义各有一套步骤；成员推送门的两种通过形式；Release 的前置；基线前移时保留已登记的对象；RN-24 的恢复方式；来源过滤交付前后的恢复；仓库注入与默认实现；推导类型的变化；RN-36 的公开面；文档类型门；若干措辞 | 联调栈改为唯一的一份脚本；其余逐条修订；待下一轮复核 |
| CA（RN-01、25、02、33） | `FAIL`，1 条 P0、14 条 P1、2 条 P2 | **P0：** 联调栈的共享镜像标签（见 S 的处置）。P1——RN-01：替身运行的参数边界与宿主环境；自行规定的步骤顺序；图片段落的比对范围；判据不是单一事实。RN-25：表格来源块之后的新块；光标右侧的完整链接。RN-02：字面标记旁的继续输入与删除；跨块的开闭标记；三个连续标记；夹具的文本。RN-33：发布快照与当前正文须取自同一次读取 | RN-01 改为要求 runbook 的命令块与本计划的联调栈脚本逐字相同，判据由 12 条减为 7 条；其余逐条修订；待下一轮复核 |
| CB（RN-03、40、34、35） | `FAIL`，1 条 P0、7 条 P1 | **P0：** 同上。P1：被拒绝的动作留下的文本片段；夹具须按前态写成；聚焦目标是分割线时从祖先调用；Enter 的插入位置；聚焦在代码块自身时的 Mod+Enter；块首转换的三个分支 | 6 条在卡内处理（其中 2 项收窄并登记为剩余风险），没有新增判据；待下一轮复核 |
| CC（RN-26、36、04、05、41） | `FAIL`，1 条 P0、15 条 P1、1 条 P2 | **P0：** 同上。P1——RN-26：自动链接吸收其后的代码文本；三种剪贴板表示；重开须包含新键入的标记。RN-36：新增的公开属性；裸编辑器中的菜单；两个过期请求；清空候选的真实条件。RN-05：阅读组件的默认行为；`listKind` 原地切换；父块自己的行内内容与 `bullet` 子块。RN-41：退格与引用节点；外层块保持不变；拆分后的顺序 | RN-36 去掉新增的公开属性；其余逐条修订，新增 2 条判据；待下一轮复核 |
| CD（RN-07、42、08、44、43、06、37） | `FAIL`，1 条 P0、10 条 P1、2 条 P2 | **P0：** 同上。P1——RN-07：推导行类型的变化；账本中时间戳为空的行。RN-08：读取范围夹具；超深链的来源。RN-44：计数夹具；Issue 目标。RN-43：结果集的来源；定位数据交换的检出；目标块字段的 HTTP 判据；类型层面的键集合。RN-37：卸载时的高亮；回退顺序 | 逐条修订，1 项收窄；RN-44 的判据达到 8 条上限；待下一轮复核 |
| CE（RN-23、24 与收尾章节） | `FAIL`，2 条 P0、17 条 P1、4 条 P2 | **P0：** 第二个 Release 可以在质量门失效之后创建（R7-CE-1）；重跑前只核对了一种不可变镜像标签（R7-CE-15）。P1：兼容审计发现 megaui `main` 相对上一稳定版删除了两个页面；基线前移的处理；候选前移的顺序与解冻；每次 tag 推送后的即时核对；索引行的选取；状态与时间的核对；RN-24 的恢复方式；两个检出目录的位置；回退顺序；制品过期；已存在但与草案不符的 Release；若干恢复矩阵与风险行 | RN-23、RN-24 与收尾各节逐条修订，登记 DEP-05；逐项的修订位置与下一轮的复核结论见下表「R7-CE 逐项」 |

**R7-CE 逐项（原编号；「修订位置」按现行章节名称；「R8 的复核」取自 R8 对 CE 范围的评审，未关闭的余项由所列的 R8-CE 条目承接）：**

| 原编号 | 对象 | 问题 | 修订位置 | R8 的复核 |
|---|---|---|---|---|
| R7-CE-1（P0） | RN-23 | 第二个 GitHub Release 可以在质量门已经失效之后公开 | 发布清单第 11 步的冻结窗口与第 14 步每次创建之前的复核 | 部分关闭；余项 R8-CE-1 |
| R7-CE-2 | RN-23 | 当前的提交范围已经命中兼容审计的停止条件（两条页面路由被删除） | DEP-05；RN-23「兼容审计的已知项」；风险登记 | closed |
| R7-CE-3 | RN-23 | R 已推送、M 尚未创建时恢复步骤不能按序执行 | 发布清单第 7 步；「发布候选前移」 | 部分关闭；余项 R8-CE-5 |
| R7-CE-4 | RN-23 | 提前冻结之后、首个远端 tag 之前需要修复时没有解冻出口 | 「发布候选前移」 | closed |
| R7-CE-5 | RN-23、RN-24 | 经修复才通过的成员仍有两套结账条件 | REL-01 的窗口规则；「证据登记链」的登记位置 | closed |
| R7-CE-6 | RN-23 | 第一仓推送 tag 之后缺少即时的远端核对 | 发布清单第 12 步 | closed |
| R7-CE-7 | RN-24 | 索引检查可能把两条本计划的记录验成一条 | RN-24-03 至 RN-24-05 | 部分关闭；余项 R8-CE-9 |
| R7-CE-8 | RN-24 | 终态与状态转移时间被合成同一个人工判据 | RN-24-01、RN-24-02；「收口清单」第 2 步 | closed（时间的取值规则另见 R8-CE-10） |
| R7-CE-9 | RN-24 | 整卡 revert 与证据保留规则冲突 | RN-24 的 `Rollback mode` | closed |
| R7-CE-10 | 测试矩阵、RN-23 | 联调栈的镜像记录不能证明实际测试了两仓的候选 | 「E2E 联调栈」；发布清单第 4、8 步 | 部分关闭；余项 R8-CE-12 |
| R7-CE-11 | 测试矩阵 | 资源占用查询失败时仍可放行 | 「E2E 联调栈」 | closed（取名与清理阶段另见 R8-CE-11、R8-CE-13） |
| R7-CE-12（P2） | 追溯表 | RN-24 的开工条件被缩写成「RN-23 的 D 成功」 | 追溯表 RN-24 行 | closed |
| R7-CE-13 | 里程碑验收与回滚 | 撤回定位时连带撤回可以独立保留的摘要展示 | 里程碑 M2；故障恢复矩阵的反向链接一行 | closed |
| R7-CE-14 | 里程碑验收与回滚 | RN-44 交付之前的 Phase 2 恢复仍有不可运行的验收门 | 「回退以构建为单位」；ADR-RN-09 | closed |
| R7-CE-15（P0） | 故障恢复矩阵、RN-23 | 重跑之前只检查带 `v` 前缀的镜像标签 | RN-23 `Rollback mode` 的版本标签规则 | 部分关闭；余项 R8-CE-15 |
| R7-CE-16 | 故障恢复矩阵、RN-23 | 只重跑失败的 job 不能恢复已经过期的构建产物 | 模板情况 ②；RN-23 `Rollback mode` | closed |
| R7-CE-17 | 故障恢复矩阵、RN-23 | 已有的 Release 与登记不符时没有可选的恢复分支 | 发布清单第 14 步 | closed |
| R7-CE-18 | 故障恢复矩阵 | 已经正常推进到更晚迁移的库没有解除停止的判据 | 故障恢复矩阵 RN-07 行 | 部分关闭；余项 R8-CE-17 |
| R7-CE-19（P2） | 风险登记 | 根段落归一化的已接受风险漏列 RN-04 | 风险登记 | closed |
| R7-CE-20 | 性能与容量摘要 | RN-08 的卡体仍保留性能表已撤下的逐行归属承诺 | RN-08 的卡体；性能表 | closed |
| R7-CE-21（P2） | 性能与容量摘要 | 两处证据说明不够精确 | 性能表的链接索引新列与来源块提取两行 | closed |
| R7-CE-22 | Review log | 复审状态与逐项索引仍有错误 | R6 条目的 S、CE 两行；「R6-CE 逐项」 | 部分关闭；余项 R8-CE-22 |
| R7-CE-23（P2） | 非目标与延后项 | RN-44 被写成已经交付 | DEFER-RN-06 | closed |

**R8 条目（按范围；各范围内沿用评审输出的原编号，记作 R8-<范围>-<序号>）：**

| 范围 | 结论 | P0/P1 条目摘要 | 处置 |
|---|---|---|---|
| T（模板） | `FAIL`，2 条 P0、9 条 P1、1 条 P2 | **P0：** 出站范围核对与推送之间分支可能被本地新提交改变，且分叉的分支也可能通过核对；架构制品过期后重跑整个运行会覆盖已发布的版本镜像。P1：每次 tag 推送前的 C ⑥；按已登记的证据恢复而不是按 tag 个数；无法再重跑时的终止；按到达的步骤区分 C 与 D；观察期限与推送；没有触发运行的推送；核对的参数化；`no-release` 卡的承接；签名参数 | 推送改为在发布者独占的检出中按六步核对执行；任一不可变版本标签存在后不再重跑；打 tag 之前须取得两仓 `main` 全部写入方的冻结窗口。其余逐条修订；待下一轮复核 |
| S（计划结构） | `FAIL`，1 条 P0、11 条 P1、2 条 P2 | **P0：** 联调栈脚本的 Docker 调用可能指向远端，而宿主上的测试访问本机端口，会写入另一套联调栈。P1：脚本中的密钥文本；守卫的逐服务核对；取名与占用检查；清理的退出状态；端口；推导类型的兼容结论不应预判；其它仓库实现下的地址；RN-24 的开工与完成时点；终止的发布尝试如何登记；C ⑥ 的「最新运行」；行为变化的列举；祖先关系 | 联调栈脚本逐条修订（先确认本机端点，启动后核对发布端口与数据库身份）；其余逐条修订；待下一轮复核 |
| CA（RN-01、25、02、33） | `FAIL`，2 条 P0、12 条 P1、1 条 P2 | **P0：** 联调栈脚本的卷检查与清理对象不一致；Docker 端点（同 S）。P1：脚本的另外四项（见 S）；RN-01 的整节比对与图片段落；RN-25 的自动链接夹具与块首转换的前提；RN-02 的归一化起点、逐字符键入、侧栏镜像中的键入；RN-33 的两个历史版本 | RN-01 改为整节逐字节比对，判据减为 5 条；其余逐条修订；待下一轮复核 |
| CB（RN-03、40、34、35） | `FAIL`，2 条 P0、12 条 P1、1 条 P2 | **P0：** RN-35 以「文本长度为 0」判定空代码块，会删除只含图片的代码块；Docker 端点（同 S）。P1：脚本的另外四项（见 S）；标签与动作的对应；块首转换对选区的影响；直接聚焦叶子块与折叠的后代；被拒绝的动作不得归一化段落；带缩进的代码块；菜单已打开时的按键；聚焦在空代码块自身时的退格 | 「空代码块」统一定义为归一化后没有任何子节点；其余逐条修订，3 项收窄并登记为剩余风险；待下一轮复核 |
| CC（RN-26、36、04、05、41） | `FAIL`，12 条 P1、2 条 P2 | 脚本的四项（见 S）；本地模式下重开的顺序；相邻行内代码节点须保持为同一节点；过期请求的两种时序；触发块为空时的保留；只提供代码块标签时的位置；被删除来源的表格投影；选区删除；旧式表格单元格内的前缀 | 逐条以重述既有判据的方式修订，没有新增判据；待下一轮复核 |
| CD（RN-07、42、08、44、43、06、37） | `FAIL`，10 条 P1、2 条 P2 | 过滤夹具须覆盖两条读取路径；推导类型的兼容结论；读取类型的精确断言；惰性升级的起始状态；四个公开列相同而来源块不同的两行；注入仓库下两个入口的地址；公开响应类型的可赋值性；读取范围的比较方式；验证命令的写法 | 逐条修订，新增 1 条判据，RN-44 保持在 8 条上限内；待下一轮复核 |
| CE（RN-23、24 与收尾章节） | `FAIL`，4 条 P0、13 条 P1、5 条 P2 | **P0：** `main` 的冻结只约束了发布者本人（R8-CE-1）；版本镜像已确认有缺陷后仍可创建 Release（R8-CE-2）；UUID 生成失败时脚本退回固定项目名（R8-CE-11）；重跑仍可能改指已发布的不可变镜像标签（R8-CE-15）。P1：兼容审计的起点与已知项；候选检出；独占的 mega2 检出；失败复核的分类；索引行的核对方式；RN-24 的开工与完成时点；发布终止的登记 | RN-23 增加冻结窗口的进入条件、创建每个 Release 之前读取发布任务的当前结果、打 tag 之前确认四个不可变镜像标签都不存在；逐项的修订位置与下一轮的复核结论见下表「R8-CE 逐项」 |

**R8-CE 逐项（原编号；「修订位置」按现行章节名称；「R9 的复核」取自 R9 对 CE 范围的评审，未关闭的余项由所列的 R9-CE 条目承接）：**

| 原编号 | 对象 | 问题 | 修订位置 | R9 的复核 |
|---|---|---|---|---|
| R8-CE-1（P0） | RN-23 | 两仓 `main` 的冻结只落实到了发布者本人 | 发布清单第 11 步的冻结窗口（模板 C ⑦ 的前置条件） | closed（质量运行的重跑另见 R9-CE-1） |
| R8-CE-2（P0） | RN-23 | 版本镜像已确认有缺陷之后仍可公开 Release | 发布清单第 14 步每次创建之前读取两次 `docker.yml` 运行的当前结果 | closed |
| R8-CE-3 | RN-23 | 公开推导类型的兼容结论被提前写成「patch 足够」 | RN-23「兼容审计的已知项」第 ② 项 | closed |
| R8-CE-4 | RN-23 | 中止的发布留下的一对 tag 会被选成上一稳定版 | 「版本冻结与发布候选」的审计起点与已占用的版本号；RN-23-02、RN-23-03 | closed |
| R8-CE-5 | RN-23 | 候选前移之后第 8 步仍把检出写死为 R 与 M | 发布清单第 8 步按当前登记的发布候选 | 部分关闭；余项 R9-CE-3 |
| R8-CE-6 | RN-23 | 五项 cargo 检查结束后，提交前只复核了暂存区 | 发布清单第 7 步的三次工作树核对 | closed |
| R8-CE-7 | RN-23 | 创建 Release 之前的复核不通过，不足以判定终止版本 | 发布清单第 14 步按模板情况 ②、③ 分类 | closed |
| R8-CE-8（P2） | RN-23 | 连续执行第 7、8 步会遇到宿主端口占用 | 发布清单第 8 步开始之前退出 cargo 检查的测试服务 | R9 未再提出 |
| R8-CE-9 | RN-24 | 索引验收可能漏掉重复行、接受不可点击的 Release 文本 | RN-24-03 至 RN-24-05 改为按渲染后的表格与链接核对 | closed |
| R8-CE-10 | RN-24 | 按实际时间填写会出现先 `complete`、后 `remote-pending` | RN-24「收口清单」第 1、2 步 | closed |
| R8-CE-11（P0） | 测试矩阵 | UUID 生成失败后脚本仍会使用固定的项目名 | 「E2E 联调栈」的脚本 | 部分关闭；余项 R9-CE-10 |
| R8-CE-12 | 测试矩阵、RN-23 | Compose 守卫没有证明四个服务分别来自指定的候选 | 「E2E 联调栈」的脚本 | closed |
| R8-CE-13 | 测试矩阵 | 镜像清理失败仍能得到成功的退出码 | 「E2E 联调栈」的脚本 | closed（卷与网络的残留另见 R9-CE-12） |
| R8-CE-14（P2） | 测试矩阵、RN-23-01 | 聚合守卫继承的 runbook 比对会丢失末尾的空行 | RN-01 的相应判据 | R9 未再提出 |
| R8-CE-15（P0） | 故障恢复矩阵、RN-23 | 重跑仍可能改指已发布的不可变镜像标签 | 模板情况 ② 的重跑条件；发布清单第 11 步；RN-23 `Rollback mode` | 部分关闭；余项 R9-CE-2 |
| R8-CE-16 | 故障恢复矩阵、RN-23 | 恢复状态表会把两种可以解释的结果误判为永久失败 | 不可变标签已存在即不重跑；架构按 workflow 的 Linux 平台口径登记 | closed |
| R8-CE-17 | 故障恢复矩阵 | 中断后重跑成功的库仍可能无法按卡体验收 | 故障恢复矩阵 RN-07 行；RN-07 的恢复判定 | 部分关闭；余项 R9-CE-13 |
| R8-CE-18（P2） | 风险登记 | 旧式表格中被拒绝的动作仍被概括为「整棵树不变」 | 风险登记的旧式表格一行及其后两行 | R9 未再提出 |
| R8-CE-19（P2） | 性能与容量摘要 | 「目标行的读取增加来源块一列」易被实施成改变公开查询的返回值 | 性能表的既有查询一行 | R9 未再提出 |
| R8-CE-20（P2） | 兼容与文档收口 | 「标记只在键入时转换」超出已登记的验证范围 | 「兼容与文档收口」第一项 | R9 未再提出 |
| R8-CE-21 | 实施证据汇总 | 永久终止的发布尝试没有可执行的仓内登记路径 | RN-23 `Rollback mode`「情况 ③ 之后的登记」；「实施证据汇总」的说明 | closed（登记的状态另见 R9-CE-16） |
| R8-CE-22 | Review log | R7-CE 的逐项修订索引指向了错误的表 | 「R7-CE 逐项」 | closed（R8 一行的索引另见 R9-CE-17） |

**R9 条目（按范围；各范围内沿用评审输出的原编号，记作 R9-<范围>-<序号>）：**

| 范围 | 结论 | P0/P1 条目摘要 | 处置 |
|---|---|---|---|
| T（模板） | `FAIL`，2 条 P0、12 条 P1 | **P0：** 失败情形 ③ 可能取消一次按情形 ② 仍可恢复的发布；发布者独占的检出晚于它要保护的提交动作开始。P1：推送核对与推送是否同一操作；远端分支在核对与推送之间被改写；测试推送；冻结窗口如何结束；发布前复核；发布永久失败的条件；Release 的核对字段；`release-gate` 不可延期；「不适用」与「缺失」；修复链条适用的事件；收口卡登记成员状态；提交命令只执行一次 | 「发布中断与 D 组失败的处理」缩短为一条「未确认永久即停住」的原则加七种确认的终止情形；交付分支须受保护（不能被删除或强制改写）；其余逐条修订；待下一轮复核 |
| S（计划结构） | `FAIL`，2 条 P0、8 条 P1、4 条 P2 | **P0：** 发布前检查镜像标签占用时取镜像名的来源不对；数据库与契约夹具在当前 Docker daemon 上启动而测试连接的是本机端口。P1：脚本对端点的固定、UUID 校验、探活超时；RN-01 的比较范围；注入仓库夹具中的非文档来源；推送记录的三种结果；C 与 D 的归属；取得 C 之后终止的登记 | 增加「Docker 端点」共同前置；镜像名按工作流的算法由仓库变量现读现算；登记 DEP-06（megaui `main` 的分支保护）；其余逐条修订；待下一轮复核 |
| CA（RN-01、25、02、33） | `FAIL`，1 条 P0、12 条 P1、1 条 P2 | **P0：** 脚本核验的是一次解析结果，启动与清理却重新读取配置文件。P1：脚本中的品牌残留字面量会让 RN-01 的质量门失败；脚本的另外四项；RN-01 的比较方式；RN-25 嵌套节点之后的行内内容、导出函数的直接调用、块首转换的前提；RN-02 成对字面标记之后的闭合标记、链接内的行内代码；RN-33 的页内导航 | 脚本改为只读取本次解析并核验过的配置文件，并去掉该字面量；卡内条目逐条修订，3 项收窄并登记为剩余风险；待下一轮复核 |
| CB（RN-03、40、34、35） | `FAIL`，12 条 P1、3 条 P2 | 脚本三项；zh-CN 页面的标签与动作对应；代码块的 DOM 块 ID；折叠祖先下的聚焦目标；「没有该项」须在菜单打开时判断；只含查询的触发块；旧式表格投影作为后继；代码块内的非文本节点；聚焦在空代码块自身 | 8 条重述既有判据，4 条收窄并登记为剩余风险，没有新增判据；待下一轮复核 |
| CC（RN-26、36、04、05、41） | `FAIL`，10 条 P1、1 条 P2 | 脚本四项；真实页面上「保存后重新打开」的证明；选区上粘贴 URL；输入法组合期间的菜单关闭；阅读视图的序号属性；前缀之后的节点保持为同一节点；旧式表格首个单元格起点的退格 | 3 项收窄并登记为剩余风险，其余重述既有判据，没有新增判据；待下一轮复核 |
| CD（RN-07、42、08、44、43、06、37） | `FAIL`，8 条 P1、3 条 P2 | 脚本三项；迁移中断的注入位置；Issue 与 CL 目标上的定位字段与祖先读取的键；注入仓库下的期望条目；重复点击同一地址；公开导出的高亮钩子；过滤夹具中各来源的可区分性；编辑者进入后是否滚动到视口 | 逐条修订，2 项收窄，新增 1 条判据；待下一轮复核 |
| CE（RN-23、24 与收尾章节） | `FAIL`，3 条 P0、11 条 P1、3 条 P2 | **P0：** 冻结窗口没有覆盖他人重跑质量门（R9-CE-1）；镜像名的来源（R9-CE-2，同 S）；脚本读取了端点却没有让后续调用使用它（R9-CE-9）。P1：R 的质量门确定性失败；未触发的运行；Docker D 的完成判定；发布说明草案的摘要；推送记录；联调脚本的 UUID 校验、标签查询与清理复查；迁移恢复的两种账本末行；取得 C 之后终止的登记；Review log 的逐项索引。P2：窗口的起止；风险与性能表述各一处 | 冻结窗口扩大到固定提交上的 Actions 操作，并记录运行的 ID 与尝试次数；`Rollback mode` 缩短为指向模板加本计划参数；逐项的修订位置与下一轮的复核结论见下表「R9-CE 逐项」 |

**R9-CE 逐项（原编号；「修订位置」是 R9 修订时的位置；「R10 的复核」取自 R10 对 CE 范围的评审，未关闭的余项由所列的 R10-CE 条目承接）：**

| 原编号 | 对象 | 问题 | 修订位置 | R10 的复核 |
|---|---|---|---|---|
| R9-CE-1（P0） | RN-23 | 冻结只覆盖分支推送，没有覆盖他人对质量门的重跑 | 发布清单第 10、11 步：冻结窗口的范围与运行的 `attempt` | closed |
| R9-CE-2（P0） | RN-23 | 镜像标签的占用检查从以往运行的日志取镜像名 | 发布清单第 11 步：按 `DOCKER_USER` 的当前值计算镜像名 | 部分关闭；余项 R10-CE-1 |
| R9-CE-3 | RN-23 | R 的质量门确定性失败时，三处给出不同的完成条件 | 发布清单第 6 步；「发布候选前移」 | closed |
| R9-CE-4 | RN-23 | 首个 tag 之前质量运行确认没有触发时没有出路 | 发布清单第 10 步 | 部分关闭；余项 R10-CE-4 |
| R9-CE-5 | RN-23 | Docker D 的通过条件没有要求运行的顶层状态 | 发布清单第 15 步 | closed |
| R9-CE-6 | RN-23 | 发布说明直到公开之后才与评审稿比较 | 发布清单第 5、14 步的草案摘要 | 部分关闭；余项 R10-CE-3 |
| R9-CE-7（P2） | RN-23 | 窗口的结束条件分散在三处 | 发布清单第 11 步 | R10 未单独裁定（相关：R10-CE-8） |
| R9-CE-8 | RN-24、RN-23 | 没有触发 CI 的成员推送无法按清单登记 | 成员行的三种登记形式（RN-24 的成员证据判据；「实施证据汇总」的说明） | 部分关闭；余项 R10-CE-16 |
| R9-CE-9（P0） | 测试矩阵 | 脚本读取了 Docker 端点，却没有让后续调用使用它 | 联调脚本 | closed |
| R9-CE-10 | 测试矩阵 | UUID 校验接受畸形的输出 | 联调脚本 | closed |
| R9-CE-11 | 测试矩阵 | 容器与卷的标签查询合在一次赋值里，失败会被吞掉 | 联调脚本 | closed |
| R9-CE-12 | 测试矩阵 | 清理之后只复查镜像 | 联调脚本 | 部分关闭；余项 R10-CE-10 |
| R9-CE-13 | 故障恢复矩阵 | 账本末项晚于 RN-07 时的判定 | 故障恢复矩阵 RN-07 行；RN-07 的诊断 | 部分关闭；余项 R10-CE-13 |
| R9-CE-14（P2） | 风险登记 | 「转换只由本地键入触发」比已接受的边界宽 | 风险登记的旧文档一行 | R10 未再提出 |
| R9-CE-15（P2） | 性能与容量摘要 | 「每个键至多上溯 64 层」易被读作物理读取上限 | 性能表的祖先读取一行 | R10 未再提出 |
| R9-CE-16 | 实施证据汇总 | 取得 C 之后永久终止时，卡片与索引的状态没有登记路径 | RN-23 `Rollback mode`「情况 ③ 之后的登记」 | closed（登记提交的数量另见 R10-CE-17） |
| R9-CE-17 | Review log | R8 一行的逐项索引指向了上一轮的表 | 「R8-CE 逐项」 | closed（R9 一行的索引另见 R10-CE-18） |

**R10 条目（按范围；各范围内沿用评审输出的原编号，记作 R10-<范围>-<序号>）。** 用户于 2026-11-28 决定按结构调整继续（原话「按结构调整继续」）：联调栈脚本移出计划、由 RN-45 交付；发布过程按既有条文引用；模板收回到成员推送变体。下表的「失效」指条目针对的文字已随这次调整删除或恢复为 v2.5 的文字。

| 范围 | 结论 | P0/P1 条目摘要 | 处置 |
|---|---|---|---|
| T（模板） | `FAIL`，1 条 P0、9 条 P1、2 条 P2 | **P0：** mega2 `AGENTS.md` 新增的文字可能把失败的发布记为完成。P1：推送核对、冻结窗口、发布候选、恢复段落、tag 对象、ER-07 命令块等发布机制条文 | 发布机制条文全部恢复为 v2.5 的文字，相应条目失效；发布过程的并发与恢复登记为模板的第四项存量问题；记录链保留最小形态 |
| S（计划结构） | `FAIL`，3 条 P0、7 条 P1、2 条 P2 | **P0：** 镜像目标的读取时点；Docker 端点前置只看端点字符串；出站清单与分支保护。P1：数据库夹具留下匿名卷；RN-01 的比较范围；候选前移；未触发运行的登记；RN-26 的公开导出；Phase 0 与 DEP-06；冻结的批准 | 「执行检查必备需求」由 192 行缩为 35 行；Docker 端点改为一条执行者前置并登记剩余风险；既有夹具匿名卷因无法证明归属而在 ER-14 与风险登记明确由 daemon 所有者自行处置；DEP-06 撤销；其余失效或已修订 |
| CA（RN-01、25、02、33） | `FAIL`，11 条 P1、3 条 P2 | 联调栈脚本的三项；单独挂载的插件；非折叠选区；TODO 与 DONE；自动链接内的三个光标位置；未闭合的反引号；跨软换行的配对；真实页面的保存路径 | 脚本的条目转为 RN-45 的性质；RN-01 缩为 2 条判据；其余逐条修订，2 项收窄 |
| CB（RN-03、40、34、35） | `FAIL`，12 条 P1、2 条 P2 | 触发块只有查询且带子块；归一化后段落的内容；菜单的既有项；代码块作为聚焦目标及其 DOM 块 ID；聚焦视图中的根级段落；叶子块作为聚焦目标；空代码块内的前向删除；Tab 与外层层级 | 四张卡由 86 条判据减为 47 条；代码块不再能成为聚焦目标；若干情形收窄并登记为剩余风险 |
| CC（RN-26、36、04、05、41） | `FAIL`，13 条 P1、2 条 P2 | 联调栈脚本的三项；公开面的增量；空格前缀；行内代码上的选区滞后；聚焦视图中的根级段落；真实页面的基本插入；只读侧栏的序号；保存内容不含序号；打断编号的节点种类；编号项的主路径 | 五张卡由 114 条判据减为 46 条；RN-26 的共享函数不公开，RN-05 不再专门处理只读侧栏；若干情形收窄并登记为剩余风险 |
| CD（RN-07、42、08、44、43、06、37） | `FAIL`，1 条 P0、13 条 P1、4 条 P2 | **P0：** 数据库门的 Docker 端点（同 S）。P1：迁移恢复的判断；来源块的归属；CL 目标上的过滤；注入仓库；公开列相同的两行；去重的分布；仅有目标摘要的页面显示；目标初始在视口之外 | 七张卡由 124 条判据减为 76 条；RN-07 的恢复判断简化为三种结果；其余逐条修订，若干情形收窄 |
| CE（RN-23、24 与收尾章节） | `FAIL`，1 条 P0、13 条 P1、4 条 P2 | **P0：** 镜像占用检查可能查错发布目标（R10-CE-1）。P1：分支保护、发布说明摘要、候选前移、重跑规则、冻结窗口等发布机制条文；状态时间；未触发的运行；迁移恢复；Review log 的登记 | RN-23、RN-24 改为引用既有条文加本计划的判据与参数，发布机制的条目失效；全部 18 项的逐项处置与 R11 复核见下表「R10-CE 逐项」 |

**R10-CE 逐项（按本机原报告 `r10/CE.out.md` 的 R10-CE-1..18 原编号与原级别逐一展开，合计 `1 P0 / 13 P1 / 4 P2 = 18` 与上表一致；区分「2026-11-28 结构调整失效」与「R11/R12 复审核实关闭」）：**

| 原编号 | 原级别 / 对象 | 问题 | 2026-11-28 结构调整及 R11/R12 处置 | 复核状态 |
|---|---|---|---|---|
| R10-CE-1 | **P0** / RN-23 | 镜像占用检查仍可能查错发布目标（两次推 tag 间变更 `DOCKER_USER` 与组织变量共享范围） | 2026-11-28 结构调整删除计划自设的镜像占用检查步骤，发布沿用既有条文 | 结构调整失效（R11/R12 确认） |
| R10-CE-2 | P1 / RN-23 | `rulesets` 列表不能证明直推资格或禁止强制改写 | 撤销 DEP-06，megaui `main` 无分支保护改记为事实基线与风险登记 | 结构调整失效（R11/R12 确认） |
| R10-CE-3 | P1 / RN-23 | 发布说明摘要绑定候选的时点过早 | 删除草案摘要哈希机制；RN-23 保留提交前逐字核对共用升级与止损说明（RN-23-06..10） | 结构调整失效 / 已重写（R11/R12 确认） |
| R10-CE-4 | P1 / RN-23 | 候选前移流程有两个无法进入下一步的入口 | 删除自设候选前移条文，归入模板存量问题 ④ 与风险登记；R12 另分离 A 门与 C 阶段确切 R/M 复验 | 结构调整失效（R11/R12 确认） |
| R10-CE-5 | P1 / RN-23 | mega2 候选前移后分支部署证据无条件固定为 M | 随自设候选前移删除；R12 在 `mono-engine-deploy` 路径中明确 M 观察记录与 ER-10 修复提交 F 的各自登记 | 结构调整失效 / R12 补全 |
| R10-CE-6 | P1 / RN-23 | 重跑清单未按 digest 产物过期状态选择重跑命令 | 随结构调整删除自设重跑清单，归入模板存量问题 ④ | 结构调整失效（R11/R12 确认） |
| R10-CE-7 | P1 / RN-23、RN-24 | `gh run view` 顶层无 `completedAt`，与清单时间字段不一致 | 删除自设 `completedAt` 要求；RN-24「收口步骤」明确记录 `run ID`、`attempt`、平台结论与实际观察 UTC 时间 | R11/R12 复核关闭 |
| R10-CE-8 | **P2** / RN-23 | 冻结窗口结束时间应反映所有者实际确认的期限 | 随结构调整删除自设冻结窗口条文，沿用既有串行窗口（ER-12） | 结构调整失效（R11/R12 确认） |
| R10-CE-9 | P1 / RN-24、RN-23 | 分支部署确认缺失时收口清单仍强制填写 run ID | R11/R12 在「证据登记链」与 RN-24「收口步骤」明确 M 缺失登记（无 run ID）+ ER-10 修复或具名 D 延期 | R11/R12 复核关闭 |
| R10-CE-10 | P1 / 测试矩阵 | 联调脚本清理复查会漏掉匿名卷 | 联调脚本移出计划由 RN-45 交付；R11/R12 补全 RN-45-07/08 匿名卷挂载清单补删及 5 类资源逐类残留断言 | 转 RN-45（R12 补齐 5 类） |
| R10-CE-11 | **P2** / 测试矩阵 | E2E 行仍把代码块的「重新加载」列为必须覆盖 | 测试矩阵 E2E 行已改为「代码块的按键与页面的保存请求」，单元行列出 RN-26-01/16 重挂载用例 | R11/R12 复核关闭 |
| R10-CE-12 | P1 / 故障恢复矩阵 | 由上一稳定版直接升级时正常回滚会落入「停止、不重跑」 | RN-07 诊断明确「列 `absent` 且哈希计数 0」不要求账本停在特定前项，整批回滚可重跑；R11 修正矩阵倒置顺序 | R11 修正，R12 复核关闭 |
| R10-CE-13 | P1 / 故障恢复矩阵 | 账本晚于 RN-07 时列信息不足以核对最终定义且未排除未知末项 | RN-07 诊断明确范围只回答本迁移自身；R12 补强「已应用」分支须精确匹配 `text/YES/true`（符合 RN-07-01）与哈希计数 1 | R13 复核关闭 |
| R10-CE-14 | **P2** / 风险登记 | 所引撤销用例 RN-02-13 未覆盖已闭合字面标记再键入同种标记的配对 | 风险登记对应行已改为「该特殊配对的撤销没有单独验证；普通配对的一次撤销见 RN-02-13」 | R11/R12 复核关闭 |
| R10-CE-15 | **P2** / 性能与容量摘要 | 过滤后读取祖先的证据遗漏 Issue/CL 共用分支用例 | 测试矩阵安全行与性能表已同步列出 RN-43-06 与 RN-43-07 | R11/R12 复核关闭 |
| R10-CE-16 | P1 / 实施证据汇总 | 缺失运行的登记规则未同步到末端与 RN-24 | 实施证据汇总、RN-24「收口步骤」与完成判据已统一引用三种实际登记形式与末端缺失修复流程 | R11/R12 复核关闭 |
| R10-CE-17 | P1 / 实施证据汇总、RN-23 | 终止记录允许使用两笔计划提交，与模板单一同步提交冲突 | R11/R12 在 RN-23 `Rollback mode` 明确单一发布者的一笔状态同步提交及严格时点约束 | R13 复核关闭 |
| R10-CE-18 | P1 / Review log | R9-CE 逐项索引指向了 R8 表且把 P2 混入 P1 摘要 | R10 结构调整时已补全「R9-CE 逐项」，R11/R12 补全并按原报告校准本表「R10-CE 逐项」 | R13 复核关闭 |

**R11 条目（Codex 与 Claude 并行 6 范围全量只读评审，2026-11-28；0 条 P0）：**

| 范围 | 评审方结论 | P1 条目摘要 | 处置与 R12 复核结论 |
|---|---|---|---|
| S（计划结构） | Codex `FAIL`（0 P0 / 9 P1 / 2 P2）；Claude `FAIL`（0 P0 / 2 P1 / 6 P2） | 1 `plan-status.md` 缺失于共享写集且 `AGENTS.md` 计划维护口径过期；2 本仓模板 v1.0 存量例外缺登记且 DEP-03 与总表不一致；3 G-03 按用例编号计导致多卡漏登或少算谓词；4 候选一致性未排除未暂存/未跟踪工作树内容干扰测试与 E2E 构建；5 远端运行查询缺少 `event=push` / `branch` / `attempt` 过滤；6 `mono-engine-deploy.yml` 失败或缺失时仍可收口；7 DEP-05 与 RN-23 已知项 ① 循环引用；8 RN-23 未完成时的状态同步提交未落实；9 RN-01 B 门仍写两份产物 | 1/2/7/9 与全部 P2 在 R12 复核关闭；3/4/5/6/8 的余项与新发现在 R12 续修（见下表「R12 条目」） |
| CA（RN-01、45、25、02、33） | Codex `FAIL`（0 P0 / 8 P1 / 2 P2）；Claude `FAIL`（0 P0 / 1 P1 / 8 P2） | 1 五卡写集漏 `plan-status.md`；2 DEP-03 一致性；3 RN-01 B 门及缺单段 diff 限制；4 RN-45-01 预检失败缺零删除断言；5 RN-45-04/06 临时文件落盘与不落盘安全承诺冲突；6 RN-45-05/07/08 缺超时挂起、启动后探活失败清理及非零退出断言；7 CA 各卡 G-03 谓词数复算与 RN-45 waiver；8 RN-45 替换 `TEST-CATALOG.md` 范围会误删第 78–90 行 | 全部 R11 条目已落地并在 R12 经 Claude 复核关闭；Codex R12 提出的 RN-01 前滚哈希、RN-45 有效端点/单次解析/5 类残留/两环境变量与谓词精算及 Claude R12 提出的 RN-02 合法块 ID 见下表「R12 条目」 |
| CB（RN-03、40、34、35） | Codex `FAIL`（0 P0 / 4 P1 / 1 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 5 P2） | 1 四卡写集漏 `plan-status.md`；2 EX-04..07 独立断言拆分与谓词重算；3 RN-34 移除查询后触发块自身块首转换边界（`/分割▏{{[[table]]}}`）；4 RN-04 误称分割线不可聚焦 | 1/4 与全部 P2 在 R12 复核关闭；2/3 的精算与转换边界精确化及新拆出的 RN-34-16 焦点断言见下表「R12 条目」 |
| CC（RN-26、36、04、05、41） | Codex `FAIL`（0 P0 / 5 P1 / 2 P2）；Claude `FAIL`（0 P0 / 2 P1 / 5 P2） | 1 五卡写集漏 `plan-status.md`；2 G-03 谓词复算与 RN-36/04/41 waiver；3 RN-36-02 对三个异步菜单存在假阳性（未验 B pending 期间 A 不可见/不可选）；4 RN-26-01/16 未证明自动保存包含本次编辑；5 RN-41-03 漏验 `comment`/`chat` 的 Enter 与 Backspace；6 RN-26 未登记图片文件粘贴延后项 | 1/4/6 与 P2 在 R12 复核关闭；2/3/5 的余项（G-03 精算、RN-36-02 双夹具拆分、RN-41-10/11 完整正文基线与 RN-26-06 嵌套代码块）见下表「R12 条目」 |
| CD（RN-07、42、08、44、43、06、37） | Codex `FAIL`（0 P0 / 7 P1 / 1 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 7 P2） | 1 七卡写集漏 `plan-status.md`；2 RN-07 故障恢复矩阵与卡内顺序相反；3 RN-08-12 断链夹具漏跨来源同 ID 父行反例；4 RN-43-01 误要求服务对象缺席 `targetBlockId`/`targetBlockSummary` 键；5 RN-43 缺默认仓库下 `kind=issue` 定位正例；6 RN-43-13 缺运行时四键投影验证；7 CD 各卡 G-03 谓词拆分与复算 | 1/2/5 与全部 P2 在 R12 复核关闭；3/4/6/7 的补强及当前仓库 `0028` 占号更新见下表「R12 条目」 |
| CE（RN-23、24 与收尾） | Codex `FAIL`（0 P0 / 10 P1 / 2 P2）；Claude `FAIL`（0 P0 / 4 P1 / 4 P2） | 1 RN-23/24/收尾未纳入 `plan-status.md`；2 RN-23-01/04 验收时点与 A/B/C 门冲突；3 RN-24 允许失败或缺失的 `build-and-push` 收口；4 远端运行定位缺事件与分支过滤；5 DEP-05 循环引用及完成判据漏洞；6 RN-23 升级说明越界承诺旧 Web 跨 `0022..0027` 兼容；7 故障恢复矩阵 RN-07 顺序相反；8 RN-23/24 G-03 复算；9 RN-23 失败后的仓内登记载体缺失；10 Review log 缺 R10-CE 逐项表；11 风险表 AC 编号与“已验证”时态错误 | 1/5/6/7/11 在 R12 复核关闭；2/3/4/8/9/10 的余项（A/C 阶段分离、`--limit 1` 核对、移除无条件替代、状态提交时点约束、G-03 精算、R10-CE 18 项原级别校准）见下表「R12 条目」 |

**R12 条目（Codex 与 Claude 并行 6 范围全量只读评审，2026-11-28；0 条 P0）：**

| 范围 | 评审方结论 | P1 条目摘要 | 处置与 R13 复核结论 |
|---|---|---|---|
| S（计划结构） | Codex `FAIL`（0 P0 / 7 P1 / 3 P2）；Claude `FAIL`（0 P0 / 3 P1 / 3 P2） | 1 `mono-engine-deploy` 允许无关后继提交无条件替代 M；2 RN-23 状态同步提交在 `release-gate` 窗口内推送会移动 HEAD 破坏机器门；3 候选一致性漏掉 `apps/web/.env` 忽略文件，且干净检出未规定 `<tmp>/megaui`+`<tmp>/mega2` 布局、树相等命令与 RN-45 `build.context` 校验；4 G-03 独立谓词少算及 RN-24-04 漏验快照时间；5 `EX-19`（RN-45）缺具名用户批准；6 ER-07 未明确无豁免时缺 `gpgsig` 一律禁推；7 RN-45 回滚分界（RN-02 vs 任一后继卡）不一致；8 当前仓库迁移 `0028` 已占用 | R12 全部 P1/P2 已修订，Claude R13 `S` 复核 **`PASS`**；Codex R13 新提出的迁移 `0029` 占号、原 megaui 与临时 megaui 两份检出均暂存 `--cached` 比对、全量 `.env*` 与 `mega2` 干净基线、DEP-02 hunk 核对、`plan-20261128-system-admin.md` 跨计划协调、全量 Vitest 条件跳过区分与 RN-24 计数见下表「R13 条目」 |
| CA（RN-01、45、25、02、33） | Codex `FAIL`（0 P0 / 6 P1 / 1 P2）；Claude `FAIL`（0 P0 / 1 P1 / 8 P2） | 1 RN-01 前滚订正后 RN-23 仍按原摘要验收；2 RN-45-02 未检查 argv `--context`/`-H`/`--host` 及失败清理路径；3 RN-45-04 未断言 `compose config` 恰好调用一次及全程无临时文件落盘；4 RN-45-08 未逐类注入 5 类资源残留；5 RN-45-06 漏导出 `MEGA2_PUBLIC_BASE_URL` 与 `NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL`；6 RN-02 夹具块 ID 未要求满足 `isBlockId` 致 RN-33 保存校验可能失败；7 CA 各卡 G-03 谓词少算 | R12 全部 P1/P2 已修订，Claude R13 `CA` 复核 **`PASS`**；Codex R13 新提出的 RN-01 前滚确定性派生与 `--cached` 一致性、RN-45 预检/失败零 `pnpm`、逐服务 `build.context`/4 镜像去重/失败路径假凭据/`POSTGRES_USER`/`TEST-CATALOG.md` 基线保护、RN-33 SPA 哨兵与谓词补齐见下表「R13 条目」 |
| CB（RN-03、40、34、35） | Codex `FAIL`（0 P0 / 4 P1 / 2 P2）；Claude `FAIL`（0 P0 / 1 P1 / 5 P2） | 1 CB 四卡 G-03 谓词少算；2 RN-03 误称改为标题/引用的触发块会触发 `RoamSyntaxPlugin`；3 RN-34/03/04 成功动作遗漏 `CompletedPageReferencesPlugin` 转换边界；4 RN-34-16「没有落到另一视图」与侧栏双向镜像冲突且缺键入前焦点断言 | R12 全部 P1/P2 已修订（修复风险表中的未转义竖线），Claude R13 `CB` 复核 **`PASS`**；Codex R13 新提出的 `BlockEmbedPastePlugin` 边界、RN-40 专用叶子块标记与 `descendant` 展开/折叠验证、RN-34-10 混合根夹具与 RN-34-16 谓词复算、RN-35-07 TODO 父块状态宏夹具见下表「R13 条目」 |
| CC（RN-26、36、04、05、41） | Codex `FAIL`（0 P0 / 4 P1 / 1 P2）；Claude `FAIL`（0 P0 / 1 P1 / 4 P2） | 1 CC 五卡 G-03 谓词少算（RN-26-04 实为 10 项、RN-05-01 含 9 类 × 2 等）；2 RN-36-02 pending 窗口内按 Enter 会关闭菜单致后半段无法执行，且逐键重输会绕过作废逻辑；3 RN-26-06 未限定嵌套代码块会绕过外层块粘贴缺陷；4 RN-41-10/11 漏比完整正文可能漏掉文字丢失回归 | R12 全部 P1/P2 已修订，Claude R13 `CC` 复核 **`PASS`**；Codex R13 新提出的 RN-36-05 全输入窗口零搜索请求、RN-41-04 拆分前后完整正文与 RN-05-05/RN-36-02 谓词补齐见下表「R13 条目」 |
| CD（RN-07、42、08、44、43、06、37） | Codex `FAIL`（0 P0 / 6 P1 / 2 P2）；Claude `FAIL`（0 P0 / 1 P1 / 4 P2） | 1 RN-07 迁移编号 `0028` 已被现仓占用；2 CD 各卡 G-03 谓词少算（RN-07-07、RN-08-08 等）；3 RN-43-01 夹具说明与断言对普通文档引用旧键存在性自相矛盾；4 RN-43-18 仅 `Object.keys` 漏检不可枚举属性泄漏 `sourceBlockId`；5 RN-08-12 断链反例漏同 `source_id` 不同 `source_type`（`cl`）干扰行；6 RN-42-05 漏验根级 `mega-table-block` 单元格内引用 | R12 全部 P1/P2 已修订并在 R13 复核关闭；R13 期间因主分支新进 `0029_issue_public_id` 引发占号以及 Codex 提出的 RN-43-12 空仓库零 SQL 与 RN-43-04 谓词复算见下表「R13 条目」 |
| CE（RN-23、24 与收尾） | Codex `FAIL`（0 P0 / 7 P1 / 2 P2）；Claude `FAIL`（0 P0 / 3 P1 / 4 P2） | 1 RN-23 状态同步提交破坏 `release-gate` 的 `tag == main HEAD`；2 RN-23 A 门混入 C② 与打 tag 前复验；3 打 tag 前质量门查询用 `--commit` 可能选中过期绿灯；4 `mono-engine-deploy` 放行与阻断冲突；5 RN-23/24 G-03 复算（RN-24 按独立谓词达 13/12 超限且漏验快照时间）；6 RN-07 恢复矩阵「已应用」分支未校验列定义符合 RN-07-01；7 R10-CE 逐项表级别（`1/15/2`）与汇总（`1/13/4`）不符；8 发布说明与追溯表写死过期迁移 `0022..0027`/`0028` | R12 全部 P1/P2 已修订（Claude R13 复核关闭全部 R12-CE 8 条 P1 及 R10-CE-13/17/18）；R13 新提出的迁移 `0029` 占号、RN-23-07 截至 R 末项、B 门循环解除、C② M 父提交校验与重定义 R/M 重跑 A 门、以及 RN-24 终态正文补记与 A 门时序/VER 复算见下表「R13 条目」 |

**R13 条目（Codex 与 Claude 并行 6 范围全量只读评审，2026-11-28；0 条 P0；Claude 4/6 `PASS`）：**

| 范围 | 评审方结论 | P1 条目摘要 | 处置与 R14 复核结论 |
|---|---|---|---|
| S（计划结构） | Codex `FAIL`（0 P0 / 7 P1 / 2 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 8 P2） | 1 现仓 `4a9b4b92accb` 迁移 `0029` 已被 `0029_issue_public_id` 占用；2 隔离检出未暂存 diff 与原仓 `--cached` 比较口径冲突；3 直跑条件漏查全部 `.env*` 忽略文件与同级 `mega2` 提交/工作树；4 DEP-02 仅核对三路径会漏过 `README.md` 同文件无关草稿行；5 「与其它计划的关系」漏登 `plan-20261128-system-admin.md`（`DEP-ADM-04` 消费 RN-01、共享迁移池与 `REL-01` 发布窗口串行）；6 最终验收与全量 Vitest 条件跳过套件（`smoke-login`/`contact.live.q2`）零跳过口径冲突；7 RN-43-04 与 RN-24-04 原始谓词少计影响 RN-24 无豁免结论 | 全部 R13 迁移占号与跨计划协调已在 R14 复核关闭；R14 新提出的 `RN-23-01` A 门引用 `M`（P0）、`.env.test.example` 两仓隔离、`libra ls-files -s` 暂存相等、全量 Vitest 确切 4 套件、`RN-23` 拆出 `RN-46`、RN-24 评审前冻结与四分支处置见下表「R14 条目」 |
| CA（RN-01、45、25、02、33） | Codex `FAIL`（0 P0 / 9 P1 / 1 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 6 P2） | 1 RN-01-03 `--cached` 与候选一致性冲突；2 RN-01-02/03 前滚订正仅核对整行摘要与单行替换可能混改同行 `10 MiB` 上限；3 RN-45-01/05 前置失败与 `up` 中途失败漏断言 `pnpm` 调用数为零；4 RN-45-01/03/04 漏验逐服务 `build.context` 映射、单次运行 4 镜像名去重及后续 Compose `--project-directory`；5 RN-45-08 失败退出路径未复用假凭据保密检查；6 RN-45-06 漏验 `POSTGRES_USER` 与 `DATABASE_URL` 用户名一致；7 RN-45-01 与 RN-02-12 谓词少计；8 RN-45 漏验证 `TEST-CATALOG.md` 替换区外逐字不变；9 RN-33-15～18 未验证页内导航不整页重载 | R13 条目在 R14 经 Claude **`PASS`** 复核关闭；Codex R14 新提出的 `RN-01` 前滚自引 SHA、`RN-45` 确切 4 服务/`psql` 超时/`-g` 透传/非 `pnpm` 子进程凭据、`RN-02` `vi.mock("@megaui/core")`、`RN-33-12` 等待保存请求与 `RN-25-09` 谓词见下表「R14 条目」 |
| CB（RN-03、40、34、35） | Codex `FAIL`（0 P0 / 6 P1 / 1 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 8 P2） | 1 RN-03/RN-34 遗漏 `BlockEmbedPastePlugin` 完整嵌入宏转换边界；2 RN-40 示例 `> code` 会误把行内 `<code>` 当代码块；3 RN-40-04～07 漏验聚焦子树内展开后代 D（`descendant` 分支）后叶子可见；4 RN-34-05/10/11 缺大纲块触发分割线时的混合根持久化用例；5 RN-35-07 非空代码块退格夹具未置于 TODO 父块状态宏后以覆盖外层 TODO 被清除分支；6 RN-34-16 每视图 5 项独立谓词少计为 3 项 | R13 条目在 R14 经 Claude **`PASS`** 复核关闭；Codex R14 新提出的 `AutoLinkPlugin` 边界、`RN-03-06` 与 `:196` VER、`RN-34-10`/`RN-35-12` `vi.mock("@megaui/core")`、`RN-35` `document` preset TODO 守卫与 `RN-35-04/06` 见下表「R14 条目」 |
| CC（RN-26、36、04、05、41） | Codex `FAIL`（0 P0 / 3 P1 / 2 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 4 P2） | 1 RN-36-05 仅排除完整词 `q=` 会漏掉输入前缀 `q=x`/`q=xy` 发出的搜索请求；2 RN-41-04 拆分用例漏核对原块留下的正文（可放过丢字或重字）；3 RN-05-05（3 项计 2 项）与 RN-36-02 ①（12 项计 8 项）谓词少计 | R13 全部 3 条 P1 在 R14 复核关闭；Codex R14 新提出的 `RN-26` 无 `text/plain` 富文本粘贴与 `RN-26-15` 双词复算、`RN-36-02` ③ 在途旧请求与 `RN-36-05` 正例监听、`RN-05-02` 展开宿主与 `RN-05-09` 夹具生成脚本见下表「R14 条目」 |
| CD（RN-07、42、08、44、43、06、37） | Codex `FAIL`（0 P0 / 3 P1 / 2 P2）；Claude `FAIL`（0 P0 / 1 P1 / 4 P2） | 1 RN-07 候选迁移号 `0029` 已被 `0029_issue_public_id` 占用；2 RN-43-12 仅比较响应条目，无法证明空仓库未回查默认仓库 `mega_content_links`；3 RN-43-04 6 类非文档来源缺键检查合算为 12 项而非 18 项 | R13 全部 3 条 P1 在 R14 经 Claude **`PASS`** 复核关闭；Codex R14 新提出的 `RN-07` `created_at=<W>` 与显式 `DATABASE_URL`、`RN-43` 单次查询 `WeakMap` 防同毫秒重建错配与 `RN-43-01` 4 项谓词、`RN-37` 仅 `targetBlockSummary` 非空可见链接见下表「R14 条目」 |
| CE（RN-23、24 与收尾） | Codex `FAIL`（0 P0 / 6 P1 / 1 P2）；Claude `FAIL`（0 P0 / 2 P1 / 4 P2） | 1 追溯表/发布说明/风险登记仍用过期迁移号 `0029`；2 RN-23-07 仅列至 RN-07 会漏报 R 中 RN-07 之后的待办迁移；3 B 类型门指向 RN-23「发布步骤」导致 R 与评审循环依赖；4 RN-23 重新定义 R/M 后未重跑 A 门与 ER-05，且 C② 未校验 M 父提交等于审计终点；5 RN-24-04 在 A 门要求自身已为 `locally-accepted` 且总览提前写终态；6 RN-24 VER 少算（按独立核对项应拆计）；7 RN-24 末端同步禁止改计划正文导致完成判据永不成立，且漏模板第 49 行次工作日观察期限与 `cancel-in-progress` 约束 | R13 迁移刷新与 B 门循环解除已在 R14 复核关闭；R14 新提出的 `RN-23-01` A 门引用 `M`（P0）、`RN-23` 拆出 `RN-46`、`R 父提交 == megaui 审计终点`、原 `M` 已推分流、全量 Vitest 确切 4 套件及 RN-24 四分支与 5 项 `[末端补记]` 见下表「R14 条目」 |

**R14 条目（Codex 与 Claude 并行 6 范围全量只读评审，2026-11-28；Claude `CA`/`CB`/`CD` 三个范围 `PASS`，`CC` 600s 超时）：**

| 范围 | 评审方结论 | P0/P1 条目摘要 | 处置与 R15 复核结论 |
|---|---|---|---|
| S（计划结构） | Codex `FAIL`（1 P0 / 6 P1 / 1 P2）；Claude `FAIL`（0 P0 / 1 P1 / 4 P2） | **P0：** `RN-23-01` A 门（评审前）被要求检出 C 阶段才创建的 `M`。P1：1 `.env.test.example` 已入库致两仓候选隔离检查必然失败且漏查 `mega2` 私有 `.env*`；2 原工作区共写文件含并行计划未暂存 hunk 时整文件 `shasum` 相等核对不可执行；3 全量 Vitest 漏定性 `mega2/live.contract.test.ts` 与 `contact.live.q3.test.ts`；4 `RN-23-06..08` 多项独立要求按 1 项计数导致超 `12` 上限；5 `RN-24` 要求评审通过后再改受审三文件违反候选一致性；6 `RN-24` 原推送未触发或失败时无可达终态 | R14 P0 与主要 P1 已在 R15 复核关闭；R15 新提出的 `WeakMap` 块引用副本传播、全深度 `.env*` 剪枝、`SMOKE_AUTH=1` 与 4 文件白名单、`DEP-07` 拆分、`RN-46` 回退边界与 `RN-24-05` 机械核对见下表「R15 条目」 |
| CA（RN-01、45、25、02、33） | Codex `FAIL`（0 P0 / 5 P1 / 1 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 7 P2） | 1 `RN-01` 前滚订正要求在本提交消息写入本提交自身 SHA（密码学不可行）；2 `RN-45-01/04` 未验证 `build:` 服务集合恰等于 4 项（会放行新增 `git-cli` 等漏删共享镜像的服务）；3 `RN-45-05` 未覆盖 `psql` 探活挂起超时；4 `RN-45-08` 敏感凭据扫描未覆盖非 `pnpm` 子进程环境；5 `RN-25-09` 合并前/后块结构与顺序实为 4 项而非 2 项 | 全部 P1/P2 已在 R15 经 Claude **`PASS`** 复核关闭（已修正 `RN-01` 摘要为「从已补记的证据行取 SHA，逐提交以 `libra show` 核对 diff」）；Codex R15 新提出的 `RN-45` 与 `RN-33-12` 细化项见下表「R15 条目」 |
| CB（RN-03、40、34、35） | Codex `FAIL`（0 P0 / 3 P1 / 1 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 6 P2） | 1 `RN-03`/`RN-34` 移除查询后遗漏 `AutoLinkPlugin` 裸 URL 转换边界；2 `RN-35` 在 `block-structure.tsx` 护卫外层 TODO 清除逻辑未门控于 `document` preset；3 `RN-03-06`（4→6）与 `RN-35-06`（7→9）谓词少计且 `RN-03` `:196` 人工核对未单列 VER 门 | 全部 P1/P2 已在 R15 经 Claude **`PASS`** 复核关闭；Codex R15 新提出的 `BlockReferenceSyntaxPlugin`、`RN-34-11`、`RN-35-12` 与 `RN-34-14`/`RN-35-07` 复算见下表「R15 条目」 |
| CC（RN-26、36、04、05、41） | Codex `FAIL`（0 P0 / 6 P1 / 1 P2）；Claude 超时（R15 放宽至 750s 完整复审） | 1 `RN-26-06/08/09` 未覆盖无 `text/plain` 的纯富文本剪贴板粘贴空操作保护；2 `RN-36-02` 未覆盖已被 B 取代的在途旧请求 A 在 B 仍 pending 期间返回；3 `RN-36-05` 缺普通块正例验证监听器确能捕获搜索请求；4 `RN-05-02` 未断言已展开宿主可见且具非零尺寸；5 `RN-05-09` 遗漏写集中的测试夹具生成脚本 `generate-legacy-ordered-list.ts`；6 `RN-26-15` 双词双上下文双节点类少算为 12 项（实为 24 项） | 全部 P1/P2 已在 R15 经 Claude **`PASS`** 复核关闭；Codex R15 新提出的单 MIME 富文本粘贴、`RN-36-01/05` 文本递增断言与 `RN-04`/`RN-46` 回退一致性见下表「R15 条目」 |
| CD（RN-07、42、08、44、43、06、37） | Codex `FAIL`（0 P0 / 5 P1 / 2 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 5 P2） | 1 `RN-07` 恢复查询未核对账本 `created_at` 等于本迁移 journal `when`；2 `RN-07` 重跑分支未显式绑定 `DATABASE_URL="${RN_TARGET_PG_URL:?}"`；3 `RN-43` 二次查表四列匹配在同毫秒并发重建下可能将旧行错配到新块 B；4 `RN-43-01` 两项旧键自有属性断言合算为 1 项；5 `RN-37-01/03/12` 漏验 `contextSummary: null` + 非空 `targetBlockSummary` 旧引用的可见非空链接与点击跳转 | `RN-07` 恢复查询与 `RN-43-01` 已在 R15 复核关闭；R15 新提出的 `listDocBacklinks` 块引用副本 `WeakMap` 传播、`RN-43-18` `Reflect.ownKeys`、`RN-43-20` 单次 SQL 断言与 `RN-37` 链接内摘要断言见下表「R15 条目」 |
| CE（RN-23、24 与收尾） | Codex `FAIL`（1 P0 / 4 P1 / 1 P2）；Claude `FAIL`（0 P0 / 3 P1 / 5 P2） | **P0：** 同 S（`RN-23-01` A 门依赖尚未创建的 `M`）。P1：1 原 `M` 已推后按原步骤重生成纯版本面 `M` 违反 C② 版本差异核对；2 候选环境检查拒绝已入库 `.env.test.example`；3 `RN-24-05` 要求评审前勾选含自身 ER-05 `PASS` 的完成判据；4 `RN-23` 按独立谓词复算超 `12` 上限；5 全量 Vitest 封闭枚举漏 `contact.live.q3` 与 `mega2/live.contract`；6 megaui 侧缺 `R 父提交 == 审计终点` 对称核对；7 `RN-24` 推送后次工作日登记与等 `quality` 结束再推冲突 | R14 P0 与全部 7 条 P1 均在 R15 经 Claude **`PASS`** 复核关闭；Codex R15 新提出的 `RN-46-01/02/04`、`RN-23` 步骤 1/2 重跑 `RN-23-01` 及 `RN-03`/`RN-46` 完整聚合复核、`RN-24-05` 机械核对与末端补齐 RN-24 证据行见下表「R15 条目」 |

**R15 条目（Codex 与 Claude 并行 6 范围全量只读评审，2026-11-28；0 条 P0；Claude `CA`/`CB`/`CC`/`CE` 四个范围 `PASS`）：**

| 范围 | 评审方结论 | P1 条目摘要 | 处置与 R16 复核结论 |
|---|---|---|---|
| S（计划结构） | Codex `FAIL`（0 P0 / 7 P1 / 1 P2）；Claude `FAIL`（0 P0 / 1 P1 / 7 P2） | 1 `ADR-RN-09` 与 `RN-43` 未处理 `listDocBacklinks` 块引用 `{ ...row }` 副本切断 `WeakMap` 绑定；2 两仓 `.env*` 检查 `-maxdepth 3` 漏掉深层忽略文件；3 完成契约写错 `SMOKE_AUTH=1`（误作 `RUN_AUTH_SMOKE`）且 `rg skipIf` 命中 29 处不能直接复算 4 项；4 `RN-24-05` 人工逐项核对 14 项超 `12` 门上限；5 `RN-04 → RN-46` 依赖与「其后的卡不消费 RN-04」及通用逆序回退规则冲突；6 `RN-23` 聚合守卫漏复核 `RN-46` 10 项人工核对；7 `DEP-07` 使用模板未定义的 `direction=coordination` | 全部 R15 P1/P2 已在 R16 经 Claude **`PASS`** 复核关闭；Codex R16 新提出的 `live.contract.test.ts` 探活口径、`DEP-07` 与 `RN-01` 先行修复分支、`RN-37` 可访问名称拆计及 `RN-24-05` `PYTHONOPTIMIZE=1` 假阳性见下表「R16 条目」 |
| CA（RN-01、45、25、02、33） | Codex `FAIL`（0 P0 / 6 P1 / 1 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 1 `RN-45-01` 未把资源占用的「仅同名（无标签）」与「仅标签匹配」拆成独立场景；2 `RN-45-02` 未拦截 Docker 短选项 `-c`；3 `RN-45-04` 未限定 `-f`/`--file` 解析后有序列表恰为 `["-"]`；4 `RN-45-04/06/08` 凭据审计只记录 5 个桩，漏掉脚本可能调用的其它外部命令；5 `RN-45-08` ④ 把清理后清单查询失败与筛选失败合为一个场景；6 `RN-33-12` 仅等含独有文字的保存响应可能命中闭合 `~` 前的防抖纯文本保存 | 全部 R15 P1/P2 已在 R16 经 Claude **`PASS`** 复核关闭；Codex R16 新提出的 `RN-01` 先行修复分支与 `RN-45` `trust`/回环绑定/绝对路径命令静态检查/3 端口归属见下表「R16 条目」 |
| CB（RN-03、40、34、35） | Codex `FAIL`（0 P0 / 4 P1 / 1 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 4 P2） | 1 `RN-03`/`RN-34` 漏记移除查询后合并形成 `((12位块ID))` 触发 `BlockReferenceSyntaxPlugin` 的边界；2 `RN-34-11` 未要求先创建普通正文再 `saveDoc` 可能放过漏写；3 `RN-35-12` 的 `comment`/`chat` 退格夹具未置于 TODO 父块状态宏后无法检出缺失 `document` 门控；4 `RN-34-14`（2→4）与 `RN-35-07`（4→8）谓词少计 | 全部 R15 P1/P2 已在 R16 经 Claude **`PASS`** 复核关闭；Codex R16 新提出的旧式表格外层块嵌套、阅读视图行内 `<code>` 对照、`TabNode` 与 `RN-34-16` 拆计见下表「R16 条目」 |
| CC（RN-26、36、04、05、41） | Codex `FAIL`（0 P0 / 4 P1 / 1 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 5 P2） | 1 `RN-26-06/08/09` 同时提供 HTML 与 Lexical 载荷，未分别验收 HTML-only 与 Lexical-only；2 `RN-36-01/05` 负例未按块 ID 校验触发串与查询词确实进入代码块；3 `RN-04` 恢复说明与新增 `RN-46` 依赖冲突；4 `RN-26-06/08/09` 消费事件与正文不变合算 1 项导致少计 | 全部 R15 P1/P2 已在 R16 复核关闭；R16 新提出的 `event.defaultPrevented`、跨节点自动链接正例、`RN-04-04` 先建普通文档、`RN-05-06` 双组夹具及 Claude `RN-41-04` 经 `MegaContentEditor` 接线见下表「R16 条目」 |
| CD（RN-07、42、08、44、43、06、37） | Codex `FAIL`（0 P0 / 5 P1 / 2 P2）；Claude `FAIL`（0 P0 / 1 P1 / 4 P2） | 1 `RN-43` `listDocBacklinks` 块引用 `{ ...row }` 副本丢失 `WeakMap` 身份；2 `RN-43-20` 未断言默认 `listByTarget` 仅读一次 `mega_content_links` 且含 `source_block_id`；3 `RN-43-18` `Object.keys` 漏检 Symbol 与其它不可枚举属性；4 `RN-37-01/12` 仅非空 `targetBlockSummary` 未断言该摘要位于链接内；5 `RN-37-01/12` 可见性与名称非空合算少计 2 项 | 全部 R15 P1/P2 已在 R16 经 Claude **`PASS`** 复核关闭；Codex R16 新提出的 `RN-07-09` 三列查询、`RN-43-20` 完整 `listDocBacklinks` 恰 2 次 SQL 与 `RN-37` 双摘要及可访问名称拆计见下表「R16 条目」 |
| CE（RN-23、24 与收尾） | Codex `FAIL`（0 P0 / 9 P1 / 1 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 8 P2） | 1 `RN-46-01/02` 允许「先迁移再停旧写」通过；2 `RN-23` 候选检查受限于 `-maxdepth 3`；3 `RN-23` 全量 Vitest `RUN_AUTH_SMOKE` 写错且 `rg skipIf` 含 25 个必跑套件；4 `RN-23` 步骤 1/2 父提交漂移漏重跑 `RN-23-01`；5 聚合守卫漏复核 `RN-03` 人工门与 `RN-46` 语义门；6 `RN-24` 末端同步未放行补齐 RN-24 证据行 `review`/`Verification`；7 完成判据总则误写「RN-24 及修复提交」；8 `RN-46-04` 合并三项且 `RN-24-05` 人工核对 14 项超限；9 `RN-46` 依赖 `RN-04` 与回退规则冲突 | 全部 R15 P1/P2 已在 R16 经 Claude **`PASS`** 复核关闭；Codex R16 新提出的 `RN-24-05` `PYTHONOPTIMIZE=1`、`cancelled` 无法重跑终态、`live.contract` 探活、`RN-46`/`RN-23-01` 计数、`RN-01` 先行修复与 `RN-24` 模板第 295 行 C①/③/④ 见下表「R16 条目」 |

**R16 条目（Codex 与 Claude 并行 6 范围全量只读评审，2026-11-28；0 条 P0；Claude `S`/`CA`/`CB`/`CD`/`CE` 五个范围 `PASS`）：**

| 范围 | 评审方结论 | P1 条目摘要 | 处置（待 R17 复核） |
|---|---|---|---|
| S（计划结构） | Codex `FAIL`（0 P0 / 4 P1 / 1 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 7 P2） | 1 完成契约按 `127.0.0.1:19180` 监听判定 `live.contract.test.ts`，未对齐源码 `MEGA2_LIVE_BASE_URL` 与 2 秒 `/api/openapi.json` HTTP 2xx 探活；2 `DEP-07` 与对方 `DEP-ADM-04` 冲突且缺 `RN-01` 已先行修复入口；3 `RN-37-01/12` 链接文本与可访问名称合算少计 2 项；4 `RN-24-05` 使用 Python `assert` 在 `PYTHONOPTIMIZE=1` 下假阳性通过且未拒绝前置项误带 `[末端补记]` | 全部 P1/P2 已修订：完成契约与 `DC-06` 改按实际 `liveBaseUrl` 与 2 秒 `/api/openapi.json` HTTP 2xx 探活核销；因独立提交 `2e2100716e12` 已实际先行修复 `document-page-features.md:33` 断链，直接作废原 `RN-01` 并关闭 `DEP-07`（由 `RN-45` 接任链首，全计划 23 张活动卡）；`RN-37` 拆计链接文本与可访问名称（`51/8@EX-14`）；`RN-24-05` 改用 `sys.exit` 精确比对 `(编号, 勾选态, 末端标记)` 有序三元组；统一 `REL-01` 跨计划排他期术语、修正 `../mega2/.libraignore:32-35` 与 `TEST-CATALOG.md:51-74/:75-76`、补 `DEP-08` 开工核对、`cancelled` 重跑前确认无在跑 `quality` 及 `[适配]` 取代 v2.6 第 48 行映射 |
| CA（RN-01、45、25、02、33） | Codex `FAIL`（0 P0 / 4 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 5 P2） | 1 `RN-01-03` 在第三方先行修复场景下 diff 必为空；2 `RN-45-04/05/06` 未核对 `up` 实收配置含 `POSTGRES_HOST_AUTH_METHOD=trust` 与全 `127.0.0.1` 端口映射；3 `RN-45-04/06/08` 封闭 `PATH` 无法拦绝对路径如 `/usr/bin/true`；4 `RN-45-05` 仅 1 场景验固定端口归属，未对 `19180`/`17001`/`17002` 逐一验证 | 全部 P1/P2 已修订：独立提交 `2e2100716e12` 已先行修复 `document-page-features.md:33` 断链（`check-docs-links.sh` 退出码 0），作废原 `RN-01` 并由 `RN-45` 接任链首（R17 起 CA 为 `RN-45、25、02、33`）；`RN-45-01`（23 场景 92 项）与 `RN-45-04`（20 项）核对 `up` stdin 的 `trust` 与全 `127.0.0.1` 映射并补零绝对/相对路径外部命令静态检查及 `/usr/bin/true` 负向自证；`RN-45-05` 将三端口归属拆为 3 独立场景并全 12 场景逐一断言非零/零 `pnpm`/清理（36 项，`246/8@EX-19`）；补宿主解析器与 Compose v2 前置、`RN-25` 旧拆分落于 `block-structure.tsx` 内部与 `RN-02-11` 显式初始 ID |
| CB（RN-03、40、34、35） | Codex `FAIL`（0 P0 / 4 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 5 P2） | 1 `RN-03-07`/`RN-34-06` 旧式表格夹具未要求置于外层 `mega-block` 内，可能放过漏查表格边界的实现；2 `RN-40-08/09` 阅读视图缺少行内 `<code>` 正负对照；3 `RN-35-04` Shift+Tab 未覆盖 Lexical 独立 `TabNode`；4 `RN-34-16` 字符落点与聚焦可见性合算少计 2 项 | 全部 P1/P2 已修订：`RN-03-07`/`RN-34-06` 固定「外层 `mega-block` → `mega-table-block` → 单元格」夹具；`RN-40-08` 增补阅读视图折叠保留父行行内 `<code>` 与无子块不渲染折叠按钮对照（`53/8@EX-05`）；`RN-35-04` 增补独立 `TabNode` 夹具（`65/8@EX-07`）并统一 `:36-52/:101-121` 与 E2E 既有用例；`RN-34-16` 拆计后继落点与聚焦可见性（12 项，`61/8@EX-06`）并补侧栏 `page.tsx:386` 与 `RN-34` 归一化顺序、`RN-03` `:62` |
| CC（RN-26、36、04、05、41） | Codex `FAIL`（0 P0 / 4 P1 / 1 P2）；Claude `FAIL`（0 P0 / 1 P1 / 4 P2） | 1 `RN-26-06/08/09` 未区分命令返回 `true` 与原生 `event.defaultPrevented`；2 `RN-26-10/11` 缺跨非代码富文本节点的自动链接正例；3 `RN-04-04` 未要求先用不同普通正文建档再 `saveDoc`；4 `RN-05-06` 同一组块 Alt+↑ 后次序冲突致插表/删表序号断言失真；5（Claude）`RN-41-04` 裸挂 `BlockStructurePlugin` 未覆盖 `editor.tsx` 按 `document` preset 接线 | 全部 P1/P2 已修订：`RN-26-06/08/09` 改用 `cancelable: true` `ClipboardEvent` 分别断言命令返回 `true`、`defaultPrevented` 与正文不变，`RN-26-11` 增补普通 `https://` + 粗体 `example.com` 跨节点自动链接正例（`106/8@EX-08`），修正第 1311 行「RN-04」主语并明确行首前缀保留格式位为共享改进、门控用内部 context；`RN-36-05` 注明经保存请求 JSON 按序列化 `blockId` 核对；`RN-04-04` 先建普通文档再 `saveDoc`；`RN-05-06` 改为同页两组互异块 ID 夹具；`RN-41-04` 迁入 `editor.test.tsx` 实际挂载 `<MegaContentEditor preset="document" />` 并明确内部 context 门控零新公开 props 及 `RN-41-07` decorator 基线核实 |
| CD（RN-07、42、08、44、43、06、37） | Codex `FAIL`（0 P0 / 4 P1 / 1 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 5 P2） | 1 `RN-07-07/09` 恢复用例未核对账本 `created_at=<W>` 与手册三列查询；2 `RN-43-12/20` 未在非空完整 `listDocBacklinks` 请求上验收「全程不再查链接表」；3 `RN-37-01/12` 双摘要与仅来源摘要条目未断言摘要位于 `linked-ref-item-link` 内部；4 `RN-37-01/12` 链接文本与可访问名称合算少计 2 项 | 全部 P1/P2 已修订：`RN-07-09` 在独立恢复库直跑三列查询断言 `text/YES/true\|1\|1`（`26/8@EX-10`）并对齐停写用户影响与回退前提；`RN-43-20` 增补 1 目标块非空完整 `listDocBacklinks` 恰 2 次 `mega_content_links` SQL 断言并明禁全局 `getDb()`（`62/8@EX-13`）；`RN-06` 明确 `RN-44` 交付顺序关系；`RN-37-01/12` 补双摘要与仅来源摘要位于 `linked-ref-item-link` 内断言并独立拆计链接文本与可访问名称（`51/8@EX-14`），符号锚定 `DocLinkedRefItem` 并补全双摘要为空兜底规则 |
| CE（RN-23、24 与收尾） | Codex `FAIL`（0 P0 / 6 P1 / 1 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 6 P2） | 1 `RN-24-05` `assert` 在 `PYTHONOPTIMIZE=1` 下假阳性且未拒绝前置项误加 `[末端补记]`；2 `RN-24` 原运行 `cancelled` 且无法重跑转 ④ 后无合法终态；3 `RN-23`/`DC-06` `live.contract.test.ts` 探活口径与源码不符；4 `RN-46-05/09` 合并谓词且 `RN-23-01` 重复 13 项人工核对超 `release` VER 12 上限；5 `RN-23` 无法验收 `DEP-07` 先行等价修复；6 `RN-24` 遗漏模板第 295 行 ER-05 `PASS` 之后的 C③/C④ | 全部 P1/P2 已修订：`RN-24-05` 改显式 `sys.exit` 精确比对 `(编号, 勾选态, 末端标记)`；`RN-24` 分支 ④ 与「完成判据」接纳「原运行 `cancelled` 且无法重跑」终态链；`RN-23`/`DC-06` 对齐实际 `liveBaseUrl` 与 2 秒 `/api/openapi.json` 探活；`RN-46` 拆分为 `RN-46-01..19`（`19/20`，含 `RN-46-19` 零相对链接校验）；`RN-23-01` 改为 3 条自动化/机械命令门（Vitest 聚合 + 单次 6 spec E2E + `check-docs-links.sh`/`RN-03`/`RN-46` 机械防漂移，原 `RN-01` 已因 `2e2100716e12` 作废，零手工重复核对，`RN-23` `AC=11/12; VER=11/12`）；`RN-24`「收口步骤」严格按模板第 295 行在 ER-05 `PASS` 后、提交前对同一冻结候选执行 C①（只读核对 mega2 M 版本面）→ C③ → C④；同步风险登记三步顺序、`mono-engine-deploy.yml:2-13`、`../mega2/docs/plan/plan-template.md:428` 与回退引用 |

**R17 条目：**

| 范围 | 评审方结论 | P1 条目摘要 | 处置（待 R18 复核） |
|---|---|---|---|
| S（计划结构） | Codex `FAIL`（0 P0 / 1 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 4 P2） | 1 完成契约 `live.contract.test.ts` 探活命令缺少 shell 变量 `liveBaseUrl` 初始化赋值 | 全部 P1/P2 已修订：在完成契约、`RN-23-01`、发布步骤第 3 步与 `DC-06` 给出按 `live.contract.test.ts:12` 去首尾空白与默认值口径的 `liveBaseUrl` shell 赋值与 `curl -sSL` 重定向探活；「依赖登记表」补 `DEP-06` 独立行；细化 `docker.yml` job 起始行；`RN-24` 分支 ① 补排队超限转 ③/④ 及连续超 2 工作日升级用户出口 |
| CA（RN-45、25、02、33） | Codex `FAIL`（0 P0 / 1 P1 / 0 P2）；Claude `TIMEOUT`（750s） | 1 `RN-45-01`/`RN-45-04` 端口回环检查仅覆盖 `postgres`，未覆盖 `redis`/`rustfs`/`mega2`/`megaui-collab`/`website-next` 等其它启用服务 | 已修订并待 R18 双评审（放宽超时）：`RN-45` Description 与 `RN-45-04` 逐项覆盖 `postgres` 及全部非 `postgres` 启用服务的 `ports` 均显式绑定 `127.0.0.1`（21 项），`RN-45-01` ③a 增补非 `postgres` 启用服务非回环/省略 `host_ip` 负例（24 场景 96 项，`251/8@EX-19`） |
| CB（RN-03、40、34、35） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 无 P0/P1 | 已采纳全部 3 条 P2：`RN-34-10` 补 `nodes-core.ts:31`/`quick-commands.tsx:21`，`RN-34` Out of scope 与风险登记补 TODO/DONE 宏前缀例，`RN-03`/`RN-34` 补 `LexicalAutoLinkExtension.ts` 完整路径 |
| CC（RN-26、36、04、05、41） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 4 P2） | 无 P0/P1 | 已采纳全部 4 条 P2：明确 `RN-26` 行首前缀检查被消费前缀字符所在节点、在「接口兼容」与 `RN-23` 已知项 ⑥ 注明 `C#`+`#Planning` 显示变化、`RN-04` 证据注明合入 `slashMenu.code`、`RN-41-07` ② 改为基线唯一实测结果内联入用例并登记基线 SHA |
| CD（RN-07、42、08、44、43、06、37） | Codex `FAIL`（0 P0 / 2 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 4 P2） | 1 `RN-37-03` 可见文本与可访问名称合算；2 缺少 `sourcePath` 非空且双摘要均为空的标题兜底夹具 | 全部 P1/P2 已修订：`RN-37-03` 拆计 3 条空路径空摘要的可见文本与可访问名称（6 项）并增补 1 条 `sourcePath` 非空双摘要为空夹具（面包屑+文本+可访问名称 3 项，共 9 项，`57/8@EX-14`）；`RN-07-09` 明确独立实例先重放截断与 `22012` 故障注入再恢复并按 `\|` 拼接三列断言 `text/YES/true\|1\|1`；`RN-43` 补不重复计数与 `RN-06` 前标题链接过渡窗口说明 |
| CE（RN-46、23、24 与收尾） | Codex `FAIL`（0 P0 / 1 P1 / 0 P2）；Claude `FAIL`（0 P0 / 2 P1 / 3 P2） | 1（Codex）`RN-46-19` 漏检引用式 Markdown 链接；2（Claude）`RN-46-19` 正则 `(?=\n##+ )` 遇 `###` 子标题提前截断且未拒空节；3（Claude）`RN-23-01` ③ 缺单一可执行命令及截取/读列口径 | 全部 P1/P2 已修订：`RN-46-19` 改按小节标题层级（兼容 `###` 子标题并忽略围栏代码块）唯一非空截取并 6 层 fail-closed 拒绝相对/片段/空行内链接、完整/折叠/快捷引用式链接与引用定义、非 `http(s)://` 自动链接及 HTML 链接；`RN-23-01` ③ 给出与 `RN-46-19` 共用截取与校验规则的单一可执行 `python3 -c` 命令（不以 `&&` 串联、禁用 `assert`，读「实施证据汇总」`RN-03`/`RN-46` 最新 `PASS`+`success` 行「提交 SHA」列并经 `libra show` 防漂移）；风险登记补 `RN-46-08`/`16..18` 引用 |

**R18 条目：**

| 范围 | 评审方结论 | P1 条目摘要 | 处置（待 R19 复核） |
|---|---|---|---|
| S（计划结构） | Codex `FAIL`（0 P0 / 1 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 4 P2） | 1（Codex）`RN-24` 分支 ① 延迟库内登记与 `../mega2/docs/plan/plan-template.md:49` 及本仓 `plan-template.md:39` 强制次工作日入库登记期限冲突 | 全部 P1/P2 已修订：取消模板第 49 行延迟入库适配，改为严格按期于次工作日截止时如期推送 `plan-status.md` 维护提交登记 `queued`/`in_progress`（维持 `remote-pending`、不重启终止链），因 `ci.yml:12-14` `cancel-in-progress` 引发的原运行取消随后于 `main` 空闲后按分支 ③/④ 闭环；修复修订历史第 137 行断表空行、刷新事实基线时间戳、补 `live.contract.test.ts` 报告权威口径、阐明审计表括号注释及链首 `RN-45` 将总表置为 `实施中` |
| CA（RN-45、25、02、33） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 6 P2） | 无 P0/P1 | 保持双评审 `PASS` 原文不变；6 条 Claude P2（注入形态/config `-f`/BuildKit 缓存/`paragraph` 包装分支/看门狗 `sleep` 包装/`website-db-init` 默认镜像名）记为已审阅的非阻断实施备注/残余项（ER-05） |
| CB（RN-03、40、34、35） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 6 P2） | 无 P0/P1 | 保持双评审 `PASS` 原文不变；6 条 Claude P2（落点 `tableSource` 提示/夹具称呼/`afterEach` 还原 mock/空代码块后继/`self + RN-23`/`createDOM` 提示）记为已审阅的非阻断实施备注/残余项（ER-05） |
| CC（RN-26、36、04、05、41） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 8 P2） | 无 P0/P1 | 保持双评审 `PASS` 原文不变；8 条 Claude P2（`RN-04-06` 嵌套约束/桩候选 kind/`RN-25` 传递依赖/ADR-RN-08 措辞/阅读视图路由/`stripMarkdownPrefix` 语义/`RN-41` 聚焦根例外/`C#`+`#Planning` 风险备注）记为已审阅的非阻断实施备注/残余项（ER-05） |
| CD（RN-07、42、08、44、43、06、37） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 5 P2） | 无 P0/P1 | 保持双评审 `PASS` 原文不变；5 条 Claude P2（`getDb` 评审项位置/`RN-37-12` 播种方式/用例名定位/`WeakMap` 推荐措辞/面包屑位于链接外提示）记为已审阅的非阻断实施备注/残余项（ER-05） |
| CE（RN-46、23、24 与收尾） | Codex `FAIL`（0 P0 / 2 P1 / 0 P2）；Claude `FAIL`（0 P0 / 1 P1 / 6 P2） | 1（Codex）HTML 正则 `[^>]*?` 漏检含引号 `>` 属性如 `<img title=">" src="../bad">`；2（Codex）小节终止正则未识别前置 1–3 空格的同级 ATX 标题；3（Claude）`DC-07` 与「兼容与文档收口」6 项无勾选责任人且 `RN-24-05` 未核验 | 全部 P1/P2 已修订：`RN-46-19` 与 `RN-23-01` ③ 统一改用 `html.parser.HTMLParser` 完整解析 HTML 标签属性（`href`/`src`/`srcset`）并按 CommonMark 识别前置 0–3 空格/制表符 ATX 标题与 Setext 标题（保留围栏屏蔽）；`RN-23-01` ③ 固定 `encoding="utf-8"` 且 `h_ref` 排除 `//` 注释并在「证据登记链」固定证据行格式；`RN-24`「收口步骤」③ 与 B 门纳入「兼容与文档收口」6 项勾选及第 5 项两项人工核对，扩展 `RN-24-05` 同步核验该 6 项全为 `[x]`（`RN-24-05` 2 项谓词，`RN-24` `AC=10/12; VER=9/12`）；`RN-46` Description 注明标准 ATX 标题且禁放链接语法示例 |

**R19 条目：**

| 范围 | 评审方结论 | P1 条目摘要 | 处置（待 R20 复核） |
|---|---|---|---|
| S（计划结构） | Codex **`PASS`**（0 P0 / 0 P1 / 1 P2）；Claude `FAIL`（0 P0 / 1 P1 / 3 P2） | 1（Claude，同 Codex S-P2-1）第 101 行「评审结论」与第 404 行「任务卡粒度规则」仍写 RN-24 为 `9/12`，未随 R18 同步为 `10/12` | 已修订并由 `sync_plan_r16.py` 增加机械断言防回归：同步两处为 `10/12`（VER `9/12`）；补 `isolated-pg.ts:71`、`release-gate.mjs:83-100,261-262`、`DEP-ADM-04` 同等修复说明；S-P2-3 表格可读性建议由维护者书面接受为非阻断残余项 |
| CA（RN-45、25、02、33） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 无 P0/P1 | 保持连续两轮双 `PASS` 原文不变；3 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CB（RN-03、40、34、35） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 无 P0/P1 | 保持连续三轮双 `PASS` 原文不变；3 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CC（RN-26、36、04、05、41） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 无 P0/P1 | 保持连续三轮双 `PASS` 原文不变；3 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CD（RN-07、42、08、44、43、06、37） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 无 P0/P1 | 保持连续两轮双 `PASS` 原文不变；3 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CE（RN-46、23、24 与收尾） | Codex `FAIL`（0 P0 / 2 P1 / 0 P2）；Claude `FAIL`（0 P0 / 1 P1 / 7 P2） | 1（Codex）`HTMLParser` 仅查 5 标签漏检 `<video src>`/`<iframe src>` 等且与 Description 口径不统一；2（Codex）自动链接层漏检电子邮件 `<foo@example.com>`；3（Claude）行内链接层 `\[[^\]]*\]\(` 漏检带链接图片、嵌套与转义方括号 | 全部 P1 与全部 7 条 P2 已修订：`RN-46-19` 与 `RN-23-01` ③ 同步改为直接扫描 `\]\(`、取消 HTML 标签白名单检查全部标签的 `href`/`src`/`srcset`/`poster`/`data`/`action`/`formaction`/`cite`/`background`/`xlink:href`、自动链接层补 `@` 拒绝邮箱自动链接、命令内反引号改 `\x60`、Setext 前瞻补有序列表排除并统一 `RN-46` Description 口径；澄清分支 ① `plan-status.md` 登记 `remote-pending`、更新 `release-gate.mjs` 行号、追溯表 RN-24 改 `N/A（仅更新三份共享记账文件）` 及补 R18/R19 P2 具名责任人留痕 |

**R20 条目：**

| 范围 | 评审方结论 | P1 条目摘要 | 处置（待 R21 复核） |
|---|---|---|---|
| S（计划结构） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 无 P0/P1 | 双评审 `PASS`；仅在「证据登记链」分支 ① 同步 `R20-CE-P2-6` 过渡窗口不按维护规则第 4 条回改说明；3 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断备注 |
| CA（RN-45、25、02、33） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 2 P2） | 无 P0/P1 | 保持连续三轮双 `PASS` 原文不变；2 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CB（RN-03、40、34、35） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 无 P0/P1 | 保持连续四轮双 `PASS` 原文不变；3 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CC（RN-26、36、04、05、41） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 无 P0/P1 | 保持连续四轮双 `PASS` 原文不变；3 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CD（RN-07、42、08、44、43、06、37） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 2 P2） | 无 P0/P1 | 保持连续三轮双 `PASS` 原文不变；2 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CE（RN-46、23、24 与收尾） | Codex `FAIL`（0 P0 / 1 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 6 P2） | 1（Codex）`RN-46-19`/`RN-23-01` ③ 未屏蔽 HTML 块，导致 `<div>` 内 `## 假标题` 提前截断并漏检后方相对链接 | 已修订：明文禁止「一期升级与止损说明」包含任何 HTML 块/HTML 标签/HTML 注释与非 `http(s)://` 尖括号语法，命令以 `<(?!https?://[^>\s]+>)` 统一拒绝（`<div>`/`<!--` 位于任何伪标题之前必然触发非零退出），同时封死列表项后缩进伪标题截断、修复中间行空 `##` 终止与惰性列表后 `---` 误截断、收紧 `pick` 推送门否定词排除、并补充 `R20-CE-P2-3`/`P2-6`；`R20-CE-P2-4` 记为非阻断备注 |

**R21 条目：**

| 范围 | 评审方结论 | P1 条目摘要 | 处置（待 R22 复核） |
|---|---|---|---|
| S（计划结构） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 无 P0/P1 | 双评审 `PASS`；顺带落地 3 条 Claude P2（刷新「远端运行的定位」核对日期至 2026-11-28、补充 `mono-engine-deploy.yml:25-27` `cancel-in-progress: true`、在分支 ① 维护提交的 `plan-status.md` RN-24 行备注注明过渡窗口例外）并同步「推送门」与「证据登记链」分列约定 |
| CA（RN-45、25、02、33） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 1 P2） | 无 P0/P1 | 保持连续四轮双 `PASS` 原文不变；1 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CB（RN-03、40、34、35） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 无 P0/P1 | 保持连续五轮双 `PASS` 原文不变；3 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CC（RN-26、36、04、05、41） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 无 P0/P1 | 保持连续五轮双 `PASS` 原文不变；3 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CD（RN-07、42、08、44、43、06、37） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 1 P2） | 无 P0/P1 | 保持连续四轮双 `PASS` 原文不变；1 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CE（RN-46、23、24 与收尾） | Codex `FAIL`（0 P0 / 1 P1 / 0 P2）；Claude `FAIL`（0 P0 / 2 P1 / 2 P2） | 1（Codex & Claude 同源）普通段落紧接列表缩进伪标题与列表续段后 `---` 仍可提前截断并漏检后方链接/HTML；2（Claude）`RN-23-01` ③ `ok_push` 排除 `cancel` 与同 SHA `cancelled` 重跑成功记录冲突 | 全部 P1 与 2 条 P2 已修订：`RN-46-19` 与 `RN-23-01` ③ 改为**仅接受行首无缩进 ATX 标题或文件末尾作为小节终点**（缩进本节标题、缩进 ATX 或 Setext 下划线立即 fail-closed 退出），机械拒绝围栏外缩进标题与水平分隔线/Setext 下划线，收紧标题尾部 `#` 序列须有前置空白，并明示裸 `#数字`/SHA/`@`/裸邮箱由 ER-05 与 `RN-23-06` 复核把关；「推送门」列仅登记最终有效 `run ID`/`attempt`/结论、同 SHA 历史 `cancelled`/`timed_out` 观察写入「其它」列，`ok_push` 对称覆全 GitHub Actions 非成功态 |

**R22 条目：**

| 范围 | 评审方结论 | P1 条目摘要 | 处置（待 R23 复核） |
|---|---|---|---|
| S（计划结构） | Codex **`PASS`**（0 P0 / 0 P1 / 1 P2）；Claude 网络 `ECONNRESET` 未返 | 无 P0/P1 | 同步基线至 `8ca228f1bf8d` 及「推送门」「证据登记链」四列白名单格式约定；Codex `R22-S-P2-1`（RN-42/43 `Granularity` 内嵌反引号展示）由维护者按 ER-05 书面接受为非阻断备注（保持 CD 原文不动）；R23 复审 Claude S |
| CA（RN-45、25、02、33） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude 网络 `ECONNRESET` 未返 | 无 P0/P1 | 保持连续多轮双 `PASS` 原文不变；R23 复审 Claude CA |
| CB（RN-03、40、34、35） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 2 P2） | 无 P0/P1 | 保持连续六轮双 `PASS` 原文不变；2 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CC（RN-26、36、04、05、41） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude 网络 `ECONNRESET` 未返 | 无 P0/P1 | 保持连续多轮双 `PASS` 原文不变；R23 复审 Claude CC |
| CD（RN-07、42、08、44、43、06、37） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 1 P2） | 无 P0/P1 | 保持连续五轮双 `PASS` 原文不变；1 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CE（RN-46、23、24 与收尾） | Codex `FAIL`（0 P0 / 1 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 1（Codex）`RN-23-01` ③ `ok_push` 黑名单未排除 `not`/`no` 且未强制存在 `run ID` 与 `attempt` | 唯一 P1 与 Claude 全部 3 条 P2 已修订：`RN-23-01` ③ 弃用黑名单改为 `re.fullmatch` 全串白名单校验 `任务`/`review 结论`/`提交 SHA`/`推送门` 四列（`推送门` 严格匹配 `run <正整数> / attempt <正整数> / success` [可选平衡反引号与尾部 UTC 时间戳]，同步更新「推送门」「证据登记链」「实施证据汇总」约定）；统一刷新各文件基线至 `8ca228f1bf8d`；移除 `timed_out` 同 SHA 重跑举例并明确「实施证据汇总」导语分列约定 |

**R23 条目：**

| 范围 | 评审方结论 | P1 条目摘要 | 处置（待 R24 复核） |
|---|---|---|---|
| S（计划结构） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 无 P0/P1 | 双评审 `PASS`；同步落地 `R23-S-P2-1`（改章节名引用）与 `R23-S-P2-3`（`plan-status.md` 状态列严格取 `未启动`）及「证据登记链」/「推送门」成对反引号与成对括号格式；`R23-S-P2-2` 记为非阻断备注 |
| CA（RN-45、25、02、33） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 无 P0/P1 | 保持连续多轮双 `PASS` 原文不变；3 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CB（RN-03、40、34、35） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 无 P0/P1 | 保持连续多轮双 `PASS` 原文不变；3 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CC（RN-26、36、04、05、41） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 无 P0/P1 | 保持连续多轮双 `PASS` 原文不变；3 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CD（RN-07、42、08、44、43、06、37） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 无 P0/P1 | 保持连续多轮双 `PASS` 原文不变；3 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CE（RN-46、23、24 与收尾） | Codex `FAIL`（0 P0 / 1 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 1（Codex）`RN-23-01` ③ `pick` 先 `strip("\x60 ")` 致不平衡反引号如 `` `RN-03 `` 通过，且 `（修复\d*）` 与 `[数字]` 口径不严密 | 唯一 P1 与 Claude 全部 3 条 P2 已修订：`RN-23-01` ③ 改为先按任务号召回候选行再对末行校验精确 8 列与成对反引号白名单 `ok_task`（仅接受无反引号或成对单反引号包围的 `RN-xx`、`RN-xx（修复）` 或 `RN-xx（修复<正整数>）`，防损坏末行静默回退旧行），`ok_push` 尾部时间戳兼收成对半角 `(...)` 与成对全角 `（...）`，导语与发布步骤第 1 步明确原地更新补记「提交 SHA」与「推送门」两列 |

**R24 条目：**

| 范围 | 评审方结论 | P1 条目摘要 | 处置（待 R25 复核） |
|---|---|---|---|
| S（计划结构） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude `FAIL`（0 P0 / 1 P1 / 2 P2） | 1（Claude，同 `R24-CE-P1-1`）「证据登记链」规定下一张卡补记 `review 结论`、提交 SHA 与推送门，与「实施证据汇总」导语及 `RN-23` 第 1 步仅写补齐两列冲突 | 已统一三处口径（与 `RN-04` 及 `RN-24` 互洽）：每卡自身提交先建行登记 A/B 与 ER-06 文档门结果（不预填未知的 ER-05 `PASS`），下一张卡（`RN-46` 或其末条修复行由 R）原地更新补齐 `review 结论`、`提交 SHA`、`推送门` 及必要时「其它」列观察；同步落地 S 2 条 P2（单元格竖线须转义为 `\|`、导语补 `RN-46（修复...）` 括注） |
| CA（RN-45、25、02、33） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 4 P2） | 无 P0/P1 | 保持连续多轮双 `PASS` 原文不变；4 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CB（RN-03、40、34、35） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 1 P2） | 无 P0/P1 | 保持连续多轮双 `PASS` 原文不变；1 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CC（RN-26、36、04、05、41） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 2 P2） | 无 P0/P1 | 保持连续多轮双 `PASS` 原文不变；2 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CD（RN-07、42、08、44、43、06、37） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 2 P2） | 无 P0/P1 | 保持连续多轮双 `PASS` 原文不变；2 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CE（RN-46、23、24 与收尾） | Codex `FAIL`（0 P0 / 1 P1 / 0 P2）；Claude `FAIL`（0 P0 / 1 P1 / 2 P2） | 1（Codex）`rows` 以 `not ln.startswith("\| 任务")` 过滤表头会误跳过 `\| 任务 RN-03 \|` 等损坏末行并回退旧行；2（Claude，同 `R24-S-P1-1`）补记列数口径冲突 | 全部 P1 与 2 条 P2 已修订：`RN-23-01` ③ 严格校验并仅跳过 GFM 表头首行与第 2 行分隔行，对 `tlines[2:]` 全部数据行无一跳过（含缺尾 `\|` 损坏行）；统一三处补记口径（本卡写 A/B 与 ER-06，下一卡/R 原地补齐 `review 结论`、`提交 SHA`、`推送门` 及必要时「其它」列）；`h_ref` 收窄为带引号 `"Home"`/`'Home'` 行并推荐登记完整 40 位 SHA |

**R25 条目：**

| 范围 | 评审方结论 | P1 条目摘要 | 处置（待 R26 复核） |
|---|---|---|---|
| S（计划结构） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 2 P2） | 无 P0/P1 | 双评审 `PASS`；2 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断备注 |
| CA（RN-45、25、02、33） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 2 P2） | 无 P0/P1 | 保持连续多轮双 `PASS` 原文不变；2 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CB（RN-03、40、34、35） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 无 P0/P1 | 保持连续多轮双 `PASS` 原文不变；3 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CC（RN-26、36、04、05、41） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 2 P2） | 无 P0/P1 | 保持连续多轮双 `PASS` 原文不变；2 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CD（RN-07、42、08、44、43、06、37） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 1 P2） | 无 P0/P1 | 保持连续多轮双 `PASS` 原文不变；1 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CE（RN-46、23、24 与收尾） | Codex `FAIL`（0 P0 / 1 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 5 P2） | 1（Codex）`RN-23-01` ③ 先用 `ln.strip().startswith("\|")` 过滤 `tlines`，若损坏末行缺行首 `\|`（如 `RN-03 \| ...`）会被跳过并回退旧行 | 唯一 P1 与 Claude CE 适用 P2 已修订：改为唯一定位 8 列表头首行与第 2 行 8 列分隔行后，对表头之后直至「Review log」前的全部非尾空行逐行全量校验（任何空行断表、缺行首/行尾 `\|` 或列数不等于 8 均直接以 `BAD_EV_ROW`/`BAD_EV_COLS` 失败退出）；`check-docs-links.sh` 加 `capture_output=True`、`Keep this task` 改为 `b_ref[0] not in b_cur`、注明 `RN-03` 依 `:591` 字面量 `"Home"` 惯例；`R25-CE-P2-5` 记为非阻断可读性备注 |

**R26 条目（最终 12/12 `PASS` 轮次）：**

| 范围 | 评审方结论 | P0/P1 条目 | ER-05 最终处置 |
|---|---|---|---|
| S（计划结构） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 无 P0/P1 | 双评审 **`PASS`**；`R26-S-P2-2` 已于入库 `README.md` 行补齐 `DEP-03/05/08` 与 `DEP-04 待认领`；`R26-S-P2-1`（`session.ts:49` 开工刷新锚点）与 `R26-S-P2-3`（措辞建议）由维护者按 ER-05 书面接受为非阻断备注 |
| CA（RN-45、25、02、33） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 无 P0/P1 | 双评审 **`PASS`**；3 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CB（RN-03、40、34、35） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 0 P2） | 无 P0/P1 | 双评审 **`PASS`**（零 P0 / 零 P1 / 零 P2） |
| CC（RN-26、36、04、05、41） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 无 P0/P1 | 双评审 **`PASS`**；3 条 Claude P2 由本计划维护者按 ER-05 书面接受为非阻断实施备注 |
| CD（RN-07、42、08、44、43、06、37） | Codex **`PASS`**（0 P0 / 0 P1 / 0 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 0 P2） | 无 P0/P1 | 双评审 **`PASS`**（零 P0 / 零 P1 / 零 P2） |
| CE（RN-46、23、24 与收尾） | Codex **`PASS`**（0 P0 / 0 P1 / 1 P2）；Claude **`PASS`**（0 P0 / 0 P1 / 3 P2） | 无 P0/P1 | 双评审 **`PASS`**；Codex `R26-CE-P2-1`（测试矩阵导语措辞）与 Claude `R26-CE-P2-1..3`（证据表表后不附非表格文本、证据行按时间顺序追加、`RN-03` 实施备注用字面量 `"Home"`）由维护者按 ER-05 书面接受为实施备注 |

## 非目标与延后项

| ID | 延后内容 | 原因 | 重启条件 | 承接位置 |
|---|---|---|---|---|
| DEFER-RN-01 | 查询与动态视图 | 需要查询语言与索引设计 | 用户提出 | 新计划 |
| DEFER-RN-02 | 属性与属性表 | 与查询一起设计 | 同 DEFER-RN-01 | 新计划 |
| DEFER-RN-03 | 模板 | 依赖块复制与变量设计 | 同 DEFER-RN-01 | 新计划 |
| DEFER-RN-04 | 别名与命名空间页面 | 涉及标题解析规则 | 用户提出 | 新计划 |
| DEFER-RN-05 | 可编辑嵌入、多项侧栏、Shift+点击在侧栏打开 | 需要同页多个协作编辑面 | 用户提出 | 新计划 |
| DEFER-RN-06 | 使用者在页面上筛选反向链接，以及原地编辑反向链接（服务端的来源资格过滤由本期的 RN-44 负责，不在此列） | 依赖可编辑嵌入 | DEFER-RN-05 立项 | 新计划 |
| DEFER-RN-07 | 把未链接提及一键转成链接 | 需要改写另一篇文档的正文 | DEFER-RN-25 给出结论后 | 新计划 |
| DEFER-RN-08 | 回填升级前保存的链接行的来源块 | 能归属到带块 ID 的包含块的文档引用，会在来源文档下一次带正文的保存或旧格式正文的惰性升级后补齐；没有包含块的引用与非文档来源的链接行该列一直为 NULL | 用户反馈旧链接无法定位 | 新计划或前向迁移 |
| DEFER-RN-09 | 多日连续流、日期选择器、自然语言日期 | 依赖每日页 | DEFER-RN-23 落地后 | 新计划 |
| DEFER-RN-10 | 把已有块转换为代码块、行首三个反引号、语言选择、编辑态代码高亮 | 转换需要先定义子块与块 ID 的处理 | 用户提出 | 新计划 |
| DEFER-RN-11 | 永久清除与回收站自动过期 | 需要数据保留策略 | DEFER-RN-15 立项时 | 新计划 |
| DEFER-RN-12 | Roam JSON / EDN、批量与附件的导入导出、PDF 导出 | 依赖 Markdown 导入导出 | DEFER-RN-22 落地后 | 新计划 |
| DEFER-RN-13 | 图谱交互、看板、公式、Mermaid、媒体嵌入、扩展机制、间隔重复 | P2 | 用户提出 | 新计划 |
| DEFER-RN-14 | 折叠、聚焦、TODO 切换的键盘快捷键；块级评论、回应与块级版本 | P1 | 用户提出 | 新计划 |
| DEFER-RN-15 | 回收站与恢复 | 列表分页、标题冲突与恢复后的协作房间尚未设计 | DEFER-RN-21 落地后 | 新计划 |
| DEFER-RN-16 | 弃用并删除公开导出 `$insertNestedMegaListItem` | 删除公开导出需要弃用窗口 | 下一次允许不兼容变更的版本 | 新计划 |
| DEFER-RN-17 | 入向 Unlinked References 的实现 | 依赖方案验证 | DEFER-RN-25 给出 go 结论 | 新计划 |
| DEFER-RN-18 | 选中块的批量缩进、提升与移动 | 并发移动的收敛方式未知 | DEFER-RN-26 给出 go 结论 | 新计划 |
| DEFER-RN-19 | 块拖拽排序 | 同上 | 同上 | 新计划 |
| DEFER-RN-20 | `?v=` 快照没有正文时，阅读视图不再回落到当前正文 | 既有显示行为 | 用户提出 | 新计划 |
| DEFER-RN-21 | 文档删除（入口、删除前排空保存、已删除文档的协作终止、被删目标的引用显示） | R2 指出联调栈的协作鉴权不读取文档状态、标题索引的加载成本与失败处理等问题尚未解决 | 用户决定启动第二期 | 新计划（DEP-04，待认领）（原 RN-10、RN-27、RN-28、RN-39 与 R2 的 C4 条目作为输入） |
| DEFER-RN-22 | Markdown 导出与导入 | R2 指出各类节点的导出形态与有损规则、导入后的再转换、结果未知时的对账尚未定义 | 同上 | 新计划（DEP-04，待认领）（原 RN-12..RN-15、RN-29 与 R2 的 C5 条目作为输入） |
| DEFER-RN-23 | 每日页（路由与入口、日期导航、`/` 日期引用） | R2 指出「上下文变化时不写入」的保证过强，需重新表述并验证 | 同上 | 新计划（DEP-04，待认领）（原 RN-16..RN-18） |
| DEFER-RN-24 | 块选择、被选块的删除与复制 | R2 指出协作判据与可见范围需要真实协作环境的验证设计 | 同上 | 新计划（DEP-04，待认领）（原 RN-19、RN-31） |
| DEFER-RN-25 | 入向未链接提及的方案验证 | 现有索引不足以正确、有界地匹配 | 同上 | 新计划（DEP-04，待认领）（原 RN-09） |
| DEFER-RN-26 | 并发移动同一块的收敛方案验证 | Codex R1 实测两端都出现重复块 ID | 同上 | 新计划（DEP-04，待认领）（原 RN-21） |
| DEFER-RN-27 | 协作模式与侧栏镜像中行内格式转换与块拆分的撤销粒度 | 需要真实协作环境的验证设计 | 与 DEFER-RN-24 一并 | 新计划 |
| DEFER-RN-28 | 嵌入内容与只读侧栏中，被裁剪出来单独显示的块自身的序号（现按裁剪后的子树计算，被嵌入的第二项显示为 1） | 嵌入的正文裁剪在服务端完成，需要把原位置的序号随裁剪结果一起传递 | 用户提出 | 新计划 |
| DEFER-RN-29 | 文档编辑器的格式工具栏与高亮快捷键 | 一期只实现 Roam 行内标记输入（RN-02） | 用户提出 | 新计划 |
| DEFER-RN-30 | 粗体加斜体以外的多重行内格式叠加显示样式（如行内代码加高亮；格式位本身已在一期保存，见 RN-33） | 一期只保证五种单格式及粗斜叠加显示 | 用户提出 | 新计划 |
| DEFER-RN-31 | 行首 `---` 自动转换为分割线 | 一期只提供 `/` 菜单分割线入口（RN-34） | 用户提出 | 新计划 |
| DEFER-RN-32 | 向代码块粘贴图片文件（异步上传） | 代码块仅保留纯文本粘贴（RN-26），图片文件上传需单独定义代码块内交互 | 用户提出 | 新计划 |

## 完成判据

计划只有在以下 14 项带稳定编号的条件（`DC-01..DC-14`）全部满足后才能标记完成。本节显式区分为两类：① **9 项非 `[末端补记]` 项**（`DC-01,02,03,06,07,08,10,11,13`，在 RN-24 A 门开始前均已客观达成，由 RN-24 评审前冻结的候选提交逐项勾选，并由 `RN-24-05` 单一可执行只读命令核验完整映射）；② **5 项 `[末端补记]` 项**（`DC-04,05,09,12,14`，涉及 RN-24 自身的 Verification、ER-05 `PASS`、C①/③/④ 核对、`done/complete` 终态、推送后远端 `quality` 证据以及总表/索引终态，在 RN-24 候选中全部保持未勾选，推送后按「证据登记链」四分支观察，待满足两条合法终态证据链之一——**原 RN-24 SHA 的 `quality` 实际 `success`**，或**完整保留原 RN-24 SHA 失败 / 确认未触发 / 原运行 `cancelled` 且无法重跑的观察记录（后者含原 `run ID`、`attempt` 及无法重跑依据）且具名前滚修复提交的 `quality` 实际 `success`**——后，由下一次 `docs/plan/plan-status.md` 例行同步依据实绩更新 `docs/plan/plan-status.md`、`docs/plan/README.md`，并在本计划正文中仅更新 RN-24 的 `Lifecycle / Acceptance`、「实施证据汇总」RN-24 行的完整实绩字段及下表 5 项 `[末端补记]` 勾选，该例行同步提交不再触发新的补记）：

- [ ] **DC-01** DEP-02（Codex 与 Claude 全范围评审 `PASS` 并单独入库）、DEP-03（mega2 模板 v2.6 入库且 SHA-256 相符）与 DEP-05（取得并登记三项可核验凭据之一）均已解除，并登记了证据。
- [ ] **DC-02** 所有任务卡满足 `G-*`：无 L / XL 卡、无碎片卡；按 G-03 独立可失败谓词计数超过上限的卡都有白名单内已登记的 `EX-*`（EX-01..EX-19，全部含用户具名批准凭据）；实现写集冲突均已由依赖边消解；「任务卡粒度审计表」与各卡的 `Granularity`、waiver 表及 `docs/plan/plan-status.md` 一致。
- [ ] **DC-03** REL-01 登记了用户指示的原话与日期、完整成员、唯一末尾发布点，且只发生了一次 patch 发布。需要第二个版本时 REL-01 记为 `blocked`，本项不成立，计划不得标记完成，直到取得用户新的决定并完成规范性修订。
- [ ] **DC-04** **`[末端补记]`** 所有非延后任务（全部 23 张活动卡，含 RN-24 自身）的 acceptance criteria 已满足，且 `Lifecycle=done`、`Acceptance=complete`，状态带 UTC 时钟时间。
- [ ] **DC-05** **`[末端补记]`** 所有任务（全部 23 张活动卡，含 RN-24 自身 A 门）的 Verification 命令或人工核对已运行并登记结果；必需用例没有被跳过。
- [ ] **DC-06** 计划完成门：在 RN-23 实际提交并打 tag 的 megaui 提交 R（同级 `../mega2` 检出确切提交 M，两仓均满足「候选一致性」全深度目录剪枝环境文件核对）上，`pnpm turbo run typecheck`、`pnpm turbo run lint`、`CI=true DATABASE_URL="$RN_PG_URL" pnpm vitest run`（按「执行检查必备需求」的「完成契约」路径白名单，仅允许确切 4 个受控 opt-in/live-probe 套件——`smoke-login.test.ts` [`SMOKE_AUTH=1`]、`contact.live.q2.test.ts`、`contact.live.q3.test.ts`、`mega2/live.contract.test.ts` [在同 shell 按源码去空白与默认值规则初始化 `liveBaseUrl` 并执行 2 秒 `-L` 重定向 `/api/openapi.json` HTTP 探活，按 2xx 与否核销运行或跳过]——按实际 Vitest 报告逐路径核销跳过计数与原因，白名单外含全部 20 张代码/迁移卡必需用例严格零跳过）、`pnpm turbo run build` 全绿，且 A 门候选树聚合守卫（`RN-23-01` 三条自动化/机械命令）与 C 阶段确切 R/M 打 tag 前聚合复验（`发布步骤` 第 3 步）均通过；mega2 被打 tag 的提交 M 通过其 `AGENTS.md` 规定的本地检查（证据来源：RN-23 C 门本地完成契约输出与 RN-24 登记的 R `ci.yml` / `quality` 及 M `repository-gates.yml` / `linux` 运行记录）。
- [ ] **DC-07** 「兼容与文档收口」各项已勾选。
- [ ] **DC-08** RN-07 的迁移已验证前滚、重跑与中断恢复；其余卡的 `Rollback mode` 已验证或登记不可验证的原因。
- [ ] **DC-09** **`[末端补记]`** 全部 23 张活动卡（含 RN-24 自身）的代码 / 记账 ER-05 review 最终结论均为 `PASS`，P0 / P1 全部关闭。
- [ ] **DC-10** 两仓的 GitHub Release 已用评审过的五段式人工发布说明发布。
- [ ] **DC-11** 两仓版本 tag 的 `docker.yml` 各 job 均实际 `success`；mega2 `mono-engine-deploy.yml` / `build-and-push` 已满足三条合法路径之一（M 实际 `success`、两仓 `release-gate` 成功后按 ER-10 具名前滚修复并复核成功、或取得具名批准的 D 延期 `EX-*` + `DEFER-*` 并登记）。
- [ ] **DC-12** **`[末端补记]`** 本计划未新建证据文件或证据文件夹；验收摘要、计数、提交 SHA、run ID、`attempt` 与门结果都写在「实施证据汇总」内，RN-24 自身的完整实绩（含评审前冻结提交的 A/B 门 Verification 摘要、ER-05 `PASS` 结论、ER-05 之后对同一冻结候选执行的模板第 295 行 C①/③/④ 核对记录、以及推送后按「证据登记链」四分支核验的 `quality` 结果）已由 `docs/plan/plan-status.md` 例行同步补记到 `plan-status.md`、`README.md` 与本计划正文 RN-24 终态字段。
- [ ] **DC-13** 「修订历史」已记录成稿后的全部规范性变更，新行带 UTC 时钟时间。
- [ ] **DC-14** **`[末端补记]`** `docs/plan/plan-status.md`（计划一览与 23 张活动卡状态行）与 `docs/plan/README.md` 中本计划那一行均已同步为计划的最终状态。
