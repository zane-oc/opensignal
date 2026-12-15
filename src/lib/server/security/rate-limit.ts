import { AppError } from '../errors';

interface Bucket {
	count: number;
	resetAt: number;
}

/**
 * 单实例 Node.js 部署适用的进程内固定窗口限流器。
 * 本版数据库明确不包含 rate_limits 表；进程重启会重置窗口，
 * 但不会降低认证、评论、投票等核心权限校验。
 */
export class RateLimiter {
	private buckets = new Map<string, Bucket>();

	constructor(
		private readonly maxKeys = 20_000,
		private readonly now: () => number = Date.now
	) {}

	consume(key: string, limit: number, windowMs: number) {
		const now = this.now();
		if (this.buckets.size > this.maxKeys) this.prune(now);
		let bucket = this.buckets.get(key);
		if (!bucket || bucket.resetAt <= now) {
			bucket = { count: 0, resetAt: now + windowMs };
			this.buckets.set(key, bucket);
		}
		bucket.count += 1;
		const allowed = bucket.count <= limit;
		return {
			allowed,
			remaining: Math.max(0, limit - bucket.count),
			retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))
		};
	}

	reset(key: string) {
		this.buckets.delete(key);
	}

	clear() {
		this.buckets.clear();
	}

	private prune(now: number) {
		for (const [key, bucket] of this.buckets) {
			if (bucket.resetAt <= now) this.buckets.delete(key);
		}
		while (this.buckets.size > this.maxKeys) {
			const first = this.buckets.keys().next().value;
			if (first === undefined) break;
			this.buckets.delete(first);
		}
	}
}

const globalForLimits = globalThis as typeof globalThis & {
	__opensignalRateLimiter?: RateLimiter;
};

export const rateLimiter =
	globalForLimits.__opensignalRateLimiter ?? (globalForLimits.__opensignalRateLimiter = new RateLimiter());

export function enforceRateLimit(key: string, limit: number, windowMs: number): void {
	const result = rateLimiter.consume(key, limit, windowMs);
	if (!result.allowed) {
		throw new AppError('RATE_LIMITED', '操作过于频繁，请稍后再试', 429, {
			retryAfterSeconds: result.retryAfterSeconds
		});
	}
}
