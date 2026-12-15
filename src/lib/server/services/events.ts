import {
	and,
	asc,
	desc,
	eq,
	gt,
	gte,
	isNull,
	like,
	lte,
	or,
	sql,
	type SQL
} from 'drizzle-orm';
import { z } from 'zod';
import type { DbClient } from '../db/client';
import { newId } from '../db/id';
import {
	eventCategories,
	eventEvidence,
	eventUpdates,
	events,
	SOURCE_TYPES,
	UPDATE_TYPES,
	users
} from '../db/schema';
import {
	isStaff,
	publicAuthor,
	requireActor,
	type AuthActor,
	type PublicAuthor
} from '../auth/policy';
import { AppError } from '../errors';
import {
	createEventSchema,
	eventListQuerySchema,
	eventMapQuerySchema,
	eventUpdatePostSchema,
	updateEventSchema
} from '../validators/events';
import { parseInput } from '../validators/common';
import { recordAudit, type RequestContext } from './audit';
import { notifyEventSubscribers } from './notifications';
import { categoryDto, type CategoryDto } from './categories';

export interface CategoryRef {
	id: string;
	slug: string;
	nameZh: string;
	nameEn: string | null;
	color: string | null;
}

export interface EventDto {
	id: string;
	authorId: string | null;
	author: PublicAuthor | null;
	category: CategoryRef | null;
	title: string;
	summary: string | null;
	body: string;
	sourceType: string;
	status: string;
	evidenceStatus: string;
	isSensitive: boolean;
	latitude: number;
	longitude: number;
	locationPrecision: string;
	countryCode: string | null;
	regionName: string | null;
	cityName: string | null;
	locationLabel: string | null;
	occurredAt: number | null;
	occurredAtPrecision: string | null;
	publishedAt: number | null;
	expiresAt: number | null;
	lastActivityAt: number | null;
	commentCount: number;
	evidenceCount: number;
	isLocked: boolean;
	createdAt: number;
	updatedAt: number;
}

export interface EventUpdateDto {
	id: string;
	eventId: string;
	author: PublicAuthor | null;
	updateType: string;
	title: string | null;
	body: string;
	prevStatus: string | null;
	newStatus: string | null;
	prevEvidenceStatus: string | null;
	newEvidenceStatus: string | null;
	isPinned: boolean;
	createdAt: number;
}

type EventRow = typeof events.$inferSelect;
type CategoryRow = typeof eventCategories.$inferSelect;
type UserRow = typeof users.$inferSelect;

function toSeconds(date: Date | null | undefined): number | null {
	return date ? Math.floor(date.getTime() / 1000) : null;
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

export function applyLocationPrivacy(
	latitude: number,
	longitude: number,
	isSensitive: boolean
): { latitude: number; longitude: number } {
	if (!isSensitive) return { latitude, longitude };
	const step = 0.05; // 约 5.5 公里网格，避免泄露精确位置
	return {
		latitude: clamp(Math.round(latitude / step) * step, -90, 90),
		longitude: clamp(Math.round(longitude / step) * step, -180, 180)
	};
}

function categoryRef(row: CategoryRow | null | undefined): CategoryRef | null {
	if (!row) return null;
	return {
		id: row.id,
		slug: row.slug,
		nameZh: row.nameZh,
		nameEn: row.nameEn,
		color: row.color
	};
}

function eventDto(row: EventRow, category: CategoryRow | null, author: UserRow | null): EventDto {
	return {
		id: row.id,
		authorId: row.authorId,
		author: publicAuthor(author),
		category: categoryRef(category),
		title: row.title,
		summary: row.summary,
		body: row.body ?? '',
		sourceType: row.sourceType,
		status: row.status,
		evidenceStatus: row.evidenceStatus,
		isSensitive: row.isSensitive,
		latitude: row.latitude,
		longitude: row.longitude,
		locationPrecision: row.locationPrecision,
		countryCode: row.countryCode,
		regionName: row.regionName,
		cityName: row.cityName,
		locationLabel: row.locationLabel,
		occurredAt: toSeconds(row.occurredAt),
		occurredAtPrecision: row.occurredAtPrecision,
		publishedAt: toSeconds(row.publishedAt),
		expiresAt: toSeconds(row.expiresAt),
		lastActivityAt: toSeconds(row.lastActivityAt),
		commentCount: row.commentCount,
		evidenceCount: row.evidenceCount,
		isLocked: row.isLocked,
		createdAt: toSeconds(row.createdAt) ?? 0,
		updatedAt: toSeconds(row.updatedAt) ?? 0
	};
}

function updateDto(
	row: typeof eventUpdates.$inferSelect,
	author: UserRow | null
): EventUpdateDto {
	return {
		id: row.id,
		eventId: row.eventId,
		author: publicAuthor(author),
		updateType: row.updateType,
		title: row.title,
		body: row.body,
		prevStatus: row.prevStatus,
		newStatus: row.newStatus,
		prevEvidenceStatus: row.prevEvidenceStatus,
		newEvidenceStatus: row.newEvidenceStatus,
		isPinned: row.isPinned,
		createdAt: toSeconds(row.createdAt) ?? 0
	};
}

function escapeLike(value: string): string {
	return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function likePattern(value: string): string {
	return `%${escapeLike(value)}%`;
}

function invalidField(field: string, message: string): never {
	throw new AppError('VALIDATION_ERROR', '提交内容有误，请检查后重试', 400, {
		fieldErrors: { [field]: [message] }
	});
}

type ParsedListQuery = z.infer<typeof eventListQuerySchema>;

function buildConditions(
	query: Omit<ParsedListQuery, 'page' | 'pageSize' | 'sort'>,
	now: Date
): SQL {
	const conditions: SQL[] = [];
	if (query.status === 'expired') {
		conditions.push(eq(events.status, 'expired'));
	} else {
		conditions.push(eq(events.status, 'published'));
		conditions.push(or(isNull(events.expiresAt), gt(events.expiresAt, now))!);
	}
	conditions.push(isNull(events.deletedAt));

	if (query.q) {
		const pattern = likePattern(query.q);
		const search = or(
			like(events.title, pattern),
			like(events.summary, pattern),
			like(events.locationLabel, pattern),
			like(events.cityName, pattern),
			like(events.regionName, pattern),
			like(eventCategories.nameZh, pattern),
			like(eventCategories.nameEn, pattern)
		);
		conditions.push(search!);
	}
	if (query.categoryId) conditions.push(eq(events.categoryId, query.categoryId));
	if (query.country) conditions.push(eq(events.countryCode, query.country));
	if (query.city) conditions.push(like(events.cityName, likePattern(query.city)));
	if (query.evidenceStatus) conditions.push(eq(events.evidenceStatus, query.evidenceStatus));
	if (query.from !== undefined) {
		if (query.to !== undefined && query.from > query.to) {
			invalidField('from', '开始时间不能晚于结束时间');
		}
		conditions.push(gte(events.occurredAt, new Date(query.from * 1000)));
	}
	if (query.to !== undefined) conditions.push(lte(events.occurredAt, new Date(query.to * 1000)));
	if (query.latMin !== undefined && query.latMax !== undefined && query.latMin > query.latMax) {
		invalidField('latMin', '最小纬度不能大于最大纬度');
	}
	if (query.latMin !== undefined) conditions.push(gte(events.latitude, query.latMin));
	if (query.latMax !== undefined) conditions.push(lte(events.latitude, query.latMax));
	if (query.lngMin !== undefined && query.lngMax !== undefined && query.lngMin > query.lngMax) {
		// 跨国际日期变更线的视野
		conditions.push(or(gte(events.longitude, query.lngMin), lte(events.longitude, query.lngMax))!);
	} else {
		if (query.lngMin !== undefined) conditions.push(gte(events.longitude, query.lngMin));
		if (query.lngMax !== undefined) conditions.push(lte(events.longitude, query.lngMax));
	}
	return and(...conditions)!;
}

function orderBy(sort: ParsedListQuery['sort']) {
	switch (sort) {
		case 'oldest':
			return [asc(events.publishedAt), asc(events.createdAt)];
		case 'updated':
			return [desc(events.updatedAt), desc(events.id)];
		case 'occurred':
			return [desc(events.occurredAt), desc(events.createdAt)];
		default:
			return [desc(events.publishedAt), desc(events.createdAt)];
	}
}

export async function listEvents(
	db: DbClient,
	query: unknown = {},
	now: Date = new Date()
): Promise<{
	items: EventDto[];
	page: number;
	pageSize: number;
	total: number;
	totalPages: number;
}> {
	const parsed = parseInput(eventListQuerySchema, query);
	const where = buildConditions(parsed, now);
	const rows = await db
		.select({ event: events, category: eventCategories, author: users })
		.from(events)
		.leftJoin(eventCategories, eq(events.categoryId, eventCategories.id))
		.leftJoin(users, eq(events.authorId, users.id))
		.where(where)
		.orderBy(...orderBy(parsed.sort))
		.limit(parsed.pageSize)
		.offset((parsed.page - 1) * parsed.pageSize);
	const countRows = await db
		.select({ count: sql<number>`count(*)` })
		.from(events)
		.leftJoin(eventCategories, eq(events.categoryId, eventCategories.id))
		.where(where);
	const total = Number(countRows[0]?.count ?? 0);
	return {
		items: rows.map((row) => eventDto(row.event, row.category, row.author)),
		page: parsed.page,
		pageSize: parsed.pageSize,
		total,
		totalPages: Math.max(1, Math.ceil(total / parsed.pageSize))
	};
}

/**
 * 地图视野查询：客户端必须传 bbox，服务端仍然限制最多 300 条，
 * 不会一次性把全球事件全部读出。
 */
export async function listMapEvents(
	db: DbClient,
	query: unknown = {},
	now: Date = new Date()
): Promise<{ items: EventDto[]; limit: number; truncated: boolean }> {
	const parsed = parseInput(eventMapQuerySchema, query);
	const where = buildConditions({ ...parsed, status: parsed.status ?? 'published' }, now);
	const rows = await db
		.select({ event: events, category: eventCategories, author: users })
		.from(events)
		.leftJoin(eventCategories, eq(events.categoryId, eventCategories.id))
		.leftJoin(users, eq(events.authorId, users.id))
		.where(where)
		.orderBy(desc(events.publishedAt))
		.limit(parsed.pageSize + 1);
	const truncated = rows.length > parsed.pageSize;
	const items = rows
		.slice(0, parsed.pageSize)
		.map((row) => eventDto(row.event, row.category, row.author));
	return { items, limit: parsed.pageSize, truncated };
}

async function selectEventRow(
	db: DbClient,
	eventId: string
): Promise<{ event: EventRow; category: CategoryRow | null; author: UserRow | null } | null> {
	const rows = await db
		.select({ event: events, category: eventCategories, author: users })
		.from(events)
		.leftJoin(eventCategories, eq(events.categoryId, eventCategories.id))
		.leftJoin(users, eq(events.authorId, users.id))
		.where(eq(events.id, eventId))
		.limit(1);
	return rows[0] ?? null;
}

function canViewEvent(
	row: EventRow,
	actor: AuthActor | null,
	now: Date
): boolean {
	if (row.deletedAt) return isStaff(actor) || actor?.id === row.authorId;
	if (isStaff(actor) || actor?.id === row.authorId) return true;
	if (row.status === 'expired') return true;
	if (row.status !== 'published') return false;
	if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) return false;
	return true;
}

export async function getEventDetail(
	db: DbClient,
	actor: AuthActor | null,
	eventId: string,
	now: Date = new Date()
): Promise<EventDto> {
	const row = await selectEventRow(db, eventId);
	if (!row || !canViewEvent(row.event, actor, now)) {
		throw new AppError('NOT_FOUND', '事件不存在或不可见', 404);
	}
	return eventDto(row.event, row.category, row.author);
}

function bigrams(value: string): Map<string, number> {
	const normalized = value
		.toLowerCase()
		.replace(/[\s\p{P}\p{S}]+/gu, '');
	const map = new Map<string, number>();
	for (let i = 0; i < normalized.length - 1; i += 1) {
		const gram = normalized.slice(i, i + 2);
		map.set(gram, (map.get(gram) ?? 0) + 1);
	}
	return map;
}

function diceSimilarity(a: string, b: string): number {
	const left = bigrams(a);
	const right = bigrams(b);
	if (left.size === 0 || right.size === 0) return a.trim().toLowerCase() === b.trim().toLowerCase() ? 1 : 0;
	let overlap = 0;
	for (const [gram, count] of left) {
		overlap += Math.min(count, right.get(gram) ?? 0);
	}
	return (2 * overlap) / (Array.from(left.values()).reduce((x, y) => x + y, 0) + Array.from(right.values()).reduce((x, y) => x + y, 0));
}

/** 重复事件只提示，不自动删除或覆盖。 */
export async function findDuplicateEvents(
	db: DbClient,
	input: { title: string; occurredAt: number; categoryId?: string | null; excludeId?: string },
	now: Date = new Date()
): Promise<EventDto[]> {
	const from = new Date((input.occurredAt - 7 * 86400) * 1000);
	const to = new Date((input.occurredAt + 7 * 86400) * 1000);
	const timeCondition = and(gte(events.occurredAt, from), lte(events.occurredAt, to))!;
	const categoryCondition = input.categoryId ? eq(events.categoryId, input.categoryId) : undefined;
	const candidateCondition = categoryCondition ? or(timeCondition, categoryCondition)! : timeCondition;
	const rows = await db
		.select({ event: events, category: eventCategories, author: users })
		.from(events)
		.leftJoin(eventCategories, eq(events.categoryId, eventCategories.id))
		.leftJoin(users, eq(events.authorId, users.id))
		.where(
			and(
				candidateCondition,
				isNull(events.deletedAt),
				or(eq(events.status, 'published'), eq(events.status, 'under_review'))!,
				input.excludeId ? sql`${events.id} <> ${input.excludeId}` : undefined
			)!
		)
		.orderBy(desc(events.createdAt))
		.limit(200);
	return rows
		.map((row) => ({ row, score: diceSimilarity(input.title, row.event.title) }))
		.filter(({ row, score }) => score >= 0.45 || row.event.title.trim().toLowerCase() === input.title.trim().toLowerCase())
		.sort((a, b) => b.score - a.score)
		.slice(0, 5)
		.map(({ row }) => eventDto(row.event, row.category, row.author));
}

function validateOccurredAt(occurredAt: number, now: Date) {
	const nowSeconds = Math.floor(now.getTime() / 1000);
	if (occurredAt < 946_684_800) invalidField('occurredAt', '发生时间不能早于 2000 年');
	if (occurredAt > nowSeconds + 366 * 86400) invalidField('occurredAt', '发生时间不能超过未来一年');
}

async function getActiveCategory(db: DbClient, categoryId: string): Promise<CategoryRow> {
	const rows = await db.select().from(eventCategories).where(eq(eventCategories.id, categoryId)).limit(1);
	if (!rows[0] || !rows[0].isActive) {
		invalidField('categoryId', '请选择启用中的事件分类');
	}
	return rows[0];
}

export async function createEvent(
	db: DbClient,
	actor: AuthActor | null,
	input: unknown,
	context?: RequestContext,
	now: Date = new Date()
): Promise<EventDto> {
	const current = requireActor(actor);
	const data = parseInput(createEventSchema, input);
	validateOccurredAt(data.occurredAt, now);
	const category = await getActiveCategory(db, data.categoryId);
	const privacy = applyLocationPrivacy(data.latitude, data.longitude, data.isSensitive);
	const locationPrecision =
		data.isSensitive && (data.locationPrecision === 'exact' || data.locationPrecision === 'district')
			? 'city'
			: data.locationPrecision;
	const nowSeconds = Math.floor(now.getTime() / 1000);
	const publishedAt = new Date(nowSeconds * 1000);
	const expiresAt = new Date((nowSeconds + data.expiryDays * 86400) * 1000);
	if (expiresAt.getTime() > publishedAt.getTime() + 365 * 86400 * 1000) {
		invalidField('expiryDays', '公开有效期最长为 365 天');
	}
	const occurredAt = new Date(data.occurredAt * 1000);

	if (!data.confirmDuplicate) {
		const duplicates = await findDuplicateEvents(
			db,
			{ title: data.title, occurredAt: data.occurredAt, categoryId: data.categoryId },
			now
		);
		if (duplicates.length > 0) {
			throw new AppError('DUPLICATE_EVENT', '发现可能重复的事件，请确认后继续提交', 409, {
				duplicates
			});
		}
	}

	const eventId = newId();
	const values = {
		id: eventId,
		authorId: current.id,
		categoryId: data.categoryId,
		title: data.title,
		summary: data.summary ?? null,
		body: data.body,
		sourceType: data.sourceType,
		status: 'published' as const,
		evidenceStatus: 'unverified' as const,
		isSensitive: data.isSensitive,
		latitude: privacy.latitude,
		longitude: privacy.longitude,
		locationPrecision,
		countryCode: data.countryCode ?? null,
		regionName: data.regionName ?? null,
		cityName: data.cityName ?? null,
		locationLabel: data.locationLabel ?? null,
		occurredAt,
		occurredAtPrecision: data.occurredAtPrecision,
		publishedAt,
		expiresAt,
		lastActivityAt: now,
		commentCount: 0,
		evidenceCount: 0,
		isLocked: false,
		createdAt: now,
		updatedAt: now,
		deletedAt: null
	};

	const created = await db.transaction(async (txRaw) => {
		const tx = txRaw as unknown as DbClient;
		await tx.insert(events).values(values);
		await tx.insert(eventUpdates).values({
			id: newId(),
			eventId,
			authorId: current.id,
			updateType: 'created',
			title: '事件已发布',
			body: `事件由 ${current.displayName} 发布。`,
			prevStatus: null,
			newStatus: 'published',
			prevEvidenceStatus: null,
			newEvidenceStatus: 'unverified',
			isPinned: false,
			createdAt: now,
			updatedAt: now
		});

		const hasEvidence = Boolean(data.evidenceLink || data.evidenceNote);
		if (hasEvidence) {
			const evidenceId = newId();
			await tx.insert(eventEvidence).values({
				id: evidenceId,
				eventId,
				submittedBy: current.id,
				evidenceType: data.evidenceLink ? 'link' : 'testimony',
				sourceKind: data.evidenceSourceKind ?? data.sourceType,
				title: data.evidenceLink ? '事件关联链接' : '事件关联说明',
				description: data.evidenceNote ?? null,
				sourceUrl: data.evidenceLink ?? null,
				verificationStatus: 'unverified',
				createdAt: now,
				updatedAt: now
			});
			await tx.insert(eventUpdates).values({
				id: newId(),
				eventId,
				authorId: current.id,
				updateType: 'evidence_added',
				title: '附带初始证据',
				body: data.evidenceLink ? '创建事件时提交了一条公开来源链接。' : '创建事件时提交了一条文字说明证据。',
				isPinned: false,
				createdAt: now,
				updatedAt: now
			});
			await tx.update(events).set({ evidenceCount: 1 }).where(eq(events.id, eventId));
		} else {
			await tx.update(events).set({ evidenceCount: 0 }).where(eq(events.id, eventId));
		}

		await recordAudit(tx, {
			actor: current,
			action: 'event.create',
			targetType: 'event',
			targetId: eventId,
			after: {
				title: data.title,
				categoryId: data.categoryId,
				sourceType: data.sourceType,
				latitude: privacy.latitude,
				longitude: privacy.longitude,
				isSensitive: data.isSensitive,
				occurredAt: data.occurredAt,
				publishedAt: nowSeconds,
				expiresAt: Math.floor(expiresAt.getTime() / 1000),
				hasEvidence
			},
			context
		});
		return { ...values, evidenceCount: hasEvidence ? 1 : 0 };
	});

	return eventDto(created as EventRow, category, {
		...(ActorAsUser(current))
	} as UserRow);
}

function ActorAsUser(actor: AuthActor): Partial<UserRow> {
	return {
		id: actor.id,
		handle: actor.handle,
		displayName: actor.displayName,
		anonymizedAt: actor.anonymizedAt
	};
}

export async function updateEvent(
	db: DbClient,
	actor: AuthActor | null,
	eventId: string,
	input: unknown,
	context?: RequestContext,
	now: Date = new Date()
): Promise<EventDto> {
	const current = requireActor(actor);
	const data = parseInput(updateEventSchema, input);
	validateOccurredAt(data.occurredAt, now);
	const existing = await selectEventRow(db, eventId);
	if (!existing || existing.event.deletedAt) throw new AppError('NOT_FOUND', '事件不存在', 404);
	if (existing.event.authorId !== current.id) {
		throw new AppError('FORBIDDEN', '只能修改自己发布的事件', 403);
	}
	if (
		existing.event.status !== 'published' ||
		(existing.event.expiresAt && existing.event.expiresAt.getTime() <= now.getTime())
	) {
		throw new AppError('EVENT_NOT_EDITABLE', '事件已过期或被隐藏，不能编辑', 409);
	}
	const category = await getActiveCategory(db, data.categoryId);
	const privacy = applyLocationPrivacy(data.latitude, data.longitude, existing.event.isSensitive);
	const locationPrecision =
		existing.event.isSensitive &&
		(data.locationPrecision === 'exact' || data.locationPrecision === 'district')
			? 'city'
			: data.locationPrecision;
	const occurredAt = new Date(data.occurredAt * 1000);
	const next = {
		title: data.title,
		summary: data.summary ?? null,
		body: data.body,
		categoryId: data.categoryId,
		sourceType: data.sourceType,
		occurredAt,
		occurredAtPrecision: data.occurredAtPrecision,
		countryCode: data.countryCode ?? null,
		regionName: data.regionName ?? null,
		cityName: data.cityName ?? null,
		locationLabel: data.locationLabel ?? null,
		latitude: privacy.latitude,
		longitude: privacy.longitude,
		locationPrecision
	};
	const labels: string[] = [];
	const before: Record<string, unknown> = {};
	const after: Record<string, unknown> = {};
	const old = existing.event;
	if (old.title !== next.title) {
		labels.push('标题');
		before.title = old.title;
		after.title = next.title;
	}
	if (old.summary !== next.summary) {
		labels.push('摘要');
		before.summary = old.summary;
		after.summary = next.summary;
	}
	if ((old.body ?? '') !== next.body) {
		labels.push('正文');
		before.body = old.body;
		after.body = next.body;
	}
	if (old.categoryId !== next.categoryId) {
		labels.push('分类');
		before.categoryId = old.categoryId;
		after.categoryId = next.categoryId;
	}
	if (old.sourceType !== next.sourceType) {
		labels.push('来源类型');
		before.sourceType = old.sourceType;
		after.sourceType = next.sourceType;
	}
	if (toSeconds(old.occurredAt) !== toSeconds(next.occurredAt)) {
		labels.push('发生时间');
		before.occurredAt = toSeconds(old.occurredAt);
		after.occurredAt = toSeconds(next.occurredAt);
	}
	if (
		old.countryCode !== next.countryCode ||
		old.regionName !== next.regionName ||
		old.cityName !== next.cityName ||
		old.locationLabel !== next.locationLabel ||
		old.latitude !== next.latitude ||
		old.longitude !== next.longitude ||
		old.locationPrecision !== next.locationPrecision
	) {
		labels.push('位置');
		before.location = {
			countryCode: old.countryCode,
			regionName: old.regionName,
			cityName: old.cityName,
			locationLabel: old.locationLabel,
			latitude: old.latitude,
			longitude: old.longitude,
			locationPrecision: old.locationPrecision
		};
		after.location = {
			countryCode: next.countryCode,
			regionName: next.regionName,
			cityName: next.cityName,
			locationLabel: next.locationLabel,
			latitude: next.latitude,
			longitude: next.longitude,
			locationPrecision: next.locationPrecision
		};
	}
	if (labels.length === 0) throw new AppError('NO_CHANGES', '没有需要保存的修改', 400);

	await db.transaction(async (txRaw) => {
		const tx = txRaw as unknown as DbClient;
		await tx
			.update(events)
			.set({ ...next, updatedAt: now, lastActivityAt: now })
			.where(eq(events.id, eventId));
		await tx.insert(eventUpdates).values({
			id: newId(),
			eventId,
			authorId: current.id,
			updateType: 'correction',
			title: '事件信息更正',
			body: `发布者更新了：${labels.join('、')}。`,
			prevStatus: 'published',
			newStatus: 'published',
			isPinned: false,
			createdAt: now,
			updatedAt: now
		});
		await recordAudit(tx, {
			actor: current,
			action: 'event.update',
			targetType: 'event',
			targetId: eventId,
			before,
			after,
			context
		});
		await notifyEventSubscribers(tx, {
			eventId,
			actorId: current.id,
			title: `事件《${next.title}》有重要更新`,
			body: `发布者更正了：${labels.join('、')}。`
		});
	});
	return getEventDetail(db, actor, eventId, now);
}

export async function addEventUpdate(
	db: DbClient,
	actor: AuthActor | null,
	eventId: string,
	input: unknown,
	context?: RequestContext,
	now: Date = new Date()
): Promise<EventUpdateDto> {
	const current = requireActor(actor);
	const data = parseInput(eventUpdatePostSchema, input);
	const rows = await db.select().from(events).where(eq(events.id, eventId)).limit(1);
	const event = rows[0];
	if (!event || event.deletedAt) throw new AppError('NOT_FOUND', '事件不存在', 404);
	if (event.authorId !== current.id) throw new AppError('FORBIDDEN', '只有事件发布者可以发布更新', 403);
	if (event.status === 'hidden' || event.status === 'archived' || event.status === 'expired') {
		throw new AppError('EVENT_NOT_EDITABLE', '事件已过期或被隐藏，不能添加更新', 409);
	}
	const updateId = newId();
	await db.transaction(async (txRaw) => {
		const tx = txRaw as unknown as DbClient;
		await tx.insert(eventUpdates).values({
			id: updateId,
			eventId,
			authorId: current.id,
			updateType: data.updateType,
			title: data.title ?? null,
			body: data.body,
			isPinned: data.isPinned,
			createdAt: now,
			updatedAt: now
		});
		await tx.update(events).set({ updatedAt: now, lastActivityAt: now }).where(eq(events.id, eventId));
		await recordAudit(tx, {
			actor: current,
			action: 'event.update_post',
			targetType: 'event',
			targetId: eventId,
			after: { updateId, updateType: data.updateType, title: data.title, body: data.body, isPinned: data.isPinned },
			context
		});
		await notifyEventSubscribers(tx, {
			eventId,
			actorId: current.id,
			title: `事件《${event.title}》有重要更新`,
			body: `${data.title ? `${data.title}：` : ''}${data.body.slice(0, 120)}`
		});
	});
	const inserted = await db.select().from(eventUpdates).where(eq(eventUpdates.id, updateId)).limit(1);
	return updateDto(inserted[0], ActorAsUser(current) as UserRow);
}

export async function listEventUpdates(db: DbClient, eventId: string): Promise<EventUpdateDto[]> {
	const rows = await db
		.select({ update: eventUpdates, author: users })
		.from(eventUpdates)
		.leftJoin(users, eq(eventUpdates.authorId, users.id))
		.where(and(eq(eventUpdates.eventId, eventId), isNull(eventUpdates.deletedAt)))
		.orderBy(asc(eventUpdates.createdAt), asc(eventUpdates.id))
		.limit(500);
	return rows.map((row) => updateDto(row.update, row.author));
}

export const sourceTypes = SOURCE_TYPES;
export const updateTypes = UPDATE_TYPES;
export { categoryDto };
