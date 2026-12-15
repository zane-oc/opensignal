<script lang="ts">
	import '../app.css';
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import favicon from '#lib/assets/favicon.svg';
	import { t } from '#lib/i18n';
	import type { LayoutData } from './$types';

	let { data, children }: { data: LayoutData; children: Snippet } = $props();
	const locale = $derived(data.viewer?.locale ?? 'zh-CN');
	const pathname = $derived(page.url.pathname);
	const isStaff = $derived(data.viewer?.role === 'moderator' || data.viewer?.role === 'admin');

	function isActive(prefix: string): boolean {
		if (prefix === '/') return pathname === '/';
		return pathname === prefix || pathname.startsWith(`${prefix}/`);
	}
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<meta name="theme-color" content="#06080f" />
	<meta name="description" content="OpenSignal 全球开源情报社区：公开事件地图、证据与社区核实。" />
	<title>OpenSignal · 全球事件地图</title>
</svelte:head>

<div class="app-shell">
	<header class="site-header">
		<div class="header-inner">
			<div class="brand-row">
				<a class="brand" href="/">
					<span class="brand-primary">
						<span class="brand-dot" aria-hidden="true"></span>
						<span>OpenSignal</span>
					</span>
					<span class="brand-sub">Global Event Map</span>
				</a>
				<div class="row small">
					{#if data.viewer}
						<span class="muted">{data.viewer.displayName}</span>
					{/if}
				</div>
			</div>
			<nav class="nav-scroll" aria-label="主导航">
				<a class={`nav-link ${isActive('/') ? 'active' : ''}`} href="/">
					{t(locale, 'nav_map')}
				</a>
				<a class={`nav-link ${isActive('/events') && pathname === '/events' ? 'active' : ''}`} href="/events">
					{t(locale, 'nav_events')}
				</a>
				{#if data.viewer}
					<a class={`nav-link ${isActive('/events/new') ? 'active' : ''}`} href="/events/new">
						{t(locale, 'nav_publish')}
					</a>
					<a class={`nav-link ${isActive('/notifications') ? 'active' : ''}`} href="/notifications">
						{t(locale, 'nav_notifications')}
						{#if data.unread > 0}
							<span class="nav-badge">{data.unread > 99 ? '99+' : data.unread}</span>
						{/if}
					</a>
					{#if isStaff}
						<a class={`nav-link ${isActive('/moderation') ? 'active' : ''}`} href="/moderation">
							{t(locale, 'nav_moderation')}
						</a>
					{/if}
					<a class={`nav-link ${isActive('/account') ? 'active' : ''}`} href="/account">
						{t(locale, 'nav_account')}
					</a>
					<form method="POST" action="/logout" class="logout-form">
						<button type="submit" class="nav-link">{t(locale, 'nav_logout')}</button>
					</form>
				{:else}
					<a class={`nav-link ${isActive('/login') ? 'active' : ''}`} href="/login">
						{t(locale, 'nav_login')}
					</a>
					<a class={`nav-link ${isActive('/register') ? 'active' : ''}`} href="/register">
						{t(locale, 'nav_register')}
					</a>
				{/if}
			</nav>
		</div>
	</header>

	<main class="container">
		{@render children()}
	</main>

	<footer class="site-footer">
		OpenSignal · 社区立场不等于事实核实结论 · 事件公开有效期最长 365 天
	</footer>
</div>

<style>
	.logout-form {
		display: inline-flex;
		margin: 0;
	}

	.logout-form button {
		border: 1px solid transparent;
		background: transparent;
		cursor: pointer;
	}
</style>
