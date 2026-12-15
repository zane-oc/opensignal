<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import type { PageData } from './$types';
	import LocalTime from '#lib/components/LocalTime.svelte';
	import {
		REPORT_STATUS_LABELS,
		REPORT_REASON_LABELS,
		REPORT_TARGET_LABELS,
		MODERATION_ACTION_LABELS
	} from '#lib/labels';

	interface ActionForm {
		message?: string;
		success?: string;
	}

	let { data }: { data: PageData } = $props();
	const form = $derived((page.form ?? null) as ActionForm | null);
	const report = $derived(data.report);
	const target = $derived(report.targetPreview);
	const pending = $derived(report.status === 'open' || report.status === 'triaged');
	const canHideTarget = $derived(
		['event', 'comment', 'evidence', 'update'].includes(target.type) && target.status !== 'hidden' && target.status !== 'deleted'
	);
</script>

<svelte:head>
	<title>处理举报 · OpenSignal</title>
</svelte:head>

<div class="top-nav small">
	<a href="/moderation">← 返回审核列表</a>
	{#if target.eventId}<a href={`/events/${target.eventId}`}>查看事件</a>{/if}
</div>

{#if form?.message}<div class="alert error" role="alert">{form.message}</div>{/if}
{#if form?.success}<div class="alert success" role="status">{form.success}</div>{/if}

<div class="page-head">
	<div>
		<h1>处理举报</h1>
		<p>举报 #{report.id.slice(0, 12)} · 仅审核员和管理员可见内部备注</p>
	</div>
</div>

<section class="card">
	<div class="row">
		<span class={`badge ${report.status === 'open' ? 'warn' : report.status === 'resolved' ? 'ok' : report.status === 'rejected' ? 'muted' : 'info'}`}>
			{REPORT_STATUS_LABELS[report.status] ?? report.status}
		</span>
		<span class="badge">目标：{REPORT_TARGET_LABELS[report.targetType] ?? report.targetType}</span>
		<span class="badge">原因：{REPORT_REASON_LABELS[report.reason] ?? report.reason}</span>
	</div>
	<div class="detail-grid">
		<div><span class="faint small">举报人</span><strong>{report.reporter?.displayName ?? '未知用户'}</strong></div>
		<div><span class="faint small">提交时间</span><span><LocalTime seconds={report.createdAt} /></span></div>
		<div><span class="faint small">处理人</span><span>{report.handledBy?.displayName ?? '尚未处理'}</span></div>
		<div><span class="faint small">处理时间</span><span>{#if report.handledAt}<LocalTime seconds={report.handledAt} />{:else}—{/if}</span></div>
	</div>
	{#if report.details}
		<div class="detail-block">
			<span class="faint small">举报详情</span>
			<p class="text-pre small">{report.details}</p>
		</div>
	{/if}
	{#if report.resolutionNote}
		<div class="detail-block">
			<span class="faint small">对外处理说明（会通知举报人）</span>
			<p class="text-pre small">{report.resolutionNote}</p>
		</div>
	{/if}
</section>

<section class="card">
	<h2 class="section-title">被举报内容</h2>
	<div class="row">
		<span class="badge">{REPORT_TARGET_LABELS[target.type] ?? target.type}</span>
		{#if target.status}<span class="badge">状态：{target.status}</span>{/if}
		{#if target.author}
			<span class="small muted">作者：{target.author.displayName}</span>
		{/if}
	</div>
	{#if target.title}<h3>{target.title}</h3>{/if}
	{#if target.excerpt}<p class="text-pre small excerpt">{target.excerpt}</p>{/if}
	<div class="row target-links">
		{#if target.eventId}<a class="btn btn-sm" href={`/events/${target.eventId}`}>打开事件详情</a>{/if}
		{#if target.sourceUrl}<a class="btn btn-sm" href={target.sourceUrl} target="_blank" rel="noopener noreferrer nofollow">打开来源链接 ↗</a>{/if}
		{#if target.fileUrl}<a class="btn btn-sm" href={target.fileUrl} target="_blank" rel="noopener noreferrer">查看证据文件</a>{/if}
	</div>
</section>

{#if pending}
	<section class="card">
		<h2 class="section-title">处理举报</h2>
		<form method="POST" action="?/handle" use:enhance class="stack">
			<div class="form-grid">
				<label class="field">
					<span class="label">处理决定 *</span>
					<select name="decision" required>
						<option value="resolve">举报成立，标记为已处理</option>
						<option value="reject">举报不成立，驳回举报</option>
					</select>
				</label>
				<label class="field full">
					<span class="label">处理说明（必填，会通知举报人） *</span>
					<textarea name="resolutionNote" rows="3" minlength="2" maxlength="1000" required placeholder="说明处理结果与依据，不要包含内部备注。"></textarea>
				</label>
				<label class="field full">
					<span class="label">内部审核备注（仅审核人员可见）</span>
					<textarea name="internalNote" rows="2" maxlength="1000" placeholder="仅内部可见，不会发送给举报人或作者。"></textarea>
				</label>
				{#if canHideTarget}
					<label class="checkbox-row full">
						<input type="checkbox" name="hideContent" />
						<span>同时隐藏违规内容（事件将被设为 hidden；评论设为 hidden；证据/更新软删除）</span>
					</label>
				{/if}
			</div>
			<button type="submit" class="btn btn-primary">提交举报处理结果</button>
			<p class="small faint">
				所有审核操作都会写入 moderation_actions 与 audit_logs；moderator 不能封禁账户。
			</p>
		</form>
	</section>
{/if}

<div class="two-col">
	<section class="card">
		<h2 class="section-title">添加内部审核备注</h2>
		<form method="POST" action="?/note" use:enhance class="stack">
			<label class="field">
				<span class="label">内部备注（不会对普通用户公开） *</span>
				<textarea name="note" rows="3" minlength="2" maxlength="1000" required></textarea>
			</label>
			<button type="submit" class="btn btn-sm">保存内部备注</button>
		</form>
	</section>

	{#if target.authorId && target.author && !target.author.anonymized}
		<section class="card">
			<h2 class="section-title">警告目标作者</h2>
			<p class="small muted">可对作者 <strong>{target.author.displayName}</strong> 发送管理员警告。</p>
			<form method="POST" action="?/warn" use:enhance class="stack" onsubmit={(event) => {
				if (!window.confirm('确认向该用户发送警告吗？')) event.preventDefault();
			}}>
				<input type="hidden" name="userId" value={target.authorId} />
				<label class="field">
					<span class="label">警告原因（会展示给用户） *</span>
					<textarea name="reason" rows="2" minlength="2" maxlength="1000" required></textarea>
				</label>
				<label class="field">
					<span class="label">内部备注（可选）</span>
					<textarea name="internalNote" rows="2" maxlength="1000"></textarea>
				</label>
				<button type="submit" class="btn btn-danger btn-sm">发送警告</button>
			</form>
		</section>
	{/if}
</div>

<section class="card">
	<h2 class="section-title">审核操作与内部备注记录</h2>
	{#if report.actions.length === 0}
		<div class="empty">尚无审核操作记录。</div>
	{:else}
		<ul class="action-list">
			{#each report.actions as action (action.id)}
				<li>
					<div class="spread">
						<div class="row">
							<span class="badge">{MODERATION_ACTION_LABELS[action.action] ?? action.action}</span>
							<strong>{action.moderator?.displayName ?? '系统'}</strong>
						</div>
						<span class="small faint"><LocalTime seconds={action.createdAt} /></span>
					</div>
					{#if action.reason}<p class="small">对外说明：{action.reason}</p>{/if}
					{#if action.internalNote}
						<p class="small internal-note">内部备注：{action.internalNote}</p>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.top-nav {
		display: flex;
		gap: 0.8rem;
		margin-bottom: 0.65rem;
	}

	.detail-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.65rem;
		margin: 0.75rem 0;
	}

	.detail-grid > div {
		display: flex;
		flex-direction: column;
		gap: 0.12rem;
	}

	.detail-block {
		margin-top: 0.55rem;
	}

	.detail-block p {
		margin: 0.2rem 0 0;
	}

	h3 {
		margin: 0.55rem 0 0.25rem;
		font-size: 1rem;
	}

	.excerpt {
		margin: 0.35rem 0;
		color: #c7d6ea;
	}

	.target-links {
		margin-top: 0.55rem;
	}

	.two-col {
		display: grid;
		grid-template-columns: 1fr;
		gap: 0.9rem;
		margin-top: 0.9rem;
	}

	.two-col .card + .card {
		margin-top: 0;
	}

	.action-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
	}

	.action-list li {
		padding: 0.65rem;
		border: 1px solid var(--border);
		border-radius: 10px;
		background: rgba(5, 10, 20, 0.35);
	}

	.action-list p {
		margin: 0.35rem 0 0;
	}

	.internal-note {
		padding: 0.4rem 0.5rem;
		border-left: 2px solid rgba(251, 191, 36, 0.5);
		background: rgba(251, 191, 36, 0.07);
		color: #fde68a;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	@media (min-width: 760px) {
		.two-col {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
</style>
