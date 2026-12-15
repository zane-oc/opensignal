import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getSessionSecret } from '../config';

export function sha256Hex(value: string | Uint8Array): string {
	return createHash('sha256').update(value).digest('hex');
}

export function hmacHex(value: string, label: string): string {
	return createHmac('sha256', getSessionSecret()).update(`${label}:${value}`).digest('hex');
}

/** 只持久化 IP 的带密钥哈希，绝不存裸 IP。 */
export function hashIp(ip: string): string {
	return hmacHex(ip, 'ip');
}

export function hashUserAgent(userAgent: string): string {
	return hmacHex(userAgent, 'ua');
}

export function randomToken(bytes = 32): string {
	return randomBytes(bytes).toString('base64url');
}

export function hashSessionToken(token: string): string {
	return sha256Hex(token);
}

/** 对短生命周期载荷（WebAuthn challenge、IPC 状态）签名。 */
export function signPayload(payload: Record<string, unknown>): string {
	const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
	const signature = createHmac('sha256', getSessionSecret()).update(data).digest('base64url');
	return `${data}.${signature}`;
}

export function verifyPayload<T>(token: string | undefined | null): T | null {
	if (!token) return null;
	const dot = token.indexOf('.');
	if (dot <= 0 || dot !== token.lastIndexOf('.')) return null;
	const data = token.slice(0, dot);
	const signature = token.slice(dot + 1);
	const expected = createHmac('sha256', getSessionSecret()).update(data).digest('base64url');
	const a = Buffer.from(signature);
	const b = Buffer.from(expected);
	if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
	try {
		const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as T & {
			exp?: number;
		};
		if (typeof parsed.exp === 'number' && parsed.exp < Math.floor(Date.now() / 1000)) {
			return null;
		}
		return parsed;
	} catch {
		return null;
	}
}

export function timingSafeStringEqual(a: string, b: string): boolean {
	const bufA = Buffer.from(a);
	const bufB = Buffer.from(b);
	return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}
