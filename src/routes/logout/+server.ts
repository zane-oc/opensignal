import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { revokeSession } from '#lib/server/services/auth';
import { SESSION_COOKIE, resolveOrigin } from '#lib/server/config';
import { clearSessionCookie } from '#lib/server/auth/cookies';

export const POST: RequestHandler = async ({ cookies, url }) => {
	const token = cookies.get(SESSION_COOKIE);
	await revokeSession(db, token);
	const origin = resolveOrigin(url);
	clearSessionCookie(cookies, origin);
	throw redirect(303, '/');
};
