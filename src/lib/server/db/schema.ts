/**
 * OpenSignal 数据库 Schema（Drizzle ORM / PostgreSQL + PostGIS）
 *
 * 说明：
 * - 本文件仅存放表定义，供 Drizzle Kit 读取（见项目根目录 drizzle.config.ts）。
 * - 位于 $lib/server 下，SvelteKit 保证它不会被打包进客户端代码，
 *   因此这里的类型与常量不会泄露到浏览器。
 * - 表结构将在后续阶段按模块逐步加入，当前阶段保持为空。
 *
 * 后续示例（届时取消注释并补充字段）：
 *
 * import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
 *
 * export const example = pgTable('example', {
 *   id: uuid('id').primaryKey().defaultRandom(),
 *   name: text('name').notNull(),
 *   createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
 * });
 */

// 暂无表定义：等待业务表设计确定后在此处添加。
export {};
