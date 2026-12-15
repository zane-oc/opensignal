import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db } from '../../lib/server/db';
import {
	anonymizeAccount,
	listPasskeys,
	renamePasskey,
	revokePasskey
} from '../../lib/server/services/account';
import { AppError } from '../../lib/server/errors';
import { actionFailure, requestMeta } from '../../lib/server/http';
import { enforceRateLimit } from '../../lib/server/security/rate-limit';
import { ROLE_LABELS } from '#lib/labels';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) return { passkeys: [], profile: null };
	return {
		passkeys: await listPasskeys(db, locals.user),
		profile: {
			id: locals.user.id,
			handle: locals.user.handle,
			displayName: locals.user.displayName,
			role: locals.user.role,
			roleLabel: ROLE_LABELS[locals.user.role] ?? locals.user.role,
			timezone: locals.user.timezone,
			locale: locals.user.locale
		}
	};
};

export const actions: Actions = {
	rename: async ({ request, locals, getClientAddress }) => {
		if (!locals.user) return actionFailure(new AppError('UNAUTHENTICATED', '请先登录', 401));
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			enforceRateLimit(`passkey-manage:${locals.user.id}`, 30, 10 * 60 * 1000);
			await renamePasskey(
				db,
				locals.user,
				String(form.get('passkeyId') ?? ''),
				{ nickname: String(form.get('nickname') ?? '') },
				meta.context
			);
			return { success: 'Passkey 名称已更新', intent: 'passkeys' };
		} catch (error) {
			return actionFailure(error, { intent: 'passkeys' });
		}
	},

	revoke: async ({ request, locals, getClientAddress, cookies, url }) => {
		if (!locals.user) return actionFailure(new AppError('UNAUTHENTICATED', '请先登录', 401));
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		let currentSessionRevoked = false;
		try {
			enforceRateLimit(`passkey-manage:${locals.user.id}`, 30, 10 * 60 * 1000);
			const result = await revokePasskey(
				db,
				locals.user,
				String(form.get('passkeyId') ?? ''),
				meta.context,
				locals.sessionId
			);
			currentSessionRevoked = result.currentSessionRevoked;
		} catch (error) {
			return actionFailure(error, { intent: 'passkeys' });
		}
		if (currentSessionRevoked) {
			const { clearSessionCookie } = await import('../../lib/server/auth/cookies');
			const { resolveOrigin } = await import('../../lib/server/config');
			clearSessionCookie(cookies, resolveOrigin(url));
			throw redirect(303, '/login?revoked=1');
		}
		return { success: 'Passkey 已移除，相关会话已撤销', intent: 'passkeys' };
	},

	anonymize: async ({ request, locals, getClientAddress, cookies, url }) => {
		if (!locals.user) return actionFailure(new AppError('UNAUTHENTICATED', '请先登录', 401));
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			enforceRateLimit(`account-anonymize:${locals.user.id}`, 5, 60 * 60 * 1000);
			await anonymizeAccount(
				db,
				locals.user,
				{
					handleConfirmation: String(form.get('handleConfirmation') ?? ''),
					understand: form.get('understand') === 'on'
				},
				meta.context
			);
		} catch (error) {
			return actionFailure(error, { intent: 'anonymize' });
		}
		const { clearSessionCookie } = await import('../../lib/server/auth/cookies');
		const { resolveOrigin } = await import('../../lib/server/config');
		clearSessionCookie(cookies, resolveOrigin(url));
		throw redirect(303, '/');
	}
};
