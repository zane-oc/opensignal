/**
 * 初始管理员 / 角色引导脚本（需要服务器 Shell 权限，不是 Web 接口）。
 *
 * 用法：
 *   pnpm role <handle> admin
 *   pnpm role <handle> moderator
 *   pnpm role <handle> member
 *
 * 先通过 /register 使用 Passkey 正常注册账户，再由运维人员执行本脚本授予初始管理员角色。
 * 脚本会写入 audit_logs（actor_id 为 NULL 的系统操作）。
 */
import { db } from '../src/lib/server/db';
import { setUserRoleByHandle } from '../src/lib/server/services/bootstrap';
import { isAppError } from '../src/lib/server/errors';

const [handleArg, roleArg] = process.argv.slice(2);
if (!handleArg || !roleArg) {
	console.error('用法：pnpm role <handle> <member|moderator|admin>');
	process.exit(1);
}

try {
	const result = await setUserRoleByHandle(db, handleArg, roleArg);
	if (result.changed) {
		console.log(
			`已将 @${result.handle} 的角色从 ${result.from} 变更为 ${result.to}。请重新登录以刷新会话角色。`
		);
	} else {
		console.log(`用户 @${result.handle} 已经是 ${result.to}，没有修改。`);
	}
	process.exit(0);
} catch (error) {
	console.error(isAppError(error) ? error.message : error);
	process.exit(1);
}
