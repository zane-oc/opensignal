import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db } from '../../../lib/server/db';
import { listCategories } from '../../../lib/server/services/categories';
import { createEvent } from '../../../lib/server/services/events';
import { AppError, isAppError } from '../../../lib/server/errors';
import { actionFailure, requestMeta, requireCaptchaSuccess } from '../../../lib/server/http';
import { verifyCaptcha } from '../../../lib/server/security/captcha';
import { enforceRateLimit } from '../../../lib/server/security/rate-limit';

export const load: PageServerLoad = async () => {
	return {
		categories: await listCategories(db),
		nowSeconds: Math.floor(Date.now() / 1000),
		defaultExpiryDays: 365
	};
};

function text(form: FormData, name: string): string {
	const value = form.get(name);
	return typeof value === 'string' ? value : '';
}

export const actions: Actions = {
	create: async ({ request, locals, getClientAddress }) => {
		if (!locals.user) {
			return actionFailure(new AppError('UNAUTHENTICATED', '请先使用 Passkey 登录', 401));
		}
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		const values: Record<string, string> = {};
		for (const key of [
			'title',
			'summary',
			'body',
			'categoryId',
			'sourceType',
			'occurredAt',
			'occurredAtPrecision',
			'countryCode',
			'regionName',
			'cityName',
			'locationLabel',
			'latitude',
			'longitude',
			'locationPrecision',
			'expiryDays',
			'evidenceLink',
			'evidenceNote',
			'evidenceSourceKind'
		]) {
			values[key] = text(form, key);
		}
		values.isSensitive = form.get('isSensitive') === 'on' ? 'on' : '';
		let createdId: string;
		try {
			enforceRateLimit(`event-create:${locals.user.id}`, 5, 60 * 60 * 1000);
			enforceRateLimit(`event-create-ip:${meta.rateKey}`, 12, 60 * 60 * 1000);
			requireCaptchaSuccess(
				await verifyCaptcha({
					captchaToken: text(form, 'captchaToken'),
					captchaAnswer: text(form, 'captchaAnswer'),
					turnstileToken: text(form, 'turnstileToken')
				})
			);
			const created = await createEvent(
				db,
				locals.user,
				{
					title: text(form, 'title'),
					summary: text(form, 'summary'),
					body: text(form, 'body'),
					categoryId: text(form, 'categoryId'),
					sourceType: text(form, 'sourceType'),
					occurredAt: text(form, 'occurredAt'),
					occurredAtPrecision: text(form, 'occurredAtPrecision') || 'exact',
					countryCode: text(form, 'countryCode'),
					regionName: text(form, 'regionName'),
					cityName: text(form, 'cityName'),
					locationLabel: text(form, 'locationLabel'),
					latitude: text(form, 'latitude'),
					longitude: text(form, 'longitude'),
					locationPrecision: text(form, 'locationPrecision') || 'unknown',
					isSensitive: form.get('isSensitive') === 'on',
					expiryDays: text(form, 'expiryDays') || '365',
					confirmDuplicate: form.get('confirmDuplicate') === 'on',
					evidenceLink: text(form, 'evidenceLink'),
					evidenceNote: text(form, 'evidenceNote'),
					evidenceSourceKind: text(form, 'evidenceSourceKind')
				},
				meta.context
			);
			createdId = created.id;
		} catch (error) {
			return actionFailure(error, { values });
		}
		throw redirect(303, `/events/${createdId}`);
	}
};
