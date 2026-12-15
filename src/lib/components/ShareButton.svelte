<script lang="ts">
	let { label = '复制分享链接' }: { label?: string } = $props();
	let status = $state<'idle' | 'copied' | 'error'>('idle');
	let timer: ReturnType<typeof setTimeout> | undefined;

	async function share() {
		try {
			await navigator.clipboard.writeText(window.location.href);
			status = 'copied';
		} catch {
			status = 'error';
		}
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => (status = 'idle'), 2400);
	}
</script>

<button type="button" class="btn btn-sm" onclick={share}>
	{status === 'copied' ? '链接已复制' : status === 'error' ? '复制失败，请手动复制地址栏' : label}
</button>
