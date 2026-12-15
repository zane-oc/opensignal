<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { describePasskeyError, passkeyHostIssue, type PasskeyHostIssue } from '#lib/passkey';

	let handle = $state('');
	let busy = $state(false);
	let error = $state('');
	let supported = $state(true);
	let envIssue = $state<PasskeyHostIssue | null>(null);

	function nextUrl(): string {
		const candidate = page.url.searchParams.get('next');
		if (candidate && candidate.startsWith('/') && !candidate.startsWith('//')) return candidate;
		try {
			const ref = new URL(document.referrer);
			if (ref.origin === window.location.origin) {
				const path = `${ref.pathname}${ref.search}`;
				if (ref.pathname !== '/login' && ref.pathname !== '/register') return path;
			}
		} catch {
			// 忽略无效 referrer
		}
		return '/';
	}

	onMount(async () => {
		const { browserSupportsWebAuthn } = await import('@simplewebauthn/browser');
		supported = browserSupportsWebAuthn();
		envIssue = passkeyHostIssue();
	});

	async function login() {
		error = '';
		busy = true;
		try {
			const optionsResponse = await fetch('/api/auth/login/options', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ handle: handle.trim() })
			});
			const optionsPayload = await optionsResponse.json();
			if (!optionsResponse.ok) {
				throw new Error(optionsPayload?.error?.message ?? '无法开始登录');
			}
			const { startAuthentication } = await import('@simplewebauthn/browser');
			const assertion = await startAuthentication({ optionsJSON: optionsPayload.options });
			const verifyResponse = await fetch('/api/auth/login/verify', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ response: assertion })
			});
			const verifyPayload = await verifyResponse.json();
			if (!verifyResponse.ok) {
				throw new Error(verifyPayload?.error?.message ?? 'Passkey 验证失败');
			}
			window.location.href = nextUrl();
		} catch (err) {
			error = describePasskeyError(err, '登录失败，请重试');
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head>
	<title>登录 · OpenSignal</title>
</svelte:head>

<div class="narrow">
	<div class="page-head">
		<div>
			<h1>使用 Passkey 登录</h1>
			<p>OpenSignal 不使用用户名密码。你的设备指纹、面容或安全密钥就是登录凭据。</p>
		</div>
	</div>

	{#if page.url.searchParams.get('revoked')}
		<div class="alert warn">你刚刚移除了当前会话使用的 Passkey，请使用其他 Passkey 重新登录。</div>
	{/if}
	{#if !supported}
		<div class="alert error">当前浏览器不支持 WebAuthn / Passkey。请使用较新的 Chrome、Edge、Safari 或 Firefox。</div>
	{/if}
	{#if envIssue}
		<div class="alert warn" role="alert">
			{envIssue.message}
			{#if envIssue.url}
				<br /><a href={envIssue.url}>打开 {envIssue.url}</a>
			{/if}
		</div>
	{/if}
	{#if error}
		<div class="alert error" role="alert">{error}</div>
	{/if}

	<form class="card stack" onsubmit={(event) => { event.preventDefault(); void login(); }}>
		<label class="field">
			<span class="label">用户名（可选）</span>
			<input
				type="text"
				name="handle"
				bind:value={handle}
				autocomplete="username webauthn"
				maxlength="32"
				placeholder="留空则选择本机任意可用 Passkey"
			/>
			<span class="hint">填写用户名会只提示该账户已注册的 Passkey；不填写则由系统选择可用的 Passkey。</span>
		</label>
		<button type="submit" class="btn btn-primary" disabled={busy || !supported || Boolean(envIssue)}>
			{busy ? '等待 Passkey 验证…' : '使用 Passkey 登录'}
		</button>
		<div class="divider"></div>
		<p class="small muted">
			还没有账户？<a href="/register">使用 Passkey 注册</a>
		</p>
	</form>

	<div class="card info-card small muted">
		<p class="strong">开发环境与生产部署</p>
		<p>
			Passkey 只在安全上下文中可用，且不支持 IP 地址。本地开发请使用
			<code>http://localhost:3000</code>（不要使用 <code>127.0.0.1</code> 或其他 IP）；
			生产部署必须使用 HTTPS 域名，并配置 <code>APP_ORIGIN</code> 与至少 32 字符的
			<code>SESSION_SECRET</code>。
		</p>
	</div>
</div>

<style>
	.strong {
		font-weight: 600;
		color: var(--text);
		margin: 0 0 0.35rem;
	}

	.info-card p:last-child {
		margin: 0;
	}
</style>
