import { json } from '@sveltejs/kit';
import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { finishAddPasskey } from '#lib/server/services/auth';
import { AppError } from '#lib/server/errors';
import { apiError, requestMeta } from '#lib/server/http';
import { takeChallengeCookie } from '#lib/server/auth/cookies';
import { getWebAuthnConfig } from '#lib/server/config';

export const POST: RequestHandler = async ({ request, cookies, url, locals, getClientAddress }) => {
	try {
		if (!locals.user) throw new AppError('UNAUTHENTICATED', '请先登录', 401);
		const meta = requestMeta({ request, getClientAddress });
		const body = (await request.json().catch(() => null)) as { response?: RegistrationResponseJSON } | null;
		if (!body?.response || typeof body.response !== 'object') {
			throw new AppError('VALIDATION_ERROR', 'Passkey 响应格式不正确', 400);
		}
		const cfg = getWebAuthnConfig(url);
		const pending = takeChallengeCookie(cookies, cfg.origin);
		if (!pending || pending.purpose !== 'add_passkey') {
			throw new AppError('CHALLENGE_EXPIRED', '添加 Passkey 的挑战已过期，请重新开始', 400);
		}
		await finishAddPasskey(db, locals.user, body.response, pending, cfg, meta.context);
		return json({ ok: true });
	} catch (error) {
		return apiError(error);
	}
};
