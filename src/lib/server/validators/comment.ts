import { z } from 'zod';
import { emptyToUndefined, requiredText } from './common';

export const createCommentSchema = z.object({
	body: requiredText('评论内容', 1, 2000).refine((value) => !value.includes('\0'), '评论包含非法字符'),
	parentId: z.preprocess(emptyToUndefined, z.string().trim().min(1).max(80).optional())
});

export const commentListQuerySchema = z.object({
	page: z.coerce.number().int().min(1).max(100_000).optional().default(1),
	pageSize: z.coerce.number().int().min(1).max(20).optional().default(20)
});
