import type { USER_ROLES, USER_STATUSES } from '../db/schema';
import { AppError } from '../errors';

export type UserRole = (typeof USER_ROLES)[number];
export type UserStatus = (typeof USER_STATUSES)[number];

export interface AuthActor {
	id: string;
	handle: string;
	displayName: string;
	role: UserRole;
	status: UserStatus;
	timezone: string;
	locale: string;
	anonymizedAt: Date | null;
}

export function isActorUsable(actor: AuthActor | null | undefined): actor is AuthActor {
	return Boolean(actor && actor.status === 'active' && !actor.anonymizedAt);
}

export function requireActor(actor: AuthActor | null | undefined): AuthActor {
	if (!actor) throw new AppError('UNAUTHENTICATED', '请先使用 Passkey 登录', 401);
	if (!isActorUsable(actor)) {
		throw new AppError('ACCOUNT_DISABLED', '账户已被停用或注销', 403);
	}
	return actor;
}

export function isStaff(actor: AuthActor | null | undefined): boolean {
	return isActorUsable(actor) && (actor.role === 'moderator' || actor.role === 'admin');
}

export function isAdmin(actor: AuthActor | null | undefined): boolean {
	return isActorUsable(actor) && actor.role === 'admin';
}

export function requireModerator(actor: AuthActor | null | undefined): AuthActor {
	const current = requireActor(actor);
	if (current.role !== 'moderator' && current.role !== 'admin') {
		throw new AppError('FORBIDDEN', '需要审核权限', 403);
	}
	return current;
}

export function requireAdmin(actor: AuthActor | null | undefined): AuthActor {
	const current = requireActor(actor);
	if (current.role !== 'admin') throw new AppError('FORBIDDEN', '需要管理员权限', 403);
	return current;
}

export interface PublicAuthor {
	displayName: string;
	handle: string | null;
	anonymized: boolean;
}

export function publicAuthor(
	user: {
		handle?: string | null;
		displayName?: string | null;
		anonymizedAt?: Date | null;
	} | null | undefined
): PublicAuthor | null {
	if (!user) return null;
	if (user.anonymizedAt) return { displayName: '已注销用户', handle: null, anonymized: true };
	return {
		displayName: user.displayName || '用户',
		handle: user.handle || null,
		anonymized: false
	};
}
