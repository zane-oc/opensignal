import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { beginLogin } from '#lib/server/services/auth';
import { AppError } from '#lib/server/errors';
import { apiError, requestMeta } from '#lib/server/http';
import { enforceRateLimit } from '#lib/server/security/rate-limit';
import { setChallengeCookie } from '#lib/server/auth/cookies';
import { getWebAuthnConfig } from '#lib/server/config';

export const POST: RequestHandler = async ({ request, cookies, url, getClientAddress }) => {
	try {
		const meta = requestMeta({ request, getClientAddress });
		enforceRateLimit(`login-options:${meta.rateKey}`, 30, 10 * 60 * 1000);
		const body = (await request.json().catch(() => null)) as { handle?: string } | null;
		if (body === null || typeof body !== 'object') {
			throw new AppError('VALIDATION_ERROR', '请求格式不正确', 400);
		}
		const cfg = getWebAuthnConfig(url);
		const result = await beginLogin(db, { handle: body.handle ?? '' }, cfg);
		setChallengeCookie(cookies, result.pending, cfg.origin);
		return json({ options: result.options }, { headers: { 'cache-control': 'no-store' } });
	} catch (error) {
		return apiError(error);
	}
};
