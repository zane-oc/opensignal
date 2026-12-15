import { newId } from '../db/id';
import type { DbClient } from '../db/client';
import { auditLogs } from '../db/schema';
import type { AuthActor } from '../auth/policy';

export interface RequestContext {
	ipHash?: string | null;
	userAgentHash?: string | null;
	requestId?: string | null;
}

export interface RecordAuditInput {
	actor: AuthActor | null;
	action: string;
	targetType?: string | null;
	targetId?: string | null;
	before?: unknown;
	after?: unknown;
	context?: RequestContext;
}

function toJson(value: unknown): string | null {
	if (value === undefined || value === null) return null;
	try {
		return JSON.stringify(value);
	} catch {
		return null;
	}
}

/** 审计日志只增不改；数据库触发器会拒绝 UPDATE / DELETE。 */
export async function recordAudit(db: DbClient, input: RecordAuditInput): Promise<void> {
	await db.insert(auditLogs).values({
		id: newId(),
		actorId: input.actor?.id ?? null,
		actorRole: input.actor?.role ?? null,
		action: input.action,
		targetType: input.targetType ?? null,
		targetId: input.targetId ?? null,
		beforeJson: toJson(input.before),
		afterJson: toJson(input.after),
		ipHash: input.context?.ipHash ?? null,
		userAgentHash: input.context?.userAgentHash ?? null,
		requestId: input.context?.requestId ?? null,
		createdAt: new Date()
	});
}
