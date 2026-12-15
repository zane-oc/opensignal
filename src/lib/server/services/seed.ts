import type { DbClient } from '../db/client';
import { newId } from '../db/id';
import { eventCategories } from '../db/schema';

export const DEFAULT_CATEGORIES = [
	{
		slug: 'military_security',
		nameZh: '军事与安全',
		nameEn: 'Military & Security',
		color: '#ef4444',
		icon: 'shield'
	},
	{
		slug: 'politics_diplomacy',
		nameZh: '政治与外交',
		nameEn: 'Politics & Diplomacy',
		color: '#a855f7',
		icon: 'landmark'
	},
	{
		slug: 'natural_disaster',
		nameZh: '自然灾害',
		nameEn: 'Natural Disasters',
		color: '#f97316',
		icon: 'storm'
	},
	{
		slug: 'traffic_accident',
		nameZh: '交通事故',
		nameEn: 'Traffic Accidents',
		color: '#eab308',
		icon: 'car'
	},
	{
		slug: 'social',
		nameZh: '社会事件',
		nameEn: 'Social Events',
		color: '#38bdf8',
		icon: 'people'
	},
	{
		slug: 'economy_finance',
		nameZh: '经济与金融',
		nameEn: 'Economy & Finance',
		color: '#22c55e',
		icon: 'chart'
	},
	{
		slug: 'tech_cyber',
		nameZh: '科技与网络',
		nameEn: 'Technology & Cyber',
		color: '#06b6d4',
		icon: 'network'
	},
	{
		slug: 'public_health',
		nameZh: '公共卫生',
		nameEn: 'Public Health',
		color: '#ec4899',
		icon: 'health'
	},
	{
		slug: 'environment_climate',
		nameZh: '环境与气候',
		nameEn: 'Environment & Climate',
		color: '#84cc16',
		icon: 'leaf'
	},
	{
		slug: 'other',
		nameZh: '其他',
		nameEn: 'Other',
		color: '#94a3b8',
		icon: 'circle'
	}
] as const;

/**
 * 幂等初始化事件分类。重复运行不会产生重复项，
 * 也不会覆盖管理员后续修改的名称、颜色、排序或启用状态。
 */
export async function seedDefaultCategories(db: DbClient): Promise<number> {
	const now = new Date();
	let inserted = 0;
	for (let index = 0; index < DEFAULT_CATEGORIES.length; index += 1) {
		const category = DEFAULT_CATEGORIES[index];
		const rows = await db
			.insert(eventCategories)
			.values({
				id: newId(),
				slug: category.slug,
				nameZh: category.nameZh,
				nameEn: category.nameEn,
				description: null,
				icon: category.icon,
				color: category.color,
				sortOrder: (index + 1) * 10,
				isActive: true,
				createdAt: now,
				updatedAt: now
			})
			.onConflictDoNothing({ target: eventCategories.slug })
			.returning({ id: eventCategories.id });
		inserted += rows.length;
	}
	return inserted;
}
