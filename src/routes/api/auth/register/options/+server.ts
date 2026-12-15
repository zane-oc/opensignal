import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { beginRegistration } from '#lib/server/services/auth';
import { AppError } from '#lib/server/errors';
import { apiError, requestMeta, requireCaptchaSuccess } from '#lib/server/http';
import { verifyCaptcha } from '#lib/server/security/captcha';
import { enforceRateLimit } from '#lib/server/security/rate-limit';
import { setChallengeCookie } from '#lib/server/auth/cookies';
import { getWebAuthnConfig } from '#lib/server/config';

function asString(value: unknown): string {
	return typeof value === 'string' ? value : '';
}

export const POST: RequestHandler = async ({ request, cookies, url, getClientAddress }) => {
	try {
		const meta = requestMeta({ request, getClientAddress });
		enforceRateLimit(`register-options:${meta.rateKey}`, 12, 10 * 60 * 1000);
		const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
		if (!body || typeof body !== 'object') {
			throw new AppError('VALIDATION_ERROR', '请求格式不正确', 400);
		}
		requireCaptchaSuccess(
			await verifyCaptcha({
				captchaToken: asString(body.captchaToken),
				captchaAnswer: asString(body.captchaAnswer),
				turnstileToken: asString(body.turnstileToken)
			})
		);
		const cfg = getWebAuthnConfig(url);
		const result = await beginRegistration(
			db,
			{ handle: body.handle, displayName: body.displayName },
			cfg
		);
		setChallengeCookie(cookies, result.pending, cfg.origin);
		return json({ options: result.options }, { headers: { 'cache-control': 'no-store' } });
	} catch (error) {
		return apiError(error);
	}
};
