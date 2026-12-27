# megaui 计划模板

本文是 `megaui` 仓库 `docs/plan/` 下新建日期计划的标准模板。新计划应复制本文件结构，替换 `<...>` 占位符，并删除不适用的说明性文字；强制章节不得删除，不适用时写 `N/A` 和原因。本模板与本仓根目录 [AGENTS.md](../../AGENTS.md)（`CMD-00..10`、`DIR-01..07`、`VCS-01`、`ER-01..14`、`GC-01..15`、`G-*`）、[`plan-status.md`](plan-status.md) 和 [`README.md`](README.md) 配套使用；本仓文档为中文单语（`DIR-07`）。

**模板版本:** `v1.2`（2026-12-27 修订，生效时间待定。将并行优先排程列为强制编制原则，按依赖图滚动派卡，保留串行合入、终审与发布门。）

**历史版本 — v1.1**（2026-12-26 起生效；相对 v1.0 新增「多 Agent 并行开发与预审编排协议」：包含同 Session Agent 优先调度（Rex-First）、仓库外隔离沙箱与独立复验、普通卡 10 轮并行双预审上限与 **`P0 == 0` 强制延期清零底线（`P0-EXTENSION`）**、单卡原子提交叠加按 Wave 批次重型实机/E2E 验证与终审，以及编排卫生、活性核验与仅本地签名提交红线。）

**历史版本 — v1.0**（2026-11-28 起生效；以 Libra `docs/development/plan/plan-template.md` `v2.16` 为结构与条款母本，结合本仓 `AGENTS.md` 与 `../mega2/docs/plan/plan-template.md` `v2.6` 的双仓同版本发布实践，建立 megaui 仓库自有的计划模板与单一执行状况视图 [`plan-status.md`](plan-status.md)。）

### 模板版本与迁移政策

- 生效日期当日及之后（2026-11-28 起）**新建**的 megaui 计划必须整份符合本版模板。
- 生效日期之前已存在的存量计划（含已完成的 [`plan-20261118.md`](plan-20261118.md)、已取代的 [`plan-20261117.md`](plan-20261117.md)，以及此前参照 `../mega2/docs/plan/plan-template.md` 起草的草稿）按**增量迁移**：已执行卡的提交、文档、发布与验收记录保持事实原状，不倒改；只有此后新增或做规范性修改的任务卡需满足本版条款。
- 存量计划整份迁移是一次独立的计划工作，必须单独立卡或通过专项规范性修订完成，不得作为其它代码任务的附带产物。
- 若某份存量计划因迁移成本暂时保留与本版不同的口径（例如仍引用 `../mega2/docs/plan/plan-template.md` 或沿用既有字段集），在该计划「修订历史」登记一行例外与预期迁移时机即可。

### 与 Libra 模板的对照（v1.0）

本模板与 Libra 计划模板结构同源，但两仓版本号各自演进、互不对应。2026-11-28 以 Libra `docs/development/plan/plan-template.md` `v2.16`（HEAD `e8088ac`；SHA-256 `f47c7d9bc6fb0954de4991b2f59a2c6d3530b590ee9c080dc6860510ad9ea7f9`）为对照逐条核对，结论如下：

| Libra 条款（v2.16） | 处理 | 说明 |
|---|---|---|
| 日期计划命名含 1–5 小写英文词后缀（v2.11） | 采纳 | 见「使用规则」；megaui 无 `issues/` 计划目录，只采纳日期计划命名 |
| UTC 时钟时间 `YYYY-MM-DD HH:MM:SS UTC`（v2.11） | 采纳 | 见「使用规则」「修订历史」与 [`plan-status.md`](plan-status.md) |
| `plan-status.md` 单一执行状况视图 | 采纳 | 本仓自 v1.0 起建立 [`plan-status.md`](plan-status.md) 承担任务卡粒度视图；[`README.md`](README.md) 保留为目录索引；megaui 无 `plan-long.md` |
| 证据只写入计划文件 + 终止链末端提交 D 证据落点（v2.10/v2.12/v2.14） | 采纳（适配） | 见「使用规则」；被忽略的 `.next/`、`.turbo/`、`test-results/`、`playwright-report/` 本地产物不入库；终止链末端提交的 D 证据由 [`plan-status.md`](plan-status.md) 下一次例行同步补记（下一工作日内至少登记一次实际观察，未结束保持 `remote-pending`） |
| `no-release`「不推送」语义澄清（v2.13） | 采纳 | 见 G-10 与 ER-04「C 组覆盖与执行归属」 |
| ER-06 同卡必需文档同步门不计入 G-03，逐文件登记必填（v2.9） | 采纳（适配） | 同步对象改为 megaui `docs/implementation/*.md`、`docs/configuration.md`、`env.example`、`.env.test.example`、`README.md` / `README.zh.md` 及 E2E `catalog/<spec>.md`、`TEST-CATALOG.md`；不采纳 Libra 专属的 `docs/commands/`、`COMPATIBILITY.md` 与 `../libra-backend` 网站路径 |
| ER-07 签名预检先读 `commit.gpgSign` 再读 `vault.signing`，同一提交验 `gpgsig` 与 DCO、订正 `-S`（v2.9/v2.16） | 采纳 | 见 ER-07，与 megaui `AGENTS.md`「签名策略」一致 |
| G-03 门族型验收 waiver（含 `migration` 卡）与 G-04 `L-exception` 理由（v2.15） | 采纳 | 见「字段全局默认与例外」与 G-04 |
| ER-13 测试执行分层与 `Full-suite trigger`（v2.2） | 采纳（适配） | 静态门（typecheck / lint 含 `//#lint:deps` / build）每推送必跑；测试面按 `T-1..T-6` 分层（Vitest focused vs 全量 `CMD-05`）；计划亦可在「全局工程约束」声明每卡全量 |
| ER-08 每卡 `patch + 1`、`compat_version_surface_sync` 与 Cloudflare R2 发布（v2.1/v2.8） | 适配 | megaui 无独立产品版本面，与 `../mega2` 执行双仓同版本发布（见 `AGENTS.md`「双仓同版本发布」与 ER-08）；除 G-07 独立发布与 G-08 家族卡外，采纳具名用户指令的计划级单次发布（G-12，含 megaui 成员逐卡推送变体） |
| ER-14 nextest 全量执行器（v2.6/v2.7） | 不采纳 | megaui 为 pnpm + TypeScript + Vitest + Playwright monorepo；本仓 ER-14 沿用 `AGENTS.md` 编号为「测试资源清理」 |
| GC-13 SQLite 全局/系统配置库隔离（v2.4） | 适配 | megaui 仅使用 PostgreSQL + Drizzle ORM（`up`-only、`db:push` 禁用），以 `GC-08` 与 `GC-15`（数据库角色隔离）约束；`GC-13` 沿用 `AGENTS.md` 编号为「参照债务不夹带」 |
| v2.16 受限 `code-only` 模式与 `Codex review log` 默认审查者名 | 不采纳 | `code-only` 仅针对 Libra 具名两份计划；本仓评审章节名为「Review log」，不将默认审查者锁死为单一工具 |

## 使用规则

- **文件命名：** 日期计划用于可执行的实现、迁移、重构、清理或发布任务，存放于 `docs/plan/`，命名为 `plan-YYYYMMDD.md`，或 `plan-YYYYMMDD-<word>[-<word>]{0,4}.md`。`<word>` 由小写英文字母组成（`[a-z]+`），词与词用单个 `-` 连接，共 1 至 5 个词，用来简短说明这份计划实际交付的功能范围。不带后缀的 `plan-YYYYMMDD.md` 仍然合法；同一日历日可以并存多份后缀不同的日期计划。后缀只作简述，不代替日期，也不使用大写、数字、下划线或空格。
- **更新时间（强制）：** 任务卡状态推进、[`plan-status.md`](plan-status.md) 的当前快照与记录，以及计划「修订历史」的每一新行，都记录写入时的 UTC 时钟时间，格式 `YYYY-MM-DD HH:MM:SS UTC`（24 小时制，精确到秒），便于多个 Agent 区分编辑先后。此前已写下的纯日期历史记录保持原样，不补写时间。
- **计划执行状况单一视图（强制）：** 本目录的 [`plan-status.md`](plan-status.md) 是全仓计划的单一执行状况视图，按任务卡粒度汇总各计划状态，并登记计划内延后项（`DEFER-*`）与跨计划依赖（`DEP-*`）。新建计划成稿即在 [`README.md`](README.md) 与 [`plan-status.md`](plan-status.md)「一、计划一览」各登记一行（状态取 `未启动` / `实施中` / `已收口` / `已排期` 之一），并把本条同步义务写入新计划。推进或完成一张任务卡时，按 `AGENTS.md`「计划维护」在同一精确提交中同步更新计划正文状态字段与 [`plan-status.md`](plan-status.md)（状态、提交 SHA / 版本、UTC 时间，以及相关 `DEFER-*` / `DEP-*`、拆卡与快照时间；[`README.md`](README.md) 计划级摘要变化时同批更新）。汇总与任务卡不一致时，以任务卡自身 `Lifecycle / Acceptance` 交叉核对后修正。
- **证据只写入计划文件（强制）：** 执行、验收或评审计划时，不得在 `docs/plan/` 或仓库其它位置新建证据文件或证据文件夹（`evidence/`、`baseline/`、`scratch/`、JUnit XML、逐文件 hash 清单、截图、日志摘录等）。本目录只承载日期计划正文、[`README.md`](README.md)、[`plan-status.md`](plan-status.md) 与本模板。测试运行摘要与计数、SHA-256、run ID、C/D 组门结果、发布记录、基线与快照，全部写入对应计划文件的「实施证据汇总」小节或该卡的 `Current evidence`，并在「修订历史」登记规范性变更；`Verification` 只登记本卡特有的判据（ER-04、G-03），不用来存放强制门结果或基线；原始输出过长时写成表格、计数或代码块。被忽略的构建与本地测试目录（`.next/`、`.turbo/`、`test-results/`、`playwright-report/`）不入库，不属此列；`docs/implementation/` 下的产品与实现文档以及 `apps/web/tests/e2e/catalog/*.md` 是工程交付物，不是证据文件。**终止链末端提交例外：** 纯文档记账的最终收口提交，其 `ci.yml` / `quality` 远端结果只能在推送后观察取得，允许不在该提交自身内登记（消除自引用循环）；其提交 SHA、run ID、结论与观察 UTC 时间由下一次 [`plan-status.md`](plan-status.md) 例行同步补记——该补记即库内证据落点，同一次例行同步可一并把终止卡状态与「完成判据」更正为终态。期限约束的是一次观察，不是结论：至迟在推送后的下一工作日查看一次该运行并登记实际状态（排队、运行中或已有结论）；届时无其它例行同步可搭车的，以一笔明确的 `plan-status.md` 维护提交登记（不重启本计划终止链）。观察时运行尚未结束的，终止卡保持 `remote-pending`，不得把未结束的运行记为成功。采用该协议的计划须在执行前写入计划正文。
- **事实基线：** 每个计划必须以当前 checkout 的源码、测试、schema、配置与文档为事实基线。历史计划、截图或口头描述只能作为线索，不能作为已实现证据。
- **可独立执行与粒度合格：** 每个任务卡必须能交给 Agent 独立执行（G-05），并满足全部 `G-*` 粒度规则；粒度不合格的卡不得进入开工态，必须先拆分或合并。
- **外部参照固定：** 若计划引用 `../mega2` 或其它外部仓库/上游基线作为参照，必须 pin 具体 revision、文件路径与核对日期，不得把浮动 `main` 当作规范。
- **安全、兼容与回滚：** 涉及页面路由、BFF API、Drizzle schema/迁移、环境变量、认证/授权、协作协议、i18n 或双仓发布的计划，必须包含测试、文档、回滚/前滚和兼容处理。
- **文档链接零新增断链：** 引用 `docs/*.md` 路径前必须确认文件存在或同卡创建；运行 `bash scripts/check-docs-links.sh` 核对 `docs/` 下相对链接，并对标题 `#片段` 与 `apps/web/tests/e2e/TEST-CATALOG.md` 到 `catalog/*.md` 的链接另作核对。
- **生产异常禁止：** 生产路径不得新增未处理的异常抛出或静默吞错（GC-11）；涉及环境变量、数据库与鉴权路径默认 fail-closed（GC-07）。

### 规范性 ID 与术语

计划正文引用规范条款时一律用具体 ID（例如「按 G-03 拆卡」「按 CMD-05 运行」），不要用「上一节」「前面那条」或会随增删失效的范围表述。新增条款时同步下表。

| 前缀 | 含义 | 定义位置 |
|---|---|---|
| `ER-*` | 执行检查必备需求（`ER-01..14`，与 `AGENTS.md` 一致） | 「执行检查必备需求」 |
| `GC-*` | 全局工程约束（`GC-01..15`，与 `AGENTS.md` 一致） | 「全局工程约束」 |
| `G-*` | 任务卡粒度规则（`G-01..12`） | 「任务卡粒度规则」 |
| `CMD-*` | 仓库标准命令（`CMD-00..10`） | 根 `AGENTS.md`「标准命令」 |
| `DIR-*` | 仓库目录约定（`DIR-01..07`） | 根 `AGENTS.md`「DIR 约定」 |
| `ADR-*` | 已决议设计决策 | 「已决议设计决策」 |
| `GAP-*` | 事实基线缺口 | 「当前缺口」 |
| `DEP-*` | 依赖登记项（含跨计划、跨仓与外部前置） | 「依赖登记表」 |
| `REL-*` | 发布分组（含家族卡与计划级单次发布窗口） | 「发布分组与并发窗口」 |
| `EX-*` | 白名单内的规则 waiver（需具名审批） | 「字段全局默认与例外」 |
| `FIX-*` | 执行期发现的越界修复卡（ER-10） | 对应 Phase 末尾 |
| `DEFER-*` | 延后项（惯例为 `DEFER-<计划前缀>-NN`） | 「非目标与延后项」 |
| `M<n>` | 里程碑（`M0`、`M1`…，无连字符） | 「里程碑验收与回滚」 |

术语（全文统一，不要混用同义词）：

- **行为轴：** 一个可独立恢复、对外语义自洽的变化方向（例如「文档行内格式标记转换」是一个轴，「反向链接来源资格过滤」是另一个轴）。
- **落点：** 一个可枚举的代码或文档归属域，粒度为**具体包内目录**（如 `packages/ui/src/content/editor/`、`packages/engine/src/services/docs/`、`apps/web/app/[lang]/workspace/docs/`）或**一组同主题文档**（如 `docs/implementation/document-page-features.md`）。仓库根、`apps/`、`packages/`、`tests/`、`docs/` 这类顶层目录**不算**一个落点。
- **写集：** 会被修改的文件/目录集合，分三类（G-10）——**实现写集 I**（每卡字段，决定能否并发）、**发布写集 R**（每卡字段，实际双仓版本发布时为 `../mega2/Cargo.toml` 的 `version` 与工具链刷新的 `../mega2/Cargo.lock`；megaui 自身无产品版本面，子卡、no-release 与终态仅证据收口卡按 ER-08 写 `N/A`）、**协调写集 C**（计划级，发布顺序与窗口记录，不进任务卡字段、不参与并发判定）。
- **发布切片：** 默认是一次独立的 review + 本地验收 + 双仓同版本递增 + 两仓提交与推送 + 同名标注 tag `v<version>` + 两仓人工 GitHub Release + 两仓 `docker.yml` 验证；ER-08 终态仅证据收口 `release` 卡保留 review、适用验收、精确提交与推送，不新增版本。
- **focused 测试：** 只覆盖本卡行为的测试集合 —— ER-04 A 组按本卡实际改动表面选出的 Vitest / Playwright 命令，加上本卡 `Verification` 登记的指定用例。
- **全量测试：** 本仓全量 Vitest（`CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run`，`CMD-05`，`passWithNoTests=false`）；涉及页面交互的计划按「完成判据」并入对应 Playwright E2E 套件。`CMD-01`（typecheck）、`CMD-03`（lint 含 `//#lint:deps`）与 `CMD-02`（build）是独立静态/构建门，不计入「测试」，任何会推送的卡都必须跑。
- **家族卡：** 因不能独立上线而共用唯一发布点的一组子卡（G-08）。
- **计划级单次发布组：** 具名用户明确要求后，以 `REL-*` 登记全部受影响卡、唯一末尾 `release` 发布点与窗口规则（含 megaui 成员逐卡推送变体），最终统一执行一次双仓同版本发布（G-12）。
- **恢复模式（字段名 `Rollback mode`）：** `revert` / `forward-only` / `compensating` / `immutable-release` 四种之一（G-01）。不可逆变更（如已应用的 Drizzle 迁移）用后三种表达，不要求「一次 revert 撤销」。

---

## 标题

`# <主题>计划（<YYYY-MM-DD>）`

## 文档职责

本文解决 `<问题/能力>`，目标是 `<可交付结果>`。

本文只规划任务，不宣称实现完成。落地时每个任务都必须先刷新源码锚点，再按任务卡验收。

### 适用范围

- megaui 模块与路由：`<apps/web/app/...、apps/collab-server/...、packages/...>`
- 接口与数据：`<apps/web/app/api/mega/...、packages/database/src/schema/...、Drizzle 迁移、env.example>`
- 测试、文档与发布：`<单元 CMD-04/05、契约 CMD-06、E2E CMD-07、docs/implementation/*.md、双仓发布动作>`

### 非目标

- `<明确不做的能力>`
- `<延后到其它计划/ADR 的范围>`
- `<容易被误解但本计划不承诺的行为>`

### 成功定义

- `<用户可见页面或交互行为变化>`
- `<BFF/API、数据状态或配置契约变化>`
- `<文档、测试、CI 与发布证据>`
- `<何时可标记计划完成>`

## 事实基线

> 所有行号和源码锚点必须在开工当天刷新。过期锚点只能作为历史线索。

| 类别 | 当前事实 | 证据 |
|---|---|---|
| 页面与路由 | `<apps/web/app/[lang]/...>` | `<file:line>` |
| 共享库与组件 | `<packages/{core,content,ui,engine,auth,email,storage}/src/...>` | `<file:line>` |
| BFF 与适配器 | `<apps/web/app/api/mega/...、apps/web/lib/adapter/...>` | `<file:line>` |
| 数据与迁移 | `<packages/database/src/schema/...；_journal.json 末项>` | `<file:line>` |
| 配置与环境 | `<env.example、apps/web/lib/env.ts、docs/configuration.md>` | `<file:line>` |
| i18n 词典 | `<packages/i18n/src/locales/{en,zh-CN}.ts>` | `<file:line>` |
| 协作与 Mock | `<apps/collab-server/...、apps/feishu-mock/...>` | `<file:line>` |
| 测试与目录 | `<vitest / contract / tests/guards / apps/web/tests/e2e/TEST-CATALOG.md>` | `<file:line>` |
| CI 与发布面 | `<.github/workflows/{ci,docker}.yml、../mega2/Cargo.toml version>` | `<file:line>` |
| 文档与外部参照 | `<docs/implementation/*.md；../mega2@sha>` | `<path + 核对日期>` |

### 当前缺口

| ID | 缺口 | 影响 | 证据 | 计划动作 |
|---|---|---|---|---|
| GAP-01 | `<问题>` | `<用户/生产影响>` | `<file:line 或外部证据>` | `<任务 ID>` |

## 与其它计划的关系

| 计划/文档 | 关系 | 本计划处理 |
|---|---|---|
| `plan-status.md` | 全仓任务卡级执行状况单一视图 | 成稿登记，推进每卡同步更新 |
| `plan-YYYYMMDD[-<words>].md` | `<前置/并行/替代/冲突>` | `<复用、不重做、迁移、写集串行或关闭>` |
| `docs/implementation/*.md` | `<产品与实现事实源>` | `<同卡同步对应段落>` |
| `AGENTS.md` | `<工程约束基线（CMD-*/DIR-*/ER-*/GC-*）>` | `<遵守、提出修订或登记漂移>` |
| `../mega2` | `<双仓同版本发布伙伴 / BFF 后端>` | `<版本面协同、契约对齐或联调栈>` |

## 评审结论与修订记录

计划成稿前必须从以下维度做一次自审；如果有阻断项，先修计划再开工。

| 维度 | 结论 | 修订动作 |
|---|---|---|
| 合理性 | `<目标是否值得做>` | `<调整>` |
| 可行性 | `<任务是否可拆、可交付>` | `<调整>` |
| 任务卡粒度 | `<是否存在多轴卡、L/XL 卡、碎片卡、未登记的合并发布>` | `<按 G-* 拆分/合并/登记例外>` |
| 依赖与顺序 | `<DAG 是否无环、是否缺边、发布顺序是否可执行>` | `<调整>` |
| 完整性 | `<测试/文档/i18n/迁移/回滚是否齐全>` | `<调整>` |
| 安全性 | `<认证、授权、secret、输入校验、数据库角色隔离>` | `<调整>` |
| 功能正确性 | `<状态机、边界条件、错误路径、协作/并发>` | `<调整>` |
| 接口兼容 | `<路由、BFF API、包导出、DB schema、配置键>` | `<调整>` |
| 数据流与控制流 | `<事务、幂等、并发、重试与取消>` | `<调整>` |
| 性能与容量 | `<热路径、查询次数、渲染/包体积与内存上限>` | `<调整>` |
| 可靠性与容错 | `<崩溃恢复、连接池释放、资源清理>` | `<调整>` |
| 可维护性 | `<单一事实源、ADR-ARCH-01 包依赖方向、避免重复实现>` | `<调整>` |

### 修订历史

计划成稿后的每次规范性变更（任务卡拆分/合并、依赖调整、发布边界变化、决策反转）都必须在此登记一行，时间用 `YYYY-MM-DD HH:MM:SS UTC`；G-09 的拆分同步以本表为闭环凭证。

| 时间 | 触发 | 变更内容 | 原卡 → 新卡 | 受影响的引用 |
|---|---|---|---|---|
| `<YYYY-MM-DD HH:MM:SS UTC>` | `<自审 / review R<n> / 现状核对>` | `<做了什么规范性修改>` | `<TASK-ID> → <TASK-ID>, <TASK-ID>` | `<实施顺序、依赖登记表、REL-*、追溯表、测试矩阵、里程碑、风险表、plan-status.md>` |

## 已决议设计决策

实现时若需偏离本节，必须先修改计划并说明原因，不得在代码中静默改语义。

### ADR-<PREFIX>-01: <决策标题>

- **Status:** Accepted
- **Context:** `<为什么需要这个决策>`
- **Decision:** `<选定方案>`
- **Alternatives considered:** `<备选方案及拒绝理由>`
- **Consequences:** `<带来的约束、风险、后续工作>`
- **Revisit when:** `<何时应重审>`

## 全局工程约束

以下约束（`GC-01..GC-15`）与根 [AGENTS.md](../../AGENTS.md) 编号对齐，对本文所有任务生效。任务条目不再逐条重复，违反任一项即视为任务未完成。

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
- **GC-11 生产异常禁止:** 生产路径不得新增未处理的异常抛出；不可预期状态须按错误契约降级或返回可操作错误。
- **GC-12 精确提交:** 本仓使用 Libra 原生工作流（`VCS-01`：`.libra`、无 `.git`）。提交前只 `libra add <相关路径>`，禁止 `commit -a` 与 `git`；发现无关脏状态时保留并报告，不得清理、重置或混入提交。
- **GC-13 参照债务不夹带:** 不在本计划任务卡中顺带修改无关的历史移植债务或其它模块代码。
- **GC-14 i18n 双语:** 用户可见文案必须成对维护 `packages/i18n/src/locales/zh-CN.ts` 与 `packages/i18n/src/locales/en.ts`（`DIR-04`），并保持键集同步。
- **GC-15 数据库角色隔离:** 生产的迁移角色与运行角色必须隔离（运行角色不具备建库、DDL 或对象所有权权限，见 `docs/configuration.md`）；测试所需的建库权限账号仅限一次性隔离 Postgres 实例。
- **包依赖方向（ADR-ARCH-01，强制守卫）：** 遵守 `AGENTS.md` 中的依赖方向（`packages/core` 为叶子包；`packages/ui` 仅依赖 `{core, content, i18n}`；`apps/web` 与 `apps/collab-server` 不通过源码 import 耦合），由 `.dependency-cruiser.cjs` 经 `CMD-03`（`//#lint:deps`）强制拦截。

## 执行检查必备需求（强制）

以下条款（`ER-01..ER-14`）与根 [AGENTS.md](../../AGENTS.md) 编号对齐。任一要求未满足，对应任务不得标记完成。正文引用时一律用稳定 ID。

1. **ER-01 开工前安全检查:** 在 megaui 根目录执行 `libra status --short --branch`（`--branch` 才会输出分支与上游信息），确认当前分支（默认 `main`）、工作区脏状态与目标文件是否已有无关改动；无关改动保留并报告，不得覆盖或混入提交。禁止使用 `git status`（本仓无 `.git`）。涉及 Docker 迁移/契约套件或联调栈时，另核对本机 Docker 端点（`docker context inspect --format '{{.Endpoints.docker.Host}}'`）与所需的 `.env` / `.env.test`（被忽略，不入库）。
2. **ER-02 先核对后实现:** 刷新本任务相关源码锚点、文档锚点、测试文件、E2E 目录以及 `packages/database/drizzle/meta/_journal.json` 末项（如需迁移）与 `../mega2` 基线，再决定实现、补测、补文档、关闭或降级。
3. **ER-03 粒度门禁:** 开工前按粒度规则 `G-*` 逐条复核本任务卡并核对 `Granularity` 摘要行。若发现范围扩张（新增行为轴、AC/Verification 超出对应 `Task type` 上限且无已登记 `EX-*`、scope 升到 `L` 且无 `L-exception`、写集与在跑卡重叠），先修改计划拆卡或登记白名单豁免再开工。
4. **ER-04 每卡验收门:** 门由 **A 表面 focused 门**（按实际改动表面）+ **B 类型门**（按 `Task type`）+ **C 发布收口门**（覆盖要求对所有非延后卡生效）+ **D 远端后置门**（推送/tag 后由 GitHub Actions 产出）四组组成，**所有适用行累加**。权威口径分层：`AGENTS.md` 中的 `CMD-01`（`pnpm turbo run typecheck`）、`CMD-03`（`pnpm turbo run lint`，含 `//#lint:deps`）与 `CMD-02`（`pnpm turbo run build`）是**任何会推送改动**的静态/构建契约，不得跳过；全量单元测试 `CMD-05`（`CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run`）按 **ER-13** 在执行阶段分层（未命中触发条件时由 A 组 focused 承担，命中触发条件或计划级要求全量时在 C 组必跑），计划收口阶段强制执行全量收口门。

   **门不计入条目上限：** 本条列出的全局强制门**不计入**任务卡 `Verification` 的 G-03 条目计数；`Verification` 只登记本卡特有的判据（指定测试命令、守卫或手工核对）。

   **两个正交状态字段（都在任务卡与 `plan-status.md` 登记）:**
   - `Lifecycle`（执行生命周期）：`pending` | `in-progress` | `blocked`（ER-10 越界故障置此值）| `done`。
   - `Acceptance`（验收状态）：空 | `locally-accepted` | `remote-pending`（本卡有适用的 D 组远端后置门尚未全绿）| `complete`。
     - `locally-accepted` = 本卡适用的 **A + B** 门已过，但 **C 组覆盖**（自行执行或从承载卡继承）尚未取得；此状态**不得**对外报告完成。
     - `remote-pending` = A/B 已过且 C 组覆盖已取得（含覆盖本卡最终变更的推送/构建记录），但适用或继承的 **D 组**远端后置门尚未全绿；此状态**不得**报告完成。
     - `complete` = **A + B** 已过、**C 组覆盖**已取得、且适用或继承的 **D 组**已全绿（或按白名单具名延期，唯一版本 tag 的 Docker D 不可延期）。
     - 唯一状态转移路径：A/B 通过 → `locally-accepted` → ER-05 review `PASS` → 取得 C 组覆盖 →（无 D：`complete`；有 D：`remote-pending` → D 全绿 → `complete`）。
   - `Lifecycle=done` 必须以 `Acceptance=complete` 为前提；`blocked` 必须先回到 `in-progress` 完成剩余动作才可进入 `done`。

   **C 组覆盖与执行归属:**
   - **独立发布卡（`Release boundary = independent`）与发布点卡（`family release point` / `plan release point`）：** 自行执行完整 C 组门（含双仓同版本发布步骤，见下）。
   - **`family child` / 默认 `plan release child`（不推送窗口）：** 逐卡取得 A/B、静态门、ER-05 `PASS` 与精确本地提交；不改版本面、不推送、不打 tag、不建 Release；继承具名唯一发布点的 C/D 覆盖。
   - **采用 G-12 megaui 成员推送变体的 `plan release child`：** 成员逐卡在本地通过 A/B、适用 C 组本地门与 ER-05 `PASS` 后精确提交并推送 megaui `main`，以该提交上的 `ci.yml` / `quality` 为推送门；不改版本面、不打 tag、不建 Release；最终双仓版本发布与两仓 `docker.yml` D 门由唯一末尾发布点覆盖。
   - **`no-release` 卡（`docs` / `audit` / `spike` / `handoff`）：** 不改版本面、不打 tag、不建 Release，卡内 `C/D coverage from` 必填具体归属：(a) 处于不推送窗口内或随承载点提交推送的，写承载点 ID；(b) 自行推送 megaui `main` 且无版本承载点的，写 `self`（以自身提交的 `ci.yml` / `quality` 为 D）；(c) 自行推送 megaui `main` 且另有后续版本承载点的（含 G-12 变体随组卡），写 `self + <版本承载点 ID>`。

   **A 表面 focused 门**（按实际改动的表面逐行累加；每行对应真实仓库命令）：

   | 实际改动的表面 | focused 门 |
   |---|---|
   | `packages/{core,content,i18n,storage,email,auth,ui}/**` 纯逻辑 / 组件 | `pnpm vitest run <test-path> --reporter=verbose`；改动跨包 import 时加 `pnpm run lint:deps` |
   | `packages/database/**`（schema / client / Drizzle 迁移） | `CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose`（及受影响 `schema`/`client` 测试；`CI=true` 下缺 Docker 或 `DATABASE_URL` 强制报错不跳过） |
   | `packages/engine/**`（纯单测 / DB 集成 / mega2 契约） | 纯单测 `pnpm vitest run <path> --reporter=verbose`；DB 套件 `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run <path> --reporter=verbose`；mega2 契约按 `CMD-06` |
   | `apps/web/app/api/mega/**`、`apps/web/lib/adapter/**`（BFF 路由与契约） | `CI=true pnpm vitest run apps/web/tests/contract/<spec> --reporter=verbose` + 对应单测 |
   | `apps/web/app/**`、`apps/web/components/**`、`apps/web/middlewares/**`、`packages/ui/src/styles/**`（页面 / 交互 / 样式） | 对应单测 + `CMD-07` Playwright E2E（或联调栈 E2E 命令）+ 同步 `catalog/<spec>.md` 与 `TEST-CATALOG.md` |
   | `apps/collab-server/**`、`apps/feishu-mock/**` | `pnpm vitest run apps/<app>/... --reporter=verbose` + 关联 E2E 或联调探活 |
   | `packages/i18n/src/locales/**` | `zh-CN.ts` 与 `en.ts` 键集同步 + `pnpm turbo run typecheck` + 受影响单测 / E2E |
   | `env.example`、`.env.test.example`、`apps/web/lib/env.ts` | `pnpm turbo run build`（构建期校验 `env.example`）+ `bash scripts/check-env-placeholders.sh env.example .env.test.example` + `bash scripts/check-env-comments.sh` + `bash scripts/check-secret-keys.sh` |
   | 仓库配置、守卫与 CI（`package.json`、`pnpm-lock.yaml`、`turbo.json`、`.dependency-cruiser.cjs`、`vitest.config.ts`、`scripts/**`、`tests/guards/**`、`apps/*/Dockerfile`、`.github/workflows/**`） | 相关 `pnpm vitest run tests/guards/<guard>.test.ts --reporter=verbose` + 按下方「仓库配置与 CI 展开规则」提取受影响 CI job 本地等价命令；不可本地复现部分归 D 组 |
   | 只改文档 / 索引（无代码、无配置） | 无表面 focused 门，只走 B 组结构与链接门 |

   **仓库配置与 CI 展开规则:** 修改 `.github/workflows/*.yml` 或 CI 脚本时，从实际改动的 workflow 文件现场提取受影响 job（不依赖静态快照）：
   1. 限定在 `jobs:` 节点内列出 job：
      ```bash
      awk '/^jobs:/{in_jobs=1; next} in_jobs && /^[^[:space:]]/{exit} in_jobs && /^  [A-Za-z0-9_-]+:/{print FNR ":" $0}' .github/workflows/<file>.yml
      ```
   2. 通读受影响 job 的 `runs-on`、`strategy`/`matrix`、`env`、`if`、`run`、`uses`/`with`，把可本地复现的步骤转成 A 组命令（`actions/checkout` 对应当前工作树，`>> "$GITHUB_ENV"` 改为当前 shell `export`，涉及 Git 命令的改为 Libra 等价命令）；不可本地复现的 runner / Docker Hub 推送 / OIDC / partner 仓库检查归入 D 组。

   **B 类型门**（按 `Task type` 取一行）：

   | Task type | 类型门 |
   |---|---|
   | `implementation` / `migration` / `removal` | 无额外类型门（由 A 组 + C 组构成完整验收；子卡自跑 A 组与静态门，版本化 C/D 继承具名发布点） |
   | `docs` / `audit` / `handoff` | 结构与链接门：产物文件存在且章节完整、`bash scripts/check-docs-links.sh` 退出码 0、锚点与 `#片段` 人工核对可解析、`libra status --short --branch` 无越界代码/配置改动。必须保持 no-code / no-config；若需改代码/配置，先按 ER-03 重分类再开工 |
   | `spike` | 产物门：结论文档或 ADR 已落盘、go/no-go 已判定、承接卡已登记；**allowlist diff 门**——相对开工基线全部改动落在本卡 `Deliverables` 与共享记账文件内，生产表面零改动（至少覆盖 `apps/**`、`packages/**`、`scripts/**`、`tests/**`、`package.json`、`pnpm-lock.yaml`、`turbo.json`、`vitest.config.ts`、`.dependency-cruiser.cjs`、`.github/workflows/**`），以「Verification 判定口径」的退出码模板守卫 |
   | `release` | 实际版本发布点：聚合守卫（本组引入的全部新守卫/验证）+ 兼容审计 + 两仓人工 release note；终态仅证据收口卡：核对既有版本 D 证据、任务卡终态、`plan-status.md` 与 `README.md` 链接，不新增版本 |

   **C 发布收口门（顺序强制）:**
   - **本地检查与 megaui 推送（所有会推送 megaui `main` 的卡）：**
     ① 静态与构建门：`pnpm turbo run typecheck`（`CMD-01`）、`pnpm turbo run lint`（`CMD-03`，含 `//#lint:deps`）、`pnpm turbo run build`（`CMD-02`）恒定必跑；② 测试门：按 ER-13 判定，命中全量触发条件或计划级要求全量时跑 `CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run`（`CMD-05`，必需用例零跳过），未命中时跑本卡 A 组全部 focused 命令；③ CI 静态守卫：按改动范围运行 `scripts/check-secret-keys.sh`、`scripts/check-env-placeholders.sh`、`scripts/check-brand-residue.sh`、`scripts/check-public-assets.sh`、`scripts/check-docs-links.sh`、`scripts/check-licenses.sh`；④ 取得 ER-05 代码 review `PASS`（被测、被审、被提交为同一份内容，修订后重跑）；⑤ 精确暂存与签名提交：`libra add <相关路径>` → 核对 `libra diff --cached --name-only` 与写集一致 → `libra commit -s -m "<type>(<scope>): <summary>"` → 按 ER-07 核对 `Signed-off-by` 与 `gpgsig`；⑥ 推送 megaui `main`（`libra push origin main`，禁止 `--force`）并等待 `.github/workflows/ci.yml` 的 `quality` job 在该提交上结论为 `success`。
   - **双仓同版本发布（独立发布卡与唯一发布点卡，遵循 `AGENTS.md`「双仓同版本发布」）：**
     ⑦ 在 megaui `main` HEAD 的 `ci.yml` / `quality` 为 `success` 后，进入 `../mega2` 按 `Version increment` 递增 `Cargo.toml` 的 `version` 并由 Rust 工具链刷新 `Cargo.lock`（禁止手改），在最终待提交树跑通 mega2 本地门后精确签名提交并推送 `../mega2` `main`，等待 `../mega2` `repository-gates.yml` / `linux` 为 `success`；⑧ 推送任何 tag 前以 `gh api` 确认两仓远端均不存在 `v<version>`，在两仓已核验的 `main` HEAD 上分别创建并依次推送同名标注 tag `v<version>`，核对两仓远端 tag 解引用分别指向各自已核验 HEAD；⑨ 分别以经评审的人工 release note 在 `gitmono-dev/megaui` 与 `gitmono-dev/mega2` 创建 GitHub Release `v<version>`（含 Highlights、用户可见变更、兼容性 / 配置 / 迁移说明、验证结果与已知限制，禁止 `--generate-notes`）。
   - 终态仅证据收口 `release` 卡写 `Version increment=N/A`、`Release write set=N/A`：跳过 ⑦–⑨，只执行 ①–⑥（含文档链接检查）。

   **C / D 边界与 D 远端后置门:** C 组截止于已验证的 branch 推送与适用时的两仓 tag 推送及人工 Release；推送/tag 后由远端 GitHub Actions 产出的结果全部归 **D 组**。下表为 2026-11-28 实测快照，执行时必须重读两仓 `.github/workflows/*.yml`：

   | 实际事件与 ref | 仓库 / workflow / job | 路径与 D 判据 |
   |---|---|---|
   | `push` 到 `main`（或 `pull_request` 到 `main`） | `gitmono-dev/megaui` / `.github/workflows/ci.yml` / `quality` | 无路径过滤（self-hosted Linux X64）；`concurrency.cancel-in-progress: true` 会取消同分支旧运行，因此前一次推送 `quality` 通过前不得推下一笔；要求该提交 `success` |
   | `push` 匹配 `v*.*.*` / `v*` tag | `gitmono-dev/megaui` / `.github/workflows/docker.yml` / `release-gate`、`build (linux/amd64)`、`build (linux/arm64)`、`docker` | 无路径过滤；须四项全部 `success`（`release-gate` 机器核对两仓 tag 与质量门）；不可延期 |
   | 双仓发布：`push` 版本面提交到 `main` | `gitmono-dev/mega2` / `.github/workflows/repository-gates.yml` / `linux`（及命中路径时的 `mono-engine-deploy.yml` / `build-and-push`） | 按 `../mega2` 实际 workflow 核对；版本面提交 `repository-gates.yml` 须 `success` |
   | 双仓发布：`push` 同名 `v*` tag | `gitmono-dev/mega2` / `.github/workflows/docker.yml` / `release-gate`、`build`（amd64/arm64）、`docker` | 无路径过滤；须全部 `success`，不可延期 |

   D 组不阻塞 `locally-accepted` 与 ER-05 顺序；D 组失败一律**前滚修复**（新提交 / 新版本），不得回退已推送提交或移动/删除已推送 tag。

5. **ER-05 代码 review 闭环:** 实现和本地验收完成后进行代码 review；review 问题修复后重跑相关验收，直到 review 明确给出 `PASS`。P0/P1 必须关闭，不得以「residual risk 已接受」替代 `PASS`（仅 P2 可由具名责任人书面接受）。采用多 Agent 并行双预审时，遵循「发布分组与并发窗口」下「多 Agent 并行开发与预审编排协议」的收敛底线：普通卡默认上限 **10 轮**并强制 **`P0 == 0` 延期清零（`P0-EXTENSION`）**——第 10 轮及之后只要仍存在 `P0 > 0`（或缺失可解析 P0 计数，fail-closed）必须自动继续直至 `P0 == 0`，确认 `P0 == 0` 并修复剩余 P1/P2、独立复验通过后即可收口，提前双 `PASS` 则立即通过。
6. **ER-06 文档与兼容同步:** 每张卡的 `Docs and compatibility impact` 必填，逐文件列出受影响的 `docs/implementation/*.md`、`docs/configuration.md`、`env.example`、`.env.test.example`、`README.md` / `README.zh.md`、`apps/web/tests/e2e/catalog/<spec>.md` 与 `TEST-CATALOG.md`（并列入 `Implementation write set`），或写 `N/A` + 基于当前源码/用户表面的理由。由本卡公开行为变更触发的必需文档同步是全局强制门，不计入 G-03 条目上限，但不豁免逐文件列写集、同卡交付与链接核对（`bash scripts/check-docs-links.sh` 与 E2E catalog 相对链接检查）。
7. **ER-07 提交工作流与提交签名:** 本仓使用 Libra 原生工作流（`VCS-01`：`.libra`、无 `.git`）：`libra status`、`libra add <相关路径>`、`libra commit -s -m "<type>(<scope>): <summary>"`、`libra push origin main`（禁止 `git`、`commit -a`、`--force`）。`type` 取 `feat` / `fix` / `docs` / `chore` / `refactor` / `test` / `build` / `ci` 之一。
   - 签名策略按 `AGENTS.md`「签名策略」：`-s` 只记录 `Signed-off-by`，与 PGP 签名分别核验。预检先读 `libra config get commit.gpgSign`，未显式配置时再读 `libra config get vault.signing`（2026-11-28 核对：`commit.gpgSign` 未设置，`vault.signing=true`，`main` HEAD 带 `gpgsig`）。严禁以 `--no-gpg-sign` 绕过签名。
   - 每次提交后冻结提交 SHA：`COMMIT_SHA="$(libra rev-parse HEAD)"`，对同一提交分别执行：
     - `libra log -1 --pretty=raw "$COMMIT_SHA" | rg -q '^gpgsig '`（校验签名头）
     - `libra log -1 --only-trailers --trailer Signed-off-by "$COMMIT_SHA" | rg -q '^    Signed-off-by: '`（校验 DCO trailer）
     缺少 `Signed-off-by` 一律不得推送；已启用签名却缺少 `gpgsig` 时不得推送，除非 waiver 表存在有效的 `ER-07 签名要求` 具名豁免。
8. **ER-08 版本与发布（双仓同版本发布）:** megaui 根 `package.json` 仅为私有 monorepo 描述（`version: "0.1.0"`），**没有独立产品版本面**；产品稳定版本号的唯一权威源为 `../mega2/Cargo.toml` 的 `[package].version`（2026-11-28 核对为 `0.44.0`）。实际发版按 `AGENTS.md`「双仓同版本发布」与本模板 ER-04 C 组 ⑦–⑨ 执行：
   - `Version increment` 取值：`patch`（默认，无上限）| `minor` | `major` | `N/A`。
   - 删除公开路由、破坏兼容的 BFF API / 包导出 / schema 变更必须用 `minor` 或 `major`，由 ADR + 兼容审计决定，不得用 patch 夹带。
   - `N/A` 只适用于 `family child`、G-12 `plan release child`、`docs` / `audit` / `spike` / `handoff`，以及终态仅证据收口 `release` 卡。
   - 每次实际发版必须先确保两仓 `main` HEAD 最新质量门均为 `success`，依次推送同名标注 tag `v<version>`，并以人工编写、经评审的 release note 创建两仓 GitHub Release（禁止 `--generate-notes`）。
9. **ER-09 push 失败策略:** 非 fast-forward 需拉取整合后重新验收再推；认证、权限、网络或服务端失败不 blind retry，记录原因待下次窗口处理。
10. **ER-10 内部服务错误（有界重试）:** Postgres、mega2 BFF、collab-server、RustFS、SMTP/Resend、飞书接口、Docker 或 GitHub API 错误不得直接宣告完成。先分类：确定性错误（4xx、schema/契约不符、编译/配置缺陷）不重试，只有落在**本卡行为轴内**且更新字段后重跑 ER-03 全部 `G-*` 仍通过时才就地修；否则立修复卡 `FIX-*`、加 `FIX-* -> 当前卡` 依赖边并置当前卡 `blocked`。暂时性错误（超时、5xx、限流、网络抖动）指数退避重试，默认 ≤ 5 次、总计 ≤ 30 分钟；超预算置 `blocked` 并记录脱敏证据。发布类动作（push、tag、Release）不自动重试。
11. **ER-11 证据卫生:** 计划、文档与验收记录中不得出现 secret、API key、token、PII、未脱敏租户数据、绝对私有路径或原始敏感 payload。遵守 `ci.yml` 的密钥残留守卫、`scripts/check-secret-keys.sh` 与 `scripts/check-env-placeholders.sh`。
12. **ER-12 并发边界与串行发布:** 并发只适用于**实现与 review 阶段**，且仅限 `Implementation write set` 互不相交（G-10）的卡。megaui `main` 推送（受 `ci.yml` `cancel-in-progress: true` 约束）与双仓同版本发布一律由**单一发布者串行执行**，禁止多 Agent 并发推送或并发发布；同一时刻只允许一张卡处于发布窗口内。多 Agent 并行实现、双预审与按 Wave 批次合并重型联调/E2E 验证的执行规程，见「发布分组与并发窗口」下的「多 Agent 并行开发与预审编排协议」。
13. **ER-13 测试执行分层（执行阶段 focused，收口阶段全量）:**
    - **执行阶段默认口径：** 静态与构建门（`CMD-01` typecheck、`CMD-03` lint 含 `//#lint:deps`、`CMD-02` build）**任何会推送的卡恒定必跑**；测试面默认只跑 ER-04 A 组按改动表面选出的 focused 命令及本卡 `Verification` 用例。计划也可在「全局工程约束」声明「每笔推送均跑全量 `CMD-05`」（取消放宽）。
    - **必须跑全量 `CMD-05`（`CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run`）的触发条件：**
      - `T-1` **跨切面表面：** `packages/core/**`、`packages/database/drizzle/**`、`apps/web/lib/env.ts`、`env.example`、`.dependency-cruiser.cjs`、`turbo.json`、`vitest.config.ts`、根 `package.json`、`pnpm-lock.yaml`、`.github/workflows/**`、`scripts/check-*.sh`。
      - `T-2` **发布点与聚合卡：** `Task type = release`，或 `Release boundary` 为 `family release point` / `plan release point`。
      - `T-3` **删除或重命名公开 surface：** 页面路由、BFF 路由、包公开导出或迁移/schema 破坏性变更（含 `Task type = removal` / `migration`）。
      - `T-4` **共享测试基建：** `packages/database/src/test-support/**`、`apps/web/tests/helpers/**`、`apps/web/tests/e2e/helpers/**`、`tests/setup-localstorage.ts` 或 `tests/guards/**`。
      - `T-5` **显式要求：** 计划正文、任务卡或用户明确要求本卡跑全量。
      - `T-6` **信号不足：** focused 门出现无法归因的失败，或改动影响面无法用 A 组命令圈定。
    - **登记要求：** 每张会推送的卡在 `Full-suite trigger` 写 `none` 或 `T-<n>: <依据>`；`T-1..T-4` 客观命中却写 `none` 视为验收无效。
    - **收口阶段（强制）：** 计划完成前必须运行「完成判据」的全量收口门，并前滚修复本计划引入的全部失败（既有无关失败须附基线复现证据并登记 `FIX-*` / `DEFER-*`），重跑至全绿。
14. **ER-14 测试资源清理:** 所有测试与验收创建的外部资源必须在成功与失败两条路径上都清理释放：一次性 Postgres 容器/数据库、collab-server / feishu-mock / owned Next 子进程、联调 Docker Compose 栈（须使用本次运行专属项目名与网络，不得销毁共享联调栈）、临时目录与测试浏览器进程。对既有测试夹具留下的无法唯一证明归属的 Docker 匿名卷，不得按「未使用」盲目批量删除，须如实登记风险由宿主维护者处置。

## 实施顺序

依赖边格式：`A -> B` 表示 A 必须先于 B。依赖图必须无环，且每条边都指向具体任务卡而不是整个 Phase（G-06）；拆卡后同步更新本节与 [`plan-status.md`](plan-status.md)。

- `<TASK-01> -> <TASK-02>`
- `<TASK-01> -> <TASK-03>`

**并行优先排程（强制）**

- 编制计划时先画卡级依赖图（DAG），优先拆出并冻结公共契约，让独立实现、测试夹具和文档可同时启动。只为必需的上游产物、实现写集（I）冲突或强制安全与验收门加边。I 相交先拆分写集，仍相交时按 G-10 仅在冲突卡之间添加最少的顺序边或归并到唯一集成卡。不得按编号、阶段或 Wave 整批等待。
- 按可启动顺序排卡，优先安排能解锁更多下游的卡和关键路径上的卡。前置产物已核验、开工门通过且写集无冲突即派发。主控预留独立评审和终审资源，在授权、算力、内存与隔离环境上限内尽量填满执行槽位。每次交接、阻塞或槽位释放后立即重算就绪队列并补派。
- 写明首批可派卡 `<ID 列表>`、预计峰值并行数 `<并行执行的卡数及资源依据>` 和关键路径 `<ID 链>`。逐卡填写并行排程表，每条串行边都要说明原因。若只能串行，列明具体限制及解除条件。

| 卡 ID | 直接前置与开工判据 | 实现写集与不可并行原因 | 可并行卡 | 负责人及 Agent 类型 | 交接产物与解锁卡 |
|---|---|---|---|---|---|
| `<ID>` | `<卡/DEP/门或无>` | `<I、冲突卡或无冲突>` | `<ID 列表或无>` | `<负责人、外部 Agent 或 subagent>` | `<可复验快照、证据、下游 ID>` |

### 依赖登记表

本计划外的一切依赖关系（其它计划、跨仓 `../mega2`、外部服务、人工审批、上游 revision）以及本计划向外移交的范围，都必须先在此登记才能被任务卡引用（G-06）。`direction`：`incoming` = 等待外部产物；`outgoing` = 向外移交范围。

| ID | direction | 类型 | 对象 | Owner | 产物与可用性判据 | 证据 | 超时与失败策略 |
|---|---|---|---|---|---|---|---|
| DEP-01 | `<incoming / outgoing>` | `<跨计划 / 跨仓 / 外部服务 / 审批 / 上游 revision>` | `<plan-YYYYMMDD[-<words>]#TASK-ID / ../mega2 / 外部对象>` | `<负责人/系统/接收方>` | `<交付什么、如何判定可用>` | `<file:line / commit / URL + 核对日期>` | `<等待上限、超时后降级或回落路径>` |

### 发布分组与并发窗口

默认每张卡独立发布（G-07）。G-08 的不可分割家族或 G-12 的具名用户指令计划级单次发布须在此预登记并由成员卡 `Release boundary` 引用；采用 G-12 时必须逐字记录用户指令与日期。

| ID | 成员 | 唯一发布点 | 窗口规则 | 失败回滚顺序 | 理由 |
|---|---|---|---|---|---|
| REL-01 | `<G-08 家族子卡 / G-12 整份计划成员及随组 no-release 卡>` | `<唯一 release TASK-ID>` | `<不推送窗口，或 G-12 megaui 成员逐卡推送窗口：成员不改版本面、不推 tag、不建 Release>` | `<发布前按依赖逆序撤回（只前滚卡除外）；发布后按 ER-10 前滚>` | `<G-08 不可分割理由 / G-12 用户原话与日期>` |

**并发声明:** `<见并行排程表，逐项列出并发组或串行原因>`（G-10）

**发布者:** `<负责 megaui 推送与 ci.yml 跟踪、以及双仓发布与 docker.yml 跟踪的唯一 Agent/人>`（ER-12）

**发布窗口顺序:** `<按依赖与 REL-* 列出发布窗口顺序；同一时刻只允许一张卡处于发布窗口内>`

#### 多 Agent 并行开发与预审编排协议

多卡并行计划必须遵循上述排程原则，可按以下五项规程组织 Agent 舰队与预审流水线，作为 `ER-05` / `ER-12` / `G-10` 的操作细则（不削弱 `CMD-01..07`、ER-04、ER-13 与双仓发布门）：

1. **角色分层与同 Session Agent 优先调度（Rex-First）：**
   - **主控协调者 / 单一发布者：** 独占主工作区的串行合入、精确签名提交、索引更新与发布窗口权；负责批拆任务、独立复验与产物落盘，禁止并行 Agent 直接改动主工作区。
   - **并行实现与修复舰队（Fleet Agents）：** 优先调度同 Session 获准使用的外部 Agent 槽位（例如 Pi / Grok / Hermes / OpenCode 等）承担多卡并行实现、预加固与预审意见修复；外部槽位不足或不可用时，立即启动获准的内建子 Agent（subagent）补位，每张在执行的卡由一名 Agent 独占写集。
   - **独立并行双预审槽位（Dual Pre-Review Slots）：** 每张卡合入前由相互独立、不同模型/工具的双方审查者（如多路并发 Codex + Claude 槽位）对同一隔离评审载荷并发执行预审；同时预留至少 1 路独立串行槽位（如 `Slot 0`）专用于合入后终审与联调/实机 `ER-05`，避免与大批量并行预审相互阻塞。
2. **隔离沙箱、写集互斥与独立复验落盘：**
   - 所有并行实现、修复与双预审必须在**仓库外隔离沙箱**（如 `/tmp/<plan>-orch/` 下按批次隔离的工作目录）中基于不可变基线快照执行；严禁多个并行 Agent 共写同一目录或直接修改主工作区。
   - 就绪且 `Implementation write set` 互不相交（G-10）的卡可跨 Wave 并行。只对必要的依赖链或写集冲突段顺序执行，每卡交接独立快照，分支一旦解锁即可交给不同 Agent。
   - 并行 Agent 只交付沙箱产物与结构化完成哨兵（`.md` + `.done`），**不得直接执行主分支提交**；必须由主控协调者独立复验（typecheck / lint 含 `//#lint:deps` / build / 守卫脚本 / 严格写集边界 / 零临时残留 / 隔离 Vitest 单测）全部通过后，再安装至标准预加固与批次目录供预审或串行合入。
3. **预审轮次上限与 `P0 == 0` 强制延期底线：**
   - 普通任务卡的并行双预审默认收敛上限为 **10 轮**（计划或用户另有授权的高风险卡可另设更高上限）。
   - **`P0 == 0` 硬底线（`P0-EXTENSION`）：** 当达到第 10 轮及之后任一轮时，若任一审查者仍报告 **`P0 > 0`**（或缺失可解析的 `P0` 计数，按 fail-closed 视为未清零），预审**必须自动延期继续**，直至双方均确认 **`P0 == 0`**。
   - **达限收口条件：** 一旦在 `≥ 第 10 轮` 确认 **`P0 == 0`**，完成该轮剩余 P1/P2 修复并通过主控独立单测、静态/构建门与写集复核后，即可定稿收敛（记为 `R10-Final` / `R<N>-Final`）并进入串行合入队列；第 10 轮前提前达成双方 `PASS`（`P0=0`、`P1=0`）则立即提前收口。
4. **单卡原子提交 + 按 Wave 批次实机验证与终审：**
   - **单卡原子提交：** 合入主分支前每张卡均须独立通过自身适用静态/构建门、严格写集与守卫检查及隔离单测（`ER-04` A/B 门），并以单卡精确签名提交落入历史（`ER-07` / `GC-12`）。
   - **按 Wave 批次合并重型实机验证与终审：** 耗时较长的全栈容器/Docker 联调冒烟、全量 Playwright E2E 与合入后终审 `ER-05`，可在计划预划定的 **Wave 批次末端节点（Wave Tip）** 对该 Wave 全部已合入卡片的组合最终树统一执行一次完整实机验证与终审；若 Wave 验证或终审失败，只冻结受影响卡（尚未定位时取该 Wave 全部卡）、其直接与间接下游及相关集成、发布窗口，直至修复并复验通过。独立卡可继续隔离开发和预审。批次验证须保留全部必需门，不替代收口全量与 D 组 `ci.yml` / `docker.yml`。
5. **编排卫生、活性核验与本地提交红线：**
   - 隔离测试使用独立 `0700` 权限临时 `HOME`/`TMPDIR` 与一次性隔离 PG、禁用缓存/字节码残留、开启严格错误与零静默跳过（`passWithNoTests=false`）。
   - 向外部终端/会话 Agent 派发任务后必须现场核验活性（确认已进入运行态、未退回空 shell 或停留在登录确认页），禁止盲目轮询，优先采用事件通知或固定周期巡检汇报进度。
   - 除非进入已授权的正式推送/发版窗口，并行编排阶段**只做精确本地签名提交，严禁自动 `push`、打 `tag` 或触发外部发布**。

### Phase 0: <基线冻结与前置准备>

**目标:** `<本阶段目标>`

**进入条件:**

- `<前置条件>`

**退出条件:**

- `<阶段完成判据>`

### Phase 1: <实现第一个可交付切片>

**目标:** `<本阶段目标>`

**进入条件:**

- `<前置条件>`

**退出条件:**

- `<阶段完成判据>`

## 任务卡

任务 ID 使用稳定前缀（如 `RN-01`、`FSL-01`、`DOC-01`）。编号被引用后不重排；拆分出的新卡在所属 Phase 末尾追加新编号，**编号顺序不等于执行顺序**，执行以「实施顺序」与各卡 `Dependencies` 为准。废弃或移出的编号保留并标注去向。

### 任务卡粒度规则（强制）

新增或修改任务卡时必须逐条满足 `G-01..G-12`；任一条不满足须先拆分、合并或登记白名单豁免，再进入开工态。

- **G-01 单一行为轴与恢复模式（上限）:** 一张卡只承担一个**可独立恢复**的行为轴。禁止把「DB 迁移 + 后端服务 + 前端页面」或「新功能 + 顺带重构」压进同一张卡。恢复形式在 `Rollback mode` 声明为四种之一：
  - `revert`：纯代码/样式/文档变更，一次 revert 提交即完整撤销（默认）。
  - `forward-only`：已应用的 Drizzle 迁移（`@megaui/database` 无 down 入口）、数据保护/安全过滤不变量或只追加证据记录，只能前滚修复；须写明数据不变量、恢复验证命令与用户影响。
  - `compensating`：对外部服务已有副作用（远端写入、消息发送、对象上传），撤销靠补偿动作；须写出补偿命令与幂等键。
  - `immutable-release`：已推送版本 tag / Docker 镜像 / GitHub Release 不可撤回，只能前滚新版本；须写出降级指引与兼容窗口。
- **G-02 完整可交付（下限）:** 同一行为轴的实现、测试、i18n、文档与 E2E catalog 同步是**同一张卡**的验收内容，禁止拆成「实现卡 / 补测试卡 / 补文档卡」。
- **G-03 条目上限与计数口径:** 上限按 `Task type` 取值，按**独立可失败谓词 / 独立验证门**计数。ER-04 全局强制门和 ER-06 由公开行为触发的同卡必需文档同步门不计入计数（但仍逐文件列写集并验收）；独立文档卡与本卡特有文档语义判据仍计数：

  | Task type | AC 上限 | Verification 上限 |
  |---|---|---|
  | `implementation` / `migration` / `removal` | 8 | 8 |
  | `spike` | 8 | 8 |
  | `docs` / `audit` / `handoff` | 20 | 20 |
  | `release` | 12 | 12（只计聚合守卫、兼容审计、release note 等本卡特有项） |

  计数细则：一条 checklist 中用「且 / 并且 / 以及 / 同时」连接的可分别失败断言按多条计；Verification 中环境前缀与其后命令合为一门，多个独立测试文件/命令按多门计，手工核对按项计。未获白名单 `EX-*` 覆盖的超限必须拆卡。
- **G-04 规模上限（可计数）:** 开工态只允许 `S`、`M` 或已登记的 `L-exception:EX-<n>`；`XL` 永不允许。计数**只统计生产行为落点与生产文件**，不计随附同步集（测试文件、测试夹具、`docs/implementation/*.md`、E2E catalog、`docs/plan/*` 记账文件与 `../mega2` 版本面）：
  - `S`：≤ 2 个具体目录落点、≤ 3 个生产文件，无 schema / API / 公开导出变更。
  - `M`：≤ 4 个具体目录落点、≤ 12 个生产文件，最多一处公开行为或接口变化，仍是单一行为轴。
  - 超出 `M` 为 `L`：默认拆卡；仅不可拆的机械变更（全仓重命名、批量删除、格式化、编译/类型强制同型接线、跨文件同型 API 机械替换）可经具名审批登记 `L-exception:EX-<n>`。
- **G-05 Agent 可独立执行:** 卡内 `Current evidence`、`Acceptance criteria`、`Verification` 与 `Dependencies` 自洽完整，不依赖「见上一卡」式隐式约定。
- **G-06 依赖闭合且无环:** 计划内依赖直接引用任务 ID；计划外依赖先在「依赖登记表」登记 `DEP-*` 再引用。禁止依赖「整个 Phase」。「实施顺序」与各卡 `Dependencies` 必须一致。
- **G-07 发布切片对齐:** 默认一张代码卡（`implementation` / `migration` / `removal`）= 一个独立双仓发布切片；`docs` / `audit` / `spike` / `handoff` 为 `no-release`；多卡共用发布点只允许按 G-08 或 G-12 预登记 `REL-*` 并通过计划评审。
- **G-08 家族卡:** 不可分割上线的一组变更（如公开 surface 删除或 schema 与强耦合 reader 同步上线）拆成各自验收、评审、本地提交的 `family child`，共用唯一 `Task type = release` 的 `family release point`，窗口登记在 `REL-*`。
- **G-09 拆分协议:** 拆分已引用卡时原编号留给主轴，新子卡在所属 Phase 末尾追加新编号，双向声明拆出关系，并同步实施顺序、依赖表、发布分组、追溯表、测试矩阵、里程碑、风险表、修订历史（UTC 时间）与 [`plan-status.md`](plan-status.md)。
- **G-10 写集与并发:** 每卡声明 `Implementation write set`（I）与 `Release write set`（R）；协调写集（C）由发布者维护。
  - **共享记账文件：** 按 `AGENTS.md`「计划维护」，megaui 计划文件、`plan-status.md` 与 `README.md` 由各卡在自己的精确提交中更新，因此列入每卡 `Implementation write set`，同计划任务卡天然串行（补顺序边）。
  - **I–I 相交：** 禁止并发，无 waiver 通道（补顺序边或合并到唯一集成卡）。
  - **I–R 相交：** 串行发布窗口内 R 为写锁；**R–R 相交：** 由 ER-12 串行化。
- **G-11 任务类型:** `implementation` | `migration`（Drizzle 仅前滚，含 `migrate.test.ts` 前滚/重跑/中断恢复与 GC-15 角色核对）| `removal`（先有弃用窗口证据或具名例外）| `spike`（零生产改动，按时间箱判规模：`S` ≤ 0.5 人日、`M` ≤ 2 人日）| `audit` / `docs`（只读或文档收敛，按产物数/人日判规模：`S` ≤ 5 文件或 ≤ 0.5 人日、`M` ≤ 15 文件或 ≤ 2 人日）| `release`（发布点或终态仅证据收口卡）| `handoff`（跨计划移交）。
- **G-12 具名用户指令的计划级单次发布（含 megaui 成员逐卡推送变体）:** 仅当用户对本计划明确指示末尾只发布一次双仓版本时启用，须在 `REL-*` 逐字登记用户原话与日期、全部成员、唯一末尾 `Task type = release` 发布点、窗口规则与失败恢复顺序，并通过计划评审。
  - **标准不推送窗口：** 成员逐卡本地验收、评审并精确本地提交，末尾发布点统一推送并执行一次双仓发布。
  - **megaui 成员逐卡推送变体：** 当全部成员卡只修改 megaui 且用户同时指示成员逐卡推送 `main` 时启用。成员逐卡通过本地门与 ER-05 `PASS` 后精确提交并推送 megaui `main`，等待 `ci.yml` / `quality` 为 `success`（不改版本面、不推 tag、不建 Release）；`C/D coverage from` 代码成员写 `<唯一发布点 ID>`，随组 `no-release` 卡写 `self + <唯一发布点 ID>`。**记录链：** 上一张卡推送后才产生的提交确认与 `quality` run 结果由下一张卡提交补记到「实施证据汇总」与 `plan-status.md`，最后一张成员卡由唯一发布点在 megaui 的记账提交补记；唯一发布点在最终树上重跑全量与聚合守卫并完成双仓同版本发布（两仓 `docker.yml` D 必须实际成功，不可延期）；组外必设一张终态仅证据收口 `release` 卡登记发布结果与各卡终态，其自身推送后的 `quality` 结论按「使用规则」终止链末端提交例外由 `plan-status.md` 补记。

#### 推荐拆分维度

| 维度 | 切法 | 典型结果 |
|---|---|---|
| 数据 / 状态轴 | Drizzle 迁移 → `@megaui/engine` 写入与提取 → 读取投影与查询 | 3 张卡 |
| 接口与界面轴 | `@megaui/engine` 服务 → BFF 路由与契约测试 → Web 页面组件与 E2E | 3 张卡 |
| 编辑器轴 | 节点/样式与基础显示 → 按键/字面量保护 → 入口与交互 → 阅读视图 | 3–4 张卡 |
| 生命周期轴 | 新路径上线 → 默认切换 → 弃用窗口 → 旧代码与旧表删除 | 按窗口分卡 |
| 安全轴 | 配置校验 / 角色隔离 → 鉴权 / 来源过滤 → 脱敏与守卫 | 每轴一卡 |

#### 粒度反模式速查

| 反模式 | 症状 | 处理 |
|---|---|---|
| 巨型卡 | `Estimated scope` = L 且无 `L-exception`；AC 超上限且无 `@EX-ID`；并列多个目标 | 按「推荐拆分维度」拆分（G-01/G-03/G-04） |
| 碎片卡 | 「补单测」「补 i18n」「补文档」单独成卡 | 合并回所属行为轴（G-02） |
| 多轴伪装 | 把多个独立断言压进一句或表格以凑数 | 按独立谓词还原计数（G-03） |
| 落点注水 | 把 `apps/`、`packages/` 或仓库根算作一个落点 | 按具体子目录重新计数（G-04） |
| 隐式依赖 | 写「按上一卡约定」而非显式产物与锚点 | 写入本卡或提升为 ADR / GC（G-05） |
| 幽灵验收 | 缺 `CI=true` 导致数据库/迁移测试静默跳过，或零命中守卫不区分 `rg` 退出码 `1` 与 `>1` | 强制 `CI=true` 与 `--reporter=verbose`；零命中用三分支模板（G-05） |
| 假回滚 | 已应用 Drizzle 迁移或已推送保护逻辑仍写 `revert` | 改为 `forward-only` / `compensating` / `immutable-release`（G-01） |
| 并发冲撞 | 两张无依赖的卡实现写集相交 | 补顺序边或合并（G-10 不可豁免） |

#### 字段全局默认与例外

计划在本节声明全局默认值后，任务卡中取默认值的字段可写 `Inherited`；但 `Task type`、`Lifecycle / Acceptance`、`Docs and compatibility impact`、`Rollback mode`、`Implementation write set`、`Version increment`、`C/D coverage from`、`Granularity` 摘要行每卡必填，不可省略；`Deliverables` 对 `docs` / `audit` / `spike` / `handoff` 必填。

- **Release boundary 默认:** `<independent / plan release child of REL-01>`
- **Task type 默认:** `implementation`
- **Rollback mode 默认:** `revert`
- **Migration and rollback 默认:** `N/A：无 schema 迁移`
- **Security and privacy 默认:** `继承 GC-07、GC-11、GC-15`
- **Performance budget 默认:** `继承 GC-10`

**默认覆盖**（非例外，无需审批）：

| 任务 | 偏离的字段 | 取值与理由 |
|---|---|---|
| `<ID>` | `<Rollback mode>` | `<forward-only：Drizzle 仅前滚迁移，无 down 入口>` |

**规则 waiver（`EX-*`，需具名审批）**：仅下表五项可豁免；`G-01`、`G-02`、`G-05`、`G-06`、`G-07`、`G-08`、`G-09`、`G-10`、`G-11`、`G-12` 永不可豁免。

| 可豁免项 | 允许的理由范围 |
|---|---|
| G-03 条目上限（清单型产物） | `docs` / `audit` / `handoff` 清单型产物确需超过 20 条上限，且已写明产物文件清单 |
| G-03 条目上限（**门族型验收**） | `implementation` 或 `migration` 卡的验收本质是同一恢复轴上的机械门族 / 用例清单，按门拆卡会违反 G-01 / G-02。准入条件：① 每条为具名可执行用例或命令，失败即整卡不达标；② 卡内逐条编号枚举；③ 分子如实写作 `n/8@EX-ID`；④ 增减时同批更新 waiver 表与粒度审计表 |
| G-04 规模上限（`L-exception`） | 不可拆的机械变更（全仓重命名、批量删除、格式化、类型系统强制的同型接线、跨文件同型 API 机械替换） |
| ER-07 签名要求 | 仓库策略层面的具名豁免（sign-off-only） |
| ER-04 D 组完成证据 | 远端 CI 配额耗尽或外部运行能力不可用；须由用户或维护者具名批准，逐卡登记受影响 workflow/job 与 `DEFER-*` 债务。**不适用于 G-12 唯一版本 tag 的两仓 Docker D** |

| 例外 ID | 任务（或 `ALL/<作用域>`） | 豁免项 | 理由与补偿措施 | Approver | Review round | 证据 | 有效期 |
|---|---|---|---|---|---|---|---|
| EX-01 | `<ID>` | `<G-03 条目上限>` | `<理由与补偿>` | `<具名审批人>` | `<R-n>` | `<证据>` | `<本计划内>` |

#### 任务卡粒度审计表

计划成稿与每次规范性修订后逐卡汇总 `Granularity` 行，任一列不达标即不得开工：

| 任务 | type | axis | recovery | complete | self-contained | AC | VER | landing / prod-files | scope | deps | writeset | release | split-from | exception |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `<ID>` | `<Task type>` | `<行为轴>` | `<恢复动作>` | `yes` | `yes` | `<n/上限[@EX-ID]>` | `<n/上限[@EX-ID]>` | `<n>/<n>` | `<S/M/L-exception:EX-n>` | `<TASK-ID/DEP-ID/none>` | `<no-overlap/序列化于 ID>` | `<independent/REL-n family child/REL-n family point/REL-n plan child/REL-n plan point/no-release>` | `<ID/N/A>` | `<EX-ID/N/A>` |

#### Verification 判定口径

- **零命中守卫必须区分「无命中」与「命令失败」：** `rg` 退出码 `0` = 有命中、`1` = 零命中、`>1` = 执行失败。禁止裸用 `! rg ...`；一律使用三分支模板：
  ```bash
  if rg -n "<pattern>" <paths>; then
    echo "FAIL: forbidden pattern found"; exit 1
  else
    rc=$?
    if [ "$rc" -ne 1 ]; then echo "ERROR: rg failed with exit $rc"; exit "$rc"; fi
    echo "OK: zero hits"
  fi
  ```
- **Vitest 与 Playwright 报告要求：** 代码卡的 Vitest 验证命令统一带 `--reporter=verbose`，确保卡内每个具名用例出现、通过且零跳过；按名称过滤运行（Vitest `-t`、Playwright `-g`）只用于调试定位，验收以整文件运行报告为准。
- **禁止静默跳过数据库与迁移测试：** `packages/database` 迁移测试、`packages/engine` DB 集成测试与 `apps/web/tests/contract` 契约测试在缺少 `DATABASE_URL` 或 Docker 时本地默认跳过；验收命令必须带 `CI=true`，缺少前置时硬失败。
- **新增用例标注 `(new)`：** 新增测试文件、夹具或 spec 须标注 `(new)`，E2E spec 同步登记 `catalog/<spec>.md` 与 `TEST-CATALOG.md`。

### Task <ID>: <任务标题>

**Task type:** `<implementation | migration | removal | spike | audit | docs | release | handoff>`（G-11）

**Lifecycle / Acceptance:** `<pending | in-progress | blocked | done>` / `<空 | locally-accepted | remote-pending | complete>`（ER-04）

**Description:** `<要做什么、为什么、现实影响。一句话点明本卡唯一行为轴。>`

**Out of scope:** `<逐项列出本卡明确不做的内容及归属：「由 <ID> 承接」/「已登记 DEFER-...」/「永久非目标，理由 …」。>`

**Current evidence:**

| 事实 | 证据 |
|---|---|
| `<当前实现或缺口>` | `<file:line / test / ../mega2@sha>` |

**Acceptance criteria:**

- [ ] `<用户可见或系统行为判据>`
- [ ] `<BFF/API、schema 或错误契约判据>`
- [ ] `<失败路径与边界条件判据>`
- [ ] `<ER-06 同卡强制门：Docs and compatibility impact 清单中每个受影响文档均已交付并验收；不计入任务卡特有 AC 上限>`

**Verification:**

- [ ] `<exact command>`
- [ ] `<exact command>`
- [ ] `<manual/sanitized evidence, if required>`

**Full-suite trigger:** `<none | T-<n>: <命中依据> | N/A>`（ER-13；不计入 `Verification` 条目上限）

**Dependencies:** `<无 / 本计划 Task ID + 消费的具体产物 / 依赖登记表中的 DEP-ID>`（G-06）

**Deliverables:** `<docs / audit / spike / handoff 卡必填产物清单；代码卡写 N/A 或具体交付物>`

**Implementation write set:** `<本卡代码、测试、夹具、ER-06 文档、以及按 G-10 同提交更新的 docs/plan/<本计划>.md、docs/plan/plan-status.md、docs/plan/README.md>`（G-10）

**Release write set:** `<Inherited（= ../mega2/Cargo.toml version + ../mega2/Cargo.lock）/ N/A（family child / plan release child / no-release / 终态仅证据收口 release 卡）>`

**Files likely touched:** `<apps/...>, <packages/...>, <docs/...>`（估计值；并发判定以 `Implementation write set` 为准）

**Docs and compatibility impact:** `<每卡必填：逐文件列出 docs/implementation/*.md、docs/configuration.md、env.example、.env.test.example、README*.md、apps/web/tests/e2e/catalog/<spec>.md 与 TEST-CATALOG.md；或 N/A + 理由>`（ER-06）

**Rollback mode:** `<revert | forward-only | compensating | immutable-release>`（G-01）

**Migration and rollback:** `<N/A 或 Drizzle 前滚迁移号、数据不变量、重跑与中断恢复验证命令、用户影响>`

**Security and privacy:** `<继承 GC-07、GC-11、GC-15 或具体认证/授权/脱敏/角色约束>`

**Performance budget:** `<继承 GC-10 或数据规模、SQL 次数、渲染/内存断言>`

**Estimated scope:** `<S / M / L-exception:EX-<n>>`（G-04）

**Version increment:** `<patch | minor | major | N/A>`（ER-08）

**Release boundary:** `<independent | family child of REL-<n>（k/n）| family release point of REL-<n> | plan release child of REL-<n> | plan release point of REL-<n> | no-release>`

**C/D coverage from:** `<self | <TASK-ID> | self + <TASK-ID>>`（ER-04）

**Granularity:** `type=<Task type>; axis=<唯一行为轴>; recovery=<单一恢复动作>; complete=<yes>; self-contained=<yes>; AC=<n>/<上限>[@EX-ID]; VER=<n>/<上限>[@EX-ID]; landing=<n>; prod-files=<n>; scope=<S|M|L-exception:EX-n>; deps=<none|TASK-ID,…|DEP-ID,…>; writeset=<no-overlap|序列化于 TASK-ID>; release=<independent|REL-n family child|REL-n family point|REL-n plan child|REL-n plan point|no-release>; split-from=<TASK-ID|N/A>; exception=<EX-ID[,EX-ID…]|N/A>`

## 测试矩阵

本表登记本计划最终必须覆盖的测试维度与资源清理方式：

| 类别 | 必须覆盖 | Target / command | 资源与清理 |
|---|---|---|---|
| 单元 | `<纯逻辑、UI 组件、i18n、adapter>` | `<pnpm vitest run <path> --reporter=verbose>` | 无外部资源 |
| 集成（DB） | `<@megaui/engine 服务与 PG 事务>` | `<CI=true DATABASE_URL="$PG_URL" pnpm vitest run <path> --reporter=verbose>` | 一次性隔离 Postgres，结束后销毁 |
| 迁移 | `<Drizzle 前滚、重跑幂等、中断恢复>` | `<CI=true pnpm vitest run packages/database/src/migrate.test.ts --reporter=verbose>` | 测试自建 Docker Postgres |
| 契约 | `<BFF 路由、mega2 客户端契约>` | `<CI=true pnpm vitest run apps/web/tests/contract/... --reporter=verbose>` | 测试自建隔离夹具 |
| 守卫 | `<包依赖方向、密钥、品牌、链接、仓库守卫>` | `<pnpm run lint:deps && pnpm vitest run tests/guards/...>` | 无外部资源 |
| E2E | `<页面交互、协作、端到端流程>` | `<pnpm exec playwright test <spec> 或联调栈脚本>` | 专属联调栈/子进程，成功与失败均清理 |
| 安全 / 性能 | `<fail-closed、角色隔离、查询/渲染预算>` | `<指定用例>` | 同上 |

## 追溯表

| 任务 | 来源/证据 | megaui 落点 | 文档/兼容动作 | 指定测试 |
|---|---|---|---|---|
| `<ID>` | `<GAP-01 / file:line>` | `<apps/... / packages/...>` | `<docs/implementation/... / TEST-CATALOG.md>` | `<test file>` |

## 里程碑验收与回滚

| 里程碑 | 完成条件 | 发布/证据 | 回滚或前滚 |
|---|---|---|---|
| M0 | `<基线冻结与前置解除>` | `<commit / quality run>` | `<N/A 或前滚>` |
| M1 | `<核心切片交付>` | `<version / tag / Release / Docker D>` | `<revert / forward-only>` |

### 故障恢复矩阵

| 故障点 | 可接受残留 | 恢复动作 | 禁止结果 |
|---|---|---|---|
| `<Drizzle 迁移中断 / 双仓发布中断>` | `<明确说明>` | `<恢复步骤与验证命令>` | `<半迁移状态 / 移动已推 tag / 绕过 release-gate>` |

## 风险登记

| 风险 | 影响 | 缓解 | 任务 |
|---|---|---|---|
| `<风险>` | `<高/中/低 + 影响>` | `<测试/设计/门禁>` | `<ID>` |

## 性能与容量摘要

| 操作 | 单次成本 | 累积成本 | 预算/上限 | 验证 |
|---|---|---|---|---|
| `<操作>` | `<O(...) / SQL 条数>` | `<O(...)>` | `<阈值>` | `<测试文件与用例>` |

## 兼容与文档收口

- [ ] `docs/implementation/*.md` 相关事实源文档已同步，或说明 `N/A`。
- [ ] `docs/configuration.md`、`env.example` 与 `.env.test.example` 已同步，或说明 `N/A`。
- [ ] `README.md` 与 `README.zh.md` 已同步，或说明 `N/A`。
- [ ] `apps/web/tests/e2e/TEST-CATALOG.md` 与受影响 `catalog/<spec>.md` 已同步，或说明 `N/A`。
- [ ] `bash scripts/check-docs-links.sh` 退出码 0，且 `#片段` 与 E2E catalog 相对链接已人工核对。
- [ ] [`plan-status.md`](plan-status.md) 与 [`README.md`](README.md) 已同步本计划最终状态。

## 实施证据汇总

按本模板「使用规则」，本计划不新建证据文件；各卡执行后在下表逐行登记，时间用 `YYYY-MM-DD HH:MM:SS UTC`。

| 任务 | 时间（UTC） | review 结论 | Verification 摘要（命中 / 通过 / 跳过） | 文档门逐文件核对 | 提交 SHA | 推送门（`ci.yml` / `quality` run ID 与结论） | 发布与其它（版本、tag、Release、两仓 `docker.yml` run ID） |
|---|---|---|---|---|---|---|---|
| — | 尚未执行 | — | — | — | — | — | — |

## Review log

Result 只允许 `PASS` 或 `FAIL`。`FAIL` 必须列出 P0/P1 条目并在下一轮复审关闭；P2 可由具名责任人书面接受为 residual risk，但不改变本轮 `FAIL` 记录（ER-05）。

| Round | Scope | Result | P0/P1 | P2 处置 | Evidence |
|---|---|---|---|---|---|
| R1 | `<files/tasks>` | `<PASS / FAIL>` | `<条目与关闭状态>` | `<修复 / 具名接受人>` | `<review 记录 / 复审轮次>` |

## 非目标与延后项

| ID | 延后内容 | 原因 | 重启条件 | 承接位置 |
|---|---|---|---|---|
| DEFER-<PREFIX>-01 | `<内容>` | `<原因>` | `<何时重启>` | `<新日期计划 / ADR>` |

## 完成判据

计划只有在以下条件全部满足后才能标记完成：

- [ ] 所有任务卡满足粒度规则 `G-*`：无未登记的 L 例外、无 XL 卡、无碎片卡、无未登记的合并发布例外、实现写集冲突均已消解；「任务卡粒度审计表」已填齐。
- [ ] 所有非延后任务的 acceptance criteria 已满足，且 `Lifecycle=done` **且** `Acceptance=complete`（ER-04）；停在 `remote-pending` 或 `blocked` 的卡均已闭环或正式登记 `DEFER-*`。
- [ ] 所有任务的 Verification 命令已运行并登记结果，必需用例零跳过。
- [ ] **计划完成门 / 全量收口门（ER-13）：** 在最终候选树上 `pnpm turbo run typecheck`（`CMD-01`）、`pnpm turbo run lint`（`CMD-03`，含 `//#lint:deps`）、`CI=true DATABASE_URL="<一次性隔离 PG>" pnpm vitest run`（`CMD-05`）、`pnpm turbo run build`（`CMD-02`）及 CI 静态守卫脚本（`scripts/check-*.sh`）全绿，适用 E2E 套件通过；全量暴露的 Bug 已全部前滚修复并重跑至全绿。
- [ ] 必要的文档、i18n、配置样例与 E2E 目录同步已完成。
- [ ] 必要的 Drizzle 迁移、回滚/前滚与故障恢复验证已完成；每张卡的 `Rollback mode` 已验证或登记不可验证的原因。
- [ ] 代码 review 最终结论为 `PASS`，P0/P1 全部关闭。
- [ ] 如有双仓发布要求：已按 `AGENTS.md`「双仓同版本发布」递增 `../mega2/Cargo.toml` 版本面（工具链刷新 `Cargo.lock`），两仓质量门全绿，同名标注 tag `v<version>` 与人工 GitHub Release 已创建，两仓 `docker.yml`（`release-gate` / `build` amd64 & arm64 / `docker`）全部 `success`（启用 G-12 时确认恰只执行一次版本发布，且唯一版本 tag 的 Docker D 不可延期）。
- [ ] 本计划未新建证据文件或证据文件夹；验收摘要、计数、提交 SHA、run ID 与门结果均写在「实施证据汇总」内（终止链末端提交的 D 组结果按例外由 [`plan-status.md`](plan-status.md) 补记）。
- [ ] 「修订历史」已记录成稿后的全部规范性变更（G-09），新行带 UTC 时钟时间。
- [ ] [`plan-status.md`](plan-status.md) 与 [`README.md`](README.md) 已同步本计划的最终状态。
