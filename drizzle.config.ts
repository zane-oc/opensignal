import { config as loadDotenv } from 'dotenv';
import { defineConfig } from 'drizzle-kit';

/**
 * 只从项目根目录的 .env.local 读取配置。
 * - 不覆盖进程里已存在的环境变量（dotenv 默认行为）。
 * - 不打印、不记录任何凭据值。
 */
loadDotenv({ path: '.env.local', quiet: true });

const databaseUrl = process.env.DATABASE_URL?.trim();

if (!databaseUrl) {
	const message = [
		'缺少 DATABASE_URL 环境变量，Drizzle Kit 无法确定要连接的数据库。',
		'',
		'请按以下步骤处理：',
		'  1. 复制项目根目录的 .env.example 为 .env.local',
		'  2. 在 .env.local 中填写 DATABASE_URL（该文件已被 .gitignore 忽略）',
		'  3. 重新执行 drizzle-kit 命令',
		'',
		'格式：DATABASE_URL=postgres://<用户>:<密码>@<主机>:5432/<数据库名>?sslmode=require',
		'',
		'注意：DATABASE_URL 仅限服务端使用，不要加 PUBLIC_ 前缀，也不要提交到 Git。'
	].join('\n');

	throw new Error(message);
}

export default defineConfig({
	dialect: 'postgresql',
	schema: './src/lib/server/db/schema.ts',
	out: './drizzle',
	dbCredentials: {
		url: databaseUrl
	}
});
