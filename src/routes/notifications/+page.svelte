<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import type { PageData } from './$types';
	import LocalTime from '#lib/components/LocalTime.svelte';
	import { NOTIFICATION_TYPE_LABELS } from '#lib/labels';

	interface ActionForm {
		message?: string;
		success?: string;
	}

	let { data }: { data: PageData } = $props();
	const form = $derived((page.form ?? null) as ActionForm | null);

	function pageHref(target: number): string {
		const params = new URLSearchParams(page.url.search);
		params.set('page', String(target));
		return `/notifications?${params.toString()}`;
	}

	function notificationHref(item: {
		type: string;
		targetType: string | null;
		targetId: string | null;
		payload: Record<string, unknown> | null;
	}): string | null {
		const eventId = typeof item.payload?.eventId === 'string' ? item.payload.eventId : null;
		if (eventId) return `/events/${eventId}`;
		if (item.targetType === 'event' && item.targetId) return `/events/${item.targetId}`;
		if (item.targetType === 'report' && item.targetId && (data.viewer?.role === 'moderator' || data.viewer?.role === 'admin')) {
			return `/moderation/reports/${item.targetId}`;
		}
		return null;
	}
</script>

<svelte:head>
	<title>通知 · OpenSignal</title>
</svelte:head>

<div class="page-head">
	<div>
		<h1>站内通知</h1>
		<p>只包含站内消息：评论、回复、证据核实变化、举报处理结果、管理员警告与事件重要更新。</p>
	</div>
	{#if data.notifications && data.notifications.unread > 0}
		<form method="POST" action="?/readAll" use:enhance>
			<button type="submit" class="btn btn-sm">全部标为已读（{data.notifications.unread}）</button>
		</form>
	{/if}
</div>

{#if !data.viewer}
	<div class="card stack">
		<h2 class="section-title">登录后查看通知</h2>
		<p class="muted">通知是私有内容，只能读取自己的通知。</p>
		<a class="btn btn-primary" href="/login">登录</a>
	</div>
{:else}
	{#if form?.message}<div class="alert error" role="alert">{form.message}</div>{/if}
	{#if form?.success}<div class="alert success">{form.success}</div>{/if}
	{#if !data.notifications || data.notifications.items.length === 0}
		<div class="empty">暂时没有通知。</div>
	{:else}
		<div class="notification-list">
			{#each data.notifications.items as item (item.id)}
				<article class={`card notification ${item.readAt ? 'read' : 'unread'}`}>
					<div class="spread">
						<div class="row">
							<span class={`badge ${item.readAt ? 'muted' : 'info'}`}>
								{NOTIFICATION_TYPE_LABELS[item.type] ?? item.type}
							</span>
							{#if !item.readAt}<span class="badge warn">未读</span>{/if}
						</div>
						<span class="small faint"><LocalTime seconds={item.createdAt} /></span>
					</div>
					<h3>{item.title}</h3>
					{#if item.body}<p class="body">{item.body}</p>{/if}
					<div class="row">
						{#if notificationHref(item)}
							<a class="btn btn-sm" href={notificationHref(item)!}>查看相关事件</a>
						{/if}
						{#if !item.readAt}
							<form method="POST" action="?/read" use:enhance>
								<input type="hidden" name="notificationId" value={item.id} />
								<button type="submit" class="btn btn-sm btn-ghost">标为已读</button>
							</form>
						{/if}
					</div>
				</article>
			{/each}
		</div>
		{#if data.totalPages > 1}
			<nav class="pagination" aria-label="通知分页">
				{#if data.page > 1}
					<a class="btn btn-sm" href={pageHref(data.page - 1)}>上一页</a>
				{:else}
					<span class="btn btn-sm disabled">上一页</span>
				{/if}
				<span>第 {data.page} / {data.totalPages} 页</span>
				{#if data.page < data.totalPages}
					<a class="btn btn-sm" href={pageHref(data.page + 1)}>下一页</a>
				{:else}
					<span class="btn btn-sm disabled">下一页</span>
				{/if}
			</nav>
		{/if}
	{/if}
{/if}

<style>
	.notification-list {
		display: flex;
		flex-direction: column;
		gap: 0.65rem;
	}

	.notification {
		padding: 0.85rem;
	}

	.notification.unread {
		border-color: rgba(56, 189, 248, 0.4);
		background: linear-gradient(180deg, rgba(18, 40, 65, 0.86), rgba(11, 19, 33, 0.92));
	}

	.notification h3 {
		margin: 0.45rem 0 0.2rem;
		font-size: 0.98rem;
	}

	.notification .body {
		margin: 0 0 0.5rem;
		color: var(--muted);
		font-size: 0.88rem;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
</style>
