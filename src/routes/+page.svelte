<script lang="ts">
	import type { PageData } from './$types';
	import MapExplorer from '#lib/components/MapExplorer.svelte';
	import EventCard from '#lib/components/EventCard.svelte';

	let { data }: { data: PageData } = $props();
</script>

<svelte:head>
	<title>OpenSignal · 全球事件地图</title>
</svelte:head>

<section class="hero">
	<div>
		<p class="eyebrow">公开信息 · 共同核实 · 全球视野</p>
		<h1>看见正在发生的事件</h1>
		<p class="lead">
			OpenSignal 是一个全球开源情报社区。浏览公开事件地图、提交证据、参与社区讨论，
			并把社区立场与事实核实结果明确区分。
		</p>
	</div>
	<div class="hero-actions row">
		{#if data.viewer}
			<a class="btn btn-primary" href="/events/new">发布事件</a>
		{:else}
			<a class="btn btn-primary" href="/register">使用 Passkey 注册</a>
			<a class="btn" href="/login">已有 Passkey？登录</a>
		{/if}
		<a class="btn" href="/events">浏览全部事件</a>
	</div>
</section>

<MapExplorer categories={data.categories} mapConfig={data.mapConfig} />

<section class="section">
	<div class="spread">
		<h2 class="section-title">最新公开事件</h2>
		<span class="small muted">当前有效公开事件：{data.totalPublic} 个</span>
	</div>
	{#if data.latest.length === 0}
		<div class="empty">
			还没有公开事件。{data.viewer ? '成为第一个发布者。' : '登录后可以发布第一条事件。'}
		</div>
	{:else}
		<div class="latest-grid">
			{#each data.latest as event (event.id)}
				<EventCard {event} />
			{/each}
		</div>
	{/if}
</section>

<style>
	.hero {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		margin: 0.4rem 0 1.15rem;
	}

	.eyebrow {
		margin: 0 0 0.35rem;
		font-size: 0.75rem;
		letter-spacing: 0.12em;
		color: var(--accent);
		text-transform: uppercase;
	}

	h1 {
		margin: 0;
		font-size: clamp(1.7rem, 7vw, 2.7rem);
		line-height: 1.15;
		letter-spacing: -0.03em;
		background: linear-gradient(180deg, #ffffff 20%, #9ec3e8 100%);
		-webkit-background-clip: text;
		background-clip: text;
		color: transparent;
	}

	.lead {
		margin: 0.6rem 0 0;
		max-width: 58rem;
		color: var(--muted);
		font-size: 0.94rem;
	}

	.latest-grid {
		display: grid;
		grid-template-columns: 1fr;
		gap: 0.8rem;
	}

	@media (min-width: 700px) {
		.hero {
			flex-direction: row;
			align-items: flex-end;
			justify-content: space-between;
		}

		.hero-actions {
			flex: 0 0 auto;
		}

		.latest-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	@media (min-width: 1080px) {
		.latest-grid {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
</style>
