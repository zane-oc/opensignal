import type { LayoutServerLoad } from './$types';
import { db } from '../lib/server/db';
import { countUnreadNotifications } from '../lib/server/services/notifications';

export const load: LayoutServerLoad = async ({ locals }) => {
	let unread = 0;
	if (locals.user) {
		unread = await countUnreadNotifications(db, locals.user).catch(() => 0);
	}
	return {
		viewer: locals.user
			? {
					id: locals.user.id,
					handle: locals.user.handle,
					displayName: locals.user.displayName,
					role: locals.user.role,
					timezone: locals.user.timezone,
					locale: locals.user.locale
				}
			: null,
		unread
	};
};
