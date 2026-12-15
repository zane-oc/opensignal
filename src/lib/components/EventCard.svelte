<script lang="ts">
	import type { EventCardData } from '#lib/types';
	import LocalTime from './LocalTime.svelte';
	import {
		EVENT_STATUS_LABELS,
		SOURCE_TYPE_LABELS,
		EVIDENCE_STATUS_LABELS,
		EVENT_STATUS_TONE,
		EVIDENCE_STATUS_TONE
	} from '#lib/labels';

	let { event }: { event: EventCardData } = $props();
	const color = $derived(event.category?.color ?? '#94a3b8');
	const location = $derived(
		[event.locationLabel, event.cityName, event.regionName, event.countryCode].filter(Boolean).join(' · ') ||
			'位置未知'
	);
</script>

<article class="event-card card">
	<div class="event-top">
		<span class="cat" style={`--cat:${color}`}>{event.category?.nameZh ?? '未分类'}</span>
		<span class="badge {EVENT_STATUS_TONE[event.status] ?? 'muted'}">
			{EVENT_STATUS_LABELS[event.status] ?? event.status}
		</span>
		<span class="badge {EVIDENCE_STATUS_TONE[event.evidenceStatus] ?? 'muted'}">
			证据：{EVIDENCE_STATUS_LABELS[event.evidenceStatus] ?? event.evidenceStatus}
		</span>
		{#if event.isSensitive}
			<span class="badge warn">敏感 · 位置已模糊</span>
		{/if}
	</div>
	<h3><a href={`/events/${event.id}`}>{event.title}</a></h3>
	{#if event.summary}
		<p class="summary">{event.summary}</p>
	{/if}
	<p class="meta small muted">📍 {location}</p>
	<p class="meta small muted">
		发生：<LocalTime seconds={event.occurredAt} />
		· 来源：{SOURCE_TYPE_LABELS[event.sourceType] ?? event.sourceType}
	</p>
	<div class="foot small muted">
		<span>{event.author?.displayName ?? '未知用户'}</span>
		<span>评论 {event.commentCount} · 证据 {event.evidenceCount}</span>
		<span>公开于 <LocalTime seconds={event.publishedAt} /></span>
	</div>
</article>

<style>
	.event-card {
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
		padding: 0.9rem;
		height: 100%;
	}

	.event-top {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		align-items: center;
	}

	.cat {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		font-size: 0.77rem;
		font-weight: 600;
		color: #dbeafe;
	}

	.cat::before {
		content: '';
		width: 0.55rem;
		height: 0.55rem;
		border-radius: 50%;
		background: var(--cat);
		box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.06);
	}

	h3 {
		margin: 0.1rem 0 0;
		font-size: 1.02rem;
		line-height: 1.35;
	}

	h3 a {
		color: var(--text);
	}

	h3 a:hover {
		color: var(--accent);
	}

	.summary {
		margin: 0;
		color: var(--muted);
		font-size: 0.87rem;
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.meta {
		margin: 0;
	}

	.foot {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem 0.7rem;
		margin-top: auto;
		padding-top: 0.4rem;
		border-top: 1px solid var(--border);
	}
</style>
