# 镜像仓库

工作区 Images 页面展示 Mega2 OCI Registry 的仓库目录和仓库标签，支持按仓库名称搜索、分页和查看标签。页面沿用工作区配色与布局，不提供镜像推送或删除操作。

工作区 `/workspace/images` 页面以及只读接口 `GET /api/mega/images`、`GET /api/mega/images/tags` 默认允许未登录访客直接只读访问，无需登录或会话 Cookie；非人类鉴权头（如 `Authorization`、`X-API-Key` 等）与非 `GET` 方法（含 `HEAD`）仍按 `401` 严格拒绝，响应均携带 `Cache-Control: private, no-store` 与 `Vary: Cookie`。请求经过 MegaUI BFF 后再访问 Mega2 的 `/v2/_mega/*`、`/v2/_catalog` 与 `/v2/{repository}/tags/list`。OCI Registry 保持其独立读取策略：MegaUI 不会转发浏览器会话或使用特权令牌，由 Mega2 的 OCI 读取策略决定访客可公开读取的范围；Registry 未启用、无权访问或无法连接时页面展示不可用与重试，而不是空列表。需要私有 Registry 会话访问时，应先设计并实现与 OCI 一致的鉴权和权限范围，不能绕过现有策略。

Registry 与 Web API 分别运行时，可用 `MEGA2_OCI_BASE_URL` 指向 Registry；未设置时使用 `MEGA2_PUBLIC_BASE_URL`。

目录接口使用 `n`、`last` 实现分页，`q` 按仓库名过滤；目录包含已有 manifest 的仓库。每页最多 100 项，下一页由响应 Link 指示。标签列表使用现有 OCI 标签接口，标签搜索仅筛选当前已加载项。
