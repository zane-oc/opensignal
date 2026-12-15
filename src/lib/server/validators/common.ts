import { z } from 'zod';
import { AppError } from '../errors';

export function emptyToUndefined(value: unknown): unknown {
	if (typeof value === 'string' && value.trim() === '') return undefined;
	return value;
}

export function formBoolean(value: unknown): unknown {
	if (value === undefined || value === null) return false;
	if (typeof value === 'boolean') return value;
	if (typeof value === 'number') return value !== 0;
	if (typeof value === 'string') {
		const normalized = value.trim().toLowerCase();
		return normalized === 'true' || normalized === 'on' || normalized === '1' || normalized === 'yes';
	}
	return false;
}

export function optionalText(max: number) {
	return z.preprocess(emptyToUndefined, z.string().trim().max(max).optional());
}

export function requiredText(label: string, min: number, max: number) {
	return z
		.string({ error: `${label}必须是文本` })
		.trim()
		.min(min, `${label}至少需要 ${min} 个字符`)
		.max(max, `${label}不能超过 ${max} 个字符`);
}

export const unixSecondsSchema = z.coerce
	.number({ error: '时间格式不正确' })
	.int('时间必须是整数秒')
	.min(0, '时间不能早于 1970 年')
	.max(4_102_444_800, '时间超出允许范围');

export const latitudeSchema = z.coerce
	.number({ error: '纬度必须是数字' })
	.finite('纬度必须是有限数字')
	.min(-90, '纬度必须在 -90 到 90 之间')
	.max(90, '纬度必须在 -90 到 90 之间');

export const longitudeSchema = z.coerce
	.number({ error: '经度必须是数字' })
	.finite('经度必须是有限数字')
	.min(-180, '经度必须在 -180 到 180 之间')
	.max(180, '经度必须在 -180 到 180 之间');

export const idSchema = z.string().trim().min(1, '缺少标识').max(80, '标识过长');

export const httpUrlSchema = z
	.string()
	.trim()
	.max(2048, '链接过长')
	.refine((value) => {
		try {
			const url = new URL(value);
			return url.protocol === 'http:' || url.protocol === 'https:';
		} catch {
			return false;
		}
	}, '链接必须是 http 或 https 地址');

export const paginationSchema = z.object({
	page: z.coerce.number().int().min(1).max(100_000).optional().default(1),
	pageSize: z.coerce.number().int().min(1).max(50).optional().default(20)
});

export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
	const result = schema.safeParse(input);
	if (!result.success) {
		const fieldErrors: Record<string, string[]> = {};
		for (const issue of result.error.issues) {
			const key = issue.path.length ? issue.path.map(String).join('.') : '_form';
			(fieldErrors[key] ??= []).push(issue.message || '输入不合法');
		}
		throw new AppError('VALIDATION_ERROR', '提交内容有误，请检查后重试', 400, { fieldErrors });
	}
	return result.data;
}

export function normalizeCountryCode(value: unknown): unknown {
	if (typeof value !== 'string') return value;
	const trimmed = value.trim().toUpperCase();
	return trimmed === '' ? undefined : trimmed;
}
