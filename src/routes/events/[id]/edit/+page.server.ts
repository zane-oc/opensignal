import { error, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db } from '../../../../lib/server/db';
import { listCategories } from '../../../../lib/server/services/categories';
import { getEventDetail, updateEvent } from '../../../../lib/server/services/events';
import { AppError, isAppError } from '../../../../lib/server/errors';
import { actionFailure, requestMeta, requireCaptchaSuccess } from '../../../../lib/server/http';
import { verifyCaptcha } from '../../../../lib/server/security/captcha';
import { enforceRateLimit } from '../../../../lib/server/security/rate-limit';

export const load: PageServerLoad = async ({ params, locals }) => {
	if (!locals.user) throw error(401, '请先使用 Passkey 登录');
	let event;
	try {
		event = await getEventDetail(db, locals.user, params.id);
	} catch (err) {
		if (isAppError(err)) throw error(err.status, err.message);
		throw err;
	}
	if (event.authorId !== locals.user.id) throw error(403, '只有事件发布者可以编辑事件');
	return {
		event,
		categories: await listCategories(db)
	};
};

function text(form: FormData, name: string): string {
	const value = form.get(name);
	return typeof value === 'string' ? value : '';
}

export const actions: Actions = {
	save: async ({ request, locals, params, getClientAddress }) => {
		if (!locals.user) return actionFailure(new AppError('UNAUTHENTICATED', '请先使用 Passkey 登录', 401));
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
			'locationPrecision'
		]) {
			values[key] = text(form, key);
		}
		try {
			enforceRateLimit(`event-edit:${locals.user.id}`, 20, 60 * 60 * 1000);
			requireCaptchaSuccess(
				await verifyCaptcha({
					captchaToken: text(form, 'captchaToken'),
					captchaAnswer: text(form, 'captchaAnswer'),
					turnstileToken: text(form, 'turnstileToken')
				})
			);
			await updateEvent(
				db,
				locals.user,
				params.id,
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
					locationPrecision: text(form, 'locationPrecision') || 'unknown'
				},
				meta.context
			);
		} catch (err) {
			return actionFailure(err, { values });
		}
		throw redirect(303, `/events/${params.id}`);
	}
};
