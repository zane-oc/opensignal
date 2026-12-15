import type { Cookies } from '@sveltejs/kit';
import {
	CHALLENGE_TTL_SECONDS,
	SESSION_COOKIE,
	SESSION_TTL_SECONDS,
	WEBAUTHN_COOKIE,
	isSecureOrigin
} from '../config';
import { signPayload, verifyPayload } from '../security/crypto';
import type { WebAuthnPending } from '../services/auth';

export function setSessionCookie(cookies: Cookies, token: string, origin: string): void {
	cookies.set(SESSION_COOKIE, token, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: isSecureOrigin(origin),
		maxAge: SESSION_TTL_SECONDS
	});
}

export function clearSessionCookie(cookies: Cookies, origin: string): void {
	cookies.delete(SESSION_COOKIE, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: isSecureOrigin(origin)
	});
}

export function setChallengeCookie(cookies: Cookies, pending: WebAuthnPending, origin: string): void {
	cookies.set(WEBAUTHN_COOKIE, signPayload(pending as unknown as Record<string, unknown>), {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: isSecureOrigin(origin),
		maxAge: CHALLENGE_TTL_SECONDS
	});
}

export function takeChallengeCookie(cookies: Cookies, origin: string): WebAuthnPending | null {
	const raw = cookies.get(WEBAUTHN_COOKIE);
	cookies.delete(WEBAUTHN_COOKIE, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: isSecureOrigin(origin)
	});
	return verifyPayload<WebAuthnPending>(raw);
}
