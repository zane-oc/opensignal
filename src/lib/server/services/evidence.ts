import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { DbClient } from '../db/client';
import { newId } from '../db/id';
import {
	eventEvidence,
	eventUpdates,
	events,
	users,
	type EventEvidenceRow
} from '../db/schema';
import {
	isStaff,
	publicAuthor,
	requireActor,
	requireModerator,
	type AuthActor,
	type PublicAuthor
} from '../auth/policy';
import { AppError } from '../errors';
import { evidenceMetaSchema, evidenceStatusUpdateSchema } from '../validators/evidence';
import { parseInput } from '../validators/common';
import { recordAudit, type RequestContext } from './audit';
import { createNotification } from './notifications';
import { applyLocationPrivacy } from './events';
import { prepareUploadFile, newStorageKey, type StorageAdapter } from '../files/storage';
import { moderationActions } from '../db/schema';
import { EVIDENCE_STATUS_LABELS } from '../../labels';

const verifierUsers = alias(users, 'verifier');

export interface EvidenceDto {
	id: string;
	eventId: string;
	evidenceType: string;
	sourceKind: string | null;
	title: string | null;
	description: string | null;
	sourceUrl: string | null;
	fileUrl: string | null;
	mimeType: string | null;
	byteSize: number | null;
	width: number | null;
	height: number | null;
	capturedAt: number | null;
	capturedLatitude: number | null;
	capturedLongitude: number | null;
	verificationStatus: string;
	submittedBy: PublicAuthor | null;
	verifiedBy: PublicAuthor | null;
	verifiedAt: number | null;
	verificationNote: string | null;
	createdAt: number;
	updatedAt: number;
}

type EvidenceRow = EventEvidenceRow;
type UserRow = typeof users.$inferSelect;

function toSeconds(date: Date | null | undefined): number | null {
	return date ? Math.floor(date.getTime() / 1000) : null;
}

function evidenceDto(
	row: EvidenceRow,
	eventSensitive: boolean,
	submitter: UserRow | null,
	verifier: UserRow | null
): EvidenceDto {
	const coords =
		row.capturedLatitude !== null && row.capturedLongitude !== null
			? applyLocationPrivacy(row.capturedLatitude, row.capturedLongitude, eventSensitive)
			: null;
	return {
		id: row.id,
		eventId: row.eventId,
		evidenceType: row.evidenceType,
		sourceKind: row.sourceKind,
		title: row.title,
		description: row.description,
		sourceUrl: row.sourceUrl,
		fileUrl: row.storageKey ? `/api/files/${row.storageKey}` : null,
		mimeType: row.mimeType,
		byteSize: row.byteSize,
		width: row.width,
		height: row.height,
		capturedAt: toSeconds(row.capturedAt),
		capturedLatitude: coords?.latitude ?? null,
		capturedLongitude: coords?.longitude ?? null,
		verificationStatus: row.verificationStatus,
		submittedBy: publicAuthor(submitter),
		verifiedBy: publicAuthor(verifier),
		verifiedAt: toSeconds(row.verifiedAt),
		verificationNote: row.verificationNote,
		createdAt: toSeconds(row.createdAt) ?? 0,
		updatedAt: toSeconds(row.updatedAt) ?? 0
	};
}

function evidenceLabel(type: string): string {
	switch (type) {
		case 'photo':
			return '图片';
		case 'video':
			return '视频';
		case 'document':
			return '文件';
		case 'link':
			return '链接';
		case 'testimony':
			return '文字说明';
		case 'screenshot':
			return '截图';
		default:
			return '证据';
	}
}

async function ensureEventAcceptsEvidence(
	db: DbClient,
	eventId: string,
	now: Date
): Promise<typeof events.$inferSelect> {
	const rows = await db.select().from(events).where(eq(events.id, eventId)).limit(1);
	const event = rows[0];
	if (!event || event.deletedAt) throw new AppError('NOT_FOUND', '事件不存在', 404);
	if (event.status !== 'published' || (event.expiresAt && event.expiresAt.getTime() <= now.getTime())) {
		throw new AppError('EVENT_NOT_OPEN', '事件已过期或被隐藏，暂不能提交证据', 409);
	}
	if (event.isLocked) throw new AppError('EVENT_LOCKED', '事件已锁定，暂不能提交证据', 409);
	return event;
}

async function notifyNewEvidence(
	tx: DbClient,
	event: typeof events.$inferSelect,
	actor: AuthActor,
	evidenceType: string,
	now: Date
): Promise<void> {
	if (!event.authorId || event.authorId === actor.id) return;
	await createNotification(tx, {
		userId: event.authorId,
		type: 'event_update',
		actorId: actor.id,
		targetType: 'event',
		targetId: event.id,
		title: '事件新增证据',
		body: `${actor.displayName} 为《${event.title}》提交了${evidenceLabel(evidenceType)}证据。`,
		payload: { eventId: event.id },
		createdAt: now
	});
}

async function insertEvidenceRecord(
	db: DbClient,
	actor: AuthActor,
	event: typeof events.$inferSelect,
	values: Omit<typeof eventEvidence.$inferInsert, 'id' | 'eventId' | 'submittedBy' | 'verificationStatus'>,
	context: RequestContext | undefined,
	now: Date
): Promise<EvidenceDto> {
	const evidenceId = newId();
	await db.transaction(async (txRaw) => {
		const tx = txRaw as unknown as DbClient;
		await tx.insert(eventEvidence).values({
			...values,
			id: evidenceId,
			eventId: event.id,
			submittedBy: actor.id,
			verificationStatus: 'unverified',
			createdAt: now,
			updatedAt: now
		});
		await tx
			.update(events)
			.set({
				evidenceCount: sql`${events.evidenceCount} + 1`,
				lastActivityAt: now,
				updatedAt: now
			})
			.where(eq(events.id, event.id));
		await tx.insert(eventUpdates).values({
			id: newId(),
			eventId: event.id,
			authorId: actor.id,
			updateType: 'evidence_added',
			title: '补充证据',
			body: `${actor.displayName} 提交了${evidenceLabel(values.evidenceType)}证据。`,
			isPinned: false,
			createdAt: now,
			updatedAt: now
		});
		await recordAudit(tx, {
			actor,
			action: 'evidence.create',
			targetType: 'evidence',
			targetId: evidenceId,
			after: {
				eventId: event.id,
				evidenceType: values.evidenceType,
				sourceKind: values.sourceKind ?? null,
				mimeType: values.mimeType ?? null,
				byteSize: values.byteSize ?? null,
				title: values.title ?? null,
				hasFile: Boolean(values.storageKey)
			},
			context
		});
		await notifyNewEvidence(tx, event, actor, values.evidenceType, now);
	});
	const row = (
		await db
			.select({ evidence: eventEvidence, submitter: users })
			.from(eventEvidence)
			.leftJoin(users, eq(eventEvidence.submittedBy, users.id))
			.where(eq(eventEvidence.id, evidenceId))
			.limit(1)
	)[0];
	return evidenceDto(row.evidence, event.isSensitive, row.submitter, null);
}

export async function createEvidence(
	db: DbClient,
	actor: AuthActor | null,
	eventId: string,
	input: unknown,
	context?: RequestContext,
	now: Date = new Date()
): Promise<EvidenceDto> {
	const current = requireActor(actor);
	const data = parseInput(evidenceMetaSchema, input);
	const event = await ensureEventAcceptsEvidence(db, eventId, now);
	let evidenceType = data.evidenceType;
	if (!evidenceType) {
		if (data.sourceUrl) evidenceType = 'link';
		else if (data.description) evidenceType = 'testimony';
	}
	if (!evidenceType || !['link', 'testimony', 'other'].includes(evidenceType)) {
		throw new AppError('VALIDATION_ERROR', '请选择链接、文字说明或其他证据类型，或上传文件', 400, {
			fieldErrors: { evidenceType: ['文字证据类型只能是链接、文字说明或其他'] }
		});
	}
	if (evidenceType === 'link' && !data.sourceUrl) {
		throw new AppError('VALIDATION_ERROR', '链接证据必须填写公开来源链接', 400, {
			fieldErrors: { sourceUrl: ['请填写 http/https 链接'] }
		});
	}
	if (!data.sourceUrl && !data.description) {
		throw new AppError('VALIDATION_ERROR', '请填写证据说明或公开来源链接', 400, {
			fieldErrors: { description: ['文字说明与链接至少填写一项'] }
		});
	}
	if (
		(data.capturedLatitude === undefined) !== (data.capturedLongitude === undefined)
	) {
		throw new AppError('VALIDATION_ERROR', '证据位置必须同时提供纬度和经度', 400);
	}
	const coords =
		data.capturedLatitude !== undefined && data.capturedLongitude !== undefined
			? applyLocationPrivacy(data.capturedLatitude, data.capturedLongitude, event.isSensitive)
			: null;
	return insertEvidenceRecord(
		db,
		current,
		event,
		{
			evidenceType,
			sourceKind: data.sourceKind ?? null,
			title: data.title ?? null,
			description: data.description ?? null,
			sourceUrl: data.sourceUrl ?? null,
			storageKey: null,
			mimeType: null,
			byteSize: null,
			checksumSha256: null,
			width: null,
			height: null,
			capturedAt: data.capturedAt ? new Date(data.capturedAt * 1000) : null,
			capturedLatitude: coords?.latitude ?? null,
			capturedLongitude: coords?.longitude ?? null,
			deletedAt: null
		},
		context,
		now
	);
}

export async function submitEvidenceFile(
	db: DbClient,
	actor: AuthActor | null,
	eventId: string,
	input: unknown,
	fileBytes: Uint8Array,
	storage: StorageAdapter,
	context?: RequestContext,
	now: Date = new Date()
): Promise<EvidenceDto> {
	const current = requireActor(actor);
	const data = parseInput(evidenceMetaSchema, input);
	const file = prepareUploadFile(fileBytes);
	if (data.evidenceType) {
		const compatible =
			data.evidenceType === file.evidenceType ||
			(file.kind === 'image' && data.evidenceType === 'screenshot');
		if (!compatible) {
			throw new AppError('VALIDATION_ERROR', '所选证据类型与上传文件的真实类型不一致', 400, {
				fieldErrors: { evidenceType: ['请选择与文件匹配的证据类型'] }
			});
		}
	}
	const event = await ensureEventAcceptsEvidence(db, eventId, now);
	const evidenceType =
		data.evidenceType === 'screenshot' ? 'screenshot' : file.evidenceType;
	const coords =
		data.capturedLatitude !== undefined && data.capturedLongitude !== undefined
			? applyLocationPrivacy(data.capturedLatitude, data.capturedLongitude, event.isSensitive)
			: null;
	const storageKey = newStorageKey();
	await storage.put(storageKey, file.data);
	try {
		return await insertEvidenceRecord(
			db,
			current,
			event,
			{
				evidenceType,
				sourceKind: data.sourceKind ?? null,
				title: data.title ?? null,
				description: data.description ?? null,
				sourceUrl: data.sourceUrl ?? null,
				storageKey,
				mimeType: file.mimeType,
				byteSize: file.byteSize,
				checksumSha256: file.checksumSha256,
				width: file.width,
				height: file.height,
				capturedAt: data.capturedAt ? new Date(data.capturedAt * 1000) : null,
				capturedLatitude: coords?.latitude ?? null,
				capturedLongitude: coords?.longitude ?? null,
				deletedAt: null
			},
			context,
			now
		);
	} catch (error) {
		await storage.delete(storageKey).catch(() => undefined);
		throw error;
	}
}

export async function listEvidence(
	db: DbClient,
	eventId: string,
	eventSensitive = false
): Promise<EvidenceDto[]> {
	const rows = await db
		.select({ evidence: eventEvidence, submitter: users, verifier: verifierUsers })
		.from(eventEvidence)
		.leftJoin(users, eq(eventEvidence.submittedBy, users.id))
		.leftJoin(verifierUsers, eq(eventEvidence.verifiedBy, verifierUsers.id))
		.where(and(eq(eventEvidence.eventId, eventId), isNull(eventEvidence.deletedAt)))
		.orderBy(asc(eventEvidence.createdAt), asc(eventEvidence.id))
		.limit(200);
	return rows.map((row) => evidenceDto(row.evidence, eventSensitive, row.submitter, row.verifier));
}

export async function getEvidenceDetail(
	db: DbClient,
	actor: AuthActor | null,
	evidenceId: string
): Promise<{ evidence: EvidenceDto; eventId: string }> {
	const row = (
		await db
			.select({ evidence: eventEvidence, event: events, submitter: users, verifier: verifierUsers })
			.from(eventEvidence)
			.innerJoin(events, eq(eventEvidence.eventId, events.id))
			.leftJoin(users, eq(eventEvidence.submittedBy, users.id))
			.leftJoin(verifierUsers, eq(eventEvidence.verifiedBy, verifierUsers.id))
			.where(eq(eventEvidence.id, evidenceId))
			.limit(1)
	)[0];
	if (!row || row.evidence.deletedAt) throw new AppError('NOT_FOUND', '证据不存在', 404);
	const allowed =
		isStaff(actor) ||
		actor?.id === row.event.authorId ||
		row.event.status === 'published' ||
		row.event.status === 'expired';
	if (!allowed) throw new AppError('NOT_FOUND', '证据不存在', 404);
	return {
		evidence: evidenceDto(row.evidence, row.event.isSensitive, row.submitter, row.verifier),
		eventId: row.event.id
	};
}

export async function getEvidenceFileAccess(
	db: DbClient,
	actor: AuthActor | null,
	storageKey: string
): Promise<{
	storageKey: string;
	mimeType: string;
	byteSize: number;
	eventId: string;
	evidenceId: string;
	title: string | null;
}> {
	const row = (
		await db
			.select({ evidence: eventEvidence, event: events })
			.from(eventEvidence)
			.innerJoin(events, eq(eventEvidence.eventId, events.id))
			.where(eq(eventEvidence.storageKey, storageKey))
			.limit(1)
	)[0];
	if (!row || row.evidence.deletedAt || !row.evidence.mimeType) {
		throw new AppError('NOT_FOUND', '文件不存在', 404);
	}
	const event = row.event;
	const publicVisible =
		!event.deletedAt && (event.status === 'published' || event.status === 'expired');
	const allowed = publicVisible || isStaff(actor) || actor?.id === event.authorId;
	if (!allowed) throw new AppError('NOT_FOUND', '文件不存在', 404);
	return {
		storageKey: row.evidence.storageKey!,
		mimeType: row.evidence.mimeType,
		byteSize: row.evidence.byteSize ?? 0,
		eventId: event.id,
		evidenceId: row.evidence.id,
		title: row.evidence.title
	};
}

export async function updateEvidenceStatus(
	db: DbClient,
	actor: AuthActor | null,
	evidenceId: string,
	input: unknown,
	context?: RequestContext,
	now: Date = new Date()
): Promise<EvidenceDto> {
	const moderator = requireModerator(actor);
	const data = parseInput(evidenceStatusUpdateSchema, input);
	const row = (
		await db
			.select({ evidence: eventEvidence, event: events })
			.from(eventEvidence)
			.innerJoin(events, eq(eventEvidence.eventId, events.id))
			.where(eq(eventEvidence.id, evidenceId))
			.limit(1)
	)[0];
	if (!row || row.evidence.deletedAt) throw new AppError('NOT_FOUND', '证据不存在', 404);
	if (row.evidence.verificationStatus === data.status) {
		throw new AppError('NO_CHANGES', '证据核实状态没有变化', 400);
	}
	const previous = row.evidence.verificationStatus;
	await db.transaction(async (txRaw) => {
		const tx = txRaw as unknown as DbClient;
		await tx
			.update(eventEvidence)
			.set({
				verificationStatus: data.status,
				verifiedBy: moderator.id,
				verifiedAt: now,
				verificationNote: data.note,
				updatedAt: now
			})
			.where(eq(eventEvidence.id, evidenceId));
		await tx.insert(moderationActions).values({
			id: newId(),
			moderatorId: moderator.id,
			targetType: 'evidence',
			targetId: evidenceId,
			action: 'set_evidence_status',
			reason: data.note,
			internalNote: data.internalNote ?? null,
			createdAt: now
		});
		await tx.insert(eventUpdates).values({
			id: newId(),
			eventId: row.event.id,
			authorId: moderator.id,
			updateType: 'verification_result',
			title: '证据核实结果更新',
			body: `一条证据的核实状态由 ${previous} 更新为 ${data.status}。核实说明：${data.note}`,
			isPinned: false,
			createdAt: now,
			updatedAt: now
		});
		await tx
			.update(events)
			.set({ updatedAt: now, lastActivityAt: now })
			.where(eq(events.id, row.event.id));
		await recordAudit(tx, {
			actor: moderator,
			action: 'evidence.status_change',
			targetType: 'evidence',
			targetId: evidenceId,
			before: { verificationStatus: previous },
			after: { verificationStatus: data.status, verificationNote: data.note },
			context
		});
		const recipients = new Set<string>();
		if (row.evidence.submittedBy && row.evidence.submittedBy !== moderator.id) {
			recipients.add(row.evidence.submittedBy);
		}
		if (row.event.authorId && row.event.authorId !== moderator.id) {
			recipients.add(row.event.authorId);
		}
		for (const userId of recipients) {
			await createNotification(tx, {
				userId,
				type: 'evidence_verified',
				actorId: moderator.id,
				targetType: 'evidence',
				targetId: evidenceId,
				title: '证据核实状态更新',
				body: `证据核实状态：${EVIDENCE_STATUS_LABELS[previous] ?? previous} → ${EVIDENCE_STATUS_LABELS[data.status] ?? data.status}。说明：${data.note}`,
				payload: { eventId: row.event.id, evidenceId, status: data.status },
				createdAt: now
			});
		}
	});
	const updated = await getEvidenceDetail(db, actor, evidenceId);
	return updated.evidence;
}
