import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { createDatabase } from '../src/lib/server/db/client';
import { newId } from '../src/lib/server/db/id';
import { eventCategories, users } from '../src/lib/server/db/schema';
import type { AuthActor, UserRole } from '../src/lib/server/auth/policy';
import { seedDefaultCategories } from '../src/lib/server/services/seed';

export type TestDb = Awaited<ReturnType<typeof createDatabase>>['db'];
export type TestClient = Awaited<ReturnType<typeof createDatabase>>['client'];

export function toActor(row: typeof users.$inferSelect): AuthActor {
	return {
		id: row.id,
		handle: row.handle,
		displayName: row.displayName,
		role: row.role,
		status: row.status,
		timezone: row.timezone,
		locale: row.locale,
		anonymizedAt: row.anonymizedAt
	};
}

export async function createTestContext() {
	const dir = mkdtempSync(join(tmpdir(), 'opensignal-test-'));
	const file = join(dir, 'opensignal-test.db');
	const { client, db } = await createDatabase(file);
	await migrate(db, { migrationsFolder: 'drizzle' });
	await seedDefaultCategories(db);
	const category = (await db.select().from(eventCategories).limit(1))[0];
	const now = new Date();
	const rows = new Map<string, typeof users.$inferSelect>();
	const definitions: [string, string, UserRole][] = [
		['author', '事件作者', 'member'],
		['member', '普通成员', 'member'],
		['other', '其他成员', 'member'],
		['moderator', '审核员', 'moderator'],
		['admin', '管理员', 'admin']
	];
	for (const [handle, displayName, role] of definitions) {
		const inserted = await db
			.insert(users)
			.values({
				id: newId(),
				handle,
				displayName,
				role,
				status: 'active',
				locale: 'zh-CN',
				timezone: 'UTC',
				createdAt: now,
				updatedAt: now
			})
			.returning();
		rows.set(handle, inserted[0]);
	}
	const actors = Object.fromEntries(
		Array.from(rows.entries()).map(([handle, row]) => [handle, toActor(row)])
	) as Record<'author' | 'member' | 'other' | 'moderator' | 'admin', AuthActor>;
	return {
		dir,
		file,
		client,
		db,
		categoryId: category.id,
		rows,
		actors,
		async cleanup() {
			client.close();
			rmSync(dir, { recursive: true, force: true });
		}
	};
}

export function eventInput(
	categoryId: string,
	overrides: Record<string, unknown> = {}
): Record<string, unknown> {
	const now = Math.floor(Date.now() / 1000);
	return {
		title: `测试事件 ${Math.random().toString(36).slice(2, 10)}`,
		summary: '用于自动化测试的事件摘要',
		body: '这是一段足够长的事件详细描述，用于验证服务端校验与权限。',
		categoryId,
		sourceType: 'witness',
		occurredAt: now - 3600,
		occurredAtPrecision: 'exact',
		countryCode: 'JP',
		regionName: 'Tokyo',
		cityName: 'Tokyo',
		locationLabel: 'Shinjuku',
		latitude: 35.6895,
		longitude: 139.6917,
		locationPrecision: 'exact',
		expiryDays: 30,
		confirmDuplicate: true,
		...overrides
	};
}

function segment(marker: number, payload: number[]): number[] {
	const length = payload.length + 2;
	return [0xff, marker, (length >> 8) & 0xff, length & 0xff, ...payload];
}

/** 构造带 APP1 EXIF/GPS 的最小 JPEG，结构完整，可被安全清洗器解析。 */
export function makeJpegWithExif(): Uint8Array {
	const jfif = [...Buffer.from('JFIF\0', 'latin1'), 1, 1, 0, 0, 1, 0, 1, 0, 0];
	const exifPayload = [
		...Buffer.from('Exif\0\0', 'latin1'),
		...Buffer.from('GPSLatitude=35.6895;GPSLongitude=139.6917', 'latin1')
	];
	const sof0 = [8, 0x00, 0x40, 0x00, 0x30, 1, 1, 0x11, 0];
	const sos = [1, 1, 0, 0, 63, 0];
	return Uint8Array.from([
		0xff,
		0xd8,
		...segment(0xe0, jfif),
		...segment(0xe1, exifPayload),
		...segment(0xc0, sof0),
		...segment(0xda, sos),
		0x12,
		0x34,
		0x56,
		0xff,
		0xd9
	]);
}

/** 构造含 eXIf 元数据块的 PNG，CRC 由解析器忽略（仅用于结构测试）。 */
export function makePngWithExif(): Uint8Array {
	const chunk = (type: string, data: number[]): number[] => {
		const length = data.length;
		return [
			(length >>> 24) & 0xff,
			(length >>> 16) & 0xff,
			(length >>> 8) & 0xff,
			length & 0xff,
			...Buffer.from(type, 'ascii'),
			...data,
			0,
			0,
			0,
			0
		];
	};
	return Uint8Array.from([
		0x89,
		0x50,
		0x4e,
		0x47,
		0x0d,
		0x0a,
		0x1a,
		0x0a,
		...chunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]),
		...chunk('eXIf', [...Buffer.from('GPSLatitude=35.6895', 'ascii')]),
		...chunk('IDAT', [0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01]),
		...chunk('IEND', [])
	]);
}
