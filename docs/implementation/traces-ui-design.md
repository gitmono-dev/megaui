# Traces 会话浏览：UI 与 API 契约

2026-12-22 的 R2 候选实现。验收状态见 [Traces 工作区计划](../plan/plan-20261222-traces-workspace.md)，本页描述本地实现及上线条件。

## 目标和边界

用户在 Libra 仓库启用 agent 捕获，完成一次受支持的 agent 会话，将 traces 推送至 mega2，再在 megaui 中查看同一 session 的 checkpoint 和可用的脱敏 transcript。首版只读，不设计删除、导入、编辑、自动推送、跨 stream 聚合或真实 token 用量统计。旧入口 `/workspace/sessions/[threadId]` 只在提供明确的 streamId 和非演示的有效 ID 时跳转至对应 Traces 会话。演示 ID、缺少 stream 或不合法的链接显示不可用；旧 API 返回 404。明确指定流后，旧链接允许普通键，以及带 `fallback:`、`unsupported:` 前缀的安全别名。含路径分隔符或超出安全字符集的旧键须改用旧会话 UUID。线上不提供模拟 token、决策或计数。

数据流：`Libra hooks → refs/libra/traces → libra agent push --mega2 → mega2 TraceRepo → 异步索引 → megaui BFF → UI`。写入成功不意味着索引立即完成；transcript 是 checkpoint 快照，不保证每个 checkpoint 均有正文，也不保证不同 checkpoint 是互不重叠的增量。

## BFF 契约

所有路径均为 `GET /api/mega/traces/...`，未登录的访客也可请求，能否读取由 Mega2 的 `public_read`（默认开启）决定；使用既有 BFF 成功响应 `data` 封装和错误机制。仅允许下表八种 GET，拒绝重复及未知查询键。BFF 仅调用固定配置的 mega2 origin，路径标识仅接受 ASCII 字母、数字、下划线和短横线；不接受任意上游 URL。数据字段沿用上游 snake_case 和 nullable 语义，不凭空补造状态或统计；客户端兼容新增字段，拒绝无法理解的必需版本。列表限制默认 50、最多 200，cursor 为不透明字符串，原样传递，不解析、不跨 scope 或筛选复用。

| BFF 路径 | mega2 上游 `/api/v1/traces` | 输入／主要返回 |
|---|---|---|
| `capabilities` | `/capabilities` | `protocol`, `server_id`, `api_version`, `schema_version`, `limits`, `snapshot_read_version`, `search_ready` 等 |
| `targets/resolve` | `/targets/resolve` | `path`；返回 `target_id`, `project_path`, `target_kind` |
| `targets/{targetId}/streams` | `/targets/{target_id}/streams` | `source`, `owner`, `epoch`, `limit`, `cursor`；返回 `items`, `next_cursor`, `schema_version`；每项含 `stream_id`, `accepted_tip`, `indexed_tip`, `status` |
| `streams/{streamId}/sessions` | `/streams/{stream_id}/sessions` | `agent`, `session`, `code_commit`, `since`, `until`, `limit`, `cursor`；返回 session `items` 和 `next_cursor` |
| `streams/{streamId}/sessions/{sessionId}` | 同名路径 | `session_id`, `session_key`, `checkpoint_count`, `capture_time`, `code_link`, `completeness` 和水位 |
| `streams/{streamId}/sessions/{sessionId}/checkpoints` | 同名路径 | `limit`, `cursor`；每项含 `checkpoint_id`, `resource_count`, `code_link`, `completeness` |
| `streams/{streamId}/sessions/{sessionId}/checkpoints/{checkpointId}` | 同名路径 | checkpoint 详情；校验归属，仅保留契约字段 |
| `streams/{streamId}/sessions/{sessionId}/checkpoints/{checkpointId}/transcript` | 同名路径 | `max_bytes`, `cursor`；返回 `text`, `truncated`, `next_cursor`, resource/digest 与字节区间 |

时间使用带时区 RFC3339，区间 `[since, until)`；正文请求默认 16 KiB、最大 128 KiB，JSON 响应上限 1 MiB。分页保持上游快照语义，不跨筛选复用 cursor。每次查询先核对 capabilities 的 protocol 和 snapshot_read_version=2，缺少版本则返回 503。server_id 为元数据，兼容上游 UUID 的花括号与 urn:uuid: 形式，路径 ID 规则不变。search_ready 独立，不能把 search 不可用解释为整个 Traces 不可用。

401 表示身份不可用，包括混合凭据、多个会话 Cookie，以及 Mega2 关闭 `public_read` 后的访客请求。404 统一覆盖无权与不存在。400 需要检查参数或从首页重开，409 表示冲突，413 表示请求或结果超限。502 表示上游响应不符合契约（包括无效 UTF-8 和损坏的 JSON），503 表示服务或所需版本暂不可用。错误不透传原始异常，应用不记录正文或游标。所有响应均为 private, no-store，按 Cookie 区分。

## 身份与联调条件

BFF 仅选择一个 Better Auth 会话 Cookie 交给 resolveWebActor，拒绝混合的非真人身份，向固定 Mega2 地址只转发同一会话 Cookie。没有会话 Cookie，或 Cookie 未通过 resolveWebActor 核验时，不转发任何 Cookie，按匿名请求交由 Mega2 决定。Traces 页面与旧会话链接仅对 GET、HEAD 免登录；BFF 另外只对访客开放 `GET /api/mega/sessions/{alias}`。其余工作区页面、接口和 Bot 路由仍需各自的凭据。禁止重定向或共享凭据。Mega2 回查逐用户身份并校验绑定与读取权限。上线前需在同一隔离栈核对两个账户的直连和 BFF 结果、无绑定及撤权后的同形 404、退出后的匿名读取（关闭 `public_read` 时为 401）和重新登录恢复。仅有模拟测试或 Bot 回归无法证明真人链路通过。

## 契约与验证来源

- Mega2 的 `src/api_model/traces.rs` 和 `src/api/router/traces_router.rs` 定义 DTO 和路由。
- MegaUI 的 `apps/web/lib/traces/contract.ts` 定义八种只读模板和响应校验。`pnpm vitest run apps/web/tests/contract/traces-proxy.spec.ts` 独立验证代理边界。
- 旧会话回归见 [traces-demo](../../apps/web/tests/e2e/catalog/traces-demo.md)。

## 工作区操作

在中英文工作区主导航打开「追踪记录」或 Traces。页面地址均相对 `/{lang}/workspace`。

- `/traces` 接受项目路径。提交时核对协议能力，再解析为目标 ID，按上游顺序显示各数据流及接收、索引两个 tip。两者不一致时显示正在索引。修改路径会立即清空旧结果。
- `/traces/streams/{streamId}` 以会话键展示记录，链接使用服务端返回的会话 ID。可联合筛选智能体、会话键、完整提交 ID 和 RFC3339 起止时间，区间含起点、不含终点。提交新条件后从首页读取，无代码关联时不生成跳转。
- `/traces/streams/{streamId}/sessions/{sessionId}` 展示会话及按页加载的检查点。首页读取前后核对会话水位与数量，续页保持这份摘要，返回首页后重新获取。键盘聚焦检查点后按回车或空格展开详情。身份缺失和部分采集分别提示。部分采集仍可阅读已脱敏且具有明确范围的正文。无可读资源时不请求正文，存在正文时由用户主动点击阅读。切换检查点会关闭旧阅读区。

正文使用纯文本，默认按 16 KiB 请求，长文可在首次阅读前选择 128 KiB，允许上游返回短页。每次继续阅读检查资源、摘要、UTF-8 字节范围和游标是否有效。窗口保留最近四页，显示当前区间与总长；可随时从头重读。正文不写入缓存或 URL。登录状态或账号改变、离开页面、切换资源以及读请求失败都会移除当前正文。权限变化在下次请求或刷新时生效。访客可直接浏览，Mega2 返回 401 时引导登录，未知和无权统一为不可用。无效筛选或游标从首页重试，数据不一致和超限分别提示，服务不可用时可手动重试。

## 隔离浏览器验收

聚焦用例采用临时 Better Auth 用户和受控响应。默认 `pnpm test:e2e` 排除标记为 `@traces-isolated` 的专属栈用例。须单独执行真实链路用例 `apps/web/tests/e2e/traces-journey.spec.ts`，它不拦截网络，要求专属数据库、空浏览器上下文及以下隔离环境。运行前须确认没有其他任务在使用对应的用户或服务，测试会暂停索引、停止并恢复服务、撤权、恢复权限及登出。

| 配置 | 约束 |
|---|---|
| `TRACES_UI_URL`、`E2E_BASE_URL` | 同一个回环地址，`E2E_SKIP_WEBSERVER=1` |
| `TRACES_UI_BUILD`、`TRACES_UI_SHA`、`TRACES_UI_DIGEST` | 独立部署清单路径、受测版本与构建摘要。清单含 origin、sha、binary、binary_sha256、build_id |
| `TRACES_HANDOFF`、`TRACES_MEGA_SHA`、`TRACES_MEGA_DIGEST` | Mega2 真人测试栈控制目录、受测版本与产物摘要。服务使用专属项目 /project，端口由 TRACES_MEGA_PORT 绑定 |
| `TRACES_ACCOUNTS` | 仅当前测试进程可读的目录，A、B 两文件各含一个临时会话 cookie，A 已绑定，B 未绑定 |
| `TRACES_LIBRA_DRIVER`、`TRACES_LIBRA_DIGEST` | Libra 的 command_test 可执行文件，包含 snapshot_roundtrip 用例 |
| `TRACES_HISTORY_ORACLE`、`TRACES_MULTIPART_ORACLE` | 同一测试栈中 100 轮与旧版多片独立 Git 恢复生成的 oracle.json 路径 |
| `TRACES_MEGA_PORT` | 四组使用 34681 至 34684；预演用 34672 |
| `TRACES_STORAGE`、`TRACES_HASH` | legacy 或 active，sha1 或 sha256 |

四组串行，各用独立栈和身份。在 MegaUI 根目录执行 `pnpm exec playwright test apps/web/tests/e2e/traces-journey.spec.ts --workers=1 --retries=0`。用例先核验同一栈预导入的百轮和旧多片样本，再分别触发真实 hook 和 F 样本的 Libra 推送及独立仓库恢复，先观察接收领先索引，再恢复并等待 indexed_tip 追平。对每个检查点按 DOM textContent 累积 SHA-256 与恢复结果比对，覆盖中英文和两种视口。正式验收时等待服务端完成双副本验证并在控制目录写入 ui-ready 后才撤权。完成后由启动测试栈的进程关闭服务并回收数据库、账户和临时文件。百轮和旧多片按 128 KiB、英文桌面视口逐页验收。百轮的 100 个检查点按顺序分配到同一个浏览器上下文的三个标签页，每个标签页独立翻页和计算摘要，并核对完成总数。其余样本默认 16 KiB 并覆盖全部语言和视口。设置 TRACES_REHEARSAL=1 仅执行预演，不得用于正式验收。完整容量及旧版混写数据见 Libra 与 Mega2 独立验收记录。
