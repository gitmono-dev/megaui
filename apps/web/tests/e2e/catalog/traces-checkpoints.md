# TUI-06 检查点浏览

在移动视口用键盘翻页和切换，验证无资源提示，选择检查点前后不预取正文。

本地会话与模拟响应。前置条件见 [Traces 设计说明](../../../../../docs/implementation/traces-ui-design.md)。

```sh
pnpm exec playwright test apps/web/tests/e2e/traces-checkpoints.spec.ts
```
