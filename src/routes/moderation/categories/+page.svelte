<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import type { PageData } from './$types';

	interface ActionForm {
		message?: string;
		success?: string;
		details?: { fieldErrors?: Record<string, string[]> } | null;
	}

	let { data }: { data: PageData } = $props();
	const form = $derived((page.form ?? null) as ActionForm | null);

	function fieldError(name: string): string {
		return form?.details?.fieldErrors?.[name]?.[0] ?? '';
	}
</script>

<svelte:head>
	<title>事件分类管理 · OpenSignal</title>
</svelte:head>

<div class="page-head">
	<div>
		<h1>事件分类管理</h1>
		<p>仅管理员：分类支持中英文、启用/停用与排序。初始化的 10 个分类幂等且不会重复。</p>
	</div>
	<a class="btn" href="/moderation">返回审核后台</a>
</div>

{#if form?.message}<div class="alert error" role="alert">{form.message}</div>{/if}
{#if form?.success}<div class="alert success" role="status">{form.success}</div>{/if}
{#if form?.details?.fieldErrors}
	<div class="alert error small">
		{#each Object.entries(form.details.fieldErrors) as [field, messages]}
			<div>{field}：{messages.join('；')}</div>
		{/each}
	</div>
{/if}

<section class="card">
	<h2 class="section-title">新建分类</h2>
	<form method="POST" action="?/create" use:enhance class="category-form form-grid">
		<label class="field">
			<span class="label">标识 slug *（小写字母/数字/下划线/连字符）</span>
			<input type="text" name="slug" required pattern="[a-z0-9][a-z0-9_-]*" maxlength="50" placeholder="例如 cyber_incident" />
		</label>
		<label class="field">
			<span class="label">中文名称 *</span>
			<input type="text" name="nameZh" required minlength="2" maxlength="40" />
		</label>
		<label class="field">
			<span class="label">英文名称</span>
			<input type="text" name="nameEn" maxlength="80" />
		</label>
		<label class="field">
			<span class="label">颜色（#RRGGBB）</span>
			<input type="text" name="color" maxlength="7" pattern={"#[0-9a-fA-F]{6}"} placeholder="#38bdf8" />
		</label>
		<label class="field">
			<span class="label">图标标识（可选）</span>
			<input type="text" name="icon" maxlength="40" />
		</label>
		<label class="field">
			<span class="label">排序权重（越小越靠前）</span>
			<input type="number" name="sortOrder" value="110" step="1" />
		</label>
		<label class="field full">
			<span class="label">说明（可选）</span>
			<input type="text" name="description" maxlength="300" />
		</label>
		<label class="checkbox-row full">
			<input type="checkbox" name="isActive" checked />
			<span>启用分类（停用后新事件不能选择，历史事件仍保留分类）</span>
		</label>
		<div class="full">
			<button type="submit" class="btn btn-primary">创建分类</button>
		</div>
	</form>
</section>

<div class="category-list">
	{#each data.categories as category (category.id)}
		<section class="card">
			<div class="spread">
				<h2 class="section-title">{category.nameZh} <span class="faint small">/{category.slug}</span></h2>
				<span class={`badge ${category.isActive ? 'ok' : 'muted'}`}>{category.isActive ? '启用中' : '已停用'}</span>
			</div>
			<form method="POST" action="?/update" use:enhance class="category-form form-grid">
				<input type="hidden" name="categoryId" value={category.id} />
				<label class="field">
					<span class="label">标识 slug *</span>
					<input type="text" name="slug" required pattern="[a-z0-9][a-z0-9_-]*" maxlength="50" value={category.slug} />
				</label>
				<label class="field">
					<span class="label">中文名称 *</span>
					<input type="text" name="nameZh" required minlength="2" maxlength="40" value={category.nameZh} />
				</label>
				<label class="field">
					<span class="label">英文名称</span>
					<input type="text" name="nameEn" maxlength="80" value={category.nameEn ?? ''} />
				</label>
				<label class="field">
					<span class="label">颜色（#RRGGBB）</span>
					<input type="text" name="color" maxlength="7" pattern={"#[0-9a-fA-F]{6}"} value={category.color ?? ''} />
				</label>
				<label class="field">
					<span class="label">图标标识</span>
					<input type="text" name="icon" maxlength="40" value={category.icon ?? ''} />
				</label>
				<label class="field">
					<span class="label">排序权重</span>
					<input type="number" name="sortOrder" value={category.sortOrder} step="1" />
				</label>
				<label class="field full">
					<span class="label">说明</span>
					<input type="text" name="description" maxlength="300" value={category.description ?? ''} />
				</label>
				<label class="checkbox-row full">
					<input type="checkbox" name="isActive" checked={category.isActive} />
					<span>启用分类</span>
				</label>
				<div class="full">
					<button type="submit" class="btn btn-sm">保存分类</button>
				</div>
			</form>
		</section>
	{/each}
</div>

<style>
	.category-form {
		margin-top: 0.35rem;
	}

	.category-list {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		margin-top: 0.9rem;
	}

	.category-list .card + .card {
		margin-top: 0;
	}
</style>
