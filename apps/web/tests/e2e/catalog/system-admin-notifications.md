# system-admin-notifications

通知事件类型只读列出。渲染 code、category、description、system_required、default_enabled。没有保存按钮。

## 更新（ADM-12）

code 不在列表中时 404，PUT 数为 0。category 和 description trim 后为空则 400。成功前保存旧的四个字段，补偿用新 operationId PUT 回去。审计只存 code 和两个布尔值，不存 description。
