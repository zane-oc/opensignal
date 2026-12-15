<script lang="ts">
	import { onMount, untrack } from 'svelte';

	let {
		name,
		seconds = null,
		required = false
	}: { name: string; seconds?: number | null; required?: boolean } = $props();
	let localValue = $state('');
	let unixValue = $state(untrack(() => (seconds ? String(seconds) : '')));

	function toLocalInput(value: number): string {
		const d = new Date(value * 1000);
		const pad = (n: number) => String(n).padStart(2, '0');
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
	}

	onMount(() => {
		if (seconds) {
			localValue = toLocalInput(seconds);
			unixValue = String(seconds);
		}
	});

	function change(value: string) {
		localValue = value;
		if (!value) {
			unixValue = '';
			return;
		}
		const date = new Date(value);
		unixValue = Number.isNaN(date.getTime()) ? '' : String(Math.floor(date.getTime() / 1000));
	}
</script>

<input
	type="datetime-local"
	value={localValue}
	required={required}
	step="60"
	onchange={(event) => change(event.currentTarget.value)}
/>
<input type="hidden" {name} value={unixValue} />
