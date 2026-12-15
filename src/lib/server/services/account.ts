import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import { notifications, passkeyCredentials, userSessions, users } from '../db/schema';
import { requireActor, type AuthActor } from '../auth/policy';
import { AppError } from '../errors';
import { parseInput } from '../validators/common';
import { anonymizeAccountSchema, renamePasskeySchema } from '../validators/account';
import { recordAudit, type RequestContext } from './audit';

export interface PasskeyDto {
	id: string;
	nickname: string | null;
	deviceType: string | null;
	backedUp: boolean;
	transports: string[];
	createdAt: number;
	lastUsedAt: number | null;
}

function toSeconds(date: Date | null | undefined): number | null {
	return date ? Math.floor(date.getTime() / 1000) : null;
}

function parseTransports(raw: string | null): string[] {
	if (!raw) return [];
	try {
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : [];
	} catch {
		return [];
	}
}

export async function listPasskeys(db: DbClient, actor: AuthActor | null): Promise<PasskeyDto[]> {
	const current = requireActor(actor);
	const rows = await db
		.select()
		.from(passkeyCredentials)
		.where(and(eq(passkeyCredentials.userId, current.id), isNull(passkeyCredentials.revokedAt)))
		.orderBy(asc(passkeyCredentials.createdAt))
		.limit(50);
	return rows.map((row) => ({
		id: row.id,
		nickname: row.nickname,
		deviceType: row.deviceType,
		backedUp: row.backedUp,
		transports: parseTransports(row.transports),
		createdAt: toSeconds(row.createdAt) ?? 0,
		lastUsedAt: toSeconds(row.lastUsedAt)
	}));
}

export async function renamePasskey(
	db: DbClient,
	actor: AuthActor | null,
	passkeyId: string,
	input: unknown,
	context?: RequestContext,
	now: Date = new Date()
): Promise<void> {
	const current = requireActor(actor);
	const data = parseInput(renamePasskeySchema, input);
	const row = (
		await db
			.select()
			.from(passkeyCredentials)
			.where(and(eq(passkeyCredentials.id, passkeyId), eq(passkeyCredentials.userId, current.id)))
			.limit(1)
	)[0];
	if (!row || row.revokedAt) throw new AppError('NOT_FOUND', 'Passkey 不存在', 404);
	await db
		.update(passkeyCredentials)
		.set({ nickname: data.nickname, lastUsedAt: row.lastUsedAt })
		.where(eq(passkeyCredentials.id, passkeyId));
	await recordAudit(db, {
		actor: current,
		action: 'account.passkey_rename',
		targetType: 'user',
		targetId: current.id,
		after: { passkeyId, nickname: data.nickname },
		context
	});
	void now;
}

export async function revokePasskey(
	db: DbClient,
	actor: AuthActor | null,
	passkeyId: string,
	context?: RequestContext,
	currentSessionId?: string | null,
	now: Date = new Date()
): Promise<{ currentSessionRevoked: boolean }> {
	const current = requireActor(actor);
	const row = (
		await db
			.select()
			.from(passkeyCredentials)
			.where(and(eq(passkeyCredentials.id, passkeyId), eq(passkeyCredentials.userId, current.id)))
			.limit(1)
	)[0];
	if (!row || row.revokedAt) throw new AppError('NOT_FOUND', 'Passkey 不存在', 404);
	const countRows = await db
		.select({ count: sql<number>`count(*)` })
		.from(passkeyCredentials)
		.where(
			and(
				eq(passkeyCredentials.userId, current.id),
				isNull(passkeyCredentials.revokedAt)
			)
		);
	if (Number(countRows[0]?.count ?? 0) <= 1) {
		throw new AppError('LAST_PASSKEY', '至少需要保留一个可登录的 Passkey', 409);
	}
	let currentSessionRevoked = false;
	await db.transaction(async (txRaw) => {
		const tx = txRaw as unknown as DbClient;
		await tx
			.update(passkeyCredentials)
			.set({ revokedAt: now })
			.where(eq(passkeyCredentials.id, passkeyId));
		const sessions = await tx
			.select({ id: userSessions.id })
			.from(userSessions)
			.where(and(eq(userSessions.credentialId, passkeyId), isNull(userSessions.revokedAt)));
		await tx
			.update(userSessions)
			.set({ revokedAt: now })
			.where(and(eq(userSessions.credentialId, passkeyId), isNull(userSessions.revokedAt)));
		currentSessionRevoked = Boolean(currentSessionId && sessions.some((s) => s.id === currentSessionId));
		await recordAudit(tx, {
			actor: current,
			action: 'account.passkey_revoke',
			targetType: 'user',
			targetId: current.id,
			after: { passkeyId, revokedSessions: sessions.length },
			context
		});
	});
	return { currentSessionRevoked };
}

/**
 * 账户匿名化：清除身份信息、撤销凭据和会话、删除自己的通知，
 * 但保留事件/评论/证据和审计历史，不级联删除他人在讨论中的上下文。
 * 使用的外键策略（set null / restrict）全部保持原样，不物理删除用户行。
 */
export async function anonymizeAccount(
	db: DbClient,
	actor: AuthActor | null,
	input: unknown,
	context?: RequestContext,
	now: Date = new Date()
): Promise<void> {
	const current = requireActor(actor);
	const data = parseInput(anonymizeAccountSchema, input);
	if (data.handleConfirmation.trim().toLowerCase() !== current.handle.toLowerCase()) {
		throw new AppError('VALIDATION_ERROR', '账户确认不匹配，请输入当前用户名以确认注销', 400, {
			fieldErrors: { handleConfirmation: ['请输入当前用户名以确认注销'] }
		});
	}
	if (current.role === 'admin') {
		const countRows = await db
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
		if (Number(countRows[0]?.count ?? 0) <= 1) {
			throw new AppError('LAST_ADMIN', '不能注销最后一个管理员账户', 409);
		}
	}
	await db.transaction(async (txRaw) => {
		const tx = txRaw as unknown as DbClient;
		await tx
			.update(users)
			.set({
				handle: `deleted-${current.id.slice(0, 12)}`,
				displayName: '已注销用户',
				email: null,
				emailVerifiedAt: null,
				role: 'member',
				status: 'deleted',
				bio: null,
				avatarUrl: null,
				timezone: 'UTC',
				locale: 'zh-CN',
				suspendedUntil: null,
				suspensionReason: null,
				anonymizedAt: now,
				updatedAt: now,
				deletedAt: now
			})
			.where(eq(users.id, current.id));
		await tx
			.update(passkeyCredentials)
			.set({ revokedAt: now })
			.where(and(eq(passkeyCredentials.userId, current.id), isNull(passkeyCredentials.revokedAt)));
		await tx
			.update(userSessions)
			.set({ revokedAt: now })
			.where(and(eq(userSessions.userId, current.id), isNull(userSessions.revokedAt)));
		await tx.delete(notifications).where(eq(notifications.userId, current.id));
		await recordAudit(tx, {
			actor: current,
			action: 'account.anonymize',
			targetType: 'user',
			targetId: current.id,
			before: { status: 'active', role: current.role },
			after: { status: 'deleted', anonymized: true, anonymizedAt: Math.floor(now.getTime() / 1000) },
			context
		});
	});
}
