import { z } from 'zod';
import { EVIDENCE_TYPES, EVIDENCE_VERIFICATION_STATUSES } from '../db/schema';
import {
	emptyToUndefined,
	httpUrlSchema,
	latitudeSchema,
	longitudeSchema,
	optionalText,
	unixSecondsSchema
} from './common';
import { sourceTypeSchema } from './events';

export const evidenceMetaSchema = z
	.object({
		sourceKind: z.preprocess(emptyToUndefined, sourceTypeSchema.optional()),
		title: optionalText(200),
		description: optionalText(5000),
		sourceUrl: z.preprocess(emptyToUndefined, httpUrlSchema.optional()),
		evidenceType: z.preprocess(emptyToUndefined, z.enum(EVIDENCE_TYPES).optional()),
		capturedAt: z.preprocess(emptyToUndefined, unixSecondsSchema.optional()),
		capturedLatitude: z.preprocess(emptyToUndefined, latitudeSchema.optional()),
		capturedLongitude: z.preprocess(emptyToUndefined, longitudeSchema.optional())
	})
	.superRefine((value, ctx) => {
		if (
			(value.capturedLatitude === undefined) !== (value.capturedLongitude === undefined)
		) {
			ctx.addIssue({
				code: 'custom',
				path: ['capturedLatitude'],
				message: '证据位置必须同时提供纬度和经度，或都不提供'
			});
		}
		if (value.capturedAt !== undefined) {
			const now = Math.floor(Date.now() / 1000);
			if (value.capturedAt > now + 86400) {
				ctx.addIssue({
					code: 'custom',
					path: ['capturedAt'],
					message: '证据发生时间不能晚于当前时间'
				});
			}
		}
		if (value.sourceUrl && value.sourceUrl.length > 2048) {
			ctx.addIssue({ code: 'custom', path: ['sourceUrl'], message: '链接过长' });
		}
	});

export const evidenceStatusUpdateSchema = z.object({
	status: z.enum(EVIDENCE_VERIFICATION_STATUSES, { error: '证据核实状态不合法' }),
	note: z.string().trim().min(2, '请填写核实说明').max(2000, '核实说明不能超过 2000 个字符'),
	internalNote: optionalText(1000)
});
