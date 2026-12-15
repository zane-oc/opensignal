import type { PageServerLoad } from './$types';
import { db } from '../lib/server/db';
import { listCategories } from '../lib/server/services/categories';
import { listEvents } from '../lib/server/services/events';
import { readEnv } from '../lib/server/config';
import type { MapConfig } from '#lib/types';

export const load: PageServerLoad = async () => {
	const [categories, latest] = await Promise.all([
		listCategories(db),
		listEvents(db, { pageSize: 6, sort: 'latest' })
	]);
	const mapConfig: MapConfig = {
		styleUrl: readEnv('MAP_STYLE_URL') || null,
		tileUrl: readEnv('MAP_TILE_URL') || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
		attribution: readEnv('MAP_TILE_ATTRIBUTION') || '© OpenStreetMap contributors',
		maxZoom: Math.min(22, Math.max(2, Number(readEnv('MAP_MAX_ZOOM') || 19)))
	};
	return {
		categories: categories.map((category) => ({
			id: category.id,
			slug: category.slug,
			nameZh: category.nameZh,
			color: category.color
		})),
		latest: latest.items,
		totalPublic: latest.total,
		mapConfig
	};
};
