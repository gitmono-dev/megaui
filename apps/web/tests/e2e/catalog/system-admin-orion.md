# system-admin-orion

按 id 读取 Orion 任务。未配置时 503。系统管理员使用 task.read。响应不含 Authorization 或 secret。

## 跟随日志（ADM-28）

BFF 转发 `GET /v1/attempts/{attempt_id}/logs`，使用 `log.read`。未配置或非系统管理员时签发数为 0。`after` 原样转发。客户端断开时中止上游。流建立后角色被撤销时，20 秒内中止上游。响应不含 service JWT。

## 创建任务（ADM-16）

`POST /v1/tasks` 创建 Orion 任务。请求体多一个字段、空 targets 或环境 id 不匹配时 400，JWT 签发数为 0。第一次发送的 `Idempotency-Key` 等于 operationId。同一 id 的成功重放不第二次 POST。超时记 `unknown`，返回 504，页面不自动再创建。

## 重试任务（ADM-29）

`POST /v1/tasks/{task_id}/retry`。非法 task id 返回 400，签发数为 0。明确 4xx 写 failed 审计。超时写 unknown 并返回 504，不自动再重试。成功审计只记录 task id 和动作。
