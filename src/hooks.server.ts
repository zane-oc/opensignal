import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import {
	SESSION_COOKIE,
	isSecureOrigin,
	resolveOrigin
} from './lib/server/config';
import { db } from './lib/server/db';
import { seedDefaultCategories } from './lib/server/services/seed';
import { ensureExpiryScheduler, expireOnRequestIfDue } from './lib/server/services/scheduler';
import { validateSession } from './lib/server/services/auth';

const globalForStartup = globalThis as typeof globalThis & {
	__opensignalStarted?: Promise<void>;
};

function ensureStarted(): Promise<void> {
	if (!globalForStartup.__opensignalStarted) {
		globalForStartup.__opensignalStarted = (async () => {
			await seedDefaultCategories(db);
			ensureExpiryScheduler();
		})();
	}
	return globalForStartup.__opensignalStarted;
}

export const init: ServerInit = async () => {
	await ensureStarted();
};

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export const handle: Handle = async ({ event, resolve }) => {
	await ensureStarted();

	if (MUTATING.has(event.request.method)) {
		const origin = event.request.headers.get('origin');
		if (origin) {
			const allowed = new Set([event.url.origin]);
			try {
				allowed.add(resolveOrigin(event.url));
			} catch {
				// 配置缺失时只接受当前请求同源
			}
			if (!allowed.has(origin)) {
				return new Response('禁止跨站请求', { status: 403 });
			}
		}
		if (event.request.headers.get('sec-fetch-site') === 'cross-site') {
			return new Response('禁止跨站请求', { status: 403 });
		}
	}

	const token = event.cookies.get(SESSION_COOKIE);
	const session = await validateSession(db, token);
	event.locals.user = session?.actor ?? null;
	event.locals.sessionId = session?.sessionId ?? null;
	event.locals.credentialRecordId = session?.credentialRecordId ?? null;

	const expiryCheck = expireOnRequestIfDue();
	if (expiryCheck) await expiryCheck;

	const response = await resolve(event);
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
	response.headers.set('X-Frame-Options', 'DENY');
	response.headers.set('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
	response.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
	try {
		if (isSecureOrigin(resolveOrigin(event.url))) {
			response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
		}
	} catch {
		// 忽略配置错误，具体页面会给出明确提示
	}
	return response;
};
