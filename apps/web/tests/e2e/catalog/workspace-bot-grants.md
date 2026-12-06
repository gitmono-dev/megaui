# workspace-bot-grants.spec.ts (BOT-35)

- **Spec:** [`../workspace-bot-grants.spec.ts`](../workspace-bot-grants.spec.ts)
- **Card:** `BOT-35`
- **Tier:** isolated Docker PG (`tmpfs`) + owned Next standalone server + real Chromium（零 stub、自动清理）

## Covered scenarios

1. 普通登录用户访问 `/en/workspace/settings?section=bot-grants` 渲染第 8 设置分区。
2. 点击「Issue short-lived grant」打开同步授权弹窗，核验默认 TTL 为 `1800` 秒（`30m`）且无续期控件。
3. 提交签发，验证一次性弹窗展示 `mgrant_*` 秘密与实时倒计时（`HH:MM:SS`），页面全程零 `mbot_*` Bot Token 暴露。
4. 关闭弹窗后明文立即从 DOM 清零，刷新页面无法复现。
5. 点击「Revoke」一键吊销，Grant 状态即时更新为 `Revoked`。
