import { z } from 'zod';
import {
	EVIDENCE_STATUSES,
	EVIDENCE_VERIFICATION_STATUSES,
	LOCATION_PRECISIONS,
	OCCURRED_AT_PRECISIONS,
	SOURCE_TYPES,
	UPDATE_TYPES
} from '../db/schema';
import {
	emptyToUndefined,
	formBoolean,
	httpUrlSchema,
	latitudeSchema,
	longitudeSchema,
	optionalText,
	requiredText,
	unixSecondsSchema
} from './common';

export const sourceTypeSchema = z.enum(SOURCE_TYPES, {
	error: '来源类型不合法'
});
export const occurredPrecisionSchema = z.enum(OCCURRED_AT_PRECISIONS, {
	error: '发生时间精度不合法'
});
export const locationPrecisionSchema = z.enum(LOCATION_PRECISIONS, {
	error: '位置精度不合法'
});
export const evidenceStatusSchema = z.enum(EVIDENCE_VERIFICATION_STATUSES, {
	error: '证据核实状态不合法'
});

const countryCodeSchema = z.preprocess(
	(value) => {
		if (typeof value !== 'string') return value;
		const normalized = value.trim().toUpperCase();
		return normalized === '' ? undefined : normalized;
	},
	z
		.string()
		.regex(/^[A-Z]{2}$/, '国家代码必须是两位字母（ISO 3166-1 alpha-2）')
		.optional()
);

export const eventContentSchema = z.object({
	title: requiredText('标题', 2, 200),
	summary: optionalText(500),
	body: requiredText('详细描述', 10, 10_000),
	categoryId: z.string().trim().min(1, '请选择事件分类').max(80),
	sourceType: sourceTypeSchema,
	occurredAt: unixSecondsSchema,
	occurredAtPrecision: occurredPrecisionSchema.optional().default('exact'),
	countryCode: countryCodeSchema,
	regionName: optionalText(100),
	cityName: optionalText(100),
	locationLabel: optionalText(200),
	latitude: latitudeSchema,
	longitude: longitudeSchema,
	locationPrecision: locationPrecisionSchema.optional().default('unknown')
});

export const createEventSchema = eventContentSchema.extend({
	isSensitive: z.preprocess(formBoolean, z.boolean()).optional().default(false),
	expiryDays: z.coerce
		.number({ error: '有效期必须是数字' })
		.int('有效期必须是整数天')
		.min(1, '有效期至少 1 天')
		.max(365, '公开有效期最长为 365 天'),
	confirmDuplicate: z.preprocess(formBoolean, z.boolean()).optional().default(false),
	evidenceLink: z.preprocess(emptyToUndefined, httpUrlSchema.optional()),
	evidenceNote: optionalText(2000),
	evidenceSourceKind: z.preprocess(emptyToUndefined, sourceTypeSchema.optional())
});

export const updateEventSchema = eventContentSchema;

export const eventUpdatePostSchema = z.object({
	updateType: z.enum(['correction', 'new_info', 'clarification', 'retraction'], {
		error: '更新类型不合法'
	}),
	title: optionalText(200),
	body: requiredText('更新内容', 2, 5000),
	isPinned: z.preprocess(formBoolean, z.boolean()).optional().default(false)
});

export const eventListQuerySchema = z.object({
	page: z.coerce.number().int().min(1).max(100_000).optional().default(1),
	pageSize: z.coerce.number().int().min(1).max(50).optional().default(20),
	q: optionalText(100),
	categoryId: z.preprocess(emptyToUndefined, z.string().trim().max(80).optional()),
	country: z.preprocess(
		(value) => {
			if (typeof value !== 'string') return value;
			const normalized = value.trim().toUpperCase();
			return normalized === '' ? undefined : normalized;
		},
		z.string().regex(/^[A-Z]{2}$/, '国家代码必须是两位字母').optional()
	),
	city: optionalText(100),
	status: z.preprocess(emptyToUndefined, z.enum(['published', 'expired']).optional()),
	evidenceStatus: z.preprocess(emptyToUndefined, evidenceStatusSchema.optional()),
	from: z.preprocess(emptyToUndefined, unixSecondsSchema.optional()),
	to: z.preprocess(emptyToUndefined, unixSecondsSchema.optional()),
	latMin: z.preprocess(emptyToUndefined, z.coerce.number().min(-90).max(90).optional()),
	latMax: z.preprocess(emptyToUndefined, z.coerce.number().min(-90).max(90).optional()),
	lngMin: z.preprocess(emptyToUndefined, z.coerce.number().min(-180).max(180).optional()),
	lngMax: z.preprocess(emptyToUndefined, z.coerce.number().min(-180).max(180).optional()),
	sort: z.preprocess(
		emptyToUndefined,
		z.enum(['latest', 'oldest', 'updated', 'occurred']).optional().default('latest')
	)
});

export const eventMapQuerySchema = eventListQuerySchema
	.omit({ page: true, pageSize: true })
	.extend({
		pageSize: z.coerce.number().int().min(1).max(300).optional().default(200)
	});

export const eventTimelineTypes = UPDATE_TYPES;
