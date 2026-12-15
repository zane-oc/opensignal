import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import { newId } from '../db/id';
import {
	eventReports,
	eventUpdates,
	events,
	moderationActions,
	userSessions,
	users
} from '../db/schema';
import {
	publicAuthor,
	requireAdmin,
	requireModerator,
	type AuthActor
} from '../auth/policy';
import { AppError } from '../errors';
import { parseInput } from '../validators/common';
import {
	adminUserListQuerySchema,
	banSchema,
	eventEvidenceStatusSchema,
	eventStatusSchema,
	internalNoteSchema,
	roleChangeSchema,
	warningSchema
} from '../validators/report';
import { recordAudit, type RequestContext } from './audit';
import { createNotification, notifyEventSubscribers } from './notifications';
import { getEventDetail } from './events';

export interface AdminUserDto {
	id: string;
	handle: string;
	displayName: string;
	role: string;
	status: string;
	suspensionReason: string | null;
	suspendedUntil: number | null;
	anonymizedAt: number | null;
	createdAt: number;
	lastLoginAt: number | null;
}

function toSeconds(date: Date | null | undefined): number | null {
	return date ? Math.floor(date.getTime() / 1000) : null;
}

function adminUserDto(row: typeof users.$inferSelect): AdminUserDto {
	return {
		id: row.id,
		handle: row.handle,
		displayName: row.displayName,
		role: row.role,
		status: row.status,
		suspensionReason: row.suspensionReason,
		suspendedUntil: toSeconds(row.suspendedUntil),
		anonymizedAt: toSeconds(row.anonymizedAt),
		createdAt: toSeconds(row.createdAt) ?? 0,
		lastLoginAt: toSeconds(row.lastLoginAt)
	};
}

async function countActiveAdmins(db: DbClient): Promise<number> {
	const rows = await db
		.select({ count: sql<number>`count(*)` })
		.from(users)
		.where(
			and(
				eq(users.role, 'admin'),
				eq(users.status, 'active'),
				isNull(users.anonymizedAt),
				isNull(users.deletedAt)
			)
		);
	return Number(rows[0]?.count ?? 0);
}

export async function listUsersForAdmin(
	db: DbClient,
	actor: AuthActor | null,
	query: unknown = {}
): Promise<{
	items: AdminUserDto[];
	page: number;
	pageSize: number;
	total: number;
	totalPages: number;
}> {
	requireAdmin(actor);
	const parsed = parseInput(adminUserListQuerySchema, query);
	const where = parsed.q
		? sql`(${users.handle} LIKE ${`%${parsed.q}%`} OR ${users.displayName} LIKE ${`%${parsed.q}%`})`
		: undefined;
	const rows = await db
		.select()
		.from(users)
		.where(where)
		.orderBy(desc(users.createdAt))
		.limit(parsed.pageSize)
		.offset((parsed.page - 1) * parsed.pageSize);
	const countRows = await db.select({ count: sql<number>`count(*)` }).from(users).where(where);
	const total = Number(countRows[0]?.count ?? 0);
	return {
		items: rows.map(adminUserDto),
		page: parsed.page,
		pageSize: parsed.pageSize,
		total,
		totalPages: Math.max(1, Math.ceil(total / parsed.pageSize))
	};
}

export async function warnUser(
	db: DbClient,
	actor: AuthActor | null,
	userId: string,
	input: unknown,
	context?: RequestContext,
	now: Date = new Date()
): Promise<void> {
	const moderator = requireModerator(actor);
	const data = parseInput(warningSchema, input);
	const target = (await db.select().from(users).where(eq(users.id, userId)).limit(1))[0];
	if (!target || target.anonymizedAt || target.deletedAt) {
		throw new AppError('NOT_FOUND', '用户不存在', 404);
	}
	if (target.id === moderator.id) throw new AppError('FORBIDDEN', '不能警告自己', 403);
	await db.transaction(async (txRaw) => {
		const tx = txRaw as unknown as DbClient;
		await tx.insert(moderationActions).values({
			id: newId(),
			moderatorId: moderator.id,
			targetType: 'user',
			targetId: target.id,
			action: 'warn',
			reason: data.reason,
			internalNote: data.internalNote ?? null,
			createdAt: now
		});
		await recordAudit(tx, {
			actor: moderator,
			action: 'moderation.warn',
			targetType: 'user',
			targetId: target.id,
			after: { reason: data.reason },
			context
		});
		await createNotification(tx, {
			userId: target.id,
			type: 'moderation',
			actorId: moderator.id,
			targetType: 'user',
			targetId: target.id,
			title: '收到管理员警告',
			body: data.reason,
			payload: { warning: true },
			createdAt: now
		});
	});
}

/** 只有 admin 能封禁账号；moderator 调用会在权限层被拒绝。 */
export async function banUser(
	db: DbClient,
	actor: AuthActor | null,
	userId: string,
	input: unknown,
	context?: RequestContext,
	now: Date = new Date()
): Promise<void> {
	const admin = requireAdmin(actor);
	const data = parseInput(banSchema, input);
	const target = (await db.select().from(users).where(eq(users.id, userId)).limit(1))[0];
	if (!target || target.anonymizedAt || target.deletedAt) {
		throw new AppError('NOT_FOUND', '用户不存在', 404);
	}
	if (target.id === admin.id) throw new AppError('FORBIDDEN', '不能封禁自己的账户', 403);
	if (target.status === 'suspended') throw new AppError('NO_CHANGES', '该账户已被封禁', 409);
	if (target.role === 'admin' && (await countActiveAdmins(db)) <= 1) {
		throw new AppError('LAST_ADMIN', '不能封禁最后一个管理员', 409);
	}
	await db.transaction(async (txRaw) => {
		const tx = txRaw as unknown as DbClient;
		await tx
			.update(users)
			.set({
				status: 'suspended',
				suspensionReason: data.reason,
				suspendedUntil: null,
				updatedAt: now
			})
			.where(eq(users.id, target.id));
		await tx
			.update(userSessions)
			.set({ revokedAt: now })
			.where(and(eq(userSessions.userId, target.id), isNull(userSessions.revokedAt)));
		await tx.insert(moderationActions).values({
			id: newId(),
			moderatorId: admin.id,
			targetType: 'user',
			targetId: target.id,
			action: 'ban',
			reason: data.reason,
			internalNote: data.internalNote ?? null,
			createdAt: now
		});
		await recordAudit(tx, {
			actor: admin,
			action: 'user.ban',
			targetType: 'user',
			targetId: target.id,
			before: { status: target.status },
			after: { status: 'suspended', reason: data.reason },
			context
		});
		await createNotification(tx, {
			userId: target.id,
			type: 'moderation',
			actorId: admin.id,
			targetType: 'user',
			targetId: target.id,
			title: '账户已被封禁',
			body: data.reason,
			payload: { banned: true },
			createdAt: now
		});
	});
}

export async function unbanUser(
	db: DbClient,
	actor: AuthActor | null,
	userId: string,
	reason: string | null | undefined,
	context?: RequestContext,
	now: Date = new Date()
): Promise<void> {
	const admin = requireAdmin(actor);
	const target = (await db.select().from(users).where(eq(users.id, userId)).limit(1))[0];
	if (!target || target.anonymizedAt || target.deletedAt) {
		throw new AppError('NOT_FOUND', '用户不存在', 404);
	}
	if (target.status !== 'suspended') throw new AppError('NO_CHANGES', '该账户当前未被封禁', 409);
	await db.transaction(async (txRaw) => {
		const tx = txRaw as unknown as DbClient;
		await tx
			.update(users)
			.set({ status: 'active', suspensionReason: null, suspendedUntil: null, updatedAt: now })
			.where(eq(users.id, target.id));
		await tx.insert(moderationActions).values({
			id: newId(),
			moderatorId: admin.id,
			targetType: 'user',
			targetId: target.id,
			action: 'unban',
			reason: reason || '解除封禁',
			createdAt: now
		});
		await recordAudit(tx, {
			actor: admin,
			action: 'user.unban',
			targetType: 'user',
			targetId: target.id,
			before: { status: target.status },
			after: { status: 'active' },
			context
		});
		await createNotification(tx, {
			userId: target.id,
			type: 'moderation',
			actorId: admin.id,
			targetType: 'user',
			targetId: target.id,
			title: '账户已解除封禁',
			body: '你的账户已恢复正常使用。',
			createdAt: now
		});
	});
}

export async function changeUserRole(
	db: DbClient,
	actor: AuthActor | null,
	userId: string,
	input: unknown,
	context?: RequestContext,
	now: Date = new Date()
): Promise<void> {
	const admin = requireAdmin(actor);
	const data = parseInput(roleChangeSchema, input);
	const target = (await db.select().from(users).where(eq(users.id, userId)).limit(1))[0];
	if (!target || target.anonymizedAt || target.deletedAt) {
		throw new AppError('NOT_FOUND', '用户不存在', 404);
	}
	if (target.id === admin.id) throw new AppError('FORBIDDEN', '不能修改自己的角色', 403);
	if (target.role === data.role) throw new AppError('NO_CHANGES', '用户角色没有变化', 409);
	if (target.role === 'admin' && (await countActiveAdmins(db)) <= 1) {
		throw new AppError('LAST_ADMIN', '不能降级最后一个管理员', 409);
	}
	await db.transaction(async (txRaw) => {
		const tx = txRaw as unknown as DbClient;
		await tx.update(users).set({ role: data.role, updatedAt: now }).where(eq(users.id, target.id));
		await tx.insert(moderationActions).values({
			id: newId(),
			moderatorId: admin.id,
			targetType: 'user',
			targetId: target.id,
			action: 'role_change',
			reason: data.reason || `角色由 ${target.role} 变更为 ${data.role}`,
			createdAt: now
		});
		await recordAudit(tx, {
			actor: admin,
			action: 'user.role_change',
			targetType: 'user',
			targetId: target.id,
			before: { role: target.role },
			after: { role: data.role, reason: data.reason ?? null },
			context
		});
		await createNotification(tx, {
			userId: target.id,
			type: 'moderation',
			actorId: admin.id,
			targetType: 'user',
			targetId: target.id,
			title: '账户角色已更新',
			body: `你的账户角色已变更为 ${data.role}。`,
			payload: { role: data.role },
			createdAt: now
		});
	});
}

export async function addModerationNote(
	db: DbClient,
	actor: AuthActor | null,
	reportId: string,
	input: unknown,
	context?: RequestContext,
	now: Date = new Date()
): Promise<void> {
	const moderator = requireModerator(actor);
	const data = parseInput(internalNoteSchema, input);
	const report = (
		await db.select({ id: eventReports.id }).from(eventReports).where(eq(eventReports.id, reportId)).limit(1)
	)[0];
	if (!report) throw new AppError('NOT_FOUND', '举报不存在', 404);
	await db.transaction(async (txRaw) => {
		const tx = txRaw as unknown as DbClient;
		await tx.insert(moderationActions).values({
			id: newId(),
			moderatorId: moderator.id,
			targetType: 'report',
			targetId: reportId,
			action: 'note',
			internalNote: data.note,
			reportId,
			createdAt: now
		});
		await recordAudit(tx, {
			actor: moderator,
			action: 'moderation.note',
			targetType: 'report',
			targetId: reportId,
			after: { hasInternalNote: true },
			context
		});
	});
}

export async function setEventStatus(
	db: DbClient,
	actor: AuthActor | null,
	eventId: string,
	input: unknown,
	context?: RequestContext,
	now: Date = new Date()
): Promise<ReturnType<typeof getEventDetail>> {
	const moderator = requireModerator(actor);
	const data = parseInput(eventStatusSchema, input);
	const event = (await db.select().from(events).where(eq(events.id, eventId)).limit(1))[0];
	if (!event || event.deletedAt) throw new AppError('NOT_FOUND', '事件不存在', 404);
	if (event.status === data.status) throw new AppError('NO_CHANGES', '事件状态没有变化', 409);
	if (data.status === 'published' && event.expiresAt && event.expiresAt.getTime() <= now.getTime()) {
		throw new AppError('EVENT_EXPIRED', '事件已过期，不能重新公开', 409);
	}
	await db.transaction(async (txRaw) => {
		const tx = txRaw as unknown as DbClient;
		await tx
			.update(events)
			.set({ status: data.status, updatedAt: now, lastActivityAt: now })
			.where(eq(events.id, eventId));
		await tx.insert(eventUpdates).values({
			id: newId(),
			eventId,
			authorId: moderator.id,
			updateType: 'moderation_action',
			title: '管理员调整事件状态',
			body: data.reason,
			prevStatus: event.status,
			newStatus: data.status,
			isPinned: false,
			createdAt: now,
			updatedAt: now
		});
		await tx.insert(moderationActions).values({
			id: newId(),
			moderatorId: moderator.id,
			targetType: 'event',
			targetId: eventId,
			action: 'set_event_status',
			reason: data.reason,
			internalNote: data.internalNote ?? null,
			createdAt: now
		});
		await recordAudit(tx, {
			actor: moderator,
			action: 'event.status_change',
			targetType: 'event',
			targetId: eventId,
			before: { status: event.status },
			after: { status: data.status, reason: data.reason },
			context
		});
		if (event.authorId && event.authorId !== moderator.id) {
			await createNotification(tx, {
				userId: event.authorId,
				type: 'event_status',
				actorId: moderator.id,
				targetType: 'event',
				targetId: eventId,
				title: '事件状态已更新',
				body: `事件《${event.title}》状态由 ${event.status} 更新为 ${data.status}。原因：${data.reason}`,
				payload: { eventId, status: data.status },
				createdAt: now
			});
		}
		await notifyEventSubscribers(tx, {
			eventId,
			actorId: moderator.id,
			title: '事件状态更新',
			body: `事件《${event.title}》状态已由 ${event.status} 更新为 ${data.status}。`,
			excludeUserIds: event.authorId ? [event.authorId] : []
		});
	});
	return getEventDetail(db, actor, eventId, now);
}

export async function setEventEvidenceStatus(
	db: DbClient,
	actor: AuthActor | null,
	eventId: string,
	input: unknown,
	context?: RequestContext,
	now: Date = new Date()
): Promise<ReturnType<typeof getEventDetail>> {
	const moderator = requireModerator(actor);
	const data = parseInput(eventEvidenceStatusSchema, input);
	const event = (await db.select().from(events).where(eq(events.id, eventId)).limit(1))[0];
	if (!event || event.deletedAt) throw new AppError('NOT_FOUND', '事件不存在', 404);
	if (event.evidenceStatus === data.evidenceStatus) {
		throw new AppError('NO_CHANGES', '事件证据核实状态没有变化', 409);
	}
	await db.transaction(async (txRaw) => {
		const tx = txRaw as unknown as DbClient;
		await tx
			.update(events)
			.set({ evidenceStatus: data.evidenceStatus, updatedAt: now, lastActivityAt: now })
			.where(eq(events.id, eventId));
		await tx.insert(eventUpdates).values({
			id: newId(),
			eventId,
			authorId: moderator.id,
			updateType: 'verification_result',
			title: '事件证据核实状态更新',
			body: data.note,
			prevEvidenceStatus: event.evidenceStatus,
			newEvidenceStatus: data.evidenceStatus,
			isPinned: false,
			createdAt: now,
			updatedAt: now
		});
		await tx.insert(moderationActions).values({
			id: newId(),
			moderatorId: moderator.id,
			targetType: 'event',
			targetId: eventId,
			action: 'set_evidence_status',
			reason: data.note,
			internalNote: data.internalNote ?? null,
			createdAt: now
		});
		await recordAudit(tx, {
			actor: moderator,
			action: 'event.evidence_status_change',
			targetType: 'event',
			targetId: eventId,
			before: { evidenceStatus: event.evidenceStatus },
			after: { evidenceStatus: data.evidenceStatus, note: data.note },
			context
		});
		if (event.authorId && event.authorId !== moderator.id) {
			await createNotification(tx, {
				userId: event.authorId,
				type: 'event_status',
				actorId: moderator.id,
				targetType: 'event',
				targetId: eventId,
				title: '事件证据核实状态更新',
				body: `事件《${event.title}》证据核实状态由 ${event.evidenceStatus} 更新为 ${data.evidenceStatus}。说明：${data.note}`,
				payload: { eventId, evidenceStatus: data.evidenceStatus },
				createdAt: now
			});
		}
		await notifyEventSubscribers(tx, {
			eventId,
			actorId: moderator.id,
			title: '事件证据核实状态更新',
			body: `事件《${event.title}》证据核实状态已更新为 ${data.evidenceStatus}。`,
			excludeUserIds: event.authorId ? [event.authorId] : []
		});
	});
	return getEventDetail(db, actor, eventId, now);
}

export { publicAuthor };
