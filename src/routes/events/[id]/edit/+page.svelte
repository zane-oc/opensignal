<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import type { PageData } from './$types';
	import Captcha from '#lib/components/Captcha.svelte';
	import DateTimeInput from '#lib/components/DateTimeInput.svelte';
	import {
		LOCATION_PRECISION_LABELS,
		OCCURRED_PRECISION_LABELS,
		SOURCE_TYPE_LABELS
	} from '#lib/labels';

	interface ActionForm {
		code?: string;
		message?: string;
		details?: { fieldErrors?: Record<string, string[]> } | null;
		values?: Record<string, string>;
	}

	let { data }: { data: PageData } = $props();
	const form = $derived((page.form ?? null) as ActionForm | null);
	const initial = untrack(() => (page.form as ActionForm | null)?.values);
	const event = $derived(data.event);

	let fields = $state(untrack(() => ({
		title: initial?.title ?? event.title,
		summary: initial?.summary ?? event.summary ?? '',
		body: initial?.body ?? event.body,
		categoryId: initial?.categoryId ?? event.category?.id ?? '',
		sourceType: initial?.sourceType ?? event.sourceType,
		occurredAtPrecision: initial?.occurredAtPrecision ?? event.occurredAtPrecision ?? 'exact',
		countryCode: initial?.countryCode ?? event.countryCode ?? '',
		regionName: initial?.regionName ?? event.regionName ?? '',
		cityName: initial?.cityName ?? event.cityName ?? '',
		locationLabel: initial?.locationLabel ?? event.locationLabel ?? '',
		latitude: initial?.latitude ?? String(event.latitude),
		longitude: initial?.longitude ?? String(event.longitude),
		locationPrecision: initial?.locationPrecision ?? event.locationPrecision
	})));
	let occurredAt = $state(untrack(() => initial?.occurredAt ?? String(event.occurredAt ?? '')));

	function fieldError(name: string): string {
		return form?.details?.fieldErrors?.[name]?.[0] ?? '';
	}

	const editable = $derived(event.status === 'published' && (!event.expiresAt || event.expiresAt * 1000 > Date.now()));
</script>

<svelte:head>
	<title>编辑事件 · OpenSignal</title>
</svelte:head>

<div class="page-head">
	<div>
		<h1>编辑事件</h1>
		<p>修改会记录到事件时间线并通知评论/投票参与者；不能延长超过 365 天的公开有效期。</p>
	</div>
	<a class="btn" href={`/events/${event.id}`}>返回详情</a>
</div>

{#if !editable}
	<div class="alert warn">该事件已过期或被隐藏，当前不能编辑。历史记录仍保留。</div>
{:else}
	{#if form?.message}
		<div class="alert error" role="alert">{form.message}</div>
	{/if}
	{#if event.isSensitive}
		<div class="alert warn">敏感事件：更新坐标时会继续按约 5.5 公里网格模糊处理。</div>
	{/if}
	<form method="POST" action="?/save" use:enhance class="card stack">
		<div class="form-grid">
			<label class="field full">
				<span class="label">标题 *</span>
				<input type="text" name="title" bind:value={fields.title} minlength="2" maxlength="200" required />
				{#if fieldError('title')}<span class="error-text">{fieldError('title')}</span>{/if}
			</label>
			<label class="field full">
				<span class="label">摘要</span>
				<input type="text" name="summary" bind:value={fields.summary} maxlength="500" />
			</label>
			<label class="field full">
				<span class="label">详细描述 *</span>
				<textarea name="body" bind:value={fields.body} minlength="10" maxlength="10000" rows="7" required></textarea>
				{#if fieldError('body')}<span class="error-text">{fieldError('body')}</span>{/if}
			</label>
			<label class="field">
				<span class="label">事件分类 *</span>
				<select name="categoryId" bind:value={fields.categoryId} required>
					{#each data.categories as category}
						<option value={category.id}>{category.nameZh}</option>
					{/each}
				</select>
			</label>
			<label class="field">
				<span class="label">来源类型 *</span>
				<select name="sourceType" bind:value={fields.sourceType} required>
					{#each Object.entries(SOURCE_TYPE_LABELS) as [value, text]}
						<option {value}>{text}</option>
					{/each}
				</select>
			</label>
			<label class="field">
				<span class="label">发生时间（本地时间） *</span>
				<DateTimeInput name="occurredAt" seconds={Number(occurredAt) || null} required />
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
				<span class="label">国家代码（ISO 两位）</span>
				<input type="text" name="countryCode" bind:value={fields.countryCode} maxlength="2" />
			</label>
			<label class="field">
				<span class="label">地区 / 省州</span>
				<input type="text" name="regionName" bind:value={fields.regionName} maxlength="100" />
			</label>
			<label class="field">
				<span class="label">城市</span>
				<input type="text" name="cityName" bind:value={fields.cityName} maxlength="100" />
			</label>
			<label class="field">
				<span class="label">地点名称</span>
				<input type="text" name="locationLabel" bind:value={fields.locationLabel} maxlength="200" />
			</label>
			<label class="field">
				<span class="label">纬度 *</span>
				<input type="number" step="0.000001" min="-90" max="90" name="latitude" bind:value={fields.latitude} required />
				{#if fieldError('latitude')}<span class="error-text">{fieldError('latitude')}</span>{/if}
			</label>
			<label class="field">
				<span class="label">经度 *</span>
				<input type="number" step="0.000001" min="-180" max="180" name="longitude" bind:value={fields.longitude} required />
				{#if fieldError('longitude')}<span class="error-text">{fieldError('longitude')}</span>{/if}
			</label>
			<label class="field">
				<span class="label">位置精度</span>
				<select name="locationPrecision" bind:value={fields.locationPrecision}>
					{#each Object.entries(LOCATION_PRECISION_LABELS) as [value, text]}
						<option {value}>{text}</option>
					{/each}
				</select>
			</label>
		</div>
		<Captcha />
		<div class="row">
			<button type="submit" class="btn btn-primary">保存修改</button>
			<a class="btn" href={`/events/${event.id}`}>取消</a>
		</div>
	</form>
{/if}
