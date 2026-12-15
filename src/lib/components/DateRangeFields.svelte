<script lang="ts">
	import { onMount, untrack } from 'svelte';

	let {
		from = null,
		to = null
	}: { from?: number | null; to?: number | null } = $props();
	let fromDate = $state('');
	let toDate = $state('');
	let fromValue = $state<string>(untrack(() => (from ? String(from) : '')));
	let toValue = $state<string>(untrack(() => (to ? String(to) : '')));

	function toDateInput(seconds: number): string {
		const d = new Date(seconds * 1000);
		const y = d.getFullYear();
		const m = String(d.getMonth() + 1).padStart(2, '0');
		const day = String(d.getDate()).padStart(2, '0');
		return `${y}-${m}-${day}`;
	}

	onMount(() => {
		if (from) fromDate = toDateInput(from);
		if (to) toDate = toDateInput(to);
	});

	function changeFrom(value: string) {
		fromDate = value;
		if (!value) {
			fromValue = '';
			return;
		}
		const local = new Date(`${value}T00:00:00`);
		fromValue = local.getTime() ? String(Math.floor(local.getTime() / 1000)) : '';
	}

	function changeTo(value: string) {
		toDate = value;
		if (!value) {
			toValue = '';
			return;
		}
		const local = new Date(`${value}T23:59:59`);
		toValue = local.getTime() ? String(Math.floor(local.getTime() / 1000)) : '';
	}
</script>

<label class="field">
	<span class="label">发生时间从（本地日期）</span>
	<input type="date" value={fromDate} onchange={(event) => changeFrom(event.currentTarget.value)} />
</label>
<label class="field">
	<span class="label">发生时间到（本地日期）</span>
	<input type="date" value={toDate} onchange={(event) => changeTo(event.currentTarget.value)} />
</label>
<input type="hidden" name="from" value={fromValue} />
<input type="hidden" name="to" value={toValue} />
