import { json } from '@sveltejs/kit';
import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { finishRegistration } from '#lib/server/services/auth';
import { AppError } from '#lib/server/errors';
import { apiError, requestMeta } from '#lib/server/http';
import { enforceRateLimit } from '#lib/server/security/rate-limit';
import { setSessionCookie, takeChallengeCookie } from '#lib/server/auth/cookies';
import { getWebAuthnConfig } from '#lib/server/config';

export const POST: RequestHandler = async ({ request, cookies, url, getClientAddress }) => {
	try {
		const meta = requestMeta({ request, getClientAddress });
		enforceRateLimit(`register-verify:${meta.rateKey}`, 12, 10 * 60 * 1000);
		const body = (await request.json().catch(() => null)) as { response?: RegistrationResponseJSON } | null;
		if (!body?.response || typeof body.response !== 'object') {
			throw new AppError('VALIDATION_ERROR', 'Passkey 响应格式不正确', 400);
		}
		const cfg = getWebAuthnConfig(url);
		const pending = takeChallengeCookie(cookies, cfg.origin);
		if (!pending || pending.purpose !== 'registration') {
			throw new AppError('CHALLENGE_EXPIRED', '注册挑战已过期，请重新开始', 400);
		}
		const result = await finishRegistration(db, body.response, pending, cfg, {
			ipHash: meta.ipHash,
			userAgent: meta.userAgent,
			context: meta.context
		});
		setSessionCookie(cookies, result.token, cfg.origin);
		return json({
			ok: true,
			user: { handle: result.actor.handle, displayName: result.actor.displayName, role: result.actor.role }
		});
	} catch (error) {
		return apiError(error);
	}
};
