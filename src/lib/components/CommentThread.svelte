<script lang="ts">
	import { enhance } from '$app/forms';
	import type { Viewer } from '#lib/types';
	import LocalTime from './LocalTime.svelte';
	import Captcha from './Captcha.svelte';
	import ReportForm from './ReportForm.svelte';
	import CommentThread from './CommentThread.svelte';

	interface CommentNode {
		id: string;
		parentId: string | null;
		depth: number;
		body: string | null;
		status: string;
		author: { displayName: string; handle: string | null; anonymized: boolean } | null;
		authorId: string | null;
		createdAt: number;
		children: CommentNode[];
	}

	let {
		comment,
		user
	}: { comment: CommentNode; user: Viewer | null } = $props();
	let replyOpen = $state(false);

	function confirmDelete(event: SubmitEvent) {
		if (
			!window.confirm('确定删除这条评论吗？子回复会保留占位，以维持讨论上下文。')
		) {
			event.preventDefault();
		}
	}

	const canDelete = $derived(
		Boolean(
			user &&
				comment.status !== 'deleted' &&
				(user.id === comment.authorId || user.role === 'moderator' || user.role === 'admin')
		)
	);
</script>

<div class={`comment-node depth-${comment.depth}`}>
	<div class="comment-card">
		<div class="comment-head">
			<span class="comment-author">
				{comment.author?.displayName ?? '未知用户'}
				{#if comment.author?.handle && !comment.author.anonymized}
					<span class="faint small"> @{comment.author.handle}</span>
				{/if}
			</span>
			<span class="faint small"><LocalTime seconds={comment.createdAt} /></span>
			{#if comment.status === 'hidden'}
				<span class="badge warn">已隐藏</span>
			{:else if comment.status === 'deleted'}
				<span class="badge muted">已删除</span>
			{/if}
		</div>

		{#if comment.body}
			<p class="comment-body text-pre">{comment.body}</p>
		{:else if comment.status === 'hidden'}
			<p class="comment-body muted">该评论已被管理员隐藏。</p>
		{:else}
			<p class="comment-body muted">该评论已删除。</p>
		{/if}

		{#if comment.status === 'visible'}
			<div class="comment-actions">
				{#if user && comment.depth < 2}
					<button
						type="button"
						class="btn btn-sm btn-ghost"
						onclick={() => (replyOpen = !replyOpen)}
					>
						{replyOpen ? '收起回复' : '回复'}
					</button>
				{/if}
				{#if canDelete}
					<form method="POST" action="?/deleteComment" use:enhance onsubmit={confirmDelete}>
						<input type="hidden" name="commentId" value={comment.id} />
						<button type="submit" class="btn btn-sm btn-ghost">删除</button>
					</form>
				{/if}
				{#if user}
					<ReportForm targetType="comment" targetId={comment.id} label="举报评论" />
				{:else}
					<a class="small faint" href="/login">登录后回复或举报</a>
				{/if}
			</div>

			{#if replyOpen && user}
				<form method="POST" action="?/comment" use:enhance class="reply-form stack">
					<input type="hidden" name="parentId" value={comment.id} />
					<label class="field">
						<span class="label">回复 {comment.author?.displayName ?? '用户'}</span>
						<textarea name="body" minlength="1" maxlength="2000" required rows="3" placeholder="回复内容（最多 2000 字）"></textarea>
					</label>
					<Captcha />
					<div class="row">
						<button type="submit" class="btn btn-primary btn-sm">提交回复</button>
						<button type="button" class="btn btn-sm" onclick={() => (replyOpen = false)}>取消</button>
					</div>
				</form>
			{/if}
		{/if}
	</div>

	{#each comment.children as child (child.id)}
		<CommentThread comment={child} {user} />
	{/each}
</div>

<style>
	.comment-node {
		position: relative;
	}

	.comment-node.depth-1,
	.comment-node.depth-2 {
		margin-left: 0.85rem;
		padding-left: 0.7rem;
		border-left: 2px solid rgba(148, 178, 220, 0.16);
	}

	.comment-card {
		padding: 0.7rem 0;
		border-bottom: 1px solid rgba(148, 178, 220, 0.1);
	}

	.comment-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.35rem 0.55rem;
		font-size: 0.83rem;
	}

	.comment-author {
		font-weight: 600;
		color: #dbeafe;
	}

	.comment-body {
		margin: 0.4rem 0 0;
		font-size: 0.91rem;
		line-height: 1.55;
		overflow-wrap: anywhere;
	}

	.comment-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.55rem;
		margin-top: 0.35rem;
	}

	.comment-actions form {
		display: inline;
		margin: 0;
	}

	.reply-form {
		margin-top: 0.55rem;
		padding: 0.65rem;
		border: 1px solid var(--border);
		border-radius: 10px;
		background: rgba(5, 10, 20, 0.45);
	}
</style>
