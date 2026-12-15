<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import type { PageData } from './$types';
	import LocalTime from '#lib/components/LocalTime.svelte';
	import { describePasskeyError, passkeyHostIssue, type PasskeyHostIssue } from '#lib/passkey';

	interface ActionForm {
		code?: string;
		message?: string;
		success?: string;
		intent?: string;
	}

	let { data }: { data: PageData } = $props();
	const form = $derived((page.form ?? null) as ActionForm | null);
	let supported = $state(true);
	let envIssue = $state<PasskeyHostIssue | null>(null);
	let newNickname = $state('');
	let addBusy = $state(false);
	let addMessage = $state('');
	let addError = $state('');

	onMount(async () => {
		const { browserSupportsWebAuthn } = await import('@simplewebauthn/browser');
		supported = browserSupportsWebAuthn();
		envIssue = passkeyHostIssue();
	});

	async function addPasskey() {
		addBusy = true;
		addMessage = '';
		addError = '';
		try {
			const optionsResponse = await fetch('/api/auth/passkeys/options', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ nickname: newNickname.trim() })
			});
			const optionsPayload = await optionsResponse.json();
			if (!optionsResponse.ok) {
				throw new Error(optionsPayload?.error?.message ?? '无法开始添加 Passkey');
			}
			const { startRegistration } = await import('@simplewebauthn/browser');
			const attestation = await startRegistration({ optionsJSON: optionsPayload.options });
			const verifyResponse = await fetch('/api/auth/passkeys/verify', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ response: attestation })
			});
			const verifyPayload = await verifyResponse.json();
			if (!verifyResponse.ok) {
				throw new Error(verifyPayload?.error?.message ?? 'Passkey 添加失败');
			}
			newNickname = '';
			addMessage = '新的 Passkey 已添加，可在下次登录时使用。';
			await invalidateAll();
		} catch (err) {
			addError = describePasskeyError(err, '添加失败，请重试');
		} finally {
			addBusy = false;
		}
	}

	function confirmRevoke(event: SubmitEvent) {
		if (!window.confirm('确定移除这个 Passkey 吗？使用它登录的会话会被撤销，且至少需要保留一个 Passkey。')) {
			event.preventDefault();
		}
	}

	function confirmAnonymize(event: SubmitEvent) {
		if (
			!window.confirm(
				'确定注销并匿名化账户吗？这会清除显示名称、用户名、邮箱等身份信息，撤销全部 Passkey 和会话，且不可恢复。已发布的内容会保留为“已注销用户”。'
			)
		) {
			event.preventDefault();
		}
	}
</script>

<svelte:head>
	<title>我的账户 · OpenSignal</title>
</svelte:head>

<div class="page-head">
	<div>
		<h1>我的账户</h1>
		<p>管理 Passkey、会话与账户匿名化。</p>
	</div>
	{#if data.viewer}
		<a class="btn" href="/notifications">查看通知</a>
	{/if}
</div>

{#if !data.viewer || !data.profile}
	<div class="card stack">
		<h2 class="section-title">请先登录</h2>
		<p class="muted">使用 Passkey 登录后可以管理凭据和账户。</p>
		<div class="row">
			<a class="btn btn-primary" href="/login">登录</a>
			<a class="btn" href="/register">注册</a>
		</div>
	</div>
{:else}
	{#if form?.message}
		<div class="alert error" role="alert">{form.message}</div>
	{/if}
	{#if form?.success}
		<div class="alert success" role="status">{form.success}</div>
	{/if}

	<section class="card">
		<h2 class="section-title">账户资料</h2>
		<div class="profile-grid">
			<div><span class="faint small">显示名称</span><strong>{data.profile.displayName}</strong></div>
			<div><span class="faint small">用户名</span><strong>@{data.profile.handle}</strong></div>
			<div><span class="faint small">角色</span><strong>{data.profile.roleLabel}</strong></div>
			<div><span class="faint small">时区 / 语言</span><span>{data.profile.timezone} · {data.profile.locale}</span></div>
		</div>
		<p class="small faint">所有时间以 UTC 秒存储，界面按你的浏览器本地时区显示。</p>
	</section>

	<section class="card">
		<div class="spread">
			<h2 class="section-title">我的 Passkey（{data.passkeys.length}）</h2>
			<span class="badge">一号多凭据</span>
		</div>
		<p class="small muted">
			每个 Passkey 都是独立凭据。移除一个不会影响其他凭据，但使用该凭据创建的会话会被撤销。
			至少要保留一个可登录的 Passkey。
		</p>
		<div class="passkey-list">
			{#each data.passkeys as passkey (passkey.id)}
				<div class="passkey-card">
					<div class="spread">
						<strong>{passkey.nickname || '未命名 Passkey'}</strong>
						<span class="badge">{passkey.deviceType === 'multiDevice' ? '可同步 / 多设备' : '单设备'}</span>
						{#if passkey.backedUp}<span class="badge ok">已备份</span>{/if}
					</div>
					<p class="small faint">
						创建于 <LocalTime seconds={passkey.createdAt} />
						{#if passkey.lastUsedAt}· 最近使用 <LocalTime seconds={passkey.lastUsedAt} />{/if}
						{#if passkey.transports.length}· 传输：{passkey.transports.join(', ')}{/if}
					</p>
					<div class="passkey-actions">
						<form method="POST" action="?/rename" use:enhance class="rename-form">
							<input type="hidden" name="passkeyId" value={passkey.id} />
							<input
								type="text"
								name="nickname"
								maxlength="60"
								required
								placeholder="Passkey 名称"
								aria-label="Passkey 名称"
								value={passkey.nickname ?? ''}
							/>
							<button type="submit" class="btn btn-sm">重命名</button>
						</form>
						<form method="POST" action="?/revoke" use:enhance onsubmit={confirmRevoke}>
							<input type="hidden" name="passkeyId" value={passkey.id} />
							<button type="submit" class="btn btn-danger btn-sm">移除</button>
						</form>
					</div>
				</div>
			{/each}
		</div>
		<div class="divider"></div>
		<h3 class="section-title">添加新的 Passkey</h3>
		{#if addMessage}<div class="alert success">{addMessage}</div>{/if}
		{#if addError}<div class="alert error" role="alert">{addError}</div>{/if}
		{#if !supported}
			<div class="alert error">当前浏览器不支持 WebAuthn / Passkey。</div>
		{/if}
		{#if envIssue}
			<div class="alert warn" role="alert">
				{envIssue.message}
				{#if envIssue.url}
					<br /><a href={envIssue.url}>打开 {envIssue.url}</a>
				{/if}
			</div>
		{/if}
		<div class="add-passkey">
			<label class="field">
				<span class="label">新 Passkey 名称（可选）</span>
				<input type="text" bind:value={newNickname} maxlength="60" placeholder="例如 手机 / 笔记本 / 安全密钥" />
			</label>
			<button type="button" class="btn btn-primary" onclick={addPasskey} disabled={addBusy || !supported || Boolean(envIssue)}>
				{addBusy ? '等待创建 Passkey…' : '添加 Passkey'}
			</button>
		</div>
	</section>

	<section class="card danger-zone">
		<h2 class="section-title">账户匿名化 / 注销</h2>
		<p class="small muted">
			注销后会：清除用户名、显示名称、邮箱、简介、头像等个人信息并设置 <code>anonymized_at</code>；
			撤销全部 Passkey 与会话；删除你的站内通知。你发布的事件、评论、证据和历史审计记录会保留，
			作者关联会显示为“已注销用户”，不会级联删除审计历史，也不会破坏其他用户的讨论上下文。
		</p>
		<form method="POST" action="?/anonymize" use:enhance onsubmit={confirmAnonymize} class="stack">
			<label class="field">
				<span class="label">请输入当前用户名 <strong>@{data.profile.handle}</strong> 以确认 *</span>
				<input type="text" name="handleConfirmation" autocomplete="off" required maxlength="64" placeholder={data.profile.handle} />
			</label>
			<label class="checkbox-row">
				<input type="checkbox" name="understand" required />
				<span>我了解此操作不可恢复，且匿名化后无法再登录该账户。</span>
			</label>
			<button type="submit" class="btn btn-danger">确认注销并匿名化账户</button>
		</form>
	</section>
{/if}

<style>
	.profile-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.75rem;
	}

	.profile-grid > div {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}

	.passkey-list {
		display: flex;
		flex-direction: column;
		gap: 0.65rem;
		margin-top: 0.75rem;
	}

	.passkey-card {
		padding: 0.7rem;
		border: 1px solid var(--border);
		border-radius: 10px;
		background: rgba(5, 10, 20, 0.4);
	}

	.passkey-card p {
		margin: 0.3rem 0;
	}

	.passkey-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
	}

	.rename-form {
		display: flex;
		gap: 0.35rem;
		align-items: center;
		flex: 1 1 220px;
	}

	.rename-form input {
		min-height: 1.9rem;
		padding: 0.25rem 0.5rem;
		font-size: 0.82rem;
	}

	.add-passkey {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem;
		align-items: flex-end;
	}

	.add-passkey .field {
		flex: 1 1 220px;
	}

	.danger-zone {
		border-color: rgba(248, 113, 113, 0.35);
	}

	@media (min-width: 700px) {
		.profile-grid {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}
</style>
