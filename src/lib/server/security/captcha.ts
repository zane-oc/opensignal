import { randomInt } from 'node:crypto';
import { readEnv } from '../config';
import { hmacHex, signPayload, verifyPayload, timingSafeStringEqual } from './crypto';

export interface CaptchaChallenge {
	provider: 'image' | 'turnstile';
	token?: string;
	imageDataUrl?: string;
	siteKey?: string;
}

export interface HumanVerificationProvider {
	issue(now?: Date): Promise<CaptchaChallenge>;
	verify(
		input: {
			token?: string | null;
			answer?: string | null;
			turnstileToken?: string | null;
		},
		now?: Date
	): Promise<boolean>;
}

interface ImageCaptchaPayload {
	purpose: 'captcha';
	nonce: string;
	hash: string;
	exp: number;
}

function escapeXml(value: string): string {
	return value.replace(/[<>&"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function renderSvg(code: string): string {
	const parts: string[] = [];
	let x = 18;
	for (const digit of code) {
		const y = 36 + randomInt(-6, 7);
		const rotate = randomInt(-18, 19);
		parts.push(
			`<text x="${x}" y="${y}" transform="rotate(${rotate} ${x} ${y})" font-family="ui-monospace,Menlo,monospace" font-size="${randomInt(24, 31)}" font-weight="700" fill="#e2ecf8">${escapeXml(digit)}</text>`
		);
		x += randomInt(20, 26);
	}
	const lines: string[] = [];
	for (let i = 0; i < 5; i += 1) {
		lines.push(
			`<line x1="${randomInt(0, 30)}" y1="${randomInt(8, 48)}" x2="${randomInt(90, 130)}" y2="${randomInt(8, 48)}" stroke="rgba(125,211,252,0.35)" stroke-width="1"/>`
		);
	}
	return `<svg xmlns="http://www.w3.org/2000/svg" width="132" height="52" viewBox="0 0 132 52" role="img" aria-label="图形验证码"><rect width="132" height="52" rx="10" fill="#0f1b2d"/>${lines.join('')}${parts.join('')}</svg>`;
}

/** 第一版 4 位数字图形验证码：服务端签发签名令牌，答案不在令牌中明文出现。 */
export class ImageCaptchaProvider implements HumanVerificationProvider {
	async issue(now: Date = new Date()): Promise<CaptchaChallenge> {
		let code = '';
		for (let i = 0; i < 4; i += 1) code += String(randomInt(0, 10));
		const nonce = hmacHex(`${Date.now()}:${Math.random()}`, 'captcha-nonce').slice(0, 16);
		const payload: ImageCaptchaPayload = {
			purpose: 'captcha',
			nonce,
			hash: hmacHex(`${nonce}:${code}`, 'captcha-answer'),
			exp: Math.floor(now.getTime() / 1000) + 300
		};
		const svg = renderSvg(code);
		return {
			provider: 'image',
			token: signPayload(payload as unknown as Record<string, unknown>),
			imageDataUrl: `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`
		};
	}

	async verify(
		input: { token?: string | null; answer?: string | null },
		now: Date = new Date()
	): Promise<boolean> {
		if (!input.token || !input.answer) return false;
		const payload = verifyPayload<ImageCaptchaPayload>(input.token);
		if (!payload || payload.purpose !== 'captcha') return false;
		if (payload.exp < Math.floor(now.getTime() / 1000)) return false;
		const answer = input.answer.trim();
		if (!/^\d{4}$/.test(answer)) return false;
		const expected = hmacHex(`${payload.nonce}:${answer}`, 'captcha-answer');
		return timingSafeStringEqual(expected, payload.hash);
	}
}

interface TurnstileVerifyResponse {
	success?: boolean;
}

/**
 * Cloudflare Turnstile 预留实现：配置 TURNSTILE_SECRET_KEY 与
 * PUBLIC_TURNSTILE_SITE_KEY 后自动替换图形验证码。
 */
export class TurnstileProvider implements HumanVerificationProvider {
	constructor(private readonly fetcher: typeof fetch = fetch) {}

	async issue(): Promise<CaptchaChallenge> {
		return {
			provider: 'turnstile',
			siteKey: readEnv('PUBLIC_TURNSTILE_SITE_KEY') || ''
		};
	}

	async verify(input: { turnstileToken?: string | null }): Promise<boolean> {
		if (!input.turnstileToken) return false;
		const secret = readEnv('TURNSTILE_SECRET_KEY');
		if (!secret) return false;
		try {
			const body = new URLSearchParams();
			body.set('secret', secret);
			body.set('response', input.turnstileToken);
			const response = await this.fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
				method: 'POST',
				headers: { 'content-type': 'application/x-www-form-urlencoded' },
				body
			});
			if (!response.ok) return false;
			const result = (await response.json()) as TurnstileVerifyResponse;
			return result.success === true;
		} catch {
			return false;
		}
	}
}

let turnstileProvider: TurnstileProvider | null = null;

export function getCaptchaProvider(): HumanVerificationProvider {
	if (readEnv('TURNSTILE_SECRET_KEY') && readEnv('PUBLIC_TURNSTILE_SITE_KEY')) {
		turnstileProvider ??= new TurnstileProvider();
		return turnstileProvider;
	}
	return new ImageCaptchaProvider();
}

export async function issueCaptcha(now: Date = new Date()): Promise<CaptchaChallenge> {
	return getCaptchaProvider().issue(now);
}

export async function verifyCaptcha(
	input: {
		captchaToken?: string | null;
		captchaAnswer?: string | null;
		turnstileToken?: string | null;
	},
	now: Date = new Date()
): Promise<boolean> {
	const provider = getCaptchaProvider();
	if (provider instanceof TurnstileProvider) {
		return provider.verify({ turnstileToken: input.turnstileToken });
	}
	return provider.verify(
		{ token: input.captchaToken, answer: input.captchaAnswer },
		now
	);
}
