import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db } from '../../../../lib/server/db';
import {
	getReportDetailForModeration,
	handleReport
} from '../../../../lib/server/services/reports';
import { addModerationNote, warnUser } from '../../../../lib/server/services/moderation';
import { AppError, isAppError } from '../../../../lib/server/errors';
import { actionFailure, requestMeta } from '../../../../lib/server/http';
import { enforceRateLimit } from '../../../../lib/server/security/rate-limit';

export const load: PageServerLoad = async ({ locals, params }) => {
	if (!locals.user) throw error(401, '请先使用 Passkey 登录');
	if (locals.user.role !== 'moderator' && locals.user.role !== 'admin') {
		throw error(403, '需要审核员或管理员权限');
	}
	try {
		return { report: await getReportDetailForModeration(db, locals.user, params.id) };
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
	handle: async ({ request, locals, params, getClientAddress }) => {
		if (!locals.user) return actionFailure(new AppError('UNAUTHENTICATED', '请先登录', 401), { intent: 'handle' });
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			enforceRateLimit(`moderation:${locals.user.id}`, 120, 10 * 60 * 1000);
			await handleReport(
				db,
				locals.user,
				params.id,
				{
					decision: text(form, 'decision'),
					resolutionNote: text(form, 'resolutionNote'),
					internalNote: text(form, 'internalNote'),
					hideContent: form.get('hideContent') === 'on'
				},
				meta.context
			);
			return { success: '举报已处理，处理结果通知已写入', intent: 'handle' };
		} catch (err) {
			return actionFailure(err, { intent: 'handle' });
		}
	},
	note: async ({ request, locals, params, getClientAddress }) => {
		if (!locals.user) return actionFailure(new AppError('UNAUTHENTICATED', '请先登录', 401), { intent: 'note' });
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			enforceRateLimit(`moderation:${locals.user.id}`, 120, 10 * 60 * 1000);
			await addModerationNote(db, locals.user, params.id, { note: text(form, 'note') }, meta.context);
			return { success: '内部审核备注已添加', intent: 'note' };
		} catch (err) {
			return actionFailure(err, { intent: 'note' });
		}
	},
	warn: async ({ request, locals, getClientAddress }) => {
		if (!locals.user) return actionFailure(new AppError('UNAUTHENTICATED', '请先登录', 401), { intent: 'warn' });
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			enforceRateLimit(`moderation:${locals.user.id}`, 120, 10 * 60 * 1000);
			await warnUser(
				db,
				locals.user,
				text(form, 'userId'),
				{ reason: text(form, 'reason'), internalNote: text(form, 'internalNote') },
				meta.context
			);
			return { success: '警告已发送并记录审核操作', intent: 'warn' };
		} catch (err) {
			return actionFailure(err, { intent: 'warn' });
		}
	}
};
