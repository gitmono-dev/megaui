# TUI-08 真实全链路

独立真实栈，逐组核对部署身份、Git 还原摘要、索引水位、双语和视口、撤权和上下游恢复。

默认 `pnpm test:e2e` 排除标记为 `@traces-isolated` 的专属栈用例。必须单独运行以下命令。前置条件见 [Traces 设计说明](../../../../../docs/implementation/traces-ui-design.md)。

```sh
E2E_BASE_URL="${TRACES_UI_URL:?}" E2E_SKIP_WEBSERVER=1 pnpm exec playwright test apps/web/tests/e2e/traces-journey.spec.ts --workers=1 --retries=0
```
