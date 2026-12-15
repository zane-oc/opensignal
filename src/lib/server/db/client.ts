import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import * as schema from './schema';

const PRAGMAS = [
	'PRAGMA journal_mode = WAL',
	'PRAGMA busy_timeout = 5000',
	'PRAGMA foreign_keys = ON',
	'PRAGMA synchronous = NORMAL'
] as const;

function toFileUrl(file: string): string {
	if (file.startsWith('file:')) return file;
	return `file:${file}`;
}

/**
 * 创建一个独立的数据库连接。导出该函数是为了让测试使用临时数据库，
 * 应用运行时只通过 ./index.ts 的单例访问生产数据库。
 */
export async function createDatabase(file: string) {
	if (!file.startsWith('file:')) {
		mkdirSync(dirname(file), { recursive: true });
	}
	const client = createClient({ url: toFileUrl(file) });
	for (const pragma of PRAGMAS) {
		await client.execute(pragma);
	}
	const db = drizzle(client, { schema });
	return { client, db };
}

export type Database = ReturnType<typeof createDatabase> extends Promise<infer T>
	? T extends { db: infer D }
		? D
		: never
	: never;

/** 事务回调和普通连接拥有相同的查询接口。 */
export type DbClient = Database;
export type DbTransaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/** 把 Drizzle 事务句柄传给内部辅助函数；运行时 API 相同。 */
export function asDb(tx: DbTransaction): DbClient {
	return tx as unknown as DbClient;
}

export { schema };
