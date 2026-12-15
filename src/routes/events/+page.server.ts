import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { db } from '../../lib/server/db';
import { listCategories } from '../../lib/server/services/categories';
import { listEvents } from '../../lib/server/services/events';
import { isAppError } from '../../lib/server/errors';

export const load: PageServerLoad = async ({ url }) => {
	const params = Object.fromEntries(url.searchParams.entries());
	try {
		const [categories, result] = await Promise.all([
			listCategories(db),
			listEvents(db, params)
		]);
		return {
			categories,
			events: result.items,
			page: result.page,
			pageSize: result.pageSize,
			total: result.total,
			totalPages: result.totalPages,
			filters: {
				q: params.q ?? '',
				categoryId: params.categoryId ?? '',
				country: params.country ?? '',
				city: params.city ?? '',
				status: params.status ?? '',
				evidenceStatus: params.evidenceStatus ?? '',
				sort: params.sort ?? 'latest',
				from: params.from ? Number(params.from) || null : null,
				to: params.to ? Number(params.to) || null : null,
				latMin: params.latMin ?? '',
				latMax: params.latMax ?? '',
				lngMin: params.lngMin ?? '',
				lngMax: params.lngMax ?? '',
				pageSize: Number(params.pageSize) || 20
			}
		};
	} catch (err) {
		if (isAppError(err)) throw error(err.status, err.message);
		throw err;
	}
};
