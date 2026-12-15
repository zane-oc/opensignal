import { and, desc, eq, sql } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import { newId } from '../db/id';
import {
	eventComments,
	eventEvidence,
	eventReports,
	eventUpdates,
	events,
	moderationActions,
	users
} from '../db/schema';
import { getEventDetail } from './events';
import {
	publicAuthor,
	requireActor,
	requireModerator,
	type AuthActor,
	type PublicAuthor
} from '../auth/policy';
import { AppError } from '../errors';
import { parseInput } from '../validators/common';
import { createReportSchema, handleReportSchema, reportListQuerySchema } from '../validators/report';
import { recordAudit, type RequestContext } from './audit';
import { createNotification } from './notifications';
import { isUniqueError } from './categories';

export interface ReportDto {
	id: string;
	reporter: PublicAuthor | null;
	targetType: string;
	targetId: string;
	eventId: string | null;
	eventTitle: string | null;
	reason: string;
	details: string | null;
	status: string;
	handledBy: PublicAuthor | null;
	handledAt: number | null;
	resolutionNote: string | null;
	createdAt: number;
	updatedAt: number;
}

type ReportRow = typeof eventReports.$inferSelect;
type UserRow = typeof users.$inferSelect;

function toSeconds(date: Date | null | undefined): number | null {
	return date ? Math.floor(date.getTime() / 1000) : null;
}

function reportDto(
	row: ReportRow,
	reporter: UserRow | null,
	handler: UserRow | null,
	eventTitle: string | null
): ReportDto {
	return {
		id: row.id,
		reporter: publicAuthor(reporter),
		targetType: row.targetType,
		targetId: row.targetId,
		eventId: row.eventId,
		eventTitle,
		reason: row.reason,
		details: row.details,
		status: row.status,
		handledBy: publicAuthor(handler),
		handledAt: toSeconds(row.handledAt),
		resolutionNote: row.resolutionNote,
		createdAt: toSeconds(row.createdAt) ?? 0,
		updatedAt: toSeconds(row.updatedAt) ?? 0
	};
}

export async function createReport(
	db: DbClient,
	actor: AuthActor | null,
	input: unknown,
	context?: RequestContext,
	now: Date = new Date()
): Promise<{ id: string; eventId: string }> {
	const current = requireActor(actor);
	const data = parseInput(createReportSchema, input);
	let eventId: string;
	if (data.targetType === 'event') {
		const event = await getEventDetail(db, current, data.targetId, now);
		eventId = event.id;
	} else if (data.targetType === 'comment') {
		const comment = (
			await db.select().from(eventComments).where(eq(eventComments.id, data.targetId)).limit(1)
		)[0];
		if (!comment || comment.status === 'deleted') throw new AppError('NOT_FOUND', '举报目标不存在', 404);
		await getEventDetail(db, current, comment.eventId, now);
		eventId = comment.eventId;
	} else {
		const evidence = (
			await db.select().from(eventEvidence).where(eq(eventEvidence.id, data.targetId)).limit(1)
		)[0];
		if (!evidence || evidence.deletedAt) throw new AppError('NOT_FOUND', '举报目标不存在', 404);
		await getEventDetail(db, current, evidence.eventId, now);
		eventId = evidence.eventId;
	}
	const existing = await db
		.select({ id: eventReports.id })
		.from(eventReports)
		.where(
			and(
				eq(eventReports.reporterId, current.id),
				eq(eventReports.targetType, data.targetType),
				eq(eventReports.targetId, data.targetId)
			)
		)
		.limit(1);
	if (existing[0]) throw new AppError('DUPLICATE_REPORT', '你已经举报过该内容', 409);
	const reportId = newId();
	try {
		await db.transaction(async (txRaw) => {
			const tx = txRaw as unknown as DbClient;
			await tx.insert(eventReports).values({
				id: reportId,
				reporterId: current.id,
				targetType: data.targetType,
				targetId: data.targetId,
				eventId,
				reason: data.reason,
				details: data.details ?? null,
				status: 'open',
				createdAt: now,
				updatedAt: now
			});
			await recordAudit(tx, {
				actor: current,
				action: 'report.create',
				targetType: 'report',
				targetId: reportId,
				after: {
					reportTargetType: data.targetType,
					reportTargetId: data.targetId,
					reason: data.reason,
					eventId
				},
				context
			});
		});
	} catch (error) {
		if (isUniqueError(error)) {
			throw new AppError('DUPLICATE_REPORT', '你已经举报过该内容', 409);
		}
		throw error;
	}
	return { id: reportId, eventId };
}

export async function listReportsForModeration(
	db: DbClient,
	actor: AuthActor | null,
	query: unknown = {}
): Promise<{
	items: ReportDto[];
	page: number;
	pageSize: number;
	total: number;
	totalPages: number;
}> {
	requireModerator(actor);
	const parsed = parseInput(reportListQuerySchema, query);
	const conditions = [];
	if (parsed.status) conditions.push(eq(eventReports.status, parsed.status));
	if (parsed.targetType) conditions.push(eq(eventReports.targetType, parsed.targetType));
	const where = conditions.length ? and(...conditions) : undefined;
	const rows = await db
		.select({
			report: eventReports,
			reporter: users,
			event: { id: events.id, title: events.title }
		})
		.from(eventReports)
		.leftJoin(users, eq(eventReports.reporterId, users.id))
		.leftJoin(events, eq(eventReports.eventId, events.id))
		.where(where)
		.orderBy(desc(eventReports.createdAt))
		.limit(parsed.pageSize)
		.offset((parsed.page - 1) * parsed.pageSize);
	const countRows = await db
		.select({ count: sql<number>`count(*)` })
		.from(eventReports)
		.where(where);
	const total = Number(countRows[0]?.count ?? 0);
	const handlerIds = Array.from(new Set(rows.map((r) => r.report.handledBy).filter((x): x is string => Boolean(x))));
	const handlers = new Map<string, UserRow>();
	for (const id of handlerIds) {
		const user = (await db.select().from(users).where(eq(users.id, id)).limit(1))[0];
		if (user) handlers.set(id, user);
	}
	return {
		items: rows.map((row) =>
			reportDto(
				row.report,
				row.reporter,
				row.report.handledBy ? handlers.get(row.report.handledBy) ?? null : null,
				row.event?.title ?? null
			)
		),
		page: parsed.page,
		pageSize: parsed.pageSize,
		total,
		totalPages: Math.max(1, Math.ceil(total / parsed.pageSize))
	};
}

export async function listOwnReportsForTargets(
	db: DbClient,
	actor: AuthActor | null,
	eventId: string
): Promise<ReportDto[]> {
	if (!actor) return [];
	const rows = await db
		.select({ report: eventReports, reporter: users, event: { id: events.id, title: events.title } })
		.from(eventReports)
		.leftJoin(users, eq(eventReports.reporterId, users.id))
		.leftJoin(events, eq(eventReports.eventId, events.id))
		.where(and(eq(eventReports.reporterId, actor.id), eq(eventReports.eventId, eventId)))
		.orderBy(desc(eventReports.createdAt))
		.limit(100);
	return rows.map((row) => reportDto(row.report, row.reporter, null, row.event?.title ?? null));
}

export async function listReportsForEventForStaff(
	db: DbClient,
	actor: AuthActor | null,
	eventId: string
): Promise<ReportDto[]> {
	requireModerator(actor);
	const rows = await db
		.select({
			report: eventReports,
			reporter: users,
			event: { id: events.id, title: events.title }
		})
		.from(eventReports)
		.leftJoin(users, eq(eventReports.reporterId, users.id))
		.leftJoin(events, eq(eventReports.eventId, events.id))
		.where(eq(eventReports.eventId, eventId))
		.orderBy(desc(eventReports.createdAt))
		.limit(200);
	const handlerIds = Array.from(
		new Set(rows.map((r) => r.report.handledBy).filter((x): x is string => Boolean(x)))
	);
	const handlers = new Map<string, UserRow>();
	for (const id of handlerIds) {
		const user = (await db.select().from(users).where(eq(users.id, id)).limit(1))[0];
		if (user) handlers.set(id, user);
	}
	return rows.map((row) =>
		reportDto(
			row.report,
			row.reporter,
			row.report.handledBy ? handlers.get(row.report.handledBy) ?? null : null,
			row.event?.title ?? null
		)
	);
}

export interface ModerationReportDetail extends ReportDto {
	targetPreview: {
		type: string;
		id: string;
		eventId: string | null;
		title: string | null;
		excerpt: string | null;
		status: string | null;
		authorId: string | null;
		author: PublicAuthor | null;
		sourceUrl: string | null;
		fileUrl: string | null;
	};
	actions: {
		id: string;
		moderator: PublicAuthor | null;
		targetType: string;
		targetId: string;
		action: string;
		reason: string | null;
		internalNote: string | null;
		createdAt: number;
	}[];
}

export async function getReportDetailForModeration(
	db: DbClient,
	actor: AuthActor | null,
	reportId: string
): Promise<ModerationReportDetail> {
	requireModerator(actor);
	const row = (
		await db
			.select({
				report: eventReports,
				reporter: users,
				event: { id: events.id, title: events.title }
			})
			.from(eventReports)
			.leftJoin(users, eq(eventReports.reporterId, users.id))
			.leftJoin(events, eq(eventReports.eventId, events.id))
			.where(eq(eventReports.id, reportId))
			.limit(1)
	)[0];
	if (!row) throw new AppError('NOT_FOUND', '举报不存在', 404);
	let handler: UserRow | null = null;
	if (row.report.handledBy) {
		handler =
			(await db.select().from(users).where(eq(users.id, row.report.handledBy)).limit(1))[0] ?? null;
	}
	const targetPreview: ModerationReportDetail['targetPreview'] = {
		type: row.report.targetType,
		id: row.report.targetId,
		eventId: row.report.eventId,
		title: null,
		excerpt: null,
		status: null,
		authorId: null,
		author: null,
		sourceUrl: null,
		fileUrl: null
	};
	if (row.report.targetType === 'event') {
		const target = (
			await db
				.select({ event: events, author: users })
				.from(events)
				.leftJoin(users, eq(events.authorId, users.id))
				.where(eq(events.id, row.report.targetId))
				.limit(1)
		)[0];
		if (target) {
			targetPreview.title = target.event.title;
			targetPreview.excerpt = target.event.summary || target.event.body?.slice(0, 300) || null;
			targetPreview.status = target.event.status;
			targetPreview.authorId = target.event.authorId;
			targetPreview.author = publicAuthor(target.author);
		}
	} else if (row.report.targetType === 'comment') {
		const target = (
			await db
				.select({ comment: eventComments, author: users })
				.from(eventComments)
				.leftJoin(users, eq(eventComments.authorId, users.id))
				.where(eq(eventComments.id, row.report.targetId))
				.limit(1)
		)[0];
		if (target) {
			targetPreview.title = '评论';
			targetPreview.excerpt = target.comment.status === 'visible' ? target.comment.body : '（评论已删除或隐藏）';
			targetPreview.status = target.comment.status;
			targetPreview.authorId = target.comment.authorId;
			targetPreview.author = publicAuthor(target.author);
			targetPreview.eventId = target.comment.eventId;
		}
	} else if (row.report.targetType === 'evidence') {
		const target = (
			await db
				.select({ evidence: eventEvidence, submitter: users })
				.from(eventEvidence)
				.leftJoin(users, eq(eventEvidence.submittedBy, users.id))
				.where(eq(eventEvidence.id, row.report.targetId))
				.limit(1)
		)[0];
		if (target) {
			targetPreview.title = target.evidence.title || '证据';
			targetPreview.excerpt =
				[target.evidence.description, target.evidence.sourceUrl].filter(Boolean).join(' · ') || null;
			targetPreview.status = target.evidence.deletedAt
				? 'deleted'
				: target.evidence.verificationStatus;
			targetPreview.authorId = target.evidence.submittedBy;
			targetPreview.author = publicAuthor(target.submitter);
			targetPreview.sourceUrl = target.evidence.sourceUrl;
			targetPreview.fileUrl = target.evidence.storageKey
				? `/api/files/${target.evidence.storageKey}`
				: null;
			targetPreview.eventId = target.evidence.eventId;
		}
	}
	const actionRows = await db
		.select({ action: moderationActions, moderator: users })
		.from(moderationActions)
		.leftJoin(users, eq(moderationActions.moderatorId, users.id))
		.where(
			and(eq(moderationActions.targetType, 'report'), eq(moderationActions.targetId, reportId))
		)
		.orderBy(desc(moderationActions.createdAt))
		.limit(200);
	return {
		...reportDto(row.report, row.reporter, handler, row.event?.title ?? null),
		targetPreview,
		actions: actionRows.map((item) => ({
			id: item.action.id,
			moderator: publicAuthor(item.moderator),
			targetType: item.action.targetType,
			targetId: item.action.targetId,
			action: item.action.action,
			reason: item.action.reason,
			internalNote: item.action.internalNote,
			createdAt: toSeconds(item.action.createdAt) ?? 0
		}))
	};
}

export async function handleReport(
	db: DbClient,
	actor: AuthActor | null,
	reportId: string,
	input: unknown,
	context?: RequestContext,
	now: Date = new Date()
): Promise<ModerationReportDetail> {
	const moderator = requireModerator(actor);
	const data = parseInput(handleReportSchema, input);
	const report = (
		await db.select().from(eventReports).where(eq(eventReports.id, reportId)).limit(1)
	)[0];
	if (!report) throw new AppError('NOT_FOUND', '举报不存在', 404);
	if (report.status === 'resolved' || report.status === 'rejected') {
		throw new AppError('REPORT_ALREADY_HANDLED', '该举报已经处理完成', 409);
	}
	const newStatus = data.decision === 'resolve' ? 'resolved' : 'rejected';
	const action = data.decision === 'resolve' ? 'resolve_report' : 'dismiss_report';
	await db.transaction(async (txRaw) => {
		const tx = txRaw as unknown as DbClient;
		let hiddenEventTitle: string | null = null;
		let hiddenEventAuthor: string | null = null;
		if (data.hideContent) {
			if (report.targetType === 'event') {
				const target = (
					await tx.select().from(events).where(eq(events.id, report.targetId)).limit(1)
				)[0];
				if (target) {
					const prevStatus = target.status;
					await tx
						.update(events)
						.set({ status: 'hidden', updatedAt: now, lastActivityAt: now })
						.where(eq(events.id, target.id));
					await tx.insert(eventUpdates).values({
						id: newId(),
						eventId: target.id,
						authorId: moderator.id,
						updateType: 'moderation_action',
						title: '事件已被审核隐藏',
						body: `处理举报：${data.resolutionNote}`,
						prevStatus,
						newStatus: 'hidden',
						isPinned: false,
						createdAt: now,
						updatedAt: now
					});
					await tx.insert(moderationActions).values({
						id: newId(),
						moderatorId: moderator.id,
						targetType: 'event',
						targetId: target.id,
						action: 'hide',
						reason: data.resolutionNote,
						internalNote: data.internalNote ?? null,
						reportId,
						createdAt: now
					});
					await recordAudit(tx, {
						actor: moderator,
						action: 'moderation.hide',
						targetType: 'event',
						targetId: target.id,
						before: { status: prevStatus },
						after: { status: 'hidden', reportId },
						context
					});
					hiddenEventTitle = target.title;
					hiddenEventAuthor = target.authorId;
				}
			} else if (report.targetType === 'comment') {
				const target = (
					await tx.select().from(eventComments).where(eq(eventComments.id, report.targetId)).limit(1)
				)[0];
				if (target && target.status === 'visible') {
					await tx
						.update(eventComments)
						.set({ status: 'hidden', updatedAt: now })
						.where(eq(eventComments.id, target.id));
					await tx.insert(moderationActions).values({
						id: newId(),
						moderatorId: moderator.id,
						targetType: 'comment',
						targetId: target.id,
						action: 'hide',
						reason: data.resolutionNote,
						internalNote: data.internalNote ?? null,
						reportId,
						createdAt: now
					});
					await recordAudit(tx, {
						actor: moderator,
						action: 'moderation.hide',
						targetType: 'comment',
						targetId: target.id,
						before: { status: target.status },
						after: { status: 'hidden', reportId },
						context
					});
				}
			} else if (report.targetType === 'evidence') {
				const target = (
					await tx.select().from(eventEvidence).where(eq(eventEvidence.id, report.targetId)).limit(1)
				)[0];
				if (target && !target.deletedAt) {
					await tx
						.update(eventEvidence)
						.set({ deletedAt: now, updatedAt: now })
						.where(eq(eventEvidence.id, target.id));
					await tx.insert(moderationActions).values({
						id: newId(),
						moderatorId: moderator.id,
						targetType: 'evidence',
						targetId: target.id,
						action: 'hide',
						reason: data.resolutionNote,
						internalNote: data.internalNote ?? null,
						reportId,
						createdAt: now
					});
					await recordAudit(tx, {
						actor: moderator,
						action: 'moderation.hide',
						targetType: 'evidence',
						targetId: target.id,
						before: { deletedAt: null },
						after: { deletedAt: Math.floor(now.getTime() / 1000), reportId },
						context
					});
				}
			} else if (report.targetType === 'update') {
				const target = (
					await tx.select().from(eventUpdates).where(eq(eventUpdates.id, report.targetId)).limit(1)
				)[0];
				if (target && !target.deletedAt) {
					await tx
						.update(eventUpdates)
						.set({ deletedAt: now, updatedAt: now })
						.where(eq(eventUpdates.id, target.id));
					await tx.insert(moderationActions).values({
						id: newId(),
						moderatorId: moderator.id,
						targetType: 'update',
						targetId: target.id,
						action: 'hide',
						reason: data.resolutionNote,
						internalNote: data.internalNote ?? null,
						reportId,
						createdAt: now
					});
				}
			}
		}
		await tx
			.update(eventReports)
			.set({
				status: newStatus,
				handledBy: moderator.id,
				handledAt: now,
				resolutionNote: data.resolutionNote,
				updatedAt: now
			})
			.where(eq(eventReports.id, reportId));
		await tx.insert(moderationActions).values({
			id: newId(),
			moderatorId: moderator.id,
			targetType: 'report',
			targetId: reportId,
			action,
			reason: data.resolutionNote,
			internalNote: data.internalNote ?? null,
			reportId,
			createdAt: now
		});
		await recordAudit(tx, {
			actor: moderator,
			action: data.decision === 'resolve' ? 'report.resolve' : 'report.reject',
			targetType: 'report',
			targetId: reportId,
			before: { status: report.status },
			after: { status: newStatus, hideContent: data.hideContent },
			context
		});
		if (report.reporterId !== moderator.id) {
			await createNotification(tx, {
				userId: report.reporterId,
				type: 'report_resolved',
				actorId: moderator.id,
				targetType: 'report',
				targetId: reportId,
				title: data.decision === 'resolve' ? '你的举报已处理' : '你的举报已驳回',
				body: data.resolutionNote,
				payload: { reportId, status: newStatus, eventId: report.eventId },
				createdAt: now
			});
		}
		if (hiddenEventAuthor && hiddenEventAuthor !== moderator.id) {
			await createNotification(tx, {
				userId: hiddenEventAuthor,
				type: 'event_status',
				actorId: moderator.id,
				targetType: 'event',
				targetId: report.targetId,
				title: '事件状态已更新',
				body: `事件《${hiddenEventTitle ?? ''}》已被审核隐藏。原因：${data.resolutionNote}`,
				payload: { eventId: report.targetId, status: 'hidden' },
				createdAt: now
			});
		}
	});
	return getReportDetailForModeration(db, actor, reportId);
}
