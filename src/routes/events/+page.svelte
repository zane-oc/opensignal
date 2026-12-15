<script lang="ts">
	import { page } from '$app/state';
	import type { PageData } from './$types';
	import EventCard from '#lib/components/EventCard.svelte';
	import DateRangeFields from '#lib/components/DateRangeFields.svelte';
	import {
		EVIDENCE_STATUS_LABELS,
		EVENT_STATUS_LABELS,
		SOURCE_TYPE_LABELS
	} from '#lib/labels';

	let { data }: { data: PageData } = $props();

	function pageHref(target: number): string {
		const params = new URLSearchParams(page.url.search);
		params.set('page', String(target));
		return `/events?${params.toString()}`;
	}
</script>

<svelte:head>
	<title>事件列表 · OpenSignal</title>
</svelte:head>

<div class="page-head">
	<div>
		<h1>全球事件列表</h1>
		<p>共 {data.total} 个符合条件的事件 · 默认仅显示有效公开事件</p>
	</div>
	{#if data.viewer}
		<a class="btn btn-primary" href="/events/new">发布事件</a>
	{/if}
</div>

<form class="card filter-form" method="GET" action="/events">
	<div class="form-grid">
		<label class="field full">
			<span class="label">搜索标题、地点、城市、国家或分类</span>
			<input type="search" name="q" value={data.filters.q} maxlength="100" placeholder="例如：地震、东京、日本" />
		</label>
		<label class="field">
			<span class="label">事件分类</span>
			<select name="categoryId">
				<option value="">全部分类</option>
				{#each data.categories as category}
					<option value={category.id} selected={data.filters.categoryId === category.id}>
						{category.nameZh}
					</option>
				{/each}
			</select>
		</label>
		<label class="field">
			<span class="label">事件状态</span>
			<select name="status">
				<option value="">公开中（默认）</option>
				<option value="published" selected={data.filters.status === 'published'}>公开中</option>
				<option value="expired" selected={data.filters.status === 'expired'}>已过期（历史记录）</option>
			</select>
		</label>
		<DateRangeFields from={data.filters.from} to={data.filters.to} />
		<label class="field">
			<span class="label">排序</span>
			<select name="sort">
				<option value="latest" selected={data.filters.sort === 'latest'}>最新发布</option>
				<option value="oldest" selected={data.filters.sort === 'oldest'}>最早发布</option>
				<option value="updated" selected={data.filters.sort === 'updated'}>最近更新</option>
				<option value="occurred" selected={data.filters.sort === 'occurred'}>发生时间最新</option>
			</select>
		</label>
		<label class="field">
			<span class="label">每页数量</span>
			<select name="pageSize">
				{#each [10, 20, 50] as size}
					<option value={size} selected={data.filters.pageSize === size}>{size} 条</option>
				{/each}
			</select>
		</label>
	</div>

	<details class="advanced">
		<summary>更多筛选（国家、城市、证据状态、经纬度范围）</summary>
		<div class="form-grid advanced-grid">
			<label class="field">
				<span class="label">国家代码（ISO 两位）</span>
				<input type="text" name="country" value={data.filters.country} maxlength="2" placeholder="例如 JP" />
			</label>
			<label class="field">
				<span class="label">城市</span>
				<input type="text" name="city" value={data.filters.city} maxlength="100" placeholder="例如 东京" />
			</label>
			<label class="field">
				<span class="label">证据核实状态</span>
				<select name="evidenceStatus">
					<option value="">全部</option>
					{#each Object.entries(EVIDENCE_STATUS_LABELS) as [value, text]}
						<option {value} selected={data.filters.evidenceStatus === value}>{text}</option>
					{/each}
				</select>
			</label>
			<label class="field">
				<span class="label">最小纬度</span>
				<input type="number" step="0.0001" name="latMin" value={data.filters.latMin} min="-90" max="90" placeholder="-90" />
			</label>
			<label class="field">
				<span class="label">最大纬度</span>
				<input type="number" step="0.0001" name="latMax" value={data.filters.latMax} min="-90" max="90" placeholder="90" />
			</label>
			<label class="field">
				<span class="label">最小经度</span>
				<input type="number" step="0.0001" name="lngMin" value={data.filters.lngMin} min="-180" max="180" placeholder="-180" />
			</label>
			<label class="field">
				<span class="label">最大经度</span>
				<input type="number" step="0.0001" name="lngMax" value={data.filters.lngMax} min="-180" max="180" placeholder="180" />
			</label>
		</div>
	</details>

	<div class="row filter-actions">
		<button class="btn btn-primary" type="submit">应用筛选</button>
		<a class="btn" href="/events">清除条件</a>
	</div>
</form>

<div class="result-head small muted">
	<span>第 {data.page} / {data.totalPages} 页</span>
	<span>状态：{data.filters.status === 'expired' ? '已过期历史记录' : '公开中'}</span>
	<span>分类定义：{EVENT_STATUS_LABELS.published} · 来源类型共 {Object.keys(SOURCE_TYPE_LABELS).length} 类</span>
</div>

{#if data.events.length === 0}
	<div class="empty">没有找到符合条件的事件。可以尝试放宽时间范围、清除分类筛选，或使用地图浏览。</div>
{:else}
	<div class="event-grid">
		{#each data.events as event (event.id)}
			<EventCard {event} />
		{/each}
	</div>
{/if}

{#if data.totalPages > 1}
	<nav class="pagination" aria-label="分页">
		{#if data.page > 1}
			<a class="btn btn-sm" href={pageHref(data.page - 1)}>上一页</a>
		{:else}
			<span class="btn btn-sm disabled">上一页</span>
		{/if}
		<span>第 {data.page} / {data.totalPages} 页</span>
		{#if data.page < data.totalPages}
			<a class="btn btn-sm" href={pageHref(data.page + 1)}>下一页</a>
		{:else}
			<span class="btn btn-sm disabled">下一页</span>
		{/if}
	</nav>
{/if}

<style>
	.filter-form {
		margin-bottom: 0.9rem;
	}

	.advanced {
		margin-top: 0.8rem;
	}

	.advanced summary {
		cursor: pointer;
		color: var(--accent);
		font-size: 0.84rem;
	}

	.advanced-grid {
		margin-top: 0.75rem;
	}

	.filter-actions {
		margin-top: 0.85rem;
	}

	.result-head {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem 0.9rem;
		margin-bottom: 0.65rem;
	}

	.event-grid {
		display: grid;
		grid-template-columns: 1fr;
		gap: 0.8rem;
	}

	@media (min-width: 700px) {
		.event-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	@media (min-width: 1080px) {
		.event-grid {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
</style>
