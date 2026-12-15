<script lang="ts">
	import { page } from '$app/state';
	import type { PageData } from './$types';
	import LocalTime from '#lib/components/LocalTime.svelte';
	import {
		REPORT_REASON_LABELS,
		REPORT_STATUS_LABELS,
		REPORT_TARGET_LABELS
	} from '#lib/labels';

	let { data }: { data: PageData } = $props();

	function pageHref(target: number): string {
		const params = new URLSearchParams(page.url.search);
		params.set('page', String(target));
		return `/moderation?${params.toString()}`;
	}
</script>

<svelte:head>
	<title>审核后台 · OpenSignal</title>
</svelte:head>

<div class="page-head">
	<div>
		<h1>审核后台</h1>
		<p>处理社区举报、隐藏违规内容与记录审核操作。</p>
	</div>
	<div class="row">
		{#if data.viewer?.role === 'admin'}
			<a class="btn" href="/moderation/users">用户与权限</a>
			<a class="btn" href="/moderation/categories">事件分类管理</a>
		{/if}
	</div>
</div>

<div class="pill-tabs">
	<a class:active={!data.filters.status} href="/moderation">全部</a>
	<a class:active={data.filters.status === 'open'} href="/moderation?status=open">待处理</a>
	<a class:active={data.filters.status === 'triaged'} href="/moderation?status=triaged">处理中</a>
	<a class:active={data.filters.status === 'resolved'} href="/moderation?status=resolved">已处理</a>
	<a class:active={data.filters.status === 'rejected'} href="/moderation?status=rejected">已驳回</a>
</div>

<p class="small muted report-count">共 {data.reports.total} 条举报</p>

{#if data.reports.items.length === 0}
	<div class="empty">当前没有符合条件的举报。</div>
{:else}
	<div class="report-list">
		{#each data.reports.items as report (report.id)}
			<a class="card report-card" href={`/moderation/reports/${report.id}`}>
				<div class="spread">
					<div class="row">
						<span class={`badge ${report.status === 'open' ? 'warn' : report.status === 'resolved' ? 'ok' : report.status === 'rejected' ? 'muted' : 'info'}`}>
							{REPORT_STATUS_LABELS[report.status] ?? report.status}
						</span>
						<span class="badge">{REPORT_TARGET_LABELS[report.targetType] ?? report.targetType}</span>
						<span class="badge">{REPORT_REASON_LABELS[report.reason] ?? report.reason}</span>
					</div>
					<span class="small faint"><LocalTime seconds={report.createdAt} /></span>
				</div>
				<h3>{report.eventTitle ?? '关联事件不可用'}</h3>
				{#if report.details}<p class="small muted details">{report.details}</p>{/if}
				<p class="small faint">
					举报人：{report.reporter?.displayName ?? '未知用户'}
					{#if report.handledBy}· 处理人：{report.handledBy.displayName}{/if}
				</p>
			</a>
		{/each}
	</div>
{/if}

{#if data.reports.totalPages > 1}
	<nav class="pagination" aria-label="举报分页">
		{#if data.reports.page > 1}
			<a class="btn btn-sm" href={pageHref(data.reports.page - 1)}>上一页</a>
		{:else}
			<span class="btn btn-sm disabled">上一页</span>
		{/if}
		<span>第 {data.reports.page} / {data.reports.totalPages} 页</span>
		{#if data.reports.page < data.reports.totalPages}
			<a class="btn btn-sm" href={pageHref(data.reports.page + 1)}>下一页</a>
		{:else}
			<span class="btn btn-sm disabled">下一页</span>
		{/if}
	</nav>
{/if}

<style>
	.report-count {
		margin: 0.6rem 0;
	}

	.report-list {
		display: flex;
		flex-direction: column;
		gap: 0.65rem;
	}

	.report-card {
		display: block;
		color: var(--text);
		text-decoration: none;
		padding: 0.85rem;
	}

	.report-card:hover {
		border-color: rgba(56, 189, 248, 0.4);
		text-decoration: none;
	}

	.report-card h3 {
		margin: 0.45rem 0 0.2rem;
		font-size: 0.98rem;
	}

	.report-card p {
		margin: 0.2rem 0 0;
	}

	.details {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
</style>
