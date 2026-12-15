import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

export const SESSION_COOKIE = 'os_session';
export const WEBAUTHN_COOKIE = 'os_webauthn';
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
export const CHALLENGE_TTL_SECONDS = 5 * 60;

let cachedDevSecret: string | null = null;
let dotEnvLoaded = false;

function loadDotEnv() {
	if (dotEnvLoaded || typeof process.loadEnvFile !== 'function') return;
	dotEnvLoaded = true;
	for (const file of ['.env', '.env.local']) {
		if (!existsSync(file)) continue;
		try {
			process.loadEnvFile(file);
		} catch {
			// 忽略无法解析的本地 .env；生产环境变量通常由进程管理器注入
		}
	}
}

export function readEnv(key: string): string | undefined {
	loadDotEnv();
	return process.env[key];
}

export function isProduction(): boolean {
	return readEnv('NODE_ENV') === 'production';
}

function isLocalHostname(hostname: string): boolean {
	return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === '[::1]';
}

/**
 * 计算当前请求可用的站点 Origin。
 * - 生产环境必须显式设置 APP_ORIGIN 且使用 HTTPS。
 * - 开发环境允许 localhost / 127.0.0.1 的 HTTP；这是 WebAuthn 的 localhost 安全上下文例外。
 */
export function resolveOrigin(requestUrl?: URL): string {
	const configured = readEnv('APP_ORIGIN') || readEnv('ORIGIN');
	if (configured) {
		let url: URL;
		try {
			url = new URL(configured);
		} catch {
			throw new Error('APP_ORIGIN 不是合法 URL');
		}
		if (isProduction() && url.protocol !== 'https:') {
			throw new Error('生产环境 APP_ORIGIN 必须使用 HTTPS');
		}
		return url.origin;
	}
	if (isProduction()) {
		throw new Error('生产环境必须配置 APP_ORIGIN=https://你的域名');
	}
	if (requestUrl && isLocalHostname(requestUrl.hostname)) {
		return requestUrl.origin;
	}
	return 'http://localhost:3000';
}

function loadDevSecret(): string {
	if (cachedDevSecret) return cachedDevSecret;
	const file = 'data/.session-secret';
	try {
		if (existsSync(file)) {
			const existing = readFileSync(file, 'utf8').trim();
			if (existing.length >= 32) {
				cachedDevSecret = existing;
				return existing;
			}
		}
		mkdirSync('data', { recursive: true });
		const generated = randomBytes(48).toString('hex');
		writeFileSync(file, generated, { mode: 0o600 });
		cachedDevSecret = generated;
		return generated;
	} catch (error) {
		throw new Error(`无法加载开发会话密钥: ${(error as Error).message}`);
	}
}

export function getSessionSecret(): string {
	const secret = readEnv('SESSION_SECRET');
	if (secret && secret.length >= 32) return secret;
	if (isProduction()) {
		throw new Error('生产环境必须配置至少 32 字符的 SESSION_SECRET');
	}
	return loadDevSecret();
}

export interface WebAuthnConfig {
	origin: string;
	rpID: string;
	rpName: string;
}

export function getWebAuthnConfig(requestUrl?: URL): WebAuthnConfig {
	const origin = resolveOrigin(requestUrl);
	const hostname = new URL(origin).hostname;
	const configuredRpId = readEnv('RP_ID');
	const rpID = configuredRpId || hostname;
	if (rpID !== hostname && !hostname.endsWith(`.${rpID}`)) {
		throw new Error('RP_ID 必须是当前站点域名或其上级域名');
	}
	return {
		origin,
		rpID,
		rpName: readEnv('RP_NAME') || 'OpenSignal'
	};
}

export function isSecureOrigin(origin: string): boolean {
	return origin.startsWith('https://');
}

export function uploadDir(): string {
	return readEnv('OPEN_SIGNAL_UPLOAD_DIR') || 'data/uploads';
}
