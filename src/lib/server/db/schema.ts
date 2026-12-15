import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/**
 * OpenSignal 数据表定义（Drizzle ORM / 本地 SQLite）
 *
 * 说明：
 * - 本文件位于 $lib/server 下，SvelteKit 保证它不会进入客户端产物。
 * - 当前只建立「事件地理位置」这一层最小骨架，业务字段（标题、正文、
 *   来源、时间线等）在后续阶段按需追加，这里不做提前设计。
 * - 地理检索方案：SQLite 不安装 PostGIS 等空间扩展，改用经纬度数值列 +
 *   边界框（bounding box）范围筛选，距离排序在应用层用 Haversine 计算。
 */

/** 位置精度等级，用于区分精确坐标与城市/国家级的粗定位 */
export const LOCATION_PRECISIONS = [
	'exact',
	'district',
	'city',
	'region',
	'country',
	'unknown'
] as const;

export type LocationPrecision = (typeof LOCATION_PRECISIONS)[number];

/**
 * 事件表（仅地理位置字段，最小骨架）
 *
 * 索引策略：
 * - latitude、longitude 各自建索引，支持按纬度/经度区间筛选。
 * - 地图附近搜索先用 WHERE latitude BETWEEN .. AND longitude BETWEEN ..
 *   收窄候选集，再在应用层算距离；后续如查询模式明确，可再加联合索引。
 */
export const events = sqliteTable(
	'events',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),

		/** 纬度，WGS84，范围 -90 ~ 90 */
		latitude: real('latitude').notNull(),
		/** 经度，WGS84，范围 -180 ~ 180 */
		longitude: real('longitude').notNull(),

		/** 位置精度：exact / district / city / region / country / unknown */
		locationPrecision: text('location_precision', { enum: LOCATION_PRECISIONS })
			.notNull()
			.default('unknown'),

		/** ISO 3166-1 alpha-2 国家代码，例如 CN、US */
		countryCode: text('country_code'),
		/** 一级行政区 / 地区名 */
		regionName: text('region_name'),
		/** 城市名 */
		cityName: text('city_name')
	},
	(table) => [
		index('events_latitude_idx').on(table.latitude),
		index('events_longitude_idx').on(table.longitude)
	]
);

export type Event = typeof events.$inferSelect;
export type NewEvent = typeof events.$inferInsert;
