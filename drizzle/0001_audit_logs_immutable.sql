-- 审计日志只增不改：禁止 UPDATE / DELETE
-- 说明：SQLite 默认允许改表，这里用触发器强制不可变。
-- 需要数据库连接启用 PRAGMA foreign_keys = ON（已由 src/lib/server/db/index.ts 设置）。

CREATE TRIGGER `audit_logs_no_update`
BEFORE UPDATE ON `audit_logs`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'audit_logs is append-only: UPDATE is not allowed');
END;
--> statement-breakpoint
CREATE TRIGGER `audit_logs_no_delete`
BEFORE DELETE ON `audit_logs`
FOR EACH ROW
BEGIN
	SELECT RAISE(ABORT, 'audit_logs is append-only: DELETE is not allowed');
END;
