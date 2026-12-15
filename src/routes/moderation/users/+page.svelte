<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import type { PageData } from './$types';
	import LocalTime from '#lib/components/LocalTime.svelte';
	import { ROLE_LABELS, USER_STATUS_LABELS } from '#lib/labels';

	interface ActionForm {
		message?: string;
		success?: string;
	}

	let { data }: { data: PageData } = $props();
	const form = $derived((page.form ?? null) as ActionForm | null);

	function pageHref(target: number): string {
		const params = new URLSearchParams(page.url.search);
		params.set('page', String(target));
		return `/moderation/users?${params.toString()}`;
	}

	function confirmBan() {
		return window.confirm('确定封禁该账户吗？封禁后其全部会话会立即失效，且只有管理员可以解除。');
	}
</script>

<svelte:head>
	<title>用户与权限 · OpenSignal</title>
</svelte:head>

<div class="page-head">
	<div>
		<h1>用户与权限管理</h1>
		<p>仅管理员：变更角色、封禁/解封账户、发送警告。moderator 无权执行封禁。</p>
	</div>
	<a class="btn" href="/moderation">返回审核后台</a>
</div>

{#if form?.message}<div class="alert error" role="alert">{form.message}</div>{/if}
{#if form?.success}<div class="alert success" role="status">{form.success}</div>{/if}

<form class="card search-row" method="GET" action="/moderation/users">
	<label class="field">
		<span class="label">搜索用户名或显示名称</span>
		<input type="search" name="q" value={data.filters.q} maxlength="60" placeholder="用户名 / 显示名称" />
	</label>
	<button type="submit" class="btn btn-primary">搜索</button>
	<a class="btn" href="/moderation/users">清除</a>
</form>

{#if data.users.items.length === 0}
	<div class="empty">没有找到用户。</div>
{:else}
	<div class="user-list">
		{#each data.users.items as user (user.id)}
			<article class="card user-card">
				<div class="spread">
					<div>
						<h2>{user.displayName}</h2>
						<p class="small muted">@{user.handle} · 注册于 <LocalTime seconds={user.createdAt} /></p>
					</div>
					<div class="row">
						<span class={`badge ${user.role === 'admin' ? 'danger' : user.role === 'moderator' ? 'info' : 'muted'}`}>
							{ROLE_LABELS[user.role] ?? user.role}
						</span>
						<span class={`badge ${user.status === 'active' ? 'ok' : user.status === 'suspended' ? 'danger' : 'muted'}`}>
							{USER_STATUS_LABELS[user.status] ?? user.status}
						</span>
						{#if user.id === data.adminId}<span class="badge">当前管理员</span>{/if}
					</div>
				</div>
				{#if user.status === 'suspended'}
					<p class="alert error small">封禁原因：{user.suspensionReason ?? '未填写'}</p>
				{/if}
				{#if user.anonymizedAt}
					<p class="small faint">已匿名化：<LocalTime seconds={user.anonymizedAt} /></p>
				{/if}

				{#if user.id !== data.adminId && user.status !== 'deleted'}
					<div class="user-actions">
						<form method="POST" action="?/role" use:enhance class="mini-form stack">
							<input type="hidden" name="userId" value={user.id} />
							<h3>变更角色</h3>
							<label class="field">
								<span class="label">角色</span>
								<select name="role">
									{#each Object.entries(ROLE_LABELS) as [value, text]}
										<option {value} selected={user.role === value}>{text}</option>
									{/each}
								</select>
							</label>
							<label class="field">
								<span class="label">原因（可选）</span>
								<input type="text" name="reason" maxlength="300" />
							</label>
							<button type="submit" class="btn btn-sm">保存角色</button>
						</form>

						<form
							method="POST"
							action="?/warn"
							use:enhance
							class="mini-form stack"
							onsubmit={(event) => {
								if (!window.confirm('确认向该用户发送警告吗？')) event.preventDefault();
							}}
						>
							<input type="hidden" name="userId" value={user.id} />
							<h3>警告用户</h3>
							<label class="field">
								<span class="label">警告原因 *</span>
								<textarea name="reason" rows="2" maxlength="1000" required></textarea>
							</label>
							<label class="field">
								<span class="label">内部备注</span>
								<textarea name="internalNote" rows="2" maxlength="1000"></textarea>
							</label>
							<button type="submit" class="btn btn-sm">发送警告</button>
						</form>

						{#if user.status === 'active'}
							<form
								method="POST"
								action="?/ban"
								use:enhance
								class="mini-form stack"
								onsubmit={(event) => {
									if (!confirmBan()) event.preventDefault();
								}}
							>
								<input type="hidden" name="userId" value={user.id} />
								<h3>封禁账户（仅管理员）</h3>
								<label class="field">
									<span class="label">封禁原因（会通知用户） *</span>
									<textarea name="reason" rows="2" maxlength="1000" required></textarea>
								</label>
								<label class="field">
									<span class="label">内部备注</span>
									<textarea name="internalNote" rows="2" maxlength="1000"></textarea>
								</label>
								<button type="submit" class="btn btn-danger btn-sm">封禁账户</button>
							</form>
						{:else if user.status === 'suspended'}
							<form method="POST" action="?/unban" use:enhance>
								<input type="hidden" name="userId" value={user.id} />
								<button type="submit" class="btn btn-sm">解除封禁</button>
							</form>
						{/if}
					</div>
				{/if}
			</article>
		{/each}
	</div>
{/if}

{#if data.users.totalPages > 1}
	<nav class="pagination" aria-label="用户分页">
		{#if data.users.page > 1}
			<a class="btn btn-sm" href={pageHref(data.users.page - 1)}>上一页</a>
		{:else}
			<span class="btn btn-sm disabled">上一页</span>
		{/if}
		<span>第 {data.users.page} / {data.users.totalPages} 页</span>
		{#if data.users.page < data.users.totalPages}
			<a class="btn btn-sm" href={pageHref(data.users.page + 1)}>下一页</a>
		{:else}
			<span class="btn btn-sm disabled">下一页</span>
		{/if}
	</nav>
{/if}

<style>
	.search-row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: flex-end;
		margin-bottom: 0.8rem;
	}

	.search-row .field {
		flex: 1 1 220px;
	}

	.user-list {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.user-card h2 {
		margin: 0;
		font-size: 1rem;
	}

	.user-card p {
		margin: 0.2rem 0 0;
	}

	.user-actions {
		display: grid;
		grid-template-columns: 1fr;
		gap: 0.6rem;
		margin-top: 0.7rem;
	}

	.mini-form {
		padding: 0.65rem;
		border: 1px solid var(--border);
		border-radius: 10px;
		background: rgba(5, 10, 20, 0.35);
	}

	.mini-form h3 {
		margin: 0;
		font-size: 0.86rem;
	}

	@media (min-width: 760px) {
		.user-actions {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
</style>
