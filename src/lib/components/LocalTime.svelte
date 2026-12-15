<script lang="ts">
	let {
		seconds,
		dateOnly = false,
		className = ''
	}: { seconds: number | null | undefined; dateOnly?: boolean; className?: string } = $props();

	let local = $state('');
	const fallback = $derived(
		seconds ? `${new Date(seconds * 1000).toISOString().replace('T', ' ').slice(0, 16)} UTC` : '—'
	);
	const iso = $derived(seconds ? new Date(seconds * 1000).toISOString() : '');

	$effect(() => {
		if (!seconds) {
			local = '';
			return;
		}
		const formatter = new Intl.DateTimeFormat('zh-CN', {
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			...(dateOnly ? {} : { hour: '2-digit', minute: '2-digit', hour12: false }),
			timeZoneName: 'short'
		});
		local = formatter.format(new Date(seconds * 1000));
	});
</script>

<time class={className} datetime={iso} title={iso}>{local || fallback}</time>
