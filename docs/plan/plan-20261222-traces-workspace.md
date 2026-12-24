# 工作区真实 Traces 浏览

> 2026-12-24 22:09:27 UTC · Traces v0.3.1 · TUI-09 in-progress / locally-accepted · v0.45.15 · TUI-08 31c7badddb6f67a442daf0079b5cd62d88628488

## 使用规则

本计划遵循仓库 AGENTS.md 与 [计划模板](plan-template.md) 的 ER、GC、G 全部适用条款。每次推进任务卡须同一精确变更同步 [plan-status.md](plan-status.md) 和 [README.md](README.md)，登记版本、SHA、UTC 秒级时间及依赖变化。执行证据只写回本计划。不得在计划中保存凭据、真实正文或租户标识。

## 文档职责

交付 WF-03 中的只读浏览路径。用户从项目进入 Stream、Session 和 Checkpoint，按需查看一个脱敏快照。入口位于 /{lang}/workspace/traces，支持中文和英文。

## 事实基线

[设计草案](../implementation/traces-ui-design.md) 只定义预期。apps/web/app/[lang]/workspace/sessions/[threadId]/page.tsx:27 读取 SessionFixture，lib/adapter/handlers/sessions.ts:10 返回 sess_demo。apps/web/tests/contract/bot-api-traces.spec.ts 是 Bot 契约。apps/web/lib/mega2-session.ts 提供真人会话投影，但不证明 Traces 已接受此身份。Mega2 src/jupiter/service/trace_query_service.rs:690、:846 需要先修复归属与正文读取。

## 已决议设计决策

### ADR-TUI-01 登录用户的 BFF

沿用 resolveWebActor 与可信的逐用户服务端会话，禁止共享高权限令牌、Bot 代理、客户端指定主体或任意上游 URL。GET /api/mega/traces/ 固定对接 /api/v1/traces/。仅允许 capabilities、targets/resolve、targets/{id}/streams、streams/{id}/sessions、该目录下的 {sessionId}、其 checkpoints、单个 {checkpointId} 和其 transcript。校验路径段、上游 schema、查询白名单和 1 MiB 响应上限，沿用 data 封装。浏览器不得取得上游专用凭据。默认不开放未验证能力，鉴权或上游不可用时不回退演示数据。

### ADR-TUI-02 单快照阅读

流目录展示 accepted_tip 和 indexed_tip。会话详情使用列表返回的 session_id，按 next_cursor 分页。正文默认 16 KiB，最大 128 KiB，仅手动继续。资源 ID、全局摘要、checkpoint 和页区间必须连续匹配，按 UTF-8 字节验证。仅在同一快照内拼接，不合并不同 checkpoint。仅保留当前页和有界阅读窗口，支持从头重载。切换用户、路由或资源时取消请求并清除内存，正文不写持久缓存、分析事件或日志。401 引导登录，404 统一提示不可用，400 重置分页，409/413 显示可恢复原因，503 提供重试。不能凭 404 推断开关状态。

### 跨仓读契约 R2（MTS-06 至 10 提供，TUI-02 至 08 消费）

保留 `libra-traces/v1` 和原字段。在 capabilities 增加可选 `snapshot_read_version=2`，仅完整启用后返回 2。真人 BFF 未看到 2 时不打开目录或展示正文。旧 CLI 继续按原路径调用；可选字段的兼容由 MTS-09 用基线 CLI 验证。上游返回 JSON 对象，真人 BFF 按现有 data 封装一次。只接受下表 GET（相对于 /api/v1/traces 和 /api/mega/traces），拒绝未知或重复查询键。

| 相对路径 | 查询 | 关键契约 |
|---|---|---|
| capabilities | 无 | server_id、protocol、limits、snapshot_read_version，search_ready 独立 |
| targets/resolve | path | canonical project_path 和 target_id |
| targets/{target_id}/streams | source、owner、epoch、limit、cursor | items、next_cursor；stream_id、accepted_tip、indexed_tip、status |
| streams/{s}/sessions | agent、session、code_commit、since、until、limit、cursor | items、next_cursor；session_id、session_key、checkpoint_count、capture_time、code_link |
| streams/{s}/sessions/{a} | 无 | 该会话摘要、completeness 和水位 |
| 上一路径/checkpoints | limit、cursor | items、next_cursor；checkpoint_id、checkpoint_key、session_id、resource_count、completeness、code_link |
| 上一路径/{c} | 无 | 归属一致的详情，byte_start/end 为完整正文区间或 null |
| 上一路径/transcript | max_bytes、cursor | checkpoint_id、resource_id、content_digest、byte_start/end、text、truncated、next_cursor |

s、a、c 消费响应的 stream_id、session_id、checkpoint_id；路径不使用 provider ID。session 查询按源 session_key 精确匹配。每个候选 checkpoint 必须同时命中所有条件，agent 精确，code_commit 是完整 40 或 64 位十六进制，时间为 RFC3339 的 [since,until)，缺失值不命中对应条件。至少一个匹配则返回该会话，计数覆盖水位内全部成员，时间和代码取最新成员（created_at，checkpoint_key 决胜），未知为 null。例：同会话 C1 在 t1 关联 A，C2 在 t2 关联 B。A 与 since=t2 组合无结果，单查 A 返回计数 2、最新 B。列表详情共享归属，错配同形 404。

元数据默认 50、上限 200。会话按 (session_key,session_id)、检查点按 (checkpoint_key,checkpoint_id) 升序。首页锁定投影代、已索引连续序号 W 和查询条件，后页仅见 first_seq≤W，计数与聚合也受 W 限制。新增小键、大键或新成员不能影响本次遍历。跨代、跨过滤、跨资源、旧格式或已回收快照返回 400 invalid_cursor，从首页重开。目录游标绑定 target、筛选及稳定排序，身份每页复核。

正文 content_digest 为完整逻辑正文 SHA-256 小写十六进制，区别于搜索片段摘要及覆盖多角色的 content_hash。每页 [start,end) 按 UTF-8 字节计，首次 0，end-start 等于本页字节数。truncated 当且仅当 next_cursor 非空，末页 end 等于详情总长。空正文 200、[0,0)、空串、无续页。缺失/不支持/未脱敏通过详情状态标识且正文不可读；已授权的损坏资源 409 object_integrity。默认 16384、最大 131072 字节，不能容纳首字符返回 400。拒绝无进展页，禁止拼接不同快照。401 未登录，404 未知或无权，400 重置，413 超预算，503 暂不可用；正文和游标不进日志。

## 与其它计划的关系

2026-12-22 核对以下本地 HEAD 和工作区源码。计划路径为本轮新增，SHA 指代码参照。执行前复核差异并登记实际受测版本。

| 仓库 | 初始代码基线（v0.2） | 关联计划 |
|---|---|---|
| libra | `9f6df82a16bc47feee21bc44a0da2802ac835795` | `docs/development/plan/plan-20261222-traces-snapshot-reuse.md` |
| mega2 | `4cf38086bcca92186245d8dcbfa30b21b43063c5` | `docs/plan/plan-20261222-traces-snapshot-read.md` |
| megaui | `db76577bf90e7bc13c420adc63e6d2ab8e80e214` | `docs/plan/plan-20261222-traces-workspace.md` |

关联 plan-long.md 的 WF-03 和 BOT-09。旧 sessions 路由保持可达，隔离静态内容。与 Pi Agent 计划共享的导航和旧路由须串行核对，不改变其 thread 标识。

## 评审结论与修订记录

首轮独立交叉评审 FAIL，已修订，复审以冻结文件摘要对应的独立结论为准。已启动本地实施。以下参数为拟议门槛，实测前不得写成已达成。

### 修订历史

| UTC | 版本 | 内容 |
|---|---|---|
| 2026-12-22 08:14:17 UTC | v0.1 | 建立 TUI-01..TUI-08，登记跨仓接口和验收矩阵。 |
| 2026-12-22 08:22:03 UTC | v0.2 | 冻结分页与身份契约，隔离浏览器联调环境，明确最终验收责任。 |
| 2026-12-22 08:50:08 UTC | 执行 | TUI-01、TUI-02、TUI-03、TUI-04、TUI-05、TUI-06、TUI-07、TUI-08 实施中，候选开发，验收空。 |
| 2026-12-22 14:01:58 UTC | 本地资格 | 10fcde2b 资格树 TUI-01..08 本地验收通过，Vitest 4183 项通过、5 项条件跳过，正式与补充浏览器各四组通过。远端门另记。 |
| 2026-12-22 10:31:02 UTC | 本地专项 | TUI-01..08 已实现，四组浏览器验收及四组旧布局补测通过。全量性能复核和发布门单独记录。 |
| 2026-12-24 14:30:41 UTC | v0.3 | 用户指定 v0.45.15。由独立发布改为 G-12 不推送窗口，新增 TUI-09 和 DEP-TUI-02，同步顺序、审计表、矩阵、追溯、里程碑、风险及索引。TUI-01 保留文档型 spike。TUI-02 增强损坏响应处理，TUI-03 补旧别名，TUI-08 分开默认与隔离栈命令。 12 月 22 日候选仅保留历史证据，切换时各卡尚未签名提交或发布。新基线每卡重核 A/B、静态门、ER-05、精确提交和未发布状态。 |
| 2026-12-24 14:32:19 UTC | v0.3.1 | 旧链接在 TUI-03 至 06 展示真实摘要，TUI-07 再接入完整读面，避免指向未实现的页面。更新两卡验证、写集和粒度。 |
| 2026-12-24 22:06:45 UTC | TUI-01 | in-progress / locally-accepted，前项 plan 57129390bcf0f498ffe28ab35f9f9defc509550d，证据见实施证据汇总。 |
| 2026-12-24 22:07:00 UTC | TUI-02 | in-progress / locally-accepted，前项 TUI-01 f3690b51006a0852dbd847eeecc6c4b09bb7c1a7，证据见实施证据汇总。 |
| 2026-12-24 22:07:14 UTC | TUI-03 | in-progress / locally-accepted，前项 TUI-02 e2ce85272a3cf26b62e3ab25a61879d9a6883480，证据见实施证据汇总。 |
| 2026-12-24 22:07:28 UTC | TUI-04 | in-progress / locally-accepted，前项 TUI-03 4034e2ae496b36cc4406ef2ccdf1579d66dad745，证据见实施证据汇总。 |
| 2026-12-24 22:07:42 UTC | TUI-05 | in-progress / locally-accepted，前项 TUI-04 fcb9b588e7923dd85920002dac44ad862bd71692，证据见实施证据汇总。 |
| 2026-12-24 22:07:57 UTC | TUI-06 | in-progress / locally-accepted，前项 TUI-05 51fa72f3673d7cc471518a65153908a3ef291f2d，证据见实施证据汇总。 |
| 2026-12-24 22:08:11 UTC | TUI-07 | in-progress / locally-accepted，前项 TUI-06 90cf71225966770154206763aeb65adb99969598，证据见实施证据汇总。 |
| 2026-12-24 22:08:26 UTC | TUI-08 | in-progress / locally-accepted，前项 TUI-07 8835b54d381a93314ce977a7ef4d4f41459d5b72，证据见实施证据汇总。 |
| 2026-12-24 22:09:27 UTC | TUI-09 | in-progress / locally-accepted，前项 TUI-08 31c7badddb6f67a442daf0079b5cd62d88628488，证据见实施证据汇总。 |

## 适用范围与成功定义

仅面向已登录真人提供只读页面。以真实浏览器能从项目进入选定快照，切换身份后不残留前一用户正文为准。

## 全局工程约束

原始归档为恢复依据。Git push 成功、索引追平、真人可读、浏览器呈现分别记录。不可用模拟测试替代真实联调。每层都用独立测试身份、隔离数据和合成正文。禁止改写既有历史、扩大读取权限或用公开日志保存正文。既有消费者继续支持单 oid 与有序 parts。

## 执行检查必备需求（强制）

开卡复核写集、依赖与 G-01 至 G-12，先复现再实现。验证命令从仓库根运行，新增测试名或文件名包含表中筛选词（TUI-01 的真人对照为手工联调，Bot 测试只作回归），零匹配、跳过或缺少环境均不得登记通过。每卡执行模板 A/B、ER-05、ER-06、ER-08、ER-13 及适用 C/D 门。每推送执行 pnpm turbo run typecheck、pnpm turbo run lint、pnpm turbo run build、bash scripts/check-docs-links.sh。全量执行 pnpm vitest run 与适用 Playwright 套件。按 AGENTS.md 双仓同版本流程验收两仓 CI 和镜像。 签名与 DCO、发布和远端检查按模板串行，未实测的远端门保持 remote-pending。终止链纯文档记账按模板下一次例行同步补记实际 SHA、运行与结论。

## 实施顺序

### 依赖登记表

| 编号 | 交付与解除条件 | 状态 |
|---|---|---|
| DEP-TUI-01 | MTS-10 的逐用户读取能力及 MTS-06 至 08 的会话、正文契约供 TUI-01 验证。TUI-08 另消费 MTS-11 的隔离栈验收版本。 | 2026-12-24 22:08:26 UTC 本轮本地复验通过 |
| DEP-TUI-02 | 核对 MTS-11 受审构建与联调栈一致。仅使用本地验收结果，不等待对仓发版。 | 2026-12-24 22:09:27 UTC 本轮本地复验通过 |

### 发布分组与并发窗口

2026-12-24，用户在本次 Traces 三仓任务中先后指示：

> 继续完成 libra + mega2 + megaui 的 Trace 全链路剩余工作，按依赖关系并行执行，独立交叉 Review，发现问题直接修复，直到所有测试和验收全部 PASS，再按照各仓 AGENTS.md 的要求完成提交、推送和发布。

> 当前有两个 Agent 工作是 pi 计划的 review 和 deploy 脚本改进计划的实现，两个 Agent 都汇报没有修改过代码，请提交和发布的时候不要处理他们相关的文件，发布的时候版本为 0.45.15

| 编号 | 全部预发布成员 | 唯一末尾发布点 | 窗口 | 失败恢复 | 依据 |
|---|---|---|---|---|---|
| REL-01 | TUI-01（no-release），代码成员 TUI-02 至 TUI-08 | TUI-09 | 标准不推送窗口，单一发布者为主协调 Codex | 推送前按依赖逆序撤回可回退的本地改动，推送后只前滚 | G-12，以上两条同日指令 |

TUI-09 与对仓 MTS-13 是同一次 v0.45.15 发布在各仓的记录，共用一次 Mega2 patch 递增。两端只依赖双方预发布成员的受审交付，不等待另一发布点完成。Libra 独立版本面不参与此递增。正式执行前先通过本次计划复审。以最新 main 的独立副本为基准，逐项核对变更，排除 Pi 计划、deploy 脚本及其相关文件和索引改动。共享索引仅登记 Traces 与快照时间。若有重叠，先隔离并复核，禁止混入。

1. LTS-01 与 MTS-01 可并行。LTS-05 使用 MTS-01 的旧读写栈，MTS-11 消费 LTS-05。MTS-10 之后 TUI-01 验证真人授权，TUI-08 消费 MTS-11。相交写集按表串行，验收失败修复后复测、复审。
2. 切换起到末尾发布点前，禁止改版本、推送分支或 tag、创建 Release、触发版本镜像或插入其他发布。两仓全部成员在本轮测试及联调通过后，按依赖依次核对 A/B、静态门和独立 ER-05 PASS。每仓计划先单独精确签名提交，仅含本计划与两份索引。随后逐卡在本地精确提交并同步三份文档，按 ER-07 核验每个 SHA 的 gpgsig 与 DCO。按各卡写集逐路径和逐段比对，任何变化须重测重审。
3. 双方所有卡就绪、兼容性确认仅需 patch 且两仓 main 未漂移后，按 ER-04 单人串行操作。先完成 MegaUI 最终树全门禁并精确签推 main，等待 ci.yml 的 quality 成功。再核对 Mega2 版本仍为 0.45.14，改 Cargo.toml 为 0.45.15，由 Cargo 刷新 Cargo.lock。对升版最终树重跑格式、严格 Clippy、全量测试、构建和测试构建，审查通过后精确签推 main，等待 repository-gates.yml 全绿。按实际事件核对 mono-engine-deploy.yml 等适用任务。
4. 重验两仓最新 main HEAD 与对应质量门。gh api 确认两仓同名远端 tag 均不存在。两仓先各建标注 tag v0.45.15，本地解引用均匹配才依次推送，再核对两仓远端解引用。两份手写发行说明审查通过后分别创建 GitHub Release。两仓 docker.yml 的 release-gate、amd64 与 arm64 构建和 docker 全部实际成功，留存运行号、镜像摘要和两个 SHA。D 不延期，每卡按 TUI-09 核实最终树覆盖后才可 done / complete。
5. 推送前按 TUI-08 → TUI-07 → TUI-06 → TUI-05 → TUI-04 → TUI-03 → TUI-02 → TUI-01 逆序处理本仓失败，只前滚的迁移保留数据。版本被占用、需要破坏性变更、要求提前发布或 C/D 失败时阻断，按 ER-03、ER-09、ER-10 修订复审，不擅改版本。已推送内容仅前滚，禁止移动 tag。远端指向异常立即取消两仓 Docker，禁止创建 Release。仅因对仓 tag 尚未到达的 gate 失败按 AGENTS.md 在核验后重跑。

### Phase 0 基线冻结

进入条件为计划通过评审且执行范围明确。退出条件为入口卡完成本地验证并记录版本、合成数据和复现结果。

### Phase 1 实施与联调

按下表逐卡推进，在独立环境完成 TUI-08 三仓联调后进入唯一发布点。

| 任务 | 交付 | 前置 | Lifecycle / Acceptance |
|---|---|---|---|
| TUI-01 | 核实真人身份传递 | DEP-TUI-01 | in-progress / locally-accepted |
| TUI-02 | 建立真人只读 BFF | TUI-01 | in-progress / locally-accepted |
| TUI-03 | 隔离演示会话 | TUI-02 | in-progress / locally-accepted |
| TUI-04 | 按项目浏览 Stream | TUI-03 | in-progress / locally-accepted |
| TUI-05 | 按 Stream 浏览 Session | TUI-04 | in-progress / locally-accepted |
| TUI-06 | 浏览会话与 Checkpoint | TUI-05 | in-progress / locally-accepted |
| TUI-07 | 阅读单个脱敏快照 | TUI-06 | in-progress / locally-accepted |
| TUI-08 | 真实链路验收 | TUI-07,DEP-TUI-01 | in-progress / locally-accepted |
| TUI-09 | Traces 双仓配对发布 | TUI-08,DEP-TUI-02 | in-progress / locally-accepted |

## 任务卡

### 任务卡粒度审计表

| 任务 | type | axis | recovery | complete | self-contained | AC | VER | landing / prod-files | scope | deps | writeset | release | split-from | exception |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| TUI-01 | spike | 核实真人身份传递 | 撤回对照结论并重测 | yes | yes | 5/8 | 2/8 | 0 / 0 | S | DEP-TUI-01 | no-overlap | no-release | N/A | N/A |
| TUI-02 | implementation | 建立真人只读 BFF | 撤回本卡入口并清空视图缓存 | yes | yes | 8/8 | 1/8 | 2 / 3 | M | TUI-01 | 序列化于 TUI-01 | plan release child of REL-01 | N/A | N/A |
| TUI-03 | removal | 隔离演示会话 | 撤回本卡入口并清空视图缓存 | yes | yes | 5/8 | 1/8 | 4 / 6 | M | TUI-02 | 序列化于 TUI-02 | plan release child of REL-01 | N/A | N/A |
| TUI-04 | implementation | 按项目浏览 Stream | 撤回本卡入口并清空视图缓存 | yes | yes | 7/8 | 1/8 | 4 / 5 | M | TUI-03 | 序列化于 TUI-03 | plan release child of REL-01 | N/A | N/A |
| TUI-05 | implementation | 按 Stream 浏览 Session | 撤回本卡入口并清空视图缓存 | yes | yes | 6/8 | 1/8 | 4 / 5 | M | TUI-04 | 序列化于 TUI-04 | plan release child of REL-01 | N/A | N/A |
| TUI-06 | implementation | 浏览会话与 Checkpoint | 撤回本卡入口并清空视图缓存 | yes | yes | 6/8 | 1/8 | 4 / 5 | M | TUI-05 | 序列化于 TUI-05 | plan release child of REL-01 | N/A | N/A |
| TUI-07 | implementation | 阅读单个脱敏快照 | 撤回本卡入口并清空视图缓存 | yes | yes | 8/8 | 2/8 | 4 / 6 | M | TUI-06 | 序列化于 TUI-06 | plan release child of REL-01 | N/A | N/A |
| TUI-08 | implementation | 真实链路验收 | 撤回本卡入口并清空视图缓存 | yes | yes | 6/8 | 2/8 | 1 / 1 | M | TUI-07,DEP-TUI-01 | 序列化于 TUI-07 | plan release child of REL-01 | N/A | N/A |
| TUI-09 | release | Traces 双仓配对发布 | 已推送只前滚 | yes | yes | 4/12 | 4/12 | 0 / 0 | S | TUI-08,DEP-TUI-02 | 串行发布 | plan release point of REL-01 | N/A | N/A |

### Task TUI-01: 核实真人身份传递

**Task type:** spike

**Lifecycle / Acceptance:** in-progress / locally-accepted

**Description:** 用隔离联调栈检查现有登录主体是否可获得逐用户的服务端读取能力，登记可用接口或阻塞项。

**Out of scope:** 下一行为由 TUI-02 承接，本卡不提前实施。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 基线 | app/api/mega/[...segments]/route.ts:46 解析真人，Mega2 http.rs:355 区分 Bot 与普通调用 |

**Acceptance criteria:**

- [x] 确定服务端身份来源和生命周期
- [x] 授权用户 A 可读合成项目
- [x] 已登录但无权的 B 与未知项目同形 404
- [x] 撤销绑定后 A 下次读取失效
- [x] 浏览器不持有上游令牌

**Verification:**

- [x] `pnpm vitest run apps/web/tests/contract/bot-api-traces.spec.ts`
- [x] 在同一隔离栈完成 A、B 与撤权的真实登录对照，记录状态码和身份来源

**Full-suite trigger:** N/A

**Dependencies:** DEP-TUI-01 的第一阶段，消费 MTS-10 真人读取及 MTS-06 至 08 会话与正文契约，不等待最终容量测试。

**Deliverables:** docs/plan/plan-20261222-traces-workspace.md、docs/plan/plan-status.md、docs/plan/README.md

**Implementation write set:** docs/plan/plan-20261222-traces-workspace.md、docs/plan/plan-status.md、docs/plan/README.md

**Release write set:** N/A

**Files likely touched:** 本计划、plan-status.md 和 README.md。Bot 测试只读运行。

**时间箱与退出条件：** 0.5 人日内确认真人逐用户能力。仅 A 获权、B 受限、撤权立即生效时向 TUI-02 交付结论，任一条件失败登记缺口并停止。

**Docs and compatibility impact:** N/A，仅测试或内部对照，不调整公开接口。

**Rollback mode:** revert

**Migration and rollback:** 撤回对照结论并重测。不改数据库格式，重跑本卡 Verification。

**Security and privacy:** 遵守 ADR-TUI-01，真实凭据不进入测试输出。

**Performance budget:** 按页加载，禁止目录逐项预取正文。

**Estimated scope:** S

**Version increment:** N/A

**Release boundary:** no-release

**C/D coverage from:** TUI-09

**Granularity:** `type=spike; axis=核实真人身份传递; recovery=撤回对照结论并重测; complete=yes; self-contained=yes; AC=5/8; VER=2/8; landing=0; prod-files=0; scope=S; deps=DEP-TUI-01; writeset=no-overlap; release=no-release; split-from=N/A; exception=N/A`

### Task TUI-02: 建立真人只读 BFF

**Task type:** implementation

**Lifecycle / Acceptance:** in-progress / locally-accepted

**Description:** 在独立 GET 路由实现 ADR-TUI-01 的八个只读模板，逐请求解析真人并使用首卡实证的身份适配器。损坏的 UTF-8 或 JSON 返回 502，网络失败返回 503。非路径 server_id 对齐上游大括号及 urn:uuid: 写法，路径 ID 校验保持原样。

**Out of scope:** 下一行为由 TUI-03 承接，本卡不提前实施。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 基线 | app/api/mega/bot/v1/traces/[...path]/route.ts:91 专供 Bot |

**Acceptance criteria:**

- [x] 未登录请求返回 401
- [x] 逐用户授权结果与直连一致
- [x] 未列出的路径或方法均不转发
- [x] 查询参数遵循端点白名单
- [x] 超限响应中止并返回受控错误
- [x] 错误体遵守同形 404 语义
- [x] 正文响应禁止缓存
- [x] 日志只含模板及状态
- [x] ER-06 逐文件验收下列文档同步。

**Verification:**

- [x] `pnpm vitest run apps/web/tests/contract/traces-proxy.spec.ts`

**Full-suite trigger:** none

**Dependencies:** TUI-01 交付的「核实真人身份传递」验收结果。

**Deliverables:** N/A

**Implementation write set:** apps/web/app/api/mega/traces/[...path]/route.ts、apps/web/lib/traces/upstream.ts、apps/web/lib/traces/contract.ts、apps/web/tests/contract/traces-proxy.spec.ts、docs/implementation/traces-ui-design.md、docs/plan/plan-20261222-traces-workspace.md、docs/plan/plan-status.md、docs/plan/README.md

**Release write set:** N/A

**Files likely touched:** apps/web/app/api/mega/traces/[...path]/route.ts、apps/web/lib/traces/upstream.ts、apps/web/lib/traces/contract.ts、apps/web/tests/contract/traces-proxy.spec.ts

**Docs and compatibility impact:** docs/implementation/traces-ui-design.md。校对本卡行为、限制和兼容说明。

**Rollback mode:** revert

**Migration and rollback:** 撤回本卡入口并清空视图缓存。不改数据库格式，重跑本卡 Verification。

**Security and privacy:** 遵守 ADR-TUI-01，真实凭据不进入测试输出。

**Performance budget:** 按页加载，禁止目录逐项预取正文。

**Estimated scope:** M

**Version increment:** N/A

**Release boundary:** plan release child of REL-01

**C/D coverage from:** TUI-09

**Granularity:** `type=implementation; axis=建立真人只读 BFF; recovery=撤回本卡入口并清空视图缓存; complete=yes; self-contained=yes; AC=8/8; VER=1/8; landing=2; prod-files=3; scope=M; deps=TUI-01; writeset=序列化于 TUI-01; release=plan release child of REL-01; split-from=N/A; exception=N/A`

### Task TUI-03: 隔离演示会话

**Task type:** removal

**Lifecycle / Acceptance:** in-progress / locally-accepted

**Description:** 将旧演示数据限制在测试夹具，生产演示链接给出明确的不可用状态。为非演示旧会话兼容 unsupported: 前缀和安全字符集内的老 key，非安全 key 通过旧 UUID 解析。

**Out of scope:** 下一行为由 TUI-04 承接，本卡不提前实施。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 基线 | lib/adapter/handlers/sessions.ts:10 定义 sess_demo，workspace/sessions/[threadId]/page.tsx:27 查询 fixture |

**Acceptance criteria:**

- [x] 生产 API 不再返回 sess_demo
- [x] 旧链接不呈现模拟用量
- [x] 合法的现有非演示路由维持原行为
- [x] TUI-03 至 06 的旧链接直接展示真人 BFF 返回的会话摘要（标题、ID），不链接未交付路由。最终跳转交由 TUI-07 验证。
- [x] 真实 Traces 请求不会降级到 fixture
- [x] ER-06 逐文件验收下列文档同步。

**Verification:**

- [x] `pnpm exec playwright test apps/web/tests/e2e/traces-demo.spec.ts`

**Full-suite trigger:** T-3 移除演示行为

**Dependencies:** TUI-02 交付的「建立真人只读 BFF」验收结果。

**Deliverables:** N/A

**Implementation write set:** apps/web/lib/traces/client.ts、apps/web/tests/contract/traces-proxy.spec.ts、packages/i18n/src/locales/en.ts、packages/i18n/src/locales/zh-CN.ts、apps/web/lib/traces/contract.ts、apps/web/tests/unit/mega-sessions-handler.test.ts、apps/web/lib/adapter/handlers/sessions.ts、apps/web/app/[lang]/workspace/sessions/[threadId]/page.tsx、apps/web/tests/e2e/traces-demo.spec.ts、docs/implementation/traces-ui-design.md、apps/web/tests/e2e/catalog/traces-demo.md、apps/web/tests/e2e/TEST-CATALOG.md、docs/plan/plan-20261222-traces-workspace.md、docs/plan/plan-status.md、docs/plan/README.md

**Release write set:** N/A

**Files likely touched:** apps/web/lib/traces/client.ts、apps/web/tests/contract/traces-proxy.spec.ts、packages/i18n/src/locales/en.ts、packages/i18n/src/locales/zh-CN.ts、apps/web/lib/traces/contract.ts、apps/web/tests/unit/mega-sessions-handler.test.ts、apps/web/lib/adapter/handlers/sessions.ts、apps/web/app/[lang]/workspace/sessions/[threadId]/page.tsx、apps/web/tests/e2e/traces-demo.spec.ts

**Docs and compatibility impact:** docs/implementation/traces-ui-design.md、apps/web/tests/e2e/catalog/traces-demo.md、apps/web/tests/e2e/TEST-CATALOG.md。校对本卡行为、限制和兼容说明。

**Rollback mode:** revert

**Migration and rollback:** 撤回本卡入口并清空视图缓存。不改数据库格式，重跑本卡 Verification。

**Security and privacy:** 遵守 ADR-TUI-01，真实凭据不进入测试输出。

**Performance budget:** 按页加载，禁止目录逐项预取正文。

**Estimated scope:** M

**Version increment:** N/A

**Release boundary:** plan release child of REL-01

**C/D coverage from:** TUI-09

**Granularity:** `type=removal; axis=隔离演示会话; recovery=撤回本卡入口并清空视图缓存; complete=yes; self-contained=yes; AC=5/8; VER=1/8; landing=4; prod-files=6; scope=M; deps=TUI-02; writeset=序列化于 TUI-02; release=plan release child of REL-01; split-from=N/A; exception=N/A`

### Task TUI-04: 按项目浏览 Stream

**Task type:** implementation

**Lifecycle / Acceptance:** in-progress / locally-accepted

**Description:** 新增工作区入口和项目路径选择页，依次请求能力、项目解析和 Stream 目录。

**Out of scope:** 下一行为由 TUI-05 承接，本卡不提前实施。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 基线 | Mega2 src/api_model/traces.rs:127 定义 StreamDirectory |

**Acceptance criteria:**

- [x] 中英文导航均可到达
- [x] 项目路径仅经 resolve 换取 target_id
- [x] 分页顺序遵循上游
- [x] 路径变更清除旧游标
- [x] 索引滞后显示正在索引
- [x] 未授权与不存在共用提示
- [x] 能力不可用时可重试
- [x] ER-06 逐文件验收下列文档同步。

**Verification:**

- [x] `pnpm exec playwright test apps/web/tests/e2e/traces-streams.spec.ts`

**Full-suite trigger:** none

**Dependencies:** TUI-03 交付的「隔离演示会话」验收结果。

**Deliverables:** N/A

**Implementation write set:** packages/ui/src/shell/nav-config.ts、packages/ui/src/shell/nav-config.test.ts、packages/ui/src/shell/favorites.test.tsx、packages/ui/src/shell/rail.test.tsx、apps/web/app/[lang]/workspace/traces/page.tsx、apps/web/lib/traces/client.ts、packages/i18n/src/locales/en.ts、packages/i18n/src/locales/zh-CN.ts、apps/web/tests/e2e/traces-streams.spec.ts、docs/implementation/traces-ui-design.md、apps/web/tests/e2e/catalog/traces-streams.md、apps/web/tests/e2e/TEST-CATALOG.md、docs/plan/plan-20261222-traces-workspace.md、docs/plan/plan-status.md、docs/plan/README.md

**Release write set:** N/A

**Files likely touched:** packages/ui/src/shell/nav-config.ts、packages/ui/src/shell/nav-config.test.ts、packages/ui/src/shell/favorites.test.tsx、packages/ui/src/shell/rail.test.tsx、apps/web/app/[lang]/workspace/traces/page.tsx、apps/web/lib/traces/client.ts、packages/i18n/src/locales/en.ts、packages/i18n/src/locales/zh-CN.ts、apps/web/tests/e2e/traces-streams.spec.ts

**Docs and compatibility impact:** docs/implementation/traces-ui-design.md、apps/web/tests/e2e/catalog/traces-streams.md、apps/web/tests/e2e/TEST-CATALOG.md。校对本卡行为、限制和兼容说明。

**Rollback mode:** revert

**Migration and rollback:** 撤回本卡入口并清空视图缓存。不改数据库格式，重跑本卡 Verification。

**Security and privacy:** 遵守 ADR-TUI-01，真实凭据不进入测试输出。

**Performance budget:** 按页加载，禁止目录逐项预取正文。

**Estimated scope:** M

**Version increment:** N/A

**Release boundary:** plan release child of REL-01

**C/D coverage from:** TUI-09

**Granularity:** `type=implementation; axis=按项目浏览 Stream; recovery=撤回本卡入口并清空视图缓存; complete=yes; self-contained=yes; AC=7/8; VER=1/8; landing=4; prod-files=5; scope=M; deps=TUI-03; writeset=序列化于 TUI-03; release=plan release child of REL-01; split-from=N/A; exception=N/A`

### Task TUI-05: 按 Stream 浏览 Session

**Task type:** implementation

**Lifecycle / Acceptance:** in-progress / locally-accepted

**Description:** 将 Stream 行链接到会话目录，按 stream 和原始筛选条件隔离请求。

**Out of scope:** 下一行为由 TUI-06 承接，本卡不提前实施。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 基线 | Mega2 src/api_model/traces.rs:524 返回 session_id 与 checkpoint_count |

**Acceptance criteria:**

- [x] 按 agent、session、code_commit 和时间区间透传筛选
- [x] 切换筛选回到第一页
- [x] 旧请求晚到不覆盖当前结果
- [x] 每行提供真实 session_id，详情交互由 TUI-06 接入
- [x] 无代码关联时不伪造链接
- [x] 错误游标可重置
- [x] ER-06 逐文件验收下列文档同步。

**Verification:**

- [x] `pnpm exec playwright test apps/web/tests/e2e/traces-sessions.spec.ts`

**Full-suite trigger:** none

**Dependencies:** TUI-04 交付的「按项目浏览 Stream」验收结果。

**Deliverables:** N/A

**Implementation write set:** apps/web/app/[lang]/workspace/traces/page.tsx、apps/web/app/[lang]/workspace/traces/streams/[streamId]/page.tsx、apps/web/lib/traces/client.ts、packages/i18n/src/locales/en.ts、packages/i18n/src/locales/zh-CN.ts、apps/web/tests/e2e/traces-sessions.spec.ts、docs/implementation/traces-ui-design.md、apps/web/tests/e2e/catalog/traces-sessions.md、apps/web/tests/e2e/TEST-CATALOG.md、docs/plan/plan-20261222-traces-workspace.md、docs/plan/plan-status.md、docs/plan/README.md

**Release write set:** N/A

**Files likely touched:** apps/web/app/[lang]/workspace/traces/page.tsx、apps/web/app/[lang]/workspace/traces/streams/[streamId]/page.tsx、apps/web/lib/traces/client.ts、packages/i18n/src/locales/en.ts、packages/i18n/src/locales/zh-CN.ts、apps/web/tests/e2e/traces-sessions.spec.ts

**Docs and compatibility impact:** docs/implementation/traces-ui-design.md、apps/web/tests/e2e/catalog/traces-sessions.md、apps/web/tests/e2e/TEST-CATALOG.md。校对本卡行为、限制和兼容说明。

**Rollback mode:** revert

**Migration and rollback:** 撤回本卡入口并清空视图缓存。不改数据库格式，重跑本卡 Verification。

**Security and privacy:** 遵守 ADR-TUI-01，真实凭据不进入测试输出。

**Performance budget:** 按页加载，禁止目录逐项预取正文。

**Estimated scope:** M

**Version increment:** N/A

**Release boundary:** plan release child of REL-01

**C/D coverage from:** TUI-09

**Granularity:** `type=implementation; axis=按 Stream 浏览 Session; recovery=撤回本卡入口并清空视图缓存; complete=yes; self-contained=yes; AC=6/8; VER=1/8; landing=4; prod-files=5; scope=M; deps=TUI-04; writeset=序列化于 TUI-04; release=plan release child of REL-01; split-from=N/A; exception=N/A`

### Task TUI-06: 浏览会话与 Checkpoint

**Task type:** implementation

**Lifecycle / Acceptance:** in-progress / locally-accepted

**Description:** 接入列表到详情的链接，新增会话详情与按需加载的检查点列表，选择后读取对应详情。

**Out of scope:** 下一行为由 TUI-07 承接，本卡不提前实施。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 基线 | Mega2 src/api_model/traces.rs:686 定义 CheckpointSummary |

**Acceptance criteria:**

- [x] 会话标识与上游一致
- [x] 按 next_cursor 加载检查点
- [x] 选中项绑定完整 stream/session/checkpoint 三元组
- [x] 无资源时给出明确说明
- [x] 列表不会预取正文
- [x] 移动端可用键盘切换检查点
- [x] ER-06 逐文件验收下列文档同步。

**Verification:**

- [x] `pnpm exec playwright test apps/web/tests/e2e/traces-checkpoints.spec.ts`

**Full-suite trigger:** none

**Dependencies:** TUI-05 交付的「按 Stream 浏览 Session」验收结果。

**Deliverables:** N/A

**Implementation write set:** apps/web/tests/e2e/traces-sessions.spec.ts、apps/web/app/[lang]/workspace/traces/streams/[streamId]/page.tsx、apps/web/app/[lang]/workspace/traces/streams/[streamId]/sessions/[sessionId]/page.tsx、apps/web/lib/traces/client.ts、packages/i18n/src/locales/en.ts、packages/i18n/src/locales/zh-CN.ts、apps/web/tests/e2e/traces-checkpoints.spec.ts、docs/implementation/traces-ui-design.md、apps/web/tests/e2e/catalog/traces-checkpoints.md、apps/web/tests/e2e/TEST-CATALOG.md、docs/plan/plan-20261222-traces-workspace.md、docs/plan/plan-status.md、docs/plan/README.md

**Release write set:** N/A

**Files likely touched:** apps/web/tests/e2e/traces-sessions.spec.ts、apps/web/app/[lang]/workspace/traces/streams/[streamId]/page.tsx、apps/web/app/[lang]/workspace/traces/streams/[streamId]/sessions/[sessionId]/page.tsx、apps/web/lib/traces/client.ts、packages/i18n/src/locales/en.ts、packages/i18n/src/locales/zh-CN.ts、apps/web/tests/e2e/traces-checkpoints.spec.ts

**Docs and compatibility impact:** docs/implementation/traces-ui-design.md、apps/web/tests/e2e/catalog/traces-checkpoints.md、apps/web/tests/e2e/TEST-CATALOG.md。校对本卡行为、限制和兼容说明。

**Rollback mode:** revert

**Migration and rollback:** 撤回本卡入口并清空视图缓存。不改数据库格式，重跑本卡 Verification。

**Security and privacy:** 遵守 ADR-TUI-01，真实凭据不进入测试输出。

**Performance budget:** 按页加载，禁止目录逐项预取正文。

**Estimated scope:** M

**Version increment:** N/A

**Release boundary:** plan release child of REL-01

**C/D coverage from:** TUI-09

**Granularity:** `type=implementation; axis=浏览会话与 Checkpoint; recovery=撤回本卡入口并清空视图缓存; complete=yes; self-contained=yes; AC=6/8; VER=1/8; landing=4; prod-files=5; scope=M; deps=TUI-05; writeset=序列化于 TUI-05; release=plan release child of REL-01; split-from=N/A; exception=N/A`

### Task TUI-07: 阅读单个脱敏快照

**Task type:** implementation

**Lifecycle / Acceptance:** in-progress / locally-accepted

**Description:** 在选中检查点内按需读取正文，按 ADR-TUI-02 隔离每次阅读。读面就绪后，旧链接从过渡摘要切换到实际详情。

**Out of scope:** 下一行为由 TUI-08 承接，本卡不提前实施。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 基线 | Mega2 src/api_model/traces.rs:777 定义 TranscriptPage |

**Acceptance criteria:**

- [x] 重叠快照切换后无旧正文残留
- [x] 续页严格验证资源与字节范围
- [x] 重复 cursor 停止续读
- [x] 文本按纯文本渲染
- [x] 空正文与截断状态可区分
- [x] 退出或切换账号后清空正文
- [x] 撤权错误立即移除已显示内容
- [x] 在途请求晚到不能复原已清空的正文
- [x] ER-06 逐文件验收下列文档同步。

**Verification:**

- [x] `pnpm exec playwright test apps/web/tests/e2e/traces-transcript.spec.ts`
- [x] `pnpm exec playwright test apps/web/tests/e2e/traces-demo.spec.ts` 核验旧链接跳转后可见实际详情。

**Full-suite trigger:** none

**Dependencies:** TUI-06 交付的「浏览会话与 Checkpoint」验收结果。

**Deliverables:** N/A

**Implementation write set:** apps/web/app/[lang]/workspace/sessions/[threadId]/page.tsx、apps/web/tests/e2e/traces-demo.spec.ts、apps/web/tests/e2e/catalog/traces-demo.md、apps/web/tests/e2e/traces-checkpoints.spec.ts、apps/web/app/[lang]/workspace/traces/streams/[streamId]/sessions/[sessionId]/page.tsx、apps/web/app/[lang]/workspace/traces/streams/[streamId]/sessions/[sessionId]/transcript.tsx、apps/web/lib/traces/client.ts、packages/i18n/src/locales/en.ts、packages/i18n/src/locales/zh-CN.ts、apps/web/tests/e2e/traces-transcript.spec.ts、docs/implementation/traces-ui-design.md、apps/web/tests/e2e/catalog/traces-transcript.md、apps/web/tests/e2e/TEST-CATALOG.md、docs/plan/plan-20261222-traces-workspace.md、docs/plan/plan-status.md、docs/plan/README.md

**Release write set:** N/A

**Files likely touched:** apps/web/app/[lang]/workspace/sessions/[threadId]/page.tsx、apps/web/tests/e2e/traces-demo.spec.ts、apps/web/tests/e2e/catalog/traces-demo.md、apps/web/tests/e2e/traces-checkpoints.spec.ts、apps/web/app/[lang]/workspace/traces/streams/[streamId]/sessions/[sessionId]/page.tsx、apps/web/app/[lang]/workspace/traces/streams/[streamId]/sessions/[sessionId]/transcript.tsx、apps/web/lib/traces/client.ts、packages/i18n/src/locales/en.ts、packages/i18n/src/locales/zh-CN.ts、apps/web/tests/e2e/traces-transcript.spec.ts

**Docs and compatibility impact:** apps/web/tests/e2e/catalog/traces-demo.md、docs/implementation/traces-ui-design.md、apps/web/tests/e2e/catalog/traces-transcript.md、apps/web/tests/e2e/TEST-CATALOG.md。校对本卡行为、限制和兼容说明。

**Rollback mode:** revert

**Migration and rollback:** 撤回本卡入口并清空视图缓存。不改数据库格式，重跑本卡 Verification。

**Security and privacy:** 遵守 ADR-TUI-01，真实凭据不进入测试输出。

**Performance budget:** 按页加载，禁止目录逐项预取正文。

**Estimated scope:** M

**Version increment:** N/A

**Release boundary:** plan release child of REL-01

**C/D coverage from:** TUI-09

**Granularity:** `type=implementation; axis=阅读单个脱敏快照; recovery=撤回本卡入口并清空视图缓存; complete=yes; self-contained=yes; AC=8/8; VER=2/8; landing=4; prod-files=6; scope=M; deps=TUI-06; writeset=序列化于 TUI-06; release=plan release child of REL-01; split-from=N/A; exception=N/A`

### Task TUI-08: 真实链路验收

**Task type:** implementation

**Lifecycle / Acceptance:** in-progress / locally-accepted

**Description:** 以独立非模拟 Playwright 场景验证本地候选的所有浏览入口，记录依赖版本与观测结果。默认 test:e2e 排除 @traces-isolated，隔离栈显式运行本卡命令，禁止默认套件替代。

**Out of scope:** 生产部署与真实租户数据迁移永久排除，本卡只使用隔离环境。

**Current evidence:**

| 事实 | 证据 |
|---|---|
| 基线 | docs/implementation/traces-ui-design.md 要求从 Libra push 到浏览器验证 |

**Acceptance criteria:**

- [x] 真实 push 后目录从接收推进到可读
- [x] 单 Blob 与多 parts 在页面呈现相同逻辑内容
- [x] A、B 与撤权矩阵通过
- [x] 中英文桌面与移动视口通过
- [x] 旧演示链接不会泄漏夹具
- [x] 上游断开能恢复重试
- [x] ER-06 逐文件验收下列文档同步。

**Verification:**

- [x] `E2E_BASE_URL="${TRACES_UI_URL:?isolated stack required}" E2E_SKIP_WEBSERVER=1 pnpm exec playwright test apps/web/tests/e2e/traces-journey.spec.ts --workers=1 --retries=0`
- [x] 执行共享负载，按本卡验收项在实施证据汇总登记逐项结果及该阶段实际依赖 SHA（后续仓库未参与时明确记 N/A）

**Full-suite trigger:** T-1 根 package.json，T-5 全量收口

**Dependencies:** TUI-07 交付的「阅读单个脱敏快照」验收结果。DEP-TUI-01，MTS-10 的逐用户读取能力及 MTS-06 至 08 的会话、正文契约供 TUI-01 验证。TUI-08 另消费 MTS-11 的隔离栈验收版本。

**Deliverables:** N/A

**Implementation write set:** package.json、apps/web/tests/e2e/traces-journey.spec.ts、docs/implementation/traces-ui-design.md、apps/web/tests/e2e/catalog/traces-journey.md、apps/web/tests/e2e/TEST-CATALOG.md、docs/plan/plan-20261222-traces-workspace.md、docs/plan/plan-status.md、docs/plan/README.md

**Release write set:** N/A

**Files likely touched:** package.json、apps/web/tests/e2e/traces-journey.spec.ts

**Docs and compatibility impact:** docs/implementation/traces-ui-design.md、apps/web/tests/e2e/catalog/traces-journey.md、apps/web/tests/e2e/TEST-CATALOG.md。校对本卡行为、限制和兼容说明。

**Rollback mode:** revert

**Migration and rollback:** 撤回本卡入口并清空视图缓存。不改数据库格式，重跑本卡 Verification。

**Security and privacy:** 遵守 ADR-TUI-01，真实凭据不进入测试输出。

**Performance budget:** 按页加载，禁止目录逐项预取正文。

**Estimated scope:** M

**Version increment:** N/A

**Release boundary:** plan release child of REL-01

**C/D coverage from:** TUI-09

**Granularity:** `type=implementation; axis=真实链路验收; recovery=撤回本卡入口并清空视图缓存; complete=yes; self-contained=yes; AC=6/8; VER=2/8; landing=1; prod-files=1; scope=M; deps=TUI-07,DEP-TUI-01; writeset=序列化于 TUI-07; release=plan release child of REL-01; split-from=N/A; exception=N/A`

### Task TUI-09: Traces 双仓配对发布

**Task type:** release

**Lifecycle / Acceptance:** in-progress / locally-accepted

**Description:** 按 REL-01 完成本仓的聚合验收和唯一配对版本交付。

**Out of scope:** 新产品行为、其他计划的文件、生产数据变更。

**Current evidence:** 两仓最新稳定版本均为 v0.45.14，Mega2 Cargo.toml 为 0.45.14。本轮基线 Mega2 1120388b、MegaUI 10fcde2b。

**Acceptance criteria:**

- [x] 最终候选完整覆盖全部成员的受审提交。
- [x] 新旧归档和真人读取兼容性满足 patch 发布条件。
- [x] 发布差异没有携带无关工作。
- [x] 本仓手写发行说明通过评审。

**Verification:**

- [x] 按成员 SHA 回查最终被测树中的全部新增守卫执行结果，逐项注明命中数。
- [x] 对照 LTS-05、MTS-11、TUI-08 的联调证据复核兼容矩阵。
- [x] 对照独立基线审核逐路径变更及共享文件的每段差异。
- [x] 逐项审查 Highlights、用户可见变化、兼容配置与迁移、验收结果、已知限制。

**Full-suite trigger:** T-2 发布点全量。MegaUI 在隔离 PostgreSQL 上执行 typecheck、lint、build、全部适用脚本守卫、CI Vitest 和适用 Playwright 套件。核对专属旅程在单独环境实际运行。

**Dependencies:** TUI-08,DEP-TUI-02。通过传递依赖覆盖本计划全部成员，核对 MTS-11 受审构建与联调栈一致。

**Deliverables:** v0.45.15 发布记录和本仓 C/D 实证。

**Implementation write set:** docs/plan/plan-20261222-traces-workspace.md、docs/plan/plan-status.md、docs/plan/README.md

**Release write set:** Inherited（../mega2/Cargo.toml 的 version 与 ../mega2/Cargo.lock，由 MTS-13 唯一写入）

**Files likely touched:** docs/plan/plan-20261222-traces-workspace.md、docs/plan/plan-status.md、docs/plan/README.md

**Docs and compatibility impact:** 同步计划、状态总表和索引。保留旧归档、已支持的旧客户端与 v1 字段，能力不足不激活新页面。

**Rollback mode:** immutable-release

**Migration and rollback:** 在投影回放、旧客户端及撤权验证全部通过前保持新读面隔离，保留原始归档和现有表。异常时关闭新入口、排空读请求，保留 Git 访问，按 REL-01 前滚并重跑受影响的整栈验证。

**Security and privacy:** 仅留脱敏证据与公开发布标识。

**Performance budget:** 复核既有容量与延时门槛，不调整阈值。

**Estimated scope:** S

**Version increment:** patch

**Release boundary:** plan release point of REL-01

**C/D coverage from:** self

**Granularity:** `type=release; axis=Traces 双仓配对发布; recovery=已推送只前滚; complete=yes; self-contained=yes; AC=4/12; VER=4/12; landing=0; prod-files=0; scope=S; deps=TUI-08,DEP-TUI-02; writeset=串行发布; release=plan release point of REL-01; split-from=N/A; exception=N/A`

## 测试矩阵

| 场景 | 输入 | 验收 |
|---|---|---|
| 正常追加 | 同一流内 S1 的 100 次追加，S2 穿插两个检查点 | S1 和 S2 的真实归属独立，按清单逐个还原 |
| 边界 | 空、缺失、部分、无末尾换行、CRLF、多字节字符、长行、重复块 | 明确状态，不拼接不同快照，不截断字符 |
| 旧新混合 | 旧单片、旧 50 MiB 多片、新多片、相同内容不同布局 | 对应快照的逻辑字节相等，允许 OID 不同 |
| 阈值 | 软目标和 50 MiB 前后各一字节、999/1000 片 | 与源端硬限制和三位编号一致 |
| 恢复 | 失败重试、重启、索引滞后、追加后回退版本 | 无数据丢失，区分原始归档与可查询状态 |
| 真人读取 | A 获权、B 无权、A 撤权、同流不同会话 | 逐请求鉴权，错误不泄漏正文 |
| TUI-09 | 最终树与两仓 tag | 逐卡内容一致，两侧版本镜像均成功 |

## 追溯表

| 任务 | 目标 | 测试筛选词 | 关键判据 |
|---|---|---|---|
| TUI-01 | 核实真人身份传递 | identity | 浏览器不持有上游令牌 |
| TUI-02 | 建立真人只读 BFF | proxy | 日志只含模板及状态 |
| TUI-03 | 隔离演示会话 | demo | 真实 Traces 请求不会降级到 fixture |
| TUI-04 | 按项目浏览 Stream | streams | 能力不可用时可重试 |
| TUI-05 | 按 Stream 浏览 Session | sessions | 错误游标可重置 |
| TUI-06 | 浏览会话与 Checkpoint | checkpoints | 移动端可用键盘切换检查点 |
| TUI-07 | 阅读单个脱敏快照 | transcript | 在途请求晚到不能复原已清空的正文 |
| TUI-08 | 真实链路验收 | journey | 上游断开能恢复重试 |
| TUI-09 | Traces 双仓配对发布 | REL-01 | 仅一次配对版本发布且双仓 D 成功 |

## 里程碑验收与回滚

TUI-09 在三仓联调完成后按 REL-01 执行，签名、远端引用、CI 和版本镜像证据按两个 SHA 分开核验。

TUI-01 只使用现有登录回调和服务端测试客户端直连 MTS-10，分别验证 A、B 和撤权，不能要求尚未创建的 BFF。TUI-02 实现八路代理，清除非真人凭据并仅转发经验证的真人会话 cookie 至固定 origin，禁止把用户输入作为转发目标。TUI-04 至 07 各自运行聚焦测试。MTS-11 之后的配对发布若只变化版本号和锁文件，核实产品源码等价与能力探测；存在实质差异则使用当前版本复跑受影响矩阵。

TUI-08 使用独立已启动的前后端、空用户上下文和专属数据库。由测试启动器核对部署 SHA、构建产物摘要、server_id、目标和存储状态，拒绝默认地址回退、网络拦截模拟和缺失环境。四组顺序运行，每组使用独立账号和项目。记录浏览器视口和语言。用真实 hook 采集并通过 `libra agent push --mega2 --target /project` 追加到该组；F 中重复块等人工构造样本另行推送。先暂停索引观察 pending，再恢复并每 2 秒读取目录，120 秒未达到预期 tip 则失败。按检查点逐页比对浏览器纯文本与 Git 重组字节（CRLF 在 DOM textContent 层校验），包含非 ASCII、末页和旧多片。大样本只保留滚动摘要。切换 S1/S2、登出、更换用户、撤权后刷新以及上游停止再恢复，检验不可访问、无旧正文和可重试。最后回收临时项目和身份。

### 故障恢复矩阵

按责任层执行。上传归 LTS-05，API 恢复归 MTS-11，真人浏览器归 TUI-08。其他层仅供故障分流，不反向阻塞本仓验收。

| 症状 | 处理 | 恢复验证 |
|---|---|---|
| 上传失败 | 保留本地历史，确认远端 tip 后重试 | 已发布 tip 与唯一对象数 |
| Git 正确而 API 缺页 | 停止开放有误的读面，重建投影 | Git 与分页字节摘要相等 |
| 用户切换后数据残留 | 关闭入口并清空本地状态 | 双用户真实浏览器复验 |

## 风险登记

| 风险 | 负责人 | 限制措施 |
|---|---|---|
| 小块导致对象数量上升 | Libra | 同时测对象数、清单大小和 Push 预算 |
| 历史投影与新写并发 | Mega2 | 固定水位重放，切换前比较与重试 |
| 上游未启用或身份不可用 | MegaUI | 保持入口关闭，记录依赖，禁止使用共享令牌 |
| 版本占用或未通过发布门 | TUI-09 发布者 | 暂停发布，核对 SHA 后依 REL-01 恢复 |

## 性能与容量摘要

### 共享样本与判定口径 R2

LTS-01 定义样本，MTS-01 可独立按下列算法构造。S1 每轮追加 100 行，共 100 轮。第 i 行（0..9999）的 ASCII 前缀为 `{"seq":i,"text":"`，i 替换为无前导零十进制。追加小写 x，最后追加双引号、右花括号、LF，使整行恰为 1024 字节。计量点为脱敏后交给 writer 的确定性输入，断言末轮 SHA-256 为 `e36d54cf82011f698f6cc2a60a6980208159e1d049a7dd0f2a58d224523768ae`。真机 hook 另用受支持 provider 的合成会话证明采集，不能假设任意 JSONL 会触发 100 个 Turn。

| 软目标 | 不同正文 OID | 清单中引用次数 | 唯一正文 B | 放大 |
|---|---:|---:|---:|---:|
| 旧 50 MiB | 100 | 100 | 517120000 | 50.5000 |
| 64 KiB | 250 | 7938 | 13279232 | 1.2968 |
| 256 KiB | 138 | 2022 | 23240704 | 2.2696 |
| 1024 KiB | 109 | 544 | 60989440 | 5.9560 |

上表为按行边界枚举前缀的理论对照。按每个独立空栈、单 stream、单 hash_kind 的 S1 最终可达正文 OID 集合去重。实测分母 10,240,000 B，门槛 ≤3 倍且相对旧版减少 ≥90%，不能用总传输量代替。选达标且唯一对象最少的候选，预计 256 KiB。逐轮 push，扫描最终键与 manifest 交叉核对，另计遗留未引用对象、全部 Git 字节、PACK、投影及关联行、每轮 P95 和峰值 RSS。新旧策略同硬件同配置，记录预热、样本数、版本。相同 tip 重试增量须为零。中间插入、截尾和布局切换另测，不承诺其稳定前缀。

将 S2 的两个 checkpoint 插在 S1 第 20、80 轮之后，排除在 S1 容量统计之外。另建小样本 F，含同一流两个会话、重复 part、多字节跨页、末尾唯一标记、空与缺失正文。旧单片与新多片用相同逻辑输入分开归档。真实文件采集遵守 observed_agents/transcript_source.rs:49 的 16 MiB 上限，越界只验原拒绝或降级语义。50 MiB ±1、999/1000 片及超限逻辑长度使用独立 writer、构造归档或计数 reader，不通过放宽采集限制制造样本。

### 交付证据与停止条件

MTS-01 在 tests/integration_traces.rs 建立可重跑的隔离栈准备入口，登记命令、固定版本、临时项目、server_id、测试身份及绑定方式、探活与销毁步骤，不记录密钥。LTS-05 和 MTS-11 必须各自在 SHA-1/256 × legacy/active 四组独立空栈执行新旧对照，记录每组 stream、tip、计数和摘要。每次核查数据库实际状态，禁用、跳过或无测试命中均不算通过。TUI-08 复用这四组已验证归档和相同服务构建，重新 push 小样本 F，补齐浏览器验证。服务或输入变化则重跑受影响的上游矩阵。各仓仅对下列本层门负责，后继测试不作为上游完成的前置。

## 兼容与文档收口

逐卡同步设计文档的实际交付状态和 E2E 目录。Bot API 不变，现有会话路由保留，不增环境配置或数据库迁移。 若受测契约发生变化，先更新受影响卡、依赖与写集并复审。

## 实施证据汇总

### 2026-12-24 22:09:27 UTC · TUI-09 · in-progress / locally-accepted

TUI-08 前项31c7badddb6f67a442daf0079b5cd62d88628488，已核对 gpgsig 与 DCO。

- 受测内容 SHA-256 c43ad8cf599c0426a6c4f9bfe3da23d2aee43eb0ba4dec2418e4bf89438a179e。通过 4214，失败 0，跳过 4，必需项跳过 0。独立复审 PASS。
- A · 聚焦 12 文件 168/168，隔离 PG 和浏览器 8/8，均使用当前构建 bwnJQW0x0v4gJ2t7Gr6dZ 的源码。 另执行正式旅程四组及旧布局复读四组，均通过。聚焦 Vitest 不重复计入全量。 已发布 .811 额外执行四组浏览器验收，全部通过。
- B · 2026-12-24 15:34:13 至 16:34:23 UTC，七份补丁逐步重放后执行 CI 全量 Vitest，471 文件 4193 通过、0 失败、5 条件跳过。EG-11 于 16:20:16 UTC 接独立真实 Mega2 补测 1/1，通过后剩四项外部飞书 Q2/Q3。Trace 要求的用例均执行。
- static · 主候选隔离 PG 运行 turbo build lint typecheck 37/37，缓存 22。七个脚本守卫通过，含 261 条文档链接。
- review · 独立复审通过，已复核各成员提交、功能和测试文件、逐卡验收与发行说明。远端验收另计。

按验收项与验证项原顺序逐条记录：

1. 逐提交检查父链、签名、DCO 和分卡写集。末树与受审文件逐字一致，末项 31c7badddb6f67a442daf0079b5cd62d88628488。
2. legacy 与 active 各含 SHA-1、SHA-256，新旧布局 102 个检查点一致，旧多片与回退推送均在主副本读取成功，独立登录用户矩阵验证撤权和恢复。
3. 相对 10fcde2b 精确核验 33 个产品、测试和文档文件及三份计划文件，未引入 Pi 或 deploy 变更。
4. 英文发行说明经独立审阅通过，SHA-256 2f3e59c44dac977edc384f2be10ae00d30b51cf9f66cf2387c626caa08360dd4。
5. 按补丁次序复查末树。TUI-01 BOT-09 命中 1，02 和 03 的代理 49、handler 4、demo 1，04 的 favorites 14、nav-config 8、rail 17、streams 1，05 的 sessions 2，06 的 checkpoints 1，07 的 transcript 3 及旧链接跳转，08 的 live-stack 8 和 ci-parallel 4。 PLAN 57129390bcf0、TUI-01 f3690b51006a、TUI-02 e2ce85272a3c、TUI-03 4034e2ae496b、TUI-04 fcb9b588e792、TUI-05 51fa72f3673d、TUI-06 90cf71225966、TUI-07 8835b54d381a、TUI-08 31c7badddb6f。
6. 2026-12-24 UTC，专属栈单 worker、零重试、无网络拦截、关闭预演。按正式开始、正式通过、旧布局通过依次记录。legacy sha1 16:19:21 16:28:25 16:33:58。active sha256 17:02:00 17:09:42 17:12:47。legacy sha256 17:22:10 17:25:06 17:26:14。active sha1 17:26:22 17:28:18 17:29:11。首次 34681 曾遇宿主负荷下服务租约丢失，恢复后按相同预算从头执行。
7. 从独立 main 10fcde2b 归档零模糊回放七份增量。逐卡核对 33 个实现和测试文档路径中 15 个共享文件，全部文件共 130 个连续差异段，末树逐字节匹配。libra status 仅含上述 33 份及三份计划文件。
8. 已逐项核对说明稿涵盖工作区浏览、旧链接条件、Better Auth 与现有上游配置、迁移边界、构建和测试记录、只读及不完整采集等限制。

### 2026-12-24 22:08:26 UTC · TUI-08 · in-progress / locally-accepted

TUI-07 前项8835b54d381a93314ce977a7ef4d4f41459d5b72，已核对 gpgsig 与 DCO。

- 受测内容 SHA-256 2f8289da0f24317a268eed909bed8d14821cefcc2f5eeeaafe53471f8154baf8。通过 4210，失败 0，跳过 4，必需项跳过 0。独立复审 PASS。
- A · 2026-12-24 14:56:59 至 15:02:42 UTC。逐卡 CI Vitest 聚焦 104/104。一次性 PostgreSQL、单 worker、零重试，累计 Playwright 8/8。环境 NODE_OPTIONS=--import=tsx 下默认套件由 387 项变为 386 项，专属旅程仍单独收集 1 项。 总数按全量 4193、实测 EG-11 一项、聚焦浏览器八项、正式与旧布局各四项统计，不重复累计聚焦 Vitest。
- B · 2026-12-24 15:34:13 至 16:34:23 UTC，七份补丁逐步重放后执行 CI 全量 Vitest，471 文件 4193 通过、0 失败、5 条件跳过。EG-11 于 16:20:16 UTC 接独立真实 Mega2 补测 1/1，通过后剩四项外部飞书 Q2/Q3。Trace 要求的用例均执行。
- static · pnpm turbo run build lint typecheck --concurrency=2，37/37，缓存 22。脚本检查 261 条文档链接通过。
- review · 独立审阅核对七份补丁、旧页中间态和最终目录，静态复审 PASS。受测摘要为从 main 10fcde2b 依序应用至本卡的当前增量补丁 SHA-256。

按验收项与验证项原顺序逐条记录：

1. 四组真实 hook 推送时暂停索引，核对 accepted_tip、页面 Indexing 与旧 indexed_tip。恢复索引后轮询到 indexed_tip 与独立恢复的 tip 一致，进入详情。
2. 每组逐项对比独立恢复摘要与浏览器 UTF-8 字节区间。候选 102 个检查点共 517120020 字节，经旧单片布局 A2 会话独立复读 3996 页，另核对旧多片 52428827 字节及真实 hook 和构造样本。
3. 四组共 12 个端点匿名 401、B 404、A 与 A2 200。主、副本、BFF 均逐次裁定 A2 200、撤权 404、恢复 200 和 B 全程 404。浏览器撤权续页和重载均无正文，恢复后重试成功。 首组正式退出后追加实验中旧会话恢复被拒，改用独立栈完整复测撤权前中后和 .811，均通过。
4. 四套环境的真实 hook 与人工样本，在 en 和 zh-CN 下均执行 1440×900 与 390×844 浏览器阅读，逐页对照正文摘要，含空正文和跨页。
5. 聚焦浏览器 8/8，真实旅程 4/4 在恢复后访问 sess_demo，均显示不可用且无用量节点。
6. 四组暂停上游后重载确认不可用提示，恢复服务后 Retry 成功。退出清除正文并重定向，切换 B 后详情仍无正文。
7. 同步 traces-ui-design.md、TEST-CATALOG.md 和 catalog/traces-journey.md，隔离旅程只在独立命令执行。
8. 2026-12-24 UTC，专属栈单 worker、零重试、无网络拦截、关闭预演。按正式开始、正式通过、旧布局通过依次记录。legacy sha1 16:19:21 16:28:25 16:33:58。active sha256 17:02:00 17:09:42 17:12:47。legacy sha256 17:22:10 17:25:06 17:26:14。active sha1 17:26:22 17:28:18 17:29:11。首次 34681 曾遇宿主负荷下服务租约丢失，恢复后按相同预算从头执行。
9. 共享负载基线工作树 libra 0de426ab9c9bdceb9cf7708f72029a26767f19fe，mega2 1120388b7f53c12e22f32077069f8b82d55c3ec1，megaui 10fcde2bd82e54f432dd018dd5f3c056cdaf91ea。UI 产物 015a000c6ea70a895a8d267292f02f270431927416ad3a9f068ba07f2a6e1592，Mega2 产物 12c2d5e7cef76a2aef52b5dffd434dbbbecc94792142dbb52a93e209510c8a11，本轮 Libra CLI 5828ab41ced6c22b7ae0c462b7e5877be3a0771e4758bea536b230216237cfd1，旧版 CLI 9b20f77454cf190596dd197f235079e1a7ff8f009f9429bc299b86836766f434，浏览器实际调用的 Libra driver cdb5d3997e6d6caaad0a36e5e1551519cbd79306941ed9a0aa89435756e8b5e7。

### 2026-12-24 22:08:11 UTC · TUI-07 · in-progress / locally-accepted

TUI-06 前项90cf71225966770154206763aeb65adb99969598，已核对 gpgsig 与 DCO。

- 受测内容 SHA-256 2637bfb456bd7b6789ed5743bd4e23848c92bf24f95977f913c05a8504e860b5。通过 100，失败 0，跳过 0，必需项跳过 0。独立复审 PASS。
- A · 2026-12-24 14:53:05 至 14:56:59 UTC。逐卡 CI Vitest 聚焦 92/92。一次性 PostgreSQL、单 worker、零重试，累计 Playwright 8/8。
- B · implementation，B 组没有额外类型门。
- static · pnpm turbo run build lint typecheck --concurrency=2，37/37，缓存 12。脚本检查 261 条文档链接通过。
- review · 独立审阅核对七份补丁、旧页中间态和最终目录，静态复审 PASS。受测摘要为从 main 10fcde2b 依序应用至本卡的当前增量补丁 SHA-256。

按验收项与验证项原顺序逐条记录：

1. 等待旧快照续页时切换快照，解除旧请求后正文节点仍为空。
2. 逐项核对资源替换、UTF-8 字节缺口和六页 128 KiB 阅读窗口，错误时清屏。
3. 重复 part2 游标触发不一致提示并移除正文。
4. 中文、标签字面量和换行保持原文，没有生成图片元素。
5. 空正文展示专门提示，多页只在 truncated 时允许继续。
6. 跨标签退出并复核失败后卸载正文，账号变化按会话与用户键重建阅读区。
7. 模拟续页撤权 404，显示不可用并移除已展示正文。
8. 切换时取消在途请求，晚到响应不再写回。
9. 同步 traces-ui-design.md、TEST-CATALOG.md、catalog/traces-transcript.md 和 catalog/traces-demo.md。
10. traces-transcript.spec.ts 3/3，覆盖错页、重新阅读、503 续读与退出。累计浏览器 8/8。
11. traces-demo.spec.ts 1/1，四种旧别名均跳转规范 ID 并显示实际详情标题。

### 2026-12-24 22:07:57 UTC · TUI-06 · in-progress / locally-accepted

TUI-05 前项51fa72f3673d7cc471518a65153908a3ef291f2d，已核对 gpgsig 与 DCO。

- 受测内容 SHA-256 013d7aa4217e5e7e75eba2ca7948c4e2c7b4aebe22300c54066cf113161f1857。通过 97，失败 0，跳过 0，必需项跳过 0。独立复审 PASS。
- A · 2026-12-24 14:50:29 至 14:53:05 UTC。逐卡 CI Vitest 聚焦 92/92。一次性 PostgreSQL、单 worker、零重试，累计 Playwright 5/5。
- B · implementation，B 组没有额外类型门。
- static · pnpm turbo run build lint typecheck --concurrency=2，37/37，缓存 12。脚本检查 261 条文档链接通过。
- review · 独立审阅核对七份补丁、旧页中间态和最终目录，静态复审 PASS。受测摘要为从 main 10fcde2b 依序应用至本卡的当前增量补丁 SHA-256。

按验收项与验证项原顺序逐条记录：

1. 页内复核 session_id 与查询目标，翻页沿用已核对的会话摘要，重开后刷新计数。
2. traces-checkpoints 完成首页、more 游标和返回首页的核对。
3. 详情请求由 stream、session 和已选 checkpoint 共同定位，切页清除选中项。
4. 无可读正文时有明确提示，部分采集展示对应状态。
5. 模拟上游统计正文预取为零。
6. 390×844 视口下以 Enter 和 Space 选择不同检查点。
7. 同步 traces-ui-design.md、TEST-CATALOG.md 和 catalog/traces-checkpoints.md，更新会话测试以核对详情链接。
8. traces-checkpoints.spec.ts 1/1，累计浏览器 5/5。

### 2026-12-24 22:07:42 UTC · TUI-05 · in-progress / locally-accepted

TUI-04 前项fcb9b588e7923dd85920002dac44ad862bd71692，已核对 gpgsig 与 DCO。

- 受测内容 SHA-256 4b1008232aa5e2cda31cd6b5dfdb9c257bf021e5a7788c505c2631e970b2d463。通过 96，失败 0，跳过 0，必需项跳过 0。独立复审 PASS。
- A · 2026-12-24 14:47:53 至 14:50:28 UTC。逐卡 CI Vitest 聚焦 92/92。一次性 PostgreSQL、单 worker、零重试，累计 Playwright 4/4。
- B · implementation，B 组没有额外类型门。
- static · pnpm turbo run build lint typecheck --concurrency=2，37/37，缓存 12。脚本检查 261 条文档链接通过。
- review · 独立审阅核对七份补丁、旧页中间态和最终目录，静态复审 PASS。受测摘要为从 main 10fcde2b 依序应用至本卡的当前增量补丁 SHA-256。

按验收项与验证项原顺序逐条记录：

1. 浏览器逐字段核对 agent、session、完整 code_commit、since 和 until 查询值。
2. 切换筛选后查询只有新筛选字段，无旧游标。
3. 延迟释放旧请求，后续操作与结果仍属于当前筛选。
4. 逐卡核对 data-session-id 为真实返回值，后续 TUI-06 改为指向该 ID 的详情链接。
5. 会话行使用真实 code_link，空值不生成虚假提交链接。
6. 错误游标从首屏恢复，503 重试原游标，跨页循环终止后允许重开。
7. 同步 traces-ui-design.md、TEST-CATALOG.md 和 catalog/traces-sessions.md。
8. traces-sessions.spec.ts 2/2，含目录切换和游标恢复。累计浏览器 4/4。

### 2026-12-24 22:07:28 UTC · TUI-04 · in-progress / locally-accepted

TUI-03 前项4034e2ae496b36cc4406ef2ccdf1579d66dad745，已核对 gpgsig 与 DCO。

- 受测内容 SHA-256 70ff669745b52947a39b7b175fc3fa19a59c5e16eb5c1538d3758ed428b25bc7。通过 94，失败 0，跳过 0，必需项跳过 0。独立复审 PASS。
- A · 2026-12-24 14:45:03 至 14:47:53 UTC。逐卡 CI Vitest 聚焦 92/92。一次性 PostgreSQL、单 worker、零重试，累计 Playwright 2/2。
- B · implementation，B 组没有额外类型门。
- static · pnpm turbo run build lint typecheck --concurrency=2，37/37，缓存 12。脚本检查 261 条文档链接通过。
- review · 独立审阅核对七份补丁、旧页中间态和最终目录，静态复审 PASS。受测摘要为从 main 10fcde2b 依序应用至本卡的当前增量补丁 SHA-256。

按验收项与验证项原顺序逐条记录：

1. traces-streams 的英文与简体中文导航入口可见，导航组件测试通过。
2. 先检查读取能力，再将带空格和特殊字符的项目路径传到 resolve，按返回的目标查询。
3. 首屏与下一页依次展示上游返回的 st1、st2。
4. 切换项目重新解析并从首屏展示 st1。
5. 接收与索引 tip 不一致时出现索引中提示。
6. 上游 404 共用不可用提示，代理契约另核对两种 404 同形。
7. 能力版本不足时不查询项目，刷新能力后重试成功。
8. 同步 traces-ui-design.md、TEST-CATALOG.md 和 catalog/traces-streams.md。
9. traces-streams.spec.ts 1/1，连同旧链接浏览器累计 2/2。

### 2026-12-24 22:07:14 UTC · TUI-03 · in-progress / locally-accepted

TUI-02 前项e2ce85272a3cf26b62e3ab25a61879d9a6883480，已核对 gpgsig 与 DCO。

- 受测内容 SHA-256 02fb6d34dccdd332dd2ea81abc2c61e315479eb23d9127097e08ab06a1a965ce。通过 4195，失败 0，跳过 4，必需项跳过 0。独立复审 PASS。
- A · 2026-12-24 14:41:02 至 14:45:03 UTC。逐卡 CI Vitest 聚焦 53/53。一次性 PostgreSQL、单 worker、零重试，累计 Playwright 1/1。
- B · 移除演示触发全量。初次源码副本缺少 standalone 产物，重新构建 37/37 零缓存，两项启动与关停用例单跑及整套均通过。2026-12-24 16:16:53 至 17:17:49 UTC，CI Vitest 471 文件 4193 通过、0 失败、5 条件跳过。EG-11 接独立 Mega2 加测 1/1。合计含旧链接浏览器 1 项，聚焦与整套重复项不再累加，剩余四个飞书 Q2/Q3 需外部租户。
- static · pnpm turbo run build lint typecheck --concurrency=2，37/37，缓存 12。脚本检查 261 条文档链接通过。
- review · 独立审阅核对七份补丁、旧页中间态和最终目录，静态复审 PASS。受测摘要为从 main 10fcde2b 依序应用至本卡的当前增量补丁 SHA-256。

按验收项与验证项原顺序逐条记录：

1. traces-demo 对无流及有流的演示 ID 均核对 404 且响应无演示标题。
2. 旧入口出现不可用状态，模拟用量节点计数为零。
3. 处理器与代理契约覆盖明确指定流的旧 ID、普通键、fallback 和 unsupported 前缀，保留真实 id、title 和 threadRef。
4. 逐卡浏览器核对旧页真实标题及 ID，不可用链接指向现有 Inbox。在 TUI-07 开始跳转可用的详情。
5. 仅在投影查询成功后显示真实字段，不提供合成状态或用量，失效时使用不可用视图。
6. 同步 traces-ui-design.md、TEST-CATALOG.md 和 catalog/traces-demo.md 中的旧链接行为。
7. 单 worker 零重试运行 traces-demo.spec.ts，1/1 通过。

### 2026-12-24 22:07:00 UTC · TUI-02 · in-progress / locally-accepted

TUI-01 前项f3690b51006a0852dbd847eeecc6c4b09bb7c1a7，已核对 gpgsig 与 DCO。

- 受测内容 SHA-256 ef6333222ec6412d290ddd3fc681d939f0c6bfa74776de7004938c872c7d85d1。通过 44，失败 0，跳过 0，必需项跳过 0。独立复审 PASS。
- A · 2026-12-24 14:35:23 至 14:40:59 UTC。逐卡 CI Vitest 聚焦 44/44。
- B · implementation，B 组没有额外类型门。
- static · pnpm turbo run build lint typecheck --concurrency=2，37/37，缓存 0。脚本检查 260 条文档链接通过。
- review · 独立审阅核对七份补丁、旧页中间态和最终目录，静态复审 PASS。受测摘要为从 main 10fcde2b 依序应用至本卡的当前增量补丁 SHA-256。

按验收项与验证项原顺序逐条记录：

1. traces-proxy 验证缺失登录身份、混用认证和会话失效均为 401。
2. 2026-12-24 15:04:15 至 15:04:48 UTC，四套主副本与真实 BFF 合计 12 个端点均验证匿名 401、无绑定 B 404、已绑定 A 和 A2 200，目标一致。
3. 仅八种 GET 通过路由校验。HEAD、POST、PATCH、DELETE、PUT 和 OPTIONS 均返回 405 且未转发。
4. 拒绝未知查询键、跨端点字段与重复 cursor。
5. 声明长度超限与分块实际超限均为 413，关闭读取流。
6. 模拟无权和不存在两类上游结果，BFF 同形 404 并复核登录。
7. 代理契约断言响应 no-store，转发请求 cache 也是 no-store。
8. 审阅 route.ts 和 upstream.ts，异常只映射固定提示和状态码，不写入正文或游标。
9. traces-ui-design.md 已同步 BFF 八条白名单、非路径 UUID 形式、非法 UTF-8 与 JSON 的 502 语义。
10. 逐卡 traces-proxy.spec.ts 44/44。损坏响应映射 502，网络中断和版本不符仍为 503。

### 2026-12-24 22:06:45 UTC · TUI-01 · in-progress / locally-accepted

plan 前项57129390bcf0f498ffe28ab35f9f9defc509550d，已核对 gpgsig 与 DCO。

- 受测内容 SHA-256 af00624ce1fa8b5891a37a3de04eaaec9d1efe73dd015a48c9368d9ab307e650。通过 19，失败 0，跳过 0，必需项跳过 0。独立复审 PASS。
- A · 本次 BOT-09 命中一项通过。2026-12-24 15:04:15 至 15:04:48 UTC，四套主副本与真实 BFF 合计 12 个端点均验证匿名 401、无绑定 B 404、已绑定 A 和 A2 200，目标一致。 在 active SHA-256 栈对照撤权和恢复，三端各六次读取共 18/18 断言命中。
- B · spike 使用 Better Auth 注册并登录独立合成账户。Mega2 服务 SHA-256 12c2d5e7cef76a2aef52b5dffd434dbbbecc94792142dbb52a93e209510c8a11，前端构建 bwnJQW0x0v4gJ2t7Gr6dZ。
- static · 2026-12-24 15:11:55 至 15:16:03 UTC。基线 10fcde2b 仅加入受审三份计划文档，冻结安装通过。turbo typecheck build lint 37/37，零缓存；文档检查 259 条链接全部通过。
- review · 文档树摘要采用三份计划文件按路径排序后的 SHA-256 清单整体摘要，生产实现另经 G-12 切片审阅。 双仓 v0.3.1 计划独立复审 PASS，复核登录对照与 BOT-09 通过。

按验收项与验证项原顺序逐条记录：

1. 身份取自 Better Auth 逐用户会话。每次请求经 resolveWebActor 复核，跨标签退出时卸载旧视图。
2. 四组独立登录账户 A 和 A2 分别读取主副本与 BFF，12 个端点均返回 200，目标标识一致。
3. 2026-12-24 15:50:11 UTC，legacy SHA-1 栈。A 读未知项目与 B 读已知项目均为 404，BFF 正文字节及类型相同，均 no-store 且不写会话。
4. 16:34:35 UTC，active SHA-256 解除 A 项目绑定，同一账号第二个有效会话 A2 的下一次读取在主、副本和 BFF 均为 404。
5. 浏览器只持有自身 Better Auth 会话，BFF 仅转发当前逐用户会话。四组 BFF 均 no-store 且未写会话。
6. 在仅新增三份计划文档的独立库执行 BOT-09，1/1 通过，覆盖九条 GET、非 GET、404 与正文日志。
7. 2026-12-24 16:34:33 至 16:34:38 UTC。Better Auth 建立的逐用户会话直连主 34684、副本 34694、代理 3039，A2 在解绑前、解绑后和重新绑定后均依次为 200、404、200，B 全程 404。

2026-12-24 14:30:41 UTC · v0.3 切换。当前 G-12 各卡重新验收，以下 12 月 22 日记录仅对应旧候选。

### 2026-12-22 14:01:58 UTC · 上游 main 资格树

MegaUI 基线 `10fcde2bd82e54f432dd018dd5f3c056cdaf91ea`，Next standalone 构建 `lgB22GacH-o5duN2A6POD`，启动文件 SHA-256 为 `1ab20164e473faadbb71436fa65e567cca58618a66715b0ac39c9619870c4586`。另对 server.js、BUILD_ID、.next/server 与 .next/static 下 2166 个文件逐一核验，按相对路径排序的 SHA-256 清单摘要为 `1c6664243021d673d46362673ec51e66176c5e37d7062c693f83695b48a7502b`。Mega2 基线 `da3724a936afbb4bf11c51531f0e9a4029b7ad3f`，真人栈二进制 SHA-256 为 `7429a0d22dcb64ea3661b739c06a3ec3cd0d9d50b016d10b9f05f82dd713be22`。Libra 基线 `486e9d264817aba2c08ea50fa2851e777f09e5d5`，command_test SHA-256 为 `b4d81706e40ba8788553de99cbd062c30393236b10002261825544e0d8bf0097`。SHA 指工作树起点，联调使用含本次改动的产物。

- TUI-01/02 复用 MTS-10 隔离的真人会话与逐用户绑定，四组均核对授权、撤权及恢复、未绑定用户和退出。身份来自 Better Auth 会话，BFF 仅转发对应 cookie。直连与代理授权 A 读取 200，无权 B 和未知资源均 404，撤权后 A 下一次读取 404，未登录 401。按现有 Bot 契约、真人代理、会话 handler、导航执行 Vitest 聚焦 13 文件 122/122。
- TUI-03..07 的五份 Playwright 脚本使用单 worker、零重试，8/8 通过。上游旧接口的两项用例分别依赖隐式默认流、带斜线的路由段及虚构的统计默认值，已更新验证显式流和真实字段。浏览器首次暴露 Retry 同时匹配错误文本与按钮，改用按钮角色复核。随后发现编码冒号不能识别，现仅还原 fallback 前缀。另以真实登录及本地固定上游通过完整 BFF 核验 old、b.b、fallback%3A1234 三个旧链接均跳转规范 ID。
- 核对设计说明、E2E 总目录及六份分项说明。旧会话仅在指定流内解析别名，保留 id、title、threadRef，缺少真实统计时省略 usage 和 status。目录 503 重试原游标，遇循环游标终止并从首页重开。正文 503 清空内容后可从已核对的字节边界续读，登出、换号或身份复核失败会卸载旧阅读区。
- TUI-08 按本卡命令串行运行，未启用预演或网络模拟。每组比较 102 个百轮及双会话快照共 517120020 B 和旧双片 52428827 B。真实 hook 子进程单独启用 `LTS_HOOK_MULTIPART=1`，以 193 行验证至少四片和脱敏，与独立 F 归档共七个快照，均以中英文和 1440×900、390×844 两种视口读取。每组另以第二会话补读旧布局 102 项、3996 页，与候选 Git 恢复逐项相等。各组覆盖接收领先索引、索引追平、撤权清屏、服务断开与恢复、登出换号。对应归档见 MTS-11 资格轮。合法 writer 无法生成的缺失正文使用 TUI-06 无资源夹具核对，部分采集由 TUI-06/07 脚本覆盖。

| 存储模式和哈希 | 正式浏览器 UTC | 旧布局补读 UTC | DOM 摘要比对 |
|---|---|---|---|
| legacy / SHA-1 | 12:43:41–12:53:20 | 13:49:19–13:51:53 | 正式 131/131，补读 102/102 |
| legacy / SHA-256 | 12:53:31–12:58:04 | 13:51:56–13:54:21 | 正式 131/131，补读 102/102 |
| active / SHA-1 | 13:40:46–13:44:53 | 13:54:24–13:58:03 | 正式 131/131，补读 102/102 |
| active / SHA-256 | 13:44:55–13:49:14 | 13:58:07–14:01:45 | 正式 131/131，补读 102/102 |

active / SHA-1 经过四轮未通过的尝试。首轮在读取偏移 8126464 时遇上游 query_timeout，13:01:41 UTC 返回 503，页面清空正文并报错。第二轮在首个会话仍显示加载时触及 5 秒标题断言。第三轮 13:10:35 UTC 遇到并发 401，后续复核会话有效，同期有数据库连接获取超过 6 秒的警告。第四轮 102 项通过后，旧双片偏移 0 请求在 13:37:02 UTC 耗时 2092 ms，返回 503。待并发压力回落后使用同一构建与原始 2 秒查询预算，整组从头重跑通过。两组 legacy 主服务在正式测试结束后分别因租约丢失停止，夹具在原数据与账户上重启，重新验证 A2 可读后再作只读补测。

执行 `pnpm turbo run build lint typecheck --concurrency=2` 37/37、七个 `scripts/check-*.sh`，以独立 PostgreSQL 和 CI 同款单 worker 执行 `CI=true VITEST_MAX_WORKERS=1 pnpm vitest run`，12:22:13 至 13:39:45 UTC 共 4651.53 秒，471 文件通过、3 文件条件跳过，4183 项通过、0 失败、5 项条件跳过。飞书外部目录 Q2 和 Q3 的四项依赖授权，不向外部服务发起请求。另一个可选的 PK-06 本地登录用例以 SMOKE_AUTH=1 和原始 200 ms 预算的中文搜索套件独立复跑，17/17 通过。EG-11 匿名工作区用例在强制鉴权的真人栈上按预期拒绝，随后使用隔离回环实例和原版 config-review.toml 验证 1/1 通过。Traces 必需用例无跳过。前几轮为同步新增的别名、历史接口修复而主动停止，不计入成功结果。

- 2026-12-22 10:54:15 UTC · 四组真人测试均正常退出。临时浏览器、回调、账号、会话、项目及数据库已回收。独立静态交叉复审确认固定水位、代表命中与字节范围均通过。发布门不计入本地功能验收。

- 2026-12-22 10:30:25 UTC · TUI-08 正式 PASS。前端 db76577b 工作树构建 MgstnYBCOD1AWDFLfxvGh，上游回调 10fcde2b，Mega2 4cf38086 工作树构建 879dcd04，Libra 9f6df82 工作树，完整 SHA、stream、tip 见 LTS-05 和 MTS-11 同组表。真实登录和 /project，未启用 TRACES_REHEARSAL，无网络模拟。2026-12-22 UTC legacy SHA-1 10:09:13–10:15:17、legacy SHA-256 10:15:28–10:18:07、active SHA-1 10:22:48–10:25:23、active SHA-256 10:25:34–10:27:23。4/4 通过。每组 S1/S2 102 项共 517120020 B、旧双片 52428827 B、真实 hook 与 F 共 7 项各 4 次，合计 131 份 DOM 滚动摘要逐个匹配。中英文与两种视口用于 hook/F，大归档在英文桌面核对。覆盖 pending→就绪、撤权与恢复、登出换号和上游断开重试。第二账号只读补测旧单片 4/4，每组另 102 项、3996 页、517120020 B，新旧字节完全一致。全量 Vitest 第二轮 3957 通过、1 失败、6 跳过，中文排版 P95 514.96 ms 超过 200 ms，原阈值单独复跑 16/16 通过。

- 2026-12-22 10:11:38 UTC · MgstnYBCOD1AWDFLfxvGh 修复固定水位下翻页期间计数漂移，追加 2→3 条时续页保留 2、回首页显示 3。build/lint/typecheck 37/37，聚焦 Playwright 6/6。正式四组按计划顺序运行，每组一个 worker，同一用户上下文内以三个独立标签页分担 S1 的完整逐页 DOM 比对。

- 2026-12-22 09:41:36 UTC · 工作树构建 Eh5NKZ9xF3qrvNmZP6VmX，build/lint/typecheck 37/37，聚焦 Playwright 6/6。34672 真实登录预演 1/1 覆盖 hook/F、双语及视口、撤权、断连、恢复与换号。TRACES_REHEARSAL 未覆盖 100 轮和旧双片，不记正式通过。

- 2026-12-22 09:00:01 UTC · 候选基线 db76577b，standalone 摘要 af3d3bb1f9b5820cb3525f249cd0f0020a25f63b552fc7768696a74eab036548。现有回调上游 10fcde2b，配 Mega2 ae2de720 产物。游客 401，绑定 A 200，未绑定 B、未知目标、A 撤权均同形 404，恢复 A 200。no-store，无 Set-Cookie。代理与 Bot 契约 29/29，Playwright TUI-03..07 5/5，turbo build lint typecheck 37/37（含 11 缓存）。真实 TUI-08 仍待整栈。

- 2026-12-22 08:50:08 UTC · 现有登录回调 A/B 隔离账户各 200。真人代理契约 20/20、导航 78/78、类型检查 12/12。并行准备未发布候选，按原依赖验收，尚待上游 MTS-10、11 真实联调。TUI-04 入口使用现有主导航配置。 全链路隔离项目统一使用现有 fixture 的 /project，各栈独立数据库和对象目录。

逐卡登记 UTC、SHA、命令、命中数、通过/失败/跳过数、指标、回滚结果和 C/D 运行标识。外部依赖缺失记 blocked。

## Review log

2026-12-22 13:57:07 UTC · ER-05 独立交叉复审 PASS。资格树 10fcde2b 的 32 份产品、测试及设计文档按相对路径升序，每行文件 SHA-256、两个空格、路径与 LF，清单 SHA-256 为 `18143724ed32ee80082491f873b442c4c04a53574f1779859a9368f2bb755379`。复核 Mega2 da3724a9 与 Libra 486e9d26 的契约，显式流归属、旧别名与规范 ID 隔离、账号切换清屏、目录 503 与循环游标、固定摘要、正文范围及资源一致性均未发现遗留阻塞项。复审核对了 21 份分卡日志，未将额外 Bot 容器启动超时计作通过。最终 CI 环境下的聚焦及全量测试包含 Bot 回归，实测和版本边界见实施证据。该回执不覆盖远端发布。

R1 · 2026-12-22 08:22:03 UTC · 三位独立审阅者分别核对容量与恢复、API 契约、跨仓依赖与联调，结论均为 FAIL。冻结分页与身份契约，隔离浏览器联调环境，明确最终验收责任。 R2 及后续轮次以冻结 SHA-256 的外部评审回执为准，避免修改已审字节。

## 非目标与延后项

本期不改历史 Git 对象、不跨租户去重、不开放写入型 UI，不把搜索片段当作原始正文。独立搜索页面和会话用量分析不在当前浏览链路范围。

## 完成判据

- [ ] REL-01 仅递增一次，双仓 v0.45.15 标注 tag、人工 Release 和两侧 docker.yml 的所有必需任务均已核验。

- [ ] 所有卡均达到 done / complete，状态索引和证据一致。
- [ ] 本轮矩阵与恢复演练通过，外部交付版本可追溯。
- [ ] 全量测试、文档、评审和适用发布门均有实证。
