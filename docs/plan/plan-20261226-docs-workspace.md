# Doc 工作区与双仓 v0.45.16

## 发布分组与并发窗口

REL-01 · G-12 · 2026-12-26 UTC 用户指令

> 改为 #mega2/templates 标签，把 desk 的样式对齐 Roamresearch 的 desk 样式，Link Graph 样式对齐 Roamresearch graph 样式，包括 Graph 默认是工作区的 100%， 然后把延期开发的计划都进行完成，最后和 mega2 一起双门发布 0.45.16

> 还要包括 Imagine 和 Shared with Me，全部完成后再发布

唯一发布点 DW-10，Task type=release，Version increment=patch +1，Release write set 为 Mega2 的 Cargo.toml 和 Cargo.lock，MegaUI 仅与同名标注标签同步。两个既有 main 基线为 MegaUI 2574307、Mega2 18de7cd。授权范围为本轮 Doc、关联的设置与界面修复和双仓发布。排除无关改动。所有成员均在不推送窗口内，版本号与发布写集均为 N/A，Release boundary=plan release child of REL-01，C/D coverage from=DW-10。按表逐项校验、审查、精确签署。全部成员完成前不得推送、打标签或发布。全程单一发布者串行执行，禁止强推。

## 修订与审查

2026-12-26 16:16:20 UTC · v0.1 · 在既有本地工作后登记，原始修改均未提交或发布。逐项重核已有代码和验证结果，不追认未执行的验收。计划审查检查成员依赖、明确的数据保留策略与同版本单次发布边界。代码和最终验收单独记录。

## 成员及验收

| ID | 类型 | 工作范围及验收 | 依赖 |
|---|---|---|---|
| DW-01 | implementation | 搜索输入框、快捷键样式、普通设置隐藏 Bot Grants，保留底层 API。核对导航测试及样式 | 无 |
| DW-02 | migration | 文档生命周期、90 天保留、块评论、分享及来源块回填，PG 验证恢复冲突、权限与过期 | 无 |
| DW-03 | implementation | 账号偏好、每日模板及日期解析。既有文档不可被模板覆盖 | DW-02 |
| DW-04 | implementation | 月历、日记流、任务与日期跳转。验证闰日和协作保存 | DW-03 |
| DW-05 | implementation | Desk、Graph 与 Doc 入口。核对工作集恢复、图谱尺寸及导航 | DW-03、08 |
| DW-06 | implementation | Imagine、账号内置扩展和间隔重复，验证子树白板保存与复习状态 | DW-02, DW-03 |
| DW-07 | implementation | 大纲移动、协作收敛、序号、格式、代码块、分割线及撤销，验证 Yjs、Lexical 及浏览器操作 | 无 |
| DW-08 | implementation | 归档格式、附件、反向链接原地编辑与快照边界，验证迁移及权限 | DW-02, DW-07 |
| DW-09 | docs | 复核 32 条 DEFER-RN、跨模块验收、文档和索引。无独立发布 | DW-01..08 |
| DW-10 | release | 双仓唯一发布及远端结果 | DW-09 |

## 执行与恢复

每个实现成员 A 运行相关单元、契约或隔离浏览器用例，B 核对受影响包的类型、构建、lint 和依赖边界。文档同步在 MegaUI docs/implementation/document-page-features.md、bot-delegated-api.md、E2E 目录和计划索引。Mega2 无运行接口、环境变量或配置变更。C 先完成 MegaUI 最终树全门，再核对 Mega2 补丁升版并按 AGENTS 执行 nightly 格式、全特性 Clippy、加载环境的全量测试及两项构建。逐提交核对签名、DCO、远端引用。D 复核最新 main 的 ci.yml 和 repository-gates.yml；双仓本地验证标签，再顺序推送并验证两个远端标签，发布手写说明，检查双方 docker.yml、release-gate 及部署结果。发布前问题停止并在源头修正。已公开变更只前滚，不重写已发布引用。远端门未闭合不能报完成。

## 评审结论与修订记录

2026-12-26 16:33:46 UTC · v0.2 · Codex 计划复核 PASS。G-12 使用本地成员窗口。基础数据库先于读写入口，生命周期清理由迁移和服务共同负责。已有删除记录在 0045 执行时起算，手工永久删除需要作者确认。Imagine 大纲与块图分开存储，扩展仅限已审内置类型。范围复核依据 MegaUI 的 plan-20261126-docs-editor-input-backlinks.md，保留原台账的历史判定。没有独立推出其他功能版本。

## 实施写集与兼容性

路径以 MegaUI 为根。W 为 apps/web，D 为 W/app/[lang]/workspace/docs，C 为 D/components，U 为 packages/ui/src/content/editor，E 为 packages/engine/src/services/docs。各成员在同一次提交同步本仓本计划、plan-status.md 与 README.md。跨模块测试与用户手册由 DW-09 汇总。未新增环境变量或需用户配置的部署参数，各卡的配置指南、env.example、.env.test.example 及双语根 README 均无变化。

| 成员 | 实施写集 | 文档与兼容影响 |
|---|---|---|
| DW-01 | settings-nav、command-palette、mega.css、navigation-readiness | docs/implementation/bot-delegated-api.md，保留直达和 API 的原鉴权 |
| DW-02 | packages/database 中 0045、journal 与 mega-docs，E 中 docs、workspace、comments、links 及 docs.test，packages/core/src/types、doc-copy，W/instrumentation | 新迁移先行，旧数据保留整期。回收站、块评论和共享在 DW-09 说明 |
| DW-03 | W/lib/adapter/handlers/docs、C/doc-query、doc-finder、doc-desk、desk.module、doc-extensions、D/calendar/days、U/plugins/templates、packages/i18n 对应词条、W/tests/unit/doc-discovery | 服务端处理账号偏好，接受旧标签，DW-09 说明日期解析与模板 |
| DW-04 | D/calendar 的页面和样式、C/doc-panels | DW-09 日历与日记，保持已有日期页面 |
| DW-05 | D/graph、D/page、C/docs-filter、docs-sidebar、doc-share-dialog、doc-library-list、D/trash、W/package.json、pnpm-lock.yaml | DW-09 工作台、全屏图谱、与我共享和恢复。保留显式协作者角色 |
| DW-06 | D/imagine、D/extensions、C/doc-activity、doc-views、doc-board、doc-utilities.module | DW-09 内置扩展、复习和白板，原块图不覆盖 |
| DW-07 | U 下除 templates 外的本次更改、reader-core、mega-outliner.css、packages/core/src/embed-subtree | DW-09 大纲键位、粘贴、裁剪序号。公开入口移除旧嵌套列表插入函数，仓内旧夹具仍走内部路径 |
| DW-08 | D/[docId]/page、C/doc-references、doc-transfer、doc-portable、doc-formats、W/tests/unit/doc-formats | DW-09 迁移格式、反链和历史正文边界 |
| DW-09 | docs/implementation/document-page-features.md、W/tests/e2e 的 workspace-docs-discovery.spec.ts、catalog/workspace-docs-discovery.md、TEST-CATALOG.md | 登记使用限制、部署顺序和跨账号协作验证 |
| DW-10 | Mega2 Cargo.toml、Cargo.lock，双仓本计划与索引 | 无额外接口变更，发布说明提示迁移顺序、公开接口和清除策略 |

## DEFER-RN 覆盖核对

| 原编号 | 功能及判据 | 验收归属 |
|---|---|---|
| 01、02、03、04 | 动态查询、属性表、模板子树复制、别名与命名空间。保留已有查询和标题语义 | DW-03、06 |
| 05、06、07、08 | 可编辑嵌入与多侧栏、反链筛选和就地编辑、未链接提及转链、历史来源块回填 | DW-02、04、08 |
| 09、23 | 多日流、月历、自然日期、日记和日期引用。翻月不建页 | DW-03、04 |
| 10、29、30、31、32 | 代码块转换、围栏和高亮、选区工具栏与复合格式、分隔线和代码旁图片 | DW-07 |
| 11、15、21 | 删除与协作失效、同名冲突恢复、永久删除和 90 天到期 | DW-02、05 |
| 12、22 | Markdown、Roam JSON 和页面树 EDN、批量与附件、浏览器打印 PDF | DW-08 |
| 13、14 | 交互图谱、看板、公式、图表、媒体、内置扩展和间隔重复。键盘折叠聚焦与待办、块评论、回应与版本 | DW-02、05、06、07 |
| 16、20、28 | 移除公开旧入口，缺正文快照停读，裁剪保留原序号 | DW-07、08 |
| 17、25 | 入向未链接提及复用已有限界索引和权限检查，逐条与选择性转链 | DW-08、09 |
| 18、19、24、26、27 | 批量缩进、移动、拖拽、选区删除复制、并发移动收敛、镜像撤销隔离 | DW-07、09 |

## Review log

2026-12-26 16:33:46 UTC · 初审发现路由兼容类型、Desk 操作名歧义、开关异步反馈、白板删除后读取、全篇与首块存储冲突及拖拽读上下文问题。分别补丁并复测。实际验收与最终审查分开登记。

## 实施证据

2026-12-26 16:41:43 UTC · v0.3 · 复核 PASS。按 DW-01、02、03、04、07、08、05、06、09 排序，优先提供日期助手、Desk 样式及列表使用的导出组件。此修订不扩展功能范围。

初始状态为 Lifecycle=in-progress，Acceptance=pending。当前状态见文末 DW-10 记录。

2026-12-26 16:41:43 UTC · DW-01 · Lifecycle=in-progress · Acceptance=locally-accepted · Codex ER-05 PASS。核对普通设置仅移除导航，原授权路径、撤销 API 和鉴权保留。快捷键组件获得独立横向间距，搜索栏预留关闭按钮位置。navigation-readiness 和 navigation-compat 通过。 组合树 typecheck 12/12、lint 13/13（含依赖方向）、build 12/12、diff 检查均通过。前序签名提交 71e87773bf39c154311b495b1f013a70789e7a46。C/D 待 DW-10。

2026-12-26 17:09:49 UTC · DW-02 · Lifecycle=in-progress · Acceptance=locally-accepted · Codex ER-05 PASS。全量 CI=true、单 worker、独立 PostgreSQL 的 pnpm vitest run 通过 4203 项，沿用 5 项跳过，0 失败（DW-02..09 共享）。复核可见性、作者恢复与清除、协作者角色、恢复后 epoch、索引与评论级联。隔离数据库验证删除 400 天和 20 天的旧记录均由迁移日起算，未删除行不受影响。docs.test 验证权限、冲突恢复、过期、来源块重复回填及删除后活动和白板不可读。 组合树 typecheck 12/12、lint 13/13（含依赖方向）、build 12/12、diff 检查均通过。前序签名提交 14a26bb319eb9881297358d84b42574c4ace23e1。C/D 待 DW-10。

2026-12-26 17:10:08 UTC · DW-03 · Lifecycle=in-progress · Acceptance=locally-accepted · Codex ER-05 PASS。按账号解析偏好，旧标签兼容。核对日期重复创建、闰日、模板内部引用、日期检索。doc-discovery 和真实服务日记用例通过。 组合树 typecheck 12/12、lint 13/13（含依赖方向）、build 12/12、diff 检查均通过。前序签名提交 c057b4e29310d082a4c09c9931dc1a1f01842617。C/D 待 DW-10。

2026-12-26 17:10:27 UTC · DW-04 · Lifecycle=in-progress · Acceptance=locally-accepted · Codex ER-05 PASS。浏览翻月无写入，首次建页复制模板，聚合任务和引用，多篇日记保持独立自动保存。Chrome 闰日、连续编辑与去重通过。 组合树 typecheck 12/12、lint 13/13（含依赖方向）、build 12/12、diff 检查均通过。前序签名提交 20e67274c15b8efe00c31110b5efb66b45c5e85e。C/D 待 DW-10。

2026-12-26 17:10:46 UTC · DW-07 · Lifecycle=in-progress · Acceptance=locally-accepted · Codex ER-05 PASS。复核编辑器选择、拖放、历史、代码、公开入口和裁剪序号。并发副本一致和分歧用例通过。Chrome 验证父块拖放、缩进提升删除、折叠、TODO、工具栏、分割线、复制和撤销。模拟上传响应后核对原代码文本及 ID 与独立图片。 组合树 typecheck 12/12、lint 13/13（含依赖方向）、build 12/12、diff 检查均通过。前序签名提交 33b808cc4249a0bf0a422308fc95b707003c2abc。C/D 待 DW-10。

2026-12-26 17:11:05 UTC · DW-08 · Lifecycle=in-progress · Acceptance=locally-accepted · Codex ER-05 PASS。核对导入大小、预览确认、EDN 拒绝执行表达式、同批块引用、附件 URL 前缀和快照正文缺失。doc-formats 及 Chrome 导入导出、反链编辑用例通过。 组合树 typecheck 12/12、lint 13/13（含依赖方向）、build 12/12、diff 检查均通过。前序签名提交 68ede417569f259a598ef5eca56c61a8aec1d927。C/D 待 DW-10。

2026-12-26 17:11:25 UTC · DW-05 · Lifecycle=in-progress · Acceptance=locally-accepted · Codex ER-05 PASS。检查 D3 布局与 React Flow 导航、空图、两档视窗占满工作区、工作集跨设备恢复、双用户分享和回收站恢复及清除确认。浏览器均通过。 组合树 typecheck 12/12、lint 13/13（含依赖方向）、build 12/12、diff 检查均通过。前序签名提交 fbf51247ad40deae0d95d94f0cb2837a17842edf。C/D 待 DW-10。

2026-12-26 17:11:44 UTC · DW-06 · Lifecycle=in-progress · Acceptance=locally-accepted · Codex ER-05 PASS。整篇白板与首块白板隔离。复核扩展注册范围和复习间隔。Chrome 验证导图独立保存、账号设置重载、回答记录、组件及已有画板冲突处理。 组合树 typecheck 12/12、lint 13/13（含依赖方向）、build 12/12、diff 检查均通过。前序签名提交 fa29e784b21df06083ac0bc0a2478c9a00edf928。C/D 待 DW-10。

2026-12-26 17:12:03 UTC · DW-09 · Lifecycle=in-progress · Acceptance=locally-accepted · Codex ER-05 PASS。以记录索引核对 32 项。隔离 Chrome 两份 spec 合计 44 项不同用例通过，含非协作分支两项。专项目标 5 个文件 85 项通过。核对环境占位、品牌、公开资源、凭据、许可证、相对链接。 组合树 typecheck 12/12、lint 13/13（含依赖方向）、build 12/12、diff 检查均通过。前序签名提交 4104111751dd075016c1f6e42511b71bcb990e51。C/D 待 DW-10。

2026-12-26 17:12:44 UTC · 双仓发布点 DW-10 · Lifecycle=in-progress · Acceptance=locally-accepted（A/B），C/D 未闭合。发布前审查 PASS。用户指定 v0.45.16，最近发布均为 v0.45.15，复核两个远端 main 仍与基线一致，两仓 v0.45.16 API 404。MegaUI 产品版本只以标注标签同步。Mega2 仅允许 Cargo.toml 中 mega2 包与自动更新的 Cargo.lock 同步升一个补丁版本。

MegaUI 本地签名和 DCO 核对通过。DW-01 14a26bb319eb、DW-02 c057b4e29310、DW-03 20e67274c15b、DW-04 33b808cc4249、DW-07 68ede417569f、DW-08 fbf51247ad40、DW-05 fa29e784b21d、DW-06 4104111751dd、DW-09 ef9685f7d719。DW-01..09 继承 DW-10 的 C/D。补丁前 A/B 验收为独立 PG、CI=true、单 worker 的 pnpm vitest run 4203 通过、5 项既有跳过、0 失败。隔离浏览器 discovery 40/40 及非协作 edit 4/4。单独复跑 85/85。类型与构建各 12/12，lint 13/13 含依赖边界，8 项原有警告在本次产品写集外。文档链接 264 条通过。占位、品牌、公开资源、凭据和许可证检查通过。MegaUI 的 0045 先迁移后启用新版 Web。双仓远端 CI、标注 tag 解引用、发布说明与镜像结果均待核实。

## DW-10 本地发布检查阻塞

2026-12-26 22:49:31 UTC · REL-01 · DW-10 · Lifecycle=blocked · Acceptance=locally-accepted（仅 A/B）。DW-01..09 仍依赖 DW-10 的 C/D，全部成员保持未发布。

Mega2 只修改包版本、锁文件和计划记录。0.45.16 候选树的 `cargo +nightly fmt --all --check`、`cargo clippy --all-targets --all-features -- -D warnings`、`cargo build`、`cargo build --tests` 通过，未报告警告。两项构建使用 CARGO_PROFILE_DEV_OPT_LEVEL=1。全量门 `source .env.test && cargo test --all` 未通过。未修改测试、忽略项或超时阈值。

| UTC 结束时间 | 全量测试与诊断 |
|---|---|
| 18:07 | 缺少 MEGA2_IT_DB_ADMIN_URL，8 项失败。按 CI 补充进程环境并使用隔离 git-cli，PG 预检通过，下一轮库测试通过。 |
| 18:51 | 3 线程，integration_api_write_trunk 的 import_repo_remove_invalid_paths 报迁移锁失效。该项与 CLI 回环单测复跑通过。 |
| 19:46 | 2 线程，Snowflake 的 k8s_readiness_cross_db_single_worker 和 k8s_readiness_reserved_window_sequence_overflow 失败，串行复查 2/2 通过。 |
| 22:45:36 | 1 线程，TOKIO_WORKER_THREADS=1，RAYON_NUM_THREADS=2。至中止共 4140 通过、1 失败、3 既有忽略。integration_k8s_readiness 为 47 通过、1 失败。其后 12 个集成目标未运行。 |

失败用例 `k8s_readiness_snowflake_join_leases` 在 SharedRecovery::new 的 owner.recover 阶段触发 Mega2 tests/integration_k8s_readiness.rs:1713 的 `cutover failed`。断言只说明子进程未成功退出，无法确定服务或代码根因。22:46:24 UTC 单独执行 `cargo test --test integration_k8s_readiness -- --exact k8s_readiness_snowflake_join_leases` 通过（26.60 秒）。不得合并不同轮次结果代替全量门。

ER-10 默认上限 5 次、总计 30 分钟。Snowflake 相关失败复核及后续串行验证已超过时间预算，停止自动重试。升级对象为 Mega2 Kubernetes readiness / Snowflake 维护者。恢复需获取脱敏的 cutover 失败原因，确认服务状态，独立代码缺陷须另立 FIX 卡。在新验证窗口对最终树重新执行完整 C 检查，全绿后方可继续双仓发布。独立 git-cli 容器、网络及测试目录已清理，保留本地联调服务。

22:48 UTC 复核远端 main 仍为 Mega2 18de7cdc、MegaUI 25743070，最新发布均为 v0.45.15，两仓 v0.45.16 标签查询均为 404。未推送分支或标签，未创建 GitHub Release 或发布镜像，远端质量门和 D 均未执行。

2026-12-27 04:18:38 UTC · DW-10 · Lifecycle=in-progress · Acceptance=locally-accepted。用户要求修复 k8s_readiness_snowflake_join_leases、全量通过后双仓发布。REL-01 新增 Mega2 的 FIX-DW-01 → DW-10，签署提交 2fa9b4f42c343cd32f57cc34c7748a31943a87f4。MegaUI 本地实现和验收提交截至 09bb1999dce8ef632651f593be55cdd1201582e3，其后只补充计划证据。复核通过，未增加生产 API 或更改超时。

2026-12-27 00:35:34 至 04:18:08 UTC · Mega2 的 Cargo.toml 和 Cargo.lock 逐字节复核仅 mega2 0.45.15 → 0.45.16。nightly 格式、全目标全特性严格 Clippy、cargo build、cargo build --tests 均通过且无警告。source .env.test && cargo test --all 无筛选 25 个目标，4353 通过、0 失败、3 原有忽略、0 过滤。integration_k8s_readiness 48/48（含 join_leases 和持久重启）、integration_traces 125/125。RUST_TEST_THREADS=1、TOKIO_WORKER_THREADS=1、RAYON_NUM_THREADS=2、开发构建优化 1，隔离 git-cli、pg_trgm 1.6 预检通过，FastCDC 辅助二进制从同一候选树构建。两仓远端 main 仍为原基线，最近发布均为 v0.45.15，v0.45.16 不存在。ER-05 最终树复核 PASS。需在 main push 检查 MegaUI ci.yml、Mega2 repository-gates.yml 与版本文件触发的 mono-engine-deploy.yml，标注 tag 验证及双方 docker.yml 实际成功前不记完成。
