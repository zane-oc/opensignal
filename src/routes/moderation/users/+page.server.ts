import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db } from '../../../lib/server/db';
import {
	banUser,
	changeUserRole,
	listUsersForAdmin,
	unbanUser,
	warnUser
} from '../../../lib/server/services/moderation';
import { AppError, isAppError } from '../../../lib/server/errors';
import { actionFailure, requestMeta } from '../../../lib/server/http';
import { enforceRateLimit } from '../../../lib/server/security/rate-limit';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) throw error(401, '请先使用 Passkey 登录');
	if (locals.user.role !== 'admin') throw error(403, '需要管理员权限');
	try {
		const result = await listUsersForAdmin(db, locals.user, Object.fromEntries(url.searchParams.entries()));
		return { users: result, filters: { q: url.searchParams.get('q') ?? '' }, adminId: locals.user.id };
	} catch (err) {
		if (isAppError(err)) throw error(err.status, err.message);
		throw err;
	}
};

function text(form: FormData, name: string): string {
	const value = form.get(name);
	return typeof value === 'string' ? value : '';
}

export const actions: Actions = {
	role: async ({ request, locals, getClientAddress }) => {
		if (!locals.user) return actionFailure(new AppError('UNAUTHENTICATED', '请先登录', 401), { intent: 'users' });
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			enforceRateLimit(`admin-users:${locals.user.id}`, 120, 10 * 60 * 1000);
			await changeUserRole(
				db,
				locals.user,
				text(form, 'userId'),
				{ role: text(form, 'role'), reason: text(form, 'reason') },
				meta.context
			);
			return { success: '用户角色已更新，变更已写入审核与审计记录', intent: 'users' };
		} catch (error) {
			return actionFailure(error, { intent: 'users' });
		}
	},
	ban: async ({ request, locals, getClientAddress }) => {
		if (!locals.user) return actionFailure(new AppError('UNAUTHENTICATED', '请先登录', 401), { intent: 'users' });
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			enforceRateLimit(`admin-users:${locals.user.id}`, 120, 10 * 60 * 1000);
			await banUser(
				db,
				locals.user,
				text(form, 'userId'),
				{ reason: text(form, 'reason'), internalNote: text(form, 'internalNote') },
				meta.context
			);
			return { success: '账户已封禁，会话已撤销并记录审核操作', intent: 'users' };
		} catch (error) {
			return actionFailure(error, { intent: 'users' });
		}
	},
	unban: async ({ request, locals, getClientAddress }) => {
		if (!locals.user) return actionFailure(new AppError('UNAUTHENTICATED', '请先登录', 401), { intent: 'users' });
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			enforceRateLimit(`admin-users:${locals.user.id}`, 120, 10 * 60 * 1000);
			await unbanUser(db, locals.user, text(form, 'userId'), '管理员解除封禁', meta.context);
			return { success: '账户已解除封禁', intent: 'users' };
		} catch (error) {
			return actionFailure(error, { intent: 'users' });
		}
	},
	warn: async ({ request, locals, getClientAddress }) => {
		if (!locals.user) return actionFailure(new AppError('UNAUTHENTICATED', '请先登录', 401), { intent: 'users' });
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			enforceRateLimit(`admin-users:${locals.user.id}`, 120, 10 * 60 * 1000);
			await warnUser(
				db,
				locals.user,
				text(form, 'userId'),
				{ reason: text(form, 'reason'), internalNote: text(form, 'internalNote') },
				meta.context
			);
			return { success: '警告已发送', intent: 'users' };
		} catch (error) {
			return actionFailure(error, { intent: 'users' });
		}
	}
};
