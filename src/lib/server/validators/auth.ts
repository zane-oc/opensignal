import { z } from 'zod';
import { optionalText, requiredText } from './common';

export const registerStartSchema = z.object({
	handle: z
		.string()
		.trim()
		.toLowerCase()
		.min(3, '用户名至少 3 个字符')
		.max(32, '用户名不能超过 32 个字符')
		.regex(/^[a-z0-9_]+$/, '用户名只能包含小写字母、数字和下划线'),
	displayName: requiredText('显示名称', 1, 50)
});

export const loginStartSchema = z.object({
	handle: z.preprocess(
		(value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
		z
			.string()
			.trim()
			.toLowerCase()
			.max(32, '用户名过长')
			.optional()
	)
});

export const addPasskeyStartSchema = z.object({
	nickname: optionalText(60)
});
