# Traces 会话浏览：UI 与 API 契约草案

状态：设计提案，2026-11-29。尚未实现或完成跨仓联调。以 mega2 运行版本的 OpenAPI 和源码为最终事实；存储重构计划仍在评审，不能将其视为已交付契约。

## 目标和边界

用户在 Libra 仓库启用 agent 捕获，完成一次受支持的 agent 会话，将 traces 推送至 mega2，再在 megaui 中查看同一 session 的 checkpoint 和可用的脱敏 transcript。首版只读，不设计删除、导入、编辑、自动推送、跨 stream 聚合或真实 token 用量统计。现有 `/workspace/sessions/[threadId]` 只读 `sess_demo` fixture，不能作为真实 traces 数据源，也不能把其 token、决策和引用字段伪装为真实数据。

数据流：`Libra hooks → refs/libra/traces → libra agent push --mega2 → mega2 TraceRepo → 异步索引 → megaui BFF → UI`。写入成功不意味着索引立即完成；transcript 是 checkpoint 快照，不保证每个 checkpoint 均有正文，也不保证不同 checkpoint 是互不重叠的增量。

## 首版交互

工作区增加「Traces」入口。建议 URL（均相对 `/{lang}/workspace`）：

1. `/traces?path=...`：输入或从现有代码浏览上下文带入 canonical 项目路径，解析 target；展示该 target 的 stream 列表，包含 owner、source、epoch 和索引状态。无需自行猜测 target 是否存在，404 统一显示「目标不存在或无权访问」。
2. `/traces/streams/{streamId}`：展示 session 列表，按 mega2 返回顺序分页；可按 agent、session、code commit 和时间筛选。筛选改变时丢弃旧 cursor。索引落后时显示「已接收，正在索引」，不把空列表称为没有历史。
3. `/traces/streams/{streamId}/sessions/{sessionId}`：展示 session 标识、时间、checkpoint 数、代码关联及完整性；按需分页加载 checkpoint。选择 checkpoint 后请求其 transcript，按 cursor 加载更多，明确标注脱敏、缺失、无正文或不受支持状态；安全渲染为文本，不执行内容中的 HTML。不得把 checkpoint 快照拼成未经去重的完整对话。

每页提供加载、重试、空、未授权／不可访问和服务不可用状态。stream 的 `index_pending` 与 `accepted_tip` / `indexed_tip` 显示为索引状态，不显示未经证实的完成百分比。移动端将列表和详情改为纵向布局。查询缓存按登录主体及 scope 隔离，登出或切换账户清除；正文不写入持久浏览器缓存或日志。搜索列为后续：它仅在单 stream 内执行，必须呈现覆盖是否完整及 search readiness。

## BFF 契约（提案）

所有路径均为 `GET /api/mega/traces/...`，需要 megaui 登录；使用既有 BFF 成功响应 `data` 封装和错误机制。以下是新接口提案，不代表目前已存在。BFF 仅调用固定配置的 mega2 origin，路径参数逐段编码；不接受任意上游 URL。数据字段沿用上游 snake_case 和 nullable 语义，不凭空补造状态或统计；客户端兼容新增字段，拒绝无法理解的必需版本。列表限制默认 50、最多 200，cursor 为不透明字符串，原样传递，不解析、不跨 scope 或筛选复用。

| BFF 路径 | mega2 上游 `/api/v1/traces` | 输入／主要返回 |
|---|---|---|
| `capabilities` | `/capabilities` | `protocol`, `server_id`, `api_version`, `schema_version`, `limits`, `search_ready` 等 |
| `targets/resolve` | `/targets/resolve` | `path`；返回 `target_id`, `project_path`, `target_kind` |
| `targets/{targetId}/streams` | `/targets/{target_id}/streams` | `source`, `owner`, `epoch`, `limit`, `cursor`；返回 `items`, `next_cursor`, `schema_version`；每项含 `stream_id`, `accepted_tip`, `indexed_tip`, `status` |
| `streams/{streamId}/sessions` | `/streams/{stream_id}/sessions` | `agent`, `session`, `code_commit`, `since`, `until`, `limit`, `cursor`；返回 session `items` 和 `next_cursor` |
| `streams/{streamId}/sessions/{sessionId}` | 同名路径 | `session_id`, `session_key`, `checkpoint_count`, `capture_time`, `code_link`, `completeness` 和水位 |
| `streams/{streamId}/sessions/{sessionId}/checkpoints` | 同名路径 | `limit`, `cursor`；每项含 `checkpoint_id`, `resource_count`, `code_link`, `completeness` |
| `streams/{streamId}/sessions/{sessionId}/checkpoints/{checkpointId}` | 同名路径 | checkpoint 详情；按上游实际 schema 透传 |
| `streams/{streamId}/sessions/{sessionId}/checkpoints/{checkpointId}/transcript` | 同名路径 | `max_bytes`, `cursor`；返回 `text`, `truncated`, `next_cursor`, resource/digest 与字节区间 |

时间使用带时区 RFC3339，区间 `[since, until)`；正文请求默认 16 KiB、最大 128 KiB，JSON 响应上限 1 MiB。分页保持上游快照语义，不跨筛选复用 cursor。capabilities 用于显示实际能力，不能把 search 不可用解释为整个 Traces 不可用。

错误保留安全的上游语义：401 提示身份或凭据不可用；404 同时覆盖未知和无权限，不尝试区分；400 表示参数或 cursor 无效，可从第一页重新开始；409 显示受支持的安全错误类别；413 提示缩小请求；503 区分 `query_timeout` 和 `search_unavailable` 并提供手动重试。上游未启用时路由也可能返回 404，不能单凭此推断关闭。不得把上游原始异常、凭据、transcript 或 cursor 写进日志。迁移期的具体状态码待重构最终实现确认，不预设特定响应。

## 身份：首要联调关卡

mega2 traces 查询使用与 traces Git 相同的认证，并对 scope 检查 active credential binding 和 target 读取授权；404 有意隐藏不存在与无权限的区别。megaui 现有 mega2 client 只转发 cookie，不能据此假定可调用 Traces API。实现前必须用真实的 megaui 登录、对应 mega2 凭据、两个不同权限用户与实际部署认证模式验证一种逐用户身份传递方式；证据需证明撤权后生效、不能跨用户读、且凭据不暴露浏览器。没有满足上述条件的方案时，真实数据功能保持关闭；不得以共享高权限 token 或仅前端过滤代替授权。具体凭据签发、生命周期与是否能复用现有账户认证，属于待验证事项，不在本草案中宣称已解决。

## 从 Libra 到 UI 的验收

1. 在隔离仓库按支持的 agent 选择 `libra agent enable --agent <name>`，运行一次真实会话，再用 `libra agent session list` 和 checkpoint 命令确认有捕获；正文缺失需如实显示。准备有授权的 mega2 target、traces 配置、绑定和凭据。
2. 使用配置好的 remote 执行 `libra agent push --mega2 --target /project/foo --token-file <path>`，保留脱敏的结果与 stream 身份；出现 `scope_resolution_pending` 时按 Libra 契约确认，不能误报失败或虚构 stream。
3. 使用同一有权主体经 mega2 API 验证 target → stream → session → checkpoint → transcript；等待异步索引，记录 accepted/indexed 状态。再通过 UI 找到同一 stream、session、checkpoint，核对可见的正文和完整性状态。token 不进入命令输出、测试报告或截图。
4. 验证不同用户权限、无绑定、撤权、未知 scope 的不可区分 404；验证分页、筛选重置、正文续读、UTF-8 截断、空正文、unsupported/invalid、索引落后、503 与服务恢复。覆盖多 stream 同名 session，URL 与缓存必须包含 stream。
5. mega2 存储重构落地后，使用最终版本重跑本流程及历史导入／不可用恢复场景，核实 API schema、错误和权限，再决定发布；部署升级期间不将空结果标记为完整。

## 最快交付顺序

1. **并行准备**：按本草案实现 fixture 驱动页面与测试；同时做真实用户凭据与目标授权的最小贯通验证。UI 保持明确的 fixture 模式，不宣称真实数据已接通。
2. **第一条竖切**：固定 origin 的只读 BFF、target → stream → session → checkpoint → transcript；先完成真实 Libra push 至 UI 的单用户和拒绝越权测试。搜索、自动刷新与跨 stream 聚合不阻挡首版。
3. **生产收口**：分页及完整性、错误与缓存隔离、双语文案、运维配置和真实端到端回归；在 mega2 重构最终版本上重新验收。若重构的最终 wire 契约改变，先更新契约测试和 adapter，再调整 UI。

## 事实来源

- Libra `docs/commands/agent.md`、`docs/commands/mega2.md`：捕获、scoped push 和查询命令。
- mega2 `docs/user-guide.zh.md` §5、`src/api_model/traces.rs`、`src/api/router/traces_router.rs`：当前读接口、认证及 DTO。
- mega2 `docs/plan/plan-20261129.md`：尚未通过评审的底层存储重构。
- megaui `apps/web/lib/adapter/handlers/sessions.ts`：现有 session fixture；`packages/engine/src/services/mega2/client.ts`：现有 cookie 转发行为。
