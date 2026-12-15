import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { DbClient } from '../db/client';
import { newId } from '../db/id';
import { eventComments, eventVotes, notifications, NOTIFICATION_TYPES } from '../db/schema';
import type { AuthActor } from '../auth/policy';
import { requireActor } from '../auth/policy';
import { AppError } from '../errors';
import { parseInput } from '../validators/common';

type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface NotificationDto {
	id: string;
	type: NotificationType;
	title: string;
	body: string | null;
	targetType: string | null;
	targetId: string | null;
	payload: Record<string, unknown> | null;
	readAt: number | null;
	createdAt: number;
}

function parsePayload(raw: string | null): Record<string, unknown> | null {
	if (!raw) return null;
	try {
		const parsed = JSON.parse(raw);
		return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
	} catch {
		return null;
	}
}

function toSeconds(date: Date | null): number | null {
	return date ? Math.floor(date.getTime() / 1000) : null;
}

export async function createNotification(
	db: DbClient,
	input: {
		userId: string;
		type: NotificationType;
		actorId?: string | null;
		targetType?: string | null;
		targetId?: string | null;
		title: string;
		body?: string | null;
		payload?: Record<string, unknown> | null;
		createdAt?: Date;
	}
): Promise<void> {
	await db.insert(notifications).values({
		id: newId(),
		userId: input.userId,
		type: input.type,
		actorId: input.actorId ?? null,
		targetType: (input.targetType ?? null) as
			| 'event'
			| 'comment'
			| 'evidence'
			| 'update'
			| 'user'
			| null,
		targetId: input.targetId ?? null,
		title: input.title.slice(0, 200),
		body: input.body ? input.body.slice(0, 500) : null,
		payload: input.payload ? JSON.stringify(input.payload) : null,
		createdAt: input.createdAt ?? new Date()
	});
}

/**
 * 通知参与过讨论或投票的用户（上限 100 人），用于事件重要更新。
 * 第一版没有关注表，因此以评论/投票参与者作为订阅集合。
 */
export async function notifyEventSubscribers(
	db: DbClient,
	input: {
		eventId: string;
		actorId?: string | null;
		title: string;
		body: string;
		excludeUserIds?: string[];
	}
): Promise<number> {
	const commenters = await db
		.selectDistinct({ userId: eventComments.authorId })
		.from(eventComments)
		.where(and(eq(eventComments.eventId, input.eventId), sql`${eventComments.authorId} is not null`))
		.limit(2000);
	const voters = await db
		.selectDistinct({ userId: eventVotes.userId })
		.from(eventVotes)
		.where(eq(eventVotes.eventId, input.eventId))
		.limit(2000);
	const excluded = new Set<string>([...(input.excludeUserIds ?? []), ...(input.actorId ? [input.actorId] : [])]);
	const recipients = new Set<string>();
	for (const row of [...commenters, ...voters]) {
		if (row.userId && !excluded.has(row.userId)) recipients.add(row.userId);
	}
	const list = Array.from(recipients).slice(0, 100);
	if (list.length === 0) return 0;
	const now = new Date();
	const payload = JSON.stringify({ eventId: input.eventId });
	await db.insert(notifications).values(
		list.map((userId) => ({
			id: newId(),
			userId,
			type: 'event_update' as const,
			actorId: input.actorId ?? null,
			targetType: 'event' as const,
			targetId: input.eventId,
			title: input.title.slice(0, 200),
			body: input.body.slice(0, 500),
			payload,
			createdAt: now
		}))
	);
	return list.length;
}

const notificationQuerySchema = z.object({
	page: z.coerce.number().int().min(1).max(100_000).optional().default(1),
	pageSize: z.coerce.number().int().min(1).max(50).optional().default(20)
});

export async function listNotifications(
	db: DbClient,
	actor: AuthActor | null,
	query: unknown = {}
): Promise<{
	items: NotificationDto[];
	page: number;
	pageSize: number;
	total: number;
	totalPages: number;
	unread: number;
}> {
	const current = requireActor(actor);
	const { page, pageSize } = parseInput(notificationQuerySchema, query);
	const where = eq(notifications.userId, current.id);
	const rows = await db
		.select()
		.from(notifications)
		.where(where)
		.orderBy(desc(notifications.createdAt))
		.limit(pageSize)
		.offset((page - 1) * pageSize);
	const countRows = await db.select({ count: sql<number>`count(*)` }).from(notifications).where(where);
	const unreadRows = await db
		.select({ count: sql<number>`count(*)` })
		.from(notifications)
		.where(and(where, isNull(notifications.readAt)));
	const total = Number(countRows[0]?.count ?? 0);
	return {
		items: rows.map((row) => ({
			id: row.id,
			type: row.type as NotificationType,
			title: row.title,
			body: row.body,
			targetType: row.targetType,
			targetId: row.targetId,
			payload: parsePayload(row.payload),
			readAt: toSeconds(row.readAt),
			createdAt: toSeconds(row.createdAt) ?? 0
		})),
		page,
		pageSize,
		total,
		totalPages: Math.max(1, Math.ceil(total / pageSize)),
		unread: Number(unreadRows[0]?.count ?? 0)
	};
}

export async function countUnreadNotifications(db: DbClient, actor: AuthActor | null): Promise<number> {
	if (!actor) return 0;
	const rows = await db
		.select({ count: sql<number>`count(*)` })
		.from(notifications)
		.where(and(eq(notifications.userId, actor.id), isNull(notifications.readAt)));
	return Number(rows[0]?.count ?? 0);
}

export async function markNotificationRead(
	db: DbClient,
	actor: AuthActor | null,
	notificationId: string
): Promise<void> {
	const current = requireActor(actor);
	const rows = await db
		.select()
		.from(notifications)
		.where(and(eq(notifications.id, notificationId), eq(notifications.userId, current.id)))
		.limit(1);
	if (!rows[0]) throw new AppError('NOT_FOUND', '通知不存在', 404);
	if (!rows[0].readAt) {
		await db
			.update(notifications)
			.set({ readAt: new Date() })
			.where(and(eq(notifications.id, notificationId), eq(notifications.userId, current.id)));
	}
}

export async function markAllNotificationsRead(db: DbClient, actor: AuthActor | null): Promise<void> {
	const current = requireActor(actor);
	await db
		.update(notifications)
		.set({ readAt: new Date() })
		.where(and(eq(notifications.userId, current.id), isNull(notifications.readAt)));
}
