# OpenSignal

OpenSignal 第一版核心事件平台：全球公开事件地图、事件发布与检索、证据提交与核实、
三层评论、社区立场投票、举报与审核后台、站内通知、账户匿名化，以及真实 Passkey 认证。

技术栈：SvelteKit 3 + Svelte 5 + TypeScript + SQLite（`@libsql/client`）+ Drizzle ORM +
Zod + MapLibre GL JS。单实例 Node.js 部署，不依赖 Docker、Redis、PostgreSQL、PostGIS 或外部搜索服务。

## 快速开始

```sh
pnpm install
pnpm dev --host 127.0.0.1 --port 3000
```

- 开发地址（尤其是使用 Passkey 时）：`http://localhost:3000`
  本地开发服务器监听 127.0.0.1，但浏览器访问 `http://127.0.0.1:3000` 时会自动跳转到 `http://localhost:3000`；
  WebAuthn / Passkey 不接受 IP 地址作为 RP ID，请勿直接使用 IP 地址完成注册或登录。
- 数据库：`data/opensignal.db`（已在 `.gitignore` 中，绝不提交）
- 上传目录：`data/uploads/`（已在 `.gitignore` 中）
- 开发环境未设置 `SESSION_SECRET` 时，会在 `data/.session-secret` 生成仅本机可读的随机密钥
  （同样不会提交到 Git）。

首次启动时会幂等初始化 10 个事件分类，并启动单实例过期事件定时任务（每 60 秒，
另在请求时做 30 秒节流的补充检查）。

## 环境变量

复制 `.env.example` 为 `.env` 或由进程管理器注入。生产环境必须配置：

| 变量 | 说明 |
| --- | --- |
| `APP_ORIGIN` | 站点完整 Origin，生产必须为 HTTPS，例如 `https://opensignal.example` |
| `SESSION_SECRET` | 至少 32 字符的随机密钥，用于会话/挑战/IP 哈希 |
| `RP_ID` | 可选，WebAuthn RP ID；必须等于站点域名或其上级域名，默认取 `APP_ORIGIN` 主机名 |
| `RP_NAME` | 可选，Passkey 显示名称，默认 `OpenSignal` |
| `MAP_STYLE_URL` | 可选，完整的 MapLibre style JSON URL（优先级高于瓦片 URL） |
| `MAP_TILE_URL` | 可选，栅格瓦片 URL 模板，默认 OpenStreetMap 公共瓦片；生产建议自建或使用有 SLA 的服务 |
| `MAP_TILE_ATTRIBUTION` | 瓦片版权说明 |
| `MAP_MAX_ZOOM` | 底图最大缩放级别，默认 19 |
| `OPEN_SIGNAL_UPLOAD_DIR` | 可选，本地文件存储目录，默认 `data/uploads` |
| `PUBLIC_TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | 同时配置后启用 Cloudflare Turnstile，替代默认 4 位数字图形验证码 |

> 地图瓦片服务通过环境变量配置，不在代码中写入密钥；公共 OpenStreetMap 瓦片仅作为开发默认值，
> 不假设其永久免费或无限制。生产环境请配置自建瓦片或合规地图服务。

## Passkey 认证

- 注册、登录、添加/移除多个 Passkey 均使用真实 WebAuthn（`@simplewebauthn/server` +
  `@simplewebauthn/browser`），验证 challenge、origin、RP ID、签名、用户验证标志与凭据归属。
- 不使用用户名密码，不提供模拟登录；会话 Cookie `os_session` 为 `HttpOnly`、`SameSite=Lax`，
  HTTPS 下自动带 `Secure`；数据库只保存 token 的 SHA-256 哈希。
- 开发环境必须通过 `http://localhost:3000` 验证 Passkey；`127.0.0.1` 等其他 IP 地址不被 WebAuthn 接受。
  通过局域网 IP 的 HTTP 访问时浏览器也会拒绝 Passkey。
- 生产环境必须使用 HTTPS 域名并配置 `APP_ORIGIN` 与 `SESSION_SECRET`；
  `APP_ORIGIN` 与浏览器地址不一致会导致 WebAuthn origin 校验失败。
- 首次管理员：先通过 `/register` 注册账户，再在服务器执行：

```sh
pnpm role <handle> admin
```

该脚本需要服务器 Shell 权限，写入一条系统审计日志。管理员随后可在
`/moderation/users` 管理 moderator 角色与封禁账户。

第一版界面为中文，`src/lib/i18n/` 已保留英文词典与 locale 参数结构，后续可扩展英文界面。

## 数据库与迁移

数据库基线由已应用迁移 `0000_full_schema.sql`、`0001_audit_logs_immutable.sql` 构成：
13 张业务表、37 个索引、23 个外键、2 个审计日志保护触发器（禁止 UPDATE/DELETE）。

本次新增迁移 `drizzle/0002_core_events_enum_and_sensitivity.sql`，原因与变更：

1. `event_evidence.verification_status` 对齐需求中的 6 个状态：
   `unverified / pending / partially_verified / verified / disputed / debunked`
   （旧值 `rejected` 在迁移时映射为 `disputed`）。
2. `events` 新增 `is_sensitive`（默认 0），用于在写入前对敏感事件坐标做约 5.5 公里网格模糊，
   不保存精确坐标。
3. 扩展时间线类型（创建、核实结果、审核动作）、通知类型（新评论、事件重要更新）、
   审核动作与目标类型（角色变更、解除封禁、事件/证据状态设置、处理/驳回举报、内部备注、分类管理）。

迁移前数据库备份位于 `data/backups/`（已被 `.gitignore` 忽略）。
迁移在数据库副本上验证完整性、外键与触发器后才应用到正式库。
今后如需再次改结构，禁止直接改生产库或使用 `drizzle-kit push`；应修改
`src/lib/server/db/schema.ts`，执行 `pnpm exec drizzle-kit generate` 生成新迁移，
备份并验证后再用 `pnpm exec drizzle-kit migrate` 应用。

## 功能与安全边界

- **认证/权限**：所有写操作在服务端校验登录、状态与角色；普通用户不能执行审核操作，
  moderator 不能封禁账户，只有 admin 可以封禁/解封与变更角色。
  作者只能修改自己的事件/评论；默认公开查询只返回 `published` 且未过期事件。
- **事件有效期**：最长 365 天；`expiryDays` 服务端强制 1–365，不接受延长有效期的字段；
  到期后 `expireDueEvents` 事务内标记 `expired` 并写一条时间线，重复执行幂等；历史不删除。
- **证据**：支持文字、公开链接、文件；文件仅允许 JPEG/PNG/WebP、MP4/WebM、PDF，
  服务端按魔数识别真实 MIME，单文件最大 20MB；文件名使用随机 key，不暴露本地路径，
  访问经 `/api/files/[key]` 权限检查。图片在写入磁盘前移除 EXIF/XMP/IPTC/PNG 元数据块，
  结构异常或无法安全处理直接拒绝，不会把原图写入磁盘。证据核实记录核实人、时间与说明；
  投票不会修改证据核实状态。
- **评论**：最多 3 层（depth 0–2），禁止不存在父评论、跨事件回复与第四层；
  删除采用软删除占位，保留讨论上下文。
- **投票**：`event_votes` 唯一索引保证一人一票，改票为 UPDATE；统计实时聚合，
  页面明确标注只是社区立场分布，不是真实性评分。
- **举报与审核**：事件/评论/证据举报，同一用户对同一目标唯一；moderator/admin 处理举报，
  可隐藏内容、警告用户、添加仅审核可见的内部备注；`moderation_actions` 与 `audit_logs` 记录。
- **通知**：仅站内通知，只能读取/标记自己的通知；不接邮件、短信或推送。
- **防滥用**：进程内限流（不创建 `rate_limits` 表）；4 位数字图形验证码，
  预留 Turnstile 接口并通过环境变量启用；IP 只存带密钥哈希，不记录裸 IP。
  限流窗口在单实例进程重启后重置，认证与权限校验不会因此降级。
- **匿名化**：`anonymizeAccount` 清除 PII、撤销 Passkey 与会话、删除自己的通知、设置
  `anonymized_at`，保留事件/评论/证据与审计历史，不物理删除用户行，不破坏外键策略。
- **账户管理**：支持注销，但不能注销最后一个管理员；至少保留一个 Passkey 才能移除其他凭据。

## 测试

```sh
pnpm test
pnpm check
```

测试使用 `tests/helpers.ts` 为每个用例创建独立的临时 SQLite 文件并执行全部迁移，
不会读取或写入 `data/opensignal.db`。测试覆盖认证/权限、事件、证据（含非法文件与 EXIF 清除）、
评论、投票、举报审核、通知隔离、过期处理、会话与审计日志不可变触发器。

## 目录

```
src/lib/server/db/           数据库连接、schema、种子
src/lib/server/auth/         权限策略、Cookie
src/lib/server/services/     领域服务（事件、证据、评论、投票、举报、审核、通知、过期、账户、认证）
src/lib/server/validators/   Zod 输入校验
src/lib/server/security/     签名、哈希、限流、图形验证码/Turnstile
src/lib/server/files/        MIME 识别、图片元数据清除、本地存储适配器
src/lib/components/          地图、评论树、验证码、时间显示等组件
src/routes/                  页面与 API 路由
tests/                       隔离数据库自动化测试
scripts/role.ts              初始管理员/角色引导脚本
```
