<script lang="ts">
	let {
		src = '',
		name = '',
		size = 'md'
	}: {
		src?: string | null;
		name?: string;
		size?: 'sm' | 'md' | 'lg';
	} = $props();

	const initial = $derived((name?.trim()[0] ?? '?').toUpperCase());
</script>

{#if src}
	<img class={['avatar', size]} {src} alt={name} referrerpolicy="no-referrer" />
{:else}
	<div class={['avatar', 'fallback', size]} aria-hidden="true">{initial}</div>
{/if}

<style>
	.avatar {
		border-radius: var(--radius-full);
		object-fit: cover;
		flex-shrink: 0;
	}
	.fallback {
		display: grid;
		place-items: center;
		background: var(--accent);
		color: #fff;
		font-weight: 700;
	}
	.sm {
		width: 28px;
		height: 28px;
		font-size: var(--text-xs);
	}
	.md {
		width: 44px;
		height: 44px;
		font-size: var(--text-base);
	}
	.lg {
		width: 88px;
		height: 88px;
		font-size: var(--text-2xl);
	}
</style>
