import { mkdirSync } from 'node:fs';
import { defineConfig } from 'drizzle-kit';

/**
 * OpenSignal 数据库配置：本地 SQLite 文件。
 *
 * - 不需要任何连接串、密码或外部数据库服务。
 * - 数据库文件固定为 data/opensignal.db（已被 .gitignore 忽略，不会提交）。
 * - drizzle-kit 的 generate / migrate / studio 都在本机读写这个文件。
 */

const DATA_DIR = './data';
const DATABASE_FILE = './data/opensignal.db';

// 首次运行时目录可能还不存在，先确保它存在（幂等，不会覆盖任何文件）
mkdirSync(DATA_DIR, { recursive: true });

export default defineConfig({
	dialect: 'sqlite',
	schema: './src/lib/server/db/schema.ts',
	out: './drizzle',
	dbCredentials: {
		url: `file:${DATABASE_FILE}`
	}
});
