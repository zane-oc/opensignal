import { randomBytes } from 'node:crypto';

/**
 * UUIDv7 生成器（应用层生成，不依赖数据库函数）
 *
 * 结构：48 位毫秒时间戳 + 74 位随机数
 * - 时间有序：B-tree 索引插入局部性好，适合 SQLite 与未来迁移到 PostgreSQL 的 uuid 类型
 * - 不使用自增 ID，避免被枚举，也不依赖 SQLite 的 rowid
 * - 注意：UUID 只用于标识，权限判断必须依赖会话与角色校验，绝不能把 UUID 当授权凭证
 */
export function uuidv7(): string {
	const ms = Date.now();
	const rnd = randomBytes(10);
	const b = Buffer.alloc(16);

	b[0] = Math.floor(ms / 2 ** 40) & 0xff;
	b[1] = Math.floor(ms / 2 ** 32) & 0xff;
	b[2] = Math.floor(ms / 2 ** 24) & 0xff;
	b[3] = Math.floor(ms / 2 ** 16) & 0xff;
	b[4] = Math.floor(ms / 2 ** 8) & 0xff;
	b[5] = ms & 0xff;

	// version = 7
	b[6] = (rnd[0] & 0x0f) | 0x70;
	b[7] = rnd[1];

	for (let i = 0; i < 8; i += 1) {
		b[8 + i] = rnd[2 + i];
	}
	// variant = RFC 4122（最高两位 10）
	b[8] = (b[8] & 0x3f) | 0x80;

	const hex = b.toString('hex');
	return [
		hex.slice(0, 8),
		hex.slice(8, 12),
		hex.slice(12, 16),
		hex.slice(16, 20),
		hex.slice(20)
	].join('-');
}

/** 数据库中主键的默认值生成函数 */
export const newId = uuidv7;
