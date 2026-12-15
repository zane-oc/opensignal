import {
	and,
	eq,
	isNull
} from 'drizzle-orm';
import {
	generateAuthenticationOptions,
	generateRegistrationOptions,
	verifyAuthenticationResponse,
	verifyRegistrationResponse
} from '@simplewebauthn/server';
import type {
	AuthenticationResponseJSON,
	RegistrationResponseJSON
} from '@simplewebauthn/server';
import type { DbClient } from '../db/client';
import { newId } from '../db/id';
import { passkeyCredentials, userSessions, users } from '../db/schema';
import type { AuthActor } from '../auth/policy';
import { requireActor } from '../auth/policy';
import {
	CHALLENGE_TTL_SECONDS,
	SESSION_TTL_SECONDS,
	type WebAuthnConfig
} from '../config';
import { AppError } from '../errors';
import { randomToken, hashSessionToken } from '../security/crypto';
import { parseInput } from '../validators/common';
import {
	addPasskeyStartSchema,
	loginStartSchema,
	registerStartSchema
} from '../validators/auth';
import { recordAudit, type RequestContext } from './audit';
import { isUniqueError } from './categories';

export interface RegistrationPending {
	purpose: 'registration';
	challenge: string;
	userId: string;
	handle: string;
	displayName: string;
	exp: number;
}

export interface LoginPending {
	purpose: 'login';
	challenge: string;
	userId: string | null;
	handle: string | null;
	exp: number;
}

export interface AddPasskeyPending {
	purpose: 'add_passkey';
	challenge: string;
	userId: string;
	nickname: string | null;
	exp: number;
}

export type WebAuthnPending = RegistrationPending | LoginPending | AddPasskeyPending;

type UserRow = typeof users.$inferSelect;
type CredentialRow = typeof passkeyCredentials.$inferSelect;

function toSeconds(date: Date): number {
	return Math.floor(date.getTime() / 1000);
}

function toActor(row: UserRow): AuthActor {
	return {
		id: row.id,
		handle: row.handle,
		displayName: row.displayName,
		role: row.role,
		status: row.status,
		timezone: row.timezone,
		locale: row.locale,
		anonymizedAt: row.anonymizedAt
	};
}

function parseTransports(raw: string | null): string[] {
	if (!raw) return [];
	try {
		const parsed = JSON.parse(raw);
		return Array.isArray(parsed) ? parsed.filter((v) => typeof v === 'string') : [];
	} catch {
		return [];
	}
}

export async function createSession(
	db: DbClient,
	input: {
		userId: string;
		credentialId: string | null;
		ipHash?: string | null;
		userAgent?: string | null;
		now?: Date;
	}
): Promise<{ token: string; sessionId: string; expiresAt: Date }> {
	const now = input.now ?? new Date();
	const token = randomToken(32);
	const sessionId = newId();
	const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000);
	await db.insert(userSessions).values({
		id: sessionId,
		userId: input.userId,
		credentialId: input.credentialId,
		tokenHash: hashSessionToken(token),
		ipHash: input.ipHash ?? null,
		userAgent: input.userAgent ? input.userAgent.slice(0, 200) : null,
		createdAt: now,
		lastActiveAt: now,
		expiresAt
	});
	return { token, sessionId, expiresAt };
}

export async function validateSession(
	db: DbClient,
	token: string | undefined | null,
	now: Date = new Date()
): Promise<{
	actor: AuthActor;
	sessionId: string;
	credentialRecordId: string | null;
} | null> {
	if (!token) return null;
	const tokenHash = hashSessionToken(token);
	const rows = await db
		.select({ session: userSessions, user: users })
		.from(userSessions)
		.innerJoin(users, eq(userSessions.userId, users.id))
		.where(eq(userSessions.tokenHash, tokenHash))
		.limit(1);
	const row = rows[0];
	if (!row) return null;
	if (row.session.revokedAt) return null;
	if (row.session.expiresAt.getTime() <= now.getTime()) return null;
	if (row.user.status !== 'active' || row.user.anonymizedAt || row.user.deletedAt) return null;
	return {
		actor: toActor(row.user),
		sessionId: row.session.id,
		credentialRecordId: row.session.credentialId
	};
}

export async function revokeSession(
	db: DbClient,
	token: string | undefined | null,
	now: Date = new Date()
): Promise<void> {
	if (!token) return;
	await db
		.update(userSessions)
		.set({ revokedAt: now, lastActiveAt: now })
		.where(and(eq(userSessions.tokenHash, hashSessionToken(token)), isNull(userSessions.revokedAt)));
}

export async function beginRegistration(
	db: DbClient,
	input: unknown,
	cfg: WebAuthnConfig,
	now: Date = new Date()
): Promise<{ options: Awaited<ReturnType<typeof generateRegistrationOptions>>; pending: RegistrationPending }> {
	const data = parseInput(registerStartSchema, input);
	const existing = await db.select({ id: users.id }).from(users).where(eq(users.handle, data.handle)).limit(1);
	if (existing[0]) throw new AppError('HANDLE_TAKEN', '该用户名已被使用', 409);
	const userId = newId();
	const options = await generateRegistrationOptions({
		rpName: cfg.rpName,
		rpID: cfg.rpID,
		userName: data.handle,
		userDisplayName: data.displayName,
		userID: new TextEncoder().encode(userId),
		attestationType: 'none',
		excludeCredentials: [],
		authenticatorSelection: {
			residentKey: 'preferred',
			userVerification: 'required'
		},
		timeout: 60_000
	});
	return {
		options,
		pending: {
			purpose: 'registration',
			challenge: options.challenge,
			userId,
			handle: data.handle,
			displayName: data.displayName,
			exp: toSeconds(now) + CHALLENGE_TTL_SECONDS
		}
	};
}

export async function finishRegistration(
	db: DbClient,
	response: RegistrationResponseJSON,
	pending: RegistrationPending,
	cfg: WebAuthnConfig,
	meta: { ipHash?: string | null; userAgent?: string | null; context?: RequestContext },
	now: Date = new Date()
): Promise<{ actor: AuthActor; token: string; sessionId: string }> {
	if (pending.purpose !== 'registration' || pending.exp < toSeconds(now)) {
		throw new AppError('CHALLENGE_EXPIRED', '注册挑战已过期，请重新开始', 400);
	}
	let verification;
	try {
		verification = await verifyRegistrationResponse({
			response,
			expectedChallenge: pending.challenge,
			expectedOrigin: cfg.origin,
			expectedRPID: cfg.rpID,
			requireUserVerification: true
		});
	} catch {
		throw new AppError('PASSKEY_FAILED', 'Passkey 验证失败，请重试', 400);
	}
	if (!verification.verified || !verification.registrationInfo) {
		throw new AppError('PASSKEY_FAILED', 'Passkey 验证失败，请重试', 400);
	}
	const info = verification.registrationInfo;
	const nowDate = new Date(toSeconds(now) * 1000);
	const credentialRowId = newId();
	try {
		return await db.transaction(async (txRaw) => {
			const tx = txRaw as unknown as DbClient;
			await tx.insert(users).values({
				id: pending.userId,
				handle: pending.handle,
				displayName: pending.displayName,
				role: 'member',
				status: 'active',
				locale: 'zh-CN',
				timezone: 'UTC',
				lastLoginAt: nowDate,
				lastSeenAt: nowDate,
				createdAt: nowDate,
				updatedAt: nowDate
			});
			await tx.insert(passkeyCredentials).values({
				id: credentialRowId,
				userId: pending.userId,
				credentialId: info.credential.id,
				publicKey: Buffer.from(info.credential.publicKey),
				counter: info.credential.counter,
				transports: JSON.stringify(info.credential.transports ?? []),
				deviceType: info.credentialDeviceType,
				backedUp: info.credentialBackedUp,
				aaguid: info.aaguid,
				attestationType: info.fmt,
				nickname: '首个 Passkey',
				lastUsedAt: nowDate,
				createdAt: nowDate
			});
			const session = await createSession(tx, {
				userId: pending.userId,
				credentialId: credentialRowId,
				ipHash: meta.ipHash,
				userAgent: meta.userAgent,
				now: nowDate
			});
			await recordAudit(tx, {
				actor: {
					id: pending.userId,
					handle: pending.handle,
					displayName: pending.displayName,
					role: 'member',
					status: 'active',
					timezone: 'UTC',
					locale: 'zh-CN',
					anonymizedAt: null
				},
				action: 'auth.register',
				targetType: 'user',
				targetId: pending.userId,
				after: { role: 'member', credentialId: info.credential.id },
				context: meta.context
			});
			return {
				actor: {
					id: pending.userId,
					handle: pending.handle,
					displayName: pending.displayName,
					role: 'member',
					status: 'active',
					timezone: 'UTC',
					locale: 'zh-CN',
					anonymizedAt: null
				} satisfies AuthActor,
				token: session.token,
				sessionId: session.sessionId
			};
		});
	} catch (error) {
		if (isUniqueError(error)) {
			const message = error instanceof Error ? error.message : '';
			if (message.includes('credential_id')) {
				throw new AppError('CREDENTIAL_EXISTS', '该 Passkey 已注册，请直接登录', 409);
			}
			throw new AppError('HANDLE_TAKEN', '该用户名已被使用', 409);
		}
		throw error;
	}
}

export async function beginLogin(
	db: DbClient,
	input: unknown,
	cfg: WebAuthnConfig,
	now: Date = new Date()
): Promise<{ options: Awaited<ReturnType<typeof generateAuthenticationOptions>>; pending: LoginPending }> {
	const data = parseInput(loginStartSchema, input);
	let user: UserRow | null = null;
	let allowCredentials: { id: string; transports?: string[] }[] = [];
	if (data.handle) {
		user =
			(
				await db
					.select()
					.from(users)
					.where(and(eq(users.handle, data.handle), eq(users.status, 'active')))
					.limit(1)
			)[0] ?? null;
		if (user) {
			const creds = await db
				.select()
				.from(passkeyCredentials)
				.where(
					and(
						eq(passkeyCredentials.userId, user.id),
						isNull(passkeyCredentials.revokedAt)
					)
				);
			allowCredentials = creds.map((cred) => ({
				id: cred.credentialId,
				transports: parseTransports(cred.transports)
			}));
		}
	}
	const options = await generateAuthenticationOptions({
		rpID: cfg.rpID,
		allowCredentials: allowCredentials.length ? allowCredentials : undefined,
		userVerification: 'required',
		timeout: 60_000
	});
	return {
		options,
		pending: {
			purpose: 'login',
			challenge: options.challenge,
			userId: user?.id ?? null,
			handle: data.handle ?? null,
			exp: toSeconds(now) + CHALLENGE_TTL_SECONDS
		}
	};
}

export async function finishLogin(
	db: DbClient,
	response: AuthenticationResponseJSON,
	pending: LoginPending,
	cfg: WebAuthnConfig,
	meta: { ipHash?: string | null; userAgent?: string | null; context?: RequestContext },
	now: Date = new Date()
): Promise<{ actor: AuthActor; token: string; sessionId: string }> {
	if (pending.purpose !== 'login' || pending.exp < toSeconds(now)) {
		throw new AppError('CHALLENGE_EXPIRED', '登录挑战已过期，请重新开始', 400);
	}
	const credential = (
		await db
			.select()
			.from(passkeyCredentials)
			.where(eq(passkeyCredentials.credentialId, response.id))
			.limit(1)
	)[0];
	if (!credential || credential.revokedAt) {
		throw new AppError('PASSKEY_FAILED', 'Passkey 验证失败，请重试', 401);
	}
	if (pending.userId && credential.userId !== pending.userId) {
		throw new AppError('PASSKEY_FAILED', 'Passkey 验证失败，请重试', 401);
	}
	const user = (
		await db.select().from(users).where(eq(users.id, credential.userId)).limit(1)
	)[0];
	if (!user) throw new AppError('PASSKEY_FAILED', 'Passkey 验证失败，请重试', 401);
	let verification;
	try {
		verification = await verifyAuthenticationResponse({
			response,
			expectedChallenge: pending.challenge,
			expectedOrigin: cfg.origin,
			expectedRPID: cfg.rpID,
			credential: {
				id: credential.credentialId,
				publicKey: new Uint8Array(credential.publicKey),
				counter: credential.counter,
				transports: parseTransports(credential.transports)
			},
			requireUserVerification: true
		});
	} catch {
		throw new AppError('PASSKEY_FAILED', 'Passkey 验证失败，请重试', 401);
	}
	if (!verification.verified) {
		throw new AppError('PASSKEY_FAILED', 'Passkey 验证失败，请重试', 401);
	}
	if (user.status !== 'active' || user.anonymizedAt || user.deletedAt) {
		throw new AppError('ACCOUNT_DISABLED', '账户已被停用或注销', 403);
	}
	const info = verification.authenticationInfo;
	const nowDate = new Date(toSeconds(now) * 1000);
	return db.transaction(async (txRaw) => {
		const tx = txRaw as unknown as DbClient;
		await tx
			.update(passkeyCredentials)
			.set({
				counter: info.newCounter,
				lastUsedAt: nowDate,
				deviceType: info.credentialDeviceType,
				backedUp: info.credentialBackedUp
			})
			.where(eq(passkeyCredentials.id, credential.id));
		await tx
			.update(users)
			.set({ lastLoginAt: nowDate, lastSeenAt: nowDate, updatedAt: nowDate })
			.where(eq(users.id, user.id));
		const session = await createSession(tx, {
			userId: user.id,
			credentialId: credential.id,
			ipHash: meta.ipHash,
			userAgent: meta.userAgent,
			now: nowDate
		});
		await recordAudit(tx, {
			actor: toActor(user),
			action: 'auth.login',
			targetType: 'user',
			targetId: user.id,
			after: { credentialId: credential.credentialId },
			context: meta.context
		});
		return { actor: toActor(user), token: session.token, sessionId: session.sessionId };
	});
}

export async function beginAddPasskey(
	db: DbClient,
	actor: AuthActor | null,
	input: unknown,
	cfg: WebAuthnConfig,
	now: Date = new Date()
): Promise<{ options: Awaited<ReturnType<typeof generateRegistrationOptions>>; pending: AddPasskeyPending }> {
	const current = requireActor(actor);
	const data = parseInput(addPasskeyStartSchema, input);
	const creds = await db
		.select()
		.from(passkeyCredentials)
		.where(and(eq(passkeyCredentials.userId, current.id), isNull(passkeyCredentials.revokedAt)));
	const options = await generateRegistrationOptions({
		rpName: cfg.rpName,
		rpID: cfg.rpID,
		userName: current.handle,
		userDisplayName: current.displayName,
		userID: new TextEncoder().encode(current.id),
		attestationType: 'none',
		excludeCredentials: creds.map((cred) => ({
			id: cred.credentialId,
			transports: parseTransports(cred.transports)
		})),
		authenticatorSelection: {
			residentKey: 'preferred',
			userVerification: 'required'
		},
		timeout: 60_000
	});
	return {
		options,
		pending: {
			purpose: 'add_passkey',
			challenge: options.challenge,
			userId: current.id,
			nickname: data.nickname ?? null,
			exp: toSeconds(now) + CHALLENGE_TTL_SECONDS
		}
	};
}

export async function finishAddPasskey(
	db: DbClient,
	actor: AuthActor | null,
	response: RegistrationResponseJSON,
	pending: AddPasskeyPending,
	cfg: WebAuthnConfig,
	context?: RequestContext,
	now: Date = new Date()
): Promise<void> {
	const current = requireActor(actor);
	if (
		pending.purpose !== 'add_passkey' ||
		pending.userId !== current.id ||
		pending.exp < toSeconds(now)
	) {
		throw new AppError('CHALLENGE_EXPIRED', 'Passkey 添加挑战已过期，请重新开始', 400);
	}
	let verification;
	try {
		verification = await verifyRegistrationResponse({
			response,
			expectedChallenge: pending.challenge,
			expectedOrigin: cfg.origin,
			expectedRPID: cfg.rpID,
			requireUserVerification: true
		});
	} catch {
		throw new AppError('PASSKEY_FAILED', 'Passkey 验证失败，请重试', 400);
	}
	if (!verification.verified || !verification.registrationInfo) {
		throw new AppError('PASSKEY_FAILED', 'Passkey 验证失败，请重试', 400);
	}
	const info = verification.registrationInfo;
	const nowDate = new Date(toSeconds(now) * 1000);
	const existing = await db
		.select({ id: passkeyCredentials.id })
		.from(passkeyCredentials)
		.where(eq(passkeyCredentials.credentialId, info.credential.id))
		.limit(1);
	if (existing[0]) throw new AppError('CREDENTIAL_EXISTS', '该 Passkey 已注册过', 409);
	try {
		await db.transaction(async (txRaw) => {
			const tx = txRaw as unknown as DbClient;
			await tx.insert(passkeyCredentials).values({
				id: newId(),
				userId: current.id,
				credentialId: info.credential.id,
				publicKey: Buffer.from(info.credential.publicKey),
				counter: info.credential.counter,
				transports: JSON.stringify(info.credential.transports ?? []),
				deviceType: info.credentialDeviceType,
				backedUp: info.credentialBackedUp,
				aaguid: info.aaguid,
				attestationType: info.fmt,
				nickname: pending.nickname ?? '新增 Passkey',
				lastUsedAt: nowDate,
				createdAt: nowDate
			});
			await recordAudit(tx, {
				actor: current,
				action: 'account.passkey_add',
				targetType: 'user',
				targetId: current.id,
				after: { credentialId: info.credential.id },
				context
			});
		});
	} catch (error) {
		if (isUniqueError(error)) {
			throw new AppError('CREDENTIAL_EXISTS', '该 Passkey 已注册过', 409);
		}
		throw error;
	}
}

export async function getUserById(db: DbClient, userId: string): Promise<UserRow | null> {
	return (await db.select().from(users).where(eq(users.id, userId)).limit(1))[0] ?? null;
}
