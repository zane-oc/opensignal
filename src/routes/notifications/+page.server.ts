import type { Actions, PageServerLoad } from './$types';
import { db } from '../../lib/server/db';
import {
	listNotifications,
	markAllNotificationsRead,
	markNotificationRead
} from '../../lib/server/services/notifications';
import { AppError, isAppError } from '../../lib/server/errors';
import { actionFailure, requestMeta } from '../../lib/server/http';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) return { notifications: null, page: 1, totalPages: 1, unread: 0 };
	try {
		const result = await listNotifications(
			db,
			locals.user,
			Object.fromEntries(url.searchParams.entries())
		);
		return { notifications: result, page: result.page, totalPages: result.totalPages, unread: result.unread };
	} catch (error) {
		if (isAppError(error)) {
			return {
				notifications: { items: [], page: 1, pageSize: 20, total: 0, totalPages: 1, unread: 0 },
				page: 1,
				totalPages: 1,
				unread: 0,
				errorMessage: error.message
			};
		}
		throw error;
	}
};

export const actions: Actions = {
	read: async ({ request, locals, getClientAddress }) => {
		if (!locals.user) return actionFailure(new AppError('UNAUTHENTICATED', '请先登录', 401), { intent: 'notifications' });
		requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			await markNotificationRead(db, locals.user, String(form.get('notificationId') ?? ''));
			return { success: '已标记为已读', intent: 'notifications' };
		} catch (error) {
			return actionFailure(error, { intent: 'notifications' });
		}
	},
	readAll: async ({ locals, getClientAddress, request }) => {
		if (!locals.user) return actionFailure(new AppError('UNAUTHENTICATED', '请先登录', 401), { intent: 'notifications' });
		requestMeta({ request, getClientAddress });
		try {
			await markAllNotificationsRead(db, locals.user);
			return { success: '全部通知已标记为已读', intent: 'notifications' };
		} catch (error) {
			return actionFailure(error, { intent: 'notifications' });
		}
	}
};
