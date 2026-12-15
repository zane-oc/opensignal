import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { issueCaptcha } from '#lib/server/security/captcha';
import { enforceRateLimit } from '#lib/server/security/rate-limit';
import { apiError, requestMeta } from '#lib/server/http';

export const GET: RequestHandler = async ({ request, getClientAddress }) => {
	try {
		const meta = requestMeta({ request, getClientAddress });
		enforceRateLimit(`captcha:${meta.rateKey}`, 40, 60 * 1000);
		const challenge = await issueCaptcha();
		return json(challenge, { headers: { 'cache-control': 'no-store' } });
	} catch (error) {
		return apiError(error);
	}
};
