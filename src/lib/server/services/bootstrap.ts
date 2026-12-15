import { eq } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import { auditLogs, USER_ROLES, users } from '../db/schema';
import { newId } from '../db/id';
import { AppError } from '../errors';

/**
 * 运维引导：通过服务器 Shell 为已注册账户授予初始角色。
 * Web 端的管理角色变更必须由管理员在 /moderation/users 完成。
 */
export async function setUserRoleByHandle(
	db: DbClient,
	handleInput: string,
	roleInput: string
): Promise<{ changed: boolean; handle: string; from: string | null; to: string }> {
	const handle = handleInput.trim().toLowerCase();
	if (!handle) throw new AppError('VALIDATION_ERROR', '缺少用户名', 400);
	if (!USER_ROLES.includes(roleInput as (typeof USER_ROLES)[number])) {
		throw new AppError('VALIDATION_ERROR', '角色只能是 member、moderator 或 admin', 400);
	}
	const role = roleInput as (typeof USER_ROLES)[number];
	const user = (await db.select().from(users).where(eq(users.handle, handle)).limit(1))[0];
	if (!user) {
		throw new AppError('NOT_FOUND', `未找到用户 @${handle}，请先通过 /register 使用 Passkey 注册`, 404);
	}
	if (user.anonymizedAt || user.deletedAt) {
		throw new AppError('FORBIDDEN', `用户 @${handle} 已注销/匿名化，不能授予角色`, 403);
	}
	if (user.role === role) return { changed: false, handle, from: user.role, to: role };
	const now = new Date();
	await db.transaction(async (txRaw) => {
		const tx = txRaw as unknown as DbClient;
		await tx.update(users).set({ role, updatedAt: now }).where(eq(users.id, user.id));
		await tx.insert(auditLogs).values({
			id: newId(),
			actorId: null,
			actorRole: null,
			action: 'user.role_bootstrap',
			targetType: 'user',
			targetId: user.id,
			beforeJson: JSON.stringify({ role: user.role }),
			afterJson: JSON.stringify({ role, via: 'scripts/role.ts' }),
			createdAt: now
		});
	});
	return { changed: true, handle, from: user.role, to: role };
}
