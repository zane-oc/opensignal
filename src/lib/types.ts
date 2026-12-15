export type ViewerRole = 'member' | 'moderator' | 'admin';

export interface Viewer {
	id: string;
	handle: string;
	displayName: string;
	role: ViewerRole;
	timezone: string;
	locale: string;
}

export interface MapConfig {
	styleUrl: string | null;
	tileUrl: string;
	attribution: string;
	maxZoom: number;
}

export interface EventCardData {
	id: string;
	title: string;
	summary: string | null;
	category: { id: string; slug: string; nameZh: string; nameEn: string | null; color: string | null } | null;
	author: { displayName: string; handle: string | null; anonymized: boolean } | null;
	status: string;
	evidenceStatus: string;
	sourceType: string;
	isSensitive: boolean;
	latitude: number;
	longitude: number;
	countryCode: string | null;
	regionName: string | null;
	cityName: string | null;
	locationLabel: string | null;
	occurredAt: number | null;
	publishedAt: number | null;
	expiresAt: number | null;
	commentCount: number;
	evidenceCount: number;
}

export function isStaff(viewer: Viewer | null | undefined): boolean {
	return Boolean(viewer && (viewer.role === 'moderator' || viewer.role === 'admin'));
}

export function isAdmin(viewer: Viewer | null | undefined): boolean {
	return Boolean(viewer && viewer.role === 'admin');
}
