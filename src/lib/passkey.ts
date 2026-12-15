export interface PasskeyHostIssue {
	message: string;
	url: string | null;
}

/**
 * 浏览器 WebAuthn 只接受安全上下文中的域名形式 RP ID：
 * - 本地开发：http://localhost:3000（不能使用 127.0.0.1 等 IP）
 * - 生产：HTTPS 域名，且与 APP_ORIGIN / RP_ID 一致
 */
export function passkeyHostIssue(): PasskeyHostIssue | null {
	if (typeof window === 'undefined') return null;
	const { hostname, protocol, port, pathname, search } = window.location;
	if (hostname === 'localhost') return null;
	const isIpv4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname);
	const isIpv6 = hostname.includes(':') || hostname.startsWith('[');
	if (isIpv4 || isIpv6) {
		const isLocalLoopback =
			(hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1') &&
			protocol === 'http:';
		return {
			message: isLocalLoopback
				? 'Passkey 不支持 IP 地址。本地开发请使用 http://localhost 访问本页面。'
				: 'Passkey 不支持 IP 地址，请使用 HTTPS 域名访问。',
			url: isLocalLoopback
				? `http://localhost:${port || '80'}${pathname}${search}`
				: null
		};
	}
	if (protocol !== 'https:') {
		return {
			message: 'Passkey 需要 HTTPS 域名或 localhost 安全上下文。',
			url: `http://localhost:${port || '80'}${pathname}${search}`
		};
	}
	return null;
}

export function describePasskeyError(error: unknown, fallback = 'Passkey 操作失败，请重试'): string {
	const candidate = error as { message?: string; code?: string; name?: string } | null;
	const message = candidate?.message ?? '';
	const code = candidate?.code ?? '';
	if (code === 'ERROR_INVALID_DOMAIN' || /invalid domain/i.test(message)) {
		return '当前地址不能使用 Passkey（不支持 IP 地址）。本地开发请改用 http://localhost:3000，生产环境请使用 HTTPS 域名。';
	}
	if (code === 'ERROR_INVALID_RP_ID' || /invalid RP ID/i.test(message)) {
		return '当前站点地址与 Passkey 的 RP ID 不一致。本地开发请使用 http://localhost:3000；生产环境请确保访问地址与 APP_ORIGIN 一致。';
	}
	if (
		/notallowed/i.test(candidate?.name ?? '') ||
		/cancel|abort|timed out|timeout/i.test(message)
	) {
		return '你取消了 Passkey 操作，或操作超时，请重试。';
	}
	return message || fallback;
}
