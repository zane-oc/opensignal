# OpenSignal

[简体中文](#简体中文) · [English](#english)

![SvelteKit](https://img.shields.io/badge/SvelteKit-3-ff3e00)
![Svelte](https://img.shields.io/badge/Svelte-5-ff3e00)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178c6)
![SQLite](https://img.shields.io/badge/SQLite-local-003b57)
![MapLibre](https://img.shields.io/badge/MapLibre-GL_JS-396cb2)

OpenSignal 第一版核心事件平台：全球公开事件地图、事件发布与检索、证据提交与核实、
三层评论、社区立场投票、举报与审核后台、站内通知、账户匿名化，以及真实 Passkey 认证。

OpenSignal v1 core event platform: a global public event map, event publishing and search,
evidence submission and verification, three-level comments, community stance voting,
reporting and moderation, in-app notifications, account anonymization, and real Passkey authentication.

---

## 简体中文

### 项目概述

OpenSignal 是一个全球开源情报社区。它把**社区立场**与**事实核实**明确分开：投票只表示社区态度，
证据核实状态由独立的审核流程修改，投票结果不会自动改变事件的真实性状态。

技术栈：SvelteKit 3 + Svelte 5 + TypeScript + SQLite（`@libsql/client`）+ Drizzle ORM +
Zod + MapLibre GL JS。单实例 Node.js 部署，不依赖 Docker、Redis、PostgreSQL、PostGIS 或外部搜索服务。

### 快速开始

```sh
pnpm install
pnpm dev --host 127.0.0.1 --port 3000
```

- 开发访问地址（尤其是使用 Passkey 时）：`http://localhost:3000`
  - 开发服务器监听 `127.0.0.1`，但浏览器访问 `http://127.0.0.1:3000` 会自动跳转到 `http://localhost:3000`。
  - WebAuthn / Passkey **不接受 IP 地址作为 RP ID**，请勿直接使用 `127.0.0.1` 或其他 IP 注册/登录。
- 数据库：`data/opensignal.db`（已加入 `.gitignore`，绝不提交）
- 上传目录：`data/uploads/`（已加入 `.gitignore`）
- 开发环境未设置 `SESSION_SECRET` 时，会在 `data/.session-secret` 生成仅本机可读的随机密钥
  （同样不会提交到 Git）。

首次启动时会幂等初始化 10 个事件分类，并启动单实例过期事件定时任务（每 60 秒执行一次，
另外在收到请求时以 30 秒为间隔进行补充检查）。

### 环境变量

复制 `.env.example` 为 `.env`，或由进程管理器注入。生产环境必须配置：

| 变量 | 说明 |
| --- | --- |
| `APP_ORIGIN` | 站点完整 Origin，生产必须为 HTTPS，例如 `https://opensignal.example` |
| `SESSION_SECRET` | 至少 32 字符的随机密钥，用于会话、challenge 与 IP 哈希 |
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

### Passkey 认证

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

该脚本需要服务器 Shell 权限，会写入一条系统审计日志。管理员随后可在
`/moderation/users` 管理 moderator 角色与封禁账户。

第一版界面为中文，`src/lib/i18n/` 已保留英文词典与 locale 参数结构，后续可扩展英文界面。

### 数据库与迁移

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

### 功能与安全边界

- **认证/权限**：所有写操作在服务端校验登录、状态与角色；普通用户不能执行审核操作，
  moderator 不能封禁账户，只有 admin 可以封禁/解封与变更角色。
  作者只能修改自己的事件/评论；默认公开查询只返回 `published` 且未过期事件。
- **事件有效期**：最长 365 天；`expiryDays` 服务端强制 1–365，不接受延长有效期的字段；
  到期后 `expireDueEvents` 在事务内标记 `expired` 并写一条时间线，重复执行幂等；历史不删除。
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
- **文件访问**：上传文件不暴露本地路径，所有下载/预览均经过服务端权限检查。

### 测试

```sh
pnpm test
pnpm check
```

测试使用 `tests/helpers.ts` 为每个用例创建独立的临时 SQLite 文件并执行全部迁移，
不会读取或写入 `data/opensignal.db`。测试覆盖认证/权限、事件、证据（含非法文件与 EXIF 清除）、
评论、投票、举报审核、通知隔离、过期处理、会话与审计日志不可变触发器，以及角色和分类管理。

### 目录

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

---

## English

### Overview

OpenSignal is a global open-source intelligence community. It clearly separates
**community stance** from **fact verification**: votes express community opinion only,
evidence verification is changed through an independent moderation workflow, and voting never
automatically changes an event's truthfulness or evidence status.

Stack: SvelteKit 3 + Svelte 5 + TypeScript + SQLite (`@libsql/client`) + Drizzle ORM +
Zod + MapLibre GL JS. It runs as a single Node.js instance without Docker, Redis, PostgreSQL,
PostGIS, or an external search service.

### Quick Start

```sh
pnpm install
pnpm dev --host 127.0.0.1 --port 3000
```

- Development URL (especially for Passkeys): `http://localhost:3000`
  - The dev server listens on `127.0.0.1`, but browser visits to `http://127.0.0.1:3000`
    are automatically redirected to `http://localhost:3000`.
  - WebAuthn / Passkeys **do not accept IP addresses as RP IDs**. Do not use
    `127.0.0.1` or any other IP address to register or sign in.
- Database: `data/opensignal.db` (ignored by `.gitignore`, never committed)
- Uploads: `data/uploads/` (ignored by `.gitignore`)
- If `SESSION_SECRET` is not set in development, a random local-only key is generated at
  `data/.session-secret` (also not committed to Git).

On first start, 10 event categories are initialized idempotently and a single-instance expiry
job starts (running every 60 seconds, with a request-time fallback check throttled to 30 seconds).

### Environment Variables

Copy `.env.example` to `.env` or inject variables from your process manager. Production requires:

| Variable | Description |
| --- | --- |
| `APP_ORIGIN` | Full site origin; HTTPS is required in production, e.g. `https://opensignal.example` |
| `SESSION_SECRET` | Random secret of at least 32 characters for sessions, challenges, and IP hashing |
| `RP_ID` | Optional WebAuthn RP ID; must equal or be a parent domain of the site hostname. Defaults to the `APP_ORIGIN` hostname |
| `RP_NAME` | Optional Passkey display name; defaults to `OpenSignal` |
| `MAP_STYLE_URL` | Optional full MapLibre style JSON URL (takes precedence over the tile URL) |
| `MAP_TILE_URL` | Optional raster tile URL template; defaults to public OpenStreetMap tiles. Self-host or use an SLA-backed service in production |
| `MAP_TILE_ATTRIBUTION` | Tile attribution text |
| `MAP_MAX_ZOOM` | Basemap maximum zoom, defaults to 19 |
| `OPEN_SIGNAL_UPLOAD_DIR` | Optional local storage directory; defaults to `data/uploads` |
| `PUBLIC_TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | When both are set, Cloudflare Turnstile replaces the default 4-digit image captcha |

> Map tile services are configured through environment variables; no keys are hard-coded.
> Public OpenStreetMap tiles are only a development default and are not assumed to be free or
> unlimited forever. Configure self-hosted or compliant tile services for production.

### Passkey Authentication

- Registration, sign-in, and adding/removing multiple Passkeys use real WebAuthn
  (`@simplewebauthn/server` + `@simplewebauthn/browser`), verifying the challenge, origin,
  RP ID, signature, user-verification flag, and credential ownership.
- No username/password authentication and no mock sign-in. The `os_session` cookie is
  `HttpOnly` and `SameSite=Lax`, automatically gets `Secure` over HTTPS, and only the
  SHA-256 hash of the session token is stored in the database.
- Passkeys in development must be used through `http://localhost:3000`; `127.0.0.1` and other
  IP addresses are rejected by WebAuthn. Browser access over LAN HTTP is also rejected.
- Production requires an HTTPS domain and matching `APP_ORIGIN` and `SESSION_SECRET`.
  A mismatch between `APP_ORIGIN` and the browser origin fails WebAuthn origin verification.
- First administrator: register at `/register`, then run on the server:

```sh
pnpm role <handle> admin
```

The script requires server shell access and writes a system audit log. Administrators can then
manage moderator roles and ban accounts from `/moderation/users`.

The v1 interface is in Chinese. `src/lib/i18n/` keeps the English dictionary and locale
structure so an English UI can be added later.

### Database & Migrations

The database baseline consists of applied migrations `0000_full_schema.sql` and
`0001_audit_logs_immutable.sql`: 13 business tables, 37 indexes, 23 foreign keys, and
2 audit-log triggers that reject UPDATE/DELETE.

This change adds migration `drizzle/0002_core_events_enum_and_sensitivity.sql`:

1. Aligns `event_evidence.verification_status` with the six required states:
   `unverified / pending / partially_verified / verified / disputed / debunked`
   (legacy `rejected` values are mapped to `disputed` during migration).
2. Adds `events.is_sensitive` (default 0) so sensitive event coordinates can be blurred to an
   approximately 5.5 km grid before insertion; exact coordinates are never stored.
3. Extends timeline types (creation, verification result, moderation action), notification types
   (new comment, important event update), and moderation actions/targets (role changes, unban,
   event/evidence status changes, resolving/dismissing reports, internal notes, category management).

The pre-migration database backup is in `data/backups/` (ignored by `.gitignore`).
The migration was verified on a database copy for integrity, foreign keys, and triggers before
being applied to the real database.

For future schema changes, do not edit the production database directly or use
`drizzle-kit push`. Edit `src/lib/server/db/schema.ts`, generate a new migration with
`pnpm exec drizzle-kit generate`, back up and verify the migration, then apply it with
`pnpm exec drizzle-kit migrate`.

### Features & Security Boundaries

- **Authentication / authorization**: every write operation checks sign-in state and role on the
  server. Regular users cannot perform moderation actions, moderators cannot ban accounts, and
  only admins can ban/unban or change roles. Authors can only modify their own events/comments;
  default public queries return only `published` events that have not expired.
- **Event lifetime**: maximum 365 days. The server enforces `expiryDays` from 1 to 365 and ignores
  attempts to extend validity. When expired, `expireDueEvents` marks the event `expired` and writes
  one timeline entry in a transaction; repeated runs are idempotent and history is never deleted.
- **Evidence**: text, public links, and files are supported. Files are limited to JPEG/PNG/WebP,
  MP4/WebM, and PDF, with a 20 MB per-file cap and server-side magic-number MIME detection.
  Random storage keys replace user filenames, local paths are never exposed, and access is checked
  at `/api/files/[key]`. Images have EXIF/XMP/IPTC/PNG metadata removed before writing to disk;
  malformed or unsafe images are rejected instead of storing the original. Verification records
  the moderator, time, and note; voting never changes evidence verification state.
- **Comments**: up to three levels (depth 0–2). Missing parents, cross-event replies, and a fourth
  level are rejected. Deletion is a soft placeholder so discussion context is preserved.
- **Voting**: the unique index on `event_votes` enforces one active vote per account; changing a
  vote is an UPDATE. Counts are aggregated live and the UI clearly labels them as community stance
  distribution, not a truthfulness score.
- **Reports & moderation**: events, comments, and evidence can be reported; one user can report a
  given target once. Moderators/admins can hide content, warn users, and add internal-only notes,
  with actions recorded in `moderation_actions` and `audit_logs`.
- **Notifications**: in-app only; users can only read/mark their own notifications. No email, SMS,
  or push integration.
- **Abuse prevention**: in-process rate limiting (no `rate_limits` table), 4-digit image captcha,
  a Turnstile provider enabled by environment variables, and keyed hashes for IPs—raw IPs are never
  stored. Rate-limit windows reset after a single-process restart; authentication and authorization
  checks are never weakened because of that.
- **Anonymization**: `anonymizeAccount` clears PII, revokes Passkeys and sessions, deletes the user's
  own notifications, sets `anonymized_at`, retains events/comments/evidence and audit history, and
  never physically deletes the user row or breaks foreign-key policies.
- **Account management**: account deletion is supported, but the last administrator cannot be
  deleted; at least one Passkey must remain before removing another credential.
- **File access**: uploaded files never expose local paths; all downloads/previews go through
  server-side authorization checks.

### Tests

```sh
pnpm test
pnpm check
```

`tests/helpers.ts` creates an isolated temporary SQLite file per test and runs all migrations;
tests never read or write `data/opensignal.db`. Coverage includes authentication/authorization,
events, evidence (including invalid files and EXIF removal), comments, voting, reporting and
moderation, notification isolation, expiry processing, sessions, immutable audit-log triggers,
role management, and category management.

### Project Layout

```
src/lib/server/db/           database connection, schema, seeding
src/lib/server/auth/         authorization policy, cookies
src/lib/server/services/     domain services (events, evidence, comments, votes, reports,
                             moderation, notifications, expiry, account, auth)
src/lib/server/validators/   Zod input validation
src/lib/server/security/     signing, hashing, rate limiting, image captcha/Turnstile
src/lib/server/files/        MIME detection, image metadata removal, local storage adapter
src/lib/components/          map, comment tree, captcha, local time, etc.
src/routes/                  pages and API routes
tests/                       isolated-database automated tests
scripts/role.ts              initial admin / role bootstrap script
```
