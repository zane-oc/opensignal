import { z } from 'zod';
import {
	EVIDENCE_STATUSES,
	REPORT_REASONS,
	REPORT_STATUSES,
	REPORT_TARGET_TYPES,
	USER_ROLES
} from '../db/schema';
import { formBoolean, optionalText, requiredText } from './common';

export const createReportSchema = z.object({
	targetType: z.enum(['event', 'comment', 'evidence'], { error: '举报目标类型不合法' }),
	targetId: z.string().trim().min(1, '缺少举报目标').max(80),
	reason: z.enum(REPORT_REASONS, { error: '举报原因不合法' }),
	details: optionalText(1000)
});

export const reportListQuerySchema = z.object({
	page: z.coerce.number().int().min(1).max(100_000).optional().default(1),
	pageSize: z.coerce.number().int().min(1).max(50).optional().default(20),
	status: z.preprocess(
		(value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
		z.enum(REPORT_STATUSES).optional()
	),
	targetType: z.preprocess(
		(value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
		z.enum(REPORT_TARGET_TYPES).optional()
	)
});

export const handleReportSchema = z.object({
	decision: z.enum(['resolve', 'reject'], { error: '处理决定不合法' }),
	resolutionNote: requiredText('处理说明', 2, 1000),
	internalNote: optionalText(1000),
	hideContent: z.preprocess(formBoolean, z.boolean()).optional().default(false)
});

export const warningSchema = z.object({
	reason: requiredText('警告原因', 2, 1000),
	internalNote: optionalText(1000)
});

export const banSchema = z.object({
	reason: requiredText('封禁原因', 2, 1000),
	internalNote: optionalText(1000)
});

export const roleChangeSchema = z.object({
	role: z.enum(USER_ROLES, { error: '角色不合法' }),
	reason: optionalText(300)
});

export const internalNoteSchema = z.object({
	note: requiredText('内部备注', 2, 1000)
});

export const eventStatusSchema = z.object({
	status: z.enum(['published', 'under_review', 'hidden', 'archived'], {
		error: '事件状态不合法'
	}),
	reason: requiredText('处理原因', 2, 1000),
	internalNote: optionalText(1000)
});

export const eventEvidenceStatusSchema = z.object({
	evidenceStatus: z.enum(EVIDENCE_STATUSES, { error: '证据核实状态不合法' }),
	note: requiredText('核实说明', 2, 2000),
	internalNote: optionalText(1000)
});

export const adminUserListQuerySchema = z.object({
	page: z.coerce.number().int().min(1).max(100_000).optional().default(1),
	pageSize: z.coerce.number().int().min(1).max(50).optional().default(20),
	q: optionalText(60)
});
