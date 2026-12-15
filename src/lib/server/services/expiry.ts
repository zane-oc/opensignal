import { and, eq, isNotNull, lte } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import { newId } from '../db/id';
import { eventUpdates, events } from '../db/schema';
import { recordAudit } from './audit';

/**
 * 把已到公开有效期的事件标记为 expired，并写入一条时间线记录。
 * - 幂等：只有 status 仍为 published 且 expires_at 已到期时才会更新。
 * - 状态更新与时间线记录在同一事务中完成，进程中断不会留下重复记录。
 * - 不删除事件历史数据。
 */
export async function expireDueEvents(
	db: DbClient,
	now: Date = new Date()
): Promise<number> {
	const due = await db
		.select({ id: events.id })
		.from(events)
		.where(
			and(
				eq(events.status, 'published'),
				isNotNull(events.expiresAt),
				lte(events.expiresAt, now)
			)
		)
		.limit(1000);
	if (due.length === 0) return 0;

	let expired = 0;
	await db.transaction(async (txRaw) => {
		const tx = txRaw as unknown as DbClient;
		for (const item of due) {
			const updated = await tx
				.update(events)
				.set({ status: 'expired', updatedAt: now })
				.where(
					and(
						eq(events.id, item.id),
						eq(events.status, 'published'),
						isNotNull(events.expiresAt),
						lte(events.expiresAt, now)
					)
				)
				.returning({ id: events.id });
			if (updated.length === 0) continue;
			await tx.insert(eventUpdates).values({
				id: newId(),
				eventId: item.id,
				authorId: null,
				updateType: 'status_change',
				title: '事件已过期',
				body: '事件已达到最长公开有效期，系统将其标记为过期。历史记录继续保留。',
				prevStatus: 'published',
				newStatus: 'expired',
				isPinned: false,
				createdAt: now,
				updatedAt: now
			});
			await recordAudit(tx, {
				actor: null,
				action: 'event.expire',
				targetType: 'event',
				targetId: item.id,
				before: { status: 'published' },
				after: { status: 'expired', expiredAt: Math.floor(now.getTime() / 1000) }
			});
			expired += 1;
		}
	});
	return expired;
}
