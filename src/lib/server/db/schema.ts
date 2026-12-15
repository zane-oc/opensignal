import { sql } from 'drizzle-orm';
import {
	type AnySQLiteColumn,
	blob,
	check,
	index,
	integer,
	real,
	sqliteTable,
	text,
	uniqueIndex
} from 'drizzle-orm/sqlite-core';
import { newId } from './id';

/**
 * OpenSignal 数据库结构（SQLite + Drizzle ORM）
 *
 * 全局约定
 * - 主键：text，存 UUIDv7（应用层生成，见 ./id.ts）
 * - 时间：integer，UTC Unix 秒（Drizzle mode: 'timestamp' 映射为 Date），禁止存本地时间
 * - 布尔：integer 0/1（mode: 'boolean'）
 * - 枚举：text + CHECK 约束（迁移 PostgreSQL 时可平滑换成原生 enum）
 * - 删除：内容表软删除（deleted_at）；审计表只增不改
 * - 位置：latitude / longitude + 边界框索引，不使用 PostGIS
 *
 * 安全边界
 * - 本文件位于 $lib/server，SvelteKit 保证不会打进浏览器产物
 * - UUID 仅作标识，权限一律由服务端会话 + 角色校验决定
 */

// ---------------------------------------------------------------------------
// 枚举取值（同时用于 TS 类型与 CHECK 约束）
// ---------------------------------------------------------------------------

export const USER_ROLES = ['member', 'moderator', 'admin'] as const;
export const USER_STATUSES = ['active', 'suspended', 'deleted'] as const;
export const EVENT_STATUSES = [
	'draft',
	'published',
	'under_review',
	'hidden',
	'archived',
	'expired'
] as const;
export const EVIDENCE_STATUSES = [
	'unverified',
	'pending',
	'partially_verified',
	'verified',
	'disputed',
	'debunked'
] as const;
export const SOURCE_TYPES = [
	'witness', // 现场目击
	'hearsay', // 现场听闻
	'remote_observation', // 远程观察
	'secondhand', // 二手信息
	'official' // 官方来源
] as const;
export const LOCATION_PRECISIONS = [
	'exact',
	'district',
	'city',
	'region',
	'country',
	'unknown'
] as const;
export const OCCURRED_AT_PRECISIONS = ['exact', 'hour', 'day', 'month', 'year'] as const;
export const EVIDENCE_TYPES = [
	'photo',
	'video',
	'audio',
	'document',
	'link',
	'screenshot',
	'testimony',
	'other'
] as const;
export const EVIDENCE_VERIFICATION_STATUSES = [
	'unverified',
	'pending',
	'partially_verified',
	'verified',
	'disputed',
	'debunked'
] as const;
export const UPDATE_TYPES = [
	'created',
	'correction',
	'new_info',
	'status_change',
	'evidence_added',
	'clarification',
	'retraction',
	'verification_result',
	'moderation_action'
] as const;
export const VOTE_STANCES = ['support', 'oppose', 'unsure'] as const;
export const COMMENT_STATUSES = ['visible', 'hidden', 'deleted'] as const;
export const REPORT_TARGET_TYPES = ['event', 'comment', 'evidence', 'update', 'user'] as const;
export const REPORT_REASONS = [
	'misinformation',
	'spam',
	'harassment',
	'privacy',
	'illegal',
	'other'
] as const;
export const REPORT_STATUSES = ['open', 'triaged', 'resolved', 'rejected'] as const;
export const NOTIFICATION_TYPES = [
	'comment',
	'comment_reply',
	'mention',
	'event_vote',
	'evidence_verified',
	'event_status',
	'event_update',
	'report_resolved',
	'moderation',
	'system'
] as const;
export const MODERATION_TARGET_TYPES = [
	'event',
	'comment',
	'evidence',
	'update',
	'user',
	'report',
	'category'
] as const;
export const MODERATION_ACTIONS = [
	'approve',
	'hide',
	'restore',
	'lock',
	'unlock',
	'delete',
	'warn',
	'suspend',
	'ban',
	'verify_evidence',
	'reject_evidence',
	'dismiss_report',
	'resolve_report',
	'set_event_status',
	'set_evidence_status',
	'role_change',
	'unban',
	'note',
	'category_update'
] as const;

/** 事件公开有效期上限：365 天（秒） */
export const MAX_EVENT_PUBLIC_SECONDS = 365 * 24 * 60 * 60;
/** 开发阶段单个证据文件上限：20MB */
export const MAX_EVIDENCE_BYTES = 20 * 1024 * 1024;
/** 评论最大层级（0 = 顶层，2 = 第三层） */
export const MAX_COMMENT_DEPTH = 2;

// 生成 CHECK 用的 SQL 片段：('a','b','c')
const enumList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(','));

// ---------------------------------------------------------------------------
// 1. users —— 账户主体
// ---------------------------------------------------------------------------

export const users = sqliteTable(
	'users',
	{
		id: text('id').primaryKey().$defaultFn(newId),
		/** 登录名，统一小写 */
		handle: text('handle').notNull().unique(),
		displayName: text('display_name').notNull(),
		/** 邮箱可选，未验证时不可用于找回 */
		email: text('email').unique(),
		emailVerifiedAt: integer('email_verified_at', { mode: 'timestamp' }),
		role: text('role', { enum: USER_ROLES }).notNull().default('member'),
		status: text('status', { enum: USER_STATUSES }).notNull().default('active'),
		/** 信誉等级：反滥用用，不参与真实性判定 */
		trustLevel: integer('trust_level').notNull().default(0),
		bio: text('bio'),
		avatarUrl: text('avatar_url'),
		locale: text('locale').notNull().default('zh-CN'),
		/** 仅用于界面展示时区，存储永远是 UTC */
		timezone: text('timezone').notNull().default('UTC'),
		suspendedUntil: integer('suspended_until', { mode: 'timestamp' }),
		suspensionReason: text('suspension_reason'),
		lastLoginAt: integer('last_login_at', { mode: 'timestamp' }),
		lastSeenAt: integer('last_seen_at', { mode: 'timestamp' }),
		/** 匿名化时间：置位后 handle/displayName/email 等 PII 已被清除 */
		anonymizedAt: integer('anonymized_at', { mode: 'timestamp' }),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: integer('updated_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),
		deletedAt: integer('deleted_at', { mode: 'timestamp' })
	},
	(t) => [
		index('users_status_idx').on(t.status),
		index('users_role_idx').on(t.role),
		check('users_handle_length_check', sql`length(${t.handle}) between 3 and 32`),
		check('users_role_check', sql`${t.role} in (${enumList(USER_ROLES)})`),
		check('users_status_check', sql`${t.status} in (${enumList(USER_STATUSES)})`)
	]
);

// ---------------------------------------------------------------------------
// 2. passkey_credentials —— WebAuthn 凭据（一个账户可绑定多个）
// ---------------------------------------------------------------------------

export const passkeyCredentials = sqliteTable(
	'passkey_credentials',
	{
		id: text('id').primaryKey().$defaultFn(newId),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		/** base64url 编码的 credential ID，全局唯一 */
		credentialId: text('credential_id').notNull().unique(),
		publicKey: blob('public_key', { mode: 'buffer' }).notNull(),
		/** 签名计数器，用于识别克隆的认证器 */
		counter: integer('counter').notNull().default(0),
		/** JSON 数组字符串，如 ["internal","hybrid"] */
		transports: text('transports'),
		deviceType: text('device_type', { enum: ['singleDevice', 'multiDevice'] }),
		backedUp: integer('backed_up', { mode: 'boolean' }).notNull().default(false),
		aaguid: text('aaguid'),
		attestationType: text('attestation_type'),
		nickname: text('nickname'),
		lastUsedAt: integer('last_used_at', { mode: 'timestamp' }),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),
		revokedAt: integer('revoked_at', { mode: 'timestamp' })
	},
	(t) => [
		index('passkey_credentials_user_idx').on(t.userId),
		check(
			'passkey_credentials_device_type_check',
			sql`${t.deviceType} is null or ${t.deviceType} in ('singleDevice','multiDevice')`
		),
		check('passkey_credentials_counter_check', sql`${t.counter} >= 0`)
	]
);

// ---------------------------------------------------------------------------
// 3. user_sessions —— 会话（只存 token 哈希）
// ---------------------------------------------------------------------------

export const userSessions = sqliteTable(
	'user_sessions',
	{
		id: text('id').primaryKey().$defaultFn(newId),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		/** 本次登录所用凭据（删除凭据后会话仍可保留） */
		credentialId: text('credential_id').references(() => passkeyCredentials.id, {
			onDelete: 'set null'
		}),
		/** SHA-256(token)，绝不存明文 */
		tokenHash: text('token_hash').notNull().unique(),
		/** 加盐哈希，符合最小化原则，不存裸 IP */
		ipHash: text('ip_hash'),
		userAgent: text('user_agent'),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),
		lastActiveAt: integer('last_active_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),
		expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
		revokedAt: integer('revoked_at', { mode: 'timestamp' })
	},
	(t) => [
		index('user_sessions_user_idx').on(t.userId, t.revokedAt),
		index('user_sessions_expires_idx').on(t.expiresAt),
		check('user_sessions_expiry_check', sql`${t.expiresAt} > ${t.createdAt}`)
	]
);

// ---------------------------------------------------------------------------
// 4. event_categories —— 事件分类
// ---------------------------------------------------------------------------

export const eventCategories = sqliteTable(
	'event_categories',
	{
		id: text('id').primaryKey().$defaultFn(newId),
		slug: text('slug').notNull().unique(),
		nameZh: text('name_zh').notNull(),
		nameEn: text('name_en'),
		description: text('description'),
		icon: text('icon'),
		color: text('color'),
		sortOrder: integer('sort_order').notNull().default(0),
		isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: integer('updated_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(t) => [index('event_categories_active_sort_idx').on(t.isActive, t.sortOrder)]
);

// ---------------------------------------------------------------------------
// 5. events —— 事件主表
// ---------------------------------------------------------------------------

export const events = sqliteTable(
	'events',
	{
		id: text('id').primaryKey().$defaultFn(newId),
		authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),
		categoryId: text('category_id').references(() => eventCategories.id, {
			onDelete: 'set null'
		}),

		title: text('title').notNull(),
		summary: text('summary'),
		body: text('body'),

		/** 事件级来源性质 */
		sourceType: text('source_type', { enum: SOURCE_TYPES }).notNull(),

		/** 生命周期状态（与证据核实状态完全分离） */
		status: text('status', { enum: EVENT_STATUSES }).notNull().default('draft'),
		/** 证据核实状态，只能由审核流程修改，与票数无关 */
		evidenceStatus: text('evidence_status', { enum: EVIDENCE_STATUSES })
			.notNull()
			.default('unverified'),
		/** 敏感事件：公开坐标在写入前按网格模糊，不保留精确坐标 */
		isSensitive: integer('is_sensitive', { mode: 'boolean' }).notNull().default(false),

		latitude: real('latitude').notNull(),
		longitude: real('longitude').notNull(),
		locationPrecision: text('location_precision', { enum: LOCATION_PRECISIONS })
			.notNull()
			.default('unknown'),
		countryCode: text('country_code'),
		regionName: text('region_name'),
		cityName: text('city_name'),
		locationLabel: text('location_label'),

		occurredAt: integer('occurred_at', { mode: 'timestamp' }),
		occurredAtPrecision: text('occurred_at_precision', { enum: OCCURRED_AT_PRECISIONS }),

		publishedAt: integer('published_at', { mode: 'timestamp' }),
		/** 公开到期时间：published_at + 最长 365 天 */
		expiresAt: integer('expires_at', { mode: 'timestamp' }),
		lastActivityAt: integer('last_activity_at', { mode: 'timestamp' }),

		/** 展示用缓存：投票统计实时从 event_votes 聚合，不在此处冗余 */
		commentCount: integer('comment_count').notNull().default(0),
		evidenceCount: integer('evidence_count').notNull().default(0),

		isLocked: integer('is_locked', { mode: 'boolean' }).notNull().default(false),

		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: integer('updated_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),
		deletedAt: integer('deleted_at', { mode: 'timestamp' })
	},
	(t) => [
		// 地图边界框查询
		index('events_lat_lng_idx').on(t.latitude, t.longitude),
		// 列表 / 时间线分页
		index('events_status_published_idx').on(t.status, t.publishedAt),
		// 到期扫描
		index('events_expires_idx').on(t.expiresAt),
		index('events_author_idx').on(t.authorId, t.createdAt),
		index('events_category_status_idx').on(t.categoryId, t.status),
		index('events_evidence_status_idx').on(t.evidenceStatus),

		check('events_latitude_check', sql`${t.latitude} between -90 and 90`),
		check('events_longitude_check', sql`${t.longitude} between -180 and 180`),
		check('events_status_check', sql`${t.status} in (${enumList(EVENT_STATUSES)})`),
		check(
			'events_evidence_status_check',
			sql`${t.evidenceStatus} in (${enumList(EVIDENCE_STATUSES)})`
		),
		check('events_source_type_check', sql`${t.sourceType} in (${enumList(SOURCE_TYPES)})`),
		check(
			'events_location_precision_check',
			sql`${t.locationPrecision} in (${enumList(LOCATION_PRECISIONS)})`
		),
		check(
			'events_occurred_precision_check',
			sql`${t.occurredAtPrecision} is null or ${t.occurredAtPrecision} in (${enumList(OCCURRED_AT_PRECISIONS)})`
		),
		check(
			'events_country_code_check',
			sql`${t.countryCode} is null or length(${t.countryCode}) = 2`
		),
		check('events_title_length_check', sql`length(${t.title}) between 1 and 200`),
		// 公开有效期最长 365 天
		check(
			'events_expires_within_one_year_check',
			sql`${t.expiresAt} is null or ${t.publishedAt} is null or ${t.expiresAt} <= ${t.publishedAt} + ${sql.raw(String(MAX_EVENT_PUBLIC_SECONDS))}`
		)
	]
);

// ---------------------------------------------------------------------------
// 6. event_evidence —— 证据
// ---------------------------------------------------------------------------

export const eventEvidence = sqliteTable(
	'event_evidence',
	{
		id: text('id').primaryKey().$defaultFn(newId),
		eventId: text('event_id')
			.notNull()
			.references(() => events.id, { onDelete: 'cascade' }),
		submittedBy: text('submitted_by').references(() => users.id, { onDelete: 'set null' }),

		evidenceType: text('evidence_type', { enum: EVIDENCE_TYPES }).notNull(),
		/** 证据级来源性质（与事件级分开记录） */
		sourceKind: text('source_kind', { enum: SOURCE_TYPES }),

		title: text('title'),
		description: text('description'),
		sourceUrl: text('source_url'),

		/** 本地 data/uploads/... 或未来对象存储 key */
		storageKey: text('storage_key'),
		mimeType: text('mime_type'),
		byteSize: integer('byte_size'),
		checksumSha256: text('checksum_sha256'),
		width: integer('width'),
		height: integer('height'),
		durationMs: integer('duration_ms'),

		capturedAt: integer('captured_at', { mode: 'timestamp' }),
		/** EXIF 坐标独立保存；上传写入前必须剥离文件内 GPS 元数据 */
		capturedLatitude: real('captured_latitude'),
		capturedLongitude: real('captured_longitude'),

		verificationStatus: text('verification_status', {
			enum: EVIDENCE_VERIFICATION_STATUSES
		})
			.notNull()
			.default('unverified'),
		verifiedBy: text('verified_by').references(() => users.id, { onDelete: 'set null' }),
		verifiedAt: integer('verified_at', { mode: 'timestamp' }),
		verificationNote: text('verification_note'),

		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: integer('updated_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),
		deletedAt: integer('deleted_at', { mode: 'timestamp' })
	},
	(t) => [
		index('event_evidence_event_idx').on(t.eventId, t.verificationStatus),
		index('event_evidence_submitter_idx').on(t.submittedBy),
		check(
			'event_evidence_type_check',
			sql`${t.evidenceType} in (${enumList(EVIDENCE_TYPES)})`
		),
		check(
			'event_evidence_source_kind_check',
			sql`${t.sourceKind} is null or ${t.sourceKind} in (${enumList(SOURCE_TYPES)})`
		),
		check(
			'event_evidence_verification_check',
			sql`${t.verificationStatus} in (${enumList(EVIDENCE_VERIFICATION_STATUSES)})`
		),
		check(
			'event_evidence_captured_latitude_check',
			sql`${t.capturedLatitude} is null or ${t.capturedLatitude} between -90 and 90`
		),
		check(
			'event_evidence_captured_longitude_check',
			sql`${t.capturedLongitude} is null or ${t.capturedLongitude} between -180 and 180`
		),
		// 开发阶段单文件上限 20MB
		check(
			'event_evidence_size_check',
			sql`${t.byteSize} is null or ${t.byteSize} between 0 and ${sql.raw(String(MAX_EVIDENCE_BYTES))}`
		)
	]
);

// ---------------------------------------------------------------------------
// 7. event_updates —— 时间线 / 增补 / 更正
// ---------------------------------------------------------------------------

export const eventUpdates = sqliteTable(
	'event_updates',
	{
		id: text('id').primaryKey().$defaultFn(newId),
		eventId: text('event_id')
			.notNull()
			.references(() => events.id, { onDelete: 'cascade' }),
		authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),

		updateType: text('update_type', { enum: UPDATE_TYPES }).notNull(),
		title: text('title'),
		body: text('body').notNull(),

		/** 状态流转记录 */
		prevStatus: text('prev_status', { enum: EVENT_STATUSES }),
		newStatus: text('new_status', { enum: EVENT_STATUSES }),
		prevEvidenceStatus: text('prev_evidence_status', { enum: EVIDENCE_STATUSES }),
		newEvidenceStatus: text('new_evidence_status', { enum: EVIDENCE_STATUSES }),

		isPinned: integer('is_pinned', { mode: 'boolean' }).notNull().default(false),

		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: integer('updated_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),
		deletedAt: integer('deleted_at', { mode: 'timestamp' })
	},
	(t) => [
		index('event_updates_event_idx').on(t.eventId, t.createdAt),
		index('event_updates_pinned_idx').on(t.eventId, t.isPinned),
		check('event_updates_type_check', sql`${t.updateType} in (${enumList(UPDATE_TYPES)})`),
		check('event_updates_body_length_check', sql`length(${t.body}) between 1 and 5000`)
	]
);

// ---------------------------------------------------------------------------
// 8. event_votes —— 社区态度（一人一票，可修改）
// ---------------------------------------------------------------------------

export const eventVotes = sqliteTable(
	'event_votes',
	{
		id: text('id').primaryKey().$defaultFn(newId),
		eventId: text('event_id')
			.notNull()
			.references(() => events.id, { onDelete: 'cascade' }),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		stance: text('stance', { enum: VOTE_STANCES }).notNull(),
		reason: text('reason'),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: integer('updated_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(t) => [
		// 一个账户对同一事件只能有一张有效投票；改票即 UPDATE
		uniqueIndex('event_votes_event_user_unique').on(t.eventId, t.userId),
		index('event_votes_event_stance_idx').on(t.eventId, t.stance),
		check('event_votes_stance_check', sql`${t.stance} in (${enumList(VOTE_STANCES)})`),
		check('event_votes_reason_length_check', sql`${t.reason} is null or length(${t.reason}) <= 280`)
	]
);

// ---------------------------------------------------------------------------
// 9. event_comments —— 评论（最多 3 层）
// ---------------------------------------------------------------------------

export const eventComments = sqliteTable(
	'event_comments',
	{
		id: text('id').primaryKey().$defaultFn(newId),
		eventId: text('event_id')
			.notNull()
			.references(() => events.id, { onDelete: 'cascade' }),
		authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),
		parentId: text('parent_id').references((): AnySQLiteColumn => eventComments.id, {
			onDelete: 'cascade'
		}),
		/** 0=顶层，1=回复，2=第三层（上限） */
		depth: integer('depth').notNull().default(0),
		body: text('body').notNull(),
		status: text('status', { enum: COMMENT_STATUSES }).notNull().default('visible'),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: integer('updated_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),
		deletedAt: integer('deleted_at', { mode: 'timestamp' })
	},
	(t) => [
		index('event_comments_event_idx').on(t.eventId, t.createdAt),
		index('event_comments_parent_idx').on(t.parentId),
		index('event_comments_author_idx').on(t.authorId, t.createdAt),
		check('event_comments_body_length_check', sql`length(${t.body}) between 1 and 2000`),
		check('event_comments_status_check', sql`${t.status} in (${enumList(COMMENT_STATUSES)})`),
		check(
			'event_comments_depth_check',
			sql`${t.depth} between 0 and ${sql.raw(String(MAX_COMMENT_DEPTH))}`
		)
	]
);

// ---------------------------------------------------------------------------
// 10. event_reports —— 举报
// ---------------------------------------------------------------------------

export const eventReports = sqliteTable(
	'event_reports',
	{
		id: text('id').primaryKey().$defaultFn(newId),
		/**
		 * 举报人必须登录：NOT NULL 保证唯一约束无法被 NULL 绕过
		 * （匿名提交在服务端用系统账号或直接拒绝，不落 NULL）
		 */
		reporterId: text('reporter_id')
			.notNull()
			.references(() => users.id, { onDelete: 'restrict' }),
		targetType: text('target_type', { enum: REPORT_TARGET_TYPES }).notNull(),
		targetId: text('target_id').notNull(),
		/** 便于按事件聚合（目标可能不是事件本身） */
		eventId: text('event_id').references(() => events.id, { onDelete: 'set null' }),
		reason: text('reason', { enum: REPORT_REASONS }).notNull(),
		details: text('details'),
		status: text('status', { enum: REPORT_STATUSES }).notNull().default('open'),
		handledBy: text('handled_by').references(() => users.id, { onDelete: 'set null' }),
		handledAt: integer('handled_at', { mode: 'timestamp' }),
		resolutionNote: text('resolution_note'),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: integer('updated_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(t) => [
		uniqueIndex('event_reports_reporter_target_unique').on(
			t.reporterId,
			t.targetType,
			t.targetId
		),
		index('event_reports_status_idx').on(t.status, t.createdAt),
		index('event_reports_target_idx').on(t.targetType, t.targetId),
		index('event_reports_event_idx').on(t.eventId),
		check(
			'event_reports_target_type_check',
			sql`${t.targetType} in (${enumList(REPORT_TARGET_TYPES)})`
		),
		check('event_reports_reason_check', sql`${t.reason} in (${enumList(REPORT_REASONS)})`),
		check('event_reports_status_check', sql`${t.status} in (${enumList(REPORT_STATUSES)})`),
		check('event_reports_target_id_check', sql`length(${t.targetId}) > 0`),
		check('event_reports_details_length_check', sql`${t.details} is null or length(${t.details}) <= 1000`)
	]
);

// ---------------------------------------------------------------------------
// 11. notifications —— 站内通知（第一版不接外部渠道）
// ---------------------------------------------------------------------------

export const notifications = sqliteTable(
	'notifications',
	{
		id: text('id').primaryKey().$defaultFn(newId),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		type: text('type', { enum: NOTIFICATION_TYPES }).notNull(),
		actorId: text('actor_id').references(() => users.id, { onDelete: 'set null' }),
		targetType: text('target_type', { enum: REPORT_TARGET_TYPES }),
		targetId: text('target_id'),
		title: text('title').notNull(),
		body: text('body'),
		/** 附加数据的 JSON 字符串 */
		payload: text('payload'),
		readAt: integer('read_at', { mode: 'timestamp' }),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(t) => [
		index('notifications_user_read_idx').on(t.userId, t.readAt, t.createdAt),
		index('notifications_user_created_idx').on(t.userId, t.createdAt),
		check('notifications_type_check', sql`${t.type} in (${enumList(NOTIFICATION_TYPES)})`),
		check(
			'notifications_payload_check',
			sql`${t.payload} is null or json_valid(${t.payload})`
		)
	]
);

// ---------------------------------------------------------------------------
// 12. moderation_actions —— 审核动作
// ---------------------------------------------------------------------------

export const moderationActions = sqliteTable(
	'moderation_actions',
	{
		id: text('id').primaryKey().$defaultFn(newId),
		/** 审核人不可被级联删除，保留追责链 */
		moderatorId: text('moderator_id')
			.notNull()
			.references(() => users.id, { onDelete: 'restrict' }),
		targetType: text('target_type', { enum: MODERATION_TARGET_TYPES }).notNull(),
		targetId: text('target_id').notNull(),
		action: text('action', { enum: MODERATION_ACTIONS }).notNull(),
		/** 对用户可见的原因 */
		reason: text('reason'),
		/** 仅管理员可见的内部备注 */
		internalNote: text('internal_note'),
		reportId: text('report_id').references(() => eventReports.id, { onDelete: 'set null' }),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(t) => [
		index('moderation_actions_target_idx').on(t.targetType, t.targetId),
		index('moderation_actions_moderator_idx').on(t.moderatorId, t.createdAt),
		check(
			'moderation_actions_target_type_check',
			sql`${t.targetType} in (${enumList(MODERATION_TARGET_TYPES)})`
		),
		check(
			'moderation_actions_action_check',
			sql`${t.action} in (${enumList(MODERATION_ACTIONS)})`
		)
	]
);

// ---------------------------------------------------------------------------
// 13. audit_logs —— 操作审计（只增不改；迁移中附带禁止 UPDATE/DELETE 的触发器）
// ---------------------------------------------------------------------------

export const auditLogs = sqliteTable(
	'audit_logs',
	{
		id: text('id').primaryKey().$defaultFn(newId),
		/** 操作者：已被匿名化或删除时保留 NULL，但不级联删除日志 */
		actorId: text('actor_id').references(() => users.id, { onDelete: 'restrict' }),
		/** 操作时的角色快照，避免角色变更后审计失真 */
		actorRole: text('actor_role', { enum: USER_ROLES }),
		/** 机器可读动作，如 user.role_change / event.publish */
		action: text('action').notNull(),
		targetType: text('target_type'),
		targetId: text('target_id'),
		/** 变更前后快照（必须脱敏，禁止写入 token / 邮箱明文） */
		beforeJson: text('before_json'),
		afterJson: text('after_json'),
		ipHash: text('ip_hash'),
		userAgentHash: text('user_agent_hash'),
		requestId: text('request_id'),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(t) => [
		index('audit_logs_created_idx').on(t.createdAt),
		index('audit_logs_actor_idx').on(t.actorId, t.createdAt),
		index('audit_logs_target_idx').on(t.targetType, t.targetId),
		check('audit_logs_action_check', sql`length(${t.action}) > 0`),
		check(
			'audit_logs_before_json_check',
			sql`${t.beforeJson} is null or json_valid(${t.beforeJson})`
		),
		check(
			'audit_logs_after_json_check',
			sql`${t.afterJson} is null or json_valid(${t.afterJson})`
		)
	]
);

// ---------------------------------------------------------------------------
// 类型导出
// ---------------------------------------------------------------------------

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type PasskeyCredential = typeof passkeyCredentials.$inferSelect;
export type UserSession = typeof userSessions.$inferSelect;
export type EventCategory = typeof eventCategories.$inferSelect;
export type Event = typeof events.$inferSelect;
export type NewEvent = typeof events.$inferInsert;
export type EventEvidenceRow = typeof eventEvidence.$inferSelect;
export type EventUpdate = typeof eventUpdates.$inferSelect;
export type EventVote = typeof eventVotes.$inferSelect;
export type EventComment = typeof eventComments.$inferSelect;
export type EventReport = typeof eventReports.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type ModerationAction = typeof moderationActions.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
