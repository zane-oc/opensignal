import { fail, json, type RequestEvent } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { AppError, isAppError } from './errors';
import type { RequestContext } from './services/audit';
import { hashIp, hashUserAgent } from './security/crypto';

export interface RequestMeta {
	context: RequestContext;
	ipHash: string;
	rateKey: string;
	userAgent: string;
}

/**
 * 提取请求元数据。裸 IP 只在内存中用于带密钥哈希，绝不写入数据库或日志。
 */
export function requestMeta(event: Pick<RequestEvent, 'request' | 'getClientAddress'>): RequestMeta {
	let ip = 'unknown';
	try {
		ip = event.getClientAddress() || 'unknown';
	} catch {
		ip = 'unknown';
	}
	const ipHash = hashIp(ip);
	const userAgent = event.request.headers.get('user-agent') ?? '';
	return {
		ipHash,
		rateKey: ipHash,
		userAgent: userAgent.slice(0, 200),
		context: {
			ipHash,
			userAgentHash: hashUserAgent(userAgent),
			requestId: randomUUID()
		}
	};
}

export function actionFailure(error: unknown, extra?: Record<string, unknown>) {
	if (isAppError(error)) {
		return fail(error.status as 400 | 401 | 403 | 404 | 409 | 413 | 415 | 429, {
			code: error.code,
			message: error.message,
			details: error.details ?? null,
			...(extra ?? {})
		});
	}
	console.error('[opensignal] 未处理的请求错误：', error instanceof Error ? error.message : error);
	return fail(500, {
		code: 'INTERNAL_ERROR',
		message: '服务器内部错误，请稍后重试',
		details: null,
		...(extra ?? {})
	});
}

export function apiError(error: unknown): Response {
	if (isAppError(error)) {
		return json(
			{ error: { code: error.code, message: error.message, details: error.details ?? null } },
			{ status: error.status }
		);
	}
	console.error('[opensignal] 未处理的 API 错误：', error instanceof Error ? error.message : error);
	return json(
		{ error: { code: 'INTERNAL_ERROR', message: '服务器内部错误，请稍后重试', details: null } },
		{ status: 500 }
	);
}

export function requireCaptchaSuccess(ok: boolean): void {
	if (!ok) throw new AppError('CAPTCHA_FAILED', '人机验证失败，请刷新验证码后重试', 400);
}
