# system-admin-groups

`/workspace/admin/groups` 现为 Cedar 访问控制页，取代已退役的 `mega_group` 管理界面（ADM-09/10/11/22/23/24 的页面与路由均已移除）。仅系统管理员 200，其余 403。唯一事实源是 Mega2 的 `/.mega_cedar.json`。

## 页面

- 状态栏：`enforcement`（`off` / `shadow` / `enforce`）、`dirty` 未刷新警告、`revision` 前 12 位。
- Cedar 用户组：每个 `UserGroup` 的父组（复选）与成员（可搜索的用户选择器，不需要手输 `fs_<id>`）；`matainer` 显示为「维护者（matainer）」；可新建、删除。仍被引用的组由 Mega2 返回 409，页面显示其原因。
- 目录权限：每条 `Repository::"<path>"` 的可见性与 admins / maintainers / readers 组；可新增、删除，根规则 `/` 不可删除。

## BFF

`GET /api/mega/system-admin/cedar`；`POST|DELETE …/cedar/root-admins[/{username}]`；`PUT|DELETE …/cedar/groups/{name}`；`PUT|DELETE …/cedar/repos`。均需 `requireSystemCodeAdmin`，携带 `expectedRevision`（过期为 409），每次变更尝试写一行 `system_admin_audit`（`mega2.cedar.*`，结果 `success` / `rejected` / `upstream_failed`）。契约测试：`apps/web/tests/contract/system-admin-cedar.spec.ts`。
