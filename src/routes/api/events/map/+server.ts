import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { listMapEvents } from '#lib/server/services/events';
import { apiError } from '#lib/server/http';

export const GET: RequestHandler = async ({ url }) => {
	try {
		const result = await listMapEvents(db, Object.fromEntries(url.searchParams.entries()));
		return json(result, { headers: { 'cache-control': 'no-store' } });
	} catch (error) {
		return apiError(error);
	}
};
