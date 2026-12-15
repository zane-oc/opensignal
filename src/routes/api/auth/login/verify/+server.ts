import { json } from '@sveltejs/kit';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { finishLogin } from '#lib/server/services/auth';
import { AppError } from '#lib/server/errors';
import { apiError, requestMeta } from '#lib/server/http';
import { enforceRateLimit, rateLimiter } from '#lib/server/security/rate-limit';
import { setSessionCookie, takeChallengeCookie } from '#lib/server/auth/cookies';
import { getWebAuthnConfig } from '#lib/server/config';
import { hmacHex } from '#lib/server/security/crypto';

export const POST: RequestHandler = async ({ request, cookies, url, getClientAddress }) => {
	try {
		const meta = requestMeta({ request, getClientAddress });
		enforceRateLimit(`login-verify:${meta.rateKey}`, 25, 10 * 60 * 1000);
		const body = (await request.json().catch(() => null)) as {
			response?: AuthenticationResponseJSON;
		} | null;
		if (!body?.response || typeof body.response !== 'object') {
			throw new AppError('VALIDATION_ERROR', 'Passkey 响应格式不正确', 400);
		}
		const cfg = getWebAuthnConfig(url);
		const pending = takeChallengeCookie(cookies, cfg.origin);
		if (!pending || pending.purpose !== 'login') {
			throw new AppError('CHALLENGE_EXPIRED', '登录挑战已过期，请重新开始', 400);
		}
		const accountKey = pending.userId ? hmacHex(pending.userId, 'login-account') : meta.rateKey;
		enforceRateLimit(`login-account:${accountKey}`, 10, 10 * 60 * 1000);
		const result = await finishLogin(db, body.response, pending, cfg, {
			ipHash: meta.ipHash,
			userAgent: meta.userAgent,
			context: meta.context
		});
		rateLimiter.reset(`login-account:${accountKey}`);
		setSessionCookie(cookies, result.token, cfg.origin);
		return json({
			ok: true,
			user: { handle: result.actor.handle, displayName: result.actor.displayName, role: result.actor.role }
		});
	} catch (error) {
		return apiError(error);
	}
};
