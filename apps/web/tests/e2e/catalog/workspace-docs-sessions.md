# 文档双客户端与撤权

运行 `pnpm exec playwright test apps/web/tests/e2e/workspace-docs-sessions.spec.ts --workers=1`。仅使用可销毁的测试库。需要 psql、web、真实 WebSocket 协作服务、房间写锁和内部权限检查。测试创建会话、文档及协作者记录，结束后销毁临时库。

- 两个浏览器上下文中同时改名与移块。断网后打字，重连并核对正文。恢复首个快照后，验证客户端都切换到新版本且保留标题。
- 为独立账号赋予只读权限，核对预览、面板和写入拒绝。撤权后检查标题、搜索结果、嵌入和面板。
