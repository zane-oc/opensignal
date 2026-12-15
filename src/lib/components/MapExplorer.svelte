<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import 'maplibre-gl/dist/maplibre-gl.css';
	import type {
		Map as MapLibreMap,
		Marker as MapLibreMarker,
		Popup as MapLibrePopup,
		StyleSpecification
	} from 'maplibre-gl';
	import type { MapConfig } from '#lib/types';
	import { EVENT_STATUS_LABELS, EVIDENCE_STATUS_LABELS, SOURCE_TYPE_LABELS } from '#lib/labels';

	interface CategoryOption {
		id: string;
		slug: string;
		nameZh: string;
		color: string | null;
	}

	interface MapEvent {
		id: string;
		title: string;
		summary: string | null;
		category: { id: string; nameZh: string; color: string | null } | null;
		latitude: number;
		longitude: number;
		locationLabel: string | null;
		cityName: string | null;
		regionName: string | null;
		countryCode: string | null;
		occurredAt: number | null;
		publishedAt: number | null;
		isSensitive: boolean;
		status: string;
		evidenceStatus: string;
		sourceType: string;
	}

	let {
		categories,
		mapConfig
	}: { categories: CategoryOption[]; mapConfig: MapConfig } = $props();

	let mapContainer: HTMLDivElement | undefined = $state();
	let mapReady = $state(false);
	let mapFailed = $state(false);
	let mapError = $state('');
	let events = $state<MapEvent[]>([]);
	let loading = $state(false);
	let loadError = $state('');
	let truncated = $state(false);
	let requestSeq = 0;

	let q = $state('');
	let categoryId = $state('');
	let status = $state('published');
	let fromDate = $state('');
	let toDate = $state('');

	let maplibregl: typeof import('maplibre-gl') | null = null;
	let map: MapLibreMap | null = null;
	let markers: MapLibreMarker[] = [];
	let popup: MapLibrePopup | null = null;
	let destroyed = false;
	let moveTimer: ReturnType<typeof setTimeout> | undefined;

	const categoryColor = (event: MapEvent) => event.category?.color ?? '#94a3b8';

	function buildStyle(): string | StyleSpecification {
		if (mapConfig.styleUrl) return mapConfig.styleUrl;
		return {
			version: 8,
			sources: {
				basemap: {
					type: 'raster',
					tiles: [mapConfig.tileUrl],
					tileSize: 256,
					attribution: mapConfig.attribution,
					maxzoom: mapConfig.maxZoom
				}
			},
			layers: [
				{
					id: 'basemap',
					type: 'raster',
					source: 'basemap'
				}
			]
		};
	}

	function formatLocal(seconds: number | null): string {
		if (!seconds) return '时间未知';
		return new Intl.DateTimeFormat('zh-CN', {
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			hour12: false
		}).format(new Date(seconds * 1000));
	}

	function buildQuery(): URLSearchParams {
		const params = new URLSearchParams();
		if (q.trim()) params.set('q', q.trim());
		if (categoryId) params.set('categoryId', categoryId);
		if (status) params.set('status', status);
		if (fromDate) {
			const local = new Date(`${fromDate}T00:00:00`);
			if (!Number.isNaN(local.getTime())) params.set('from', String(Math.floor(local.getTime() / 1000)));
		}
		if (toDate) {
			const local = new Date(`${toDate}T23:59:59`);
			if (!Number.isNaN(local.getTime())) params.set('to', String(Math.floor(local.getTime() / 1000)));
		}
		params.set('pageSize', '200');
		if (map && mapReady && !mapFailed) {
			const bounds = map.getBounds();
			const latMin = Math.max(-90, bounds.getSouth());
			const latMax = Math.min(90, bounds.getNorth());
			const lngMin = Math.max(-180, bounds.getWest());
			const lngMax = Math.min(180, bounds.getEast());
			params.set('latMin', latMin.toFixed(4));
			params.set('latMax', latMax.toFixed(4));
			params.set('lngMin', lngMin.toFixed(4));
			params.set('lngMax', lngMax.toFixed(4));
		}
		return params;
	}

	async function loadEvents() {
		const seq = ++requestSeq;
		loading = true;
		loadError = '';
		try {
			const response = await fetch(`/api/events/map?${buildQuery().toString()}`, {
				cache: 'no-store'
			});
			const payload = await response.json();
			if (!response.ok) {
				throw new Error(payload?.error?.message ?? '事件加载失败');
			}
			if (seq !== requestSeq) return;
			events = payload.items ?? [];
			truncated = Boolean(payload.truncated);
			renderMarkers();
		} catch (error) {
			if (seq !== requestSeq) return;
			loadError = error instanceof Error ? error.message : '事件加载失败';
		} finally {
			if (seq === requestSeq) loading = false;
		}
	}

	function renderMarkers() {
		for (const marker of markers) marker.remove();
		markers = [];
		if (!map || !mapReady || !maplibregl) return;
		for (const event of events) {
			const el = document.createElement('button');
			el.type = 'button';
			el.className = 'os-map-marker';
			el.style.setProperty('--marker', categoryColor(event));
			el.setAttribute('aria-label', event.title);
			el.title = event.title;
			el.addEventListener('click', (clickEvent) => {
				clickEvent.stopPropagation();
				openPopup(event);
			});
			const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
				.setLngLat([event.longitude, event.latitude])
				.addTo(map);
			markers.push(marker);
		}
	}

	function openPopup(event: MapEvent) {
		if (!map || !maplibregl) return;
		if (popup) popup.remove();
		const content = document.createElement('div');
		content.className = 'os-map-popup';

		const category = document.createElement('div');
		category.className = 'os-popup-cat';
		const dot = document.createElement('span');
		dot.className = 'os-popup-dot';
		dot.style.background = categoryColor(event);
		category.append(dot, document.createTextNode(event.category?.nameZh ?? '未分类'));

		const title = document.createElement('a');
		title.href = `/events/${event.id}`;
		title.className = 'os-popup-title';
		title.textContent = event.title;

		const meta = document.createElement('div');
		meta.className = 'os-popup-meta';
		meta.textContent = `${formatLocal(event.occurredAt)} · ${EVENT_STATUS_LABELS[event.status] ?? event.status} · ${SOURCE_TYPE_LABELS[event.sourceType] ?? event.sourceType}`;

		const location = document.createElement('div');
		location.className = 'os-popup-meta';
		location.textContent =
			[event.locationLabel, event.cityName, event.regionName, event.countryCode]
				.filter(Boolean)
				.join(' · ') || '位置未知';

		const summary = document.createElement('p');
		summary.className = 'os-popup-summary';
		summary.textContent = event.summary ?? '暂无摘要';

		const badges = document.createElement('div');
		badges.className = 'os-popup-meta';
		badges.textContent = `证据：${EVIDENCE_STATUS_LABELS[event.evidenceStatus] ?? event.evidenceStatus}${event.isSensitive ? ' · 敏感事件，位置已模糊' : ''}`;

		const link = document.createElement('a');
		link.href = `/events/${event.id}`;
		link.className = 'os-popup-link';
		link.textContent = '查看事件详情 →';

		content.append(category, title, meta, location, summary, badges, link);
		popup = new maplibregl.Popup({ offset: 18, maxWidth: '290px' })
			.setLngLat([event.longitude, event.latitude])
			.setDOMContent(content)
			.addTo(map);
	}

	function scheduleMoveLoad() {
		if (moveTimer) clearTimeout(moveTimer);
		moveTimer = setTimeout(() => {
			void loadEvents();
		}, 260);
	}

	function submitFilters(event: SubmitEvent) {
		event.preventDefault();
		void loadEvents();
	}

	function resetFilters() {
		q = '';
		categoryId = '';
		status = 'published';
		fromDate = '';
		toDate = '';
		void loadEvents();
	}

	onMount(() => {
		if (!mapContainer) return;
		void (async () => {
			try {
				maplibregl = await import('maplibre-gl');
				if (destroyed || !mapContainer) return;
				map = new maplibregl.Map({
					container: mapContainer,
					style: buildStyle(),
					center: [15, 20],
					zoom: 1.35,
					minZoom: 0.8,
					maxZoom: Math.max(12, mapConfig.maxZoom)
				});
				map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
				map.on('load', () => {
					mapReady = true;
					void loadEvents();
				});
				map.on('moveend', scheduleMoveLoad);
				map.on('error', () => {
					// 瓦片服务不可用时保留交互与事件列表，不阻断页面
				});
				setTimeout(() => {
					if (!mapReady && !destroyed) {
						mapFailed = true;
						mapError = '底图加载较慢，事件列表仍可使用';
						void loadEvents();
					}
				}, 9000);
			} catch {
				mapFailed = true;
				mapError = '当前浏览器无法初始化 WebGL 地图，已切换为事件列表视图';
				void loadEvents();
			}
		})();
	});

	onDestroy(() => {
		destroyed = true;
		if (moveTimer) clearTimeout(moveTimer);
		if (popup) popup.remove();
		for (const marker of markers) marker.remove();
		if (map) map.remove();
	});
</script>

<div class="explorer">
	<form class="filters card" onsubmit={submitFilters}>
		<label class="field q-field">
			<span class="label">国家、城市、地点或标题</span>
			<input type="search" bind:value={q} placeholder="例如：东京、地震、Kyiv" />
		</label>
		<label class="field">
			<span class="label">事件分类</span>
			<select bind:value={categoryId}>
				<option value="">全部分类</option>
				{#each categories as category}
					<option value={category.id}>{category.nameZh}</option>
				{/each}
			</select>
		</label>
		<label class="field">
			<span class="label">事件状态</span>
			<select bind:value={status}>
				<option value="published">公开中</option>
				<option value="expired">已过期（历史）</option>
			</select>
		</label>
		<label class="field">
			<span class="label">发生时间从</span>
			<input type="date" bind:value={fromDate} />
		</label>
		<label class="field">
			<span class="label">发生时间到</span>
			<input type="date" bind:value={toDate} />
		</label>
		<div class="filter-actions">
			<button class="btn btn-primary" type="submit">筛选地图</button>
			<button class="btn" type="button" onclick={resetFilters}>重置</button>
		</div>
	</form>

	<div class="map-wrap card">
		<div class="map-canvas" bind:this={mapContainer}></div>
		{#if mapFailed}
			<div class="map-fallback alert warn">
				{mapError || '地图初始化失败'}
			</div>
		{/if}
		<div class="map-status">
			{#if loading}
				<span>正在加载当前视野事件…</span>
			{:else}
				<span>当前视野内 {events.length} 个事件{truncated ? '（已达到显示上限，请放大地图）' : ''}</span>
			{/if}
			{#if loadError}
				<span class="error-text">{loadError}</span>
			{/if}
		</div>
		<div class="legend">
			{#each categories as category}
				<span class="legend-item">
					<span class="legend-dot" style={`background:${category.color ?? '#94a3b8'}`}></span>
					{category.nameZh}
				</span>
			{/each}
		</div>
	</div>

	<section class="map-events">
		<div class="spread">
			<h2 class="section-title">地图视野事件</h2>
			<a class="btn btn-sm" href="/events">到列表查看全部</a>
		</div>
		{#if loading && events.length === 0}
			<div class="empty">正在加载事件…</div>
		{:else if events.length === 0}
			<div class="empty">当前视野和筛选条件下暂无公开事件。可以拖动或缩小地图，或清除筛选条件。</div>
		{:else}
			<div class="event-grid">
				{#each events as event (event.id)}
					<a class="map-event-card" href={`/events/${event.id}`}>
						<span class="map-event-title">{event.title}</span>
						<span class="small muted">
							{EVENT_STATUS_LABELS[event.status] ?? event.status} · {SOURCE_TYPE_LABELS[event.sourceType] ?? event.sourceType} · {formatLocal(event.occurredAt)}
						</span>
						<span class="small faint">
							{[event.cityName, event.regionName, event.countryCode].filter(Boolean).join(' · ') || '位置未知'}
							{event.isSensitive ? ' · 位置已模糊' : ''}
						</span>
					</a>
				{/each}
			</div>
		{/if}
	</section>
</div>

<style>
	.explorer {
		display: flex;
		flex-direction: column;
		gap: 0.8rem;
	}

	.filters {
		display: grid;
		grid-template-columns: 1fr;
		gap: 0.65rem;
		padding: 0.8rem;
	}

	.filter-actions {
		display: flex;
		gap: 0.5rem;
		align-items: flex-end;
		flex-wrap: wrap;
	}

	.map-wrap {
		position: relative;
		overflow: hidden;
		padding: 0;
	}

	.map-canvas {
		width: 100%;
		height: min(62vh, 560px);
		min-height: 360px;
		background:
			linear-gradient(rgba(56, 189, 248, 0.05) 1px, transparent 1px) 0 0 / 42px 42px,
			linear-gradient(90deg, rgba(56, 189, 248, 0.05) 1px, transparent 1px) 0 0 / 42px 42px,
			#07101d;
	}

	.map-fallback {
		position: absolute;
		left: 0.7rem;
		right: 0.7rem;
		top: 0.7rem;
		z-index: 5;
	}

	.map-status {
		position: absolute;
		left: 0.6rem;
		bottom: 0.6rem;
		z-index: 4;
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 0.7rem;
		max-width: calc(100% - 1.2rem);
		padding: 0.35rem 0.55rem;
		border-radius: 9px;
		background: rgba(4, 9, 17, 0.8);
		border: 1px solid var(--border);
		font-size: 0.78rem;
		color: #c7d6ea;
	}

	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem 0.7rem;
		padding: 0.55rem 0.7rem;
		border-top: 1px solid var(--border);
		background: rgba(5, 10, 20, 0.55);
		font-size: 0.73rem;
		color: var(--muted);
	}

	.legend-item {
		display: inline-flex;
		align-items: center;
		gap: 0.28rem;
	}

	.legend-dot {
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 50%;
	}

	.event-grid {
		display: grid;
		grid-template-columns: 1fr;
		gap: 0.55rem;
		max-height: 360px;
		overflow-y: auto;
		padding-right: 0.15rem;
	}

	.map-event-card {
		display: flex;
		flex-direction: column;
		gap: 0.18rem;
		padding: 0.65rem 0.75rem;
		border: 1px solid var(--border);
		border-radius: 10px;
		background: rgba(13, 22, 37, 0.78);
		color: var(--text);
		text-decoration: none;
	}

	.map-event-card:hover {
		border-color: rgba(56, 189, 248, 0.4);
		background: rgba(18, 32, 55, 0.9);
		text-decoration: none;
	}

	.map-event-title {
		font-weight: 600;
		font-size: 0.9rem;
		line-height: 1.35;
	}

	:global(.os-map-marker) {
		width: 16px;
		height: 16px;
		padding: 0;
		border-radius: 50% 50% 50% 4px;
		background: var(--marker);
		border: 2px solid rgba(255, 255, 255, 0.85);
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45);
		transform: rotate(-45deg);
		cursor: pointer;
	}

	:global(.os-map-marker:hover) {
		filter: brightness(1.15);
	}

	:global(.os-map-popup) {
		font-family: inherit;
		color: #e8eef7;
		display: flex;
		flex-direction: column;
		gap: 0.38rem;
	}

	:global(.os-popup-cat) {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		font-size: 0.76rem;
		color: #93c5fd;
	}

	:global(.os-popup-dot) {
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 50%;
	}

	:global(.os-popup-title) {
		color: #f0f7ff;
		font-weight: 700;
		font-size: 0.95rem;
		line-height: 1.35;
	}

	:global(.os-popup-meta) {
		font-size: 0.75rem;
		color: #a8bad2;
	}

	:global(.os-popup-summary) {
		margin: 0;
		font-size: 0.8rem;
		color: #c7d6ea;
	}

	:global(.os-popup-link) {
		font-size: 0.8rem;
		font-weight: 600;
	}

	:global(.maplibregl-popup-content) {
		background: #0d1625;
		border: 1px solid rgba(148, 178, 220, 0.28);
		border-radius: 12px;
		box-shadow: 0 14px 36px rgba(0, 0, 0, 0.45);
		padding: 0.8rem;
	}

	:global(.maplibregl-popup-tip) {
		border-top-color: #0d1625 !important;
		border-bottom-color: #0d1625 !important;
	}

	:global(.maplibregl-popup-close-button) {
		color: #9fb4d0;
		font-size: 1.1rem;
		padding: 0.2rem 0.45rem;
	}

	:global(.maplibregl-ctrl-group) {
		background: #0d1625;
		border: 1px solid rgba(148, 178, 220, 0.25);
	}

	:global(.maplibregl-ctrl-group button span) {
		filter: invert(1);
	}

	:global(.maplibregl-ctrl-attrib) {
		background: rgba(5, 10, 20, 0.75) !important;
		color: #93a7c2;
	}

	:global(.maplibregl-ctrl-attrib a) {
		color: #9ec3e8;
	}

	@media (min-width: 760px) {
		.filters {
			grid-template-columns: repeat(5, minmax(0, 1fr));
			align-items: end;
		}

		.q-field {
			grid-column: span 1;
		}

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
