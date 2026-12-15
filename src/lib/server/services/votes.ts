import { and, eq, sql } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import { newId } from '../db/id';
import { eventVotes, events, VOTE_STANCES } from '../db/schema';
import { requireActor, type AuthActor } from '../auth/policy';
import { AppError } from '../errors';
import { parseInput } from '../validators/common';
import { voteSchema } from '../validators/vote';
import { recordAudit, type RequestContext } from './audit';

export interface VoteSummaryDto {
	support: number;
	oppose: number;
	unsure: number;
	total: number;
	myVote: { stance: string; reason: string | null } | null;
	notice: string;
}

export const VOTE_NOTICE =
	'以上仅为社区立场分布，不代表事实核实结论；证据真实性由独立审核流程判断。';

type Stance = (typeof VOTE_STANCES)[number];

export async function getVoteSummary(
	db: DbClient,
	eventId: string,
	actor: AuthActor | null = null
): Promise<VoteSummaryDto> {
	const rows = await db
		.select({ stance: eventVotes.stance, count: sql<number>`count(*)` })
		.from(eventVotes)
		.where(eq(eventVotes.eventId, eventId))
		.groupBy(eventVotes.stance);
	const counts: Record<Stance, number> = { support: 0, oppose: 0, unsure: 0 };
	for (const row of rows) {
		if (row.stance in counts) counts[row.stance as Stance] = Number(row.count ?? 0);
	}
	let myVote: VoteSummaryDto['myVote'] = null;
	if (actor) {
		const mine = await db
			.select({ stance: eventVotes.stance, reason: eventVotes.reason })
			.from(eventVotes)
			.where(and(eq(eventVotes.eventId, eventId), eq(eventVotes.userId, actor.id)))
			.limit(1);
		if (mine[0]) myVote = { stance: mine[0].stance, reason: mine[0].reason };
	}
	return {
		...counts,
		total: counts.support + counts.oppose + counts.unsure,
		myVote,
		notice: VOTE_NOTICE
	};
}

export async function voteOnEvent(
	db: DbClient,
	actor: AuthActor | null,
	eventId: string,
	input: unknown,
	context?: RequestContext,
	now: Date = new Date()
): Promise<VoteSummaryDto> {
	const current = requireActor(actor);
	const data = parseInput(voteSchema, input);
	const eventRows = await db.select().from(events).where(eq(events.id, eventId)).limit(1);
	const event = eventRows[0];
	if (!event || event.deletedAt) throw new AppError('NOT_FOUND', '事件不存在', 404);
	if (event.status !== 'published' || (event.expiresAt && event.expiresAt.getTime() <= now.getTime())) {
		throw new AppError('EVENT_NOT_OPEN', '事件已过期或被隐藏，暂不能投票', 409);
	}
	if (event.authorId === current.id) {
		throw new AppError('SELF_VOTE_FORBIDDEN', '事件作者不能给自己的事件投票', 403);
	}
	if (event.isLocked) throw new AppError('EVENT_LOCKED', '事件已锁定，暂不能投票', 409);

	const existing = (
		await db
			.select()
			.from(eventVotes)
			.where(and(eq(eventVotes.eventId, eventId), eq(eventVotes.userId, current.id)))
			.limit(1)
	)[0];
	const same = existing && existing.stance === data.stance && (existing.reason ?? null) === (data.reason ?? null);
	if (!same) {
		await db.transaction(async (txRaw) => {
			const tx = txRaw as unknown as DbClient;
			// 依赖 (event_id, user_id) 唯一索引，只允许每个账户保留一张有效投票
			await tx
				.insert(eventVotes)
				.values({
					id: newId(),
					eventId,
					userId: current.id,
					stance: data.stance,
					reason: data.reason ?? null,
					createdAt: now,
					updatedAt: now
				})
				.onConflictDoUpdate({
					target: [eventVotes.eventId, eventVotes.userId],
					set: {
						stance: data.stance,
						reason: data.reason ?? null,
						updatedAt: now
					}
				});
			await recordAudit(tx, {
				actor: current,
				action: existing ? 'vote.change' : 'vote.create',
				targetType: 'event',
				targetId: eventId,
				before: existing ? { stance: existing.stance, reason: existing.reason } : null,
				after: { stance: data.stance, reason: data.reason ?? null },
				context
			});
		});
	}
	return getVoteSummary(db, eventId, current);
}
