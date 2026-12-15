<script lang="ts">
	import { page } from '$app/state';

	const isAuth = $derived(page.status === 401);
	const isForbidden = $derived(page.status === 403);
</script>

<svelte:head>
	<title>{page.status} · OpenSignal</title>
</svelte:head>

<div class="error-page">
	<p class="code">{page.status}</p>
	<h1>
		{#if isAuth}
			需要登录
		{:else if isForbidden}
			没有权限
		{:else if page.status === 404}
			页面或事件不存在
		{:else if page.status === 400}
			请求内容有误
		{:else}
			暂时无法打开该页面
		{/if}
	</h1>
	<p class="message">
		{page.error?.message || '请返回上一页或首页重试。'}
	</p>
	<div class="row">
		{#if isAuth}
			<a class="btn btn-primary" href="/login">使用 Passkey 登录</a>
			<a class="btn" href="/">返回首页</a>
		{:else}
			<a class="btn btn-primary" href="/">返回全球地图</a>
			<a class="btn" href="/events">浏览事件列表</a>
		{/if}
	</div>
</div>

<style>
	.error-page {
		max-width: 34rem;
		margin: 8vh auto 0;
		text-align: center;
	}

	.code {
		margin: 0;
		font-size: 4rem;
		font-weight: 800;
		line-height: 1;
		color: rgba(56, 189, 248, 0.6);
	}

	h1 {
		margin: 0.4rem 0 0.5rem;
		font-size: 1.4rem;
	}

	.message {
		margin: 0 0 1rem;
		color: var(--muted);
	}

	.error-page .row {
		justify-content: center;
	}
</style>
