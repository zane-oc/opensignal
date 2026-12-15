<script lang="ts">
	import { onMount } from 'svelte';
	import Captcha from '#lib/components/Captcha.svelte';
	import { describePasskeyError, passkeyHostIssue, type PasskeyHostIssue } from '#lib/passkey';

	let handle = $state('');
	let displayName = $state('');
	let busy = $state(false);
	let error = $state('');
	let supported = $state(true);
	let envIssue = $state<PasskeyHostIssue | null>(null);
	let formElement: HTMLFormElement | undefined = $state();

	onMount(async () => {
		const { browserSupportsWebAuthn } = await import('@simplewebauthn/browser');
		supported = browserSupportsWebAuthn();
		envIssue = passkeyHostIssue();
	});

	async function register() {
		if (!formElement) return;
		error = '';
		busy = true;
		try {
			const form = new FormData(formElement);
			const optionsResponse = await fetch('/api/auth/register/options', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					handle: handle.trim(),
					displayName: displayName.trim(),
					captchaToken: form.get('captchaToken') ?? '',
					captchaAnswer: form.get('captchaAnswer') ?? '',
					turnstileToken: form.get('turnstileToken') ?? ''
				})
			});
			const optionsPayload = await optionsResponse.json();
			if (!optionsResponse.ok) {
				throw new Error(optionsPayload?.error?.message ?? '无法开始注册');
			}
			const { startRegistration } = await import('@simplewebauthn/browser');
			const attestation = await startRegistration({ optionsJSON: optionsPayload.options });
			const verifyResponse = await fetch('/api/auth/register/verify', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ response: attestation })
			});
			const verifyPayload = await verifyResponse.json();
			if (!verifyResponse.ok) {
				throw new Error(verifyPayload?.error?.message ?? 'Passkey 注册失败');
			}
			window.location.href = '/';
		} catch (err) {
			error = describePasskeyError(err, '注册失败，请重试');
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head>
	<title>注册 · OpenSignal</title>
</svelte:head>

<div class="narrow">
	<div class="page-head">
		<div>
			<h1>使用 Passkey 注册</h1>
			<p>一个账户可绑定多个 Passkey。注册完成前不会创建账户，也不会保存密码。</p>
		</div>
	</div>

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

	<form
		bind:this={formElement}
		class="card stack"
		onsubmit={(event) => {
			event.preventDefault();
			void register();
		}}
	>
		<label class="field">
			<span class="label">用户名 *（登录显示，只能包含小写字母、数字、下划线）</span>
			<input
				type="text"
				name="handle"
				bind:value={handle}
				minlength="3"
				maxlength="32"
				pattern="[a-z0-9_]+"
				autocomplete="username"
				autocapitalize="none"
				required
				placeholder="例如 osint_fox"
			/>
			<span class="hint">3–32 个字符。用户名为公开信息，不要包含真实姓名或密码。</span>
		</label>
		<label class="field">
			<span class="label">显示名称 *</span>
			<input
				type="text"
				name="displayName"
				bind:value={displayName}
				minlength="1"
				maxlength="50"
				required
				placeholder="其他用户看到的名字"
			/>
		</label>
		<Captcha />
		<button type="submit" class="btn btn-primary" disabled={busy || !supported || Boolean(envIssue)}>
			{busy ? '等待创建 Passkey…' : '创建 Passkey 并注册'}
		</button>
		<div class="divider"></div>
		<p class="small muted">已有账户？<a href="/login">使用 Passkey 登录</a></p>
	</form>

	<div class="card small muted">
		<p>
			注册要求浏览器支持 Passkey（WebAuthn）。开发环境请使用
			<code>http://localhost:3000</code>（Passkey 不支持 IP 地址）；生产环境需要 HTTPS 域名并正确配置 <code>APP_ORIGIN</code>、
			<code>RP_ID</code>（可选）与 <code>SESSION_SECRET</code>。
		</p>
	</div>
</div>

<style>
	.card p {
		margin: 0;
	}
</style>
