# system-admin-code-admins

代码管理员即 Mega2 根管理员，使用双门（系统管理员 + 飞书 Mega2 代码管理员）。非管理员 403。`GET /api/mega/system-admin/code-admins` 返回 `{ admins, adminEntries }`：`admins` 原样保留，`adminEntries` 把每个身份解析为本地用户（`userId`、`displayName`、`email`），无法唯一对应的身份显示为非本地用户。页面通过用户选择器添加根管理员（`POST …/cedar/root-admins`，传 `userId`），二次确认后移除；最后一名根管理员不可移除。非飞书登录、缺少代码管理员角色或 Mega2 不可达时显示提示，而不是让页面失败。
