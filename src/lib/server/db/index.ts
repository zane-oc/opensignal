import { createDatabase, schema } from './client';

/**
 * 本地 SQLite 数据库连接（仅服务端）
 *
 * - 文件位置：data/opensignal.db（相对项目根目录）
 * - 驱动：@libsql/client 本地文件模式，预编译原生绑定，无需 gcc / make
 * - 本模块位于 $lib/server，SvelteKit 会阻止它进入浏览器端产物
 *
 * 连接级 PRAGMA（已在本机驱动上逐项验证：WAL / busy_timeout / foreign_keys 均生效）
 * - journal_mode = WAL     读写并发更友好
 * - busy_timeout = 5000ms  写锁等待，避免 SQLITE_BUSY 直接报错
 * - foreign_keys = ON      SQLite 默认关闭外键，必须显式开启
 * - synchronous = NORMAL   WAL 下的推荐折中
 */

export const DATA_DIR = 'data';
export const DATABASE_FILE = `${DATA_DIR}/opensignal.db`;

async function setup() {
	const { client, db } = await createDatabase(DATABASE_FILE);
	return { sqlite: client, db };
}

// 开发模式下模块可能被重复求值，用 globalThis 复用单例，避免句柄泄漏
const globalForDb = globalThis as typeof globalThis & {
	__opensignalDb?: Awaited<ReturnType<typeof setup>>;
};

const instance = globalForDb.__opensignalDb ?? (await setup());
globalForDb.__opensignalDb = instance;

/** Drizzle 实例：db.select() / db.insert() / db.transaction() ... */
export const db = instance.db;
/** 底层 libsql 客户端，需要执行原生 SQL 时使用 */
export const sqlite = instance.sqlite;

export { schema };
