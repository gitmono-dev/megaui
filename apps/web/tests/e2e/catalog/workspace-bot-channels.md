# workspace-bot-channels.spec.ts (BOT-39)

- **Spec:** [`../workspace-bot-channels.spec.ts`](../workspace-bot-channels.spec.ts)
- **Card:** `BOT-39`
- **Tier:** isolated Docker PG (`tmpfs`) + owned Next standalone server + real Chromium（零 stub、自动清理）

## Covered scenarios

1. 管理员签发 Bot 与 Token、人类委托人签发短期 `channels:write` Grant 后，Bot 经 `POST /api/mega/bot/v1/channels` 创建公开频道。
2. 人类委托人先在频道直接发言，随后 Bot 经 `POST /api/mega/bot/v1/channels/[id]/messages` 紧随委托人发言。
3. 在真实 Chromium 中打开 `/en/workspace/channels/[id]`，核验人类消息不显示 Bot 徽标，紧随其后的同委托人 Bot 消息绝不误折叠（`data-message-grouped="false"`）且完整展示 `BotAttributionBadge`（含 Bot 显示名与委托人名称）。
