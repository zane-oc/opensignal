import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db } from '../../../lib/server/db';
import {
	createCategory,
	listCategories,
	updateCategory
} from '../../../lib/server/services/categories';
import { AppError, isAppError } from '../../../lib/server/errors';
import { actionFailure, requestMeta } from '../../../lib/server/http';
import { enforceRateLimit } from '../../../lib/server/security/rate-limit';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) throw error(401, '请先使用 Passkey 登录');
	if (locals.user.role !== 'admin') throw error(403, '需要管理员权限');
	try {
		return { categories: await listCategories(db, { includeInactive: true }) };
	} catch (err) {
		if (isAppError(err)) throw error(err.status, err.message);
		throw err;
	}
};

function text(form: FormData, name: string): string {
	const value = form.get(name);
	return typeof value === 'string' ? value : '';
}

function categoryInput(form: FormData) {
	return {
		slug: text(form, 'slug'),
		nameZh: text(form, 'nameZh'),
		nameEn: text(form, 'nameEn'),
		description: text(form, 'description'),
		icon: text(form, 'icon'),
		color: text(form, 'color'),
		sortOrder: text(form, 'sortOrder') || '0',
		isActive: form.get('isActive') === 'on'
	};
}

export const actions: Actions = {
	create: async ({ request, locals, getClientAddress }) => {
		if (!locals.user) return actionFailure(new AppError('UNAUTHENTICATED', '请先登录', 401), { intent: 'category' });
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			enforceRateLimit(`admin-categories:${locals.user.id}`, 120, 10 * 60 * 1000);
			await createCategory(db, locals.user, categoryInput(form), meta.context);
			return { success: '分类已创建，操作已写入审核与审计记录', intent: 'category' };
		} catch (err) {
			return actionFailure(err, { intent: 'category' });
		}
	},
	update: async ({ request, locals, getClientAddress }) => {
		if (!locals.user) return actionFailure(new AppError('UNAUTHENTICATED', '请先登录', 401), { intent: 'category' });
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			enforceRateLimit(`admin-categories:${locals.user.id}`, 120, 10 * 60 * 1000);
			await updateCategory(db, locals.user, text(form, 'categoryId'), categoryInput(form), meta.context);
			return { success: '分类已更新', intent: 'category' };
		} catch (err) {
			return actionFailure(err, { intent: 'category' });
		}
	}
};
