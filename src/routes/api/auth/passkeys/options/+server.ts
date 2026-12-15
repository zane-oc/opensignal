import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { beginAddPasskey } from '#lib/server/services/auth';
import { AppError } from '#lib/server/errors';
import { apiError, requestMeta } from '#lib/server/http';
import { enforceRateLimit } from '#lib/server/security/rate-limit';
import { setChallengeCookie } from '#lib/server/auth/cookies';
import { getWebAuthnConfig } from '#lib/server/config';

export const POST: RequestHandler = async ({ request, cookies, url, locals, getClientAddress }) => {
	try {
		if (!locals.user) throw new AppError('UNAUTHENTICATED', '请先登录', 401);
		const meta = requestMeta({ request, getClientAddress });
		enforceRateLimit(`passkey-options:${locals.user.id}`, 20, 10 * 60 * 1000);
		const body = (await request.json().catch(() => null)) as { nickname?: string } | null;
		const cfg = getWebAuthnConfig(url);
		const result = await beginAddPasskey(
			db,
			locals.user,
			{ nickname: body?.nickname ?? '' },
			cfg
		);
		setChallengeCookie(cookies, result.pending, cfg.origin);
		return json({ options: result.options }, { headers: { 'cache-control': 'no-store' } });
	} catch (error) {
		return apiError(error);
	}
};
