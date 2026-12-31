# TUI-07 单个脱敏快照

验证纯文本、多字节范围、重复游标、空正文、资源错配、撤权及在途响应隔离。另以 128 KiB 分页连续读取六页，核实四页窗口和从头重读；Thinking 默认折叠，展开后按块加载并保留原始正文入口，拒绝累计块数达到总数却仍截断的响应，任一侧撤权时清空两侧并取消在途请求，pagehide 后折叠且可由用户重新展开加载。

本地会话与模拟响应。前置条件见 [Traces 设计说明](../../../../../docs/implementation/traces-ui-design.md)。

```sh
pnpm exec playwright test apps/web/tests/e2e/traces-transcript.spec.ts
```
