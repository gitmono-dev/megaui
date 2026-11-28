# megaui 计划索引

本目录存放 `megaui` 仓库的工程实施计划、标准模板与执行状况总表。

| 计划 | 类型 | 状态与摘要 |
|---|---|---|
| [`plan-template.md`](plan-template.md) | 模板 | **现行有效（`v1.0`，2026-11-28 起生效）**（以 Libra `plan-template.md` `v2.16` 为结构母本、结合 `megaui` `AGENTS.md` 与双仓同版本发布规则建立的 megaui 自有日期计划模板） |
| [`plan-status.md`](plan-status.md) | 状态总表 | **单一执行状况视图**（按任务卡粒度汇总全仓计划状态、入口卡、`DEFER-*` 与 `DEP-*`；推进任务卡时同提交同步） |
| [`plan-20261117.md`](plan-20261117.md) | 日期计划 | **已被 [`plan-20261118.md`](plan-20261118.md) 取代**（门禁引导卡 FSL-38、FSL-22、FSL-29、FSL-71、FSL-72、FSL-43、FSL-66、FSL-39 迁入新计划沿用编号，其余卡作废、不执行；原文保留作历史记录） |
| [`plan-20261118.md`](plan-20261118.md) | 日期计划 | **已完成 · 最终版本 v0.44.0 已发布**（[megaui Release](https://github.com/gitmono-dev/megaui/releases/tag/v0.44.0)、[mega2 Release](https://github.com/gitmono-dev/mega2/releases/tag/v0.44.0)；两仓 Docker D `success`）（2026-11-20 起 REL-02：只在最后一张卡同步发布版本；最近一次执行期修订 2026-11-23：FSL-144 收口范围与 P2 偏差登记（`R145`）；2026-11-22：FSL-143 部署第 6 步例外与 FSL-144 分阶段发布链，同日新增 FSL-184，登录后直接进入工作区）（飞书邮箱验证码最小登录：`AUTH_MODE=enterprise` + `AUTH_PROVIDER=feishu`，登录页输入邮箱 → 服务端实时以飞书接口定位唯一在职成员并私聊发送 8 位验证码 → 输入验证码进入系统，首次登录建号；本地不缓存飞书数据（用户批准两项例外：验证码有效期内暂存成员资料、长期保存 `open_id` 的不可逆 keyed HMAC 绑定，见计划「非目标」与 ADR-FSL-11）；现有企业模式实现已由 FSL-132..FSL-141 全部删除（企业表由 FSL-168 前滚迁移删除）；Mock 与自动化测试保留，用户本人在真实测试租户手工验证。发布：门禁修复已发布 v0.43.1（FSL-66）、v0.43.2（FSL-39）；此后按 REL-02 逐卡只推送 megaui `main` 并以 `quality` 为完成门，全计划只在最后一张卡 FSL-144 做一次双仓协同发布 v0.44.0（共 3 次发布）；弃用声明与删除同在 v0.44.0 发布（EX-16）。Directory v1 查询由 Phase 0 唯一承接卡 FSL-117 实现并在真实租户复测（已推送），私聊发送结果按真实响应判定（FSL-170）；65 张卡（2026-11-22 新增 FSL-181、FSL-182、FSL-183、FSL-184），状态见计划各卡字段） |
