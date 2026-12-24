# 旧会话链接

在隔离 PostgreSQL 和启用本地账户的 Web 实例执行 `pnpm exec playwright test apps/web/tests/e2e/traces-demo.spec.ts --workers=1`。使用测试身份验证演示 API 返回 404，旧页面不再展示模拟用量。带明确 streamId 的非演示链接转入真实快照目录并验证详情标题。覆盖普通 ID、点号键及 `fallback:`、`unsupported:` 两种旧前缀。
