import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { db } from '../../lib/server/db';
import { listReportsForModeration } from '../../lib/server/services/reports';
import { isAppError } from '../../lib/server/errors';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) throw error(401, '请先使用 Passkey 登录');
	if (locals.user.role !== 'moderator' && locals.user.role !== 'admin') {
		throw error(403, '需要审核员或管理员权限');
	}
	const params = Object.fromEntries(url.searchParams.entries());
	try {
		const result = await listReportsForModeration(db, locals.user, params);
		return {
			reports: result,
			filters: {
				status: params.status ?? '',
				targetType: params.targetType ?? ''
			}
		};
	} catch (err) {
		if (isAppError(err)) throw error(err.status, err.message);
		throw err;
	}
};
