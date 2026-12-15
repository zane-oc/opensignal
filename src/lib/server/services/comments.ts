import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import { newId } from '../db/id';
import { eventComments, events, moderationActions, users } from '../db/schema';
import {
	isStaff,
	publicAuthor,
	requireActor,
	type AuthActor,
	type PublicAuthor
} from '../auth/policy';
import { AppError } from '../errors';
import { parseInput } from '../validators/common';
import { commentListQuerySchema, createCommentSchema } from '../validators/comment';
import { recordAudit, type RequestContext } from './audit';
import { createNotification } from './notifications';
import { getEventDetail } from './events';

export interface CommentDto {
	id: string;
	eventId: string;
	parentId: string | null;
	depth: number;
	body: string | null;
	status: string;
	author: PublicAuthor | null;
	authorId: string | null;
	createdAt: number;
	updatedAt: number;
	deletedAt: number | null;
	children: CommentDto[];
}

type CommentRow = typeof eventComments.$inferSelect;
type UserRow = typeof users.$inferSelect;

function toSeconds(date: Date | null | undefined): number | null {
	return date ? Math.floor(date.getTime() / 1000) : null;
}

function commentDto(row: CommentRow, author: UserRow | null, children: CommentDto[] = []): CommentDto {
	const anonymized = Boolean(author?.anonymizedAt);
	return {
		id: row.id,
		eventId: row.eventId,
		parentId: row.parentId,
		depth: row.depth,
		body: row.status === 'visible' ? row.body : null,
		status: row.status,
		author: publicAuthor(author),
		authorId: anonymized ? null : row.authorId,
		createdAt: toSeconds(row.createdAt) ?? 0,
		updatedAt: toSeconds(row.updatedAt) ?? 0,
		deletedAt: toSeconds(row.deletedAt),
		children
	};
}

async function selectCommentWithAuthor(
	db: DbClient,
	commentId: string
): Promise<{ comment: CommentRow; author: UserRow | null }> {
	const row = (
		await db
			.select({ comment: eventComments, author: users })
			.from(eventComments)
			.leftJoin(users, eq(eventComments.authorId, users.id))
			.where(eq(eventComments.id, commentId))
			.limit(1)
	)[0];
	if (!row) throw new AppError('NOT_FOUND', '评论不存在', 404);
	return { comment: row.comment, author: row.author };
}

async function ensureEventOpenForComments(
	db: DbClient,
	eventId: string,
	now: Date
): Promise<typeof events.$inferSelect> {
	const rows = await db.select().from(events).where(eq(events.id, eventId)).limit(1);
	const event = rows[0];
	if (!event || event.deletedAt) throw new AppError('NOT_FOUND', '事件不存在', 404);
	if (event.status !== 'published' || (event.expiresAt && event.expiresAt.getTime() <= now.getTime())) {
		throw new AppError('EVENT_NOT_OPEN', '事件已过期或被隐藏，暂不能评论', 409);
	}
	if (event.isLocked) throw new AppError('EVENT_LOCKED', '事件评论已锁定', 409);
	return event;
}

export async function createComment(
	db: DbClient,
	actor: AuthActor | null,
	eventId: string,
	input: unknown,
	context?: RequestContext,
	now: Date = new Date()
): Promise<CommentDto> {
	const current = requireActor(actor);
	const data = parseInput(createCommentSchema, input);
	const event = await ensureEventOpenForComments(db, eventId, now);

	let parent: CommentRow | null = null;
	if (data.parentId) {
		const rows = await db
			.select()
			.from(eventComments)
			.where(eq(eventComments.id, data.parentId))
			.limit(1);
		parent = rows[0] ?? null;
		if (!parent) {
			throw new AppError('INVALID_PARENT', '要回复的评论不存在', 400);
		}
		if (parent.eventId !== eventId) {
			throw new AppError('CROSS_EVENT_REPLY', '不能跨事件回复评论', 400);
		}
		if (parent.status !== 'visible') {
			throw new AppError('PARENT_UNAVAILABLE', '该评论已删除或隐藏，不能回复', 409);
		}
	}
	const depth = parent ? parent.depth + 1 : 0;
	if (depth > 2) {
		throw new AppError('MAX_COMMENT_DEPTH', '评论最多支持 3 层', 400);
	}
	const commentId = newId();
	await db.transaction(async (txRaw) => {
		const tx = txRaw as unknown as DbClient;
		await tx.insert(eventComments).values({
			id: commentId,
			eventId,
			authorId: current.id,
			parentId: parent?.id ?? null,
			depth,
			body: data.body,
			status: 'visible',
			createdAt: now,
			updatedAt: now
		});
		await tx
			.update(events)
			.set({
				commentCount: sql`${events.commentCount} + 1`,
				lastActivityAt: now,
				updatedAt: now
			})
			.where(eq(events.id, eventId));
		await recordAudit(tx, {
			actor: current,
			action: 'comment.create',
			targetType: 'comment',
			targetId: commentId,
			after: { eventId, parentId: parent?.id ?? null, depth },
			context
		});
		const snippet = data.body.length > 80 ? `${data.body.slice(0, 80)}…` : data.body;
		if (parent) {
			if (parent.authorId && parent.authorId !== current.id) {
				await createNotification(tx, {
					userId: parent.authorId,
					type: 'comment_reply',
					actorId: current.id,
					targetType: 'comment',
					targetId: commentId,
					title: '收到新回复',
					body: `${current.displayName} 回复了你在《${event.title}》下的评论：${snippet}`,
					payload: { eventId, commentId, parentId: parent.id },
					createdAt: now
				});
			} else if (parent.authorId && parent.authorId === current.id) {
				// 回复自己的评论不通知
			} else if (event.authorId && event.authorId !== current.id) {
				await createNotification(tx, {
					userId: event.authorId,
					type: 'comment',
					actorId: current.id,
					targetType: 'event',
					targetId: eventId,
					title: '你的事件收到新评论',
					body: `${current.displayName} 在《${event.title}》下发表了评论：${snippet}`,
					payload: { eventId, commentId },
					createdAt: now
				});
			}
		} else if (event.authorId && event.authorId !== current.id) {
			await createNotification(tx, {
				userId: event.authorId,
				type: 'comment',
				actorId: current.id,
				targetType: 'event',
				targetId: eventId,
				title: '你的事件收到新评论',
				body: `${current.displayName} 在《${event.title}》下发表了评论：${snippet}`,
				payload: { eventId, commentId },
				createdAt: now
			});
		}
	});
	const selected = await selectCommentWithAuthor(db, commentId);
	return commentDto(selected.comment, selected.author);
}

export async function listComments(
	db: DbClient,
	eventId: string,
	query: unknown = {},
	actor: AuthActor | null = null,
	now: Date = new Date()
): Promise<{
	roots: CommentDto[];
	page: number;
	pageSize: number;
	total: number;
	totalPages: number;
}> {
	const { page, pageSize } = parseInput(commentListQuerySchema, query);
	// 复用事件可见性规则，避免隐藏事件通过评论接口泄露
	await getEventDetail(db, actor, eventId, now);
	const rootWhere = and(eq(eventComments.eventId, eventId), isNull(eventComments.parentId))!;
	const roots = await db
		.select({ comment: eventComments, author: users })
		.from(eventComments)
		.leftJoin(users, eq(eventComments.authorId, users.id))
		.where(rootWhere)
		.orderBy(asc(eventComments.createdAt), asc(eventComments.id))
		.limit(pageSize)
		.offset((page - 1) * pageSize);
	const countRows = await db.select({ count: sql<number>`count(*)` }).from(eventComments).where(rootWhere);
	const total = Number(countRows[0]?.count ?? 0);
	if (roots.length === 0) {
		return { roots: [], page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
	}
	const rowsByParent = new Map<string, { comment: CommentRow; author: UserRow | null }[]>();
	let parentIds = roots.map((row) => row.comment.id);
	for (let level = 1; level <= 2 && parentIds.length > 0; level += 1) {
		const children = await db
			.select({ comment: eventComments, author: users })
			.from(eventComments)
			.leftJoin(users, eq(eventComments.authorId, users.id))
			.where(
				and(
					eq(eventComments.eventId, eventId),
					eq(eventComments.depth, level),
					inArray(eventComments.parentId, parentIds)
				)
			)
			.orderBy(asc(eventComments.createdAt), asc(eventComments.id))
			.limit(500);
		const nextIds: string[] = [];
		for (const child of children) {
			if (!child.comment.parentId) continue;
			const list = rowsByParent.get(child.comment.parentId) ?? [];
			list.push(child);
			rowsByParent.set(child.comment.parentId, list);
			nextIds.push(child.comment.id);
		}
		parentIds = nextIds;
	}
	const build = (row: { comment: CommentRow; author: UserRow | null }): CommentDto => {
		const children = (rowsByParent.get(row.comment.id) ?? []).map(build);
		return commentDto(row.comment, row.author, children);
	};
	return {
		roots: roots.map(build),
		page,
		pageSize,
		total,
		totalPages: Math.max(1, Math.ceil(total / pageSize))
	};
}

export async function deleteComment(
	db: DbClient,
	actor: AuthActor | null,
	commentId: string,
	context?: RequestContext,
	now: Date = new Date()
): Promise<void> {
	const current = requireActor(actor);
	const { comment } = await selectCommentWithAuthor(db, commentId);
	if (comment.status === 'deleted') throw new AppError('NOT_FOUND', '评论已删除', 404);
	const own = comment.authorId === current.id;
	if (!own && !isStaff(current)) {
		throw new AppError('FORBIDDEN', '只能删除自己的评论', 403);
	}
	if (comment.status === 'hidden' && own) {
		// 作者可以把自己的隐藏评论标记为删除，保留占位
	}
	await db.transaction(async (txRaw) => {
		const tx = txRaw as unknown as DbClient;
		await tx
			.update(eventComments)
			.set({ status: 'deleted', deletedAt: now, updatedAt: now })
			.where(eq(eventComments.id, commentId));
		if (!own) {
			await tx.insert(moderationActions).values({
				id: newId(),
				moderatorId: current.id,
				targetType: 'comment',
				targetId: commentId,
				action: 'delete',
				reason: '审核删除评论',
				createdAt: now
			});
		}
		await recordAudit(tx, {
			actor: current,
			action: own ? 'comment.delete' : 'moderation.comment_delete',
			targetType: 'comment',
			targetId: commentId,
			before: { status: comment.status },
			after: { status: 'deleted' },
			context
		});
	});
}
