# system-admin-orion

按 id 读取 Orion 任务。未配置时 503。系统管理员使用 task.read。响应不含 Authorization 或 secret。

## 跟随日志（ADM-28）

BFF 转发 `GET /v1/attempts/{attempt_id}/logs`，使用 `log.read`。未配置或非系统管理员时签发数为 0。`after` 原样转发。客户端断开时中止上游。流建立后角色被撤销时，20 秒内中止上游。响应不含 service JWT。
