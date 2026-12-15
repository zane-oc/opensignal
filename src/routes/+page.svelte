<svelte:head>
	<title>OpenSignal — Global Open-Source Intelligence Community</title>
	<meta
		name="description"
		content="OpenSignal 是一个全球开源情报社区，聚合公开信息源，提供全球事件可视化。"
	/>
</svelte:head>

<main class="stage">
	<div class="glow" aria-hidden="true"></div>

	<section class="hero">
		<div class="brand">
			<span class="dot" aria-hidden="true"></span>
			<span class="lockup">OpenSignal</span>
		</div>

		<h1>OpenSignal</h1>
		<p class="tagline">Global Open-Source Intelligence Community</p>

		<div class="pending" role="status">
			<span class="pulse" aria-hidden="true"></span>
			<span>全球事件地图即将上线</span>
		</div>
	</section>

	<footer class="foot">
		<span>项目初始化阶段 · 基础框架已就绪</span>
	</footer>
</main>

<style>
	:global(:root) {
		color-scheme: dark;
	}

	:global(body) {
		margin: 0;
		background: #06080f;
		color: #e8eef7;
		font-family:
			'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', 'PingFang SC',
			'Noto Sans SC', 'Microsoft YaHei', sans-serif;
	}

	.stage {
		position: relative;
		min-height: 100dvh;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		padding: 2rem 1.25rem;
		overflow: hidden;
		box-sizing: border-box;
		background:
			radial-gradient(120% 80% at 50% -10%, #10203a 0%, #06080f 60%),
			linear-gradient(180deg, #06080f, #04060b);
	}

	.glow {
		position: absolute;
		inset: -30% 10% auto 10%;
		height: 60vh;
		background: radial-gradient(closest-side, rgba(56, 189, 248, 0.22), transparent);
		filter: blur(20px);
		pointer-events: none;
	}

	.hero {
		position: relative;
		z-index: 1;
		width: 100%;
		max-width: 34rem;
		text-align: center;
	}

	.brand {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.35rem 0.75rem;
		border: 1px solid rgba(148, 178, 220, 0.22);
		border-radius: 999px;
		background: rgba(148, 178, 220, 0.06);
		margin-bottom: 1.5rem;
	}

	.dot {
		width: 0.45rem;
		height: 0.45rem;
		border-radius: 50%;
		background: #38bdf8;
		box-shadow: 0 0 0 3px rgba(56, 189, 248, 0.16);
	}

	.lockup {
		font-size: 0.72rem;
		letter-spacing: 0.18em;
		text-transform: uppercase;
		color: #9fb4d0;
	}

	h1 {
		margin: 0;
		font-size: clamp(2.4rem, 11vw, 4rem);
		line-height: 1.05;
		letter-spacing: -0.03em;
		font-weight: 700;
		background: linear-gradient(180deg, #ffffff 20%, #9ec3e8 100%);
		-webkit-background-clip: text;
		background-clip: text;
		color: transparent;
	}

	.tagline {
		margin: 0.9rem auto 0;
		max-width: 26rem;
		font-size: clamp(0.9rem, 3.6vw, 1.05rem);
		line-height: 1.6;
		letter-spacing: 0.01em;
		color: #93a7c2;
	}

	.pending {
		margin-top: 2.25rem;
		display: inline-flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.7rem 1.15rem;
		border-radius: 0.85rem;
		border: 1px solid rgba(56, 189, 248, 0.3);
		background: rgba(56, 189, 248, 0.08);
		font-size: 0.9rem;
		color: #cfe4f7;
	}

	.pulse {
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 50%;
		background: #38bdf8;
		animation: pulse 2.2s ease-in-out infinite;
	}

	@keyframes pulse {
		0%,
		100% {
			opacity: 0.35;
			transform: scale(0.85);
		}
		50% {
			opacity: 1;
			transform: scale(1);
		}
	}

	.foot {
		position: relative;
		z-index: 1;
		margin-top: 3rem;
		font-size: 0.75rem;
		letter-spacing: 0.04em;
		color: #5c708c;
	}

	@media (prefers-reduced-motion: reduce) {
		.pulse {
			animation: none;
		}
	}
</style>
