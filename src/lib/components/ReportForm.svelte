<script lang="ts">
	import { enhance } from '$app/forms';
	import Captcha from './Captcha.svelte';
	import { REPORT_REASON_LABELS } from '#lib/labels';

	let {
		targetType,
		targetId,
		label = '举报'
	}: { targetType: 'event' | 'comment' | 'evidence'; targetId: string; label?: string } = $props();
	let open = $state(false);
</script>

<details class="report" bind:open>
	<summary>{label}</summary>
	{#if open}
		<form method="POST" action="?/report" use:enhance class="report-form">
			<input type="hidden" name="targetType" value={targetType} />
			<input type="hidden" name="targetId" value={targetId} />
			<label class="field">
				<span class="label">举报原因</span>
				<select name="reason" required>
					{#each Object.entries(REPORT_REASON_LABELS) as [value, text]}
						<option {value}>{text}</option>
					{/each}
				</select>
			</label>
			<label class="field">
				<span class="label">补充说明（可选）</span>
				<textarea name="details" maxlength="1000" rows="2" placeholder="说明具体问题，最多 1000 字"></textarea>
			</label>
			<Captcha />
			<button type="submit" class="btn btn-danger btn-sm">提交举报</button>
		</form>
	{/if}
</details>

<style>
	.report {
		margin-top: 0.3rem;
	}

	summary {
		cursor: pointer;
		color: var(--faint);
		font-size: 0.78rem;
		user-select: none;
	}

	summary:hover {
		color: #fca5a5;
	}

	.report-form {
		margin-top: 0.5rem;
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
		padding: 0.65rem;
		border-radius: 10px;
		border: 1px solid var(--border);
		background: rgba(5, 10, 20, 0.45);
	}
</style>
