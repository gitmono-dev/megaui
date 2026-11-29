# system-admin-entry

隔离 Playwright 配置 `playwright.system-admin.config.ts` 不读取仓库 `.env`。非管理员请求 `/{lang}/workspace/admin` 得到 403。系统管理员看到空概览，子页面数据请求数为 0。
