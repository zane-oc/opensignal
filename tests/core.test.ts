import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import {
	auditLogs,
	eventCategories,
	eventComments,
	eventEvidence,
	eventReports,
	eventUpdates,
	eventVotes,
	events,
	moderationActions,
	notifications,
	users
} from '../src/lib/server/db/schema';
import {
	createTestContext,
	eventInput,
	makeJpegWithExif,
	makePngWithExif
} from './helpers';
import type { TestClient, TestDb } from './helpers';
import { createEvent, getEventDetail, listEventUpdates, listEvents, updateEvent } from '../src/lib/server/services/events';
import { createEvidence, listEvidence, submitEvidenceFile, updateEvidenceStatus, getEvidenceFileAccess } from '../src/lib/server/services/evidence';
import { createComment, deleteComment } from '../src/lib/server/services/comments';
import { getVoteSummary, voteOnEvent } from '../src/lib/server/services/votes';
import { createReport, getReportDetailForModeration, handleReport } from '../src/lib/server/services/reports';
import {
	addModerationNote,
	banUser,
	changeUserRole,
	setEventStatus,
	unbanUser,
	warnUser
} from '../src/lib/server/services/moderation';
import { createCategory, updateCategory } from '../src/lib/server/services/categories';
import { listNotifications, markNotificationRead, createNotification } from '../src/lib/server/services/notifications';
import { expireDueEvents } from '../src/lib/server/services/expiry';
import { createSession, validateSession, revokeSession } from '../src/lib/server/services/auth';
import { recordAudit } from '../src/lib/server/services/audit';
import { LocalStorageAdapter, prepareUploadFile } from '../src/lib/server/files/storage';
import { anonymizeAccount } from '../src/lib/server/services/account';
import { RateLimiter } from '../src/lib/server/security/rate-limit';
import { ImageCaptchaProvider } from '../src/lib/server/security/captcha';
import { join } from 'node:path';

process.env.SESSION_SECRET = 'test-session-secret-at-least-32-characters-long';

let ctx: Awaited<ReturnType<typeof createTestContext>>;
let db: TestDb;
let client: TestClient;

async function makeEvent(actor: 'author' | 'member' = 'author', overrides: Record<string, unknown> = {}) {
	return createEvent(db, ctx.actors[actor], eventInput(ctx.categoryId, overrides));
}

beforeEach(async () => {
	ctx = await createTestContext();
	db = ctx.db;
	client = ctx.client;
});

afterEach(async () => {
	await ctx.cleanup();
});

describe('账户与权限边界', () => {
	it('拒绝未登录写入事件、评论、投票、举报和证据', async () => {
		const event = await makeEvent();
		await expect(
			createEvent(db, null, eventInput(ctx.categoryId))
		).rejects.toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });
		await expect(
			createComment(db, null, event.id, { body: '未登录评论' })
		).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
		await expect(
			voteOnEvent(db, null, event.id, { stance: 'support' })
		).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
		await expect(
			createReport(db, null, { targetType: 'event', targetId: event.id, reason: 'spam' })
		).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
		await expect(
			createEvidence(db, null, event.id, { evidenceType: 'link', sourceUrl: 'https://example.org' })
		).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
	});

	it('普通用户不能执行 moderator 操作，moderator 不能封禁账户', async () => {
		const event = await makeEvent();
		await expect(
			setEventStatus(db, ctx.actors.member, event.id, { status: 'hidden', reason: '越权隐藏' })
		).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
		await expect(
			banUser(db, ctx.actors.moderator, ctx.actors.member.id, { reason: '越权封禁' })
		).rejects.toMatchObject({ code: 'FORBIDDEN' });
		const target = (await db.select().from(users).where(eq(users.id, ctx.actors.member.id)))[0];
		expect(target.status).toBe('active');
	});

	it('用户不能修改其他人的事件，作者修改会记录时间线与审计', async () => {
		const event = await makeEvent();
		const input = eventInput(ctx.categoryId, {
			title: '作者修改后的标题',
			expiryDays: undefined,
			confirmDuplicate: true
		});
		await expect(updateEvent(db, ctx.actors.other, event.id, input)).rejects.toMatchObject({
			code: 'FORBIDDEN'
		});
		const updated = await updateEvent(db, ctx.actors.author, event.id, input);
		expect(updated.title).toBe('作者修改后的标题');
		expect(updated.expiresAt).toBe(event.expiresAt);
		const updates = await listEventUpdates(db, event.id);
		expect(updates.some((u) => u.updateType === 'correction')).toBe(true);
		const audits = await db
			.select()
			.from(auditLogs)
			.where(and(eq(auditLogs.action, 'event.update'), eq(auditLogs.targetId, event.id)));
		expect(audits.length).toBe(1);
	});

	it('用户不能读取或标记其他人的私有通知', async () => {
		await createNotification(db, {
			userId: ctx.actors.author.id,
			type: 'system',
			title: '作者私有通知',
			body: '仅作者可见'
		});
		await createNotification(db, {
			userId: ctx.actors.member.id,
			type: 'system',
			title: '成员私有通知',
			body: '仅成员可见'
		});
		const authorList = await listNotifications(db, ctx.actors.author, {});
		expect(authorList.items.map((n) => n.title)).toEqual(['作者私有通知']);
		expect(authorList.unread).toBe(1);
		const memberNotice = (await db.select().from(notifications).where(eq(notifications.userId, ctx.actors.member.id)))[0];
		await expect(
			markNotificationRead(db, ctx.actors.author, memberNotice.id)
		).rejects.toMatchObject({ code: 'NOT_FOUND' });
		const memberNoticeRow = (await db.select().from(notifications).where(eq(notifications.id, memberNotice.id)))[0];
		expect(memberNoticeRow.readAt).toBeNull();
	});
});

describe('事件创建与公开查询', () => {
	it('正常创建事件并生成创建记录与审计日志', async () => {
		const created = await makeEvent();
		expect(created.status).toBe('published');
		expect(created.evidenceStatus).toBe('unverified');
		expect(created.publishedAt).toBeTruthy();
		expect(created.expiresAt).toBeTruthy();
		const updates = await listEventUpdates(db, created.id);
		expect(updates.length).toBe(1);
		expect(updates[0].updateType).toBe('created');
		const audits = await db.select().from(auditLogs).where(eq(auditLogs.action, 'event.create'));
		expect(audits.length).toBe(1);
		const list = await listEvents(db, {});
		expect(list.items.map((e) => e.id)).toContain(created.id);
	});

	it('拒绝非法标题、正文、经纬度、来源类型与超过365天的有效期', async () => {
		await expect(
			createEvent(db, ctx.actors.author, eventInput(ctx.categoryId, { title: 'a' }))
		).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
		await expect(
			createEvent(db, ctx.actors.author, eventInput(ctx.categoryId, { body: '太短' }))
		).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
		await expect(
			createEvent(db, ctx.actors.author, eventInput(ctx.categoryId, { latitude: 91 }))
		).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
		await expect(
			createEvent(db, ctx.actors.author, eventInput(ctx.categoryId, { longitude: -181 }))
		).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
		await expect(
			createEvent(db, ctx.actors.author, eventInput(ctx.categoryId, { sourceType: 'rumor' }))
		).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
		await expect(
			createEvent(db, ctx.actors.author, eventInput(ctx.categoryId, { expiryDays: 366 }))
		).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
	});

	it('敏感事件坐标模糊且不保存精确坐标', async () => {
		const created = await makeEvent('author', {
			isSensitive: true,
			latitude: 35.6895,
			longitude: 139.6917,
			locationPrecision: 'exact'
		});
		expect(created.latitude).toBeCloseTo(35.7, 5);
		expect(created.longitude).toBeCloseTo(139.7, 5);
		expect(created.latitude).not.toBe(35.6895);
		expect(created.locationPrecision).toBe('city');
		const row = (await db.select().from(events).where(eq(events.id, created.id)))[0];
		expect(row.latitude).not.toBe(35.6895);
	});

	it('重复事件提供提示而不是自动删除，确认后可以创建', async () => {
		const first = await makeEvent('author', { title: '东京湾附近发生强烈地震海啸警报' });
		await expect(
			createEvent(
				db,
				ctx.actors.author,
				eventInput(ctx.categoryId, {
					title: '东京湾附近发生强烈地震海啸警报',
					confirmDuplicate: false
				})
			)
		).rejects.toMatchObject({ code: 'DUPLICATE_EVENT', status: 409 });
		const firstStillThere = await getEventDetail(db, null, first.id);
		expect(firstStillThere.id).toBe(first.id);
		const second = await makeEvent('author', { title: '东京湾附近发生强烈地震海啸警报' });
		expect(second.id).not.toBe(first.id);
	});

	it('过期事件从默认公开查询隐藏，过期服务幂等且只写一条时间线', async () => {
		const past = new Date(Date.UTC(2025, 0, 1, 0, 0, 0));
		const created = await createEvent(
			db,
			ctx.actors.author,
			eventInput(ctx.categoryId, {
				occurredAt: Math.floor(past.getTime() / 1000) - 3600,
				expiryDays: 30,
				title: '即将过期的历史测试事件'
			}),
			undefined,
			past
		);
		const later = new Date(Date.UTC(2025, 3, 1, 0, 0, 0));
		const hidden = await listEvents(db, {}, later);
		expect(hidden.items.map((e) => e.id)).not.toContain(created.id);
		const changed = await expireDueEvents(db, later);
		expect(changed).toBe(1);
		expect(await expireDueEvents(db, later)).toBe(0);
		const row = (await db.select().from(events).where(eq(events.id, created.id)))[0];
		expect(row.status).toBe('expired');
		const timeline = await db
			.select()
			.from(eventUpdates)
			.where(and(eq(eventUpdates.eventId, created.id), eq(eventUpdates.updateType, 'status_change')));
		expect(timeline.length).toBe(1);
		expect(timeline[0].prevStatus).toBe('published');
		expect(timeline[0].newStatus).toBe('expired');
		const history = await listEvents(db, { status: 'expired' }, later);
		expect(history.items.map((e) => e.id)).toContain(created.id);
		const detail = await getEventDetail(db, null, created.id, later);
		expect(detail.status).toBe('expired');
	});
});

describe('证据系统', () => {
	it('正常提交文字/链接证据并记录时间线与通知', async () => {
		const event = await makeEvent();
		const evidence = await createEvidence(db, ctx.actors.member, event.id, {
			evidenceType: 'link',
			sourceKind: 'remote_observation',
			title: '公开报道链接',
			description: '来自公开媒体的报道',
			sourceUrl: 'https://example.org/report'
		});
		expect(evidence.verificationStatus).toBe('unverified');
		expect(evidence.sourceKind).toBe('remote_observation');
		const list = await listEvidence(db, event.id);
		expect(list.length).toBe(1);
		const updates = await listEventUpdates(db, event.id);
		expect(updates.some((u) => u.updateType === 'evidence_added')).toBe(true);
		const authorNotices = await listNotifications(db, ctx.actors.author, {});
		expect(authorNotices.items.some((n) => n.type === 'event_update')).toBe(true);
	});

	it('证据状态更新有权限控制，记录核实人、时间与说明，且不自动修改事件核实状态', async () => {
		const event = await makeEvent();
		const evidence = await createEvidence(db, ctx.actors.member, event.id, {
			evidenceType: 'testimony',
			description: '我看到了相关情况'
		});
		await expect(
			updateEvidenceStatus(db, ctx.actors.member, evidence.id, { status: 'verified', note: '自证' })
		).rejects.toMatchObject({ code: 'FORBIDDEN' });
		const updated = await updateEvidenceStatus(db, ctx.actors.moderator, evidence.id, {
			status: 'verified',
			note: '已核对原始来源',
			internalNote: '内部核实记录'
		});
		expect(updated.verificationStatus).toBe('verified');
		expect(updated.verifiedBy?.displayName).toBe('审核员');
		expect(updated.verifiedAt).toBeTruthy();
		expect(updated.verificationNote).toBe('已核对原始来源');
		const eventRow = (await db.select().from(events).where(eq(events.id, event.id)))[0];
		expect(eventRow.evidenceStatus).toBe('unverified');
		const actions = await db
			.select()
			.from(moderationActions)
			.where(and(eq(moderationActions.targetType, 'evidence'), eq(moderationActions.targetId, evidence.id)));
		expect(actions.some((a) => a.action === 'set_evidence_status')).toBe(true);
		const notices = await listNotifications(db, ctx.actors.member, {});
		expect(notices.items.some((n) => n.type === 'evidence_verified')).toBe(true);
	});

	it('非法证据来源类型被拒绝', async () => {
		const event = await makeEvent();
		await expect(
			createEvidence(db, ctx.actors.member, event.id, {
				evidenceType: 'testimony',
				description: '测试文字',
				sourceKind: 'rumor'
			})
		).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
	});

	it('非法文件类型和超过20MB文件被拒绝，危险 SVG 不会落盘', async () => {
		const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
		expect(() => prepareUploadFile(svg)).toThrowError(/不支持的文件类型/);
		expect(() => prepareUploadFile(new Uint8Array(20 * 1024 * 1024 + 1))).toThrowError(/20MB/);
		expect(() => prepareUploadFile(new Uint8Array(0))).toThrowError(/为空/);
	});

	it('图片在写入前清除 EXIF/GPS，文件内容与尺寸可验证', async () => {
		const jpeg = makeJpegWithExif();
		const prepared = prepareUploadFile(jpeg);
		expect(prepared.mimeType).toBe('image/jpeg');
		expect(prepared.sanitized).toBe(true);
		expect(prepared.width).toBe(48);
		expect(prepared.height).toBe(64);
		const text = Buffer.from(prepared.data).toString('latin1');
		expect(text).not.toContain('Exif');
		expect(text).not.toContain('GPSLatitude');
		expect(prepared.data.length).toBeLessThan(jpeg.length);
		const png = prepareUploadFile(makePngWithExif());
		expect(png.mimeType).toBe('image/png');
		expect(Buffer.from(png.data).toString('latin1')).not.toContain('eXIf');
		expect(png.width).toBe(1);
		expect(png.height).toBe(1);
	});

	it('正常上传文件证据到本地存储，并通过受控访问读取清洗后的文件', async () => {
		const event = await makeEvent();
		const storage = new LocalStorageAdapter(join(ctx.dir, 'uploads'));
		const evidence = await submitEvidenceFile(
			db,
			ctx.actors.member,
			event.id,
			{ title: '现场照片', description: '手机拍摄', sourceKind: 'witness' },
			makeJpegWithExif(),
			storage
		);
		expect(evidence.mimeType).toBe('image/jpeg');
		expect(evidence.fileUrl).toMatch(/^\/api\/files\/[a-f0-9]+$/);
		const row = (await db.select().from(eventEvidence).where(eq(eventEvidence.id, evidence.id)))[0];
		const saved = await storage.get(row.storageKey!);
		expect(Buffer.from(saved).toString('latin1')).not.toContain('Exif');
		const access = await getEvidenceFileAccess(db, null, row.storageKey!);
		expect(access.mimeType).toBe('image/jpeg');
		const rawDiskPathVisible = JSON.stringify(evidence).includes(row.storageKey!);
		expect(rawDiskPathVisible).toBe(true); // 仅暴露随机访问 key，不暴露本地磁盘路径
		expect(JSON.stringify(evidence)).not.toContain(join(ctx.dir, 'uploads'));
	});
});

describe('评论与投票', () => {
	it('正常评论与回复，最多3层，拒绝第四层、跨事件回复和非法父评论', async () => {
		const event = await makeEvent();
		const event2 = await makeEvent('author', {
			title: '第二个完全不同的测试事件描述',
			occurredAt: Math.floor(Date.now() / 1000) - 7200
		});
		const root = await createComment(db, ctx.actors.member, event.id, { body: '第一层评论' });
		expect(root.depth).toBe(0);
		const reply = await createComment(db, ctx.actors.other, event.id, {
			body: '第二层回复',
			parentId: root.id
		});
		expect(reply.depth).toBe(1);
		const reply2 = await createComment(db, ctx.actors.member, event.id, {
			body: '第三层回复',
			parentId: reply.id
		});
		expect(reply2.depth).toBe(2);
		await expect(
			createComment(db, ctx.actors.other, event.id, { body: '第四层', parentId: reply2.id })
		).rejects.toMatchObject({ code: 'MAX_COMMENT_DEPTH' });
		await expect(
			createComment(db, ctx.actors.other, event2.id, { body: '跨事件回复', parentId: root.id })
		).rejects.toMatchObject({ code: 'CROSS_EVENT_REPLY' });
		await expect(
			createComment(db, ctx.actors.other, event.id, { body: '不存在的父评论', parentId: 'not-exist' })
		).rejects.toMatchObject({ code: 'INVALID_PARENT' });
		const ownComment = await createComment(db, ctx.actors.author, event.id, { body: '作者评论自己的事件' });
		expect(ownComment.depth).toBe(0);
		await deleteComment(db, ctx.actors.member, root.id);
		const deleted = (await db.select().from(eventComments).where(eq(eventComments.id, root.id)))[0];
		expect(deleted.status).toBe('deleted');
		expect(deleted.deletedAt).toBeTruthy();
		const child = (await db.select().from(eventComments).where(eq(eventComments.id, reply.id)))[0];
		expect(child).toBeTruthy();
	});

	it('投票支持、反对、不确定；一人一票可修改；作者不能投票；投票不改变真实性状态', async () => {
		const event = await makeEvent();
		const first = await voteOnEvent(db, ctx.actors.member, event.id, { stance: 'support', reason: '看起来合理' });
		expect(first.support).toBe(1);
		expect(first.total).toBe(1);
		const changed = await voteOnEvent(db, ctx.actors.member, event.id, { stance: 'oppose', reason: '需要更多证据' });
		expect(changed.support).toBe(0);
		expect(changed.oppose).toBe(1);
		expect(changed.total).toBe(1);
		expect(changed.myVote?.stance).toBe('oppose');
		const rows = await db.select().from(eventVotes).where(eq(eventVotes.eventId, event.id));
		expect(rows.length).toBe(1);
		const audits = await db
			.select()
			.from(auditLogs)
			.where(and(eq(auditLogs.targetType, 'event'), eq(auditLogs.targetId, event.id)));
		expect(audits.filter((a) => a.action.startsWith('vote.')).length).toBe(2);
		await expect(
			voteOnEvent(db, ctx.actors.author, event.id, { stance: 'support' })
		).rejects.toMatchObject({ code: 'SELF_VOTE_FORBIDDEN' });
		const summary = await getVoteSummary(db, event.id, ctx.actors.member);
		expect(summary.notice).toContain('不代表事实核实结论');
		const eventRow = (await db.select().from(events).where(eq(events.id, event.id)))[0];
		expect(eventRow.evidenceStatus).toBe('unverified');
	});
});

describe('举报、审核与审计', () => {
	it('正常举报与重复举报限制', async () => {
		const event = await makeEvent();
		const report = await createReport(db, ctx.actors.member, {
			targetType: 'event',
			targetId: event.id,
			reason: 'misinformation',
			details: '信息缺少来源'
		});
		expect(report.id).toBeTruthy();
		await expect(
			createReport(db, ctx.actors.member, {
				targetType: 'event',
				targetId: event.id,
				reason: 'spam'
			})
		).rejects.toMatchObject({ code: 'DUPLICATE_REPORT', status: 409 });
		const rows = await db.select().from(eventReports).where(eq(eventReports.id, report.id));
		expect(rows.length).toBe(1);
	});

	it('moderator 可以隐藏违规内容、处理举报、添加内部备注并留下审计记录；普通用户看不到内部备注', async () => {
		const event = await makeEvent();
		const report = await createReport(db, ctx.actors.member, {
			targetType: 'event',
			targetId: event.id,
			reason: 'misinformation',
			details: '可疑内容'
		});
		const handled = await handleReport(db, ctx.actors.moderator, report.id, {
			decision: 'resolve',
			resolutionNote: '已核实为违规内容并隐藏',
			internalNote: '内部备注：重复违规',
			hideContent: true
		});
		expect(handled.status).toBe('resolved');
		const eventRow = (await db.select().from(events).where(eq(events.id, event.id)))[0];
		expect(eventRow.status).toBe('hidden');
		const timeline = await db
			.select()
			.from(eventUpdates)
			.where(and(eq(eventUpdates.eventId, event.id), eq(eventUpdates.updateType, 'moderation_action')));
		expect(timeline.length).toBe(1);
		expect(timeline[0].prevStatus).toBe('published');
		expect(timeline[0].newStatus).toBe('hidden');
		const hideActions = await db
			.select()
			.from(moderationActions)
			.where(and(eq(moderationActions.targetType, 'event'), eq(moderationActions.targetId, event.id)));
		expect(hideActions.some((a) => a.action === 'hide')).toBe(true);
		const reportActions = await db
			.select()
			.from(moderationActions)
			.where(and(eq(moderationActions.targetType, 'report'), eq(moderationActions.targetId, report.id)));
		expect(reportActions.some((a) => a.action === 'resolve_report' && a.internalNote === '内部备注：重复违规')).toBe(true);
		const audits = await db.select().from(auditLogs);
		expect(audits.some((a) => a.action === 'moderation.hide')).toBe(true);
		expect(audits.some((a) => a.action === 'report.resolve')).toBe(true);
		await addModerationNote(db, ctx.actors.moderator, report.id, { note: '补充内部备注' });
		const detail = await getReportDetailForModeration(db, ctx.actors.moderator, report.id);
		expect(detail.actions.some((a) => a.action === 'note' && a.internalNote === '补充内部备注')).toBe(true);
		expect(detail.actions.some((a) => a.internalNote === '内部备注：重复违规')).toBe(true);
		await expect(
			getReportDetailForModeration(db, ctx.actors.member, report.id)
		).rejects.toMatchObject({ code: 'FORBIDDEN' });
		const reporterNotices = await listNotifications(db, ctx.actors.member, {});
		expect(reporterNotices.items.some((n) => n.type === 'report_resolved' && n.body === '已核实为违规内容并隐藏')).toBe(true);
	});

	it('admin 可以封禁与解除封禁，操作写入 moderation_actions 与 audit_logs', async () => {
		await banUser(db, ctx.actors.admin, ctx.actors.member.id, {
			reason: '多次严重违规',
			internalNote: '管理员封禁记录'
		});
		const banned = (await db.select().from(users).where(eq(users.id, ctx.actors.member.id)))[0];
		expect(banned.status).toBe('suspended');
		expect(banned.suspensionReason).toBe('多次严重违规');
		const actions = await db
			.select()
			.from(moderationActions)
			.where(and(eq(moderationActions.targetType, 'user'), eq(moderationActions.targetId, ctx.actors.member.id)));
		expect(actions.some((a) => a.action === 'ban' && a.internalNote === '管理员封禁记录')).toBe(true);
		const audits = await db.select().from(auditLogs).where(eq(auditLogs.action, 'user.ban'));
		expect(audits.length).toBe(1);
		await unbanUser(db, ctx.actors.admin, ctx.actors.member.id, '申诉通过');
		const active = (await db.select().from(users).where(eq(users.id, ctx.actors.member.id)))[0];
		expect(active.status).toBe('active');
	});

	it('moderator 可以警告用户，警告产生通知和审核记录', async () => {
		await warnUser(db, ctx.actors.moderator, ctx.actors.member.id, {
			reason: '请注意社区规范',
			internalNote: '首次警告'
		});
		const actions = await db
			.select()
			.from(moderationActions)
			.where(eq(moderationActions.targetId, ctx.actors.member.id));
		expect(actions.some((a) => a.action === 'warn')).toBe(true);
		const notices = await listNotifications(db, ctx.actors.member, {});
		expect(notices.items.some((n) => n.type === 'moderation' && n.body === '请注意社区规范')).toBe(true);
	});

	it('只有 admin 可以管理 moderator 角色，变更写入审核与审计记录', async () => {
		await expect(
			changeUserRole(db, ctx.actors.moderator, ctx.actors.member.id, { role: 'moderator' })
		).rejects.toMatchObject({ code: 'FORBIDDEN' });
		await changeUserRole(db, ctx.actors.admin, ctx.actors.member.id, {
			role: 'moderator',
			reason: '协助社区审核'
		});
		const target = (await db.select().from(users).where(eq(users.id, ctx.actors.member.id)))[0];
		expect(target.role).toBe('moderator');
		const actions = await db
			.select()
			.from(moderationActions)
			.where(and(eq(moderationActions.targetId, ctx.actors.member.id), eq(moderationActions.action, 'role_change')));
		expect(actions.length).toBe(1);
		const audits = await db.select().from(auditLogs).where(eq(auditLogs.action, 'user.role_change'));
		expect(audits.length).toBe(1);
		await expect(
			changeUserRole(db, ctx.actors.admin, ctx.actors.admin.id, { role: 'member' })
		).rejects.toMatchObject({ code: 'FORBIDDEN' });
	});

	it('只有 admin 可以创建和更新事件分类，变更写入审核与审计记录', async () => {
		await expect(
			createCategory(db, ctx.actors.moderator, {
				slug: 'forbidden_category',
				nameZh: '越权分类',
				sortOrder: 200,
				isActive: true
			})
		).rejects.toMatchObject({ code: 'FORBIDDEN' });
		const created = await createCategory(db, ctx.actors.admin, {
			slug: 'cyber_incident',
			nameZh: '网络安全事件',
			nameEn: 'Cyber Incidents',
			color: '#22d3ee',
			sortOrder: 110,
			isActive: true
		});
		expect(created.isActive).toBe(true);
		const updated = await updateCategory(db, ctx.actors.admin, created.id, {
			slug: 'cyber_incident',
			nameZh: '网络安全事件',
			nameEn: 'Cyber Incidents',
			color: '#22d3ee',
			sortOrder: 120,
			isActive: false
		});
		expect(updated.isActive).toBe(false);
		expect(updated.sortOrder).toBe(120);
		const all = await db.select().from(eventCategories);
		expect(all.length).toBe(11);
		const actions = await db
			.select()
			.from(moderationActions)
			.where(eq(moderationActions.targetType, 'category'));
		expect(actions.length).toBe(2);
		const audits = await db.select().from(auditLogs);
		expect(audits.some((a) => a.action === 'category.create')).toBe(true);
		expect(audits.some((a) => a.action === 'category.update')).toBe(true);
	});

	it('审计日志的 UPDATE 与 DELETE 被数据库触发器拒绝', async () => {
		await recordAudit(db, {
			actor: ctx.actors.author,
			action: 'test.immutable',
			targetType: 'event',
			targetId: 'test-target'
		});
		const row = (await client.execute('select id from audit_logs limit 1')).rows[0] as { id: string };
		await expect(
			client.execute({ sql: 'update audit_logs set action = ? where id = ?', args: ['changed', row.id] })
		).rejects.toThrow(/append-only/);
		await expect(
			client.execute({ sql: 'delete from audit_logs where id = ?', args: [row.id] })
		).rejects.toThrow(/append-only/);
		const count = (await client.execute('select count(*) as n from audit_logs')).rows[0] as { n: number };
		expect(Number(count.n)).toBe(1);
	});
});

describe('会话与基础 SQLite 完整性', () => {
	it('会话令牌只以哈希保存，撤销后失效', async () => {
		const created = await createSession(db, {
			userId: ctx.actors.author.id,
			credentialId: null,
			ipHash: 'hashed-ip'
		});
		const validated = await validateSession(db, created.token);
		expect(validated?.actor.id).toBe(ctx.actors.author.id);
		const stored = (await client.execute({ sql: 'select token_hash from user_sessions where id = ?', args: [created.sessionId] })).rows[0] as { token_hash: string };
		expect(stored.token_hash).not.toBe(created.token);
		expect(stored.token_hash.length).toBe(64);
		await revokeSession(db, created.token);
		expect(await validateSession(db, created.token)).toBeNull();
		expect(await validateSession(db, 'invalid-token')).toBeNull();
	});

	it('初始化的 10 个事件分类幂等，不产生重复', async () => {
		const rows = await db.select().from(eventCategories);
		expect(rows.length).toBe(10);
		const secondRun = await import('../src/lib/server/services/seed');
		const inserted = await secondRun.seedDefaultCategories(db);
		expect(inserted).toBe(0);
		const after = await db.select().from(eventCategories);
		expect(after.length).toBe(10);
	});

	it('账户匿名化清除个人信息、撤销会话、保留历史事件与审计且不删除用户行', async () => {
		const event = await createEvent(
			db,
			ctx.actors.member,
			eventInput(ctx.categoryId, { title: '成员发布并保留的历史事件' })
		);
		await createNotification(db, {
			userId: ctx.actors.member.id,
			type: 'system',
			title: '将被清理的通知'
		});
		const session = await createSession(db, {
			userId: ctx.actors.member.id,
			credentialId: null
		});
		await anonymizeAccount(db, ctx.actors.member, {
			handleConfirmation: 'member',
			understand: true
		});
		const row = (await db.select().from(users).where(eq(users.id, ctx.actors.member.id)))[0];
		expect(row).toBeTruthy();
		expect(row.status).toBe('deleted');
		expect(row.anonymizedAt).toBeTruthy();
		expect(row.displayName).toBe('已注销用户');
		expect(row.handle.startsWith('deleted-')).toBe(true);
		expect(row.email).toBeNull();
		expect(await validateSession(db, session.token)).toBeNull();
		const memberNotifications = await db
			.select()
			.from(notifications)
			.where(eq(notifications.userId, ctx.actors.member.id));
		expect(memberNotifications.length).toBe(0);
		const audit = await db.select().from(auditLogs).where(eq(auditLogs.action, 'account.anonymize'));
		expect(audit.length).toBe(1);
		const publicEvent = await getEventDetail(db, null, event.id);
		expect(publicEvent.author?.displayName).toBe('已注销用户');
		expect(publicEvent.author?.handle).toBeNull();
		expect(publicEvent.author?.anonymized).toBe(true);
	});

	it('最后一个管理员不能被注销', async () => {
		await expect(
			anonymizeAccount(db, ctx.actors.admin, {
				handleConfirmation: 'admin',
				understand: true
			})
		).rejects.toMatchObject({ code: 'LAST_ADMIN', status: 409 });
	});

	it('限流器在固定窗口内拒绝超限请求，窗口重置后恢复', () => {
		let now = 1_000_000;
		const limiter = new RateLimiter(100, () => now);
		expect(limiter.consume('key', 2, 60_000).allowed).toBe(true);
		expect(limiter.consume('key', 2, 60_000).allowed).toBe(true);
		const blocked = limiter.consume('key', 2, 60_000);
		expect(blocked.allowed).toBe(false);
		expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
		now += 60_001;
		expect(limiter.consume('key', 2, 60_000).allowed).toBe(true);
	});

	it('4位数字图形验证码只在服务端校验，错误答案和过期令牌被拒绝', async () => {
		const provider = new ImageCaptchaProvider();
		const challenge = await provider.issue();
		const svg = Buffer.from(challenge.imageDataUrl!.split(',')[1], 'base64').toString('utf8');
		const code = [...svg.matchAll(/<text[^>]*>(\d)<\/text>/g)].map((m) => m[1]).join('');
		expect(code).toMatch(/^\d{4}$/);
		expect(await provider.verify({ token: challenge.token, answer: code })).toBe(true);
		expect(await provider.verify({ token: challenge.token, answer: '0000' === code ? '1111' : '0000' })).toBe(false);
		expect(await provider.verify({ token: undefined, answer: code })).toBe(false);
		expect(await provider.verify({ token: challenge.token, answer: code }, new Date(Date.now() + 400_000))).toBe(false);
	});
});
