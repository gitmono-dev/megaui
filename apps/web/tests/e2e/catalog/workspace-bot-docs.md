# workspace-bot-docs.spec.ts (BOT-14)

- **Spec:** [`../workspace-bot-docs.spec.ts`](../workspace-bot-docs.spec.ts)
- **Card:** `BOT-14`
- **Tier:** isolated Docker PG (`tmpfs`) + owned Next standalone server + real Chromium（零 stub、自动清理）

## Covered scenarios

1. 管理员签发 Bot 与 Token、人类委托人签发短期 Grant 后，Bot 经 `POST /api/mega/bot/v1/docs` 与 `PUT /api/mega/bot/v1/docs/[id]` 创建并编辑文档（生成带 `actor_bot_id` 的 v1、v2 版本）。
2. 人类打开 `/en/workspace/docs/[docId]`，核验侧栏 `[data-mega-docs="current-bot-attribution"]` 与版本历史项均渲染 `BotAttributionBadge`（展示 Bot 名称与委托人名称）。
3. 人类携带 `expectedBotWriteEpoch = 2` 保存文档（重置 `mega_docs.actor_bot_id = NULL` 并生成人类版本 v3）后刷新页面。
4. 核验当前文档 Bot 徽标自动隐藏，而历史版本 v1 与 v2 仍永久保留 Bot 归因徽标（v3 人类版本不显示 Bot 徽标）。
