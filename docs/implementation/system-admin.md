# 系统管理员

本文记录 megaui 系统管理员与代码管理员分离后的实现约定（`docs/plan/plan-20261128-system-admin.md`）。各节由对应任务卡在其提交中补充。

## 关闭遗留身份变更入口（ADM-18）

Better Auth 的 admin 插件仍注册，但下列身份写操作在 legacy 与飞书模式都不可用。HTTP 与直接 `auth.api` 调用共用 `isClosedIdentityWriteOperation`：

- `/admin/create-user`
- `/admin/update-user`
- `/admin/set-role`
- `/admin/set-user-password`
- `/admin/ban-user`
- `/admin/unban-user`
- `/admin/impersonate-user`
- `/admin/stop-impersonating`
- `/admin/remove-user`
- `/admin/revoke-user-sessions`
- `/admin/revoke-user-session`
- `/delete-user`

HTTP 回答 `404`，响应体 `{ "error": "NOT_FOUND" }`，`Cache-Control: no-store`。直接调用在改数据库之前以 `NOT_FOUND` 拒绝。`deleteUser.enabled` 为 `false`。飞书模式原有的 request、verify、get-session、sign-out 允许列表不变。

`resolveWebActor` 读到非空 `session.impersonatedBy` 时不产生 actor，因此代登录会话不能进入系统后台。
