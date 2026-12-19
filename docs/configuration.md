# 配置参考

本文列出 megaui 使用的环境变量。常用配置的带注释样例见仓库根目录的 [`env.example`](../env.example) 与 [`.env.test.example`](../.env.test.example)；复制 `env.example` 到 `apps/web/.env`（或仓库根 `.env`）后按需修改。飞书邮箱验证码登录相关变量的详细合同见 [飞书邮箱验证码登录 · 配置](./implementation/feishu-login.md#配置)。

## 环境变量表

| 变量 | 必需 | 用途 |
|---|---|---|
| `APP_BASE_URL` | 是 | 应用对外 URL |
| `BETTER_AUTH_URL` / `BETTER_AUTH_SECRET` / `BETTER_AUTH_TRUSTED_ORIGINS` | 是 | Better Auth |
| `DATABASE_URL` | 是 | Postgres（联调栈库名 `megaui`；mega2 后端使用独立 `mega2` 库） |
| `DATABASE_ADMIN_URL` | 否 | 仅供迁移任务连接同一集群的维护库 `postgres`。不用时请完全省略。 |
| `MEGAUI_MIGRATE_LOCK_TIMEOUT_MS` | 否 | 迁移任务每次等待 PostgreSQL 会话锁的毫秒数，默认 `60000`，允许 `30000` 至 `2147483647` 的十进制整数。 |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | 否 | Google OAuth |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | 否 | GitHub OAuth |
| `EMAIL_PROVIDER` | 是 | Better Auth 邮件：仅 `test` / `smtp` / `resend`；缺失、空白或未知值 fail-closed，无默认值 |
| `EMAIL_DEFAULT_FROM` | 是 | Better Auth 发件人；缺失或空白 fail-closed，无 `noreply@example.com` fallback |
| `SMTP_HOST` / `SMTP_PORT` | 当 `EMAIL_PROVIDER=smtp` | host 必填；port 必须是 `1..65535` 的十进制整数。`test` / `resend` 下忽略 |
| `SMTP_USER` / `SMTP_PASS` | 当 `EMAIL_PROVIDER=smtp` | 必须成对非空，或都空以省略 auth。`test` / `resend` 下忽略 |
| `RESEND_API_KEY` | 当 `EMAIL_PROVIDER=resend` | 必填。`test` / `smtp` 下忽略 |
| `MEGA2_PUBLIC_BASE_URL` / `MEGA2_INTERNAL_MAIL_BEARER` | 联调 | mega2 |
| `MEGA2_INTERNAL_ADMIN_BEARER` | 否 | mega2 内部管理接口的 Bearer 口令，须与 mega2 `MEGA_OAUTH__INTERNAL_ADMIN_TOKEN` 一致。运行期懒读：缺失或空白时不阻塞 `next build`；已设置但短于 32 字符时调用方 fail-closed 报错且不回显原值。系统管理员封禁用户后，Web 以该口令调用 mega2 `POST /api/v1/admin/users/{username}/credentials/revoke-all` 撤销其 mega2 访问令牌与 SSH 公钥；未配置时改为转发操作者 Cookie，两者皆无或未配置 `MEGA2_PUBLIC_BASE_URL` 时跳过并在 `system_admin_audit` 记录结果 |
| `S3_*` | 上传 | S3 兼容对象存储 |
| `MEGA_COLLAB_INTERNAL_URL` / `MEGA_COLLAB_INTERNAL_TOKEN` | 协作 | collab 内网 + ticket HMAC |
| `NEXT_PUBLIC_MEGA_COLLAB_PUBLIC_URL` | 协作 | 源码运行和自建镜像的构建期默认值。发布镜像不再预设 `ws://127.0.0.1:7002`。 |
| `MEGA_COLLAB_BROWSER_URL` | 网页运行时 | 生产环境使用发布镜像时，须在 Web 容器运行时配置此变量才能连接协作服务。未配置时浏览器没有默认协作地址。使用 mega2 的 Compose 栈时也要在 Web 服务中设置此变量。若反向代理已将 `/collab` 转发到协作服务，填 `/collab` 即可沿用网页主机、端口和 TLS。直连时填浏览器可访问的完整 WS 地址，HTTPS 页面使用 `wss://`。 |
| `MEGA_COLLAB_SHUTDOWN_TIMEOUT_MS` | 否 | 协作服务停机总时限，默认 `10000` 毫秒，详见下文。 |
| `MEGA_COLLAB_AUTHZ_URL` | 协作服务运行时 | 内网网页端点 `/api/internal/collab/access`。协作服务用共享的 `MEGA_COLLAB_INTERNAL_TOKEN` 查询文档角色，对只读用户建立只读连接。 |
| `AI_BASE_URL` / `AI_API_KEY` / `AI_MODEL` | Agent | OpenAI-compatible |
| `MEGAUI_BOOTSTRAP_REPLACE_TOKEN` | 否 | `scripts/system-admin-replace-bootstrap.mjs` 的补偿口令。缺失或与输入不一致时不修改任何角色。脚本还要求 JSON 含 `operationId`、`fromUserId`、`toUserId`；同一 `operationId` 重放不第二次改角色 |
| `MEGAUI_SYSTEM_ADMIN_EMAILS` | 否 | 系统管理员一次性引导名单。未设置或只含空白表示没有名单，启动不写库。其它值按逗号拆分、去掉空白项并小写。每一项必须是不超过 320 字符的 ASCII 邮箱，且不能重复；否则名单非法。还没有任何消费时，非法名单使启动失败，错误文本是 `SYSTEM_ADMIN_BOOTSTRAP_LIST_INVALID`，不含原值，pending 不变。第一次看到合法非空名单时，同一个事务写入 pending 和 `id=1` 的 seal。已有 seal 且尚无消费时，合法名单替换未消费的 pending。已有消费后，变量被完全忽略，已消费邮箱不会回到 pending |
| `AUTH_MODE` | 否 | 认证模式：仅 `legacy` / `enterprise`；缺省或空白按 `legacy`。由 `@megaui/core` 的 `resolveAuthMode` 解析，Web 与 collab 启动时校验：`maintenance` 与未设置 `AUTH_PROVIDER` 的 `enterprise` 以 `INVALID_AUTH_PROVIDER` 拒绝启动；其它取值在提供方合法时以 `INVALID_AUTH_MODE` 拒绝启动（提供方非法时先以 `INVALID_AUTH_PROVIDER` 拒绝） |
| `AUTH_PROVIDER` | 否 | 认证提供方。规则由 `@megaui/core` 的 `resolveAuthMode`（FSL-116）定义：`AUTH_MODE=enterprise` 时必须为 `feishu`（飞书邮箱验证码登录），`AUTH_MODE=legacy` 时缺省或为 `local`；非法的 `AUTH_PROVIDER` 取值或不允许的组合（含 `enterprise` 不设提供方与任何 `maintenance`）以 `INVALID_AUTH_PROVIDER` 拒绝（先校验提供方），提供方合法而 `AUTH_MODE` 为其它值时以 `INVALID_AUTH_MODE` 拒绝。Web（会话入口、认证实例与启动钩子）与 collab 读取该键，见 [飞书邮箱验证码登录 · 配置](./implementation/feishu-login.md#配置) |
| `FEISHU_APP_ID` / `FEISHU_APP_SECRET` | 飞书登录 | 飞书应用凭据，Web 只在飞书模式下读取（`readFeishuLoginConfig`），完整合同见 [飞书邮箱验证码登录 · 配置](./implementation/feishu-login.md#配置) |
| `ENTERPRISE_OTP_HMAC_KEY` | 飞书登录 | 飞书邮箱验证码登录的 HMAC 密钥：恰为 32 字节的规范 base64url 编码（43 个字符、无填充），验证码、邮箱与身份绑定（`open_id_hmac`）的 HMAC 共用，以用途标签区分；完整合同见 [飞书邮箱验证码登录 · 配置](./implementation/feishu-login.md#配置)。**不可轮换（FSL-161）：** 飞书登录首次检查时把以该密钥对 `FEISHU_APP_ID` 计算的 HMAC 指纹写入 `feishu_login_key_check`；此后该密钥或 `FEISHU_APP_ID` 任一变化（新配置随进程重启加载），到达该检查的飞书登录 request 与 verify 持续返回 503 `{ "status": "unavailable" }`（输入非法的 400 与限流的 429 仍先于它返回）并输出 `FEISHU_LOGIN_KEY_MISMATCH`。不支持轮换该密钥或更换应用，也不提供身份迁移；唯一恢复方式是由运维恢复原密钥与原 `FEISHU_APP_ID`，不得通过清空 `feishu_identities` 或 `feishu_login_key_check` 绕过该检查（见 [飞书邮箱验证码登录 · 密钥一致性检查](./implementation/feishu-login.md#密钥一致性检查)）。 |
| `FEISHU_PROVIDER` / `FEISHU_SIMULATOR_ORIGIN` | 否 | 飞书登录的 provider 选择：`FEISHU_PROVIDER` 缺省或空白时为 `feishu`（固定官方源 `https://open.feishu.cn`）；`simulator` 只在 `NODE_ENV` 为 `development` / `test` 时接受，并要求 `FEISHU_SIMULATOR_ORIGIN` 恰为 `apps/feishu-mock` 的 loopback origin（`http://127.0.0.1:<port>`）；其它取值以 `INVALID_FEISHU_LOGIN_CONFIG` 拒绝。见 [飞书邮箱验证码登录 · provider 选择](./implementation/feishu-login.md#provider-选择) |

> **旧企业模式已删除（plan-20261118，ADR-FSL-13）：** 飞书私聊配对登录与企业 OTP、维护模式、企业认证接口 `/api/auth/enterprise/*`、飞书事件回调、内部资格接口、collab 企业撤销接口、企业 worker 与 admin CLI、20 张 `enterprise_*` 表与 `session` 的企业列均已删除，由飞书邮箱验证码登录（`AUTH_MODE=enterprise` + `AUTH_PROVIDER=feishu`）取代。`AUTH_MODE=maintenance` 与未设置 `AUTH_PROVIDER` 的 `AUTH_MODE=enterprise` 以 `INVALID_AUTH_PROVIDER` 拒绝启动。旧企业模式的配置键（`ENTERPRISE_OTP_HMAC_KEY` 以外的 `ENTERPRISE_*`、`FEISHU_TENANT_KEY`、`FEISHU_DIRECTORY_DEPARTMENT_IDS` 与 `FEISHU_EVENT_*`）不再有读取方，可从部署配置中删除；`ENTERPRISE_OTP_HMAC_KEY` 仍是飞书登录的必填键。数据库变化见 [飞书邮箱验证码登录 · 企业表已删除](./implementation/feishu-login.md#企业表已删除)。

`AUTH_MODE` 由所有进程共享。Web 与 collab 都只经 `@megaui/core` 的 `resolveAuthMode` 解析它与 `AUTH_PROVIDER`（纯函数，不读环境、不持 secret），被拒绝的组合在两者中都拒绝启动；客户端可见配置白名单之外的键默认 server-only。

飞书登录不需要常驻 worker 或管理员命令；飞书接口的传输、token 与私聊发送位于 `packages/engine/src/services/feishu/`，见 [飞书邮箱验证码登录 · 飞书接口](./implementation/feishu-login.md#飞书接口)。

成员、聊天、cls、文档评论、文档、议题与发布的作者及成员资料统一经 `packages/engine/src/services/public-profile.ts` 的公开资料投影生成：飞书用户按 FSL-153 的显示名规则、其余用户按 legacy 规则投影，DTO 不包含兼容邮箱或登录邮箱。规则与测试见[飞书邮箱验证码登录 · 公开资料](./implementation/feishu-login.md#公开资料)。

FS-58 的 mega2 通知偏好 adapter 只消费当前 `enabled` 与事件偏好合同。响应中的旧 `email`、
`delivery_mode`、`preferred_locale` 字段会被忽略，更新请求也不会发送这些字段，也不从 session 兼容邮箱补值。

**production 的 Web 运行角色（FSL-158、FSL-162，GC-15）：** 飞书模式（`AUTH_MODE=enterprise` + `AUTH_PROVIDER=feishu`）的 Web 以 `DATABASE_URL` 连接的角色是运行角色，它只获授 `SELECT` / `INSERT` / `UPDATE` / `DELETE` 与序列 `USAGE`；表由迁移角色拥有，迁移由 `db:migrate` 以迁移角色（另一个连接串）执行。运行角色及其可 `SET ROLE` 的全部角色都不得为超级用户、不得具有 `CREATEDB` 属性，也不得对当前数据库或其中任一 schema（`pg_catalog`、`information_schema`、`pg_toast*` 除外）持有 `CREATE`；它们也不得拥有当前数据库、上述任一 schema 或当前数据库中的任一对象（表、序列、视图、函数、类型等，表由迁移角色拥有），因此运行角色不得是迁移角色，也不得可 `SET ROLE` 到迁移角色。飞书模式的 Web 启动时检查这些事实：`NODE_ENV=production` 下任一为真或权限无法读取时以 `DATABASE_ROLE_SCOPE_REJECTED` 拒绝启动；其它环境（`development`、`test` 与其它取值，含未设置）只输出 `DATABASE_ROLE_SCOPE_WARNING` 并继续。拒绝与告警只列出角色名与命中的事实类别，不含连接串或口令。`legacy` 与未设置 `AUTH_PROVIDER` 的部署不做该检查。详见 [飞书邮箱验证码登录 · 数据库角色](./implementation/feishu-login.md#数据库角色)。

**三张共享表的最小授权（KUI-19）** 在迁移至 `0044` 后，以实际建表角色 `app_migrator` 执行下列语句，将两个示例角色名替换为部署中的名称。运行角色还需能连接目标数据库。

```sql
GRANT USAGE ON SCHEMA public TO app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.rate_limit, public.user_presence, public.internal_email_idempotency TO app_runtime;
```

仅在专用库中且该角色未来创建的所有 `public` 表都需要相同权限时，才预设以下默认授权。它不补授现有表，不影响其他建表角色，也不适用于 `drizzle` 账本。其余部署应在每次迁移后逐表授权。

```sql
ALTER DEFAULT PRIVILEGES FOR ROLE app_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_runtime;
```

禁止授予 DDL、所有权、`TRUNCATE`、`TRIGGER`、`REFERENCES`、`MAINTAIN`（PostgreSQL 17 起）或转授权限，包括列级与角色成员关系带来的权限。飞书模式的生产启动检查会拒绝三表多余的表或列权限（`excess_table_privilege`）。启动检查不证明 DML 齐全，部署前须以运行角色在隔离库核验三表增删改查。

测试用的 Postgres 由 `packages/database/src/test-support/isolated-pg.ts` 隔离器独占：它在本次运行内创建带 run_id 标签的独立容器与一次性数据库，不读 `DATABASE_URL`，只销毁本次运行登记的资源；迁移一致性因此由隔离器证明，而不是拿环境里的数据库跑。

密钥残留由 `scripts/check-secret-keys.sh` 守卫：它持有仍在使用的两个密钥 `FEISHU_APP_SECRET` 与 `ENTERPRISE_OTP_HMAC_KEY` 的单一清单（`--list` 打印清单），生产面（`apps`、`packages`、`scripts`、`package.json`、`pnpm-workspace.yaml`）不得给这些 key 赋值（所有文件拒绝 `KEY=`；测试文件之外还拒绝带空白、方括号或任一 JavaScript 复合赋值运算符的赋值，如 `process.env.KEY = value`、`process.env["KEY"] = value`、`process.env.KEY += value`、`process.env.KEY ||= value`，以及以字符串字面量赋值的 `KEY: "value"`；这些形式按整个文件匹配，跨行书写同样命中；不带空白的比较 `KEY===x` 不算赋值），样例文件（`env.example`、`.env.test.example`）中这些 key 只能取占位前缀（`replace-with-` / `REPLACE_WITH_`；行首空白、`export`、`=` 两侧空白与引号不影响判定，注释掉的赋值同样检查）；命中以退出码 1、扫描出错（含目录不可读）以其它非零退出码失败，失败输出只报 `文件:行:key`、不回显被检查的值。它是按文本匹配的静态检查，不是 JavaScript 解析器：只识别上述写法，键名由运行期计算得到（字符串拼接、变量下标等）的赋值不在检测范围内；首要防线是不把真实取值写进仓库。CI 在 `Secret key guard` 步骤执行它，测试见 `tests/guards/secret-keys.test.ts`。其它敏感键的样例占位由 `scripts/check-env-placeholders.sh` 检查。恢复方式是删除生产面中的赋值、改由部署的 secret store 注入，并把样例中的值改回占位前缀；不要把真实值贴进工单或提交信息。

provider 的准入与唯一目标由 `@megaui/core` 的 `admitProvider`（`packages/core/src/feishu/provider-admission.ts`）拥有，飞书登录经它选出 provider：结果是冻结的单目标，没有备用 provider，也没有失败后切源的能力，请求参数不能覆盖 provider 或源。

常用变量的注释样例见 [`env.example`](../env.example)。

旧内部通知邮件路由（`/api/internal/notifications/email`）只在 `AUTH_MODE=legacy` 保留，继续要求
`MEGA2_INTERNAL_MAIL_BEARER`，并拒绝 `identity.invalid` 兼容地址和未知认证事件。飞书模式（以及
`resolveAuthMode` 拒绝的组合）对该退场路由固定返回 HTTP 410；不会重启 mega2 邮件或从兼容邮箱推导通知地址。

`POST /api/internal/notifications/email` 在请求通过验证后、认领幂等键前读取管理端 SMTP 覆盖配置。仅在没有覆盖时，才按请求读取 `EMAIL_PROVIDER`（`test`、`smtp` 或 `resend`）、`EMAIL_DEFAULT_FROM` 和上表中相应的供应商配置。请使用 `EMAIL_DEFAULT_FROM`，接口不会读取 `EMAIL_FROM`。`test` 仅供测试，不向外部投递。构建 Web 时无需提供邮件配置。

管理端读取、解析、解密失败或环境配置不完整时，接口不会认领幂等键。上述情况和可重试的供应商投递失败均返回 HTTP 503，响应固定为 `{"code":"upstream_unavailable","message":"email delivery failed"}`，不包含服务商原始错误或凭据。

内部邮件的所有 Web 实例须共享同一个 PostgreSQL 库，在部署前应用到 `0044`，运行角色需要对 `internal_email_idempotency` 表的读写权限。每个业务请求使用唯一的 `Idempotency-Key`，重试保留原键和请求体。推荐使用短 UUID。超出 PostgreSQL 主键索引容量的键可能导致存储错误和持续的 503，请检查键长。表内只保留请求指纹和投递状态等元数据，不保存正文和收件人。`delivery_id` 由固定命名空间和键按 UUIDv5 派生，跨实例及进程重启保持一致。

- 首次接受返回 `202` 和 `duplicate: false`。已成功的同指纹请求直接返回相同投递编号、`202` 和 `duplicate: true`，不再读取邮件配置或发送。
- 同键不同指纹返回 `409 idempotency_conflict`。原请求仍在一分钟租约内时返回 `425 idempotency_in_progress`，请稍后以相同键重试。
- 仅当前持有者可以写回结果，被接管的旧持有者不能覆盖新结果。过期任务或可重试的失败任务重新认领时，系统核对原供应商并递增尝试次数。供应商切换等需要人工核对的请求返回 `409 blocked_reconciliation`，请先查验投递记录，避免用新键重复发送。
- 存储不可用时返回同一脱敏 `503`，不会降级为进程内存。

投递前，当前持有者必须在有效租约内核对请求指纹和供应商，并在 PostgreSQL 中记录首次提交时间。接管或重试保留原时间。写入未命中时不发送，旧持有者也不能覆盖接管后的结果。该时间表示开始尝试提交，不能据此判断供应商已经受理。切换供应商后需要重投的同键请求会被阻断并转入人工核对。

Resend 每次投递都使用原始 `Idempotency-Key` 请求头，包括超时后重试和租约接管。供应商返回异常或超时可能已经投递，请勿更换幂等键重新发送。此类已提交但失败的记录保留首次提交时间，不由过期清理删除。

`INTERNAL_EMAIL_MAX_RETRY_AGE_HOURS` 是内部邮件重试窗口，默认 72 小时。所有副本使用相同的十进制整数，须大于 24 且在 PostgreSQL 正整数范围内。配置无效时请求返回脱敏的 `503`。

建议从首次发送开始携带 `X-First-Attempt-At`。它是可选的 UTC 时间，例如 `2026-12-12T08:30:00.123Z`。同一重试链始终使用原值。时间须含日期、`T`、时分秒和结尾的 `Z`，允许小数秒。格式错误、使用时区偏移或比数据库时钟超前超过 5 分钟都会返回 `400 invalid_first_attempt_at`。达到或超过重试窗口返回 `422 retry_horizon_expired`，即使记录已清理也不会投递。省略该头时，清理后再次使用相同键会发起新投递。

请求触发清理，每次最多删除 32 条已到期的成功记录或首投前失败记录。过期时间取以下三者中的最晚值。

- 从首次提交开始计算，未提交时从创建开始计算，保留至少 168 小时或整个重试窗口，取较长者，再加 5 分钟。
- 从写入终态开始保留整个重试窗口再加 5 分钟。
- 已有的过期时间。

提交后失败、需要人工核对及处理中的记录不参与清理。无请求时不会触发清理。

**变更与回退**　禁止在线上运行或滚动部署期间直接扩大已使用的重试窗口。先暂停新旧入口和清理，等待在途请求结束。按新窗口延长仍在库的可清理记录，保留已有的更晚期限。例如改为 240 小时时可在停机期间执行以下 SQL。

```sql
UPDATE internal_email_idempotency
SET expires_at = GREATEST(
  expires_at,
  COALESCE(first_submitted_at, created_at) + interval '240 hours 5 minutes',
  now() + interval '240 hours 5 minutes'
)
WHERE state = 'succeeded' OR (state = 'failed' AND first_submitted_at IS NULL);
```

已删除记录无法回填。确认所有发送方已停止重试旧请求，或彻底排空并等待新窗口加 5 分钟后，才可按统一配置恢复所有副本。回退时同样暂停入口和清理，恢复先前窗口并保留已延长的期限。若回退会扩大窗口，重复上述延长和等待步骤。回退到不校验请求头的代码前须排空旧重试，并保留数据库迁移至 `0044`。

**投递结果和人工核对**

- Resend 在 PostgreSQL 记录的首次提交后未满 23 小时才允许同键重试。达到 23 小时后，无论上次是超时失败还是发送中崩溃，重试会转为 `409 blocked_reconciliation`。发送前会再次检查时间、供应商和持有者。依据 [Resend 幂等键说明](https://resend.com/docs/dashboard/emails/idempotency-keys)，供应商窗口是 24 小时，键最长 256 个字符。请使用短 UUID。发件地址、站点名或模板年份变化可能使同键重试的实际内容发生变化，持续失败时先核对供应商记录。
- SMTP 仅允许明确未投递的单收件人会话重试。连接阶段必须有原始 `ECONNREFUSED`，或者认证、`MAIL FROM`、`RCPT TO` 阶段收到 4xx 或 5xx 拒绝。写回成功后保留首次提交时间，状态为 `failed`，本次 HTTP 返回 503。仅有 `CONN`、`ESOCKET` 或错误文本不能证明未投递。
- SMTP 在 `DATA` 期间或之后出错、响应超时、证据不全或已提交的进程崩溃，都可能已投递。服务记录脱敏的 `internal email: reconciliation required` 警告。当前持有者可直接阻断，崩溃或写回失败时租约内可能先返回 425，过期后核对时阻断。已提交的失败及阻断记录没有自动到期时间。
- 原供应商发生变化，需要重投的同指纹请求也会被阻断。对 `409 blocked_reconciliation` 停止自动重试，同键后续请求不会再发送。结合业务请求的投递编号、时间和供应商记录核对是否受理。已受理的请求不要重发，结果未知时保留阻断，确认未投递后由运营人员决定是否发起新业务请求。不要删除或重置原行，不要在日志或工单中输出键、凭据、收件人和正文。

**后台核对**

配置了 `DATABASE_URL` 的 legacy Web 在 Node 启动检查和管理员初始化完成后立即扫描第一页。构建、Edge、飞书和已停用模式不会启动扫描。它不读取发信配置，不发送邮件，也不等待同键重试。已提交且租约过期的 SMTP 发送中记录，以及首次提交已满 23 小时的 Resend 失败或租约过期记录，都会转为永久阻断。并发完成的成功记录保持不变。

如果 SMTP 发送持续超过一分钟租约，或 Resend 发送跨过 23 小时且租约已过期，后台核对可能先于发送结果写回而阻断。此时即使供应商稍后确认投递，调用方也可能收到 409。请先核对供应商记录，避免重复发送。

扫描固定使用启动时的数据库地址。进程内更换地址会在下次调度时停止原任务，切库后请重启服务。每个进程依主键升序每次最多查 128 行，单页预算 1 秒。完成后至少等 60 秒再查下一页，失败保留游标，下次重试。每轮固定起始时的最大键与数据库时间。低键插入、已越过的记录刚到期和更大的新键留给下一轮。重启从头扫描。日志只含起始时间、累计耗时、页数、阻断数量和完成状态。连接失败只记脱敏警告。

若每轮范围内累计可访问的键不超过 N（含新增），一轮至多触发 B = ceil(N/128) + 1 次。按正常调度且无失败计算，已越过的记录到期后最迟在下一轮结束前处理，最多 2 × B × 61 秒。另计失败、调度延迟和重启开销。持续锁竞争、范围内无限新增或反复重启时没有固定时限。

**离线处理提交前崩溃的孤立记录**

每天至少核对一次已超出保留窗口且租约到期的未提交积压。以下语句只返回计数，示例窗口是 72 小时。两处 SQL 的 `hours` 都要替换为部署实际使用的重试窗口。

```sql
WITH policy AS (SELECT 72::int AS hours)
SELECT count(*) AS pending_review
FROM internal_email_idempotency, policy
WHERE state = 'in_progress' AND first_submitted_at IS NULL
  AND created_at < now() - make_interval(hours => GREATEST(168, hours), mins => 5)
  AND lease_expires_at < now() - make_interval(hours => GREATEST(168, hours), mins => 5);
```

积压达到 128 行时暂停全部新旧入口和清理任务，确认无在途发送。保留无法证明未发送的行，交由人工复核。以下操作需要维护会话，日常运行角色无须建表权限。先建立仅本会话可见的空表。经业务和供应商记录确认从未发出的每个请求，才可通过绑定参数将其原 `owner_id` 写入该表。不要自动批准全部候选行，也不要导出键与载荷。

```sql
CREATE TEMP TABLE confirmed_unsent (owner_id text PRIMARY KEY);
```

在同一会话内逐批执行以下事务。每批按键排序，锁定并复查最多 128 行。只有创建与最后租约到期都早于保留下界的未提交行才能转为提交前失败。禁止直接删除或重新发送。

```sql
BEGIN;
WITH policy AS (SELECT 72::int AS hours),
batch AS MATERIALIZED (
  SELECT m.idempotency_key, m.owner_id
  FROM internal_email_idempotency m JOIN confirmed_unsent u USING (owner_id)
  CROSS JOIN policy
  WHERE m.state = 'in_progress' AND m.first_submitted_at IS NULL
    AND m.created_at < now() - make_interval(hours => GREATEST(168, hours), mins => 5)
    AND m.lease_expires_at < now() - make_interval(hours => GREATEST(168, hours), mins => 5)
  ORDER BY m.idempotency_key LIMIT 128 FOR UPDATE OF m
)
UPDATE internal_email_idempotency m
SET state = 'failed', lease_expires_at = NULL,
    expires_at = GREATEST(m.expires_at,
      m.created_at + make_interval(hours => GREATEST(168, hours), mins => 5),
      now() + make_interval(hours => hours, mins => 5))
FROM batch b CROSS JOIN policy
WHERE m.idempotency_key = b.idempotency_key AND m.owner_id = b.owner_id
  AND m.state = 'in_progress' AND m.first_submitted_at IS NULL
  AND m.created_at < now() - make_interval(hours => GREATEST(168, hours), mins => 5)
  AND m.lease_expires_at < now() - make_interval(hours => GREATEST(168, hours), mins => 5);
COMMIT;
```

重复至更新数为零。复核剩余积压和保留期，单独跟踪未确认的记录，关闭维护会话并恢复清理任务和入口。

混合路由下，CL 文件、代码、文档和设置的六个导航消费者会等待完整上下文，避免把未知 search 当作默认可写页面。未知时不准入新写入或导航；已准入复合操作及子组件保存队列保持原生命周期。回归见 `apps/web/tests/e2e/navigation-readiness.spec.ts` 与 `apps/web/tests/unit/navigation-readiness.test.tsx`。

## Web 认证限流与过期清理

生产模式下每个实例的 Better Auth 1.7.30 都读写 PostgreSQL 的 `public.rate_limit`，按同一来源与路径共享计数，无需额外部署 Redis。先完成迁移和上文授权，再切换所有实例。混用旧内存计数的实例会削弱跨副本限制。请在入口限制新来源。默认窗口为 10 秒，验证邮件和重置密码各为每 60 秒 1 次，飞书请求沿用原输入检查与窗口。当前最长有效窗口为 60 秒，`last_request` 按 Unix 毫秒存储。升级依赖或更改插件、动态规则后须重新核对所有副本的最长窗口。

应用当前没有配置 `trustedProxies`。入口代理须根据受信任的连接信息确定真实客户端地址，把 `X-Forwarded-For` 覆写成单个合法 IP，并限制直接访问应用端口。请勿透传客户端自带的值或追加多跳地址列表。生产环境下，缺失、无效或多值的头会让同一路径的请求共用整个集群的 `no-trusted-ip` 限流桶，其他用户也可能收到 429。

同一键过窗后成功重置才触发自动清理。每实例每分钟最多尝试一次，每次只取最早的 128 个过期主键，跳过锁定行，锁后复核时间。各副本使用同一事务级 advisory try-lock 互斥，按实际成功批次统计吞吐。超时或争锁失败会回滚并记录脱敏计数，后续符合条件的请求可重试。`RATE_LIMIT_CLEANUP_LAG` 表示连续三次候选页满或页内最老记录超过截止时间一小时。观察 `oldestMs`、`consecutiveFullPages`、`removed`、`RATE_LIMIT_CLEANUP_BUSY` 和 `RATE_LIMIT_CLEANUP_FAILED`。`RATE_LIMIT_CLEANUP_FAILED` 只记录脱敏计数。若持续触发，请核对迁移是否完成、运行角色是否有表的 DML 权限，再查数据库端的锁等待与语句超时记录。没有清理流量时，定期只读索引最老一行，并结合数据库磁盘监控核对空间。

```sql
SELECT last_request FROM public.rate_limit ORDER BY last_request LIMIT 1;
```

以每分钟新增键数 `K`、最长窗口秒数 `W` 和含索引的实测平均行字节数 `B` 估算，活跃数据至少预留 `K × W / 60 × B` 字节，另留突发和膨胀空间。每分钟实删 `D` 行时，按 `max(K - D, 0) × B` 估算净增长。用磁盘配额减已用空间和保留水位，再除以正净增长得到剩余分钟数。净增长为零也要观测实际空间和回收延迟。若新增速度持续过高，先在可信代理限制新来源与请求速率，再人工追赶。禁止全表计数或自动扩批。

### 人工清理一页

在目标库确认窗口、迁移、运行角色权限和磁盘水位。若最长窗口未知，停止操作。每批重新确认，将下方 `confirmed` 改成 `true`、`longest_window_seconds` 改成已验证秒数（至少 60）。一次事务只执行一页，与自动清理使用相同互斥锁和超时。检查 `removed` 和最老时间，再决定是否确认下一批。返回零行、争锁失败或超时立即停止，错误后执行 `ROLLBACK` 并排查，禁止循环重试。

```sql
BEGIN;
SET LOCAL lock_timeout = '20ms';
SET LOCAL statement_timeout = '100ms';
DO $cleanup$
DECLARE
  confirmed boolean := false;
  longest_window_seconds bigint := NULL;
  cutoff bigint;
  deleted integer;
BEGIN
  IF confirmed IS NOT TRUE OR longest_window_seconds IS NULL OR longest_window_seconds < 60 THEN
    RAISE EXCEPTION 'confirmation and verified window required';
  END IF;
  IF NOT pg_try_advisory_xact_lock(1920299621, 39) THEN
    RAISE EXCEPTION 'cleanup busy';
  END IF;
  cutoff := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint - longest_window_seconds * 1000;
  WITH page AS MATERIALIZED (
    SELECT id FROM public.rate_limit WHERE last_request < cutoff
    ORDER BY last_request LIMIT 128
  ), locked AS MATERIALIZED (
    SELECT l.id FROM page p CROSS JOIN LATERAL (
      SELECT r.id FROM public.rate_limit r
      WHERE r.id = p.id AND r.last_request < cutoff
      FOR UPDATE SKIP LOCKED
    ) l
  )
  DELETE FROM public.rate_limit
  WHERE id = ANY(ARRAY(SELECT id FROM locked)) AND last_request < cutoff;
  GET DIAGNOSTICS deleted = ROW_COUNT;
  RAISE NOTICE 'removed %', deleted;
END
$cleanup$;
COMMIT;
```

## Web 存活与就绪检查

匿名请求 `GET /api/livez` 返回 HTTP 200，响应仅含应用名 `application` 和 `status: "alive"`。`HEAD /api/livez` 返回相同状态且没有响应体。两者均设置 `Cache-Control: no-cache, no-store, must-revalidate`。此路由只检查 Web 进程能否响应，不读取会话或数据库。不要据此判断数据库可用。将 Kubernetes 的 `livenessProbe` 指向这条路径。

将 `readinessProbe` 指向 `/api/health`。匿名 GET 和 HEAD 每次都会执行一次 PostgreSQL `SELECT 1`。查询成功返回 200，查询失败返回 503。GET 只报告应用名、状态、时间戳和耗时，不返回连接信息或异常详情。HEAD 无响应体。两种响应均禁止缓存。使用此路径的 HTTP 健康检查会在断库时失败。mega2 联调 Compose 的 `megaui-next` 仅检查 7001 端口的 TCP 连接，即使显示 healthy，也要单独核对就绪路由。

按数据库延迟和摘流预算设置 `timeoutSeconds`。网络无响应时，kubelet 可能在 Web 返回 503 之前就判定该次探测失败。探针超时不会自动取消数据库查询，也不保证连接已归还连接池。

### Standalone 断库与停机演练

在具备 Docker 的 Unix 环境中独占 Web 构建目录。停止使用本工作区构建产物的进程，先将原有 `apps/web/.next` 移至工作区之外，再从仓库根目录运行以下命令。

```sh
TURBO_FORCE=true pnpm turbo run build --filter=@megaui/web
CI=true pnpm vitest run apps/web/tests/contract/standalone-shutdown.spec.ts --reporter=verbose
CI=true pnpm vitest run apps/web/tests/contract/feishu-login-shutdown.spec.ts --reporter=verbose
```

第一个测试用独立的临时 PostgreSQL 启动 `node apps/web/.next/standalone/apps/web/server.js`，并记录 PID。数据库在线时 `/api/health` 的 GET 和 HEAD 均应返回 200。删除测试专属数据库容器并确认端口拒绝连接后，在同一进程上连续三轮核对就绪检查返回 503、存活检查返回 200。该演练覆盖拒绝连接，网络无响应时的表现见上文。

发送 SIGTERM 后，Next 16.5.1 应在 10 秒内完成清理并主动退出。Node 的 exit 事件须为 `code=143`、`signal=null`。若进程直接被信号终止或兜底清理前进程组仍存在，演练失败。第二个测试单独核对飞书模式的停机行为。

## 协作服务启动与停机

协作服务调用 `POST /api/internal/collab/access` 时，内部凭据无效返回 401，请求体无效返回 400。通过认证和请求校验后，文档不存在时返回 HTTP 200 和 `{"allow":false,"readOnly":true,"role":"none","reason":"no_access"}`。调用方应根据 `allow` 判断是否允许访问。数据库故障仍按服务错误处理。

`NODE_ENV=production` 与 `MEGA_COLLAB_DEV_ALLOW_AUTHENTICATED=1` 同时设置时，协作服务以 `COLLAB_DEV_AUTH_FORBIDDEN_IN_PRODUCTION` 拒绝启动。生产环境请移除开发开关，使用 `MEGA_COLLAB_AUTHZ_URL` 和配对的内部令牌接入 Web 文档授权。旧版 Compose 须先完成 mega2 的 KRD-19、KRD-30 调整和 KRD-36 联调，再执行 KUI-13。

协作服务镜像以 UID/GID `1001:1001` 在 `/app/apps/collab-server` 运行。默认命令 `node --import tsx src/index.ts` 让 Node 作为 PID 1 直接接收终止信号。保留镜像的工作目录与 `TSX_TSCONFIG_PATH`。存活探针请求 `/health`，就绪探针请求 `/readyz`，两者都应设置请求超时并检查 HTTP 200。停止容器时先发送 SIGTERM，等待清理完成。SIGKILL 会中断清理，非零退出应按异常处理。

使用公开的 `GET /readyz` 判断是否接流量。`HEAD /readyz` 返回相同的状态码和空响应体。监听完成时返回 200 和 `{"status":"ready"}`，尚未就绪或开始排空时返回 503 和 `{"status":"draining"}`。`GET /health` 在监听期间继续报告存活。收到首次 SIGTERM 或 SIGINT 后关闭新的 WebSocket 升级请求，客户端可以重连。已开始的认证继续按原规则处理。服务保留 250 毫秒供最后一次探测，然后关闭监听并清理连接。重复信号不会重复清理。

`MEGA_COLLAB_SHUTDOWN_TIMEOUT_MS` 是含探测窗口的停机总时限，范围为 500 至 60000 的整数，未设置或非法时使用 10000 毫秒。请留足探测和清理时间，并将 Pod 的终止宽限期设得更长。正常结束退出 0，超时或清理失败退出 1。

## 并发迁移

`megaui-db-init` 默认以 UID/GID `1001:1001` 运行 `node --import tsx /app/packages/database/src/migrate-locked.ts`。镜像包含工作区根目录的 tsx、数据库包的 drizzle-kit 和预装的 pnpm，初始化时无需联网安装。请直连 PostgreSQL 或使用会话级连接池，事务级连接池不能保证会话锁和迁移在同一连接上执行。

部署时保留镜像默认命令。旧版 mega2 根目录及测试 Compose 中的 `website-db-init` 命令会覆盖此入口，仍按串行方式运行。配套切换见 mega2 Kubernetes 就绪计划的 KRD-19（Linux）、KRD-44（OrbStack）和 KRD-28（测试）。

多个初始化任务可能同时运行时，向每个任务单独注入迁移角色的 `DATABASE_URL`，执行 `pnpm --filter @megaui/database db:migrate:locked`。原有的 `db:migrate` 仍可用于串行迁移。两种入口不要同时运行。Web 运行角色应保持独立，不能将建库或迁移凭据传给 Web。

目标库不存在时，任务先在 `postgres` 上按目标库名加锁、建库并验证迁移角色可以连接。提供 `DATABASE_ADMIN_URL` 时，即便目标库已存在也会先连接维护库，连接限时 10 秒。省略该变量时，只有目标库不存在才使用迁移凭据尝试建库。自动建库的角色须有 `CREATEDB` 权限。建库角色与迁移角色不同时，请由管理员事先建库并将迁移角色指定为库的所有者。

使用含明确主机和库名的 PostgreSQL URL。库名最多 63 个 UTF-8 字节。若编码的保留字符（例如 `%2F` 或 `%23`）导致驱动与 URL 解析结果不一致，任务会在建库前拒绝该地址。使用 TLS 时推荐显式设置 `sslmode=verify-full`。

迁移任务在目标库内另取会话锁，持锁期间使用同一连接执行 Drizzle。两处锁均在获取后立即恢复数据库默认的锁等待设置。`MEGAUI_MIGRATE_LOCK_TIMEOUT_MS` 只控制等锁时间。等待超时或迁移失败时进程以状态码 1 退出。请检查持锁任务和数据库权限后再重试。

## Kubernetes 生产镜像

在 GitHub Actions 中找到目标版本标签对应的 `docker-build-push` 成功运行，下载该次尝试的 `megaui-manifest-digests-attempt-<run_attempt>` 制品。工作流设置的保留期为 90 天。重跑后请使用同一次成功尝试的两个文件。

1. 核对 `megaui-manifest-metadata.json` 中的仓库、工作流路径、版本标签、提交 SHA、运行 ID 和尝试序号，确认与目标发布一致。
2. 从 `megaui-manifest-digests.txt` 中分别复制 `megaui`、`megaui-db-init` 和 `megaui-collab` 的完整镜像引用，填入对应容器的 `image` 字段。保留 `@sha256:` 及其后的 64 位十六进制摘要。

每行指向一个包含 `linux/amd64` 和 `linux/arm64` 的不可变镜像索引。集群会按节点架构选择镜像。回滚时使用上一个已验证版本的整组引用，并先检查数据库迁移的兼容性。

## CI 守卫工具

quality 在安装项目依赖前，通过 `scripts/install-ci-ripgrep.sh` 准备 `rg` 供后续秘密与品牌守卫使用：在自托管 runner 已预装且通过 `ripgrep 15.*` 版本校验时直接复用系统 `rg`；否则从固定官方源取得 ripgrep 15.1.0 Linux x86_64 归档（`ripgrep-15.1.0-x86_64-unknown-linux-musl.tar.gz`）并验证固定 SHA-256。安装不依赖 APT、不写系统目录；下载最多45秒，整个步骤最多2分钟，下载、摘要、解压、版本或 PATH 发布任一步失败都会阻止后续步骤。排障应先核对预装 `rg` 版本或到固定官方资产的网络可达性与实际归档摘要，不要改用任意镜像、放宽摘要或关闭检查。测试见 `tests/guards/ci-ripgrep.test.ts`。

## 人类会话纯 Cookie 隔离与反向代理要求（HSG-03）

全站人类会话解析面——包括 `GET`/`POST /api/auth/get-session`（供 `mega2` `website_session_store` 反查）以及经 `apps/web/lib/enterprise-session.ts`（`describeWebAccess` / `readSessionSnapshot`）守护的受保护页面（如 `/en/workspace`）、非公开 API（如 `/api/notifications`）与 `/api/mega/**` BFF 路由（含 `/api/mega/system-admin/me`）——均严格执行纯 Cookie 人类会话边界：

- 仅凭浏览器会话 `Cookie` 鉴别人类身份；向 Better Auth `auth.api.getSession` 转发前通过 `@megaui/auth` 的 `extractHumanCookieOnlyHeaders` 剥离除 `cookie` 外的全部请求头。
- 凡请求携带任一禁止的非人类凭据头（大小写不敏感：`Authorization`、`Proxy-Authorization`、`x-api-key`、`x-mega-grant-id`、`x-mega-service-assertion`），即便同时携带有效浏览器 `Cookie`，亦默认 fail-closed 短路拒绝（`/api/auth/get-session` 返回 `200 null` + `cache-control: no-store`，受保护页面重定向 `302` 至登录页，非公开 API 与 `/api/mega/**` 返回 `401`），且不回显任何头值到日志。
- **反向代理 / 网关运维要求：** 若部署入口前置了 Nginx / Envoy / Ingress / 企业认证网关，反向代理**不得**向认证路由（`/api/auth/*`）、工作区页面或 `/api/mega/**` 注入上游 `Authorization` / `Proxy-Authorization` 或 API Key 请求头；若网关侧启用了外层 Basic Auth 等保护，必须在转发至 `megaui` 前显式剥离这些请求头，否则合法浏览器会话将被安全短路拒绝。详见 [飞书邮箱验证码登录](./implementation/feishu-login.md)。

## 委托 Bot 跨仓断言配置（BOT-07）

当启用 `/api/mega/bot/v1/**` 代理访问 `mega2` Code / CL / Traces 路由时，`megaui` 运行期懒读以下环境变量并与 `mega2` `bot_auth` 对称配置（未配置时不阻塞 `next build` 与人类页面流量，仅在 Bot 代理调用 `mega2` 时返回 `503 BOT_UPSTREAM_UNCONFIGURED`）：

| 环境变量 | 说明 | 要求 |
|---|---|---|
| `MEGA2_BOT_ASSERTION_SECRET` | 签发 60 秒 HS256 `X-Mega-Service-Assertion` JWT 的共享密钥 | ≥ 32 字节高熵随机值，与 `mega2` `bot_auth.hmac_secret` 保持一致；严禁落入前端 bundle 或日志 |
| `MEGA2_BOT_ASSERTION_KID` | 写入 JWT Header `kid` 的密钥槽标识 | 默认 `v1`，须命中 `mega2` `bot_auth.kid` 或轮换期 `previous_kid` |

更多线协议与 4-scope 交集约束见 [Bot 委托 API 实现说明](./implementation/bot-delegated-api.md)。
