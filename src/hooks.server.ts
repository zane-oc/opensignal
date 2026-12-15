import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import {
	SESSION_COOKIE,
	isProduction,
	isSecureOrigin,
	readEnv,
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

	// 本地开发通过 IP 访问时自动跳转到 localhost，避免 WebAuthn 因 IP 域名不可用而失败。
	if (
		!isProduction() &&
		!readEnv('APP_ORIGIN') &&
		(event.request.method === 'GET' || event.request.method === 'HEAD') &&
		['127.0.0.1', '[::1]', '::1'].includes(event.url.hostname) &&
		!event.url.pathname.startsWith('/api/') &&
		(event.request.headers.get('accept') ?? '').includes('text/html')
	) {
		const target = new URL(event.url);
		target.hostname = 'localhost';
		return new Response(null, {
			status: 302,
			headers: { location: target.toString(), 'cache-control': 'no-store' }
		});
	}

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
