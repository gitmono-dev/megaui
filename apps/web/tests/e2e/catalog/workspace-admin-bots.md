# workspace-admin-bots.spec.ts (BOT-34 / DEFER-ADM-02)

- **Spec:** [`../workspace-admin-bots.spec.ts`](../workspace-admin-bots.spec.ts)
- **Card:** `BOT-34`（承接 `DEFER-ADM-02`）
- **Tier:** isolated Docker PG (`tmpfs`) + owned Next standalone server + real Chromium（零 stub、自动清理）

## Covered scenarios

1. 系统管理员从 `/en/workspace/admin` 导航进入 `/en/workspace/admin/bots`。
2. 创建新 Bot（`slug`、显示名、作用域、路径前缀）并校验列表实时刷新。
3. 展开 2 槽 Token 管理面板，签发槽位 1，验证一次性明文弹窗展示 `mbot_*`、零写入 `localStorage`/`sessionStorage`/URL，关闭弹窗后明文从 DOM 清零。
4. 签发槽位 2，验证达到 `(2/2)` 上限时签发按钮禁用并显示槽位已满提示；刷新页面重开面板无法复现明文。
5. 吊销 1 个槽位后计数降为 `(1/2)` 且签发按钮恢复可用。
6. 点击「Deactivate」出现二次确认后提交停用，验证 Bot 状态变为 `Disabled` 且全部剩余活跃 Token 级联吊销为 `(0/2)`。
