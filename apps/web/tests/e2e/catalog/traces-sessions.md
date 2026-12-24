# TUI-05 会话筛选

联合查询必须原样传递。验证筛选重置、旧请求晚到及坏游标恢复。

本地会话与模拟响应。前置条件见 [Traces 设计说明](../../../../../docs/implementation/traces-ui-design.md)。

```sh
pnpm exec playwright test apps/web/tests/e2e/traces-sessions.spec.ts
```
