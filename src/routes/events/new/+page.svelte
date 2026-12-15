<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import type { PageData } from './$types';
	import Captcha from '#lib/components/Captcha.svelte';
	import DateTimeInput from '#lib/components/DateTimeInput.svelte';
	import EventCard from '#lib/components/EventCard.svelte';
	import {
		LOCATION_PRECISION_LABELS,
		OCCURRED_PRECISION_LABELS,
		SOURCE_TYPE_LABELS
	} from '#lib/labels';

	interface ActionForm {
		code?: string;
		message?: string;
		details?: {
			fieldErrors?: Record<string, string[]>;
			duplicates?: EventCardLike[];
		} | null;
		values?: Record<string, string>;
	}

	interface EventCardLike {
		id: string;
		title: string;
		summary: string | null;
		category: { id: string; slug: string; nameZh: string; nameEn: string | null; color: string | null } | null;
		author: { displayName: string; handle: string | null; anonymized: boolean } | null;
		status: string;
		evidenceStatus: string;
		sourceType: string;
		isSensitive: boolean;
		latitude: number;
		longitude: number;
		countryCode: string | null;
		regionName: string | null;
		cityName: string | null;
		locationLabel: string | null;
		occurredAt: number | null;
		publishedAt: number | null;
		expiresAt: number | null;
		commentCount: number;
		evidenceCount: number;
	}

	let { data }: { data: PageData } = $props();
	const form = $derived((page.form ?? null) as ActionForm | null);
	const initialValues = (page.form as ActionForm | null)?.values ?? {};

	let fields = $state(untrack(() => ({
		title: initialValues.title ?? '',
		summary: initialValues.summary ?? '',
		body: initialValues.body ?? '',
		categoryId: initialValues.categoryId ?? data.categories[0]?.id ?? '',
		sourceType: initialValues.sourceType ?? 'witness',
		occurredAtPrecision: initialValues.occurredAtPrecision ?? 'exact',
		countryCode: initialValues.countryCode ?? '',
		regionName: initialValues.regionName ?? '',
		cityName: initialValues.cityName ?? '',
		locationLabel: initialValues.locationLabel ?? '',
		latitude: initialValues.latitude ?? '',
		longitude: initialValues.longitude ?? '',
		locationPrecision: initialValues.locationPrecision ?? 'unknown',
		expiryDays: initialValues.expiryDays ?? String(data.defaultExpiryDays),
		evidenceLink: initialValues.evidenceLink ?? '',
		evidenceNote: initialValues.evidenceNote ?? '',
		evidenceSourceKind: initialValues.evidenceSourceKind ?? ''
	})));
	let isSensitive = $state(untrack(() => initialValues.isSensitive === 'on'));
	let occurredAt = $state(untrack(() => initialValues.occurredAt ?? String(data.nowSeconds)));
	let geoBusy = $state(false);
	let geoMessage = $state('');

	function fieldError(name: string): string {
		return form?.details?.fieldErrors?.[name]?.[0] ?? '';
	}

	async function useMyLocation() {
		if (!('geolocation' in navigator)) {
			geoMessage = '当前浏览器不支持定位。请手动填写经纬度。';
			return;
		}
		geoBusy = true;
		geoMessage = '';
		navigator.geolocation.getCurrentPosition(
			(position) => {
				fields.latitude = position.coords.latitude.toFixed(6);
				fields.longitude = position.coords.longitude.toFixed(6);
				geoMessage = `已填入本次定位（精度约 ${Math.round(position.coords.accuracy)} 米）。定位仅在本次提交中使用，不会自动收集。`;
				geoBusy = false;
			},
			() => {
				geoMessage = '定位未获授权或不可用，请手动填写经纬度。';
				geoBusy = false;
			},
			{ enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 }
		);
	}
</script>

<svelte:head>
	<title>发布事件 · OpenSignal</title>
</svelte:head>

<div class="page-head">
	<div>
		<h1>发布事件</h1>
		<p>发生时间与上报时间分开记录；无需身处现场，也无需开启 GPS。</p>
	</div>
	<a class="btn" href="/events">返回列表</a>
</div>

{#if !data.viewer}
	<div class="card stack">
		<h2 class="section-title">发布事件需要登录</h2>
		<p class="muted">OpenSignal 使用 Passkey 注册和登录，不保存用户名密码。登录后才能写入事件、证据、评论和投票。</p>
		<div class="row">
			<a class="btn btn-primary" href="/register">注册 Passkey</a>
			<a class="btn" href="/login">已有 Passkey？登录</a>
		</div>
	</div>
{:else}
	{#if form?.message}
		<div class={`alert ${form.code === 'DUPLICATE_EVENT' ? 'warn' : 'error'}`} role="alert">
			{form.message}
		</div>
	{/if}
	{#if form?.code === 'DUPLICATE_EVENT' && form.details?.duplicates?.length}
		<div class="card duplicate-card">
			<h2 class="section-title">发现可能重复的事件</h2>
			<p class="small muted">系统不会自动删除重复事件。请先查看以下已有事件；确认不是重复后勾选下方确认项再提交。</p>
			<div class="dup-list">
				{#each form.details.duplicates as duplicate (duplicate.id)}
					<EventCard event={duplicate} />
				{/each}
			</div>
		</div>
	{/if}

	<form method="POST" action="?/create" use:enhance class="card stack" enctype="multipart/form-data">
		<div class="form-grid">
			<label class="field full">
				<span class="label">标题 *</span>
				<input type="text" name="title" bind:value={fields.title} minlength="2" maxlength="200" required placeholder="简明描述发生了什么" />
				{#if fieldError('title')}<span class="error-text">{fieldError('title')}</span>{/if}
			</label>
			<label class="field full">
				<span class="label">摘要（可选）</span>
				<input type="text" name="summary" bind:value={fields.summary} maxlength="500" placeholder="一两句话概括，最多 500 字" />
				{#if fieldError('summary')}<span class="error-text">{fieldError('summary')}</span>{/if}
			</label>
			<label class="field full">
				<span class="label">详细描述 *</span>
				<textarea name="body" bind:value={fields.body} minlength="10" maxlength="10000" rows="7" required placeholder="描述事件经过、已知信息与不确定之处。请勿包含个人隐私或未经证实的指控。"></textarea>
				{#if fieldError('body')}<span class="error-text">{fieldError('body')}</span>{/if}
			</label>
			<label class="field">
				<span class="label">事件分类 *</span>
				<select name="categoryId" bind:value={fields.categoryId} required>
					{#each data.categories as category}
						<option value={category.id}>{category.nameZh}</option>
					{/each}
				</select>
				{#if fieldError('categoryId')}<span class="error-text">{fieldError('categoryId')}</span>{/if}
			</label>
			<label class="field">
				<span class="label">来源类型 *</span>
				<select name="sourceType" bind:value={fields.sourceType} required>
					{#each Object.entries(SOURCE_TYPE_LABELS) as [value, text]}
						<option {value}>{text}</option>
					{/each}
				</select>
				<span class="hint">按你获取信息的方式选择，不要求你本人位于现场。</span>
				{#if fieldError('sourceType')}<span class="error-text">{fieldError('sourceType')}</span>{/if}
			</label>
			<label class="field">
				<span class="label">发生时间（你的本地时间） *</span>
				<DateTimeInput name="occurredAt" seconds={Number(occurredAt) || null} required />
				<span class="hint">这是事件发生时间，不是当前上报时间。</span>
				{#if fieldError('occurredAt')}<span class="error-text">{fieldError('occurredAt')}</span>{/if}
			</label>
			<label class="field">
				<span class="label">发生时间精度</span>
				<select name="occurredAtPrecision" bind:value={fields.occurredAtPrecision}>
					{#each Object.entries(OCCURRED_PRECISION_LABELS) as [value, text]}
						<option {value}>{text}</option>
					{/each}
				</select>
			</label>
			<label class="field">
				<span class="label">国家代码（ISO 两位，可选）</span>
				<input type="text" name="countryCode" bind:value={fields.countryCode} maxlength="2" placeholder="例如 JP" />
				{#if fieldError('countryCode')}<span class="error-text">{fieldError('countryCode')}</span>{/if}
			</label>
			<label class="field">
				<span class="label">地区 / 省州（可选）</span>
				<input type="text" name="regionName" bind:value={fields.regionName} maxlength="100" placeholder="例如 东京都" />
			</label>
			<label class="field">
				<span class="label">城市（可选）</span>
				<input type="text" name="cityName" bind:value={fields.cityName} maxlength="100" placeholder="例如 东京" />
			</label>
			<label class="field">
				<span class="label">地点名称（可选）</span>
				<input type="text" name="locationLabel" bind:value={fields.locationLabel} maxlength="200" placeholder="例如 新宿站附近" />
			</label>
			<label class="field">
				<span class="label">纬度 *（-90 到 90）</span>
				<input type="number" step="0.000001" min="-90" max="90" name="latitude" bind:value={fields.latitude} required placeholder="35.6895" />
				{#if fieldError('latitude')}<span class="error-text">{fieldError('latitude')}</span>{/if}
			</label>
			<label class="field">
				<span class="label">经度 *（-180 到 180）</span>
				<input type="number" step="0.000001" min="-180" max="180" name="longitude" bind:value={fields.longitude} required placeholder="139.6917" />
				{#if fieldError('longitude')}<span class="error-text">{fieldError('longitude')}</span>{/if}
			</label>
			<div class="field">
				<span class="label">定位（完全可选）</span>
				<button type="button" class="btn btn-sm" onclick={useMyLocation} disabled={geoBusy}>
					{geoBusy ? '正在请求定位…' : '使用当前位置（需浏览器授权）'}
				</button>
				{#if geoMessage}<span class="hint">{geoMessage}</span>{/if}
			</div>
			<label class="field">
				<span class="label">位置精度</span>
				<select name="locationPrecision" bind:value={fields.locationPrecision}>
					{#each Object.entries(LOCATION_PRECISION_LABELS) as [value, text]}
						<option {value}>{text}</option>
					{/each}
				</select>
			</label>
			<label class="field">
				<span class="label">公开有效期（天） *</span>
				<input type="number" name="expiryDays" bind:value={fields.expiryDays} min="1" max="365" step="1" required />
				<span class="hint">最长 365 天；到期后自动标记为 expired 并从默认地图与列表隐藏，历史记录保留。</span>
				{#if fieldError('expiryDays')}<span class="error-text">{fieldError('expiryDays')}</span>{/if}
			</label>
			<label class="checkbox-row full">
				<input type="checkbox" name="isSensitive" bind:checked={isSensitive} />
				<span>
					敏感事件：对公开坐标做模糊处理（约 5.5 公里网格，不保存精确坐标），位置精度最多显示到城市级。
				</span>
			</label>
		</div>

		<details class="evidence-optional">
			<summary>附带初始证据（可选：公开链接或文字说明）</summary>
			<div class="form-grid">
				<label class="field full">
					<span class="label">公开来源链接（http/https）</span>
					<input type="url" name="evidenceLink" bind:value={fields.evidenceLink} maxlength="2048" placeholder="https://example.org/report" />
					{#if fieldError('evidenceLink')}<span class="error-text">{fieldError('evidenceLink')}</span>{/if}
				</label>
				<label class="field full">
					<span class="label">证据说明</span>
					<textarea name="evidenceNote" bind:value={fields.evidenceNote} maxlength="2000" rows="2" placeholder="描述这条证据的来源与内容"></textarea>
				</label>
				<label class="field">
					<span class="label">证据来源类型（与事件来源分开记录）</span>
					<select name="evidenceSourceKind" bind:value={fields.evidenceSourceKind}>
						<option value="">与事件来源类型相同</option>
						{#each Object.entries(SOURCE_TYPE_LABELS) as [value, text]}
							<option {value}>{text}</option>
						{/each}
					</select>
				</label>
			</div>
		</details>

		<Captcha />

		{#if form?.code === 'DUPLICATE_EVENT'}
			<label class="checkbox-row">
				<input type="checkbox" name="confirmDuplicate" required />
				<span>我已查看以上已有事件，确认本次提交不是重复事件。</span>
			</label>
		{/if}

		<div class="row">
			<button type="submit" class="btn btn-primary">发布事件</button>
			<span class="small faint">提交即表示你确认内容基于可公开说明的信息来源。</span>
		</div>
	</form>
{/if}

<style>
	.duplicate-card {
		border-color: rgba(251, 191, 36, 0.35);
	}

	.dup-list {
		display: grid;
		grid-template-columns: 1fr;
		gap: 0.65rem;
		margin-top: 0.65rem;
	}

	.evidence-optional {
		border: 1px solid var(--border);
		border-radius: 10px;
		padding: 0.65rem 0.75rem;
	}

	.evidence-optional summary {
		cursor: pointer;
		color: var(--accent);
		font-size: 0.86rem;
	}

	.evidence-optional .form-grid {
		margin-top: 0.7rem;
	}

	@media (min-width: 760px) {
		.dup-list {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
</style>
