import { mkdirSync } from 'node:fs';
import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import * as schema from './schema';

/**
 * 本地 SQLite 数据库连接（仅服务端）
 *
 * - 文件位置：data/opensignal.db（相对项目根目录）
 * - 驱动：@libsql/client 的本地文件模式，走预编译原生绑定，
 *   无需 gcc / make 等编译工具，适配当前 Android ARM64 proot 环境。
 * - 本模块位于 $lib/server，SvelteKit 会阻止它被打包进浏览器端代码；
 *   请勿在客户端组件中导入。
 */

export const DATA_DIR = 'data';
export const DATABASE_FILE = `${DATA_DIR}/opensignal.db`;

function createDb() {
	// 首次启动时目录可能不存在；mkdirSync 幂等，不会覆盖已有文件
	mkdirSync(DATA_DIR, { recursive: true });

	const sqlite = createClient({ url: `file:${DATABASE_FILE}` });
	const db = drizzle(sqlite, { schema });

	return { sqlite, db };
}

// 开发模式下模块可能被重复求值，用 globalThis 复用单例，避免句柄泄漏
const globalForDb = globalThis as typeof globalThis & {
	__opensignalDb?: ReturnType<typeof createDb>;
};

const instance = globalForDb.__opensignalDb ?? createDb();
globalForDb.__opensignalDb = instance;

/** Drizzle 实例：db.select() / db.insert() / db.transaction() ... */
export const db = instance.db;
/** 底层 libsql 客户端，需要执行原生 SQL 时使用 */
export const sqlite = instance.sqlite;

export { schema };
