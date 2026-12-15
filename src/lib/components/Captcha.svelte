<script lang="ts">
	import { onMount } from 'svelte';

	interface Challenge {
		provider: 'image' | 'turnstile';
		token?: string;
		imageDataUrl?: string;
		siteKey?: string;
	}

	type TurnstileApi = {
		render: (
			element: HTMLElement,
			options: { sitekey: string; callback: (token: string) => void; 'error-callback'?: () => void }
		) => string;
		remove: (id: string) => void;
	};

	let challenge = $state<Challenge | null>(null);
	let loading = $state(true);
	let error = $state('');
	let turnstileToken = $state('');
	let container: HTMLDivElement | undefined = $state();
	let loaded = false;
	let widgetId: string | null = null;

	async function ensureTurnstile(): Promise<TurnstileApi> {
		const w = window as unknown as { turnstile?: TurnstileApi };
		if (w.turnstile) return w.turnstile;
		await new Promise<void>((resolve, reject) => {
			const script = document.createElement('script');
			script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
			script.async = true;
			script.onload = () => resolve();
			script.onerror = () => reject(new Error('Turnstile 脚本加载失败'));
			document.head.appendChild(script);
		});
		if (!w.turnstile) throw new Error('Turnstile 不可用');
		return w.turnstile;
	}

	async function loadChallenge() {
		loading = true;
		error = '';
		turnstileToken = '';
		try {
			const response = await fetch('/api/captcha', { cache: 'no-store' });
			if (!response.ok) throw new Error('验证码加载失败');
			challenge = (await response.json()) as Challenge;
		} catch {
			challenge = null;
			error = '验证码加载失败，请点击重试';
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		loaded = true;
		void loadChallenge();
	});

	$effect(() => {
		if (!loaded || !container || challenge?.provider !== 'turnstile' || !challenge.siteKey) return;
		let cancelled = false;
		void (async () => {
			try {
				const api = await ensureTurnstile();
				if (cancelled || !container) return;
				if (widgetId) api.remove(widgetId);
				widgetId = api.render(container, {
					sitekey: challenge!.siteKey!,
					callback: (token: string) => {
						turnstileToken = token;
					},
					'error-callback': () => {
						error = '人机验证失败，请刷新重试';
					}
				});
			} catch {
				error = '人机验证组件加载失败，请刷新页面';
			}
		})();
		return () => {
			cancelled = true;
		};
	});
</script>

<div class="captcha">
	{#if loading}
		<div class="captcha-loading muted small">正在加载人机验证…</div>
	{:else if challenge?.provider === 'image'}
		<div class="captcha-row">
			<img
				class="captcha-img"
				src={challenge.imageDataUrl}
				alt="4 位数字图形验证码"
				width="132"
				height="52"
			/>
			<button type="button" class="btn btn-sm" onclick={loadChallenge}>换一张</button>
		</div>
		<label class="captcha-label" for={`captcha-${challenge.token}`}>请输入图中的 4 位数字</label>
		<input
			id={`captcha-${challenge.token}`}
			name="captchaAnswer"
			type="text"
			inputmode="numeric"
			pattern={"[0-9]{4}"}
			minlength="4"
			maxlength="4"
			autocomplete="off"
			required
			placeholder="4 位数字"
		/>
		<input type="hidden" name="captchaToken" value={challenge.token ?? ''} />
	{:else if challenge?.provider === 'turnstile'}
		<div class="turnstile-slot" bind:this={container}></div>
		<input type="hidden" name="turnstileToken" value={turnstileToken} />
	{:else}
		<div class="alert error small">{error || '验证码不可用'}</div>
		<button type="button" class="btn btn-sm" onclick={loadChallenge}>重试</button>
	{/if}
	{#if error && challenge}
		<p class="error-text">{error}</p>
	{/if}
</div>

<style>
	.captcha {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		padding: 0.65rem;
		border-radius: 10px;
		border: 1px solid var(--border);
		background: rgba(5, 10, 20, 0.45);
	}

	.captcha-row {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		flex-wrap: wrap;
	}

	.captcha-img {
		border-radius: 8px;
		border: 1px solid var(--border);
		display: block;
	}

	.captcha-label {
		font-size: 0.78rem;
		color: var(--muted);
	}

	.captcha input[type='text'] {
		max-width: 10rem;
	}

	.turnstile-slot {
		min-height: 65px;
	}
</style>
