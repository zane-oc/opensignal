import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db } from '../../../lib/server/db';
import { getEventDetail, listEventUpdates, addEventUpdate } from '../../../lib/server/services/events';
import {
	createEvidence,
	listEvidence,
	submitEvidenceFile,
	updateEvidenceStatus
} from '../../../lib/server/services/evidence';
import { createComment, deleteComment, listComments } from '../../../lib/server/services/comments';
import { getVoteSummary, voteOnEvent } from '../../../lib/server/services/votes';
import {
	createReport,
	listOwnReportsForTargets,
	listReportsForEventForStaff
} from '../../../lib/server/services/reports';
import {
	setEventEvidenceStatus,
	setEventStatus
} from '../../../lib/server/services/moderation';
import { isStaff } from '../../../lib/server/auth/policy';
import { AppError, isAppError } from '../../../lib/server/errors';
import { actionFailure, requestMeta, requireCaptchaSuccess } from '../../../lib/server/http';
import { verifyCaptcha } from '../../../lib/server/security/captcha';
import { enforceRateLimit } from '../../../lib/server/security/rate-limit';
import { getStorageAdapter } from '../../../lib/server/files/storage';
import { MAX_EVIDENCE_BYTES } from '../../../lib/server/db/schema';

export const load: PageServerLoad = async ({ params, locals, url }) => {
	const actor = locals.user;
	let event;
	try {
		event = await getEventDetail(db, actor, params.id);
	} catch (err) {
		if (isAppError(err)) throw error(err.status, err.message);
		throw err;
	}
	const staff = isStaff(actor);
	const commentPage = url.searchParams.get('commentPage') ?? '1';
	const [evidence, updates, comments, votes, ownReports, staffReports] = await Promise.all([
		listEvidence(db, event.id, event.isSensitive),
		listEventUpdates(db, event.id),
		listComments(db, event.id, { page: commentPage, pageSize: 10 }, actor),
		getVoteSummary(db, event.id, actor),
		actor ? listOwnReportsForTargets(db, actor, event.id) : Promise.resolve([]),
		staff ? listReportsForEventForStaff(db, actor, event.id) : Promise.resolve([])
	]);
	return {
		event,
		evidence,
		updates,
		comments,
		votes,
		ownReports,
		staffReports,
		isStaff: staff,
		nowSeconds: Math.floor(Date.now() / 1000)
	};
};

function text(form: FormData, name: string): string {
	const value = form.get(name);
	return typeof value === 'string' ? value : '';
}

export const actions: Actions = {
	vote: async ({ request, locals, params, getClientAddress }) => {
		if (!locals.user) {
			return actionFailure(new AppError('UNAUTHENTICATED', '请先使用 Passkey 登录后投票', 401), {
				intent: 'vote'
			});
		}
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			enforceRateLimit(`vote:${locals.user.id}`, 30, 5 * 60 * 1000);
			enforceRateLimit(`vote-ip:${meta.rateKey}`, 80, 5 * 60 * 1000);
			await voteOnEvent(
				db,
				locals.user,
				params.id,
				{ stance: text(form, 'stance'), reason: text(form, 'reason') },
				meta.context
			);
			return { success: '投票已记录。社区立场分布不是事实核实结果。', intent: 'vote' };
		} catch (err) {
			return actionFailure(err, { intent: 'vote' });
		}
	},

	comment: async ({ request, locals, params, getClientAddress }) => {
		if (!locals.user) {
			return actionFailure(new AppError('UNAUTHENTICATED', '请先使用 Passkey 登录后评论', 401), {
				intent: 'comment'
			});
		}
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			enforceRateLimit(`comment:${locals.user.id}`, 10, 60 * 1000);
			enforceRateLimit(`comment-ip:${meta.rateKey}`, 20, 60 * 1000);
			requireCaptchaSuccess(
				await verifyCaptcha({
					captchaToken: text(form, 'captchaToken'),
					captchaAnswer: text(form, 'captchaAnswer'),
					turnstileToken: text(form, 'turnstileToken')
				})
			);
			await createComment(
				db,
				locals.user,
				params.id,
				{ body: text(form, 'body'), parentId: text(form, 'parentId') },
				meta.context
			);
			return { success: '评论已发布', intent: 'comment' };
		} catch (err) {
			return actionFailure(err, { intent: 'comment' });
		}
	},

	deleteComment: async ({ request, locals, getClientAddress }) => {
		if (!locals.user) {
			return actionFailure(new AppError('UNAUTHENTICATED', '请先登录', 401), { intent: 'comment' });
		}
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			enforceRateLimit(`comment-delete:${locals.user.id}`, 30, 10 * 60 * 1000);
			await deleteComment(db, locals.user, text(form, 'commentId'), meta.context);
			return { success: '评论已删除，讨论上下文已保留', intent: 'comment' };
		} catch (err) {
			return actionFailure(err, { intent: 'comment' });
		}
	},

	textEvidence: async ({ request, locals, params, getClientAddress }) => {
		if (!locals.user) {
			return actionFailure(new AppError('UNAUTHENTICATED', '请先使用 Passkey 登录后提交证据', 401), {
				intent: 'evidence'
			});
		}
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			enforceRateLimit(`evidence:${locals.user.id}`, 20, 60 * 60 * 1000);
			enforceRateLimit(`evidence-ip:${meta.rateKey}`, 40, 60 * 60 * 1000);
			requireCaptchaSuccess(
				await verifyCaptcha({
					captchaToken: text(form, 'captchaToken'),
					captchaAnswer: text(form, 'captchaAnswer'),
					turnstileToken: text(form, 'turnstileToken')
				})
			);
			await createEvidence(
				db,
				locals.user,
				params.id,
				{
					sourceKind: text(form, 'sourceKind'),
					title: text(form, 'title'),
					description: text(form, 'description'),
					sourceUrl: text(form, 'sourceUrl'),
					evidenceType: text(form, 'evidenceType'),
					capturedAt: text(form, 'capturedAt'),
					capturedLatitude: text(form, 'capturedLatitude'),
					capturedLongitude: text(form, 'capturedLongitude')
				},
				meta.context
			);
			return { success: '文字/链接证据已提交，等待核实', intent: 'evidence' };
		} catch (err) {
			return actionFailure(err, { intent: 'evidence' });
		}
	},

	fileEvidence: async ({ request, locals, params, getClientAddress }) => {
		if (!locals.user) {
			return actionFailure(new AppError('UNAUTHENTICATED', '请先使用 Passkey 登录后上传证据', 401), {
				intent: 'evidence'
			});
		}
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			enforceRateLimit(`evidence:${locals.user.id}`, 20, 60 * 60 * 1000);
			enforceRateLimit(`evidence-ip:${meta.rateKey}`, 40, 60 * 60 * 1000);
			requireCaptchaSuccess(
				await verifyCaptcha({
					captchaToken: text(form, 'captchaToken'),
					captchaAnswer: text(form, 'captchaAnswer'),
					turnstileToken: text(form, 'turnstileToken')
				})
			);
			const file = form.get('file');
			if (!file || typeof file !== 'object' || !('arrayBuffer' in file)) {
				throw new AppError('INVALID_FILE', '请选择要上传的文件', 400);
			}
			const upload = file as File;
			if (upload.size === 0) throw new AppError('INVALID_FILE', '文件内容为空', 400);
			if (upload.size > MAX_EVIDENCE_BYTES) {
				throw new AppError('FILE_TOO_LARGE', '单个文件不能超过 20MB', 413);
			}
			const bytes = new Uint8Array(await upload.arrayBuffer());
			await submitEvidenceFile(
				db,
				locals.user,
				params.id,
				{
					sourceKind: text(form, 'sourceKind'),
					title: text(form, 'title'),
					description: text(form, 'description'),
					sourceUrl: text(form, 'sourceUrl'),
					evidenceType: text(form, 'evidenceType'),
					capturedAt: text(form, 'capturedAt'),
					capturedLatitude: text(form, 'capturedLatitude'),
					capturedLongitude: text(form, 'capturedLongitude')
				},
				bytes,
				getStorageAdapter(),
				meta.context
			);
			return { success: '文件证据已提交，已校验真实类型并清除图片元数据', intent: 'evidence' };
		} catch (err) {
			return actionFailure(err, { intent: 'evidence' });
		}
	},

	report: async ({ request, locals, getClientAddress }) => {
		if (!locals.user) {
			return actionFailure(new AppError('UNAUTHENTICATED', '请先使用 Passkey 登录后举报', 401), {
				intent: 'report'
			});
		}
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			enforceRateLimit(`report:${locals.user.id}`, 10, 60 * 60 * 1000);
			enforceRateLimit(`report-ip:${meta.rateKey}`, 20, 60 * 60 * 1000);
			requireCaptchaSuccess(
				await verifyCaptcha({
					captchaToken: text(form, 'captchaToken'),
					captchaAnswer: text(form, 'captchaAnswer'),
					turnstileToken: text(form, 'turnstileToken')
				})
			);
			await createReport(
				db,
				locals.user,
				{
					targetType: text(form, 'targetType'),
					targetId: text(form, 'targetId'),
					reason: text(form, 'reason'),
					details: text(form, 'details')
				},
				meta.context
			);
			return { success: '举报已提交，审核人员会处理', intent: 'report' };
		} catch (err) {
			return actionFailure(err, { intent: 'report' });
		}
	},

	addUpdate: async ({ request, locals, params, getClientAddress }) => {
		if (!locals.user) {
			return actionFailure(new AppError('UNAUTHENTICATED', '请先登录', 401), { intent: 'update' });
		}
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			enforceRateLimit(`event-update:${locals.user.id}`, 20, 60 * 60 * 1000);
			requireCaptchaSuccess(
				await verifyCaptcha({
					captchaToken: text(form, 'captchaToken'),
					captchaAnswer: text(form, 'captchaAnswer'),
					turnstileToken: text(form, 'turnstileToken')
				})
			);
			await addEventUpdate(
				db,
				locals.user,
				params.id,
				{
					updateType: text(form, 'updateType'),
					title: text(form, 'title'),
					body: text(form, 'body'),
					isPinned: form.get('isPinned') === 'on'
				},
				meta.context
			);
			return { success: '事件更新已发布，时间线已记录', intent: 'update' };
		} catch (err) {
			return actionFailure(err, { intent: 'update' });
		}
	},

	moderateEvent: async ({ request, locals, params, getClientAddress }) => {
		if (!locals.user) {
			return actionFailure(new AppError('UNAUTHENTICATED', '请先登录', 401), { intent: 'moderation' });
		}
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			enforceRateLimit(`moderation:${locals.user.id}`, 120, 10 * 60 * 1000);
			await setEventStatus(
				db,
				locals.user,
				params.id,
				{
					status: text(form, 'status'),
					reason: text(form, 'reason'),
					internalNote: text(form, 'internalNote')
				},
				meta.context
			);
			return { success: '事件状态已更新并写入时间线与审核记录', intent: 'moderation' };
		} catch (err) {
			return actionFailure(err, { intent: 'moderation' });
		}
	},

	moderateEvidenceStatus: async ({ request, locals, params, getClientAddress }) => {
		if (!locals.user) {
			return actionFailure(new AppError('UNAUTHENTICATED', '请先登录', 401), { intent: 'moderation' });
		}
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			enforceRateLimit(`moderation:${locals.user.id}`, 120, 10 * 60 * 1000);
			await setEventEvidenceStatus(
				db,
				locals.user,
				params.id,
				{
					evidenceStatus: text(form, 'evidenceStatus'),
					note: text(form, 'note'),
					internalNote: text(form, 'internalNote')
				},
				meta.context
			);
			return { success: '事件证据核实状态已更新并记录时间线', intent: 'moderation' };
		} catch (err) {
			return actionFailure(err, { intent: 'moderation' });
		}
	},

	verifyEvidence: async ({ request, locals, getClientAddress }) => {
		if (!locals.user) {
			return actionFailure(new AppError('UNAUTHENTICATED', '请先登录', 401), { intent: 'moderation' });
		}
		const meta = requestMeta({ request, getClientAddress });
		const form = await request.formData();
		try {
			enforceRateLimit(`moderation:${locals.user.id}`, 120, 10 * 60 * 1000);
			await updateEvidenceStatus(
				db,
				locals.user,
				text(form, 'evidenceId'),
				{
					status: text(form, 'status'),
					note: text(form, 'note'),
					internalNote: text(form, 'internalNote')
				},
				meta.context
			);
			return { success: '证据核实状态已更新，核实人与说明已记录', intent: 'moderation' };
		} catch (err) {
			return actionFailure(err, { intent: 'moderation' });
		}
	}
};
